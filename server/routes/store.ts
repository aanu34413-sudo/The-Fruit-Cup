import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveAuthFromRequest } from "../auth.js";
import { checkoutSchema, quoteSchema, razorpayVerifySchema, reviewCreateSchema } from "../schemas.js";
import {
  createAuthedSupabaseClient,
  createPublicSupabaseClient,
  createServerSupabaseClient,
  getSupabaseConfig,
} from "../supabase.js";
import {
  createRazorpayOrder,
  fetchRazorpayPayment,
  getRazorpayConfig,
  verifyRazorpayCheckoutSignature,
} from "../services/razorpay.js";
import {
  calculateServerGst,
  evaluateDeliveryRules,
  type DeliveryRulesConfig,
} from "../services/taxAndShipping.js";
import type { TaxPricingMode } from "../../src/modules/invoicing/types.js";

export const storeRouter = Router();

function generateOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = randomBytes(3).toString("hex").toUpperCase();
  return `TFC-${datePart}-${randPart}`;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

interface RawVariantRow {
  id: string;
  sku: string;
  label: string;
  unit_type: string;
  price_paise: number;
  is_active: boolean;
  inventory?: Array<{ stock_qty: number; is_available: boolean }>;
}

interface RawProductRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  image_url: string | null;
  ingredients_text: string | null;
  allergen_text: string | null;
  nutrition_json: Record<string, string | number> | null;
  is_seasonal: boolean;
  is_featured?: boolean;
  is_party_eligible: boolean;
  category: { id?: string; slug?: string; name: string } | null;
  variants: RawVariantRow[];
}

function sanitizeProductVariants(
  variants: RawVariantRow[] | undefined,
  availabilityMap: Map<string, boolean>,
) {
  return (variants ?? []).map((v) => {
    let inStock: boolean;
    if (availabilityMap.has(v.id)) {
      inStock = Boolean(availabilityMap.get(v.id));
    } else if (v.inventory && v.inventory.length > 0) {
      inStock = v.inventory.some((i) => i.is_available && i.stock_qty > 0);
    } else {
      inStock = true;
    }
    return {
      id: v.id,
      sku: v.sku,
      label: v.label,
      unit_type: v.unit_type,
      price_paise: v.price_paise,
      is_active: v.is_active,
      inStock,
    };
  });
}

async function fetchPublicSettingsAndAvailability(supabase: SupabaseClient) {
  const [rpcSetRes, rpcInvRes] = await Promise.all([
    supabase.rpc("get_public_store_settings"),
    supabase.rpc("get_public_variant_availability"),
  ]);

  const availabilityMap = new Map<string, boolean>();
  if (!rpcInvRes.error && Array.isArray(rpcInvRes.data)) {
    for (const row of rpcInvRes.data as Array<{ variant_id: string; in_stock: boolean }>) {
      availabilityMap.set(row.variant_id, Boolean(row.in_stock));
    }
  }

  let settings: {
    city: string | null;
    country: string | null;
    pricing_tax_mode: string;
    party_order_min_lead_hrs: number | null;
    is_gst_configured: boolean;
    has_delivery_rules: boolean;
  } | null = null;

  if (!rpcSetRes.error && Array.isArray(rpcSetRes.data) && rpcSetRes.data[0]) {
    settings = rpcSetRes.data[0] as typeof settings;
  } else {
    const { data: fallbackSet } = await supabase
      .from("store_settings")
      .select("city, country, pricing_tax_mode, party_order_min_lead_hrs, is_gst_registered, gstin, delivery_rules_json")
      .eq("id", "default")
      .maybeSingle();

    if (fallbackSet) {
      settings = {
        city: (fallbackSet.city as string | null) ?? null,
        country: (fallbackSet.country as string | null) ?? null,
        pricing_tax_mode: (fallbackSet.pricing_tax_mode as string) ?? "UNCONFIGURED",
        party_order_min_lead_hrs: (fallbackSet.party_order_min_lead_hrs as number | null) ?? null,
        is_gst_configured: Boolean(
          fallbackSet.is_gst_registered &&
            typeof fallbackSet.gstin === "string" &&
            fallbackSet.gstin.trim() &&
            fallbackSet.pricing_tax_mode !== "UNCONFIGURED",
        ),
        has_delivery_rules: Boolean(fallbackSet.delivery_rules_json),
      };
    }
  }

  return { availabilityMap, settings };
}

async function fetchActivePublicOffers(supabase: SupabaseClient) {
  const { data, error } = await supabase
    .from("coupons")
    .select("id, code, title, description, discount_type, discount_value, min_subtotal_paise, max_discount_paise, ends_at")
    .eq("is_public", true)
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (error || !data) return [];
  const now = Date.now();
  return data.filter((c) => !c.ends_at || new Date(c.ends_at as string).getTime() >= now);
}

interface QuoteInput {
  items: Array<{ variantId: string; quantity: number }>;
  couponCode?: string | null;
  fulfillmentType: "PICKUP" | "LOCAL_DELIVERY";
  branchId?: string | null;
  deliveryPostal?: string | null;
  customerState?: string | null;
  isPartyOrder?: boolean;
  requestedFor?: string | null;
}

async function evaluateQuoteOnServer(supabase: SupabaseClient, input: QuoteInput) {
  const { availabilityMap, settings } = await fetchPublicSettingsAndAvailability(supabase);
  const variantIds = input.items.map((i) => i.variantId);

  const variantQuery =
    variantIds.length > 0
      ? await supabase
          .from("product_variants")
          .select(
            "id, sku, label, unit_type, price_paise, tax_category_code, is_active, product:products(id, slug, name, is_active, is_placeholder), inventory:inventory_items(branch_id, stock_qty, is_available)",
          )
          .in("id", variantIds)
      : { data: [], error: null };

  if (variantQuery.error) {
    throw new Error("Failed to verify product pricing.");
  }

  const dbVariants = (variantQuery.data ?? []) as unknown as Array<{
    id: string;
    sku: string;
    label: string;
    unit_type: string;
    price_paise: number;
    tax_category_code?: string | null;
    is_active: boolean;
    product: { id: string; slug: string; name: string; is_active: boolean; is_placeholder: boolean } | null;
    inventory?: Array<{ branch_id: string; stock_qty: number; is_available: boolean }>;
  }>;

  let subtotalPaise = 0;
  let hasUnavailableItems = false;

  const evaluatedItems = input.items.map((reqItem) => {
    const dbVar = dbVariants.find((v) => v.id === reqItem.variantId);
    const prod = dbVar?.product ?? null;

    if (!dbVar || !dbVar.is_active || !prod || !prod.is_active || prod.is_placeholder) {
      hasUnavailableItems = true;
      return {
        variantId: reqItem.variantId,
        available: false,
        reason: "This option is no longer available.",
        quantity: reqItem.quantity,
      };
    }

    let inStock = true;
    if (input.branchId && dbVar.inventory && dbVar.inventory.length > 0) {
      const branchInv = dbVar.inventory.find((i) => i.branch_id === input.branchId);
      if (branchInv) {
        inStock = branchInv.is_available && branchInv.stock_qty >= reqItem.quantity;
      }
    } else if (availabilityMap.has(dbVar.id)) {
      inStock = Boolean(availabilityMap.get(dbVar.id));
    } else if (dbVar.inventory && dbVar.inventory.length > 0) {
      inStock = dbVar.inventory.some((i) => i.is_available && i.stock_qty >= reqItem.quantity);
    }

    if (!inStock) {
      hasUnavailableItems = true;
    }

    const lineTotalPaise = inStock ? dbVar.price_paise * reqItem.quantity : 0;
    subtotalPaise += lineTotalPaise;

    return {
      variantId: dbVar.id,
      productId: prod.id,
      productSlug: prod.slug,
      productName: prod.name,
      variantLabel: dbVar.label,
      unitType: dbVar.unit_type,
      unitPricePaise: dbVar.price_paise,
      quantity: reqItem.quantity,
      lineTotalPaise,
      available: inStock,
      reason: inStock ? undefined : "Currently sold out for the requested quantity.",
    };
  });

  let discountPaise = 0;
  let couponCodeApplied: string | null = null;
  let couponError: string | null = null;
  const trimmedCoupon = (input.couponCode ?? "").trim().toUpperCase();

  if (trimmedCoupon) {
    const { data: coupon, error: couponDbErr } = await supabase
      .from("coupons")
      .select("id, code, discount_type, discount_value, min_subtotal_paise, max_discount_paise, starts_at, ends_at, usage_limit, is_active")
      .eq("code", trimmedCoupon)
      .maybeSingle();

    if (couponDbErr) {
      couponError = "Coupons require applying the latest database migration first.";
    } else if (!coupon || !coupon.is_active) {
      couponError = "Coupon code is invalid or inactive.";
    } else {
      const now = Date.now();
      const startsOk = !coupon.starts_at || new Date(coupon.starts_at as string).getTime() <= now;
      const endsOk = !coupon.ends_at || new Date(coupon.ends_at as string).getTime() >= now;
      if (!startsOk || !endsOk) {
        couponError = "This coupon is expired or not active yet.";
      } else if (subtotalPaise < (coupon.min_subtotal_paise as number)) {
        couponError = `Minimum subtotal of ₹${((coupon.min_subtotal_paise as number) / 100).toFixed(2)} required for ${coupon.code}.`;
      } else {
        let limitOk = true;
        if (coupon.usage_limit != null) {
          const { count } = await supabase
            .from("coupon_redemptions")
            .select("id", { count: "exact", head: true })
            .eq("coupon_id", coupon.id);
          if ((count ?? 0) >= (coupon.usage_limit as number)) {
            limitOk = false;
            couponError = `Coupon ${coupon.code} has reached its redemption limit.`;
          }
        }
        if (limitOk) {
          const rawDiscount =
            coupon.discount_type === "PERCENT"
              ? Math.floor((subtotalPaise * (coupon.discount_value as number)) / 100)
              : (coupon.discount_value as number);
          const capped =
            coupon.max_discount_paise != null
              ? Math.min(rawDiscount, coupon.max_discount_paise as number)
              : rawDiscount;
          discountPaise = Math.max(0, Math.min(subtotalPaise, capped));
          couponCodeApplied = coupon.code as string;
        }
      }
    }
  }

  let partyLeadError: string | null = null;
  if (input.isPartyOrder) {
    if (!input.requestedFor) {
      partyLeadError = "Select a requested date and time for a party-size order.";
    } else {
      const reqTime = new Date(input.requestedFor).getTime();
      if (Number.isNaN(reqTime)) {
        partyLeadError = "Invalid requested date and time.";
      } else {
        const minLeadHrs = settings?.party_order_min_lead_hrs ?? 0;
        const earliestAllowed = Date.now() + minLeadHrs * 3600 * 1000;
        if (reqTime < earliestAllowed) {
          partyLeadError =
            minLeadHrs > 0
              ? `Party orders require at least ${minLeadHrs} hours advance notice.`
              : "Requested time cannot be in the past.";
        }
      }
    }
  }

  interface FullTaxSettings {
    legal_business_name?: string | null;
    legal_address?: string | null;
    seller_state?: string | null;
    gstin?: string | null;
    is_gst_registered?: boolean | null;
    pricing_tax_mode?: TaxPricingMode;
    shipping_tax_bps?: number;
  }

  const cfg = getSupabaseConfig();
  let deliveryRules: DeliveryRulesConfig | null = null;
  let fullTaxSettings: FullTaxSettings | null = null;
  const taxRateByCode = new Map<string, { hsn_sac_code: string | null; rate_bps: number; is_exempt: boolean }>();

  if (cfg.hasServiceRole) {
    const adminClient = createServerSupabaseClient();
    const [fullSetRes, taxRes] = await Promise.all([
      adminClient.from("store_settings").select("*").eq("id", "default").maybeSingle(),
      adminClient.from("tax_rates").select("code, hsn_sac_code, rate_bps, is_exempt").eq("is_active", true),
    ]);
    if (fullSetRes.data) {
      deliveryRules = (fullSetRes.data.delivery_rules_json as DeliveryRulesConfig | null) ?? null;
      fullTaxSettings = fullSetRes.data as FullTaxSettings;
    }
    if (!taxRes.error && Array.isArray(taxRes.data)) {
      for (const tr of taxRes.data as Array<{
        code: string;
        hsn_sac_code: string | null;
        rate_bps: number;
        is_exempt: boolean;
      }>) {
        taxRateByCode.set(tr.code, tr);
      }
    }
  }

  const netSubtotal = Math.max(0, subtotalPaise - discountPaise);
  const deliveryEval = evaluateDeliveryRules({
    fulfillmentType: input.fulfillmentType,
    netSubtotalPaise: netSubtotal,
    deliveryPostal: input.deliveryPostal,
    rules: deliveryRules,
  });

  const taxLines = evaluatedItems
    .filter((i) => i.available && i.unitPricePaise != null)
    .map((i) => {
      const dbVar = dbVariants.find((v) => v.id === i.variantId);
      const rateInfo = dbVar?.tax_category_code ? taxRateByCode.get(dbVar.tax_category_code) : undefined;
      return {
        variantId: i.variantId,
        title: `${i.productName} — ${i.variantLabel}`,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise ?? 0,
        lineSubtotalPaise: i.lineTotalPaise ?? 0,
        hsnSacCode: rateInfo?.hsn_sac_code ?? null,
        gstRateBps: rateInfo ? rateInfo.rate_bps : null,
        isExempt: rateInfo?.is_exempt ?? false,
      };
    });

  const gstEval = calculateServerGst({
    isGstRegistered: fullTaxSettings?.is_gst_registered ?? null,
    gstin: fullTaxSettings?.gstin ?? null,
    sellerState: fullTaxSettings?.seller_state ?? null,
    customerState: input.customerState ?? null,
    fulfillmentType: input.fulfillmentType,
    pricingTaxMode: (fullTaxSettings?.pricing_tax_mode ?? "UNCONFIGURED") as TaxPricingMode,
    discountPaise,
    deliveryFeePaise: deliveryEval.deliveryFeePaise,
    shippingTaxBps: fullTaxSettings?.shipping_tax_bps ?? 0,
    lines: taxLines,
  });

  const rzp = getRazorpayConfig();

  return {
    items: evaluatedItems,
    subtotalPaise,
    discountPaise,
    couponCodeApplied,
    couponError,
    taxPaise: gstEval.totalTaxPaise,
    cgstPaise: gstEval.cgstPaise,
    sgstPaise: gstEval.sgstPaise,
    igstPaise: gstEval.igstPaise,
    deliveryFeePaise: deliveryEval.deliveryFeePaise,
    deliveryTaxPaise: gstEval.deliveryTaxPaise,
    totalPaise: gstEval.totalPaise,
    taxConfigured: gstEval.taxConfigured,
    documentKind: gstEval.documentKind,
    deliveryFeeConfigured: deliveryEval.deliveryFeeConfigured,
    deliveryError: deliveryEval.deliveryError,
    partyLeadError,
    hasUnavailableItems,
    razorpay: {
      isConfigured: rzp.isConfigured,
      enabledMethods: rzp.enabledMethods,
    },
    settings,
    gstDetail: gstEval,
  };
}

storeRouter.get("/catalog", async (_req, res) => {
  const cfg = getSupabaseConfig();
  if (!cfg.isPublicConfigured) {
    return res.json({
      databaseConnected: false,
      categories: [],
      products: [],
      settings: null,
      branches: [],
      offers: [],
    });
  }

  try {
    const publicClient = createPublicSupabaseClient();
    const readClient = cfg.hasServiceRole ? createServerSupabaseClient() : publicClient;
    const invSelect = cfg.hasServiceRole ? ", inventory:inventory_items(stock_qty, is_available)" : "";

    const [catRes, prodRes, brRes, metaRes, offers, revRes] = await Promise.all([
      readClient
        .from("categories")
        .select("id, slug, name, description, sort_order")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      readClient
        .from("products")
        .select(
          `id, slug, name, description, image_url, ingredients_text, allergen_text, nutrition_json, is_seasonal, is_featured, is_party_eligible, category:categories(id, slug, name), variants:product_variants(id, sku, label, unit_type, price_paise, is_active${invSelect})`,
        )
        .eq("is_active", true)
        .eq("is_placeholder", false)
        .order("is_featured", { ascending: false }),
      readClient
        .from("branches")
        .select("id, code, name, address_line1, city, is_default")
        .eq("is_active", true)
        .order("is_default", { ascending: false }),
      fetchPublicSettingsAndAvailability(readClient),
      fetchActivePublicOffers(readClient),
      readClient.from("product_reviews").select("product_id, rating").eq("status", "APPROVED"),
    ]);

    if (catRes.error || prodRes.error) {
      return res.json({
        databaseConnected: false,
        schemaMissing: true,
        categories: [],
        products: [],
        settings: null,
        branches: [],
        offers: [],
      });
    }

    const reviewAgg = new Map<string, { sum: number; count: number }>();
    if (!revRes.error && Array.isArray(revRes.data)) {
      for (const row of revRes.data as Array<{ product_id: string; rating: number }>) {
        const cur = reviewAgg.get(row.product_id) ?? { sum: 0, count: 0 };
        cur.sum += row.rating;
        cur.count += 1;
        reviewAgg.set(row.product_id, cur);
      }
    }

    const sanitizedProducts = ((prodRes.data ?? []) as unknown as RawProductRow[]).map((p) => {
      const agg = reviewAgg.get(p.id);
      return {
        ...p,
        reviewCount: agg?.count ?? 0,
        averageRating: agg && agg.count > 0 ? Number((agg.sum / agg.count).toFixed(1)) : null,
        variants: sanitizeProductVariants(p.variants, metaRes.availabilityMap),
      };
    });

    return res.json({
      databaseConnected: true,
      categories: catRes.data ?? [],
      products: sanitizedProducts,
      settings: metaRes.settings,
      branches: brRes.data ?? [],
      offers,
    });
  } catch {
    return res.json({
      databaseConnected: false,
      categories: [],
      products: [],
      settings: null,
      branches: [],
      offers: [],
    });
  }
});

storeRouter.get("/offers", async (_req, res) => {
  const cfg = getSupabaseConfig();
  if (!cfg.isPublicConfigured) return res.json({ offers: [] });
  const offers = await fetchActivePublicOffers(createPublicSupabaseClient());
  return res.json({ offers });
});

storeRouter.get("/products/:slug", async (req, res) => {
  const cfg = getSupabaseConfig();
  if (!cfg.isPublicConfigured) {
    return res.status(503).json({ error: "Store catalog is not configured." });
  }

  const publicClient = createPublicSupabaseClient();
  const readClient = cfg.hasServiceRole ? createServerSupabaseClient() : publicClient;
  const invSelect = cfg.hasServiceRole ? ", inventory:inventory_items(stock_qty, is_available)" : "";

  const [prodRes, metaRes] = await Promise.all([
    readClient
      .from("products")
      .select(
        `id, slug, name, description, image_url, ingredients_text, allergen_text, nutrition_json, is_seasonal, is_featured, is_party_eligible, category:categories(id, slug, name), variants:product_variants(id, sku, label, unit_type, price_paise, is_active${invSelect})`,
      )
      .eq("slug", req.params.slug)
      .eq("is_active", true)
      .eq("is_placeholder", false)
      .maybeSingle(),
    fetchPublicSettingsAndAvailability(readClient),
  ]);

  if (prodRes.error || !prodRes.data) {
    return res.status(404).json({ error: "Product not found." });
  }

  const rawProd = prodRes.data as unknown as RawProductRow;
  const [mediaRes, reviewsRes, authUser] = await Promise.all([
    readClient
      .from("product_media")
      .select("id, variant_id, image_url, alt_text, sort_order")
      .eq("product_id", rawProd.id)
      .order("sort_order", { ascending: true }),
    readClient
      .from("product_reviews")
      .select("id, author_display_name, rating, comment, created_at")
      .eq("product_id", rawProd.id)
      .eq("status", "APPROVED")
      .order("created_at", { ascending: false }),
    resolveAuthFromRequest(req),
  ]);

  const reviews = (!reviewsRes.error && reviewsRes.data ? reviewsRes.data : []) as Array<{
    id: string;
    author_display_name: string;
    rating: number;
    comment: string;
    created_at: string;
  }>;
  const reviewCount = reviews.length;
  const averageRating =
    reviewCount > 0
      ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount).toFixed(1))
      : null;

  let eligibleOrderId: string | null = null;
  if (authUser && !reviewsRes.error) {
    const client = cfg.hasServiceRole
      ? createServerSupabaseClient()
      : createAuthedSupabaseClient(authUser.accessToken);
    const variantIds = (rawProd.variants ?? []).map((v) => v.id);
    if (variantIds.length > 0) {
      const { data: myOrders } = await client
        .from("orders")
        .select("id, items:order_items(variant_id)")
        .eq("customer_id", authUser.id)
        .in("status", ["DELIVERED", "COMPLETED"])
        .order("created_at", { ascending: false })
        .limit(20);

      for (const ord of myOrders ?? []) {
        const ordItems = (ord.items ?? []) as Array<{ variant_id: string }>;
        if (ordItems.some((item) => variantIds.includes(item.variant_id))) {
          const { data: existingRev } = await client
            .from("product_reviews")
            .select("id")
            .eq("product_id", rawProd.id)
            .eq("customer_id", authUser.id)
            .eq("order_id", ord.id)
            .maybeSingle();
          if (!existingRev) {
            eligibleOrderId = ord.id as string;
            break;
          }
        }
      }
    }
  }

  return res.json({
    product: {
      ...rawProd,
      variants: sanitizeProductVariants(rawProd.variants, metaRes.availabilityMap),
      media: !mediaRes.error && mediaRes.data ? mediaRes.data : [],
    },
    reviews,
    reviewSummary: { reviewCount, averageRating },
    eligibleOrderId,
  });
});

storeRouter.post("/products/:slug/reviews", async (req, res, next) => {
  try {
    const authUser = await resolveAuthFromRequest(req);
    if (!authUser) {
      return res.status(401).json({ error: "Please sign in on your Account page to submit a review." });
    }

    const body = reviewCreateSchema.parse(req.body);
    const cfg = getSupabaseConfig();
    const client = cfg.hasServiceRole
      ? createServerSupabaseClient()
      : createAuthedSupabaseClient(authUser.accessToken);

    const { data: prod } = await client
      .from("products")
      .select("id, name, variants:product_variants(id)")
      .eq("slug", req.params.slug)
      .eq("is_active", true)
      .maybeSingle();

    if (!prod) {
      return res.status(404).json({ error: "Product not found." });
    }

    const { data: order } = await client
      .from("orders")
      .select("id, customer_id, status, items:order_items(variant_id)")
      .eq("id", body.orderId)
      .maybeSingle();

    const variantIds = ((prod.variants ?? []) as Array<{ id: string }>).map((v) => v.id);
    const orderItems = ((order?.items ?? []) as Array<{ variant_id: string }>);
    const ownsDelivered =
      Boolean(order) &&
      order?.customer_id === authUser.id &&
      ["DELIVERED", "COMPLETED"].includes(String(order?.status)) &&
      orderItems.some((item) => variantIds.includes(item.variant_id));

    if (!ownsDelivered) {
      return res.status(403).json({
        error: "Reviews can only be submitted for delivered or completed purchases of this item.",
      });
    }

    const { error: insErr } = await client.from("product_reviews").insert({
      product_id: prod.id,
      customer_id: authUser.id,
      order_id: body.orderId,
      author_display_name: authUser.fullName,
      rating: body.rating,
      comment: body.comment,
      status: "PENDING",
    });

    if (insErr) {
      return res.status(400).json({ error: insErr.message });
    }

    return res.status(201).json({
      message: "Thank you! Your review has been submitted and is pending admin moderation.",
    });
  } catch (err) {
    return next(err);
  }
});

storeRouter.post("/quote", async (req, res, next) => {
  try {
    const parsed = quoteSchema.parse(req.body);
    const cfg = getSupabaseConfig();
    if (!cfg.isPublicConfigured) {
      return res.status(503).json({ error: "Store catalog is not configured." });
    }
    const client = cfg.hasServiceRole
      ? createServerSupabaseClient()
      : createPublicSupabaseClient();
    const quote = await evaluateQuoteOnServer(client, parsed);
    return res.json(quote);
  } catch (err) {
    return next(err);
  }
});

storeRouter.post("/checkout", async (req, res, next) => {
  try {
    const parsed = checkoutSchema.parse(req.body);
    const cfg = getSupabaseConfig();
    if (!cfg.isPublicConfigured) {
      return res.status(503).json({ error: "Store backend is not configured." });
    }

    const rzp = getRazorpayConfig();
    if (parsed.paymentMethod === "RAZORPAY_UPI" && (!rzp.isConfigured || !cfg.hasServiceRole)) {
      return res.status(503).json({
        error:
          "Razorpay UPI is not configured on the server yet. Select Cash on Pickup or Cash on Delivery.",
      });
    }

    const authUser = await resolveAuthFromRequest(req);
    const evalClient = cfg.hasServiceRole
      ? createServerSupabaseClient()
      : authUser
        ? createAuthedSupabaseClient(authUser.accessToken)
        : createPublicSupabaseClient();

    const quote = await evaluateQuoteOnServer(evalClient, {
      items: parsed.items,
      couponCode: parsed.couponCode,
      fulfillmentType: parsed.fulfillmentType,
      branchId: parsed.branchId,
      deliveryPostal: parsed.deliveryPostal,
      customerState: parsed.customerState,
      isPartyOrder: parsed.isPartyOrder,
      requestedFor: parsed.requestedFor,
    });

    if (quote.hasUnavailableItems) {
      return res.status(409).json({
        error: "One or more items in your bag changed availability. Review your cart and try again.",
      });
    }
    if (quote.couponError) {
      return res.status(400).json({ error: quote.couponError });
    }
    if (quote.partyLeadError) {
      return res.status(400).json({ error: quote.partyLeadError });
    }
    if (quote.deliveryError) {
      return res.status(400).json({ error: quote.deliveryError });
    }

    const orderNumber = generateOrderNumber();
    const receiptToken = randomBytes(24).toString("hex");
    const receiptTokenHash = sha256Hex(receiptToken);

    const rpcClient = cfg.hasServiceRole
      ? createServerSupabaseClient()
      : authUser
        ? createAuthedSupabaseClient(authUser.accessToken)
        : createPublicSupabaseClient();

    let createdOrder: Record<string, unknown> | null = null;
    let outReceiptToken: string | null = receiptToken;

    const { data: rpcOrder, error: rpcErr } = await rpcClient.rpc("create_customer_order", {
      p_order_number: orderNumber,
      p_customer_id: authUser?.id ?? null,
      p_branch_id: parsed.branchId ?? null,
      p_customer_name: parsed.customerName,
      p_customer_phone: parsed.customerPhone,
      p_customer_email: parsed.customerEmail || authUser?.email || null,
      p_delivery_address:
        parsed.fulfillmentType === "LOCAL_DELIVERY" ? parsed.deliveryAddress ?? null : null,
      p_delivery_postal:
        parsed.fulfillmentType === "LOCAL_DELIVERY" ? parsed.deliveryPostal ?? null : null,
      p_fulfillment_type: parsed.fulfillmentType,
      p_payment_method: parsed.paymentMethod,
      p_is_party_order: parsed.isPartyOrder,
      p_requested_for: parsed.requestedFor ? new Date(parsed.requestedFor).toISOString() : null,
      p_gift_note: parsed.giftNote || null,
      p_coupon_code: quote.couponCodeApplied,
      p_receipt_token_hash: receiptTokenHash,
      p_items: parsed.items,
    });

    if (!rpcErr && Array.isArray(rpcOrder) && rpcOrder[0]) {
      createdOrder = rpcOrder[0] as Record<string, unknown>;
      if (cfg.hasServiceRole && (quote.taxPaise > 0 || quote.deliveryFeePaise > 0 || parsed.customerState)) {
        const svc = createServerSupabaseClient();
        await svc
          .from("orders")
          .update({
            tax_paise: quote.taxPaise,
            delivery_fee_paise: quote.deliveryFeePaise,
            total_paise: quote.totalPaise,
          })
          .eq("id", createdOrder.id);
        createdOrder.tax_paise = quote.taxPaise;
        createdOrder.delivery_fee_paise = quote.deliveryFeePaise;
        createdOrder.total_paise = quote.totalPaise;
      }
    } else if (
      rpcErr &&
      !rpcErr.message.includes("create_customer_order") &&
      !(
        parsed.paymentMethod === "RAZORPAY_UPI" &&
        rpcErr.message.includes("Razorpay UPI gateway activates in Phase 5")
      )
    ) {
      return res.status(400).json({ error: rpcErr.message });
    } else {
      if (!cfg.hasServiceRole) {
        return res.status(503).json({
          error:
            "Apply supabase/migrations/20261205_customer_completion.sql in Supabase SQL Editor (or set SUPABASE_SERVICE_ROLE_KEY in .env) to enable checkout.",
        });
      }

      const hasCompletionCols = Boolean(
        rpcErr?.message.includes("Razorpay UPI gateway activates in Phase 5"),
      );
      const serviceClient = createServerSupabaseClient();
      const orderItems = quote.items.map((item) => ({
        variant_id: item.variantId,
        title_snapshot: `${item.productName} — ${item.variantLabel}`,
        unit_price_paise: item.unitPricePaise,
        quantity: item.quantity,
        line_total_paise: item.lineTotalPaise,
      }));

      const insertPayload: Record<string, unknown> = {
        order_number: orderNumber,
        customer_id: authUser?.id ?? null,
        branch_id: parsed.branchId ?? null,
        customer_name: parsed.customerName,
        customer_phone: parsed.customerPhone,
        customer_email: parsed.customerEmail || authUser?.email || null,
        delivery_address:
          parsed.fulfillmentType === "LOCAL_DELIVERY" ? parsed.deliveryAddress ?? null : null,
        delivery_postal:
          parsed.fulfillmentType === "LOCAL_DELIVERY" ? parsed.deliveryPostal ?? null : null,
        fulfillment_type: parsed.fulfillmentType,
        status: "PLACED",
        payment_method: parsed.paymentMethod,
        payment_status: "PENDING",
        is_party_order: parsed.isPartyOrder,
        requested_for: parsed.requestedFor ? new Date(parsed.requestedFor).toISOString() : null,
        gift_note: parsed.giftNote || null,
        subtotal_paise: quote.subtotalPaise,
        tax_paise: quote.taxPaise,
        delivery_fee_paise: quote.deliveryFeePaise,
        total_paise: quote.totalPaise,
      };
      if (hasCompletionCols) {
        insertPayload.discount_paise = quote.discountPaise;
        insertPayload.coupon_code_snapshot = quote.couponCodeApplied;
        insertPayload.receipt_access_token_hash = receiptTokenHash;
      }

      const { data: insertedOrder, error: orderErr } = await serviceClient
        .from("orders")
        .insert(insertPayload)
        .select(
          "id, order_number, status, fulfillment_type, payment_method, payment_status, subtotal_paise, tax_paise, delivery_fee_paise, total_paise",
        )
        .single();

      if (orderErr || !insertedOrder) {
        return res.status(500).json({ error: "Failed to record order." });
      }

      const { error: itemsErr } = await serviceClient
        .from("order_items")
        .insert(orderItems.map((oi) => ({ ...oi, order_id: insertedOrder.id })));

      if (itemsErr) {
        await serviceClient.from("orders").delete().eq("id", insertedOrder.id);
        return res.status(500).json({ error: "Failed to record order items; order rolled back." });
      }

      const { error: histErr } = await serviceClient.from("order_status_history").insert({
        order_id: insertedOrder.id,
        from_status: null,
        to_status: "PLACED",
        actor_id: authUser?.id ?? null,
        note: "Order placed by customer",
      });

      if (histErr) {
        await serviceClient.from("orders").delete().eq("id", insertedOrder.id);
        return res.status(500).json({ error: "Failed to record initial order status." });
      }

      createdOrder = insertedOrder as Record<string, unknown>;
      outReceiptToken = hasCompletionCols ? receiptToken : null;
    }

    if (parsed.paymentMethod === "RAZORPAY_UPI" && createdOrder) {
      const serviceClient = createServerSupabaseClient();
      const amountPaise = Number(createdOrder.total_paise ?? quote.totalPaise);
      const rzpOrder = await createRazorpayOrder({
        amountPaise,
        currency: "INR",
        receipt: orderNumber,
        notes: {
          orderNumber,
          orderId: String(createdOrder.id),
        },
      });

      const { error: txErr } = await serviceClient.from("payment_transactions").insert({
        order_id: createdOrder.id,
        customer_id: authUser?.id ?? null,
        provider: "razorpay",
        payment_method: "RAZORPAY_UPI",
        provider_order_id: rzpOrder.id,
        amount_paise: amountPaise,
        currency: "INR",
        status: "PENDING",
      });

      if (txErr) {
        return res.status(500).json({
          error:
            "Apply supabase/migrations/20261207_phase5_payments_invoicing.sql before creating Razorpay transactions.",
        });
      }

      return res.status(201).json({
        order: createdOrder,
        receiptToken: outReceiptToken,
        razorpay: {
          keyId: rzp.keyIdPublic,
          orderId: rzpOrder.id,
          amountPaise,
          currency: rzpOrder.currency,
          enabledMethods: rzp.enabledMethods,
        },
      });
    }

    return res.status(201).json({ order: createdOrder, receiptToken: outReceiptToken });
  } catch (err) {
    return next(err);
  }
});

storeRouter.post("/payments/razorpay/verify", async (req, res, next) => {
  try {
    const body = razorpayVerifySchema.parse(req.body);
    const cfg = getSupabaseConfig();
    if (!cfg.hasServiceRole || !getRazorpayConfig().isConfigured) {
      return res.status(503).json({ error: "Razorpay verification is not configured on the server." });
    }

    const authUser = await resolveAuthFromRequest(req);
    const serviceClient = createServerSupabaseClient();

    const { data: order } = await serviceClient
      .from("orders")
      .select("id, order_number, customer_id, status, payment_status, total_paise, receipt_access_token_hash")
      .eq("order_number", body.orderNumber)
      .maybeSingle();

    if (!order) {
      return res.status(404).json({ error: "Order not found." });
    }

    const ownsViaAccount = Boolean(authUser && order.customer_id === authUser.id);
    const tokenHash = order.receipt_access_token_hash as string | null | undefined;
    const ownsViaToken = Boolean(body.receiptToken && tokenHash && sha256Hex(body.receiptToken) === tokenHash);

    if (!ownsViaAccount && !ownsViaToken) {
      return res.status(403).json({ error: "You are not authorized to verify payment for this order." });
    }

    const { data: tx } = await serviceClient
      .from("payment_transactions")
      .select("id, provider_order_id, amount_paise, currency, status")
      .eq("order_id", order.id)
      .eq("provider_order_id", body.razorpayOrderId)
      .maybeSingle();

    if (!tx || !tx.provider_order_id) {
      return res.status(404).json({ error: "Matching Razorpay order attempt was not found." });
    }

    const validSig = verifyRazorpayCheckoutSignature({
      razorpayOrderId: tx.provider_order_id as string,
      razorpayPaymentId: body.razorpayPaymentId,
      razorpaySignature: body.razorpaySignature,
    });

    if (!validSig) {
      return res.status(400).json({ error: "Invalid Razorpay payment signature." });
    }

    const livePayment = await fetchRazorpayPayment(body.razorpayPaymentId);
    if (
      livePayment.order_id !== tx.provider_order_id ||
      livePayment.amount !== tx.amount_paise ||
      livePayment.currency !== tx.currency
    ) {
      return res.status(409).json({
        error: "Razorpay payment amount, currency, or order association did not match.",
      });
    }

    if (livePayment.status === "authorized") {
      await serviceClient
        .from("payment_transactions")
        .update({
          provider_payment_id: livePayment.id,
          provider_signature_verified: true,
          status: "AUTHORIZED",
          verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", tx.id);

      await serviceClient
        .from("orders")
        .update({ payment_status: "AUTHORIZED", updated_at: new Date().toISOString() })
        .eq("id", order.id)
        .eq("payment_status", "PENDING");

      return res.status(202).json({
        verified: false,
        paymentStatus: "AUTHORIZED",
        message: "Payment is authorized and awaiting capture confirmation from Razorpay.",
      });
    }

    if (livePayment.status !== "captured") {
      return res.status(409).json({
        error: `Payment is currently '${livePayment.status}' and cannot be marked paid.`,
      });
    }

    await serviceClient
      .from("payment_transactions")
      .update({
        provider_payment_id: livePayment.id,
        provider_signature_verified: true,
        status: "PAID",
        verified_at: new Date().toISOString(),
        captured_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", tx.id);

    await serviceClient
      .from("orders")
      .update({
        payment_status: "PAID",
        status: order.status === "PLACED" ? "CONFIRMED" : order.status,
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id);

    return res.json({
      verified: true,
      paymentStatus: "PAID",
      orderStatus: order.status === "PLACED" ? "CONFIRMED" : order.status,
    });
  } catch (err) {
    return next(err);
  }
});

storeRouter.get("/orders/:orderNumber", async (req, res) => {
  const cfg = getSupabaseConfig();
  const authUser = await resolveAuthFromRequest(req);
  const rawToken = String(req.headers["x-receipt-token"] ?? req.query.token ?? "").trim();
  const phone = String(req.query.phone ?? "").trim();

  let readClient: SupabaseClient;
  if (cfg.hasServiceRole) {
    readClient = createServerSupabaseClient();
  } else if (authUser) {
    readClient = createAuthedSupabaseClient(authUser.accessToken);
  } else if (rawToken) {
    const publicClient = createPublicSupabaseClient();
    const { data: rpcReceipt, error: rpcErr } = await publicClient.rpc(
      "get_order_receipt_by_token",
      {
        p_order_number: req.params.orderNumber,
        p_token_hash: sha256Hex(rawToken),
      },
    );
    if (!rpcErr && rpcReceipt) {
      return res.json({ order: rpcReceipt });
    }
    return res.status(401).json({
      error: "Invalid receipt access link or missing verification.",
    });
  } else {
    return res.status(401).json({
      error: "Sign in to your Account or open the receipt link returned at checkout.",
    });
  }

  const { data: order } = await readClient
    .from("orders")
    .select(
      "*, branch:branches(name, city), items:order_items(*), statusHistory:order_status_history(to_status, created_at, note)",
    )
    .eq("order_number", req.params.orderNumber)
    .maybeSingle();

  if (!order) {
    return res.status(404).json({ error: "Order not found." });
  }

  const ownsViaAccount = Boolean(authUser && order.customer_id === authUser.id);
  const isAdmin = authUser?.role === "ADMIN";
  const tokenHash = order.receipt_access_token_hash as string | null | undefined;
  const ownsViaToken = Boolean(rawToken && tokenHash && sha256Hex(rawToken) === tokenHash);
  const ownsLegacyViaPhone = Boolean(!tokenHash && phone && phone === order.customer_phone);

  if (!ownsViaAccount && !isAdmin && !ownsViaToken && !ownsLegacyViaPhone) {
    return res.status(401).json({
      error: "Provide your receipt access token or sign in to the ordering account.",
    });
  }

  const safeOrder = { ...order } as Record<string, unknown>;
  delete safeOrder.receipt_access_token_hash;
  return res.json({ order: safeOrder });
});

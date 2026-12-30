import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mapRoleKeysToAppRole, requirePermission, type AuthenticatedRequest } from "../auth.js";
import {
  adminAssignDeliverySchema,
  adminRefundSchema,
  adminStaffAssignSchema,
  adminStaffStatusUpdateSchema,
  branchSchema,
  categorySchema,
  imageUploadSchema,
  inventoryUpdateSchema,
  orderStatusUpdateSchema,
  productSchema,
  productUpdateSchema,
  storeSettingsSchema,
  taxRateSchema,
  variantSchema,
} from "../schemas.js";
import { createServerSupabaseClient, getSupabaseConfig } from "../supabase.js";
import { createRazorpayRefund, getRazorpayConfig } from "../services/razorpay.js";
import {
  assertEffectivePermission,
  getRoleDefaultPermissions,
} from "../../src/modules/auth/permissions.js";
import {
  assertOrderTransition,
  type FulfillmentType,
  type OrderStatus,
} from "../../src/modules/orders/state-machine.js";

export const adminRouter = Router();

function getClient(req: AuthenticatedRequest) {
  return createServerSupabaseClient(req.authUser?.accessToken);
}

async function writeAdminAuditLog(
  supabase: SupabaseClient,
  actorId: string | undefined,
  action: string,
  targetType: string,
  targetId: string | null,
  metadata: Record<string, unknown>,
) {
  if (!actorId) return;
  await supabase.from("audit_logs").insert({
    actor_id: actorId,
    action,
    target_type: targetType,
    target_id: targetId,
    metadata,
  });
}

async function isLastActiveAdmin(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { data: adminRows } = await supabase
    .from("user_roles")
    .select("user_id, roles!inner(key), profiles!inner(is_active)")
    .eq("is_active", true)
    .in("roles.key", ["super_admin", "admin"]);

  const activeAdmins = new Set(
    (adminRows ?? [])
      .filter((r) => (r.profiles as unknown as { is_active?: boolean } | null)?.is_active !== false)
      .map((r) => String(r.user_id)),
  );
  return activeAdmins.size <= 1 && activeAdmins.has(userId);
}

adminRouter.get("/dashboard", requirePermission("catalog:write"), async (req: AuthenticatedRequest, res) => {
  const supabase = getClient(req);
  const [catRes, prodRes, brRes, ordRes, setRes, roleRes, auditRes] = await Promise.all([
    supabase.from("categories").select("*").order("sort_order", { ascending: true }),
    supabase
      .from("products")
      .select("*, category:categories(id, name, slug), variants:product_variants(*, inventory:inventory_items(*))")
      .order("created_at", { ascending: false }),
    supabase.from("branches").select("*").order("is_default", { ascending: false }),
    supabase.from("orders").select("*, items:order_items(*)").order("created_at", { ascending: false }).limit(100),
    supabase.from("store_settings").select("*").eq("id", "default").maybeSingle(),
    supabase
      .from("profiles")
      .select(
        "id, email, full_name, phone, account_type, is_active, staff_profiles(department, status, assigned_branch_id), user_roles(is_active, roles(key, name))",
      )
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("audit_logs")
      .select("id, actor_id, action, target_type, target_id, metadata, created_at")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  if (catRes.error) {
    return res.status(500).json({ error: catRes.error.message });
  }

  let profileRows = roleRes.data;
  if (roleRes.error) {
    const fallbackProfiles = await supabase
      .from("profiles")
      .select(
        "id, email, full_name, phone, account_type, is_active, staff_profiles(department, status), user_roles(is_active, roles(key, name))",
      )
      .order("created_at", { ascending: false })
      .limit(100);
    profileRows = fallbackProfiles.data as typeof roleRes.data;
  }

  const overridesRes = await supabase
    .from("user_permission_overrides")
    .select("user_id, permission, allowed");
  const overrideMap = new Map<string, Array<{ permission: string; allowed: boolean }>>();
  if (!overridesRes.error && Array.isArray(overridesRes.data)) {
    for (const row of overridesRes.data as Array<{ user_id: string; permission: string; allowed: boolean }>) {
      const list = overrideMap.get(row.user_id) ?? [];
      list.push({ permission: row.permission, allowed: row.allowed });
      overrideMap.set(row.user_id, list);
    }
  }

  const rawProfiles = (profileRows ?? []) as Array<Record<string, unknown>>;
  const staffRows = rawProfiles
    .filter((p) => {
      const userRoles =
        (p.user_roles as Array<{ is_active?: boolean; roles?: { key?: string } }> | undefined) ?? [];
      const hasActiveRole = userRoles.some((ur) => ur.is_active !== false && ur.roles?.key);
      return p.account_type === "staff" || hasActiveRole;
    })
    .map((p) => ({
      ...p,
      permission_overrides: overrideMap.get(String(p.id)) ?? [],
    }));

  return res.json({
    categories: catRes.data ?? [],
    products: prodRes.data ?? [],
    branches: brRes.data ?? [],
    orders: ordRes.data ?? [],
    settings: setRes.data ?? null,
    staff: staffRows,
    auditLogs: !auditRes.error && auditRes.data ? auditRes.data : [],
    staffSchemaReady: !auditRes.error && !overridesRes.error,
  });
});

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.resolve(__dirname, "../../public/uploads/products");

adminRouter.post("/upload", requirePermission("catalog:write"), async (req, res, next) => {
  try {
    const body = imageUploadSchema.parse(req.body);
    const buffer = Buffer.from(body.dataBase64, "base64");
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: "Image file must be between 1 byte and 5 MB." });
    }

    const baseSlug =
      path
        .basename(body.filename, path.extname(body.filename))
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "product";
    const ext = EXT_BY_MIME[body.contentType];
    const safeName = `${baseSlug}-${Date.now()}-${randomBytes(3).toString("hex")}.${ext}`;

    if (!process.env.VERCEL) {
      try {
        if (!existsSync(UPLOADS_DIR)) {
          mkdirSync(UPLOADS_DIR, { recursive: true });
        }
        writeFileSync(path.join(UPLOADS_DIR, safeName), buffer);
        return res.status(201).json({ imageUrl: `/uploads/products/${safeName}` });
      } catch (fsErr) {
        const code = (fsErr as NodeJS.ErrnoException | null)?.code;
        if (code !== "EROFS" && code !== "EACCES" && code !== "EPERM") {
          throw fsErr;
        }
      }
    }

    if (buffer.length > 1_500_000) {
      return res.status(400).json({
        error: "On serverless hosting, uploaded images must be 1.5 MB or smaller (or paste an https:// image URL).",
      });
    }
    return res.status(201).json({
      imageUrl: `data:${body.contentType};base64,${buffer.toString("base64")}`,
    });
  } catch (err) {
    return next(err);
  }
});

adminRouter.post("/categories", requirePermission("catalog:write"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = categorySchema.parse(req.body);
    const supabase = getClient(req);
    const { data, error } = await supabase
      .from("categories")
      .insert({
        slug: body.slug,
        name: body.name,
        description: body.description ?? null,
        sort_order: body.sortOrder,
        is_active: body.isActive,
      })
      .select("*")
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ category: data });
  } catch (err) {
    return next(err);
  }
});

adminRouter.post("/products", requirePermission("catalog:write"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = productSchema.parse(req.body);
    const supabase = getClient(req);
    const { data, error } = await supabase
      .from("products")
      .insert({
        category_id: body.categoryId,
        slug: body.slug,
        name: body.name,
        description: body.description ?? null,
        image_url: body.imageUrl ?? null,
        ingredients_text: body.ingredientsText ?? null,
        allergen_text: body.allergenText ?? null,
        nutrition_json: body.nutritionJson ?? null,
        is_seasonal: body.isSeasonal,
        is_featured: body.isFeatured,
        is_party_eligible: body.isPartyEligible,
        is_placeholder: body.isPlaceholder,
        is_active: body.isActive,
      })
      .select("*")
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ product: data });
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch("/products/:id", requirePermission("catalog:write"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = productUpdateSchema.parse(req.body);
    const supabase = getClient(req);
    const updates: Record<string, unknown> = {};
    if (body.isSeasonal !== undefined) updates.is_seasonal = body.isSeasonal;
    if (body.isFeatured !== undefined) updates.is_featured = body.isFeatured;
    if (body.isPartyEligible !== undefined) updates.is_party_eligible = body.isPartyEligible;
    if (body.isActive !== undefined) updates.is_active = body.isActive;
    if (body.name !== undefined) updates.name = body.name;
    if (body.description !== undefined) updates.description = body.description;
    if (body.imageUrl !== undefined) updates.image_url = body.imageUrl;

    const { data, error } = await supabase
      .from("products")
      .update(updates)
      .eq("id", req.params.id)
      .select("*")
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.json({ product: data });
  } catch (err) {
    return next(err);
  }
});

adminRouter.post("/variants", requirePermission("catalog:write"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = variantSchema.parse(req.body);
    const supabase = getClient(req);
    const { data, error } = await supabase
      .from("product_variants")
      .insert({
        product_id: body.productId,
        sku: body.sku,
        label: body.label,
        unit_type: body.unitType,
        price_paise: body.pricePaise,
        tax_category_code: body.taxCategoryCode ?? null,
        is_active: body.isActive,
      })
      .select("*")
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ variant: data });
  } catch (err) {
    return next(err);
  }
});

adminRouter.put("/inventory", requirePermission("catalog:write"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = inventoryUpdateSchema.parse(req.body);
    const supabase = getClient(req);
    const { data, error } = await supabase
      .from("inventory_items")
      .upsert(
        {
          variant_id: body.variantId,
          branch_id: body.branchId,
          stock_qty: body.stockQty,
          is_available: body.isAvailable,
        },
        { onConflict: "variant_id,branch_id" },
      )
      .select("*")
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.json({ inventory: data });
  } catch (err) {
    return next(err);
  }
});

adminRouter.post("/branches", requirePermission("settings:write"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = branchSchema.parse(req.body);
    const supabase = getClient(req);
    if (body.isDefault) {
      await supabase.from("branches").update({ is_default: false }).eq("is_default", true);
    }
    const { data, error } = await supabase
      .from("branches")
      .insert({
        code: body.code,
        name: body.name,
        address_line1: body.addressLine1 ?? null,
        city: body.city ?? null,
        postal_code: body.postalCode ?? null,
        is_default: body.isDefault,
        is_active: body.isActive,
      })
      .select("*")
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ branch: data });
  } catch (err) {
    return next(err);
  }
});

adminRouter.put("/settings", requirePermission("settings:write"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = storeSettingsSchema.parse(req.body);
    const supabase = getClient(req);
    const { data, error } = await supabase
      .from("store_settings")
      .upsert({
        id: "default",
        city: body.city ?? null,
        country: body.country ?? null,
        legal_business_name: body.legalBusinessName ?? null,
        gstin: body.gstin ?? null,
        is_gst_registered: body.isGstRegistered ?? null,
        pricing_tax_mode: body.pricingTaxMode,
        party_order_min_lead_hrs: body.partyOrderMinLeadHrs ?? null,
      })
      .select("*")
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.json({ settings: data });
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch("/orders/:id/status", requirePermission("orders:update_prep_status"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = orderStatusUpdateSchema.parse(req.body);
    if (body.deliveryStaffId !== undefined) {
      assertEffectivePermission(req.authUser?.effectivePermissions, "orders:assign_delivery");
    }

    const supabase = getClient(req);

    const { data: existing, error: findErr } = await supabase
      .from("orders")
      .select("id, order_number, status, fulfillment_type")
      .eq("id", String(req.params.id))
      .single();

    if (findErr || !existing) {
      return res.status(404).json({ error: "Order not found." });
    }

    if (body.expectedFromStatus && existing.status !== body.expectedFromStatus) {
      return res.status(409).json({
        error: `Order #${existing.order_number} already moved to ${existing.status}. Refresh and try again.`,
      });
    }

    assertOrderTransition(
      existing.status as OrderStatus,
      body.toStatus,
      existing.fulfillment_type as FulfillmentType,
    );

    const { data: updated, error: updErr } = await supabase
      .from("orders")
      .update({
        status: body.toStatus,
        ...(body.deliveryStaffId !== undefined ? { delivery_staff_id: body.deliveryStaffId } : {}),
      })
      .eq("id", String(req.params.id))
      .select("*")
      .single();

    if (updErr) return res.status(400).json({ error: updErr.message });

    const { error: histErr } = await supabase.from("order_status_history").insert({
      order_id: existing.id,
      from_status: existing.status,
      to_status: body.toStatus,
      actor_id: req.authUser?.id ?? null,
      note: body.note ?? null,
    });
    if (histErr) {
      return res.status(500).json({ error: "Order updated, but history write failed." });
    }

    await writeAdminAuditLog(supabase, req.authUser?.id, "ADMIN_ORDER_STATUS", "order", existing.id, {
      order_number: existing.order_number,
      from: existing.status,
      to: body.toStatus,
    });

    return res.json({ order: updated });
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch(
  "/orders/:id/assign-delivery",
  requirePermission("orders:assign_delivery"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = adminAssignDeliverySchema.parse(req.body);
      const supabase = getClient(req);

      const { data: order, error: ordErr } = await supabase
        .from("orders")
        .select("id, order_number, fulfillment_type, delivery_staff_id")
        .eq("id", String(req.params.id))
        .maybeSingle();

      if (ordErr || !order) {
        return res.status(404).json({ error: "Order not found." });
      }
      if (order.fulfillment_type !== "LOCAL_DELIVERY") {
        return res.status(400).json({ error: "Delivery staff can only be assigned to local delivery orders." });
      }

      if (body.deliveryStaffId) {
        const { data: targetProfile } = await supabase
          .from("profiles")
          .select("id, is_active, staff_profiles(status), user_roles(is_active, roles(key, is_active))")
          .eq("id", body.deliveryStaffId)
          .maybeSingle();

        const staffRow = targetProfile?.staff_profiles as unknown as { status?: string } | null;
        const userRoles = (targetProfile?.user_roles ?? []) as Array<{
          is_active?: boolean;
          roles?: { key?: string; is_active?: boolean };
        }>;
        const hasDeliveryRole = userRoles.some(
          (ur) =>
            ur.is_active !== false &&
            ur.roles?.is_active !== false &&
            ["delivery_staff", "admin", "super_admin"].includes(String(ur.roles?.key ?? "").toLowerCase()),
        );

        if (
          !targetProfile ||
          targetProfile.is_active === false ||
          (staffRow && staffRow.status !== "active") ||
          !hasDeliveryRole
        ) {
          return res.status(400).json({ error: "Selected user is not an active Delivery Staff account." });
        }
      }

      const { data: updated, error: updErr } = await supabase
        .from("orders")
        .update({ delivery_staff_id: body.deliveryStaffId })
        .eq("id", order.id)
        .select("id, order_number, delivery_staff_id")
        .single();

      if (updErr) return res.status(400).json({ error: updErr.message });

      await writeAdminAuditLog(supabase, req.authUser?.id, "DELIVERY_STAFF_ASSIGNED", "order", order.id, {
        order_number: order.order_number,
        delivery_staff_id: body.deliveryStaffId,
      });

      return res.json({ order: updated });
    } catch (err) {
      return next(err);
    }
  },
);

adminRouter.post("/staff", requirePermission("staff:manage"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = adminStaffAssignSchema.parse(req.body);
    const supabase = getClient(req);
    const cfg = getSupabaseConfig();
    const normalizedEmail = body.email.toLowerCase();

    const { data: existingProfile } = await supabase
      .from("profiles")
      .select("id, email, full_name, is_active, staff_profiles(status), user_roles(is_active, roles(key))")
      .eq("email", normalizedEmail)
      .maybeSingle();

    let targetUserId = existingProfile?.id as string | undefined;
    let ensuredByRpc = false;
    let invited = false;

    if (existingProfile) {
      const existingStaffRow = Array.isArray(existingProfile.staff_profiles)
        ? existingProfile.staff_profiles[0]
        : existingProfile.staff_profiles;
      const activeRoles = ((existingProfile.user_roles ?? []) as Array<{
        is_active?: boolean;
        roles?: { key?: string };
      }>)
        .filter((ur) => ur.is_active !== false && ur.roles?.key)
        .map((ur) => String(ur.roles?.key));

      if (
        existingProfile.id !== req.authUser?.id &&
        activeRoles.length > 0 &&
        existingStaffRow?.status !== "removed"
      ) {
        return res.status(409).json({
          error: `${normalizedEmail} already has an assigned staff role (${activeRoles.join(", ")}). Update or manage them in the Staff Accounts list below.`,
        });
      }
    }

    if (!targetUserId) {
      const { data: ensuredId, error: ensureErr } = await supabase.rpc(
        "admin_ensure_profile_for_email",
        {
          p_email: normalizedEmail,
          p_full_name: body.fullName ?? null,
        },
      );
      if (!ensureErr && typeof ensuredId === "string" && ensuredId) {
        targetUserId = ensuredId;
        ensuredByRpc = true;
      }
    }

    if (!targetUserId) {
      if (!body.inviteIfMissing || !cfg.hasServiceRole) {
        return res.status(400).json({
          error:
            "User email not found in profiles. Ask the staff member to sign up once on /account (with email confirmed), or set SUPABASE_SERVICE_ROLE_KEY in .env to send email invitations.",
        });
      }
      const serviceClient = createServerSupabaseClient();
      const { data: inviteData, error: inviteErr } = await serviceClient.auth.admin.inviteUserByEmail(
        normalizedEmail,
        {
          data: { full_name: body.fullName ?? normalizedEmail.split("@")[0] },
        },
      );
      if (inviteErr || !inviteData.user) {
        return res.status(400).json({ error: inviteErr?.message ?? "Failed to invite staff user." });
      }
      targetUserId = inviteData.user.id;
      invited = true;
    }

    if (targetUserId === req.authUser?.id) {
      return res.status(400).json({ error: "Administrators cannot reassign their own role." });
    }

    const { data: roleRow, error: roleLookupErr } = await supabase
      .from("roles")
      .select("id, key")
      .eq("key", body.roleKey)
      .single();
    if (roleLookupErr || !roleRow) {
      return res.status(400).json({ error: `Role ${body.roleKey} not found.` });
    }

    const nextFullName = body.fullName ?? existingProfile?.full_name ?? normalizedEmail.split("@")[0];
    let profErr: { message: string } | null = null;
    if ((existingProfile || ensuredByRpc) && !invited) {
      const { error } = await supabase
        .from("profiles")
        .update({
          full_name: nextFullName,
          account_type: "staff",
          is_active: true,
        })
        .eq("id", targetUserId);
      profErr = error;
    } else {
      const profileWriter = cfg.hasServiceRole ? createServerSupabaseClient() : supabase;
      const { error } = await profileWriter.from("profiles").upsert({
        id: targetUserId,
        email: normalizedEmail,
        full_name: nextFullName,
        account_type: "staff",
        is_active: true,
      });
      profErr = error;
    }
    if (profErr) return res.status(400).json({ error: profErr.message });

    const staffPayload: Record<string, unknown> = {
      user_id: targetUserId,
      department: body.department ?? null,
      status: "active",
    };
    if (body.assignedBranchId !== undefined) {
      staffPayload.assigned_branch_id = body.assignedBranchId;
    }
    let { error: staffErr } = await supabase.from("staff_profiles").upsert(staffPayload);
    if (staffErr && staffPayload.assigned_branch_id !== undefined) {
      delete staffPayload.assigned_branch_id;
      ({ error: staffErr } = await supabase.from("staff_profiles").upsert(staffPayload));
    }
    if (staffErr) return res.status(400).json({ error: staffErr.message });

    await supabase.from("user_roles").update({ is_active: false }).eq("user_id", targetUserId);
    const { error: urErr } = await supabase
      .from("user_roles")
      .upsert({ user_id: targetUserId, role_id: roleRow.id, is_active: true });
    if (urErr) return res.status(400).json({ error: urErr.message });

    await writeAdminAuditLog(supabase, req.authUser?.id, "STAFF_ASSIGNED", "staff", targetUserId, {
      email: normalizedEmail,
      roleKey: body.roleKey,
      invited,
    });

    return res.status(invited ? 201 : 200).json({
      userId: targetUserId,
      roleKey: body.roleKey,
      invited,
      message: invited
        ? `Invited ${normalizedEmail} and assigned ${body.roleKey}.`
        : `Assigned ${body.roleKey} to ${normalizedEmail}.`,
    });
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch("/staff/:userId", requirePermission("staff:manage"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = String(req.params.userId);
    if (userId === req.authUser?.id) {
      return res.status(400).json({
        error: "You cannot suspend, deactivate, or change roles on your own account.",
      });
    }

    const body = adminStaffStatusUpdateSchema.parse(req.body);
    const supabase = getClient(req);

    const { data: targetProfile } = await supabase
      .from("profiles")
      .select("id, email, is_active, user_roles(is_active, roles(key))")
      .eq("id", userId)
      .maybeSingle();

    if (!targetProfile) {
      return res.status(404).json({ error: "Staff account not found." });
    }

    const targetRoleKeys = ((targetProfile.user_roles ?? []) as Array<{ is_active?: boolean; roles?: { key?: string } }>)
      .filter((ur) => ur.is_active !== false && ur.roles?.key)
      .map((ur) => String(ur.roles?.key));
    const currentlyAdmin = mapRoleKeysToAppRole(targetRoleKeys) === "ADMIN";
    const removesAdmin =
      currentlyAdmin &&
      (body.isActive === false ||
        body.staffStatus === "suspended" ||
        (body.roleKey !== undefined && !["super_admin", "admin"].includes(body.roleKey)));

    if (removesAdmin && (await isLastActiveAdmin(supabase, userId))) {
      return res.status(409).json({
        error: "Cannot suspend or downgrade the last active Administrator.",
      });
    }

    if (body.isActive !== undefined) {
      const { error: updProfErr } = await supabase
        .from("profiles")
        .update({ is_active: body.isActive })
        .eq("id", userId);
      if (updProfErr) return res.status(400).json({ error: updProfErr.message });
    }

    if (body.staffStatus !== undefined || body.department !== undefined || body.assignedBranchId !== undefined) {
      const staffPatch: Record<string, unknown> = { user_id: userId };
      if (body.staffStatus !== undefined) staffPatch.status = body.staffStatus;
      if (body.department !== undefined) staffPatch.department = body.department;
      if (body.assignedBranchId !== undefined) staffPatch.assigned_branch_id = body.assignedBranchId;
      let { error: stErr } = await supabase.from("staff_profiles").upsert(staffPatch);
      if (stErr && staffPatch.assigned_branch_id !== undefined) {
        delete staffPatch.assigned_branch_id;
        ({ error: stErr } = await supabase.from("staff_profiles").upsert(staffPatch));
      }
      if (stErr) return res.status(400).json({ error: stErr.message });
    }

    let nextAppRole = mapRoleKeysToAppRole(targetRoleKeys);
    if (body.roleKey) {
      const { data: roleRow } = await supabase
        .from("roles")
        .select("id, key")
        .eq("key", body.roleKey)
        .single();
      if (!roleRow) return res.status(400).json({ error: "Invalid role key." });
      await supabase.from("user_roles").update({ is_active: false }).eq("user_id", userId);
      const { error: urErr } = await supabase
        .from("user_roles")
        .upsert({ user_id: userId, role_id: roleRow.id, is_active: true });
      if (urErr) return res.status(400).json({ error: urErr.message });
      nextAppRole = mapRoleKeysToAppRole([body.roleKey]);
    }

    if (body.permissionOverrides) {
      const allowedCeiling = new Set<string>(getRoleDefaultPermissions(nextAppRole));
      for (const ov of body.permissionOverrides) {
        if (!allowedCeiling.has(ov.permission)) {
          return res.status(403).json({
            error: `Permission "${ov.permission}" exceeds the ${nextAppRole} role ceiling.`,
          });
        }
      }
      const { error: delOvErr } = await supabase
        .from("user_permission_overrides")
        .delete()
        .eq("user_id", userId);
      if (delOvErr) {
        return res.status(503).json({
          error:
            "Permission overrides require applying supabase/migrations/20261205_staff_panel.sql in Supabase SQL Editor.",
        });
      }
      if (body.permissionOverrides.length > 0) {
        const { error: ovErr } = await supabase.from("user_permission_overrides").insert(
          body.permissionOverrides.map((ov) => ({
            user_id: userId,
            permission: ov.permission,
            allowed: ov.allowed,
            updated_by: req.authUser?.id ?? null,
          })),
        );
        if (ovErr) {
          return res.status(503).json({
            error: "Could not save permission overrides. Verify supabase/migrations/20261205_staff_panel.sql is applied.",
          });
        }
      }
    }

    await writeAdminAuditLog(supabase, req.authUser?.id, "STAFF_UPDATED", "staff", userId, {
      email: targetProfile.email,
      roleKey: body.roleKey,
      staffStatus: body.staffStatus,
      isActive: body.isActive,
      assignedBranchId: body.assignedBranchId,
      overridesCount: body.permissionOverrides?.length,
    });

    return res.json({ updated: true, userId });
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete("/staff/:userId", requirePermission("staff:manage"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = String(req.params.userId);
    if (userId === req.authUser?.id) {
      return res.status(400).json({
        error: "You cannot remove your own administrator access.",
      });
    }

    const supabase = getClient(req);
    const { data: targetProfile } = await supabase
      .from("profiles")
      .select("id, email, user_roles(is_active, roles(key))")
      .eq("id", userId)
      .maybeSingle();

    if (!targetProfile) {
      return res.status(404).json({ error: "Staff account not found." });
    }

    const activeRoles = ((targetProfile.user_roles ?? []) as Array<{ is_active?: boolean; roles?: { key?: string } }>)
      .filter((ur) => ur.is_active !== false && ur.roles?.key)
      .map((ur) => String(ur.roles?.key));

    if (mapRoleKeysToAppRole(activeRoles) === "ADMIN" && (await isLastActiveAdmin(supabase, userId))) {
      return res.status(409).json({
        error: "Cannot remove the last active Administrator.",
      });
    }

    const { error: urDeactErr } = await supabase
      .from("user_roles")
      .update({ is_active: false })
      .eq("user_id", userId);
    if (urDeactErr) return res.status(400).json({ error: urDeactErr.message });

    await supabase.from("user_permission_overrides").delete().eq("user_id", userId);

    const staffRemovePatch: Record<string, unknown> = {
      user_id: userId,
      status: "removed",
      assigned_branch_id: null,
    };
    let { error: spErr } = await supabase.from("staff_profiles").upsert(staffRemovePatch);
    if (spErr) {
      delete staffRemovePatch.assigned_branch_id;
      ({ error: spErr } = await supabase.from("staff_profiles").upsert(staffRemovePatch));
    }
    if (spErr) return res.status(400).json({ error: spErr.message });

    await supabase
      .from("profiles")
      .update({ account_type: "customer", is_active: true })
      .eq("id", userId);

    await writeAdminAuditLog(supabase, req.authUser?.id, "STAFF_REMOVED", "staff", userId, {
      email: targetProfile.email,
      previousRoles: activeRoles,
    });

    return res.json({
      removed: true,
      userId,
      message: "Staff access revoked. Historical orders and audit logs remain preserved.",
    });
  } catch (err) {
    return next(err);
  }
});

adminRouter.get("/payments", requirePermission("orders:read_all"), async (req: AuthenticatedRequest, res) => {
  const supabase = getClient(req);
  const rzp = getRazorpayConfig();

  const [txRes, refundRes] = await Promise.all([
    supabase
      .from("payment_transactions")
      .select(
        "id, order_id, customer_id, provider, payment_method, provider_order_id, provider_payment_id, amount_paise, currency, status, verified_at, captured_at, created_at, order:orders(order_number, customer_name, customer_phone), refunds:payment_refunds(id, provider_refund_id, amount_paise, reason, status, created_at)",
      )
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("payment_refunds").select("id, status").limit(1),
  ]);

  if (txRes.error) {
    return res.json({
      paymentsSchemaReady: false,
      razorpayConfig: {
        isConfigured: rzp.isConfigured,
        isLiveMode: rzp.isLiveMode,
        keyIdMasked: rzp.keyIdMasked,
        hasWebhookSecret: rzp.hasWebhookSecret,
        enabledMethods: rzp.enabledMethods,
      },
      transactions: [],
    });
  }

  const maskedTransactions = (txRes.data ?? []).map((tx) => {
    const orderObj = Array.isArray(tx.order) ? tx.order[0] : tx.order;
    const phone = typeof orderObj?.customer_phone === "string" ? orderObj.customer_phone : "";
    const maskedPhone = phone.length >= 4 ? `***${phone.slice(-4)}` : "";
    return {
      ...tx,
      order: orderObj
        ? {
            order_number: orderObj.order_number,
            customer_name: orderObj.customer_name,
            customer_phone_masked: maskedPhone,
          }
        : null,
    };
  });

  return res.json({
    paymentsSchemaReady: !refundRes.error,
    razorpayConfig: {
      isConfigured: rzp.isConfigured,
      isLiveMode: rzp.isLiveMode,
      keyIdMasked: rzp.keyIdMasked,
      hasWebhookSecret: rzp.hasWebhookSecret,
      enabledMethods: rzp.enabledMethods,
    },
    transactions: maskedTransactions,
  });
});

adminRouter.post(
  "/payments/:transactionId/refund",
  requirePermission("payments:refund"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = adminRefundSchema.parse(req.body);
      const rzp = getRazorpayConfig();
      if (!rzp.isConfigured) {
        return res.status(503).json({ error: "Razorpay credentials are not configured on the server." });
      }

      const supabase = getClient(req);
      const { data: existingIdem } = await supabase
        .from("payment_refunds")
        .select("*")
        .eq("idempotency_key", body.idempotencyKey)
        .maybeSingle();

      if (existingIdem) {
        return res.json({ refund: existingIdem, deduplicated: true });
      }

      const { data: tx } = await supabase
        .from("payment_transactions")
        .select("id, order_id, provider, provider_payment_id, amount_paise, status")
        .eq("id", req.params.transactionId)
        .maybeSingle();

      if (!tx) {
        return res.status(404).json({ error: "Payment transaction not found." });
      }
      if (tx.provider !== "razorpay" || !tx.provider_payment_id) {
        return res.status(400).json({ error: "Only verified Razorpay payments can be refunded here." });
      }
      if (tx.status !== "PAID" && tx.status !== "PARTIALLY_REFUNDED") {
        return res.status(409).json({ error: `Cannot refund payment in status '${tx.status}'.` });
      }

      const { data: priorRefunds } = await supabase
        .from("payment_refunds")
        .select("amount_paise, status")
        .eq("payment_transaction_id", tx.id)
        .in("status", ["PENDING", "PROCESSED"]);

      const alreadyCommitted = (priorRefunds ?? []).reduce(
        (sum, r) => sum + ((r.amount_paise as number) ?? 0),
        0,
      );
      const remainingPaise = (tx.amount_paise as number) - alreadyCommitted;
      const refundAmountPaise = body.amountPaise ?? remainingPaise;

      if (refundAmountPaise <= 0 || refundAmountPaise > remainingPaise) {
        return res.status(400).json({
          error: `Requested refund exceeds remaining refundable balance (${remainingPaise} paise).`,
        });
      }

      const rzpRefund = await createRazorpayRefund({
        paymentId: tx.provider_payment_id as string,
        amountPaise: refundAmountPaise,
        notes: {
          reason: body.reason,
          actorId: req.authUser?.id ?? "admin",
        },
      });

      const refundStatus = rzpRefund.status === "processed" ? "PROCESSED" : "PENDING";
      const { data: insertedRefund, error: refErr } = await supabase
        .from("payment_refunds")
        .insert({
          payment_transaction_id: tx.id,
          order_id: tx.order_id,
          provider_refund_id: rzpRefund.id,
          idempotency_key: body.idempotencyKey,
          amount_paise: refundAmountPaise,
          reason: body.reason,
          status: refundStatus,
          actor_id: req.authUser?.id ?? null,
        })
        .select("*")
        .single();

      if (refErr) {
        return res.status(500).json({ error: refErr.message });
      }

      if (refundStatus === "PROCESSED") {
        const isFull = alreadyCommitted + refundAmountPaise >= (tx.amount_paise as number);
        await supabase
          .from("payment_transactions")
          .update({
            status: isFull ? "REFUNDED" : "PARTIALLY_REFUNDED",
            updated_at: new Date().toISOString(),
          })
          .eq("id", tx.id);

        if (isFull) {
          await supabase
            .from("orders")
            .update({ payment_status: "REFUNDED", updated_at: new Date().toISOString() })
            .eq("id", tx.order_id);
        }
      }

      await writeAdminAuditLog(supabase, req.authUser?.id, "PAYMENT_REFUND_REQUESTED", "payment", tx.id, {
        refundId: rzpRefund.id,
        amountPaise: refundAmountPaise,
        status: refundStatus,
      });

      return res.status(201).json({ refund: insertedRefund });
    } catch (err) {
      return next(err);
    }
  },
);

adminRouter.get("/tax-rates", requirePermission("settings:write"), async (req: AuthenticatedRequest, res) => {
  const supabase = getClient(req);
  const { data, error } = await supabase
    .from("tax_rates")
    .select("*")
    .order("rate_bps", { ascending: true });
  if (error) {
    return res.json({ taxRatesSchemaReady: false, taxRates: [] });
  }
  return res.json({ taxRatesSchemaReady: true, taxRates: data ?? [] });
});

adminRouter.post("/tax-rates", requirePermission("settings:write"), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = taxRateSchema.parse(req.body);
    const supabase = getClient(req);
    const { data, error } = await supabase
      .from("tax_rates")
      .upsert(
        {
          code: body.code.toUpperCase(),
          description: body.description,
          hsn_sac_code: body.hsnSacCode ?? null,
          rate_bps: body.rateBps,
          is_exempt: body.isExempt,
          is_active: body.isActive,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "code" },
      )
      .select("*")
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ taxRate: data });
  } catch (err) {
    return next(err);
  }
});

adminRouter.get("/reviews", requirePermission("catalog:write"), async (req: AuthenticatedRequest, res) => {
  const supabase = getClient(req);
  const { data, error } = await supabase
    .from("product_reviews")
    .select("id, product_id, order_id, author_display_name, rating, comment, status, created_at, product:products(name, slug)")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    return res.json({ reviewsSchemaReady: false, reviews: [] });
  }
  return res.json({ reviewsSchemaReady: true, reviews: data ?? [] });
});

adminRouter.patch("/reviews/:reviewId", requirePermission("catalog:write"), async (req: AuthenticatedRequest, res) => {
  const status = String(req.body?.status ?? "").toUpperCase();
  if (status !== "APPROVED" && status !== "REJECTED" && status !== "PENDING") {
    return res.status(400).json({ error: "Status must be APPROVED, REJECTED, or PENDING." });
  }
  const supabase = getClient(req);
  const reviewId = String(req.params.reviewId);
  const { data, error } = await supabase
    .from("product_reviews")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", reviewId)
    .select("id, status")
    .single();

  if (error) return res.status(400).json({ error: error.message });
  await writeAdminAuditLog(supabase, req.authUser?.id, "REVIEW_MODERATED", "review", reviewId, {
    status,
  });
  return res.json({ review: data });
});

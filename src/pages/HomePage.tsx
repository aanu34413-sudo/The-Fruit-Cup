import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarHeart, Gift, Heart, Leaf, MapPin, Search, ShoppingBag, Sparkles, Star, Utensils } from "lucide-react";
import { CONFIRMED_CATEGORIES, PHASE1_PLACEHOLDER_ITEMS } from "@/modules/catalog/placeholders";
import { Reveal } from "@/components/Reveal";
import { useCart } from "@/context/CartContext";
import { useProductLikes } from "@/hooks/useProductLikes";
import { formatPaise } from "@/utils/currency";
import { supabase } from "@/utils/supabase";

interface PublicVariant {
  id: string;
  sku: string;
  label: string;
  unit_type: string;
  price_paise: number;
  is_active: boolean;
  inStock?: boolean;
  inventory?: Array<{ stock_qty: number; is_available: boolean }>;
}

interface PublicOffer {
  id: string;
  code: string;
  title: string;
  description: string | null;
  discount_type: "PERCENT" | "FLAT_PAISE";
  discount_value: number;
  min_subtotal_paise: number;
}

function getMinActivePricePaise(product: PublicProduct): number {
  const activePrices = (product.variants ?? [])
    .filter((v) => v.is_active)
    .map((v) => v.price_paise);
  return activePrices.length > 0 ? Math.min(...activePrices) : 0;
}

interface PublicProduct {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  image_url: string | null;
  ingredients_text: string | null;
  is_seasonal: boolean;
  is_party_eligible: boolean;
  reviewCount?: number;
  averageRating?: number | null;
  category: { id: string; slug: string; name: string };
  variants: PublicVariant[];
}

interface PublicCategory {
  id: string;
  slug: string;
  name: string;
}

export function HomePage() {
  const { addItem } = useCart();
  const { likedIds, toggleLike } = useProductLikes();
  const [loading, setLoading] = useState(true);
  const [databaseConnected, setDatabaseConnected] = useState(false);
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [offers, setOffers] = useState<PublicOffer[]>([]);
  const [city, setCity] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState(false);

  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [seasonalOnly, setSeasonalOnly] = useState(false);
  const [partyOnly, setPartyOnly] = useState(false);
  const [likedOnly, setLikedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"featured" | "price_asc" | "price_desc">("featured");
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadCatalogFallbackFromSupabase(): Promise<boolean> {
      if (!supabase) return false;
      const [catRes, prodRes, availRes, setRes, offerRes] = await Promise.all([
        supabase
          .from("categories")
          .select("id, slug, name")
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        supabase
          .from("products")
          .select(
            "id, slug, name, description, image_url, ingredients_text, is_seasonal, is_party_eligible, category:categories(id, slug, name), variants:product_variants(id, sku, label, unit_type, price_paise, is_active)",
          )
          .eq("is_active", true)
          .eq("is_placeholder", false)
          .order("is_featured", { ascending: false }),
        supabase.rpc("get_public_variant_availability"),
        supabase.rpc("get_public_store_settings"),
        supabase
          .from("coupons")
          .select("id, code, title, description, discount_type, discount_value, min_subtotal_paise, ends_at")
          .eq("is_public", true)
          .eq("is_active", true)
          .order("created_at", { ascending: false }),
      ]);

      if (cancelled || catRes.error || prodRes.error) return false;

      const availabilityMap = new Map<string, boolean>();
      if (!availRes.error && Array.isArray(availRes.data)) {
        for (const row of availRes.data as Array<{ variant_id: string; in_stock: boolean }>) {
          availabilityMap.set(row.variant_id, Boolean(row.in_stock));
        }
      }

      const hydratedProducts = ((prodRes.data ?? []) as unknown as PublicProduct[]).map((prod) => ({
        ...prod,
        variants: (prod.variants ?? []).map((v) => ({
          ...v,
          inStock: availabilityMap.has(v.id) ? Boolean(availabilityMap.get(v.id)) : true,
        })),
      }));

      const now = Date.now();
      const activeOffers = ((offerRes.data ?? []) as Array<PublicOffer & { ends_at?: string | null }>).filter(
        (offer) => !offer.ends_at || new Date(offer.ends_at).getTime() >= now,
      );

      const firstSettings =
        !setRes.error && Array.isArray(setRes.data) && setRes.data[0]
          ? (setRes.data[0] as { city?: string | null })
          : null;

      setCatalogError(false);
      setDatabaseConnected(true);
      setCategories((catRes.data ?? []) as PublicCategory[]);
      setProducts(hydratedProducts);
      setOffers(activeOffers);
      setCity(firstSettings?.city ?? null);
      return true;
    }

    fetch("/api/store/catalog")
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load catalog");
        return r.json();
      })
      .then(async (data: {
        databaseConnected?: boolean;
        categories?: PublicCategory[];
        products?: PublicProduct[];
        offers?: PublicOffer[];
        settings?: { city?: string | null } | null;
      }) => {
        if (cancelled) return;
        if (!data.databaseConnected && (await loadCatalogFallbackFromSupabase())) {
          return;
        }
        setCatalogError(false);
        setDatabaseConnected(Boolean(data.databaseConnected));
        setCategories(data.categories ?? []);
        setProducts(data.products ?? []);
        setOffers(data.offers ?? []);
        setCity(data.settings?.city ?? null);
      })
      .catch(async () => {
        if (cancelled) return;
        const ok = await loadCatalogFallbackFromSupabase().catch(() => false);
        if (!cancelled && !ok) {
          setDatabaseConnected(false);
          setCatalogError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = products.filter((p) => {
      if (selectedCategory !== "all" && p.category?.slug !== selectedCategory) return false;
      if (seasonalOnly && !p.is_seasonal) return false;
      if (partyOnly && !p.is_party_eligible) return false;
      if (likedOnly && !likedIds.has(p.id)) return false;
      if (q) {
        const hay = `${p.name} ${p.description ?? ""} ${p.ingredients_text ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "price_asc") {
      return [...list].sort((a, b) => getMinActivePricePaise(a) - getMinActivePricePaise(b));
    }
    if (sortBy === "price_desc") {
      return [...list].sort((a, b) => getMinActivePricePaise(b) - getMinActivePricePaise(a));
    }
    return list;
  }, [products, query, selectedCategory, seasonalOnly, partyOnly, likedOnly, likedIds, sortBy]);

  async function handleSaveWishlist(product: PublicProduct) {
    const msg = await toggleLike(product.id, product.name);
    setStatusMessage(msg);
  }

  const showLiveCatalog = databaseConnected && products.length > 0;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
      {/* Editorial Hero */}
      <section
        aria-labelledby="hero-heading"
        className="relative grid items-center gap-8 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 shadow-[var(--shadow-card)] sm:p-12 lg:grid-cols-12"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[radial-gradient(circle,rgba(201,161,91,0.18),transparent_70%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(58,74,51,0.12),transparent_70%)]"
        />

        <div className="relative space-y-5 lg:col-span-7">
          <div className="animate-fade-up flex flex-wrap items-center gap-3">
            <span className="font-script text-2xl text-[var(--gold-700)] sm:text-3xl">
              Freshly Crafted Daily
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gold-500)]/40 bg-[var(--surface-subtle)] px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-green-900)]">
              <Leaf className="h-3.5 w-3.5 text-[var(--gold-700)]" aria-hidden="true" />
              Online &amp; Local Shop Ordering
            </span>
          </div>

          <h1
            id="hero-heading"
            style={{ animationDelay: "90ms" }}
            className="animate-fade-up font-serif text-4xl font-semibold leading-[1.06] tracking-[-0.02em] text-[var(--brand-green-900)] sm:text-5xl lg:text-[54px]"
          >
            Fresh fruit cups, dry fruits, parfaits &amp; drinks — crafted for easy browsing.
          </h1>

          <p
            style={{ animationDelay: "180ms" }}
            className="animate-fade-up max-w-2xl text-base leading-relaxed text-[var(--ink-secondary)] sm:text-lg"
          >
            Browse seasonal selections, check verified portions and availability, add personalized
            gift notes or party-size packs, and choose pickup or local delivery
            {city ? ` around ${city}` : ""}.
          </p>

          <div
            style={{ animationDelay: "260ms" }}
            className="animate-fade-up flex flex-wrap gap-3.5 pt-2"
          >
            <a
              href="#browse-menu"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--brand-green-700)] px-7 py-3 text-xs font-semibold uppercase tracking-[0.12em] text-[#FBF6EE] shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-[var(--brand-green-800)] hover:shadow-md"
            >
              Browse Menu
            </a>
            <Link
              to="/admin"
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-[var(--gold-500)]/60 bg-[var(--surface-canvas)] px-7 py-3 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--brand-green-900)] transition-all duration-300 hover:-translate-y-0.5 hover:bg-[var(--surface-champagne)]/45"
            >
              Admin Login &amp; Dashboard
            </Link>
          </div>
        </div>

        <div className="relative flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[linear-gradient(145deg,var(--surface-subtle),var(--surface-champagne))] p-8 text-center lg:col-span-5">
          <div className="animate-float-slow rounded-full border border-[var(--gold-500)]/50 bg-white/80 p-3 shadow-[var(--shadow-card-hover)]">
            <img
              src="/images/fruit-cup-logo.png"
              alt="The Fruit Cup official logo badge"
              width={256}
              height={256}
              className="h-48 w-48 rounded-full bg-white object-contain sm:h-60 sm:w-60"
            />
          </div>
          <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--gold-700)]">
            Botanical &bull; Wholesome &bull; Handpicked
          </p>
        </div>
      </section>

      {/* Editorial Marquee Strip */}
      <div
        aria-hidden="true"
        className="mt-6 overflow-hidden rounded-full border border-[var(--gold-500)]/30 bg-[var(--brand-green-900)] py-2.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#EBDFCC]"
      >
        <div className="animate-marquee gap-8 whitespace-nowrap">
          {[0, 1].map((dup) => (
            <span key={dup} className="flex items-center gap-8 pr-8">
              <span>Fresh Cut Fruit Cups</span>
              <span className="text-[var(--gold-400)]">&diams;</span>
              <span>Handpicked Dry Fruits</span>
              <span className="text-[var(--gold-400)]">&diams;</span>
              <span>Layered Yogurt Parfaits</span>
              <span className="text-[var(--gold-400)]">&diams;</span>
              <span>Cold-Pressed Juices</span>
              <span className="text-[var(--gold-400)]">&diams;</span>
              <span>Party-Size Packs &amp; Gift Notes</span>
              <span className="text-[var(--gold-400)]">&diams;</span>
            </span>
          ))}
        </div>
      </div>

      {/* Catalog */}
      <section id="browse-menu" aria-labelledby="menu-heading" className="mt-12 space-y-6">
        <div aria-live="polite" className="sr-only">
          {statusMessage}
        </div>

        {statusMessage && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--brand-green-200)] bg-[var(--status-success-bg)] px-4 py-2.5 text-sm font-medium text-[var(--status-success-fg)]">
            <span>{statusMessage}</span>
            <Link to="/cart" className="font-bold underline">
              View Bag
            </Link>
          </div>
        )}

        {catalogError && (
          <div
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
          >
            Unable to reach the store catalog API right now. Please refresh in a moment.
          </div>
        )}

        {offers.length > 0 && (
          <div
            aria-label="Active offers"
            className="rounded-[var(--radius-md)] border border-[var(--fruit-mango)]/40 bg-[var(--fruit-mango-bg)] p-4"
          >
            <p className="text-xs font-bold uppercase tracking-wide text-[var(--status-warning-fg)]">
              Active Offers (Apply code at Checkout)
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {offers.map((offer) => (
                <div
                  key={offer.id}
                  className="rounded-[var(--radius-sm)] border border-[var(--fruit-mango)]/40 bg-[var(--surface-card)] px-3 py-2 text-xs"
                >
                  <span className="font-bold text-[var(--brand-green-900)]">{offer.code}</span>
                  {" — "}
                  <span>
                    {offer.discount_type === "PERCENT"
                      ? `${offer.discount_value}% off`
                      : `${formatPaise(offer.discount_value)} off`}
                    {offer.min_subtotal_paise > 0
                      ? ` on orders ${formatPaise(offer.min_subtotal_paise)}+`
                      : ""}
                  </span>
                  {offer.title ? <span className="text-[var(--ink-secondary)]"> ({offer.title})</span> : null}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2
              id="menu-heading"
              className="font-serif text-2xl font-bold text-[var(--brand-green-900)] sm:text-3xl"
            >
              Browse Our Menu
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">
              {loading
                ? "Loading catalog..."
                : showLiveCatalog
                  ? `Showing ${filteredProducts.length} of ${products.length} published products.`
                  : "Live products published in Admin will appear here automatically."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-secondary)]"
                aria-hidden="true"
              />
              <input
                aria-label="Search products"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search fruit cups, dry fruits..."
                className="min-h-11 rounded-full border border-[var(--border-warm)] bg-[var(--surface-card)] pl-9 pr-4 text-sm"
              />
            </div>

            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "featured" | "price_asc" | "price_desc")}
              className="min-h-11 rounded-full border border-[var(--border-warm)] bg-[var(--surface-card)] px-4 text-sm font-medium"
            >
              <option value="featured">Featured</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            className={`min-h-10 rounded-full px-4 py-1.5 text-sm font-semibold ${
              selectedCategory === "all"
                ? "bg-[var(--brand-green-700)] text-white"
                : "border border-[var(--border-warm)] bg-[var(--surface-card)]"
            }`}
          >
            All Categories
          </button>

          {(categories.length > 0 ? categories : CONFIRMED_CATEGORIES).map((cat) => (
            <button
              key={cat.slug}
              type="button"
              onClick={() => setSelectedCategory(cat.slug)}
              className={`min-h-10 rounded-full px-4 py-1.5 text-sm font-semibold ${
                selectedCategory === cat.slug
                  ? "bg-[var(--brand-green-700)] text-white"
                  : "border border-[var(--border-warm)] bg-[var(--surface-card)]"
              }`}
            >
              {cat.name}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setSeasonalOnly((v) => !v)}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold ${
              seasonalOnly
                ? "bg-[var(--fruit-mango)] text-white"
                : "border border-[var(--border-warm)] bg-[var(--surface-card)]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Seasonal
          </button>

          <button
            type="button"
            onClick={() => setPartyOnly((v) => !v)}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold ${
              partyOnly
                ? "bg-[var(--fruit-berry)] text-white"
                : "border border-[var(--border-warm)] bg-[var(--surface-card)]"
            }`}
          >
            <CalendarHeart className="h-3.5 w-3.5" aria-hidden="true" />
            Party-Size
          </button>

          <button
            type="button"
            onClick={() => setLikedOnly((v) => !v)}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold ${
              likedOnly
                ? "bg-[var(--fruit-berry)] text-white"
                : "border border-[var(--border-warm)] bg-[var(--surface-card)]"
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${likedOnly ? "fill-current" : ""}`} aria-hidden="true" />
            Liked{likedIds.size > 0 ? ` (${likedIds.size})` : ""}
          </button>
        </div>

        {showLiveCatalog ? (
          filteredProducts.length > 0 ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {filteredProducts.map((product, idx) => {
                const activeVariants = (product.variants ?? []).filter((v) => v.is_active);
                const selectedVar =
                  activeVariants.find((v) => v.id === selectedVariants[product.id]) ??
                  activeVariants[0];
                const inStock =
                  selectedVar?.inStock ??
                  (!selectedVar?.inventory ||
                    selectedVar.inventory.length === 0 ||
                    selectedVar.inventory.some((i) => i.is_available && i.stock_qty > 0));

                return (
                  <Reveal key={product.id} delayMs={Math.min(idx * 65, 325)} className="h-full">
                    <article className="luxury-card group flex h-full flex-col justify-between rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4">
                      <div>
                        <Link
                          to={`/products/${product.slug}`}
                          className="block overflow-hidden rounded-xl bg-[var(--surface-subtle)]"
                        >
                          <div className="relative aspect-[4/3] w-full overflow-hidden">
                            {product.image_url ? (
                              <img
                                src={product.image_url}
                                alt={product.name}
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center p-4 text-center text-xs text-[var(--ink-secondary)]">
                                Image pending in Admin
                              </div>
                            )}
                          </div>
                        </Link>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold uppercase text-[var(--brand-green-700)]">
                          {product.category?.name}
                        </span>
                        <button
                          type="button"
                          aria-label={
                            likedIds.has(product.id)
                              ? `Unlike ${product.name}`
                              : `Like ${product.name}`
                          }
                          aria-pressed={likedIds.has(product.id)}
                          onClick={() => void handleSaveWishlist(product)}
                          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                            likedIds.has(product.id)
                              ? "border-[var(--fruit-berry)] bg-[var(--status-danger-bg)] text-[var(--fruit-berry)]"
                              : "border-[var(--border-warm)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)] hover:border-[var(--fruit-berry)] hover:text-[var(--fruit-berry)]"
                          }`}
                        >
                          <Heart
                            className={`h-3.5 w-3.5 ${likedIds.has(product.id) ? "fill-current" : ""}`}
                            aria-hidden="true"
                          />
                          <span>{likedIds.has(product.id) ? "Liked" : "Like"}</span>
                        </button>
                      </div>

                      <Link to={`/products/${product.slug}`} className="mt-1 block">
                        <h3 className="text-lg font-bold hover:underline">{product.name}</h3>
                      </Link>
                      {(product.reviewCount ?? 0) > 0 && product.averageRating != null && (
                        <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-[var(--fruit-mango-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--status-warning-fg)]">
                          <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span>
                            {product.averageRating.toFixed(1)} ({product.reviewCount})
                          </span>
                        </div>
                      )}
                      {product.description && (
                        <p className="mt-1 line-clamp-2 text-sm text-[var(--ink-secondary)]">
                          {product.description}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 space-y-3 border-t border-[var(--border-warm)] pt-3">
                      {activeVariants.length > 0 && selectedVar ? (
                        <>
                          <div className="flex flex-wrap gap-1.5">
                            {activeVariants.map((v) => (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() =>
                                  setSelectedVariants((prev) => ({ ...prev, [product.id]: v.id }))
                                }
                                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                                  v.id === selectedVar.id
                                    ? "bg-[var(--brand-green-700)] text-white"
                                    : "border border-[var(--border-warm)] bg-[var(--surface-canvas)]"
                                }`}
                              >
                                {v.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-lg font-bold text-[var(--brand-green-900)]">
                              {formatPaise(selectedVar.price_paise)}
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                inStock
                                  ? "text-[var(--status-success-fg)]"
                                  : "text-[var(--status-danger-fg)]"
                              }`}
                            >
                              {inStock ? "Available" : "Sold out"}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={!inStock}
                            onClick={() => {
                              addItem({
                                variantId: selectedVar.id,
                                productId: product.id,
                                productSlug: product.slug,
                                productName: product.name,
                                variantLabel: selectedVar.label,
                                unitType: selectedVar.unit_type,
                                unitPricePaise: selectedVar.price_paise,
                              });
                              setStatusMessage(
                                `Added ${product.name} (${selectedVar.label}) to your bag.`,
                              );
                            }}
                            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--brand-green-700)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-green-800)] disabled:bg-[var(--surface-subtle)] disabled:text-[var(--ink-secondary)]"
                          >
                            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                            {inStock ? "Add to bag" : "Sold out"}
                          </button>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--ink-secondary)]">
                          No purchasable variants published yet.
                        </p>
                      )}
                    </div>
                    </article>
                  </Reveal>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-8 text-center">
              <p className="font-semibold text-[var(--brand-green-900)]">
                {partyOnly && !products.some((p) => p.is_party_eligible)
                  ? "No Party-Size products have been enabled yet."
                  : seasonalOnly && !products.some((p) => p.is_seasonal)
                    ? "No Seasonal products have been enabled yet."
                    : likedOnly && likedIds.size === 0
                      ? "You haven't liked any items yet."
                      : "No products match your filters."}
              </p>
              {partyOnly && !products.some((p) => p.is_party_eligible) && (
                <p className="text-sm text-[var(--ink-secondary)]">
                  In Admin Dashboard (&rarr; Catalog &amp; Variants), click{" "}
                  <strong>Party-Size: OFF &rarr; ON</strong> on any product you want to offer for party orders.
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setSelectedCategory("all");
                  setSeasonalOnly(false);
                  setPartyOnly(false);
                  setLikedOnly(false);
                }}
                className="inline-flex min-h-10 items-center justify-center rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-tint-green)] px-4 py-1.5 text-sm font-semibold text-[var(--brand-green-900)] hover:opacity-90"
              >
                Show all menu items
              </button>
            </div>
          )
        ) : (
          <div className="space-y-5">
            <div className="rounded-[var(--radius-md)] border border-[var(--fruit-mango)]/40 bg-[var(--fruit-mango-bg)] px-4 py-3 text-sm text-[var(--status-warning-fg)]">
              <strong>
                {databaseConnected
                  ? "No live products published yet:"
                  : "Supabase Catalog Setup Pending:"}
              </strong>{" "}
              {databaseConnected
                ? "Sign in on Admin Login to add categories, products, and prices."
                : "Run supabase/schema.sql in Supabase SQL Editor, then add products in Admin Login. Cards below are placeholders."}
            </div>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {PHASE1_PLACEHOLDER_ITEMS.map((item) => (
                <article
                  key={item.id}
                  className="flex flex-col justify-between rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5"
                >
                  <div>
                    <span className="rounded-full bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-semibold">
                      Placeholder
                    </span>
                    <h3 className="mt-3 text-lg font-bold">{item.name}</h3>
                    <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">{item.summary}</p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-[var(--border-warm)] pt-3 text-sm">
                    <span className="text-[var(--ink-secondary)]">{item.sellingUnitLabel}</span>
                    <span className="font-bold text-[var(--brand-green-900)]">Price TBD</span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Storefront Capabilities */}
      <Reveal>
        <section aria-labelledby="capabilities-heading" className="mt-16">
          <h2
            id="capabilities-heading"
            className="font-serif text-3xl font-semibold tracking-tight text-[var(--brand-green-900)] sm:text-4xl"
          >
            Pickup, Local Delivery &amp; Special Options
          </h2>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="luxury-card rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
              <MapPin className="h-5 w-5 text-[var(--brand-green-700)]" aria-hidden="true" />
              <h3 className="mt-3 font-serif text-lg font-semibold text-[var(--brand-green-900)]">
                Pickup &amp; Local Delivery
              </h3>
              <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">
                Order as a guest or sign in to save addresses and view order history.
              </p>
            </div>
            <div className="luxury-card rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
              <CalendarHeart className="h-5 w-5 text-[var(--fruit-berry)]" aria-hidden="true" />
              <h3 className="mt-3 font-serif text-lg font-semibold text-[var(--brand-green-900)]">
                Party-Size Ordering
              </h3>
              <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">
                Filter party-eligible packs and schedule event delivery in checkout.
              </p>
            </div>
            <div className="luxury-card rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
              <Gift className="h-5 w-5 text-[var(--gold-700)]" aria-hidden="true" />
              <h3 className="mt-3 font-serif text-lg font-semibold text-[var(--brand-green-900)]">
                Gift Notes
              </h3>
              <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">
                Include a personalized gift note on any order.
              </p>
            </div>
            <div className="luxury-card rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
              <Utensils className="h-5 w-5 text-[var(--fruit-kiwi)]" aria-hidden="true" />
              <h3 className="mt-3 font-serif text-lg font-semibold text-[var(--brand-green-900)]">
                Cash &amp; Razorpay UPI
              </h3>
              <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">
                Cash on Pickup/Delivery active now; Razorpay online checkout activates once server keys are configured.
              </p>
            </div>
          </div>
        </section>
      </Reveal>
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Heart, Minus, Plus, ShoppingBag, Star } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useProductLikes } from "@/hooks/useProductLikes";
import { formatPaise } from "@/utils/currency";

interface DetailVariant {
  id: string;
  sku: string;
  label: string;
  unit_type: string;
  price_paise: number;
  is_active: boolean;
  inStock: boolean;
}

interface ProductMediaItem {
  id: string;
  variant_id: string | null;
  image_url: string;
  alt_text: string | null;
}

interface DetailProduct {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  image_url: string | null;
  ingredients_text: string | null;
  allergen_text: string | null;
  nutrition_json: Record<string, string | number> | null;
  is_seasonal: boolean;
  is_party_eligible: boolean;
  category: { name: string } | null;
  variants: DetailVariant[];
  media: ProductMediaItem[];
}

interface ProductReview {
  id: string;
  author_display_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

export function ProductDetailPage() {
  const { slug } = useParams();
  const { accessToken, user } = useAuth();
  const { addItem } = useCart();
  const { likedIds, toggleLike } = useProductLikes();

  const [product, setProduct] = useState<DetailProduct | null>(null);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewSummary, setReviewSummary] = useState<{
    reviewCount: number;
    averageRating: number | null;
  }>({ reviewCount: 0, averageRating: null });
  const [eligibleOrderId, setEligibleOrderId] = useState<string | null>(null);

  const [loading, setLoading] = useState(Boolean(slug));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setLoadError(null);
      fetch(`/api/store/products/${encodeURIComponent(slug)}`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
        signal: controller.signal,
      })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
            product?: DetailProduct;
            reviews?: ProductReview[];
            reviewSummary?: { reviewCount: number; averageRating: number | null };
            eligibleOrderId?: string | null;
          };
          if (res.status === 404) {
            setProduct(null);
            return;
          }
          if (!res.ok || !data.product) {
            throw new Error(data.error ?? "Unable to load product details.");
          }
          setProduct(data.product);
          setReviews(data.reviews ?? []);
          setReviewSummary(data.reviewSummary ?? { reviewCount: 0, averageRating: null });
          setEligibleOrderId(data.eligibleOrderId ?? null);
          const firstActive = data.product.variants?.find((v) => v.is_active);
          if (firstActive) {
            setSelectedVariantId(firstActive.id);
          }
          setSelectedImageUrl(null);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setLoadError(err instanceof Error ? err.message : "Unable to load product.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [slug, accessToken, reloadNonce]);

  const galleryImages = useMemo(() => {
    if (!product) return [];
    const list: Array<{ url: string; alt: string; variantId: string | null }> = [];
    if (product.image_url) {
      list.push({ url: product.image_url, alt: product.name, variantId: null });
    }
    for (const m of product.media ?? []) {
      if (m.image_url && !list.some((existing) => existing.url === m.image_url)) {
        list.push({
          url: m.image_url,
          alt: m.alt_text ?? product.name,
          variantId: m.variant_id,
        });
      }
    }
    return list;
  }, [product]);

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 text-sm" role="status">
        Loading product...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-12 text-center">
        <p role="alert" className="text-sm font-semibold text-[var(--status-danger-fg)]">
          {loadError}
        </p>
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          className="min-h-11 rounded-full bg-[var(--brand-green-700)] px-5 py-2 text-sm font-semibold text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <h1 className="font-serif text-2xl font-bold text-[var(--brand-green-900)]">
          Product not found
        </h1>
        <Link to="/" className="mt-4 inline-block font-semibold underline">
          Return to menu
        </Link>
      </div>
    );
  }

  const activeVariants = (product.variants ?? []).filter((v) => v.is_active);
  const activeVar = activeVariants.find((v) => v.id === selectedVariantId) ?? activeVariants[0];
  const inStock = activeVar ? activeVar.inStock : false;
  const displayedImage =
    selectedImageUrl ??
    galleryImages.find((g) => g.variantId && g.variantId === activeVar?.id)?.url ??
    galleryImages[0]?.url ??
    product.image_url;

  const nutritionEntries = product.nutrition_json
    ? Object.entries(product.nutrition_json).filter(([, v]) => v !== null && v !== "")
    : [];

  async function handleReviewSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!eligibleOrderId || !slug) return;
    setReviewError(null);
    setReviewFeedback(null);
    setSubmittingReview(true);
    try {
      const res = await fetch(`/api/store/products/${encodeURIComponent(slug)}/reviews`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          orderId: eligibleOrderId,
          rating: reviewRating,
          comment: reviewComment,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setReviewError(data.error ?? "Unable to submit review.");
        return;
      }
      setReviewFeedback(
        data.message ?? "Review submitted and pending admin approval.",
      );
      setReviewComment("");
      setEligibleOrderId(null);
    } finally {
      setSubmittingReview(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6 lg:px-8">
      <Link
        to="/"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--brand-green-900)] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to menu
      </Link>

      <div className="grid gap-8 rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 shadow-[var(--shadow-card)] sm:p-8 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          <div className="group relative aspect-square overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-subtle)]">
            {displayedImage ? (
              <img
                src={displayedImage}
                alt={product.name}
                className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-center text-sm text-[var(--ink-secondary)]">
                Product photo pending in Admin
              </div>
            )}
          </div>

          {galleryImages.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {galleryImages.map((img) => (
                <button
                  key={img.url}
                  type="button"
                  aria-label={`View image for ${img.alt}`}
                  onClick={() => setSelectedImageUrl(img.url)}
                  className={`h-16 w-16 overflow-hidden rounded-lg border-2 ${
                    displayedImage === img.url
                      ? "border-[var(--brand-green-700)]"
                      : "border-[var(--border-warm)]"
                  }`}
                >
                  <img src={img.url} alt={img.alt} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-5 lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            {product.category?.name && (
              <span className="inline-block rounded-full bg-[var(--surface-tint-green)] px-3 py-1 text-xs font-semibold text-[var(--brand-green-900)]">
                {product.category.name}
              </span>
            )}
            {product.is_seasonal && (
              <span className="inline-block rounded-full bg-[var(--fruit-mango-bg)] px-3 py-1 text-xs font-semibold text-[var(--status-warning-fg)]">
                Seasonal
              </span>
            )}
            {product.is_party_eligible && (
              <span className="inline-block rounded-full bg-[var(--status-danger-bg)] px-3 py-1 text-xs font-semibold text-[var(--fruit-berry)]">
                Party-Size
              </span>
            )}
          </div>

          <div>
            <h1 className="font-serif text-3xl font-bold text-[var(--brand-green-900)]">
              {product.name}
            </h1>
            {reviewSummary.reviewCount > 0 && reviewSummary.averageRating !== null && (
              <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-green-900)]">
                <Star className="h-4 w-4 fill-[var(--fruit-mango)] text-[var(--fruit-mango)]" aria-hidden="true" />
                <span>{reviewSummary.averageRating.toFixed(1)}</span>
                <span className="font-normal text-[var(--ink-secondary)]">
                  ({reviewSummary.reviewCount} verified {reviewSummary.reviewCount === 1 ? "review" : "reviews"})
                </span>
              </p>
            )}
          </div>

          {product.description && <p className="text-[var(--ink-secondary)]">{product.description}</p>}

          {activeVar && (
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-2xl font-bold text-[var(--brand-green-900)]">
                {formatPaise(activeVar.price_paise)}
              </span>
              <span className="text-xs text-[var(--ink-secondary)]">SKU: {activeVar.sku}</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  inStock
                    ? "bg-[var(--status-success-bg)] text-[var(--status-success-fg)]"
                    : "bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]"
                }`}
              >
                {inStock ? "Available" : "Sold out"}
              </span>
            </div>
          )}

          {activeVariants.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {activeVariants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setSelectedVariantId(v.id);
                    setSelectedImageUrl(null);
                  }}
                  className={`min-h-11 rounded-full px-4 py-2 text-sm font-semibold ${
                    v.id === activeVar?.id
                      ? "bg-[var(--brand-green-700)] text-white"
                      : "border border-[var(--border-warm)] bg-[var(--surface-canvas)]"
                  }`}
                >
                  {v.label} ({v.unit_type}) — {formatPaise(v.price_paise)}
                  {!v.inStock ? " (Sold out)" : ""}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center rounded-full border border-[var(--border-warm)] bg-[var(--surface-canvas)]">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="inline-flex h-11 w-11 items-center justify-center"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="w-8 text-center text-sm font-bold">{quantity}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQuantity((q) => Math.min(99, q + 1))}
                className="inline-flex h-11 w-11 items-center justify-center"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              disabled={!activeVar || !inStock}
              onClick={() => {
                if (!activeVar || !inStock) return;
                addItem(
                  {
                    variantId: activeVar.id,
                    productId: product.id,
                    productSlug: product.slug,
                    productName: product.name,
                    variantLabel: activeVar.label,
                    unitType: activeVar.unit_type,
                    unitPricePaise: activeVar.price_paise,
                  },
                  quantity,
                );
                setStatusMessage(`Added ${quantity} x ${product.name} to your bag.`);
              }}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--brand-green-700)] px-6 py-3 text-sm font-semibold text-white hover:bg-[var(--brand-green-800)] disabled:bg-[var(--surface-subtle)] disabled:text-[var(--ink-secondary)]"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              {inStock ? "Add to bag" : "Sold out"}
            </button>

            <button
              type="button"
              aria-pressed={likedIds.has(product.id)}
              onClick={() => void toggleLike(product.id, product.name).then(setStatusMessage)}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 py-3 text-sm font-semibold transition ${
                likedIds.has(product.id)
                  ? "border-[var(--fruit-berry)] bg-[var(--status-danger-bg)] text-[var(--fruit-berry)]"
                  : "border-[var(--border-warm)] bg-[var(--surface-canvas)] text-[var(--ink-secondary)] hover:border-[var(--fruit-berry)] hover:text-[var(--fruit-berry)]"
              }`}
            >
              <Heart
                className={`h-4 w-4 ${likedIds.has(product.id) ? "fill-current" : ""}`}
                aria-hidden="true"
              />
              <span>{likedIds.has(product.id) ? "Liked" : "Like"}</span>
            </button>
          </div>

          {statusMessage && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--brand-green-200)] bg-[var(--status-success-bg)] px-4 py-2.5 text-sm font-medium text-[var(--status-success-fg)]"
            >
              <span>{statusMessage}</span>
              <Link to="/cart" className="font-bold underline">
                View Bag
              </Link>
            </div>
          )}

          <section className="space-y-3 border-t border-[var(--border-warm)] pt-4 text-sm text-[var(--ink-secondary)]">
            <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--brand-green-900)]">
              Ingredients, Allergens &amp; Nutrition
            </h2>
            {product.ingredients_text || product.allergen_text || nutritionEntries.length > 0 ? (
              <>
                {product.ingredients_text && (
                  <p>
                    <strong>Ingredients:</strong> {product.ingredients_text}
                  </p>
                )}
                {product.allergen_text && (
                  <p>
                    <strong>Allergens:</strong> {product.allergen_text}
                  </p>
                )}
                {nutritionEntries.length > 0 && (
                  <dl className="grid grid-cols-2 gap-2 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3 sm:grid-cols-3">
                    {nutritionEntries.map(([key, value]) => (
                      <div key={key}>
                        <dt className="text-xs uppercase text-[var(--ink-secondary)]">{key}</dt>
                        <dd className="font-semibold text-[var(--ink-primary)]">{String(value)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </>
            ) : (
              <p>Verified ingredients, allergen, and nutrition details have not been supplied yet.</p>
            )}
          </section>
        </div>
      </div>

      {/* Verified Customer Ratings & Reviews */}
      <section
        aria-labelledby="reviews-heading"
        className="space-y-5 rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="reviews-heading" className="font-serif text-2xl font-bold text-[var(--brand-green-900)]">
            Customer Ratings &amp; Reviews
          </h2>
          {reviewSummary.reviewCount > 0 && reviewSummary.averageRating !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fruit-mango-bg)] px-3 py-1 text-xs font-bold text-[var(--status-warning-fg)]">
              <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              {reviewSummary.averageRating.toFixed(1)} / 5 ({reviewSummary.reviewCount})
            </span>
          )}
        </div>

        {reviewFeedback && (
          <div
            role="status"
            className="rounded-[var(--radius-sm)] border border-[var(--brand-green-200)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-fg)]"
          >
            {reviewFeedback}
          </div>
        )}

        {reviewError && (
          <div
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
          >
            {reviewError}
          </div>
        )}

        {eligibleOrderId ? (
          <form
            onSubmit={handleReviewSubmit}
            className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-4"
          >
            <p className="text-sm font-semibold text-[var(--brand-green-900)]">
              Write a Verified Purchase Review
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold">Rating:</span>
              <div className="flex items-center gap-1" role="group" aria-label="Star rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-label={`${n} ${n === 1 ? "Star" : "Stars"}`}
                    aria-pressed={reviewRating === n}
                    onClick={() => setReviewRating(n)}
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition ${
                      n <= reviewRating
                        ? "border-[var(--fruit-mango)] bg-[var(--fruit-mango-bg)] text-[var(--status-warning-fg)]"
                        : "border-[var(--border-warm)] bg-[var(--surface-card)] text-[var(--ink-secondary)]"
                    }`}
                  >
                    <Star
                      className={`h-4 w-4 ${n <= reviewRating ? "fill-current" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
              <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                ({reviewRating}/5)
              </span>
            </div>
            <textarea
              required
              minLength={5}
              maxLength={800}
              rows={3}
              placeholder="Share your honest feedback about freshness, portion size, or taste..."
              aria-label="Review comment"
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              className="w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-3 text-sm"
            />
            <button
              type="submit"
              disabled={submittingReview}
              className="min-h-10 rounded-full bg-[var(--brand-green-700)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-green-800)] disabled:opacity-50"
            >
              {submittingReview ? "Submitting..." : "Submit Review"}
            </button>
          </form>
        ) : (
          <p className="text-xs text-[var(--ink-secondary)]">
            {user
              ? "Verified reviews can be submitted after an order containing this item is delivered or completed."
              : "Sign in on your Account page after a delivered/completed purchase to submit a verified review."}
          </p>
        )}

        {reviews.length > 0 ? (
          <ul className="space-y-3">
            {reviews.map((rev) => (
              <li
                key={rev.id}
                className="rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--brand-green-900)]">
                    {rev.author_display_name}
                  </span>
                  <span className="text-xs font-bold text-[var(--status-warning-fg)]">
                    {"★".repeat(rev.rating)} ({rev.rating}/5)
                  </span>
                </div>
                <p className="mt-1 text-sm text-[var(--ink-primary)]">{rev.comment}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--ink-secondary)]">No verified reviews published yet.</p>
        )}
      </section>
    </div>
  );
}

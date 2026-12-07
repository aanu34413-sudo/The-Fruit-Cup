import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useCart } from "@/context/CartContext";
import { useServerQuote } from "@/hooks/useServerQuote";
import { formatPaise } from "@/utils/currency";

export function CartPage() {
  const { items, itemCount, subtotalPaise, updateQuantity, removeItem, syncItemPrices } = useCart();
  const { quote, loading: quoteLoading, error: quoteError } = useServerQuote({ items });
  const [priceSyncMessage, setPriceSyncMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!quote) return;
    const hasMismatch = items.some((item) => {
      const q = quote.items.find((entry) => entry.variantId === item.variantId && entry.available);
      return q?.unitPricePaise !== undefined && q.unitPricePaise !== item.unitPricePaise;
    });
    if (!hasMismatch) return;
    const timer = window.setTimeout(() => {
      syncItemPrices(quote.items);
      setPriceSyncMessage("Bag prices were updated to match the store's latest verified catalog.");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [quote, items, syncItemPrices]);

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-8">
          <ShoppingBag className="mx-auto h-10 w-10 text-[var(--brand-green-700)]" aria-hidden="true" />
          <h1 className="mt-3 font-serif text-2xl font-bold text-[var(--brand-green-900)]">
            Your bag is empty
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Browse our dry fruits, fresh fruit cups, parfaits, and drinks to start an order.
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex min-h-11 items-center rounded-full bg-[var(--brand-green-700)] px-6 py-2.5 text-sm font-semibold text-white"
          >
            Browse menu
          </Link>
        </div>
      </div>
    );
  }

  const displaySubtotal = quote ? quote.subtotalPaise : subtotalPaise;
  const hasUnavailable = Boolean(quote?.hasUnavailableItems);

  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:px-8">
      <div className="space-y-4 lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-serif text-3xl font-bold text-[var(--brand-green-900)]">
            Your Bag ({itemCount})
          </h1>
          {quoteLoading && (
            <span className="text-xs font-medium text-[var(--ink-secondary)]" role="status">
              Verifying prices &amp; stock...
            </span>
          )}
        </div>

        {priceSyncMessage && (
          <div
            role="status"
            className="rounded-[var(--radius-sm)] border border-[var(--brand-green-200)] bg-[var(--status-success-bg)] px-4 py-2.5 text-sm font-medium text-[var(--status-success-fg)]"
          >
            {priceSyncMessage}
          </div>
        )}

        {quoteError && (
          <div
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[var(--fruit-mango)]/40 bg-[var(--fruit-mango-bg)] px-4 py-2.5 text-sm font-medium text-[var(--status-warning-fg)]"
          >
            {quoteError} Final prices will still be verified at checkout.
          </div>
        )}

        {hasUnavailable && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              One or more items in your bag are currently sold out or unavailable. Remove them to
              continue to checkout.
            </span>
          </div>
        )}

        {items.map((item) => {
          const quoted = quote?.items.find((q) => q.variantId === item.variantId);
          const isAvailable = quoted ? quoted.available : true;
          const unitPrice = quoted?.unitPricePaise ?? item.unitPricePaise;

          return (
            <article
              key={item.variantId}
              className={`flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-md)] border bg-[var(--surface-card)] p-4 ${
                isAvailable
                  ? "border-[var(--border-warm)]"
                  : "border-[var(--status-danger-fg)]/40 bg-[var(--status-danger-bg)]/40"
              }`}
            >
              <div>
                <Link to={`/products/${item.productSlug}`} className="font-bold hover:underline">
                  {quoted?.productName ?? item.productName}
                </Link>
                <p className="text-sm text-[var(--ink-secondary)]">
                  {quoted?.variantLabel ?? item.variantLabel} ({quoted?.unitType ?? item.unitType}) &bull;{" "}
                  {formatPaise(unitPrice)} each
                </p>
                {!isAvailable && (
                  <p className="mt-1 text-xs font-semibold text-[var(--status-danger-fg)]">
                    {quoted?.reason ?? "Unavailable"}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-3">
                <div className="inline-flex items-center rounded-full border border-[var(--border-warm)] bg-[var(--surface-canvas)]">
                  <button
                    type="button"
                    aria-label={`Decrease quantity for ${item.productName}`}
                    onClick={() => updateQuantity(item.variantId, item.quantity - 1)}
                    className="inline-flex h-10 w-10 items-center justify-center"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="w-8 text-center text-sm font-bold">{item.quantity}</span>
                  <button
                    type="button"
                    aria-label={`Increase quantity for ${item.productName}`}
                    onClick={() => updateQuantity(item.variantId, item.quantity + 1)}
                    className="inline-flex h-10 w-10 items-center justify-center"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <span className="min-w-20 text-right font-bold text-[var(--brand-green-900)]">
                  {isAvailable ? formatPaise(unitPrice * item.quantity) : "—"}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${item.productName}`}
                  onClick={() => removeItem(item.variantId)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-warm)] text-[var(--ink-secondary)] hover:text-[var(--status-danger-fg)]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <aside className="h-fit rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 lg:col-span-4">
        <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
          Order Summary
        </h2>
        <div className="mt-4 flex justify-between text-sm">
          <span className="text-[var(--ink-secondary)]">Verified Subtotal</span>
          <span className="font-bold">{formatPaise(displaySubtotal)}</span>
        </div>
        <p className="mt-2 text-xs text-[var(--ink-secondary)]">
          Coupons, delivery option, and tax/GST details are confirmed at Checkout.
        </p>
        {hasUnavailable ? (
          <button
            type="button"
            disabled
            className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[var(--surface-subtle)] px-6 py-3 text-sm font-semibold text-[var(--ink-secondary)]"
          >
            Remove unavailable items first
          </button>
        ) : (
          <Link
            to="/checkout"
            className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[var(--brand-green-700)] px-6 py-3 text-sm font-semibold text-white hover:bg-[var(--brand-green-800)]"
          >
            Proceed to Checkout
          </Link>
        )}
      </aside>
    </div>
  );
}

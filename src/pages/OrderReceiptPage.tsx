import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CheckCircle2, Clock, Printer } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { formatPaise } from "@/utils/currency";

interface ReceiptOrder {
  order_number: string;
  status: string;
  fulfillment_type: string;
  payment_method: string;
  payment_status: string;
  is_party_order?: boolean;
  requested_for?: string | null;
  gift_note: string | null;
  coupon_code_snapshot?: string | null;
  subtotal_paise: number;
  discount_paise?: number;
  tax_paise: number;
  delivery_fee_paise: number;
  total_paise: number;
  branch?: { name: string; city: string | null } | null;
  items: Array<{ id: string; title_snapshot: string; quantity: number; line_total_paise: number }>;
  statusHistory?: Array<{ to_status: string; created_at: string; note: string | null }>;
}

export function OrderReceiptPage() {
  const { orderNumber } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { accessToken } = useAuth();
  const tokenParam = searchParams.get("token") ?? "";
  const phoneParam = searchParams.get("phone") ?? "";
  const [tokenInput, setTokenInput] = useState(tokenParam);
  const [order, setOrder] = useState<ReceiptOrder | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderNumber) return;
    const controller = new AbortController();
    const qs = phoneParam && !tokenParam ? `?phone=${encodeURIComponent(phoneParam)}` : "";
    const headers: Record<string, string> = {};
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (tokenParam) headers["x-receipt-token"] = tokenParam;

    fetch(`/api/store/orders/${encodeURIComponent(orderNumber)}${qs}`, {
      headers,
      signal: controller.signal,
    })
      .then(async (r) => {
        const data = (await r.json().catch(() => ({}))) as {
          order?: ReceiptOrder;
          error?: string;
        };
        if (!r.ok || !data.order) {
          setError(data.error ?? "Unable to load receipt.");
          return;
        }
        setError(null);
        setOrder(data.order);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError("Unable to load receipt.");
      });

    return () => controller.abort();
  }, [orderNumber, tokenParam, phoneParam, accessToken]);

  if (!order) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
          <h1 className="font-serif text-2xl font-bold text-[var(--brand-green-900)]">
            Order #{orderNumber}
          </h1>
          {error && (
            <p role="alert" className="mt-2 text-sm text-[var(--ink-secondary)]">
              {error}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSearchParams({ token: tokenInput.trim() });
            }}
            className="mt-4 space-y-3"
          >
            <input
              required
              placeholder="Receipt Access Token"
              aria-label="Receipt Access Token"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <button
              type="submit"
              className="min-h-11 w-full rounded-full bg-[var(--brand-green-700)] px-5 py-2.5 text-sm font-semibold text-white"
            >
              View Order Receipt
            </button>
          </form>
          <p className="mt-4 text-xs text-[var(--ink-secondary)]">
            Ordered while signed in?{" "}
            <Link to="/account" className="font-semibold underline">
              Sign in on Account
            </Link>{" "}
            to view your orders without a token.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 rounded-full bg-[var(--status-success-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--status-success-fg)]">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Order #{order.order_number}
          </span>
          <span className="rounded-full bg-[var(--surface-tint-green)] px-3 py-1 text-xs font-bold text-[var(--brand-green-900)]">
            {order.status}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="mt-4 font-serif text-3xl font-bold text-[var(--brand-green-900)]">
              {order.tax_paise > 0 ? "Tax Invoice / Order Receipt" : "Order Receipt (Non-Tax)"}
            </h1>
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">
              {order.fulfillment_type} &bull; {order.payment_method} ({order.payment_status})
              {order.branch?.name ? ` • ${order.branch.name}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="print:hidden inline-flex min-h-10 items-center gap-2 rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-canvas)] px-4 py-2 text-xs font-semibold text-[var(--brand-green-900)] hover:bg-[var(--surface-tint-green)]"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print / Save PDF
          </button>
        </div>

        {order.is_party_order && (
          <p className="mt-2 text-xs font-semibold text-[var(--fruit-berry)]">
            Party-Size Order
            {order.requested_for
              ? ` • Scheduled for ${new Date(order.requested_for).toLocaleString()}`
              : ""}
          </p>
        )}

        {order.gift_note && (
          <p className="mt-3 rounded-[var(--radius-sm)] bg-[var(--surface-canvas)] p-3 text-sm">
            <strong>Gift note:</strong> {order.gift_note}
          </p>
        )}

        <ul className="mt-6 space-y-2 border-t border-[var(--border-warm)] pt-4 text-sm">
          {order.items.map((item) => (
            <li key={item.id} className="flex justify-between">
              <span>
                {item.quantity} &times; {item.title_snapshot}
              </span>
              <span className="font-semibold">{formatPaise(item.line_total_paise)}</span>
            </li>
          ))}
        </ul>

        <div className="mt-4 space-y-1.5 border-t border-[var(--border-warm)] pt-3 text-sm">
          <div className="flex justify-between">
            <span className="text-[var(--ink-secondary)]">Subtotal</span>
            <span>{formatPaise(order.subtotal_paise)}</span>
          </div>
          {(order.discount_paise ?? 0) > 0 && (
            <div className="flex justify-between text-[var(--status-success-fg)]">
              <span>
                Discount{order.coupon_code_snapshot ? ` (${order.coupon_code_snapshot})` : ""}
              </span>
              <span>-{formatPaise(order.discount_paise ?? 0)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-[var(--ink-secondary)]">Tax / GST</span>
            <span>
              {order.tax_paise > 0
                ? formatPaise(order.tax_paise)
                : `${formatPaise(0)} (GST details pending)`}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--ink-secondary)]">Delivery Fee</span>
            <span>{formatPaise(order.delivery_fee_paise)}</span>
          </div>
          <div className="flex justify-between border-t border-[var(--border-warm)] pt-2 text-base font-bold text-[var(--brand-green-900)]">
            <span>Total</span>
            <span>{formatPaise(order.total_paise)}</span>
          </div>
        </div>

        {order.statusHistory && order.statusHistory.length > 0 && (
          <section className="mt-6 border-t border-[var(--border-warm)] pt-4">
            <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--brand-green-900)]">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Status Timeline
            </h2>
            <ul className="mt-2 space-y-1.5 text-xs text-[var(--ink-secondary)]">
              {order.statusHistory.map((h, idx) => (
                <li key={`${h.to_status}-${h.created_at}-${idx}`}>
                  <strong className="text-[var(--ink-primary)]">{h.to_status}</strong> &bull;{" "}
                  {new Date(h.created_at).toLocaleString()}
                  {h.note ? ` — ${h.note}` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}

        <Link
          to="/"
          className="mt-6 inline-flex min-h-11 items-center rounded-full bg-[var(--brand-green-700)] px-5 py-2 text-sm font-semibold text-white"
        >
          Back to menu
        </Link>
      </div>
    </div>
  );
}

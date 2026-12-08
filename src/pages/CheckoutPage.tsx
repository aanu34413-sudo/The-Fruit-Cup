import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { useServerQuote } from "@/hooks/useServerQuote";
import { supabase } from "@/utils/supabase";
import { formatPaise } from "@/utils/currency";

interface BranchOption {
  id: string;
  code: string;
  name: string;
  address_line1: string | null;
  city: string | null;
  is_default: boolean;
}

interface SavedAddress {
  id: string;
  label: string;
  recipient_name: string;
  phone: string;
  address_line1: string;
  city: string;
  postal_code: string;
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const { items, subtotalPaise, clearCart } = useCart();
  const { user, accessToken } = useAuth();

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [branchId, setBranchId] = useState<string>("");
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);

  const [fulfillmentType, setFulfillmentType] = useState<"PICKUP" | "LOCAL_DELIVERY">("PICKUP");
  const [customerName, setCustomerName] = useState(user?.fullName ?? "");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState(user?.email ?? "");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryPostal, setDeliveryPostal] = useState("");
  const [isPartyOrder, setIsPartyOrder] = useState(false);
  const [requestedFor, setRequestedFor] = useState("");
  const [giftNote, setGiftNote] = useState("");
  const [couponDraft, setCouponDraft] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [paymentChoice, setPaymentChoice] = useState<"CASH" | "RAZORPAY_UPI">("CASH");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      setCustomerName((prev) => prev || user.fullName);
      setCustomerEmail((prev) => prev || user.email);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/store/catalog")
      .then((r) => r.json())
      .then((data: { branches?: BranchOption[] }) => {
        if (cancelled) return;
        const list = data.branches ?? [];
        setBranches(list);
        const def = list.find((b) => b.is_default) ?? list[0];
        if (def) {
          setBranchId((prev) => prev || def.id);
        }
      })
      .catch(() => {
        // Ignore non-blocking branch fetch failure; server revalidates
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!supabase || !user) return;
    let cancelled = false;
    void supabase
      .from("customer_addresses")
      .select("id, label, recipient_name, phone, address_line1, city, postal_code")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .then(({ data }) => {
        if (!cancelled && data) {
          setSavedAddresses(data as SavedAddress[]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const { quote, loading: quoteLoading } = useServerQuote({
    items,
    couponCode: appliedCoupon,
    fulfillmentType,
    branchId: branchId || null,
    deliveryPostal,
    isPartyOrder,
    requestedFor,
  });

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <h1 className="font-serif text-2xl font-bold text-[var(--brand-green-900)]">Checkout</h1>
        <p className="mt-2 text-sm text-[var(--ink-secondary)]">Your bag is empty.</p>
        <Link to="/" className="mt-4 inline-block font-semibold underline">
          Browse menu
        </Link>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (quote?.hasUnavailableItems) {
      setError("Remove sold-out or unavailable items in your bag before placing the order.");
      return;
    }
    if (quote?.partyLeadError) {
      setError(quote.partyLeadError);
      return;
    }
    if (quote?.couponError) {
      setError(quote.couponError);
      return;
    }
    if (quote?.deliveryError) {
      setError(quote.deliveryError);
      return;
    }

    setSubmitting(true);
    try {
      const paymentMethod =
        paymentChoice === "RAZORPAY_UPI"
          ? "RAZORPAY_UPI"
          : fulfillmentType === "PICKUP"
            ? "CASH_ON_PICKUP"
            : "CASH_ON_DELIVERY";
      const res = await fetch("/api/store/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          customerName,
          customerPhone,
          customerEmail,
          fulfillmentType,
          branchId: branchId || null,
          deliveryAddress: fulfillmentType === "LOCAL_DELIVERY" ? deliveryAddress : null,
          deliveryPostal: fulfillmentType === "LOCAL_DELIVERY" ? deliveryPostal : null,
          paymentMethod,
          isPartyOrder,
          requestedFor: requestedFor || null,
          giftNote: giftNote || null,
          couponCode: quote?.couponCodeApplied ?? (appliedCoupon || null),
          items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        order?: { order_number: string };
        receiptToken?: string | null;
        razorpay?: {
          keyId: string;
          orderId: string;
          amountPaise: number;
          currency: string;
        };
      };
      if (!res.ok || !payload.order) {
        setError(payload.error ?? "Unable to place order.");
        return;
      }

      const tokenQs = payload.receiptToken
        ? `?token=${encodeURIComponent(payload.receiptToken)}`
        : "";
      const receiptDest = `/orders/${payload.order.order_number}${tokenQs}`;

      if (paymentMethod === "RAZORPAY_UPI" && payload.razorpay) {
        const scriptOk = await new Promise<boolean>((resolve) => {
          if ((window as unknown as { Razorpay?: unknown }).Razorpay) {
            resolve(true);
            return;
          }
          const s = document.createElement("script");
          s.src = "https://checkout.razorpay.com/v1/checkout.js";
          s.async = true;
          s.onload = () => resolve(true);
          s.onerror = () => resolve(false);
          document.body.appendChild(s);
        });

        const RazorpayCtor = (
          window as unknown as {
            Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
          }
        ).Razorpay;

        if (!scriptOk || !RazorpayCtor) {
          setError("Could not load Razorpay Checkout script. Open your order receipt to retry.");
          navigate(receiptDest);
          return;
        }

        const rzp = new RazorpayCtor({
          key: payload.razorpay.keyId,
          amount: payload.razorpay.amountPaise,
          currency: payload.razorpay.currency,
          name: "The Fruit Cup",
          description: `Order #${payload.order.order_number}`,
          order_id: payload.razorpay.orderId,
          prefill: {
            name: customerName,
            email: customerEmail || undefined,
            contact: customerPhone,
          },
          handler: async (resp: {
            razorpay_payment_id: string;
            razorpay_order_id: string;
            razorpay_signature: string;
          }) => {
            try {
              const verifyRes = await fetch("/api/store/payments/razorpay/verify", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
                },
                body: JSON.stringify({
                  orderNumber: payload.order!.order_number,
                  razorpayOrderId: resp.razorpay_order_id,
                  razorpayPaymentId: resp.razorpay_payment_id,
                  razorpaySignature: resp.razorpay_signature,
                  receiptToken: payload.receiptToken ?? null,
                }),
              });
              if (verifyRes.ok) {
                clearCart();
                navigate(receiptDest);
                return;
              }
              const vErr = (await verifyRes.json().catch(() => ({}))) as { error?: string };
              setError(vErr.error ?? "Payment verification pending. Check your order receipt.");
              navigate(receiptDest);
            } catch {
              setError("Payment callback could not reach verification server.");
              navigate(receiptDest);
            }
          },
          modal: {
            ondismiss: () => {
              setError("Payment window closed before completion. You can retry or place a cash order.");
            },
          },
        });
        rzp.open();
        return;
      }

      clearCart();
      navigate(receiptDest);
    } finally {
      setSubmitting(false);
    }
  }

  const verifiedSubtotal = quote ? quote.subtotalPaise : subtotalPaise;
  const discountPaise = quote?.discountPaise ?? 0;
  const totalPayable = quote ? quote.totalPaise : subtotalPaise;

  return (
    <form
      onSubmit={handleSubmit}
      className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:px-8"
    >
      <div className="space-y-6 lg:col-span-8">
        <h1 className="font-serif text-3xl font-bold text-[var(--brand-green-900)]">Checkout</h1>
        {error && (
          <div
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
          >
            {error}
          </div>
        )}

        {quote?.hasUnavailableItems && (
          <div
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
          >
            Some items in your bag are no longer available.{" "}
            <Link to="/cart" className="font-bold underline">
              Review your bag
            </Link>
            .
          </div>
        )}

        <section className="space-y-4 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5">
          <h2 className="font-serif text-lg font-bold text-[var(--brand-green-900)]">
            1. Fulfillment Option
          </h2>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setFulfillmentType("PICKUP")}
              className={`min-h-11 rounded-full px-5 py-2 text-sm font-semibold ${
                fulfillmentType === "PICKUP"
                  ? "bg-[var(--brand-green-700)] text-white"
                  : "border border-[var(--border-warm)]"
              }`}
            >
              Shop Pickup
            </button>
            <button
              type="button"
              onClick={() => setFulfillmentType("LOCAL_DELIVERY")}
              className={`min-h-11 rounded-full px-5 py-2 text-sm font-semibold ${
                fulfillmentType === "LOCAL_DELIVERY"
                  ? "bg-[var(--brand-green-700)] text-white"
                  : "border border-[var(--border-warm)]"
              }`}
            >
              Local Delivery
            </button>
          </div>

          {branches.length > 0 && (
            <div>
              <label htmlFor="checkout-branch" className="block text-xs font-semibold">
                Shop / Fulfillment Location
              </label>
              <select
                id="checkout-branch"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.city ? ` (${b.city})` : ""}
                    {b.address_line1 ? ` — ${b.address_line1}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>

        <section className="space-y-4 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5">
          <h2 className="font-serif text-lg font-bold text-[var(--brand-green-900)]">
            2. Contact Details
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              placeholder="Full Name"
              aria-label="Full Name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <input
              required
              placeholder="Phone Number"
              aria-label="Phone Number"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
          </div>
          <input
            type="email"
            placeholder="Email (optional)"
            aria-label="Email"
            value={customerEmail}
            onChange={(e) => setCustomerEmail(e.target.value)}
            className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
          />

          {fulfillmentType === "LOCAL_DELIVERY" && (
            <div className="space-y-3">
              {savedAddresses.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                    Saved addresses:
                  </span>
                  {savedAddresses.map((addr) => (
                    <button
                      key={addr.id}
                      type="button"
                      onClick={() => {
                        setCustomerName((prev) => prev || addr.recipient_name);
                        setCustomerPhone((prev) => prev || addr.phone);
                        setDeliveryAddress(`${addr.address_line1}${addr.city ? `, ${addr.city}` : ""}`);
                        setDeliveryPostal(addr.postal_code);
                      }}
                      className="min-h-9 rounded-full border border-[var(--brand-green-200)] bg-[var(--surface-tint-green)] px-3 py-1 text-xs font-semibold text-[var(--brand-green-900)] hover:opacity-90"
                    >
                      Use {addr.label} ({addr.postal_code})
                    </button>
                  ))}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  required
                  placeholder="Delivery Street Address"
                  aria-label="Delivery Street Address"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm sm:col-span-2"
                />
                <input
                  required
                  placeholder="Postal / PIN Code"
                  aria-label="Postal / PIN Code"
                  value={deliveryPostal}
                  onChange={(e) => setDeliveryPostal(e.target.value)}
                  className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
                />
              </div>
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5">
          <h2 className="font-serif text-lg font-bold text-[var(--brand-green-900)]">
            3. Party Order, Coupons &amp; Gift Note
          </h2>
          <label className="inline-flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={isPartyOrder}
              onChange={(e) => setIsPartyOrder(e.target.checked)}
            />
            Party-size / event order
          </label>
          {isPartyOrder && (
            <div className="space-y-1">
              <input
                required
                type="datetime-local"
                aria-label="Requested Date and Time"
                value={requestedFor}
                onChange={(e) => setRequestedFor(e.target.value)}
                className="block min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
              {quote?.settings?.party_order_min_lead_hrs ? (
                <p className="text-xs text-[var(--ink-secondary)]">
                  Requires at least {quote.settings.party_order_min_lead_hrs} hours advance notice.
                </p>
              ) : null}
              {quote?.partyLeadError && (
                <p className="text-xs font-semibold text-[var(--status-danger-fg)]">
                  {quote.partyLeadError}
                </p>
              )}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <label htmlFor="coupon-code" className="block text-xs font-semibold">
              Coupon / Offer Code (Optional)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="coupon-code"
                placeholder="Enter offer code"
                value={couponDraft}
                onChange={(e) => setCouponDraft(e.target.value.toUpperCase())}
                className="min-h-11 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm uppercase"
              />
              <button
                type="button"
                onClick={() => setAppliedCoupon(couponDraft.trim())}
                className="min-h-11 rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-tint-green)] px-5 py-2 text-xs font-semibold text-[var(--brand-green-900)]"
              >
                Apply
              </button>
              {appliedCoupon && (
                <button
                  type="button"
                  onClick={() => {
                    setCouponDraft("");
                    setAppliedCoupon("");
                  }}
                  className="min-h-11 rounded-full border border-[var(--border-warm)] px-4 py-2 text-xs font-semibold"
                >
                  Clear
                </button>
              )}
            </div>
            {quote?.couponError && (
              <p role="alert" className="text-xs font-semibold text-[var(--status-danger-fg)]">
                {quote.couponError}
              </p>
            )}
            {quote?.couponCodeApplied && discountPaise > 0 && (
              <p role="status" className="text-xs font-semibold text-[var(--status-success-fg)]">
                Applied {quote.couponCodeApplied}: -{formatPaise(discountPaise)} saved.
              </p>
            )}
          </div>

          <textarea
            rows={2}
            maxLength={250}
            placeholder="Optional gift note..."
            aria-label="Gift note"
            value={giftNote}
            onChange={(e) => setGiftNote(e.target.value)}
            className="w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3 text-sm"
          />
        </section>

        <section className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5 text-sm">
          <h2 className="font-serif text-lg font-bold text-[var(--brand-green-900)]">
            4. Payment Method
          </h2>
          <div className="space-y-2">
            <label className="flex items-center gap-2 font-semibold text-[var(--brand-green-900)]">
              <input
                type="radio"
                name="paymentChoice"
                checked={paymentChoice === "CASH"}
                onChange={() => setPaymentChoice("CASH")}
              />
              {fulfillmentType === "PICKUP" ? "Cash on Pickup" : "Cash on Delivery"}
            </label>
            <label
              className={`flex items-center gap-2 font-semibold ${
                quote?.razorpay?.isConfigured
                  ? "text-[var(--brand-green-900)]"
                  : "text-[var(--ink-secondary)]"
              }`}
            >
              <input
                type="radio"
                name="paymentChoice"
                disabled={!quote?.razorpay?.isConfigured}
                checked={paymentChoice === "RAZORPAY_UPI"}
                onChange={() => setPaymentChoice("RAZORPAY_UPI")}
              />
              Razorpay UPI / Online Checkout{" "}
              {!quote?.razorpay?.isConfigured && "(Awaiting Razorpay keys on server)"}
            </label>
          </div>
        </section>
      </div>

      <aside className="h-fit space-y-3 rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 lg:col-span-4">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
            Order Summary
          </h2>
          {quoteLoading && (
            <span className="text-xs text-[var(--ink-secondary)]" role="status">
              Updating...
            </span>
          )}
        </div>

        <div className="space-y-2 border-t border-[var(--border-warm)] pt-3 text-sm">
          <div className="flex justify-between">
            <span className="text-[var(--ink-secondary)]">Verified Subtotal</span>
            <span className="font-semibold">{formatPaise(verifiedSubtotal)}</span>
          </div>
          {discountPaise > 0 && (
            <div className="flex justify-between text-[var(--status-success-fg)]">
              <span>Discount ({quote?.couponCodeApplied})</span>
              <span className="font-semibold">-{formatPaise(discountPaise)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-[var(--ink-secondary)]">Tax / GST</span>
            <span className="text-xs font-medium text-[var(--ink-secondary)]">
              {quote && !quote.taxConfigured
                ? "Pending GST setup"
                : formatPaise(quote?.taxPaise ?? 0)}
            </span>
          </div>
          {fulfillmentType === "LOCAL_DELIVERY" && (
            <div className="flex justify-between">
              <span className="text-[var(--ink-secondary)]">Delivery Fee</span>
              <span className="text-xs font-medium text-[var(--ink-secondary)]">
                {quote && !quote.deliveryFeeConfigured
                  ? "Pending fee setup"
                  : formatPaise(quote?.deliveryFeePaise ?? 0)}
              </span>
            </div>
          )}
        </div>

        <div className="flex justify-between border-t border-[var(--border-warm)] pt-3 font-bold text-[var(--brand-green-900)]">
          <span>Order Total</span>
          <span>{formatPaise(totalPayable)}</span>
        </div>

        {quote && (!quote.taxConfigured || (fulfillmentType === "LOCAL_DELIVERY" && !quote.deliveryFeeConfigured)) && (
          <p className="rounded-[var(--radius-sm)] bg-[var(--fruit-mango-bg)] p-2.5 text-xs text-[var(--status-warning-fg)]">
            Tax/delivery fee rules are not yet finalized by the store owner in Admin Settings and are
            currently recorded at {formatPaise(0)}.
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || Boolean(quote?.hasUnavailableItems)}
          className="mt-2 min-h-12 w-full rounded-full bg-[var(--brand-green-700)] px-6 py-3 text-sm font-semibold text-white hover:bg-[var(--brand-green-800)] disabled:opacity-50"
        >
          {submitting ? "Placing Order..." : "Place Order"}
        </button>
      </aside>
    </form>
  );
}

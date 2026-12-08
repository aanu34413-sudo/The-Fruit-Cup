import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Heart, LogOut, MapPin, Package, Trash2, User } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/utils/supabase";
import { buildAuthRedirectUrl } from "@/utils/appUrl";
import { formatPaise } from "@/utils/currency";

interface AddressRow {
  id: string;
  label: string;
  recipient_name: string;
  phone: string;
  address_line1: string;
  city: string;
  postal_code: string;
}

interface WishlistRow {
  id: string;
  product_id: string;
  product: { id: string; slug: string; name: string } | null;
}

interface OrderRow {
  id: string;
  order_number: string;
  status: string;
  fulfillment_type: string;
  total_paise: number;
}

export function AccountPage() {
  const { user, signIn, signUp, signOut } = useAuth();
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [addresses, setAddresses] = useState<AddressRow[]>([]);
  const [wishlist, setWishlist] = useState<WishlistRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);

  const [addrLabel, setAddrLabel] = useState("Home");
  const [addrRecipient, setAddrRecipient] = useState("");
  const [addrPhone, setAddrPhone] = useState("");
  const [addrLine1, setAddrLine1] = useState("");
  const [addrCity, setAddrCity] = useState("");
  const [addrPostal, setAddrPostal] = useState("");
  const [editingAddrId, setEditingAddrId] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  const loadAccountData = useCallback(async () => {
    if (!supabase || !user) return;
    setError(null);
    const [addrRes, wishRes, ordRes] = await Promise.all([
      supabase.from("customer_addresses").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
      supabase.from("wishlist_items").select("id, product_id, product:products(id, slug, name)").eq("user_id", user.id),
      supabase.from("orders").select("id, order_number, status, fulfillment_type, total_paise").eq("customer_id", user.id).order("created_at", { ascending: false }),
    ]);
    if (addrRes.error || wishRes.error || ordRes.error) {
      setError(
        addrRes.error?.message ??
          wishRes.error?.message ??
          ordRes.error?.message ??
          "Could not load all account details.",
      );
    }
    setAddresses((addrRes.data as AddressRow[]) ?? []);
    setWishlist((wishRes.data as unknown as WishlistRow[]) ?? []);
    setOrders((ordRes.data as OrderRow[]) ?? []);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      setAddrRecipient((prev) => prev || user.fullName);
      void loadAccountData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [user, loadAccountData]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (authMode === "register") {
        await signUp(fullName, email, password);
      } else {
        await signIn(email, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddAddress(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || !user) return;
    setError(null);
    if (editingAddrId) {
      const { error: updErr } = await supabase
        .from("customer_addresses")
        .update({
          label: addrLabel,
          recipient_name: addrRecipient,
          phone: addrPhone,
          address_line1: addrLine1,
          city: addrCity,
          postal_code: addrPostal,
        })
        .eq("id", editingAddrId)
        .eq("user_id", user.id);
      if (updErr) {
        setError(updErr.message);
        return;
      }
      setEditingAddrId(null);
    } else {
      const { error: insErr } = await supabase.from("customer_addresses").insert({
        user_id: user.id,
        label: addrLabel,
        recipient_name: addrRecipient,
        phone: addrPhone,
        address_line1: addrLine1,
        city: addrCity,
        postal_code: addrPostal,
        is_default: addresses.length === 0,
      });
      if (insErr) {
        setError(insErr.message);
        return;
      }
    }
    setAddrLine1("");
    setAddrPostal("");
    await loadAccountData();
  }

  async function handlePasswordReset() {
    setError(null);
    setResetMessage(null);
    if (!supabase || !email.trim()) {
      setError("Enter your email address first to receive a password reset link.");
      return;
    }
    await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: buildAuthRedirectUrl("/account"),
    });
    setResetMessage("If an account exists for that email, a password reset link has been sent.");
  }

  async function handleDeleteAddress(id: string) {
    if (!supabase) return;
    await supabase.from("customer_addresses").delete().eq("id", id);
    await loadAccountData();
  }

  async function handleRemoveWishlist(id: string) {
    if (!supabase) return;
    await supabase.from("wishlist_items").delete().eq("id", id);
    await loadAccountData();
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-10 sm:px-6">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 rounded-full bg-[var(--surface-tint-green)] px-3.5 py-1.5 text-xs font-semibold uppercase text-[var(--brand-green-900)]">
              <User className="h-4 w-4" aria-hidden="true" />
              Customer Account
            </span>
            <div className="inline-flex rounded-full border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className={`rounded-full px-3 py-1 ${
                  authMode === "login" ? "bg-[var(--brand-green-700)] text-white" : ""
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("register")}
                className={`rounded-full px-3 py-1 ${
                  authMode === "register" ? "bg-[var(--brand-green-700)] text-white" : ""
                }`}
              >
                Register
              </button>
            </div>
          </div>

          <h1 className="mt-4 font-serif text-2xl font-bold text-[var(--brand-green-900)]">
            {authMode === "register" ? "Create Customer Account" : "Sign in to Your Account"}
          </h1>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
            {authMode === "register" && (
              <div>
                <label htmlFor="acc-name" className="block text-xs font-semibold">
                  Full Name
                </label>
                <input
                  id="acc-name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
                />
              </div>
            )}
            <div>
              <label htmlFor="acc-email" className="block text-xs font-semibold">
                Email Address
              </label>
              <input
                id="acc-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="acc-pass" className="block text-xs font-semibold">
                Password (min 6 characters)
              </label>
              <input
                id="acc-pass"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-12 w-full rounded-full bg-[var(--brand-green-700)] px-6 py-3 text-sm font-semibold text-white hover:bg-[var(--brand-green-800)]"
            >
              {submitting ? "Please wait..." : authMode === "register" ? "Create Account" : "Sign In"}
            </button>
            {authMode === "login" && (
              <button
                type="button"
                onClick={() => void handlePasswordReset()}
                className="w-full text-center text-xs font-semibold text-[var(--brand-green-900)] hover:underline"
              >
                Forgot password? Send reset link
              </button>
            )}
            {resetMessage && (
              <p role="status" className="text-xs font-medium text-[var(--status-success-fg)]">
                {resetMessage}
              </p>
            )}
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
        <div>
          <p className="text-xs font-semibold uppercase text-[var(--brand-green-700)]">
            {user.email} &bull; {user.role}
          </p>
          <h1 className="mt-1 font-serif text-3xl font-bold text-[var(--brand-green-900)]">
            Welcome, {user.fullName}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-4 py-2 text-sm font-semibold"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign out
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
        >
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
          <div className="flex items-center gap-2 font-serif text-xl font-bold text-[var(--brand-green-900)]">
            <MapPin className="h-5 w-5" aria-hidden="true" />
            <h2>Saved Addresses ({addresses.length})</h2>
          </div>

          <form onSubmit={handleAddAddress} className="grid gap-3 sm:grid-cols-2">
            <input
              aria-label="Label"
              required
              placeholder="Label (Home)"
              value={addrLabel}
              onChange={(e) => setAddrLabel(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <input
              aria-label="Recipient"
              required
              placeholder="Recipient name"
              value={addrRecipient}
              onChange={(e) => setAddrRecipient(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <input
              aria-label="Phone"
              required
              placeholder="Phone"
              value={addrPhone}
              onChange={(e) => setAddrPhone(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <input
              aria-label="City"
              required
              placeholder="City"
              value={addrCity}
              onChange={(e) => setAddrCity(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <input
              aria-label="Street address"
              required
              placeholder="Street address"
              value={addrLine1}
              onChange={(e) => setAddrLine1(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <input
              aria-label="Postal code"
              required
              placeholder="Postal / PIN code"
              value={addrPostal}
              onChange={(e) => setAddrPostal(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button
                type="submit"
                className="min-h-11 flex-1 rounded-full bg-[var(--brand-green-700)] px-4 py-2 text-sm font-semibold text-white"
              >
                {editingAddrId ? "Update Address" : "Save Address"}
              </button>
              {editingAddrId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingAddrId(null);
                    setAddrLine1("");
                    setAddrPostal("");
                  }}
                  className="min-h-11 rounded-full border border-[var(--border-warm)] px-4 py-2 text-sm font-semibold"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <ul className="space-y-2">
            {addresses.map((addr) => (
              <li
                key={addr.id}
                className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3 text-sm"
              >
                <div>
                  <p className="font-bold">
                    {addr.label} — {addr.recipient_name}
                  </p>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    {addr.address_line1}, {addr.city} {addr.postal_code}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAddrId(addr.id);
                      setAddrLabel(addr.label);
                      setAddrRecipient(addr.recipient_name);
                      setAddrPhone(addr.phone);
                      setAddrLine1(addr.address_line1);
                      setAddrCity(addr.city);
                      setAddrPostal(addr.postal_code);
                    }}
                    className="min-h-9 rounded-full border border-[var(--border-warm)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)]"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    aria-label="Delete address"
                    onClick={() => void handleDeleteAddress(addr.id)}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-warm)] text-[var(--ink-secondary)] hover:text-[var(--status-danger-fg)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-6">
          <section className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
            <div className="flex items-center gap-2 font-serif text-xl font-bold text-[var(--brand-green-900)]">
              <Heart className="h-5 w-5" aria-hidden="true" />
              <h2>Wishlist ({wishlist.length})</h2>
            </div>
            <ul className="mt-3 space-y-2">
              {wishlist.map((w) => (
                <li
                  key={w.id}
                  className="flex items-center justify-between rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3 text-sm"
                >
                  <Link to={`/products/${w.product?.slug ?? ""}`} className="font-semibold hover:underline">
                    {w.product?.name ?? "Item"}
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleRemoveWishlist(w.id)}
                    className="text-xs font-semibold text-[var(--status-danger-fg)] hover:underline"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
            <div className="flex items-center gap-2 font-serif text-xl font-bold text-[var(--brand-green-900)]">
              <Package className="h-5 w-5" aria-hidden="true" />
              <h2>Your Orders ({orders.length})</h2>
            </div>
            <ul className="mt-3 space-y-2">
              {orders.map((o) => (
                <li
                  key={o.id}
                  className="flex items-center justify-between rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3 text-sm"
                >
                  <div>
                    <Link to={`/orders/${o.order_number}`} className="font-bold hover:underline">
                      #{o.order_number}
                    </Link>
                    <p className="text-xs text-[var(--ink-secondary)]">
                      {o.status} &bull; {formatPaise(o.total_paise)}
                    </p>
                  </div>
                  <Link to={`/orders/${o.order_number}`} className="text-xs font-semibold underline">
                    Receipt
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import { CreditCard, ImagePlus, Lock, LogOut, MessageSquare, Package, Settings, ShoppingCart, Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { getRoleDefaultPermissions, type Role } from "@/modules/auth/permissions";
import { formatPaise } from "@/utils/currency";

interface AdminCategory {
  id: string;
  slug: string;
  name: string;
}

interface AdminProduct {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  image_url: string | null;
  is_seasonal: boolean;
  is_party_eligible: boolean;
  is_active: boolean;
  category?: { name: string };
  variants?: Array<{ id: string; sku: string; label: string; unit_type: string; price_paise: number }>;
}

interface AdminOrder {
  id: string;
  order_number: string;
  customer_name: string;
  fulfillment_type: string;
  delivery_staff_id: string | null;
  status: string;
  payment_method: string;
  total_paise: number;
}

interface StaffProfileMeta {
  department?: string | null;
  status?: string;
  assigned_branch_id?: string | null;
}

interface AdminStaffMember {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  staff_profiles?: StaffProfileMeta | StaffProfileMeta[] | null;
  user_roles?: Array<{ is_active?: boolean; roles?: { key?: string; name?: string } | null }>;
  permission_overrides?: Array<{ permission: string; allowed: boolean }>;
}

interface AdminAuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata?: Record<string, unknown> | null;
  created_at: string;
}

interface AdminBranch {
  id: string;
  code: string;
  name: string;
  is_default: boolean;
}

interface AdminPaymentTransaction {
  id: string;
  order_id: string;
  provider: string;
  payment_method: string;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  amount_paise: number;
  currency: string;
  status: string;
  created_at: string;
  order?: {
    order_number: string;
    customer_name: string;
    customer_phone_masked: string;
  } | null;
  refunds?: Array<{
    id: string;
    provider_refund_id: string | null;
    amount_paise: number;
    reason: string | null;
    status: string;
  }>;
}

interface AdminRazorpayStatus {
  isConfigured: boolean;
  isLiveMode: boolean;
  keyIdMasked: string | null;
  hasWebhookSecret: boolean;
  enabledMethods: string[];
}

interface AdminReviewItem {
  id: string;
  author_display_name: string;
  rating: number;
  comment: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  created_at: string;
  product?: { name: string; slug: string } | null;
}

function resolveMemberRoleKey(member: AdminStaffMember): string {
  const active = (member.user_roles ?? []).find((ur) => ur.is_active !== false && ur.roles?.key);
  return active?.roles?.key ?? "order_staff";
}

function resolveMemberAppRole(roleKey: string): Role {
  if (roleKey === "super_admin" || roleKey === "admin") return "ADMIN";
  if (roleKey === "order_staff") return "ORDER_STAFF";
  if (roleKey === "delivery_staff") return "DELIVERY_STAFF";
  return "CUSTOMER";
}

function resolveStaffMeta(member: AdminStaffMember): StaffProfileMeta {
  const sp = Array.isArray(member.staff_profiles)
    ? member.staff_profiles[0]
    : member.staff_profiles;
  return sp ?? {};
}

function resolveStaffStatus(member: AdminStaffMember): string {
  const sp = resolveStaffMeta(member);
  if (sp.status === "removed") return "removed";
  if (!member.is_active || (sp.status && sp.status !== "active")) return "suspended";
  return "active";
}

export function AdminPage() {
  const {
    user,
    accessToken,
    loading: authLoading,
    signIn,
    sendMagicLink,
    sendPasswordSetupEmail,
    signOut,
  } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [magicLinkSent, setMagicLinkSent] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [tab, setTab] = useState<"catalog" | "orders" | "payments" | "reviews" | "settings" | "staff">("catalog");
  const [adminReviews, setAdminReviews] = useState<AdminReviewItem[]>([]);
  const [reviewsSchemaReady, setReviewsSchemaReady] = useState(true);
  const [paymentTxs, setPaymentTxs] = useState<AdminPaymentTransaction[]>([]);
  const [paymentsSchemaReady, setPaymentsSchemaReady] = useState(true);
  const [razorpayStatus, setRazorpayStatus] = useState<AdminRazorpayStatus | null>(null);
  const [refundReason, setRefundReason] = useState("Customer request");
  const [refundBusyId, setRefundBusyId] = useState<string | null>(null);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [branches, setBranches] = useState<AdminBranch[]>([]);
  const [staff, setStaff] = useState<AdminStaffMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [staffSchemaReady, setStaffSchemaReady] = useState(true);
  const [staffEmail, setStaffEmail] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffRoleKey, setStaffRoleKey] = useState<"order_staff" | "delivery_staff" | "admin">("order_staff");
  const [staffDept, setStaffDept] = useState("");
  const [staffBranchId, setStaffBranchId] = useState("");
  const [permDrafts, setPermDrafts] = useState<Record<string, Record<string, boolean>>>({});
  const [busyStaffId, setBusyStaffId] = useState<string | null>(null);
  const [pendingStaffConfirm, setPendingStaffConfirm] = useState<{
    userId: string;
    fullName: string;
    email: string;
    action: "suspend" | "remove";
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [catName, setCatName] = useState("");
  const [catSlug, setCatSlug] = useState("");
  const [prodCatId, setProdCatId] = useState("");
  const [prodName, setProdName] = useState("");
  const [prodSlug, setProdSlug] = useState("");
  const [prodDesc, setProdDesc] = useState("");
  const [prodImageUrl, setProdImageUrl] = useState("");
  const [prodSeasonal, setProdSeasonal] = useState(false);
  const [prodPartyEligible, setProdPartyEligible] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageUrlDrafts, setImageUrlDrafts] = useState<Record<string, string>>({});
  const [prodNameDrafts, setProdNameDrafts] = useState<Record<string, string>>({});
  const [prodDescDrafts, setProdDescDrafts] = useState<Record<string, string>>({});
  const [varProdId, setVarProdId] = useState("");
  const [varSku, setVarSku] = useState("");
  const [varLabel, setVarLabel] = useState("");
  const [varPriceRupees, setVarPriceRupees] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [gstin, setGstin] = useState("");

  const loadDashboard = useCallback(async () => {
    if (!accessToken || user?.role !== "ADMIN") return;
    setError(null);
    try {
      const res = await fetch("/api/admin/dashboard", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        categories?: AdminCategory[];
        products?: AdminProduct[];
        orders?: AdminOrder[];
        branches?: AdminBranch[];
        staff?: AdminStaffMember[];
        auditLogs?: AdminAuditLog[];
        staffSchemaReady?: boolean;
        settings?: { city?: string | null; country?: string | null; gstin?: string | null } | null;
      };
      if (!res.ok) {
        setError(data.error ?? "Run supabase/schema.sql in Supabase SQL Editor first.");
        return;
      }
      setCategories(data.categories ?? []);
      setProducts(data.products ?? []);
      setOrders(data.orders ?? []);
      setBranches(data.branches ?? []);
      setStaff(data.staff ?? []);
      setAuditLogs(data.auditLogs ?? []);
      if (typeof data.staffSchemaReady === "boolean") {
        setStaffSchemaReady(data.staffSchemaReady);
      }
      if (data.settings) {
        setCity(data.settings.city ?? "");
        setCountry(data.settings.country ?? "");
        setGstin(data.settings.gstin ?? "");
      }
    } catch {
      setError("Unable to reach Express Admin API.");
    }
  }, [accessToken, user]);

  const loadPayments = useCallback(async () => {
    if (!accessToken || user?.role !== "ADMIN") return;
    try {
      const res = await fetch("/api/admin/payments", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        paymentsSchemaReady?: boolean;
        razorpayConfig?: AdminRazorpayStatus;
        transactions?: AdminPaymentTransaction[];
      };
      if (typeof data.paymentsSchemaReady === "boolean") {
        setPaymentsSchemaReady(data.paymentsSchemaReady);
      }
      if (data.razorpayConfig) setRazorpayStatus(data.razorpayConfig);
      setPaymentTxs(data.transactions ?? []);
    } catch {
      // Non-blocking secondary tab load
    }
  }, [accessToken, user]);

  const loadReviews = useCallback(async () => {
    if (!accessToken || user?.role !== "ADMIN") return;
    try {
      const res = await fetch("/api/admin/reviews", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        reviewsSchemaReady?: boolean;
        reviews?: AdminReviewItem[];
      };
      if (typeof data.reviewsSchemaReady === "boolean") {
        setReviewsSchemaReady(data.reviewsSchemaReady);
      }
      setAdminReviews(data.reviews ?? []);
    } catch {
      // Non-blocking secondary tab load
    }
  }, [accessToken, user]);

  useEffect(() => {
    if (user?.role !== "ADMIN") return;
    const timer = window.setTimeout(() => {
      void loadDashboard();
      void loadPayments();
      void loadReviews();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [user, loadDashboard, loadPayments, loadReviews]);

  async function adminPost(url: string, method: string, body: unknown, okMsg: string): Promise<boolean> {
    setError(null);
    setFeedback(null);
    const res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const payload = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!res.ok) {
      setError(payload.error ?? "Admin operation failed");
      return false;
    }
    setFeedback(payload.message ?? okMsg);
    await loadDashboard();
    return true;
  }

  async function uploadImageFile(file: File): Promise<string | null> {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      setError("Please choose a JPG, PNG, WebP, or GIF image.");
      return null;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Image file must be 5 MB or smaller.");
      return null;
    }

    setError(null);
    setUploadingImage(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(",")[1] ?? "";
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          filename: file.name,
          contentType: file.type,
          dataBase64: base64,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        imageUrl?: string;
        error?: string;
      };
      if (!res.ok || !payload.imageUrl) {
        setError(payload.error ?? "Failed to upload image.");
        return null;
      }
      return payload.imageUrl;
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setMagicLinkSent(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? `${err.message} (Verify your email & password in Supabase Authentication -> Users, or use Magic Link below.)`
          : "Sign-in failed",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMagicLink() {
    setAuthError(null);
    setMagicLinkSent(null);
    if (!email.trim()) {
      setAuthError("Enter your Admin email address first.");
      return;
    }
    setSubmitting(true);
    try {
      await sendMagicLink(email);
      setMagicLinkSent(`Magic sign-in link sent to ${email.trim()}. Open it to enter /admin.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not send magic link");
    } finally {
      setSubmitting(false);
    }
  }

  if (authLoading) {
    return <div className="mx-auto max-w-4xl px-4 py-12 text-sm">Checking session...</div>;
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-10 sm:px-6">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 sm:p-8">
          <div className="inline-flex items-center gap-2 rounded-full bg-[var(--surface-tint-green)] px-3.5 py-1.5 text-xs font-semibold uppercase text-[var(--brand-green-900)]">
            <Lock className="h-4 w-4" aria-hidden="true" />
            Admin Login (Supabase Auth)
          </div>
          <h1 className="mt-4 font-serif text-2xl font-bold text-[var(--brand-green-900)] sm:text-3xl">
            Sign in to The Fruit Cup Admin
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Sign in with your Supabase Auth email &amp; password assigned{" "}
            <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5">super_admin</code> or{" "}
            <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5">admin</code> in{" "}
            <code>public.user_roles</code>.
          </p>

          {magicLinkSent && (
            <div
              role="status"
              className="mt-4 rounded-[var(--radius-sm)] border border-[var(--brand-green-200)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-fg)]"
            >
              {magicLinkSent}
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="mt-4 rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
            >
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="adm-email" className="block text-sm font-semibold">
                Email address
              </label>
              <input
                id="adm-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="adm-pass" className="block text-sm font-semibold">
                Password
              </label>
              <input
                id="adm-pass"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-12 w-full rounded-full bg-[var(--brand-green-700)] px-6 py-3 text-sm font-semibold text-white hover:bg-[var(--brand-green-800)]"
            >
              {submitting ? "Signing in..." : "Sign In to Admin Dashboard"}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleMagicLink()}
              className="min-h-11 w-full rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-canvas)] px-6 py-2.5 text-sm font-semibold text-[var(--brand-green-900)] hover:bg-[var(--surface-tint-green)]"
            >
              Send One-Click Magic Link to Email
            </button>
          </form>
        </section>
      </div>
    );
  }

  if (user.role !== "ADMIN") {
    return (
      <div className="mx-auto max-w-xl px-4 py-10">
        <div className="rounded-[var(--radius-lg)] border border-[var(--status-danger-fg)]/30 bg-[var(--surface-card)] p-6">
          <h1 className="font-serif text-2xl font-bold text-[var(--brand-green-900)]">
            Administrator Role Required (403)
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Signed in as <strong>{user.email}</strong> (role: <strong>{user.role}</strong>). Ensure
            your user has <code>super_admin</code> or <code>admin</code> in{" "}
            <code>public.user_roles</code>.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-4 min-h-11 rounded-full bg-[var(--brand-green-700)] px-5 py-2 text-sm font-semibold text-white"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
        <div>
          <p className="text-xs font-semibold uppercase text-[var(--brand-green-700)]">
            Signed in as {user.fullName} ({user.role})
          </p>
          <h1 className="mt-1 font-serif text-3xl font-bold text-[var(--brand-green-900)]">
            The Fruit Cup — Admin Dashboard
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

      <div role="tablist" className="flex flex-wrap gap-2 border-b border-[var(--border-warm)] pb-3">
        {[
          { id: "catalog", label: "Catalog & Variants", icon: Package },
          { id: "orders", label: "Orders", icon: ShoppingCart },
          { id: "payments", label: "Payments & Refunds", icon: CreditCard },
          { id: "reviews", label: "Reviews", icon: MessageSquare },
          { id: "settings", label: "Settings & Shops", icon: Settings },
          { id: "staff", label: "Staff", icon: Users },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${
                active
                  ? "bg-[var(--brand-green-700)] text-white"
                  : "border border-[var(--border-warm)] bg-[var(--surface-card)]"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div className="rounded-[var(--radius-sm)] border border-[var(--brand-green-200)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-fg)]">
          {feedback}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
        >
          {error}
        </div>
      )}

      {tab === "catalog" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void adminPost(
                  "/api/admin/categories",
                  "POST",
                  { name: catName, slug: catSlug, sortOrder: categories.length, isActive: true },
                  "Category added.",
                );
                setCatName("");
                setCatSlug("");
              }}
              className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5"
            >
              <h2 className="font-serif text-lg font-bold text-[var(--brand-green-900)]">
                Add Category
              </h2>
              <input
                required
                placeholder="Name (Dry Fruits)"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
              <input
                required
                placeholder="Slug (dry-fruits)"
                value={catSlug}
                onChange={(e) => setCatSlug(e.target.value)}
                className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
              <button
                type="submit"
                className="min-h-11 w-full rounded-full bg-[var(--brand-green-700)] px-4 py-2 text-sm font-semibold text-white"
              >
                Save Category
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await adminPost(
                  "/api/admin/products",
                  "POST",
                  {
                    categoryId: prodCatId || categories[0]?.id,
                    name: prodName,
                    slug: prodSlug,
                    description: prodDesc || null,
                    imageUrl: prodImageUrl || null,
                    isSeasonal: prodSeasonal,
                    isPartyEligible: prodPartyEligible,
                    isActive: true,
                    isPlaceholder: false,
                  },
                  "Product added.",
                );
                if (ok) {
                  setProdName("");
                  setProdSlug("");
                  setProdDesc("");
                  setProdImageUrl("");
                  setProdSeasonal(false);
                  setProdPartyEligible(false);
                }
              }}
              className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5"
            >
              <h2 className="font-serif text-lg font-bold text-[var(--brand-green-900)]">
                Add Product
              </h2>
              <select
                value={prodCatId || categories[0]?.id || ""}
                onChange={(e) => setProdCatId(e.target.value)}
                className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="Product Name"
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
              <input
                required
                placeholder="Slug"
                value={prodSlug}
                onChange={(e) => setProdSlug(e.target.value)}
                className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
              <input
                placeholder="Short description (optional)"
                value={prodDesc}
                onChange={(e) => setProdDesc(e.target.value)}
                className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
              <div className="space-y-2 rounded-[var(--radius-sm)] border border-[var(--brand-green-200)] bg-[var(--surface-canvas)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--brand-green-900)]">
                    Product Image
                  </span>
                  <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-tint-green)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-green-900)] hover:opacity-90">
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{uploadingImage ? "Uploading..." : "Add / Upload Image"}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      disabled={uploadingImage}
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const url = await uploadImageFile(file);
                        if (url) {
                          setProdImageUrl(url);
                          setFeedback("Image uploaded. Click Save Product to attach it.");
                        }
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
                <input
                  placeholder="Or paste Image URL (https://... or /uploads/...)"
                  value={prodImageUrl}
                  onChange={(e) => setProdImageUrl(e.target.value)}
                  className="min-h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-card)] px-2.5 text-xs"
                />
                {prodImageUrl && (
                  <img
                    src={prodImageUrl}
                    alt="Selected product preview"
                    className="h-16 w-16 rounded-lg border border-[var(--border-warm)] object-cover"
                  />
                )}
              </div>
              <div className="flex flex-wrap gap-4 px-1 text-xs font-semibold text-[var(--brand-green-900)]">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={prodSeasonal}
                    onChange={(e) => setProdSeasonal(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand-green-700)]"
                  />
                  <span>Seasonal</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={prodPartyEligible}
                    onChange={(e) => setProdPartyEligible(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand-green-700)]"
                  />
                  <span>Party-Size Eligible</span>
                </label>
              </div>
              <button
                type="submit"
                disabled={categories.length === 0 || uploadingImage}
                className="min-h-11 w-full rounded-full bg-[var(--brand-green-700)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Save Product
              </button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void adminPost(
                  "/api/admin/variants",
                  "POST",
                  {
                    productId: varProdId || products[0]?.id,
                    sku: varSku,
                    label: varLabel,
                    unitType: "pack",
                    pricePaise: Math.round(Number(varPriceRupees) * 100),
                  },
                  "Variant added.",
                );
                setVarSku("");
                setVarLabel("");
                setVarPriceRupees("");
              }}
              className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5"
            >
              <h2 className="font-serif text-lg font-bold text-[var(--brand-green-900)]">
                Add Variant &amp; Price
              </h2>
              <select
                value={varProdId || products[0]?.id || ""}
                onChange={(e) => setVarProdId(e.target.value)}
                className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="SKU (ALM-250)"
                value={varSku}
                onChange={(e) => setVarSku(e.target.value)}
                className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Label (250g)"
                  value={varLabel}
                  onChange={(e) => setVarLabel(e.target.value)}
                  className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
                />
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Price ₹"
                  value={varPriceRupees}
                  onChange={(e) => setVarPriceRupees(e.target.value)}
                  className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={products.length === 0}
                className="min-h-11 w-full rounded-full bg-[var(--brand-green-700)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Add Variant
              </button>
            </form>
          </div>

          <div className="space-y-3">
            <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
              Products ({products.length})
            </h2>
            {products.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4"
              >
                <div className="flex items-center gap-3.5">
                  {p.image_url ? (
                    <img
                      src={p.image_url}
                      alt={p.name}
                      className="h-14 w-14 shrink-0 rounded-lg border border-[var(--border-warm)] object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-dashed border-[var(--border-warm)] bg-[var(--surface-canvas)] text-[10px] text-[var(--ink-secondary)]">
                      No photo
                    </div>
                  )}
                  <div>
                    <p className="font-bold">{p.name}</p>
                    <p className="text-xs text-[var(--ink-secondary)]">
                      {p.category?.name} &bull;{" "}
                      {(p.variants ?? [])
                        .map((v) => `${v.label}: ${formatPaise(v.price_paise)}`)
                        .join(" | ") || "No variants yet"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-tint-green)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-green-900)] hover:opacity-90">
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{p.image_url ? "Change Image" : "Add Image"}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      disabled={uploadingImage}
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const url = await uploadImageFile(file);
                        if (url) {
                          await adminPost(
                            `/api/admin/products/${p.id}`,
                            "PATCH",
                            { imageUrl: url },
                            `Photo saved for ${p.name}.`,
                          );
                        }
                        e.target.value = "";
                      }}
                    />
                  </label>

                  <div className="flex items-center gap-1">
                    <input
                      aria-label={`Image URL for ${p.name}`}
                      placeholder="Paste https:// image URL"
                      value={imageUrlDrafts[p.id] ?? p.image_url ?? ""}
                      onChange={(e) =>
                        setImageUrlDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      className="min-h-9 w-44 rounded-full border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void adminPost(
                          `/api/admin/products/${p.id}`,
                          "PATCH",
                          { imageUrl: (imageUrlDrafts[p.id] ?? p.image_url ?? "").trim() || null },
                          `Image URL saved for ${p.name}.`,
                        )
                      }
                      className="min-h-9 rounded-full border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)]"
                    >
                      Save URL
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      void adminPost(
                        `/api/admin/products/${p.id}`,
                        "PATCH",
                        { isSeasonal: !p.is_seasonal },
                        "Updated seasonal state.",
                      )
                    }
                    className={`min-h-9 rounded-full border px-3 py-1 text-xs font-semibold ${
                      p.is_seasonal
                        ? "border-[var(--fruit-mango)] bg-[var(--fruit-mango-bg)] text-[var(--status-warning-fg)]"
                        : "border-[var(--border-warm)]"
                    }`}
                  >
                    {p.is_seasonal ? "Seasonal: ON" : "Seasonal: OFF"}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void adminPost(
                        `/api/admin/products/${p.id}`,
                        "PATCH",
                        { isPartyEligible: !p.is_party_eligible },
                        `Updated Party-Size status for ${p.name}.`,
                      )
                    }
                    className={`min-h-9 rounded-full border px-3 py-1 text-xs font-semibold ${
                      p.is_party_eligible
                        ? "border-[var(--fruit-berry)] bg-[var(--status-danger-bg)] text-[var(--fruit-berry)]"
                        : "border-[var(--border-warm)]"
                    }`}
                  >
                    {p.is_party_eligible ? "Party-Size: ON" : "Party-Size: OFF"}
                  </button>
                </div>

                <div className="mt-3 flex w-full flex-wrap items-center gap-2 border-t border-[var(--border-warm)] pt-3">
                  <input
                    aria-label={`Product name for ${p.name}`}
                    placeholder="Product Name"
                    value={prodNameDrafts[p.id] ?? p.name}
                    onChange={(e) =>
                      setProdNameDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    className="min-h-9 w-48 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-xs font-semibold"
                  />
                  <input
                    aria-label={`Short description for ${p.name}`}
                    placeholder="Short description (optional)"
                    value={prodDescDrafts[p.id] ?? p.description ?? ""}
                    onChange={(e) =>
                      setProdDescDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    className="min-h-9 min-w-[240px] flex-1 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void adminPost(
                        `/api/admin/products/${p.id}`,
                        "PATCH",
                        {
                          name: (prodNameDrafts[p.id] ?? p.name).trim(),
                          description: (prodDescDrafts[p.id] ?? p.description ?? "").trim() || null,
                        },
                        `Saved details for ${(prodNameDrafts[p.id] ?? p.name).trim()}.`,
                      )
                    }
                    className="min-h-9 rounded-full bg-[var(--brand-green-700)] px-4 text-xs font-semibold text-white hover:bg-[var(--brand-green-800)]"
                  >
                    Save Details
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "orders" && (
        <div className="space-y-3">
          <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
            Orders ({orders.length})
          </h2>
          {orders.map((o) => {
            const activeDeliveryStaff = staff.filter(
              (m) =>
                resolveStaffStatus(m) === "active" &&
                ["delivery_staff", "admin", "super_admin"].includes(resolveMemberRoleKey(m)),
            );
            return (
              <div
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4"
              >
                <div>
                  <p className="font-bold">
                    #{o.order_number} &bull; {o.status}
                  </p>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    {o.customer_name} &bull; {o.fulfillment_type} &bull; {formatPaise(o.total_paise)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {o.fulfillment_type === "LOCAL_DELIVERY" && (
                    <select
                      aria-label={`Assign delivery staff for #${o.order_number}`}
                      value={o.delivery_staff_id ?? ""}
                      onChange={(e) =>
                        void adminPost(
                          `/api/admin/orders/${o.id}/assign-delivery`,
                          "PATCH",
                          { deliveryStaffId: e.target.value || null },
                          `Updated delivery assignment for #${o.order_number}.`,
                        )
                      }
                      className="min-h-9 rounded-full border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-xs font-semibold"
                    >
                      <option value="">Unassigned delivery</option>
                      {activeDeliveryStaff.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name} ({resolveMemberRoleKey(d)})
                        </option>
                      ))}
                    </select>
                  )}
                  {o.status === "PLACED" && (
                    <button
                      type="button"
                      onClick={() =>
                        void adminPost(
                          `/api/admin/orders/${o.id}/status`,
                          "PATCH",
                          { expectedFromStatus: o.status, toStatus: "CONFIRMED" },
                          "Order confirmed.",
                        )
                      }
                      className="min-h-9 rounded-full bg-[var(--brand-green-700)] px-4 py-1.5 text-xs font-semibold text-white"
                    >
                      Confirm Order
                    </button>
                  )}
                  {o.status === "DELIVERED" && (
                    <button
                      type="button"
                      onClick={() =>
                        void adminPost(
                          `/api/admin/orders/${o.id}/status`,
                          "PATCH",
                          { expectedFromStatus: o.status, toStatus: "COMPLETED" },
                          "Order marked completed.",
                        )
                      }
                      className="min-h-9 rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-tint-green)] px-4 py-1.5 text-xs font-semibold text-[var(--brand-green-900)]"
                    >
                      Complete Order
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === "settings" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void adminPost(
                "/api/admin/settings",
                "PUT",
                { city: city || null, country: country || null, gstin: gstin || null },
                "Store settings saved.",
              );
            }}
            className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6"
          >
            <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
              Business &amp; GST Settings
            </h2>
            <input
              placeholder="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <input
              placeholder="Country"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <input
              placeholder="GSTIN (optional)"
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              className="min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <button
              type="submit"
              className="min-h-11 w-full rounded-full bg-[var(--brand-green-700)] px-4 py-2 text-sm font-semibold text-white"
            >
              Save Settings
            </button>
          </form>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
            <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
              Branches ({branches.length})
            </h2>
            <p className="mt-2 text-sm text-[var(--ink-secondary)]">
              Branches added in Supabase appear here for pickup and stock assignment.
            </p>
          </div>
        </div>
      )}

      {tab === "staff" && (
        <div className="space-y-6">
          {!staffSchemaReady && (
            <div
              role="status"
              className="rounded-[var(--radius-sm)] border border-[var(--fruit-mango)]/40 bg-[var(--fruit-mango-bg)] px-4 py-3 text-sm text-[var(--status-warning-fg)]"
            >
              <strong>Staff Migration Pending:</strong> Run{" "}
              <code>supabase/migrations/20261205_staff_panel.sql</code> in Supabase SQL Editor to
              enable per-user permission overrides, branch assignments, and Staff Audit History.
            </div>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusyStaffId("invite");
              try {
                const ok = await adminPost(
                  "/api/admin/staff",
                  "POST",
                  {
                    email: staffEmail,
                    fullName: staffName.trim() || undefined,
                    roleKey: staffRoleKey,
                    department: staffDept.trim() || null,
                    assignedBranchId: staffBranchId || null,
                    inviteIfMissing: true,
                  },
                  "Staff member added.",
                );
                if (ok) {
                  setStaffEmail("");
                  setStaffName("");
                  setStaffDept("");
                  setStaffBranchId("");
                }
              } finally {
                setBusyStaffId(null);
              }
            }}
            className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 sm:grid-cols-2 lg:grid-cols-3"
          >
            <div className="sm:col-span-2 lg:col-span-3">
              <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
                Add or Invite Staff Member
              </h2>
              <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                Assigns a role to an existing Supabase Auth account or sends a secure invite when{" "}
                <code>SUPABASE_SERVICE_ROLE_KEY</code> is configured on the server.
              </p>
            </div>
            <input
              type="email"
              required
              placeholder="Staff Email"
              aria-label="Staff Email"
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <input
              placeholder="Full Name (optional)"
              aria-label="Staff Full Name"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <select
              aria-label="Staff Role"
              value={staffRoleKey}
              onChange={(e) =>
                setStaffRoleKey(e.target.value as "order_staff" | "delivery_staff" | "admin")
              }
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            >
              <option value="order_staff">Order Staff (order_staff)</option>
              <option value="delivery_staff">Delivery Staff (delivery_staff)</option>
              <option value="admin">Admin (admin)</option>
            </select>
            <input
              placeholder="Department (e.g. Kitchen, Dispatch)"
              aria-label="Department"
              value={staffDept}
              onChange={(e) => setStaffDept(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            />
            <select
              aria-label="Assigned Branch"
              value={staffBranchId}
              onChange={(e) => setStaffBranchId(e.target.value)}
              className="min-h-11 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
            >
              <option value="">Any / Unassigned Branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busyStaffId === "invite"}
              className="min-h-11 rounded-full bg-[var(--brand-green-700)] px-5 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-green-800)] disabled:opacity-50"
            >
              {busyStaffId === "invite" ? "Adding / Inviting..." : "Add / Invite Staff"}
            </button>
          </form>

          {pendingStaffConfirm && (
            <div
              role="alertdialog"
              aria-labelledby="confirm-staff-title"
              className="space-y-3 rounded-[var(--radius-md)] border border-[var(--status-danger-fg)]/40 bg-[var(--status-danger-bg)] p-5 text-sm"
            >
              <h3 id="confirm-staff-title" className="font-bold text-[var(--status-danger-fg)]">
                {pendingStaffConfirm.action === "remove"
                  ? `Remove staff access for ${pendingStaffConfirm.fullName} (${pendingStaffConfirm.email})?`
                  : `Suspend staff access for ${pendingStaffConfirm.fullName} (${pendingStaffConfirm.email})?`}
              </h3>
              <p className="text-xs text-[var(--ink-primary)]">
                {pendingStaffConfirm.action === "remove"
                  ? "This revokes all active staff roles and permission overrides and reverts the user to customer status. Historical orders and audit logs remain preserved."
                  : "Suspending immediately blocks Staff Portal and API access while preserving their assigned role so you can reactivate them later."}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyStaffId === pendingStaffConfirm.userId}
                  onClick={async () => {
                    const target = pendingStaffConfirm;
                    setBusyStaffId(target.userId);
                    try {
                      if (target.action === "remove") {
                        await adminPost(
                          `/api/admin/staff/${target.userId}`,
                          "DELETE",
                          undefined,
                          `Removed staff access for ${target.fullName}.`,
                        );
                      } else {
                        await adminPost(
                          `/api/admin/staff/${target.userId}`,
                          "PATCH",
                          { isActive: false, staffStatus: "suspended" },
                          `Suspended ${target.fullName}.`,
                        );
                      }
                      setPendingStaffConfirm(null);
                    } finally {
                      setBusyStaffId(null);
                    }
                  }}
                  className="min-h-10 rounded-full bg-[var(--status-danger-fg)] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {pendingStaffConfirm.action === "remove"
                    ? "Confirm Remove Staff"
                    : "Confirm Suspend"}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingStaffConfirm(null)}
                  className="min-h-10 rounded-full border border-[var(--border-warm)] bg-[var(--surface-card)] px-4 py-1.5 text-xs font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="space-y-4 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
                Staff Accounts &amp; Role Permissions ({staff.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadDashboard()}
                className="min-h-9 rounded-full border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3.5 text-xs font-semibold hover:bg-[var(--surface-subtle)]"
              >
                Refresh Staff List
              </button>
            </div>

            {staff.length <= 1 && (
              <p className="rounded-[var(--radius-sm)] bg-[var(--surface-canvas)] p-3 text-xs text-[var(--ink-secondary)]">
                Only your own administrator account is listed right now (your role and access buttons
                are locked to prevent accidental lockout). Use{" "}
                <strong>Add or Invite Staff Member</strong> above to add Order or Delivery Staff.
              </p>
            )}

            <ul className="space-y-3">
              {staff.map((m) => {
                const roleKey = resolveMemberRoleKey(m);
                const appRole = resolveMemberAppRole(roleKey);
                const status = resolveStaffStatus(m);
                const meta = resolveStaffMeta(m);
                const branchObj = branches.find((b) => b.id === meta.assigned_branch_id);
                const isSelf = m.id === user.id;
                const ceilingPerms = getRoleDefaultPermissions(appRole);
                const savedMap = new Map(
                  (m.permission_overrides ?? []).map((ov) => [ov.permission, ov.allowed]),
                );
                const memberDraft = permDrafts[m.id] ?? {};
                const hasPendingPerms = Object.keys(memberDraft).some(
                  (p) => memberDraft[p] !== (savedMap.get(p) ?? true),
                );
                const isBusy = busyStaffId === m.id;

                return (
                  <li
                    key={m.id}
                    className="space-y-3 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-4 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-[var(--brand-green-900)]">
                          {m.full_name} {isSelf ? "(You)" : ""}
                        </p>
                        <p className="text-xs text-[var(--ink-secondary)]">
                          {m.email} &bull; Role: <strong>{roleKey}</strong> &bull; Status:{" "}
                          <strong
                            className={
                              status === "active"
                                ? "text-[var(--status-success-fg)]"
                                : "text-[var(--status-danger-fg)]"
                            }
                          >
                            {status}
                          </strong>
                          {meta.department ? ` • Dept: ${meta.department}` : ""}
                          {branchObj ? ` • Branch: ${branchObj.name}` : ""}
                        </p>
                      </div>

                      {!isSelf && (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Change role for ${m.email}`}
                            disabled={isBusy}
                            value={roleKey}
                            onChange={async (e) => {
                              setBusyStaffId(m.id);
                              try {
                                await adminPost(
                                  `/api/admin/staff/${m.id}`,
                                  "PATCH",
                                  { roleKey: e.target.value },
                                  `Updated role for ${m.full_name}.`,
                                );
                                setPermDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[m.id];
                                  return next;
                                });
                              } finally {
                                setBusyStaffId(null);
                              }
                            }}
                            className="min-h-9 rounded-full border border-[var(--border-warm)] bg-[var(--surface-card)] px-3 text-xs font-semibold"
                          >
                            <option value="order_staff">order_staff</option>
                            <option value="delivery_staff">delivery_staff</option>
                            <option value="admin">admin</option>
                            <option value="super_admin">super_admin</option>
                          </select>

                          {branches.length > 0 && (
                            <select
                              aria-label={`Assigned branch for ${m.email}`}
                              disabled={isBusy}
                              value={meta.assigned_branch_id ?? ""}
                              onChange={async (e) => {
                                setBusyStaffId(m.id);
                                try {
                                  await adminPost(
                                    `/api/admin/staff/${m.id}`,
                                    "PATCH",
                                    { assignedBranchId: e.target.value || null },
                                    `Updated branch for ${m.full_name}.`,
                                  );
                                } finally {
                                  setBusyStaffId(null);
                                }
                              }}
                              className="min-h-9 rounded-full border border-[var(--border-warm)] bg-[var(--surface-card)] px-3 text-xs font-semibold"
                            >
                              <option value="">Any Branch</option>
                              {branches.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                          )}

                          {status === "active" ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setPendingStaffConfirm({
                                  userId: m.id,
                                  fullName: m.full_name,
                                  email: m.email,
                                  action: "suspend",
                                })
                              }
                              className="min-h-9 rounded-full border border-[var(--border-warm)] bg-[var(--surface-card)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)]"
                            >
                              Suspend
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyStaffId(m.id);
                                try {
                                  await adminPost(
                                    `/api/admin/staff/${m.id}`,
                                    "PATCH",
                                    { isActive: true, staffStatus: "active" },
                                    `Reactivated ${m.full_name}.`,
                                  );
                                } finally {
                                  setBusyStaffId(null);
                                }
                              }}
                              className="min-h-9 rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-tint-green)] px-3 text-xs font-semibold text-[var(--brand-green-900)]"
                            >
                              Reactivate
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setError(null);
                              setFeedback(null);
                              setBusyStaffId(m.id);
                              try {
                                await sendPasswordSetupEmail(m.email, "/staff");
                                setFeedback(
                                  `Sent password setup link to ${m.email}. Staff can open the email link to choose their password.`,
                                );
                              } catch (err) {
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : "Failed to send password setup email.",
                                );
                              } finally {
                                setBusyStaffId(null);
                              }
                            }}
                            className="min-h-9 rounded-full border border-[var(--brand-green-200)] bg-[var(--surface-tint-green)] px-3 text-xs font-semibold text-[var(--brand-green-900)] hover:opacity-90"
                          >
                            Send Set-Password Link
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setPendingStaffConfirm({
                                userId: m.id,
                                fullName: m.full_name,
                                email: m.email,
                                action: "remove",
                              })
                            }
                            className="min-h-9 rounded-full border border-[var(--status-danger-fg)]/40 bg-[var(--status-danger-bg)] px-3 text-xs font-semibold text-[var(--status-danger-fg)]"
                          >
                            Remove Staff
                          </button>
                        </div>
                      )}
                    </div>

                    {!isSelf && ceilingPerms.length > 0 && (
                      <div className="space-y-2 border-t border-[var(--border-warm)] pt-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[var(--ink-secondary)]">
                            Permitted Actions (Capped to {appRole} ceiling — unchecking removes access):
                          </p>
                          {hasPendingPerms && (
                            <span className="rounded-full bg-[var(--fruit-mango-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--status-warning-fg)]">
                              Unsaved changes
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {ceilingPerms.map((perm) => {
                            const effectiveVal =
                              memberDraft[perm] ?? savedMap.get(perm) ?? true;
                            return (
                              <label
                                key={perm}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-warm)] bg-[var(--surface-card)] px-2.5 py-1 text-xs"
                              >
                                <input
                                  type="checkbox"
                                  disabled={isBusy}
                                  checked={effectiveVal}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setPermDrafts((prev) => ({
                                      ...prev,
                                      [m.id]: {
                                        ...(prev[m.id] ?? {}),
                                        [perm]: checked,
                                      },
                                    }));
                                  }}
                                  className="h-3.5 w-3.5 accent-[var(--brand-green-700)]"
                                />
                                <span>{perm}</span>
                              </label>
                            );
                          })}
                        </div>
                        {hasPendingPerms && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                const nextOverrides = ceilingPerms
                                  .map((p) => ({
                                    permission: p,
                                    allowed: memberDraft[p] ?? savedMap.get(p) ?? true,
                                  }))
                                  .filter((entry) => !entry.allowed);
                                setBusyStaffId(m.id);
                                try {
                                  const ok = await adminPost(
                                    `/api/admin/staff/${m.id}`,
                                    "PATCH",
                                    { permissionOverrides: nextOverrides },
                                    `Saved effective permissions for ${m.full_name}.`,
                                  );
                                  if (ok) {
                                    setPermDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[m.id];
                                      return next;
                                    });
                                  }
                                } finally {
                                  setBusyStaffId(null);
                                }
                              }}
                              className="min-h-9 rounded-full bg-[var(--brand-green-700)] px-4 py-1 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {isBusy ? "Saving..." : "Save Permissions"}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setPermDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[m.id];
                                  return next;
                                })
                              }
                              className="min-h-9 rounded-full border border-[var(--border-warm)] bg-[var(--surface-card)] px-3 py-1 text-xs font-semibold"
                            >
                              Reset
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
            <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
              Staff &amp; Access Audit History ({auditLogs.length})
            </h2>
            {auditLogs.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--ink-secondary)]">
                No audit entries recorded yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {auditLogs.map((log) => (
                  <li
                    key={log.id}
                    className="rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3"
                  >
                    <strong>{log.action}</strong> &bull; {log.target_type} ({log.target_id}) &bull;{" "}
                    {new Date(log.created_at).toLocaleString()}
                    {log.metadata?.email ? ` • ${String(log.metadata.email)}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === "payments" && (
        <div className="space-y-6">
          <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
            <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
              Razorpay Server Configuration (Read-Only Status)
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">
              API secrets and webhook secrets are stored strictly in server environment variables, never in database rows or browser code.
            </p>
            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3">
                <p className="text-xs text-[var(--ink-secondary)]">Gateway Status</p>
                <p className="font-bold">
                  {razorpayStatus?.isConfigured
                    ? razorpayStatus.isLiveMode
                      ? "Configured (Live Mode)"
                      : "Configured (Test Mode)"
                    : "Not Configured"}
                </p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3">
                <p className="text-xs text-[var(--ink-secondary)]">Public Key ID</p>
                <p className="font-mono text-xs font-bold">{razorpayStatus?.keyIdMasked ?? "Unset"}</p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3">
                <p className="text-xs text-[var(--ink-secondary)]">Webhook Secret</p>
                <p className="font-bold">{razorpayStatus?.hasWebhookSecret ? "Configured" : "Missing"}</p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-3">
                <p className="text-xs text-[var(--ink-secondary)]">Enabled Methods</p>
                <p className="font-bold">{razorpayStatus?.enabledMethods.join(", ") ?? "upi"}</p>
              </div>
            </div>
          </div>

          {!paymentsSchemaReady && (
            <div className="rounded-[var(--radius-md)] border border-[var(--fruit-mango)]/40 bg-[var(--fruit-mango-bg)] px-4 py-3 text-sm text-[var(--status-warning-fg)]">
              <strong>Phase 5 Migration Pending:</strong> Apply{" "}
              <code>supabase/migrations/20261207_phase5_payments_invoicing.sql</code> in Supabase SQL Editor to enable payment ledgers, webhooks, refunds, and immutable invoices.
            </div>
          )}

          <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
                Payment Transactions &amp; Refunds ({paymentTxs.length})
              </h2>
              <input
                aria-label="Default refund reason"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Refund reason"
                className="min-h-10 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-xs"
              />
            </div>

            {paymentTxs.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--ink-secondary)]">
                No Razorpay payment transactions recorded yet.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {paymentTxs.map((tx) => {
                  const canRefund = tx.status === "PAID" || tx.status === "PARTIALLY_REFUNDED";
                  return (
                    <div
                      key={tx.id}
                      className="rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-4 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold">
                            Order #{tx.order?.order_number ?? tx.order_id} &bull; {formatPaise(tx.amount_paise)} ({tx.currency})
                          </p>
                          <p className="text-xs text-[var(--ink-secondary)]">
                            {tx.order?.customer_name ?? "Customer"}{" "}
                            {tx.order?.customer_phone_masked ? `(${tx.order.customer_phone_masked})` : ""} &bull;{" "}
                            Razorpay Order: <code>{tx.provider_order_id ?? "—"}</code> &bull; Payment:{" "}
                            <code>{tx.provider_payment_id ?? "—"}</code>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-[var(--surface-tint-green)] px-3 py-1 text-xs font-bold text-[var(--brand-green-900)]">
                            {tx.status}
                          </span>
                          {canRefund && (
                            <button
                              type="button"
                              disabled={refundBusyId === tx.id}
                              onClick={async () => {
                                setRefundBusyId(tx.id);
                                const ok = await adminPost(
                                  `/api/admin/payments/${tx.id}/refund`,
                                  "POST",
                                  {
                                    reason: refundReason.trim() || "Admin refund",
                                    idempotencyKey: `refund-${tx.id}-${Date.now()}`,
                                  },
                                  "Refund request submitted to Razorpay.",
                                );
                                setRefundBusyId(null);
                                if (ok) await loadPayments();
                              }}
                              className="min-h-9 rounded-full border border-[var(--status-danger-fg)]/40 bg-[var(--status-danger-bg)] px-3 py-1 text-xs font-semibold text-[var(--status-danger-fg)]"
                            >
                              {refundBusyId === tx.id ? "Refunding..." : "Issue Full Refund"}
                            </button>
                          )}
                        </div>
                      </div>
                      {tx.refunds && tx.refunds.length > 0 && (
                        <ul className="mt-2 space-y-1 border-t border-[var(--border-warm)] pt-2 text-xs text-[var(--ink-secondary)]">
                          {tx.refunds.map((r) => (
                            <li key={r.id}>
                              Refund <code>{r.provider_refund_id ?? r.id}</code> &bull;{" "}
                              {formatPaise(r.amount_paise)} &bull; <strong>{r.status}</strong>
                              {r.reason ? ` — ${r.reason}` : ""}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "reviews" && (
        <div className="space-y-4">
          {!reviewsSchemaReady && (
            <div className="rounded-[var(--radius-md)] border border-[var(--fruit-mango)]/40 bg-[var(--fruit-mango-bg)] px-4 py-3 text-sm text-[var(--status-warning-fg)]">
              Apply <code>supabase/migrations/20261205_customer_completion.sql</code> in Supabase SQL Editor to enable customer review moderation.
            </div>
          )}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
            <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
              Customer Ratings &amp; Reviews ({adminReviews.length})
            </h2>
            {adminReviews.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--ink-secondary)]">
                No customer reviews submitted yet.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {adminReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] p-4 text-sm"
                  >
                    <div className="space-y-1">
                      <p className="font-bold">
                        {rev.product?.name ?? "Product"} &bull; {"★".repeat(rev.rating)} ({rev.rating}/5)
                      </p>
                      <p className="text-xs text-[var(--ink-secondary)]">
                        By {rev.author_display_name} &bull; {new Date(rev.created_at).toLocaleString()} &bull; Status:{" "}
                        <strong>{rev.status}</strong>
                      </p>
                      <p className="text-sm text-[var(--ink-primary)]">{rev.comment}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await adminPost(
                            `/api/admin/reviews/${rev.id}`,
                            "PATCH",
                            { status: "APPROVED" },
                            "Review approved and published.",
                          );
                          if (ok) await loadReviews();
                        }}
                        className="min-h-9 rounded-full bg-[var(--brand-green-700)] px-3.5 text-xs font-semibold text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await adminPost(
                            `/api/admin/reviews/${rev.id}`,
                            "PATCH",
                            { status: "REJECTED" },
                            "Review rejected.",
                          );
                          if (ok) await loadReviews();
                        }}
                        className="min-h-9 rounded-full border border-[var(--status-danger-fg)]/40 bg-[var(--status-danger-bg)] px-3.5 text-xs font-semibold text-[var(--status-danger-fg)]"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

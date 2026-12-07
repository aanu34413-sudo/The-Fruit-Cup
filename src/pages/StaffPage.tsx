import { useCallback, useEffect, useState } from "react";
import {
  ClipboardCheck,
  Lock,
  LogOut,
  MapPin,
  Phone,
  RefreshCw,
  Truck,
  User,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { formatPaise } from "@/utils/currency";
import type { FulfillmentType, OrderStatus } from "@/modules/orders/state-machine";

interface StaffOrderItem {
  id: string;
  title_snapshot: string;
  quantity: number;
}

interface StaffPrepOrder {
  id: string;
  order_number: string;
  status: OrderStatus;
  fulfillment_type: FulfillmentType;
  hasAssignedDeliveryStaff?: boolean;
  is_party_order: boolean;
  requested_for: string | null;
  gift_note: string | null;
  created_at: string;
  branch?: { id: string; name: string; city: string | null } | null;
  items: StaffOrderItem[];
}

interface StaffDeliveryOrder {
  id: string;
  order_number: string;
  status: OrderStatus;
  fulfillment_type: FulfillmentType;
  customer_name: string;
  customer_phone: string;
  delivery_address: string | null;
  delivery_postal: string | null;
  payment_method: string;
  cashToCollectPaise: number | null;
  requested_for: string | null;
  created_at: string;
  branch?: { id: string; name: string; city: string | null } | null;
  items: StaffOrderItem[];
}

interface StaffSelfProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: string;
  staffStatus: string;
  department: string | null;
  permissions: string[];
}

function getNextOrderStaffAction(
  status: OrderStatus,
  fulfillmentType: FulfillmentType,
): { toStatus: OrderStatus; label: string } | null {
  if (status === "PLACED") return { toStatus: "CONFIRMED", label: "Confirm Order" };
  if (status === "CONFIRMED") return { toStatus: "PREPARING", label: "Start Preparing" };
  if (status === "PREPARING" && fulfillmentType === "PICKUP") {
    return { toStatus: "READY_FOR_PICKUP", label: "Mark Ready for Pickup" };
  }
  if (status === "READY_FOR_PICKUP" && fulfillmentType === "PICKUP") {
    return { toStatus: "COMPLETED", label: "Complete Pickup" };
  }
  if (status === "PREPARING" && fulfillmentType === "LOCAL_DELIVERY") {
    return { toStatus: "OUT_FOR_DELIVERY", label: "Dispatch for Delivery" };
  }
  return null;
}

function getNextDeliveryAction(
  status: OrderStatus,
): { toStatus: OrderStatus; label: string } | null {
  if (status === "PREPARING") return { toStatus: "OUT_FOR_DELIVERY", label: "Start Delivery" };
  if (status === "OUT_FOR_DELIVERY") return { toStatus: "DELIVERED", label: "Mark Delivered" };
  return null;
}

export function StaffPage() {
  const {
    user,
    accessToken,
    loading: authLoading,
    passwordRecoveryMode,
    clearPasswordRecoveryMode,
    signIn,
    sendMagicLink,
    sendPasswordSetupEmail,
    updateOwnPassword,
    signOut,
    refreshProfile,
  } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [magicLinkSent, setMagicLinkSent] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<"orders" | "deliveries" | "profile">("orders");
  const [profile, setProfile] = useState<StaffSelfProfile | null>(null);
  const [prepOrders, setPrepOrders] = useState<StaffPrepOrder[]>([]);
  const [orderSummary, setOrderSummary] = useState({
    placed: 0,
    confirmed: 0,
    preparing: 0,
    readyForPickup: 0,
  });
  const [deliveries, setDeliveries] = useState<StaffDeliveryOrder[]>([]);
  const [deliverySummary, setDeliverySummary] = useState({
    assigned: 0,
    readyToPickUp: 0,
    outForDelivery: 0,
    delivered: 0,
  });

  const [loadingData, setLoadingData] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [fullNameInput, setFullNameInput] = useState("");
  const [phoneInput, setPhoneInput] = useState("");

  const perms = new Set(profile?.permissions ?? user?.permissions ?? []);
  const canReadOrders = perms.has("orders:read_all");
  const canUpdatePrep = perms.has("orders:update_prep_status");
  const canReadDeliveries = perms.has("deliveries:read_assigned");
  const canUpdateDeliveries = perms.has("deliveries:update_assigned_status");

  const loadWorkspace = useCallback(async () => {
    if (!accessToken || !user || user.role === "CUSTOMER" || user.staffStatus === "suspended") {
      return;
    }
    setLoadingData(true);
    setError(null);
    try {
      const meRes = await fetch("/api/staff/me", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const meData = (await meRes.json().catch(() => ({}))) as {
        profile?: StaffSelfProfile;
        error?: string;
      };
      if (!meRes.ok || !meData.profile) {
        setError(meData.error ?? "Unable to load staff profile.");
        return;
      }

      const loadedProfile = meData.profile;
      setProfile(loadedProfile);
      setFullNameInput(loadedProfile.fullName);
      setPhoneInput(loadedProfile.phone ?? "");

      const effectivePerms = new Set(loadedProfile.permissions);
      if (!effectivePerms.has("orders:read_all") && effectivePerms.has("deliveries:read_assigned")) {
        setActiveTab((prev) => (prev === "orders" ? "deliveries" : prev));
      }

      const tasks: Promise<void>[] = [];
      if (effectivePerms.has("orders:read_all")) {
        tasks.push(
          fetch("/api/staff/orders", {
            headers: { Authorization: `Bearer ${accessToken}` },
          })
            .then(async (r) => {
              const data = (await r.json().catch(() => ({}))) as {
                orders?: StaffPrepOrder[];
                summary?: typeof orderSummary;
                error?: string;
              };
              if (!r.ok) throw new Error(data.error ?? "Failed to load orders queue.");
              setPrepOrders(data.orders ?? []);
              if (data.summary) setOrderSummary(data.summary);
            }),
        );
      }

      if (effectivePerms.has("deliveries:read_assigned")) {
        tasks.push(
          fetch("/api/staff/deliveries", {
            headers: { Authorization: `Bearer ${accessToken}` },
          })
            .then(async (r) => {
              const data = (await r.json().catch(() => ({}))) as {
                deliveries?: StaffDeliveryOrder[];
                summary?: typeof deliverySummary;
                error?: string;
              };
              if (!r.ok) throw new Error(data.error ?? "Failed to load assigned deliveries.");
              setDeliveries(data.deliveries ?? []);
              if (data.summary) setDeliverySummary(data.summary);
            }),
        );
      }

      await Promise.all(tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load staff workspace.");
    } finally {
      setLoadingData(false);
    }
  }, [accessToken, user]);

  useEffect(() => {
    if (!user || user.role === "CUSTOMER" || user.staffStatus === "suspended") return;
    const timer = window.setTimeout(() => {
      void loadWorkspace();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [user, loadWorkspace]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setMagicLinkSent(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMagicLink() {
    setAuthError(null);
    setMagicLinkSent(null);
    if (!email.trim()) {
      setAuthError("Enter your staff email address first.");
      return;
    }
    setSubmitting(true);
    try {
      await sendMagicLink(email, "/staff");
      setMagicLinkSent(`Magic sign-in link sent to ${email.trim()}.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not send magic link.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePasswordSetupEmail() {
    setAuthError(null);
    setMagicLinkSent(null);
    if (!email.trim()) {
      setAuthError("Enter the staff email address first.");
      return;
    }
    setSubmitting(true);
    try {
      await sendPasswordSetupEmail(email, "/staff");
      setMagicLinkSent(
        `Password setup link sent to ${email.trim()}. Open the link in email to choose a staff password.`,
      );
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not send password setup link.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveNewPassword(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setError(null);
    setFeedback(null);
    if (newPassword.length < 8) {
      const msg = "Password must be at least 8 characters.";
      setAuthError(msg);
      setError(msg);
      return;
    }
    if (newPassword !== confirmPassword) {
      const msg = "Passwords do not match.";
      setAuthError(msg);
      setError(msg);
      return;
    }
    setSubmitting(true);
    try {
      await updateOwnPassword(newPassword);
      setNewPassword("");
      setConfirmPassword("");
      setFeedback("Your staff password has been updated. You can now sign in with email and password.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update password.";
      setAuthError(msg);
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTransition(
    endpoint: string,
    id: string,
    expectedFromStatus: OrderStatus,
    toStatus: OrderStatus,
    okMsg: string,
  ) {
    if (!accessToken) return;
    setError(null);
    setFeedback(null);
    setBusyId(id);
    try {
      const res = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ expectedFromStatus, toStatus }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Status update rejected.");
        await loadWorkspace();
        return;
      }
      setFeedback(okMsg);
      await loadWorkspace();
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveSelfProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/staff/me", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          fullName: fullNameInput,
          phone: phoneInput.trim() || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not update your profile.");
        return;
      }
      setFeedback("Profile contact details updated.");
      await refreshProfile();
      await loadWorkspace();
    } finally {
      setSubmitting(false);
    }
  }

  if (authLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-sm" role="status">
        Checking staff session...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-10 sm:px-6">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 sm:p-8">
          <div className="inline-flex items-center gap-2 rounded-full bg-[var(--surface-tint-green)] px-3.5 py-1.5 text-xs font-semibold uppercase text-[var(--brand-green-900)]">
            <Lock className="h-4 w-4" aria-hidden="true" />
            Staff Portal (Supabase Auth)
          </div>
          <h1 className="mt-4 font-serif text-2xl font-bold text-[var(--brand-green-900)] sm:text-3xl">
            Sign in to The Fruit Cup Staff
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Access is restricted to active{" "}
            <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5">order_staff</code>,{" "}
            <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5">delivery_staff</code>
            , and administrator accounts.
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
              <label htmlFor="staff-email" className="block text-sm font-semibold">
                Email address
              </label>
              <input
                id="staff-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="staff-pass" className="block text-sm font-semibold">
                Password
              </label>
              <input
                id="staff-pass"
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
              {submitting ? "Signing in..." : "Sign In to Staff Portal"}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleMagicLink()}
              className="min-h-11 w-full rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-canvas)] px-6 py-2.5 text-sm font-semibold text-[var(--brand-green-900)] hover:bg-[var(--surface-tint-green)]"
            >
              Send One-Click Magic Link
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handlePasswordSetupEmail()}
              className="w-full text-center text-xs font-semibold text-[var(--brand-green-900)] hover:underline"
            >
              First-time or Forgot Password? Send Set-Password Link
            </button>
          </form>
        </section>
      </div>
    );
  }

  if (passwordRecoveryMode && user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-10 sm:px-6">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 sm:p-8">
          <h1 className="font-serif text-2xl font-bold text-[var(--brand-green-900)]">
            Set Your Staff Password
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Choose a password for <strong>{user.email}</strong> to sign in on{" "}
            <code>/staff</code>.
          </p>
          {authError && (
            <div
              role="alert"
              className="mt-4 rounded-[var(--radius-sm)] border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
            >
              {authError}
            </div>
          )}
          <form onSubmit={handleSaveNewPassword} className="mt-5 space-y-4">
            <div>
              <label htmlFor="rec-pass" className="block text-sm font-semibold">
                New Password (min 8 characters)
              </label>
              <input
                id="rec-pass"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="rec-pass-confirm" className="block text-sm font-semibold">
                Confirm New Password
              </label>
              <input
                id="rec-pass-confirm"
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-12 w-full rounded-full bg-[var(--brand-green-700)] px-6 py-3 text-sm font-semibold text-white"
            >
              {submitting ? "Saving..." : "Save Staff Password"}
            </button>
            <button
              type="button"
              onClick={clearPasswordRecoveryMode}
              className="w-full text-center text-xs font-semibold text-[var(--ink-secondary)] hover:underline"
            >
              Skip for now
            </button>
          </form>
        </section>
      </div>
    );
  }

  if (user.role === "CUSTOMER" || user.staffStatus === "suspended") {
    return (
      <div className="mx-auto max-w-xl px-4 py-10">
        <div
          role="alert"
          className="rounded-[var(--radius-lg)] border border-[var(--status-danger-fg)]/30 bg-[var(--surface-card)] p-6"
        >
          <h1 className="font-serif text-2xl font-bold text-[var(--brand-green-900)]">
            {user.staffStatus === "suspended"
              ? "Staff Account Suspended (403)"
              : "Staff Role Required (403)"}
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            Signed in as <strong>{user.email}</strong> (role: <strong>{user.role}</strong>).
            {user.staffStatus === "suspended"
              ? " Your staff access is currently suspended. Contact an administrator."
              : " Ask an administrator to assign order_staff or delivery_staff access."}
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-4 min-h-11 rounded-full bg-[var(--brand-green-700)] px-5 py-2 text-sm font-semibold text-white"
          >
            Sign out to Sign In as Staff
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6">
        <div>
          <p className="text-xs font-semibold uppercase text-[var(--brand-green-700)]">
            Signed in as {profile?.fullName ?? user.fullName} &bull; {user.role}
            {profile?.department ? ` (${profile.department})` : ""}
          </p>
          <h1 className="mt-1 font-serif text-3xl font-bold text-[var(--brand-green-900)]">
            The Fruit Cup — Staff Workspace
          </h1>
          {user.role === "ADMIN" && (
            <p className="mt-1 text-xs text-[var(--ink-secondary)]">
              You are viewing this workspace using your active Admin session. Click{" "}
              <strong>Switch Account</strong> to sign in with an Order Staff or Delivery Staff login.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingData}
            onClick={() => void loadWorkspace()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--brand-green-700)] bg-[var(--surface-tint-green)] px-4 py-2 text-sm font-semibold text-[var(--brand-green-900)]"
          >
            <RefreshCw className={`h-4 w-4 ${loadingData ? "animate-spin" : ""}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-4 py-2 text-sm font-semibold"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Switch Account / Sign out
          </button>
        </div>
      </div>

      <div role="tablist" className="flex flex-wrap gap-2 border-b border-[var(--border-warm)] pb-3">
        {canReadOrders && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "orders"}
            onClick={() => setActiveTab("orders")}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${
              activeTab === "orders"
                ? "bg-[var(--brand-green-700)] text-white"
                : "border border-[var(--border-warm)] bg-[var(--surface-card)]"
            }`}
          >
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            Order Preparation ({prepOrders.length})
          </button>
        )}
        {canReadDeliveries && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "deliveries"}
            onClick={() => setActiveTab("deliveries")}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${
              activeTab === "deliveries"
                ? "bg-[var(--brand-green-700)] text-white"
                : "border border-[var(--border-warm)] bg-[var(--surface-card)]"
            }`}
          >
            <Truck className="h-4 w-4" aria-hidden="true" />
            My Deliveries ({deliveries.length})
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "profile"}
          onClick={() => setActiveTab("profile")}
          className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${
            activeTab === "profile"
              ? "bg-[var(--brand-green-700)] text-white"
              : "border border-[var(--border-warm)] bg-[var(--surface-card)]"
          }`}
        >
          <User className="h-4 w-4" aria-hidden="true" />
          My Profile &amp; Roles
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-[var(--radius-sm)] border border-[var(--brand-green-200)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-fg)]"
        >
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

      {activeTab === "orders" && canReadOrders && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4">
              <p className="text-xs text-[var(--ink-secondary)]">Placed</p>
              <p className="mt-1 text-2xl font-bold text-[var(--brand-green-900)]">
                {orderSummary.placed}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4">
              <p className="text-xs text-[var(--ink-secondary)]">Confirmed</p>
              <p className="mt-1 text-2xl font-bold text-[var(--brand-green-900)]">
                {orderSummary.confirmed}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4">
              <p className="text-xs text-[var(--ink-secondary)]">Preparing</p>
              <p className="mt-1 text-2xl font-bold text-[var(--brand-green-900)]">
                {orderSummary.preparing}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4">
              <p className="text-xs text-[var(--ink-secondary)]">Ready for Pickup</p>
              <p className="mt-1 text-2xl font-bold text-[var(--brand-green-900)]">
                {orderSummary.readyForPickup}
              </p>
            </div>
          </div>

          {prepOrders.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              No active orders in the preparation queue yet.
            </div>
          ) : (
            <div className="space-y-3">
              {prepOrders.map((order) => {
                const action = canUpdatePrep
                  ? getNextOrderStaffAction(order.status, order.fulfillment_type)
                  : null;
                return (
                  <article
                    key={order.id}
                    className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-[var(--brand-green-900)]">
                          #{order.order_number} &bull; {order.fulfillment_type}
                        </p>
                        <p className="text-xs text-[var(--ink-secondary)]">
                          {order.branch?.name ? `${order.branch.name} • ` : ""}
                          {new Date(order.created_at).toLocaleString()}
                          {order.is_party_order ? " • PARTY ORDER" : ""}
                          {order.requested_for
                            ? ` • Requested ${new Date(order.requested_for).toLocaleString()}`
                            : ""}
                        </p>
                      </div>
                      <span className="rounded-full bg-[var(--surface-tint-green)] px-3 py-1 text-xs font-bold text-[var(--brand-green-900)]">
                        {order.status}
                      </span>
                    </div>

                    {order.gift_note && (
                      <p className="rounded-[var(--radius-sm)] bg-[var(--surface-canvas)] p-2.5 text-xs">
                        <strong>Gift note:</strong> {order.gift_note}
                      </p>
                    )}

                    <ul className="space-y-1 border-t border-[var(--border-warm)] pt-2 text-sm">
                      {order.items.map((item) => (
                        <li key={item.id}>
                          <strong>{item.quantity}&times;</strong> {item.title_snapshot}
                        </li>
                      ))}
                    </ul>

                    {action && (
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() =>
                            void handleTransition(
                              `/api/staff/orders/${order.id}/status`,
                              order.id,
                              order.status,
                              action.toStatus,
                              `Order #${order.order_number} moved to ${action.toStatus}.`,
                            )
                          }
                          className="min-h-10 rounded-full bg-[var(--brand-green-700)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-green-800)] disabled:opacity-50"
                        >
                          {busyId === order.id ? "Updating..." : action.label}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "deliveries" && canReadDeliveries && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4">
              <p className="text-xs text-[var(--ink-secondary)]">Assigned</p>
              <p className="mt-1 text-2xl font-bold text-[var(--brand-green-900)]">
                {deliverySummary.assigned}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4">
              <p className="text-xs text-[var(--ink-secondary)]">Ready for Dispatch</p>
              <p className="mt-1 text-2xl font-bold text-[var(--brand-green-900)]">
                {deliverySummary.readyToPickUp}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4">
              <p className="text-xs text-[var(--ink-secondary)]">Out for Delivery</p>
              <p className="mt-1 text-2xl font-bold text-[var(--brand-green-900)]">
                {deliverySummary.outForDelivery}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-4">
              <p className="text-xs text-[var(--ink-secondary)]">Delivered</p>
              <p className="mt-1 text-2xl font-bold text-[var(--brand-green-900)]">
                {deliverySummary.delivered}
              </p>
            </div>
          </div>

          {deliveries.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              No deliveries are currently assigned to your account.
            </div>
          ) : (
            <div className="space-y-3">
              {deliveries.map((d) => {
                const action = canUpdateDeliveries ? getNextDeliveryAction(d.status) : null;
                return (
                  <article
                    key={d.id}
                    className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-[var(--brand-green-900)]">
                          #{d.order_number} &bull; {d.customer_name}
                        </p>
                        <p className="text-xs text-[var(--ink-secondary)]">
                          {d.branch?.name ? `Dispatch: ${d.branch.name} • ` : ""}
                          {new Date(d.created_at).toLocaleString()}
                        </p>
                      </div>
                      <span className="rounded-full bg-[var(--surface-tint-green)] px-3 py-1 text-xs font-bold text-[var(--brand-green-900)]">
                        {d.status}
                      </span>
                    </div>

                    <div className="space-y-1 rounded-[var(--radius-sm)] bg-[var(--surface-canvas)] p-3 text-sm">
                      <p className="flex items-start gap-2">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-green-700)]" aria-hidden="true" />
                        <span>
                          {d.delivery_address} {d.delivery_postal ? `(${d.delivery_postal})` : ""}
                        </span>
                      </p>
                      <p className="flex items-center gap-2">
                        <Phone className="h-4 w-4 shrink-0 text-[var(--brand-green-700)]" aria-hidden="true" />
                        <span>{d.customer_phone}</span>
                      </p>
                      {d.cashToCollectPaise !== null && (
                        <p className="pt-1 text-xs font-bold text-[var(--status-warning-fg)]">
                          Cash on Delivery to collect: {formatPaise(d.cashToCollectPaise)}
                        </p>
                      )}
                    </div>

                    <ul className="space-y-1 text-sm">
                      {d.items.map((item) => (
                        <li key={item.id}>
                          <strong>{item.quantity}&times;</strong> {item.title_snapshot}
                        </li>
                      ))}
                    </ul>

                    {action && (
                      <div className="flex flex-wrap justify-end pt-1">
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() =>
                            void handleTransition(
                              `/api/staff/deliveries/${d.id}/status`,
                              d.id,
                              d.status,
                              action.toStatus,
                              `Delivery #${d.order_number} marked ${action.toStatus}.`,
                            )
                          }
                          className="min-h-11 rounded-full bg-[var(--brand-green-700)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-green-800)] disabled:opacity-50"
                        >
                          {busyId === d.id ? "Updating..." : action.label}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "profile" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveSelfProfile}
            className="space-y-4 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6"
          >
            <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
              Personal Contact Details
            </h2>
            <div>
              <label htmlFor="sp-name" className="block text-xs font-semibold">
                Full Name
              </label>
              <input
                id="sp-name"
                required
                minLength={2}
                value={fullNameInput}
                onChange={(e) => setFullNameInput(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sp-phone" className="block text-xs font-semibold">
                Phone Number (optional)
              </label>
              <input
                id="sp-phone"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 rounded-full bg-[var(--brand-green-700)] px-6 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitting ? "Saving..." : "Update Contact Details"}
            </button>
          </form>

          <section className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 text-sm">
            <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
              Assigned Role &amp; Access Scope
            </h2>
            <p>
              <strong>Email:</strong> {profile?.email ?? user.email}
            </p>
            <p>
              <strong>Role:</strong> {profile?.role ?? user.role} ({profile?.staffStatus ?? "active"})
            </p>
            {profile?.department && (
              <p>
                <strong>Department:</strong> {profile.department}
              </p>
            )}
            <div>
              <p className="font-semibold">Effective Permissions:</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Array.from(perms).map((p) => (
                  <span
                    key={p}
                    className="rounded-full border border-[var(--brand-green-200)] bg-[var(--surface-tint-green)] px-2.5 py-0.5 text-xs font-medium text-[var(--brand-green-900)]"
                  >
                    {p}
                  </span>
                ))}
              </div>
            </div>
          </section>

          <form
            onSubmit={handleSaveNewPassword}
            className="space-y-4 rounded-[var(--radius-md)] border border-[var(--border-warm)] bg-[var(--surface-card)] p-6 lg:col-span-2"
          >
            <h2 className="font-serif text-xl font-bold text-[var(--brand-green-900)]">
              Set or Change My Login Password
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="sp-new-pass" className="block text-xs font-semibold">
                  New Password (min 8 characters)
                </label>
                <input
                  id="sp-new-pass"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label htmlFor="sp-confirm-pass" className="block text-xs font-semibold">
                  Confirm New Password
                </label>
                <input
                  id="sp-confirm-pass"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-warm)] bg-[var(--surface-canvas)] px-3 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 rounded-full bg-[var(--brand-green-700)] px-6 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitting ? "Updating..." : "Save Login Password"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

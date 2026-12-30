import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { getPortalSupabaseClient, type AuthPortal } from "@/utils/supabase";
import { buildAuthRedirectUrl } from "@/utils/appUrl";
import type { Role } from "@/modules/auth/permissions";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  role: Role;
  staffStatus?: string;
  department?: string | null;
  assignedBranchId?: string | null;
  permissions?: string[];
}

interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  loading: boolean;
  passwordRecoveryMode: boolean;
  clearPasswordRecoveryMode: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  sendMagicLink: (email: string, redirectPath?: string) => Promise<void>;
  sendPasswordSetupEmail: (email: string, redirectPath?: string) => Promise<void>;
  updateOwnPassword: (newPassword: string) => Promise<void>;
  signUp: (fullName: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const portal: AuthPortal = pathname.startsWith("/admin")
    ? "admin"
    : pathname.startsWith("/staff")
      ? "staff"
      : "store";
  const activeClient = getPortalSupabaseClient(portal);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(activeClient));
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);

  const loadRoleForToken = useCallback(async (token: string | null): Promise<boolean> => {
    if (!token) {
      setUser(null);
      setAccessToken(null);
      setLoading(false);
      return false;
    }

    setAccessToken(token);
    try {
      const res = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { user: AuthUser | null };
        setUser(data.user);
        return Boolean(data.user);
      } else {
        setUser(null);
        return false;
      }
    } catch {
      setUser(null);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeClient) {
      return;
    }

    let cancelled = false;

    void activeClient.auth.getSession().then(({ data }) => {
      if (!cancelled) {
        setPasswordRecoveryMode(false);
        void loadRoleForToken(data.session?.access_token ?? null);
      }
    });

    const { data: sub } = activeClient.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === "PASSWORD_RECOVERY") {
        setPasswordRecoveryMode(true);
      }
      void loadRoleForToken(session?.access_token ?? null);
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [activeClient, loadRoleForToken]);

  async function signIn(email: string, password: string) {
    if (!activeClient) throw new Error("Supabase client is not configured in .env.");
    const { data, error } = await activeClient.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw new Error(error.message);
    const loaded = await loadRoleForToken(data.session?.access_token ?? null);
    if (!loaded) {
      throw new Error("Signed in to Supabase, but failed to load your profile/role from /api/auth/me.");
    }
  }

  async function sendMagicLink(email: string, redirectPath = "/admin") {
    if (!activeClient) throw new Error("Supabase client is not configured in .env.");
    const { error } = await activeClient.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: buildAuthRedirectUrl(redirectPath) },
    });
    if (error) throw new Error(error.message);
  }

  async function sendPasswordSetupEmail(email: string, redirectPath = "/staff") {
    if (!activeClient) throw new Error("Supabase client is not configured in .env.");
    const { error } = await activeClient.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: buildAuthRedirectUrl(redirectPath),
    });
    if (error) throw new Error(error.message);
  }

  async function updateOwnPassword(newPassword: string) {
    if (!activeClient) throw new Error("Supabase client is not configured in .env.");
    const { error } = await activeClient.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
    setPasswordRecoveryMode(false);
  }

  function clearPasswordRecoveryMode() {
    setPasswordRecoveryMode(false);
  }

  async function signUp(fullName: string, email: string, password: string) {
    if (!activeClient) throw new Error("Supabase client is not configured in .env.");
    const { data, error } = await activeClient.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    if (error) throw new Error(error.message);
    if (data.user && data.session) {
      await activeClient.from("profiles").upsert({
        id: data.user.id,
        email: email.toLowerCase(),
        full_name: fullName,
        account_type: "customer",
        is_active: true,
      });
      await loadRoleForToken(data.session.access_token);
    }
  }

  async function signOut() {
    if (activeClient) {
      await activeClient.auth.signOut();
    }
    setUser(null);
    setAccessToken(null);
    setPasswordRecoveryMode(false);
  }

  async function refreshProfile() {
    await loadRoleForToken(accessToken);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        loading,
        passwordRecoveryMode,
        clearPasswordRecoveryMode,
        signIn,
        sendMagicLink,
        sendPasswordSetupEmail,
        updateOwnPassword,
        signUp,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

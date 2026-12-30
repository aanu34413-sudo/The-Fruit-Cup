import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseClientConfigured = Boolean(
  supabaseUrl &&
    supabaseKey &&
    !supabaseUrl.includes("your-project-ref") &&
    !supabaseKey.includes("your-supabase-publishable-key"),
);

export type AuthPortal = "store" | "admin" | "staff";

export const supabase: SupabaseClient | null = isSupabaseClientConfigured
  ? createClient(supabaseUrl, supabaseKey)
  : null;

const adminSupabase: SupabaseClient | null = isSupabaseClientConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: { storageKey: "tfc-admin-auth-token" },
    })
  : null;

const staffSupabase: SupabaseClient | null = isSupabaseClientConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: { storageKey: "tfc-staff-auth-token" },
    })
  : null;

export function getPortalSupabaseClient(portal: AuthPortal): SupabaseClient | null {
  if (portal === "admin") return adminSupabase;
  if (portal === "staff") return staffSupabase;
  return supabase;
}

import { existsSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

export function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").trim();
  const publishableKey = (process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "").trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  const isPublicConfigured = Boolean(
    url &&
      publishableKey &&
      !url.includes("your-project-ref") &&
      !publishableKey.includes("your-supabase-publishable-key"),
  );

  return {
    url,
    publishableKey,
    serviceRoleKey,
    isPublicConfigured,
    hasServiceRole: Boolean(url && serviceRoleKey),
  };
}

export function createPublicSupabaseClient(): SupabaseClient {
  const cfg = getSupabaseConfig();
  if (!cfg.isPublicConfigured) {
    throw new Error("Supabase URL or publishable key is not configured in .env.");
  }
  return createClient(cfg.url, cfg.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function createAuthedSupabaseClient(accessToken: string): SupabaseClient {
  const cfg = getSupabaseConfig();
  if (!cfg.isPublicConfigured) {
    throw new Error("Supabase URL or publishable key is not configured in .env.");
  }
  return createClient(cfg.url, cfg.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

/**
 * Returns a service-role Supabase client when configured, or falls back to the caller's
 * RLS-enforced authenticated client. Never exposes service keys to Vite/client code.
 */
export function createServerSupabaseClient(accessToken?: string): SupabaseClient {
  const cfg = getSupabaseConfig();
  if (cfg.hasServiceRole) {
    return createClient(cfg.url, cfg.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  if (accessToken) {
    return createAuthedSupabaseClient(accessToken);
  }
  return createPublicSupabaseClient();
}

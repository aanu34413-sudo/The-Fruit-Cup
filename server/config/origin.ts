function normalizeOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getAllowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const origins = new Set<string>();
  for (const candidate of [env.APP_URL, env.VITE_APP_URL]) {
    const normalized = normalizeOrigin(candidate);
    if (normalized) origins.add(normalized);
  }
  for (const vercelHost of [
    env.VERCEL_URL,
    env.VERCEL_BRANCH_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    if (vercelHost) {
      const normalized = normalizeOrigin(`https://${vercelHost}`);
      if (normalized) origins.add(normalized);
    }
  }
  if (env.ALLOWED_ORIGINS) {
    for (const part of env.ALLOWED_ORIGINS.split(",")) {
      const normalized = normalizeOrigin(part);
      if (normalized) origins.add(normalized);
    }
  }

  const isProd = env.NODE_ENV === "production" || Boolean(env.VERCEL);
  if (!isProd || origins.size === 0) {
    // Preserve local dev origins; in production, if no explicit origin is set yet,
    // allow only localhost dev origins until APP_URL / VITE_APP_URL / ALLOWED_ORIGINS is configured.
    if (!isProd) {
      origins.add("http://localhost:5173");
      origins.add("http://127.0.0.1:5173");
      origins.add("http://localhost:4000");
      origins.add("http://127.0.0.1:4000");
    }
  }

  return [...origins];
}

export function isAllowedOrigin(origin: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  // Same-origin requests, server-to-server calls, and webhooks do not send an Origin header.
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  const allowed = getAllowedOrigins(env);
  if (allowed.length === 0) return false;
  return allowed.includes(normalized);
}

export function getCanonicalServerAppUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  return (
    normalizeOrigin(env.APP_URL) ??
    normalizeOrigin(env.VITE_APP_URL) ??
    (env.VERCEL_PROJECT_PRODUCTION_URL
      ? normalizeOrigin(`https://${env.VERCEL_PROJECT_PRODUCTION_URL}`)
      : null) ??
    (env.VERCEL_URL ? normalizeOrigin(`https://${env.VERCEL_URL}`) : null)
  );
}

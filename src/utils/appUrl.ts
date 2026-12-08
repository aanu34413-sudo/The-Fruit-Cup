const SAFE_PATHS = new Set(["/", "/admin", "/staff", "/account", "/checkout", "/cart"]);

export function resolvePublicAppOrigin(): string {
  const configured = (import.meta.env.VITE_APP_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === "https:" || parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid VITE_APP_URL and fall back to window.location.origin
    }
  }
  return typeof window !== "undefined" ? window.location.origin : "";
}

export function buildAuthRedirectUrl(path = "/"): string {
  const normalizedPath = path.startsWith("/") && !path.startsWith("//") ? path : "/";
  const safePath = SAFE_PATHS.has(normalizedPath) ? normalizedPath : "/";
  const origin = resolvePublicAppOrigin();
  return origin ? `${origin}${safePath}` : safePath;
}

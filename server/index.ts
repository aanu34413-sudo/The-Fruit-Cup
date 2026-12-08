import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { ZodError } from "zod";
import { resolveAuthFromRequest } from "./auth.js";
import { isAllowedOrigin } from "./config/origin.js";
import { getSupabaseConfig } from "./supabase.js";
import { storeRouter } from "./routes/store.js";
import { adminRouter } from "./routes/admin.js";
import { staffRouter } from "./routes/staff.js";
import { webhookRouter } from "./routes/webhooks.js";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

export const app = express();

app.use(
  cors({
    origin(origin, callback) {
      if (isAllowedOrigin(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origin not allowed by CORS policy."));
    },
  }),
);
// Mount Razorpay webhook raw body parser BEFORE express.json() to preserve exact signature bytes.
app.use("/api/webhooks", express.raw({ type: "application/json", limit: "2mb" }), webhookRouter);
app.use(express.json({ limit: "8mb" }));
app.use("/uploads", express.static(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/uploads")));

app.get("/api/health", (_req, res) => {
  const cfg = getSupabaseConfig();
  res.json({
    status: "ok",
    service: "the-fruit-cup",
    stack: "react-vite-express-supabase",
    supabaseConfigured: cfg.isPublicConfigured,
    serviceRoleConfigured: cfg.hasServiceRole,
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/auth/me", async (req, res) => {
  const user = await resolveAuthFromRequest(req);
  if (!user) {
    return res.json({ user: null });
  }
  return res.json({
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      role: user.role,
      staffStatus: user.staffStatus,
      department: user.department,
      assignedBranchId: user.assignedBranchId,
      permissions: user.permissions,
    },
  });
});

app.use("/api/store", storeRouter);
app.use("/api/admin", adminRouter);
app.use("/api/staff", staffRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: err.issues[0]?.message ?? "Validation error",
      issues: err.issues,
    });
  }
  if (err instanceof Error && err.name === "InvalidOrderTransitionError") {
    return res.status(409).json({ error: err.message });
  }
  if (err instanceof Error && err.name === "AuthorizationError") {
    return res.status(403).json({ error: err.message });
  }
  return res.status(500).json({ error: "Unexpected server error." });
});

// Serve built Vite SPA in production when dist/ exists
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "../dist");
if (!process.env.VERCEL && process.env.NODE_ENV === "production" && existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

if (!process.env.VERCEL && process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4000);
  app.listen(port, () => {
    console.log(`Express API listening on http://localhost:${port}`);
  });
}

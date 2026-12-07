import type { Request, Response, NextFunction } from "express";
import {
  assertEffectivePermission,
  resolveEffectivePermissions,
  type Permission,
  type Role,
} from "../src/modules/auth/permissions.ts";
import {
  createAuthedSupabaseClient,
  createPublicSupabaseClient,
  createServerSupabaseClient,
  getSupabaseConfig,
} from "./supabase.ts";

export interface AuthenticatedRequest extends Request {
  authUser?: {
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
    role: Role;
    staffStatus: string;
    department: string | null;
    assignedBranchId: string | null;
    permissions: Permission[];
    effectivePermissions: Set<Permission>;
    accessToken: string;
  };
}

const ROLE_KEY_MAP: Record<string, Role> = {
  super_admin: "ADMIN",
  admin: "ADMIN",
  order_staff: "ORDER_STAFF",
  delivery_staff: "DELIVERY_STAFF",
};

export function mapRoleKeysToAppRole(roleKeys: readonly string[]): Role {
  for (const key of roleKeys) {
    const mapped = ROLE_KEY_MAP[key.toLowerCase()];
    if (mapped === "ADMIN") return "ADMIN";
  }
  for (const key of roleKeys) {
    const mapped = ROLE_KEY_MAP[key.toLowerCase()];
    if (mapped) return mapped;
  }
  return "CUSTOMER";
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return null;
  }
  return header.slice("Bearer ".length).trim() || null;
}

/**
 * Verifies Supabase Auth JWT on the Express server, resolves active roles,
 * checks staff suspension status, and applies role-ceiling permission overrides.
 */
export async function resolveAuthFromRequest(req: Request) {
  const token = extractBearerToken(req);
  if (!token) return null;

  const publicClient = createPublicSupabaseClient();
  const { data, error } = await publicClient.auth.getUser(token);
  if (error || !data.user) {
    return null;
  }

  const cfg = getSupabaseConfig();
  const readClient = cfg.hasServiceRole
    ? createServerSupabaseClient()
    : createAuthedSupabaseClient(token);

  const [profileRes, rolesRes, staffRes, overrideRes] = await Promise.all([
    readClient
      .from("profiles")
      .select("full_name, phone, is_active")
      .eq("id", data.user.id)
      .maybeSingle(),
    readClient
      .from("user_roles")
      .select("is_active, roles(key, is_active)")
      .eq("user_id", data.user.id)
      .eq("is_active", true),
    readClient
      .from("staff_profiles")
      .select("department, status, assigned_branch_id")
      .eq("user_id", data.user.id)
      .maybeSingle(),
    readClient
      .from("user_permission_overrides")
      .select("permission, allowed")
      .eq("user_id", data.user.id),
  ]);

  const profile = profileRes.data;
  if (profile && profile.is_active === false) {
    return null;
  }

  // Fallback if assigned_branch_id column does not exist yet on earlier schema
  let staffRow = staffRes.data as {
    department?: string | null;
    status?: string;
    assigned_branch_id?: string | null;
  } | null;
  if (staffRes.error) {
    const fallbackStaff = await readClient
      .from("staff_profiles")
      .select("department, status")
      .eq("user_id", data.user.id)
      .maybeSingle();
    staffRow = fallbackStaff.data as typeof staffRow;
  }

  const activeKeys: string[] = [];
  for (const row of rolesRes.data ?? []) {
    const roleObj = row.roles as unknown as { key?: string; is_active?: boolean } | null;
    if (roleObj?.key && roleObj.is_active !== false) {
      activeKeys.push(roleObj.key);
    }
  }

  const role = mapRoleKeysToAppRole(activeKeys);
  const staffStatus = staffRow?.status ?? "active";
  const isStaffSuspended =
    (role === "ORDER_STAFF" || role === "DELIVERY_STAFF" || role === "ADMIN") &&
    Boolean(staffRow) &&
    staffStatus !== "active";

  const overrides =
    !overrideRes.error && Array.isArray(overrideRes.data)
      ? (overrideRes.data as Array<{ permission: string; allowed: boolean }>)
      : [];
  const effectivePermissions = isStaffSuspended
    ? new Set<Permission>()
    : resolveEffectivePermissions(role, overrides);

  return {
    id: data.user.id,
    email: data.user.email ?? "",
    fullName:
      (profile?.full_name as string | undefined) ??
      (data.user.user_metadata?.full_name as string | undefined) ??
      data.user.email ??
      "User",
    phone: (profile?.phone as string | null | undefined) ?? null,
    role,
    staffStatus: isStaffSuspended ? staffStatus : "active",
    department: staffRow?.department ?? null,
    assignedBranchId: staffRow?.assigned_branch_id ?? null,
    permissions: Array.from(effectivePermissions),
    effectivePermissions,
    accessToken: token,
  };
}

export function requirePermission(permission: Permission) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const authUser = await resolveAuthFromRequest(req);
      if (!authUser) {
        return res.status(401).json({ error: "Authentication required." });
      }
      if (authUser.staffStatus !== "active") {
        return res.status(403).json({
          error: "Your staff access is currently suspended. Contact an administrator.",
        });
      }
      assertEffectivePermission(authUser.effectivePermissions, permission);
      req.authUser = authUser;
      return next();
    } catch (err) {
      if (err instanceof Error && err.name === "AuthorizationError") {
        return res.status(403).json({ error: err.message });
      }
      return res.status(500).json({ error: "Authorization check failed." });
    }
  };
}

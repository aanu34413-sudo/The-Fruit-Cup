export type Role = "CUSTOMER" | "ADMIN" | "ORDER_STAFF" | "DELIVERY_STAFF";

export type Permission =
  | "catalog:read"
  | "catalog:write"
  | "orders:read_all"
  | "orders:update_prep_status"
  | "orders:assign_delivery"
  | "deliveries:read_assigned"
  | "deliveries:update_assigned_status"
  | "settings:write"
  | "staff:manage"
  | "payments:refund"
  | "reports:read";

export const ALL_PERMISSIONS: readonly Permission[] = [
  "catalog:read",
  "catalog:write",
  "orders:read_all",
  "orders:update_prep_status",
  "orders:assign_delivery",
  "deliveries:read_assigned",
  "deliveries:update_assigned_status",
  "settings:write",
  "staff:manage",
  "payments:refund",
  "reports:read",
];

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  CUSTOMER: new Set(["catalog:read"]),
  ADMIN: new Set([
    "catalog:read",
    "catalog:write",
    "orders:read_all",
    "orders:update_prep_status",
    "orders:assign_delivery",
    "deliveries:read_assigned",
    "deliveries:update_assigned_status",
    "settings:write",
    "staff:manage",
    "payments:refund",
    "reports:read",
  ]),
  // Least-privilege per DEC-14: prep/fulfillment status updates only; no delivery assignment, price/GST/refund/staff access.
  ORDER_STAFF: new Set([
    "catalog:read",
    "orders:read_all",
    "orders:update_prep_status",
  ]),
  // Least-privilege per DEC-14: assigned deliveries and drop-off status updates only.
  DELIVERY_STAFF: new Set([
    "deliveries:read_assigned",
    "deliveries:update_assigned_status",
  ]),
};

export function getRoleDefaultPermissions(role: Role): Permission[] {
  return Array.from(ROLE_PERMISSIONS[role] ?? []);
}

/**
 * Resolves effective permissions from a role's ceiling plus optional admin-set overrides.
 * Individual overrides can NEVER exceed the assigned role's permission ceiling.
 */
export function resolveEffectivePermissions(
  role: Role,
  overrides: ReadonlyArray<{ permission: string; allowed: boolean }> = [],
): Set<Permission> {
  const ceiling = ROLE_PERMISSIONS[role] ?? new Set<Permission>();
  const effective = new Set<Permission>(ceiling);
  for (const ov of overrides) {
    const perm = ov.permission as Permission;
    if (!ceiling.has(perm)) {
      continue;
    }
    if (ov.allowed) {
      effective.add(perm);
    } else {
      effective.delete(perm);
    }
  }
  return effective;
}

/**
 * Server-side permission check used by API routes, server actions, and staff/admin loaders.
 */
export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

/**
 * Throws a structured authorization error when a caller lacks the required permission.
 */
export function assertPermission(role: Role | null | undefined, permission: Permission): void {
  if (!role || !hasPermission(role, permission)) {
    const error = new Error(`Forbidden: missing permission "${permission}"`);
    error.name = "AuthorizationError";
    throw error;
  }
}

/**
 * Throws a structured authorization error when an effective permission set lacks the required permission.
 */
export function assertEffectivePermission(
  permissions: ReadonlySet<Permission> | null | undefined,
  permission: Permission,
): void {
  if (!permissions || !permissions.has(permission)) {
    const error = new Error(`Forbidden: missing permission "${permission}"`);
    error.name = "AuthorizationError";
    throw error;
  }
}

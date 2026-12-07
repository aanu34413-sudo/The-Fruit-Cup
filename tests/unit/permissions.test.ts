import { describe, expect, it } from "vitest";
import {
  assertEffectivePermission,
  assertPermission,
  hasPermission,
  resolveEffectivePermissions,
} from "@/modules/auth/permissions";

describe("RBAC permissions matrix & role ceilings", () => {
  it("grants ADMIN full management permissions including delivery assignment", () => {
    expect(hasPermission("ADMIN", "catalog:write")).toBe(true);
    expect(hasPermission("ADMIN", "settings:write")).toBe(true);
    expect(hasPermission("ADMIN", "payments:refund")).toBe(true);
    expect(hasPermission("ADMIN", "orders:assign_delivery")).toBe(true);
    expect(hasPermission("ADMIN", "staff:manage")).toBe(true);
  });

  it("restricts ORDER_STAFF to prep status updates without delivery assignment or pricing", () => {
    expect(hasPermission("ORDER_STAFF", "orders:read_all")).toBe(true);
    expect(hasPermission("ORDER_STAFF", "orders:update_prep_status")).toBe(true);
    expect(hasPermission("ORDER_STAFF", "orders:assign_delivery")).toBe(false);
    expect(hasPermission("ORDER_STAFF", "deliveries:read_assigned")).toBe(false);
    expect(hasPermission("ORDER_STAFF", "catalog:write")).toBe(false);
  });

  it("restricts DELIVERY_STAFF to assigned deliveries only", () => {
    expect(hasPermission("DELIVERY_STAFF", "deliveries:read_assigned")).toBe(true);
    expect(hasPermission("DELIVERY_STAFF", "deliveries:update_assigned_status")).toBe(true);
    expect(hasPermission("DELIVERY_STAFF", "orders:read_all")).toBe(false);
    expect(() => assertPermission("DELIVERY_STAFF", "settings:write")).toThrowError(/Forbidden/);
  });

  it("allows individual restriction but strictly blocks overrides above the role ceiling", () => {
    const restrictedOrderStaff = resolveEffectivePermissions("ORDER_STAFF", [
      { permission: "orders:update_prep_status", allowed: false },
      { permission: "staff:manage", allowed: true },
      { permission: "orders:assign_delivery", allowed: true },
    ]);
    expect(restrictedOrderStaff.has("orders:read_all")).toBe(true);
    expect(restrictedOrderStaff.has("orders:update_prep_status")).toBe(false);
    expect(restrictedOrderStaff.has("staff:manage")).toBe(false);
    expect(restrictedOrderStaff.has("orders:assign_delivery")).toBe(false);
    expect(() =>
      assertEffectivePermission(restrictedOrderStaff, "orders:update_prep_status"),
    ).toThrowError(/Forbidden/);
  });
});

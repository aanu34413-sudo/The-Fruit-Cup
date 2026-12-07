import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { app } from "../../server/index";
import {
  adminStaffAssignSchema,
  adminStaffStatusUpdateSchema,
  staffOrderStatusUpdateSchema,
  staffProfileSelfUpdateSchema,
} from "../../server/schemas";

describe("Staff API unauthenticated guards & validation schemas", () => {
  let server: Server;
  let baseUrl = "";

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("denies unauthenticated requests across all staff and admin-staff routes (401)", async () => {
    const checks = [
      fetch(`${baseUrl}/api/staff/me`),
      fetch(`${baseUrl}/api/staff/orders`),
      fetch(`${baseUrl}/api/staff/deliveries`),
      fetch(`${baseUrl}/api/staff/orders/order-1/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedFromStatus: "PLACED", toStatus: "CONFIRMED" }),
      }),
      fetch(`${baseUrl}/api/staff/deliveries/order-1/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedFromStatus: "OUT_FOR_DELIVERY", toStatus: "DELIVERED" }),
      }),
      fetch(`${baseUrl}/api/admin/staff`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "staff@example.com", roleKey: "order_staff" }),
      }),
      fetch(`${baseUrl}/api/admin/staff/user-1`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ staffStatus: "suspended", isActive: false }),
      }),
      fetch(`${baseUrl}/api/admin/staff/user-1`, {
        method: "DELETE",
      }),
      fetch(`${baseUrl}/api/admin/orders/order-1/assign-delivery`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryStaffId: "u1" }),
      }),
    ];

    const responses = await Promise.all(checks);
    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it("validates staff schemas and rejects invalid role keys or stale status updates without expectedFromStatus", () => {
    expect(() =>
      staffOrderStatusUpdateSchema.parse({ toStatus: "CONFIRMED" }),
    ).toThrowError();

    expect(() =>
      adminStaffAssignSchema.parse({ email: "x@example.com", roleKey: "owner" }),
    ).toThrowError();

    expect(() =>
      adminStaffStatusUpdateSchema.parse({ staffStatus: "deleted" }),
    ).toThrowError();

    const parsedProfile = staffProfileSelfUpdateSchema.parse({
      fullName: "Riya Sharma",
      phone: "9876543210",
      role: "ADMIN",
      isActive: false,
    });
    expect(parsedProfile).toEqual({ fullName: "Riya Sharma", phone: "9876543210" });
  });
});

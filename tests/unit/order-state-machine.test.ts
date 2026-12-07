import { describe, expect, it } from "vitest";
import {
  assertOrderTransition,
  assertRoleOrderTransition,
  canRoleTransitionOrderStatus,
  canTransitionOrderStatus,
} from "@/modules/orders/state-machine";

describe("Order state machine & role transition boundaries", () => {
  it("allows valid pickup and delivery flows", () => {
    expect(canTransitionOrderStatus("PLACED", "CONFIRMED", "PICKUP")).toBe(true);
    expect(canTransitionOrderStatus("PREPARING", "OUT_FOR_DELIVERY", "LOCAL_DELIVERY")).toBe(true);
  });

  it("rejects mismatched fulfillment transitions", () => {
    expect(() =>
      assertOrderTransition("PREPARING", "OUT_FOR_DELIVERY", "PICKUP"),
    ).toThrowError(/Invalid order transition/);
    expect(canTransitionOrderStatus("PREPARING", "READY_FOR_PICKUP", "LOCAL_DELIVERY")).toBe(false);
  });

  it("enforces ORDER_STAFF, DELIVERY_STAFF, and CUSTOMER transition boundaries", () => {
    expect(canRoleTransitionOrderStatus("ORDER_STAFF", "PLACED", "CONFIRMED", "PICKUP")).toBe(true);
    expect(canRoleTransitionOrderStatus("ORDER_STAFF", "PREPARING", "READY_FOR_PICKUP", "PICKUP")).toBe(true);
    expect(canRoleTransitionOrderStatus("ORDER_STAFF", "OUT_FOR_DELIVERY", "DELIVERED", "LOCAL_DELIVERY")).toBe(false);
    expect(canRoleTransitionOrderStatus("ORDER_STAFF", "PLACED", "CANCELLED", "PICKUP")).toBe(false);

    expect(canRoleTransitionOrderStatus("DELIVERY_STAFF", "OUT_FOR_DELIVERY", "DELIVERED", "LOCAL_DELIVERY")).toBe(true);
    expect(canRoleTransitionOrderStatus("DELIVERY_STAFF", "PLACED", "CONFIRMED", "LOCAL_DELIVERY")).toBe(false);
    expect(canRoleTransitionOrderStatus("DELIVERY_STAFF", "PREPARING", "OUT_FOR_DELIVERY", "PICKUP")).toBe(false);

    expect(() =>
      assertRoleOrderTransition("CUSTOMER", "PLACED", "CONFIRMED", "PICKUP"),
    ).toThrowError(/not permitted/);
  });
});

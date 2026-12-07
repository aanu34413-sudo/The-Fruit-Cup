import type { Role } from "@/modules/auth/permissions";

export type OrderStatus =
  | "PLACED"
  | "CONFIRMED"
  | "PREPARING"
  | "READY_FOR_PICKUP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "COMPLETED"
  | "CANCELLED";

export type FulfillmentType = "PICKUP" | "LOCAL_DELIVERY";

const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PLACED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "CANCELLED"],
  READY_FOR_PICKUP: ["COMPLETED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "CANCELLED"],
  DELIVERED: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
};

const ORDER_STAFF_ALLOWED_TARGETS = new Set<OrderStatus>([
  "CONFIRMED",
  "PREPARING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "COMPLETED",
]);

const DELIVERY_STAFF_ALLOWED_PAIRS = new Set<string>([
  "PREPARING->OUT_FOR_DELIVERY",
  "OUT_FOR_DELIVERY->DELIVERED",
]);

/**
 * Validates whether an order can transition to the next state given its fulfillment mode.
 */
export function canTransitionOrderStatus(
  from: OrderStatus,
  to: OrderStatus,
  fulfillmentType: FulfillmentType,
): boolean {
  if (!ALLOWED_TRANSITIONS[from]?.includes(to)) {
    return false;
  }
  if (fulfillmentType === "PICKUP" && (to === "OUT_FOR_DELIVERY" || to === "DELIVERED")) {
    return false;
  }
  if (fulfillmentType === "LOCAL_DELIVERY" && to === "READY_FOR_PICKUP") {
    return false;
  }
  return true;
}

/**
 * Enforces explicit server-side order state transitions.
 */
export function assertOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
  fulfillmentType: FulfillmentType,
): void {
  if (!canTransitionOrderStatus(from, to, fulfillmentType)) {
    const error = new Error(
      `Invalid order transition from ${from} to ${to} for ${fulfillmentType}`,
    );
    error.name = "InvalidOrderTransitionError";
    throw error;
  }
}

/**
 * Checks whether a specific role is permitted to perform an order state transition.
 */
export function canRoleTransitionOrderStatus(
  role: Role,
  from: OrderStatus,
  to: OrderStatus,
  fulfillmentType: FulfillmentType,
): boolean {
  if (!canTransitionOrderStatus(from, to, fulfillmentType)) {
    return false;
  }
  if (role === "ADMIN") {
    return true;
  }
  if (role === "ORDER_STAFF") {
    if (!ORDER_STAFF_ALLOWED_TARGETS.has(to)) {
      return false;
    }
    if (to === "COMPLETED" && fulfillmentType !== "PICKUP") {
      return false;
    }
    return true;
  }
  if (role === "DELIVERY_STAFF") {
    return (
      fulfillmentType === "LOCAL_DELIVERY" &&
      DELIVERY_STAFF_ALLOWED_PAIRS.has(`${from}->${to}`)
    );
  }
  return false;
}

/**
 * Throws InvalidOrderTransitionError or AuthorizationError when a role cannot apply a transition.
 */
export function assertRoleOrderTransition(
  role: Role,
  from: OrderStatus,
  to: OrderStatus,
  fulfillmentType: FulfillmentType,
): void {
  assertOrderTransition(from, to, fulfillmentType);
  if (!canRoleTransitionOrderStatus(role, from, to, fulfillmentType)) {
    const error = new Error(`Role ${role} is not permitted to move order from ${from} to ${to}`);
    error.name = "AuthorizationError";
    throw error;
  }
}

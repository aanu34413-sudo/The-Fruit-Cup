import { Router, type NextFunction, type Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  requirePermission,
  resolveAuthFromRequest,
  type AuthenticatedRequest,
} from "../auth.js";
import { staffOrderStatusUpdateSchema, staffProfileSelfUpdateSchema } from "../schemas.js";
import { createServerSupabaseClient, getSupabaseConfig } from "../supabase.js";
import {
  assertRoleOrderTransition,
  type FulfillmentType,
  type OrderStatus,
} from "../../src/modules/orders/state-machine.js";

export const staffRouter = Router();

function getStaffClient(req: AuthenticatedRequest): SupabaseClient {
  return createServerSupabaseClient(req.authUser?.accessToken);
}

async function requireAnyActiveStaff(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  const authUser = await resolveAuthFromRequest(req);
  if (!authUser) {
    return res.status(401).json({ error: "Authentication required." });
  }
  if (authUser.staffStatus !== "active") {
    return res.status(403).json({
      error: "Your staff access is currently suspended. Contact an administrator.",
    });
  }
  if (authUser.role === "CUSTOMER") {
    return res.status(403).json({ error: "Staff or Administrator role required." });
  }
  req.authUser = authUser;
  return next();
}

async function executeStaffTransition(
  req: AuthenticatedRequest,
  order: { id: string; order_number: string; status: string; fulfillment_type: string },
  expectedFromStatus: OrderStatus,
  toStatus: OrderStatus,
  note: string | null | undefined,
) {
  const actor = req.authUser!;
  if (order.status !== expectedFromStatus) {
    return {
      statusCode: 409 as const,
      error: `Order #${order.order_number} already changed to ${order.status}. Refresh and try again.`,
    };
  }

  assertRoleOrderTransition(
    actor.role,
    order.status as OrderStatus,
    toStatus,
    order.fulfillment_type as FulfillmentType,
  );

  const client = getStaffClient(req);
  const { data: rpcRow, error: rpcErr } = await client.rpc("staff_transition_order_status", {
    p_order_id: order.id,
    p_expected_from_status: expectedFromStatus,
    p_to_status: toStatus,
    p_note: note ?? null,
  });

  if (!rpcErr && Array.isArray(rpcRow) && rpcRow[0]) {
    return { statusCode: 200 as const, order: rpcRow[0] };
  }

  if (rpcErr && !rpcErr.message.includes("staff_transition_order_status")) {
    const code = rpcErr.message.includes("Stale order") ? 409 : rpcErr.message.includes("Forbidden") ? 403 : 400;
    return { statusCode: code as 400 | 403 | 409, error: rpcErr.message };
  }

  // Fallback when staff_panel.sql migration is not yet applied (requires SUPABASE_SERVICE_ROLE_KEY or Admin JWT)
  const cfg = getSupabaseConfig();
  if (!cfg.hasServiceRole && actor.role !== "ADMIN") {
    return {
      statusCode: 503 as const,
      error:
        "Apply supabase/migrations/20261205_staff_panel.sql in Supabase SQL Editor (or set SUPABASE_SERVICE_ROLE_KEY in .env) to enable staff status updates.",
    };
  }

  const { data: updated, error: updErr } = await client
    .from("orders")
    .update({ status: toStatus })
    .eq("id", order.id)
    .eq("status", expectedFromStatus)
    .select("id, order_number, status, fulfillment_type, updated_at")
    .maybeSingle();

  if (updErr || !updated) {
    return {
      statusCode: 409 as const,
      error: updErr?.message ?? "Order status changed concurrently; please refresh.",
    };
  }

  const { error: histErr } = await client.from("order_status_history").insert({
    order_id: order.id,
    from_status: expectedFromStatus,
    to_status: toStatus,
    actor_id: actor.id,
    note: note ?? null,
  });

  if (histErr) {
    return {
      statusCode: 500 as const,
      error: "Order updated, but status history failed to record.",
    };
  }

  return { statusCode: 200 as const, order: updated };
}

staffRouter.get("/me", requireAnyActiveStaff, async (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  return res.json({
    profile: {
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

staffRouter.patch("/me", requireAnyActiveStaff, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = staffProfileSelfUpdateSchema.parse(req.body);
    const client = getStaffClient(req);
    const { data, error } = await client
      .from("profiles")
      .update({
        full_name: body.fullName,
        phone: body.phone ?? null,
      })
      .eq("id", req.authUser!.id)
      .select("id, full_name, phone")
      .single();

    if (error) {
      return res.status(400).json({ error: error.message });
    }
    return res.json({ profile: data });
  } catch (err) {
    return next(err);
  }
});

// ORDER_STAFF (+ ADMIN): Preparation & fulfillment queue with strict least-privilege column projection
staffRouter.get("/orders", requirePermission("orders:read_all"), async (req: AuthenticatedRequest, res) => {
  const client = getStaffClient(req);
  const { data, error } = await client
    .from("orders")
    .select(
      "id, order_number, status, fulfillment_type, branch_id, delivery_staff_id, is_party_order, requested_for, gift_note, created_at, branch:branches(id, name, city), items:order_items(id, title_snapshot, quantity), statusHistory:order_status_history(to_status, created_at, note)",
    )
    .order("created_at", { ascending: false })
    .limit(80);

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  const orders = (data ?? []).map((row) => ({
    ...row,
    hasAssignedDeliveryStaff: Boolean(row.delivery_staff_id),
    delivery_staff_id: undefined,
  }));

  const summary = {
    placed: orders.filter((o) => o.status === "PLACED").length,
    confirmed: orders.filter((o) => o.status === "CONFIRMED").length,
    preparing: orders.filter((o) => o.status === "PREPARING").length,
    readyForPickup: orders.filter((o) => o.status === "READY_FOR_PICKUP").length,
  };

  return res.json({ orders, summary });
});

staffRouter.patch(
  "/orders/:id/status",
  requirePermission("orders:update_prep_status"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = staffOrderStatusUpdateSchema.parse(req.body);
      const client = getStaffClient(req);

      const { data: existing, error: findErr } = await client
        .from("orders")
        .select("id, order_number, status, fulfillment_type")
        .eq("id", String(req.params.id))
        .maybeSingle();

      if (findErr || !existing) {
        return res.status(404).json({ error: "Order not found." });
      }

      const result = await executeStaffTransition(
        req,
        existing,
        body.expectedFromStatus,
        body.toStatus,
        body.note,
      );
      if ("error" in result) {
        return res.status(result.statusCode).json({ error: result.error });
      }
      return res.json({ order: result.order });
    } catch (err) {
      return next(err);
    }
  },
);

// DELIVERY_STAFF (+ ADMIN): Assigned deliveries only, scoped at query level by delivery_staff_id = authUser.id
staffRouter.get(
  "/deliveries",
  requirePermission("deliveries:read_assigned"),
  async (req: AuthenticatedRequest, res) => {
    const client = getStaffClient(req);
    const actor = req.authUser!;

    const { data, error } = await client
      .from("orders")
      .select(
        "id, order_number, status, fulfillment_type, branch_id, customer_name, customer_phone, delivery_address, delivery_postal, payment_method, total_paise, requested_for, created_at, branch:branches(id, name, city), items:order_items(id, title_snapshot, quantity), statusHistory:order_status_history(to_status, created_at, note)",
      )
      .eq("delivery_staff_id", actor.id)
      .eq("fulfillment_type", "LOCAL_DELIVERY")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    const deliveries = (data ?? []).map((row) => ({
      id: row.id,
      order_number: row.order_number,
      status: row.status,
      fulfillment_type: row.fulfillment_type,
      branch: row.branch,
      customer_name: row.customer_name,
      customer_phone: row.customer_phone,
      delivery_address: row.delivery_address,
      delivery_postal: row.delivery_postal,
      payment_method: row.payment_method,
      cashToCollectPaise: row.payment_method === "CASH_ON_DELIVERY" ? row.total_paise : null,
      requested_for: row.requested_for,
      created_at: row.created_at,
      items: row.items ?? [],
      statusHistory: row.statusHistory ?? [],
    }));

    const summary = {
      assigned: deliveries.length,
      readyToPickUp: deliveries.filter((d) => d.status === "PREPARING").length,
      outForDelivery: deliveries.filter((d) => d.status === "OUT_FOR_DELIVERY").length,
      delivered: deliveries.filter((d) => d.status === "DELIVERED").length,
    };

    return res.json({ deliveries, summary });
  },
);

staffRouter.patch(
  "/deliveries/:id/status",
  requirePermission("deliveries:update_assigned_status"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = staffOrderStatusUpdateSchema.parse(req.body);
      const client = getStaffClient(req);
      const actor = req.authUser!;

      const { data: existing, error: findErr } = await client
        .from("orders")
        .select("id, order_number, status, fulfillment_type, delivery_staff_id")
        .eq("id", String(req.params.id))
        .maybeSingle();

      if (findErr || !existing) {
        return res.status(404).json({ error: "Delivery order not found." });
      }

      if (actor.role !== "ADMIN" && existing.delivery_staff_id !== actor.id) {
        return res.status(403).json({ error: "Forbidden: this delivery is not assigned to you." });
      }

      const result = await executeStaffTransition(
        req,
        existing,
        body.expectedFromStatus,
        body.toStatus,
        body.note,
      );
      if ("error" in result) {
        return res.status(result.statusCode).json({ error: result.error });
      }
      return res.json({ delivery: result.order });
    } catch (err) {
      return next(err);
    }
  },
);

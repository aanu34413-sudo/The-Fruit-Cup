import { Router } from "express";
import { createServerSupabaseClient, getSupabaseConfig } from "../supabase.js";
import { fetchRazorpayPayment, verifyRazorpayWebhookSignature } from "../services/razorpay.js";

export const webhookRouter = Router();

interface RazorpayWebhookBody {
  event?: string;
  created_at?: number;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string; status?: string; amount?: number; currency?: string; error_description?: string | null } };
    order?: { entity?: { id?: string; status?: string } };
    refund?: { entity?: { id?: string; payment_id?: string; status?: string; amount?: number } };
  };
}

webhookRouter.post("/razorpay", async (req, res) => {
  const cfg = getSupabaseConfig();
  if (!cfg.hasServiceRole) {
    return res.status(503).json({ error: "Server service-role key is required for webhook processing." });
  }
  if (!(process.env.RAZORPAY_WEBHOOK_SECRET ?? "").trim()) {
    return res.status(503).json({ error: "RAZORPAY_WEBHOOK_SECRET is not configured." });
  }

  const rawBody = Buffer.isBuffer(req.body)
    ? req.body
    : Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}), "utf8");

  const signature = req.header("x-razorpay-signature");
  if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
    return res.status(400).json({ error: "Invalid webhook signature." });
  }

  let parsed: RazorpayWebhookBody;
  try {
    parsed = JSON.parse(rawBody.toString("utf8")) as RazorpayWebhookBody;
  } catch {
    return res.status(400).json({ error: "Invalid JSON webhook payload." });
  }

  const eventType = parsed.event ?? "unknown";
  const paymentEntity = parsed.payload?.payment?.entity;
  const orderEntity = parsed.payload?.order?.entity;
  const refundEntity = parsed.payload?.refund?.entity;

  const providerOrderId = paymentEntity?.order_id ?? orderEntity?.id ?? null;
  const providerPaymentId = paymentEntity?.id ?? refundEntity?.payment_id ?? null;
  const entityId = providerPaymentId ?? refundEntity?.id ?? providerOrderId ?? "none";

  const externalEventId =
    req.header("x-razorpay-event-id")?.trim() ||
    `${eventType}.${entityId}.${parsed.created_at ?? 0}`;

  const supabase = createServerSupabaseClient();
  const { error: insertEventErr } = await supabase.from("webhook_events").insert({
    provider: "razorpay",
    external_event_id: externalEventId,
    event_type: eventType,
    signature_verified: true,
    processing_status: "RECEIVED",
    provider_order_id: providerOrderId,
    provider_payment_id: providerPaymentId,
  });

  if (insertEventErr) {
    if (insertEventErr.code === "23505") {
      return res.status(200).json({ status: "duplicate_ignored", eventId: externalEventId });
    }
    return res.status(500).json({ error: "Failed to log webhook event." });
  }

  try {
    if ((eventType === "payment.captured" || eventType === "order.paid") && providerOrderId) {
      let canonicalCaptured = eventType === "payment.captured" && paymentEntity?.status === "captured";
      let canonicalAmount = paymentEntity?.amount;
      let canonicalCurrency = paymentEntity?.currency;

      if (providerPaymentId && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
        const livePayment = await fetchRazorpayPayment(providerPaymentId);
        canonicalCaptured = livePayment.status === "captured" && livePayment.order_id === providerOrderId;
        canonicalAmount = livePayment.amount;
        canonicalCurrency = livePayment.currency;
      }

      if (canonicalCaptured) {
        const { data: tx } = await supabase
          .from("payment_transactions")
          .select("id, order_id, amount_paise, currency, status")
          .eq("provider_order_id", providerOrderId)
          .maybeSingle();

        if (
          tx &&
          (canonicalAmount == null || tx.amount_paise === canonicalAmount) &&
          (canonicalCurrency == null || tx.currency === canonicalCurrency)
        ) {
          await supabase
            .from("payment_transactions")
            .update({
              provider_payment_id: providerPaymentId,
              provider_signature_verified: true,
              status: "PAID",
              captured_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", tx.id);

          await supabase
            .from("orders")
            .update({
              payment_status: "PAID",
              status: "CONFIRMED",
              updated_at: new Date().toISOString(),
            })
            .eq("id", tx.order_id)
            .in("status", ["PLACED", "CONFIRMED"]);
        }
      }
    } else if (eventType === "payment.authorized" && providerOrderId) {
      await supabase
        .from("payment_transactions")
        .update({
          provider_payment_id: providerPaymentId,
          status: "AUTHORIZED",
          updated_at: new Date().toISOString(),
        })
        .eq("provider_order_id", providerOrderId)
        .eq("status", "PENDING");
    } else if (eventType === "payment.failed" && providerOrderId) {
      const { data: tx } = await supabase
        .from("payment_transactions")
        .update({
          provider_payment_id: providerPaymentId,
          status: "FAILED",
          failure_reason: paymentEntity?.error_description ?? "Payment failed",
          updated_at: new Date().toISOString(),
        })
        .eq("provider_order_id", providerOrderId)
        .in("status", ["PENDING", "AUTHORIZED"])
        .select("order_id")
        .maybeSingle();

      if (tx?.order_id) {
        await supabase
          .from("orders")
          .update({ payment_status: "FAILED", updated_at: new Date().toISOString() })
          .eq("id", tx.order_id)
          .eq("payment_status", "PENDING");
      }
    } else if (
      (eventType === "refund.processed" || eventType === "refund.failed") &&
      refundEntity?.id
    ) {
      const newRefundStatus = eventType === "refund.processed" ? "PROCESSED" : "FAILED";
      await supabase
        .from("payment_refunds")
        .update({ status: newRefundStatus, updated_at: new Date().toISOString() })
        .eq("provider_refund_id", refundEntity.id);
    }

    await supabase
      .from("webhook_events")
      .update({ processing_status: "PROCESSED", processed_at: new Date().toISOString() })
      .eq("provider", "razorpay")
      .eq("external_event_id", externalEventId);

    return res.status(200).json({ status: "ok", eventId: externalEventId });
  } catch (err) {
    await supabase
      .from("webhook_events")
      .update({
        processing_status: "FAILED",
        error_message: err instanceof Error ? err.message.slice(0, 300) : "Webhook processing error",
        processed_at: new Date().toISOString(),
      })
      .eq("provider", "razorpay")
      .eq("external_event_id", externalEventId);

    return res.status(500).json({ error: "Webhook processing failed." });
  }
});

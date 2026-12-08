import { createHmac, timingSafeEqual } from "node:crypto";

export interface RazorpayConfigSummary {
  isConfigured: boolean;
  isLiveMode: boolean;
  keyIdMasked: string | null;
  keyIdPublic: string | null;
  hasWebhookSecret: boolean;
  enabledMethods: string[];
}

export function getRazorpayConfig(env: NodeJS.ProcessEnv = process.env): RazorpayConfigSummary {
  const keyId = (env.RAZORPAY_KEY_ID ?? "").trim();
  const keySecret = (env.RAZORPAY_KEY_SECRET ?? "").trim();
  const webhookSecret = (env.RAZORPAY_WEBHOOK_SECRET ?? "").trim();
  const enabledMethods = (env.RAZORPAY_ENABLED_METHODS ?? "upi")
    .split(",")
    .map((m) => m.trim().toLowerCase())
    .filter(Boolean);

  const isConfigured = Boolean(keyId && keySecret);
  const keyIdMasked = keyId
    ? `${keyId.slice(0, Math.min(12, keyId.length))}...${keyId.slice(-4)}`
    : null;

  return {
    isConfigured,
    isLiveMode: keyId.startsWith("rzp_live_"),
    keyIdMasked,
    keyIdPublic: isConfigured ? keyId : null,
    hasWebhookSecret: Boolean(webhookSecret),
    enabledMethods: enabledMethods.length > 0 ? enabledMethods : ["upi"],
  };
}

function safeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex.trim().toLowerCase(), "utf8");
  const b = Buffer.from(bHex.trim().toLowerCase(), "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function verifyRazorpayCheckoutSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  keySecret?: string;
}): boolean {
  const secret = (params.keySecret ?? process.env.RAZORPAY_KEY_SECRET ?? "").trim();
  if (!secret) return false;
  const expected = createHmac("sha256", secret)
    .update(`${params.razorpayOrderId}|${params.razorpayPaymentId}`)
    .digest("hex");
  return safeHexEqual(expected, params.razorpaySignature);
}

export function verifyRazorpayWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret?: string,
): boolean {
  const secret = (webhookSecret ?? process.env.RAZORPAY_WEBHOOK_SECRET ?? "").trim();
  if (!secret || !signatureHeader) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeHexEqual(expected, signatureHeader);
}

function buildBasicAuthHeader(env: NodeJS.ProcessEnv = process.env): string {
  const keyId = (env.RAZORPAY_KEY_ID ?? "").trim();
  const keySecret = (env.RAZORPAY_KEY_SECRET ?? "").trim();
  if (!keyId || !keySecret) {
    throw new Error("Razorpay API credentials are not configured on the server.");
  }
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

export interface RazorpayOrderResponse {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

export async function createRazorpayOrder(params: {
  amountPaise: number;
  currency?: string;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<RazorpayOrderResponse> {
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: buildBasicAuthHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: params.currency ?? "INR",
      receipt: params.receipt.slice(0, 40),
      notes: params.notes ?? {},
    }),
  });
  const data = (await res.json().catch(() => ({}))) as RazorpayOrderResponse & {
    error?: { description?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.description ?? "Failed to create Razorpay order.");
  }
  return data;
}

export interface RazorpayPaymentEntity {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  method?: string;
  captured?: boolean;
  error_description?: string | null;
}

export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPaymentEntity> {
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: buildBasicAuthHeader() },
  });
  const data = (await res.json().catch(() => ({}))) as RazorpayPaymentEntity & {
    error?: { description?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.description ?? "Failed to fetch Razorpay payment details.");
  }
  return data;
}

export interface RazorpayRefundEntity {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: string;
}

export async function createRazorpayRefund(params: {
  paymentId: string;
  amountPaise?: number;
  notes?: Record<string, string>;
}): Promise<RazorpayRefundEntity> {
  const res = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.paymentId)}/refund`,
    {
      method: "POST",
      headers: {
        Authorization: buildBasicAuthHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...(typeof params.amountPaise === "number" ? { amount: params.amountPaise } : {}),
        notes: params.notes ?? {},
      }),
    },
  );
  const data = (await res.json().catch(() => ({}))) as RazorpayRefundEntity & {
    error?: { description?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.description ?? "Failed to create Razorpay refund.");
  }
  return data;
}

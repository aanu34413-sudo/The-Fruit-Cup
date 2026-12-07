export type PaymentMethod = "RAZORPAY_UPI" | "CASH_ON_PICKUP" | "CASH_ON_DELIVERY";

export type PaymentStatus = "PENDING" | "AUTHORIZED" | "PAID" | "FAILED" | "REFUNDED";

export interface PaymentIntentRequest {
  orderId: string;
  amountPaise: number;
  currency: string;
  method: PaymentMethod;
}

export interface PaymentIntentResult {
  provider: "razorpay" | "cash";
  providerOrderId: string | null;
  status: PaymentStatus;
}

export interface VerifiedWebhookEvent {
  provider: "razorpay";
  externalEventId: string;
  providerOrderId: string;
  providerPaymentId: string;
  status: Extract<PaymentStatus, "PAID" | "FAILED" | "REFUNDED">;
}

/**
 * Replaceable payment gateway adapter contract (implemented for Razorpay in Phase 5).
 */
export interface PaymentGatewayAdapter {
  readonly name: string;
  createPaymentIntent(input: PaymentIntentRequest): Promise<PaymentIntentResult>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string): VerifiedWebhookEvent;
}

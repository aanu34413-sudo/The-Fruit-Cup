export type FulfillmentMode = "PICKUP" | "LOCAL_DELIVERY";

export interface DeliveryQuoteRequest {
  mode: FulfillmentMode;
  postalCode?: string;
  subtotalPaise: number;
  isPartyOrder: boolean;
}

export interface DeliveryQuoteResult {
  eligible: boolean;
  feePaise: number | null;
  reasonIfIneligible?: string;
  configured: boolean;
}

/**
 * Replaceable fulfillment & local delivery rule evaluator (configured from StoreSettings in Phase 2/5).
 */
export interface FulfillmentEvaluator {
  evaluate(request: DeliveryQuoteRequest): Promise<DeliveryQuoteResult>;
}

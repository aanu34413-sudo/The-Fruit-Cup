import { useEffect, useState } from "react";
import type { CartItem } from "@/context/CartContext";

export interface QuotedItem {
  variantId: string;
  productId?: string;
  productSlug?: string;
  productName?: string;
  variantLabel?: string;
  unitType?: string;
  unitPricePaise?: number;
  quantity: number;
  lineTotalPaise?: number;
  available: boolean;
  reason?: string;
}

export interface ServerQuote {
  items: QuotedItem[];
  subtotalPaise: number;
  discountPaise: number;
  couponCodeApplied: string | null;
  couponError: string | null;
  taxPaise: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  deliveryFeePaise: number;
  deliveryTaxPaise?: number;
  totalPaise: number;
  taxConfigured: boolean;
  documentKind?: "NON_TAX_RECEIPT" | "TAX_INVOICE";
  deliveryFeeConfigured: boolean;
  deliveryError?: string | null;
  partyLeadError: string | null;
  hasUnavailableItems: boolean;
  razorpay?: {
    isConfigured: boolean;
    enabledMethods: string[];
  };
  settings?: {
    city: string | null;
    country: string | null;
    pricing_tax_mode: string;
    party_order_min_lead_hrs: number | null;
  } | null;
}

interface UseServerQuoteParams {
  items: readonly CartItem[];
  couponCode?: string;
  fulfillmentType?: "PICKUP" | "LOCAL_DELIVERY";
  branchId?: string | null;
  deliveryPostal?: string;
  customerState?: string;
  isPartyOrder?: boolean;
  requestedFor?: string;
}

export function useServerQuote({
  items,
  couponCode = "",
  fulfillmentType = "PICKUP",
  branchId = null,
  deliveryPostal = "",
  customerState = "",
  isPartyOrder = false,
  requestedFor = "",
}: UseServerQuoteParams) {
  const [quote, setQuote] = useState<ServerQuote | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const itemsKey = items.map((i) => `${i.variantId}:${i.quantity}`).join("|");

  useEffect(() => {
    if (items.length === 0) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      fetch("/api/store/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
          couponCode: couponCode.trim() || null,
          fulfillmentType,
          branchId: branchId || null,
          deliveryPostal: deliveryPostal.trim() || null,
          customerState: customerState.trim() || null,
          isPartyOrder,
          requestedFor: requestedFor || null,
        }),
      })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as ServerQuote & { error?: string };
          if (!res.ok) {
            throw new Error(data.error ?? "Unable to verify live cart pricing.");
          }
          setQuote(data);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setError(err instanceof Error ? err.message : "Unable to verify cart pricing.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [items, itemsKey, couponCode, fulfillmentType, branchId, deliveryPostal, customerState, isPartyOrder, requestedFor]);

  return {
    quote: items.length === 0 ? null : quote,
    loading: items.length === 0 ? false : loading,
    error: items.length === 0 ? null : error,
  };
}

export type TaxPricingMode = "UNCONFIGURED" | "TAX_INCLUSIVE" | "TAX_EXCLUSIVE";

export interface BusinessTaxProfile {
  legalBusinessName: string | null;
  gstin: string | null;
  isGstRegistered: boolean | null;
  pricingMode: TaxPricingMode;
  city: string | null;
  country: string | null;
}

export interface InvoiceLineInput {
  title: string;
  quantity: number;
  unitPricePaise: number;
  gstRateBasisPoints: number | null;
  hsnOrSacCode: string | null;
}

/**
 * Replaceable receipt/GST invoice calculator contract (implemented in Phase 5 from owner-confirmed rules).
 */
export interface InvoiceCalculator {
  computeOrderInvoice(
    profile: BusinessTaxProfile,
    lines: readonly InvoiceLineInput[],
  ): {
    subtotalPaise: number;
    taxPaise: number;
    totalPaise: number;
    taxConfigured: boolean;
  };
}

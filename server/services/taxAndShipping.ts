import type { TaxPricingMode } from "../../src/modules/invoicing/types.js";

export interface DeliveryRulesConfig {
  enabled?: boolean;
  baseFeePaise?: number;
  freeAbovePaise?: number | null;
  allowedPincodes?: string[];
  allowedCities?: string[];
  partyOrderMinLeadHrs?: number | null;
}

export interface DeliveryEvaluationResult {
  deliveryFeePaise: number;
  deliveryFeeConfigured: boolean;
  deliveryError: string | null;
}

export function evaluateDeliveryRules(params: {
  fulfillmentType: "PICKUP" | "LOCAL_DELIVERY";
  netSubtotalPaise: number;
  deliveryPostal?: string | null;
  rules: DeliveryRulesConfig | null | undefined;
}): DeliveryEvaluationResult {
  if (params.fulfillmentType === "PICKUP") {
    return { deliveryFeePaise: 0, deliveryFeeConfigured: true, deliveryError: null };
  }

  const rules = params.rules;
  if (!rules || rules.enabled !== true || typeof rules.baseFeePaise !== "number") {
    return { deliveryFeePaise: 0, deliveryFeeConfigured: false, deliveryError: null };
  }

  const postal = (params.deliveryPostal ?? "").trim();
  if (Array.isArray(rules.allowedPincodes) && rules.allowedPincodes.length > 0 && postal) {
    const allowed = rules.allowedPincodes.map((p) => p.trim());
    if (!allowed.includes(postal)) {
      return {
        deliveryFeePaise: 0,
        deliveryFeeConfigured: true,
        deliveryError: `Local delivery is not currently available for postal code ${postal}.`,
      };
    }
  }

  if (
    typeof rules.freeAbovePaise === "number" &&
    rules.freeAbovePaise > 0 &&
    params.netSubtotalPaise >= rules.freeAbovePaise
  ) {
    return { deliveryFeePaise: 0, deliveryFeeConfigured: true, deliveryError: null };
  }

  return {
    deliveryFeePaise: Math.max(0, Math.round(rules.baseFeePaise)),
    deliveryFeeConfigured: true,
    deliveryError: null,
  };
}

export interface TaxLineInput {
  variantId: string;
  title: string;
  quantity: number;
  unitPricePaise: number;
  lineSubtotalPaise: number;
  hsnSacCode: string | null;
  gstRateBps: number | null;
  isExempt?: boolean;
}

export interface ComputedTaxLine extends TaxLineInput {
  discountPaise: number;
  taxableValuePaise: number;
  effectiveRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  lineTotalPaise: number;
}

export interface GstCalculationResult {
  taxConfigured: boolean;
  documentKind: "NON_TAX_RECEIPT" | "TAX_INVOICE";
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  deliveryTaxPaise: number;
  totalTaxPaise: number;
  totalPaise: number;
  lines: ComputedTaxLine[];
}

function allocateDiscountAcrossLines(lines: readonly TaxLineInput[], totalDiscountPaise: number): number[] {
  const gross = lines.reduce((sum, l) => sum + l.lineSubtotalPaise, 0);
  if (totalDiscountPaise <= 0 || gross <= 0 || lines.length === 0) {
    return lines.map(() => 0);
  }
  const capped = Math.min(totalDiscountPaise, gross);
  const allocations = lines.map((l) => Math.floor((capped * l.lineSubtotalPaise) / gross));
  const allocated = allocations.reduce((s, a) => s + a, 0);
  allocations[allocations.length - 1] += capped - allocated;
  return allocations;
}

function splitTaxByPlaceOfSupply(
  taxPaise: number,
  isInterState: boolean,
): { cgstPaise: number; sgstPaise: number; igstPaise: number } {
  if (taxPaise <= 0) return { cgstPaise: 0, sgstPaise: 0, igstPaise: 0 };
  if (isInterState) return { cgstPaise: 0, sgstPaise: 0, igstPaise: taxPaise };
  const cgstPaise = Math.floor(taxPaise / 2);
  const sgstPaise = taxPaise - cgstPaise;
  return { cgstPaise, sgstPaise, igstPaise: 0 };
}

export function calculateServerGst(params: {
  isGstRegistered: boolean | null | undefined;
  gstin: string | null | undefined;
  sellerState: string | null | undefined;
  customerState: string | null | undefined;
  fulfillmentType: "PICKUP" | "LOCAL_DELIVERY";
  pricingTaxMode: TaxPricingMode;
  discountPaise: number;
  deliveryFeePaise: number;
  shippingTaxBps?: number;
  lines: readonly TaxLineInput[];
}): GstCalculationResult {
  const lineDiscounts = allocateDiscountAcrossLines(params.lines, params.discountPaise);
  const netSubtotal = params.lines.reduce(
    (sum, l, idx) => sum + Math.max(0, l.lineSubtotalPaise - lineDiscounts[idx]),
    0,
  );

  const hasValidSeller = Boolean(
    params.isGstRegistered === true &&
      params.gstin?.trim() &&
      params.sellerState?.trim() &&
      (params.pricingTaxMode === "TAX_INCLUSIVE" || params.pricingTaxMode === "TAX_EXCLUSIVE"),
  );

  const everyLineClassified =
    params.lines.length > 0 &&
    params.lines.every(
      (l) =>
        l.isExempt === true ||
        (typeof l.gstRateBps === "number" && l.gstRateBps >= 0 && Boolean(l.hsnSacCode?.trim())),
    );

  if (!hasValidSeller || !everyLineClassified) {
    const fallbackLines: ComputedTaxLine[] = params.lines.map((l, idx) => {
      const net = Math.max(0, l.lineSubtotalPaise - lineDiscounts[idx]);
      return {
        ...l,
        discountPaise: lineDiscounts[idx],
        taxableValuePaise: net,
        effectiveRateBps: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        taxPaise: 0,
        lineTotalPaise: net,
      };
    });

    return {
      taxConfigured: false,
      documentKind: "NON_TAX_RECEIPT",
      taxableValuePaise: netSubtotal,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      deliveryTaxPaise: 0,
      totalTaxPaise: 0,
      totalPaise: netSubtotal + params.deliveryFeePaise,
      lines: fallbackLines,
    };
  }

  const normalizedSeller = params.sellerState!.trim().toLowerCase();
  const normalizedCustomer = (params.customerState ?? "").trim().toLowerCase();
  const isInterState =
    params.fulfillmentType === "LOCAL_DELIVERY" &&
    Boolean(normalizedCustomer) &&
    normalizedCustomer !== normalizedSeller;

  let taxableSum = 0;
  let cgstSum = 0;
  let sgstSum = 0;
  let igstSum = 0;

  const computedLines: ComputedTaxLine[] = params.lines.map((l, idx) => {
    const net = Math.max(0, l.lineSubtotalPaise - lineDiscounts[idx]);
    const rateBps = l.isExempt ? 0 : (l.gstRateBps ?? 0);

    let taxableValuePaise: number;
    let taxPaise: number;
    let lineTotalPaise: number;

    if (params.pricingTaxMode === "TAX_INCLUSIVE") {
      taxableValuePaise = rateBps > 0 ? Math.round((net * 10000) / (10000 + rateBps)) : net;
      taxPaise = net - taxableValuePaise;
      lineTotalPaise = net;
    } else {
      taxableValuePaise = net;
      taxPaise = rateBps > 0 ? Math.round((net * rateBps) / 10000) : 0;
      lineTotalPaise = net + taxPaise;
    }

    const split = splitTaxByPlaceOfSupply(taxPaise, isInterState);
    taxableSum += taxableValuePaise;
    cgstSum += split.cgstPaise;
    sgstSum += split.sgstPaise;
    igstSum += split.igstPaise;

    return {
      ...l,
      discountPaise: lineDiscounts[idx],
      taxableValuePaise,
      effectiveRateBps: rateBps,
      cgstPaise: split.cgstPaise,
      sgstPaise: split.sgstPaise,
      igstPaise: split.igstPaise,
      taxPaise,
      lineTotalPaise,
    };
  });

  const shippingBps = Math.max(0, params.shippingTaxBps ?? 0);
  const deliveryTaxPaise =
    params.deliveryFeePaise > 0 && shippingBps > 0 && params.pricingTaxMode === "TAX_EXCLUSIVE"
      ? Math.round((params.deliveryFeePaise * shippingBps) / 10000)
      : 0;
  const deliverySplit = splitTaxByPlaceOfSupply(deliveryTaxPaise, isInterState);
  cgstSum += deliverySplit.cgstPaise;
  sgstSum += deliverySplit.sgstPaise;
  igstSum += deliverySplit.igstPaise;

  const totalTaxPaise = cgstSum + sgstSum + igstSum;
  const linesTotal = computedLines.reduce((sum, l) => sum + l.lineTotalPaise, 0);

  return {
    taxConfigured: true,
    documentKind: "TAX_INVOICE",
    taxableValuePaise: taxableSum,
    cgstPaise: cgstSum,
    sgstPaise: sgstSum,
    igstPaise: igstSum,
    deliveryTaxPaise,
    totalTaxPaise,
    totalPaise: linesTotal + params.deliveryFeePaise + deliveryTaxPaise,
    lines: computedLines,
  };
}

import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
} from "../../server/services/razorpay";
import {
  calculateServerGst,
  evaluateDeliveryRules,
} from "../../server/services/taxAndShipping";
import { isAllowedOrigin } from "../../server/config/origin";

describe("Phase 5 — Razorpay signatures, GST, shipping, and CORS", () => {
  it("verifies Razorpay checkout HMAC-SHA256 signatures and rejects tampering", () => {
    const secret = "test_rzp_secret_12345";
    const orderId = "order_TestOrder001";
    const paymentId = "pay_TestPay001";
    const validSig = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");

    expect(
      verifyRazorpayCheckoutSignature({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
        keySecret: secret,
      }),
    ).toBe(true);

    expect(
      verifyRazorpayCheckoutSignature({
        razorpayOrderId: "order_Tampered",
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
        keySecret: secret,
      }),
    ).toBe(false);
  });

  it("verifies Razorpay webhook signatures against exact raw body bytes", () => {
    const webhookSecret = "whsec_test_secret_abc";
    const rawBody = Buffer.from('{"event":"payment.captured","created_at":1700000000}', "utf8");
    const sig = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");

    expect(verifyRazorpayWebhookSignature(rawBody, sig, webhookSecret)).toBe(true);
    expect(
      verifyRazorpayWebhookSignature(
        Buffer.from('{"event":"payment.captured","created_at":1700000001}', "utf8"),
        sig,
        webhookSecret,
      ),
    ).toBe(false);
    expect(verifyRazorpayWebhookSignature(rawBody, undefined, webhookSecret)).toBe(false);
  });

  it("keeps tax unconfigured as NON_TAX_RECEIPT when seller or HSN/rate inputs are missing", () => {
    const res = calculateServerGst({
      isGstRegistered: false,
      gstin: null,
      sellerState: null,
      customerState: null,
      fulfillmentType: "PICKUP",
      pricingTaxMode: "UNCONFIGURED",
      discountPaise: 500,
      deliveryFeePaise: 0,
      lines: [
        {
          variantId: "v1",
          title: "Mixed Fruit Cup",
          quantity: 1,
          unitPricePaise: 15000,
          lineSubtotalPaise: 15000,
          hsnSacCode: null,
          gstRateBps: null,
        },
      ],
    });

    expect(res.taxConfigured).toBe(false);
    expect(res.documentKind).toBe("NON_TAX_RECEIPT");
    expect(res.totalTaxPaise).toBe(0);
    expect(res.totalPaise).toBe(14500);
  });

  it("computes sample TAX_EXCLUSIVE CGST+SGST (intra-state) and IGST (inter-state) deterministically", () => {
    const baseLine = {
      variantId: "v1",
      title: "Sample Test Item",
      quantity: 1,
      unitPricePaise: 10000,
      lineSubtotalPaise: 10000,
      hsnSacCode: "0813",
      gstRateBps: 500,
    };

    const intra = calculateServerGst({
      isGstRegistered: true,
      gstin: "29ABCDE1234F1Z5",
      sellerState: "Karnataka",
      customerState: "Karnataka",
      fulfillmentType: "LOCAL_DELIVERY",
      pricingTaxMode: "TAX_EXCLUSIVE",
      discountPaise: 0,
      deliveryFeePaise: 0,
      lines: [baseLine],
    });
    expect(intra.taxConfigured).toBe(true);
    expect(intra.documentKind).toBe("TAX_INVOICE");
    expect(intra.cgstPaise).toBe(250);
    expect(intra.sgstPaise).toBe(250);
    expect(intra.igstPaise).toBe(0);
    expect(intra.totalPaise).toBe(10500);

    const inter = calculateServerGst({
      isGstRegistered: true,
      gstin: "29ABCDE1234F1Z5",
      sellerState: "Karnataka",
      customerState: "Maharashtra",
      fulfillmentType: "LOCAL_DELIVERY",
      pricingTaxMode: "TAX_EXCLUSIVE",
      discountPaise: 0,
      deliveryFeePaise: 0,
      lines: [baseLine],
    });
    expect(inter.cgstPaise).toBe(0);
    expect(inter.sgstPaise).toBe(0);
    expect(inter.igstPaise).toBe(500);
    expect(inter.totalPaise).toBe(10500);
  });

  it("extracts TAX_INCLUSIVE GST without changing gross line total", () => {
    const res = calculateServerGst({
      isGstRegistered: true,
      gstin: "29ABCDE1234F1Z5",
      sellerState: "Karnataka",
      customerState: "Karnataka",
      fulfillmentType: "PICKUP",
      pricingTaxMode: "TAX_INCLUSIVE",
      discountPaise: 0,
      deliveryFeePaise: 0,
      lines: [
        {
          variantId: "v1",
          title: "Sample Inclusive Item",
          quantity: 1,
          unitPricePaise: 10500,
          lineSubtotalPaise: 10500,
          hsnSacCode: "0813",
          gstRateBps: 500,
        },
      ],
    });

    expect(res.taxableValuePaise).toBe(10000);
    expect(res.totalTaxPaise).toBe(500);
    expect(res.totalPaise).toBe(10500);
  });

  it("evaluates delivery rules, free thresholds, and pincode restrictions", () => {
    const rules = {
      enabled: true,
      baseFeePaise: 3000,
      freeAbovePaise: 50000,
      allowedPincodes: ["560001", "560002"],
    };

    expect(
      evaluateDeliveryRules({
        fulfillmentType: "LOCAL_DELIVERY",
        netSubtotalPaise: 25000,
        deliveryPostal: "560001",
        rules,
      }),
    ).toEqual({ deliveryFeePaise: 3000, deliveryFeeConfigured: true, deliveryError: null });

    expect(
      evaluateDeliveryRules({
        fulfillmentType: "LOCAL_DELIVERY",
        netSubtotalPaise: 50000,
        deliveryPostal: "560001",
        rules,
      }),
    ).toEqual({ deliveryFeePaise: 0, deliveryFeeConfigured: true, deliveryError: null });

    expect(
      evaluateDeliveryRules({
        fulfillmentType: "LOCAL_DELIVERY",
        netSubtotalPaise: 25000,
        deliveryPostal: "999999",
        rules,
      }).deliveryError,
    ).toContain("999999");
  });

  it("enforces production CORS allow-list while allowing localhost in dev", () => {
    const prodEnv = {
      NODE_ENV: "production",
      APP_URL: "https://the-fruit-cup.vercel.app",
    } as NodeJS.ProcessEnv;

    expect(isAllowedOrigin("https://the-fruit-cup.vercel.app", prodEnv)).toBe(true);
    expect(isAllowedOrigin("https://evil.example", prodEnv)).toBe(false);
    expect(isAllowedOrigin(undefined, prodEnv)).toBe(true);

    const vercelEnv = {
      NODE_ENV: "production",
      VERCEL: "1",
      VERCEL_PROJECT_PRODUCTION_URL: "the-fruit-cup.vercel.app",
    } as NodeJS.ProcessEnv;
    expect(isAllowedOrigin("https://the-fruit-cup.vercel.app", vercelEnv)).toBe(true);
    expect(isAllowedOrigin("https://evil.example", vercelEnv)).toBe(false);

    const devEnv = { NODE_ENV: "development" } as NodeJS.ProcessEnv;
    expect(isAllowedOrigin("http://localhost:5173", devEnv)).toBe(true);
  });
});

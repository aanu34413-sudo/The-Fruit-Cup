import { describe, expect, it } from "vitest";
import {
  checkoutSchema,
  imageUploadSchema,
  productSchema,
  productUpdateSchema,
  quoteSchema,
  reviewCreateSchema,
  variantSchema,
} from "../../server/schemas";
import { computeBagTotals } from "@/utils/cart";

describe("Server schemas and bag totals", () => {
  it("validates checkout fulfillment/payment pairing and rejects negative variant price", () => {
    expect(() =>
      variantSchema.parse({
        productId: "p1",
        sku: "ALM-250",
        label: "250g",
        unitType: "pack",
        pricePaise: -10,
      }),
    ).toThrowError();

    expect(() =>
      checkoutSchema.parse({
        customerName: "Asha",
        customerPhone: "9876543210",
        fulfillmentType: "PICKUP",
        paymentMethod: "CASH_ON_DELIVERY",
        items: [{ variantId: "v1", quantity: 1 }],
      }),
    ).toThrowError();
  });

  it("validates image upload MIME types and rejects unsupported types", () => {
    const ok = imageUploadSchema.parse({
      filename: "berry-parfait.png",
      contentType: "image/png",
      dataBase64: "iVBORw0KGgoAAAANSUhEUg==",
    });
    expect(ok.contentType).toBe("image/png");

    expect(() =>
      imageUploadSchema.parse({
        filename: "payload.svg",
        contentType: "image/svg+xml",
        dataBase64: "PHN2Zz48L3N2Zz4=",
      }),
    ).toThrowError();
  });

  it("accepts relative paths, https URLs, and image data URIs for product imageUrl", () => {
    expect(
      productSchema.parse({
        categoryId: "c1",
        slug: "almonds",
        name: "Almonds",
        imageUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
      }).imageUrl,
    ).toContain("data:image/png;base64,");

    expect(() =>
      productSchema.parse({
        categoryId: "c1",
        slug: "almonds",
        name: "Almonds",
        imageUrl: "http://insecure.example/a.png",
      }),
    ).toThrowError();
  });

  it("keeps omitted flags undefined in productUpdateSchema", () => {
    const parsed = productUpdateSchema.parse({ isPartyEligible: true });
    expect(parsed.isPartyEligible).toBe(true);
    expect(parsed.isSeasonal).toBeUndefined();
    expect(parsed.isActive).toBeUndefined();
  });

  it("validates quoteSchema and reviewCreateSchema bounds", () => {
    const q = quoteSchema.parse({
      items: [{ variantId: "v1", quantity: 2 }],
      couponCode: "FRESH10",
      fulfillmentType: "PICKUP",
    });
    expect(q.couponCode).toBe("FRESH10");

    expect(() =>
      reviewCreateSchema.parse({
        orderId: "o1",
        rating: 6,
        comment: "Great fruit cup",
      }),
    ).toThrowError();

    expect(() =>
      reviewCreateSchema.parse({
        orderId: "o1",
        rating: 5,
        comment: "Ok",
      }),
    ).toThrowError();
  });

  it("computes integer paise bag totals", () => {
    expect(
      computeBagTotals([
        { unitPricePaise: 15000, quantity: 2 },
        { unitPricePaise: 9900, quantity: 1 },
      ]),
    ).toEqual({ itemCount: 3, subtotalPaise: 39900 });
  });
});

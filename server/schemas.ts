import { z } from "zod";

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const categorySchema = z.object({
  slug: z.string().trim().min(2).max(64).regex(slugRegex),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400).optional().nullable(),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
});

const DATA_IMAGE_URI_REGEX = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

const imageUrlSchemaField = z
  .string()
  .trim()
  .max(2_500_000)
  .refine(
    (v) => !v || v.startsWith("/") || v.startsWith("https://") || DATA_IMAGE_URI_REGEX.test(v),
    "Invalid image URL",
  )
  .optional()
  .nullable();

const productCoreFields = {
  categoryId: z.string().trim().min(1),
  slug: z.string().trim().min(2).max(80).regex(slugRegex),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1500).optional().nullable(),
  imageUrl: imageUrlSchemaField,
  ingredientsText: z.string().trim().max(1000).optional().nullable(),
  allergenText: z.string().trim().max(500).optional().nullable(),
  nutritionJson: z.record(z.string(), z.union([z.string(), z.number()])).optional().nullable(),
};

export const productSchema = z.object({
  ...productCoreFields,
  isSeasonal: z.boolean().default(false),
  isFeatured: z.boolean().default(false),
  isPartyEligible: z.boolean().default(false),
  isPlaceholder: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const productUpdateSchema = z.object({
  categoryId: productCoreFields.categoryId.optional(),
  slug: productCoreFields.slug.optional(),
  name: productCoreFields.name.optional(),
  description: productCoreFields.description,
  imageUrl: productCoreFields.imageUrl,
  ingredientsText: productCoreFields.ingredientsText,
  allergenText: productCoreFields.allergenText,
  nutritionJson: productCoreFields.nutritionJson,
  isSeasonal: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  isPartyEligible: z.boolean().optional(),
  isPlaceholder: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const imageUploadSchema = z.object({
  filename: z.string().trim().min(1).max(160),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
  dataBase64: z.string().min(10).max(8_000_000),
});

export const variantSchema = z.object({
  productId: z.string().trim().min(1),
  sku: z.string().trim().min(2).max(64),
  label: z.string().trim().min(1).max(64),
  unitType: z.string().trim().min(1).max(32),
  pricePaise: z.number().int().nonnegative(),
  taxCategoryCode: z.string().trim().max(32).optional().nullable(),
  isActive: z.boolean().default(true),
});

export const inventoryUpdateSchema = z.object({
  variantId: z.string().trim().min(1),
  branchId: z.string().trim().min(1),
  stockQty: z.number().int().min(0),
  isAvailable: z.boolean(),
});

export const branchSchema = z.object({
  code: z.string().trim().min(2).max(32).regex(slugRegex),
  name: z.string().trim().min(2).max(120),
  addressLine1: z.string().trim().max(240).optional().nullable(),
  city: z.string().trim().max(80).optional().nullable(),
  postalCode: z.string().trim().max(24).optional().nullable(),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const storeSettingsSchema = z.object({
  city: z.string().trim().max(80).optional().nullable(),
  country: z.string().trim().max(80).optional().nullable(),
  legalBusinessName: z.string().trim().max(160).optional().nullable(),
  gstin: z.string().trim().max(24).optional().nullable(),
  isGstRegistered: z.boolean().optional().nullable(),
  pricingTaxMode: z.enum(["UNCONFIGURED", "TAX_INCLUSIVE", "TAX_EXCLUSIVE"]).default("UNCONFIGURED"),
  partyOrderMinLeadHrs: z.number().int().min(0).max(720).optional().nullable(),
});

export const ORDER_STATUS_VALUES = [
  "PLACED",
  "CONFIRMED",
  "PREPARING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "COMPLETED",
  "CANCELLED",
] as const;

export const orderStatusUpdateSchema = z.object({
  expectedFromStatus: z.enum(ORDER_STATUS_VALUES).optional(),
  toStatus: z.enum(ORDER_STATUS_VALUES),
  deliveryStaffId: z.string().trim().min(1).optional().nullable(),
  note: z.string().trim().max(300).optional().nullable(),
});

export const staffOrderStatusUpdateSchema = z.object({
  expectedFromStatus: z.enum(ORDER_STATUS_VALUES),
  toStatus: z.enum(ORDER_STATUS_VALUES),
  note: z.string().trim().max(300).optional().nullable(),
});

export const staffProfileSelfUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(24).optional().nullable(),
});

export const adminStaffAssignSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(2).max(120).optional(),
  roleKey: z.enum(["admin", "order_staff", "delivery_staff"]),
  department: z.string().trim().max(80).optional().nullable(),
  assignedBranchId: z.string().trim().min(1).optional().nullable(),
  inviteIfMissing: z.boolean().default(true),
});

export const adminStaffStatusUpdateSchema = z.object({
  roleKey: z.enum(["super_admin", "admin", "order_staff", "delivery_staff"]).optional(),
  isActive: z.boolean().optional(),
  staffStatus: z.enum(["active", "suspended"]).optional(),
  department: z.string().trim().max(80).optional().nullable(),
  assignedBranchId: z.string().trim().min(1).optional().nullable(),
  permissionOverrides: z
    .array(z.object({ permission: z.string().trim().min(1), allowed: z.boolean() }))
    .optional(),
});

export const adminAssignDeliverySchema = z.object({
  deliveryStaffId: z.string().trim().min(1).nullable(),
});

export const checkoutSchema = z
  .object({
    customerName: z.string().trim().min(2).max(120),
    customerPhone: z.string().trim().min(7).max(24),
    customerEmail: z.string().trim().email().optional().or(z.literal("")),
    fulfillmentType: z.enum(["PICKUP", "LOCAL_DELIVERY"]),
    branchId: z.string().trim().min(1).optional().nullable(),
    deliveryAddress: z.string().trim().max(400).optional().nullable(),
    deliveryPostal: z.string().trim().max(24).optional().nullable(),
    customerState: z.string().trim().max(80).optional().nullable(),
    paymentMethod: z.enum(["CASH_ON_PICKUP", "CASH_ON_DELIVERY", "RAZORPAY_UPI"]),
    isPartyOrder: z.boolean().default(false),
    requestedFor: z.string().trim().optional().nullable(),
    giftNote: z.string().trim().max(250).optional().nullable(),
    couponCode: z.string().trim().max(40).optional().nullable(),
    items: z
      .array(
        z.object({
          variantId: z.string().trim().min(1),
          quantity: z.number().int().min(1).max(99),
        }),
      )
      .min(1, "Your bag is empty."),
  })
  .superRefine((data, ctx) => {
    if (data.fulfillmentType === "LOCAL_DELIVERY") {
      if (!data.deliveryAddress || data.deliveryAddress.trim().length < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["deliveryAddress"],
          message: "Delivery address is required for local delivery.",
        });
      }
      if (!data.deliveryPostal || data.deliveryPostal.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["deliveryPostal"],
          message: "Postal / PIN code is required for local delivery.",
        });
      }
      if (data.paymentMethod === "CASH_ON_PICKUP") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paymentMethod"],
          message: "Cash on Pickup cannot be used with Local Delivery.",
        });
      }
    } else if (data.paymentMethod === "CASH_ON_DELIVERY") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentMethod"],
        message: "Cash on Delivery cannot be used with Pickup.",
      });
    }
  });

export const quoteSchema = z.object({
  items: z
    .array(
      z.object({
        variantId: z.string().trim().min(1),
        quantity: z.number().int().min(1).max(99),
      }),
    )
    .max(50),
  couponCode: z.string().trim().max(40).optional().nullable(),
  fulfillmentType: z.enum(["PICKUP", "LOCAL_DELIVERY"]).default("PICKUP"),
  branchId: z.string().trim().min(1).optional().nullable(),
  deliveryPostal: z.string().trim().max(24).optional().nullable(),
  customerState: z.string().trim().max(80).optional().nullable(),
  isPartyOrder: z.boolean().default(false),
  requestedFor: z.string().trim().optional().nullable(),
});

export const razorpayVerifySchema = z.object({
  orderNumber: z.string().trim().min(3).max(64),
  razorpayOrderId: z.string().trim().min(6).max(100),
  razorpayPaymentId: z.string().trim().min(6).max(100),
  razorpaySignature: z.string().trim().min(16).max(256),
  receiptToken: z.string().trim().max(256).optional().nullable(),
});

export const adminRefundSchema = z.object({
  amountPaise: z.number().int().positive().optional(),
  reason: z.string().trim().min(3).max(240),
  idempotencyKey: z.string().trim().min(6).max(120),
});

export const taxRateSchema = z.object({
  code: z.string().trim().min(2).max(40),
  description: z.string().trim().min(2).max(160),
  hsnSacCode: z.string().trim().max(20).optional().nullable(),
  rateBps: z.number().int().min(0).max(2800),
  isExempt: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const reviewCreateSchema = z.object({
  orderId: z.string().trim().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(5, "Review must be at least 5 characters.").max(800),
});

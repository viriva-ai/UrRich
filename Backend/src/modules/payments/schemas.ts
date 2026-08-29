import { z } from "zod";

import { isCategoryName, type CategoryName } from "../../config/categories.js";

const safePaiseSchema = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);

const categorySchema = z
  .string()
  .trim()
  .refine(isCategoryName, "Choose a supported category.")
  .transform((value) => value as CategoryName);

const targetSchema = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("total"),
      totalPaise: safePaiseSchema,
    })
    .strict(),
  z.object({ mode: z.literal("take_number_one") }).strict(),
]);

const checkoutRequestShape = {
  destination: z.string().trim().min(1).max(2_048),
  title: z.string().trim().min(1).max(80).optional(),
  tagline: z.string().trim().max(160).nullable().optional(),
  category: categorySchema.optional(),
  imageUrl: z.string().trim().max(2_048).nullable().optional(),
  faviconUrl: z.string().trim().max(2_048).nullable().optional(),
  target: targetSchema,
};

export const checkoutQuoteRequestSchema = z
  .object(checkoutRequestShape)
  .strict();

export const checkoutCreateRequestSchema = z
  .object({
    ...checkoutRequestShape,
    idempotencyKey: z.uuid(),
  })
  .strict();

export const orderIdParamsSchema = z
  .object({
    orderId: z.string().min(1).max(128).regex(/^order_[A-Za-z0-9]+$/),
  })
  .strict();

const webhookPaymentEntitySchema = z.object({
  id: z.string().min(1).max(128),
  order_id: z.string().min(1).max(128),
});

export const razorpayWebhookSchema = z.object({
  event: z.string().min(1).max(128),
  created_at: z.number().int().nonnegative().optional(),
  payload: z
    .object({
      payment: z.object({ entity: webhookPaymentEntitySchema }),
    })
    .optional(),
});

export type CheckoutQuoteRequest = z.infer<typeof checkoutQuoteRequestSchema>;
export type CheckoutCreateRequest = z.infer<typeof checkoutCreateRequestSchema>;
export type RazorpayWebhook = z.infer<typeof razorpayWebhookSchema>;
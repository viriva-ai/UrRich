import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { listings } from "./listings.js";

export const paymentStatusEnum = pgEnum("payment_status", [
  "order_created",
  "captured",
  "failed",
  "expired",
]);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "restrict" }),
    checkoutIdempotencyKey: varchar("checkout_idempotency_key", {
      length: 128,
    }).notNull(),
    requestFingerprint: varchar("request_fingerprint", { length: 64 }).notNull(),
    razorpayOrderId: varchar("razorpay_order_id", { length: 128 }),
    razorpayPaymentId: varchar("razorpay_payment_id", { length: 128 }),
    expectedChargePaise: bigint("expected_charge_paise", { mode: "number" })
      .notNull(),
    requestedTargetTotalPaise: bigint("requested_target_total_paise", {
      mode: "number",
    }).notNull(),
    currency: varchar("currency", { length: 3 }).default("INR").notNull(),
    status: paymentStatusEnum("status").default("order_created").notNull(),
    capturedAt: timestamp("captured_at", {
      withTimezone: true,
      mode: "date",
    }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("payments_checkout_idempotency_key_unique").on(
      table.checkoutIdempotencyKey,
    ),
    uniqueIndex("payments_razorpay_order_id_unique").on(table.razorpayOrderId),
    uniqueIndex("payments_razorpay_payment_id_unique").on(
      table.razorpayPaymentId,
    ),
    index("payments_listing_captured_at_idx").on(
      table.listingId,
      table.status,
      table.capturedAt,
    ),
    check(
      "payments_expected_charge_positive",
      sql`${table.expectedChargePaise} > 0`,
    ),
    check(
      "payments_expected_charge_safe_integer",
      sql`${table.expectedChargePaise} <= 9007199254740991`,
    ),
    check(
      "payments_target_total_nonnegative",
      sql`${table.requestedTargetTotalPaise} >= 0`,
    ),
    check(
      "payments_target_total_safe_integer",
      sql`${table.requestedTargetTotalPaise} <= 9007199254740991`,
    ),
    check("payments_currency_inr", sql`${table.currency} = 'INR'`),
  ],
);

export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;
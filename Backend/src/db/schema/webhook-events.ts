import {
  index,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const webhookStatusEnum = pgEnum("webhook_status", [
  "received",
  "processed",
  "ignored",
  "failed",
]);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    razorpayEventId: varchar("razorpay_event_id", { length: 128 }),
    eventType: varchar("event_type", { length: 128 }).notNull(),
    status: webhookStatusEnum("status").default("received").notNull(),
    razorpayOrderId: varchar("razorpay_order_id", { length: 128 }),
    razorpayPaymentId: varchar("razorpay_payment_id", { length: 128 }),
    receivedAt: timestamp("received_at", {
      withTimezone: true,
      mode: "date",
    })
      .defaultNow()
      .notNull(),
    processedAt: timestamp("processed_at", {
      withTimezone: true,
      mode: "date",
    }),
  },
  (table) => [
    uniqueIndex("webhook_events_razorpay_event_id_unique").on(
      table.razorpayEventId,
    ),
    index("webhook_events_received_at_idx").on(table.receivedAt),
  ],
);

export type WebhookEvent = typeof webhookEvents.$inferSelect;
export type NewWebhookEvent = typeof webhookEvents.$inferInsert;
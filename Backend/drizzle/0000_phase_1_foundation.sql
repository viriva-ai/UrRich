CREATE TYPE "listing_kind" AS ENUM ('url', 'x');
--> statement-breakpoint
CREATE TYPE "listing_status" AS ENUM ('pending', 'live', 'hidden');
--> statement-breakpoint
CREATE TYPE "payment_status" AS ENUM ('order_created', 'captured', 'failed', 'expired');
--> statement-breakpoint
CREATE TYPE "webhook_status" AS ENUM ('received', 'processed', 'ignored', 'failed');
--> statement-breakpoint
CREATE TABLE "listings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "listing_key" varchar(512) NOT NULL,
  "slug" varchar(120) NOT NULL,
  "kind" "listing_kind" NOT NULL,
  "canonical_url" text NOT NULL,
  "title" varchar(80) NOT NULL,
  "tagline" varchar(160),
  "category" varchar(64) NOT NULL,
  "lifetime_total_paise" bigint DEFAULT 0 NOT NULL,
  "first_captured_at" timestamp with time zone,
  "click_count" bigint DEFAULT 0 NOT NULL,
  "status" "listing_status" DEFAULT 'pending' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "listings_lifetime_total_nonnegative" CHECK ("lifetime_total_paise" >= 0),
  CONSTRAINT "listings_lifetime_total_safe_integer" CHECK ("lifetime_total_paise" <= 9007199254740991),
  CONSTRAINT "listings_click_count_nonnegative" CHECK ("click_count" >= 0),
  CONSTRAINT "listings_click_count_safe_integer" CHECK ("click_count" <= 9007199254740991),
  CONSTRAINT "listings_category_allowed" CHECK ("category" IN ('AI & Agents', 'Developer Tools', 'SaaS', 'Marketing & Growth', 'Design & Creative', 'Productivity', 'Commerce', 'Education', 'Finance', 'Other'))
);
--> statement-breakpoint
CREATE TABLE "payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "listing_id" uuid NOT NULL,
  "checkout_idempotency_key" varchar(128) NOT NULL,
  "request_fingerprint" varchar(64) NOT NULL,
  "razorpay_order_id" varchar(128),
  "razorpay_payment_id" varchar(128),
  "expected_charge_paise" bigint NOT NULL,
  "requested_target_total_paise" bigint NOT NULL,
  "currency" varchar(3) DEFAULT 'INR' NOT NULL,
  "status" "payment_status" DEFAULT 'order_created' NOT NULL,
  "captured_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "payments_expected_charge_positive" CHECK ("expected_charge_paise" > 0),
  CONSTRAINT "payments_expected_charge_safe_integer" CHECK ("expected_charge_paise" <= 9007199254740991),
  CONSTRAINT "payments_target_total_nonnegative" CHECK ("requested_target_total_paise" >= 0),
  CONSTRAINT "payments_target_total_safe_integer" CHECK ("requested_target_total_paise" <= 9007199254740991),
  CONSTRAINT "payments_currency_inr" CHECK ("currency" = 'INR')
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "razorpay_event_id" varchar(128),
  "event_type" varchar(128) NOT NULL,
  "status" "webhook_status" DEFAULT 'received' NOT NULL,
  "razorpay_order_id" varchar(128),
  "razorpay_payment_id" varchar(128),
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  "processed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
--> statement-breakpoint
CREATE UNIQUE INDEX "listings_listing_key_unique" ON "listings" USING btree ("listing_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "listings_slug_unique" ON "listings" USING btree ("slug");
--> statement-breakpoint
CREATE INDEX "listings_board_order_idx" ON "listings" USING btree ("status", "lifetime_total_paise", "first_captured_at", "id");
--> statement-breakpoint
CREATE INDEX "listings_category_board_idx" ON "listings" USING btree ("category", "status", "lifetime_total_paise");
--> statement-breakpoint
CREATE UNIQUE INDEX "payments_checkout_idempotency_key_unique" ON "payments" USING btree ("checkout_idempotency_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "payments_razorpay_order_id_unique" ON "payments" USING btree ("razorpay_order_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "payments_razorpay_payment_id_unique" ON "payments" USING btree ("razorpay_payment_id");
--> statement-breakpoint
CREATE INDEX "payments_listing_captured_at_idx" ON "payments" USING btree ("listing_id", "status", "captured_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_events_razorpay_event_id_unique" ON "webhook_events" USING btree ("razorpay_event_id");
--> statement-breakpoint
CREATE INDEX "webhook_events_received_at_idx" ON "webhook_events" USING btree ("received_at");
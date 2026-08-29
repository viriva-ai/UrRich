ALTER TABLE "listings" ADD COLUMN "hostname" varchar(253);
--> statement-breakpoint
UPDATE "listings"
SET "hostname" = lower(
  split_part(
    split_part(split_part("canonical_url", '://', 2), '/', 1),
    ':',
    1
  )
);
--> statement-breakpoint
ALTER TABLE "listings" ALTER COLUMN "hostname" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "image_url" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "favicon_url" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_image_url_https"
CHECK ("image_url" IS NULL OR "image_url" LIKE 'https://%');
--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_favicon_url_https"
CHECK ("favicon_url" IS NULL OR "favicon_url" LIKE 'https://%');
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const listingKindEnum = pgEnum("listing_kind", ["url", "x"]);
export const listingStatusEnum = pgEnum("listing_status", [
  "pending",
  "live",
  "hidden",
]);

export const listings = pgTable(
  "listings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listingKey: varchar("listing_key", { length: 512 }).notNull(),
    slug: varchar("slug", { length: 120 }).notNull(),
    kind: listingKindEnum("kind").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    hostname: varchar("hostname", { length: 253 }).notNull(),
    title: varchar("title", { length: 80 }).notNull(),
    tagline: varchar("tagline", { length: 160 }),
    category: varchar("category", { length: 64 }).notNull(),
    imageUrl: text("image_url"),
    faviconUrl: text("favicon_url"),
    lifetimeTotalPaise: bigint("lifetime_total_paise", { mode: "number" })
      .default(0)
      .notNull(),
    firstCapturedAt: timestamp("first_captured_at", {
      withTimezone: true,
      mode: "date",
    }),
    clickCount: bigint("click_count", { mode: "number" })
      .default(0)
      .notNull(),
    status: listingStatusEnum("status").default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("listings_listing_key_unique").on(table.listingKey),
    uniqueIndex("listings_slug_unique").on(table.slug),
    index("listings_board_order_idx").on(
      table.status,
      table.lifetimeTotalPaise,
      table.firstCapturedAt,
      table.id,
    ),
    index("listings_category_board_idx").on(
      table.category,
      table.status,
      table.lifetimeTotalPaise,
    ),
    check(
      "listings_lifetime_total_nonnegative",
      sql`${table.lifetimeTotalPaise} >= 0`,
    ),
    check(
      "listings_lifetime_total_safe_integer",
      sql`${table.lifetimeTotalPaise} <= 9007199254740991`,
    ),
    check("listings_click_count_nonnegative", sql`${table.clickCount} >= 0`),
    check(
      "listings_click_count_safe_integer",
      sql`${table.clickCount} <= 9007199254740991`,
    ),
    check(
      "listings_category_allowed",
      sql`${table.category} in ('AI & Agents', 'Developer Tools', 'SaaS', 'Marketing & Growth', 'Design & Creative', 'Productivity', 'Commerce', 'Education', 'Finance', 'Other')`,
    ),
    check(
      "listings_image_url_https",
      sql`${table.imageUrl} is null or ${table.imageUrl} like 'https://%'`,
    ),
    check(
      "listings_favicon_url_https",
      sql`${table.faviconUrl} is null or ${table.faviconUrl} like 'https://%'`,
    ),
  ],
);

export type Listing = typeof listings.$inferSelect;
export type NewListing = typeof listings.$inferInsert;
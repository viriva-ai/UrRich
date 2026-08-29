import { and, asc, desc, eq, gte, sql } from "drizzle-orm";

import {
  CATEGORY_DEFINITIONS,
  type CategoryName,
} from "../../config/categories.js";
import type { Database } from "../../db/connection.js";
import { listings, payments } from "../../db/schema/index.js";

export type Pagination = {
  limit: number;
  offset: number;
};

const allTimeRank = sql<number>`row_number() over (
  order by ${listings.lifetimeTotalPaise} desc,
    ${listings.firstCapturedAt} asc nulls last,
    ${listings.id} asc
)::integer`;

function publicListingSelection() {
  return {
    id: listings.id,
    slug: listings.slug,
    kind: listings.kind,
    canonicalUrl: listings.canonicalUrl,
    hostname: listings.hostname,
    title: listings.title,
    tagline: listings.tagline,
    category: listings.category,
    imageUrl: listings.imageUrl,
    faviconUrl: listings.faviconUrl,
    lifetimeTotalPaise: listings.lifetimeTotalPaise,
    firstCapturedAt: listings.firstCapturedAt,
    clickCount: listings.clickCount,
    rank: allTimeRank.as("rank"),
  };
}

export async function getAllTimeBoard(
  database: Database,
  pagination: Pagination,
  category?: CategoryName,
) {
  return database
    .select(publicListingSelection())
    .from(listings)
    .where(
      and(
        eq(listings.status, "live"),
        category ? eq(listings.category, category) : undefined,
      ),
    )
    .orderBy(
      desc(listings.lifetimeTotalPaise),
      sql`${listings.firstCapturedAt} asc nulls last`,
      asc(listings.id),
    )
    .limit(pagination.limit)
    .offset(pagination.offset);
}

export async function getTodayBoard(
  database: Database,
  pagination: Pagination,
) {
  const rollingTotals = database
    .select({
      listingId: payments.listingId,
      todayTotalPaise:
        sql<number>`sum(${payments.expectedChargePaise})::bigint`
          .mapWith(Number)
          .as("today_total_paise"),
    })
    .from(payments)
    .where(
      and(
        eq(payments.status, "captured"),
        gte(payments.capturedAt, sql`now() - interval '24 hours'`),
      ),
    )
    .groupBy(payments.listingId)
    .as("rolling_totals");

  const todayRank = sql<number>`row_number() over (
    order by ${rollingTotals.todayTotalPaise} desc,
      ${listings.firstCapturedAt} asc nulls last,
      ${listings.id} asc
  )::integer`;

  return database
    .select({
      id: listings.id,
      slug: listings.slug,
      kind: listings.kind,
      canonicalUrl: listings.canonicalUrl,
      hostname: listings.hostname,
      title: listings.title,
      tagline: listings.tagline,
      category: listings.category,
      imageUrl: listings.imageUrl,
      faviconUrl: listings.faviconUrl,
      lifetimeTotalPaise: listings.lifetimeTotalPaise,
      todayTotalPaise: rollingTotals.todayTotalPaise,
      firstCapturedAt: listings.firstCapturedAt,
      clickCount: listings.clickCount,
      rank: todayRank,
    })
    .from(listings)
    .innerJoin(rollingTotals, eq(rollingTotals.listingId, listings.id))
    .where(eq(listings.status, "live"))
    .orderBy(
      desc(rollingTotals.todayTotalPaise),
      sql`${listings.firstCapturedAt} asc nulls last`,
      asc(listings.id),
    )
    .limit(pagination.limit)
    .offset(pagination.offset);
}

export async function getCategoryCounts(database: Database) {
  const rows = await database
    .select({
      category: listings.category,
      count: sql<number>`count(*)::integer`.mapWith(Number),
    })
    .from(listings)
    .where(eq(listings.status, "live"))
    .groupBy(listings.category);

  const counts = new Map(rows.map((row) => [row.category, row.count]));
  return CATEGORY_DEFINITIONS.map((category) => ({
    ...category,
    liveListingCount: counts.get(category.name) ?? 0,
  }));
}

export async function getListingBySlug(database: Database, slug: string) {
  const rankedListings = database
    .select(publicListingSelection())
    .from(listings)
    .where(eq(listings.status, "live"))
    .as("ranked_listings");

  const [listing] = await database
    .select()
    .from(rankedListings)
    .where(eq(rankedListings.slug, slug))
    .limit(1);

  return listing;
}
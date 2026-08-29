import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../../db/connection.js";
import { listings } from "../../db/schema/index.js";
import { AppError } from "../../utils/errors.js";

export async function recordClickAndGetDestination(
  database: Database,
  slug: string,
): Promise<string> {
  const [listing] = await database
    .update(listings)
    .set({
      clickCount: sql`${listings.clickCount} + 1`,
      updatedAt: new Date(),
    })
    .where(and(eq(listings.slug, slug), eq(listings.status, "live")))
    .returning({ canonicalUrl: listings.canonicalUrl });
  if (!listing) {
    throw new AppError(404, "NOT_FOUND", "Listing not found.");
  }

  const destination = new URL(listing.canonicalUrl);
  if (
    destination.protocol !== "https:" ||
    destination.username ||
    destination.password
  ) {
    throw new AppError(
      500,
      "INTERNAL_ERROR",
      "The stored listing destination is invalid.",
    );
  }
  return destination.toString();
}
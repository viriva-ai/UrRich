import { eq, sql } from "drizzle-orm";

import type { Database } from "../../db/connection.js";
import { listings } from "../../db/schema/index.js";
import type { MetadataFetchDependencies } from "../listings/metadata-fetcher.js";
import { validateMetadataAssetUrls } from "../listings/metadata-preview.js";
import { AppError } from "../../utils/errors.js";
import type { AdminMetadataInput } from "./schemas.js";

export async function hideListing(
  database: Database,
  id: string,
) {
  return updateStatus(database, id, "hidden");
}

export async function restoreListing(
  database: Database,
  id: string,
) {
  const [listing] = await database
    .update(listings)
    .set({
      status: sql`case when ${listings.firstCapturedAt} is null then 'pending'::listing_status else 'live'::listing_status end`,
      updatedAt: new Date(),
    })
    .where(eq(listings.id, id))
    .returning(publicAdminListingSelection());
  if (!listing) {
    throw new AppError(404, "NOT_FOUND", "Listing not found.");
  }
  return { listing };
}

export async function updateListingMetadata(
  database: Database,
  id: string,
  input: AdminMetadataInput,
  blockedHosts: readonly string[],
  metadataFetchDependencies?: MetadataFetchDependencies,
) {
  const validatedAssets = await validateMetadataAssetUrls(
    {
      ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
      ...(input.faviconUrl !== undefined
        ? { faviconUrl: input.faviconUrl }
        : {}),
    },
    blockedHosts,
    metadataFetchDependencies,
  );
  const [listing] = await database
    .update(listings)
    .set({
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.tagline !== undefined ? { tagline: input.tagline || null } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.imageUrl !== undefined
        ? { imageUrl: validatedAssets.imageUrl }
        : {}),
      ...(input.faviconUrl !== undefined
        ? { faviconUrl: validatedAssets.faviconUrl }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(listings.id, id))
    .returning(publicAdminListingSelection());
  if (!listing) {
    throw new AppError(404, "NOT_FOUND", "Listing not found.");
  }
  return { listing };
}

async function updateStatus(
  database: Database,
  id: string,
  status: "pending" | "live" | "hidden",
) {
  const [listing] = await database
    .update(listings)
    .set({ status, updatedAt: new Date() })
    .where(eq(listings.id, id))
    .returning(publicAdminListingSelection());
  if (!listing) {
    throw new AppError(404, "NOT_FOUND", "Listing not found.");
  }
  return { listing };
}

function publicAdminListingSelection() {
  return {
    id: listings.id,
    slug: listings.slug,
    hostname: listings.hostname,
    title: listings.title,
    tagline: listings.tagline,
    category: listings.category,
    imageUrl: listings.imageUrl,
    faviconUrl: listings.faviconUrl,
    status: listings.status,
    lifetimeTotalPaise: listings.lifetimeTotalPaise,
  };
}
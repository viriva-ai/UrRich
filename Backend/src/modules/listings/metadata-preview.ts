import { eq } from "drizzle-orm";

import type { CategoryName } from "../../config/categories.js";
import type { Database } from "../../db/connection.js";
import { listings } from "../../db/schema/index.js";
import { AppError } from "../../utils/errors.js";
import {
  fetchWebsiteHtml,
  type MetadataFetchDependencies,
  productionMetadataFetchDependencies,
  resolvePublicAddresses,
} from "./metadata-fetcher.js";
import { extractWebsiteMetadata } from "./metadata-parser.js";
import {
  ListingIdentityError,
  normalizeListingIdentity,
  type NormalizedListingIdentity,
} from "./normalization.js";

export type ListingMetadataPreview = {
  canonicalUrl: string;
  hostname: string;
  title: string;
  description: string;
  category: CategoryName | null;
  imageUrl: string | null;
  faviconUrl: string | null;
  isExistingListing: boolean;
  slug?: string;
};

const PAGE_FETCH_TIMEOUT_MS = 4_000;
const ASSET_VALIDATION_TIMEOUT_MS = 1_000;
const MAXIMUM_ASSET_CANDIDATES = 8;

export type MetadataAssetUrls = {
  imageUrl?: string | null;
  faviconUrl?: string | null;
};

export async function getListingMetadataPreview(
  database: Database,
  destination: string,
  blockedHosts: readonly string[],
  dependencies: MetadataFetchDependencies | undefined =
    productionMetadataFetchDependencies,
): Promise<ListingMetadataPreview> {
  const fetchDependencies =
    dependencies ?? productionMetadataFetchDependencies;
  const initialIdentity = normalizeIdentity(destination, blockedHosts);
  const existingListing = await findListing(database, initialIdentity.listingKey);
  if (existingListing) {
    return savedPreview(existingListing);
  }

  if (initialIdentity.kind === "x") {
    return {
      canonicalUrl: initialIdentity.canonicalUrl,
      hostname: "x.com",
      title: initialIdentity.displayTarget,
      description: "",
      category: null,
      imageUrl: null,
      faviconUrl: null,
      isExistingListing: false,
    };
  }

  const fetched = await fetchWebsiteHtml(
    initialIdentity.canonicalUrl,
    blockedHosts,
    fetchDependencies,
    PAGE_FETCH_TIMEOUT_MS,
  );
  const finalIdentity = normalizeIdentity(fetched.finalUrl, blockedHosts);
  const existingFinalListing = await findListing(
    database,
    finalIdentity.listingKey,
  );
  if (existingFinalListing) {
    return savedPreview(existingFinalListing);
  }

  const parsed = extractWebsiteMetadata(fetched.html, finalIdentity.canonicalUrl);
  const assets = await selectValidatedAssets(
    parsed.imageUrls,
    parsed.faviconUrls,
    blockedHosts,
    fetchDependencies,
  );
  return {
    canonicalUrl: finalIdentity.canonicalUrl,
    hostname: new URL(finalIdentity.canonicalUrl).hostname,
    title: parsed.title,
    description: parsed.description,
    category: null,
    imageUrl: assets.imageUrl,
    faviconUrl: assets.faviconUrl,
    isExistingListing: false,
  };
}

export async function validateMetadataAssetUrls(
  input: MetadataAssetUrls,
  blockedHosts: readonly string[],
  dependencies: MetadataFetchDependencies | undefined =
    productionMetadataFetchDependencies,
): Promise<{ imageUrl: string | null; faviconUrl: string | null }> {
  const fetchDependencies =
    dependencies ?? productionMetadataFetchDependencies;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    ASSET_VALIDATION_TIMEOUT_MS,
  );
  timeout.unref();

  try {
    const validate = async (candidate: string | null | undefined) => {
      if (!candidate) {
        return null;
      }
      const url = normalizeAssetUrl(candidate, blockedHosts);
      await resolvePublicAddresses(
        url.hostname,
        fetchDependencies,
        controller.signal,
      );
      return url.toString();
    };
    return {
      imageUrl: await validate(input.imageUrl),
      faviconUrl: await validate(input.faviconUrl),
    };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      422,
      "METADATA_UNAVAILABLE",
      "The listing image metadata could not be validated.",
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function findListing(database: Database, listingKey: string) {
  const [listing] = await database
    .select()
    .from(listings)
    .where(eq(listings.listingKey, listingKey))
    .limit(1);
  return listing;
}

function savedPreview(
  listing: typeof listings.$inferSelect,
): ListingMetadataPreview {
  if (listing.status === "hidden") {
    throw new AppError(
      409,
      "LISTING_UNAVAILABLE",
      "This listing is not currently available.",
    );
  }
  return {
    canonicalUrl: listing.canonicalUrl,
    hostname: listing.hostname,
    title: listing.title,
    description: listing.tagline ?? "",
    category: listing.category as CategoryName,
    imageUrl: listing.imageUrl,
    faviconUrl: listing.faviconUrl,
    isExistingListing: true,
    slug: listing.slug,
  };
}

async function selectValidatedAssets(
  imageCandidates: string[],
  faviconCandidates: string[],
  blockedHosts: readonly string[],
  dependencies: MetadataFetchDependencies,
): Promise<{ imageUrl: string | null; faviconUrl: string | null }> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    ASSET_VALIDATION_TIMEOUT_MS,
  );
  timeout.unref();
  const validatedHosts = new Map<string, Promise<boolean>>();

  try {
    const validateCandidate = async (candidate: string) => {
      const url = normalizeAssetUrl(candidate, blockedHosts);
      let validation = validatedHosts.get(url.hostname);
      if (!validation) {
        validation = resolvePublicAddresses(
          url.hostname,
          dependencies,
          controller.signal,
        ).then(
          () => true,
          () => false,
        );
        validatedHosts.set(url.hostname, validation);
      }
      return (await validation) ? url.toString() : null;
    };

    const imageUrl = await firstValidatedCandidate(
      imageCandidates,
      validateCandidate,
      controller.signal,
    );
    const faviconUrl = await firstValidatedCandidate(
      faviconCandidates,
      validateCandidate,
      controller.signal,
    );
    return { imageUrl, faviconUrl };
  } finally {
    clearTimeout(timeout);
  }
}

async function firstValidatedCandidate(
  candidates: string[],
  validate: (candidate: string) => Promise<string | null>,
  signal: AbortSignal,
): Promise<string | null> {
  for (const candidate of candidates.slice(0, MAXIMUM_ASSET_CANDIDATES)) {
    if (signal.aborted) {
      break;
    }
    try {
      const validUrl = await validate(candidate);
      if (validUrl) {
        return validUrl;
      }
    } catch {
      continue;
    }
  }
  return null;
}

function normalizeAssetUrl(
  rawUrl: string,
  blockedHosts: readonly string[],
): URL {
  if (rawUrl.length > 2_048) {
    throw new AppError(400, "INVALID_LISTING", "The asset URL is too long.");
  }
  const url = new URL(rawUrl);
  normalizeIdentity(url.toString(), blockedHosts);
  url.hash = "";
  return url;
}

function normalizeIdentity(
  destination: string,
  blockedHosts: readonly string[],
): NormalizedListingIdentity {
  try {
    return normalizeListingIdentity(destination, blockedHosts);
  } catch (error) {
    if (error instanceof ListingIdentityError) {
      throw new AppError(
        error.code === "BLOCKED_DESTINATION" ? 422 : 400,
        error.code,
        error.message,
      );
    }
    throw error;
  }
}
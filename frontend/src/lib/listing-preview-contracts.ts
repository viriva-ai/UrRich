import { isRecord } from "./checkout-contracts";

export type ListingPreview = {
  canonicalUrl: string;
  hostname: string;
  title: string;
  description: string;
  category: string | null;
  imageUrl: string | null;
  faviconUrl: string | null;
  isExistingListing: boolean;
  slug?: string;
};

export function parseListingPreview(value: unknown): ListingPreview {
  if (!isRecord(value) || !isRecord(value.preview)) {
    throw new Error("The website preview response was invalid.");
  }
  const preview = value.preview;
  if (
    !isCredentialFreeHttpsUrl(preview.canonicalUrl) ||
    typeof preview.hostname !== "string" ||
    preview.hostname.length < 1 ||
    preview.hostname.length > 253 ||
    typeof preview.title !== "string" ||
    preview.title.length < 1 ||
    preview.title.length > 80 ||
    typeof preview.description !== "string" ||
    preview.description.length > 160 ||
    !(typeof preview.category === "string" || preview.category === null) ||
    !isNullableHttpsUrl(preview.imageUrl) ||
    !isNullableHttpsUrl(preview.faviconUrl) ||
    typeof preview.isExistingListing !== "boolean" ||
    !(preview.slug === undefined || typeof preview.slug === "string")
  ) {
    throw new Error("The website preview response was invalid.");
  }
  return preview as unknown as ListingPreview;
}

function isNullableHttpsUrl(value: unknown): value is string | null {
  return value === null || isCredentialFreeHttpsUrl(value);
}

function isCredentialFreeHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2_048) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      Boolean(url.hostname)
    );
  } catch {
    return false;
  }
}
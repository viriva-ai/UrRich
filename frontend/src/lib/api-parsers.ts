import type {
  BoardItem,
  CategorySummary,
  ProductListing,
  TodayBoardItem,
} from "./board-types";

export type ApiBoardItem = Omit<BoardItem, "displayTarget"> & {
  canonicalUrl: string;
};

export function parseBoard(value: unknown): BoardItem[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Board API returned an invalid response.");
  }
  return value.items.map(parseBoardItem).map(toBoardItem);
}

export function parseTodayBoard(value: unknown): TodayBoardItem[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Today API returned an invalid response.");
  }

  return value.items.map((item) => {
    const parsedItem = parseBoardItem(item);
    if (!isRecord(item) || !isNonNegativeSafeInteger(item.todayTotalPaise)) {
      throw new Error("Today API returned an invalid listing.");
    }
    return {
      ...toBoardItem(parsedItem),
      todayTotalPaise: item.todayTotalPaise,
    };
  });
}

export function parseCategories(value: unknown): CategorySummary[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Categories API returned an invalid response.");
  }

  return value.items.map((category) => {
    if (
      !isRecord(category) ||
      typeof category.name !== "string" ||
      typeof category.slug !== "string" ||
      !isNonNegativeSafeInteger(category.liveListingCount)
    ) {
      throw new Error("Categories API returned an invalid category.");
    }
    return {
      name: category.name,
      slug: category.slug,
      liveListingCount: category.liveListingCount,
    };
  });
}

export function parseCategoryBoard(value: unknown): {
  category: { name: string; slug: string };
  items: BoardItem[];
} {
  if (
    !isRecord(value) ||
    !isRecord(value.category) ||
    typeof value.category.name !== "string" ||
    typeof value.category.slug !== "string" ||
    !Array.isArray(value.items)
  ) {
    throw new Error("Category API returned an invalid response.");
  }
  return {
    category: {
      name: value.category.name,
      slug: value.category.slug,
    },
    items: value.items.map(parseBoardItem).map(toBoardItem),
  };
}

export function parseProduct(value: unknown): ProductListing {
  if (!isRecord(value) || !isRecord(value.listing)) {
    throw new Error("Listing API returned an invalid response.");
  }
  const listing = parseBoardItem(value.listing);
  return {
    ...toBoardItem(listing),
    canonicalUrl: listing.canonicalUrl,
  };
}

function parseBoardItem(value: unknown): ApiBoardItem {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.slug !== "string" ||
    (value.kind !== "url" && value.kind !== "x") ||
    !isCredentialFreeHttpsUrl(value.canonicalUrl) ||
    typeof value.title !== "string" ||
    !(typeof value.tagline === "string" || value.tagline === null) ||
    !isNullableHttpsUrl(value.imageUrl) ||
    !isNullableHttpsUrl(value.faviconUrl) ||
    typeof value.category !== "string" ||
    !isNonNegativeSafeInteger(value.lifetimeTotalPaise) ||
    !isNonNegativeSafeInteger(value.clickCount) ||
    !isPositiveSafeInteger(value.rank)
  ) {
    throw new Error("Board API returned an invalid listing.");
  }

  return {
    id: value.id,
    slug: value.slug,
    kind: value.kind,
    canonicalUrl: value.canonicalUrl,
    title: value.title,
    tagline: value.tagline,
    imageUrl: value.imageUrl,
    faviconUrl: value.faviconUrl,
    category: value.category,
    lifetimeTotalPaise: value.lifetimeTotalPaise,
    clickCount: value.clickCount,
    rank: value.rank,
  };
}

function toBoardItem({ canonicalUrl, ...item }: ApiBoardItem): BoardItem {
  const destination = new URL(canonicalUrl);
  return {
    ...item,
    displayTarget:
      item.kind === "x" ? `@${destination.pathname.slice(1)}` : destination.host,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0
  );
}

function isPositiveSafeInteger(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= 1
  );
}

function isNullableHttpsUrl(value: unknown): value is string | null {
  if (value === null) {
    return true;
  }
  return isCredentialFreeHttpsUrl(value);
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
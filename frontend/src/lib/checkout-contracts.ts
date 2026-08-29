export type Quote = {
  listing: {
    title: string;
    tagline: string | null;
    canonicalUrl: string;
    category: string;
    currentTotalPaise: number;
    isNewListing: boolean;
  };
  requestedTargetTotalPaise: number;
  chargePaise: number;
  currency: "INR";
  quoteIsReservation: false;
};

export type Checkout = {
  orderId: string;
  amountPaise: number;
  currency: "INR";
  publicKeyId: string;
  listing: {
    slug: string;
    title: string;
    currentTotalPaise: number;
    requestedTargetTotalPaise: number;
  };
};

export function parseQuote(value: unknown): Quote {
  if (
    !isRecord(value) ||
    !isRecord(value.listing) ||
    value.currency !== "INR" ||
    value.quoteIsReservation !== false ||
    !isPaise(value.chargePaise) ||
    !isPaise(value.requestedTargetTotalPaise) ||
    typeof value.listing.title !== "string" ||
    !(typeof value.listing.tagline === "string" || value.listing.tagline === null) ||
    typeof value.listing.canonicalUrl !== "string" ||
    typeof value.listing.category !== "string" ||
    !isPaise(value.listing.currentTotalPaise) ||
    typeof value.listing.isNewListing !== "boolean"
  ) {
    throw new Error("The quote response was invalid.");
  }
  return value as unknown as Quote;
}

export function parseCheckout(value: unknown): Checkout {
  if (
    !isRecord(value) ||
    typeof value.orderId !== "string" ||
    !isPaise(value.amountPaise) ||
    value.currency !== "INR" ||
    typeof value.publicKeyId !== "string" ||
    !isRecord(value.listing) ||
    typeof value.listing.slug !== "string" ||
    typeof value.listing.title !== "string" ||
    !isPaise(value.listing.currentTotalPaise) ||
    !isPaise(value.listing.requestedTargetTotalPaise)
  ) {
    throw new Error("The checkout response was invalid.");
  }
  return value as unknown as Checkout;
}

export function readErrorMessage(value: unknown): string {
  return isRecord(value) &&
    isRecord(value.error) &&
    typeof value.error.message === "string"
    ? value.error.message
    : "The request could not be completed.";
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isPaise(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0
  );
}
import { createHash } from "node:crypto";

import { and, desc, eq, isNull } from "drizzle-orm";

import type { CategoryName } from "../../config/categories.js";
import type { Database } from "../../db/connection.js";
import { listings, payments } from "../../db/schema/index.js";
import { AppError } from "../../utils/errors.js";
import {
  calculateCheckoutCharge,
  calculateTakeNumberOneTarget,
  MoneyRuleError,
} from "../listings/money.js";
import {
  ListingIdentityError,
  normalizeListingIdentity,
  type NormalizedListingIdentity,
} from "../listings/normalization.js";
import type { RazorpayGateway } from "./razorpay.js";
import { RazorpayGatewayError } from "./razorpay.js";
import type { MetadataFetchDependencies } from "../listings/metadata-fetcher.js";
import { validateMetadataAssetUrls } from "../listings/metadata-preview.js";
import type {
  CheckoutCreateRequest,
  CheckoutQuoteRequest,
} from "./schemas.js";

export type PaymentGatewayRuntime = {
  gateway: RazorpayGateway;
  publicKeyId: string;
};

type EffectiveListing = {
  id?: string;
  listingKey: string;
  slug?: string;
  kind: "url" | "x";
  canonicalUrl: string;
  title: string;
  tagline: string | null;
  category: CategoryName;
  imageUrl: string | null;
  faviconUrl: string | null;
  currentTotalPaise: number;
  isNewListing: boolean;
};

export type CheckoutQuote = {
  listing: {
    slug?: string;
    title: string;
    tagline: string | null;
    canonicalUrl: string;
    category: CategoryName;
    imageUrl: string | null;
    faviconUrl: string | null;
    currentTotalPaise: number;
    isNewListing: boolean;
  };
  requestedTargetTotalPaise: number;
  chargePaise: number;
  currency: "INR";
  quoteIsReservation: false;
};

export async function getCheckoutQuote(
  database: Database,
  request: CheckoutQuoteRequest,
  blockedHosts: readonly string[],
): Promise<CheckoutQuote> {
  const identity = normalizeIdentity(request.destination, blockedHosts);
  const [storedListing] = await database
    .select()
    .from(listings)
    .where(eq(listings.listingKey, identity.listingKey))
    .limit(1);
  const effectiveListing = resolveEffectiveListing(
    identity,
    request,
    storedListing,
  );
  const leaderTotalPaise = await readLeaderTotal(database);
  return buildQuote(effectiveListing, request, leaderTotalPaise);
}

export async function createCheckout(
  database: Database,
  request: CheckoutCreateRequest,
  blockedHosts: readonly string[],
  runtime: PaymentGatewayRuntime,
  metadataFetchDependencies?: MetadataFetchDependencies,
) {
  const identity = normalizeIdentity(request.destination, blockedHosts);
  const [listingBeforeValidation] = await database
    .select({ id: listings.id })
    .from(listings)
    .where(eq(listings.listingKey, identity.listingKey))
    .limit(1);
  const validatedAssets = listingBeforeValidation
    ? { imageUrl: null, faviconUrl: null }
    : await validateMetadataAssetUrls(
        {
          ...(request.imageUrl !== undefined
            ? { imageUrl: request.imageUrl }
            : {}),
          ...(request.faviconUrl !== undefined
            ? { faviconUrl: request.faviconUrl }
            : {}),
        },
        blockedHosts,
        metadataFetchDependencies,
      );
  const validatedRequest = {
    ...request,
    imageUrl: validatedAssets.imageUrl,
    faviconUrl: validatedAssets.faviconUrl,
  };

  const prepared = await database.transaction(async (transaction) => {
    let [storedListing] = await transaction
      .select()
      .from(listings)
      .where(eq(listings.listingKey, identity.listingKey))
      .limit(1);

    if (!storedListing) {
      const metadata = resolveNewListingMetadata(validatedRequest, identity);
      const [insertedListing] = await transaction
        .insert(listings)
        .values({
          listingKey: identity.listingKey,
          slug: createListingSlug(metadata.title, identity.listingKey),
          kind: identity.kind,
          canonicalUrl: identity.canonicalUrl,
          hostname: new URL(identity.canonicalUrl).hostname,
          title: metadata.title,
          tagline: metadata.tagline,
          category: metadata.category,
          imageUrl: metadata.imageUrl,
          faviconUrl: metadata.faviconUrl,
        })
        .onConflictDoNothing({ target: listings.listingKey })
        .returning();

      storedListing = insertedListing;
      if (!storedListing) {
        [storedListing] = await transaction
          .select()
          .from(listings)
          .where(eq(listings.listingKey, identity.listingKey))
          .limit(1);
      }
    }

    if (!storedListing) {
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "The listing could not be prepared.",
      );
    }

    const effectiveListing = resolveEffectiveListing(
      identity,
      validatedRequest,
      storedListing,
    );
    const requestFingerprint = createRequestFingerprint(
      effectiveListing,
      validatedRequest,
    );
    const [paymentForIdempotencyKey] = await transaction
      .select()
      .from(payments)
      .where(eq(payments.checkoutIdempotencyKey, request.idempotencyKey))
      .limit(1);
    if (paymentForIdempotencyKey) {
      if (paymentForIdempotencyKey.requestFingerprint !== requestFingerprint) {
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "This idempotency key was already used for a different checkout.",
        );
      }

      return {
        payment: paymentForIdempotencyKey,
        listing: storedListing,
        quote: buildStoredQuote(effectiveListing, paymentForIdempotencyKey),
        createdIntent: false,
      };
    }

    const [{ lifetimeTotalPaise: leaderTotalPaise } = { lifetimeTotalPaise: 0 }] =
      await transaction
        .select({ lifetimeTotalPaise: listings.lifetimeTotalPaise })
        .from(listings)
        .where(eq(listings.status, "live"))
        .orderBy(desc(listings.lifetimeTotalPaise))
        .limit(1);
    const quote = buildQuote(
      effectiveListing,
      validatedRequest,
      leaderTotalPaise,
    );

    const [insertedPayment] = await transaction
      .insert(payments)
      .values({
        listingId: storedListing.id,
        checkoutIdempotencyKey: request.idempotencyKey,
        requestFingerprint,
        expectedChargePaise: quote.chargePaise,
        requestedTargetTotalPaise: quote.requestedTargetTotalPaise,
      })
      .onConflictDoNothing({ target: payments.checkoutIdempotencyKey })
      .returning();

    if (insertedPayment) {
      return {
        payment: insertedPayment,
        listing: storedListing,
        quote,
        createdIntent: true,
      };
    }

    const [existingPayment] = await transaction
      .select()
      .from(payments)
      .where(eq(payments.checkoutIdempotencyKey, request.idempotencyKey))
      .limit(1);
    if (!existingPayment) {
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "The checkout intent could not be loaded.",
      );
    }
    if (existingPayment.requestFingerprint !== requestFingerprint) {
      throw new AppError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This idempotency key was already used for a different checkout.",
      );
    }

    return {
      payment: existingPayment,
      listing: storedListing,
      quote: buildStoredQuote(effectiveListing, existingPayment),
      createdIntent: false,
    };
  });

  if (!prepared.createdIntent) {
    if (prepared.payment.razorpayOrderId) {
      return createCheckoutResponse(
        prepared.payment.razorpayOrderId,
        prepared.listing.slug,
        prepared.quote,
        runtime.publicKeyId,
      );
    }

    const recoveredOrder = await recoverProviderOrder(
      runtime,
      prepared.payment.id,
    );
    if (recoveredOrder) {
      const storedOrderId = await validateAndStoreProviderOrder(
        database,
        prepared.payment,
        recoveredOrder,
      );
      return createCheckoutResponse(
        storedOrderId,
        prepared.listing.slug,
        prepared.quote,
        runtime.publicKeyId,
      );
    }

    throw new AppError(
      409,
      "CHECKOUT_IN_PROGRESS",
      prepared.payment.status === "failed"
        ? "The earlier checkout attempt failed. Start a new attempt with a new idempotency key."
        : "Checkout creation is already in progress. Retry shortly.",
    );
  }

  let providerOrder;
  try {
    providerOrder = await runtime.gateway.createOrder({
      amountPaise: prepared.payment.expectedChargePaise,
      receipt: createReceipt(prepared.payment.id),
      localPaymentId: prepared.payment.id,
    });
  } catch (error) {
    if (error instanceof RazorpayGatewayError && error.retryable) {
      const recoveredOrder = await recoverProviderOrder(
        runtime,
        prepared.payment.id,
      );
      if (recoveredOrder) {
        const storedOrderId = await validateAndStoreProviderOrder(
          database,
          prepared.payment,
          recoveredOrder,
        );
        return createCheckoutResponse(
          storedOrderId,
          prepared.listing.slug,
          prepared.quote,
          runtime.publicKeyId,
        );
      }
      await markIntentFailed(database, prepared.payment.id);
      throw new AppError(
        503,
        "PAYMENT_GATEWAY_UNAVAILABLE",
        "Razorpay is temporarily unavailable. Start a new checkout attempt later.",
      );
    }
    await markIntentFailed(database, prepared.payment.id);
    throw new AppError(
      502,
      "PAYMENT_VERIFICATION_FAILED",
      "Razorpay could not create a valid order.",
    );
  }

  const storedOrderId = await validateAndStoreProviderOrder(
    database,
    prepared.payment,
    providerOrder,
  );

  return createCheckoutResponse(
    storedOrderId,
    prepared.listing.slug,
    prepared.quote,
    runtime.publicKeyId,
  );
}

async function recoverProviderOrder(
  runtime: PaymentGatewayRuntime,
  localPaymentId: string,
) {
  try {
    return await runtime.gateway.findOrderByReceipt(
      createReceipt(localPaymentId),
    );
  } catch (error) {
    if (error instanceof RazorpayGatewayError && error.retryable) {
      throw new AppError(
        503,
        "PAYMENT_GATEWAY_UNAVAILABLE",
        "Razorpay order reconciliation is temporarily unavailable.",
      );
    }
    throw new AppError(
      502,
      "PAYMENT_VERIFICATION_FAILED",
      "Razorpay order reconciliation returned invalid data.",
    );
  }
}

async function validateAndStoreProviderOrder(
  database: Database,
  localPayment: typeof payments.$inferSelect,
  providerOrder: Awaited<ReturnType<RazorpayGateway["createOrder"]>>,
): Promise<string> {
  if (
    providerOrder.amountPaise !== localPayment.expectedChargePaise ||
    providerOrder.currency !== "INR" ||
    providerOrder.status !== "created"
  ) {
    await markIntentFailed(database, localPayment.id);
    throw new AppError(
      502,
      "PAYMENT_VERIFICATION_FAILED",
      "Razorpay returned an order that did not match the checkout.",
    );
  }

  const [storedPayment] = await database
    .update(payments)
    .set({
      razorpayOrderId: providerOrder.id,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(payments.id, localPayment.id),
        isNull(payments.razorpayOrderId),
      ),
    )
    .returning({ razorpayOrderId: payments.razorpayOrderId });
  if (storedPayment?.razorpayOrderId) {
    return storedPayment.razorpayOrderId;
  }

  const [existingPayment] = await database
    .select({ razorpayOrderId: payments.razorpayOrderId })
    .from(payments)
    .where(eq(payments.id, localPayment.id))
    .limit(1);
  if (existingPayment?.razorpayOrderId === providerOrder.id) {
    return providerOrder.id;
  }

  throw new AppError(
    500,
    "INTERNAL_ERROR",
    "The Razorpay order could not be stored.",
  );
}

function normalizeIdentity(
  destination: string,
  blockedHosts: readonly string[],
): NormalizedListingIdentity {
  try {
    const identity = normalizeListingIdentity(destination, blockedHosts);
    if (identity.listingKey.length > 512) {
      throw new AppError(
        400,
        "INVALID_LISTING",
        "The normalized destination is too long.",
      );
    }
    return identity;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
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

function resolveEffectiveListing(
  identity: NormalizedListingIdentity,
  request: CheckoutQuoteRequest,
  storedListing?: typeof listings.$inferSelect,
): EffectiveListing {
  if (storedListing?.status === "hidden") {
    throw new AppError(
      409,
      "LISTING_UNAVAILABLE",
      "This listing is not currently available for checkout.",
    );
  }

  if (storedListing) {
    return {
      id: storedListing.id,
      listingKey: storedListing.listingKey,
      slug: storedListing.slug,
      kind: storedListing.kind,
      canonicalUrl: storedListing.canonicalUrl,
      title: storedListing.title,
      tagline: storedListing.tagline,
      category: storedListing.category as CategoryName,
      imageUrl: storedListing.imageUrl,
      faviconUrl: storedListing.faviconUrl,
      currentTotalPaise: storedListing.lifetimeTotalPaise,
      isNewListing: storedListing.status === "pending",
    };
  }

  const metadata = resolveNewListingMetadata(request, identity);
  return {
    listingKey: identity.listingKey,
    kind: identity.kind,
    canonicalUrl: identity.canonicalUrl,
    title: metadata.title,
    tagline: metadata.tagline,
    category: metadata.category,
    imageUrl: metadata.imageUrl,
    faviconUrl: metadata.faviconUrl,
    currentTotalPaise: 0,
    isNewListing: true,
  };
}

function resolveNewListingMetadata(
  request: CheckoutQuoteRequest,
  identity: NormalizedListingIdentity,
) {
  if (!request.category) {
    throw new AppError(
      400,
      "INVALID_REQUEST",
      "Choose a category for the new listing.",
    );
  }
  return {
    title: request.title || deriveListingTitle(identity),
    tagline: request.tagline?.trim() || null,
    category: request.category,
    imageUrl: request.imageUrl || null,
    faviconUrl: request.faviconUrl || null,
  };
}

function deriveListingTitle(identity: NormalizedListingIdentity): string {
  if (identity.kind === "x") {
    return identity.displayTarget;
  }

  const hostname = new URL(identity.canonicalUrl).hostname.replace(/^www\./, "");
  const firstLabel = hostname.split(".")[0] || hostname;
  const title = firstLabel
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  return (title || hostname).slice(0, 80);
}

async function readLeaderTotal(database: Database): Promise<number> {
  const [leader] = await database
    .select({ lifetimeTotalPaise: listings.lifetimeTotalPaise })
    .from(listings)
    .where(eq(listings.status, "live"))
    .orderBy(desc(listings.lifetimeTotalPaise))
    .limit(1);
  return leader?.lifetimeTotalPaise ?? 0;
}

function buildQuote(
  listing: EffectiveListing,
  request: CheckoutQuoteRequest,
  leaderTotalPaise: number,
): CheckoutQuote {
  const requestedTargetTotalPaise =
    request.target.mode === "take_number_one"
      ? calculateTakeNumberOneTarget(leaderTotalPaise)
      : request.target.totalPaise;

  let chargePaise: number;
  try {
    chargePaise = calculateCheckoutCharge({
      currentTotalPaise: listing.currentTotalPaise,
      requestedTargetTotalPaise,
      isNewListing: listing.isNewListing,
    });
  } catch (error) {
    if (error instanceof MoneyRuleError) {
      throw new AppError(
        400,
        error.code === "TARGET_TOO_LOW" ? "TARGET_TOO_LOW" : "INVALID_REQUEST",
        error.message,
      );
    }
    throw error;
  }

  return {
    listing: {
      ...(listing.slug ? { slug: listing.slug } : {}),
      title: listing.title,
      tagline: listing.tagline,
      canonicalUrl: listing.canonicalUrl,
      category: listing.category,
      imageUrl: listing.imageUrl,
      faviconUrl: listing.faviconUrl,
      currentTotalPaise: listing.currentTotalPaise,
      isNewListing: listing.isNewListing,
    },
    requestedTargetTotalPaise,
    chargePaise,
    currency: "INR",
    quoteIsReservation: false,
  };
}

function createRequestFingerprint(
  listing: EffectiveListing,
  request: CheckoutCreateRequest,
): string {
  const requestMetadata = !listing.id
    ? {
        title: request.title ?? listing.title,
        tagline: request.tagline?.trim() || listing.tagline,
        category: request.category ?? listing.category,
        imageUrl: request.imageUrl ?? listing.imageUrl,
        faviconUrl: request.faviconUrl ?? listing.faviconUrl,
      }
    : {
        title: listing.title,
        tagline: listing.tagline,
        category: listing.category,
        imageUrl: listing.imageUrl,
        faviconUrl: listing.faviconUrl,
      };

  return createHash("sha256")
    .update(
      JSON.stringify({
        listingKey: listing.listingKey,
        ...requestMetadata,
        target: request.target,
      }),
    )
    .digest("hex");
}

function buildStoredQuote(
  listing: EffectiveListing,
  payment: typeof payments.$inferSelect,
): CheckoutQuote {
  const quotedCurrentTotalPaise =
    payment.requestedTargetTotalPaise - payment.expectedChargePaise;
  return {
    listing: {
      ...(listing.slug ? { slug: listing.slug } : {}),
      title: listing.title,
      tagline: listing.tagline,
      canonicalUrl: listing.canonicalUrl,
      category: listing.category,
      imageUrl: listing.imageUrl,
      faviconUrl: listing.faviconUrl,
      currentTotalPaise: quotedCurrentTotalPaise,
      isNewListing: quotedCurrentTotalPaise === 0,
    },
    requestedTargetTotalPaise: payment.requestedTargetTotalPaise,
    chargePaise: payment.expectedChargePaise,
    currency: "INR",
    quoteIsReservation: false,
  };
}

function createListingSlug(title: string, listingKey: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96) || "listing";
  const suffix = createHash("sha256").update(listingKey).digest("hex").slice(0, 12);
  return `${base}-${suffix}`;
}

function createReceipt(paymentId: string): string {
  return `ptr_${paymentId.replaceAll("-", "").slice(0, 32)}`;
}

async function markIntentFailed(
  database: Database,
  paymentId: string,
): Promise<void> {
  await database
    .update(payments)
    .set({ status: "failed", updatedAt: new Date() })
    .where(and(eq(payments.id, paymentId), isNull(payments.razorpayOrderId)));
}

function createCheckoutResponse(
  orderId: string,
  listingSlug: string,
  quote: CheckoutQuote,
  publicKeyId: string,
) {
  return {
    orderId,
    amountPaise: quote.chargePaise,
    currency: "INR" as const,
    publicKeyId,
    listing: {
      slug: listingSlug,
      title: quote.listing.title,
      currentTotalPaise: quote.listing.currentTotalPaise,
      requestedTargetTotalPaise: quote.requestedTargetTotalPaise,
    },
    quoteIsReservation: false as const,
  };
}
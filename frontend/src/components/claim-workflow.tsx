"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";

import {
  isRecord,
  parseCheckout,
  parseQuote,
  readErrorMessage,
  type Quote,
} from "@/lib/checkout-contracts";
import type { CategorySummary } from "@/lib/board-types";
import {
  parseListingPreview,
  type ListingPreview,
} from "@/lib/listing-preview-contracts";
import {
  createAttemptFingerprint,
  pollPaymentStatus,
} from "@/lib/payment-flow";
import {
  loadRazorpayCheckout,
  openRazorpayCheckout,
} from "@/lib/razorpay-client";

type ClaimWorkflowProps = {
  appName: string;
  categories: CategorySummary[];
  isMock: boolean;
  initialDestination?: string;
};

type FlowState =
  | "editing"
  | "previewing"
  | "reviewing"
  | "quoting"
  | "quoted"
  | "creating"
  | "opening"
  | "verifying"
  | "captured"
  | "failed"
  | "delayed";

type TargetMode = "take_number_one" | "total";

type CheckoutRequest = {
  destination: string;
  title: string;
  tagline: string | null;
  category: string;
  imageUrl: string | null;
  faviconUrl: string | null;
  target:
    | { mode: "take_number_one" }
    | { mode: "total"; totalPaise: number };
};

const ATTEMPT_STORAGE_KEY = "urrich.checkout-attempt";

export function ClaimWorkflow({
  appName,
  categories,
  isMock,
  initialDestination = "",
}: ClaimWorkflowProps) {
  const router = useRouter();
  const destinationInputRef = useRef<HTMLInputElement>(null);
  const [destination, setDestination] = useState(initialDestination);
  const [preview, setPreview] = useState<ListingPreview>();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [targetMode, setTargetMode] =
    useState<TargetMode>("take_number_one");
  const [targetRupees, setTargetRupees] = useState("500");
  const [artworkIndex, setArtworkIndex] = useState(0);
  const [quote, setQuote] = useState<Quote>();
  const [flowState, setFlowState] = useState<FlowState>("editing");
  const [message, setMessage] = useState("");
  const [activeOrderId, setActiveOrderId] = useState<string>();
  const request = buildCheckoutRequest({
    preview,
    title,
    description,
    category,
    targetMode,
    targetRupees,
  });
  const artworkCandidates = preview
    ? [preview.imageUrl, preview.faviconUrl].filter(
        (value): value is string => Boolean(value),
      )
    : [];
  const artworkUrl = artworkCandidates[artworkIndex];
  const isBusy = [
    "previewing",
    "quoting",
    "creating",
    "opening",
    "verifying",
  ].includes(flowState);

  async function requestPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submittedDestination = destination.trim();
    if (!submittedDestination) {
      setMessage("Enter a complete HTTPS URL or an X handle.");
      return;
    }

    setPreview(undefined);
    setQuote(undefined);
    setFlowState("previewing");
    setMessage("Fetching website details...");
    try {
      const response = await fetch("/api/listings/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ destination: submittedDestination }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(readErrorMessage(payload));
      }

      const nextPreview = parseListingPreview(payload);
      setPreview(nextPreview);
      setDestination(nextPreview.canonicalUrl);
      setTitle(nextPreview.title);
      setDescription(nextPreview.description);
      setCategory(nextPreview.category ?? "");
      setArtworkIndex(0);
      setFlowState("reviewing");
      setMessage("");
      destinationInputRef.current?.blur();
    } catch (error) {
      setFlowState("failed");
      setMessage(
        error instanceof Error
          ? error.message
          : "Website details could not be fetched.",
      );
    }
  }

  async function requestQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request) {
      setMessage(
        targetMode === "total"
          ? "Enter a valid target total in rupees."
          : "Complete the title and category.",
      );
      return;
    }

    setFlowState("quoting");
    setMessage("");
    try {
      const response = await fetch("/api/checkout/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(readErrorMessage(payload));
      }
      setQuote(parseQuote(payload));
      setFlowState("quoted");
    } catch (error) {
      setFlowState("failed");
      setMessage(error instanceof Error ? error.message : "Quote failed.");
    }
  }

  async function beginCheckout() {
    if (!request || !quote || isMock) {
      return;
    }

    setFlowState("creating");
    setMessage("");
    try {
      const idempotencyKey = getOrCreateIdempotencyKey(request);
      const response = await fetch("/api/checkout/create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...request, idempotencyKey }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        clearTerminalAttempt(readErrorCode(payload));
        throw new Error(readErrorMessage(payload));
      }

      const checkout = parseCheckout(payload);
      setActiveOrderId(checkout.orderId);
      setFlowState("opening");
      await loadRazorpayCheckout();
      openRazorpayCheckout(checkout, appName, {
        onSubmitted: () => void verifyOrder(checkout.orderId),
        onDismissed: () => {
          setFlowState("quoted");
          setMessage("Checkout closed. Your quote is still available.");
        },
        onFailed: () => {
          clearAttempt();
          setFlowState("failed");
          setMessage("Razorpay reported a failed payment attempt.");
        },
      });
    } catch (error) {
      setFlowState("failed");
      setMessage(error instanceof Error ? error.message : "Checkout failed.");
    }
  }

  async function verifyOrder(orderId: string) {
    setFlowState("verifying");
    setMessage("Payment submitted. Verifying with Razorpay...");
    try {
      const result = await pollPaymentStatus({
        fetchStatus: () => fetchPaymentStatus(orderId),
        wait: () => new Promise((resolve) => setTimeout(resolve, 2_000)),
      });
      if (result.status === "captured") {
        clearAttempt();
        setFlowState("captured");
        setMessage("Payment verified. The board has been refreshed.");
        router.refresh();
        return;
      }
      if (result.status === "failed") {
        clearAttempt();
      }
      setFlowState(result.status);
      setMessage(
        result.status === "failed"
          ? "The payment did not complete. Start a new attempt."
          : "Verification is delayed. It is safe to check again.",
      );
    } catch {
      setFlowState("delayed");
      setMessage("Status is temporarily unavailable. Check again shortly.");
    }
  }

  function resetQuote(): void {
    setQuote(undefined);
    setFlowState(preview ? "reviewing" : "editing");
    setMessage("");
  }

  return (
    <section className="claim-workflow" aria-label="Claim or raise a listing">
      <form className="simple-claim-form" onSubmit={requestPreview}>
        <label className="sr-only" htmlFor="claim-destination">
          Product URL or X handle
        </label>
        <span className="simple-claim-icon" aria-hidden="true">↗</span>
        <input
          disabled={isBusy}
          id="claim-destination"
          maxLength={2_048}
          onChange={(event) => {
            setDestination(event.target.value);
            setPreview(undefined);
            setQuote(undefined);
            setFlowState("editing");
            setMessage("");
          }}
          placeholder="Paste your HTTPS product URL or @handle"
          ref={destinationInputRef}
          required
          value={destination}
        />
        <button disabled={isBusy} type="submit">
          {flowState === "previewing" ? "Fetching..." : "Fetch details"}
        </button>
      </form>

      {preview ? (
        <form
          className="metadata-review"
          onSubmit={requestQuote}
          aria-label="Review listing details"
        >
          <div className="metadata-artwork" aria-hidden="true">
            {artworkUrl ? (
              <img
                alt=""
                decoding="async"
                onError={() => setArtworkIndex((index) => index + 1)}
                referrerPolicy="no-referrer"
                src={artworkUrl}
              />
            ) : (
              <span>{title.charAt(0).toUpperCase() || "?"}</span>
            )}
          </div>

          <div className="metadata-fields">
            <div className="metadata-heading">
              <div>
                <p>{preview.isExistingListing ? "Existing listing" : "Website preview"}</p>
                <span>{preview.hostname}</span>
              </div>
              {preview.faviconUrl ? (
                <img
                  alt=""
                  className="metadata-favicon"
                  decoding="async"
                  onError={(event) => {
                    event.currentTarget.hidden = true;
                  }}
                  referrerPolicy="no-referrer"
                  src={preview.faviconUrl}
                />
              ) : null}
            </div>

            <label className="review-field">
              <span>Listing title</span>
              <input
                disabled={isBusy || preview.isExistingListing}
                maxLength={80}
                onChange={(event) => {
                  setTitle(event.target.value);
                  resetQuote();
                }}
                required
                value={title}
              />
            </label>

            <label className="review-field">
              <span>Short description</span>
              <textarea
                disabled={isBusy || preview.isExistingListing}
                maxLength={160}
                onChange={(event) => {
                  setDescription(event.target.value);
                  resetQuote();
                }}
                rows={2}
                value={description}
              />
            </label>

            <label className="review-field">
              <span>Category</span>
              <select
                disabled={isBusy || preview.isExistingListing}
                onChange={(event) => {
                  setCategory(event.target.value);
                  resetQuote();
                }}
                required
                value={category}
              >
                <option value="">Choose a category</option>
                {categories.map((item) => (
                  <option key={item.slug} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <fieldset className="target-control">
            <legend>Target total</legend>
            <div className="target-segments">
              <button
                aria-pressed={targetMode === "take_number_one"}
                disabled={isBusy}
                onClick={() => {
                  setTargetMode("take_number_one");
                  resetQuote();
                }}
                type="button"
              >
                Take #1
              </button>
              <button
                aria-pressed={targetMode === "total"}
                disabled={isBusy}
                onClick={() => {
                  setTargetMode("total");
                  resetQuote();
                }}
                type="button"
              >
                Set total
              </button>
            </div>
            {targetMode === "total" ? (
              <label className="target-amount">
                <span>₹</span>
                <input
                  aria-label="Target lifetime total in rupees"
                  disabled={isBusy}
                  inputMode="decimal"
                  onChange={(event) => {
                    setTargetRupees(event.target.value);
                    resetQuote();
                  }}
                  placeholder="500"
                  value={targetRupees}
                />
              </label>
            ) : null}
          </fieldset>

          <button className="quote-button" disabled={isBusy} type="submit">
            {flowState === "quoting" ? "Calculating..." : "Calculate charge"}
          </button>

          {quote ? (
            <div className="quote-breakdown" aria-live="polite">
              <div>
                <span>Exact charge</span>
                <strong>{formatPaise(quote.chargePaise)}</strong>
              </div>
              <p>
                Verified total moves from {formatPaise(quote.listing.currentTotalPaise)} to {formatPaise(quote.requestedTargetTotalPaise)}. This quote is not a rank reservation.
              </p>
              <button
                disabled={isMock || isBusy}
                onClick={beginCheckout}
                type="button"
              >
                {isMock
                  ? "Checkout disabled in local preview"
                  : "Continue to Razorpay"}
              </button>
            </div>
          ) : null}
        </form>
      ) : null}

      {message ? (
        <p className={`payment-message payment-${flowState}`} role="status">
          {message}
        </p>
      ) : null}
      {flowState === "delayed" && activeOrderId ? (
        <button
          className="retry-status"
          onClick={() => verifyOrder(activeOrderId)}
          type="button"
        >
          Check status again
        </button>
      ) : null}
    </section>
  );
}

function buildCheckoutRequest(input: {
  preview: ListingPreview | undefined;
  title: string;
  description: string;
  category: string;
  targetMode: TargetMode;
  targetRupees: string;
}): CheckoutRequest | undefined {
  const title = input.title.trim();
  if (!input.preview || !title || !input.category) {
    return undefined;
  }

  const target =
    input.targetMode === "take_number_one"
      ? ({ mode: "take_number_one" } as const)
      : createTotalTarget(input.targetRupees);
  if (!target) {
    return undefined;
  }

  return {
    destination: input.preview.canonicalUrl,
    title,
    tagline: input.description.trim() || null,
    category: input.category,
    imageUrl: input.preview.imageUrl,
    faviconUrl: input.preview.faviconUrl,
    target,
  };
}

function createTotalTarget(
  rupees: string,
): { mode: "total"; totalPaise: number } | undefined {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(rupees.trim());
  if (!match) {
    return undefined;
  }
  const wholeRupees = Number(match[1]);
  const fractionalPaise = Number((match[2] ?? "").padEnd(2, "0"));
  const totalPaise = wholeRupees * 100 + fractionalPaise;
  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
    return undefined;
  }
  return { mode: "total", totalPaise };
}

function getOrCreateIdempotencyKey(request: unknown): string {
  const fingerprint = createAttemptFingerprint(request);
  const stored = sessionStorage.getItem(ATTEMPT_STORAGE_KEY);
  if (stored) {
    try {
      const attempt = JSON.parse(stored) as {
        fingerprint?: unknown;
        key?: unknown;
      };
      if (
        attempt.fingerprint === fingerprint &&
        typeof attempt.key === "string"
      ) {
        return attempt.key;
      }
    } catch {
      clearAttempt();
    }
  }
  const key = crypto.randomUUID();
  sessionStorage.setItem(
    ATTEMPT_STORAGE_KEY,
    JSON.stringify({ fingerprint, key }),
  );
  return key;
}

function clearTerminalAttempt(code: string | undefined) {
  if (
    code === "CHECKOUT_IN_PROGRESS" ||
    code === "PAYMENT_GATEWAY_UNAVAILABLE" ||
    code === "PAYMENT_VERIFICATION_FAILED"
  ) {
    clearAttempt();
  }
}

function clearAttempt(): void {
  sessionStorage.removeItem(ATTEMPT_STORAGE_KEY);
}

async function fetchPaymentStatus(orderId: string) {
  const response = await fetch(`/api/payments/${encodeURIComponent(orderId)}`, {
    cache: "no-store",
  });
  const payload: unknown = await response.json();
  if (!response.ok || !isRecord(payload)) {
    throw new Error("Status unavailable.");
  }
  if (payload.status === "captured" && typeof payload.listingSlug === "string") {
    return { status: "captured" as const, listingSlug: payload.listingSlug };
  }
  if (payload.status === "failed") {
    return { status: "failed" as const };
  }
  return { status: "order_created" as const };
}

function readErrorCode(value: unknown): string | undefined {
  return isRecord(value) &&
    isRecord(value.error) &&
    typeof value.error.code === "string"
    ? value.error.code
    : undefined;
}

function formatPaise(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value / 100);
}
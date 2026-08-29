export type PaymentPollResult =
  | { status: "captured"; listingSlug: string }
  | { status: "failed" }
  | { status: "delayed" };

type PaymentStatus = {
  status: "order_created" | "captured" | "failed";
  listingSlug?: string;
};

type PollOptions = {
  fetchStatus: () => Promise<PaymentStatus>;
  wait: () => Promise<void>;
  maxAttempts?: number;
};

export async function pollPaymentStatus({
  fetchStatus,
  wait,
  maxAttempts = 20,
}: PollOptions): Promise<PaymentPollResult> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const result = await fetchStatus();
    if (result.status === "captured" && result.listingSlug) {
      return { status: "captured", listingSlug: result.listingSlug };
    }
    if (result.status === "failed") {
      return { status: "failed" };
    }
    if (attempt < maxAttempts - 1) {
      await wait();
    }
  }
  return { status: "delayed" };
}

export function createAttemptFingerprint(value: unknown): string {
  return stableStringify(value);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
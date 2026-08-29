import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createAttemptFingerprint,
  pollPaymentStatus,
} from "../src/lib/payment-flow";

describe("createAttemptFingerprint", () => {
  it("is stable when equivalent object keys arrive in a different order", () => {
    assert.equal(
      createAttemptFingerprint({ destination: "https://example.com", target: { mode: "take_number_one" } }),
      createAttemptFingerprint({ target: { mode: "take_number_one" }, destination: "https://example.com" }),
    );
  });
});

describe("pollPaymentStatus", () => {
  it("does not report captured until the backend does", async () => {
    const statuses = [
      { status: "order_created" as const },
      { status: "order_created" as const },
      { status: "captured" as const, listingSlug: "verified-listing" },
    ];
    let waits = 0;
    const result = await pollPaymentStatus({
      fetchStatus: async () => statuses.shift()!,
      wait: async () => {
        waits += 1;
      },
      maxAttempts: 3,
    });
    assert.deepEqual(result, {
      status: "captured",
      listingSlug: "verified-listing",
    });
    assert.equal(waits, 2);
  });

  it("returns delayed after bounded pending responses", async () => {
    const result = await pollPaymentStatus({
      fetchStatus: async () => ({ status: "order_created" }),
      wait: async () => undefined,
      maxAttempts: 3,
    });
    assert.deepEqual(result, { status: "delayed" });
  });

  it("stops immediately when the backend reports failed", async () => {
    let waits = 0;
    const result = await pollPaymentStatus({
      fetchStatus: async () => ({ status: "failed" }),
      wait: async () => {
        waits += 1;
      },
    });
    assert.deepEqual(result, { status: "failed" });
    assert.equal(waits, 0);
  });
});
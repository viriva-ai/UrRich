import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createWebhookSignature,
  verifyWebhookSignature,
} from "../src/modules/payments/webhook-signature.js";

describe("verifyWebhookSignature", () => {
  const secret = "test-webhook-secret";
  const rawBody = Buffer.from('{"event":"payment.captured","value":1}');

  it("accepts the HMAC-SHA256 hex digest of the exact raw bytes", () => {
    const signature = createWebhookSignature(rawBody, secret);
    assert.equal(verifyWebhookSignature(rawBody, signature, secret), true);
  });

  it("rejects changed bytes, malformed hex, and wrong-length signatures", () => {
    const signature = createWebhookSignature(rawBody, secret);
    assert.equal(
      verifyWebhookSignature(
        Buffer.from('{"event":"payment.captured", "value":1}'),
        signature,
        secret,
      ),
      false,
    );
    assert.equal(verifyWebhookSignature(rawBody, "not-hex", secret), false);
    assert.equal(verifyWebhookSignature(rawBody, "ab".repeat(31), secret), false);
  });
});
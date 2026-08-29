import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";

import { buildApp } from "../src/app.js";
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../src/db/connection.js";
import {
  listings,
  payments,
  webhookEvents,
} from "../src/db/schema/index.js";
import {
  RazorpayGatewayError,
  type CreateRazorpayOrderInput,
  type RazorpayGateway,
  type RazorpayOrder,
  type RazorpayPayment,
} from "../src/modules/payments/razorpay.js";
import { createWebhookSignature } from "../src/modules/payments/webhook-signature.js";
import type { MetadataFetchDependencies } from "../src/modules/listings/metadata-fetcher.js";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://payrank:payrank_local@localhost:5432/payrank_test";
const WEBHOOK_SECRET = "integration-webhook-secret";
const metadataFetchDependencies: MetadataFetchDependencies = {
  async resolveHostname(hostname) {
    return hostname === "private-assets.example"
      ? [{ address: "10.0.0.8", family: 4 }]
      : [{ address: "8.8.8.8", family: 4 }];
  },
  async requestPage() {
    throw new Error("Payment tests must not fetch submitted pages.");
  },
};

class FakeRazorpayGateway implements RazorpayGateway {
  readonly orders: Array<CreateRazorpayOrderInput & { id: string }> = [];
  readonly verifiedPayments = new Map<string, RazorpayPayment>();
  fetchError: RazorpayGatewayError | undefined;
  createErrorAfterOrder: RazorpayGatewayError | undefined;
  orderOverride: Partial<RazorpayOrder> | undefined;

  reset(): void {
    this.orders.length = 0;
    this.verifiedPayments.clear();
    this.fetchError = undefined;
    this.createErrorAfterOrder = undefined;
    this.orderOverride = undefined;
  }

  async createOrder(input: CreateRazorpayOrderInput): Promise<RazorpayOrder> {
    const id = `order_T${this.orders.length + 1}`;
    this.orders.push({ ...input, id });
    if (this.createErrorAfterOrder) {
      throw this.createErrorAfterOrder;
    }
    return {
      id,
      amountPaise: input.amountPaise,
      currency: "INR",
      status: "created",
      ...this.orderOverride,
    };
  }

  async fetchPayment(paymentId: string): Promise<RazorpayPayment> {
    if (this.fetchError) {
      throw this.fetchError;
    }

    const payment = this.verifiedPayments.get(paymentId);
    if (!payment) {
      throw new RazorpayGatewayError("Payment not found.", false);
    }
    return payment;
  }

  async findOrderByReceipt(receipt: string): Promise<RazorpayOrder | undefined> {
    const order = this.orders.find((candidate) =>
      candidate.receipt === receipt,
    );
    return order
      ? {
          id: order.id,
          amountPaise: order.amountPaise,
          currency: "INR",
          status: "created",
        }
      : undefined;
  }

  capture(
    paymentId: string,
    orderId: string,
    amountPaise: number,
    override: Partial<RazorpayPayment> = {},
  ): void {
    this.verifiedPayments.set(paymentId, {
      id: paymentId,
      orderId,
      amountPaise,
      currency: "INR",
      status: "captured",
      captured: true,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      ...override,
    });
  }
}

const gateway = new FakeRazorpayGateway();
let connection: DatabaseConnection;
let app: Awaited<ReturnType<typeof buildApp>>;

before(async () => {
  connection = createDatabaseConnection(TEST_DATABASE_URL, 12);
  await migrate(connection.db, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });
  app = await buildApp({
    database: connection.db,
    logger: false,
    blockedHosts: ["blocked.example"],
    paymentRuntime: {
      gateway,
      publicKeyId: "rzp_test_public_key",
      webhookSecret: WEBHOOK_SECRET,
    },
    metadataFetchDependencies,
    rateLimitEnabled: false,
  });
  await app.ready();
});

beforeEach(async () => {
  gateway.reset();
  await connection.client`
    TRUNCATE TABLE webhook_events, payments, listings RESTART IDENTITY CASCADE
  `;
});

after(async () => {
  await app.close();
  await connection.client.end();
});

describe("checkout quote and creation", () => {
  it("derives a title while requiring the reviewed category", async () => {
    const quote = await app.inject({
      method: "POST",
      url: "/v1/checkout/quote",
      payload: {
        destination: "https://www.light-blue-tools.example/product?source=x",
        category: "Other",
        target: { mode: "take_number_one" },
      },
    });
    assert.equal(quote.statusCode, 200);
    assert.equal(quote.json().listing.title, "Light Blue Tools");
    assert.equal(quote.json().listing.tagline, null);
    assert.equal(quote.json().listing.category, "Other");

    const checkout = await app.inject({
      method: "POST",
      url: "/v1/checkout/create",
      payload: {
        destination: "https://www.light-blue-tools.example/product",
        category: "Other",
        target: { mode: "take_number_one" },
        idempotencyKey: randomUUID(),
      },
    });
    assert.equal(checkout.statusCode, 200);
    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.title, "Light Blue Tools");
    assert.equal(listing?.tagline, null);
    assert.equal(listing?.category, "Other");
  });

  it("quotes a new listing without creating database state", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/checkout/quote",
      payload: newListingRequest({ targetPaise: 50_000 }),
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().chargePaise, 50_000);
    assert.equal(response.json().currency, "INR");
    assert.equal(response.json().quoteIsReservation, false);
    assert.equal((await connection.db.select().from(listings)).length, 0);
    assert.equal((await connection.db.select().from(payments)).length, 0);
  });

  it("charges only the difference and ignores metadata for a live listing", async () => {
    const listingId = await insertLiveListing({
      destinationKey: "url:existing.example/",
      slug: "existing",
      canonicalUrl: "https://existing.example/",
      title: "Original title",
      totalPaise: 125_000,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/checkout/create",
      payload: {
        ...newListingRequest({
          destination: "https://existing.example/?campaign=changed",
          targetPaise: 200_000,
          title: "Anonymous replacement",
        }),
        imageUrl: "https://replacement.example/image.png",
        faviconUrl: "https://replacement.example/favicon.png",
        idempotencyKey: randomUUID(),
      },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().amountPaise, 75_000);
    const [storedListing] = await connection.db
      .select()
      .from(listings)
      .where(eq(listings.id, listingId));
    assert.equal(storedListing?.title, "Original title");
    assert.equal(storedListing?.imageUrl, null);
    assert.equal(storedListing?.faviconUrl, null);
    assert.equal(storedListing?.lifetimeTotalPaise, 125_000);
  });

  it("persists validated preview assets only when creating the listing", async () => {
    const response = await createNewCheckout({
      imageUrl: "https://cdn.example/product-card.png#ignored",
      faviconUrl: "https://cdn.example/favicon.png",
    });

    assert.equal(response.statusCode, 200);
    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.hostname, "new-product.example");
    assert.equal(listing?.imageUrl, "https://cdn.example/product-card.png");
    assert.equal(listing?.faviconUrl, "https://cdn.example/favicon.png");
  });

  it("rejects private preview asset hosts before creating state", async () => {
    const response = await createNewCheckout({
      imageUrl: "https://private-assets.example/card.png",
    });

    assert.equal(response.statusCode, 422);
    assert.equal(response.json().error.code, "BLOCKED_DESTINATION");
    assert.equal((await connection.db.select().from(listings)).length, 0);
    assert.equal((await connection.db.select().from(payments)).length, 0);
    assert.equal(gateway.orders.length, 0);
  });

  it("calculates take-number-one from the current verified leader", async () => {
    await insertLiveListing({ totalPaise: 800_000 });
    const response = await app.inject({
      method: "POST",
      url: "/v1/checkout/quote",
      payload: newListingRequest({ targetMode: "take_number_one" }),
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().requestedTargetTotalPaise, 850_000);
    assert.equal(response.json().chargePaise, 850_000);
  });

  it("creates one pending listing and one exact INR order", async () => {
    const response = await createNewCheckout();
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().amountPaise, 50_000);
    assert.equal(response.json().publicKeyId, "rzp_test_public_key");
    assert.equal(gateway.orders.length, 1);
    assert.equal(gateway.orders[0]?.amountPaise, 50_000);

    const [listing] = await connection.db.select().from(listings);
    const [payment] = await connection.db.select().from(payments);
    assert.equal(listing?.status, "pending");
    assert.equal(listing?.lifetimeTotalPaise, 0);
    assert.equal(payment?.status, "order_created");
    assert.equal(payment?.razorpayOrderId, response.json().orderId);
  });

  it("reuses one local intent and Razorpay order for an idempotent retry", async () => {
    const idempotencyKey = randomUUID();
    const first = await createNewCheckout({ idempotencyKey });
    const retry = await createNewCheckout({ idempotencyKey });

    assert.equal(first.statusCode, 200);
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.json().orderId, first.json().orderId);
    assert.equal(gateway.orders.length, 1);
    assert.equal((await connection.db.select().from(payments)).length, 1);
  });

  it("recovers one provider order after an uncertain create response", async () => {
    gateway.createErrorAfterOrder = new RazorpayGatewayError("timeout", true);
    const checkout = await createNewCheckout();

    assert.equal(checkout.statusCode, 200);
    assert.equal(checkout.json().orderId, "order_T1");
    assert.equal(gateway.orders.length, 1);
    const [payment] = await connection.db.select().from(payments);
    assert.equal(payment?.razorpayOrderId, "order_T1");
  });

  it("reuses the stored order and quote after the payment has fulfilled", async () => {
    const idempotencyKey = randomUUID();
    const checkout = await createNewCheckout({ idempotencyKey });
    gateway.capture("pay_retry_after_capture", checkout.json().orderId, 50_000);
    await sendWebhook({
      eventId: "event_retry_after_capture",
      orderId: checkout.json().orderId,
      paymentId: "pay_retry_after_capture",
    });

    const retry = await createNewCheckout({ idempotencyKey });
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.json().orderId, checkout.json().orderId);
    assert.equal(retry.json().amountPaise, 50_000);
    assert.equal(retry.json().listing.currentTotalPaise, 0);
    assert.equal(gateway.orders.length, 1);
  });

  it("rejects reuse of an idempotency key for different input", async () => {
    const idempotencyKey = randomUUID();
    await createNewCheckout({ idempotencyKey });
    const conflict = await createNewCheckout({
      idempotencyKey,
      targetPaise: 60_000,
    });

    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.json().error.code, "IDEMPOTENCY_CONFLICT");
    assert.equal(gateway.orders.length, 1);
  });

  it("uses saved pending metadata on an idempotent retry", async () => {
    const idempotencyKey = randomUUID();
    await createNewCheckout({ idempotencyKey, title: "Original pending title" });
    const retry = await createNewCheckout({
      idempotencyKey,
      title: "Changed pending title",
    });

    assert.equal(retry.statusCode, 200);
    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.title, "Original pending title");
    assert.equal(gateway.orders.length, 1);
  });

  it("resolves concurrent submissions of one canonical URL to one listing", async () => {
    const [first, second] = await Promise.all([
      createNewCheckout({
        idempotencyKey: randomUUID(),
        destination: "https://same.example/product?from=one",
      }),
      createNewCheckout({
        idempotencyKey: randomUUID(),
        destination: "https://SAME.example/product/#two",
      }),
    ]);

    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 200);
    assert.equal((await connection.db.select().from(listings)).length, 1);
    assert.equal((await connection.db.select().from(payments)).length, 2);
    assert.equal(gateway.orders.length, 2);
  });

  it("rejects blocked destinations before creating an intent", async () => {
    const response = await createNewCheckout({
      destination: "https://sub.blocked.example/path",
    });
    assert.equal(response.statusCode, 422);
    assert.equal(response.json().error.code, "BLOCKED_DESTINATION");
    assert.equal((await connection.db.select().from(listings)).length, 0);
    assert.equal(gateway.orders.length, 0);
  });

  it("does not expose a checkout path when local credentials are absent", async () => {
    const disabledApp = await buildApp({
      database: connection.db,
      logger: false,
    });
    await disabledApp.ready();
    try {
      const response = await disabledApp.inject({
        method: "POST",
        url: "/v1/checkout/create",
        payload: {
          ...newListingRequest(),
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(response.statusCode, 503);
      assert.equal(response.json().error.code, "PAYMENTS_NOT_CONFIGURED");
      assert.equal((await connection.db.select().from(payments)).length, 0);
    } finally {
      await disabledApp.close();
    }
  });

  it("rejects a mismatched provider order without publishing or adding money", async () => {
    gateway.orderOverride = { amountPaise: 50_001 };
    const response = await createNewCheckout();
    assert.equal(response.statusCode, 502);
    assert.equal(response.json().error.code, "PAYMENT_VERIFICATION_FAILED");

    const [listing] = await connection.db.select().from(listings);
    const [payment] = await connection.db.select().from(payments);
    assert.equal(listing?.status, "pending");
    assert.equal(listing?.lifetimeTotalPaise, 0);
    assert.equal(payment?.status, "failed");
  });
});

describe("verified webhook fulfillment", () => {
  it("publishes and increments once when the browser callback is absent", async () => {
    const checkout = await createNewCheckout();
    const { orderId, amountPaise } = checkout.json();
    gateway.capture("pay_A1", orderId, amountPaise);

    const webhook = await sendWebhook({
      eventId: "event_A1",
      orderId,
      paymentId: "pay_A1",
    });
    assert.equal(webhook.statusCode, 200);
    assert.equal(webhook.json().outcome, "captured");

    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.status, "live");
    assert.equal(listing?.lifetimeTotalPaise, 50_000);
  });

  it("replays the same webhook five times with one increment", async () => {
    const checkout = await createNewCheckout();
    gateway.capture("pay_R1", checkout.json().orderId, 50_000);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await sendWebhook({
        eventId: "event_replay",
        orderId: checkout.json().orderId,
        paymentId: "pay_R1",
      });
      assert.equal(response.statusCode, 200);
    }

    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.lifetimeTotalPaise, 50_000);
    assert.equal(
      (await connection.db.select().from(webhookEvents)).length,
      1,
    );
  });

  it("handles a different event id for the same payment idempotently", async () => {
    const checkout = await createNewCheckout();
    gateway.capture("pay_D1", checkout.json().orderId, 50_000);

    const first = await sendWebhook({
      eventId: "event_D1",
      orderId: checkout.json().orderId,
      paymentId: "pay_D1",
    });
    const duplicate = await sendWebhook({
      eventId: "event_D2",
      orderId: checkout.json().orderId,
      paymentId: "pay_D1",
    });
    assert.equal(first.json().outcome, "captured");
    assert.equal(duplicate.json().outcome, "duplicate");
    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.lifetimeTotalPaise, 50_000);
  });

  it("deduplicates by payment id when the event-id header is absent", async () => {
    const checkout = await createNewCheckout();
    gateway.capture("pay_no_event_id", checkout.json().orderId, 50_000);

    const first = await sendWebhook({
      orderId: checkout.json().orderId,
      paymentId: "pay_no_event_id",
    });
    const duplicate = await sendWebhook({
      orderId: checkout.json().orderId,
      paymentId: "pay_no_event_id",
    });
    assert.equal(first.json().outcome, "captured");
    assert.equal(duplicate.json().outcome, "duplicate");
    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.lifetimeTotalPaise, 50_000);
    assert.equal((await connection.db.select().from(webhookEvents)).length, 0);
  });

  it("rejects an invalid HMAC before recording or mutating", async () => {
    const checkout = await createNewCheckout();
    gateway.capture("pay_H1", checkout.json().orderId, 50_000);
    const response = await sendWebhook({
      eventId: "event_bad_hmac",
      orderId: checkout.json().orderId,
      paymentId: "pay_H1",
      signature: "00".repeat(32),
    });

    assert.equal(response.statusCode, 401);
    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.lifetimeTotalPaise, 0);
    assert.equal((await connection.db.select().from(webhookEvents)).length, 0);
  });

  for (const mismatch of [
    {
      name: "wrong amount",
      override: { amountPaise: 49_999 },
    },
    {
      name: "non-INR currency",
      override: { currency: "USD" },
    },
    {
      name: "wrong order id",
      override: { orderId: "order_WRONG" },
    },
    {
      name: "wrong payment id",
      override: { id: "pay_WRONG" },
    },
    {
      name: "not-captured status",
      override: { status: "authorized", captured: false },
    },
  ] satisfies Array<{ name: string; override: Partial<RazorpayPayment> }>) {
    it(`rejects ${mismatch.name} with zero mutation`, async () => {
      const checkout = await createNewCheckout();
      gateway.capture(
        "pay_M1",
        checkout.json().orderId,
        50_000,
        mismatch.override,
      );

      const response = await sendWebhook({
        eventId: `event_${mismatch.name.replaceAll(" ", "_")}`,
        orderId: checkout.json().orderId,
        paymentId: "pay_M1",
      });
      assert.equal(response.statusCode, 422);
      assert.equal(response.json().error.code, "PAYMENT_VERIFICATION_FAILED");
      const [listing] = await connection.db.select().from(listings);
      assert.equal(listing?.lifetimeTotalPaise, 0);
    });
  }

  it("returns retryable failure on Razorpay timeout and safely retries", async () => {
    const checkout = await createNewCheckout();
    gateway.fetchError = new RazorpayGatewayError("timeout", true);
    const first = await sendWebhook({
      eventId: "event_timeout",
      orderId: checkout.json().orderId,
      paymentId: "pay_T1",
    });
    assert.equal(first.statusCode, 503);

    gateway.fetchError = undefined;
    gateway.capture("pay_T1", checkout.json().orderId, 50_000);
    const retry = await sendWebhook({
      eventId: "event_timeout",
      orderId: checkout.json().orderId,
      paymentId: "pay_T1",
    });
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.json().outcome, "captured");
    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.lifetimeTotalPaise, 50_000);
  });

  it("polls order_created before capture and exposes the slug after capture", async () => {
    const checkout = await createNewCheckout();
    const orderId = checkout.json().orderId;
    const beforeCapture = await app.inject({
      method: "GET",
      url: `/v1/payments/${orderId}`,
    });
    assert.equal(beforeCapture.statusCode, 200);
    assert.equal(beforeCapture.json().status, "order_created");
    assert.equal(beforeCapture.json().listingSlug, undefined);

    gateway.capture("pay_P1", orderId, 50_000);
    await sendWebhook({
      eventId: "event_P1",
      orderId,
      paymentId: "pay_P1",
    });
    const afterCapture = await app.inject({
      method: "GET",
      url: `/v1/payments/${orderId}`,
    });
    assert.equal(afterCapture.json().status, "captured");
    assert.equal(afterCapture.json().listingSlug, checkout.json().listing.slug);
  });

  it("never regresses captured state after a failed event", async () => {
    const checkout = await createNewCheckout();
    gateway.capture("pay_C1", checkout.json().orderId, 50_000);
    await sendWebhook({
      eventId: "event_capture_first",
      orderId: checkout.json().orderId,
      paymentId: "pay_C1",
    });
    const failed = await sendWebhook({
      eventId: "event_failed_late",
      eventType: "payment.failed",
      orderId: checkout.json().orderId,
      paymentId: "pay_C1",
    });
    assert.equal(failed.statusCode, 200);

    const [payment] = await connection.db.select().from(payments);
    const [listing] = await connection.db.select().from(listings);
    assert.equal(payment?.status, "captured");
    assert.equal(listing?.lifetimeTotalPaise, 50_000);
  });

  it("allows a verified capture to advance an earlier failed state", async () => {
    const checkout = await createNewCheckout();
    await sendWebhook({
      eventId: "event_failed_first",
      eventType: "payment.failed",
      orderId: checkout.json().orderId,
      paymentId: "pay_later_capture",
    });
    gateway.capture("pay_later_capture", checkout.json().orderId, 50_000);
    const captured = await sendWebhook({
      eventId: "event_captured_later",
      orderId: checkout.json().orderId,
      paymentId: "pay_later_capture",
    });

    assert.equal(captured.statusCode, 200);
    assert.equal(captured.json().outcome, "captured");
    const [payment] = await connection.db.select().from(payments);
    const [listing] = await connection.db.select().from(listings);
    assert.equal(payment?.status, "captured");
    assert.equal(listing?.lifetimeTotalPaise, 50_000);
  });

  it("accounts for a late capture while keeping an admin-hidden listing hidden", async () => {
    const checkout = await createNewCheckout();
    const [listing] = await connection.db.select().from(listings);
    await connection.db
      .update(listings)
      .set({ status: "hidden" })
      .where(eq(listings.id, listing!.id));

    gateway.capture("pay_hidden", checkout.json().orderId, 50_000);
    await sendWebhook({
      eventId: "event_hidden",
      orderId: checkout.json().orderId,
      paymentId: "pay_hidden",
    });

    const [updatedListing] = await connection.db.select().from(listings);
    assert.equal(updatedListing?.status, "hidden");
    assert.equal(updatedListing?.lifetimeTotalPaise, 50_000);
  });
});

describe("payment concurrency", () => {
  it("serializes two different captures for one listing without a lost update", async () => {
    await insertLiveListing({
      destinationKey: "url:shared.example/",
      canonicalUrl: "https://shared.example/",
      slug: "shared",
      totalPaise: 100_000,
    });
    const [firstCheckout, secondCheckout] = await Promise.all([
      createNewCheckout({
        destination: "https://shared.example/",
        idempotencyKey: randomUUID(),
        targetPaise: 150_000,
      }),
      createNewCheckout({
        destination: "https://shared.example/",
        idempotencyKey: randomUUID(),
        targetPaise: 150_000,
      }),
    ]);
    assert.equal(firstCheckout.json().amountPaise, 50_000);
    assert.equal(secondCheckout.json().amountPaise, 50_000);
    gateway.capture("pay_concurrent_A", firstCheckout.json().orderId, 50_000);
    gateway.capture("pay_concurrent_B", secondCheckout.json().orderId, 50_000);

    const [firstWebhook, secondWebhook] = await Promise.all([
      sendWebhook({
        eventId: "event_concurrent_A",
        orderId: firstCheckout.json().orderId,
        paymentId: "pay_concurrent_A",
      }),
      sendWebhook({
        eventId: "event_concurrent_B",
        orderId: secondCheckout.json().orderId,
        paymentId: "pay_concurrent_B",
      }),
    ]);
    assert.equal(firstWebhook.statusCode, 200);
    assert.equal(secondWebhook.statusCode, 200);

    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.lifetimeTotalPaise, 200_000);
    assert.equal(
      (await connection.db.select().from(payments)).filter(
        (payment) => payment.status === "captured",
      ).length,
      2,
    );
  });

  it("adds both stale quoted charges exactly once", async () => {
    await insertLiveListing({
      destinationKey: "url:stale.example/",
      canonicalUrl: "https://stale.example/",
      slug: "stale",
      totalPaise: 100_000,
    });
    const first = await createNewCheckout({
      destination: "https://stale.example/",
      targetPaise: 150_000,
    });
    const second = await createNewCheckout({
      destination: "https://stale.example/",
      targetPaise: 150_000,
    });
    gateway.capture("pay_stale_A", first.json().orderId, 50_000);
    gateway.capture("pay_stale_B", second.json().orderId, 50_000);
    await sendWebhook({
      eventId: "event_stale_A",
      orderId: first.json().orderId,
      paymentId: "pay_stale_A",
    });
    await sendWebhook({
      eventId: "event_stale_B",
      orderId: second.json().orderId,
      paymentId: "pay_stale_B",
    });

    const [listing] = await connection.db.select().from(listings);
    assert.equal(listing?.lifetimeTotalPaise, 200_000);
  });

  it("counts two simultaneous number-one chases and returns deterministic ranks", async () => {
    await insertLiveListing({ totalPaise: 100_000 });
    const [first, second] = await Promise.all([
      createNewCheckout({
        destination: "https://chaser-a.example/",
        idempotencyKey: randomUUID(),
        targetMode: "take_number_one",
        title: "Chaser A",
      }),
      createNewCheckout({
        destination: "https://chaser-b.example/",
        idempotencyKey: randomUUID(),
        targetMode: "take_number_one",
        title: "Chaser B",
      }),
    ]);
    assert.equal(first.json().amountPaise, 150_000);
    assert.equal(second.json().amountPaise, 150_000);
    gateway.capture("pay_chaser_A", first.json().orderId, 150_000);
    gateway.capture("pay_chaser_B", second.json().orderId, 150_000);
    await Promise.all([
      sendWebhook({
        eventId: "event_chaser_A",
        orderId: first.json().orderId,
        paymentId: "pay_chaser_A",
      }),
      sendWebhook({
        eventId: "event_chaser_B",
        orderId: second.json().orderId,
        paymentId: "pay_chaser_B",
      }),
    ]);

    const firstBoard = await app.inject({ method: "GET", url: "/v1/board" });
    const secondBoard = await app.inject({ method: "GET", url: "/v1/board" });
    const firstOrder = firstBoard
      .json()
      .items.map((item: { slug: string }) => item.slug);
    const secondOrder = secondBoard
      .json()
      .items.map((item: { slug: string }) => item.slug);
    assert.deepEqual(secondOrder, firstOrder);
    assert.equal(firstBoard.json().items[0].lifetimeTotalPaise, 150_000);
    assert.equal(firstBoard.json().items[1].lifetimeTotalPaise, 150_000);
    assert.deepEqual(
      firstBoard.json().items.slice(0, 2).map((item: { rank: number }) => item.rank),
      [1, 2],
    );
  });
});

function newListingRequest(options: {
  destination?: string;
  targetPaise?: number;
  targetMode?: "total" | "take_number_one";
  title?: string;
  imageUrl?: string;
  faviconUrl?: string;
} = {}) {
  const targetMode = options.targetMode ?? "total";
  return {
    destination: options.destination ?? "https://new-product.example/path",
    title: options.title ?? "New Product",
    tagline: "A safe integration-test listing.",
    category: "Developer Tools",
    ...(options.imageUrl ? { imageUrl: options.imageUrl } : {}),
    ...(options.faviconUrl ? { faviconUrl: options.faviconUrl } : {}),
    target:
      targetMode === "take_number_one"
        ? { mode: "take_number_one" }
        : { mode: "total", totalPaise: options.targetPaise ?? 50_000 },
  };
}

async function createNewCheckout(options: {
  destination?: string;
  targetPaise?: number;
  targetMode?: "total" | "take_number_one";
  title?: string;
  imageUrl?: string;
  faviconUrl?: string;
  idempotencyKey?: string;
} = {}) {
  return app.inject({
    method: "POST",
    url: "/v1/checkout/create",
    payload: {
      ...newListingRequest(options),
      idempotencyKey: options.idempotencyKey ?? randomUUID(),
    },
  });
}

async function insertLiveListing(options: {
  destinationKey?: string;
  slug?: string;
  canonicalUrl?: string;
  title?: string;
  totalPaise?: number;
} = {}): Promise<string> {
  const id = randomUUID();
  await connection.db.insert(listings).values({
    id,
    listingKey: options.destinationKey ?? `url:leader-${id}.example/`,
    slug: options.slug ?? `leader-${id}`,
    kind: "url",
    canonicalUrl:
      options.canonicalUrl ?? `https://leader-${id}.example/`,
    hostname: new URL(
      options.canonicalUrl ?? `https://leader-${id}.example/`,
    ).hostname,
    title: options.title ?? "Current Leader",
    category: "Developer Tools",
    lifetimeTotalPaise: options.totalPaise ?? 100_000,
    firstCapturedAt: new Date("2025-01-01T00:00:00.000Z"),
    status: "live",
  });
  return id;
}

async function sendWebhook(options: {
  eventId?: string;
  eventType?: string;
  orderId: string;
  paymentId: string;
  signature?: string;
}) {
  const rawBody = JSON.stringify({
    event: options.eventType ?? "payment.captured",
    created_at: 1_767_225_600,
    payload: {
      payment: {
        entity: {
          id: options.paymentId,
          order_id: options.orderId,
        },
      },
    },
  });
  const signature =
    options.signature ?? createWebhookSignature(rawBody, WEBHOOK_SECRET);

  return app.inject({
    method: "POST",
    url: "/v1/webhooks/razorpay",
    headers: {
      "content-type": "application/json",
      "x-razorpay-signature": signature,
      ...(options.eventId
        ? { "x-razorpay-event-id": options.eventId }
        : {}),
    },
    payload: rawBody,
  });
}
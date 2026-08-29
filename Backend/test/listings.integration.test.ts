import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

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

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://payrank:payrank_local@localhost:5432/payrank_test";

const listingIds = {
  alpha: "00000000-0000-4000-8000-000000000001",
  beta: "00000000-0000-4000-8000-000000000002",
  gamma: "00000000-0000-4000-8000-000000000003",
  hidden: "00000000-0000-4000-8000-000000000004",
  pending: "00000000-0000-4000-8000-000000000005",
} as const;

let connection: DatabaseConnection;
let app: Awaited<ReturnType<typeof buildApp>>;

async function insertFixtures(): Promise<void> {
  await connection.db.insert(listings).values([
    {
      id: listingIds.alpha,
      listingKey: "url:alpha.example/",
      slug: "alpha",
      kind: "url",
      canonicalUrl: "https://alpha.example/",
      hostname: "alpha.example",
      title: "Alpha",
      tagline: "An earlier first capture wins a lifetime-total tie.",
      category: "AI & Agents",
      lifetimeTotalPaise: 200_000,
      firstCapturedAt: new Date("2025-01-01T00:00:00.000Z"),
      clickCount: 10,
      status: "live",
    },
    {
      id: listingIds.beta,
      listingKey: "url:beta.example/",
      slug: "beta",
      kind: "url",
      canonicalUrl: "https://beta.example/",
      hostname: "beta.example",
      title: "Beta",
      category: "Developer Tools",
      lifetimeTotalPaise: 200_000,
      firstCapturedAt: new Date("2025-01-02T00:00:00.000Z"),
      status: "live",
    },
    {
      id: listingIds.gamma,
      listingKey: "x:@gamma",
      slug: "gamma",
      kind: "x",
      canonicalUrl: "https://x.com/gamma",
      hostname: "x.com",
      title: "Gamma",
      category: "AI & Agents",
      lifetimeTotalPaise: 100_000,
      firstCapturedAt: new Date("2025-01-03T00:00:00.000Z"),
      status: "live",
    },
    {
      id: listingIds.hidden,
      listingKey: "url:hidden.example/",
      slug: "hidden",
      kind: "url",
      canonicalUrl: "https://hidden.example/",
      hostname: "hidden.example",
      title: "Hidden",
      category: "Other",
      lifetimeTotalPaise: 900_000,
      firstCapturedAt: new Date("2024-01-01T00:00:00.000Z"),
      status: "hidden",
    },
    {
      id: listingIds.pending,
      listingKey: "url:pending.example/",
      slug: "pending",
      kind: "url",
      canonicalUrl: "https://pending.example/",
      hostname: "pending.example",
      title: "Pending",
      category: "Other",
      status: "pending",
    },
  ]);

  const recentCapture = new Date(Date.now() - 60 * 60 * 1_000);
  const staleCapture = new Date(Date.now() - 25 * 60 * 60 * 1_000);

  await connection.db.insert(payments).values([
    {
      listingId: listingIds.gamma,
      checkoutIdempotencyKey: "fixture-gamma-recent",
      requestFingerprint: "a".repeat(64),
      razorpayOrderId: "order_fixture_gamma",
      razorpayPaymentId: "pay_fixture_gamma",
      expectedChargePaise: 50_000,
      requestedTargetTotalPaise: 100_000,
      status: "captured",
      capturedAt: recentCapture,
    },
    {
      listingId: listingIds.beta,
      checkoutIdempotencyKey: "fixture-beta-recent",
      requestFingerprint: "b".repeat(64),
      razorpayOrderId: "order_fixture_beta",
      razorpayPaymentId: "pay_fixture_beta",
      expectedChargePaise: 30_000,
      requestedTargetTotalPaise: 200_000,
      status: "captured",
      capturedAt: recentCapture,
    },
    {
      listingId: listingIds.alpha,
      checkoutIdempotencyKey: "fixture-alpha-stale",
      requestFingerprint: "c".repeat(64),
      razorpayOrderId: "order_fixture_alpha",
      razorpayPaymentId: "pay_fixture_alpha",
      expectedChargePaise: 90_000,
      requestedTargetTotalPaise: 200_000,
      status: "captured",
      capturedAt: staleCapture,
    },
  ]);
}

before(async () => {
  connection = createDatabaseConnection(TEST_DATABASE_URL, 2);
  await migrate(connection.db, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });
  await connection.client`
    TRUNCATE TABLE webhook_events, payments, listings RESTART IDENTITY CASCADE
  `;
  await insertFixtures();
  app = await buildApp({ database: connection.db, logger: false });
  await app.ready();
});

after(async () => {
  await app.close();
  await connection.client.end();
});

describe("board read APIs", () => {
  it("orders the all-time board deterministically and excludes non-live rows", async () => {
    const response = await app.inject({ method: "GET", url: "/v1/board" });
    assert.equal(response.statusCode, 200);

    const body = response.json();
    assert.deepEqual(
      body.items.map((item: { slug: string }) => item.slug),
      ["alpha", "beta", "gamma"],
    );
    assert.deepEqual(
      body.items.map((item: { rank: number }) => item.rank),
      [1, 2, 3],
    );
  });

  it("keeps the global rank when a page starts after rank one", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/v1/board?limit=1&offset=1",
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().items[0].slug, "beta");
    assert.equal(response.json().items[0].rank, 2);
  });

  it("derives the rolling 24-hour board only from recent captured rows", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/v1/board/today",
    });
    assert.equal(response.statusCode, 200);

    const body = response.json();
    assert.equal(body.window, "rolling_24_hours");
    assert.deepEqual(
      body.items.map((item: { slug: string }) => item.slug),
      ["gamma", "beta"],
    );
    assert.deepEqual(
      body.items.map((item: { todayTotalPaise: number }) =>
        Number(item.todayTotalPaise),
      ),
      [50_000, 30_000],
    );
  });

  it("returns all server-owned categories with live counts", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/v1/categories",
    });
    assert.equal(response.statusCode, 200);

    const aiCategory = response
      .json()
      .items.find((item: { slug: string }) => item.slug === "ai-agents");
    assert.equal(aiCategory.liveListingCount, 2);
    assert.equal(response.json().items.length, 10);
  });

  it("ranks within a category and rejects an unknown category", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/v1/category/ai-agents",
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(
      response.json().items.map((item: { rank: number }) => item.rank),
      [1, 2],
    );

    const missing = await app.inject({
      method: "GET",
      url: "/v1/category/not-real",
    });
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.json().error.code, "NOT_FOUND");
  });

  it("returns listing detail with its derived all-time rank", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/v1/listings/beta",
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().listing.rank, 2);

    const hidden = await app.inject({
      method: "GET",
      url: "/v1/listings/hidden",
    });
    assert.equal(hidden.statusCode, 404);
  });

  it("returns a safe error envelope for invalid pagination", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/v1/board?limit=1000",
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "INVALID_REQUEST");
    assert.equal(typeof response.json().error.requestId, "string");
  });
});

describe("database correctness constraints", () => {
  it("enforces unique listing keys and slugs", async () => {
    await assert.rejects(
      connection.db.insert(listings).values({
        listingKey: "url:alpha.example/",
        slug: "different-slug",
        kind: "url",
        canonicalUrl: "https://alpha.example/",
        hostname: "alpha.example",
        title: "Duplicate key",
        category: "Other",
      }),
    );

    await assert.rejects(
      connection.db.insert(listings).values({
        listingKey: "url:different.example/",
        slug: "alpha",
        kind: "url",
        canonicalUrl: "https://different.example/",
        hostname: "different.example",
        title: "Duplicate slug",
        category: "Other",
      }),
    );
  });

  it("enforces payment and webhook idempotency identifiers", async () => {
    await assert.rejects(
      connection.db.insert(payments).values({
        listingId: listingIds.alpha,
        checkoutIdempotencyKey: "fixture-gamma-recent",
        requestFingerprint: "d".repeat(64),
        expectedChargePaise: 10_000,
        requestedTargetTotalPaise: 210_000,
      }),
    );

    await connection.db.insert(webhookEvents).values({
      razorpayEventId: "event_fixture_unique",
      eventType: "payment.captured",
    });
    await assert.rejects(
      connection.db.insert(webhookEvents).values({
        razorpayEventId: "event_fixture_unique",
        eventType: "payment.captured",
      }),
    );
  });

  it("rejects negative totals and non-INR ledger rows", async () => {
    await assert.rejects(
      connection.db.insert(listings).values({
        listingKey: "url:negative.example/",
        slug: "negative",
        kind: "url",
        canonicalUrl: "https://negative.example/",
        hostname: "negative.example",
        title: "Negative",
        category: "Other",
        lifetimeTotalPaise: -1,
      }),
    );

    await assert.rejects(
      connection.db.insert(payments).values({
        listingId: listingIds.alpha,
        checkoutIdempotencyKey: "wrong-currency",
        requestFingerprint: "e".repeat(64),
        expectedChargePaise: 10_000,
        requestedTargetTotalPaise: 210_000,
        currency: "USD",
      }),
    );
  });

  it("rejects non-HTTPS saved image metadata", async () => {
    await assert.rejects(
      connection.db.insert(listings).values({
        listingKey: "url:unsafe-image.example/",
        slug: "unsafe-image",
        kind: "url",
        canonicalUrl: "https://unsafe-image.example/",
        hostname: "unsafe-image.example",
        title: "Unsafe image",
        category: "Other",
        imageUrl: "http://unsafe-image.example/card.png",
      }),
    );
  });
});
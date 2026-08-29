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
import { listings, payments } from "../src/db/schema/index.js";
import { secretsEqual } from "../src/modules/admin/auth.js";
import type { MetadataFetchDependencies } from "../src/modules/listings/metadata-fetcher.js";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://payrank:payrank_local@localhost:5432/payrank_test";
const ADMIN_SECRET = "hardening-admin-secret-at-least-32-chars";
const metadataFetchDependencies: MetadataFetchDependencies = {
  async resolveHostname(hostname) {
    return hostname === "private-assets.example"
      ? [{ address: "192.168.1.10", family: 4 }]
      : [{ address: "8.8.8.8", family: 4 }];
  },
  async requestPage() {
    throw new Error("Admin tests must not fetch pages.");
  },
};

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
    adminSecret: ADMIN_SECRET,
    frontendOrigin: "https://frontend.example",
    metadataFetchDependencies,
    rateLimitEnabled: false,
  });
  await app.ready();
});

beforeEach(async () => {
  await connection.client`
    TRUNCATE TABLE webhook_events, payments, listings RESTART IDENTITY CASCADE
  `;
});

after(async () => {
  await app.close();
  await connection.client.end();
});

describe("HTTP security", () => {
  it("sets secure headers and allows only the configured CORS origin", async () => {
    const allowed = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://frontend.example" },
    });
    assert.equal(allowed.statusCode, 200);
    assert.equal(
      allowed.headers["access-control-allow-origin"],
      "https://frontend.example",
    );
    assert.equal(allowed.headers["x-content-type-options"], "nosniff");
    assert.equal(allowed.headers["x-frame-options"], "SAMEORIGIN");

    const blocked = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://evil.example" },
    });
    assert.equal(blocked.headers["access-control-allow-origin"], undefined);
  });

  it("generates request ids and returns them in safe errors", async () => {
    const response = await app.inject({ method: "GET", url: "/not-real" });
    assert.equal(response.statusCode, 404);
    assert.equal(response.json().error.code, "NOT_FOUND");
    assert.equal(typeof response.json().error.requestId, "string");
  });

  it("returns a safe 413 envelope for an oversized body", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/checkout/quote",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({
        destination: `https://example.com/${"a".repeat(70_000)}`,
        target: { mode: "take_number_one" },
      }),
    });
    assert.equal(response.statusCode, 413);
    assert.equal(response.json().error.code, "INVALID_REQUEST");
    assert.equal(typeof response.json().error.requestId, "string");
  });

  it("requires forwarded HTTPS in production while keeping health available", async () => {
    const productionApp = await buildApp({
      database: connection.db,
      logger: false,
      frontendOrigin: "https://frontend.example",
      isProduction: true,
      trustProxy: 1,
      adminSecret: ADMIN_SECRET,
      rateLimitEnabled: false,
    });
    await productionApp.ready();
    try {
      const insecure = await productionApp.inject({
        method: "GET",
        url: "/v1/board",
      });
      assert.equal(insecure.statusCode, 400);
      assert.equal(insecure.json().error.message, "HTTPS is required.");

      const secure = await productionApp.inject({
        method: "GET",
        url: "/v1/board",
        headers: { "x-forwarded-proto": "https" },
      });
      assert.equal(secure.statusCode, 200);

      const health = await productionApp.inject({
        method: "GET",
        url: "/health",
      });
      assert.equal(health.statusCode, 200);
    } finally {
      await productionApp.close();
    }
  });

  it("limits checkout creation to ten requests per minute per client IP", async () => {
    const limitedApp = await buildApp({
      database: connection.db,
      logger: false,
      rateLimitEnabled: true,
    });
    await limitedApp.ready();
    try {
      for (let requestNumber = 1; requestNumber <= 10; requestNumber += 1) {
        const response = await limitedApp.inject({
          method: "POST",
          url: "/v1/checkout/create",
          payload: {},
        });
        assert.equal(response.statusCode, 503);
      }
      const limited = await limitedApp.inject({
        method: "POST",
        url: "/v1/checkout/create",
        payload: {},
      });
      assert.equal(limited.statusCode, 429);
      assert.equal(limited.json().error.code, "RATE_LIMITED");
      assert.equal(typeof limited.json().error.requestId, "string");
    } finally {
      await limitedApp.close();
    }
  });

  it("limits website previews to ten requests per minute per client IP", async () => {
    const limitedApp = await buildApp({
      database: connection.db,
      logger: false,
      rateLimitEnabled: true,
      metadataFetchDependencies,
    });
    await limitedApp.ready();
    try {
      for (let requestNumber = 1; requestNumber <= 10; requestNumber += 1) {
        const response = await limitedApp.inject({
          method: "POST",
          url: "/v1/listings/preview",
          payload: {},
        });
        assert.equal(response.statusCode, 400);
      }
      const limited = await limitedApp.inject({
        method: "POST",
        url: "/v1/listings/preview",
        payload: {},
      });
      assert.equal(limited.statusCode, 429);
      assert.equal(limited.json().error.code, "RATE_LIMITED");
    } finally {
      await limitedApp.close();
    }
  });

  it("does not rate-limit Razorpay webhook retries by provider IP", async () => {
    const limitedApp = await buildApp({
      database: connection.db,
      logger: false,
      rateLimitEnabled: true,
    });
    await limitedApp.ready();
    try {
      for (let requestNumber = 1; requestNumber <= 31; requestNumber += 1) {
        const response = await limitedApp.inject({
          method: "POST",
          url: "/v1/webhooks/razorpay",
          payload: {},
        });
        assert.equal(response.statusCode, 503);
        assert.notEqual(response.json().error.code, "RATE_LIMITED");
      }
    } finally {
      await limitedApp.close();
    }
  });
});

describe("admin moderation", () => {
  it("uses constant-time digest comparison semantics", () => {
    assert.equal(secretsEqual(ADMIN_SECRET, ADMIN_SECRET), true);
    assert.equal(secretsEqual("wrong", ADMIN_SECRET), false);
  });

  it("rejects missing and invalid admin secrets", async () => {
    const id = await insertListing();
    for (const secret of [undefined, "wrong-secret"]) {
      const response = await app.inject({
        method: "POST",
        url: `/v1/admin/listings/${id}/hide`,
        headers: secret ? { "x-admin-secret": secret } : {},
      });
      assert.equal(response.statusCode, 401);
      assert.equal(response.json().error.code, "UNAUTHORIZED");
    }
  });

  it("hides and restores a paid listing without deleting its ledger", async () => {
    const id = await insertListing();
    await insertCapturedPayment(id);
    const hide = await adminRequest("POST", `${id}/hide`);
    assert.equal(hide.statusCode, 200);
    assert.equal(hide.json().listing.status, "hidden");

    const boardWhileHidden = await app.inject({
      method: "GET",
      url: "/v1/board",
    });
    assert.equal(boardWhileHidden.json().items.length, 0);
    assert.equal((await connection.db.select().from(payments)).length, 1);

    const restore = await adminRequest("POST", `${id}/restore`);
    assert.equal(restore.statusCode, 200);
    assert.equal(restore.json().listing.status, "live");
    assert.equal((await connection.db.select().from(payments)).length, 1);
  });

  it("updates only safe metadata and rejects extra fields/control characters", async () => {
    const id = await insertListing();
    const update = await adminRequest("PATCH", id, {
      title: "Corrected title",
      tagline: "Plain text only",
      category: "Productivity",
      imageUrl: "https://assets.example/card.png",
      faviconUrl: "https://assets.example/favicon.png",
    });
    assert.equal(update.statusCode, 200);
    assert.equal(update.json().listing.title, "Corrected title");
    assert.equal(update.json().listing.category, "Productivity");
    assert.equal(update.json().listing.imageUrl, "https://assets.example/card.png");

    const extraField = await adminRequest("PATCH", id, {
      canonicalUrl: "https://evil.example/",
    });
    assert.equal(extraField.statusCode, 400);
    const controlCharacter = await adminRequest("PATCH", id, {
      title: "bad\u0001title",
    });
    assert.equal(controlCharacter.statusCode, 400);
    const insecureImage = await adminRequest("PATCH", id, {
      imageUrl: "http://assets.example/card.png",
    });
    assert.equal(insecureImage.statusCode, 400);
    const privateImage = await adminRequest("PATCH", id, {
      imageUrl: "https://private-assets.example/card.png",
    });
    assert.equal(privateImage.statusCode, 422);

    const [stored] = await connection.db
      .select()
      .from(listings)
      .where(eq(listings.id, id));
    assert.equal(stored?.canonicalUrl, "https://stored.example/path");
  });

  it("rate-limits repeated invalid admin attempts", async () => {
    const limitedApp = await buildApp({
      database: connection.db,
      logger: false,
      adminSecret: ADMIN_SECRET,
      rateLimitEnabled: true,
    });
    await limitedApp.ready();
    try {
      const id = randomUUID();
      for (let requestNumber = 1; requestNumber <= 30; requestNumber += 1) {
        const response = await limitedApp.inject({
          method: "POST",
          url: `/v1/admin/listings/${id}/hide`,
          headers: { "x-admin-secret": "wrong" },
        });
        assert.equal(response.statusCode, 401);
      }
      const limited = await limitedApp.inject({
        method: "POST",
        url: `/v1/admin/listings/${id}/hide`,
        headers: { "x-admin-secret": "wrong" },
      });
      assert.equal(limited.statusCode, 429);
      assert.equal(limited.json().error.code, "RATE_LIMITED");
    } finally {
      await limitedApp.close();
    }
  });
});

describe("safe outbound clicks", () => {
  it("redirects only to the stored URL and atomically increments clicks", async () => {
    const id = await insertListing();
    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        app.inject({
          method: "GET",
          url: "/v1/out/stored?url=https://evil.example/",
        }),
      ),
    );
    for (const response of responses) {
      assert.equal(response.statusCode, 302);
      assert.equal(response.headers.location, "https://stored.example/path");
    }

    const [listing] = await connection.db
      .select()
      .from(listings)
      .where(eq(listings.id, id));
    assert.equal(listing?.clickCount, 20);
  });

  it("does not redirect hidden listings", async () => {
    await insertListing({ status: "hidden" });
    const response = await app.inject({
      method: "GET",
      url: "/v1/out/stored",
    });
    assert.equal(response.statusCode, 404);
    assert.equal(response.headers.location, undefined);
  });
});

async function insertListing(options: { status?: "live" | "hidden" } = {}) {
  const id = randomUUID();
  await connection.db.insert(listings).values({
    id,
    listingKey: "url:stored.example/path",
    slug: "stored",
    kind: "url",
    canonicalUrl: "https://stored.example/path",
    hostname: "stored.example",
    title: "Stored title",
    tagline: "Stored tagline",
    category: "Developer Tools",
    lifetimeTotalPaise: 50_000,
    firstCapturedAt: new Date("2026-01-01T00:00:00.000Z"),
    status: options.status ?? "live",
  });
  return id;
}

async function insertCapturedPayment(listingId: string): Promise<void> {
  await connection.db.insert(payments).values({
    listingId,
    checkoutIdempotencyKey: randomUUID(),
    requestFingerprint: "a".repeat(64),
    razorpayOrderId: `order_${randomUUID().replaceAll("-", "")}`,
    razorpayPaymentId: `pay_${randomUUID().replaceAll("-", "")}`,
    expectedChargePaise: 50_000,
    requestedTargetTotalPaise: 50_000,
    status: "captured",
    capturedAt: new Date(),
  });
}

async function adminRequest(
  method: "POST" | "PATCH",
  path: string,
  payload?: Record<string, unknown>,
) {
  return app.inject({
    method,
    url: `/v1/admin/listings/${path}`,
    headers: { "x-admin-secret": ADMIN_SECRET },
    ...(payload ? { payload } : {}),
  });
}
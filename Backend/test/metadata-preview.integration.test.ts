import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { migrate } from "drizzle-orm/postgres-js/migrator";

import { buildApp } from "../src/app.js";
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../src/db/connection.js";
import { listings, payments } from "../src/db/schema/index.js";
import type {
  MetadataFetchDependencies,
  PinnedPageResponse,
} from "../src/modules/listings/metadata-fetcher.js";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://payrank:payrank_local@localhost:5432/payrank_test";

let connection: DatabaseConnection;
let app: Awaited<ReturnType<typeof buildApp>>;
let pageRequestCount = 0;

const dependencies: MetadataFetchDependencies = {
  async resolveHostname(hostname) {
    return hostname === "private-assets.example" ||
      hostname === "private-page.example"
      ? [{ address: "10.0.0.5", family: 4 }]
      : [{ address: "8.8.8.8", family: 4 }];
  },
  async requestPage() {
    pageRequestCount += 1;
    return htmlResponse(`<!doctype html><html><head>
      <meta property="og:title" content="Preview Product">
      <meta property="og:description" content="A useful preview.">
      <meta property="og:image" content="https://private-assets.example/card.png">
      <meta name="twitter:image" content="https://cdn.example/card.png">
      <link rel="icon" href="/favicon.png">
    </head></html>`);
  },
};

before(async () => {
  connection = createDatabaseConnection(TEST_DATABASE_URL, 4);
  await migrate(connection.db, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });
  app = await buildApp({
    database: connection.db,
    logger: false,
    rateLimitEnabled: false,
    metadataFetchDependencies: dependencies,
  });
  await app.ready();
});

beforeEach(async () => {
  pageRequestCount = 0;
  await connection.client`
    TRUNCATE TABLE webhook_events, payments, listings RESTART IDENTITY CASCADE
  `;
});

after(async () => {
  await app.close();
  await connection.client.end();
});

describe("website metadata preview", () => {
  it("extracts metadata, validates asset fallbacks, and writes no rows", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/listings/preview",
      payload: {
        destination: "https://New.Example/product?campaign=x#top",
      },
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().preview, {
      canonicalUrl: "https://new.example/product",
      hostname: "new.example",
      title: "Preview Product",
      description: "A useful preview.",
      category: null,
      imageUrl: "https://cdn.example/card.png",
      faviconUrl: "https://new.example/favicon.png",
      isExistingListing: false,
    });
    assert.equal(pageRequestCount, 1);
    assert.equal((await connection.db.select().from(listings)).length, 0);
    assert.equal((await connection.db.select().from(payments)).length, 0);
    assert.equal("html" in response.json(), false);
  });

  it("returns saved metadata for an existing listing without fetching", async () => {
    await connection.db.insert(listings).values({
      listingKey: "url:saved.example/",
      slug: "saved",
      kind: "url",
      canonicalUrl: "https://saved.example/",
      hostname: "saved.example",
      title: "Saved title",
      tagline: "Saved description",
      category: "Productivity",
      imageUrl: "https://saved.example/image.png",
      faviconUrl: "https://saved.example/favicon.png",
    });

    const response = await app.inject({
      method: "POST",
      url: "/v1/listings/preview",
      payload: { destination: "https://saved.example/?ignored=yes" },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().preview.title, "Saved title");
    assert.equal(response.json().preview.category, "Productivity");
    assert.equal(response.json().preview.isExistingListing, true);
    assert.equal(response.json().preview.slug, "saved");
    assert.equal(pageRequestCount, 0);
  });

  it("derives X-handle metadata without making a request", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/listings/preview",
      payload: { destination: "@Example_User" },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().preview.title, "@example_user");
    assert.equal(response.json().preview.hostname, "x.com");
    assert.equal(pageRequestCount, 0);
  });

  it("rejects a privately resolved page without writing state", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/listings/preview",
      payload: { destination: "https://private-page.example/" },
    });

    assert.equal(response.statusCode, 422);
    assert.equal(response.json().error.code, "BLOCKED_DESTINATION");
    assert.equal(pageRequestCount, 0);
    assert.equal((await connection.db.select().from(listings)).length, 0);
    assert.equal((await connection.db.select().from(payments)).length, 0);
  });
});

function htmlResponse(html: string): PinnedPageResponse {
  return {
    statusCode: 200,
    headers: {
      get(name) {
        return name.toLowerCase() === "content-type" ? "text/html" : null;
      },
    },
    body: (async function* () {
      yield new TextEncoder().encode(html);
    })(),
    async close() {},
  };
}
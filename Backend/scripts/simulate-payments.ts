import "dotenv/config";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import { migrate } from "drizzle-orm/postgres-js/migrator";

import { buildApp } from "../src/app.js";
import { createDatabaseConnection } from "../src/db/connection.js";
import { listings, payments } from "../src/db/schema/index.js";
import type {
  MetadataFetchDependencies,
  PinnedPageResponse,
} from "../src/modules/listings/metadata-fetcher.js";
import { createWebhookSignature } from "../src/modules/payments/webhook-signature.js";
import { ensureDatabase, selectDatabase } from "./database-admin.js";
import { SimulationRazorpayGateway } from "./simulation-gateway.js";

const ADMIN_URL =
  process.env.POSTGRES_ADMIN_URL ??
  "postgresql://payrank:payrank_local@localhost:5432/postgres";
const DATABASE_NAME = "payrank_simulation";
const WEBHOOK_SECRET = "local-simulation-webhook-secret";
const firstCaptureSeconds = Math.floor(Date.now() / 1_000) - 300;

type Checkout = {
  orderId: string;
  amountPaise: number;
  listing: { slug: string; title: string };
};

type BoardItem = {
  rank: number;
  title: string;
  tagline: string | null;
  category: string;
  imageUrl: string | null;
  faviconUrl: string | null;
  lifetimeTotalPaise: number;
};

type ReviewedMetadata = {
  title: string;
  tagline: string | null;
  category: string;
  imageUrl: string | null;
  faviconUrl: string | null;
};

let metadataPageRequests = 0;
const metadataFetchDependencies: MetadataFetchDependencies = {
  async resolveHostname() {
    return [{ address: "8.8.8.8", family: 4 }];
  },
  async requestPage(url) {
    metadataPageRequests += 1;
    return htmlResponse(`<!doctype html><html><head>
      <meta property="og:title" content="Alpha Tools">
      <meta property="og:description" content="Local metadata-to-rank simulation.">
      <meta property="og:image" content="https://assets.alpha-tools.example/card.png">
      <link rel="icon" href="${url.origin}/favicon.png">
    </head></html>`);
  },
};

await ensureDatabase(ADMIN_URL, DATABASE_NAME);
const connection = createDatabaseConnection(
  selectDatabase(ADMIN_URL, DATABASE_NAME),
  12,
);
const gateway = new SimulationRazorpayGateway();

try {
  await migrate(connection.db, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });
  await connection.client`
    TRUNCATE TABLE webhook_events, payments, listings RESTART IDENTITY CASCADE
  `;

  const app = await buildApp({
    database: connection.db,
    logger: false,
    paymentRuntime: {
      gateway,
      publicKeyId: "rzp_simulation_public",
      webhookSecret: WEBHOOK_SECRET,
    },
    metadataFetchDependencies,
    rateLimitEnabled: false,
  });
  await app.ready();

  try {
    console.log("\nUrrich local payment simulation");
    console.log("Razorpay: in-memory boundary (no external requests)");
    console.log(`Data: real PostgreSQL/Drizzle database '${DATABASE_NAME}'\n`);

    const previewResponse = await app.inject({
      method: "POST",
      url: "/v1/listings/preview",
      payload: {
        destination: "https://alpha-tools.example/?campaign=simulation#top",
      },
    });
    assert.equal(previewResponse.statusCode, 200, previewResponse.body);
    const preview = previewResponse.json().preview as {
      canonicalUrl: string;
      title: string;
      description: string;
      imageUrl: string | null;
      faviconUrl: string | null;
    };
    assert.deepEqual(
      {
        canonicalUrl: preview.canonicalUrl,
        title: preview.title,
        description: preview.description,
        imageUrl: preview.imageUrl,
        faviconUrl: preview.faviconUrl,
      },
      {
        canonicalUrl: "https://alpha-tools.example/",
        title: "Alpha Tools",
        description: "Local metadata-to-rank simulation.",
        imageUrl: "https://assets.alpha-tools.example/card.png",
        faviconUrl: "https://alpha-tools.example/favicon.png",
      },
    );
    assert.equal(metadataPageRequests, 1);
    assert.equal((await connection.db.select().from(listings)).length, 0);
    assert.equal((await connection.db.select().from(payments)).length, 0);

    const alphaMetadata: ReviewedMetadata = {
      title: preview.title,
      tagline: preview.description,
      category: "Developer Tools",
      imageUrl: preview.imageUrl,
      faviconUrl: preview.faviconUrl,
    };
    const alpha = await quoteAndCreate(
      app,
      preview.canonicalUrl,
      50_000,
      alphaMetadata,
    );
    assert.equal(alpha.amountPaise, 50_000);
    await capture(app, alpha, "pay_SIM_ALPHA", 1);
    await assertBoard(app, [["Alpha Tools", 50_000]], "Alpha enters at ₹500");
    const displayedAlphaResponse = await app.inject({
      method: "GET",
      url: "/v1/board",
    });
    const [displayedAlpha] = displayedAlphaResponse.json().items as BoardItem[];
    assert.equal(displayedAlpha?.tagline, alphaMetadata.tagline);
    assert.equal(displayedAlpha?.category, alphaMetadata.category);
    assert.equal(displayedAlpha?.imageUrl, alphaMetadata.imageUrl);
    assert.equal(displayedAlpha?.faviconUrl, alphaMetadata.faviconUrl);

    const beta = await quoteAndCreate(
      app,
      "https://beta-suite.example/",
      100_000,
    );
    await capture(app, beta, "pay_SIM_BETA", 2);

    const gamma = await quoteAndCreate(
      app,
      "https://gamma-studio.example/",
      100_000,
    );
    await capture(app, gamma, "pay_SIM_GAMMA", 3);
    await assertBoard(
      app,
      [
        ["Beta Suite", 100_000],
        ["Gamma Studio", 100_000],
        ["Alpha Tools", 50_000],
      ],
      "Equal totals use first-captured time",
    );

    const alphaRaise = await quoteAndCreate(
      app,
      "https://alpha-tools.example/",
      150_000,
    );
    assert.equal(alphaRaise.amountPaise, 100_000);
    await capture(app, alphaRaise, "pay_SIM_ALPHA_RAISE", 4);
    await assertBoard(
      app,
      [
        ["Alpha Tools", 150_000],
        ["Beta Suite", 100_000],
        ["Gamma Studio", 100_000],
      ],
      "Existing listing pays only the difference",
    );

    const [betaRaiseA, betaRaiseB] = await Promise.all([
      quoteAndCreate(app, "https://beta-suite.example/", 150_000),
      quoteAndCreate(app, "https://beta-suite.example/", 150_000),
    ]);
    assert.equal(betaRaiseA.amountPaise, 50_000);
    assert.equal(betaRaiseB.amountPaise, 50_000);

    const [replayCandidate] = await Promise.all([
      capture(app, betaRaiseA, "pay_SIM_BETA_RAISE_A", 5),
      capture(app, betaRaiseB, "pay_SIM_BETA_RAISE_B", 6),
    ]);
    const finalBoard: Array<[string, number]> = [
      ["Beta Suite", 200_000],
      ["Alpha Tools", 150_000],
      ["Gamma Studio", 100_000],
    ];
    await assertBoard(
      app,
      finalBoard,
      "Concurrent stale quotes both count without a lost update",
    );

    await deliverWebhook(
      app,
      replayCandidate.rawBody,
      replayCandidate.eventId,
    );
    await assertBoard(app, finalBoard, "Webhook replay is harmless");

    const todayResponse = await app.inject({
      method: "GET",
      url: "/v1/board/today",
    });
    assert.equal(todayResponse.statusCode, 200, todayResponse.body);
    const todayItems = todayResponse.json().items as Array<{
      title: string;
      todayTotalPaise: number;
    }>;
    assert.deepEqual(
      todayItems.map((item) => [item.title, item.todayTotalPaise]),
      finalBoard,
    );

    const capturedRows = (await connection.db.select().from(payments)).filter(
      (payment) => payment.status === "captured",
    );
    assert.equal(capturedRows.length, 6);

    console.log("\nSimulation passed");
    console.log("- 3 canonical listings");
    console.log("- 6 exactly-once captured ledger rows");
    console.log("- URL preview -> approved metadata -> captured payment -> displayed rank");
    console.log("- difference charging, deterministic ties, concurrency, replay");
    console.log("- all-time and rolling-24-hour rankings verified\n");
  } finally {
    await app.close();
  }
} finally {
  await connection.client.end();
}

async function quoteAndCreate(
  app: Awaited<ReturnType<typeof buildApp>>,
  destination: string,
  targetTotalPaise: number,
  metadata: ReviewedMetadata = {
    title: "",
    tagline: null,
    category: "Other",
    imageUrl: null,
    faviconUrl: null,
  },
): Promise<Checkout> {
  const request = {
    destination,
    ...(metadata.title ? { title: metadata.title } : {}),
    tagline: metadata.tagline,
    category: metadata.category,
    imageUrl: metadata.imageUrl,
    faviconUrl: metadata.faviconUrl,
    target: { mode: "total", totalPaise: targetTotalPaise },
  };
  const quoteResponse = await app.inject({
    method: "POST",
    url: "/v1/checkout/quote",
    payload: request,
  });
  assert.equal(quoteResponse.statusCode, 200, quoteResponse.body);

  const checkoutResponse = await app.inject({
    method: "POST",
    url: "/v1/checkout/create",
    payload: { ...request, idempotencyKey: randomUUID() },
  });
  assert.equal(checkoutResponse.statusCode, 200, checkoutResponse.body);

  const quote = quoteResponse.json() as { chargePaise: number };
  const checkout = checkoutResponse.json() as Checkout;
  assert.equal(checkout.amountPaise, quote.chargePaise);
  return checkout;
}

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

async function capture(
  app: Awaited<ReturnType<typeof buildApp>>,
  checkout: Checkout,
  paymentId: string,
  sequence: number,
) {
  const capturedAtSeconds = firstCaptureSeconds + sequence;
  gateway.capture(
    paymentId,
    checkout.orderId,
    checkout.amountPaise,
    new Date(capturedAtSeconds * 1_000),
  );
  const eventId = `event_SIM_${sequence}`;
  const rawBody = JSON.stringify({
    event: "payment.captured",
    created_at: capturedAtSeconds,
    payload: {
      payment: {
        entity: { id: paymentId, order_id: checkout.orderId },
      },
    },
  });
  await deliverWebhook(app, rawBody, eventId);

  const pollResponse = await app.inject({
    method: "GET",
    url: `/v1/payments/${checkout.orderId}`,
  });
  assert.equal(pollResponse.statusCode, 200, pollResponse.body);
  assert.equal(pollResponse.json().status, "captured");
  return { rawBody, eventId };
}

async function deliverWebhook(
  app: Awaited<ReturnType<typeof buildApp>>,
  rawBody: string,
  eventId: string,
): Promise<void> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/webhooks/razorpay",
    headers: {
      "content-type": "application/json",
      "x-razorpay-event-id": eventId,
      "x-razorpay-signature": createWebhookSignature(
        rawBody,
        WEBHOOK_SECRET,
      ),
    },
    payload: rawBody,
  });
  assert.equal(response.statusCode, 200, response.body);
}

async function assertBoard(
  app: Awaited<ReturnType<typeof buildApp>>,
  expected: Array<[string, number]>,
  label: string,
): Promise<void> {
  const response = await app.inject({ method: "GET", url: "/v1/board" });
  assert.equal(response.statusCode, 200, response.body);
  const items = response.json().items as BoardItem[];
  assert.deepEqual(
    items.map((item) => [item.title, item.lifetimeTotalPaise]),
    expected,
  );
  assert.deepEqual(
    items.map((item) => item.rank),
    expected.map((_, index) => index + 1),
  );

  console.log(label);
  console.table(
    items.map((item) => ({
      rank: item.rank,
      listing: item.title,
      verifiedTotal: formatPaise(item.lifetimeTotalPaise),
    })),
  );
}

function formatPaise(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(value / 100);
}
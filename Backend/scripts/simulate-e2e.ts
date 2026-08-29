import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import { parse, type DefaultTreeAdapterTypes } from "parse5";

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

const REPOSITORY_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../drizzle", import.meta.url));
const ADMIN_URL =
  process.env.POSTGRES_ADMIN_URL ??
  "postgresql://payrank:payrank_local@localhost:5432/postgres";
const DATABASE_NAME = "payrank_e2e";
const BACKEND_ORIGIN = "http://127.0.0.1:4200";
const FRONTEND_ORIGIN = "http://127.0.0.1:3200";
const WEBHOOK_SECRET = "local-e2e-webhook-secret";
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

let metadataRequestCount = 0;
const metadataFetchDependencies: MetadataFetchDependencies = {
  async resolveHostname() {
    return [{ address: "8.8.8.8", family: 4 }];
  },
  async requestPage(url) {
    metadataRequestCount += 1;
    return htmlResponse(`<!doctype html><html><head>
      <meta property="og:title" content="E2E Launchpad">
      <meta property="og:description" content="Locally simulated from URL to ranked listing.">
      <meta property="og:image" content="https://assets.e2e-product.example/card.png">
      <link rel="icon" href="${url.origin}/favicon.png">
    </head></html>`);
  },
};

await ensureDatabase(ADMIN_URL, DATABASE_NAME);
const connection = createDatabaseConnection(
  selectDatabase(ADMIN_URL, DATABASE_NAME),
  8,
);
const gateway = new SimulationRazorpayGateway();
let nextProcess: ChildProcess | undefined;

try {
  await migrate(connection.db, { migrationsFolder: MIGRATIONS_FOLDER });
  await connection.client`
    TRUNCATE TABLE webhook_events, payments, listings RESTART IDENTITY CASCADE
  `;

  buildFrontend();

  const app = await buildApp({
    database: connection.db,
    logger: false,
    frontendOrigin: FRONTEND_ORIGIN,
    metadataFetchDependencies,
    paymentRuntime: {
      gateway,
      publicKeyId: "rzp_test_local_e2e",
      webhookSecret: WEBHOOK_SECRET,
    },
    rateLimitEnabled: false,
  });
  await app.listen({ host: "127.0.0.1", port: 4200 });

  try {
    nextProcess = startFrontend();
    await waitForOk(`${FRONTEND_ORIGIN}/health`, nextProcess);

    const previewResponse = await postJson(
      `${FRONTEND_ORIGIN}/api/listings/preview`,
      {
        destination: "https://e2e-product.example/launch?campaign=local#top",
      },
    );
    assert.equal(previewResponse.status, 200);
    const previewBody = await previewResponse.json() as {
      preview: {
        canonicalUrl: string;
        title: string;
        description: string;
        imageUrl: string | null;
        faviconUrl: string | null;
      };
    };
    assert.deepEqual(previewBody.preview, {
      canonicalUrl: "https://e2e-product.example/launch",
      hostname: "e2e-product.example",
      title: "E2E Launchpad",
      description: "Locally simulated from URL to ranked listing.",
      category: null,
      imageUrl: "https://assets.e2e-product.example/card.png",
      faviconUrl: "https://e2e-product.example/favicon.png",
      isExistingListing: false,
    });
    assert.equal(metadataRequestCount, 1);
    assert.equal((await connection.db.select().from(listings)).length, 0);
    assert.equal((await connection.db.select().from(payments)).length, 0);

    const checkoutRequest = {
      destination: previewBody.preview.canonicalUrl,
      title: previewBody.preview.title,
      tagline: previewBody.preview.description,
      category: "Developer Tools",
      imageUrl: previewBody.preview.imageUrl,
      faviconUrl: previewBody.preview.faviconUrl,
      target: { mode: "total", totalPaise: 50_000 },
    } as const;
    const quoteResponse = await postJson(
      `${FRONTEND_ORIGIN}/api/checkout/quote`,
      checkoutRequest,
    );
    assert.equal(quoteResponse.status, 200);
    const quote = await quoteResponse.json() as { chargePaise: number };
    assert.equal(quote.chargePaise, 50_000);
    assert.equal((await connection.db.select().from(listings)).length, 0);

    const checkoutResponse = await postJson(
      `${FRONTEND_ORIGIN}/api/checkout/create`,
      { ...checkoutRequest, idempotencyKey: randomUUID() },
    );
    assert.equal(checkoutResponse.status, 200);
    const checkout = await checkoutResponse.json() as {
      orderId: string;
      amountPaise: number;
      listing: { slug: string };
    };
    assert.equal(checkout.amountPaise, 50_000);
    const [pendingListing] = await connection.db.select().from(listings);
    assert.equal(pendingListing?.status, "pending");
    assert.equal(pendingListing?.lifetimeTotalPaise, 0);
    assert.equal(pendingListing?.title, previewBody.preview.title);
    assert.equal(pendingListing?.imageUrl, previewBody.preview.imageUrl);

    const paymentId = "pay_LOCAL_E2E_001";
    gateway.capture(
      paymentId,
      checkout.orderId,
      checkout.amountPaise,
      new Date("2026-01-01T00:00:00.000Z"),
    );
    const webhookBody = JSON.stringify({
      event: "payment.captured",
      created_at: 1_767_225_600,
      payload: {
        payment: {
          entity: { id: paymentId, order_id: checkout.orderId },
        },
      },
    });
    const webhookResponse = await fetch(
      `${BACKEND_ORIGIN}/v1/webhooks/razorpay`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-razorpay-event-id": "event_LOCAL_E2E_001",
          "x-razorpay-signature": createWebhookSignature(
            webhookBody,
            WEBHOOK_SECRET,
          ),
        },
        body: webhookBody,
      },
    );
    assert.equal(webhookResponse.status, 200);

    const statusResponse = await fetch(
      `${FRONTEND_ORIGIN}/api/payments/${checkout.orderId}`,
    );
    assert.equal(statusResponse.status, 200);
    const paymentStatus = await statusResponse.json() as {
      status: string;
      listingSlug?: string;
    };
    assert.equal(paymentStatus.status, "captured");
    assert.equal(paymentStatus.listingSlug, checkout.listing.slug);

    const [liveListing] = await connection.db.select().from(listings);
    assert.equal(liveListing?.status, "live");
    assert.equal(liveListing?.lifetimeTotalPaise, 50_000);

    const homepage = await fetchText(`${FRONTEND_ORIGIN}/`);
    assert.match(homepage, /E2E Launchpad/);
    assert.match(homepage, /Locally simulated from URL to ranked listing\./);
    assert.match(homepage, /Developer Tools/);
    assert.match(homepage, /₹500/);

    const productPage = await fetchText(
      `${FRONTEND_ORIGIN}/product/${checkout.listing.slug}`,
    );
    assert.match(productPage, /E2E Launchpad/);
    assert.match(readPageText(productPage), /Rank 1/);
    assert.match(productPage, /assets\.e2e-product\.example\/card\.png/);

    const outbound = await fetch(
      `${FRONTEND_ORIGIN}/out/${checkout.listing.slug}?url=https://evil.example/`,
      { redirect: "manual" },
    );
    assert.equal(outbound.status, 302);
    assert.equal(
      outbound.headers.get("location"),
      previewBody.preview.canonicalUrl,
    );
    const [clickedListing] = await connection.db.select().from(listings);
    assert.equal(clickedListing?.clickCount, 1);

    console.log("\nUrrich local end-to-end simulation passed");
    console.log("- real Next.js production server on loopback");
    console.log("- real Fastify routes and PostgreSQL migrations/queries");
    console.log("- injected metadata and Razorpay network boundaries only");
    console.log("- URL preview wrote zero rows");
    console.log("- reviewed metadata persisted at checkout creation");
    console.log("- signed captured webhook activated the listing exactly once");
    console.log("- payment polling returned captured");
    console.log("- homepage and product page displayed rank 1 and metadata");
    console.log("- outbound route ignored an attacker target and counted one click\n");
  } finally {
    await stopProcess(nextProcess);
    await app.close();
  }
} finally {
  await connection.client.end();
}

function buildFrontend(): void {
  const result = spawnSync(
    npmCommand,
    ["run", "build", "--workspace", "frontend"],
    {
      cwd: REPOSITORY_ROOT,
      env: frontendEnvironment(),
      stdio: "inherit",
    },
  );
  if (result.status !== 0) {
    throw new Error("The local E2E frontend build failed.");
  }
}

function startFrontend(): ChildProcess {
  return spawn(
    npmCommand,
    ["run", "start", "--workspace", "frontend", "--", "--port", "3200"],
    {
      cwd: REPOSITORY_ROOT,
      env: frontendEnvironment(),
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
}

function frontendEnvironment(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    API_URL: BACKEND_ORIGIN,
    APP_DOMAIN: "urrich.lol",
    APP_NAME: "Urrich",
    COMPANY_LEGAL_NAME: "Local E2E Only",
    DATA_SOURCE: "api",
    LOCAL_E2E_SIMULATION: "1",
    NODE_ENV: "production",
    SUPPORT_EMAIL: "support@urrich.lol",
  };
}

async function waitForOk(url: string, process: ChildProcess): Promise<void> {
  let stderr = "";
  process.stderr?.on("data", (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString("utf8")}`.slice(-4_000);
  });

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (process.exitCode !== null) {
      throw new Error(`Next.js exited before startup. ${stderr}`);
    }
    const response = await fetch(url).catch(() => undefined);
    if (response?.ok) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Next.js did not become ready. ${stderr}`);
}

async function stopProcess(process: ChildProcess | undefined): Promise<void> {
  if (!process || process.exitCode !== null) {
    return;
  }
  process.kill("SIGTERM");
  await Promise.race([
    new Promise<void>((resolve) => process.once("exit", () => resolve())),
    new Promise<void>((resolve) => setTimeout(resolve, 3_000)),
  ]);
  if (process.exitCode === null) {
    process.kill("SIGKILL");
  }
}

async function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  assert.equal(response.status, 200);
  return response.text();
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

function readPageText(html: string): string {
  return readNodeText(parse(html)).replace(/\s+/g, " ").trim();
}

function readNodeText(node: DefaultTreeAdapterTypes.Node): string {
  if ("value" in node) {
    return node.value;
  }
  if (!("childNodes" in node)) {
    return "";
  }
  return node.childNodes.map(readNodeText).join(" ");
}
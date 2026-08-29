import type { FastifyInstance } from "fastify";
import "fastify-raw-body";

import type { Database } from "../../db/connection.js";
import { AppError } from "../../utils/errors.js";
import { parseRequest } from "../listings/schemas.js";
import type { MetadataFetchDependencies } from "../listings/metadata-fetcher.js";
import { createCheckout, getCheckoutQuote } from "./checkout.js";
import { getPublicPaymentStatus } from "./queries.js";
import type { PaymentRuntime } from "./runtime.js";
import {
  checkoutCreateRequestSchema,
  checkoutQuoteRequestSchema,
  orderIdParamsSchema,
  razorpayWebhookSchema,
} from "./schemas.js";
import { processRazorpayWebhook } from "./webhook.js";
import { verifyWebhookSignature } from "./webhook-signature.js";

type RegisterPaymentRoutesOptions = {
  blockedHosts: readonly string[];
  runtime?: PaymentRuntime;
  rateLimitEnabled: boolean;
  metadataFetchDependencies?: MetadataFetchDependencies;
};

export async function registerPaymentRoutes(
  app: FastifyInstance,
  database: Database,
  options: RegisterPaymentRoutesOptions,
): Promise<void> {
  app.post(
    "/v1/checkout/quote",
    {
      config: {
        rateLimit: options.rateLimitEnabled
          ? { max: 30, timeWindow: "1 minute" }
          : false,
      },
    },
    async (request) => {
      const body = parseRequest(checkoutQuoteRequestSchema, request.body);
      return getCheckoutQuote(database, body, options.blockedHosts);
    },
  );

  app.post(
    "/v1/checkout/create",
    {
      config: {
        rateLimit: options.rateLimitEnabled
          ? { max: 10, timeWindow: "1 minute" }
          : false,
      },
    },
    async (request) => {
      const runtime = requirePaymentRuntime(options.runtime);
      const body = parseRequest(checkoutCreateRequestSchema, request.body);
      return createCheckout(
        database,
        body,
        options.blockedHosts,
        runtime,
        options.metadataFetchDependencies,
      );
    },
  );

  app.get("/v1/payments/:orderId", async (request) => {
    const params = parseRequest(orderIdParamsSchema, request.params);
    return getPublicPaymentStatus(database, params.orderId);
  });

  app.post(
    "/v1/webhooks/razorpay",
    { config: { rawBody: true } },
    async (request) => {
      const runtime = requirePaymentRuntime(options.runtime);
      const rawBody = request.rawBody;
      const signature = request.headers["x-razorpay-signature"];
      if (
        !Buffer.isBuffer(rawBody) ||
        typeof signature !== "string" ||
        !verifyWebhookSignature(rawBody, signature, runtime.webhookSecret)
      ) {
        throw new AppError(
          401,
          "PAYMENT_VERIFICATION_FAILED",
          "Invalid Razorpay webhook signature.",
        );
      }

      const eventIdHeader = request.headers["x-razorpay-event-id"];
      if (
        eventIdHeader !== undefined &&
        (typeof eventIdHeader !== "string" || eventIdHeader.length > 128)
      ) {
        throw new AppError(
          400,
          "INVALID_REQUEST",
          "Invalid Razorpay event id.",
        );
      }

      const webhook = parseRequest(razorpayWebhookSchema, request.body);
      return processRazorpayWebhook(
        database,
        runtime,
        webhook,
        eventIdHeader,
      );
    },
  );
}

function requirePaymentRuntime(
  runtime: PaymentRuntime | undefined,
): PaymentRuntime {
  if (!runtime) {
    throw new AppError(
      503,
      "PAYMENTS_NOT_CONFIGURED",
      "Payments are not configured in this environment.",
    );
  }

  return runtime;
}
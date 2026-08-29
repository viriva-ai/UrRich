import Fastify from "fastify";
import rawBody from "fastify-raw-body";

import { registerHttpSecurity } from "./config/http-security.js";
import type { Database } from "./db/connection.js";
import { registerAdminRoutes } from "./modules/admin/routes.js";
import { registerClickRoutes } from "./modules/clicks/routes.js";
import type { MetadataFetchDependencies } from "./modules/listings/metadata-fetcher.js";
import { registerListingRoutes } from "./modules/listings/routes.js";
import { registerPaymentRoutes } from "./modules/payments/routes.js";
import type { PaymentRuntime } from "./modules/payments/runtime.js";
import { AppError } from "./utils/errors.js";

type BuildAppOptions = {
  database: Database;
  logger?: boolean;
  blockedHosts?: readonly string[];
  paymentRuntime?: PaymentRuntime;
  frontendOrigin?: string;
  isProduction?: boolean;
  trustProxy?: number;
  adminSecret?: string;
  rateLimitEnabled?: boolean;
  metadataFetchDependencies?: MetadataFetchDependencies;
};

export async function buildApp({
  database,
  logger = true,
  blockedHosts = [],
  paymentRuntime,
  frontendOrigin = "http://localhost:3000",
  isProduction = false,
  trustProxy = 0,
  adminSecret,
  rateLimitEnabled = true,
  metadataFetchDependencies,
}: BuildAppOptions) {
  const trustProxyOption =
    trustProxy === 1
      ? (_address: string, hop: number) => hop === 0
      : false;
  const app = Fastify({
    logger: logger
      ? {
          redact: {
            paths: [
              'req.headers["authorization"]',
              'req.headers["x-admin-secret"]',
              'req.headers["x-razorpay-signature"]',
              'req.headers["cookie"]',
              'res.headers["set-cookie"]',
            ],
            censor: "[REDACTED]",
          },
        }
      : false,
    bodyLimit: 64 * 1024,
    trustProxy: trustProxyOption,
    requestIdHeader: false,
  });

  await registerHttpSecurity(app, {
    frontendOrigin,
    isProduction,
    rateLimitEnabled,
  });

  await app.register(rawBody, {
    global: false,
    encoding: false,
    runFirst: true,
  });

  app.get("/health", async () => ({ status: "ok" }));

  await registerListingRoutes(app, database, {
    blockedHosts,
    rateLimitEnabled,
    ...(metadataFetchDependencies ? { metadataFetchDependencies } : {}),
  });
  await registerClickRoutes(app, database);
  await registerPaymentRoutes(app, database, {
    blockedHosts,
    rateLimitEnabled,
    ...(paymentRuntime ? { runtime: paymentRuntime } : {}),
    ...(metadataFetchDependencies ? { metadataFetchDependencies } : {}),
  });
  await registerAdminRoutes(app, database, {
    ...(adminSecret ? { adminSecret } : {}),
    blockedHosts,
    ...(metadataFetchDependencies ? { metadataFetchDependencies } : {}),
  });

  app.setNotFoundHandler(async (request, reply) => {
    return reply.status(404).send({
      error: {
        code: "NOT_FOUND",
        message: "Route not found.",
        requestId: request.id,
      },
    });
  });

  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof AppError) {
      request.log.warn(
        { errorCode: error.code, statusCode: error.statusCode },
        "Request rejected",
      );
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          requestId: request.id,
        },
      });
    }

    if (
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      error.statusCode === 400
    ) {
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "The request body is invalid.",
          requestId: request.id,
        },
      });
    }

    if (
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      error.statusCode === 413
    ) {
      return reply.status(413).send({
        error: {
          code: "INVALID_REQUEST",
          message: "The request body is too large.",
          requestId: request.id,
        },
      });
    }

    request.log.error({ error }, "Unhandled request error");
    return reply.status(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
        requestId: request.id,
      },
    });
  });

  return app;
}
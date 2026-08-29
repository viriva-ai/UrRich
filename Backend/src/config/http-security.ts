import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyRequest } from "fastify";

import { AppError } from "../utils/errors.js";

type HttpSecurityOptions = {
  frontendOrigin: string;
  isProduction: boolean;
  rateLimitEnabled: boolean;
};

export async function registerHttpSecurity(
  app: FastifyInstance,
  options: HttpSecurityOptions,
): Promise<void> {
  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "same-site" },
  });

  await app.register(cors, {
    origin: [options.frontendOrigin],
    methods: ["GET", "POST", "PATCH"],
    allowedHeaders: [
      "content-type",
      "x-admin-secret",
      "x-razorpay-signature",
      "x-razorpay-event-id",
    ],
    credentials: false,
    maxAge: 600,
  });

  await app.register(rateLimit, {
    global: true,
    max: 30,
    timeWindow: "1 minute",
    hook: "onRequest",
    keyGenerator: (request: FastifyRequest) => request.ip,
    allowList: (request: FastifyRequest) =>
      !options.rateLimitEnabled ||
      (!request.url.startsWith("/v1/admin/") &&
        !request.url.startsWith("/v1/checkout/") &&
        !request.url.startsWith("/v1/listings/preview")),
    errorResponseBuilder: () =>
      new AppError(
        429,
        "RATE_LIMITED",
        "Too many requests. Try again later.",
      ),
  });

  if (options.isProduction) {
    app.addHook("onRequest", async (request) => {
      if (request.url === "/health") {
        return;
      }
      const forwardedProtocol = request.headers["x-forwarded-proto"];
      const protocol = Array.isArray(forwardedProtocol)
        ? forwardedProtocol[0]
        : forwardedProtocol?.split(",")[0]?.trim();
      if (protocol !== "https") {
        throw new AppError(
          400,
          "INVALID_REQUEST",
          "HTTPS is required.",
        );
      }
    });
  }
}
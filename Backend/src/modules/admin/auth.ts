import { createHash, timingSafeEqual } from "node:crypto";

import type { FastifyRequest } from "fastify";

import { AppError } from "../../utils/errors.js";

export function requireAdmin(
  request: FastifyRequest,
  expectedSecret: string | undefined,
): void {
  const providedSecret = request.headers["x-admin-secret"];
  if (
    typeof providedSecret !== "string" ||
    !expectedSecret ||
    !secretsEqual(providedSecret, expectedSecret)
  ) {
    throw new AppError(401, "UNAUTHORIZED", "Admin authorization failed.");
  }
}

export function secretsEqual(provided: string, expected: string): boolean {
  const providedHash = createHash("sha256").update(provided).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(providedHash, expectedHash);
}
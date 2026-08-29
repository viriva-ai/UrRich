import { z } from "zod";

import { AppError } from "../../utils/errors.js";

export const paginationSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
  })
  .strict();

export const slugParamsSchema = z
  .object({
    slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  })
  .strict();

export const metadataPreviewRequestSchema = z
  .object({ destination: z.string().trim().min(1).max(2_048) })
  .strict();

export function parseRequest<T>(
  schema: z.ZodType<T>,
  value: unknown,
): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError(400, "INVALID_REQUEST", "The request is invalid.");
  }

  return result.data;
}
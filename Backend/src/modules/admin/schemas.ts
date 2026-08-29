import { z } from "zod";

import { isCategoryName, type CategoryName } from "../../config/categories.js";

const plainText = (maximumLength: number) =>
  z
    .string()
    .trim()
    .max(maximumLength)
    .refine(
      (value) =>
        !Array.from(value).some((character) => {
          const codePoint = character.codePointAt(0) ?? 0;
          return codePoint <= 31 || codePoint === 127;
        }),
      "Control characters are not allowed.",
    );

const optionalHttpsUrl = z
  .string()
  .trim()
  .max(2_048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        Boolean(url.hostname)
      );
    } catch {
      return false;
    }
  }, "Use a credential-free HTTPS URL.")
  .nullable();

export const adminListingParamsSchema = z
  .object({ id: z.uuid() })
  .strict();

export const adminMetadataSchema = z
  .object({
    title: plainText(80).min(1).optional(),
    tagline: plainText(160).nullable().optional(),
    category: z
      .string()
      .trim()
      .refine(isCategoryName)
      .transform((value) => value as CategoryName)
      .optional(),
    imageUrl: optionalHttpsUrl.optional(),
    faviconUrl: optionalHttpsUrl.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.tagline !== undefined ||
      value.category !== undefined ||
      value.imageUrl !== undefined ||
      value.faviconUrl !== undefined,
    "At least one metadata field is required.",
  );

export type AdminMetadataInput = z.infer<typeof adminMetadataSchema>;
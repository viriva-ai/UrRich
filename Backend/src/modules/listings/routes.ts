import type { FastifyInstance } from "fastify";

import { getCategoryBySlug } from "../../config/categories.js";
import type { Database } from "../../db/connection.js";
import { AppError } from "../../utils/errors.js";
import type { MetadataFetchDependencies } from "./metadata-fetcher.js";
import { getListingMetadataPreview } from "./metadata-preview.js";
import {
  getAllTimeBoard,
  getCategoryCounts,
  getListingBySlug,
  getTodayBoard,
} from "./queries.js";
import {
  metadataPreviewRequestSchema,
  paginationSchema,
  parseRequest,
  slugParamsSchema,
} from "./schemas.js";

export async function registerListingRoutes(
  app: FastifyInstance,
  database: Database,
  options: {
    blockedHosts: readonly string[];
    rateLimitEnabled: boolean;
    metadataFetchDependencies?: MetadataFetchDependencies;
  },
): Promise<void> {
  app.post(
    "/v1/listings/preview",
    {
      config: {
        rateLimit: options.rateLimitEnabled
          ? { max: 10, timeWindow: "1 minute" }
          : false,
      },
    },
    async (request) => {
      const body = parseRequest(metadataPreviewRequestSchema, request.body);
      const preview = await getListingMetadataPreview(
        database,
        body.destination,
        options.blockedHosts,
        options.metadataFetchDependencies,
      );
      return { preview };
    },
  );

  app.get("/v1/board", async (request) => {
    const pagination = parseRequest(paginationSchema, request.query);
    const items = await getAllTimeBoard(database, pagination);
    return { items, pagination };
  });

  app.get("/v1/board/today", async (request) => {
    const pagination = parseRequest(paginationSchema, request.query);
    const items = await getTodayBoard(database, pagination);
    return {
      items,
      window: "rolling_24_hours",
      pagination,
    };
  });

  app.get("/v1/categories", async () => ({
    items: await getCategoryCounts(database),
  }));

  app.get("/v1/category/:slug", async (request) => {
    const params = parseRequest(slugParamsSchema, request.params);
    const category = getCategoryBySlug(params.slug);
    if (!category) {
      throw new AppError(404, "NOT_FOUND", "Category not found.");
    }

    const pagination = parseRequest(paginationSchema, request.query);
    const items = await getAllTimeBoard(database, pagination, category.name);
    return { category, items, pagination };
  });

  app.get("/v1/listings/:slug", async (request) => {
    const params = parseRequest(slugParamsSchema, request.params);
    const listing = await getListingBySlug(database, params.slug);
    if (!listing) {
      throw new AppError(404, "NOT_FOUND", "Listing not found.");
    }

    return { listing };
  });
}
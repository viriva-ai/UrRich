import type {
  FastifyInstance,
  FastifyRequest,
} from "fastify";

import type { Database } from "../../db/connection.js";
import type { MetadataFetchDependencies } from "../listings/metadata-fetcher.js";
import { parseRequest } from "../listings/schemas.js";
import { requireAdmin } from "./auth.js";
import {
  adminListingParamsSchema,
  adminMetadataSchema,
} from "./schemas.js";
import {
  hideListing,
  restoreListing,
  updateListingMetadata,
} from "./service.js";

type AdminRouteOptions = {
  adminSecret?: string;
  blockedHosts: readonly string[];
  metadataFetchDependencies?: MetadataFetchDependencies;
};

export async function registerAdminRoutes(
  app: FastifyInstance,
  database: Database,
  options: AdminRouteOptions,
): Promise<void> {
  const preHandler = async (request: FastifyRequest) => {
    requireAdmin(request, options.adminSecret);
  };

  app.post(
    "/v1/admin/listings/:id/hide",
    { preHandler },
    async (request) => {
      const { id } = parseRequest(adminListingParamsSchema, request.params);
      return hideListing(database, id);
    },
  );

  app.post(
    "/v1/admin/listings/:id/restore",
    { preHandler },
    async (request) => {
      const { id } = parseRequest(adminListingParamsSchema, request.params);
      return restoreListing(database, id);
    },
  );

  app.patch(
    "/v1/admin/listings/:id",
    { preHandler },
    async (request) => {
      const { id } = parseRequest(adminListingParamsSchema, request.params);
      const body = parseRequest(adminMetadataSchema, request.body);
      return updateListingMetadata(
        database,
        id,
        body,
        options.blockedHosts,
        options.metadataFetchDependencies,
      );
    },
  );
}
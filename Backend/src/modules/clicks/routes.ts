import type { FastifyInstance } from "fastify";

import type { Database } from "../../db/connection.js";
import { parseRequest, slugParamsSchema } from "../listings/schemas.js";
import { recordClickAndGetDestination } from "./service.js";

export async function registerClickRoutes(
  app: FastifyInstance,
  database: Database,
): Promise<void> {
  app.get("/v1/out/:slug", async (request, reply) => {
    const { slug } = parseRequest(slugParamsSchema, request.params);
    const destination = await recordClickAndGetDestination(database, slug);
    return reply.code(302).header("location", destination).send();
  });
}
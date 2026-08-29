import "dotenv/config";

import { fileURLToPath } from "node:url";

import { migrate } from "drizzle-orm/postgres-js/migrator";

import { loadEnvironment } from "../config/env.js";
import { createDatabaseConnection } from "./connection.js";

const environment = loadEnvironment();
const connection = createDatabaseConnection(environment.DATABASE_URL, 1);
const migrationsFolder = fileURLToPath(
  new URL("../../drizzle", import.meta.url),
);

try {
  await migrate(connection.db, { migrationsFolder });
  console.log("Database migrations completed.");
} finally {
  await connection.client.end();
}
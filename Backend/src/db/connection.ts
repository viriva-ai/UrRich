import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";

import * as schema from "./schema/index.js";

export type Database = PostgresJsDatabase<typeof schema>;

export type DatabaseConnection = {
  db: Database;
  client: Sql;
};

export function createDatabaseConnection(
  databaseUrl: string,
  maxConnections = 10,
): DatabaseConnection {
  const client = postgres(databaseUrl, {
    max: maxConnections,
    prepare: false,
  });

  return {
    db: drizzle(client, { schema }),
    client,
  };
}
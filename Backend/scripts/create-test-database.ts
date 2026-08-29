import "dotenv/config";

import { ensureDatabase } from "./database-admin.js";

const adminUrl =
  process.env.POSTGRES_ADMIN_URL ??
  "postgresql://payrank:payrank_local@localhost:5432/postgres";
const databaseName = process.env.TEST_DATABASE_NAME ?? "payrank_test";

const result = await ensureDatabase(adminUrl, databaseName);
console.log(
  result === "created"
    ? `Created local test database: ${databaseName}`
    : `Local test database already exists: ${databaseName}`,
);
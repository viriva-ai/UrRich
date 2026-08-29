import postgres from "postgres";

const DATABASE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;

export async function ensureDatabase(
  adminUrl: string,
  databaseName: string,
): Promise<"created" | "existing"> {
  assertDatabaseName(databaseName);
  const client = postgres(adminUrl, { max: 1, prepare: false });

  try {
    const [result] = await client<{ exists: boolean }[]>`
      SELECT EXISTS(
        SELECT 1 FROM pg_database WHERE datname = ${databaseName}
      ) AS exists
    `;
    if (result?.exists) {
      return "existing";
    }

    await client.unsafe(`CREATE DATABASE "${databaseName}"`);
    return "created";
  } finally {
    await client.end();
  }
}

export function selectDatabase(
  connectionUrl: string,
  databaseName: string,
): string {
  assertDatabaseName(databaseName);
  const url = new URL(connectionUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

function assertDatabaseName(databaseName: string): void {
  if (!DATABASE_NAME_PATTERN.test(databaseName)) {
    throw new Error("Database name contains unsupported characters.");
  }
}
import "dotenv/config";

import { buildApp } from "./app.js";
import {
  getRazorpayCredentials,
  loadEnvironment,
  parseBlockedHosts,
} from "./config/env.js";
import { createDatabaseConnection } from "./db/connection.js";
import { HttpRazorpayGateway } from "./modules/payments/razorpay.js";

const environment = loadEnvironment();
const connection = createDatabaseConnection(environment.DATABASE_URL);
const razorpayCredentials = getRazorpayCredentials(environment);
const app = await buildApp({
  database: connection.db,
  frontendOrigin: environment.FRONTEND_ORIGIN,
  isProduction: environment.NODE_ENV === "production",
  trustProxy: environment.TRUST_PROXY,
  ...(environment.ADMIN_SECRET ? { adminSecret: environment.ADMIN_SECRET } : {}),
  blockedHosts: parseBlockedHosts(environment.BLOCKED_HOSTS),
  ...(razorpayCredentials
    ? {
        paymentRuntime: {
          gateway: new HttpRazorpayGateway(
            razorpayCredentials.keyId,
            razorpayCredentials.keySecret,
          ),
          publicKeyId: razorpayCredentials.keyId,
          webhookSecret: razorpayCredentials.webhookSecret,
        },
      }
    : {}),
});

app.addHook("onClose", async () => {
  await connection.client.end();
});

let isShuttingDown = false;
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  app.log.info({ signal }, "Shutting down");
  try {
    await app.close();
  } catch (error) {
    app.log.error(error, "Graceful shutdown failed");
    process.exitCode = 1;
  }
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void shutdown(signal));
}

try {
  await app.listen({
    host: environment.HOST,
    port: environment.PORT,
  });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
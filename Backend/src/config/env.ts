import { z } from "zod";

const LOCAL_DATABASE_URL =
  "postgresql://payrank:payrank_local@localhost:5432/payrank";

const optionalCredential = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().min(8).optional(),
);

const optionalAdminSecret = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().min(32).optional(),
);

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4_000),
  DATABASE_URL: z.string().url().optional(),
  FRONTEND_ORIGIN: z.string().url().default("http://localhost:3000"),
  BLOCKED_HOSTS: z.string().default(""),
  RAZORPAY_KEY_ID: optionalCredential,
  RAZORPAY_KEY_SECRET: optionalCredential,
  RAZORPAY_WEBHOOK_SECRET: optionalCredential,
  ADMIN_SECRET: optionalAdminSecret,
  TRUST_PROXY: z.coerce.number().int().min(0).max(2).default(0),
});

export type AppEnvironment = Omit<
  z.infer<typeof environmentSchema>,
  "DATABASE_URL"
> & {
  DATABASE_URL: string;
};

export type RazorpayCredentials = {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
};

export function loadEnvironment(
  source: NodeJS.ProcessEnv = process.env,
): AppEnvironment {
  const result = environmentSchema.safeParse(source);

  if (!result.success) {
    const fields = result.error.issues
      .map((issue) => issue.path.join(".") || "environment")
      .join(", ");
    throw new Error(`Invalid environment configuration: ${fields}`);
  }

  if (result.data.NODE_ENV === "production" && !result.data.DATABASE_URL) {
    throw new Error("Invalid environment configuration: DATABASE_URL");
  }

  const credentialValues = [
    result.data.RAZORPAY_KEY_ID,
    result.data.RAZORPAY_KEY_SECRET,
    result.data.RAZORPAY_WEBHOOK_SECRET,
  ];
  const configuredCredentialCount = credentialValues.filter(Boolean).length;
  if (configuredCredentialCount > 0 && configuredCredentialCount < 3) {
    throw new Error(
      "Invalid environment configuration: all Razorpay credentials are required together",
    );
  }

  if (result.data.NODE_ENV === "production" && configuredCredentialCount !== 3) {
    throw new Error(
      "Invalid environment configuration: Razorpay credentials are required in production",
    );
  }

  if (result.data.NODE_ENV === "production" && !result.data.ADMIN_SECRET) {
    throw new Error(
      "Invalid environment configuration: ADMIN_SECRET is required in production",
    );
  }

  if (
    result.data.NODE_ENV === "production" &&
    new URL(result.data.FRONTEND_ORIGIN).protocol !== "https:"
  ) {
    throw new Error(
      "Invalid environment configuration: FRONTEND_ORIGIN must use HTTPS in production",
    );
  }

  if (
    result.data.NODE_ENV === "production" &&
    new Set([
      result.data.RAZORPAY_KEY_SECRET,
      result.data.RAZORPAY_WEBHOOK_SECRET,
      result.data.ADMIN_SECRET,
    ]).size !== 3
  ) {
    throw new Error(
      "Invalid environment configuration: server secrets must be distinct",
    );
  }

  if (result.data.NODE_ENV === "production" && result.data.TRUST_PROXY !== 1) {
    throw new Error(
      "Invalid environment configuration: TRUST_PROXY must be 1 behind the AWS ALB",
    );
  }

  return {
    ...result.data,
    DATABASE_URL: result.data.DATABASE_URL ?? LOCAL_DATABASE_URL,
  };
}

export function getRazorpayCredentials(
  environment: AppEnvironment,
): RazorpayCredentials | undefined {
  if (
    !environment.RAZORPAY_KEY_ID ||
    !environment.RAZORPAY_KEY_SECRET ||
    !environment.RAZORPAY_WEBHOOK_SECRET
  ) {
    return undefined;
  }

  return {
    keyId: environment.RAZORPAY_KEY_ID,
    keySecret: environment.RAZORPAY_KEY_SECRET,
    webhookSecret: environment.RAZORPAY_WEBHOOK_SECRET,
  };
}

export function parseBlockedHosts(value: string): string[] {
  return value
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}
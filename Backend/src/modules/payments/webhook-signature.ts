import { createHmac, timingSafeEqual } from "node:crypto";

export function createWebhookSignature(
  rawBody: Buffer | string,
  webhookSecret: string,
): string {
  return createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
}

export function verifyWebhookSignature(
  rawBody: Buffer,
  receivedSignature: string,
  webhookSecret: string,
): boolean {
  if (!/^[a-f0-9]{64}$/i.test(receivedSignature)) {
    return false;
  }

  const expected = Buffer.from(
    createWebhookSignature(rawBody, webhookSecret),
    "hex",
  );
  const received = Buffer.from(receivedSignature, "hex");
  return timingSafeEqual(expected, received);
}
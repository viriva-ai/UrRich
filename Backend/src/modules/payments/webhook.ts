import { and, eq, ne, sql } from "drizzle-orm";

import type { Database } from "../../db/connection.js";
import { listings, payments, webhookEvents } from "../../db/schema/index.js";
import { AppError } from "../../utils/errors.js";
import { RazorpayGatewayError, type RazorpayPayment } from "./razorpay.js";
import type { PaymentRuntime } from "./runtime.js";
import type { RazorpayWebhook } from "./schemas.js";

type WebhookResult = {
  outcome: "captured" | "duplicate" | "failed" | "ignored";
};

export async function processRazorpayWebhook(
  database: Database,
  runtime: PaymentRuntime,
  webhook: RazorpayWebhook,
  eventId?: string,
): Promise<WebhookResult> {
  const webhookPayment = webhook.payload?.payment.entity;
  const existingEventStatus = await registerWebhookEvent(
    database,
    eventId,
    webhook.event,
    webhookPayment?.order_id,
    webhookPayment?.id,
  );
  if (
    existingEventStatus === "processed" ||
    existingEventStatus === "ignored"
  ) {
    return { outcome: "duplicate" };
  }

  if (!webhook.event.startsWith("payment.") || !webhookPayment) {
    await markWebhookEvent(database, eventId, "ignored");
    return { outcome: "ignored" };
  }

  if (webhook.event === "payment.failed") {
    await database
      .update(payments)
      .set({ status: "failed", updatedAt: new Date() })
      .where(
        and(
          eq(payments.razorpayOrderId, webhookPayment.order_id),
          ne(payments.status, "captured"),
        ),
      );
    await markWebhookEvent(database, eventId, "processed");
    return { outcome: "failed" };
  }

  if (webhook.event !== "payment.captured") {
    await markWebhookEvent(database, eventId, "ignored");
    return { outcome: "ignored" };
  }

  const [localPayment] = await database
    .select()
    .from(payments)
    .where(eq(payments.razorpayOrderId, webhookPayment.order_id))
    .limit(1);
  if (!localPayment) {
    await markWebhookEvent(database, eventId, "ignored");
    return { outcome: "ignored" };
  }

  if (localPayment.status === "captured") {
    if (localPayment.razorpayPaymentId !== webhookPayment.id) {
      await markWebhookEvent(database, eventId, "failed");
      throw verificationFailure(
        "The Razorpay order was already fulfilled by a different payment.",
      );
    }
    await markWebhookEvent(database, eventId, "processed");
    return { outcome: "duplicate" };
  }

  let verifiedPayment: RazorpayPayment;
  try {
    verifiedPayment = await runtime.gateway.fetchPayment(webhookPayment.id);
  } catch (error) {
    await markWebhookEvent(database, eventId, "failed");
    if (error instanceof RazorpayGatewayError && error.retryable) {
      throw new AppError(
        503,
        "PAYMENT_GATEWAY_UNAVAILABLE",
        "Razorpay verification is temporarily unavailable.",
      );
    }
    throw verificationFailure("Razorpay returned an invalid payment.");
  }

  try {
    verifyPaymentMatchesIntent(
      verifiedPayment,
      webhookPayment.id,
      webhookPayment.order_id,
      localPayment.expectedChargePaise,
    );
  } catch (error) {
    await markWebhookEvent(database, eventId, "failed");
    throw error;
  }

  const capturedAt = webhook.created_at
    ? new Date(webhook.created_at * 1_000)
    : verifiedPayment.createdAt;
  let outcome: "captured" | "duplicate";
  try {
    outcome = await fulfillCapturedPayment(
      database,
      verifiedPayment,
      capturedAt,
    );
  } catch (error) {
    await markWebhookEvent(database, eventId, "failed");
    throw error;
  }
  await markWebhookEvent(database, eventId, "processed");
  return { outcome };
}

function verifyPaymentMatchesIntent(
  payment: RazorpayPayment,
  webhookPaymentId: string,
  localOrderId: string,
  expectedChargePaise: number,
): void {
  if (
    payment.id !== webhookPaymentId ||
    payment.status !== "captured" ||
    !payment.captured ||
    payment.currency !== "INR" ||
    payment.amountPaise !== expectedChargePaise ||
    payment.orderId !== localOrderId
  ) {
    throw verificationFailure(
      "The captured payment did not match the local checkout intent.",
    );
  }
}

async function fulfillCapturedPayment(
  database: Database,
  verifiedPayment: RazorpayPayment,
  capturedAt: Date,
): Promise<"captured" | "duplicate"> {
  return database.transaction(async (transaction) => {
    const [localPayment] = await transaction
      .select()
      .from(payments)
      .where(eq(payments.razorpayOrderId, verifiedPayment.orderId))
      .for("update")
      .limit(1);
    if (!localPayment) {
      throw verificationFailure("The local checkout intent was not found.");
    }

    if (localPayment.status === "captured") {
      if (localPayment.razorpayPaymentId !== verifiedPayment.id) {
        throw verificationFailure(
          "The local order was already fulfilled by another payment.",
        );
      }
      return "duplicate";
    }

    if (
      localPayment.expectedChargePaise !== verifiedPayment.amountPaise ||
      localPayment.currency !== verifiedPayment.currency
    ) {
      throw verificationFailure(
        "The local checkout changed before fulfillment.",
      );
    }

    const [duplicatePayment] = await transaction
      .select({ id: payments.id })
      .from(payments)
      .where(eq(payments.razorpayPaymentId, verifiedPayment.id))
      .limit(1);
    if (duplicatePayment && duplicatePayment.id !== localPayment.id) {
      throw verificationFailure(
        "The Razorpay payment already fulfilled another checkout.",
      );
    }

    const [listing] = await transaction
      .select()
      .from(listings)
      .where(eq(listings.id, localPayment.listingId))
      .for("update")
      .limit(1);
    if (!listing) {
      throw verificationFailure("The target listing was not found.");
    }

    await transaction
      .update(payments)
      .set({
        razorpayPaymentId: verifiedPayment.id,
        status: "captured",
        capturedAt,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, localPayment.id));

    await transaction
      .update(listings)
      .set({
        lifetimeTotalPaise: sql`${listings.lifetimeTotalPaise} + ${verifiedPayment.amountPaise}`,
        firstCapturedAt: listing.firstCapturedAt ?? capturedAt,
        status: listing.status === "pending" ? "live" : listing.status,
        updatedAt: new Date(),
      })
      .where(eq(listings.id, listing.id));

    return "captured";
  });
}

async function registerWebhookEvent(
  database: Database,
  eventId: string | undefined,
  eventType: string,
  orderId: string | undefined,
  paymentId: string | undefined,
) {
  if (!eventId) {
    return undefined;
  }

  const [inserted] = await database
    .insert(webhookEvents)
    .values({
      razorpayEventId: eventId,
      eventType,
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
    })
    .onConflictDoNothing({ target: webhookEvents.razorpayEventId })
    .returning({ status: webhookEvents.status });
  if (inserted) {
    return inserted.status;
  }

  const [existing] = await database
    .select({ status: webhookEvents.status })
    .from(webhookEvents)
    .where(eq(webhookEvents.razorpayEventId, eventId))
    .limit(1);
  return existing?.status;
}

async function markWebhookEvent(
  database: Database,
  eventId: string | undefined,
  status: "processed" | "ignored" | "failed",
): Promise<void> {
  if (!eventId) {
    return;
  }

  await database
    .update(webhookEvents)
    .set({ status, processedAt: new Date() })
    .where(eq(webhookEvents.razorpayEventId, eventId));
}

function verificationFailure(message: string): AppError {
  return new AppError(422, "PAYMENT_VERIFICATION_FAILED", message);
}
import { eq } from "drizzle-orm";

import type { Database } from "../../db/connection.js";
import { listings, payments } from "../../db/schema/index.js";
import { AppError } from "../../utils/errors.js";

export async function getPublicPaymentStatus(
  database: Database,
  orderId: string,
) {
  const [result] = await database
    .select({
      status: payments.status,
      listingSlug: listings.slug,
    })
    .from(payments)
    .innerJoin(listings, eq(listings.id, payments.listingId))
    .where(eq(payments.razorpayOrderId, orderId))
    .limit(1);
  if (!result) {
    throw new AppError(404, "NOT_FOUND", "Payment order not found.");
  }

  const publicStatus = result.status === "expired" ? "failed" : result.status;

  return {
    orderId,
    status: publicStatus,
    ...(publicStatus === "captured"
      ? { listingSlug: result.listingSlug }
      : {}),
  };
}
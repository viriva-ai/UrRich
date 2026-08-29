export type PublicErrorCode =
  | "INVALID_REQUEST"
  | "INVALID_LISTING"
  | "BLOCKED_DESTINATION"
  | "LISTING_UNAVAILABLE"
  | "METADATA_UNAVAILABLE"
  | "TARGET_TOO_LOW"
  | "IDEMPOTENCY_CONFLICT"
  | "CHECKOUT_IN_PROGRESS"
  | "PAYMENTS_NOT_CONFIGURED"
  | "PAYMENT_GATEWAY_UNAVAILABLE"
  | "PAYMENT_VERIFICATION_FAILED"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: PublicErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}
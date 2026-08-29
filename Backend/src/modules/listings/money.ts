import {
  MIN_NEW_LISTING_PAISE,
  MIN_RAISE_PAISE,
  TAKE_NUMBER_ONE_GAP_PAISE,
} from "../../config/money.js";

export type MoneyRuleErrorCode = "INVALID_PAISE" | "TARGET_TOO_LOW";

export class MoneyRuleError extends Error {
  constructor(
    public readonly code: MoneyRuleErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "MoneyRuleError";
  }
}

type CheckoutChargeInput = {
  currentTotalPaise: number;
  requestedTargetTotalPaise: number;
  isNewListing: boolean;
};

function requirePaise(value: number, fieldName: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new MoneyRuleError(
      "INVALID_PAISE",
      `${fieldName} must be a non-negative safe integer in paise.`,
    );
  }
}

function checkedAdd(left: number, right: number): number {
  const result = left + right;
  requirePaise(result, "Calculated amount");
  return result;
}

export function calculateCheckoutCharge({
  currentTotalPaise,
  requestedTargetTotalPaise,
  isNewListing,
}: CheckoutChargeInput): number {
  requirePaise(currentTotalPaise, "Current total");
  requirePaise(requestedTargetTotalPaise, "Requested target total");

  if (isNewListing) {
    if (currentTotalPaise !== 0) {
      throw new MoneyRuleError(
        "INVALID_PAISE",
        "A new listing cannot already have a captured total.",
      );
    }

    if (requestedTargetTotalPaise < MIN_NEW_LISTING_PAISE) {
      throw new MoneyRuleError(
        "TARGET_TOO_LOW",
        `A new listing target must be at least ${MIN_NEW_LISTING_PAISE} paise.`,
      );
    }

    return requestedTargetTotalPaise;
  }

  const minimumTarget = checkedAdd(currentTotalPaise, MIN_RAISE_PAISE);
  if (requestedTargetTotalPaise < minimumTarget) {
    throw new MoneyRuleError(
      "TARGET_TOO_LOW",
      `An existing listing target must be at least ${minimumTarget} paise.`,
    );
  }

  return requestedTargetTotalPaise - currentTotalPaise;
}

export function calculateTakeNumberOneTarget(leaderTotalPaise: number): number {
  requirePaise(leaderTotalPaise, "Leader total");
  return checkedAdd(leaderTotalPaise, TAKE_NUMBER_ONE_GAP_PAISE);
}
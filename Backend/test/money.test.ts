import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  calculateCheckoutCharge,
  calculateTakeNumberOneTarget,
  MoneyRuleError,
} from "../src/modules/listings/money.js";

describe("calculateCheckoutCharge", () => {
  it("charges the full target for a new listing at the minimum", () => {
    assert.equal(
      calculateCheckoutCharge({
        currentTotalPaise: 0,
        requestedTargetTotalPaise: 50_000,
        isNewListing: true,
      }),
      50_000,
    );
  });

  it("rejects a new listing below the minimum", () => {
    assert.throws(
      () =>
      calculateCheckoutCharge({
        currentTotalPaise: 0,
        requestedTargetTotalPaise: 49_999,
        isNewListing: true,
      }),
      MoneyRuleError,
    );
  });

  it("charges only the difference for an existing listing", () => {
    assert.equal(
      calculateCheckoutCharge({
        currentTotalPaise: 125_000,
        requestedTargetTotalPaise: 200_000,
        isNewListing: false,
      }),
      75_000,
    );
  });

  it("requires an existing listing to raise by at least 100 rupees", () => {
    assert.throws(
      () =>
        calculateCheckoutCharge({
          currentTotalPaise: 125_000,
          requestedTargetTotalPaise: 134_999,
          isNewListing: false,
        }),
      /at least 135000 paise/,
    );
  });

  for (const requestedTargetTotalPaise of [
    1.5,
    -1,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    it(`rejects invalid paise value ${requestedTargetTotalPaise}`, () => {
      assert.throws(
        () =>
        calculateCheckoutCharge({
          currentTotalPaise: 0,
          requestedTargetTotalPaise,
          isNewListing: true,
        }),
        /safe integer/,
      );
    });
  }
});

describe("calculateTakeNumberOneTarget", () => {
  it("adds the configured 500 rupee gap", () => {
    assert.equal(calculateTakeNumberOneTarget(1_000_000), 1_050_000);
  });

  it("rejects unsafe integer overflow", () => {
    assert.throws(
      () => calculateTakeNumberOneTarget(Number.MAX_SAFE_INTEGER),
      /safe integer/,
    );
  });
});
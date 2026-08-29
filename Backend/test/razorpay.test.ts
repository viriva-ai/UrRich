import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  HttpRazorpayGateway,
  RazorpayGatewayError,
} from "../src/modules/payments/razorpay.js";

describe("HttpRazorpayGateway", () => {
  it("creates an INR order using integer paise and Basic auth", async () => {
    let capturedRequest: Request | undefined;
    const gateway = new HttpRazorpayGateway(
      "rzp_test_public",
      "server-secret",
      async (input, init) => {
        capturedRequest = new Request(input, init);
        return Response.json({
          id: "order_test_1",
          amount: 75_000,
          currency: "INR",
          status: "created",
        });
      },
    );

    const order = await gateway.createOrder({
      amountPaise: 75_000,
      receipt: "ptr_123",
      localPaymentId: "00000000-0000-4000-8000-000000000001",
    });

    assert.deepEqual(order, {
      id: "order_test_1",
      amountPaise: 75_000,
      currency: "INR",
      status: "created",
    });
    assert.equal(capturedRequest?.url, "https://api.razorpay.com/v1/orders");
    assert.match(capturedRequest?.headers.get("authorization") ?? "", /^Basic /);
    assert.deepEqual(await capturedRequest?.json(), {
      amount: 75_000,
      currency: "INR",
      receipt: "ptr_123",
      notes: {
        local_payment_id: "00000000-0000-4000-8000-000000000001",
      },
    });
  });

  it("maps the server-fetched payment fields used for fulfillment", async () => {
    const gateway = new HttpRazorpayGateway("key", "secret", async () =>
      Response.json({
        id: "pay_test_1",
        order_id: "order_test_1",
        amount: 50_000,
        currency: "INR",
        status: "captured",
        captured: true,
        created_at: 1_700_000_000,
      }),
    );

    const payment = await gateway.fetchPayment("pay_test_1");
    assert.equal(payment.id, "pay_test_1");
    assert.equal(payment.orderId, "order_test_1");
    assert.equal(payment.amountPaise, 50_000);
    assert.equal(payment.currency, "INR");
    assert.equal(payment.status, "captured");
    assert.equal(payment.captured, true);
    assert.equal(payment.createdAt.toISOString(), "2023-11-14T22:13:20.000Z");
  });

  it("recovers exactly one order by its deterministic receipt", async () => {
    let requestUrl = "";
    const gateway = new HttpRazorpayGateway("key", "secret", async (input) => {
      requestUrl = input.toString();
      return Response.json({
        entity: "collection",
        items: [
          {
            id: "order_recovered",
            amount: 50_000,
            currency: "INR",
            status: "created",
            receipt: "ptr_receipt",
          },
        ],
      });
    });

    const order = await gateway.findOrderByReceipt("ptr_receipt");
    assert.equal(
      requestUrl,
      "https://api.razorpay.com/v1/orders?receipt=ptr_receipt&count=10",
    );
    assert.deepEqual(order, {
      id: "order_recovered",
      amountPaise: 50_000,
      currency: "INR",
      status: "created",
    });
  });

  it("marks timeouts and provider failures as retryable", async () => {
    const timeoutGateway = new HttpRazorpayGateway("key", "secret", async () => {
      throw new TypeError("network unavailable");
    });
    await assert.rejects(
      timeoutGateway.fetchPayment("pay_test_1"),
      (error: unknown) =>
        error instanceof RazorpayGatewayError && error.retryable,
    );

    const providerGateway = new HttpRazorpayGateway("key", "secret", async () =>
      new Response(null, { status: 503 }),
    );
    await assert.rejects(
      providerGateway.fetchPayment("pay_test_1"),
      (error: unknown) =>
        error instanceof RazorpayGatewayError && error.retryable,
    );
  });

  it("rejects malformed provider responses", async () => {
    const gateway = new HttpRazorpayGateway("key", "secret", async () =>
      Response.json({ id: "pay_missing_fields" }),
    );

    await assert.rejects(
      gateway.fetchPayment("pay_missing_fields"),
      (error: unknown) =>
        error instanceof RazorpayGatewayError && !error.retryable,
    );
  });
});
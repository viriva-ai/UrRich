import { z } from "zod";

const RAZORPAY_API_BASE_URL = "https://api.razorpay.com/v1/";
const RAZORPAY_TIMEOUT_MS = 5_000;

const razorpayOrderSchema = z.object({
  id: z.string().min(1).max(128),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  status: z.string().min(1).max(32),
});

const razorpayPaymentSchema = z.object({
  id: z.string().min(1).max(128),
  order_id: z.string().min(1).max(128),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  status: z.string().min(1).max(32),
  captured: z.boolean(),
  created_at: z.number().int().nonnegative(),
});

const razorpayOrderCollectionSchema = z.object({
  items: z.array(
    razorpayOrderSchema.extend({
      receipt: z.string().max(40),
    }),
  ),
});

export type CreateRazorpayOrderInput = {
  amountPaise: number;
  receipt: string;
  localPaymentId: string;
};

export type RazorpayOrder = {
  id: string;
  amountPaise: number;
  currency: string;
  status: string;
};

export type RazorpayPayment = {
  id: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  status: string;
  captured: boolean;
  createdAt: Date;
};

export interface RazorpayGateway {
  createOrder(input: CreateRazorpayOrderInput): Promise<RazorpayOrder>;
  findOrderByReceipt(receipt: string): Promise<RazorpayOrder | undefined>;
  fetchPayment(paymentId: string): Promise<RazorpayPayment>;
}

export class RazorpayGatewayError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "RazorpayGatewayError";
  }
}

type FetchImplementation = typeof fetch;

export class HttpRazorpayGateway implements RazorpayGateway {
  readonly #authorization: string;

  constructor(
    keyId: string,
    keySecret: string,
    private readonly fetchImplementation: FetchImplementation = fetch,
  ) {
    this.#authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  }

  async createOrder(
    input: CreateRazorpayOrderInput,
  ): Promise<RazorpayOrder> {
    const payload = await this.#request("orders", {
      method: "POST",
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: "INR",
        receipt: input.receipt,
        notes: { local_payment_id: input.localPaymentId },
      }),
    });
    const order = razorpayOrderSchema.safeParse(payload);
    if (!order.success) {
      throw new RazorpayGatewayError(
        "Razorpay returned an invalid order response.",
        false,
      );
    }

    return {
      id: order.data.id,
      amountPaise: order.data.amount,
      currency: order.data.currency,
      status: order.data.status,
    };
  }

  async fetchPayment(paymentId: string): Promise<RazorpayPayment> {
    const payload = await this.#request(
      `payments/${encodeURIComponent(paymentId)}`,
      { method: "GET" },
    );
    const payment = razorpayPaymentSchema.safeParse(payload);
    if (!payment.success) {
      throw new RazorpayGatewayError(
        "Razorpay returned an invalid payment response.",
        false,
      );
    }

    return {
      id: payment.data.id,
      orderId: payment.data.order_id,
      amountPaise: payment.data.amount,
      currency: payment.data.currency,
      status: payment.data.status,
      captured: payment.data.captured,
      createdAt: new Date(payment.data.created_at * 1_000),
    };
  }

  async findOrderByReceipt(receipt: string): Promise<RazorpayOrder | undefined> {
    const query = new URLSearchParams({ receipt, count: "10" });
    const payload = await this.#request(`orders?${query.toString()}`, {
      method: "GET",
    });
    const collection = razorpayOrderCollectionSchema.safeParse(payload);
    if (!collection.success) {
      throw new RazorpayGatewayError(
        "Razorpay returned an invalid order collection.",
        false,
      );
    }

    const exactMatches = collection.data.items.filter(
      (order) => order.receipt === receipt,
    );
    if (exactMatches.length > 1) {
      throw new RazorpayGatewayError(
        "Razorpay returned multiple orders for one receipt.",
        false,
      );
    }

    const order = exactMatches[0];
    return order
      ? {
          id: order.id,
          amountPaise: order.amount,
          currency: order.currency,
          status: order.status,
        }
      : undefined;
  }

  async #request(path: string, init: RequestInit): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImplementation(
        new URL(path, RAZORPAY_API_BASE_URL),
        {
          ...init,
          headers: {
            accept: "application/json",
            authorization: this.#authorization,
            "content-type": "application/json",
          },
          signal: AbortSignal.timeout(RAZORPAY_TIMEOUT_MS),
        },
      );
    } catch {
      throw new RazorpayGatewayError(
        "Razorpay is temporarily unavailable.",
        true,
      );
    }

    if (!response.ok) {
      throw new RazorpayGatewayError(
        "Razorpay rejected the request.",
        response.status === 429 || response.status >= 500,
      );
    }

    try {
      return await response.json();
    } catch {
      throw new RazorpayGatewayError(
        "Razorpay returned an invalid JSON response.",
        false,
      );
    }
  }
}
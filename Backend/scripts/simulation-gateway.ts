import type {
  CreateRazorpayOrderInput,
  RazorpayGateway,
  RazorpayOrder,
  RazorpayPayment,
} from "../src/modules/payments/razorpay.js";
import { RazorpayGatewayError } from "../src/modules/payments/razorpay.js";

type SimulationOrder = CreateRazorpayOrderInput & { id: string };

export class SimulationRazorpayGateway implements RazorpayGateway {
  readonly orders: SimulationOrder[] = [];
  readonly payments = new Map<string, RazorpayPayment>();

  async createOrder(input: CreateRazorpayOrderInput): Promise<RazorpayOrder> {
    const id = `order_SIM${String(this.orders.length + 1).padStart(3, "0")}`;
    this.orders.push({ ...input, id });
    return {
      id,
      amountPaise: input.amountPaise,
      currency: "INR",
      status: "created",
    };
  }

  async findOrderByReceipt(receipt: string): Promise<RazorpayOrder | undefined> {
    const order = this.orders.find((candidate) => candidate.receipt === receipt);
    return order
      ? {
          id: order.id,
          amountPaise: order.amountPaise,
          currency: "INR",
          status: "created",
        }
      : undefined;
  }

  async fetchPayment(paymentId: string): Promise<RazorpayPayment> {
    const payment = this.payments.get(paymentId);
    if (!payment) {
      throw new RazorpayGatewayError(
        `Simulation payment not found: ${paymentId}`,
        false,
      );
    }
    return payment;
  }

  capture(
    paymentId: string,
    orderId: string,
    amountPaise: number,
    capturedAt: Date,
  ): void {
    this.payments.set(paymentId, {
      id: paymentId,
      orderId,
      amountPaise,
      currency: "INR",
      status: "captured",
      captured: true,
      createdAt: capturedAt,
    });
  }
}
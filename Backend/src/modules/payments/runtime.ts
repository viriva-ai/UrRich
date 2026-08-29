import type { RazorpayGateway } from "./razorpay.js";

export type PaymentRuntime = {
  gateway: RazorpayGateway;
  publicKeyId: string;
  webhookSecret: string;
};
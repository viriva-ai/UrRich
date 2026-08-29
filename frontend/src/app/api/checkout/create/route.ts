import { proxyPaymentMutation } from "@/lib/payment-proxy";

export async function POST(request: Request): Promise<Response> {
  return proxyPaymentMutation(request, "/v1/checkout/create");
}
import { proxyPaymentStatus } from "@/lib/payment-proxy";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> },
): Promise<Response> {
  const { orderId } = await params;
  return proxyPaymentStatus(orderId);
}
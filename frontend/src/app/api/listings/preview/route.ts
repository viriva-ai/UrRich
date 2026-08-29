import { proxyListingPreview } from "@/lib/listing-preview-proxy";

export async function POST(request: Request): Promise<Response> {
  return proxyListingPreview(request);
}
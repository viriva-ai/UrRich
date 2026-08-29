import "server-only";

import { getBackendApiUrl, getFrontendMode } from "./board-data";
import { readBoundedUtf8Body } from "./bounded-body";

const MAX_REQUEST_BYTES = 8 * 1_024;
const MAX_RESPONSE_BYTES = 64 * 1_024;

export async function proxyPaymentMutation(
  request: Request,
  path: "/v1/checkout/quote" | "/v1/checkout/create",
): Promise<Response> {
  if (path === "/v1/checkout/create" && getFrontendMode() === "mock") {
    return safeError(
      503,
      "PAYMENTS_NOT_CONFIGURED",
      "Checkout is disabled in local mock mode.",
    );
  }

  const requestBody = await readBoundedUtf8Body(request, MAX_REQUEST_BYTES);
  if (!requestBody.ok && requestBody.reason === "too_large") {
    return safeError(413, "INVALID_REQUEST", "The request is too large.");
  }
  if (!requestBody.ok) {
    return safeError(400, "INVALID_REQUEST", "The request body is invalid.");
  }
  const body = requestBody.text;
  try {
    JSON.parse(body);
  } catch {
    return safeError(400, "INVALID_REQUEST", "The request body is invalid.");
  }

  return proxyToFastify(path, { method: "POST", body });
}

export async function proxyPaymentStatus(orderId: string): Promise<Response> {
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) {
    return safeError(400, "INVALID_REQUEST", "The payment order id is invalid.");
  }
  return proxyToFastify(`/v1/payments/${orderId}`, { method: "GET" });
}

async function proxyToFastify(
  path: string,
  init: { method: "GET" | "POST"; body?: string },
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(getBackendApiUrl(path), {
      method: init.method,
      cache: "no-store",
      headers: {
        accept: "application/json",
        ...(init.body ? { "content-type": "application/json" } : {}),
      },
      ...(init.body ? { body: init.body } : {}),
      signal: AbortSignal.timeout(7_000),
    });
  } catch {
    return safeError(
      502,
      "API_UNAVAILABLE",
      "The payment service is temporarily unavailable.",
    );
  }

  const responseBody = await readBoundedUtf8Body(response, MAX_RESPONSE_BYTES);
  if (!responseBody.ok) {
    return safeError(
      502,
      "API_UNAVAILABLE",
      "The payment service response was invalid.",
    );
  }
  try {
    JSON.parse(responseBody.text);
  } catch {
    return safeError(
      502,
      "API_UNAVAILABLE",
      "The payment service response was invalid.",
    );
  }
  return new Response(responseBody.text, {
    status: response.status,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
    },
  });
}

function safeError(status: number, code: string, message: string): Response {
  return Response.json(
    { error: { code, message } },
    { status, headers: { "cache-control": "no-store" } },
  );
}
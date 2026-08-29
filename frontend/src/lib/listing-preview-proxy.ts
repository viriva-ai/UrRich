import "server-only";

import { isIP } from "node:net";

import { getBackendApiUrl, getFrontendMode } from "./board-data";
import { readBoundedUtf8Body } from "./bounded-body";

const MAX_REQUEST_BYTES = 8 * 1_024;
const MAX_RESPONSE_BYTES = 64 * 1_024;

export async function proxyListingPreview(request: Request): Promise<Response> {
  const requestBody = await readBoundedUtf8Body(request, MAX_REQUEST_BYTES);
  if (!requestBody.ok && requestBody.reason === "too_large") {
    return safeError(413, "INVALID_REQUEST", "The request is too large.");
  }
  if (!requestBody.ok) {
    return safeError(400, "INVALID_REQUEST", "The request body is invalid.");
  }
  const body = requestBody.text;

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(body);
  } catch {
    return safeError(400, "INVALID_REQUEST", "The request body is invalid.");
  }

  if (getFrontendMode() === "mock") {
    return createMockPreview(parsedBody);
  }

  let response: Response;
  try {
    response = await fetch(getBackendApiUrl("/v1/listings/preview"), {
      method: "POST",
      cache: "no-store",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body,
      signal: AbortSignal.timeout(7_000),
    });
  } catch {
    return safeError(
      502,
      "API_UNAVAILABLE",
      "Website details are temporarily unavailable.",
    );
  }

  const responseBody = await readBoundedUtf8Body(response, MAX_RESPONSE_BYTES);
  if (!responseBody.ok) {
    return safeError(
      502,
      "API_UNAVAILABLE",
      "The website preview response was invalid.",
    );
  }
  try {
    JSON.parse(responseBody.text);
  } catch {
    return safeError(
      502,
      "API_UNAVAILABLE",
      "The website preview response was invalid.",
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

function createMockPreview(body: unknown): Response {
  if (
    typeof body !== "object" ||
    body === null ||
    !("destination" in body) ||
    typeof body.destination !== "string"
  ) {
    return safeError(400, "INVALID_REQUEST", "Enter a website URL or X handle.");
  }
  const destination = body.destination.trim();
  if (/^@[a-zA-Z0-9_]{1,15}$/.test(destination)) {
    const handle = destination.toLowerCase();
    return Response.json({
      preview: {
        canonicalUrl: `https://x.com/${handle.slice(1)}`,
        hostname: "x.com",
        title: handle,
        description: "",
        category: null,
        imageUrl: null,
        faviconUrl: null,
        isExistingListing: false,
      },
    });
  }

  let url: URL;
  try {
    url = new URL(destination);
  } catch {
    return safeError(400, "INVALID_LISTING", "Enter a complete HTTPS URL.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !url.hostname ||
    isIP(url.hostname) !== 0
  ) {
    return safeError(400, "INVALID_LISTING", "Enter a public HTTPS URL.");
  }
  url.search = "";
  url.hash = "";
  if (url.pathname !== "/") {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  const hostname = url.hostname.toLowerCase();
  url.hostname = hostname;
  const title = (hostname.replace(/^www\./, "").split(".")[0] || hostname)
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  return Response.json({
    preview: {
      canonicalUrl: url.toString(),
      hostname,
      title: (title || hostname).slice(0, 80),
      description: "A local metadata preview. Production mode extracts the public website details.",
      category: null,
      imageUrl: null,
      faviconUrl: null,
      isExistingListing: false,
    },
  });
}

function safeError(status: number, code: string, message: string): Response {
  return Response.json(
    { error: { code, message } },
    { status, headers: { "cache-control": "no-store" } },
  );
}
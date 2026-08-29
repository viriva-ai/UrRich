import { lookup } from "node:dns/promises";

import { Agent, buildConnector, fetch } from "undici";

import { AppError } from "../../utils/errors.js";
import {
  ListingIdentityError,
  normalizeListingIdentity,
} from "./normalization.js";
import { isPublicIpAddress } from "./network-address.js";

export type ResolvedAddress = {
  address: string;
  family: 4 | 6;
};

type HeaderReader = {
  get(name: string): string | null;
};

export type PinnedPageResponse = {
  statusCode: number;
  headers: HeaderReader;
  body: AsyncIterable<Uint8Array> | null;
  close(): Promise<void>;
};

export type MetadataFetchDependencies = {
  resolveHostname(
    hostname: string,
    signal: AbortSignal,
  ): Promise<readonly ResolvedAddress[]>;
  requestPage(
    url: URL,
    pinnedAddress: ResolvedAddress,
    signal: AbortSignal,
  ): Promise<PinnedPageResponse>;
};

export type FetchedWebsiteHtml = {
  html: string;
  finalUrl: string;
};

const DEFAULT_TIMEOUT_MS = 5_000;
const MAXIMUM_HTML_BYTES = 1024 * 1024;
const MAXIMUM_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HTML_CONTENT_TYPES = new Set([
  "application/xhtml+xml",
  "text/html",
]);

export const productionMetadataFetchDependencies: MetadataFetchDependencies = {
  async resolveHostname(hostname) {
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    return addresses.flatMap(({ address, family }) =>
      family === 4 || family === 6 ? [{ address, family }] : [],
    );
  },
  requestPage: requestPinnedPage,
};

export async function fetchWebsiteHtml(
  rawUrl: string,
  blockedHosts: readonly string[],
  dependencies: MetadataFetchDependencies = productionMetadataFetchDependencies,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<FetchedWebsiteHtml> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  timeout.unref();

  try {
    let currentUrl = normalizePreviewUrl(rawUrl, blockedHosts);
    const visitedUrls = new Set<string>();
    let redirectCount = 0;

    while (true) {
      if (visitedUrls.has(currentUrl)) {
        throw metadataUnavailable("The website returned a redirect loop.");
      }
      visitedUrls.add(currentUrl);

      const parsedUrl = new URL(currentUrl);
      const addresses = await resolvePublicAddresses(
        parsedUrl.hostname,
        dependencies,
        controller.signal,
      );

      const response = await abortable(
        dependencies.requestPage(
          parsedUrl,
          addresses.find(({ family }) => family === 4) ?? addresses[0]!,
          controller.signal,
        ),
        controller.signal,
      );
      try {
        if (REDIRECT_STATUSES.has(response.statusCode)) {
          if (redirectCount >= MAXIMUM_REDIRECTS) {
            throw metadataUnavailable("The website redirected too many times.");
          }
          const location = response.headers.get("location");
          if (!location) {
            throw metadataUnavailable("The website returned an invalid redirect.");
          }

          let redirectUrl: URL;
          try {
            redirectUrl = new URL(location, parsedUrl);
          } catch {
            throw metadataUnavailable("The website returned an invalid redirect.");
          }
          currentUrl = normalizePreviewUrl(
            redirectUrl.toString(),
            blockedHosts,
          );
          redirectCount += 1;
          continue;
        }

        if (response.statusCode < 200 || response.statusCode >= 300) {
          throw metadataUnavailable("The website could not be fetched.");
        }

        const contentType = response.headers.get("content-type");
        if (!isHtmlContentType(contentType)) {
          throw metadataUnavailable("The website did not return HTML.");
        }

        const contentLength = Number(response.headers.get("content-length"));
        if (
          Number.isFinite(contentLength) &&
          contentLength > MAXIMUM_HTML_BYTES
        ) {
          throw metadataUnavailable("The website HTML is too large.");
        }

        const body = await abortable(
          readLimitedBody(
            response.body,
            MAXIMUM_HTML_BYTES,
            controller.signal,
          ),
          controller.signal,
        );
        return {
          html: decodeHtml(body, contentType),
          finalUrl: currentUrl,
        };
      } finally {
        await response.close().catch(() => undefined);
      }
    }
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (controller.signal.aborted) {
      throw new AppError(
        504,
        "METADATA_UNAVAILABLE",
        "Fetching website details took too long.",
      );
    }
    throw metadataUnavailable("The website details could not be fetched.");
  } finally {
    clearTimeout(timeout);
  }
}

export async function resolvePublicAddresses(
  hostname: string,
  dependencies: MetadataFetchDependencies,
  signal: AbortSignal,
): Promise<readonly ResolvedAddress[]> {
  const addresses = await abortable(
    dependencies.resolveHostname(hostname, signal),
    signal,
  );
  if (
    addresses.length === 0 ||
    addresses.some(
      ({ address, family }) =>
        (family !== 4 && family !== 6) || !isPublicIpAddress(address),
    )
  ) {
    throw new AppError(
      422,
      "BLOCKED_DESTINATION",
      "The website resolves to a destination that is not allowed.",
    );
  }
  return addresses;
}

async function requestPinnedPage(
  url: URL,
  pinnedAddress: ResolvedAddress,
  signal: AbortSignal,
): Promise<PinnedPageResponse> {
  const socketConnector = buildConnector({
    maxCachedSessions: 0,
    timeout: DEFAULT_TIMEOUT_MS,
  });
  const dispatcher = new Agent({
    bodyTimeout: DEFAULT_TIMEOUT_MS,
    connections: 1,
    connect(options, callback) {
      socketConnector(
        {
          ...options,
          host: pinnedAddress.address,
          hostname: pinnedAddress.address,
          servername: url.hostname,
        },
        callback,
      );
    },
    headersTimeout: DEFAULT_TIMEOUT_MS,
    maxResponseSize: MAXIMUM_HTML_BYTES + 1,
    pipelining: 1,
  });

  try {
    const response = await fetch(url, {
      cache: "no-store",
      credentials: "omit",
      dispatcher,
      headers: {
        accept: "text/html, application/xhtml+xml;q=0.9",
        "accept-encoding": "identity",
        "user-agent": "PayToRankMetadataPreview/1.0",
      },
      method: "GET",
      redirect: "manual",
      referrerPolicy: "no-referrer",
      signal,
    });
    let closed = false;
    return {
      statusCode: response.status,
      headers: response.headers,
      body: response.body,
      async close() {
        if (closed) {
          return;
        }
        closed = true;
        await response.body?.cancel().catch(() => undefined);
        await dispatcher.destroy();
      },
    };
  } catch (error) {
    await dispatcher.destroy().catch(() => undefined);
    throw error;
  }
}

function normalizePreviewUrl(
  rawUrl: string,
  blockedHosts: readonly string[],
): string {
  if (rawUrl.length > 2_048) {
    throw new AppError(400, "INVALID_LISTING", "The URL is too long.");
  }

  try {
    const identity = normalizeListingIdentity(rawUrl, blockedHosts);
    if (identity.kind !== "url") {
      throw new AppError(
        400,
        "INVALID_LISTING",
        "Enter a complete HTTPS website URL.",
      );
    }
    return identity.canonicalUrl;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (error instanceof ListingIdentityError) {
      throw new AppError(
        error.code === "BLOCKED_DESTINATION" ? 422 : 400,
        error.code,
        error.message,
      );
    }
    throw error;
  }
}

function isHtmlContentType(contentType: string | null): contentType is string {
  const mimeType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  return mimeType ? HTML_CONTENT_TYPES.has(mimeType) : false;
}

async function readLimitedBody(
  body: AsyncIterable<Uint8Array> | null,
  maximumBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  if (!body) {
    return new Uint8Array();
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for await (const chunk of body) {
    if (signal.aborted) {
      throw signal.reason;
    }
    totalBytes += chunk.byteLength;
    if (totalBytes > maximumBytes) {
      throw metadataUnavailable("The website HTML is too large.");
    }
    chunks.push(chunk);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function decodeHtml(body: Uint8Array, contentType: string): string {
  const charset = /charset\s*=\s*["']?([^;\s"']+)/i.exec(contentType)?.[1];
  try {
    return new TextDecoder(charset || "utf-8").decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(signal.reason);
  }

  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", abort);
    });
  });
}

function metadataUnavailable(message: string): AppError {
  return new AppError(422, "METADATA_UNAVAILABLE", message);
}
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  fetchWebsiteHtml,
  type MetadataFetchDependencies,
  type PinnedPageResponse,
  type ResolvedAddress,
} from "../src/modules/listings/metadata-fetcher.js";
import { AppError } from "../src/utils/errors.js";

const PUBLIC_ADDRESS: ResolvedAddress = {
  address: "8.8.8.8",
  family: 4,
};

describe("fetchWebsiteHtml", () => {
  it("canonicalizes URLs and validates every redirect before requesting it", async () => {
    const resolutions: string[] = [];
    const requests: Array<{ url: string; address: string }> = [];
    const dependencies = createDependencies({
      resolveHostname: async (hostname) => {
        resolutions.push(hostname);
        return [PUBLIC_ADDRESS];
      },
      requestPage: async (url, address) => {
        requests.push({ url: url.toString(), address: address.address });
        return requests.length === 1
          ? response(302, { location: "https://next.example/final?x=1#part" })
          : response(200, { "content-type": "text/html; charset=utf-8" }, "<title>Done</title>");
      },
    });

    const result = await fetchWebsiteHtml(
      "https://start.example/page?tracking=1#top",
      [],
      dependencies,
    );

    assert.deepEqual(result, {
      html: "<title>Done</title>",
      finalUrl: "https://next.example/final",
    });
    assert.deepEqual(resolutions, ["start.example", "next.example"]);
    assert.deepEqual(requests, [
      { url: "https://start.example/page", address: "8.8.8.8" },
      { url: "https://next.example/final", address: "8.8.8.8" },
    ]);
  });

  it("rejects any DNS answer set containing a non-public address", async () => {
    let requestCount = 0;
    const dependencies = createDependencies({
      resolveHostname: async () => [
        PUBLIC_ADDRESS,
        { address: "10.0.0.8", family: 4 },
      ],
      requestPage: async () => {
        requestCount += 1;
        return response(200, { "content-type": "text/html" }, "ok");
      },
    });

    await assert.rejects(
      fetchWebsiteHtml("https://mixed.example", [], dependencies),
      isAppError("BLOCKED_DESTINATION", 422),
    );
    assert.equal(requestCount, 0);
  });

  it("prefers IPv4 when a public hostname returns both address families", async () => {
    let selectedAddress: ResolvedAddress | undefined;
    const dependencies = createDependencies({
      resolveHostname: async () => [
        { address: "2606:4700:4700::1111", family: 6 },
        PUBLIC_ADDRESS,
      ],
      requestPage: async (_url, address) => {
        selectedAddress = address;
        return response(200, { "content-type": "text/html" }, "ok");
      },
    });

    await fetchWebsiteHtml("https://dual-stack.example/", [], dependencies);
    assert.deepEqual(selectedAddress, PUBLIC_ADDRESS);
  });

  it("rejects a redirect whose hostname resolves privately", async () => {
    let requestCount = 0;
    const dependencies = createDependencies({
      resolveHostname: async (hostname) =>
        hostname === "private.example"
          ? [{ address: "169.254.169.254", family: 4 }]
          : [PUBLIC_ADDRESS],
      requestPage: async () => {
        requestCount += 1;
        return response(302, { location: "https://private.example/metadata" });
      },
    });

    await assert.rejects(
      fetchWebsiteHtml("https://public.example", [], dependencies),
      isAppError("BLOCKED_DESTINATION", 422),
    );
    assert.equal(requestCount, 1);
  });

  it("rejects insecure, credential-bearing, IP, and denied-host redirects", async () => {
    for (const location of [
      "http://public.example/next",
      "https://user:pass@public.example/next",
      "https://127.0.0.1/next",
      "https://bit.ly/next",
    ]) {
      let requestCount = 0;
      const dependencies = createDependencies({
        requestPage: async () => {
          requestCount += 1;
          return response(302, { location });
        },
      });

      await assert.rejects(
        fetchWebsiteHtml("https://public.example/", [], dependencies),
        (error: unknown) =>
          error instanceof AppError &&
          (error.code === "INVALID_LISTING" ||
            error.code === "BLOCKED_DESTINATION"),
      );
      assert.equal(requestCount, 1, location);
    }
  });

  it("rejects redirect loops and more than three redirects", async () => {
    const looping = createDependencies({
      requestPage: async () => response(302, { location: "/" }),
    });
    await assert.rejects(
      fetchWebsiteHtml("https://loop.example/", [], looping),
      isAppError("METADATA_UNAVAILABLE", 422),
    );

    let redirectNumber = 0;
    const excessive = createDependencies({
      requestPage: async (url) => {
        redirectNumber += 1;
        return response(302, {
          location: `${url.origin}/redirect-${redirectNumber}`,
        });
      },
    });
    await assert.rejects(
      fetchWebsiteHtml("https://many.example/", [], excessive),
      isAppError("METADATA_UNAVAILABLE", 422),
    );
    assert.equal(redirectNumber, 4);
  });

  it("rejects non-HTML and oversized responses and always closes them", async () => {
    let nonHtmlClosed = false;
    const nonHtml = createDependencies({
      requestPage: async () =>
        response(200, { "content-type": "application/json" }, "{}", () => {
          nonHtmlClosed = true;
        }),
    });
    await assert.rejects(
      fetchWebsiteHtml("https://json.example/", [], nonHtml),
      isAppError("METADATA_UNAVAILABLE", 422),
    );
    assert.equal(nonHtmlClosed, true);

    let oversizedClosed = false;
    const oversized = createDependencies({
      requestPage: async () =>
        response(
          200,
          { "content-length": "100", "content-type": "text/html" },
          new Uint8Array(1024 * 1024 + 1),
          () => {
            oversizedClosed = true;
          },
        ),
    });
    await assert.rejects(
      fetchWebsiteHtml("https://large.example/", [], oversized),
      isAppError("METADATA_UNAVAILABLE", 422),
    );
    assert.equal(oversizedClosed, true);
  });

  it("enforces one timeout across resolution and requests", async () => {
    const stalled = createDependencies({
      resolveHostname: async () => new Promise(() => undefined),
    });

    await assert.rejects(
      fetchWebsiteHtml("https://slow.example/", [], stalled, 10),
      isAppError("METADATA_UNAVAILABLE", 504),
    );
  });

  it("applies the shared timeout while streaming the response body", async () => {
    let closed = false;
    const stalled = createDependencies({
      requestPage: async () => ({
        statusCode: 200,
        headers: { get: () => "text/html" },
        body: (async function* () {
          await new Promise(() => undefined);
          yield new Uint8Array();
        })(),
        async close() {
          closed = true;
        },
      }),
    });

    await assert.rejects(
      fetchWebsiteHtml("https://slow-body.example/", [], stalled, 10),
      isAppError("METADATA_UNAVAILABLE", 504),
    );
    assert.equal(closed, true);
  });
});

function createDependencies(
  overrides: Partial<MetadataFetchDependencies>,
): MetadataFetchDependencies {
  return {
    resolveHostname: async () => [PUBLIC_ADDRESS],
    requestPage: async () =>
      response(200, { "content-type": "text/html" }, "<title>Ok</title>"),
    ...overrides,
  };
}

function response(
  statusCode: number,
  headers: Record<string, string>,
  body: string | Uint8Array = "",
  onClose: () => void = () => undefined,
): PinnedPageResponse {
  const bytes =
    typeof body === "string" ? new TextEncoder().encode(body) : body;
  return {
    statusCode,
    headers: {
      get(name) {
        return headers[name.toLowerCase()] ?? null;
      },
    },
    body: (async function* () {
      yield bytes;
    })(),
    async close() {
      onClose();
    },
  };
}

function isAppError(code: string, statusCode: number) {
  return (error: unknown) =>
    error instanceof AppError &&
    error.code === code &&
    error.statusCode === statusCode;
}
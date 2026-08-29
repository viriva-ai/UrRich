import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ListingIdentityError,
  normalizeListingIdentity,
} from "../src/modules/listings/normalization.js";

describe("normalizeListingIdentity", () => {
  it("normalizes URL host, query, fragment, default port, and trailing slash", () => {
    assert.deepEqual(
      normalizeListingIdentity(
        "https://Example.COM:443/product/?utm_source=x#top",
      ),
      {
        kind: "url",
        listingKey: "url:example.com/product",
        canonicalUrl: "https://example.com/product",
        displayTarget: "example.com",
      },
    );
  });

  it("keeps the root slash and a non-default HTTPS port", () => {
    const result = normalizeListingIdentity("https://example.com:8443/?a=1");
    assert.equal(result.listingKey, "url:example.com:8443/");
    assert.equal(result.canonicalUrl, "https://example.com:8443/");
  });

  it("normalizes IDN hosts consistently", () => {
    assert.equal(
      normalizeListingIdentity("https://bücher.example/catalog").listingKey,
      "url:xn--bcher-kva.example/catalog",
    );
  });

  it("lowercases an X handle", () => {
    assert.deepEqual(normalizeListingIdentity(" @Example_User "), {
      kind: "x",
      listingKey: "x:@example_user",
      canonicalUrl: "https://x.com/example_user",
      displayTarget: "@example_user",
    });
  });

  it("rejects malformed X handles", () => {
    assert.throws(
      () => normalizeListingIdentity("@not-valid-handle"),
      ListingIdentityError,
    );
  });

  it("rejects HTTP and credential-bearing URLs", () => {
    assert.throws(
      () => normalizeListingIdentity("http://example.com"),
      /Only HTTPS/,
    );
    assert.throws(
      () => normalizeListingIdentity("https://user:pass@example.com"),
      /credentials/,
    );
  });

  it("rejects localhost, local-network names, and every bare IP", () => {
    for (const input of [
      "https://localhost",
      "https://app.internal",
      "https://192.168.1.5",
      "https://169.254.169.254/latest/meta-data",
      "https://8.8.8.8",
      "https://[::1]",
    ]) {
      assert.throws(
        () => normalizeListingIdentity(input),
        (error: unknown) =>
          error instanceof ListingIdentityError &&
          error.code === "BLOCKED_DESTINATION",
      );
    }
  });

  it("rejects messaging and invitation destinations", () => {
    for (const host of [
      "t.me",
      "wa.me",
      "chat.whatsapp.com",
      "discord.gg",
      "discord.com",
      "signal.group",
    ]) {
      assert.throws(
        () => normalizeListingIdentity(`https://${host}/invite`),
        /not allowed/,
      );
    }
  });

  it("rejects common URL shorteners", () => {
    for (const host of [
      "bit.ly",
      "BIT.LY",
      "t.co",
      "tinyurl.com",
      "shorturl.at",
    ]) {
      assert.throws(
        () => normalizeListingIdentity(`https://${host}/abc123`),
        /not allowed/,
      );
    }
  });

  it("applies the configured content-host denylist to subdomains", () => {
    assert.throws(
      () =>
        normalizeListingIdentity("https://sub.blocked.example/page", [
          "blocked.example",
        ]),
      /not allowed/,
    );
  });
});
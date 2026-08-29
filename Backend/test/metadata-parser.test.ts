import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { extractWebsiteMetadata } from "../src/modules/listings/metadata-parser.js";
import { isPublicIpAddress } from "../src/modules/listings/network-address.js";

describe("extractWebsiteMetadata", () => {
  it("uses Open Graph values first and removes markup", () => {
    const metadata = extractWebsiteMetadata(
      `<!doctype html><html><head>
        <meta property="og:title" content="  The <b>Useful</b> App  ">
        <meta name="twitter:title" content="Twitter title">
        <title>Document title</title>
        <meta property="og:description" content="Ship &amp; learn">
        <meta property="og:image" content="/social/card.png#fragment">
        <link rel="icon" href="/favicon.ico">
      </head></html>`,
      "https://www.example.com/products/widget",
    );

    assert.equal(metadata.title, "The Useful App");
    assert.equal(metadata.description, "Ship & learn");
    assert.deepEqual(metadata.imageUrls, [
      "https://www.example.com/social/card.png",
      "https://www.example.com/favicon.ico",
    ]);
    assert.deepEqual(metadata.faviconUrls, [
      "https://www.example.com/favicon.ico",
    ]);
  });

  it("falls back through Twitter, HTML, and hostname values", () => {
    assert.deepEqual(
      extractWebsiteMetadata(
        `<title>HTML title</title>
         <meta name="twitter:description" content="Twitter summary">
         <meta name="twitter:image" content="https://cdn.example.com/card.jpg">`,
        "https://product.example.com/",
      ),
      {
        title: "HTML title",
        description: "Twitter summary",
        imageUrls: ["https://cdn.example.com/card.jpg"],
        faviconUrls: [],
      },
    );

    assert.deepEqual(
      extractWebsiteMetadata(
        `<meta name="twitter:title" content="Twitter title">
         <meta name="description" content="Standard summary">`,
        "https://product.example.com/",
      ),
      {
        title: "Twitter title",
        description: "Standard summary",
        imageUrls: [],
        faviconUrls: [],
      },
    );

    assert.deepEqual(
      extractWebsiteMetadata("<main>No metadata</main>", "https://www.example.com/"),
      {
        title: "example.com",
        description: "",
        imageUrls: [],
        faviconUrls: [],
      },
    );
  });

  it("orders image fallbacks and rejects non-HTTPS asset URLs", () => {
    const metadata = extractWebsiteMetadata(
      `<meta property="og:image" content="http://example.com/insecure.png">
       <meta name="twitter:image" content="/twitter.png">
       <link rel="apple-touch-icon" href="/apple.png">
       <link rel="shortcut icon" href="https://assets.example.com/icon.png">
       <link rel="icon" href="javascript:alert(1)">`,
      "https://example.com/path/page",
    );

    assert.deepEqual(metadata.imageUrls, [
      "https://example.com/twitter.png",
      "https://example.com/apple.png",
      "https://assets.example.com/icon.png",
    ]);
    assert.deepEqual(metadata.faviconUrls, [
      "https://example.com/apple.png",
      "https://assets.example.com/icon.png",
    ]);
  });

  it("caps title and description lengths", () => {
    const metadata = extractWebsiteMetadata(
      `<meta property="og:title" content="${"t".repeat(100)}">
       <meta property="og:description" content="${"d".repeat(200)}">`,
      "https://example.com/",
    );

    assert.equal(metadata.title.length, 80);
    assert.equal(metadata.description.length, 160);
  });
});

describe("isPublicIpAddress", () => {
  it("accepts global unicast addresses", () => {
    assert.equal(isPublicIpAddress("8.8.8.8"), true);
    assert.equal(isPublicIpAddress("2606:4700:4700::1111"), true);
    assert.equal(isPublicIpAddress("::ffff:8.8.8.8"), true);
  });

  it("rejects malformed, local, private, reserved, and mapped addresses", () => {
    for (const address of [
      "not-an-address",
      "0.0.0.0",
      "127.0.0.1",
      "10.0.0.1",
      "169.254.169.254",
      "192.168.1.1",
      "224.0.0.1",
      "::",
      "::1",
      "fe80::1",
      "fc00::1",
      "::ffff:127.0.0.1",
    ]) {
      assert.equal(isPublicIpAddress(address), false, address);
    }
  });
});
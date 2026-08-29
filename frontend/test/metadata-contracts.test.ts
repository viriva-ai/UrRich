import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseBoard } from "../src/lib/api-parsers.js";
import { parseListingPreview } from "../src/lib/listing-preview-contracts.js";

describe("metadata API contracts", () => {
  it("accepts credential-free HTTPS listing artwork", () => {
    const [item] = parseBoard({
      items: [
        {
          id: "listing-id",
          slug: "product",
          kind: "url",
          canonicalUrl: "https://product.example/",
          title: "Product",
          tagline: "Useful software",
          category: "SaaS",
          imageUrl: "https://cdn.example/card.png",
          faviconUrl: null,
          lifetimeTotalPaise: 50_000,
          clickCount: 0,
          rank: 1,
        },
      ],
    });

    assert.equal(item?.imageUrl, "https://cdn.example/card.png");
  });

  it("rejects insecure artwork in board responses", () => {
    assert.throws(() =>
      parseBoard({
        items: [
          {
            id: "listing-id",
            slug: "product",
            kind: "url",
            canonicalUrl: "https://product.example/",
            title: "Product",
            tagline: null,
            category: "Other",
            imageUrl: "javascript:alert(1)",
            faviconUrl: null,
            lifetimeTotalPaise: 50_000,
            clickCount: 0,
            rank: 1,
          },
        ],
      }),
    );
  });

  it("rejects an insecure or credential-bearing canonical destination", () => {
    const item = {
      id: "listing-id",
      slug: "product",
      kind: "url",
      title: "Product",
      tagline: null,
      category: "Other",
      imageUrl: null,
      faviconUrl: null,
      lifetimeTotalPaise: 50_000,
      clickCount: 0,
      rank: 1,
    };
    for (const canonicalUrl of [
      "http://product.example/",
      "https://user:pass@product.example/",
    ]) {
      assert.throws(() => parseBoard({ items: [{ ...item, canonicalUrl }] }));
    }
  });

  it("accepts a bounded preview and rejects unsafe URLs or lengths", () => {
    const preview = parseListingPreview({
      preview: {
        canonicalUrl: "https://product.example/",
        hostname: "product.example",
        title: "Product",
        description: "Useful software",
        category: null,
        imageUrl: "https://cdn.example/card.png",
        faviconUrl: "https://product.example/favicon.png",
        isExistingListing: false,
      },
    });
    assert.equal(preview.title, "Product");

    for (const invalidPreview of [
      { ...preview, imageUrl: "http://cdn.example/card.png" },
      { ...preview, canonicalUrl: "https://user:pass@product.example/" },
      { ...preview, title: "x".repeat(81) },
      { ...preview, description: "x".repeat(161) },
    ]) {
      assert.throws(() => parseListingPreview({ preview: invalidPreview }));
    }
  });
});
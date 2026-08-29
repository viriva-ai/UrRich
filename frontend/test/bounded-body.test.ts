import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readBoundedUtf8Body } from "../src/lib/bounded-body.js";

describe("readBoundedUtf8Body", () => {
  it("returns valid UTF-8 within the byte limit", async () => {
    assert.deepEqual(
      await readBoundedUtf8Body(new Response("hello"), 5),
      { ok: true, text: "hello" },
    );
  });

  it("rejects a declared oversized body before reading", async () => {
    let cancelled = false;
    const response = new Response(
      new ReadableStream({
        cancel() {
          cancelled = true;
        },
      }),
      { headers: { "content-length": "100" } },
    );
    assert.deepEqual(await readBoundedUtf8Body(response, 10), {
      ok: false,
      reason: "too_large",
    });
    assert.equal(cancelled, true);
  });

  it("rejects streamed bytes beyond a dishonest content length", async () => {
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(8));
          controller.enqueue(new Uint8Array(8));
          controller.close();
        },
      }),
      { headers: { "content-length": "1" } },
    );
    assert.deepEqual(await readBoundedUtf8Body(response, 10), {
      ok: false,
      reason: "too_large",
    });
  });

  it("rejects invalid UTF-8 and stream failures safely", async () => {
    const invalidUtf8 = new Response(new Uint8Array([0xc3, 0x28]));
    assert.deepEqual(await readBoundedUtf8Body(invalidUtf8, 10), {
      ok: false,
      reason: "invalid_utf8",
    });

    const failedStream = new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new Error("connection closed"));
        },
      }),
    );
    assert.deepEqual(await readBoundedUtf8Body(failedStream, 10), {
      ok: false,
      reason: "read_failed",
    });
  });
});
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  loadEnvironment,
  parseBlockedHosts,
} from "../src/config/env.js";

describe("loadEnvironment", () => {
  it("uses local-only defaults in development", () => {
    const environment = loadEnvironment({});

    assert.equal(environment.HOST, "0.0.0.0");
    assert.equal(environment.PORT, 4_000);
    assert.equal(
      environment.DATABASE_URL,
      "postgresql://payrank:payrank_local@localhost:5432/payrank",
    );
  });

  it("requires an explicit database URL in production", () => {
    assert.throws(
      () => loadEnvironment({ NODE_ENV: "production" }),
      /DATABASE_URL/,
    );
  });

  it("accepts an explicit production database URL", () => {
    const environment = loadEnvironment({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://app:secret@db.internal:5432/app",
      FRONTEND_ORIGIN: "https://example.com",
      RAZORPAY_KEY_ID: "rzp_live_public",
      RAZORPAY_KEY_SECRET: "live-api-secret",
      RAZORPAY_WEBHOOK_SECRET: "live-webhook-secret",
      ADMIN_SECRET: "live-admin-secret-at-least-32-chars",
      TRUST_PROXY: "1",
    });

    assert.equal(environment.NODE_ENV, "production");
    assert.equal(
      environment.DATABASE_URL,
      "postgresql://app:secret@db.internal:5432/app",
    );
  });

  it("requires all Razorpay credentials together", () => {
    assert.throws(
      () => loadEnvironment({ RAZORPAY_KEY_ID: "rzp_test_public" }),
      /all Razorpay credentials are required together/,
    );
  });

  it("requires Razorpay credentials in production", () => {
    assert.throws(
      () =>
        loadEnvironment({
          NODE_ENV: "production",
          DATABASE_URL: "postgresql://app:secret@db.internal:5432/app",
        }),
      /Razorpay credentials are required in production/,
    );
  });

  it("requires admin secret and one trusted ALB hop in production", () => {
    const productionBase = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://app:secret@db.internal:5432/app",
      RAZORPAY_KEY_ID: "rzp_live_public",
      RAZORPAY_KEY_SECRET: "live-api-secret",
      RAZORPAY_WEBHOOK_SECRET: "live-webhook-secret",
    };
    assert.throws(
      () => loadEnvironment(productionBase),
      /ADMIN_SECRET is required/,
    );
    assert.throws(
      () =>
        loadEnvironment({
          ...productionBase,
          ADMIN_SECRET: "admin-secret-at-least-32-characters",
          FRONTEND_ORIGIN: "https://example.com",
        }),
      /TRUST_PROXY must be 1/,
    );
  });

  it("requires HTTPS frontend origin and distinct production secrets", () => {
    const productionBase = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://app:secret@db.internal:5432/app",
      RAZORPAY_KEY_ID: "rzp_live_public",
      RAZORPAY_KEY_SECRET: "live-api-secret",
      RAZORPAY_WEBHOOK_SECRET: "live-webhook-secret",
      ADMIN_SECRET: "live-admin-secret-at-least-32-chars",
      TRUST_PROXY: "1",
    };
    assert.throws(
      () => loadEnvironment(productionBase),
      /FRONTEND_ORIGIN must use HTTPS/,
    );
    assert.throws(
      () =>
        loadEnvironment({
          ...productionBase,
          FRONTEND_ORIGIN: "https://example.com",
          RAZORPAY_WEBHOOK_SECRET: "live-api-secret",
        }),
      /server secrets must be distinct/,
    );
  });

  it("rejects malformed ports and origins", () => {
    assert.throws(
      () => loadEnvironment({ PORT: "70000" }),
      /Invalid environment configuration/,
    );
    assert.throws(
      () => loadEnvironment({ FRONTEND_ORIGIN: "not-a-url" }),
      /Invalid environment configuration/,
    );
  });
});

describe("parseBlockedHosts", () => {
  it("normalizes a comma-separated configured denylist", () => {
    assert.deepEqual(parseBlockedHosts(" Bad.Example, blocked.test, "), [
      "bad.example",
      "blocked.test",
    ]);
  });
});
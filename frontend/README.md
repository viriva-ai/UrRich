# Urrich frontend

This is the Next.js App Router package for Urrich. Run commands from the
repository root and follow `../README.md` for local setup, mock/API data modes,
validation, and the current phase boundary.

The public flow accepts one HTTPS URL or X handle. HTTPS websites receive a
bounded server-side metadata preview; the visitor reviews title/description,
chooses a server-owned category, and selects a target total or "Take #1".
X handles use a canonical fallback without fetching X.

Public data and payment requests pass through server-only, fixed-path Fastify
adapters. Checkout.js loads only after an API-mode user accepts a quote. Its
success callback starts polling; only Fastify can report captured and refresh
the board. Do not import database access, server credentials, payment
verification, or ranking/money calculations into this package.

# CLAUDE.md — Project Instructions

Read this file at the start of every session. This repository is governed by the files in `/docs`.

## Mission
Build a small, readable, production-minded pay-to-rank leaderboard with an original brand and UI. Keep the implementation simple enough that a normal Fastify/Drizzle developer can maintain it.

## Read before coding
Before changing code, read:
1. `docs/PRODUCT_BIBLE.md`
2. `docs/ARCHITECTURE.md`
3. `docs/PAYMENTS_AND_CONCURRENCY.md`
4. `docs/SECURITY.md`
5. `docs/API_AND_DATA.md`
6. `docs/UI_UX.md`
7. `docs/TESTS_AND_ACCEPTANCE.md`

For deployment work also read `docs/DEPLOYMENT.md`.

## Precedence
`PRODUCT_BIBLE.md` is immutable product law. If another instruction conflicts with it, the bible wins. If the user explicitly changes the product requirement later, update the bible first, then code.

## Required stack
- Backend: Fastify + TypeScript + Drizzle + PostgreSQL
- Frontend: Next.js App Router + TypeScript + Tailwind
- Payments: Razorpay only
- Currency: INR; money stored as integer paise only
- v1 has no login, JWT, OAuth, or user accounts

## Simplicity rules
- Prefer boring, explicit code over clever abstractions.
- Keep modules small and domain-focused.
- No repository/service/interface layers unless they remove real duplication.
- No microservices, queues, Redis, GraphQL, event bus, CQRS, or Kubernetes in v1.
- No Supabase SDK/Auth/Edge Functions. If Supabase Postgres is used, access it only as PostgreSQL through `DATABASE_URL`.
- No fake payment-success path.
- Do not persist numeric ranks; derive board order from verified totals.
- Do not add features that are not in the bible.

## Safety rules
- Only a verified Razorpay `payment.captured` event may add money to a listing.
- Verify webhook HMAC against the raw, unparsed body.
- Also fetch/verify the Razorpay payment server-side before fulfillment.
- Treat webhook delivery as duplicateable and out-of-order.
- Never trust amount, currency, order, listing, or payment state supplied by the browser.
- Secrets stay server-side.
- Never use a query-string URL as the target of the outbound redirect; redirect only to the canonical URL stored in the database.

## Local ports
- frontend `3000`
- backend `4000`, bound to `0.0.0.0` locally
- PostgreSQL `5432`
Do not expose PostgreSQL publicly in production.

## Work discipline
- Work on one build phase at a time.
- Before editing, state which spec sections control the task.
- After editing, run typecheck, lint, and relevant tests.
- Fix failures before declaring the phase complete.
- Do not silently weaken tests to make them pass.
- If payment/webhook correctness is uncertain, stop feature work and resolve it first.

## UI
Make the visual design original, polished, fast, responsive, and accessible. Do not reproduce outbid.lol branding, wording, layout, colors, logos, or pixel structure.

## Completion standard
A phase is complete only when its Definition of Done in the corresponding `/prompts` file is satisfied.

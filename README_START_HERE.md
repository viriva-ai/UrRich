# Urrich Repository — START HERE

This repository contains the governing specification pack and the application
implemented and audited through **Phase 6**.

## Current implementation

- Phase 1 foundation: complete
- Phase 2 Razorpay backend and concurrency correctness: complete
- Phase 3 public frontend and Checkout.js integration: complete
- Phase 4 hardening and moderation: complete
- Phase 5 deployment packaging: complete
- Phase 6 final audit: complete

The shipping package is complete. AWS provisioning, registrar delegation,
Razorpay Test Mode webhook activation, one real Test Mode payment, and legal
review require the operator's real accounts and values.

Local UI work uses explicit sample data and no real payment credentials. Payment
integration tests use an injected in-memory Razorpay boundary plus real local
PostgreSQL transactions. There is no fake HTTP payment-success endpoint.

## What this repository is for
Open this folder in VS Code and continue the application phase by phase without
weakening the payment invariants.

The target product is an original, India-focused **pay-to-rank public leaderboard** inspired by the mechanics of outbid.lol:
- submit a public website or X handle
- pay to enter or raise a listing
- higher verified lifetime payment total ranks higher
- Razorpay only
- INR only
- no user accounts in v1
- rank changes only after a verified `payment.captured` webhook
- original brand, copy, and UI

## Replace these placeholders before production
- `[COMPANY_LEGAL_NAME]`
- `[SUPPORT_EMAIL]`

Claude may keep placeholders during local development.

## Recommended workflow
1. Extract this ZIP into its own Git repository.
2. Open the repository root in VS Code.
3. Read `CLAUDE.md`, `docs/PRODUCT_BIBLE.md`, and `README.md`.
4. Run `npm ci` and `npm run deploy:check`.
5. Review the Phase 2 payment tests before changing fulfillment code.
6. Create `deploy/aws/deploy.env` from its example only when ready to deploy.
7. Run `npm run deploy:aws` with Razorpay Test Mode credentials first.

Do not combine later payment changes with unrelated feature expansion.

## Locked technology
- Backend: Fastify + TypeScript
- ORM: Drizzle
- Database: PostgreSQL
- Frontend: Next.js App Router + TypeScript + Tailwind
- Payments: Razorpay Standard Checkout / Orders / Webhooks
- Local ports:
  - frontend: `3000`
  - backend: `4000`
  - PostgreSQL: `5432`
- Production public ingress: HTTPS `443`
- Production target: AWS
- Database portability: plain PostgreSQL through `DATABASE_URL`; Supabase Postgres is allowed as an MVP database without using Supabase-specific application APIs.

## Important
The browser never decides that money was received. Checkout success is only a UX signal. The backend changes the payment ledger and listing total only after a signed Razorpay webhook is verified and the payment is confirmed as captured.

See `README.md` for exact local commands, environment behavior, API contracts,
validation commands, deployment sequence, and external activation gates.

## Reference research
Primary implementation references should be the current official docs:
- Claude Code: https://code.claude.com/docs/
- Razorpay Standard Checkout: https://razorpay.com/docs/developer-tools/integrations/standard-checkout/
- Razorpay webhooks: https://razorpay.com/docs/webhooks/
- Razorpay webhook validation: https://razorpay.com/docs/webhooks/validate-test/
- Razorpay Orders API: https://razorpay.com/docs/api/orders/

The public outbid.lol product is behavioral inspiration only. Do not copy trademarks, text, logos, or pixel-identical layouts.

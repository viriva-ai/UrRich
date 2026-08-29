# BUILD_PLAN.md

Claude must build in phases. Each phase should be a reviewable commit.

## Phase 1 — Foundation
Goal:
- monorepo
- package setup
- Fastify app
- Next.js app
- PostgreSQL/Drizzle
- schema/migrations
- env validation
- URL normalization
- money rules
- board read endpoints
- basic tests
- local ports and README

No real Razorpay calls.
No checkout UI beyond placeholders if needed.
No fake success path.

## Phase 2 — Payment correctness
Goal:
- create-order
- idempotency
- Razorpay service boundary
- raw-body webhook verification
- server-side Razorpay payment fetch/verification
- idempotent fulfillment transaction
- payment polling
- concurrency tests

Do not do UI polish until this phase is green.

## Phase 3 — Public frontend
Goal:
- home/all-time board
- today
- categories
- category page
- product page
- claim/raise flow
- Razorpay Checkout integration
- polling/verification UX
- responsive original design
- legal/about/rules/privacy content shell

No optimistic rank mutation.

## Phase 4 — Security and moderation
Goal:
- rate limits
- strict CORS
- Helmet/security headers
- admin secret middleware
- hide/restore/edit-safe-metadata
- click redirect
- safe logging
- abuse/error handling
- final legal disclosure copy placeholders

## Phase 5 — Production packaging
Goal:
- production Dockerfiles
- environment docs
- AWS deployment guide
- optional Supabase Postgres connection note
- health checks
- migration/runbook
- Razorpay test/live webhook setup
- final manual verification checklist

No Terraform/CDK is required unless explicitly requested later.

## Phase 6 — Final review
Claude performs a read-only-first audit:
- payment correctness
- concurrency
- security
- simplicity
- unused abstractions/dependencies
- UI consistency
- build/tests
Then makes only necessary fixes.

## Rule
Never combine Phase 2 payment work with unrelated feature expansion.

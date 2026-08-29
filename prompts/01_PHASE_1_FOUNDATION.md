# Phase 1 — Foundation

Read `CLAUDE.md`, `docs/PRODUCT_BIBLE.md`, `docs/ARCHITECTURE.md`, `docs/API_AND_DATA.md`, and `docs/TESTS_AND_ACCEPTANCE.md`.

Implement Phase 1 from `docs/BUILD_PLAN.md`.

Required outcomes:
- `Backend/` Fastify + TypeScript
- `frontend/` Next.js App Router + TypeScript + Tailwind
- Drizzle + PostgreSQL schema/migrations for listings, payments, webhook events
- validated env modules and `.env.example`
- central money config
- URL/@handle canonicalization and denylist
- board/listing read APIs
- local PostgreSQL via Docker Compose
- local ports 3000/4000/5432
- Fastify binds appropriately for local container/host use
- package scripts for dev/build/typecheck/lint/test/migrate
- tests for normalization and money rules
- root README with exact local startup steps

Constraints:
- no Razorpay network call yet
- no fake payment success
- no auth
- no Redis/queue/microservices
- no stored rank number
- no arbitrary server-side URL fetching
- no UI polish beyond a clean starter shell

Keep the architecture small. Do not add generic repository interfaces or dependency-injection frameworks.

Definition of Done:
- clean install
- migrations apply to a fresh PostgreSQL database
- typecheck/lint/tests pass
- backend health endpoint responds
- board endpoints work against test data
- frontend loads
- all configured local ports are documented
- no forbidden scope appears

When complete, stop and provide:
1. changed-file summary
2. commands run
3. test results
4. any unresolved issue
Do not start Phase 2.

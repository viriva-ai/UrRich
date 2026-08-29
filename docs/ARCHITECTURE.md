# ARCHITECTURE.md

## Goal
Use one simple monorepo with two applications and one PostgreSQL database.

## Required tree
The coding agent should create and preserve this shape:

- `Backend/`
  - `src/app.ts`
  - `src/config/`
  - `src/db/connection.ts`
  - `src/db/schema/`
  - `src/modules/listings/`
  - `src/modules/payments/`
  - `src/modules/clicks/`
  - `src/modules/admin/`
  - `src/utils/`
  - `drizzle/`
  - `drizzle.config.ts`
- `frontend/`
  - Next.js App Router
- root
  - local Docker Compose
  - README
  - this specification pack

Each backend domain should usually need only:
- routes
- service/business logic
- validation schema when useful

Avoid a "clean architecture" maze. No repository interfaces around Drizzle unless later evidence justifies them.

## Request flow
Browser -> Next.js UI -> Fastify API -> PostgreSQL

Payment flow:
Browser -> Fastify create-order -> Razorpay Checkout -> Razorpay webhook -> Fastify verification/transaction -> PostgreSQL -> refreshed board

The frontend never talks directly to the database.

## State ownership
PostgreSQL owns:
- listings
- payment ledger
- webhook/event idempotency records
- click counters
- moderation state
- final approved listing metadata after checkout creation

Preview metadata is temporary application memory only. Calling preview never creates a database row.

Razorpay owns:
- actual payment processing status

Fastify reconciles Razorpay's verified captured payment with local state.

## Derived state
Do not store board rank numbers.
Compute order from verified totals.

This removes an entire class of "rank recomputation" race conditions and keeps the database model simple.

## Backend boundaries
### listings
- normalization
- SSRF-safe temporary HTML metadata preview
- quote inputs
- board queries
- listing detail
- category filtering

### payments
- create Razorpay order
- local payment intent/ledger
- webhook signature verification
- server-side payment verification
- fulfillment transaction
- payment-status polling

### clicks
- atomic increment
- safe redirect

### admin
- hide/restore
- safe metadata correction

## Frontend boundaries
- server-render public pages when practical
- small client components only for interactive claim/payment flow
- fetch data only from Fastify APIs
- no duplicated ranking or money calculation in React
- display server quote as authoritative

## Configuration
All environment-dependent values come from validated environment variables/config modules.

Money constants live in exactly one backend config file.

## Local development
- Next.js: port 3000
- Fastify: port 4000
- PostgreSQL: port 5432
- Fastify binds to 0.0.0.0 locally so Docker/host access works

## Production networking
Public:
- HTTPS 443 only

Private:
- Fastify container port 4000 behind load balancer
- PostgreSQL 5432 not internet-exposed

## Deployment target
Primary production target:
- AWS
- frontend: private ECS Fargate service behind the HTTPS ALB
- backend: containerized Fastify on ECS Fargate behind an ALB
- database: Amazon RDS PostgreSQL
- secrets: AWS Secrets Manager / task secrets
- logs: CloudWatch
- TLS/DNS: ACM + Route 53
- optional WAF before public API

MVP database alternative:
- Supabase Postgres is allowed **only as PostgreSQL via `DATABASE_URL`**
- do not add Supabase Auth, Edge Functions, Realtime, Storage, or SDK dependencies
- migration to RDS should require changing connection/configuration, not rewriting business logic

## Scaling posture
v1 does not need Redis or a worker.
PostgreSQL row locks, unique constraints, and idempotent webhook processing are enough for the core correctness problem.
Scale out Fastify horizontally only after the API is stateless and all correctness lives in PostgreSQL.

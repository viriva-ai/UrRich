# Urrich

Urrich is the specification-defined public pay-to-rank leaderboard for
`urrich.lol`. The repository is a small npm monorepo:

- `Backend/`: Fastify, TypeScript, Drizzle ORM, and PostgreSQL
- `frontend/`: Next.js App Router, TypeScript, and Tailwind CSS
- `compose.yaml`: loopback-only local PostgreSQL

## Current status

All six build/audit phases are complete. The repository includes the database schema and
migration, listing normalization, money rules, public read APIs, a responsive
mock board, Razorpay order creation, raw-body webhook verification, server-side
payment reconciliation, exactly-once fulfillment, payment polling, and real
PostgreSQL concurrency tests. The Next.js frontend includes every required
public page, a URL/@handle metadata-review claim flow, backend-derived display
metadata preview with manual review/category selection, Checkout.js
integration, and bounded backend-status polling.

HTTP security headers, strict CORS, route-specific rate limits, one-hop ALB
proxy handling, admin moderation, safe click redirects, and structured errors
are implemented. Production Docker images, CloudFormation, a one-command AWS
deployer, rollback/backup guidance, and the final audit are complete. The app
has not been deployed from this workspace, and no provider-originated Razorpay
Test Mode transaction has occurred; that remains a required external gate.

## Requirements

- Node.js 22.19 or newer
- npm 10 or newer
- Docker Desktop or another Docker Engine with Compose v2

Ports used locally:

- frontend: `3000`
- backend: `4000`
- PostgreSQL: `5432`, bound only to `127.0.0.1`

## Local start

From the repository root:

```bash
npm ci
npm run setup:local
npm run dev
```

Open <http://localhost:3000>. The frontend defaults to explicit sample records
in development and displays a local-preview notice. It does not call Razorpay
or any other external application API. The Fastify health endpoint is
<http://localhost:4000/health>.

When Razorpay credentials are omitted, checkout creation and webhook handling
fail closed with `PAYMENTS_NOT_CONFIGURED`. There is no local endpoint that can
fake a successful payment.

Stop the two application processes with `Ctrl+C`. Stop PostgreSQL separately:

```bash
npm run db:down
```

`npm run setup:local` is safe to repeat. It starts PostgreSQL, creates the
separate `payrank_test` database when needed, and applies checked SQL migrations
to the development database.

## Local payment and ranking simulation

Run the complete payment lifecycle without credentials or external requests:

```bash
npm run simulate:local
```

This resets only the dedicated `payrank_simulation` database, then exercises the
real Fastify routes, Drizzle queries, PostgreSQL constraints/transactions, raw
webhook HMAC verification, polling, and ranking queries. Razorpay Orders and
payment fetches are replaced only at the network interface by an in-memory
adapter under `Backend/scripts/`; no fake payment-success HTTP route is added.

The scenario verifies:

- URL-only listing creation and server-derived display names
- reviewed category selection and saved listing metadata
- full charge for new listings and difference charge for existing listings
- stable tie ordering by first captured time
- two concurrent stale raises on one listing with no lost update
- harmless webhook replay and exactly-once ledger accounting
- all-time and rolling-24-hour ranking results

Simulation data remains available for inspection until the next run:

```bash
docker compose exec postgres psql -U payrank -d payrank_simulation
```

## Data modes

The frontend data source is server-only and selected with `DATA_SOURCE`.

### Mock preview

Development defaults to `mock`. To create a production-mode local build that
still uses sample records:

```bash
npm run build:mock
npm run start --workspace frontend
```

Mock mode is for UI review only. It does not write to PostgreSQL and exposes no
fake payment-success endpoint. Website details are generated deterministically
without internet access; the reviewed request may call local Fastify for a
quote, but checkout creation fails closed before any intent is written.

### Local Fastify API

To render the frontend from the read API, create `frontend/.env.local` from
`frontend/.env.example` and set:

```dotenv
DATA_SOURCE=api
API_URL=http://localhost:4000
APP_NAME=Urrich
```

The development database starts empty. Integration tests create isolated fixtures
in `payrank_test`; they never seed the development database.

## Environment handoff

Never commit real `.env` files. They are ignored by Git.

Backend configuration is documented in `Backend/.env.example`. Local
development has a safe localhost database default. In production,
`DATABASE_URL` is mandatory and startup fails when it is absent.

Frontend configuration is documented in `frontend/.env.example`. A production
build requires `DATA_SOURCE` to be explicitly set. When `DATA_SOURCE=api`,
`API_URL` must use HTTPS in production. Server secrets must never use a
`NEXT_PUBLIC_` prefix.

Before a real deployment, replace and legally review:

- `[COMPANY_LEGAL_NAME]`
- `[SUPPORT_EMAIL]`

The backend consumes all three Razorpay values together. Production startup
fails unless `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and
`RAZORPAY_WEBHOOK_SECRET` are present. Only `RAZORPAY_KEY_ID` is public checkout
configuration and it is returned by Fastify with an order; it is not duplicated
in frontend environment variables. The other two values must remain server-side.
`ADMIN_SECRET` protects moderation routes and must be a distinct random value of
at least 32 characters. Set `TRUST_PROXY=1` only when ECS is private behind one
AWS ALB hop; production rejects any other value.

## Payment API

The Phase 2 backend exposes:

- `POST /v1/listings/preview`: returns temporary, SSRF-guarded website metadata
  without creating a listing or payment row.
- `POST /v1/checkout/quote`: validates a URL or X handle and returns the
  authoritative INR/paise quote without writing a listing or payment.
- `POST /v1/checkout/create`: requires a client UUID idempotency key, creates or
  reuses one local intent, and creates or recovers one Razorpay Order.
- `POST /v1/webhooks/razorpay`: verifies `X-Razorpay-Signature` against the raw
  bytes, fetches the payment from Razorpay, and is the only application path
  that can increase a listing total.
- `GET /v1/payments/:orderId`: returns the safe local state used by the future
  Checkout UI for polling.

Checkout requests use a target object so the backend owns all money math:

```json
{
  "destination": "https://product.example/",
  "title": "Product",
  "tagline": "A short product description.",
  "category": "Developer Tools",
  "imageUrl": "https://product.example/card.png",
  "faviconUrl": "https://product.example/favicon.png",
  "target": { "mode": "take_number_one" },
  "idempotencyKey": "00000000-0000-4000-8000-000000000001"
}
```

For a new website submission, Fastify extracts a temporary title, description,
Open Graph image, and favicon through the bounded preview endpoint. The visitor
reviews the text, manually chooses a category, and then requests a quote. X
handles retain the canonical fallback and are not fetched. Quotes are snapshots,
never reservations.

## Public frontend

Required routes are implemented at `/`, `/today`, `/categories`,
`/category/[slug]`, `/product/[slug]`, `/rules`, `/about`, `/terms`, and
`/privacy`. The four `/api` route families under the Next.js app are fixed-path
server-side proxies for preview, quote, create, and payment polling only.

In API mode, Checkout.js is added to the page only after an order is created.
The callback shows a verifying state and starts bounded polling. It never marks
payment captured, changes rank, or updates totals. The board refreshes only
after Fastify returns `captured`.

## Moderation and outbound clicks

There is no public admin UI. These rate-limited routes require
`x-admin-secret`:

- `POST /v1/admin/listings/:id/hide`
- `POST /v1/admin/listings/:id/restore`
- `PATCH /v1/admin/listings/:id` for title, tagline, category, image, and favicon

Moderation never deletes ledger rows or changes payment totals. Public outbound
navigation uses `/out/[slug]` in Next.js, which calls the fixed Fastify
`/v1/out/:slug` route. Fastify atomically increments click count and returns
only the canonical HTTPS URL stored in PostgreSQL; no query-string target is
accepted.

## Database and migrations

Apply checked migrations with:

```bash
npm run db:migrate
```

The database owns listing identity, ledger uniqueness, visibility, totals, and
idempotency constraints. Rank numbers are not stored. Public ordering is
derived in PostgreSQL from verified totals with deterministic tie-breaks.

To delete only local Docker data and start fresh:

```bash
docker compose down --volumes
npm run setup:local
```

## Shipping verification

The complete gate is local and deterministic:

```bash
npm ci
npm run deploy:check
```

It runs typecheck, lint, all tests, the real-PostgreSQL URL-to-rank E2E,
fake-AWS deployment orchestration, and both production containers. No AWS,
public DNS, website, or Razorpay endpoint is used by the simulations.

To deploy after filling the ignored value file:

```bash
cp deploy/aws/deploy.env.example deploy/aws/deploy.env
chmod 600 deploy/aws/deploy.env
npm run deploy:aws
```

See `docs/DEPLOYMENT.md` for registrar delegation, Razorpay Test/Live Mode,
rollback, and backup/restore steps.

Unit tests cover integer-paise rules, URL and X-handle canonicalization,
metadata fallback parsing, DNS/IP/redirect/body protections, environment
validation, raw HMAC verification, and the Razorpay HTTP boundary. Frontend
tests cover metadata response validation and pending/captured/failed/delayed
polling behavior. Integration tests use the real local PostgreSQL engine
for migrations, constraints, board ordering, payment replay, exact provider
field checks, order recovery, payment polling, stale quotes, same-listing
captures, same-URL submissions, simultaneous number-one chases, and hidden
listing accounting.

## Security boundaries

Razorpay secures hosted payment collection and payment-instrument handling. The
application is still responsible for authenticating what Razorpay sends and
deciding whether a local listing may be fulfilled. Therefore the webhook HMAC,
server-side payment fetch, exact field checks, idempotency records, unique
constraints, and row-locked transaction are required controls, not optional
framework complexity.

- The only submitted-site fetch is the rate-limited metadata preview. It
  resolves every DNS answer, requires public addresses, pins the validated IP,
  revalidates up to three redirects, accepts HTML only, and caps total time and
  response bytes.
- Preview calls never create database state; only reviewed metadata is saved
  during first checkout creation. Existing metadata cannot be replaced anonymously.
- URLs are HTTPS-only; credentials, bare IPs, local names, messaging invites,
  configured content hosts, and common shorteners are rejected.
- Money is integer paise and constrained to JavaScript-safe integer ranges.
- PostgreSQL unique constraints protect listing, payment, order, event, and
  idempotency identities.
- The webhook HMAC is checked against preserved raw bytes before its parsed body
  is used for business logic.
- A captured payment is fetched from Razorpay and matched on payment id, order
  id, status, captured flag, INR currency, and exact expected amount.
- Fulfillment locks the payment row and listing row in one short transaction;
  captured state is monotonic and hidden listings stay hidden.
- The frontend imports data only through a server-only module and validates API
  response shapes before rendering.
- Browser payment requests use fixed same-origin proxy routes. The backend base
  URL and all server credentials remain outside the client bundle.
- Checkout.js is lazy-loaded only after order creation; local mock mode cannot
  create an order or load the provider script.
- Fastify applies Helmet, strict configured-origin CORS, generated request IDs,
  safe error envelopes, sensitive-header log redaction, body limits,
  preview/checkout/admin rate limits, and production HTTPS enforcement.
- Next.js applies CSP, anti-framing, MIME, referrer, permissions, and production
  HSTS headers.
- Dependencies are locked by the root `package-lock.json`; use `npm ci` for a
  deterministic install and review `npm audit` output before release.

Read `CLAUDE.md`, `docs/PRODUCT_BIBLE.md`, and the current phase prompt before
changing product behavior. The product bible takes precedence over all other
documents.
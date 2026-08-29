# API_AND_DATA.md

This document defines behavior, not exact implementation syntax.

## Database entities

### listings
Required concepts:
- immutable id
- unique `listing_key`
- unique public slug
- kind: url or x
- canonical destination URL
- hostname
- optional image URL
- optional favicon URL
- title
- tagline
- category
- lifetime_total_paise, non-negative integer
- first_captured_at, nullable until first payment
- click_count, non-negative integer
- visibility/status: pending, live, hidden
- created_at
- updated_at

Do not store mutable numeric rank.

### payments
Required concepts:
- immutable id
- listing id
- unique checkout idempotency key
- Razorpay order id, unique when created
- Razorpay payment id, unique when captured
- expected charge paise
- requested/quoted target total paise
- currency = INR
- local status
- captured_at
- created_at
- optional safe support metadata

A payment row is a ledger/audit record. Do not overwrite history in ways that obscure fulfillment.

### webhook_events
Small idempotency/audit table:
- Razorpay event id unique
- event type
- received_at
- processed_at/status
- related payment/order id if known

If the coding agent can prove payment-id idempotency is sufficient for money safety, event table still remains useful for observability and duplicate-event handling.

## API namespace
Use `/v1`.

### Health
`GET /health`
- process health
- no secrets

### Boards
`GET /v1/board`
- all-time board
- pagination
- public live listings only

`GET /v1/board/today`
- rolling 24-hour captured payment totals

`GET /v1/categories`
- category names and optional counts

`GET /v1/category/:slug`
- category board

### Listing
`GET /v1/listings/:slug`
- listing details
- all-time total
- current derived rank
- recent safe payment history if product chooses to expose it
- clicks

### Website metadata preview
`POST /v1/listings/preview` on Fastify, exposed to the browser as `POST /api/listings/preview` through a fixed Next.js proxy.

Input:
- one HTTPS website URL

Output:
- canonical URL and hostname
- title: `og:title`, then `twitter:title`, then HTML title, then hostname
- description: `og:description`, then `twitter:description`, then meta description, then empty
- image: `og:image`, then `twitter:image`, then apple-touch-icon, then favicon, then frontend initial fallback
- optional validated favicon URL

The response never includes fetched HTML and never creates a listing or payment record.

### Quote
Prefer either:
- `POST /v1/checkout/quote`
or fold quote generation into create-order.

The authoritative charge is always calculated by the backend.

### Create checkout/order
`POST /v1/checkout/create`

Input concepts:
- URL or handle
- reviewed preview metadata for a new listing
- category manually selected from the server allowlist
- requested target total in paise
- client idempotency key

Output concepts:
- Razorpay order id
- amount in paise
- currency
- public Razorpay key id
- safe listing/quote summary

Never return key secret/webhook secret.

### Razorpay webhook
`POST /v1/webhooks/razorpay`
- raw body signature validation
- only endpoint allowed to fulfill captured money

### Payment polling
`GET /v1/payments/:orderId`
Return safe state:
- order_created/processing
- captured
- failed
and listing slug when captured.

Do not expose secrets or raw gateway payload.

### Click
`GET /v1/out/:listingIdOrSlug`
- look up stored canonical URL
- atomic click increment
- 302/303 redirect

### Admin
Examples:
- `POST /v1/admin/listings/:id/hide`
- `POST /v1/admin/listings/:id/restore`
- `PATCH /v1/admin/listings/:id`

Requires server-only admin secret header.

## Error contract
Use one small consistent error envelope containing:
- stable error code
- human-safe message
- request id when available

Do not leak stack traces to production clients.

Important error codes should distinguish:
- invalid listing
- blocked destination
- duplicate/conflicting idempotency key
- target too low
- payment verification failed
- not found
- rate limited

## Pagination
Use simple limit + cursor or offset for v1.
Prefer correctness/readability over a complex generic pagination framework.

## Ranking queries
All-time is derived from listing lifetime totals.

Today is derived from payment ledger rows with status captured and captured_at in the last 24 hours.

Category filters the all-time listing query by category.

Do not recalculate rank in JavaScript arrays after fetching a partial page; ranking belongs in the database query.

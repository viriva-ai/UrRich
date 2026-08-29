# Phase 3 — Frontend

Read `docs/UI_UX.md`, `docs/PRODUCT_BIBLE.md`, and existing backend API contracts.

Build an original, polished Next.js UI using only Fastify APIs.

Required pages:
- /
- /today
- /categories
- /category/[slug]
- /product/[slug]
- /rules
- /about
- /terms
- /privacy

Required claim/raise experience:
- URL or @handle
- new listing metadata
- category
- target total
- backend quote
- exact difference charge explanation
- clear "quote is not a rank reservation" disclosure
- Razorpay Checkout
- after checkout callback, show verifying/processing
- poll backend payment status
- refresh board only after captured
- handle delayed webhook and failure gracefully
- idempotency key should survive accidental retry of the same checkout attempt

Design:
- original, not a visual clone
- excellent mobile layout
- clear rank/total/click information
- paid-ranking disclosure
- fast and accessible
- minimal client state
- no heavy UI framework unless genuinely necessary

Do not duplicate ranking or money math in the frontend.
Do not optimistically change rank.

Definition of Done:
- all pages work against actual Fastify API
- mobile 360px experience is usable
- keyboard/focus behavior is reasonable
- checkout success never marks paid until backend says captured
- build/typecheck/lint/tests pass

Stop after reporting results.

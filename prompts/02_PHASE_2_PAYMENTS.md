# Phase 2 — Razorpay + Concurrency

Read all specs, especially `docs/PAYMENTS_AND_CONCURRENCY.md` and `docs/SECURITY.md`.

Implement the complete payment correctness path before UI work.

Required:
- checkout/create endpoint
- client idempotency key
- backend-authoritative quote/charge
- Razorpay Orders integration
- local expected amount/order record
- raw request body preservation for webhook HMAC
- `X-Razorpay-Signature` verification
- `x-razorpay-event-id` duplicate handling when supplied
- server-side Razorpay payment fetch
- exact captured/INR/amount/order checks
- short PostgreSQL fulfillment transaction
- payment row lock
- listing row lock
- unique payment id protection
- exactly-once listing total increment
- payment polling endpoint
- captured state cannot regress
- hidden listing stays hidden after late capture

Do not persist rank.
Do not treat a "#1" quote as reservation.
Do not fulfill from the browser.
Do not add a queue or Redis.

Integration tests must include every payment and concurrency case listed in `docs/TESTS_AND_ACCEPTANCE.md`. Use a real test PostgreSQL instance/container for transaction/constraint behavior; mock the Razorpay HTTP boundary.

Pay special attention to:
- duplicate webhook
- same payment via different duplicate event
- same-listing simultaneous captures
- same-new-URL concurrency
- checkout idempotency retry
- two listings chasing #1
- stale quote
- wrong amount/currency/order
- temporary Razorpay verification failure

Definition of Done:
- all payment tests pass repeatedly
- no route except verified webhook fulfillment can increase `lifetime_total_paise`
- a source-code search confirms no client-side or alternate mutation path exists
- webhook duplicate is harmless
- concurrent payments have no lost updates
- no secret is exposed to frontend

Stop after reporting changed files, commands, tests, and risks.

# PAYMENTS_AND_CONCURRENCY.md

This is the highest-risk part of the product. Do not simplify away these guarantees.

## 1. Source of truth
Only a verified Razorpay `payment.captured` event may add money to a listing.

The frontend success callback:
- may close the checkout
- may show "Payment received, verifying..."
- may start polling
- must never increment totals
- must never mark a listing live
- must never assign a rank

## 2. Create-order behavior
The create-order endpoint:
1. validates and canonicalizes listing identity
2. if new, validates reviewed HTTPS image/favicon URLs and creates or finds the unique pending listing row
3. if any listing row already exists, uses its saved metadata and ignores anonymous replacements
4. reads current verified lifetime total
5. reads current #1 total if needed
6. validates the requested target
7. computes the charge in paise
8. creates a local payment intent with a client idempotency key
9. creates a Razorpay Order for exactly that charge and INR
10. stores the Razorpay order id against the local payment row
11. returns only public checkout information

A quote is a snapshot, not a reservation.

## 3. Create-order idempotency
Require a client-generated idempotency key for checkout creation.
A retry with the same key and same logical request must return/reuse the existing order rather than create a second chargeable order.
A reuse of the same key with materially different input must be rejected.

This protects double-clicks, browser retries, and network retries.

## 4. Webhook validation
Before JSON parsing for business logic:
1. preserve raw request bytes
2. read `X-Razorpay-Signature`
3. compute/verify HMAC using `RAZORPAY_WEBHOOK_SECRET`
4. reject invalid signature
5. read `x-razorpay-event-id` when present

Never log secrets or the full signature secret.

## 5. Webhook duplication and ordering
Assume:
- the same event can arrive more than once
- events can arrive out of order
- the client callback can arrive before or after the webhook
- a webhook can arrive after the browser is gone

Store webhook event ids when available and make fulfillment idempotent independently using payment/order uniqueness.

`captured` is monotonic:
- a later `failed`/older event must never downgrade a captured local payment

## 6. Server-side verification
For a candidate `payment.captured` webhook:
1. identify the local payment row by Razorpay order id
2. fetch the payment from Razorpay using server credentials
3. require payment status = captured
4. require currency = INR
5. require amount = local expected charge exactly
6. require Razorpay order id = local stored order id
7. require the payment has not already fulfilled another local order
8. never trust listing id or charge from client-side data

If Razorpay API verification is temporarily unavailable:
- do not fulfill
- return a retryable failure so the event can be retried
- idempotency must make retry safe

## 7. Fulfillment transaction
Inside one PostgreSQL transaction:
1. lock the local payment row
2. if already captured/fulfilled, return success without doing anything
3. lock the target listing row
4. enforce unique Razorpay payment id
5. write captured payment id/time/status
6. atomically add the verified charge to listing lifetime total
7. set first_captured_at if this is the first successful payment
8. make a pending listing public unless it is admin-hidden
9. commit

Do not call Razorpay after the database transaction begins if it would unnecessarily hold locks. Complete external verification first, then enter the short fulfillment transaction.

## 8. Rank concurrency
Rank is not stored.
Therefore two different listings paying for "#1" at the same time do not race over a rank row.

Example:
- A sees leader total ₹10,000 and pays enough for ₹10,500
- B sees the same leader and pays enough for ₹10,500
- both captured payments count
- deterministic tie-break decides the displayed order if totals tie
- neither payment is reversed solely because the board changed

The UI and rules page must call this out.

## 9. Same-listing concurrency
Two captured payments for the same listing may arrive simultaneously.
The listing row lock serializes the increments.
Both valid payments count exactly once.

No read-modify-write in application memory. Use a database-safe atomic increment while holding the row lock/transaction.

## 10. Same new URL concurrency
Two visitors can submit the same new URL simultaneously.
`UNIQUE(listing_key)` is the authority.
Use insert/upsert/find behavior so both requests resolve to one listing row.
Never create duplicate public listings.
Whichever insert wins establishes the anonymous listing metadata; later contenders use that saved metadata.

## 11. Stale quote behavior
If a listing's total changes after an order is created:
- do not modify the already-created Razorpay order amount
- if it is later captured, add the captured charge once
- final rank is whatever the new total buys at fulfillment time
- no automatic refund or retroactive price adjustment

## 12. Abandoned orders
Unpaid orders never affect totals.
Old local `order_created` rows may be marked expired by a low-complexity maintenance process later, but this is not required for ranking correctness.

## 13. Failed payments
A failed/authorized/not-captured payment adds zero.
The local record may reflect failure for UX/support.
Captured state must never regress.

## 14. Admin-hidden listing
If a valid late webhook arrives after admin hid a listing:
- record the valid captured payment
- update its accounting total
- keep the listing hidden
- do not silently republish it

## 15. Important database constraints
At minimum:
- unique listing key
- unique Razorpay order id when present
- unique Razorpay payment id when present
- unique checkout idempotency key
- unique webhook event id when present

Database constraints are correctness controls, not optional optimizations.

## 16. Webhook response behavior
Keep webhook handling focused and fast.
On successful duplicate or already-fulfilled delivery, return 2xx.
On invalid signature, return non-2xx.
On transient verification/database failure, return retryable non-2xx.
Never return success for an event that still needs fulfillment unless a durable background system exists; v1 intentionally has no queue.

## 17. Required tests
Must cover:
- same webhook 5 times -> one increment
- same payment id attached to duplicate event -> one increment
- invalid HMAC -> zero mutation
- wrong amount -> zero mutation
- non-INR -> zero mutation
- wrong order id -> zero mutation
- payment API says not captured -> zero mutation
- webhook arrives after browser is gone -> correct fulfillment
- two payments for same listing concurrently -> both increments, no lost update
- two different listings chase #1 concurrently -> both ledger entries count; deterministic board
- same new URL submitted concurrently -> one listing row
- checkout create retried with same idempotency key -> one Razorpay order/local intent
- captured then failed event -> remains captured
- hidden listing receives late capture -> accounting updates, listing remains hidden

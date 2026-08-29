# TESTS_AND_ACCEPTANCE.md

## Testing philosophy
Money safety and ranking correctness matter more than UI snapshots.

Use:
- unit tests for pure normalization/money rules
- backend integration tests against PostgreSQL for transactions/constraints
- mocked Razorpay network boundary for deterministic payment tests
- a small number of frontend flow tests
- manual Razorpay Test Mode verification before live keys

Do not mock away the database behaviors that are supposed to protect concurrency.

## Unit cases
### URL/handle
- URL lowercase host
- query stripped
- fragment stripped
- trailing slash normalized
- X handle lowercased
- HTTP rejected
- localhost rejected
- private IP rejected
- Telegram/WhatsApp/Discord/Signal group links rejected
- common shortener rejected

### Metadata preview
- Open Graph title/description/image extraction
- Twitter and HTML title/description fallbacks
- missing metadata hostname/empty fallbacks
- query and fragment canonicalization
- localhost, loopback, private IPv4, metadata IP, IPv6 local/private/link-local rejected
- credential-bearing URL and messaging/shortener destinations rejected
- every redirect revalidated; private redirect, loop, and more than 3 redirects rejected
- DNS connection pinned to a validated public answer
- total timeout, oversized body, and non-HTML response rejected safely
- preview call writes no listing/payment rows
- existing listing metadata cannot be overwritten anonymously

### Money
- new listing minimum
- existing minimum raise
- difference calculation
- target below current rejected
- #1 target = leader + configured gap
- no floating point

## Database/integration cases
- unique listing key
- unique slug
- unique checkout idempotency key
- unique Razorpay order id
- unique Razorpay payment id
- unique webhook event id when present
- click increment is atomic

## Payment cases
1. valid captured event -> exactly one increment
2. same webhook repeated 5 times -> exactly one increment
3. different event id with same payment id -> exactly one increment
4. invalid signature -> no mutation
5. wrong amount -> no mutation
6. wrong currency -> no mutation
7. wrong order -> no mutation
8. Razorpay fetch says authorized -> no mutation
9. Razorpay API timeout -> no mutation and retryable response
10. browser callback absent -> webhook still fulfills
11. browser callback first -> client stays verifying until backend captured
12. captured followed by failed event -> remains captured
13. late captured payment on hidden listing -> total updates, hidden stays hidden

## Concurrency cases
### Same listing
Start two fulfillment transactions for two valid different payments targeting one listing.
Expected:
- no lost update
- both amounts counted exactly once
- final total = old + payment A + payment B

### Different listings chasing #1
Two listings buy based on the same earlier leader snapshot.
Expected:
- both captured amounts count
- no rank reservation
- derived board ordering is deterministic

### Same new listing
Two concurrent submissions canonicalize to the same listing key.
Expected:
- one listing row
- separate legitimate checkout intents allowed
- no duplicate public listings

### Checkout retry
Same idempotency key repeated after network uncertainty.
Expected:
- same logical order returned/reused
- no second Razorpay order

## Board cases
- lifetime total descending
- tie -> older first capture then id
- today window excludes payment older than 24h
- today includes payment just within 24h
- category filter correct
- hidden listing excluded
- pending unpaid listing excluded

## UI acceptance
Desktop:
- board readable at common laptop widths
- claim flow fits without confusing scrolling

Mobile:
- no horizontal table squeeze
- tap targets usable
- modal/page usable at 360px width

Payment:
- no optimistic rank update
- processing state understandable
- error recovery does not create accidental duplicate orders

Accessibility:
- keyboard navigation
- focus handling
- form labels/errors
- contrast reasonable

## Manual Razorpay Test Mode script
Before production:
1. create a new listing order
2. complete a test payment
3. close/ignore browser success and confirm webhook alone can publish it
4. replay captured webhook and verify no double increment
5. create an existing-listing raise and verify only difference is charged
6. run two browsers against #1 and complete both payments
7. verify final totals and derived ordering
8. verify bad HMAC fails
9. verify blocked URL fails
10. verify query/fragment variants map to the same listing

## Production gate
Do not enable live keys until all payment/concurrency tests pass and the manual Test Mode script is complete.

# PRODUCT_BIBLE.md
Status: LOCKED.

## 1. Product identity
1. The product is `Urrich` at `urrich.lol`.
2. It is a public pay-to-rank leaderboard for public websites/products and X handles.
3. Higher **verified lifetime paid total** means higher all-time rank.
4. It is inspired by the pay-to-rank mechanic popularized by outbid.lol but must use original branding, copy, visual design, and code.
5. Company: `[COMPANY_LEGAL_NAME]`.
6. Support: `[SUPPORT_EMAIL]`.

## 2. v1 user experience
1. A visitor can view the leaderboard without an account.
2. A visitor can submit a valid HTTPS URL or X `@handle`.
3. A visitor chooses a target total or presses an action such as "Take #1".
4. The backend calculates the actual amount to charge.
5. Razorpay Checkout collects the payment.
6. The browser may show "processing" after checkout success.
7. The listing total and rank change only after backend fulfillment of a verified captured payment.
8. No login is required.
9. Optional payer email may be collected by Razorpay for receipt/support purposes, but it is not an account.

## 3. Pages
- `/` — all-time leaderboard
- `/today` — rolling 24-hour leaderboard
- `/categories` — category list
- `/category/[slug]` — category leaderboard
- `/product/[slug]` — listing detail
- `/rules`
- `/about`
- `/terms`
- `/privacy`
- claim/raise experience may be a modal or a dedicated `/claim` route
- no public admin UI in v1

## 4. Money law
All values are integer paise.
- `MIN_NEW_LISTING_PAISE = 50000` (₹500)
- `TAKE_NUMBER_ONE_GAP_PAISE = 50000` (₹500)
- `MIN_RAISE_PAISE = 10000` (₹100)

Rules:
1. New listing target must be at least ₹500.
2. Existing listing pays only `requested_target_total - captured_lifetime_total_at_quote`.
3. Existing target must be at least current total + ₹100.
4. "Take #1" prefills a target of current #1 lifetime total + ₹500.
5. A checkout quote is **not a rank reservation**.
6. If the board changes while Checkout is open, the payment still adds its verified amount to the chosen listing.
7. There are no automatic refunds because another listing moved first.
8. The UI must clearly explain this before checkout.
9. Never use floating-point rupees in persistence or calculations.

## 5. Ranking law
All-time:
- order by `lifetime_total_paise DESC`
- stable tie-break by `first_captured_at ASC`, then immutable listing id ASC

Today:
- sum captured payment amounts whose `captured_at >= now() - 24 hours`
- order by rolling-24h total DESC
- same deterministic tie-break

Category:
- all-time ordering filtered by category

Important:
- Do **not** persist "rank = 1,2,3..." as mutable state.
- Rank is derived at query time from verified ledger/listing totals.
- Hidden/taken-down listings are excluded from public boards.

## 6. Listing identity
Accepted input:
- HTTPS URL
- X handle in `@username` form

Canonical key:
- X: `x:@username` lowercased
- URL: lowercase hostname + normalized path, HTTPS only
- remove fragment
- remove query parameters entirely in v1
- remove trailing slash except root
- normalize default ports away
- IDN hostnames must be handled consistently

Examples:
- `https://Example.com/product/?utm_source=x#top` and `https://example.com/product` are one listing
- `@ExampleUser` becomes `x:@exampleuser`

Unique constraint:
- exactly one row per canonical `listing_key`

## 7. Link policy
Reject:
- non-HTTPS URLs
- localhost
- loopback addresses
- private/RFC1918 network destinations
- link-local destinations
- cloud metadata addresses
- bare IP destinations unless explicitly allowed later
- Telegram group/channel links
- WhatsApp links
- Discord invite links
- Signal group links
- known URL shorteners
- obvious adult/illegal-content hosts on the configured denylist

v1 metadata preview exception:
- `POST /api/listings/preview` may fetch only the canonical HTTPS page needed for a temporary metadata preview
- DNS must be resolved and every address proven public before connecting
- the connection must be pinned to a validated address to reasonably prevent DNS rebinding
- each redirect is handled manually, re-normalized, re-resolved, and revalidated; maximum 3 redirects
- total fetch time is approximately 5 seconds and HTML is capped at 1 MiB
- only HTML/XHTML is parsed; no scripts execute and no browser automation is used
- the endpoint is rate-limited and never creates listing/payment rows
- no other feature may fetch submitted URLs, screenshots, arbitrary images, or user-selected proxy targets
- X handles use the existing derived fallback and are not fetched

## 8. Listing metadata
- title: required in storage, maximum 80 characters; suggested from Open Graph/Twitter/HTML title with hostname fallback
- tagline: optional, maximum 160 characters
- category: required in storage from the server-owned allowlist and manually selected by the user
- canonical destination URL
- hostname
- optional validated HTTPS image URL
- optional validated HTTPS favicon URL
- slug
- click count
- public status

Once a listing exists:
- a subsequent anonymous raise uses the existing saved title, tagline, URL, category, image, and favicon
- only admin moderation may change metadata
This prevents anonymous metadata hijacking.

## 9. Categories
Keep a short server-owned allowlist:
- AI & Agents
- Developer Tools
- SaaS
- Marketing & Growth
- Design & Creative
- Productivity
- Commerce
- Education
- Finance
- Other

Do not add AI classification in v1.

## 10. Payments
Provider: Razorpay only.

Local states:
- `order_created`
- `captured`
- `failed`
- `expired` may be used for stale unpaid local records

Only `captured` contributes to ranking.

Required principle:
- Checkout.js success is UX only.
- The server is the sole fulfillment authority.

## 11. Clicks
- Public outbound clicks go through a server route containing a listing identifier/slug.
- Server loads the stored canonical URL.
- Server atomically increments click count.
- Server responds with a redirect to the stored canonical URL.
- Never accept an arbitrary redirect target from a query string.

## 12. Moderation
Admin actions use a secret server-side header in v1.
Admin can:
- hide a listing
- restore a listing
- edit safe metadata if necessary

Moderation never deletes the payment ledger.
A late valid payment for a hidden listing is still recorded, but the listing remains hidden.

## 13. Required disclosure
Public UI must clearly state that:
- rankings are paid placements
- higher verified payment totals rank higher
- payment buys placement/visibility, not endorsement
- checkout is not a rank reservation
- payment finality/refund terms are governed by the published terms and applicable law

## 14. Forbidden v1 scope
Do not add:
- user accounts
- JWT/OAuth/Google login
- profiles
- Stripe, Polar, Dodo, Juspay, or another payment provider
- automatic refunds
- card/UPI/bank-detail storage
- chat/comments/likes/votes
- referral system
- affiliate payouts
- AI category classifier
- websocket/realtime infrastructure
- Redis
- queues/workers
- microservices
- Kubernetes
- CMS
- public admin dashboard
- hospital/EMR/patient/doctor/audio modules

## 15. Simplicity principle
Prefer the smallest implementation that correctly protects money and ranking.
Complexity is allowed only when it closes a concrete correctness or security gap.

## 16. Definition of product success
v1 is ready for production review when:
- local setup is one documented command sequence
- mobile and desktop UI work
- a new listing can pay and appear only after verified capture
- an existing listing is charged only the calculated difference
- concurrent payments cannot lose or double-count money
- webhook replay is harmless
- bad signatures and mismatched payment fields cannot fulfill
- all-time/today/category boards are deterministic
- outbound clicks are safe
- moderation works
- build, tests, and production Docker images pass

# SECURITY.md

## Secrets
Server-only:
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `ADMIN_SECRET`
- database credentials

Public:
- Razorpay key id may be exposed where Razorpay Checkout requires it.

Never put server secrets into `NEXT_PUBLIC_*`.

## Input validation
Use Zod at every public mutation boundary.
Validate:
- URL/handle
- title length
- tagline length
- category allowlist
- requested target total
- ids/slugs
- idempotency key format

Reject unexpected fields where practical.

## URL safety
The only server-side submitted-URL fetch is the website metadata preview endpoint.
It is not a generic proxy and must never return fetched HTML.

For submitted destinations:
- HTTPS only
- no credentials in URL
- no localhost
- no loopback/private/link-local/cloud metadata destinations
- no bare IP by default
- deny known messaging invite/group links and URL shorteners
- normalize before uniqueness check
- store canonical URL
- outbound redirect target comes only from database
- resolve DNS before preview fetching and reject if any answer is non-public
- pin the network connection to a validated resolved address
- manually validate and re-resolve every redirect, maximum 3
- enforce a total timeout near 5 seconds, 1 MiB response cap, and HTML/XHTML content type
- send no browser cookies, authorization, or user-controlled request headers
- never proxy arbitrary images; return only validated HTTPS metadata URLs

Future screenshots, browser rendering, arbitrary image proxying, or additional fetch paths remain forbidden until this security specification is intentionally updated again.

## Payment security
- HMAC verify raw webhook body
- server-side Razorpay fetch before fulfillment
- exact expected amount check
- exact INR check
- exact order id check
- unique payment id
- unique event id where available
- no frontend fulfillment endpoint
- no "mark paid" admin shortcut

## HTTP security
- secure headers/Helmet
- strict CORS: known frontend origins only
- production HTTPS
- reasonable body-size limits
- rate limit checkout creation
- rate limit admin routes
- tighter rate limit on repeated invalid submissions
- trust proxy configured correctly behind AWS ALB

## Admin
No public CMS.
Admin mutation routes require `x-admin-secret` or equivalent server-only secret check.
Use constant-time comparison where appropriate.
Do not expose secret in frontend.

## Database
- use parameterized Drizzle queries
- least-privilege application DB user where feasible
- production database not publicly reachable
- migrations are reviewed and run deliberately
- payment ledger records are not hard-deleted by normal app flows

## Logging
Log:
- request id
- endpoint
- response status
- timing
- Razorpay order/payment/event ids where useful
- fulfillment result
- reason code for rejected payment

Do not log:
- secrets
- full payment payloads by default
- raw credentials
- sensitive payer details unless operationally required

## Abuse/moderation
- title/tagline are plain text, escaped by the UI
- do not render arbitrary HTML
- no user-supplied script, iframe, or image HTML
- anonymous users cannot mutate metadata of an already-live listing
- admin can hide abusive listings without deleting accounting history

## Supply chain
- lock dependencies
- avoid unnecessary libraries
- run audit tooling as advisory, then assess real exploitability
- keep payment and framework dependencies current

## Production checklist
Before live keys:
- test mode completely passes
- webhook secret is strong and distinct from API secret
- test and live env vars are separated
- live DB backup/restore path is tested
- HTTPS is enforced
- public DB access is disabled
- CORS is production-specific
- default admin secret is impossible
- source maps/logging do not leak secrets

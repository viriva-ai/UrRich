# Phase 4 — Hardening + Moderation

Read `docs/SECURITY.md` and the whole product bible.

Implement:
- rate limiting for checkout and admin mutation routes
- strict production CORS
- security headers/Helmet
- proxy configuration appropriate for AWS ALB
- request IDs and safe structured logs
- click tracking + safe stored-destination redirect
- admin secret middleware
- hide listing
- restore listing
- safe metadata correction
- hidden listing excluded from boards
- payment ledger never deleted by moderation
- safe error envelope
- body-size limits
- content escaping/no arbitrary HTML
- legal page placeholders and paid-placement disclosure

Review URL handling again. There must be no server-side arbitrary URL fetching in v1.

Definition of Done:
- blocked links rejected
- click redirect cannot become an open redirect
- anonymous user cannot change metadata of a live listing
- hidden listing stays hidden after valid late payment
- secrets absent from client bundle/logs
- security-related tests pass
- build/typecheck/lint/tests pass

Stop after reporting results.

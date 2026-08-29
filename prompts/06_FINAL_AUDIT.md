# Phase 6 — Final Audit

Do not add features.

First perform a read-only audit against every `/docs` file.

Check:
1. Can any path other than verified `payment.captured` fulfillment increase a paid total?
2. Can any webhook replay double-count?
3. Can concurrent payments lose an increment?
4. Can two new submissions create duplicate listings?
5. Can a stale checkout corrupt rank?
6. Can a browser forge amount/currency/order/listing?
7. Can a submitted URL trigger SSRF?
8. Can outbound redirect be turned into an open redirect?
9. Can a captured state regress?
10. Can anonymous users alter a live listing's metadata?
11. Are ranks derived, not stored?
12. Does Today mean rolling 24 hours?
13. Are all money values integer paise?
14. Are all secrets server-only?
15. Are 3000/4000/5432 correct locally and only 443 public in production?
16. Did unnecessary abstractions/dependencies creep in?
17. Is the UI original and mobile-friendly?
18. Do tests actually exercise PostgreSQL concurrency/uniqueness?
19. Do fresh install, migration, test, build, and startup instructions work?
20. Are legal/payment-disclosure placeholders obvious for human review?

Then fix only confirmed issues.

Run the full test/build/lint/typecheck suite.

Finish with:
- PASS/FAIL for each item
- exact remaining production blockers
- final local startup commands
- final deployment sequence
- no marketing commentary

# Paste this into Claude Code first

Read `CLAUDE.md` and every file in `/docs` before making changes.

This repository currently contains the specification pack, not an application. Build the product defined by the specs.

Before coding:
1. summarize the locked product in no more than 12 bullets
2. identify the five highest-risk correctness requirements
3. show the exact file tree you intend to create for Phase 1
4. check for contradictions among the specs; if one exists, `docs/PRODUCT_BIBLE.md` wins

Then execute **Phase 1 only** from `prompts/01_PHASE_1_FOUNDATION.md`.

Do not implement Razorpay fulfillment yet.
Do not add features outside the bible.
Keep code simple, readable, and production-minded.

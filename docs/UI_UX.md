# UI_UX.md

## Design goal
The site should feel unusually simple, premium, fast, and confident.
It must not look like a pixel clone of outbid.lol.

## Visual direction
- original Urrich wordmark
- clean editorial typography
- strong whitespace
- one restrained accent color
- clear rank numerals
- subtle borders and elevation
- minimal animation
- no casino visual language
- no fake urgency timers
- responsive first

Do not copy another product's exact color palette, page composition, wording, icons, or logos.

## Homepage
Above the fold:
- product name
- one-line explanation: paid public ranking, clearly disclosed
- claim/submit control
- current #1 context
- obvious navigation to Today, Categories, Rules

Leaderboard row/card:
- rank
- title
- canonical hostname or X handle
- tagline
- category
- verified lifetime paid total
- outbound click count
- action to raise/take #1
- "Paid ranking" disclosure in an unobtrusive but visible place

Top-three hierarchy:
- group ranks 1-3 as the visible front runners
- make rank 1 modestly larger or higher contrast than ranks 2-3
- use size, position, labels, and contrast rather than color alone
- keep ranks below the top three visible so the board does not become demotivating
- use restrained feedback and motion; no chance rewards, flashing effects, fake progress, artificial scarcity, or pressure copy

Desktop may use table-like rows.
Mobile must become easy-to-scan stacked cards rather than a squeezed table.

## Claim / raise flow
Use a modal or focused page.

New listing:
1. URL or @handle
2. show "Fetching website details..." for HTTPS URLs
3. show title, description, hostname, favicon, and optional Open Graph image preview
4. allow review of suggested title/description; category remains manually selected
5. choose target total or "Take #1"
6. compact authoritative backend quote
7. clear explanation of charge and non-reservation
8. Razorpay

Existing listing:
- load existing metadata
- do not allow anonymous metadata edits
- choose new target
- show current total
- show amount charged = difference
- if taking #1, show that the quote is not a reservation

## Payment UX states
- ready
- opening checkout
- payment submitted / verifying
- captured
- failed
- verification delayed

Never display "rank updated" until backend polling reports captured.

If checkout handler fires first:
"Payment submitted. Verifying with Razorpay..."
Then poll backend status with bounded retry and an option to refresh.

## Product page
Show:
- rank
- title/tagline
- destination
- category
- lifetime total
- click count
- action to raise
- paid-placement disclosure

Do not imply editorial endorsement.

## Today
Clearly label "Rolling last 24 hours".
Do not imply calendar-day totals.

## Categories
Simple category cards with number of live listings and link to board.
Do not over-design.

## Legal pages
Readable typography.
Rules page must plainly explain:
- cumulative totals
- difference charging
- non-reservation of rank
- webhook-confirmed ranking
- ties
- today window
- moderation
- refund/finality policy subject to applicable law

## Accessibility
- keyboard navigable
- visible focus states
- semantic buttons/links
- form labels
- error messages associated with fields
- reasonable color contrast
- modal focus management
- avoid motion dependence

## Performance
- public board should render quickly
- do not ship heavy chart libraries
- avoid unnecessary client-side state
- use server rendering where it simplifies the page
- lazy load Razorpay Checkout script only when needed

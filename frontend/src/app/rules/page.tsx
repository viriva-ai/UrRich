import type { Metadata } from "next";

import { LegalPage } from "@/components/legal-page";
import { getPublicPageContext } from "@/lib/board-data";

export const metadata: Metadata = { title: "Rules" };

export default function RulesPage() {
  const context = getPublicPageContext();
  return (
    <LegalPage {...context} eyebrow="Plain-language policy" title="Rules" summary="How paid placement, quoting, verification, ties, and moderation work.">
      <h2>Paid placement</h2><p>Higher verified lifetime payment totals rank higher. Placement is purchased visibility, not an endorsement by {context.appName}.</p>
      <h2>Targets and charges</h2><p>A new listing targets at least ₹500. Existing listings pay only the difference between the requested target and the verified lifetime total at quote time, with a minimum ₹100 raise.</p>
      <h2>No rank reservation</h2><p>A quote is a snapshot. Another listing may move while Checkout is open. A later captured payment still adds its exact verified amount, and final position follows the resulting totals.</p>
      <h2>Verification</h2><p>The browser never marks a listing paid. Totals change only after a signed Razorpay <code>payment.captured</code> webhook is verified and the payment is fetched and matched server-side.</p>
      <h2>Ties and today</h2><p>Lifetime ties use first captured time and then immutable listing id. Today means the rolling preceding 24 hours, not the current calendar day.</p>
      <h2>Moderation and finality</h2><p>Listings may be hidden without deleting their payment ledger. Payment finality and refund terms are governed by the published terms and applicable law; there are no automatic refunds because board position changed.</p>
    </LegalPage>
  );
}
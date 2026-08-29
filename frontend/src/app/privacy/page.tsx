import type { Metadata } from "next";

import { LegalPage } from "@/components/legal-page";
import { getPublicPageContext } from "@/lib/board-data";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  const context = getPublicPageContext();
  return (
    <LegalPage {...context} eyebrow="Human review required" title="Privacy" summary="Draft privacy disclosure. Confirm actual processors and retention periods before launch.">
      <p className="legal-warning">This draft must be reviewed against the deployed infrastructure, Razorpay account configuration, logs, analytics, and applicable Indian privacy law.</p>
      <h2>Public listing data</h2><p>Titles, taglines, categories, destinations, images, favicons, paid totals, ranks, and click counts are intended to be public.</p>
      <h2>Website previews</h2><p>When a website URL is previewed, the server temporarily requests its public HTML using an identifiable user agent and without browser cookies or credentials. The destination may observe the server IP address. Fetched HTML is not stored; reviewed metadata is stored only when checkout creates a listing.</p>
      <h2>External artwork</h2><p>Listing images and favicons load directly from their public HTTPS source without a referrer. That source may observe a viewer&apos;s IP address and browser request. This application does not provide an arbitrary image proxy.</p>
      <h2>Payment data</h2><p>Razorpay processes payment instruments. This application does not store card, UPI, or bank credentials. Limited order/payment identifiers are retained for verification, accounting, abuse prevention, and support.</p>
      <h2>Technical data</h2><p>Operational logs may contain request identifiers, route, status, timing, and gateway identifiers. Secrets and complete gateway payloads should not be logged.</p>
      <h2>Contact</h2><p>Privacy questions: {context.supportEmail}. Operator: {context.companyName}, {context.domain}.</p>
    </LegalPage>
  );
}
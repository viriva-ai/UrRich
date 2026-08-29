import type { Metadata } from "next";

import { LegalPage } from "@/components/legal-page";
import { getPublicPageContext } from "@/lib/board-data";

export const metadata: Metadata = { title: "Terms" };

export default function TermsPage() {
  const context = getPublicPageContext();
  return (
    <LegalPage {...context} eyebrow="Human review required" title="Terms" summary="Draft product terms. Replace placeholders and obtain legal review before accepting live payments.">
      <p className="legal-warning">Not production legal advice. Company, jurisdiction, tax, cancellation, refund, dispute, and statutory-consumer-rights language must be reviewed before launch.</p>
      <h2>Service</h2><p>{context.appName} provides paid public placement. Buying placement does not buy endorsement, ownership, guaranteed clicks, or a reserved rank.</p>
      <h2>Payment and position</h2><p>Charges are shown before Checkout. Position can change at any time as other verified payments arrive. Automatic refunds are not issued solely because position changed.</p>
      <h2>Acceptable listings</h2><p>Destinations must be public, lawful, HTTPS, and permitted by the published listing policy. We may hide abusive or unlawful listings while retaining required accounting records.</p>
      <h2>Contact</h2><p>Operator: {context.companyName}. Domain: {context.domain}. Support: {context.supportEmail}.</p>
    </LegalPage>
  );
}
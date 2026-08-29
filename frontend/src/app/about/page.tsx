import type { Metadata } from "next";

import { LegalPage } from "@/components/legal-page";
import { getPublicPageContext } from "@/lib/board-data";

export const metadata: Metadata = { title: "About" };

export default function AboutPage() {
  const context = getPublicPageContext();
  return (
    <LegalPage {...context} eyebrow="About the board" title={`About ${context.appName}`} summary="A small, transparent paid-placement leaderboard for public products and X handles.">
      <h2>What this is</h2><p>{context.appName} makes one commercial mechanism easy to inspect: verified cumulative payment determines public position.</p>
      <h2>What this is not</h2><p>It is not editorial scoring, investment advice, a quality certification, or a claim that one listed product is better than another.</p>
      <h2>Operator</h2><p>Before launch, replace this placeholder with the reviewed legal identity: {context.companyName}, operating at {context.domain}. Support: {context.supportEmail}.</p>
    </LegalPage>
  );
}
import type { ReactNode } from "react";

import { PageIntro } from "./page-intro";
import { PublicShell } from "./public-shell";

type LegalPageProps = {
  appName: string;
  isMock: boolean;
  eyebrow: string;
  title: string;
  summary: string;
  children: ReactNode;
};

export function LegalPage({
  appName,
  isMock,
  eyebrow,
  title,
  summary,
  children,
}: LegalPageProps) {
  return (
    <PublicShell appName={appName} isMock={isMock}>
      <PageIntro eyebrow={eyebrow} title={title} summary={summary} />
      <article className="prose-page">{children}</article>
    </PublicShell>
  );
}
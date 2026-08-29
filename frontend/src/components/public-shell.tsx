import Link from "next/link";
import type { ReactNode } from "react";

import { BrandMark } from "@/components/brand-mark";

type PublicShellProps = {
  appName: string;
  isMock: boolean;
  children: ReactNode;
};

const navigation = [
  { href: "/", label: "All time" },
  { href: "/today", label: "Today" },
  { href: "/categories", label: "Categories" },
  { href: "/rules", label: "Rules" },
] as const;

export function PublicShell({ appName, isMock, children }: PublicShellProps) {
  return (
    <div className="site-shell">
      <header className="site-header">
        <Link className="wordmark" href="/" aria-label={`${appName} home`}>
          <BrandMark className="wordmark-mark" />
          <span>{appName}</span>
        </Link>
        <nav className="site-nav" aria-label="Primary navigation">
          {navigation.map((item) => (
            <Link className="nav-link" href={item.href} key={item.href}>
              {item.label}
            </Link>
          ))}
          <Link className="header-claim-link" href="/#claim">
            Submit
          </Link>
        </nav>
      </header>

      {isMock ? (
        <div className="preview-notice" role="status">
          <span className="preview-dot" aria-hidden="true" />
          Local preview: sample records only. No payment or external API is active.
        </div>
      ) : null}

      <main id="main-content">{children}</main>

      <footer className="site-footer">
        <div>
          <p className="footer-brand">
            <BrandMark className="footer-brand-mark" />
            <span>{appName}</span>
          </p>
          <p>Paid rankings, clearly marked.</p>
        </div>
        <nav className="footer-nav" aria-label="Footer navigation">
          <Link href="/about">About</Link>
          <Link href="/rules">Rules</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
        </nav>
        <p>{isMock ? "Local preview" : "Public board"}</p>
      </footer>
    </div>
  );
}
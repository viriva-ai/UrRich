import type { Metadata } from "next";
import "./globals.css";
import "./public-pages.css";
import "./checkout.css";

export const metadata: Metadata = {
  title: {
    default: "Urrich",
    template: "%s | Urrich",
  },
  description:
    "A public paid-placement leaderboard ranked by verified lifetime payments.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import Link from "next/link";

import { PageIntro } from "@/components/page-intro";
import { PublicShell } from "@/components/public-shell";
import { getCategoriesPageData } from "@/lib/board-data";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  const data = await getCategoriesPageData();
  return (
    <PublicShell appName={data.appName} isMock={data.isMock}>
      <PageIntro
        eyebrow="Browse the board"
        title="Categories"
        summary="A short, server-owned category list. Listings choose from these labels; no automated classification is used."
      />
      <div className="category-grid">
        {data.items.map((category, index) => (
          <Link href={`/category/${category.slug}`} key={category.slug}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <h2>{category.name}</h2>
            <p>
              {category.liveListingCount} verified {category.liveListingCount === 1 ? "listing" : "listings"}
            </p>
          </Link>
        ))}
      </div>
    </PublicShell>
  );
}
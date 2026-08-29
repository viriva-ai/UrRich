import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageIntro } from "@/components/page-intro";
import { PublicShell } from "@/components/public-shell";
import { RankedList } from "@/components/ranked-list";
import { getCategoryPageData } from "@/lib/board-data";

export const metadata: Metadata = { title: "Category" };

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    notFound();
  }
  const board = await getCategoryPageData(slug);
  if (!board) {
    notFound();
  }

  return (
    <PublicShell appName={board.appName} isMock={board.isMock}>
      <PageIntro
        eyebrow="Category leaderboard"
        title={board.category.name}
        summary="All-time paid ranking within this category, ordered by verified lifetime totals with deterministic ties."
      />
      <RankedList items={board.items} isMock={board.isMock} metric="lifetime" />
    </PublicShell>
  );
}
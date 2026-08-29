import type { Metadata } from "next";

import { PageIntro } from "@/components/page-intro";
import { PublicShell } from "@/components/public-shell";
import { RankedList } from "@/components/ranked-list";
import { getTodayPageData } from "@/lib/board-data";

export const metadata: Metadata = { title: "Today" };

export default async function TodayPage() {
  const board = await getTodayPageData();
  return (
    <PublicShell appName={board.appName} isMock={board.isMock}>
      <PageIntro
        eyebrow="Momentum"
        title="Rolling last 24 hours"
        summary="Only verified captured payments from the preceding 24 hours count here. This is a rolling window, not a calendar-day chart."
      />
      <RankedList items={board.items} isMock={board.isMock} metric="today" />
    </PublicShell>
  );
}
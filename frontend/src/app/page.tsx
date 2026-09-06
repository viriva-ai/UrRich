import { ClaimWorkflow } from "@/components/claim-workflow";
import { Leaderboard } from "@/components/leaderboard";
import { PublicShell } from "@/components/public-shell";
import { getAllTimeBoard } from "@/lib/board-data";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const board = await getAllTimeBoard();
  const query = await searchParams;
  const readString = (value: string | string[] | undefined) =>
    typeof value === "string" ? value.slice(0, 2_048) : undefined;

  return (
    <PublicShell appName={board.appName} isMock={board.isMock}>
      <section className="claim-hero" id="claim" aria-labelledby="page-title">
        <h1 className="claim-headline" id="page-title">Claim the next top spot</h1>
        <p className="claim-summary">
          Paste a public URL or X handle, review its details, then choose the verified total you want to reach.
        </p>

        <ClaimWorkflow
          appName={board.appName}
          categories={board.categories}
          isMock={board.isMock}
          initialDestination={readString(query.destination)}
        />

        <p className="claim-disclosure">
          A quote is not a rank reservation. The board changes only after a captured payment is verified by the backend.
        </p>
      </section>

      <section
        className="board-section"
        id="leaderboard"
        aria-labelledby="leaderboard-title"
      >
        <div className="section-heading">
          <div>
            <p className="eyebrow">All-time standings</p>
            <h2 id="leaderboard-title">Paid leaderboard</h2>
          </div>
          <p className="board-count">
            {board.items.length} {board.items.length === 1 ? "listing" : "listings"}
          </p>
        </div>
        <Leaderboard
          categories={board.categories}
          items={board.items}
        />
      </section>
    </PublicShell>
  );
}

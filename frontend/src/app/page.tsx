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
          <p className="eyebrow">India&apos;s transparent paid leaderboard</p>
          <h1 className="claim-headline" id="page-title">Claim the next top spot</h1>
          <p className="claim-summary">
            Paste a public URL or X handle, review its website details, then
            choose the verified total you want to reach.
          </p>

          <ClaimWorkflow
            appName={board.appName}
            categories={board.categories}
            isMock={board.isMock}
            initialDestination={readString(query.destination)}
          />

          <p className="claim-disclosure">
            A quote is not a rank reservation. The board changes only after a
            captured payment is verified by the backend.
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
            activity={board.activity}
            categories={board.categories}
            isMock={board.isMock}
            items={board.items}
            todayItems={board.todayItems}
          />
        </section>

        <section
          className="rules-band"
          id="how-ranking-works"
          aria-labelledby="rules-title"
        >
          <p className="eyebrow">How ranking works</p>
          <h2 id="rules-title">Paid placement, without fine print tricks.</h2>
          <div className="rule-grid">
            <p>
              Higher verified lifetime payment totals rank higher. Payment buys
              visibility, never editorial endorsement.
            </p>
            <p>
              Checkout quotes are snapshots, not rank reservations. A changing
              board never changes what a captured payment adds.
            </p>
            <p>
              Positions update only after the server verifies a captured
              Razorpay payment. Browser callbacks cannot change the board.
            </p>
          </div>
        </section>
    </PublicShell>
  );
}

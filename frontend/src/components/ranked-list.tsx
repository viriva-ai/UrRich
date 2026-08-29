import Link from "next/link";

import type { BoardItem, TodayBoardItem } from "@/lib/board-types";
import {
  formatCount,
  formatPaise,
  productInitials,
  toneForRank,
} from "@/lib/format";

type RankedListProps = {
  items: Array<BoardItem | TodayBoardItem>;
  isMock: boolean;
  metric: "lifetime" | "today";
};

export function RankedList({ items, isMock, metric }: RankedListProps) {
  if (items.length === 0) {
    return (
      <div className="route-empty">
        <h2>No verified listings yet</h2>
        <p>Captured payments will appear here after backend verification.</p>
      </div>
    );
  }

  return (
    <div className="route-board" role="table" aria-label="Paid rankings">
      <div className="route-board-head" role="row">
        <span role="columnheader">Rank</span>
        <span role="columnheader">Listing</span>
        <span role="columnheader">Category</span>
        <span role="columnheader">
          {metric === "today" ? "Last 24 hours" : "Lifetime total"}
        </span>
      </div>
      {items.map((item) => {
        const amount =
          metric === "today" && "todayTotalPaise" in item
            ? item.todayTotalPaise
            : item.lifetimeTotalPaise;
        return (
          <article className="route-board-row" role="row" key={item.id}>
            <span className="route-rank" role="cell">
              {item.rank.toString().padStart(2, "0")}
            </span>
            <div className="route-listing" role="cell">
              <span
                className={`product-mark product-tone-${toneForRank(item.rank)}`}
                aria-hidden="true"
              >
                {productInitials(item.title)}
              </span>
              <div>
                <Link href={`/product/${item.slug}`}>{item.title}</Link>
                <p>{item.tagline}</p>
                <small>
                  {item.displayTarget} · {formatCount(item.clickCount)} clicks
                </small>
              </div>
            </div>
            <span className="route-category" role="cell">
              {item.category}
            </span>
            <div className="route-total" role="cell">
              <strong>{formatPaise(amount)}</strong>
              <small>{isMock ? "Sample total" : "Verified paid total"}</small>
            </div>
          </article>
        );
      })}
    </div>
  );
}
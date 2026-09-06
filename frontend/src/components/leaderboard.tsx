"use client";

import Link from "next/link";
import { startTransition, useDeferredValue, useState } from "react";

import { ListingArtwork } from "@/components/listing-artwork";
import type {
  BoardItem,
  CategorySummary,
} from "@/lib/board-types";
import { formatCount, formatPaise } from "@/lib/format";

type LeaderboardProps = {
  categories: CategorySummary[];
  items: BoardItem[];
};

const PAGE_SIZE = 25;

export function Leaderboard({
  categories,
  items,
}: LeaderboardProps) {
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [page, setPage] = useState(1);
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());

  if (items.length === 0) {
    return (
      <div className="empty-board">
        <h3>No verified listings yet</h3>
        <p>The board will populate after the first verified captured payment.</p>
      </div>
    );
  }

  const filteredItems = items.filter((item) => {
    const matchesCategory =
      selectedCategory === "All" || item.category === selectedCategory;
    const searchableText = [
      item.title,
      item.tagline ?? "",
      item.displayTarget,
      item.category,
    ]
      .join(" ")
      .toLowerCase();
    return matchesCategory && searchableText.includes(deferredQuery);
  });
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount);
  const pageItems = filteredItems.slice(
    (activePage - 1) * PAGE_SIZE,
    activePage * PAGE_SIZE,
  );

  function chooseCategory(category: string) {
    startTransition(() => {
      setSelectedCategory(category);
      setPage(1);
    });
  }

  function choosePage(nextPage: number) {
    startTransition(() => setPage(nextPage));
  }

  return (
    <div className="board-content">
      <div className="board-tools">
        <div className="category-rail" aria-label="Filter by category">
          <button
            aria-pressed={selectedCategory === "All"}
            className={selectedCategory === "All" ? "category-active" : ""}
            onClick={() => chooseCategory("All")}
            type="button"
          >
            All
            <span>{items.length}</span>
          </button>
          {categories
            .filter((category) => category.liveListingCount > 0)
            .map((category) => (
              <button
                aria-pressed={selectedCategory === category.name}
                className={
                  selectedCategory === category.name ? "category-active" : ""
                }
                key={category.slug}
                onClick={() => chooseCategory(category.name)}
                type="button"
              >
                {category.name}
                <span>{category.liveListingCount}</span>
              </button>
            ))}
        </div>

        <label className="board-search">
          <span className="sr-only">Search the all-time leaderboard</span>
          <span aria-hidden="true">⌕</span>
          <input
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="Search products"
            type="search"
            value={query}
          />
        </label>
      </div>

      <div className="leaderboard" role="table" aria-label="All-time rankings">
        {pageItems.map((item) => (
          <article className="leaderboard-row" role="row" key={item.id}>
            <span className={`lb-rank${item.rank === 1 ? " lb-rank-1" : ""}`} role="cell">
              #{item.rank}
            </span>
            <ListingArtwork
              className="lb-logo"
              faviconUrl={item.faviconUrl}
              imageUrl={item.imageUrl}
              title={item.title}
            />
            <div className="lb-listing" role="cell">
              <Link href={`/product/${item.slug}`} className="lb-title">
                {item.title}
              </Link>
              {item.tagline ? (
                <span className="lb-tagline">{item.tagline}</span>
              ) : null}
            </div>
            <span className="lb-visits" role="cell">
              {formatCount(item.clickCount)} visits
            </span>
            <span className="lb-total" role="cell">
              {formatPaise(item.lifetimeTotalPaise)}
            </span>
            <a className="lb-outbid" href="#claim" role="cell">
              {item.rank === 1 ? "Raise" : "Outbid"}
            </a>
          </article>
        ))}
      </div>

      {pageCount > 1 ? (
        <nav className="board-pages" aria-label="Leaderboard pages">
          {Array.from({ length: pageCount }, (_, index) => (
            <button
              aria-current={activePage === index + 1 ? "page" : undefined}
              className={activePage === index + 1 ? "page-active" : ""}
              key={index}
              onClick={() => choosePage(index + 1)}
              type="button"
            >
              {index + 1}
            </button>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
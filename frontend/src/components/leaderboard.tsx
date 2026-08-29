"use client";

import Link from "next/link";
import { startTransition, useDeferredValue, useState } from "react";

import { ListingArtwork } from "@/components/listing-artwork";
import type {
  ActivityItem,
  BoardItem,
  CategorySummary,
  TodayBoardItem,
} from "@/lib/board-types";

type LeaderboardProps = {
  activity: ActivityItem[];
  categories: CategorySummary[];
  items: BoardItem[];
  isMock: boolean;
  todayItems: TodayBoardItem[];
};

const PAGE_SIZE = 7;

export function Leaderboard({
  activity,
  categories,
  items,
  isMock,
  todayItems,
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

  const frontRunners = items.slice(0, 3);
  const isDefaultView = selectedCategory === "All" && deferredQuery === "";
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
  const fieldItems = isDefaultView ? items.slice(3) : filteredItems;
  const pageCount = Math.max(1, Math.ceil(fieldItems.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount);
  const pageItems = fieldItems.slice(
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
      <section className="front-runners" aria-labelledby="front-runners-title">
        <div className="front-runners-heading">
          <h3 id="front-runners-title">Front runners</h3>
          <p>
            {isMock
              ? "Top three sample lifetime totals"
              : "Top three by verified lifetime total"}
          </p>
        </div>
        <div className="front-runners-grid">
          {frontRunners.map((item) => (
            <article
              className={`leader-card leader-card-rank-${item.rank}`}
              key={item.id}
              aria-label={`Rank ${item.rank}: ${item.title}`}
            >
              <div className="leader-card-topline">
                <span className="leader-rank">
                  {item.rank.toString().padStart(2, "0")}
                </span>
                <span className="leader-position">
                  {item.rank === 1 ? "Board leader" : `Rank ${item.rank}`}
                </span>
              </div>
              <div className="leader-identity">
                <ListingArtwork
                  className={`leader-monogram product-tone-${toneForRank(item.rank)}`}
                  faviconUrl={item.faviconUrl}
                  imageUrl={item.imageUrl}
                  title={item.title}
                />
                <div>
                  <h4><Link href={`/product/${item.slug}`}>{item.title}</Link></h4>
                  <p>{item.displayTarget}</p>
                </div>
              </div>
              <p className="leader-tagline">{item.tagline}</p>
              <div className="leader-card-footer">
                <div>
                  <p className="leader-card-label">
                    {isMock ? "Sample lifetime total" : "Verified lifetime total"}
                  </p>
                  <p className="leader-card-total">
                    {formatPaise(item.lifetimeTotalPaise)}
                  </p>
                </div>
                <div className="leader-card-meta">
                  <span>{item.category}</span>
                  <span>{formatCount(item.clickCount)} clicks</span>
                  <a className="leader-card-action" href="#claim">
                    {item.rank === 1 ? "Raise total" : "Take #1"}
                  </a>
                </div>
              </div>
              <span className="leader-watermark" aria-hidden="true">
                {item.rank.toString().padStart(2, "0")}
              </span>
            </article>
          ))}
        </div>
      </section>

      {todayItems.length > 0 ? (
        <section className="today-panel" id="today" aria-labelledby="today-title">
          <div className="today-heading">
            <div>
              <p className="section-kicker">Momentum</p>
              <h3 id="today-title">Rolling last 24 hours</h3>
            </div>
            <p>{isMock ? "Sample captured totals" : "Verified captured totals"}</p>
          </div>
          <div className="today-grid">
            {todayItems.slice(0, 3).map((item) => (
              <article className="today-card" key={item.id}>
                <span className="today-rank">#{item.rank}</span>
                <ListingArtwork
                  className={`product-mark product-tone-${toneForRank(item.rank + 2)}`}
                  faviconUrl={item.faviconUrl}
                  imageUrl={item.imageUrl}
                  title={item.title}
                />
                <div className="today-identity">
                  <h4><Link href={`/product/${item.slug}`}>{item.title}</Link></h4>
                  <p>{item.displayTarget}</p>
                </div>
                <p className="today-total">{formatPaise(item.todayTotalPaise)}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {activity.length > 0 ? (
        <section className="activity-panel" aria-labelledby="activity-title">
          <div className="activity-heading">
            <span className="activity-signal" aria-hidden="true" />
            <h3 id="activity-title">
              {isMock ? "Sample activity" : "Latest activity"}
            </h3>
          </div>
          <div className="activity-rail" role="list">
            {activity.map((item, index) => (
              <article className="activity-item" key={item.id} role="listitem">
                <span
                  className={`activity-mark product-tone-${toneForRank(index + 1)}`}
                  aria-hidden="true"
                >
                  {productInitials(item.title)}
                </span>
                <div>
                  <h4>{item.title}</h4>
                  <p>
                    {formatPaise(item.amountPaise)} · {item.timeLabel}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section
        className="field-board"
        id="categories"
        aria-labelledby="field-board-title"
      >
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

        <div className="field-board-heading">
          <div>
            <h3 id="field-board-title">The field</h3>
            <p className="field-context">
              {isDefaultView
                ? "Ranks 4 and beyond"
                : "Global all-time positions matching your filter"}
            </p>
          </div>
          <p aria-live="polite">
            {fieldItems.length} {fieldItems.length === 1 ? "result" : "results"}
          </p>
        </div>

        {pageItems.length > 0 ? (
          <div
            className="leaderboard"
            role="table"
            aria-label="All-time product rankings"
          >
            <div className="leaderboard-header" role="row">
              <span role="columnheader">Rank</span>
              <span role="columnheader">Listing</span>
              <span role="columnheader">Category</span>
              <span role="columnheader">Lifetime total</span>
              <span role="columnheader">Action</span>
            </div>
            {pageItems.map((item) => (
              <article className="leaderboard-row" role="row" key={item.id}>
                <div className="rank-cell" role="cell">
                  <span className="rank-number" aria-label={`Rank ${item.rank}`}>
                    {item.rank.toString().padStart(2, "0")}
                  </span>
                </div>
                <div className="listing-cell" role="cell">
                  <ListingArtwork
                    className={`product-mark product-tone-${toneForRank(item.rank)}`}
                    faviconUrl={item.faviconUrl}
                    imageUrl={item.imageUrl}
                    title={item.title}
                  />
                  <div className="listing-copy">
                    <h4 className="listing-title"><Link href={`/product/${item.slug}`}>{item.title}</Link></h4>
                    {item.tagline ? (
                      <p className="listing-tagline">{item.tagline}</p>
                    ) : null}
                    <p className="listing-target">
                      {item.displayTarget} · {formatCount(item.clickCount)} clicks
                    </p>
                  </div>
                </div>
                <div className="category-cell" role="cell">
                  <span className="category-label">{item.category}</span>
                </div>
                <div className="total-cell" role="cell">
                  <p className="value-label">Lifetime total</p>
                  <p className="total-value">
                    {formatPaise(item.lifetimeTotalPaise)}
                  </p>
                  <span className="paid-label">
                    {isMock ? "Sample paid total" : "Verified paid total"}
                  </span>
                </div>
                <div className="click-cell" role="cell">
                  <a className="raise-link" href="#claim">
                    Raise
                  </a>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="filter-empty">
            <h4>No matching listings</h4>
            <p>Try another product name or category.</p>
          </div>
        )}

        {pageCount > 1 ? (
          <nav className="pagination" aria-label="Leaderboard pages">
            <button
              aria-label="Previous leaderboard page"
              disabled={activePage === 1}
              onClick={() => choosePage(activePage - 1)}
              type="button"
            >
              ←
            </button>
            {Array.from({ length: pageCount }, (_, index) => index + 1).map(
              (pageNumber) => (
                <button
                  aria-current={activePage === pageNumber ? "page" : undefined}
                  key={pageNumber}
                  onClick={() => choosePage(pageNumber)}
                  type="button"
                >
                  {pageNumber}
                </button>
              ),
            )}
            <button
              aria-label="Next leaderboard page"
              disabled={activePage === pageCount}
              onClick={() => choosePage(activePage + 1)}
              type="button"
            >
              →
            </button>
          </nav>
        ) : null}
      </section>
    </div>
  );
}

function productInitials(title: string): string {
  return title
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();
}

function toneForRank(rank: number): number {
  return ((rank - 1) % 6) + 1;
}

function formatPaise(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value / 100);
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}
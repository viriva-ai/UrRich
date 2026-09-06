import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ListingArtwork } from "@/components/listing-artwork";
import { PublicShell } from "@/components/public-shell";
import { getProductPageData } from "@/lib/board-data";
import { formatCount, formatPaise } from "@/lib/format";

export const metadata: Metadata = { title: "Listing" };

export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    notFound();
  }
  const data = await getProductPageData(slug);
  if (!data) {
    notFound();
  }
  const { listing } = data;

  return (
    <PublicShell appName={data.appName} isMock={data.isMock}>
      <article className="product-page">
        <div className="product-top">
          <ListingArtwork
            className="product-artwork"
            faviconUrl={listing.faviconUrl}
            imageUrl={listing.imageUrl}
            title={listing.title}
          />
          <div className="product-heading">
            <p className="product-rank">Rank #{listing.rank}</p>
            <h1>{listing.title}</h1>
            {listing.tagline ? <p className="product-tagline">{listing.tagline}</p> : null}
          </div>
        </div>

        <div className="product-stats">
          <div className="product-stat">
            <span className="product-stat-label">Total backed</span>
            <strong>{formatPaise(listing.lifetimeTotalPaise)}</strong>
          </div>
          <div className="product-stat">
            <span className="product-stat-label">Visits</span>
            <strong>{formatCount(listing.clickCount)}</strong>
          </div>
          <div className="product-stat">
            <span className="product-stat-label">Category</span>
            <strong>{listing.category}</strong>
          </div>
        </div>

        <div className="product-actions">
          {data.isMock ? (
            <span className="product-visit">{listing.displayTarget}</span>
          ) : (
            <Link className="product-visit" href={`/out/${listing.slug}`}>
              {listing.displayTarget} ↗
            </Link>
          )}
          <Link
            className="product-raise"
            href={`/?destination=${encodeURIComponent(listing.canonicalUrl)}#claim`}
          >
            {listing.rank === 1 ? "Raise total" : "Outbid this listing"}
          </Link>
        </div>
      </article>
    </PublicShell>
  );
}
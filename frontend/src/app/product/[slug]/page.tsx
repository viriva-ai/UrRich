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
        <p className="eyebrow">Paid listing</p>
        <ListingArtwork
          className="product-artwork"
          faviconUrl={listing.faviconUrl}
          imageUrl={listing.imageUrl}
          title={listing.title}
        />
        <div className="product-heading">
          <div>
            <p className="product-rank">Rank {listing.rank}</p>
            <h1>{listing.title}</h1>
            <p>{listing.tagline}</p>
          </div>
          <div className="product-total">
            <span>{data.isMock ? "Sample lifetime total" : "Verified lifetime total"}</span>
            <strong>{formatPaise(listing.lifetimeTotalPaise)}</strong>
          </div>
        </div>
        <dl className="product-facts">
          <div>
            <dt>Destination</dt>
            <dd>
              {data.isMock ? (
                listing.displayTarget
              ) : (
                <Link href={`/out/${listing.slug}`}>{listing.displayTarget} ↗</Link>
              )}
            </dd>
          </div>
          <div><dt>Category</dt><dd>{listing.category}</dd></div>
          <div><dt>Outbound clicks</dt><dd>{formatCount(listing.clickCount)}</dd></div>
        </dl>
        <div className="product-actions">
          <Link href={`/?destination=${encodeURIComponent(listing.canonicalUrl)}#claim`}>
            Raise this listing
          </Link>
          <p>
            Payment buys placement and visibility, not endorsement. Visits use the stored HTTPS destination and increment the public click count.
          </p>
        </div>
      </article>
    </PublicShell>
  );
}
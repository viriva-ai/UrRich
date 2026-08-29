"use client";

import { useState } from "react";

type ListingArtworkProps = {
  className: string;
  title: string;
  imageUrl?: string | null;
  faviconUrl?: string | null;
};

export function ListingArtwork({
  className,
  title,
  imageUrl,
  faviconUrl,
}: ListingArtworkProps) {
  const candidates = [imageUrl, faviconUrl].filter(
    (value, index, values): value is string =>
      Boolean(value) && values.indexOf(value) === index,
  );
  const candidateSet = candidates.join("\u0000");
  const [failureState, setFailureState] = useState({
    candidateSet,
    candidateIndex: 0,
  });
  const candidateIndex =
    failureState.candidateSet === candidateSet
      ? failureState.candidateIndex
      : 0;
  const candidate = candidates[candidateIndex];

  return (
    <span className={className} aria-hidden="true">
      {candidate ? (
        <img
          alt=""
          decoding="async"
          loading="lazy"
          onError={() =>
            setFailureState({
              candidateSet,
              candidateIndex: candidateIndex + 1,
            })
          }
          referrerPolicy="no-referrer"
          src={candidate}
        />
      ) : (
        productInitials(title)
      )}
    </span>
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
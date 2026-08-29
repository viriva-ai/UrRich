type BrandMarkProps = {
  className?: string;
};

export function BrandMark({ className }: BrandMarkProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      focusable="false"
      viewBox="0 0 64 64"
    >
      <path
        d="M36 2v8c8 1 14 4 18 9l-10 8c-3-4-7-6-12-6-4 0-7 2-7 4 0 3 4 5 11 7 12 4 20 9 20 19 0 9-7 16-19 18v9H25v-8c-8-1-15-4-20-9l9-10c5 4 11 7 17 7 6 0 9-2 9-6 0-3-4-5-11-8C18 40 9 35 9 25c0-9 7-15 18-16V2h9Z"
        fill="currentColor"
      />
    </svg>
  );
}
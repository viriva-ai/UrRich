"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="standalone-message">
      <p className="eyebrow">Temporary issue</p>
      <h1>The board could not load.</h1>
      <p>Please retry. No payment state is changed by this error.</p>
      <button onClick={() => reset()} type="button">Try again</button>
    </main>
  );
}
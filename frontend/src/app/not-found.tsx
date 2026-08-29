import Link from "next/link";

export default function NotFound() {
  return (
    <main className="standalone-message">
      <p className="eyebrow">404</p>
      <h1>That listing is not on the board.</h1>
      <p>It may be unavailable, hidden, or the address may be incorrect.</p>
      <Link href="/">Return to the leaderboard</Link>
    </main>
  );
}
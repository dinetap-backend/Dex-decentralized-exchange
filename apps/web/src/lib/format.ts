import { toNumber } from "@dex/sdk";

/** Compact display value. Tiny non-zero amounts show as a bound, never as 0. */
export function displayNumber(n: number): string {
  if (!Number.isFinite(n)) return "–";
  if (n !== 0 && Math.abs(n) < 0.000001) return "<0.000001";
  if (Math.abs(n) >= 1_000_000) return n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
  if (Math.abs(n) >= 1_000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 6, maximumFractionDigits: 6 });
}
export const displayAmount = (v: bigint | string, decimals: number) => displayNumber(toNumber(BigInt(v), decimals));
export const displayPercent = (bps: number) => (bps === 0 ? "<0.01%" : `${(bps / 100).toFixed(2)}%`);
export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function timeAgo(seconds: number, now = Date.now() / 1_000): string {
  const s = Math.max(0, Math.floor(now - seconds));
  if (s < 60) return `${s}s ago`;
  if (s < 3_600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3_600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}

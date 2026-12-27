"use client";
import Link from "next/link";
import { displayAmount, displayNumber } from "@/lib/format";
import { usePools, usePoolStats } from "@/lib/hooks";
import { pairOf, spotPrice } from "@/lib/pair";

export function PoolTable() {
  const pools = usePools();
  const stats = usePoolStats();
  if (pools.isPending) return <p className="text-muted">Loading pools…</p>;
  if (!pools.data) return <p className="text-down">Can&apos;t reach the Solana network. Retrying automatically.</p>;
  const rows = pools.data.flatMap((pool) => {
    const pair = pairOf(pool.mintA.toBase58(), pool.mintB.toBase58());
    return pair ? [{ pool, pair }] : []; // Hide pools of unknown tokens: anyone can create one.
  });
  if (!rows.length) return <p className="panel p-6">No pools yet. Run <code>pnpm setup:chain</code> to create the demo pools.</p>;
  return (
    <>
      <div className="panel overflow-x-auto">
        <table className="w-full whitespace-nowrap">
          <thead><tr className="border-b border-line"><th>Pool</th><th>Price</th><th>Liquidity</th><th>24h volume</th><th>24h swaps</th></tr></thead>
          <tbody>
            {rows.map(({ pool, pair }) => {
              const address = pool.address.toBase58();
              const s = stats.data?.find((x) => x.address === address);
              const [base, quote] = pair.baseIsA ? [pool.reserveA, pool.reserveB] : [pool.reserveB, pool.reserveA];
              const volume = pair.baseIsA ? s?.volumeB24h : s?.volumeA24h;
              const price = spotPrice(pool, pair);
              return (
                <tr key={address} className="border-b border-line last:border-0">
                  <td><Link className="link font-medium" href={`/pools/${address}`}>{pair.base.symbol}/{pair.quote.symbol}</Link></td>
                  <td>{price === null ? "–" : `${displayNumber(price)} ${pair.quote.symbol}`}</td>
                  <td>{displayAmount(base, pair.base.decimals)} {pair.base.symbol} + {displayAmount(quote, pair.quote.decimals)} {pair.quote.symbol}</td>
                  <td>{volume === undefined ? "–" : `${displayAmount(volume, pair.quote.decimals)} ${pair.quote.symbol}`}</td>
                  <td>{s?.swaps24h ?? "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {stats.isError && <p className="mt-3 text-sm text-warn">Volume is unavailable right now. Prices and liquidity are live from the chain.</p>}
    </>
  );
}

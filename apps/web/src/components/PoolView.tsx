"use client";
import Link from "next/link";
import { useMemo } from "react";
import { explorer } from "@/lib/config";
import { displayAmount, displayNumber, shortAddress, timeAgo } from "@/lib/format";
import { poolByAddress, useActivity, usePools } from "@/lib/hooks";
import { type Pair, pairOf, spotPrice } from "@/lib/pair";
import { LiquidityForm } from "./LiquidityForm";
import { PriceChart } from "./PriceChart";

export function PoolView({ address }: { address: string }) {
  const pools = usePools();
  const pool = poolByAddress(pools.data, address);
  const [mintA, mintB] = [pool?.mintA.toBase58(), pool?.mintB.toBase58()];
  const pair = useMemo(() => (mintA && mintB ? pairOf(mintA, mintB) : null), [mintA, mintB]);
  if (pools.isPending) return <p className="text-muted">Loading pool…</p>;
  if (!pools.data) return <p className="text-down">Can&apos;t reach the Solana network. Retrying automatically.</p>;
  if (!pool || !pair) return <p>This pool doesn&apos;t exist. <Link className="link" href="/pools">See all pools</Link></p>;
  const price = spotPrice(pool, pair);
  return (
    <>
      <div className="mb-6 flex flex-wrap items-baseline gap-x-4">
        <h1 className="text-2xl font-semibold">{pair.base.symbol}/{pair.quote.symbol}</h1>
        <p className="text-lg">{price === null ? "No liquidity" : `${displayNumber(price)} ${pair.quote.symbol}`}</p>
        <a className="link ml-auto text-sm" href={explorer("address", address)} target="_blank" rel="noreferrer">View on explorer</a>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6"><PriceChart pool={address} pair={pair} /><Activity pool={address} pair={pair} /></div>
        <LiquidityForm pool={pool} pair={pair} />
      </div>
    </>
  );
}

function Activity({ pool, pair }: { pool: string; pair: Pair }) {
  const activity = useActivity(pool);
  return (
    <section className="panel overflow-x-auto" aria-label="Recent activity">
      <h2 className="px-4 pt-4 font-medium">Recent activity</h2>
      {!activity.data?.length
        ? <p className="p-4 text-muted">{activity.isPending ? "Loading…" : activity.isError ? "Activity is unavailable right now." : "No activity yet."}</p>
        : <table className="w-full whitespace-nowrap text-sm">
            <thead><tr><th>Type</th><th>{pair.base.symbol}</th><th>{pair.quote.symbol}</th><th>Wallet</th><th>Time</th></tr></thead>
            <tbody>
              {activity.data.map((e) => {
                const [base, quote] = pair.baseIsA ? [e.amountA, e.amountB] : [e.amountB, e.amountA];
                const sell = e.aToB === pair.baseIsA;
                const label = e.kind === "add" ? "Add" : e.kind === "remove" ? "Remove" : sell ? "Sell" : "Buy";
                return (
                  <tr key={e.id} className="border-t border-line">
                    <td className={e.kind !== "swap" ? "" : sell ? "text-down" : "text-up"}>{label}</td>
                    <td>{displayAmount(base, pair.base.decimals)}</td>
                    <td>{displayAmount(quote, pair.quote.decimals)}</td>
                    <td>{shortAddress(e.user)}</td>
                    <td><a className="link" href={explorer("tx", e.signature)} target="_blank" rel="noreferrer">{timeAgo(e.time)}</a></td>
                  </tr>
                );
              })}
            </tbody>
          </table>}
    </section>
  );
}

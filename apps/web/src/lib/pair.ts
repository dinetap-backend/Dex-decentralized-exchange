import { type PoolState, toNumber, type TokenInfo } from "@dex/sdk";
import { tokenFor } from "./config";

export interface Pair {
  base: TokenInfo;
  quote: TokenInfo;
  /** True when the base token is the pool's token A. */
  baseIsA: boolean;
}

/** Shows pairs the way people read them (dSOL/dUSD), whatever the on-chain mint order. */
export function pairOf(mintA: string, mintB: string): Pair | null {
  const a = tokenFor(mintA);
  const b = tokenFor(mintB);
  if (!a || !b) return null;
  const rank = (t: TokenInfo) => ["dUSD", "dBTC", "dSOL"].indexOf(t.symbol);
  return rank(a) > rank(b) ? { base: a, quote: b, baseIsA: true } : { base: b, quote: a, baseIsA: false };
}

/** Converts a raw B-per-A reserve ratio to quote-per-base in whole tokens. */
export function displayPrice(rawBPerA: number, pair: Pair): number {
  const bPerA = pair.baseIsA ? rawBPerA : 1 / rawBPerA;
  return bPerA * 10 ** (pair.base.decimals - pair.quote.decimals);
}

export function spotPrice(pool: Pick<PoolState, "reserveA" | "reserveB">, pair: Pair): number | null {
  if (pool.reserveA === 0n || pool.reserveB === 0n) return null;
  const [base, quote] = pair.baseIsA ? [pool.reserveA, pool.reserveB] : [pool.reserveB, pool.reserveA];
  return toNumber(quote, pair.quote.decimals) / toNumber(base, pair.base.decimals);
}

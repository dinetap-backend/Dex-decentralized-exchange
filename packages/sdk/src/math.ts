/** Mirrors programs/dex/src/math.rs. Keep the two in step. */

export const BPS = 10_000n;
export const MINIMUM_LIQUIDITY = 1_000n;
const U64_MAX = (1n << 64n) - 1n;

const ceilDiv = (n: bigint, d: bigint) => (n + d - 1n) / d;
const min = (a: bigint, b: bigint) => (a < b ? a : b);

export function isqrt(n: bigint): bigint {
  if (n < 0n) throw new RangeError("isqrt of a negative number");
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

export interface SwapQuote {
  amountOut: bigint;
  fee: bigint;
  /** How far the execution price is below spot, excluding the fee, in basis points. */
  priceImpactBps: number;
}

/** Returns null when the pool cannot fill the trade. */
export function quoteSwap(
  amountIn: bigint,
  reserveIn: bigint,
  reserveOut: bigint,
  feeBps: number,
): SwapQuote | null {
  if (amountIn <= 0n || reserveIn <= 0n || reserveOut <= 0n) return null;
  if (reserveIn + amountIn > U64_MAX) return null;
  const fee = ceilDiv(amountIn * BigInt(feeBps), BPS);
  const net = amountIn - fee;
  const amountOut = (reserveOut * net) / (reserveIn + net);
  if (amountOut === 0n) return null;
  return { amountOut, fee, priceImpactBps: Number((net * BPS) / (reserveIn + net)) };
}

export interface DepositQuote {
  amountA: bigint;
  amountB: bigint;
  lpMinted: bigint;
}

export function quoteDeposit(
  maxA: bigint,
  maxB: bigint,
  reserveA: bigint,
  reserveB: bigint,
  lpSupply: bigint,
): DepositQuote | null {
  if (maxA <= 0n || maxB <= 0n) return null;
  if (lpSupply === 0n) {
    const supply = isqrt(maxA * maxB);
    if (supply <= MINIMUM_LIQUIDITY) return null;
    return { amountA: maxA, amountB: maxB, lpMinted: supply - MINIMUM_LIQUIDITY };
  }
  let amountA = maxA;
  let amountB = ceilDiv(maxA * reserveB, reserveA);
  if (amountB > maxB) {
    amountA = ceilDiv(maxB * reserveA, reserveB);
    amountB = maxB;
  }
  const lpMinted = min((amountA * lpSupply) / reserveA, (amountB * lpSupply) / reserveB);
  return lpMinted === 0n ? null : { amountA, amountB, lpMinted };
}

export function quoteWithdraw(
  lpAmount: bigint,
  reserveA: bigint,
  reserveB: bigint,
  lpSupply: bigint,
): { amountA: bigint; amountB: bigint } | null {
  if (lpAmount <= 0n || lpSupply <= 0n || lpAmount > lpSupply) return null;
  const amountA = (lpAmount * reserveA) / lpSupply;
  const amountB = (lpAmount * reserveB) / lpSupply;
  return amountA === 0n || amountB === 0n ? null : { amountA, amountB };
}

/** Lowest acceptable output for a slippage tolerance in basis points. */
export const withSlippage = (amount: bigint, slippageBps: number) =>
  (amount * (BPS - BigInt(slippageBps))) / BPS;

"use client";
import { parseAmount, poolAddresses, quoteSwap, toNumber, withSlippage } from "@dex/sdk";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PublicKey } from "@solana/web3.js";
import Link from "next/link";
import { useState } from "react";
import { TOKENS } from "@/lib/config";
import { displayAmount, displayNumber, displayPercent } from "@/lib/format";
import { deadline, poolByAddress, useBalances, useDex, usePools, useSend } from "@/lib/hooks";
import { AmountInput } from "./AmountInput";
import { TxNotice } from "./TxNotice";

const SLIPPAGES = [10, 50, 100];
const HIGH_IMPACT_BPS = 500;

export function SwapForm() {
  const [inMint, setInMint] = useState(TOKENS[0]?.mint ?? "");
  const [outMint, setOutMint] = useState(TOKENS[1]?.mint ?? "");
  const [text, setText] = useState("");
  const [slippage, setSlippage] = useState(50);
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const dex = useDex();
  const pools = usePools();
  const balances = useBalances(TOKENS.map((t) => t.mint));
  const { send, status, busy, reset } = useSend();

  const tokenIn = TOKENS.find((t) => t.mint === inMint);
  const tokenOut = TOKENS.find((t) => t.mint === outMint);
  if (!tokenIn || !tokenOut)
    return <p className="panel p-6">No demo tokens are set up on this network yet. Run <code>pnpm setup:chain</code>.</p>;

  const address = poolAddresses(new PublicKey(inMint), new PublicKey(outMint)).pool.toBase58();
  const pool = poolByAddress(pools.data, address);
  const aToB = pool?.mintA.toBase58() === inMint;
  const amountIn = parseAmount(text, tokenIn.decimals);
  const quote = pool && amountIn
    ? quoteSwap(amountIn, aToB ? pool.reserveA : pool.reserveB, aToB ? pool.reserveB : pool.reserveA, pool.feeBps)
    : null;
  const minOut = quote ? withSlippage(quote.amountOut, slippage) : 0n;
  const balance = balances.data?.[inMint];
  const highImpact = (quote?.priceImpactBps ?? 0) >= HIGH_IMPACT_BPS;

  const blocked =
    pools.isPending ? "Loading pools…"
    : pools.isError && !pools.data ? "Can't reach the network"
    : !pool ? "No pool for this pair"
    : !text ? "Enter an amount"
    : amountIn === null ? `Use at most ${tokenIn.decimals} decimals`
    : !quote ? "Amount can't be filled"
    : publicKey && balance !== undefined && balance < amountIn ? `Not enough ${tokenIn.symbol}`
    : null;

  const choose = (side: "in" | "out", mint: string) => {
    reset();
    if (side === "in") { if (mint === outMint) setOutMint(inMint); setInMint(mint); }
    else { if (mint === inMint) setInMint(outMint); setOutMint(mint); }
  };
  const picker = (side: "in" | "out", value: string) => (
    <select aria-label={side === "in" ? "Token to sell" : "Token to buy"} value={value} onChange={(e) => choose(side, e.target.value)}
      className="min-h-11 rounded-lg border border-line bg-panel px-3 font-medium">
      {TOKENS.map((t) => <option key={t.mint} value={t.mint}>{t.symbol}</option>)}
    </select>
  );

  async function submit() {
    if (!pool || !amountIn || !quote) return;
    const ok = await send(
      (user) => dex.swap({ user, pool, aToB, amountIn, minAmountOut: minOut, deadline: deadline() }),
      `Swapped ${text} ${tokenIn!.symbol} for about ${displayAmount(quote.amountOut, tokenOut!.decimals)} ${tokenOut!.symbol}.`,
    );
    if (ok) setText("");
  }

  return (
    <>
      <form className="panel p-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <AmountInput label="You pay" token={tokenIn} value={text} balance={balance} picker={picker("in", inMint)}
          onChange={(v) => { reset(); setText(v); }} />
        <div className="my-2 text-center">
          <button type="button" className="btn-quiet" onClick={() => choose("in", outMint)}>Switch direction</button>
        </div>
        <AmountInput label="You receive" token={tokenOut} balance={balances.data?.[outMint]} picker={picker("out", outMint)}
          value={quote ? displayAmount(quote.amountOut, tokenOut.decimals) : ""} />

        <fieldset className="mt-4 flex items-center gap-2 text-sm">
          <legend className="float-left mr-auto text-muted">Max slippage</legend>
          {SLIPPAGES.map((s) => (
            <label key={s} className="cursor-pointer rounded-lg border border-line px-3 py-2 has-checked:border-accent has-checked:bg-soft has-focus-visible:outline-2">
              <input type="radio" name="slippage" className="sr-only" checked={slippage === s} onChange={() => setSlippage(s)} />
              {s / 100}%
            </label>
          ))}
        </fieldset>

        {quote && amountIn && (
          <dl className="mt-4 grid grid-cols-[1fr_auto] gap-y-2 text-sm [&_dd]:text-right [&_dt]:text-muted">
            <dt>Rate</dt>
            <dd>1 {tokenIn.symbol} = {displayNumber(toNumber(quote.amountOut, tokenOut.decimals) / toNumber(amountIn, tokenIn.decimals))} {tokenOut.symbol}</dd>
            <dt>Minimum received</dt>
            <dd>{displayAmount(minOut, tokenOut.decimals)} {tokenOut.symbol}</dd>
            <dt>Pool fee (0.3%)</dt>
            <dd>{displayAmount(quote.fee, tokenIn.decimals)} {tokenIn.symbol}</dd>
            <dt>Price impact</dt>
            <dd className={highImpact ? "font-medium text-down" : ""}>{displayPercent(quote.priceImpactBps)}</dd>
          </dl>
        )}
        {highImpact && <p className="mt-3 text-sm text-down">This trade is large for the pool, so you get a much worse price than the current rate.</p>}

        {publicKey
          ? <button className="btn mt-4 w-full" disabled={busy || blocked !== null}>{busy ? "Working…" : blocked ?? (highImpact ? "Swap anyway" : "Swap")}</button>
          : <button type="button" className="btn mt-4 w-full" onClick={() => setVisible(true)}>Connect wallet</button>}
      </form>
      <TxNotice status={status} />
      <p className="mt-4 text-sm text-muted">Need tokens? <Link className="link" href="/faucet">Use the faucet</Link></p>
    </>
  );
}

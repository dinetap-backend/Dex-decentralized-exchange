"use client";
import { formatAmount, parseAmount, type PoolState, quoteDeposit, quoteWithdraw, withSlippage } from "@dex/sdk";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useState } from "react";
import { displayAmount, displayPercent } from "@/lib/format";
import { deadline, useBalances, useDex, useSend } from "@/lib/hooks";
import type { Pair } from "@/lib/pair";
import { AmountInput } from "./AmountInput";
import { TxNotice } from "./TxNotice";

const SLIPPAGE = 50;

export function LiquidityForm({ pool, pair }: { pool: PoolState; pair: Pair }) {
  const [mode, setMode] = useState<"add" | "remove">("add");
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const tx = useSend();
  const lpMint = pool.lpMint.toBase58();
  const balances = useBalances([pair.base.mint, pair.quote.mint, lpMint]).data;
  const lp = balances?.[lpMint] ?? 0n;
  const position = quoteWithdraw(lp, pool.reserveA, pool.reserveB, pool.lpSupply);
  const toPair = (a: bigint, b: bigint) => (pair.baseIsA ? [a, b] : [b, a]) as [bigint, bigint];
  const show = (a: bigint, b: bigint) => {
    const [base, quote] = toPair(a, b);
    return `${displayAmount(base, pair.base.decimals)} ${pair.base.symbol} + ${displayAmount(quote, pair.quote.decimals)} ${pair.quote.symbol}`;
  };

  return (
    <section className="panel p-4" aria-label="Your liquidity">
      <h2 className="font-medium">Your position</h2>
      <p className="mt-1 mb-4 text-sm text-muted">
        {!publicKey ? "Connect a wallet to see your share."
          : position ? `${show(position.amountA, position.amountB)} (${displayPercent(Number((lp * 10_000n) / pool.lpSupply))} of the pool)`
          : "You have no liquidity in this pool."}
      </p>
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-soft p-1">
        {(["add", "remove"] as const).map((m) => (
          <button key={m} aria-pressed={mode === m} disabled={tx.busy} onClick={() => { setMode(m); tx.reset(); }}
            className={`min-h-9 rounded-md text-sm ${mode === m ? "bg-panel font-medium" : "text-muted"}`}>
            {m === "add" ? "Add" : "Remove"}
          </button>
        ))}
      </div>
      {!publicKey ? <button className="btn w-full" onClick={() => setVisible(true)}>Connect wallet</button>
        : mode === "add" ? <Add pool={pool} pair={pair} balances={balances} tx={tx} toPair={toPair} />
        : <Remove pool={pool} lp={lp} tx={tx} show={show} />}
      <TxNotice status={tx.status} />
    </section>
  );
}

type Tx = ReturnType<typeof useSend>;

function Add({ pool, pair, balances, tx, toPair }: {
  pool: PoolState; pair: Pair; balances?: Record<string, bigint>; tx: Tx; toPair: (a: bigint, b: bigint) => [bigint, bigint];
}) {
  const dex = useDex();
  const [text, setText] = useState({ base: "", quote: "" });
  const empty = pool.lpSupply === 0n;
  const [reserveBase, reserveQuote] = toPair(pool.reserveA, pool.reserveB);

  // Editing one side fills the other at the pool's current ratio, rounded up.
  const edit = (side: "base" | "quote", value: string) => {
    tx.reset();
    const other = side === "base" ? "quote" : "base";
    if (empty) return setText((t) => ({ ...t, [side]: value }));
    const amount = parseAmount(value, pair[side].decimals);
    const [from, to] = side === "base" ? [reserveBase, reserveQuote] : [reserveQuote, reserveBase];
    const matched = amount ? formatAmount((amount * to + from - 1n) / from, pair[other].decimals) : "";
    setText({ [side]: value, [other]: matched } as typeof text);
  };

  const base = parseAmount(text.base, pair.base.decimals);
  const quote = parseAmount(text.quote, pair.quote.decimals);
  const [maxA, maxB] = toPair(base ?? 0n, quote ?? 0n);
  const deposit = quoteDeposit(maxA, maxB, pool.reserveA, pool.reserveB, pool.lpSupply);
  const blocked =
    !text.base && !text.quote ? "Enter an amount"
    : !deposit ? "Amount is too small or invalid"
    : base! > (balances?.[pair.base.mint] ?? 0n) ? `Not enough ${pair.base.symbol}`
    : quote! > (balances?.[pair.quote.mint] ?? 0n) ? `Not enough ${pair.quote.symbol}`
    : null;

  return (
    <form className="space-y-2" onSubmit={async (e) => {
      e.preventDefault();
      if (!deposit) return;
      const ok = await tx.send((user) => dex.addLiquidity({ user, pool, maxA, maxB, minLp: withSlippage(deposit.lpMinted, SLIPPAGE), deadline: deadline() }), "Liquidity added.");
      if (ok) setText({ base: "", quote: "" });
    }}>
      <AmountInput label="Deposit" token={pair.base} value={text.base} balance={balances?.[pair.base.mint]} onChange={(v) => edit("base", v)} />
      <AmountInput label="Deposit" token={pair.quote} value={text.quote} balance={balances?.[pair.quote.mint]} onChange={(v) => edit("quote", v)} />
      {empty && <p className="text-sm text-muted">You are the first provider, so the amounts you choose set the price.</p>}
      <button className="btn w-full" disabled={tx.busy || blocked !== null}>{tx.busy ? "Working…" : blocked ?? "Add liquidity"}</button>
    </form>
  );
}

function Remove({ pool, lp, tx, show }: { pool: PoolState; lp: bigint; tx: Tx; show: (a: bigint, b: bigint) => string }) {
  const dex = useDex();
  const [percent, setPercent] = useState(50);
  const lpAmount = (lp * BigInt(percent)) / 100n;
  const out = quoteWithdraw(lpAmount, pool.reserveA, pool.reserveB, pool.lpSupply);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      if (!out) return;
      await tx.send((user) => dex.removeLiquidity({
        user, pool, lpAmount, minA: withSlippage(out.amountA, SLIPPAGE), minB: withSlippage(out.amountB, SLIPPAGE), deadline: deadline(),
      }), "Liquidity removed.");
    }}>
      <label className="flex justify-between text-sm" htmlFor="percent"><span className="text-muted">Share to remove</span><span className="font-medium">{percent}%</span></label>
      <input id="percent" type="range" min={1} max={100} value={percent} className="my-3 w-full accent-accent"
        onChange={(e) => { tx.reset(); setPercent(Number(e.target.value)); }} />
      <p className="mb-4 text-sm">{out ? `You receive about ${show(out.amountA, out.amountB)}.` : "Nothing to remove."}</p>
      <button className="btn w-full" disabled={tx.busy || !out}>{tx.busy ? "Working…" : "Remove liquidity"}</button>
    </form>
  );
}

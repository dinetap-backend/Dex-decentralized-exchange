/** Drives a running local stack the way a user would. See scripts/e2e.sh. */
import assert from "node:assert/strict";
import { ata, DexClient, eventsInTransaction, getTokens, poolAddresses, quoteDeposit, quoteSwap, quoteWithdraw } from "@dex/sdk";
import { getAccount } from "@solana/spl-token";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction, type TransactionInstruction } from "@solana/web3.js";

const API = process.env.API_URL ?? "http://127.0.0.1:8787";
const connection = new Connection(process.env.RPC_URL ?? "http://127.0.0.1:8899", "confirmed");
const dex = new DexClient(connection);
const user = Keypair.generate();
const me = user.publicKey;
const deadline = () => Math.floor(Date.now() / 1_000) + 120;
const send = (ixs: TransactionInstruction[]) => sendAndConfirmTransaction(connection, new Transaction().add(...ixs), [user], { commitment: "confirmed" });
const balance = async (mint: PublicKey) => (await getAccount(connection, ata(mint, me), "confirmed")).amount;
const step = (name: string) => console.log(`ok  ${name}`);

const [usd, sol] = ["dUSD", "dSOL"].map((s) => getTokens("localnet").find((t) => t.symbol === s)!) as [any, any];
const claim = () => fetch(`${API}/v1/faucet`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: me.toBase58() }) });
const first = await claim();
assert.equal(first.status, 200, await first.text());
assert.equal((await claim()).status, 429);
const usdMint = new PublicKey(usd.mint);
assert.equal(await balance(usdMint), BigInt(usd.faucetAmount));
step("faucet funds a new wallet once");

const { pool: address } = poolAddresses(usdMint, new PublicKey(sol.mint));
let pool = (await dex.fetchPool(address))!;
const aToB = pool.mintA.equals(usdMint);
const amountIn = 100_000_000n;
const quote = quoteSwap(amountIn, aToB ? pool.reserveA : pool.reserveB, aToB ? pool.reserveB : pool.reserveA, pool.feeBps)!;
const solMint = new PublicKey(sol.mint);
const before = await balance(solMint);
const swapSignature = await send(await dex.swap({ user: me, pool, aToB, amountIn, minAmountOut: quote.amountOut, deadline: deadline() }));
assert.equal((await balance(solMint)) - before, quote.amountOut);
step("swap output equals the SDK quote exactly");

const tx = (await connection.getTransaction(swapSignature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }))!;
const [event] = eventsInTransaction(tx, tx.transaction.message.getAccountKeys().keySegments().flat());
assert(event?.kind === "swap" && event.amountOut === quote.amountOut && event.user === me.toBase58());
step("swap event decodes from the transaction");

await assert.rejects(dex.swap({ user: me, pool, aToB, amountIn, minAmountOut: quote.amountOut, deadline: deadline() }).then(send), /0x1773|slippage/i);
step("stale quote is rejected by slippage protection");

pool = (await dex.fetchPool(address))!;
const [maxA, maxB] = aToB ? [200_000_000n, 2_000_000_000n] : [2_000_000_000n, 200_000_000n];
const deposit = quoteDeposit(maxA, maxB, pool.reserveA, pool.reserveB, pool.lpSupply)!;
await send(await dex.addLiquidity({ user: me, pool, maxA, maxB, minLp: deposit.lpMinted, deadline: deadline() }));
assert.equal(await balance(pool.lpMint), deposit.lpMinted);
pool = (await dex.fetchPool(address))!;
const out = quoteWithdraw(deposit.lpMinted, pool.reserveA, pool.reserveB, pool.lpSupply)!;
await send(await dex.removeLiquidity({ user: me, pool, lpAmount: deposit.lpMinted, minA: out.amountA, minB: out.amountB, deadline: deadline() }));
assert.equal(await balance(pool.lpMint), 0n);
step("liquidity round trip matches SDK quotes");

let events: { kind: string; signature: string }[] = [];
for (let i = 0; i < 40 && events.length < 3; i++) {
  events = (await (await fetch(`${API}/v1/events?user=${me.toBase58()}`)).json()) as typeof events;
  if (events.length < 3) await new Promise((r) => setTimeout(r, 500));
}
assert.deepEqual(events.map((e) => e.kind), ["remove", "add", "swap"]);
assert.equal(events[2]!.signature, swapSignature);
pool = (await dex.fetchPool(address))!;
const listed = ((await (await fetch(`${API}/v1/pools`)).json()) as any[]).find((p) => p.address === address.toBase58());
assert.equal(listed.reserveA, pool.reserveA.toString());
assert.equal(listed.reserveB, pool.reserveB.toString());
const candles = (await (await fetch(`${API}/v1/pools/${address.toBase58()}/candles?interval=5m`)).json()) as any[];
assert(candles.length > 0);
assert.equal((await fetch(`${API}/health`)).status, 200);
step("indexer matches on-chain state");

import { type DexEvent, eventsInTransaction, PROGRAM_ID } from "@dex/sdk";
import type { Connection } from "@solana/web3.js";
import type { Db, Queryable } from "./db";
import { log } from "./log";

const PAGE = 1_000;
const BATCH = 25;
const CONCURRENCY = 5;

export interface IndexedTx {
  signature: string;
  slot: number;
  blockTime: number;
  events: DexEvent[];
}

/** Writes a batch and moves the cursor in one transaction, so a crash can't lose or double-count events. */
export function saveBatch(db: Db, batch: IndexedTx[], cursor: string): Promise<void> {
  return db.transaction(async (tx) => {
    for (const item of batch) for (const [i, e] of item.events.entries()) await saveEvent(tx, item, i, e);
    await tx.query("update indexer_state set last_signature = $1 where id = 1", [cursor]);
  });
}

async function saveEvent(tx: Queryable, item: IndexedTx, idx: number, e: DexEvent) {
  const time = new Date(item.blockTime * 1_000);
  if (e.kind === "init") {
    await tx.query(
      `insert into pools (address, mint_a, mint_b, lp_mint, created_at)
       values ($1,$2,$3,$4,$5) on conflict do nothing`,
      [e.pool, e.mintA, e.mintB, e.lpMint, time],
    );
    return;
  }
  const swap = e.kind === "swap";
  const [amountA, amountB] = !swap
    ? [e.amountA, e.amountB]
    : e.aToB
      ? [e.amountIn, e.amountOut]
      : [e.amountOut, e.amountIn];
  const inserted = await tx.query(
    `insert into events (signature, idx, slot, time, kind, pool, "user", a_to_b, amount_a, amount_b, fee, reserve_a, reserve_b)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict do nothing returning id`,
    [
      item.signature, idx, item.slot, time, e.kind, e.pool, e.user, swap ? e.aToB : null,
      String(amountA), String(amountB), String(swap ? e.fee : 0n), String(e.reserveA), String(e.reserveB),
    ],
  );
  if (!inserted.length) return;
  await tx.query(
    `update pools set reserve_a = $2, reserve_b = $3, lp_supply = coalesce($4, lp_supply) where address = $1`,
    [e.pool, String(e.reserveA), String(e.reserveB), swap ? null : String(e.lpSupply)],
  );
}

export class Indexer {
  private stopped = false;
  private timer?: NodeJS.Timeout;
  private wake?: () => void;
  lastSuccess = 0;

  constructor(
    private readonly db: Db,
    private readonly connection: Connection,
    private readonly intervalMs: number,
  ) {}

  /** Refuses to mix data from different chains or programs in one database. */
  async prepare() {
    const program = PROGRAM_ID.toBase58();
    const genesis = await this.connection.getGenesisHash();
    await this.db.query(
      "insert into indexer_state (id, program, genesis) values (1, $1, $2) on conflict do nothing",
      [program, genesis],
    );
    const [state] = await this.db.query<{ program: string; genesis: string }>("select * from indexer_state");
    if (state?.program !== program || state.genesis !== genesis)
      throw new Error("This database belongs to a different chain or program. Use a new database (or delete apps/api/.data).");
  }

  async run() {
    let failures = 0;
    let prepared = false;
    while (!this.stopped) {
      try {
        if (!prepared) {
          await this.prepare();
          prepared = true;
        }
        const count = await this.poll();
        if (count) log.info("indexed transactions", { count });
        this.lastSuccess = Date.now();
        failures = 0;
      } catch (error) {
        failures++;
        log.error("indexer poll failed", { error, failures });
      }
      const delay = Math.min(this.intervalMs * 2 ** failures, 60_000);
      await new Promise<void>((resolve) => {
        this.wake = resolve;
        this.timer = setTimeout(resolve, delay);
      });
    }
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.wake?.();
  }

  /** Indexes everything newer than the cursor, oldest first. Returns the number of transactions seen. */
  async poll(): Promise<number> {
    const [state] = await this.db.query<{ last_signature: string | null }>("select last_signature from indexer_state");
    const until = state?.last_signature ?? undefined;
    const pending: { signature: string; failed: boolean }[] = [];
    for (let before: string | undefined; ; ) {
      const page = await this.connection.getSignaturesForAddress(PROGRAM_ID, { before, until, limit: PAGE }, "confirmed");
      pending.push(...page.map((s) => ({ signature: s.signature, failed: s.err !== null })));
      if (page.length < PAGE) break;
      before = page.at(-1)!.signature;
    }
    pending.reverse();
    for (let i = 0; i < pending.length && !this.stopped; i += BATCH) {
      const batch = pending.slice(i, i + BATCH);
      const ok = batch.filter((s) => !s.failed).map((s) => s.signature);
      const txs: IndexedTx[] = [];
      for (let j = 0; j < ok.length; j += CONCURRENCY)
        txs.push(...(await Promise.all(ok.slice(j, j + CONCURRENCY).map((s) => this.fetch(s)))));
      await saveBatch(this.db, txs, batch.at(-1)!.signature);
    }
    return pending.length;
  }

  private async fetch(signature: string): Promise<IndexedTx> {
    const tx = await this.connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    // Throwing keeps the cursor in place, so the transaction is retried instead of skipped.
    if (!tx?.blockTime) throw new Error(`transaction ${signature} is not available yet`);
    const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses });
    const accountKeys = keys.keySegments().flat();
    return { signature, slot: tx.slot, blockTime: tx.blockTime, events: eventsInTransaction(tx, accountKeys) };
  }
}

import { utils } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import { PROGRAM_ID } from "./addresses";
import { coder } from "./client";

/** Prefix Anchor puts on `emit_cpi!` self-calls. */
const EVENT_TAG = "e445a52e51cb9a1d";

interface Base {
  pool: string;
  user: string;
}
export type DexEvent =
  | (Base & { kind: "init"; mintA: string; mintB: string; lpMint: string })
  | (Base & {
      kind: "add" | "remove";
      amountA: bigint;
      amountB: bigint;
      lpAmount: bigint;
      reserveA: bigint;
      reserveB: bigint;
      lpSupply: bigint;
    })
  | (Base & {
      kind: "swap";
      aToB: boolean;
      amountIn: bigint;
      amountOut: bigint;
      fee: bigint;
      reserveA: bigint;
      reserveB: bigint;
    });

/** Decodes one inner-instruction payload. Returns null if it isn't a DEX event. */
export function decodeEvent(data: Uint8Array): DexEvent | null {
  const buf = Buffer.from(data);
  if (buf.subarray(0, 8).toString("hex") !== EVENT_TAG) return null;
  const decoded = coder.events.decode(buf.subarray(8).toString("base64"));
  if (!decoded) return null;
  const raw = decoded.data as Record<string, { toString(): string }>;
  const s = (k: string) => raw[k]!.toString();
  const n = (k: string) => BigInt(s(k));
  switch (decoded.name.toLowerCase()) {
    case "poolinitialized":
      return {
        kind: "init",
        pool: s("pool"),
        user: s("creator"),
        mintA: s("mint_a"),
        mintB: s("mint_b"),
        lpMint: s("lp_mint"),
      };
    case "liquidityadded":
    case "liquidityremoved": {
      const add = decoded.name.toLowerCase() === "liquidityadded";
      return {
        kind: add ? "add" : "remove",
        pool: s("pool"),
        user: s("user"),
        amountA: n("amount_a"),
        amountB: n("amount_b"),
        lpAmount: n(add ? "lp_minted" : "lp_burned"),
        reserveA: n("reserve_a"),
        reserveB: n("reserve_b"),
        lpSupply: n("lp_supply"),
      };
    }
    case "swapped":
      return {
        kind: "swap",
        pool: s("pool"),
        user: s("user"),
        aToB: raw.a_to_b as unknown as boolean,
        amountIn: n("amount_in"),
        amountOut: n("amount_out"),
        fee: n("fee"),
        reserveA: n("reserve_a"),
        reserveB: n("reserve_b"),
      };
    default:
      return null;
  }
}

interface TxLike {
  meta: {
    innerInstructions?:
      | { instructions: { programIdIndex: number; data: string }[] }[]
      | null;
  } | null;
}

/** All DEX events in a transaction, in execution order. */
export function eventsInTransaction(tx: TxLike, accountKeys: PublicKey[]): DexEvent[] {
  return (tx.meta?.innerInstructions ?? [])
    .flatMap((group) => group.instructions)
    .filter((ix) => accountKeys[ix.programIdIndex]?.equals(PROGRAM_ID))
    .map((ix) => decodeEvent(utils.bytes.bs58.decode(ix.data)))
    .filter((e) => e !== null);
}

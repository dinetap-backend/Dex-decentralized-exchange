import { PublicKey } from "@solana/web3.js";
import idl from "./idl/dex.json" with { type: "json" };

export const PROGRAM_ID = new PublicKey(idl.address);

const pda = (...seeds: (string | PublicKey)[]) =>
  PublicKey.findProgramAddressSync(
    seeds.map((s) => (typeof s === "string" ? new TextEncoder().encode(s) : s.toBytes())),
    PROGRAM_ID,
  )[0];

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/** The program requires mints in ascending byte order (not base58 order). */
export const sortMints = (x: PublicKey, y: PublicKey): [PublicKey, PublicKey] =>
  compareBytes(x.toBytes(), y.toBytes()) < 0 ? [x, y] : [y, x];

export function poolAddresses(x: PublicKey, y: PublicKey) {
  const [mintA, mintB] = sortMints(x, y);
  const pool = pda("pool", mintA, mintB);
  return {
    mintA,
    mintB,
    pool,
    vaultA: pda("vault_a", pool),
    vaultB: pda("vault_b", pool),
    lpMint: pda("lp_mint", pool),
  };
}

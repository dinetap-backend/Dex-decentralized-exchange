import { createHash } from "node:crypto";
import { ata, type TokenInfo } from "@dex/sdk";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction } from "@solana/spl-token";
import { type Connection, type Keypair, LAMPORTS_PER_SOL, PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction } from "@solana/web3.js";
import type { Db } from "./db";

const COOLDOWN = "24 hours";
const MAX_PER_IP = 3;
const SOL_TOP_UP = 0.03 * LAMPORTS_PER_SOL;

export type ClaimResult = { ok: true; signature: string } | { ok: false; reason: string };
export type SendTokens = (wallet: PublicKey) => Promise<string>;

/** Sends every demo token, plus a little SOL if the wallet can't pay fees. */
export const tokenSender =
  (connection: Connection, authority: Keypair, tokens: TokenInfo[]): SendTokens =>
  async (wallet) => {
    const tx = new Transaction();
    if ((await connection.getBalance(wallet)) < SOL_TOP_UP)
      tx.add(SystemProgram.transfer({ fromPubkey: authority.publicKey, toPubkey: wallet, lamports: SOL_TOP_UP }));
    for (const t of tokens) {
      const mint = new PublicKey(t.mint);
      const account = ata(mint, wallet);
      tx.add(
        createAssociatedTokenAccountIdempotentInstruction(authority.publicKey, account, wallet, mint),
        createMintToInstruction(mint, account, authority.publicKey, BigInt(t.faucetAmount)),
      );
    }
    return sendAndConfirmTransaction(connection, tx, [authority], { commitment: "confirmed" });
  };

export class Faucet {
  constructor(
    private readonly db: Db,
    private readonly send: SendTokens,
    private readonly salt: string,
  ) {}

  async claim(wallet: PublicKey, ip: string): Promise<ClaimResult> {
    const address = wallet.toBase58();
    const ipHash = createHash("sha256").update(`${this.salt}:${ip}`).digest("hex");

    // Reserve the slot before sending, so parallel requests can't both succeed.
    const refused = await this.db.transaction(async (tx) => {
      await tx.query("select pg_advisory_xact_lock(hashtext($1))", [ipHash]);
      const [usage] = await tx.query<{ n: number }>(
        `select count(*)::int as n from faucet_claims
         where ip_hash = $1 and wallet <> $2 and claimed_at > now() - interval '${COOLDOWN}'`,
        [ipHash, address],
      );
      if (usage!.n >= MAX_PER_IP) return "Too many claims from your network today.";
      const reserved = await tx.query(
        `insert into faucet_claims (wallet, ip_hash) values ($1, $2)
         on conflict (wallet) do update set ip_hash = excluded.ip_hash, claimed_at = now()
         where faucet_claims.claimed_at < now() - interval '${COOLDOWN}' returning wallet`,
        [address, ipHash],
      );
      return reserved.length ? null : "This wallet already claimed in the last 24 hours.";
    });
    if (refused) return { ok: false, reason: refused };

    try {
      return { ok: true, signature: await this.send(wallet) };
    } catch (e) {
      await this.db.query("delete from faucet_claims where wallet = $1", [address]);
      throw e;
    }
  }
}

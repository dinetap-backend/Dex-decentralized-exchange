import { BorshCoder, Program, type Provider } from "@anchor-lang/core";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Connection, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import BN from "bn.js";
import { poolAddresses, PROGRAM_ID } from "./addresses";
import type { Dex } from "./idl/dex";
import idl from "./idl/dex.json" with { type: "json" };

export const LP_DECIMALS = 6;
export const coder = new BorshCoder(idl as never);

export interface PoolState {
  address: PublicKey;
  mintA: PublicKey;
  mintB: PublicKey;
  lpMint: PublicKey;
  reserveA: bigint;
  reserveB: bigint;
  lpSupply: bigint;
  feeBps: number;
}

const bn = (v: bigint) => new BN(v.toString());
const big = (v: BN) => BigInt(v.toString());
export const ata = (mint: PublicKey, owner: PublicKey) =>
  getAssociatedTokenAddressSync(mint, owner);
const createAta = (mint: PublicKey, owner: PublicKey) =>
  createAssociatedTokenAccountIdempotentInstruction(owner, ata(mint, owner), owner, mint);

/** Builds instructions and reads pools. Signing and sending stay with the caller. */
export class DexClient {
  readonly program: Program<Dex>;

  constructor(readonly connection: Connection) {
    this.program = new Program<Dex>(idl as never, { connection } as Provider);
  }

  async fetchPools(): Promise<PoolState[]> {
    return (await this.program.account.pool.all()).map((p) => toPool(p.publicKey, p.account));
  }

  async fetchPool(address: PublicKey): Promise<PoolState | null> {
    const account = await this.program.account.pool.fetchNullable(address);
    return account && toPool(address, account);
  }

  async initializePool(creator: PublicKey, x: PublicKey, y: PublicKey) {
    const { mintA, mintB } = poolAddresses(x, y);
    return this.program.methods
      .initializePool()
      .accountsPartial({ creator, mintA, mintB, program: PROGRAM_ID })
      .instruction();
  }

  async swap(p: {
    user: PublicKey;
    pool: PoolState;
    aToB: boolean;
    amountIn: bigint;
    minAmountOut: bigint;
    deadline: number;
  }): Promise<TransactionInstruction[]> {
    const outMint = p.aToB ? p.pool.mintB : p.pool.mintA;
    const { vaultA, vaultB } = poolAddresses(p.pool.mintA, p.pool.mintB);
    return [
      createAta(outMint, p.user),
      await this.program.methods
        .swap(bn(p.amountIn), bn(p.minAmountOut), p.aToB, new BN(p.deadline))
        .accountsPartial({
          user: p.user,
          pool: p.pool.address,
          vaultA,
          vaultB,
          userTokenA: ata(p.pool.mintA, p.user),
          userTokenB: ata(p.pool.mintB, p.user),
          tokenProgram: TOKEN_PROGRAM_ID,
          program: PROGRAM_ID,
        })
        .instruction(),
    ];
  }

  async addLiquidity(p: {
    user: PublicKey;
    pool: Pick<PoolState, "address" | "mintA" | "mintB" | "lpMint">;
    maxA: bigint;
    maxB: bigint;
    minLp: bigint;
    deadline: number;
  }): Promise<TransactionInstruction[]> {
    return [
      createAta(p.pool.lpMint, p.user),
      await this.program.methods
        .addLiquidity(bn(p.maxA), bn(p.maxB), bn(p.minLp), new BN(p.deadline))
        .accountsPartial(liquidityAccounts(p.user, p.pool))
        .instruction(),
    ];
  }

  async removeLiquidity(p: {
    user: PublicKey;
    pool: PoolState;
    lpAmount: bigint;
    minA: bigint;
    minB: bigint;
    deadline: number;
  }): Promise<TransactionInstruction[]> {
    return [
      createAta(p.pool.mintA, p.user),
      createAta(p.pool.mintB, p.user),
      await this.program.methods
        .removeLiquidity(bn(p.lpAmount), bn(p.minA), bn(p.minB), new BN(p.deadline))
        .accountsPartial(liquidityAccounts(p.user, p.pool))
        .instruction(),
    ];
  }
}

function liquidityAccounts(
  user: PublicKey,
  pool: Pick<PoolState, "address" | "mintA" | "mintB" | "lpMint">,
) {
  const { vaultA, vaultB } = poolAddresses(pool.mintA, pool.mintB);
  return {
    user,
    pool: pool.address,
    vaultA,
    vaultB,
    lpMint: pool.lpMint,
    userTokenA: ata(pool.mintA, user),
    userTokenB: ata(pool.mintB, user),
    userLp: ata(pool.lpMint, user),
    tokenProgram: TOKEN_PROGRAM_ID,
    program: PROGRAM_ID,
  };
}

interface RawPool {
  mintA: PublicKey;
  mintB: PublicKey;
  lpMint: PublicKey;
  reserveA: BN;
  reserveB: BN;
  lpSupply: BN;
  feeBps: number;
}

const toPool = (address: PublicKey, a: RawPool): PoolState => ({
  address,
  mintA: a.mintA,
  mintB: a.mintB,
  lpMint: a.lpMint,
  reserveA: big(a.reserveA),
  reserveB: big(a.reserveB),
  lpSupply: big(a.lpSupply),
  feeBps: a.feeBps,
});

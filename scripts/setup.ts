/**
 * Creates the demo tokens and pools on localnet or devnet. Safe to re-run: it
 * skips whatever already exists.
 *
 *   CLUSTER=devnet RPC_URL=https://... pnpm setup:chain
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { ata, DexClient, getTokens, parseAmount, parseCluster, poolAddresses, PROGRAM_ID, type TokenInfo } from "@dex/sdk";
import { createAssociatedTokenAccountIdempotentInstruction, createInitializeMint2Instruction, createMintToInstruction, MINT_SIZE, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";

const cluster = parseCluster(process.env.CLUSTER);
const connection = new Connection(process.env.RPC_URL ?? (cluster === "devnet" ? "https://api.devnet.solana.com" : "http://127.0.0.1:8899"), "confirmed");
const authority = loadOrCreateKey(".keys/faucet.json");
const client = new DexClient(connection);

const TOKENS = [
  { symbol: "dUSD", name: "Demo Dollar", decimals: 6, faucet: "1000" },
  { symbol: "dSOL", name: "Demo SOL", decimals: 9, faucet: "5" },
  { symbol: "dBTC", name: "Demo Bitcoin", decimals: 8, faucet: "0.01" },
];
const POOLS: [string, string, string, string][] = [
  ["dSOL", "10000", "dUSD", "1500000"],
  ["dBTC", "15", "dUSD", "1500000"],
  ["dSOL", "10000", "dBTC", "15"],
];

function loadOrCreateKey(path: string): Keypair {
  if (!existsSync(path)) {
    mkdirSync(".keys", { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
    console.log(`Created ${path}`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]));
}

const send = (ixs: TransactionInstruction[], ...signers: Keypair[]) =>
  sendAndConfirmTransaction(connection, new Transaction().add(...ixs), [authority, ...signers], { commitment: "confirmed" });

async function ensureTokens(): Promise<TokenInfo[]> {
  const existing = getTokens(cluster);
  if (existing.length) {
    const infos = await connection.getMultipleAccountsInfo(existing.map((t) => new PublicKey(t.mint)));
    if (infos.every(Boolean)) return existing;
    if (cluster === "devnet") throw new Error("Tokens in devnet.json are missing on chain. Check RPC_URL.");
  }
  const rent = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);
  const tokens: TokenInfo[] = [];
  for (const t of TOKENS) {
    const mint = Keypair.generate();
    await send(
      [
        SystemProgram.createAccount({ fromPubkey: authority.publicKey, newAccountPubkey: mint.publicKey, lamports: rent, space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
        createInitializeMint2Instruction(mint.publicKey, t.decimals, authority.publicKey, null),
      ],
      mint,
    );
    tokens.push({ mint: mint.publicKey.toBase58(), symbol: t.symbol, name: t.name, decimals: t.decimals, faucetAmount: parseAmount(t.faucet, t.decimals)!.toString() });
    console.log(`Created ${t.symbol} ${mint.publicKey.toBase58()}`);
  }
  writeFileSync(`packages/sdk/src/deployments/${cluster}.json`, `${JSON.stringify({ tokens }, null, 2)}\n`);
  return tokens;
}

async function ensurePool(tokens: TokenInfo[], [symX, amountX, symY, amountY]: (typeof POOLS)[number]) {
  const find = (symbol: string) => tokens.find((t) => t.symbol === symbol)!;
  const sides = [
    { mint: new PublicKey(find(symX).mint), amount: parseAmount(amountX, find(symX).decimals)! },
    { mint: new PublicKey(find(symY).mint), amount: parseAmount(amountY, find(symY).decimals)! },
  ] as const;
  const addresses = poolAddresses(sides[0].mint, sides[1].mint);
  const label = `${symX}/${symY}`;
  const state = await client.fetchPool(addresses.pool);
  if (!state) await send([await client.initializePool(authority.publicKey, sides[0].mint, sides[1].mint)]);
  if (state && state.lpSupply > 0n) return console.log(`${label} ready`);

  const [a, b] = addresses.mintA.equals(sides[0].mint) ? sides : [sides[1], sides[0]];
  const owner = authority.publicKey;
  await send(
    [a, b].flatMap((s) => [
      createAssociatedTokenAccountIdempotentInstruction(owner, ata(s.mint, owner), owner, s.mint),
      createMintToInstruction(s.mint, ata(s.mint, owner), owner, s.amount),
    ]),
  );
  await send(
    await client.addLiquidity({
      user: owner,
      pool: { address: addresses.pool, mintA: addresses.mintA, mintB: addresses.mintB, lpMint: addresses.lpMint },
      maxA: a.amount, maxB: b.amount, minLp: 1n, deadline: Math.floor(Date.now() / 1_000) + 120,
    }),
  );
  console.log(`${label} created ${addresses.pool.toBase58()}`);
}

if (!(await connection.getAccountInfo(PROGRAM_ID))?.executable) throw new Error(`Program ${PROGRAM_ID.toBase58()} is not deployed on ${cluster}.`);
if (cluster === "localnet") {
  const signature = await connection.requestAirdrop(authority.publicKey, 100 * LAMPORTS_PER_SOL);
  await connection.confirmTransaction({ signature, ...(await connection.getLatestBlockhash()) });
} else if ((await connection.getBalance(authority.publicKey)) < 0.2 * LAMPORTS_PER_SOL) {
  throw new Error(`Send at least 0.2 devnet SOL to ${authority.publicKey.toBase58()} first (https://faucet.solana.com).`);
}
const tokens = await ensureTokens();
for (const pool of POOLS) await ensurePool(tokens, pool);

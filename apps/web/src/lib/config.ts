import { getTokens, parseCluster, type TokenInfo } from "@dex/sdk";

export const CLUSTER = parseCluster(process.env.NEXT_PUBLIC_CLUSTER);
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL ?? "http://127.0.0.1:8899";
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787";
export const TOKENS = getTokens(CLUSTER);

const byMint = new Map(TOKENS.map((t) => [t.mint, t]));
export const tokenFor = (mint: string): TokenInfo | undefined => byMint.get(mint);

const suffix = CLUSTER === "devnet" ? "?cluster=devnet" : `?cluster=custom&customUrl=${encodeURIComponent(RPC_URL)}`;
export const explorer = (kind: "tx" | "address", id: string) => `https://explorer.solana.com/${kind}/${id}${suffix}`;

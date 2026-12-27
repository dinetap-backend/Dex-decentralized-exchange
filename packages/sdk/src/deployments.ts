import devnet from "./deployments/devnet.json" with { type: "json" };
import localnet from "./deployments/localnet.json" with { type: "json" };

export interface TokenInfo {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  /** Base units sent per faucet claim. */
  faucetAmount: string;
}
export type Cluster = "localnet" | "devnet";

const deployments: Record<Cluster, { tokens: TokenInfo[] }> = { localnet, devnet };

export function getTokens(cluster: Cluster): TokenInfo[] {
  return deployments[cluster].tokens;
}
export const parseCluster = (value: string | undefined): Cluster =>
  value === "devnet" ? "devnet" : "localnet";

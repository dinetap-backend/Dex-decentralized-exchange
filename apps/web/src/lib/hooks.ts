"use client";
import { ata, describeError, DexClient, type PoolState } from "@dex/sdk";
import { AccountLayout } from "@solana/spl-token";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ComputeBudgetProgram, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { API_URL } from "./config";

export function useDex() {
  const { connection } = useConnection();
  return useMemo(() => new DexClient(connection), [connection]);
}

/** Prices and quotes always come from the chain, never from the indexer. */
export function usePools() {
  const dex = useDex();
  return useQuery({ queryKey: ["pools"], queryFn: () => dex.fetchPools(), refetchInterval: 5_000 });
}

export function useBalances(mints: string[]) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  return useQuery({
    queryKey: ["balances", publicKey?.toBase58(), mints],
    enabled: publicKey !== null && mints.length > 0,
    refetchInterval: 15_000,
    queryFn: async () => {
      const accounts = await connection.getMultipleAccountsInfo(mints.map((m) => ata(new PublicKey(m), publicKey!)));
      return Object.fromEntries(
        mints.map((m, i) => [m, accounts[i] ? AccountLayout.decode(accounts[i].data).amount : 0n]),
      ) as Record<string, bigint>;
    },
  });
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`);
  if (!res.ok) throw new Error(`API responded ${res.status}`);
  return res.json() as Promise<T>;
}

export interface PoolStats { address: string; volumeA24h: string; volumeB24h: string; swaps24h: number }
export interface Candle { time: number; open: number; high: number; low: number; close: number }
export interface ActivityEvent {
  id: number; signature: string; kind: "add" | "remove" | "swap"; pool: string; user: string;
  aToB: boolean | null; time: number; amountA: string; amountB: string;
}
export const usePoolStats = () =>
  useQuery({ queryKey: ["stats"], queryFn: () => getJson<PoolStats[]>("/v1/pools"), refetchInterval: 15_000 });
export const useCandles = (pool: string, interval: string) =>
  useQuery({ queryKey: ["candles", pool, interval], queryFn: () => getJson<Candle[]>(`/v1/pools/${pool}/candles?interval=${interval}`), refetchInterval: 15_000 });
export const useActivity = (pool: string) =>
  useQuery({ queryKey: ["activity", pool], queryFn: () => getJson<ActivityEvent[]>(`/v1/events?pool=${pool}`), refetchInterval: 10_000 });

export type TxStatus =
  | { state: "idle" }
  | { state: "signing" | "confirming" }
  | { state: "done"; signature: string; message: string }
  | { state: "error"; message: string; signature?: string };

export const deadline = () => Math.floor(Date.now() / 1_000) + 120;

/** Simulates, signs, sends and confirms, tracking each stage for the UI. */
export function useSend() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const queries = useQueryClient();
  const [status, setStatus] = useState<TxStatus>({ state: "idle" });

  async function send(build: (user: PublicKey) => Promise<TransactionInstruction[]>, message: string): Promise<boolean> {
    if (!publicKey) return false;
    let signature: string | undefined;
    setStatus({ state: "signing" });
    try {
      const latest = await connection.getLatestBlockhash("confirmed");
      const tx = new Transaction({ feePayer: publicKey, ...latest }).add(
        ComputeBudgetProgram.setComputeUnitLimit({ units: 250_000 }),
        ...(await build(publicKey)),
      );
      // Simulating first gives a readable error before the wallet opens.
      const simulation = await connection.simulateTransaction(tx);
      if (simulation.value.err)
        throw Object.assign(new Error(JSON.stringify(simulation.value.err)), { logs: simulation.value.logs ?? [] });
      signature = await sendTransaction(tx, connection, { preflightCommitment: "confirmed" });
      setStatus({ state: "confirming" });
      const result = await connection.confirmTransaction({ signature, ...latest }, "confirmed");
      if (result.value.err) throw new Error(JSON.stringify(result.value.err));
      setStatus({ state: "done", signature, message });
      return true;
    } catch (e) {
      setStatus({ state: "error", message: describeError(e), signature });
      return false;
    } finally {
      void queries.invalidateQueries();
    }
  }
  const busy = status.state === "signing" || status.state === "confirming";
  return { send, status, busy, reset: () => setStatus({ state: "idle" }) };
}

export const poolByAddress = (pools: PoolState[] | undefined, address: string) =>
  pools?.find((p) => p.address.toBase58() === address);

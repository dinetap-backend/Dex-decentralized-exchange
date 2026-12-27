"use client";
import { formatAmount } from "@dex/sdk";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { API_URL, explorer, TOKENS } from "@/lib/config";

export function FaucetForm() {
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const queries = useQueryClient();
  const claim = useMutation({
    mutationFn: async (wallet: string) => {
      const res = await fetch(`${API_URL}/v1/faucet`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet }),
      }).catch(() => { throw new Error("Can't reach the faucet. Try again in a moment."); });
      const body = (await res.json().catch(() => ({}))) as { signature?: string; error?: string };
      if (!res.ok || !body.signature) throw new Error(body.error ?? "The faucet failed. Try again in a moment.");
      return body.signature;
    },
    onSuccess: () => queries.invalidateQueries({ queryKey: ["balances"] }),
  });
  return (
    <div className="panel p-4">
      <ul className="mb-4 divide-y divide-line">
        {TOKENS.map((t) => (
          <li key={t.mint} className="flex justify-between py-3">
            <span>{t.name}</span><span className="font-medium">{formatAmount(BigInt(t.faucetAmount), t.decimals)} {t.symbol}</span>
          </li>
        ))}
      </ul>
      {publicKey
        ? <button className="btn w-full" disabled={claim.isPending} onClick={() => claim.mutate(publicKey.toBase58())}>{claim.isPending ? "Sending…" : "Get demo tokens"}</button>
        : <button className="btn w-full" onClick={() => setVisible(true)}>Connect wallet</button>}
      <div role="status" className={claim.isError || claim.isSuccess ? "mt-4 text-sm" : ""}>
        {claim.isError && <span className="text-down">{claim.error.message}</span>}
        {claim.isSuccess && <>Tokens sent. <a className="link" href={explorer("tx", claim.data)} target="_blank" rel="noreferrer">View transaction</a></>}
      </div>
    </div>
  );
}

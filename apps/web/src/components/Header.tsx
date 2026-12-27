"use client";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { shortAddress } from "@/lib/format";

const LINKS = [["/", "Swap"], ["/pools", "Pools"], ["/faucet", "Faucet"]] as const;

export function Header() {
  const path = usePathname();
  const { publicKey, disconnect, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  return (
    <header className="border-b border-line bg-panel">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="text-lg font-semibold">Tidepool</Link>
        <nav className="flex gap-1">
          {LINKS.map(([href, label]) => {
            const active = href === "/" ? path === "/" : path.startsWith(href);
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined}
                className={`rounded-lg px-3 py-2 text-sm ${active ? "bg-soft font-medium" : "text-muted hover:text-ink"}`}>
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto">
          {publicKey ? (
            <button className="btn-quiet" onClick={() => void disconnect()} title="Disconnect wallet">
              {shortAddress(publicKey.toBase58())} · Disconnect
            </button>
          ) : (
            <button className="btn-quiet" onClick={() => setVisible(true)} disabled={connecting}>
              {connecting ? "Connecting…" : "Connect wallet"}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

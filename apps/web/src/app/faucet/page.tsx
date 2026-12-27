import type { Metadata } from "next";
import { FaucetForm } from "@/components/FaucetForm";

export const metadata: Metadata = { title: "Faucet" };
export default function Page() {
  return (
    <div className="mx-auto max-w-md">
      <h1 className="text-2xl font-semibold">Faucet</h1>
      <p className="mt-1 mb-6 text-muted">Get demo tokens, plus a little test SOL for fees. One claim per wallet every 24 hours.</p>
      <FaucetForm />
    </div>
  );
}

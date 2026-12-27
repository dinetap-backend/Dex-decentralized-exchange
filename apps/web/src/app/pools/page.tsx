import type { Metadata } from "next";
import { PoolTable } from "@/components/PoolTable";

export const metadata: Metadata = { title: "Pools" };
export default function Page() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Pools</h1>
      <p className="mt-1 mb-6 text-muted">Deposit both tokens to earn 0.3% of every swap in the pool.</p>
      <PoolTable />
    </>
  );
}

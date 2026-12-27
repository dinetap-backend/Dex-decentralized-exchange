import type { Metadata } from "next";
import { PoolView } from "@/components/PoolView";

export const metadata: Metadata = { title: "Pool" };
export default async function Page({ params }: { params: Promise<{ address: string }> }) {
  return <PoolView address={(await params).address} />;
}

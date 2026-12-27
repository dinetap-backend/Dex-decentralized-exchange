import { explorer } from "@/lib/config";
import type { TxStatus } from "@/lib/hooks";

export function TxNotice({ status }: { status: TxStatus }) {
  const text =
    status.state === "signing" ? "Approve the transaction in your wallet."
    : status.state === "confirming" ? "Confirming on Solana…"
    : "message" in status ? status.message : "";
  const signature = "signature" in status ? status.signature : undefined;
  return (
    <div role="status" className={text ? "mt-4 rounded-lg bg-soft px-4 py-3 text-sm" : ""}>
      <span className={status.state === "error" ? "text-down" : ""}>{text}</span>{" "}
      {signature && <a className="link" href={explorer("tx", signature)} target="_blank" rel="noreferrer">View transaction</a>}
    </div>
  );
}

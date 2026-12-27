import idl from "./idl/dex.json" with { type: "json" };

const messages = new Map(idl.errors.map((e) => [e.code, e.msg]));

/** Turns wallet, RPC and program failures into something a person can act on. */
export function describeError(error: unknown): string {
  const e = error as { message?: string; logs?: string[]; transactionLogs?: string[] };
  const text = [e?.message ?? String(error), ...(e?.logs ?? e?.transactionLogs ?? [])].join("\n");
  const hex = /custom program error: 0x([0-9a-f]+)/i.exec(text)?.[1];
  const json = /"Custom":\s*(\d+)/.exec(text)?.[1];
  const code = hex ? parseInt(hex, 16) : json ? Number(json) : null;
  if (code !== null && messages.has(code)) return messages.get(code)!;
  if (/user rejected|rejected the request|declined/i.test(text)) return "You rejected the request in your wallet.";
  if (/insufficient (funds|lamports)|no record of a prior credit/i.test(text) || code === 1)
    return "Not enough balance to cover this transaction and its fees.";
  if (/block ?height exceeded|blockhash not found/i.test(text))
    return "The transaction expired before it was confirmed. Please try again.";
  if (/429|too many requests/i.test(text)) return "The network is rate-limiting requests. Wait a moment and retry.";
  if (/failed to fetch|networkerror/i.test(text)) return "Can't reach the network. Check your connection.";
  return "The transaction failed. Please try again.";
}

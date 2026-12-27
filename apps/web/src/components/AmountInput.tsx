"use client";
import { formatAmount, type TokenInfo } from "@dex/sdk";
import { useId, type ReactNode } from "react";
import { displayAmount } from "@/lib/format";

interface Props {
  label: string;
  token: TokenInfo;
  value: string;
  onChange?: (value: string) => void;
  balance?: bigint;
  picker?: ReactNode;
}

export function AmountInput({ label, token, value, onChange, balance, picker }: Props) {
  const id = useId();
  return (
    <div className="rounded-lg border border-line p-4 focus-within:border-accent">
      <div className="flex justify-between gap-3 text-sm text-muted">
        <label htmlFor={id}>{label}</label>
        {balance !== undefined && (
          onChange
            ? <button type="button" className="hover:text-ink" onClick={() => onChange(formatAmount(balance, token.decimals))}>
                Balance {displayAmount(balance, token.decimals)} · <span className="text-accent">Max</span>
              </button>
            : <span>Balance {displayAmount(balance, token.decimals)}</span>
        )}
      </div>
      <div className="mt-2 flex items-center gap-3">
        <input id={id} className="w-full min-w-0 bg-transparent text-2xl outline-none placeholder:text-muted"
          inputMode="decimal" autoComplete="off" placeholder="0" value={value} readOnly={!onChange}
          onChange={(e) => {
            const next = e.target.value.replace(",", ".");
            if (/^\d*\.?\d*$/.test(next)) onChange?.(next);
          }} />
        {picker ?? <span className="font-medium">{token.symbol}</span>}
      </div>
    </div>
  );
}

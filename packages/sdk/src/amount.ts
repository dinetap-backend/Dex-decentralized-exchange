/** Parses a decimal string to base units. Returns null if it isn't a valid u64 amount. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(text.trim());
  if (!m || (!m[1] && !m[2])) return null;
  const fraction = m[2] ?? "";
  if (fraction.length > decimals) return null;
  const value = BigInt((m[1] || "0") + fraction.padEnd(decimals, "0"));
  return value < 1n << 64n ? value : null;
}

/** Exact decimal string without trailing zeros. */
export function formatAmount(value: bigint, decimals: number): string {
  const digits = value.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = decimals ? digits.slice(-decimals).replace(/0+$/, "") : "";
  return fraction ? `${whole}.${fraction}` : whole;
}

/** Approximate number, for display and charts only. */
export const toNumber = (value: bigint, decimals: number) => Number(value) / 10 ** decimals;

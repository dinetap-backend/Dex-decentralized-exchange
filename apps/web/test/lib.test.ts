import type { TokenInfo } from "@dex/sdk";
import { expect, it, vi } from "vitest";

const t = (mint: string, symbol: string, decimals: number): TokenInfo => ({ mint, symbol, name: symbol, decimals, faucetAmount: "1" });
vi.mock("../src/lib/config", () => ({
  tokenFor: (m: string) => ({ u: t("u", "dUSD", 6), s: t("s", "dSOL", 9) })[m],
}));
const { displayPrice, pairOf, spotPrice } = await import("../src/lib/pair");
const { displayNumber, displayPercent, timeAgo } = await import("../src/lib/format");

it("shows the same pair and price for both mint orders", () => {
  const [sol, usd] = [10_000n * 10n ** 9n, 1_500_000n * 10n ** 6n];
  const asA = pairOf("s", "u")!;
  const asB = pairOf("u", "s")!;
  expect([asA.base.symbol, asB.base.symbol]).toEqual(["dSOL", "dSOL"]);
  expect(spotPrice({ reserveA: sol, reserveB: usd }, asA)).toBe(150);
  expect(spotPrice({ reserveA: usd, reserveB: sol }, asB)).toBe(150);
  expect(displayPrice(Number(usd) / Number(sol), asA)).toBeCloseTo(150);
  expect(displayPrice(Number(sol) / Number(usd), asB)).toBeCloseTo(150);
});
it("handles unknown tokens and empty pools", () => {
  expect(pairOf("s", "x")).toBeNull();
  expect(spotPrice({ reserveA: 0n, reserveB: 0n }, pairOf("s", "u")!)).toBeNull();
});
it("never rounds a real amount to zero", () => {
  expect(displayNumber(1e-9)).toBe("<0.000001");
  expect(displayNumber(0)).toBe("0");
  expect(displayPercent(0)).toBe("<0.01%");
  expect(timeAgo(100, 40)).toBe("0s ago");
});

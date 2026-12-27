import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  coder, decodeEvent, describeError, formatAmount, isqrt, parseAmount, poolAddresses, quoteDeposit,
  quoteSwap, quoteWithdraw, withSlippage,
} from "../src";

describe("math mirrors the program", () => {
  it("matches the Rust known values", () => {
    expect(quoteSwap(10_000n, 1_000_000n, 1_000_000n, 30)).toMatchObject({ amountOut: 9_871n, fee: 30n });
    expect(quoteDeposit(4_000_000n, 1_000_000n, 0n, 0n, 0n)?.lpMinted).toBe(1_999_000n);
  });
  it("returns null for trades the program would reject", () => {
    expect(quoteSwap(1n, 100n, 100n, 30)).toBeNull();
    expect(quoteSwap(0n, 100n, 100n, 30)).toBeNull();
    expect(quoteDeposit(1_000n, 1_000n, 0n, 0n, 0n)).toBeNull();
    expect(quoteWithdraw(11n, 100n, 100n, 10n)).toBeNull();
  });
  it("caps deposits at both maximums", () => {
    expect(quoteDeposit(100n, 1_000n, 1_000n, 2_000n, 1_400n)).toEqual({ amountA: 100n, amountB: 200n, lpMinted: 140n });
    expect(quoteDeposit(1_000n, 100n, 1_000n, 2_000n, 1_400n)).toEqual({ amountA: 50n, amountB: 100n, lpMinted: 70n });
  });
  it("isqrt is exact around perfect squares", () => {
    for (const r of [1n, 2n, 3n, 1_000_003n, (1n << 64n) - 1n]) {
      expect(isqrt(r * r)).toBe(r);
      expect(isqrt(r * r - 1n)).toBe(r - 1n);
    }
  });
  it("applies slippage downwards", () => expect(withSlippage(999n, 50)).toBe(994n));
});

describe("amounts", () => {
  it.each([["1", 1_000_000n], [".5", 500_000n], ["0.000001", 1n], ["12.", 12_000_000n]])("parses %s", (s, v) =>
    expect(parseAmount(s, 6)).toBe(v));
  it.each(["", ".", "-1", "1e5", "0.0000001", "1,000", "99999999999999999999"])("rejects %j", (s) =>
    expect(parseAmount(s, 6)).toBeNull());
  it("formats exactly", () => {
    expect(formatAmount(1_500_000n, 6)).toBe("1.5");
    expect(formatAmount(1n, 6)).toBe("0.000001");
    expect(formatAmount(7n, 0)).toBe("7");
  });
});

it("derives one pool per pair, whatever the argument order", () => {
  const [x, y] = [Keypair.generate().publicKey, Keypair.generate().publicKey];
  expect(poolAddresses(x, y).pool.equals(poolAddresses(y, x).pool)).toBe(true);
});

it("ignores data that isn't an event", () => {
  expect(decodeEvent(new Uint8Array(40))).toBeNull();
  expect(coder).toBeDefined();
});

it("maps failures to readable messages", () => {
  expect(describeError(new Error("custom program error: 0x1773"))).toBe("Price moved past your slippage limit");
  expect(describeError(new Error("User rejected the request."))).toMatch(/rejected/);
  expect(describeError("??")).toBe("The transaction failed. Please try again.");
});

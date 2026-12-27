import { type DexEvent } from "@dex/sdk";
import { Keypair, PublicKey } from "@solana/web3.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clientIp, createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { type Db, openDb } from "../src/db";
import { Faucet } from "../src/faucet";
import { type IndexedTx, saveBatch } from "../src/indexer";

let db: Db;
const newAddress = () => Keypair.generate().publicKey.toBase58();
const [pool, user, mintA, mintB, lpMint] = Array.from({ length: 5 }, newAddress) as [string, string, string, string, string];
const now = Math.floor(Date.now() / 1_000);
const send = vi.fn(async (_: PublicKey) => "sig");
let ip = "1.1.1.1";
let lag = 0;
const makeApp = (faucet = true) =>
  createApp({
    db,
    faucet: faucet ? new Faucet(db, send, "salt") : null,
    corsOrigins: ["https://dex.example"],
    trustedProxies: 0,
    remoteAddress: () => ip,
    indexerLagMs: () => lag,
  });
const get = async (path: string) => {
  const res = await makeApp().request(path);
  return { status: res.status, body: (await res.json()) as any };
};
const claim = (wallet: unknown, faucet = true) =>
  makeApp(faucet).request("/v1/faucet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet }),
  });

const tx = (signature: string, events: DexEvent[], blockTime = now): IndexedTx => ({ signature, slot: 1, blockTime, events });
const batch: IndexedTx[] = [
  tx("s1", [{ kind: "init", pool, user, mintA, mintB, lpMint }]),
  tx("s2", [{ kind: "add", pool, user, amountA: 100n, amountB: 200n, lpAmount: 141n, reserveA: 100n, reserveB: 200n, lpSupply: 141n }]),
  // Two events in one transaction
  tx("s3", [
    { kind: "swap", pool, user, aToB: true, amountIn: 10n, amountOut: 18n, fee: 1n, reserveA: 110n, reserveB: 182n },
    { kind: "swap", pool, user, aToB: false, amountIn: 20n, amountOut: 9n, fee: 1n, reserveA: 101n, reserveB: 202n },
  ]),
];

beforeAll(async () => {
  db = await openDb(undefined);
  await db.query("insert into indexer_state (program, genesis) values ('p', 'g')");
  await saveBatch(db, batch, "s3");
}, 60_000); // The embedded Postgres can start slowly on a busy machine.
afterAll(() => db.close());

describe("indexing", () => {
  it("is idempotent when a batch is replayed", async () => {
    await saveBatch(db, batch, "s3");
    const { body } = await get("/v1/pools");
    expect(body).toEqual([
      { address: pool, mintA, mintB, reserveA: "101", reserveB: "202", volumeA24h: "19", volumeB24h: "38", swaps24h: 2 },
    ]);
  });
  it("rolls back events and cursor together", async () => {
    const bad = tx("s4", [{ kind: "swap", pool: "missing", user, aToB: true, amountIn: 1n, amountOut: 1n, fee: 0n, reserveA: 1n, reserveB: 1n }]);
    await expect(saveBatch(db, [bad], "s4")).rejects.toThrow();
    const [state] = await db.query("select last_signature from indexer_state");
    expect(state).toEqual({ last_signature: "s3" });
  });
});

describe("reads", () => {
  it("builds candles from reserves in event order", async () => {
    const { body } = await get(`/v1/pools/${pool}/candles?interval=1d`);
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ open: 2, high: 2, close: 2, volumeB: "38" });
    expect(body[0].low).toBeCloseTo(182 / 110);
  });
  it("filters and pages events", async () => {
    const first = (await get(`/v1/events?user=${user}&limit=2`)).body;
    expect(first.map((e: any) => e.signature)).toEqual(["s3", "s3"]);
    expect(first[0]).toMatchObject({ aToB: false, amountA: "9", amountB: "20" });
    const next = (await get(`/v1/events?pool=${pool}&before=${first[1].id}`)).body;
    expect(next.map((e: any) => e.kind)).toEqual(["add"]);
    expect((await get(`/v1/events?user=${newAddress()}`)).body).toEqual([]);
  });
  it.each(["/v1/events?limit=101", "/v1/events?pool=nope", `/v1/pools/${pool}/candles?interval=2h`, "/v1/pools/x/candles"])(
    "rejects %s", async (path) => expect((await get(path)).status).toBe(400));
  it("reports a stalled indexer as unhealthy", async () => {
    expect((await get("/health")).status).toBe(200);
    lag = Infinity;
    expect((await get("/health")).status).toBe(503);
    lag = 0;
  });
  it("only allows configured origins", async () => {
    const res = await makeApp().request("/v1/pools", { headers: { origin: "https://evil.example" } });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("faucet", () => {
  beforeEach(async () => {
    await db.query("delete from faucet_claims");
    send.mockClear();
    ip = "1.1.1.1";
  });
  it("allows one claim per wallet, even in parallel", async () => {
    const wallet = newAddress();
    const codes = (await Promise.all([claim(wallet), claim(wallet), claim(wallet)])).map((r) => r.status).sort();
    expect(codes).toEqual([200, 429, 429]);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("limits wallets per IP", async () => {
    for (let i = 0; i < 3; i++) expect((await claim(newAddress())).status).toBe(200);
    expect((await claim(newAddress())).status).toBe(429);
    ip = "2.2.2.2";
    expect((await claim(newAddress())).status).toBe(200);
  });
  it("releases the claim if sending fails", async () => {
    const wallet = newAddress();
    send.mockRejectedValueOnce(new Error("rpc secret detail"));
    const failed = await claim(wallet);
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("secret");
    expect((await claim(wallet)).status).toBe(200);
  });
  it("validates input", async () => {
    expect((await claim("nope")).status).toBe(400);
    expect((await claim(undefined)).status).toBe(400);
    const [pda] = PublicKey.findProgramAddressSync([Buffer.from("x")], new PublicKey(mintA));
    expect((await claim(pda.toBase58())).status).toBe(400);
    expect((await claim(newAddress(), false)).status).toBe(503);
  });
});

it("ignores forged X-Forwarded-For entries", () => {
  expect(clientIp("9.9.9.9", "10.0.0.1", 0)).toBe("10.0.0.1");
  expect(clientIp("9.9.9.9, 5.5.5.5", "10.0.0.1", 1)).toBe("5.5.5.5");
});

it("refuses unsafe production config", () => {
  expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/DATABASE_URL/);
});

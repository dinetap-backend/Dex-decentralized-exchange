import { PublicKey } from "@solana/web3.js";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import type { Db } from "./db";
import type { Faucet } from "./faucet";
import { log } from "./log";

const address = z.string().max(44).refine((s) => {
  try {
    return new PublicKey(s).toBase58() === s;
  } catch {
    return false;
  }
}, "Invalid Solana address");

const INTERVALS = { "5m": 300, "1h": 3_600, "1d": 86_400 } as const;
const candleQuery = z.object({ interval: z.enum(["5m", "1h", "1d"]).default("1h") });
const eventQuery = z.object({
  pool: address.optional(),
  user: address.optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new HTTPException(400, { message: result.error.issues[0]?.message ?? "Invalid request" });
  return result.data;
}

/** Client IP as seen by the outermost trusted proxy. Anything further left can be forged. */
export function clientIp(forwarded: string | undefined, remote: string, trustedProxies: number): string {
  if (!trustedProxies || !forwarded) return remote;
  const hops = forwarded.split(",").map((s) => s.trim());
  return hops[Math.max(0, hops.length - trustedProxies)] ?? remote;
}

export interface AppDeps {
  db: Db;
  faucet: Faucet | null;
  corsOrigins: string[];
  trustedProxies: number;
  remoteAddress: (c: Context) => string;
  indexerLagMs: () => number;
}

export function createApp(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono();
  app.use(secureHeaders());
  app.use(cors({ origin: deps.corsOrigins }));

  app.get("/health", async (c) => {
    await db.query("select 1");
    const lagMs = deps.indexerLagMs();
    const ok = lagMs < 120_000;
    return c.json({ ok, indexerLagMs: Number.isFinite(lagMs) ? lagMs : null }, ok ? 200 : 503);
  });

  app.get("/v1/pools", async (c) =>
    c.json(
      await db.query(`
        select p.address, p.mint_a as "mintA", p.mint_b as "mintB",
          p.reserve_a::text as "reserveA", p.reserve_b::text as "reserveB",
          coalesce(sum(e.amount_a), 0)::text as "volumeA24h",
          coalesce(sum(e.amount_b), 0)::text as "volumeB24h",
          count(e.id)::int as "swaps24h"
        from pools p
        left join events e on e.pool = p.address and e.kind = 'swap' and e.time > now() - interval '24 hours'
        group by p.address order by p.created_at`),
    ),
  );

  // Prices are raw reserve ratios (B per A). Clients adjust for token decimals.
  app.get("/v1/pools/:address/candles", async (c) => {
    const pool = parse(address, c.req.param("address"));
    const { interval } = parse(candleQuery, c.req.query());
    const rows = await db.query(
      `select * from (
         select (floor(extract(epoch from time) / $2::int) * $2::int)::int as time,
           (array_agg(price order by id))[1] as open,
           max(price) as high, min(price) as low,
           (array_agg(price order by id desc))[1] as close,
           sum(case when kind = 'swap' then amount_b else 0 end)::text as "volumeB"
         from (select id, time, kind, amount_b, (reserve_b / nullif(reserve_a, 0))::float8 as price
               from events where pool = $1) e
         where price is not null
         group by 1 order by 1 desc limit 500
       ) recent order by time`,
      [pool, INTERVALS[interval]],
    );
    return c.json(rows);
  });

  app.get("/v1/events", async (c) => {
    const q = parse(eventQuery, c.req.query());
    const rows = await db.query(
      `select id::int, signature, kind, pool, "user", a_to_b as "aToB", extract(epoch from time)::int as time,
         amount_a::text as "amountA", amount_b::text as "amountB"
       from events
       where ($1::text is null or pool = $1) and ($2::text is null or "user" = $2) and ($3::bigint is null or id < $3)
       order by id desc limit $4`,
      [q.pool ?? null, q.user ?? null, q.before ?? null, q.limit],
    );
    return c.json(rows);
  });

  app.post("/v1/faucet", bodyLimit({ maxSize: 1_024 }), async (c) => {
    if (!deps.faucet) throw new HTTPException(503, { message: "The faucet is not enabled." });
    const { wallet } = parse(z.object({ wallet: address }), await c.req.json().catch(() => null));
    const key = new PublicKey(wallet);
    if (!PublicKey.isOnCurve(key.toBytes())) throw new HTTPException(400, { message: "Use a wallet address, not a program address." });
    const ip = clientIp(c.req.header("x-forwarded-for"), deps.remoteAddress(c), deps.trustedProxies);
    const result = await deps.faucet.claim(key, ip);
    return result.ok ? c.json({ signature: result.signature }) : c.json({ error: result.reason }, 429);
  });

  app.notFound((c) => c.json({ error: "Not found" }, 404));
  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    log.error("request failed", { path: c.req.path, error });
    return c.json({ error: "Something went wrong. Please try again." }, 500);
  });
  return app;
}

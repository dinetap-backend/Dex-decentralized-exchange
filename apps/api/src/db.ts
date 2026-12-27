import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { log } from "./log";

type Row = Record<string, unknown>;
export interface Queryable {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
}
export interface Db extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const SCHEMA = `
create table if not exists pools (
  address text primary key,
  mint_a text not null,
  mint_b text not null,
  lp_mint text not null,
  reserve_a numeric(20,0) not null default 0,
  reserve_b numeric(20,0) not null default 0,
  lp_supply numeric(20,0) not null default 0,
  created_at timestamptz not null
);
create table if not exists events (
  id bigint generated always as identity primary key,
  signature text not null,
  idx int not null,
  slot bigint not null,
  time timestamptz not null,
  kind text not null check (kind in ('add','remove','swap')),
  pool text not null references pools(address),
  "user" text not null,
  a_to_b boolean,
  amount_a numeric(20,0) not null,
  amount_b numeric(20,0) not null,
  fee numeric(20,0) not null default 0,
  reserve_a numeric(20,0) not null,
  reserve_b numeric(20,0) not null,
  unique (signature, idx)
);
create index if not exists events_pool_time on events (pool, time);
create index if not exists events_user on events ("user", id desc);
create table if not exists indexer_state (
  id int primary key default 1 check (id = 1),
  program text not null,
  genesis text not null,
  last_signature text
);
create table if not exists faucet_claims (
  wallet text primary key,
  ip_hash text not null,
  claimed_at timestamptz not null default now()
);
create index if not exists faucet_ip on faucet_claims (ip_hash, claimed_at);
`;

export async function openDb(url: string | undefined, dataDir?: string): Promise<Db> {
  const db = url ? openPostgres(url) : await openEmbedded(dataDir);
  // The lock stops two starting instances from racing on "create if not exists".
  await db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(727001)");
    for (const statement of SCHEMA.split(";").filter((s) => s.trim())) await tx.query(statement);
  });
  return db;
}

function openPostgres(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 10, statement_timeout: 10_000 });
  pool.on("error", (error) => log.error("idle database client failed", { error }));
  return {
    query: async <T>(sql: string, params?: unknown[]) => (await pool.query(sql, params)).rows as T[],
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const result = await fn({
          query: async <T>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as T[],
        });
        await client.query("commit");
        return result;
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function openEmbedded(dataDir?: string): Promise<Db> {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const lite = await PGlite.create(dataDir ? { dataDir } : {});
  return {
    query: async <T>(sql: string, params?: unknown[]) => (await lite.query(sql, params)).rows as T[],
    transaction: <T>(fn: (tx: Queryable) => Promise<T>) =>
      lite.transaction((tx) =>
        fn({ query: async <R>(sql: string, params?: unknown[]) => (await tx.query(sql, params)).rows as R[] }),
      ) as Promise<T>,
    close: () => lite.close(),
  };
}

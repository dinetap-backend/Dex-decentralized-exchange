import { Keypair } from "@solana/web3.js";
import { z } from "zod";

const optional = z.string().optional().transform((v) => v || undefined);

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().int().default(8787),
  CLUSTER: z.enum(["localnet", "devnet"]).default("localnet"),
  RPC_URL: z.url().default("http://127.0.0.1:8899"),
  /** Leave empty in development to use an embedded database in ./.data */
  DATABASE_URL: optional,
  EMBEDDED_DB_DIR: z.string().default(".data/pg"),
  /** Comma-separated origins allowed to call the API from a browser. */
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  /** Proxies in front of the API that append to X-Forwarded-For. */
  TRUSTED_PROXIES: z.coerce.number().int().min(0).default(0),
  POLL_INTERVAL_MS: z.coerce.number().int().min(250).default(2_000),
  /** JSON byte array of the devnet-only mint authority. The faucet is off without it. */
  FAUCET_SECRET_KEY: optional,
  IP_HASH_SALT: optional,
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const c = schema.parse(env);
  if (c.NODE_ENV === "production") {
    if (!c.DATABASE_URL) throw new Error("DATABASE_URL is required in production");
    if (c.FAUCET_SECRET_KEY && !c.IP_HASH_SALT) throw new Error("IP_HASH_SALT is required when the faucet is on");
  }
  return {
    ...c,
    corsOrigins: c.CORS_ORIGINS.split(",").map((s) => s.trim()),
    faucetKey: c.FAUCET_SECRET_KEY
      ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(c.FAUCET_SECRET_KEY) as number[]))
      : null,
  };
}
export type Config = ReturnType<typeof loadConfig>;

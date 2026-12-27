import { randomUUID } from "node:crypto";
import { getTokens } from "@dex/sdk";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Connection } from "@solana/web3.js";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { openDb } from "./db";
import { Faucet, tokenSender } from "./faucet";
import { Indexer } from "./indexer";
import { log } from "./log";

const config = loadConfig();
const db = await openDb(config.DATABASE_URL, config.EMBEDDED_DB_DIR);
const connection = new Connection(config.RPC_URL, "confirmed");
const indexer = new Indexer(db, connection, config.POLL_INTERVAL_MS);
const tokens = getTokens(config.CLUSTER);
const faucet =
  config.faucetKey && tokens.length
    ? new Faucet(db, tokenSender(connection, config.faucetKey, tokens), config.IP_HASH_SALT ?? randomUUID())
    : null;

const app = createApp({
  db,
  faucet,
  corsOrigins: config.corsOrigins,
  trustedProxies: config.TRUSTED_PROXIES,
  remoteAddress: (c) => getConnInfo(c).remote.address ?? "unknown",
  indexerLagMs: () => (indexer.lastSuccess ? Date.now() - indexer.lastSuccess : Infinity),
});

const server = serve({ fetch: app.fetch, port: config.PORT }, () =>
  log.info("api listening", { port: config.PORT, cluster: config.CLUSTER, faucet: faucet !== null }),
);
const running = indexer.run();

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  log.info("shutting down");
  indexer.stop();
  server.close();
  await running;
  await db.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

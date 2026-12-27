#!/usr/bin/env bash
# Starts a throwaway validator and API, runs the end-to-end checks, then cleans up.
# KEEP_UP=1 leaves the stack running until Ctrl+C.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait 2>/dev/null || true
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

wait_for() { # name, command...
  local name=$1; shift
  for _ in $(seq 120); do "$@" >/dev/null 2>&1 && return; sleep 0.5; done
  echo "$name did not start"; tail -n 30 "$tmp"/*.log; exit 1
}
if curl -s http://127.0.0.1:8899 >/dev/null || curl -s http://127.0.0.1:8787 >/dev/null; then
  echo "Port 8899 or 8787 is already in use. Stop your local stack first."; exit 1
fi

id=$(node -p 'require("./packages/sdk/src/idl/dex.json").address')
solana-test-validator --reset --quiet --ledger "$tmp/ledger" --bpf-program "$id" target/deploy/dex.so >"$tmp/validator.log" 2>&1 &
pids+=($!)
wait_for validator solana -u http://127.0.0.1:8899 cluster-version
pnpm --silent setup:chain

(cd apps/api && exec env FAUCET_SECRET_KEY="$(cat ../../.keys/faucet.json)" EMBEDDED_DB_DIR="$tmp/pg" POLL_INTERVAL_MS=500 \
  node --import tsx src/main.ts) >"$tmp/api.log" 2>&1 &
pids+=($!)
wait_for api curl -sf http://127.0.0.1:8787/health
node --import tsx scripts/e2e.ts || { tail -n 30 "$tmp/api.log"; exit 1; }
if [ "${KEEP_UP:-}" = 1 ]; then echo "Stack is up. Press Ctrl+C to stop."; wait; fi

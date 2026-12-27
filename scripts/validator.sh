#!/usr/bin/env bash
# Fresh local validator with the compiled program preloaded.
set -euo pipefail
cd "$(dirname "$0")/.."
id=$(node -p 'require("./packages/sdk/src/idl/dex.json").address')
exec solana-test-validator --reset --quiet --ledger .anchor/test-ledger \
  --bpf-program "$id" target/deploy/dex.so

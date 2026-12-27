# Tidepool

A decentralized exchange on Solana: an automated market maker written in Rust with Anchor, a typed SDK, an event indexer, and a web app.

> **Demo only.** The tokens have no value and the program has not been audited. Don't deploy it to mainnet.

## How it works

```mermaid
flowchart LR
  Web[Next.js app] -- quotes, swaps, liquidity --> RPC[Solana RPC]
  RPC --> Program[DEX program]
  Program -- events --> API[Indexer and API]
  API --> DB[(Postgres)]
  Web -- charts, history, faucet --> API
```

The web app reads prices from the chain and sends transactions straight to it. If the API goes down, charts, history and the faucet stop, but trading still works.

| Path | What it is |
|---|---|
| `programs/dex` | The on-chain program |
| `packages/sdk` | Quotes, account addresses, instruction builders and event decoding |
| `apps/api` | Indexer, REST API and faucet |
| `apps/web` | Swap, pools, charts and faucet pages |
| `scripts` | Demo token setup and the end-to-end test |

## Design decisions

- **No admin.** Nobody can pause a pool, change its fee or withdraw its reserves. The program's upgrade authority is the one remaining trust assumption, until it is revoked.
- **Reserves live in the pool account.** Tokens sent directly to a vault don't change the price, which rules out donation attacks.
- **The first 1,000 LP units are locked.** This makes it expensive for a first depositor to inflate the share price.
- **All rounding favours the pool.** Property tests check that `x * y` never falls after a swap, and that deposit-then-withdraw never profits.
- **Events use `emit_cpi!`, not logs.** RPC nodes can truncate logs, and the indexer can't afford to miss an event.
- **The indexer saves events and its position in one database transaction.** A crash can't lose or double-count a trade.

## Known limitations

- Only the classic SPL Token program is supported. Token-2022 transfer fees would break the pool math.
- Swaps use a single pool; there is no multi-hop routing.
- A mint's freeze authority could freeze a pool's vault. The app only lists the demo tokens.
- Slippage limits cap losses to sandwich attacks but don't prevent them.
- Liquidity providers carry impermanent loss.

## Run it locally

You need Node 22.12+, pnpm, Rust, Solana CLI 3.1.10 and Anchor 1.1.2.

```bash
pnpm install
anchor keys sync       # new clone: use your own program address
pnpm build:program
pnpm dev:validator     # terminal 1
pnpm setup:chain       # terminal 2: demo tokens, pools and .keys/faucet.json
echo "FAUCET_SECRET_KEY=$(cat .keys/faucet.json)" > apps/api/.env
pnpm dev:api           # terminal 2
pnpm dev:web           # terminal 3: http://localhost:3000
```

The API uses an embedded database locally, so you don't need Postgres. Point your wallet at `http://127.0.0.1:8899`. After resetting the validator, delete `apps/api/.data`.

## Tests

```bash
cargo test        # math properties and the compiled program (run build:program first)
pnpm test         # SDK, API and web logic
pnpm test:e2e     # the whole stack against a throwaway validator
```

## Deploy to devnet

1. Fund `.keys/deployer.json` with devnet SOL from <https://faucet.solana.com>, then run `anchor deploy --provider.cluster devnet`. **Back up `.keys`**: losing the deployer key means losing the ability to upgrade.
2. Run `CLUSTER=devnet pnpm setup:chain`. It tells you which address to fund first. Commit the updated `packages/sdk/src/deployments/devnet.json`.
3. **API:** deploy `apps/api/Dockerfile` with the repository root as build context, plus a Postgres database. Set the variables in `apps/api/.env.example`. Run one instance only, since it hosts the indexer.
4. **Web:** import the repository in Vercel with `apps/web` as the root directory, and set the variables in `apps/web/.env.example`. `NEXT_PUBLIC_RPC_URL` is visible to visitors, so use a key restricted to your domain.
5. Add the web address to the API's `CORS_ORIGINS`.

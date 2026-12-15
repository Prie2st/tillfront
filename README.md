# Tillfront

**A point of sale on Stellar that pays merchants instantly, earns yield on their idle balance, and turns their sales history into a cash advance that repays itself from future sales.**

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) (December 2026).

> **Status: work in progress.** The smart contracts and their tests are done. Testnet deployment, the web app (till, QR/NFC payment page, dashboards) and the end-to-end demo are being built now. This README is updated as each part lands. See [What works today](#what-works-today).

---

## Who it is for

**Small merchants** (cafés, market stalls, shops), especially in places where card processing is expensive and business credit is hard to get, who want to:

1. **get paid** in stablecoins by QR code or tap, with no card fees and no wait for settlement,
2. **earn** on money sitting in the till instead of leaving it idle,
3. **get working capital** based on what they actually sell, without a bank, paperwork or a fixed repayment schedule.

**Lenders** who want transparent yield: they fund a shared vault, see every advance and every repayment on-chain, and earn the advance fees.

## How it works

```
 Customer ──pay(order, amount)──▶  Till (one per merchant)  ──10% of each sale while an advance is open──▶  Capital vault
          ──or plain transfer──▶   │  records sales per period                                              │  LPs deposit USDC, get shares
                                   │  idle balance ⇄ Blend lending pool (yield)                              │  issues advances from sales history
                                   ▼                                                                         ▼
                              Merchant withdraws                                                   LP share price grows with fees
```

1. **Get paid.** The till shows a QR code (or the customer taps an NFC sticker) that opens a payment page. The customer pays with a passkey wallet (no app, no seed phrase) or any Stellar wallet. Each order has its own on-chain record. Payments sent straight to the till by a plain wallet transfer, including to a per-order [muxed contract address](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md) (Protocol 30), are picked up by `sync`.
2. **Earn.** Idle balance above what the merchant wants to keep liquid is supplied to a [Blend](https://blend.capital) lending pool. Withdrawals pull it back automatically.
3. **Get financed.** The Capital vault reads the till's on-chain sales history. A merchant with enough recent sales can draw an advance (demo terms: up to 50% of the last 4 periods' sales, 6% flat fee).
4. **Repay automatically.** While an advance is open, the till sends 10% of **every** incoming payment to the vault until it is repaid. This applies to all money that reaches the till, whichever way it arrived: `withdraw` always runs `sync` first, so the merchant cannot move un-split money out.

### Advance terms (demo defaults, configurable)

| Parameter | Value |
|---|---|
| Limit | 50% of sales over the last 4 periods, capped by vault cash and a max of 5,000 USDC |
| Eligibility | sales in at least 2 of the last 4 periods, no open advance, not blocked |
| Fee | flat 6% of the principal |
| Repayment | 10% of each incoming payment until principal + fee is repaid |
| Default handling | admin can write off an advance: the unpaid principal is a loss for LPs and the till is blocked from new advances |

A "period" is one week in a real deployment. The demo deployment uses **1-hour periods** so the whole flow can be shown in a day; this is a deploy-time setting (`PERIOD_SECS`), not a code change.

## Contracts

All contracts are Rust / Soroban SDK 30, in [`contracts/`](contracts).

| Contract | Role |
|---|---|
| [`till`](contracts/till/src/lib.rs) | One per merchant. `pay`, `sync`, repayment split, sales history per period, `withdraw`, yield via Blend (`rebalance`, `set_keep_idle`). |
| [`capital`](contracts/capital/src/lib.rs) | LP vault (`deposit`/`withdraw`, shares), underwriting (`limit`), `request_advance`, automatic and manual repayment, `write_off`. |
| [`factory`](contracts/factory/src/lib.rs) | Deploys one till per merchant and registers it with the vault, so the vault only lends to tills running this code. |
| [`mock_blend`](contracts/mock_blend/src/lib.rs) | Minimal stand-in for a Blend v2 pool (supply/withdraw), with the exact types of the live pool. Used in tests, and as a labelled fallback on testnet. |
| [`interfaces`](contracts/interfaces/src/lib.rs) | Shared types, cross-contract interfaces, and the subset of the Blend v2 pool interface we call. |

**LP accounting:** `total_assets = cash in the vault + outstanding principal`. Repayments are split pro-rata into principal (turns receivable back into cash) and fee (new cash, raises the share price). LPs can withdraw up to the cash on hand.

## What works today

- [x] Till, Capital vault, Factory and mock pool contracts
- [x] 24 integration tests, run against the compiled wasm: payments and duplicate orders, direct-transfer accounting, period bucketing, underwriting limits, full advance lifecycle with automatic repayment, repayment can't be bypassed, LP share price and liquidity limits, write-offs, yield accrual and auto-divest on withdraw, factory deployment
- [x] Typed TypeScript clients generated from the contracts ([`packages/`](packages))
- [x] Testnet deploy script ([`scripts/deploy.sh`](scripts/deploy.sh)) and keeper bot ([`apps/keeper`](apps/keeper))
- [x] Full end-to-end run on testnet against the **real Blend pool** (trial deployment on 2026-12-15: till creation, LP deposit, payments, advance, automatic repayment from a sale and from a plain transfer, yield deposit into Blend, withdrawal back out of Blend), plus the keeper discovering the till and syncing a direct transfer. Reproducible with [`scripts/smoke.sh`](scripts/smoke.sh).
- [ ] Final testnet deployment (after the December testnet reset, which wipes the trial; contract IDs and transaction hashes will be listed here)
- [x] Web app ([`apps/web`](apps/web)): merchant dashboard (balance, yield, sales history, advance offer and repayment progress, withdraw, keep-liquid setting), till keypad with payment QR / link, customer payment page, lender page with live vault stats. Clicked through end to end on testnet with demo wallets: open till, two QR payments, take advance, automatic repayment from the next sale, move idle balance into Blend, lender deposit.
- [x] Demo wallets (throwaway testnet keys, auto-funded and USDC-enabled) and a test-USDC faucet ([`apps/server`](apps/server)), so the app can be tried without installing a wallet
- [ ] Passkey sign-in for customers
- [ ] Event indexer for history beyond the RPC's 7-day window
- [ ] Fee sponsorship for customers (OpenZeppelin Channels)

## How to run

### Prerequisites
- Rust (stable) with the `wasm32v1-none` target: `rustup target add wasm32v1-none`
- [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1+
- Node.js 22.12+
- bash (on Windows: Git Bash)

### Build and test the contracts
```bash
./scripts/test.sh        # builds wasm into ./wasm, then runs all integration tests
```

### Deploy to testnet
```bash
stellar keys generate tillfront-admin --network testnet --fund   # once
YIELD=blend ./scripts/deploy.sh    # real Blend testnet pool + its test USDC
# or
YIELD=mock  ./scripts/deploy.sh    # own test USDC + mock pool
```
Writes `deployments/testnet.json`.

### Run the web app
```bash
npm install
npm run bindings && npm run build:clients     # typed clients from ./wasm (after ./scripts/build.sh)
FAUCET_SECRET=<testnet account holding the token> npm run api   # optional: test-USDC faucet for demo wallets
npm run web                                    # http://localhost:5173
```
Open `/merchant` to open a till and take a payment (the QR / "Open payment page" link is the customer side), `/lend` to fund the vault. Browser wallets (Varial/Freighter, LOBSTR, xBull…) must be set to **Testnet**; or use the built-in demo wallet.

### Run the end-to-end flow on testnet
```bash
# MERCHANT needs a trustline to the deployment's token; LP and CUSTOMER need some of it.
MERCHANT=<identity> PERIOD_OVERRIDE=60 ./scripts/smoke.sh
```
Prints and saves a stellar.expert link for every transaction (`deployments/testnet-smoke.log`).

On testnet, Blend's test USDC can't be minted. One way to get some is to borrow it from the Blend pool against test XLM collateral (`submit` with request types 2 = supply collateral, 4 = borrow).

### Run the keeper
```bash
cp .env.example .env               # set KEEPER_SECRET to a funded testnet account
npm install
set -a; . ./.env; set +a; npm run keeper
```

### Windows notes
If the project lives in a deeply nested folder, Rust build paths can exceed Windows' 260-character limit. Point the build output somewhere short first:
```bash
export CARGO_TARGET_DIR=C:/rust-target
```

## Honest notes

- **Testnet only.** Nothing here is audited. Do not use real funds.
- **Testnet USDC.** With `YIELD=blend` the app uses Blend's own testnet USDC (required to earn Blend yield on testnet), not Circle's testnet USDC. With `YIELD=mock` it uses a test token we issue, and yield is simulated by the mock pool.
- **Bypass risk.** Repayment is enforced on all money that reaches the till. A merchant could still ask customers to pay a different address. Like card-processor merchant cash advances (Stripe Capital, Shopify Capital), the protection is economic: limits grow with history, and bypassing loses access to future credit. The admin can write off and block a till.
- **Underwriting is deliberately simple** (a share of recent sales). It is a starting point, not a credit model.
- **Built with AI assistance.** The code was written with an AI coding assistant (Claude), directed and reviewed by the author.

## License

Apache-2.0

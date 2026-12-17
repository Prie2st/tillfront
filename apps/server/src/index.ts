// Tillfront demo API.
//
// POST /api/faucet { address }  -> sends FAUCET_AMOUNT of the deployment's test
//   token from the FAUCET_SECRET account. Testnet only, rate limited per address.
// POST /api/relay  { func, auth } -> fee-sponsored submission for passkey wallets (see relay.ts)
// GET  /api/health              -> { ok, faucet, sponsor, token }
// GET  /api/indexer             -> indexer status (see indexer.ts)
// GET  /api/tills               -> every till with its merchant and totals
// GET  /api/tills/:id/events    -> a till's full event history (?after=<ledger>)
// GET  /api/capital/events      -> latest vault activity (advances, repayments, deposits…)
//
// Env: FAUCET_SECRET (a testnet account holding the token), SPONSOR_SECRET (a
// funded testnet account that pays fees for passkey wallets), DEPLOYMENT
// (default ../../deployments/testnet.json), PORT (8787), FAUCET_AMOUNT (250000000 = 25 USDC),
// ACCOUNT_WASM_HASHES (comma-separated smart-account wasm hashes allowed for wallet creation),
// INDEXER (set to 0 to turn the event indexer off), INDEX_DB (default data/index-<network>.db).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";
import { relay, type RelayConfig } from "./relay.js";
import { Indexer } from "./indexer.js";

const env = process.env;
const deployment = JSON.parse(
  readFileSync(resolve(env.DEPLOYMENT ?? "../../deployments/testnet.json"), "utf8"),
) as {
  token: string;
  network: string;
  capital: string;
  factory: string;
  tillWasmHash: string;
  previousTillWasmHashes?: string[];
  startLedger: number;
  cctp?: { forwarder: string; swap: string | null };
};
if (deployment.network !== "testnet") throw new Error("The faucet only runs on testnet.");

const RPC_URL = env.RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const AMOUNT = BigInt(env.FAUCET_AMOUNT ?? "250000000");
const COOLDOWN_MS = 10 * 60 * 1000;
const server = new rpc.Server(RPC_URL);
const faucet = env.FAUCET_SECRET ? Keypair.fromSecret(env.FAUCET_SECRET) : null;
const sponsor = env.SPONSOR_SECRET ? Keypair.fromSecret(env.SPONSOR_SECRET) : null;
// stellar-accounts v0.8.0 (the account build Smart Account Kit deploys for new wallets)
const ACCOUNT_WASM_HASHES = (env.ACCOUNT_WASM_HASHES ?? "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const relayConfig: RelayConfig | null = sponsor
  ? {
      server,
      passphrase: PASSPHRASE,
      sponsor,
      // Plus Circle's CCTP forwarder (completes a cross-chain deposit; needs no
      // user signature) and the testnet USDC swap.
      allowedContracts: [
        deployment.token,
        deployment.capital,
        deployment.factory,
        ...(deployment.cctp ? [deployment.cctp.forwarder, deployment.cctp.swap ?? ""] : []),
      ].filter(Boolean),
      tillWasmHashes: [deployment.tillWasmHash, ...(deployment.previousTillWasmHashes ?? [])],
      accountWasmHashes: ACCOUNT_WASM_HASHES,
    }
  : null;
const lastGrant = new Map<string, number>();
const relayHits = new Map<string, number[]>();
let busy: Promise<unknown> = Promise.resolve(); // serialize: one source account, one sequence

async function sendTokens(to: string): Promise<string> {
  if (!faucet) throw new Error("Faucet not configured");
  const account = await server.getAccount(faucet.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(
      new Contract(deployment.token).call(
        "transfer",
        new Address(faucet.publicKey()).toScVal(),
        new Address(to).toScVal(),
        nativeToScVal(AMOUNT, { type: "i128" }),
      ),
    )
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(faucet);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error("Transaction rejected");
  const res = await server.pollTransaction(sent.hash);
  if (res.status !== "SUCCESS") throw new Error(`Transaction ${res.status}`);
  return sent.hash;
}

const indexer =
  env.INDEXER === "0"
    ? null
    : new Indexer({
        server,
        dbPath: resolve(env.INDEX_DB ?? `data/index-${deployment.network}.db`),
        startLedger: deployment.startLedger,
        factory: deployment.factory,
        capital: deployment.capital,
        extra: deployment.cctp?.swap ? [deployment.cctp.swap] : [],
      });
if (indexer) void indexer.run();

const app = new Hono();

const isContract = (id: string) => StrKey.isValidContract(id);

app.get("/api/indexer", (c) => {
  if (!indexer) return c.json({ error: "Indexer is off" }, 503);
  return c.json(indexer.status());
});

app.get("/api/tills", (c) => {
  if (!indexer) return c.json({ error: "Indexer is off" }, 503);
  return c.json({ indexedLedger: indexer.indexedLedger(), tills: indexer.tillTotals() });
});

app.get("/api/tills/:id/events", (c) => {
  if (!indexer) return c.json({ error: "Indexer is off" }, 503);
  const id = c.req.param("id");
  if (!isContract(id)) return c.json({ error: "Invalid till" }, 400);
  const after = Number(c.req.query("after") ?? 0) || 0;
  return c.json({ indexedLedger: indexer.indexedLedger(), events: indexer.eventsOf(id, { afterLedger: after }) });
});

app.get("/api/capital/events", (c) => {
  if (!indexer) return c.json({ error: "Indexer is off" }, 503);
  const limit = Math.min(200, Number(c.req.query("limit") ?? 50) || 50);
  const kinds = ["deposit", "withdraw", "advance", "repayment", "repaid_in_full", "written_off"];
  return c.json({ indexedLedger: indexer.indexedLedger(), events: indexer.latestOf(deployment.capital, kinds, limit) });
});

app.get("/api/health", (c) =>
  c.json({ ok: true, faucet: faucet?.publicKey() ?? null, sponsor: sponsor?.publicKey() ?? null, token: deployment.token }),
);

app.post("/api/relay", async (c) => {
  if (!relayConfig) return c.json({ success: false, error: "Fee sponsoring not configured" }, 503);
  // Simple per-IP limit: 20 sponsored transactions per 10 minutes.
  const ip = c.req.header("x-forwarded-for") ?? "local";
  const now = Date.now();
  const hits = (relayHits.get(ip) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  if (hits.length >= 20) return c.json({ success: false, error: "Too many requests, try again later" }, 429);
  relayHits.set(ip, [...hits, now]);
  const body = (await c.req.json().catch(() => ({}))) as { func?: string; auth?: string[] };
  const r = await relay(relayConfig, body);
  return c.json(r.json, r.status as 200);
});

app.post("/api/faucet", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { address?: unknown };
  const address = String(body.address ?? "");
  if (!StrKey.isValidEd25519PublicKey(address) && !StrKey.isValidContract(address)) {
    return c.json({ error: "Invalid address" }, 400);
  }
  const last = lastGrant.get(address) ?? 0;
  if (Date.now() - last < COOLDOWN_MS) {
    return c.json({ error: "Already sent recently. Try again in a few minutes." }, 429);
  }
  lastGrant.set(address, Date.now());
  const job = busy.then(() => sendTokens(address));
  busy = job.catch(() => undefined);
  try {
    const hash = await job;
    return c.json({ hash, amount: AMOUNT.toString() });
  } catch (e) {
    lastGrant.delete(address);
    const msg = (e as Error).message;
    console.error("faucet error:", msg);
    return c.json(
      { error: msg.includes("trustline") ? "Enable USDC on this account first." : "Faucet failed: " + msg.slice(0, 160) },
      500,
    );
  }
});

const port = Number(env.PORT ?? 8787);
serve({ fetch: app.fetch, port });
console.log(
  `tillfront api on http://localhost:${port} (faucet ${faucet?.publicKey() ?? "disabled"}, sponsor ${sponsor?.publicKey() ?? "disabled"})`,
);

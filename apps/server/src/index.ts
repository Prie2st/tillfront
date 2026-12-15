// Tillfront demo API.
//
// POST /api/faucet { address }  -> sends FAUCET_AMOUNT of the deployment's test
//   token from the FAUCET_SECRET account. Testnet only, rate limited per address.
// GET  /api/health              -> { ok, faucet, token }
//
// Env: FAUCET_SECRET (a testnet account holding the token), DEPLOYMENT
// (default ../../deployments/testnet.json), PORT (8787), FAUCET_AMOUNT (250000000 = 25 USDC).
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

const env = process.env;
const deployment = JSON.parse(
  readFileSync(resolve(env.DEPLOYMENT ?? "../../deployments/testnet.json"), "utf8"),
) as { token: string; network: string };
if (deployment.network !== "testnet") throw new Error("The faucet only runs on testnet.");

const RPC_URL = env.RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const AMOUNT = BigInt(env.FAUCET_AMOUNT ?? "250000000");
const COOLDOWN_MS = 10 * 60 * 1000;
const server = new rpc.Server(RPC_URL);
const faucet = env.FAUCET_SECRET ? Keypair.fromSecret(env.FAUCET_SECRET) : null;
const lastGrant = new Map<string, number>();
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

const app = new Hono();

app.get("/api/health", (c) =>
  c.json({ ok: true, faucet: faucet?.publicKey() ?? null, token: deployment.token }),
);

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
console.log(`tillfront api on http://localhost:${port} (faucet ${faucet?.publicKey() ?? "disabled"})`);

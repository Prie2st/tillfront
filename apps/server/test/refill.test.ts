import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Account, Keypair, type rpc, type Transaction } from "@stellar/stellar-sdk";
import { FaucetUnavailable, faucetSource } from "../src/refill.js";
import { enqueue } from "../src/relay.js";

const deployment = JSON.parse(readFileSync(new URL("../../../deployments/testnet.json", import.meta.url), "utf8"));
const faucet = Keypair.random();
const unit = 10_000_000n;
const grant = 25n * unit;

function fixture(balance: number, xlm = 7000) {
  const state = { balance, xlm, seq: 1, attempts: 0, offline: false };
  const server = {
    async getLedgerEntries() {
      return { entries: [
        { val: { type: "account", value: { seqNum: state.seq, balance: BigInt(state.xlm) * unit } } },
        { val: { type: "trustline", value: { balance: BigInt(state.balance) * unit } } },
      ] };
    },
    async prepareTransaction(tx: Transaction) {
      state.attempts++;
      if (state.offline) throw new Error("Pool unavailable");
      return tx;
    },
    async sendTransaction(tx: Transaction) {
      if (Number(tx.sequence) !== state.seq + 1) return { status: "ERROR" };
      state.seq++;
      state.balance += 200;
      state.xlm -= 3000;
      return { status: "PENDING", hash: "refill" };
    },
    async pollTransaction() { return { status: "SUCCESS" }; },
    async getAccount() { return new Account(faucet.publicKey(), "1"); },
  } as unknown as rpc.Server;
  const source = () => faucetSource(server, faucet, deployment, grant);
  return { state, source, server };
}

test("nine queued grants cross the two-grant threshold once", async () => {
  const { source, state } = fixture(200);
  await Promise.all(Array.from({ length: 9 }, (_, i) => enqueue(async () => {
    const account = await source();
    assert.equal(state.attempts, i < 6 ? 0 : 1);
    assert.equal(account.sequenceNumber(), String(state.seq));
    state.seq++;
    state.balance -= 25;
  })));
  assert.equal(state.balance, 175);
});

test("competing instances cannot borrow twice off the same ledger snapshot", async () => {
  const { source, state } = fixture(50);
  await Promise.all([source(), source()]);
  assert.equal(state.balance, 250);
  assert.equal(state.seq, 2);
});

test("an outage allows the last grant and a later request can recover", async () => {
  const { source, state } = fixture(25);
  state.offline = true;
  assert.equal((await source()).sequenceNumber(), "1");
  state.balance = 0;
  await assert.rejects(source, FaucetUnavailable);
  state.offline = false;
  await source();
  assert.equal(state.balance, 200);
});

test("low collateral requests XLM only for the faucet and verifies the resulting balance", async t => {
  const { source, state } = fixture(0, 1000);
  let funded = false;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "https://friendbot.stellar.org?addr=" + faucet.publicKey());
    if (funded) state.xlm = 10000;
    return new Response();
  });
  await assert.rejects(source, FaucetUnavailable);
  assert.equal(state.attempts, 0);
  funded = true;
  await source();
  assert.equal(state.balance, 200);
  assert.equal(state.xlm, 7000);
});

test("other tokens and networks never trigger a Blend transaction", async () => {
  const { server, state } = fixture(0);
  await faucetSource(server, faucet, { ...deployment, token: deployment.capital }, grant);
  await assert.rejects(faucetSource(server, faucet, { ...deployment, network: "mainnet" }, grant), /Testnet only/);
  assert.equal(state.attempts, 0);
});

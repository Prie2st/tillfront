import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { IndexedDBStorage, type StoredSession } from "smart-account-kit";
import { clearPasskeySessions, PasskeyStorage } from "../src/lib/passkeySession";

const address = "test-wallet";
const session = { contractId: address, credentialId: "test-id", connectedAt: Date.now(), expiresAt: Date.now() + 60000 };

// Stand in for the SDK's single session slot in each named IndexedDB database.
function mockSessions(t: TestContext) {
  const records = new Map<string, StoredSession>();
  const prototype = IndexedDBStorage.prototype;
  t.mock.method(prototype, "getSession", async function (this: { dbName: string }) {
    return records.get(this.dbName) ?? null;
  });
  t.mock.method(prototype, "saveSession", async function (this: { dbName: string }, value: StoredSession) {
    records.set(this.dbName, value);
  });
  t.mock.method(prototype, "clearSession", async function (this: { dbName: string }) {
    records.delete(this.dbName);
  });
}

test("return visits restore only the matching role and wallet, and reset clears every role", async (t) => {
  mockSessions(t);
  await new PasskeyStorage("merchant").saveSession(session);
  await new PasskeyStorage("customer").saveSession({ ...session, contractId: "shopper" });
  const merchant = new PasskeyStorage("merchant");
  assert.equal(await merchant.canRestore(address), true);
  assert.equal(await merchant.canRestore("shopper"), false);
  assert.equal(await new PasskeyStorage("lender").canRestore(address), false);
  await clearPasskeySessions();
  assert.equal(await merchant.getSession(), null);
  assert.equal(await new PasskeyStorage("customer").getSession(), null);
});

test("an old session migrates only for its saved address with its original expiry", async (t) => {
  mockSessions(t);
  const legacy = new IndexedDBStorage();
  await legacy.saveSession(session);
  const merchant = new PasskeyStorage("merchant");
  assert.equal(await merchant.canRestore("wrong"), false);
  assert.equal(await merchant.canRestore(address), true);
  assert.deepEqual(await merchant.getSession(), session);
  assert.equal(await legacy.getSession(), null);
  await merchant.clearSession();
  assert.equal(await merchant.canRestore(address), false);
});

test("expired sessions, missing expiry and opt-out cannot reconnect", async (t) => {
  mockSessions(t);
  const merchant = new PasskeyStorage("merchant");
  for (const expiresAt of [Date.now() - 1, undefined, NaN]) {
    await merchant.saveSession({ ...session, expiresAt });
    assert.equal(await merchant.canRestore(address), false);
    assert.equal(await merchant.getSession(), null);
  }
  await merchant.saveSession(session);
  await new PasskeyStorage("merchant", false).saveSession(session);
  assert.equal(await merchant.canRestore(address), false);
});

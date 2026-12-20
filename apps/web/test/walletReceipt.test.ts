// Run from the repo root with node --import tsx --test apps/web/test/walletReceipt.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { Account, Address, hash, Keypair, Networks, Operation, StrKey, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { createWebAuthnSigner, IndexedDBStorage, signerToScVal } from "smart-account-kit";
import { passkeyAddress, SignInStorage, walletReceipt } from "../src/lib/walletReceipt";

const sponsor = Keypair.random().publicKey();
const credential = Buffer.from("test-credential");
const verifier = StrKey.encodeContract(Buffer.alloc(32, 1));
const key = Buffer.alloc(65, 4);
const signer = signerToScVal(createWebAuthnSigner(verifier, key, credential));
const network = Networks.TESTNET;
const address = Address.fromString(sponsor);
const salt = hash(credential);
const preimage = xdr.ContractIdPreimage.contractIdPreimageFromAddress(
  new xdr.ContractIdPreimageFromAddress({ address: address.toScAddress(), salt }),
);
const id = xdr.HashIdPreimage.envelopeTypeContractId(
  new xdr.HashIdPreimageContractId({ networkId: hash(Buffer.from(network)), contractIdPreimage: preimage }),
);
const wallet = StrKey.encodeContract(hash(id.toXdr()));

function fixture(signers = [signer]) {
  const tx = new TransactionBuilder(new Account(sponsor, "1"), { fee: "100", networkPassphrase: network })
    .addOperation(Operation.createCustomContract({
      address,
      salt,
      wasmHash: Buffer.alloc(32, 2),
      constructorArgs: [xdr.ScVal.scvVec(signers), xdr.ScVal.scvMap([])],
    }))
    .setTimeout(30)
    .build();
  return {
    successful: true,
    source_account: sponsor,
    envelope_xdr: tx.toXDR(),
    hash: xdr.encodeBytes(tx.hash(), "hex"),
    ledger_attr: 12,
    created_at: new Date().toISOString(),
  };
}

test("a matching deployment is an untrusted hint with no local approval or session", () => {
  const row = fixture();
  const receipt = walletReceipt(row, sponsor, wallet, network);
  assert.ok(receipt);
  assert.equal(receipt.contractId, wallet);
  assert.equal(receipt.credentialId, credential.toString("base64url"));
  assert.deepEqual(Buffer.from(receipt.publicKey), key);
  assert.equal(receipt.creationTransactionHash, row.hash);
  assert.equal(receipt.creationLedger, 12);
  assert.equal(receipt.birthConstructorArgsHash, undefined);
  assert.equal(receipt.associationVerified, undefined);
  assert.equal(receipt.deploymentStatus, undefined);
});

test("rejects a different wallet, network, sponsor, altered hash or unsuccessful receipt", () => {
  const row = fixture();
  assert.equal(walletReceipt(row, sponsor, verifier, network), null);
  assert.equal(walletReceipt(row, sponsor, wallet, Networks.PUBLIC), null);
  assert.equal(walletReceipt(row, Keypair.random().publicKey(), wallet, network), null);
  assert.equal(walletReceipt({ ...row, hash: "0".repeat(64) }, sponsor, wallet, network), null);
  assert.equal(walletReceipt({ ...row, successful: false }, sponsor, wallet, network), null);
});

test("refuses missing or ambiguous initial signers", () => {
  assert.equal(walletReceipt(fixture([]), sponsor, wallet, network), null);
  assert.equal(walletReceipt(fixture([signer, signer]), sponsor, wallet, network), null);
});

const credentialId = credential.toString("base64url");

test("the selected passkey, deployer and network determine the expected wallet", () => {
  assert.equal(passkeyAddress(credentialId, sponsor, network), wallet);
  assert.notEqual(passkeyAddress("AA-_", sponsor, network), wallet);
  assert.notEqual(passkeyAddress(credentialId, Keypair.random().publicKey(), network), wallet);
  assert.notEqual(passkeyAddress(credentialId, sponsor, Networks.PUBLIC), wallet);
});

test("a receipt is only visible once and cannot be persisted before SDK verification", async (t) => {
  const receipt = walletReceipt(fixture(), sponsor, wallet, network)!;
  t.mock.method(IndexedDBStorage.prototype, "get", async () => null);
  const save = t.mock.method(IndexedDBStorage.prototype, "save", async () => {});
  const discover = t.mock.fn(async () => receipt);
  const storage = new SignInStorage(discover);
  assert.equal(await storage.get(credentialId), receipt);
  await storage.update(credentialId, { deploymentStatus: "pending" });
  assert.equal(await storage.get(credentialId), null);
  assert.equal(discover.mock.callCount(), 1);
  await assert.rejects(storage.save(receipt));
  const verified = { ...receipt, birthConstructorArgsHash: "a".repeat(64), deploymentStatus: "deployed" as const };
  await assert.rejects(storage.save({ ...verified, contractId: verifier }));
  assert.equal(save.mock.callCount(), 0);
  await storage.save(verified);
  assert.equal(save.mock.callCount(), 1);
});

test("local credentials take precedence and unavailable or mismatched receipts fall back to SDK discovery", async (t) => {
  const receipt = walletReceipt(fixture(), sponsor, wallet, network)!;
  let saved = true;
  t.mock.method(IndexedDBStorage.prototype, "get", async () => saved ? receipt : null);
  const discover = t.mock.fn(async () => receipt);
  assert.equal(await new SignInStorage(discover).get(credentialId), receipt);
  assert.equal(discover.mock.callCount(), 0);
  saved = false;
  assert.equal(await new SignInStorage(discover).get("another-id"), null);
  const offline = new SignInStorage(async () => { throw new Error("offline"); });
  assert.equal(await offline.get(credentialId), null);
});

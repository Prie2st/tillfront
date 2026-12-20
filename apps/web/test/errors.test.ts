import assert from "node:assert/strict";
import test from "node:test";
import { explain } from "../src/lib/errors";

test("wallet verification errors hide the address and internal lookup details", () => {
  const message = "Wallet CTEST has unverified birth provenance. The indexer did not return one complete schema-2 birth claim.";
  assert.equal(explain(new Error(message), "passkey"), "We couldn’t find a verified record of this wallet.");
  assert.equal(explain(new Error("A different credential was returned"), "passkey"),
    "This passkey couldn’t verify ownership of the wallet.");
});

test("unknown errors never expose raw service responses", () => {
  for (const text of ["RPC trace at https://example.test/token", "CTEST", "Error(Contract, #999)", "<html>error</html>"]) {
    assert.equal(explain(new Error(text), "passkey"), "We couldn’t confirm your passkey.");
    assert.equal(explain(text, "load"), "The latest information is unavailable.");
  }
});

test("keeps actionable reasons for known errors", () => {
  assert.equal(explain(new Error("Error(Contract, #2)"), "till"), "This order was already paid.");
  assert.equal(explain(new Error("Error(Contract, #7)"), "capital"), "That's above your advance limit.");
  assert.equal(explain(new DOMException("Cancelled", "NotAllowedError"), "passkey"),
    "Your passkey request was cancelled or timed out.");
  assert.equal(explain("Failed to fetch https://example.test"), "We couldn’t reach the network. Check your connection.");
});

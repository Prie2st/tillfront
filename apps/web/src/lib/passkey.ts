// Passkey wallets (smart accounts) via Smart Account Kit.
//
// The wallet is a smart-account contract (C-address) whose signer is a passkey
// (Face ID / fingerprint / Windows Hello / security key). It holds USDC like any
// account, but it can't pay network fees itself, so the kit sends the signed
// call to our relayer (/api/relay), which pays the fee.
//
// Loaded lazily so pages that don't use passkeys don't pay for the bundle.
import type { contract } from "@stellar/stellar-sdk";
import { HORIZON_URL, NETWORK_PASSPHRASE, RPC_URL } from "./config";
import type { Wallet } from "./wallet";

// stellar-accounts v0.8.0 account build and the testnet WebAuthn verifier, as
// published by Smart Account Kit (docs/deployments-stellar-accounts-0.8-2026-10-25.md).
export const ACCOUNT_WASM_HASH =
  import.meta.env.VITE_ACCOUNT_WASM_HASH ?? "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
export const WEBAUTHN_VERIFIER =
  import.meta.env.VITE_WEBAUTHN_VERIFIER ?? "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";

type Kit = import("smart-account-kit").SmartAccountKit;
let kitPromise: Promise<Kit> | null = null;

export class PasskeyLoadError extends Error {}

function kitConfig(storage: import("smart-account-kit").StorageAdapter) {
  return {
    rpcUrl: RPC_URL,
    networkPassphrase: NETWORK_PASSPHRASE,
    accountWasmHash: ACCOUNT_WASM_HASH,
    webauthnVerifierAddress: WEBAUTHN_VERIFIER,
    relayerUrl: `${window.location.origin}/api/relay`,
    storage,
    rpName: "Tillfront",
  };
}

function kit(): Promise<Kit> {
  if (!kitPromise) {
    kitPromise = import("smart-account-kit").then(
      ({ SmartAccountKit, IndexedDBStorage }) => new SmartAccountKit(kitConfig(new IndexedDBStorage())),
      (cause) => {
        // An older tab can still point to a chunk removed by a deployment.
        kitPromise = null;
        throw new PasskeyLoadError("Couldn’t load passkey sign-in.", { cause });
      },
    );
  }
  return kitPromise;
}

function toWallet(k: Kit, contractId: string): Wallet {
  return {
    kind: "passkey",
    address: contractId,
    signTransaction: async () => {
      throw new Error("Passkey wallets sign through the smart account, not a transaction envelope.");
    },
    submit: async (tx: contract.AssembledTransaction<unknown>) => {
      const r = await k.signAndSubmit(tx);
      if (!r.success) throw new Error(r.error?.message ?? "Passkey transaction failed");
      return { hash: r.hash };
    },
  };
}

/** Reconnects a passkey wallet from this browser's stored session, if any. */
export async function restorePasskeyWallet(): Promise<Wallet | null> {
  const k = await kit();
  const r = await k.connectWallet();
  return r ? toWallet(k, r.contractId) : null;
}

/** Creates a new passkey and deploys its wallet (fee paid by the relayer). */
export async function createPasskeyWallet(userName = "Tillfront customer"): Promise<Wallet> {
  const k = await kit();
  const r = await k.createWallet("Tillfront", userName, { autoSubmit: true });
  if (r.submitResult && !r.submitResult.success) {
    throw new Error(r.submitResult.error?.message ?? "Could not create the wallet");
  }
  return toWallet(k, r.contractId);
}

export class WalletLookupIncomplete extends Error {
  readonly address: string;
  constructor(address: string) {
    super("The wallet directory couldn’t confirm this wallet.");
    this.address = address;
  }
}

/** Lets the user pick an existing passkey (e.g. synced from another device). */
export async function connectExistingPasskey(): Promise<Wallet> {
  const k = await kit();
  const { WalletProvenanceError } = await import("smart-account-kit");
  try {
    const r = await k.connectWallet({ fresh: true });
    if (!r) throw new Error("No passkey wallet found");
    return toWallet(k, r.contractId);
  } catch (e) {
    // Only offer receipt lookup for an unavailable directory result. A failed
    // ownership, deployment, or signer check must never trigger recovery.
    if (
      e instanceof WalletProvenanceError &&
      typeof e.context?.contractId === "string" &&
      e.message.endsWith("The indexer did not return one complete schema-2 birth claim.")
    ) {
      throw new WalletLookupIncomplete(e.context.contractId);
    }
    throw e;
  }
}

/** Verify one explicitly selected, Tillfront-sponsored wallet independently of discovery. */
export async function verifySponsoredWallet(contractId: string): Promise<Wallet> {
  const { findWalletReceipt } = await import("./walletReceipt");
  const { SmartAccountKit, IndexedDBStorage, MemoryStorage } = await import("smart-account-kit");
  const receipt = await findWalletReceipt(contractId, NETWORK_PASSPHRASE, HORIZON_URL);
  if (!receipt) throw new Error("No matching recent wallet creation found. Try your original browser.");

  // Isolate the untrusted transaction hint until the SDK has verified the
  // deployer, salt, code, policies, current signer and a fresh WebAuthn proof.
  const pending = new MemoryStorage();
  await pending.save(receipt);
  const verifier = new SmartAccountKit(kitConfig(pending));
  const { credentialId } = receipt;
  const result = await verifier.connectWallet({ contractId, credentialId, fresh: true });
  const verified = result?.credential;
  if (
    !verified?.birthConstructorArgsHash ||
    verified.deploymentStatus !== "deployed" ||
    verified.contractId !== contractId ||
    verified.credentialId !== credentialId
  ) {
    throw new Error("Couldn’t verify this wallet. Try your original browser.");
  }

  const storage = new IndexedDBStorage();
  try {
    const previous = await storage.get(credentialId);
    if (previous && previous.contractId !== contractId) throw new Error("This passkey is linked to another wallet.");
    await storage.save(verified);
  } finally {
    await storage.close();
  }
  const k = await kit();
  const connected = await k.connectWallet({ contractId, credentialId });
  if (!connected) throw new Error("Couldn’t open the verified wallet. Please try again.");
  return toWallet(k, connected.contractId);
}

export async function disconnectPasskey() {
  await (await kit()).disconnect();
}

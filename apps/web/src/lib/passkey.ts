// Passkey wallets (smart accounts) via Smart Account Kit.
//
// The wallet is a smart-account contract (C-address) whose signer is a passkey
// (Face ID / fingerprint / Windows Hello / security key). It holds USDC like any
// account, but it can't pay network fees itself, so the kit sends the signed
// call to our relayer (/api/relay), which pays the fee.
//
// Loaded lazily so pages that don't use passkeys don't pay for the bundle.
import type { contract } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE, RPC_URL } from "./config";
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

function kit(): Promise<Kit> {
  if (!kitPromise) {
    kitPromise = import("smart-account-kit").then(
      ({ SmartAccountKit, IndexedDBStorage }) =>
        new SmartAccountKit({
          rpcUrl: RPC_URL,
          networkPassphrase: NETWORK_PASSPHRASE,
          accountWasmHash: ACCOUNT_WASM_HASH,
          webauthnVerifierAddress: WEBAUTHN_VERIFIER,
          relayerUrl: `${window.location.origin}/api/relay`,
          storage: new IndexedDBStorage(),
          rpName: "Tillfront",
        }),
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

/** Lets the user pick an existing passkey (e.g. synced from another device). */
export async function connectExistingPasskey(): Promise<Wallet> {
  const k = await kit();
  const r = await k.connectWallet({ prompt: true });
  if (!r) throw new Error("No passkey wallet found");
  return toWallet(k, r.contractId);
}

export async function disconnectPasskey() {
  await (await kit()).disconnect();
}

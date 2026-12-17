import { Client as TillClient } from "@tillfront/till";
import { Client as CapitalClient } from "@tillfront/capital";
import { Client as FactoryClient } from "@tillfront/factory";
import { Client as SwapClient } from "@tillfront/usdc-swap";
import type { contract } from "@stellar/stellar-sdk";
import { DEPLOYMENT, NETWORK_PASSPHRASE, RPC_URL } from "./config";
import type { Wallet } from "./wallet";

// A smart-account (passkey) wallet can't be a transaction source; its calls are
// built with any funded account as source and resubmitted by the relayer.
const base = (w?: Wallet) => ({
  networkPassphrase: NETWORK_PASSPHRASE,
  rpcUrl: RPC_URL,
  ...(w && w.kind !== "passkey" ? { publicKey: w.address, signTransaction: w.signTransaction } : {}),
  ...(w && w.kind === "passkey" ? { publicKey: DEPLOYMENT.admin } : {}),
});

export const till = (id: string, w?: Wallet) => new TillClient({ contractId: id, ...base(w) });
export const capital = (w?: Wallet) => new CapitalClient({ contractId: DEPLOYMENT.capital, ...base(w) });
export const factory = (w?: Wallet) => new FactoryClient({ contractId: DEPLOYMENT.factory, ...base(w) });
/** Testnet USDC swap (CCTP USDC -> till token); null if not deployed or not needed. */
export const usdcSwap = (w?: Wallet) =>
  DEPLOYMENT.cctp?.swap ? new SwapClient({ contractId: DEPLOYMENT.cctp.swap, ...base(w) }) : null;

/**
 * Signs and submits a contract call. Returns the tx hash and, for browser/demo
 * wallets, the value returned by the contract (passkey submissions go through
 * the relayer, which only reports the hash).
 */
export async function send<T>(
  p: Promise<contract.AssembledTransaction<T>>,
  wallet?: Wallet,
): Promise<{ result?: T; hash?: string }> {
  const tx = await p;
  if (wallet?.submit) {
    const { hash } = await wallet.submit(tx as contract.AssembledTransaction<unknown>);
    return { hash };
  }
  try {
    const sent = await tx.signAndSend();
    return { result: sent.result, hash: sent.sendTransactionResponse?.hash };
  } catch (e) {
    // A till buckets sales by period. If a period ends between simulation and
    // execution, the call touches a key that wasn't simulated: simulate again once.
    if (!/outside of the footprint/.test(String(e))) throw e;
    await tx.simulate();
    const sent = await tx.signAndSend();
    return { result: sent.result, hash: sent.sendTransactionResponse?.hash };
  }
}

// Contract error codes (see TillError / CapitalError in the contracts).
const TILL_ERRORS: Record<number, string> = {
  1: "Enter an amount above zero.",
  2: "This order was already paid.",
  3: "Not enough funds in the till.",
  7: "There's no payment with that order number.",
  8: "That's more than what's left to refund on this order.",
};
const CAPITAL_ERRORS: Record<number, string> = {
  1: "Enter an amount above zero.",
  3: "This till isn't registered with the vault.",
  5: "You already have an open advance.",
  6: "There's no open advance.",
  7: "That's above your advance limit.",
  8: "The vault doesn't have that much cash available right now.",
  9: "You don't have that many shares.",
  10: "This till is blocked from new advances.",
  11: "That's more than what's owed.",
};

const SWAP_ERRORS: Record<number, string> = {
  1: "Enter an amount above zero.",
  2: "The testnet USDC swap is out of funds right now. Try a smaller amount.",
};

/** Turns contract/SDK errors into a readable line. */
export function explain(e: unknown, source: "till" | "capital" | "swap" | "other" = "other"): string {
  const msg = e instanceof Error ? e.message : String(e);
  const code = msg.match(/Error\(Contract, #(\d+)\)/)?.[1];
  if (code) {
    const table =
      source === "till" ? TILL_ERRORS : source === "capital" ? CAPITAL_ERRORS : source === "swap" ? SWAP_ERRORS : {};
    if (table[Number(code)]) return table[Number(code)];
  }
  if (msg.includes("trustline")) return "This account can't hold USDC yet (no trustline).";
  if (msg.includes("balance is not sufficient") || msg.includes("insufficient")) return "Not enough balance.";
  return msg.length > 220 ? msg.slice(0, 220) + "…" : msg;
}

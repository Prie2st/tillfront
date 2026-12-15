import { Client as TillClient } from "@tillfront/till";
import { Client as CapitalClient } from "@tillfront/capital";
import { Client as FactoryClient } from "@tillfront/factory";
import { DEPLOYMENT, NETWORK_PASSPHRASE, RPC_URL } from "./config";
import type { Wallet } from "./wallet";

const base = (w?: Wallet) => ({
  networkPassphrase: NETWORK_PASSPHRASE,
  rpcUrl: RPC_URL,
  ...(w ? { publicKey: w.address, signTransaction: w.signTransaction } : {}),
});

export const till = (id: string, w?: Wallet) => new TillClient({ contractId: id, ...base(w) });
export const capital = (w?: Wallet) => new CapitalClient({ contractId: DEPLOYMENT.capital, ...base(w) });
export const factory = (w?: Wallet) => new FactoryClient({ contractId: DEPLOYMENT.factory, ...base(w) });

/** Result of a write: the value returned by the contract and the tx hash. */
export async function send<T>(
  p: Promise<{ signAndSend: () => Promise<{ result: T; sendTransactionResponse?: { hash: string } }> }>,
): Promise<{ result: T; hash?: string }> {
  const tx = await p;
  const sent = await tx.signAndSend();
  return { result: sent.result, hash: sent.sendTransactionResponse?.hash };
}

// Contract error codes (see TillError / CapitalError in the contracts).
const TILL_ERRORS: Record<number, string> = {
  1: "Enter an amount above zero.",
  2: "This order was already paid.",
  3: "Not enough funds in the till.",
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

/** Turns contract/SDK errors into a readable line. */
export function explain(e: unknown, source: "till" | "capital" | "other" = "other"): string {
  const msg = e instanceof Error ? e.message : String(e);
  const code = msg.match(/Error\(Contract, #(\d+)\)/)?.[1];
  if (code) {
    const table = source === "till" ? TILL_ERRORS : source === "capital" ? CAPITAL_ERRORS : {};
    if (table[Number(code)]) return table[Number(code)];
  }
  if (msg.includes("trustline")) return "This account can't hold USDC yet (no trustline).";
  if (msg.includes("balance is not sufficient") || msg.includes("insufficient")) return "Not enough balance.";
  return msg.length > 220 ? msg.slice(0, 220) + "…" : msg;
}

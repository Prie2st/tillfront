import { useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { StrKey } from "@stellar/stellar-sdk";
import { WalletGate } from "../components/WalletGate";
import { TxLink, useAction, usePoll } from "../components/ui";
import { explain, send, till } from "../lib/contracts";
import { tokenBalance } from "../lib/chain";
import { toUnits, usd } from "../lib/money";
import type { Wallet } from "../lib/wallet";

export function Pay() {
  const { till: tillId = "", order = "" } = useParams();
  const [q] = useSearchParams();
  const amountText = q.get("amount") ?? "";

  let amount: bigint | null = null;
  try {
    amount = toUnits(amountText);
  } catch {
    amount = null;
  }
  if (!StrKey.isValidContract(tillId) || !/^\d+$/.test(order) || !amount || amount <= 0n) {
    return (
      <div className="card">
        <h1>Payment link not valid</h1>
        <p className="muted">Ask the merchant to show the QR code again.</p>
      </div>
    );
  }

  return (
    <div className="till">
      <div className="card" style={{ textAlign: "center" }}>
        <p className="muted small">Pay merchant till {tillId.slice(0, 4)}…{tillId.slice(-4)}</p>
        <div className="display">{usd(amount)}</div>
        <p className="muted small">USDC on Stellar testnet · order {order}</p>
      </div>
      <WalletGate role="customer">
        {(w) => <PayWith wallet={w} tillId={tillId} order={BigInt(order)} amount={amount} />}
      </WalletGate>
    </div>
  );
}

function PayWith({ wallet, tillId, order, amount }: { wallet: Wallet; tillId: string; order: bigint; amount: bigint }) {
  const { data, refresh } = usePoll(
    async () => {
      const [bal, existing] = await Promise.all([
        tokenBalance(wallet.address),
        till(tillId).order({ order_id: order }).then((x) => x.result ?? null),
      ]);
      return { bal, existing };
    },
    5000,
    [wallet.address, tillId, order],
  );
  const pay = useAction();
  const topUp = useAction();
  const [paidHash, setPaidHash] = useState<string>();

  if (!data) return <p className="muted">Loading…</p>;

  if (data.existing) {
    const mine = data.existing.payer === wallet.address;
    return (
      <div className="card" style={{ textAlign: "center" }}>
        <p className="paid">{mine ? "Paid ✓" : "This order is already paid"}</p>
        {mine && <p className="muted">Thank you! You can close this page.</p>}
        <TxLink hash={paidHash} />
      </div>
    );
  }

  const short = data.bal < amount;
  return (
    <div className="card">
      <p className="muted">Your balance: {usd(data.bal)}</p>
      {short && wallet.kind !== "extension" && (
        <>
          <p>This {wallet.kind === "passkey" ? "passkey" : "demo"} wallet needs test USDC first.</p>
          <button
            disabled={topUp.busy}
            onClick={() =>
              topUp.run(async () => {
                const r = await fetch("/api/faucet", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ address: wallet.address }),
                });
                const j = await r.json();
                if (!r.ok) throw new Error(j.error ?? "Faucet failed");
                await refresh();
                return j.hash;
              }, explain)
            }
          >
            {topUp.busy ? "Getting test USDC…" : "Get 25 test USDC"}
          </button>
          {topUp.error && <p className="error">{topUp.error}</p>}
        </>
      )}
      {short && wallet.kind === "extension" && <p className="error">Not enough USDC in this wallet.</p>}
      <button
        className="primary big"
        style={{ marginTop: 12 }}
        disabled={pay.busy || short}
        onClick={() =>
          pay.run(async () => {
            const r = await send(till(tillId, wallet).pay({ payer: wallet.address, order_id: order, amount }), wallet);
            setPaidHash(r.hash);
            await refresh();
            return r.hash;
          }, (e) => explain(e, "till"))
        }
      >
        {pay.busy ? "Paying…" : `Pay ${usd(amount)}`}
      </button>
      <p className="muted small">
        No card fees{wallet.kind === "passkey" ? ", no network fee (sponsored)" : ""}. The merchant is paid instantly.
      </p>
      {pay.error && <p className="error">{pay.error}</p>}
    </div>
  );
}

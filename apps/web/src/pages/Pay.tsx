import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { StrKey } from "@stellar/stellar-sdk";
import { WalletGate } from "../components/WalletGate";
import { TxLink, useAction, usePoll } from "../components/ui";
import { CrossChainDeposit } from "../components/CrossChain";
import { explain, send, till, usdcSwap } from "../lib/contracts";
import { DEPLOYMENT } from "../lib/config";
import { tokenBalance } from "../lib/chain";
import { toUnits, usd } from "../lib/money";
import type { Wallet } from "../lib/wallet";
import { Local } from "../components/Local";
import { isCurrency, type Currency } from "../lib/fx";
import { readOrder, tillInfo } from "../lib/tillinfo";

export function Pay() {
  const { till: tillId = "", order = "" } = useParams();
  const [q] = useSearchParams();
  const amountText = q.get("amount") ?? "";
  const cur = isCurrency(q.get("cur")) ? (q.get("cur") as Currency) : null;
  const valid = StrKey.isValidContract(tillId);
  const { data: info } = usePoll(async () => (valid ? tillInfo(tillId) : null), 60000, [tillId]);

  let amount: bigint | null = null;
  try {
    amount = toUnits(amountText);
  } catch {
    amount = null;
  }
  if (!valid || !/^\d+$/.test(order) || !amount || amount <= 0n) {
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
        <p className="muted small">
          Pay {info?.name ? <b>{info.name}</b> : <>merchant till {tillId.slice(0, 4)}…{tillId.slice(-4)}</>}
        </p>
        <div className="display">{usd(amount)}</div>
        <p className="muted small">
          <Local units={amount} cur={cur} prefix="≈ " />
          {cur && " · "}USDC on Stellar testnet · order {order}
        </p>
      </div>
      <WalletGate role="customer">
        {(w) => (
          <PayWith wallet={w} tillId={tillId} order={BigInt(order)} amount={amount} cur={cur} tips={(info?.version ?? 1) >= 2} />
        )}
      </WalletGate>
    </div>
  );
}

const TIP_CHOICES = [0, 10, 15, 20];

function PayWith({
  wallet,
  tillId,
  order,
  amount,
  cur,
  tips,
}: {
  wallet: Wallet;
  tillId: string;
  order: bigint;
  amount: bigint;
  cur: Currency | null;
  tips: boolean;
}) {
  const cctpUsdc = DEPLOYMENT.cctp?.usdc;
  const { data, refresh } = usePoll(
    async () => {
      const [bal, xbal, existing] = await Promise.all([
        tokenBalance(wallet.address),
        cctpUsdc && cctpUsdc !== DEPLOYMENT.token ? tokenBalance(wallet.address, cctpUsdc) : Promise.resolve(0n),
        readOrder(tillId, order),
      ]);
      return { bal, xbal, existing };
    },
    5000,
    [wallet.address, tillId, order],
  );
  const pay = useAction();
  const topUp = useAction();
  const [paidHash, setPaidHash] = useState<string>();
  const [showXChain, setShowXChain] = useState(false);
  const [tipPct, setTipPct] = useState(0);
  const [customTip, setCustomTip] = useState("");

  if (!data) return <p className="muted">Loading…</p>;

  const receipt = `/receipt/${tillId}/${order}${cur ? `?cur=${cur}` : ""}`;
  if (data.existing) {
    const mine = data.existing.payer === wallet.address;
    return (
      <div className="card" style={{ textAlign: "center" }}>
        <p className="paid">{mine ? "Paid ✓" : "This order is already paid"}</p>
        {mine && <p className="muted">Thank you! You can close this page.</p>}
        <p>
          <Link to={receipt}>View receipt</Link>
        </p>
        <TxLink hash={paidHash} />
      </div>
    );
  }

  let tip = 0n;
  if (tips) {
    if (tipPct > 0) tip = (amount * BigInt(tipPct)) / 100n;
    else if (customTip) {
      try {
        tip = toUnits(customTip);
      } catch {
        tip = 0n;
      }
    }
  }
  const total = amount + tip;

  // Pay from the till's USDC if there's enough; otherwise from USDC that came
  // in over CCTP (swapped 1:1 in the same transaction on testnet).
  const swap = usdcSwap(wallet);
  const fromBridged = data.bal < total && data.xbal >= total;
  const short = data.bal < total && !fromBridged;

  async function doPay() {
    const base = { payer: wallet.address, order_id: order, amount };
    const r = fromBridged
      ? tip > 0n
        ? await send(swap!.pay_tip({ ...base, till: tillId, tip }), wallet)
        : await send(swap!.pay({ ...base, till: tillId }), wallet)
      : tip > 0n
        ? await send(till(tillId, wallet).pay_tip({ ...base, tip }), wallet)
        : await send(till(tillId, wallet).pay(base), wallet);
    setPaidHash(r.hash);
    await refresh();
    return r.hash;
  }

  return (
    <div className="card">
      {tips && (
        <div className="tips">
          <span className="muted small">Add a tip</span>
          <div className="row">
            {TIP_CHOICES.map((p) => (
              <button
                key={p}
                className={tipPct === p && !customTip ? "chip on" : "chip"}
                onClick={() => {
                  setTipPct(p);
                  setCustomTip("");
                }}
              >
                {p === 0 ? "No tip" : `${p}%`}
              </button>
            ))}
            <input
              className="chip-input"
              inputMode="decimal"
              placeholder="Other $"
              value={customTip}
              onChange={(e) => {
                setCustomTip(e.target.value);
                setTipPct(0);
              }}
            />
          </div>
        </div>
      )}
      <p className="muted">
        Your balance: {usd(data.bal)}
        {data.xbal > 0n && <> · {usd(data.xbal)} arrived from another chain</>}
      </p>
      {short && (
        <div className="options">
          {DEPLOYMENT.cctp && (
            <div>
              <button className={showXChain ? "" : "primary"} onClick={() => setShowXChain((v) => !v)}>
                Pay with USDC from another chain
              </button>
              <p className="muted small">Base, Ethereum or Arbitrum (testnets) through Circle CCTP. Lands here in about a minute.</p>
              {showXChain && (
                <CrossChainDeposit wallet={wallet} need={total - data.xbal} cta="Send" onArrived={() => void refresh()} />
              )}
            </div>
          )}
          {wallet.kind !== "extension" ? (
            <div>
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
            </div>
          ) : (
            <p className="error">Not enough USDC in this wallet.</p>
          )}
        </div>
      )}
      <button
        className="primary big"
        style={{ marginTop: 12 }}
        disabled={pay.busy || short}
        onClick={() => pay.run(doPay, (e) => explain(e, fromBridged ? "swap" : "till"))}
      >
        {pay.busy ? "Paying…" : `Pay ${usd(total)}`}
      </button>
      <p className="muted small">
        {tip > 0n && (
          <>
            {usd(amount)} + {usd(tip)} tip
            <Local units={total} cur={cur} prefix=" (≈ " suffix=")" />.{" "}
          </>
        )}
        No card fees{wallet.kind === "passkey" ? ", no network fee (sponsored)" : ""}. The merchant is paid instantly.
        {fromBridged && " Paid with the USDC that arrived from another chain."}
      </p>
      {pay.error && <p className="error">{pay.error}</p>}
    </div>
  );
}

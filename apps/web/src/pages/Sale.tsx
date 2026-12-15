import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { WalletGate } from "../components/WalletGate";
import { usePoll } from "../components/ui";
import { factory, till } from "../lib/contracts";
import { toUnits, usd } from "../lib/money";
import type { Wallet } from "../lib/wallet";

export function Sale() {
  return (
    <>
      <h1>New sale</h1>
      <WalletGate role="merchant">{(w) => <SaleFlow wallet={w} />}</WalletGate>
    </>
  );
}

function SaleFlow({ wallet }: { wallet: Wallet }) {
  const { data: tillId } = usePoll(
    async () => (await (await factory().till_of({ merchant: wallet.address })).result) ?? null,
    60000,
    [wallet.address],
  );
  if (tillId === null)
    return (
      <p>
        You don't have a till yet. <Link to="/merchant">Open one first.</Link>
      </p>
    );
  if (!tillId) return <p className="muted">Loading…</p>;
  return <Till tillId={tillId} />;
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"];

function Till({ tillId }: { tillId: string }) {
  const [text, setText] = useState("");
  const [charge, setCharge] = useState<{ order: bigint; amount: string } | null>(null);

  function press(k: string) {
    if (k === "⌫") return setText((t) => t.slice(0, -1));
    if (k === "." && text.includes(".")) return;
    if (text.includes(".") && text.split(".")[1].length >= 2) return;
    setText((t) => (t === "0" && k !== "." ? k : t + k));
  }

  let valid = false;
  try {
    valid = toUnits(text || "0") > 0n;
  } catch {
    valid = false;
  }

  if (charge) {
    return <Charge tillId={tillId} order={charge.order} amount={charge.amount} onDone={() => { setCharge(null); setText(""); }} />;
  }

  return (
    <div className="card till">
      <div className="display">${text || "0"}</div>
      <div className="keypad">
        {KEYS.map((k) => (
          <button key={k} onClick={() => press(k)}>
            {k}
          </button>
        ))}
      </div>
      <button
        className="primary big"
        style={{ marginTop: 14 }}
        disabled={!valid}
        onClick={() => setCharge({ order: BigInt(Date.now()), amount: text })}
      >
        Charge ${text || "0"}
      </button>
    </div>
  );
}

function Charge({ tillId, order, amount, onDone }: { tillId: string; order: bigint; amount: string; onDone: () => void }) {
  const url = useMemo(
    () => `${window.location.origin}/pay/${tillId}/${order}?amount=${encodeURIComponent(amount)}`,
    [tillId, order, amount],
  );
  const { data: paid } = usePoll(async () => (await till(tillId).order({ order_id: order })).result ?? null, 3000, [
    tillId,
    order,
  ]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (copied) {
      const t = setTimeout(() => setCopied(false), 1500);
      return () => clearTimeout(t);
    }
  }, [copied]);

  if (paid) {
    const expected = toUnits(amount);
    const amt = BigInt(paid.amount);
    return (
      <div className="card till">
        <p className="paid">Paid ✓ {usd(amt)}</p>
        {amt !== expected && <p className="error">Paid amount differs from the {usd(expected)} charged.</p>}
        {BigInt(paid.repaid) > 0n && (
          <p className="muted" style={{ textAlign: "center" }}>
            {usd(paid.repaid)} of this sale went to repaying your advance.
          </p>
        )}
        <button className="primary big" onClick={onDone}>
          Next sale
        </button>
      </div>
    );
  }

  return (
    <div className="card till">
      <div className="display">${amount}</div>
      <div className="qr">
        <QRCodeSVG value={url} size={240} marginSize={2} />
      </div>
      <p className="muted" style={{ textAlign: "center" }}>
        Scan to pay · waiting for payment…
      </p>
      <div className="row" style={{ justifyContent: "center" }}>
        <button
          onClick={() => {
            void navigator.clipboard?.writeText(url);
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy payment link"}
        </button>
        <a href={url} target="_blank" rel="noreferrer">
          <button>Open payment page</button>
        </a>
        <button onClick={onDone}>Cancel</button>
      </div>
      <p className="muted small" style={{ textAlign: "center" }}>
        Order {order.toString()}. Tap-to-pay: write this link to an NFC sticker at the counter; phones open it without an app.
      </p>
    </div>
  );
}

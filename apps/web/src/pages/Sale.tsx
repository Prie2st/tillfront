import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { WalletGate } from "../components/WalletGate";
import { usePoll } from "../components/ui";
import { factory } from "../lib/contracts";
import { Local } from "../components/Local";
import { savedCurrency, type Currency } from "../lib/fx";
import { readOrder } from "../lib/tillinfo";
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
  return <Register tillId={tillId} />;
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"];

/** Keypad + payment QR. Needs no wallet: used by the merchant and by paired staff phones. */
export function Register({ tillId }: { tillId: string }) {
  const cur = savedCurrency(tillId);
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
    return (
      <Charge
        tillId={tillId}
        order={charge.order}
        amount={charge.amount}
        cur={cur}
        onDone={() => {
          setCharge(null);
          setText("");
        }}
      />
    );
  }

  return (
    <div className="card till">
      <div className="display">${text || "0"}</div>
      <p className="muted small" style={{ textAlign: "center", minHeight: "1.2em" }}>
        {valid && <Local units={toUnits(text)} cur={cur} />}
      </p>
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

function Charge({
  tillId,
  order,
  amount,
  cur,
  onDone,
}: {
  tillId: string;
  order: bigint;
  amount: string;
  cur: Currency | null;
  onDone: () => void;
}) {
  const url = useMemo(
    () =>
      `${window.location.origin}/pay/${tillId}/${order}?amount=${encodeURIComponent(amount)}${cur ? `&cur=${cur}` : ""}`,
    [tillId, order, amount, cur],
  );
  const { data: paid } = usePoll(async () => readOrder(tillId, order), 3000, [tillId, order]);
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
        {paid.tip > 0n && (
          <p style={{ textAlign: "center" }}>
            + <b>{usd(paid.tip)}</b> tip 🎉
          </p>
        )}
        {amt !== expected && <p className="error">Paid amount differs from the {usd(expected)} charged.</p>}
        {BigInt(paid.repaid) > 0n && (
          <p className="muted" style={{ textAlign: "center" }}>
            {usd(paid.repaid)} of this sale went to repaying your advance.
          </p>
        )}
        <div className="row" style={{ justifyContent: "center" }}>
          <a href={`/receipt/${tillId}/${order}${cur ? `?cur=${cur}` : ""}`} target="_blank" rel="noreferrer">
            <button>Receipt</button>
          </a>
          <button className="primary big" onClick={onDone}>
            Next sale
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card till">
      <div className="display">${amount}</div>
      <p className="muted small" style={{ textAlign: "center" }}>
        <Local units={toUnits(amount)} cur={cur} />
      </p>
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

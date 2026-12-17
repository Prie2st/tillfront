import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { TxLink, useAction, usePoll } from "./ui";
import { Local } from "./Local";
import { explain, send, till } from "../lib/contracts";
import { EXPLORER_TX } from "../lib/config";
import { CURRENCIES, isCurrency, saveCurrency, savedCurrency, type Currency } from "../lib/fx";
import { shortAddr, toUnits, usd } from "../lib/money";
import { download, historyCsv, tillHistoryWithSource, tillInfo, type Dated, type TillEvent } from "../lib/tillinfo";
import type { Wallet } from "../lib/wallet";

/** Shop name, display currency and staff phones. */
export function ShopCard({ wallet, tillId }: { wallet: Wallet; tillId: string }) {
  const { data: info, refresh } = usePoll(() => tillInfo(tillId, true), 60000, [tillId]);
  const [name, setName] = useState("");
  const [cur, setCur] = useState<Currency | null>(savedCurrency(tillId));
  const [pairing, setPairing] = useState(false);
  const save = useAction();
  if (!info) return null;

  const pairUrl = `${window.location.origin}/terminal/${tillId}${cur ? `?cur=${cur}` : ""}`;

  return (
    <div className="card">
      <h2>Your shop</h2>
      {info.version >= 2 ? (
        <div className="row">
          <div className="field">
            <label htmlFor="shop">Shop name (shown to customers and on receipts)</label>
            <input id="shop" maxLength={64} placeholder={info.name ?? "e.g. Mia's Bakery"} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <button
            disabled={save.busy || !name.trim()}
            onClick={() =>
              save.run(async () => {
                const r = await send(till(tillId, wallet).set_name({ name: name.trim() }), wallet);
                setName("");
                await refresh();
                return r.hash;
              }, (e) => explain(e, "till"))
            }
          >
            {save.busy ? "Saving…" : "Save"}
          </button>
        </div>
      ) : (
        <p className="muted small">
          This till was opened before shop names, tips and refunds existed. Tills opened now have them.
        </p>
      )}
      {save.error && <p className="error">{save.error}</p>}
      <TxLink hash={save.hash} />

      <div className="row" style={{ marginTop: 12 }}>
        <div className="field">
          <label htmlFor="cur">Show prices in your currency too</label>
          <select
            id="cur"
            value={cur ?? ""}
            onChange={(e) => {
              const c = isCurrency(e.target.value) ? e.target.value : null;
              saveCurrency(tillId, c);
              setCur(c);
            }}
          >
            <option value="">USD only</option>
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} · {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="muted small">
        Live rates from the <a href="https://reflector.network" target="_blank" rel="noreferrer">Reflector</a> oracle on
        Stellar. Customers always pay in USDC; the local amount is for reference. {cur && <Local units={100_000_000n} cur={cur} prefix="$10 ≈ " />}
      </p>

      <div style={{ marginTop: 12 }}>
        <button onClick={() => setPairing((v) => !v)}>{pairing ? "Done" : "Add a staff phone"}</button>
        {pairing && (
          <div className="pair">
            <QRCodeSVG value={pairUrl} size={180} marginSize={2} />
            <div>
              <p>
                Scan this with a staff member's phone. It becomes a register for your shop: it can ring up sales and show
                the payment QR, but it holds no keys, so it can't withdraw, refund or take an advance. Payments always land in
                your till.
              </p>
              <button className="link" onClick={() => void navigator.clipboard?.writeText(pairUrl)}>
                Copy pairing link
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Recent activity from on-chain events, with refunds, receipts and CSV export. */
export function ActivityCard({
  wallet,
  tillId,
  onChange,
}: {
  wallet: Wallet;
  tillId: string;
  onChange: () => void;
}) {
  const { data, error, refresh } = usePoll(
    async () => {
      const [info, h] = await Promise.all([tillInfo(tillId), tillHistoryWithSource(tillId)]);
      return { info, events: h.events, source: h.source };
    },
    15000,
    [tillId],
  );
  const cur = savedCurrency(tillId);
  const [show, setShow] = useState(8);
  if (error) return <div className="card error">Couldn't load activity: {error}</div>;
  if (!data) return null;

  const refundedBy = new Map<string, bigint>();
  for (const e of data.events)
    if (e.kind === "refunded") refundedBy.set(e.order.toString(), (refundedBy.get(e.order.toString()) ?? 0n) + e.amount);
  const shown = [...data.events].reverse().filter((e) => e.kind !== "invested" && e.kind !== "divested");
  const tips = data.events.reduce((a, e) => a + (e.kind === "paid" ? e.tip : 0n), 0n);

  return (
    <div className="card">
      <div className="spread">
        <h2>Activity</h2>
        <button
          disabled={data.events.length === 0}
          onClick={() => download(`tillfront-${tillId.slice(0, 6)}-${new Date().toISOString().slice(0, 10)}.csv`, historyCsv(tillId, data.events))}
        >
          Download CSV for your books
        </button>
      </div>
      {tips > 0n && <p className="muted small">Tips received: {usd(tips)}</p>}
      {shown.length === 0 ? (
        <p className="muted">No activity yet. Sales show up here as soon as they're paid.</p>
      ) : (
        <ul className="activity">
          {shown.slice(0, show).map((e) => (
            <Row
              key={e.tx + e.kind + ("order" in e ? e.order : "")}
              e={e}
              cur={cur}
              tillId={tillId}
              wallet={wallet}
              canRefund={data.info.version >= 2}
              refunded={"order" in e ? (refundedBy.get(e.order.toString()) ?? 0n) : 0n}
              onChange={() => {
                void refresh();
                onChange();
              }}
            />
          ))}
        </ul>
      )}
      {shown.length > show && (
        <button className="link" onClick={() => setShow((n) => n + 20)}>
          Show more
        </button>
      )}
      <p className="muted small">
        {data.source === "indexer"
          ? "Full history from the till's on-chain events, kept by the Tillfront indexer."
          : "From the till's on-chain events. The indexer isn't reachable, so this covers about the last 7 days (what the public RPC keeps)."}
      </p>
    </div>
  );
}

function Row({
  e,
  cur,
  tillId,
  wallet,
  canRefund,
  refunded,
  onChange,
}: {
  e: Dated<TillEvent>;
  cur: Currency | null;
  tillId: string;
  wallet: Wallet;
  canRefund: boolean;
  refunded: bigint;
  onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [amt, setAmt] = useState("");
  const r = useAction();
  const time = e.time.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
  const tx = (
    <a className="small" href={EXPLORER_TX + e.tx} target="_blank" rel="noreferrer">
      tx ↗
    </a>
  );

  if (e.kind === "paid") {
    const total = e.amount + e.tip;
    const left = total - refunded;
    return (
      <li>
        <div className="spread">
          <span>
            <b>{usd(total)}</b> sale{e.tip > 0n && <span className="muted"> (incl. {usd(e.tip)} tip)</span>}
            {refunded > 0n && <span className="muted"> · {usd(refunded)} refunded</span>}
            {e.repaid > 0n && <span className="muted"> · {usd(e.repaid)} to advance</span>}
            <br />
            <span className="muted small">
              {time} · from {shortAddr(e.payer)} · <Local units={total} cur={cur} prefix="≈ " />
            </span>
          </span>
          <span className="row small">
            <a href={`/receipt/${tillId}/${e.order}${cur ? `?cur=${cur}` : ""}`} target="_blank" rel="noreferrer">
              receipt
            </a>
            {tx}
            {canRefund && left > 0n && (
              <button className="link" onClick={() => setOpen((v) => !v)}>
                refund
              </button>
            )}
          </span>
        </div>
        {open && (
          <div className="row" style={{ marginTop: 6 }}>
            <input
              inputMode="decimal"
              placeholder={`up to ${usd(left).slice(1)}`}
              value={amt}
              onChange={(x) => setAmt(x.target.value)}
              style={{ maxWidth: 140 }}
            />
            <button
              disabled={r.busy}
              onClick={() =>
                r.run(async () => {
                  const a = amt ? toUnits(amt) : left;
                  if (!confirm(`Refund ${usd(a)} to ${shortAddr(e.payer)}? This sends the money back and can't be undone.`)) return;
                  const res = await send(till(tillId, wallet).refund({ order_id: e.order, amount: a }), wallet);
                  setOpen(false);
                  setAmt("");
                  onChange();
                  return res.hash;
                }, (x) => explain(x, "till"))
              }
            >
              {r.busy ? "Refunding…" : amt ? `Refund $${amt}` : `Refund all ${usd(left)}`}
            </button>
          </div>
        )}
        {r.error && <p className="error small">{r.error}</p>}
      </li>
    );
  }
  const label =
    e.kind === "received"
      ? `Received ${usd(e.amount)} by direct transfer${e.repaid > 0n ? ` (${usd(e.repaid)} to advance)` : ""}`
      : e.kind === "refunded"
        ? `Refunded ${usd(e.amount)} to ${shortAddr(e.to)} (order ${e.order})`
        : e.kind === "withdrawn"
          ? `Withdrew ${usd(e.amount)} to ${shortAddr(e.to)}`
          : "";
  return (
    <li>
      <div className="spread">
        <span>
          {label}
          <br />
          <span className="muted small">{time}</span>
        </span>
        <span className="small">{tx}</span>
      </div>
    </li>
  );
}

import { useParams, useSearchParams } from "react-router-dom";
import { StrKey } from "@stellar/stellar-sdk";
import { usePoll } from "../components/ui";
import { Local } from "../components/Local";
import { EXPLORER_CONTRACT, EXPLORER_TX } from "../lib/config";
import { isCurrency, type Currency } from "../lib/fx";
import { shortAddr, usd } from "../lib/money";
import { readOrder, tillHistory, tillInfo } from "../lib/tillinfo";

/** A customer receipt, built entirely from on-chain data. */
export function Receipt() {
  const { till: tillId = "", order = "" } = useParams();
  const [q] = useSearchParams();
  const cur = isCurrency(q.get("cur")) ? (q.get("cur") as Currency) : null;
  const ok = StrKey.isValidContract(tillId) && /^\d+$/.test(order);

  const { data, error } = usePoll(
    async () => {
      if (!ok) return null;
      const id = BigInt(order);
      const [info, o] = await Promise.all([tillInfo(tillId), readOrder(tillId, id)]);
      // The payment transaction, if it's still in the RPC's ~7-day event window.
      const events = o ? await tillHistory(tillId).catch(() => []) : [];
      const paid = events.find((e) => e.kind === "paid" && e.order === id);
      const refunds = events.filter((e) => e.kind === "refunded" && e.order === id);
      return { info, o, tx: paid?.tx, refunds };
    },
    15000,
    [tillId, order],
  );

  if (!ok) return <div className="card">This receipt link isn't valid.</div>;
  if (error) return <div className="card error">{error}</div>;
  if (!data) return <p className="muted">Loading receipt…</p>;
  if (!data.o) return <div className="card">No payment found for order {order} at this till.</div>;
  const { o, info } = data;
  const total = o.amount + o.tip;

  return (
    <div className="till">
      <div className="card receipt">
        <p className="muted small" style={{ textAlign: "center" }}>Receipt</p>
        <h2 style={{ textAlign: "center", margin: "4px 0 2px" }}>{info.name ?? `Till ${shortAddr(tillId)}`}</h2>
        <p className="muted small" style={{ textAlign: "center" }}>
          {new Date(o.timestamp * 1000).toLocaleString()} · order {order}
        </p>
        <table>
          <tbody>
            <tr>
              <td>Amount</td>
              <td>{usd(o.amount)}</td>
            </tr>
            {o.tip > 0n && (
              <tr>
                <td>Tip</td>
                <td>{usd(o.tip)}</td>
              </tr>
            )}
            <tr className="total">
              <td>Paid</td>
              <td>{usd(total)} USDC</td>
            </tr>
            {cur && (
              <tr>
                <td className="muted">In {cur}</td>
                <td className="muted">
                  <Local units={total} cur={cur} />
                </td>
              </tr>
            )}
            {o.refunded > 0n && (
              <tr>
                <td>Refunded</td>
                <td>−{usd(o.refunded)}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="muted small">
          Paid by <code>{shortAddr(o.payer)}</code> on Stellar testnet. Card fees: none.
        </p>
        <p className="small">
          {data.tx ? (
            <a href={EXPLORER_TX + data.tx} target="_blank" rel="noreferrer">
              Payment transaction ↗
            </a>
          ) : (
            <a href={EXPLORER_CONTRACT + tillId} target="_blank" rel="noreferrer">
              Till contract ↗
            </a>
          )}
          {data.refunds.map((r) => (
            <span key={r.tx}>
              {" · "}
              <a href={EXPLORER_TX + r.tx} target="_blank" rel="noreferrer">
                Refund ↗
              </a>
            </span>
          ))}
        </p>
        <div className="row noprint" style={{ justifyContent: "center" }}>
          <button onClick={() => window.print()}>Print / save as PDF</button>
          <button onClick={() => void navigator.clipboard?.writeText(window.location.href)}>Copy link</button>
        </div>
      </div>
    </div>
  );
}

import { Link } from "react-router-dom";
import { DEPLOYMENT } from "../lib/config";
import { pairedTill } from "./Terminal";

export function Home() {
  const c = DEPLOYMENT.capitalConfig;
  const paired = pairedTill();
  return (
    <>
      {paired && (
        <div className="walletbar">
          <span>This phone is a staff terminal.</span>
          <Link to={`/terminal/${paired}`}>Open the register</Link>
        </div>
      )}
      <section className="hero">
        <h1>Get paid. Earn on it. Get funded by your own sales.</h1>
        <p className="lead">
          Tillfront is a point of sale on Stellar. Customers pay in USDC by scanning a QR code or tapping a sticker. Your
          idle balance earns yield, and your sales history unlocks a cash advance that repays itself from future sales.
        </p>
      </section>

      <div className="roles">
        <Link to="/merchant">
          <div className="card">
            <h2>I sell things</h2>
            <p className="muted">Open your till, take payments by QR, watch your balance earn and unlock an advance.</p>
          </div>
        </Link>
        <Link to="/lend">
          <div className="card">
            <h2>I lend</h2>
            <p className="muted">Fund merchant advances from a shared vault and earn the advance fees.</p>
          </div>
        </Link>
      </div>

      <div className="card">
        <h2>How the advance works</h2>
        <ol className="steps">
          <li>Every sale through your till is recorded on-chain.</li>
          <li>
            With sales in at least {c.min_active_periods} of the last {c.window_periods} periods, you can draw up to{" "}
            {c.limit_bps / 100}% of those sales.
          </li>
          <li>You pay a flat {c.fee_bps / 100}% fee. No interest, no schedule.</li>
          <li>{c.repay_bps / 100}% of each sale goes to repayment automatically until it's done.</li>
        </ol>
        <p className="muted small">
          Testnet demo: a "period" is{" "}
          {DEPLOYMENT.periodSecs >= 3600 ? `${DEPLOYMENT.periodSecs / 3600} hour(s)` : DEPLOYMENT.periodSecs >= 120 ? `${DEPLOYMENT.periodSecs / 60} minutes` : `${DEPLOYMENT.periodSecs} seconds`}{" "}
          here so the whole flow fits in a demo; a real
          deployment would use weeks.
        </p>
      </div>
    </>
  );
}

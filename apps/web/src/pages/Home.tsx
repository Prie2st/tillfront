import { useState } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { usePoll } from "../components/ui";
import { capital } from "../lib/contracts";
import { DEPLOYMENT, EXPLORER_CONTRACT } from "../lib/config";
import { usd } from "../lib/money";
import { pairedTill } from "./Terminal";

const periodText = (s: number) =>
  s >= 604800 ? "week" : s >= 3600 ? `${s / 3600 === 1 ? "hour" : `${s / 3600} hours`}` : s >= 120 ? `${s / 60} minutes` : `${s} seconds`;

export function Home() {
  const paired = pairedTill();
  return (
    <div className="landing">
      {paired && (
        <div className="lp-wrap">
          <div className="walletbar">
            <span>This phone is a staff terminal.</span>
            <Link to={`/terminal/${paired}`}>Open the register</Link>
          </div>
        </div>
      )}
      <Hero />
      <LiveStrip />
      <Problem />
      <HowItWorks />
      <Calculator />
      <Features />
      <Lenders />
      <Compare />
      <Stack />
      <Faq />
      <FinalCta />
      <Footer />
    </div>
  );
}

function Hero() {
  return (
    <section className="lp-hero">
      <div className="lp-wrap lp-hero-grid">
        <div>
          <p className="lp-eyebrow">Point of sale on Stellar · live on testnet</p>
          <h1>
            Get paid. Earn on it.
            <br />
            <span>Get funded by your own sales.</span>
          </h1>
          <p className="lp-sub">
            Tillfront turns any phone into a till for digital dollars. Customers pay by scanning a QR code, money lands in
            seconds with no card fees, idle cash earns yield, and your sales history unlocks a cash advance that repays itself.
          </p>
          <div className="lp-ctas">
            <Link to="/merchant">
              <button className="primary lp-btn">Open your till</button>
            </Link>
            <Link to="/lend">
              <button className="lp-btn lp-btn-ghost">Lend to merchants</button>
            </Link>
          </div>
          <p className="lp-note">Free to try. Sign in with a passkey or a demo wallet, no app to install.</p>
        </div>
        <PhoneMock />
      </div>
    </section>
  );
}

function PhoneMock() {
  const demoUrl = `${window.location.origin}/merchant`;
  return (
    <div className="lp-phone-stage" aria-hidden="true">
      <div className="lp-phone">
        <div className="lp-phone-top">Tillfront Demo Café</div>
        <div className="lp-phone-amount">$4.50</div>
        <div className="lp-phone-local">≈ R$26.00</div>
        <div className="lp-phone-qr">
          <QRCodeSVG value={demoUrl} size={150} marginSize={1} />
        </div>
        <div className="lp-phone-wait">Scan to pay · USDC on Stellar</div>
      </div>
      <div className="lp-toast lp-toast-paid">
        <b>Paid ✓ $5.00</b>
        <span>incl. $0.50 tip · 5 seconds</span>
      </div>
      <div className="lp-toast lp-toast-adv">
        <b>Advance repaid $0.50</b>
        <span>10% of this sale · automatic</span>
      </div>
    </div>
  );
}

/** Live numbers read from the testnet contracts (and the indexer, if the API runs). */
function LiveStrip() {
  const { data } = usePoll(
    async () => {
      const c = capital();
      const [assets, receivable] = await Promise.all([
        c.total_assets().then((x) => BigInt(x.result)),
        c.receivable().then((x) => BigInt(x.result)),
      ]);
      let tills: number | null = null;
      let sales: bigint | null = null;
      try {
        const r = await fetch("/api/tills");
        if (r.ok) {
          const j = (await r.json()) as { tills: { sales: string }[] };
          tills = j.tills.length;
          sales = j.tills.reduce((a, t) => a + BigInt(t.sales), 0n);
        }
      } catch {
        /* no API: show the on-chain numbers only */
      }
      return { assets, receivable, tills, sales };
    },
    20000,
    [],
  );
  const cfg = DEPLOYMENT.capitalConfig;
  const items = [
    { label: "In the lender vault", value: data ? usd(data.assets) : "…" },
    { label: "Lent to merchants now", value: data ? usd(data.receivable) : "…" },
    ...(data?.tills != null ? [{ label: "Merchant tills", value: String(data.tills) }] : []),
    ...(data?.sales != null ? [{ label: "Sales through tills", value: usd(data.sales) }] : []),
    { label: "Advance fee", value: `${cfg.fee_bps / 100}% flat` },
  ];
  return (
    <section className="lp-live">
      <div className="lp-wrap">
        <div className="lp-live-head">
          <span className="lp-dot" /> Live from the contracts on Stellar testnet ·{" "}
          <a href={EXPLORER_CONTRACT + DEPLOYMENT.capital} target="_blank" rel="noreferrer">
            see the vault ↗
          </a>
        </div>
        <div className="lp-live-grid">
          {items.map((i) => (
            <div key={i.label}>
              <div className="lp-live-value">{i.value}</div>
              <div className="lp-live-label">{i.label}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Problem() {
  return (
    <section className="lp-section">
      <div className="lp-wrap">
        <h2 className="lp-h2">Card machines take a cut, hold your money, and won't lend to you.</h2>
        <div className="lp-cols3">
          <div className="lp-pain">
            <div className="lp-pain-n">1.5–3.5%</div>
            <p>What a card payment typically costs a small shop, plus terminal rental and fixed fees per sale.</p>
          </div>
          <div className="lp-pain">
            <div className="lp-pain-n">1–3 days</div>
            <p>How long card money usually takes to reach the shop. Until then it's not yours to use.</p>
          </div>
          <div className="lp-pain">
            <div className="lp-pain-n">No credit</div>
            <p>Small merchants, especially in emerging markets, rarely get working capital, even with steady sales.</p>
          </div>
        </div>
        <p className="lp-answer">
          Tillfront settles in seconds, charges no card fees, puts idle cash to work, and treats your on-chain sales as
          your credit history.
        </p>
      </div>
    </section>
  );
}

function HowItWorks() {
  const cfg = DEPLOYMENT.capitalConfig;
  const steps = [
    {
      t: "Get paid",
      d: "Ring up a sale on any phone. The customer scans the QR and pays in USDC with a passkey or any Stellar wallet. It lands in your till in about 5 seconds.",
    },
    {
      t: "Earn on it",
      d: "Choose how much to keep ready. The rest is lent out in the Blend lending pool and earns yield. Withdrawals pull it back automatically.",
    },
    {
      t: "Get funded",
      d: `Every sale is recorded on-chain. With steady sales, draw up to ${cfg.limit_bps / 100}% of your recent sales as a cash advance. Flat ${cfg.fee_bps / 100}% fee, no interest.`,
    },
    {
      t: "Repay without thinking",
      d: `${cfg.repay_bps / 100}% of every incoming payment goes to the lenders until the advance is repaid. Slow week? You repay less. No schedule, no late fees.`,
    },
  ];
  return (
    <section className="lp-section lp-alt" id="how">
      <div className="lp-wrap">
        <p className="lp-eyebrow">How it works</p>
        <h2 className="lp-h2">One till: payments, savings and credit.</h2>
        <ol className="lp-steps">
          {steps.map((s, i) => (
            <li key={s.t}>
              <span className="lp-step-n">{i + 1}</span>
              <h3>{s.t}</h3>
              <p>{s.d}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** "What could I borrow?" from weekly sales, using the vault's real terms. */
function Calculator() {
  const cfg = DEPLOYMENT.capitalConfig;
  const [weekly, setWeekly] = useState(1500);
  const limitPct = cfg.limit_bps / 10000;
  const feePct = cfg.fee_bps / 10000;
  const repayPct = cfg.repay_bps / 10000;
  const max = Number(BigInt(cfg.max_advance) / 10_000_000n);
  const advance = Math.min(weekly * cfg.window_periods * limitPct, max);
  const fee = advance * feePct;
  const weeks = weekly > 0 ? (advance + fee) / (weekly * repayPct) : 0;
  const fmt = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  return (
    <section className="lp-section">
      <div className="lp-wrap lp-calc">
        <div>
          <p className="lp-eyebrow">The advance, in numbers</p>
          <h2 className="lp-h2">What could your sales unlock?</h2>
          <p className="lp-muted">
            Using the vault's live terms: up to {cfg.limit_bps / 100}% of your last {cfg.window_periods} weeks of sales
            (with sales in at least {cfg.min_active_periods} of them), capped at {fmt(max)}; {cfg.fee_bps / 100}% flat fee;{" "}
            {cfg.repay_bps / 100}% of each sale repays it.
          </p>
          <label htmlFor="weekly" className="lp-calc-label">
            Your weekly sales through the till: <b>{fmt(weekly)}</b>
          </label>
          <input
            id="weekly"
            type="range"
            min={100}
            max={10000}
            step={100}
            value={weekly}
            onChange={(e) => setWeekly(Number(e.target.value))}
          />
        </div>
        <div className="lp-calc-out">
          <div>
            <span>You could draw</span>
            <b>{fmt(advance)}</b>
          </div>
          <div>
            <span>Flat fee</span>
            <b>{fmt(fee)}</b>
          </div>
          <div>
            <span>Repaid automatically in about</span>
            <b>{weeks < 1 ? "1 week" : `${Math.round(weeks)} weeks`}</b>
          </div>
          <p className="lp-muted small">
            Illustration with weekly periods. The testnet demo uses {periodText(DEPLOYMENT.periodSecs)}-long periods so it
            can be tried in a day.
          </p>
        </div>
      </div>
    </section>
  );
}

function Features() {
  const f = [
    ["🔑", "No seed phrase, no fees", "Merchants, customers and lenders sign in with Face ID, a fingerprint or Windows Hello. Network fees are sponsored."],
    ["🌉", "Pay from any chain", "Customers holding USDC on Base, Ethereum or Arbitrum pay through Circle CCTP. It lands on Stellar in about a minute."],
    ["📱", "Staff phones", "Pair a staff phone with a QR code. It rings up sales and shows the payment code, but holds no keys and can't move money."],
    ["💸", "Tips and refunds", "Customers add a tip at checkout. Refund all or part of an order in one tap; it goes back to the wallet that paid."],
    ["🧾", "Receipts from the chain", "Every payment has a printable receipt with the shop name, tip, refunds and the transaction, read straight from Stellar."],
    ["🌍", "Prices in your currency", "Show amounts in EUR, GBP, MXN, BRL, ARS and more, with live rates from the Reflector oracle. Settlement stays in USDC."],
    ["📒", "Ready for your books", "Download a CSV of sales, tips, refunds and withdrawals with transaction hashes. Full history is kept by our indexer."],
    ["🔍", "Nothing hidden", "Sales, advances and repayments are public contract events. Lenders see every merchant and every repayment as it happens."],
  ];
  return (
    <section className="lp-section lp-alt">
      <div className="lp-wrap">
        <p className="lp-eyebrow">Built for the counter</p>
        <h2 className="lp-h2">Everything a small shop needs, nothing it has to install.</h2>
        <div className="lp-features">
          {f.map(([icon, t, d]) => (
            <div key={t} className="lp-feature">
              <div className="lp-feature-icon">{icon}</div>
              <h3>{t}</h3>
              <p>{d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Lenders() {
  const cfg = DEPLOYMENT.capitalConfig;
  return (
    <section className="lp-section">
      <div className="lp-wrap lp-split">
        <div>
          <p className="lp-eyebrow">For lenders</p>
          <h2 className="lp-h2">Yield from real shop sales, repaid at the till.</h2>
          <ul className="lp-list">
            <li>Deposit USDC into a shared vault and get shares. The vault funds merchant advances.</li>
            <li>Every advance pays a flat {cfg.fee_bps / 100}% fee, which raises the share price.</li>
            <li>Repayment can't be skipped: the till contract sends {cfg.repay_bps / 100}% of every payment it receives to the vault before the merchant can withdraw.</li>
            <li>Bring USDC from another chain with Circle CCTP, and withdraw whatever cash the vault holds at any time.</li>
          </ul>
          <Link to="/lend">
            <button className="primary lp-btn">See the vault</button>
          </Link>
        </div>
        <div className="lp-card-stack">
          <div className="lp-mini">
            <span className="lp-tag">Example</span>
            <span>Advance to a café</span>
            <b>$20.00</b>
            <div className="progress">
              <div style={{ width: "62%" }} />
            </div>
            <span className="small">$13.15 of $21.20 repaid · from 42 sales</span>
          </div>
          <div className="lp-mini lp-mini-off">
            <span className="lp-tag">Example</span>
            <span>Share price</span>
            <b>1.0032</b>
            <span className="small">up from 1.0000 · fees earned</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function Compare() {
  const rows = [
    ["Fee per payment", "Typically 1.5–3.5% + fixed fees", "No card fees; a fraction of a cent of network fee, sponsored for passkey wallets"],
    ["Money available", "Typically 1–3 business days", "In about 5 seconds"],
    ["Hardware", "Card terminal", "Any phone; staff phones pair by QR"],
    ["Idle cash", "Sits in the account", "Earns in a lending pool, if you want"],
    ["Working capital", "Bank loan or none", "Advance from your sales, repaid by them"],
    ["Records", "The processor's statements", "Public, verifiable, exportable"],
  ];
  return (
    <section className="lp-section lp-alt">
      <div className="lp-wrap">
        <h2 className="lp-h2">A card terminal next to Tillfront</h2>
        <div className="lp-table-wrap">
          <table className="lp-table">
            <thead>
              <tr>
                <th />
                <th>Card terminal</th>
                <th>Tillfront</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([k, a, b]) => (
                <tr key={k}>
                  <th>{k}</th>
                  <td>{a}</td>
                  <td>{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function Stack() {
  const s = [
    ["Soroban smart contracts", "Till, Capital vault and Factory, in Rust"],
    ["Protocol 30 muxed addresses", "Plain transfers to a till are still split for repayment"],
    ["Blend", "Lending pool for idle balances"],
    ["Circle CCTP", "USDC from other chains"],
    ["Reflector", "On-chain exchange rates"],
    ["Smart Account Kit", "Passkey wallets with sponsored fees"],
  ];
  return (
    <section className="lp-section">
      <div className="lp-wrap">
        <p className="lp-eyebrow">Under the hood</p>
        <h2 className="lp-h2">Built on what Stellar shipped this year.</h2>
        <div className="lp-stack">
          {s.map(([t, d]) => (
            <div key={t}>
              <b>{t}</b>
              <span>{d}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const q = [
    ["Is this real money?", "Not yet. Tillfront runs on Stellar testnet with test USDC. Nothing is audited, so don't use it with real funds."],
    ["Do customers need a crypto wallet?", "No. They can pay with a passkey (Face ID, fingerprint, Windows Hello), which creates a wallet in seconds with no seed phrase and no fees. Any Stellar wallet works too."],
    ["What if a merchant stops repaying?", "Repayment comes out of every payment the till receives, so it can't be skipped there. A merchant could still send customers elsewhere; like card-processor cash advances, limits grow with history, and an advance that goes bad is written off as a loss for lenders and the till is blocked from new ones."],
    ["Which currencies?", "Payments settle in USDC. Prices can be shown in EUR, GBP, CHF, CAD, MXN, ARS, BRL and THB using live on-chain rates."],
    ["Is it open source?", "Yes, Apache-2.0. Contracts, app, API, indexer and deploy scripts are all in the repository, with contract IDs and transactions listed in the README."],
  ];
  return (
    <section className="lp-section lp-alt">
      <div className="lp-wrap lp-faq">
        <h2 className="lp-h2">Questions</h2>
        {q.map(([t, d]) => (
          <details key={t}>
            <summary>{t}</summary>
            <p>{d}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="lp-final">
      <div className="lp-wrap">
        <h2>Ring up your first sale in a minute.</h2>
        <p>Open a till, show the QR, pay it from your phone. It's all on testnet, so try anything.</p>
        <div className="lp-ctas lp-ctas-center">
          <Link to="/merchant">
            <button className="primary lp-btn">Open your till</button>
          </Link>
          <Link to="/lend">
            <button className="lp-btn lp-btn-ghost-dark">Lend to merchants</button>
          </Link>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="lp-footer">
      <div className="lp-wrap lp-footer-row">
        <span>
          <b>
            Till<span className="lp-accent">front</span>
          </b>{" "}
          · Built for{" "}
          <a href="https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail" target="_blank" rel="noreferrer">
            Stellar Hacks: Full Orbit
          </a>
        </span>
        <span>Testnet only · Apache-2.0 · Built with AI assistance</span>
      </div>
    </footer>
  );
}

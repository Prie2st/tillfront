import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Demo, TillTour } from "./TillTour";
import "./landing.css";
import { usePoll } from "../components/ui";
import { capital } from "../lib/contracts";
import { DEPLOYMENT, EXPLORER_CONTRACT } from "../lib/config";
import { usd } from "../lib/money";
import { pairedTill } from "./Terminal";

const periodText = (s: number) =>
  s >= 604800 ? "one week" : s >= 3600 ? `${s / 3600 === 1 ? "one hour" : `${s / 3600} hours`}` : s >= 120 ? `${s / 60} minutes` : `${s} seconds`;

function Arrow({ diagonal = false }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path transform={diagonal ? "rotate(-45 12 12)" : undefined} d="M4 12h16m-7-7 7 7-7 7" />
  </svg>;
}

function Brand() {
  return <a href="#home" className="tf-brand"><img src="/mark.svg" alt="" />Tillfront</a>;
}

function Navigation() {
  const [open, setOpen] = useState(false);
  return (
    <header className="tf-header" onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <Brand />
      <nav aria-label="Main" id="tf-menu" className={open ? "is-open" : ""} onClick={() => setOpen(false)}>
        <a href="#how">How it works</a>
        <a href="#advances">Cash advances</a>
        <a href="#faq">FAQ</a>
        <Link to="/lend">For lenders <Arrow diagonal /></Link>
      </nav>
      <Link to="/merchant" className="tf-button">Open app <Arrow diagonal /></Link>
      <button className="tf-menu-toggle" aria-label="Menu" aria-controls="tf-menu" aria-expanded={open}
        onClick={() => setOpen(!open)}><span /><span /></button>
    </header>
  );
}

function Hero({ paused, toggle, play }: { paused: boolean; toggle: () => void; play: () => void }) {
  const hero = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = hero.current!;
    if (paused) return;
    const pointer = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      el.style.setProperty("--x", String(event.clientX / el.clientWidth - 0.5));
      el.style.setProperty("--y", String(event.clientY / el.clientHeight - 0.5));
    };
    const scroll = () => el.style.setProperty("--travel", String(Math.min(1, scrollY / el.clientHeight)));
    scroll();
    el.addEventListener("pointermove", pointer);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      el.removeEventListener("pointermove", pointer);
      window.removeEventListener("scroll", scroll);
    };
  }, [paused]);

  return (
    <section className="tf-hero" ref={hero}>
      <Navigation />
      <div className="tf-art" aria-hidden="true">
        {["cup", "coin", "pastry", "slip"].map(item =>
          <div key={item} className={`tf-object tf-${item}`}><div><i /></div></div>)}
      </div>
      <div className="tf-intro">
        <div className="tf-network"><span className="tf-dot" />Live on Stellar testnet</div>
        <h1><span>Turn every sale</span><span>into <em>growth.</em></span></h1>
        <p>Accept payments on your phone, earn on idle cash, and unlock funding from your sales.</p>
        <div className="tf-actions">
          <Link to="/merchant" className="tf-button">Open your till <Arrow /></Link>
          <button className="tf-button tf-light" onClick={play}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3 2.5Q3 .4 5 1.6L14 7Q15.6 8 14 9L5 14.4Q3 15.6 3 13.5Z" /></svg>
            Watch demo
          </button>
        </div>
      </div>
      <a href="#how" className="tf-scroll">Scroll to explore <Arrow /></a>
      <button className="tf-motion" onClick={toggle} aria-label={paused ? "Enable motion" : "Pause motion"}
        title={paused ? "Enable motion" : "Pause motion"}>
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
          <path d={paused ? "M3 1L15 8 3 15Z" : "M3 2h3v12H3zm7 0h3v12h-3z"} />
        </svg>
      </button>
    </section>
  );
}

export function Home() {
  const paired = pairedTill();
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [demo, setDemo] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPaused(media.matches);
    media.addEventListener("change", update);
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("tf-visible");
          observer.unobserve(entry.target);
        }
      }
    }, { rootMargin: "0px 0px -6%" });
    root.current!.querySelectorAll("[data-reveal]").forEach(el => observer.observe(el));
    return () => {
      media.removeEventListener("change", update);
      observer.disconnect();
    };
  }, []);

  return (
    <div className="landing" ref={root} id="home" data-paused={paused}>
      {paired && <Link className="tf-paired" to={`/terminal/${paired}`}>Staff terminal · Open the register <Arrow /></Link>}
      <Hero paused={paused} toggle={() => setPaused(!paused)} play={() => setDemo(true)} />
      {demo && <Demo paused={paused} close={() => setDemo(false)} />}
      <h2 className="tf-lead" data-reveal="">One phone. One till.<br /><em>From checkout to cash flow.</em></h2>
      <TillTour paused={paused} />
      <Calculator />
      <Lenders />
      <Faq />
      <footer className="tf-footer">
        <div data-reveal="">
          <h2>Ready for your <em>first sale?</em></h2>
          <Link to="/merchant" className="tf-button">Open your till <Arrow /></Link>
        </div>
        <div className="tf-width">
          <Brand />
          <a href="https://github.com/Prie2st/tillfront">GitHub <Arrow diagonal /></a>
          <a href="https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail">Stellar Hacks <Arrow diagonal /></a>
          <small>Testnet only · Apache-2.0 · Built with AI assistance</small>
        </div>
      </footer>
    </div>
  );
}

/** Live numbers read from the testnet contracts (and the indexer, if the API runs). */
function LiveStrip() {
  const { data, error } = usePoll(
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
    { label: "In the lender vault", value: data ? usd(data.assets) : error ? "—" : "…" },
    { label: "Lent to merchants now", value: data ? usd(data.receivable) : error ? "—" : "…" },
    ...(data?.tills != null ? [{ label: "Merchant tills", value: String(data.tills) }] : []),
    ...(data?.sales != null ? [{ label: "Sales through tills", value: usd(data.sales) }] : []),
    { label: "Advance fee", value: `${cfg.fee_bps / 100}% flat` },
  ];
  return (
    <section className="lp-live">
      <div>
        <div className="lp-live-head">
          <span className="tf-dot" /> {error ? "Live figures unavailable" : "Stellar testnet"} ·{" "}
          <a href={EXPLORER_CONTRACT + DEPLOYMENT.capital} target="_blank" rel="noreferrer">
            see the vault ↗
          </a>
        </div>
        <div className="lp-live-grid">
          {items.map((i) => (
            <div key={i.label}>
              <div className="lp-live-value">{i.value}</div>
              <div>{i.label}</div>
            </div>
          ))}
        </div>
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
    <section className="lp-section" data-reveal="" id="advances">
      <div className="lp-calc">
        <div>
          <p className="lp-eyebrow">Cash advances</p>
          <h2>What could your sales unlock?</h2>
          <p>
            Estimate an advance of up to {cfg.limit_bps / 100}% of sales over {cfg.window_periods} weeks, capped at {fmt(max)}.
            You need sales in at least {cfg.min_active_periods} weeks. Your till repays {cfg.repay_bps / 100}% of each sale.
          </p>
          <label htmlFor="weekly" className="lp-calc-label">
            Weekly sales <b>{fmt(weekly)}</b>
          </label>
          <input
            id="weekly"
            type="range"
            min={100}
            max={10000}
            step={100}
            aria-valuetext={fmt(weekly)}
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
            <span>Flat fee ({cfg.fee_bps / 100}%)</span>
            <b>{fmt(fee)}</b>
          </div>
          <div>
            <span>Estimated repayment time</span>
            <b>{weeks < 1 ? "1 week" : `${Math.round(weeks)} weeks`}</b>
          </div>
          <p>
            This example assumes steady weekly sales. Each testnet period lasts {periodText(DEPLOYMENT.periodSecs)}.
          </p>
        </div>
      </div>
    </section>
  );
}

function Lenders() {
  const cfg = DEPLOYMENT.capitalConfig;
  return (
    <section className="tf-lenders" data-reveal="">
      <div className="tf-width">
        <div>
          <div className="tf-label">For lenders</div>
          <h2>Fund a shop’s <em>next step.</em></h2>
          <p>Deposit test USDC into a shared vault that funds merchant advances. The vault earns a {cfg.fee_bps / 100}% flat fee per advance and receives {cfg.repay_bps / 100}% of each sale until repayment.</p>
          <p>Withdrawals depend on available cash. Unpaid advances can cause losses.</p>
          <Link to="/lend" className="tf-button">Explore the vault <Arrow /></Link>
        </div>
        <LiveStrip />
      </div>
    </section>
  );
}

function Faq() {
  const questions = [
    ["Can I use real money?", "Tillfront runs on Stellar testnet with test USDC. The contracts haven’t been audited. Use test funds only."],
    ["What does my customer need?", "A phone to scan the QR code. A passkey creates a wallet with Face ID, a fingerprint or Windows Hello. Customers can also use an existing Stellar wallet. Passkey network fees are sponsored."],
    ["Can my staff take payments?", "Pair a staff phone by QR to ring up sales. The phone holds no keys and can’t withdraw, refund or borrow. From your dashboard you can refund payments, print receipts and export sales as a CSV."],
    ["Can I show prices in local currency?", "Yes. Reflector exchange rates let you display prices in currencies including EUR, GBP, MXN and BRL. Payments settle in USDC on Stellar. Customers can also send test USDC from Base, Ethereum or Arbitrum through Circle CCTP."],
    ["What happens if sales slow down?", "A percentage of each sale repays your advance. Fewer sales mean smaller repayments, with no fixed schedule or late fees. A merchant who stops using the till may leave an unpaid balance. A write-off reduces the vault’s assets and blocks new advances for that till."],
    ["Is Tillfront open source?", "Yes. The Soroban contracts, web app, API, indexer and deployment scripts are available on GitHub under the Apache 2.0 license."],
  ];
  return (
    <section className="tf-faq tf-width" id="faq" data-reveal="">
      <h2>Common <em>questions.</em></h2>
      <div>{questions.map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}</div>
    </section>
  );
}

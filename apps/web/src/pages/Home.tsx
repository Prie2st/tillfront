import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { usePoll } from "../components/ui";
import { capital } from "../lib/contracts";
import { DEPLOYMENT, EXPLORER_CONTRACT } from "../lib/config";
import { usd } from "../lib/money";
import { pairedTill } from "./Terminal";
import "./home.css";

const cfg = DEPLOYMENT.capitalConfig;
const periodText = (seconds: number) => {
  if (seconds === 604800) return "one week";
  if (seconds === 3600) return "one hour";
  if (seconds % 3600 === 0) return `${seconds / 3600} hours`;
  if (seconds % 60 === 0) return `${seconds / 60} minutes`;
  return `${seconds} seconds`;
};

export function Home() {
  const paired = pairedTill();
  const landing = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in-view");
          observer.unobserve(entry.target);
        }
      }
    }, { rootMargin: "0px 0px -6%" });
    landing.current?.querySelectorAll(".reveal").forEach(el => observer.observe(el));
    return () => {
      observer.disconnect();
      // Links near the footer can otherwise open the next app screen partway down.
      if (!landing.current) window.scrollTo({ top: 0, behavior: "instant" });
    };
  }, []);

  return (
    <div className="landing" ref={landing} id="home">
      {paired && (
        <div className="lp-terminal">
          This phone is a staff terminal. <Link to={`/terminal/${paired}`}>Open the register</Link>
        </div>
      )}
      <Hero />
      <HowItWorks />
      <Calculator />
      <Lenders />
      <Faq />
      <Footer />
    </div>
  );
}

function Brand() {
  return (
    <a href="#home" className="lp-brand">
      <svg aria-hidden="true" viewBox="0 0 36 36" fill="currentColor">
        <path d="M1 4h34l-3.6 7H18L7 32H0L11 11H1zM22 14h7L19.5 32h-7z" />
      </svg>
      Tillfront
    </a>
  );
}

function Arrow() {
  return (
    <svg className="lp-arrow" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M5 19 19 5M5 5h14v14" />
    </svg>
  );
}

function Check() {
  return (
    <span className="lp-check" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path pathLength="1" d="m5 12 4.5 4.5L19 7" />
      </svg>
    </span>
  );
}

function Navigation() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <header className="lp-nav" onKeyDown={e => {
      if (e.key === "Escape" && open) {
        setOpen(false);
        toggle.current?.focus();
      }
    }} onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
    }}>
      <Brand />
      <button type="button" className="lp-toggle" aria-label={open ? "Close menu" : "Open menu"}
        ref={toggle} aria-expanded={open} aria-controls="landing-links" onClick={() => setOpen(!open)}>
        <span /><span />
      </button>
      <nav id="landing-links" aria-label="Main" className={open ? "is-open" : ""} onClick={() => setOpen(false)}>
        <a href="#how">How it works</a>
        <a href="#advances">Cash advances</a>
        <a href="#lenders">For lenders</a>
        <a href="#faq">FAQ</a>
      </nav>
      <Link className="lp-btn lp-launch" to="/merchant">Launch app <Arrow /></Link>
    </header>
  );
}

const scenes = [
  { name: "Café", photo: "cafe", amount: "8.50" },
  { name: "Flower shop", photo: "flowers", amount: "32.00" },
  { name: "Pottery studio", photo: "pottery", amount: "48.00" },
];

function Hero() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const hero = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(hero.current!);
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPaused(preference.matches);
    preference.addEventListener("change", update);
    return () => {
      observer.disconnect();
      preference.removeEventListener("change", update);
    };
  }, []);

  return (
    <section className="lp-hero" ref={hero} data-paused={paused || !visible} aria-label="Tillfront for merchants">
      <div className="lp-backdrop">
        {scenes.map(({ photo }, i) => (
          <img key={photo} className={active === i ? "current" : ""} src={`/landing/${photo}.webp`}
            fetchPriority={i === 0 ? "high" : "low"} alt="" />
        ))}
      </div>
      <Navigation />
      <div className="lp-intro">
        <h1>
          <span><span>Make every</span></span>
          <span><span>sale <em>count.</em></span></span>
        </h1>
        <p>Turn your phone into a point of sale. Get paid in seconds, earn on your balance, and access cash advances as you sell.</p>
        <div className="lp-actions">
          <Link className="lp-btn" to="/merchant">Open your till <Arrow /></Link>
          <a className="lp-tour" href="#how">See how it works <Arrow /></a>
        </div>
      </div>
      <div className="lp-toast" key={active} role="img"
        aria-label={`Example ${scenes[active].name} payment of ${scenes[active].amount} USDC`}>
        <Check />
        <div><strong>Payment received</strong><span>USDC on Stellar</span></div>
        <b>+${scenes[active].amount}</b>
      </div>
      <div className="lp-hero-foot">
        <div className="lp-slides" role="group" aria-label="Merchant examples">
          <button type="button" className="lp-pause" aria-label={paused ? "Play slideshow" : "Pause slideshow"}
            onClick={() => setPaused(!paused)}>
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d={paused ? "M4 2 14 8 4 14Z" : "M4 2h2.5v12H4zm5.5 0H12v12H9.5z"} />
            </svg>
          </button>
          {scenes.map(({ name }, i) => (
            <button key={name} type="button" className="lp-segment" aria-label={name} aria-pressed={active === i}
              onClick={() => setActive(i)}>
              {active === i && <span onAnimationEnd={() => setActive((i + 1) % scenes.length)} />}
            </button>
          ))}
        </div>
        <a className="lp-network" href={EXPLORER_CONTRACT + DEPLOYMENT.capital} target="_blank" rel="noreferrer">
          <span className="lp-dot" /> Stellar testnet
        </a>
      </div>
    </section>
  );
}

const steps = [
  {
    title: "Get paid in seconds.",
    copy: "Enter the total on your phone. Your customer scans a QR code and pays in USDC. The money reaches your till in about five seconds, with no card fees.",
    label: "Café payment",
    value: "+$8.50",
  },
  {
    title: "Earn between sales.",
    copy: "Set aside what you need for the day. Your till can lend the rest through Blend to earn variable yield. It pulls funds back automatically when you withdraw.",
    label: "Balance earning yield",
    value: "$250.00",
  },
  {
    title: "Borrow against your sales.",
    copy: `Steady sales build your borrowing limit. Take a cash advance for inventory or equipment and repay it with ${cfg.repay_bps / 100}% of each new payment. On slower days, you repay less.`,
    label: "Repaid from the next $8.50",
    value: `$${(8.5 * cfg.repay_bps / 10000).toFixed(2)}`,
  },
];

function HowItWorks() {
  const [active, setActive] = useState(0);
  const story = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const chapters = Array.from(story.current!.querySelectorAll("article"));
    const update = () => {
      const focus = window.innerHeight * (window.innerWidth <= 760 ? 0.72 : 0.5);
      const index = chapters.findIndex(el => el.getBoundingClientRect().bottom > focus);
      setActive(index === -1 ? chapters.length - 1 : index);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <section id="how" className="lp-story" aria-label="How it works">
      <div ref={story} className="lp-wrap lp-chapters">
        <div className="lp-flow" data-stage={active} aria-hidden="true">
          <div className="lp-diagram reveal">
            {steps.map(({label, value}, i) => (
              <div key={label} className="lp-node" data-lit={i <= active}>
                {i > 0 && (
                  <svg className="lp-connector" viewBox="0 0 100 50" preserveAspectRatio="none">
                    <path pathLength="1" d="M0 0 C0 35 100 15 100 50" />
                  </svg>
                )}
                <div><Check />{label}</div>
                <b>{value}</b>
              </div>
            ))}
          </div>
        </div>
        <div>
          {steps.map(({title, copy}, i) => (
            <article key={title} className="reveal">
              <h2>{title}</h2>
              <p>{copy}</p>
              {i === 2 && <a className="lp-tour" href="#advances">Estimate your advance <Arrow /></a>}
            </article>
          ))}
        </div>
      </div>
    </section>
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
  const items = [
    { label: "In the lender vault", value: data ? usd(data.assets) : error ? "Unavailable" : "…" },
    { label: "Lent to merchants now", value: data ? usd(data.receivable) : error ? "Unavailable" : "…" },
    ...(data?.tills != null ? [{ label: "Merchant tills", value: String(data.tills) }] : []),
    ...(data?.sales != null ? [{ label: "Sales through tills", value: usd(data.sales) }] : []),
    { label: "Advance fee", value: `${cfg.fee_bps / 100}% flat` },
  ];
  return (
    <section className="lp-live">
      <div className="lp-wrap">
        <div className="lp-live-head">
          <span className="lp-dot" /> Stellar testnet ·{" "}
          <a href={EXPLORER_CONTRACT + DEPLOYMENT.capital} target="_blank" rel="noreferrer">
            View contract ↗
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

/** "What could I borrow?" from weekly sales, using the vault's real terms. */
function Calculator() {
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
    <section id="advances" className="lp-section lp-advance">
      <div className="lp-wrap lp-calc reveal">
        <div>
          <p className="lp-eyebrow">Cash advances</p>
          <h2>What could your sales <em>unlock?</em></h2>
          <p>
            Borrow up to {cfg.limit_bps / 100}% of your sales over the past {cfg.window_periods} weeks,
            capped at {fmt(max)}. You need sales in at least {cfg.min_active_periods} of those weeks.
            The fee is {cfg.fee_bps / 100}%, and {cfg.repay_bps / 100}% of each sale goes toward repayment.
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
            value={weekly}
            aria-valuetext={fmt(weekly)}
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
            <span>Estimated payoff</span>
            <b>{weeks < 1 ? "1 week" : `${Math.round(weeks)} weeks`}</b>
          </div>
          <p className="small">
            This example uses weeks. Each period on testnet lasts {periodText(DEPLOYMENT.periodSecs)}.
          </p>
        </div>
      </div>
    </section>
  );
}

function Lenders() {
  return (
    <section id="lenders" className="lp-section lp-lenders">
      <div className="lp-wrap">
        <div className="lp-split reveal">
          <div>
            <p className="lp-eyebrow">For lenders</p>
            <h2>Fund the next <em>sale.</em></h2>
            <p>Deposit USDC in the vault to fund merchant advances. You receive shares and earn a portion
              of the {cfg.fee_bps / 100}% advance fee. Repayments flow back from each sale.</p>
            <p>You can withdraw up to the cash available in the vault. If a merchant stops selling, lenders can lose money.</p>
            <Link className="lp-btn" to="/lend">Explore the vault <Arrow /></Link>
          </div>
          <img loading="lazy" src="/landing/flowers.webp" alt="A florist wrapping a bouquet of tulips" />
        </div>
        <LiveStrip />
      </div>
    </section>
  );
}

const questions = [
  ["Is this real money?", "Tillfront runs on Stellar testnet with test USDC. The contracts are unaudited. Use test funds only."],
  ["Do customers need a wallet?", "Customers can create one at checkout with a passkey, using Face ID, a fingerprint or Windows Hello. Network fees are sponsored for passkey wallets. Existing Stellar wallets work too."],
  ["Can my staff take payments?", "Pair a staff phone by scanning a QR code. Staff can ring up sales and show payment codes. Only the merchant can move funds."],
  ["How do tips, receipts and refunds work?", "Customers can add a tip at checkout. Each payment has a printable receipt. You can send a full or partial refund to the original wallet and export your transactions as a CSV."],
  ["Which currencies can I use?", "Sales settle in USDC on Stellar. Display prices in EUR, GBP, CHF, CAD, MXN, ARS, BRL or THB with rates from Reflector. Customers can also pay with USDC from Base, Ethereum or Arbitrum through Circle CCTP."],
  ["What happens if sales slow down?", `While you owe money, the contract sends ${cfg.repay_bps / 100}% of each payment to the vault. There are no scheduled payments or late fees. A write-off blocks further borrowing and reduces the value of lenders’ shares.`],
];

function Faq() {
  return (
    <section className="lp-section lp-wrap lp-faq reveal" id="faq">
      <h2>Frequently asked <em>questions.</em></h2>
      <div>
        {questions.map(([question, answer]) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="lp-footer">
      <div className="lp-wrap">
        <div className="lp-final reveal">
          <h2>Ready for your <em>first sale?</em></h2>
          <Link className="lp-btn" to="/merchant">Open your till <Arrow /></Link>
        </div>
        <div className="lp-footer-row">
          <Brand />
          <Link to="/lend">Lend to merchants</Link>
          <a href="https://github.com/Prie2st/tillfront">GitHub <Arrow /></a>
          <a href="https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail">Stellar Hacks <Arrow /></a>
        </div>
        <small>Stellar testnet only · Apache-2.0 · Built with AI assistance</small>
      </div>
    </footer>
  );
}

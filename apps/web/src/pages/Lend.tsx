import { useState } from "react";
import { WalletGate } from "../components/WalletGate";
import { Stat, TxLink, useAction, usePoll } from "../components/ui";
import { CrossChainDeposit } from "../components/CrossChain";
import { VaultActivity } from "../components/VaultActivity";
import { capital, explain, send, usdcSwap } from "../lib/contracts";
import { tokenBalance } from "../lib/chain";
import { DEPLOYMENT, EXPLORER_CONTRACT } from "../lib/config";
import { fromUnits, toUnits, usd } from "../lib/money";
import type { Wallet } from "../lib/wallet";

const SCALE = 1_000_000n; // share price precision

export function Lend() {
  const { data: v } = usePoll(
    async () => {
      const c = capital();
      const [assets, cash, receivable, shares] = await Promise.all([
        c.total_assets().then((x) => BigInt(x.result)),
        c.cash().then((x) => BigInt(x.result)),
        c.receivable().then((x) => BigInt(x.result)),
        c.total_shares().then((x) => BigInt(x.result)),
      ]);
      return { assets, cash, receivable, shares };
    },
    8000,
    [],
  );
  const cfg = DEPLOYMENT.capitalConfig;
  const price = v && v.shares > 0n ? Number((v.assets * SCALE) / v.shares) / Number(SCALE) : 1;

  return (
    <>
      <h1>Lend to merchants</h1>
      <p className="lead">
        Deposit USDC into the shared vault. It funds merchant cash advances; each advance pays a flat {cfg.fee_bps / 100}%
        fee that goes to lenders through a rising share price. Repayment is automatic: {cfg.repay_bps / 100}% of every
        sale at the merchant's till.
      </p>
      <div className="card">
        <h2>Vault</h2>
        {v ? (
          <div className="grid">
            <Stat label="Total assets" value={usd(v.assets)} hint="cash + money lent out" />
            <Stat label="Available cash" value={usd(v.cash)} hint="what can be withdrawn now" />
            <Stat label="Lent to merchants" value={usd(v.receivable)} hint="outstanding principal" />
            <Stat label="Share price" value={price.toFixed(4)} hint="started at 1.0000" />
          </div>
        ) : (
          <p className="muted">Loading…</p>
        )}
        <p className="muted small">
          Vault contract{" "}
          <a href={EXPLORER_CONTRACT + DEPLOYMENT.capital} target="_blank" rel="noreferrer">
            <code>{DEPLOYMENT.capital.slice(0, 6)}…{DEPLOYMENT.capital.slice(-6)}</code> ↗
          </a>
        </p>
      </div>
      <WalletGate role="lender">{(w) => <Position wallet={w} />}</WalletGate>
      <VaultActivity />
      <div className="card">
        <h2>Risks</h2>
        <p className="muted small">
          Testnet only, unaudited. If a merchant stops selling, their advance may be written off and the unpaid principal is
          a loss for lenders. While money is lent out, only the cash on hand can be withdrawn.
        </p>
      </div>
    </>
  );
}

function Position({ wallet }: { wallet: Wallet }) {
  const { data: p, refresh } = usePoll(
    async () => {
      const c = capital();
      const [shares, value, total, assets, bal, xbal] = await Promise.all([
        c.shares({ lp: wallet.address }).then((x) => BigInt(x.result)),
        c.value_of({ lp: wallet.address }).then((x) => BigInt(x.result)),
        c.total_shares().then((x) => BigInt(x.result)),
        c.total_assets().then((x) => BigInt(x.result)),
        tokenBalance(wallet.address),
        DEPLOYMENT.cctp?.swap ? tokenBalance(wallet.address, DEPLOYMENT.cctp.usdc) : Promise.resolve(0n),
      ]);
      return { shares, value, total, assets, bal, xbal };
    },
    8000,
    [wallet.address],
  );
  const [dep, setDep] = useState("");
  const [wd, setWd] = useState("");
  const d = useAction();
  const w = useAction();
  const topUp = useAction();
  const x = useAction();
  const [showXChain, setShowXChain] = useState(false);
  if (!p) return <p className="muted">Loading…</p>;

  return (
    <div className="card">
      <h2>Your position</h2>
      <div className="grid">
        <Stat label="Your deposit is worth" value={usd(p.value)} hint={`${fromUnits(p.shares)} shares`} />
        <Stat label="Wallet" value={usd(p.bal)} hint="available to deposit" />
      </div>

      {wallet.kind !== "extension" && p.bal === 0n && (
        <p>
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
          {topUp.error && <span className="error"> {topUp.error}</span>}
        </p>
      )}

      <div className="row" style={{ marginTop: 12 }}>
        <div className="field">
          <label htmlFor="dep">Deposit (USDC)</label>
          <input id="dep" inputMode="decimal" value={dep} onChange={(e) => setDep(e.target.value)} />
        </div>
        <button
          className="primary"
          disabled={d.busy || !dep}
          onClick={() =>
            d.run(async () => {
              const r = await send(capital(wallet).deposit({ lp: wallet.address, amount: toUnits(dep) }), wallet);
              setDep("");
              await refresh();
              return r.hash;
            }, (e) => explain(e, "capital"))
          }
        >
          {d.busy ? "Depositing…" : "Deposit"}
        </button>
      </div>
      {d.error && <p className="error">{d.error}</p>}
      <TxLink hash={d.hash} />

      <div className="row" style={{ marginTop: 12 }}>
        <div className="field">
          <label htmlFor="wdr">Withdraw (USDC)</label>
          <input id="wdr" inputMode="decimal" placeholder={fromUnits(p.value)} value={wd} onChange={(e) => setWd(e.target.value)} />
        </div>
        <button
          disabled={w.busy || p.shares === 0n}
          onClick={() =>
            w.run(async () => {
              // Convert the amount to shares at the current price; empty = everything.
              const shares = wd ? (toUnits(wd) * p.total) / p.assets : p.shares;
              const r = await send(capital(wallet).withdraw({ lp: wallet.address, shares: shares > p.shares ? p.shares : shares }), wallet);
              setWd("");
              await refresh();
              return r.hash;
            }, (e) => explain(e, "capital"))
          }
        >
          {w.busy ? "Withdrawing…" : "Withdraw"}
        </button>
      </div>
      {w.error && <p className="error">{w.error}</p>}
      <TxLink hash={w.hash} />

      {DEPLOYMENT.cctp?.swap && (
        <div style={{ marginTop: 16 }}>
          <h3>Deposit from another chain</h3>
          {p.xbal > 0n && (
            <p>
              {usd(p.xbal)} arrived from another chain.{" "}
              <button
                className="primary"
                disabled={x.busy}
                onClick={() =>
                  x.run(async () => {
                    const r = await send(
                      usdcSwap(wallet)!.deposit({ lp: wallet.address, capital: DEPLOYMENT.capital, amount: p.xbal }),
                      wallet,
                    );
                    await refresh();
                    return r.hash;
                  }, (e) => explain(e, "swap"))
                }
              >
                {x.busy ? "Depositing…" : `Deposit ${usd(p.xbal)} in the vault`}
              </button>
            </p>
          )}
          {x.error && <p className="error">{x.error}</p>}
          <TxLink hash={x.hash} />
          <button className="link" onClick={() => setShowXChain((v) => !v)}>
            {showXChain ? "Hide" : "Bring USDC from Base, Ethereum or Arbitrum (testnets) with Circle CCTP"}
          </button>
          {showXChain && <CrossChainDeposit wallet={wallet} cta="Send" onArrived={() => void refresh()} />}
        </div>
      )}
    </div>
  );
}

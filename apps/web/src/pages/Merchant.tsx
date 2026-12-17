import { useState } from "react";
import { Link } from "react-router-dom";
import { WalletGate } from "../components/WalletGate";
import { Progress, Stat, TxLink, useAction, usePoll } from "../components/ui";
import { capital, explain, factory, send, till } from "../lib/contracts";
import { tokenBalance } from "../lib/chain";
import { DEPLOYMENT, EXPLORER_CONTRACT } from "../lib/config";
import { fromUnits, toUnits, usd } from "../lib/money";
import type { Wallet } from "../lib/wallet";
import { ActivityCard, ShopCard } from "../components/MerchantExtras";
import { Local } from "../components/Local";
import { savedCurrency } from "../lib/fx";

export function Merchant() {
  return (
    <>
      <h1>Your till</h1>
      <WalletGate role="merchant">{(w) => <MerchantHome wallet={w} />}</WalletGate>
    </>
  );
}

function MerchantHome({ wallet }: { wallet: Wallet }) {
  const { data: tillId, refresh } = usePoll(
    async () => (await (await factory().till_of({ merchant: wallet.address })).result) ?? null,
    15000,
    [wallet.address],
  );
  const open = useAction();

  if (tillId === null) {
    return (
      <div className="card">
        <h2>Open your till</h2>
        <p className="muted">One transaction creates your own till contract. It's yours: only you can withdraw from it.</p>
        <button
          className="primary"
          disabled={open.busy}
          onClick={() =>
            open.run(async () => {
              const r = await send(factory(wallet).create_till({ merchant: wallet.address }), wallet);
              await refresh();
              return r.hash;
            }, explain)
          }
        >
          {open.busy ? "Opening…" : "Open my till"}
        </button>
        {open.error && <p className="error">{open.error}</p>}
      </div>
    );
  }
  if (!tillId) return <p className="muted">Loading…</p>;
  return <Dashboard wallet={wallet} tillId={tillId} />;
}

interface Snapshot {
  balance: bigint;
  idle: bigint;
  invested: bigint;
  keepIdle: bigint;
  sales: bigint;
  activePeriods: number;
  limit: bigint;
  owed: bigint;
  advance: { principal: bigint; fee: bigint; repaid: bigint } | null;
  wallet: bigint;
}

function Dashboard({ wallet, tillId }: { wallet: Wallet; tillId: string }) {
  const cfg = DEPLOYMENT.capitalConfig;
  const { data: s, refresh } = usePoll<Snapshot>(
    async () => {
      const t = till(tillId);
      const c = capital();
      const [balance, idle, invested, keepIdle, stats, limit, owed, adv, walletBal] = await Promise.all([
        t.balance().then((x) => x.result),
        t.idle().then((x) => x.result),
        t.invested().then((x) => x.result),
        t.keep_idle().then((x) => x.result),
        t.sales_stats({ window: cfg.window_periods }).then((x) => x.result),
        c.limit({ till: tillId }).then((x) => x.result),
        c.owed({ till: tillId }).then((x) => x.result),
        c.advance({ till: tillId }).then((x) => x.result),
        tokenBalance(wallet.address),
      ]);
      return {
        balance: BigInt(balance),
        idle: BigInt(idle),
        invested: BigInt(invested),
        keepIdle: BigInt(keepIdle),
        sales: BigInt(stats.total),
        activePeriods: stats.active_periods,
        limit: BigInt(limit),
        owed: BigInt(owed),
        advance: adv
          ? { principal: BigInt(adv.principal), fee: BigInt(adv.fee), repaid: BigInt(adv.repaid) }
          : null,
        wallet: walletBal,
      };
    },
    6000,
    [tillId],
  );

  return (
    <>
      <div className="card">
        <div className="spread">
          <h2>Balance</h2>
          <Link to="/merchant/sale">
            <button className="primary">New sale</button>
          </Link>
        </div>
        {s ? (
          <div className="grid">
            <Stat
              label="In your till"
              value={usd(s.balance)}
              hint={`${usd(s.idle)} ready · ${usd(s.invested)} earning`}
            />
            <Stat
              label={`Sales, last ${cfg.window_periods} periods`}
              value={usd(s.sales)}
              hint={`${s.activePeriods} of ${cfg.window_periods} periods with sales`}
            />
            <Stat label="Your wallet" value={usd(s.wallet)} hint="after withdrawals" />
          </div>
        ) : (
          <p className="muted">Loading…</p>
        )}
        <p className="muted small">
          Till contract{" "}
          <a href={EXPLORER_CONTRACT + tillId} target="_blank" rel="noreferrer">
            <code>{tillId.slice(0, 6)}…{tillId.slice(-6)}</code> ↗
          </a>
        </p>
      </div>

      {s && savedCurrency(tillId) && (
        <p className="muted small" style={{ marginTop: -6 }}>
          Till balance <Local units={s.balance} cur={savedCurrency(tillId)} prefix="≈ " />
        </p>
      )}
      <ActivityCard wallet={wallet} tillId={tillId} onChange={refresh} />
      {s && <AdvanceCard wallet={wallet} tillId={tillId} s={s} onChange={refresh} />}
      {s && <MoneyCard wallet={wallet} tillId={tillId} s={s} onChange={refresh} />}
      <ShopCard wallet={wallet} tillId={tillId} />
    </>
  );
}

function AdvanceCard({ wallet, tillId, s, onChange }: { wallet: Wallet; tillId: string; s: Snapshot; onChange: () => void }) {
  const cfg = DEPLOYMENT.capitalConfig;
  const [amount, setAmount] = useState("");
  const take = useAction();

  if (s.advance) {
    const total = s.advance.principal + s.advance.fee;
    return (
      <div className="card">
        <h2>Cash advance</h2>
        <div className="spread">
          <span>
            Repaid <b>{usd(s.advance.repaid)}</b> of {usd(total)}
          </span>
          <span className="muted small">{usd(s.owed)} to go</span>
        </div>
        <Progress value={s.advance.repaid} max={total} />
        <p className="muted small">
          {usd(s.advance.principal)} advance + {usd(s.advance.fee)} flat fee. {cfg.repay_bps / 100}% of every sale goes to
          repayment automatically. Nothing else to do.
        </p>
        <TxLink hash={take.hash} label="View advance transaction" />
      </div>
    );
  }

  const eligible = s.limit > 0n;
  return (
    <div className="card">
      <h2>Cash advance</h2>
      {eligible ? (
        <>
          <p>
            You can draw up to <b>{usd(s.limit)}</b> based on your recent sales. Flat {cfg.fee_bps / 100}% fee, repaid
            automatically from {cfg.repay_bps / 100}% of each sale.
          </p>
          <div className="row">
            <div className="field">
              <label htmlFor="adv">Amount (USDC)</label>
              <input id="adv" inputMode="decimal" placeholder={fromUnits(s.limit)} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <button
              className="primary"
              disabled={take.busy}
              onClick={() =>
                take.run(async () => {
                  const amt = amount ? toUnits(amount) : s.limit;
                  const r = await send(capital(wallet).request_advance({ till: tillId, amount: amt }), wallet);
                  setAmount("");
                  onChange();
                  return r.hash;
                }, (e) => explain(e, "capital"))
              }
            >
              {take.busy ? "Sending…" : `Take ${amount ? "$" + amount : usd(s.limit)}`}
            </button>
          </div>
          {amount && !take.busy && (
            <p className="muted small">You'd repay {safeTotal(amount, cfg.fee_bps)} in total.</p>
          )}
        </>
      ) : (
        <p className="muted">
          Not available yet. You need sales in at least {cfg.min_active_periods} of the last {cfg.window_periods} periods (you
          have {s.activePeriods}). Keep selling through your till and an offer will appear here.
        </p>
      )}
      {take.error && <p className="error">{take.error}</p>}
      <TxLink hash={take.hash} />
    </div>
  );
}

function safeTotal(amount: string, feeBps: number) {
  try {
    const a = toUnits(amount);
    return usd(a + (a * BigInt(feeBps)) / 10000n);
  } catch {
    return "…";
  }
}

function MoneyCard({ wallet, tillId, s, onChange }: { wallet: Wallet; tillId: string; s: Snapshot; onChange: () => void }) {
  const [amount, setAmount] = useState("");
  const [keep, setKeep] = useState("");
  const wd = useAction();
  const kp = useAction();
  const t = till(tillId, wallet);
  return (
    <div className="card">
      <h2>Withdraw and yield</h2>
      <div className="row">
        <div className="field">
          <label htmlFor="wd">Withdraw to your wallet (USDC)</label>
          <input id="wd" inputMode="decimal" placeholder={fromUnits(s.balance)} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <button
          disabled={wd.busy || s.balance === 0n}
          onClick={() =>
            wd.run(async () => {
              const r = await send(t.withdraw({ to: wallet.address, amount: amount ? toUnits(amount) : s.balance }), wallet);
              setAmount("");
              onChange();
              return r.hash;
            }, (e) => explain(e, "till"))
          }
        >
          {wd.busy ? "Withdrawing…" : "Withdraw"}
        </button>
      </div>
      {wd.error && <p className="error">{wd.error}</p>}
      <TxLink hash={wd.hash} />

      <div className="row" style={{ marginTop: 14 }}>
        <div className="field">
          <label htmlFor="keep">Keep ready in the till (USDC); the rest earns in Blend</label>
          <input id="keep" inputMode="decimal" placeholder={fromUnits(s.keepIdle)} value={keep} onChange={(e) => setKeep(e.target.value)} />
        </div>
        <button
          disabled={kp.busy || !keep}
          onClick={() =>
            kp.run(async () => {
              const r = await send(t.set_keep_idle({ keep_idle: toUnits(keep) }), wallet);
              await send(till(tillId, wallet).rebalance(), wallet);
              setKeep("");
              onChange();
              return r.hash;
            }, (e) => explain(e, "till"))
          }
        >
          {kp.busy ? "Saving…" : "Save and rebalance"}
        </button>
      </div>
      <p className="muted small">
        Currently keeping {usd(s.keepIdle)} ready. Idle money above that is moved into the Blend lending pool by the keeper
        (or right away when you save). Withdrawals pull it back automatically.
      </p>
      {kp.error && <p className="error">{kp.error}</p>}
      <TxLink hash={kp.hash} />
    </div>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import {
  connectExtension,
  demoWallet,
  forgetDemoWallet,
  prepareDemoWallet,
  rememberChoice,
  rememberedChoice,
  type Role,
  type Wallet,
} from "../lib/wallet";
import { addTrustline, hasTrustline } from "../lib/chain";
import { connectExistingPasskey, createPasskeyWallet, disconnectPasskey, restorePasskeyWallet } from "../lib/passkey";
import { explain } from "../lib/contracts";
import { shortAddr } from "../lib/money";

const ROLE_TEXT: Record<Role, string> = {
  merchant: "Connect the wallet that receives your sales.",
  customer: "Connect a wallet to pay.",
  lender: "Connect the wallet you lend from.",
};

const PASSKEY_CTA: Record<Role, string> = {
  merchant: "Open your till with a passkey",
  customer: "Pay with a passkey",
  lender: "Lend with a passkey",
};

/** Asks the user to connect (browser wallet or demo wallet), then renders children with it. */
export function WalletGate({ role, children }: { role: Role; children: (w: Wallet) => ReactNode }) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsTrust, setNeedsTrust] = useState(false);

  async function useDemo() {
    setError(null);
    const w = demoWallet(role);
    try {
      await prepareDemoWallet(w, setBusy);
      rememberChoice(role, "demo");
      setWallet(w);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function usePasskey(mode: "new" | "existing") {
    setError(null);
    try {
      setBusy(mode === "new" ? "Creating your passkey wallet…" : "Waiting for your passkey…");
      const restored = mode === "new" ? await restorePasskeyWallet().catch(() => null) : null;
      const w = restored ?? (mode === "new" ? await createPasskeyWallet(`Tillfront ${role}`) : await connectExistingPasskey());
      rememberChoice(role, "passkey");
      setWallet(w);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(
        /NotAllowed|abort|cancel/i.test(msg)
          ? "Passkey request was cancelled."
          : /not supported|PublicKeyCredential/i.test(msg)
            ? "This browser can't create passkeys. Try another option."
            : explain(e),
      );
    } finally {
      setBusy(null);
    }
  }

  async function useExtension() {
    setError(null);
    try {
      setBusy("Waiting for your wallet…");
      const w = await connectExtension();
      setNeedsTrust(!(await hasTrustline(w.address)));
      setWallet(w);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function enableUsdc() {
    if (!wallet) return;
    setError(null);
    setBusy("Enabling USDC…");
    try {
      await addTrustline(wallet.address, async (x) => (await wallet.signTransaction(x)).signedTxXdr);
      setNeedsTrust(false);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    const choice = rememberedChoice(role);
    if (choice === "demo") void useDemo();
    if (choice === "passkey")
      void restorePasskeyWallet()
        .then((w) => w && setWallet(w))
        .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  function disconnect() {
    if (wallet?.kind === "passkey") void disconnectPasskey();
    rememberChoice(role, null);
    setWallet(null);
  }

  function resetDemo() {
    if (!confirm("Start over with a new demo wallet? The current test funds in it are left behind.")) return;
    forgetDemoWallet(role);
    rememberChoice(role, null);
    setWallet(null);
  }

  if (!wallet) {
    return (
      <div className="card gate">
        <p>{ROLE_TEXT[role]}</p>
        <div style={{ marginBottom: 12 }}>
          <button className="primary big" disabled={!!busy} onClick={() => usePasskey("new")}>
            {PASSKEY_CTA[role]}
          </button>
          <p className="muted small">
            Face ID, fingerprint or Windows Hello. No app, no seed phrase, no network fees.{" "}
            <button className="link" disabled={!!busy} onClick={() => usePasskey("existing")}>
              I already have a passkey wallet
            </button>
          </p>
        </div>
        <div className="row">
          <button disabled={!!busy} onClick={useExtension}>
            Use a browser wallet
          </button>
          <button disabled={!!busy} onClick={useDemo}>
            Try with a demo wallet
          </button>
        </div>
        <p className="muted small">
          Browser wallets: Varial (Freighter), LOBSTR, xBull and others, set to <b>Testnet</b>. The demo wallet is a
          throwaway testnet key stored in this browser.
        </p>
        {busy && <p className="muted">{busy}</p>}
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  return (
    <>
      <div className="walletbar">
        <span>
          {wallet.kind === "demo" ? "Demo wallet" : wallet.kind === "passkey" ? "Passkey wallet" : "Wallet"}{" "}
          <code title={wallet.address}>{shortAddr(wallet.address)}</code>
        </span>
        <span className="row">
          {wallet.kind === "demo" && (
            <button className="link" onClick={resetDemo}>
              new demo wallet
            </button>
          )}
          <button className="link" onClick={disconnect}>
            disconnect
          </button>
        </span>
      </div>
      {needsTrust ? (
        <div className="card">
          <p>This account can't hold USDC yet. Enable it once (a small testnet transaction).</p>
          <button className="primary" disabled={!!busy} onClick={enableUsdc}>
            Enable USDC
          </button>
          {busy && <p className="muted">{busy}</p>}
          {error && <p className="error">{error}</p>}
        </div>
      ) : (
        children(wallet)
      )}
    </>
  );
}

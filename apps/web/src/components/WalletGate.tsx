import { useEffect, useRef, useState, type ReactNode } from "react";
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
import {
  connectExistingPasskey,
  createPasskeyWallet,
  disconnectPasskey,
  PasskeyLoadError,
  restorePasskeyWallet,
  verifySponsoredWallet,
  WalletLookupIncomplete,
} from "../lib/passkey";
import { explain } from "../lib/contracts";
import { Dialog, CopyButton, Icon, SimpleHeader } from "./Workspace";
import { shortAddr } from "../lib/money";

export function WalletGate({
  role,
  children,
  guest,
}: {
  role: Role;
  children: (w: Wallet, account: ReactNode) => ReactNode;
  guest?: (connect: ReactNode) => ReactNode;
}) {
  const [step, setStep] = useState<"options" | "passkey" | "reload">("options");
  const [verifyAddress, setVerifyAddress] = useState<string | null>(null);
  const [showGate, setShowGate] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [resetting, setResetting] = useState(false);
  const started = useRef(false);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsTrust, setNeedsTrust] = useState(false);

  async function useDemo() {
    setError(null);
    setBusy("Connecting demo wallet…");
    try {
      const w = demoWallet(role);
      await prepareDemoWallet(w, setBusy);
      rememberChoice(role, "demo");
      setWallet(w);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function usePasskey(mode: "new" | "existing" | "verify") {
    setError(null);
    try {
      let w: Wallet;
      if (mode === "verify") {
        if (!verifyAddress) return;
        setBusy("Checking the wallet and requesting your passkey…");
        w = await verifySponsoredWallet(verifyAddress);
      } else {
        setVerifyAddress(null);
        setBusy(mode === "new" ? "Creating your passkey wallet…" : "Waiting for your passkey…");
        w = mode === "new" ? await createPasskeyWallet(`Tillfront ${role}`) : await connectExistingPasskey();
      }
      setVerifyAddress(null);
      localStorage.setItem("tillfront.passkey." + role, w.address);
      rememberChoice(role, "passkey");
      setWallet(w);
    } catch (e) {
      if (e instanceof WalletLookupIncomplete) {
        setVerifyAddress(e.address);
        return;
      }
      if (e instanceof PasskeyLoadError) {
        setStep("reload");
        return;
      }
      const msg = e instanceof Error ? e.message : String(e);
      setError(
        /NotAllowed|abort|cancel/i.test(msg)
          ? "Passkey request was cancelled."
          : /not supported|PublicKeyCredential/i.test(msg)
            ? "This browser can’t use passkeys. Try another option."
            : mode === "verify"
              ? "We couldn’t verify this wallet. Try again or open it in the browser where you created it."
              : explain(e),
      );
    } finally {
      setBusy(null);
    }
  }

  async function useExtension() {
    setError(null);
    try {
      // The wallet kit presents its own picker outside the native dialog.
      if (guest) setShowGate(false);
      setBusy("Waiting for your wallet…");
      const w = await connectExtension();
      setNeedsTrust(!(await hasTrustline(w.address)));
      setWallet(w);
    } catch (e) {
      if (guest) setShowGate(true);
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
    if (started.current) return;
    started.current = true;
    const choice = rememberedChoice(role);
    if (choice === "demo") void useDemo();
    if (choice === "passkey") {
      setBusy("Restoring your wallet…");
      void restorePasskeyWallet()
        .then((w) => {
          if (w && w.address === localStorage.getItem("tillfront.passkey." + role)) setWallet(w);
        })
        .catch(() => undefined)
        .finally(() => setBusy(null));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  function disconnect() {
    if (wallet?.kind === "passkey") void disconnectPasskey();
    setShowAccount(false);
    setNeedsTrust(false);
    setShowGate(false);
    setStep("options");
    setError(null);
    rememberChoice(role, null);
    setWallet(null);
  }

  function resetDemo() {
    setResetting(false);
    forgetDemoWallet(role);
    disconnect();
  }

  const status = (
    <>
      {busy && (
        <p className="small muted" role="status">
          <i className="spinner" /> {busy}
        </p>
      )}
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </>
  );

  if (!wallet) {
    const choices = (
      <div className="choices" key={step}>
        {step === "options" ? (
          <>
            <button
              className="primary big"
              disabled={!!busy}
              onClick={() => {
                setVerifyAddress(null);
                setStep("passkey");
                setError(null);
              }}
            >
              Continue with passkey <Icon name="arrow" />
            </button>
            <button className="big" disabled={!!busy} onClick={useExtension}>
              <Icon name="browser" />
              Connect browser wallet
            </button>
            <div className="or">or</div>
            <button className="plain demo-action" disabled={!!busy} onClick={useDemo}>
              <Icon name="demo" />
              Try a demo wallet
            </button>
            <small>Uses test funds and stays in this browser.</small>
            <details className="small">
              <summary>Supported wallets</summary>
              <p>Use Freighter, LOBSTR, xBull or another Stellar wallet set to Testnet.</p>
            </details>
          </>
        ) : (
          <>
            {step === "reload" ? (
              <>
                <p role="alert" className="muted">
                  Couldn’t load passkey sign-in. Check your connection and refresh the page to try again.
                </p>
                <button className="primary big" onClick={() => window.location.reload()}>
                  Refresh page
                </button>
              </>
            ) : verifyAddress ? (
              <>
                <p role="status" className="muted">
                  We couldn’t look up wallet {shortAddr(verifyAddress)}. If you recognize it, check its creation
                  record on Stellar and approve the same passkey again.
                </p>
                <button className="primary big" disabled={!!busy} onClick={() => usePasskey("verify")}>
                  Verify with Stellar
                </button>
                <button className="big" disabled={!!busy} onClick={() => usePasskey("existing")}>
                  Try another passkey
                </button>
              </>
            ) : (
              <>
                <p className="muted">
                  Use Face ID, your fingerprint or Windows Hello. Passkey transactions require a fee sponsor.
                </p>
                <button className="primary big" disabled={!!busy} onClick={() => usePasskey("existing")}>
                  Use existing passkey
                </button>
                <button className="big" disabled={!!busy} onClick={() => usePasskey("new")}>
                  Create a passkey
                </button>
              </>
            )}
            <button
              className="plain"
              disabled={!!busy}
              onClick={() => {
                setStep("options");
                setError(null);
              }}
            >
              <Icon name="back" />
              Other options
            </button>
          </>
        )}
        {status}
      </div>
    );
    if (guest)
      return guest(
        <>
          <button className="primary big" disabled={!!busy} onClick={() => setShowGate(true)}>
            {busy || "Connect wallet"} <Icon name="arrow" />
          </button>
          {showGate && (
            <Dialog
              title="Connect a lending wallet"
              busy={!!busy}
              close={() => {
                setShowGate(false);
                setStep("options");
                setError(null);
              }}
            >
              {choices}
            </Dialog>
          )}
        </>,
      );
    if (role === "customer") return choices;
    return (
      <>
        <SimpleHeader switchRole />
        <div className="entry">
          <div className="login">
            <img src="/till-wallet.svg" alt="" width="164" height="134" />
            <h1>Open your till</h1>
            <p className="muted">Connect a wallet to accept test USDC on Stellar.</p>
            {choices}
          </div>
        </div>
      </>
    );
  }

  const label =
    wallet.kind === "demo" ? "Demo wallet" : wallet.kind === "passkey" ? "Passkey wallet" : "Browser wallet";
  const account = (
    <>
      <button className="plain account" aria-label={"Manage " + label} onClick={() => setShowAccount(true)}>
        <span className="avatar">
          <Icon name="wallet" />
        </span>
        <span>
          {label}
          <small>{shortAddr(wallet.address)}</small>
        </span>
        <Icon name="next" />
      </button>
      {showAccount && (
        <Dialog
          title={resetting ? "New demo wallet" : label}
          close={() => {
            setShowAccount(false);
            setResetting(false);
          }}
        >
          {resetting ? (
            <div className="stack">
              <p>
                A new wallet leaves your current test funds behind. You won’t be able to recover this wallet from
                this browser.
              </p>
              <button onClick={() => setResetting(false)}>Cancel</button>
              <button className="primary" onClick={resetDemo}>
                Start over
              </button>
            </div>
          ) : (
            <>
              <p className="muted small">Stellar testnet</p>
              <code>{wallet.address}</code>
              <div className="stack">
                <CopyButton value={wallet.address} label="Copy address" />
                {wallet.kind === "demo" && <button onClick={() => setResetting(true)}>New demo wallet</button>}
                <button className="primary" onClick={disconnect}>
                  Disconnect wallet
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  );
  if (needsTrust) {
    const enable = (
      <div className="stack">
        <p>Enable USDC on this wallet with a one-time testnet transaction.</p>
        <button className="primary" disabled={!!busy} onClick={enableUsdc}>
          Enable USDC
        </button>
        <button disabled={!!busy} onClick={disconnect}>
          Disconnect wallet
        </button>
        {status}
      </div>
    );
    if (guest) return guest(enable);
    return (
      <>
        {role !== "customer" && <SimpleHeader />}
        <div className="till">{enable}</div>
      </>
    );
  }
  return children(wallet, account);
}

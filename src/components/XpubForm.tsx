import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { NETWORKS } from '../lib/networks';
import { SCRIPT_TYPES } from '../lib/scriptTypes';
import { describeOrigin } from '../lib/xpub';
import { detectSecret, SECRET_LABEL, type SecretKind } from '../lib/secrets';
import { accountName, nextAccount } from '../lib/trezor';
import { startScan, useScan, validateXpub } from '../state/scan';
import { useSettings } from '../state/settings';
import { scanAccount, startBatch, useAccounts } from '../state/trezor';
import { NetworkSelect } from './SettingsDialog';
import { Icon } from './ui';
import { PrivacyDialog } from './PrivacyDialog';
import { TrezorDialog } from './TrezorDialog';

/** BIP84 account keys of the public "abandon … about" test mnemonic — heavily reused by people testing wallets. */
const EXAMPLES = {
  main: 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs',
  test: 'vpub5Y6cjg78GGuNLsaPhmYsiw4gYX3HoQiRBiSwDaBXKUafCt9bNwWQiitDk5VZ5BVxYnQdwoTyXSs2JHRPAgjAvtbBrf8ZhDYe2jWAqvZVnsc',
};

export function XpubForm({ onOpenSettings, landing }: { onOpenSettings: () => void; landing: boolean }) {
  const [input, setInput] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [trezorOpen, setTrezorOpen] = useState(false);
  /** how many Trezor accounts the privacy confirmation is for, 0 for a single key */
  const [confirmAll, setConfirmAll] = useState(0);
  /** Set when a recovery phrase or private key was pasted or typed; the text itself is never kept. */
  const [blocked, setBlocked] = useState<SecretKind | null>(null);
  const network = useSettings((s) => s.network);
  const backend = useSettings((s) => s.backend);
  const setSettings = useSettings((s) => s.set);
  const phase = useScan((s) => s.phase);
  const busy = phase === 'scanning' || phase === 'connecting';
  const net = NETWORKS[network];

  const parsed = useMemo(() => (input.trim() ? validateXpub(input) : null), [input]);
  const x = parsed?.xpub ?? null;
  const mismatch = x ? (x.family === 'test') !== net.isTest : false;

  const { accounts, results, current, next } = useAccounts();
  const scanned = accounts.filter((a) => results[a.path]).length;
  const fromTrezor = x ? accounts.find((a) => a.xpub === x.key) : undefined;
  // During "Scan all", once the account in the field is done, the button moves on to the next one.
  const advance = !busy && fromTrezor && fromTrezor === current ? next : undefined;

  const changeInput = (value: string) => {
    const secret = detectSecret(value);
    if (secret) {
      setInput('');
      setBlocked(secret);
      return;
    }
    setInput(value);
    // Keep the warning while someone carries on typing words; drop it once a real key is in.
    if (validateXpub(value).xpub) setBlocked(null);
  };

  // "Next account" in the report starts the scan itself, so show that account's key here.
  useEffect(() => {
    if (current) changeInput(current.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.path]);

  const scan = () => {
    try {
      startScan(input);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const submit = () => {
    if (advance) return scanAccount(advance);
    if (!x || mismatch || busy) return;
    // Real addresses get looked up on a third-party server: make the user acknowledge that first.
    if (network === 'mainnet') {
      setConfirmAll(0);
      setConfirmOpen(true);
    } else scan();
  };

  /** Scans the Trezor accounts not scanned yet, one after another, after a single confirmation. */
  const scanAll = () => {
    const first = nextAccount(accounts, results);
    if (!first) return;
    changeInput(first.key);
    if (network === 'mainnet') {
      const left = accounts.length - scanned;
      setConfirmAll(left > 1 ? left : 0);
      setConfirmOpen(true);
    } else {
      startBatch();
      scanAccount(first);
    }
  };

  const facts: { label?: string; value: string; mono?: boolean; title?: string }[] = x
    ? [
        { value: `${x.prefix} · ${x.family === 'main' ? 'mainnet' : 'test network'}` },
        { label: 'origin', value: describeOrigin(x, net.coinType), mono: true },
        { label: 'fingerprint', value: x.fingerprint, mono: true },
        ...(x.hint ? [{ label: 'prefix suggests', value: SCRIPT_TYPES[x.hint].label }] : []),
        ...(x.depth !== 3
          ? [
              {
                label: 'depth',
                value: String(x.depth),
                title: "Most wallets export account-level keys at depth 3 (m/purpose'/coin'/account').",
              },
            ]
          : []),
      ]
    : [];

  return (
    <>
      <form
        className="xpub"
        data-landing={landing || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="xpub-bar" data-invalid={parsed?.error || mismatch ? true : undefined}>
          <span className="xpub-icon" aria-hidden>
            <Icon.key />
          </span>
          <input
            id="xpub"
            className="xpub-input"
            type="text"
            aria-label="Extended public key or descriptor"
            placeholder="Paste an xpub, zpub or descriptor"
            value={input}
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            enterKeyHint="go"
            onChange={(e) => changeInput(e.target.value)}
            onPaste={(e) => {
              // Stop a secret before it ever lands in the field.
              const secret = detectSecret(e.clipboardData.getData('text'));
              if (secret) {
                e.preventDefault();
                setInput('');
                setBlocked(secret);
              }
            }}
          />
          {input && !busy && (
            <button type="button" className="xpub-clear" aria-label="Clear" onClick={() => changeInput('')}>
              <Icon.x />
            </button>
          )}
          <button
            type="submit"
            className="btn btn-primary xpub-go"
            disabled={!advance && (!x || mismatch || busy)}
            title={advance ? `Scan ${accountName(advance)}` : undefined}
          >
            <span>{busy ? 'Scanning…' : advance ? 'Next account' : 'Scan'}</span>
            {!busy && <Icon.arrow />}
          </button>
        </div>

        <div className="xpub-under">
          <div className="xpub-meta" aria-live="polite">
            {parsed?.error && !blocked && <span className="input-error">{parsed.error}</span>}
            {x && !mismatch && (
              <span className="facts">
                {facts.map((f) => (
                  <span key={f.value + (f.label ?? '')} title={f.title}>
                    {f.label && <>{f.label} </>}
                    <b className={f.mono ? 'mono' : undefined}>{f.value}</b>
                  </span>
                ))}
              </span>
            )}
            {x && !mismatch && fromTrezor && (
              <span className="account-note">
                Trezor {accountName(fromTrezor)} · {scanned} of {accounts.length} scanned ·{' '}
                <button type="button" className="link-btn" onClick={() => setTrezorOpen(true)}>
                  All accounts
                </button>
              </span>
            )}
            {x && mismatch && (
              <span className="input-warn">
                <Icon.alert />
                {x.family === 'test' ? `This ${x.prefix} is a test-network key.` : `This ${x.prefix} is a mainnet key.`}
                {x.family === 'test' ? (
                  <NetworkSelect value={network} onChange={(n) => setSettings({ network: n })} />
                ) : (
                  <button type="button" className="btn btn-sm" onClick={() => setSettings({ network: 'mainnet' })}>
                    Switch to Mainnet
                  </button>
                )}
              </span>
            )}
            {blocked && (
              <div className="notice secret-warning" data-tone="danger" role="alert">
                <Icon.alert />
                <div>
                  <p>
                    <b>That looks like {SECRET_LABEL[blocked]}. It was removed and never left this page.</b>
                  </p>
                  <p>
                    Keyhole only needs your wallet’s <em>public</em> key (xpub, zpub, …), usually found under account details or
                    “export public key”. Never enter a recovery phrase or private key on a website. If you have before, move those
                    coins to a new wallet.
                  </p>
                </div>
                <button type="button" className="btn btn-icon" aria-label="Dismiss" onClick={() => setBlocked(null)}>
                  <Icon.x />
                </button>
              </div>
            )}
            {!input && !blocked && (
              <span className="xpub-links">
                <button
                  type="button"
                  className="link-quiet"
                  onClick={onOpenSettings}
                  title="Change network and data source"
                >
                  <span className="dot" data-test={net.isTest} />
                  {net.label} · {backend === 'esplora' ? 'mempool / Esplora' : 'Electrum'}
                </button>
                <button
                  type="button"
                  className="link-quiet"
                  onClick={() => changeInput(net.isTest ? EXAMPLES.test : EXAMPLES.main)}
                  title="The well-known “abandon … about” test wallet. Its addresses are reused by thousands of people."
                >
                  Try an example key
                </button>
                <button
                  type="button"
                  className="link-quiet"
                  onClick={() => setTrezorOpen(true)}
                  title="Read your accounts’ public keys from a Trezor hardware wallet, through Trezor Suite"
                >
                  Import from Trezor
                </button>
              </span>
            )}
          </div>
        </div>

        {landing && (
          <p className="xpub-warning" role="note">
            Never enter your private key or seed phrase on any website.
          </p>
        )}
      </form>

      <PrivacyDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        accounts={confirmAll}
        onConfirm={() => {
          setConfirmOpen(false);
          if (confirmAll) startBatch();
          scan();
        }}
        onOpenSettings={() => {
          setConfirmOpen(false);
          onOpenSettings();
        }}
      />

      <TrezorDialog open={trezorOpen} onOpenChange={setTrezorOpen} onKey={changeInput} onScanAll={scanAll} />
    </>
  );
}

import { useEffect, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { NETWORKS } from '../lib/networks';
import { SCRIPT_TYPES } from '../lib/scriptTypes';
import { readTrezorAccounts, TREZOR_BATCH } from '../lib/trezor';
import { useSettings } from '../state/settings';
import { addAccounts, useAccounts, type AccountResult } from '../state/trezor';
import { Icon } from './ui';

/** "12 used · 3 reused", toned by the worst finding */
function describe(r: AccountResult) {
  const tone = r.danger ? 'danger' : r.reused ? 'warn' : r.used ? 'ok' : 'empty';
  const parts = r.used
    ? [`${r.used} used`, r.reused ? `${r.reused} reused` : '', r.danger ? `${r.danger} in danger` : ''].filter(Boolean)
    : ['No activity'];
  return { tone, text: parts.join(' · ') };
}

/**
 * Reads the account keys of a Trezor (through Trezor Suite) in one request. The user scans them all,
 * one after another, or loads the one they pick into the key input. The keys stay here for the
 * session, so neither needs a new approval, and scanned accounts show what their scan found.
 */
export function TrezorDialog({
  open,
  onOpenChange,
  onKey,
  onScanAll,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onKey: (key: string) => void;
  /** scans every account not scanned yet, one after another */
  onScanAll: () => void;
}) {
  const network = useSettings((s) => s.network);
  const { accounts, results, current } = useAccounts();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const numbers = [...new Set(accounts.map((a) => a.account))];
  const nextNumber = numbers.length ? numbers[numbers.length - 1] + 1 : 1;
  const scanned = accounts.filter((a) => results[a.path]).length;
  const left = accounts.length - scanned;

  const readMore = async () => {
    setBusy(true);
    setError(null);
    try {
      const more = await readTrezorAccounts(NETWORKS[network], nextNumber);
      if (more) addAccounts(network, more);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="backdrop" />
        <Dialog.Popup className="dialog dialog-narrow">
          <div className="dialog-head">
            <div>
              <Dialog.Title className="dialog-title">Import from Trezor</Dialog.Title>
              <Dialog.Description className="dialog-desc">
                {!numbers.length
                  ? `Reads the public keys of accounts #1–${TREZOR_BATCH} of every account type in one request.`
                  : scanned
                    ? `${scanned} of ${accounts.length} accounts scanned. ${left ? 'Scan the rest one after another, or pick one.' : 'Pick one to load it again.'}`
                    : 'Scan them all one after another, or pick one. The keys stay on this page, so the Trezor is not asked again.'}
              </Dialog.Description>
            </div>
            <Dialog.Close className="btn btn-icon" aria-label="Close">
              <Icon.x />
            </Dialog.Close>
          </div>

          <div className="dialog-body privacy-body">
            {numbers.length === 0 && (
              <div className="notice" data-tone="ok">
                <Icon.shield />
                <span>
                  Trezor Suite asks you to approve sharing these public keys. Nothing else leaves the device, and nothing
                  is looked up until you scan.
                </span>
              </div>
            )}
            {numbers.map((n) => (
              <div key={n} className="field">
                <span className="field-title">Account #{n}</span>
                <div className="preset-grid">
                  {accounts
                    .filter((a) => a.account === n)
                    .map((a) => {
                      const r = results[a.path] && describe(results[a.path]);
                      return (
                        <button
                          key={a.path}
                          type="button"
                          className="preset-card"
                          data-on={a === current || undefined}
                          title={a.key}
                          onClick={() => {
                            onKey(a.key);
                            onOpenChange(false);
                          }}
                        >
                          <span className="preset-title">{SCRIPT_TYPES[a.type].label}</span>
                          <span className="preset-sub mono">{a.path}</span>
                          {r && (
                            <span className="account-result" data-tone={r.tone}>
                              <Icon.check /> {r.text}
                            </span>
                          )}
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
            {error && (
              <div className="notice" data-tone="danger" role="alert">
                <Icon.alert />
                <span>{error}</span>
              </div>
            )}
          </div>

          <div className="dialog-foot">
            <Dialog.Close className="btn btn-ghost">{numbers.length ? 'Close' : 'Cancel'}</Dialog.Close>
            <div className="grp">
              <button type="button" className={left ? 'btn' : 'btn btn-primary'} disabled={busy} onClick={readMore}>
                {busy
                  ? 'Waiting for Trezor…'
                  : numbers.length
                    ? `Read accounts #${nextNumber}–${nextNumber + TREZOR_BATCH - 1}`
                    : 'Read accounts'}
              </button>
              {left > 0 && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => {
                    onOpenChange(false);
                    onScanAll();
                  }}
                >
                  {scanned ? `Scan the remaining ${left}` : `Scan all ${left} accounts`}
                </button>
              )}
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

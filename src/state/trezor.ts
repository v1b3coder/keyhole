import { create } from 'zustand';
import { toast } from 'sonner';
import type { NetworkId } from '../lib/networks';
import { analyzeAll, summarize } from '../lib/report';
import { nextAccount, type TrezorAccount } from '../lib/trezor';
import { parseXpub } from '../lib/xpub';
import { startScan, useScan, type Phase } from './scan';
import { useSettings } from './settings';

export interface ImportedAccount extends TrezorAccount {
  /** canonical xpub/tpub, to recognise scans of this account */
  xpub: string;
}

/** What the latest finished scan of an account found. */
export interface AccountResult {
  used: number;
  reused: number;
  danger: number;
}

interface TrezorState {
  /** keys differ per network, so they only count for the network they were read on */
  network: NetworkId | null;
  /** every account read so far, in Suite's order */
  accounts: ImportedAccount[];
  /** by account path */
  results: Record<string, AccountResult>;
  /** "Scan all" was confirmed: each finished account offers the next one without asking again */
  batch: boolean;
}

export const useTrezor = create<TrezorState>()(() => ({ network: null, accounts: [], results: {}, batch: false }));

/** Keeps accounts read from the Trezor. Reading on another network starts over. */
export function addAccounts(network: NetworkId, read: TrezorAccount[]) {
  const s = useTrezor.getState();
  const same = s.network === network;
  useTrezor.setState({
    network,
    accounts: [...(same ? s.accounts : []), ...read.map((a) => ({ ...a, xpub: parseXpub(a.key).key }))],
    results: same ? s.results : {},
    // a confirmed "Scan all" covered the accounts listed back then, not new ones
    batch: false,
  });
}

export function startBatch() {
  useTrezor.setState({ batch: true });
}

export function scanAccount(a: TrezorAccount) {
  try {
    startScan(a.key);
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e));
  }
}

const NONE: ImportedAccount[] = [];
const FINISHED: Phase[] = ['done', 'stopped', 'error'];

/**
 * The accounts read on the current network, the one the current scan is for, and, during "Scan
 * all", the one to scan next once that scan has finished.
 */
export function useAccounts() {
  const network = useSettings((s) => s.network);
  const { network: readOn, accounts, results, batch } = useTrezor();
  const xpub = useScan((s) => s.xpub);
  const phase = useScan((s) => s.phase);
  const list = readOn === network ? accounts : NONE;
  const current = xpub ? list.find((a) => a.xpub === xpub.key) : undefined;
  const next = batch && current && FINISHED.includes(phase) ? nextAccount(list, results, current.path) : undefined;
  return { accounts: list, results, current, next };
}

// Remember what each finished scan of an imported account found, and end "Scan all" on a reset.
useScan.subscribe((s, prev) => {
  if (!s.xpub && prev.xpub) useTrezor.setState({ batch: false });
  if (s.phase !== 'done' || prev.phase === 'done') return;
  const t = useTrezor.getState();
  const account = t.network === s.network ? t.accounts.find((a) => a.xpub === s.xpub?.key) : undefined;
  if (!account) return;
  const rows = analyzeAll(s.found, { taprootExposed: useSettings.getState().taprootExposed });
  const { used, reused, danger } = summarize(rows, Object.values(s.branches));
  useTrezor.setState({ results: { ...t.results, [account.path]: { used, reused, danger } } });
});

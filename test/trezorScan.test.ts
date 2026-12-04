import { beforeEach, describe, expect, it } from 'vitest';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync } from '@scure/bip39';
import { EMPTY_STATS, type AddressStats } from '../src/lib/backends/types';
import { Deriver } from '../src/lib/derive';
import { NETWORKS, type NetworkId } from '../src/lib/networks';
import type { FoundAddress } from '../src/lib/scanner';
import { accountName, nextAccount, trezorPath, type TrezorAccount, type TrezorAccountType } from '../src/lib/trezor';
import { parseXpub } from '../src/lib/xpub';
import { resetScan, useScan } from '../src/state/scan';
import { addAccounts, startBatch, useTrezor } from '../src/state/trezor';

const root = HDKey.fromMasterSeed(mnemonicToSeedSync('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'));
/** an account as readTrezorAccounts returns it, with the SLIP-132-less xpub as key */
const account = (type: TrezorAccountType, n: number): TrezorAccount => {
  const path = trezorPath(NETWORKS.mainnet, type, n);
  return { type, account: n, path, key: root.derive(path).publicExtendedKey };
};
const read = [1, 2].flatMap((n) => (['p2wpkh', 'p2tr'] as const).map((t) => account(t, n)));
const [ns1, tr1, ns2, tr2] = read;

const found = (a: TrezorAccount, index: number, stats: Partial<AddressStats>): FoundAddress => ({
  ...new Deriver(root.derive(a.path), NETWORKS.mainnet.btc).derive('p2wpkh', [0], index),
  branchId: 'p2wpkh:0',
  stats: { ...EMPTY_STATS, txCount: 1, fundedTxoCount: 1, ...stats },
});

/** walks the scan store through a scan of `key` on `network` that finds `rows` */
function scan(key: string, rows: FoundAddress[] = [], network: NetworkId = 'mainnet') {
  useScan.setState({ xpub: parseXpub(key), network, phase: 'scanning', found: [], branches: {} });
  useScan.setState({ phase: 'done', found: rows });
}

beforeEach(() => {
  resetScan();
  useTrezor.setState({ network: null, accounts: [], results: {}, batch: false });
});

describe('Scan all: account order', () => {
  it('starts with the first account not scanned yet', () => {
    expect(nextAccount(read, {})).toBe(ns1);
    expect(nextAccount(read, { [ns1.path]: true })).toBe(tr1);
  });

  it('moves on in Suite’s order, skips scanned accounts and wraps around', () => {
    expect(nextAccount(read, {}, ns1.path)).toBe(tr1);
    expect(nextAccount(read, { [tr1.path]: true }, ns1.path)).toBe(ns2);
    expect(nextAccount(read, { [ns1.path]: true }, tr2.path)).toBe(tr1);
  });

  it('ends when every other account was scanned', () => {
    const all = Object.fromEntries(read.map((a) => [a.path, true]));
    expect(nextAccount(read, all)).toBeUndefined();
    expect(nextAccount(read, { ...all, [tr2.path]: undefined }, tr2.path)).toBeUndefined();
  });

  it('names accounts as Suite does', () => {
    expect(accountName(tr2)).toBe('Taproot #2');
  });
});

describe('Scan all: imported accounts', () => {
  it('keeps every batch read on one network and starts over on another', () => {
    addAccounts('mainnet', read.slice(0, 2));
    addAccounts('mainnet', read.slice(2));
    const s = useTrezor.getState();
    expect(s.accounts.map((a) => a.path)).toEqual(read.map((a) => a.path));
    expect(s.accounts[0].xpub).toBe(parseXpub(ns1.key).key);

    useTrezor.setState({ results: { [ns1.path]: { used: 1, reused: 0, danger: 0 } }, batch: true });
    addAccounts('testnet4', [account('p2wpkh', 1)]);
    expect(useTrezor.getState()).toMatchObject({ network: 'testnet4', results: {}, batch: false });
    expect(useTrezor.getState().accounts).toHaveLength(1);
  });

  it('records what the scan of an imported account found', () => {
    addAccounts('mainnet', read);
    scan(tr1.key, [found(tr1, 0, { txCount: 4, fundedTxoCount: 2, spentTxoCount: 2 }), found(tr1, 1, { balance: 1000 })]);
    scan(ns2.key);
    expect(useTrezor.getState().results).toEqual({
      [tr1.path]: { used: 2, reused: 1, danger: 0 },
      [ns2.path]: { used: 0, reused: 0, danger: 0 },
    });
  });

  it('ignores scans of other keys and of other networks', () => {
    addAccounts('mainnet', read);
    scan(root.derive("m/84'/0'/5'").publicExtendedKey);
    scan(ns1.key, [], 'testnet4');
    expect(useTrezor.getState().results).toEqual({});
  });

  it('keeps Scan all running from one account to the next, and ends it on a reset', () => {
    addAccounts('mainnet', read);
    startBatch();
    scan(ns1.key);
    scan(tr1.key);
    expect(useTrezor.getState().batch).toBe(true);
    resetScan();
    expect(useTrezor.getState().batch).toBe(false);
  });
});

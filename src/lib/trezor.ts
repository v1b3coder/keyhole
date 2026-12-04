import type { NetworkDef } from './networks';
import { SCRIPT_TYPES, type ScriptType } from './scriptTypes';

/** The single-key account types Trezor Suite creates, in Suite's order. */
export const TREZOR_ACCOUNTS = [
  { type: 'p2wpkh', purpose: 84, scriptType: 'SPENDWITNESS' },
  { type: 'p2tr', purpose: 86, scriptType: 'SPENDTAPROOT' },
  { type: 'p2sh-p2wpkh', purpose: 49, scriptType: 'SPENDP2SHWITNESS' },
  { type: 'p2pkh', purpose: 44, scriptType: 'SPENDADDRESS' },
] as const satisfies readonly { type: ScriptType; purpose: number; scriptType: string }[];

export type TrezorAccountType = (typeof TREZOR_ACCOUNTS)[number]['type'];

/** Account numbers read per request. Suite shows all their keys on one approval screen. */
export const TREZOR_BATCH = 3;

export interface TrezorAccount {
  type: TrezorAccountType;
  /** 1-based, as Trezor Suite numbers accounts */
  account: number;
  path: string;
  /** descriptor with key origin, or the SLIP-132 key on devices without descriptors */
  key: string;
}

/** Account path for Suite's 1-based account number, e.g. Native SegWit #1 → m/84'/0'/0' */
export const trezorPath = (net: NetworkDef, type: TrezorAccountType, account: number) =>
  `m/${TREZOR_ACCOUNTS.find((a) => a.type === type)!.purpose}'/${net.coinType}'/${account - 1}'`;

/** The account's name in Trezor Suite, e.g. "Taproot #2". */
export const accountName = (a: Pick<TrezorAccount, 'type' | 'account'>) => `${SCRIPT_TYPES[a.type].label} #${a.account}`;

/**
 * The account to scan after the one at path `after`: the first one that follows it in Suite's order
 * and has not been scanned yet, wrapping around to the start. Without `after`, the first one not
 * scanned yet.
 */
export function nextAccount<T extends { path: string }>(
  accounts: readonly T[],
  scanned: Readonly<Record<string, unknown>>,
  after?: string,
): T | undefined {
  const i = accounts.findIndex((a) => a.path === after);
  return [...accounts.slice(i + 1), ...accounts.slice(0, i + 1)].find((a) => a.path !== after && !scanned[a.path]);
}

type Connect = (typeof import('@trezor/connect-web'))['default'];
let connect: Promise<Connect> | null = null;

/**
 * Trezor Connect is loaded on first use, so nothing Trezor-related is fetched or contacted before
 * the user asks for it. Connect 10 hands the request to Trezor Suite: the desktop app over a local
 * WebSocket when it runs, otherwise a Suite Web popup.
 */
function loadConnect(): Promise<Connect> {
  connect ??= import('@trezor/connect-web')
    .then(async ({ default: TrezorConnect }) => {
      await TrezorConnect.init({
        manifest: {
          appName: 'Keyhole',
          appUrl: 'https://github.com/callebtc/keyhole',
          // Connect asks integrators for a contact; the project's issue tracker is the public one
          email: 'https://github.com/callebtc/keyhole/issues',
        },
      });
      return TrezorConnect;
    })
    .catch((e) => {
      connect = null;
      throw e;
    });
  return connect;
}

/** Text for a failed Connect call, or null when the user cancelled it in Trezor Suite. */
function explain({ code, message }: { code: string; message: string }): string | null {
  if (code === 'Method_Cancel' || code === 'Method_Interrupted') return null;
  if (message === 'popup-blocked') return 'The browser blocked the Trezor Suite window. Allow pop-ups for this site and try again.';
  if (code === 'Handshake_Error' || message === 'handshake failed') {
    return 'Trezor Suite did not connect. Allow pop-ups and third-party storage for suite.trezor.io, or open the Trezor Suite app, then try again.';
  }
  return message || code;
}

/**
 * Reads the public keys of every account type for accounts `first`…`first + count - 1` in one
 * request, so Trezor Suite asks for one approval. Keys are output descriptors with key origin, e.g.
 * wpkh([fingerprint/84h/0h/0h]xpub…/<0;1>/*)#checksum. Returns null if the user cancelled. Only
 * public keys leave the device, and nothing is looked up on a server.
 */
export async function readTrezorAccounts(net: NetworkDef, first = 1, count = TREZOR_BATCH): Promise<TrezorAccount[] | null> {
  const TrezorConnect = await loadConnect();
  const wanted = Array.from({ length: count }, (_, i) => first + i).flatMap((account) =>
    TREZOR_ACCOUNTS.map((a) => ({ type: a.type, account, path: trezorPath(net, a.type, account), scriptType: a.scriptType })),
  );
  const coin: 'btc' | 'test' | 'regtest' = net.id === 'regtest' ? 'regtest' : net.isTest ? 'test' : 'btc';
  const res = await TrezorConnect.getPublicKey({
    bundle: wanted.map(({ path, scriptType }) => ({ path, coin, scriptType })),
  });
  if (!res.success) {
    const reason = explain(res.error);
    if (reason) throw new Error(reason);
    return null;
  }
  return wanted.map(({ type, account, path }, i) => ({
    type,
    account,
    path,
    key: res.payload[i].descriptor ?? res.payload[i].displayablePublicKey,
  }));
}

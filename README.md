# Keyhole

**Check your Bitcoin wallet for address reuse and exposed public keys.**

**→ [callebtc.github.io/keyhole](https://callebtc.github.io/keyhole/)**

Paste an extended public key. Keyhole derives addresses for every common script type, checks which
ones were ever used, and flags the coins that sit behind a public key that is already on-chain.
It runs entirely in your browser and never asks for private keys or seeds.

## Why it matters

Most Bitcoin addresses commit to a *hash* of a public key. The key itself only appears on-chain when
coins are spent from the address. Some output types publish the key immediately:

| Exposed | Script types |
| --- | --- |
| As soon as coins arrive | P2PK (bare pay-to-pubkey), P2TR (Taproot, which contains a tweaked key) |
| Once the address is spent from | P2PKH, P2SH-P2WPKH, P2WPKH |

Reusing an address links your payments together. Worse, if you spend from an address and later
receive to it again, the new coins sit behind a public key that is already public. That is the
property a future quantum attacker would need.

Keyhole marks every address that ever held funds:

| Status | Meaning |
| --- | --- |
| **In danger** | Still funded, and its public key is already on-chain (spent from, P2PK, or Taproot) |
| **Reused · funded** | Received several times and still funded; the next spend reveals the key for what's left |
| **Reused** | Received more than once, now empty |
| **Clean** | Used once |

For every exposed address you can copy the public key. When a scan finishes, a report opens, and you
can export it as Markdown, CSV or JSON.

## Features

- **Keys:** xpub, ypub, zpub, tpub, upub, vpub (SLIP-132), and single-key descriptors with key origin
  such as `wpkh([fp/84h/0h/0h]xpub…/0/*)`. Private keys are rejected.
- **Trezor:** read all account keys from a Trezor with one approval, then scan them one after another (see below).
- **Script types:** P2WPKH (BIP84), P2TR (BIP86), P2SH-P2WPKH (BIP49), P2PKH (BIP44), bare P2PK, plus
  optional uncompressed P2PKH / P2PK for very old wallets. Every type is derived from the same keys,
  so coins sent to any format are found.
- **Paths and gap limit:** `0/*` (receive) and `1/*` (change) by default. A path stops after 10
  unused addresses in a row. **Keep scanning** raises the gap (up to 500) or adds paths (`*`, `2/*`,
  `0/0/*` sub-wallets, or any custom template) and resumes where each path stopped.
- **Networks:** Mainnet, Testnet3, Testnet4, Signet, Mutinynet, Regtest. Every scan checks the
  server's genesis block, so a server on the wrong network is reported instead of looking like an
  empty wallet.
- **Backends:** mempool.space / Esplora REST, or Electrum (see below). Lookups go by script hash,
  so bare P2PK outputs are found too.

## Privacy

Your key never leaves the browser, but **every derived address is sent to the server you choose**.
That server can see that the addresses belong together, which reveals your wallet's history and
balance, and it sees the IP address the requests come from. Before a mainnet scan, Keyhole asks you
to confirm that you understand this.

- Use a **VPN or Tor** while scanning. Your IP address can often be linked to your real identity.
- Best: point Keyhole at **your own** mempool or Electrum server (Umbrel, Start9, your own node).

## Import from a Trezor

**Import from Trezor** reads your Trezor's account keys with [Trezor Connect](https://connect.trezor.io/10/)
10: Native SegWit, Taproot, Nested SegWit and Legacy, accounts #1–3, in one request. Trezor Suite asks
you to approve it once, in the desktop app when it is running or in a Suite Web pop-up otherwise. Pick
an account to load its output descriptor, for example `wpkh([fingerprint/84h/0h/0h]xpub…/<0;1>/*)#checksum`,
and scan it. The keys stay on the page, so switching accounts needs no new approval; later accounts are
read in further batches of three.

**Scan all** goes through the accounts one after another. On mainnet it asks once for all of them, and
warns that scanning them together also tells the server they belong to one wallet. After each account,
the report and the Scan button offer **Next account**. The account list marks each scanned account with
what its scan found, so you can see what is left and return to any account.

Connect is only loaded when you click the button, so until then the page contacts nothing
Trezor-related. Only public keys leave the device, and each scan queries the server you chose, exactly
as for a pasted key. The Suite Web pop-up needs pop-ups and third-party storage allowed for
`suite.trezor.io`.

## Backends

**mempool.space / Esplora.** Any mempool or Esplora REST API that allows browser requests (CORS),
for example `https://mempool.space/api`, `https://blockstream.info/api`, or your own instance.
Public servers rate-limit hard, so Keyhole backs off and adapts its parallelism automatically. Keep
"Parallel requests" at 2–3 for mempool.space.

**Electrum.** Much faster than public REST APIs. Browsers can't open TCP sockets, so:

- On the **hosted site** (GitHub Pages) only servers that speak Electrum over WebSocket work,
  entered as a `wss://host:port` address (for example `wss://blackie.c3-soft.com:57004`).
- When you **run Keyhole yourself**, the dev and preview servers include a small same-origin
  WebSocket→TCP/TLS bridge, so any `host:port` Electrum server works, including your own node.

Public Electrum servers that were checked to work when running locally:

| Network | Servers |
| --- | --- |
| Mainnet | `electrum.blockstream.info:50002`, `electrum.emzy.de:50002`, `fulcrum.sethforprivacy.com:50002`, `bitcoin.lu.ke:50002`, `electrum.bitaroo.net:50002`, `wss://blackie.c3-soft.com:57004` |
| Testnet3 | `electrum.blockstream.info:60002`, `testnet.aranguren.org:51002`, `blackie.c3-soft.com:57006` |
| Testnet4 | `mempool.space:40002` |
| Signet | `mempool.space:60602` |
| Mutinynet | `electrum.mutinynet.com:50002` |

## Run it yourself

Requires Node.js 22.12 or newer (CI uses Node 24).

```bash
git clone https://github.com/callebtc/keyhole.git
cd keyhole
npm install
npm run dev        # http://localhost:5199, with the Electrum bridge
```

Production build with the bridge: `npm run build && npm run preview`.

To build the static site the way GitHub Pages does (no bridge, served under `/keyhole/`):

```bash
VITE_ELECTRUM_BRIDGE=off BASE_PATH=/keyhole/ npm run build
```

## Tests

```bash
npm run typecheck
npm test                                       # derivation vectors, parsing, risk rules, gap/resume logic
LIVE=1 npx vitest run test/scan.live.test.ts   # end-to-end scans against public servers on every network
```

Live tests hit public servers and are skipped unless `LIVE=1` is set.

To try **Import from Trezor** without a device, run [trezor-user-env](https://github.com/trezor/trezor-user-env)
(Trezor's emulator and Bridge), load a seed and start the Bridge from its dashboard at
http://localhost:9002. The Suite Web pop-up then finds the emulator; Suite warns that the emulator's
firmware hash check failed, which is expected.

## Project

- `src/lib`: key parsing, derivation, backends, scanner and report logic (no React)
- `src/state`: zustand stores for settings and the running scan
- `src/components`: UI
- `server/electrumBridge.ts`: the WebSocket→TCP bridge used by the dev and preview servers
- `.github/workflows`: CI on every push and pull request; deploy to GitHub Pages from `main`

Contributors and coding agents: read [AGENTS.md](AGENTS.md) first.

## License

[MIT](LICENSE)

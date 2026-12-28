# Real ML-DSA-65 Transaction Signatures Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace fake Dilithium theater in Quantum Genesis Node core with real FIPS 204 ML-DSA-65 transaction signatures (canonical message, address bind, maxFee bound, single verify path).

**Architecture:** Thin crypto modules (`mlDsa`, `txMessage`, `verifyTx`) wrap `@noble/post-quantum`. Wallet signs canonical SHA3-256 digests with ML-DSA-65; blockchain and consensus both call `verifyTransactionSignature`. Block attestations stay honestly labeled `hash-v0`.

**Tech Stack:** Node ≥20, CommonJS app, Jest, `@noble/post-quantum@0.6.1` (`ml_dsa65`), existing `bip39` + Node `crypto` (sha3-256).

**Spec:** `docs/superpowers/specs/2026-07-18-ml-dsa-dilithium-design.md`

**Note:** This tree may not be a git repository. Treat commit steps as optional: if `git rev-parse` fails, skip commits and continue.

---

## File map

| Path | Responsibility |
|------|----------------|
| `src/crypto/mlDsa.js` | **Create** — noble load, keygen, sign, verify, address, hex, size limits |
| `src/crypto/txMessage.js` | **Create** — canonical sorted JSON + message hash |
| `src/crypto/verifyTx.js` | **Create** — sole verification entry point |
| `src/wallet/QuantumWallet.js` | **Modify** — real keys, sign with `maxFee`, structured `quantumProof` |
| `src/blockchain/QuantumBlockchain.js` | **Modify** — fee ≤ maxFee, call `verifyTx` |
| `src/consensus/QuantumConsensus.js` | **Modify** — algorithm name + delegate verify; honest block labels |
| `config/genesis.mainnet.json` | **Modify** — algorithm string for txs |
| `package.json` | **Modify** — add dependency |
| `tests/ml-dsa.test.js` | **Create** |
| `tests/tx-verify.test.js` | **Create** |
| `tests/quantum.test.js` | **Modify** if needed |
| `README.md` | **Modify** — honest PQ claims |
| `docs/SECURITY-ML-DSA.md` | **Create** — short threat model |

---

### Task 1: Install dependency + ML-DSA module skeleton

**Files:**
- Modify: `package.json`
- Create: `src/crypto/mlDsa.js`
- Create: `tests/ml-dsa.test.js`

- [ ] **Step 1: Install package**

```bash
cd /home/dert/Projects/quantum-blockchain-Genesis-main
npm install @noble/post-quantum@0.6.1
```

Expected: `package.json` / lockfile include `@noble/post-quantum`.

- [ ] **Step 2: Write failing tests for keygen/sign/address**

Create `tests/ml-dsa.test.js`:

```js
const {
  ready,
  ALGORITHM,
  seedFromMnemonic,
  generateKeypairFromSeed,
  sign,
  verify,
  publicKeyToAddress,
  toHex,
  fromHex,
  SIZE,
} = require('../src/crypto/mlDsa');

describe('mlDsa ML-DSA-65', () => {
  beforeAll(async () => {
    await ready;
  });

  test('exports algorithm name', () => {
    expect(ALGORITHM).toBe('ML-DSA-65');
  });

  test('deterministic keygen from fixed seed', () => {
    const seed = new Uint8Array(32).fill(7);
    const a = generateKeypairFromSeed(seed);
    const b = generateKeypairFromSeed(seed);
    expect(toHex(a.publicKey)).toBe(toHex(b.publicKey));
    expect(a.publicKey.length).toBe(SIZE.publicKey);
    expect(a.secretKey.length).toBe(SIZE.secretKey);
  });

  test('sign/verify roundtrip', () => {
    const { publicKey, secretKey } = generateKeypairFromSeed(new Uint8Array(32).fill(1));
    const msg = new TextEncoder().encode('QuantumGenesis-tx-v1');
    const sig = sign(secretKey, msg);
    expect(sig.length).toBe(SIZE.signature);
    expect(verify(publicKey, msg, sig)).toBe(true);
  });

  test('tampered message fails verify', () => {
    const { publicKey, secretKey } = generateKeypairFromSeed(new Uint8Array(32).fill(2));
    const msg = new TextEncoder().encode('hello');
    const sig = sign(secretKey, msg);
    expect(verify(publicKey, new TextEncoder().encode('hallo'), sig)).toBe(false);
  });

  test('address format qb1 + 39 hex', () => {
    const { publicKey } = generateKeypairFromSeed(new Uint8Array(32).fill(3));
    const addr = publicKeyToAddress(publicKey);
    expect(addr).toMatch(/^qb1[0-9a-f]{39}$/);
  });

  test('seedFromMnemonic is deterministic 32 bytes', () => {
    const phrase =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const s1 = seedFromMnemonic(phrase);
    const s2 = seedFromMnemonic(phrase);
    expect(s1).toHaveLength(32);
    expect(toHex(s1)).toBe(toHex(s2));
  });
});
```

- [ ] **Step 3: Run tests — expect FAIL (module missing)**

```bash
cd /home/dert/Projects/quantum-blockchain-Genesis-main
npx jest tests/ml-dsa.test.js --verbose
```

Expected: FAIL cannot find module `../src/crypto/mlDsa`

- [ ] **Step 4: Implement `src/crypto/mlDsa.js`**

```js
'use strict';

const crypto = require('crypto');
const bip39 = require('bip39');

const ALGORITHM = 'ML-DSA-65';
const DOMAIN_SEED = 'quantum-genesis-mldsa-v1';

/** FIPS 204 ML-DSA-65 sizes (bytes) — from noble ml_dsa65.lengths */
const SIZE = Object.freeze({
  publicKey: 1952,
  secretKey: 4032,
  seed: 32,
  signature: 3309,
});

let ml_dsa65 = null;
let shake256 = null;

const ready = (async () => {
  const dsa = await import('@noble/post-quantum/ml-dsa.js');
  const hashes = await import('@noble/hashes/sha3.js');
  ml_dsa65 = dsa.ml_dsa65;
  shake256 = hashes.shake256;
})();

function assertReady() {
  if (!ml_dsa65 || !shake256) {
    throw new Error('mlDsa not initialized — await require("./mlDsa").ready first');
  }
}

function toHex(u8) {
  return Buffer.from(u8).toString('hex');
}

function fromHex(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error('Invalid hex');
  }
  return new Uint8Array(Buffer.from(hex, 'hex'));
}

function seedFromMnemonic(seedPhrase) {
  assertReady();
  if (!bip39.validateMnemonic(seedPhrase)) {
    throw new Error('Invalid seed phrase');
  }
  const bipSeed = bip39.mnemonicToSeedSync(seedPhrase);
  const input = Buffer.concat([bipSeed, Buffer.from(DOMAIN_SEED, 'utf8')]);
  return shake256(input, { dkLen: 32 });
}

function generateKeypairFromSeed(seed32) {
  assertReady();
  const seed = seed32 instanceof Uint8Array ? seed32 : new Uint8Array(seed32);
  if (seed.length !== SIZE.seed) {
    throw new Error(`seed must be ${SIZE.seed} bytes`);
  }
  return ml_dsa65.keygen(seed);
}

function generateKeypair() {
  assertReady();
  return ml_dsa65.keygen();
}

/** sign(secretKey, message) — message is raw bytes to sign (we sign 32-byte hashes) */
function sign(secretKey, message) {
  assertReady();
  const sk = secretKey instanceof Uint8Array ? secretKey : fromHex(secretKey);
  const msg = message instanceof Uint8Array ? message : new Uint8Array(message);
  return ml_dsa65.sign(msg, sk);
}

/** verify(publicKey, message, signature) */
function verify(publicKey, message, signature) {
  assertReady();
  try {
    const pk = publicKey instanceof Uint8Array ? publicKey : fromHex(publicKey);
    const msg = message instanceof Uint8Array ? message : new Uint8Array(message);
    const sig = signature instanceof Uint8Array ? signature : fromHex(signature);
    if (pk.length !== SIZE.publicKey || sig.length !== SIZE.signature) return false;
    return ml_dsa65.verify(sig, msg, pk);
  } catch {
    return false;
  }
}

function publicKeyToAddress(publicKey) {
  const pk = publicKey instanceof Uint8Array ? publicKey : fromHex(publicKey);
  const hash = crypto.createHash('sha3-256').update(Buffer.from(pk)).digest('hex');
  return 'qb1' + hash.substring(0, 39);
}

module.exports = {
  ready,
  ALGORITHM,
  SIZE,
  seedFromMnemonic,
  generateKeypairFromSeed,
  generateKeypair,
  sign,
  verify,
  publicKeyToAddress,
  toHex,
  fromHex,
};
```

- [ ] **Step 5: Run tests — expect PASS**

```bash
npx jest tests/ml-dsa.test.js --verbose
```

Expected: all tests PASS.

- [ ] **Step 6: Commit (optional)**

```bash
git add package.json package-lock.json src/crypto/mlDsa.js tests/ml-dsa.test.js
git commit -m "feat(crypto): add ML-DSA-65 module via @noble/post-quantum"
```

---

### Task 2: Canonical transaction message encoder

**Files:**
- Create: `src/crypto/txMessage.js`
- Create: `tests/tx-verify.test.js` (message section first; expand in Task 3)

- [ ] **Step 1: Write failing tests for canonical encoding**

Create `tests/tx-verify.test.js` with this initial suite (more tests in Task 3):

```js
const { ready } = require('../src/crypto/mlDsa');
const {
  DOMAIN,
  ENCODING,
  canonicalTxObject,
  canonicalTxBytes,
  messageHash,
  decimalString,
} = require('../src/crypto/txMessage');

describe('txMessage canonical encoding', () => {
  beforeAll(async () => {
    await ready;
  });

  test('domain and encoding constants', () => {
    expect(DOMAIN).toBe('QuantumGenesis-tx-v1');
    expect(ENCODING).toBe('sha3-256-canonical-json-v1');
  });

  test('same fields produce identical hash regardless of key insertion order', () => {
    const a = {
      fromAddress: 'qb1abc',
      toAddress: 'qb1def',
      amount: 25,
      maxFee: 0.35,
      timestamp: 1710000000000,
      chainId: 1337,
      data: { z: 1, a: 2 },
    };
    const b = {
      data: { a: 2, z: 1 },
      chainId: 1337,
      timestamp: 1710000000000,
      maxFee: 0.35,
      amount: 25,
      toAddress: 'qb1def',
      fromAddress: 'qb1abc',
    };
    expect(Buffer.from(messageHash(a)).toString('hex')).toBe(
      Buffer.from(messageHash(b)).toString('hex')
    );
  });

  test('amount change changes hash', () => {
    const base = {
      fromAddress: 'qb1a',
      toAddress: 'qb1b',
      amount: 25,
      maxFee: 0.1,
      timestamp: 1,
      chainId: 1337,
      data: {},
    };
    const h1 = Buffer.from(messageHash(base)).toString('hex');
    const h2 = Buffer.from(messageHash({ ...base, amount: 26 })).toString('hex');
    expect(h1).not.toBe(h2);
  });

  test('rejects oversized data', () => {
    const big = 'x'.repeat(9000);
    expect(() =>
      canonicalTxBytes({
        fromAddress: 'qb1a',
        toAddress: 'qb1b',
        amount: 1,
        maxFee: 0.1,
        timestamp: 1,
        chainId: 1337,
        data: { pad: big },
      })
    ).toThrow(/data/i);
  });

  test('decimalString normalizes numbers', () => {
    expect(decimalString(25)).toBe('25');
    expect(decimalString(0.35)).toBe('0.35');
  });
});
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npx jest tests/tx-verify.test.js --verbose
```

Expected: cannot find `txMessage` module.

- [ ] **Step 3: Implement `src/crypto/txMessage.js`**

```js
'use strict';

const crypto = require('crypto');

const DOMAIN = 'QuantumGenesis-tx-v1';
const ENCODING = 'sha3-256-canonical-json-v1';
const MAX_DATA_BYTES = 8192;

function decimalString(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    throw new Error('amount/maxFee must be a finite number');
  }
  // Avoid scientific notation for ordinary fee/amount ranges
  const s = n.toString();
  if (/e/i.test(s)) {
    return n.toFixed(18).replace(/\.?0+$/, '');
  }
  return s;
}

function sortKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value && typeof value === 'object' && !(value instanceof Uint8Array)) {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeysDeep(value[key]);
    }
    return out;
  }
  return value;
}

function canonicalTxObject(tx) {
  const from = tx.fromAddress === null || tx.fromAddress === undefined ? '' : String(tx.fromAddress);
  const to = tx.toAddress === null || tx.toAddress === undefined ? '' : String(tx.toAddress);
  const chainId = tx.chainId ?? tx.quantumProof?.chainId;
  if (typeof chainId !== 'number') {
    throw new Error('chainId required for canonical message');
  }
  if (typeof tx.maxFee !== 'number' || !Number.isFinite(tx.maxFee) || tx.maxFee < 0) {
    throw new Error('maxFee required (non-negative finite number)');
  }
  if (typeof tx.amount !== 'number' || !Number.isFinite(tx.amount)) {
    throw new Error('amount required');
  }
  if (typeof tx.timestamp !== 'number') {
    throw new Error('timestamp required');
  }

  const data = tx.data && typeof tx.data === 'object' ? tx.data : {};
  return sortKeysDeep({
    amount: decimalString(tx.amount),
    chainId,
    data,
    domain: DOMAIN,
    from,
    maxFee: decimalString(tx.maxFee),
    timestamp: tx.timestamp,
    to,
    v: 1,
  });
}

function canonicalTxBytes(tx) {
  const obj = canonicalTxObject(tx);
  const json = JSON.stringify(obj);
  if (Buffer.byteLength(json, 'utf8') > MAX_DATA_BYTES + 512) {
    throw new Error('canonical message too large');
  }
  // Separate data size check on data subtree
  const dataJson = JSON.stringify(obj.data);
  if (Buffer.byteLength(dataJson, 'utf8') > MAX_DATA_BYTES) {
    throw new Error('data exceeds max size');
  }
  return Buffer.from(json, 'utf8');
}

function messageHash(tx) {
  const bytes = canonicalTxBytes(tx);
  return crypto.createHash('sha3-256').update(bytes).digest();
}

module.exports = {
  DOMAIN,
  ENCODING,
  MAX_DATA_BYTES,
  decimalString,
  sortKeysDeep,
  canonicalTxObject,
  canonicalTxBytes,
  messageHash,
};
```

- [ ] **Step 4: Run — expect PASS**

```bash
npx jest tests/tx-verify.test.js --verbose
```

- [ ] **Step 5: Commit (optional)**

```bash
git add src/crypto/txMessage.js tests/tx-verify.test.js
git commit -m "feat(crypto): canonical QuantumGenesis-tx-v1 message encoding"
```

---

### Task 3: Shared `verifyTransactionSignature`

**Files:**
- Create: `src/crypto/verifyTx.js`
- Modify: `tests/tx-verify.test.js`

- [ ] **Step 1: Append adversarial verify tests to `tests/tx-verify.test.js`**

```js
const mlDsa = require('../src/crypto/mlDsa');
const { messageHash, DOMAIN, ENCODING } = require('../src/crypto/txMessage');
const { verifyTransactionSignature } = require('../src/crypto/verifyTx');

function signSpend(walletKeys, overrides = {}) {
  const tx = {
    fromAddress: mlDsa.publicKeyToAddress(walletKeys.publicKey),
    toAddress: 'qb1' + 'ab'.repeat(19) + 'c',
    amount: 25,
    maxFee: 0.5,
    fee: 0.12,
    timestamp: 1710000000000,
    chainId: 1337,
    data: {},
    ...overrides,
  };
  // If fromAddress overridden without matching keys, caller is testing bind failure
  const hash = messageHash(tx);
  const signature = mlDsa.sign(walletKeys.secretKey, hash);
  tx.signature = mlDsa.toHex(signature);
  tx.quantumProof = {
    version: 1,
    algorithm: mlDsa.ALGORITHM,
    encoding: ENCODING,
    domain: DOMAIN,
    chainId: tx.chainId,
    publicKey: mlDsa.toHex(walletKeys.publicKey),
    messageHash: Buffer.from(hash).toString('hex'),
  };
  return tx;
}

describe('verifyTransactionSignature', () => {
  let keys;

  beforeAll(async () => {
    await mlDsa.ready;
    keys = mlDsa.generateKeypairFromSeed(new Uint8Array(32).fill(9));
  });

  test('valid spend passes', () => {
    const tx = signSpend(keys);
    expect(verifyTransactionSignature(tx, { chainId: 1337 }).ok).toBe(true);
  });

  test('system mint skips sig', () => {
    const r = verifyTransactionSignature(
      { fromAddress: null, toAddress: 'qb1x', amount: 100 },
      { chainId: 1337 }
    );
    expect(r.ok).toBe(true);
  });

  test('fee > maxFee fails', () => {
    const tx = signSpend(keys, { maxFee: 0.1, fee: 0.5 });
    // re-sign with maxFee 0.1
    const hash = messageHash(tx);
    tx.signature = mlDsa.toHex(mlDsa.sign(keys.secretKey, hash));
    tx.quantumProof.messageHash = Buffer.from(hash).toString('hex');
    const r = verifyTransactionSignature(tx, { chainId: 1337 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/maxFee/i);
  });

  test('fromAddress not matching publicKey fails', () => {
    const tx = signSpend(keys);
    tx.fromAddress = 'qb1' + '00'.repeat(19) + '0';
    // keep original signature/message — address bind must fail even before or after hash check
    const r = verifyTransactionSignature(tx, { chainId: 1337 });
    expect(r.ok).toBe(false);
  });

  test('tampered amount fails', () => {
    const tx = signSpend(keys);
    tx.amount = 999;
    const r = verifyTransactionSignature(tx, { chainId: 1337 });
    expect(r.ok).toBe(false);
  });

  test('random signature fails', () => {
    const tx = signSpend(keys);
    tx.signature = 'ab'.repeat(mlDsa.SIZE.signature);
    const r = verifyTransactionSignature(tx, { chainId: 1337 });
    expect(r.ok).toBe(false);
  });

  test('wrong chainId fails', () => {
    const tx = signSpend(keys, { chainId: 1337 });
    const r = verifyTransactionSignature(tx, { chainId: 9999 });
    expect(r.ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run — expect FAIL on missing `verifyTx`**

```bash
npx jest tests/tx-verify.test.js --verbose
```

- [ ] **Step 3: Implement `src/crypto/verifyTx.js`**

```js
'use strict';

const mlDsa = require('./mlDsa');
const { DOMAIN, ENCODING, messageHash } = require('./txMessage');

/**
 * @param {object} tx
 * @param {{ chainId: number }} opts
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
function verifyTransactionSignature(tx, opts = {}) {
  if (tx.fromAddress === null || tx.fromAddress === undefined) {
    return { ok: true };
  }

  const chainId = opts.chainId;
  if (typeof chainId !== 'number') {
    return { ok: false, reason: 'chainId required' };
  }

  if (!tx.signature || !tx.quantumProof) {
    return { ok: false, reason: 'missing signature or quantumProof' };
  }

  const proof = tx.quantumProof;
  if (typeof proof !== 'object' || proof === null) {
    return { ok: false, reason: 'quantumProof must be object' };
  }
  if (proof.algorithm !== mlDsa.ALGORITHM) {
    return { ok: false, reason: 'unsupported algorithm' };
  }
  if (proof.version !== 1) {
    return { ok: false, reason: 'unsupported proof version' };
  }
  if (proof.encoding !== ENCODING) {
    return { ok: false, reason: 'unsupported encoding' };
  }
  if (proof.domain !== DOMAIN) {
    return { ok: false, reason: 'wrong domain' };
  }
  if (proof.chainId !== chainId) {
    return { ok: false, reason: 'chainId mismatch' };
  }

  let publicKey;
  let signature;
  try {
    publicKey = mlDsa.fromHex(proof.publicKey);
    signature = mlDsa.fromHex(tx.signature);
  } catch {
    return { ok: false, reason: 'invalid hex key or signature' };
  }

  if (publicKey.length !== mlDsa.SIZE.publicKey) {
    return { ok: false, reason: 'publicKey size' };
  }
  if (signature.length !== mlDsa.SIZE.signature) {
    return { ok: false, reason: 'signature size' };
  }

  const derived = mlDsa.publicKeyToAddress(publicKey);
  if (derived !== tx.fromAddress) {
    return { ok: false, reason: 'fromAddress does not match publicKey' };
  }

  if (typeof tx.maxFee !== 'number' || tx.maxFee < 0) {
    return { ok: false, reason: 'maxFee missing' };
  }
  if (typeof tx.fee !== 'number' || tx.fee < 0) {
    return { ok: false, reason: 'fee missing' };
  }
  if (tx.fee > tx.maxFee) {
    return { ok: false, reason: 'fee exceeds maxFee' };
  }

  const txForHash = {
    fromAddress: tx.fromAddress,
    toAddress: tx.toAddress,
    amount: tx.amount,
    maxFee: tx.maxFee,
    timestamp: tx.timestamp,
    chainId,
    data: tx.data || {},
  };

  let hash;
  try {
    hash = messageHash(txForHash);
  } catch (e) {
    return { ok: false, reason: e.message || 'canonical message failed' };
  }

  const expectedHashHex = Buffer.from(hash).toString('hex');
  if (proof.messageHash !== expectedHashHex) {
    return { ok: false, reason: 'messageHash mismatch' };
  }

  if (!mlDsa.verify(publicKey, hash, signature)) {
    return { ok: false, reason: 'ML-DSA verify failed' };
  }

  return { ok: true };
}

module.exports = { verifyTransactionSignature };
```

- [ ] **Step 4: Run — expect PASS**

```bash
npx jest tests/tx-verify.test.js --verbose
```

Fix any reason-string mismatches in tests if needed (assert `ok: false` only).

- [ ] **Step 5: Commit (optional)**

```bash
git add src/crypto/verifyTx.js tests/tx-verify.test.js
git commit -m "feat(crypto): shared ML-DSA transaction verification"
```

---

### Task 4: Wire `QuantumWallet` / `QuantumTransaction`

**Files:**
- Modify: `src/wallet/QuantumWallet.js`

- [ ] **Step 1: Refactor wallet to real ML-DSA**

Replace simulated key/sign logic. Required behavior:

1. At module load, do **not** block; export wallet as today.
2. Document that callers must `await require('../crypto/mlDsa').ready` before constructing wallets (app entry + tests `beforeAll`).
3. Constructor:
   - From seed phrase → `seedFromMnemonic` → `generateKeypairFromSeed`
   - From raw: if `privateKey` looks like old hex seed (64 hex chars) **or** full secret key hex (`SIZE.secretKey * 2` chars), handle:
     - Prefer: new wallets only use mnemonic or full ML-DSA secret+public pair
     - Simplest path for this PR: **only** mnemonic or random new keypair; if `privateKey` hex length === `SIZE.secretKey * 2`, treat as secret key and require optional publicKey OR derive is not possible — ML-DSA cannot derive PK from SK easily without storing both. **Store both always.**
4. For random wallet: `generateKeypair()` after ready; still generate BIP-39 phrase and derive keys from phrase (single source of truth) so backup works:

```js
// Preferred constructor path when no args:
this.seedPhrase = bip39.generateMnemonic(256);
const seed = seedFromMnemonic(this.seedPhrase);
const kp = generateKeypairFromSeed(seed);
this.secretKey = toHex(kp.secretKey);
this.publicKey = toHex(kp.publicKey);
this.privateKey = this.secretKey; // backward-compat alias
this.address = publicKeyToAddress(kp.publicKey);
```

5. `QuantumTransaction`:
   - Add `maxFee` field (default null until sign).
   - `signTransaction(wallet, opts = {})`:
     - `maxFee` from `opts.maxFee` or `this.maxFee` or `this.data?.maxFee`
     - Must be finite ≥ 0
     - `chainId` from `opts.chainId` ?? `1337`
     - Set `this.maxFee`, `this.chainId`
     - `hash = messageHash({...})`
     - `this.signature = toHex(sign(wallet.secretKey, hash))`
     - `this.quantumProof = { version:1, algorithm, encoding, domain, chainId, publicKey: wallet.publicKey, messageHash: hex }`
   - `isValid(chainId = 1337)`: use `verifyTransactionSignature(this, { chainId })` — treat missing `fee` as `fee = 0` only for pure unit tests; production txs set fee in blockchain. For wallet-level isValid before fee assignment, allow `fee` defaulting to `0` if undefined so `0 ≤ maxFee` holds:

```js
const tx = { ...this, fee: this.fee ?? 0 };
return verifyTransactionSignature(tx, { chainId }).ok;
```

6. `createTransaction(toAddress, amount, data = {}, opts = {})`:
   - Build tx, set `maxFee` from `opts.maxFee` ?? `data.maxFee` ?? **conservative default** e.g. `Math.max(amount * 0.05, 0.5)` if not provided (document), sign, push history.

7. Remove fake `generateQuantumProof` SHA3 theater for **transactions**.

8. Keep Ethereum address helpers working (hash of publicKey hex is fine).

9. At top of file:

```js
const mlDsa = require('../crypto/mlDsa');
const { messageHash, DOMAIN, ENCODING } = require('../crypto/txMessage');
const { verifyTransactionSignature } = require('../crypto/verifyTx');
```

- [ ] **Step 2: Smoke in node**

```bash
cd /home/dert/Projects/quantum-blockchain-Genesis-main
node -e "
(async () => {
  const { ready } = require('./src/crypto/mlDsa');
  await ready;
  const { QuantumWallet } = require('./src/wallet/QuantumWallet');
  const w1 = new QuantumWallet();
  const w2 = new QuantumWallet();
  const tx = w1.createTransaction(w2.address, 10, {}, { maxFee: 1 });
  console.log(tx.quantumProof.algorithm, tx.isValid());
  const w3 = QuantumWallet.fromSeedPhrase(w1.seedPhrase);
  console.log('restore', w3.address === w1.address);
})().catch(e => { console.error(e); process.exit(1); });
"
```

Expected: `ML-DSA-65 true` and `restore true`.

- [ ] **Step 3: Commit (optional)**

```bash
git add src/wallet/QuantumWallet.js
git commit -m "feat(wallet): real ML-DSA-65 keygen and transaction signing"
```

---

### Task 5: Wire blockchain fee gate + verify

**Files:**
- Modify: `src/blockchain/QuantumBlockchain.js`

- [ ] **Step 1: Update `addTransaction` and `isTransactionValid`**

1. Require `const { ready: mlDsaReady } = require('../crypto/mlDsa');` and `const { verifyTransactionSignature } = require('../crypto/verifyTx');` — do not call verify before app init; tests await ready.
2. In `addTransaction`, after fee quote into `normalizedTransaction`:
   - Ensure `maxFee` is present: if missing, set `maxFee = feeQuote.fee` only for system paths; for normal spends **require** `transaction.maxFee` and reject if `feeQuote.fee > transaction.maxFee` with clear error: `Error('fee exceeds signed maxFee')`.
3. Attach `chainId: this.chainId` on normalized tx for verify.
4. Replace stub in `isTransactionValid`:

```js
isTransactionValid(transaction) {
  if (transaction.fromAddress === null) return true;

  if (
    transaction.type === 'bitcoin_bridge_burn' ||
    transaction.type === 'bitcoin_bridge_mint' ||
    transaction.type === 'stablecoin_burn'
  ) {
    return true;
  }

  if (typeof transaction.amount !== 'number' || transaction.amount <= 0) {
    return false;
  }
  if (typeof transaction.fee !== 'number' || transaction.fee < 0) {
    return false;
  }
  if (typeof transaction.feeRate !== 'number' || transaction.feeRate < 0) {
    return false;
  }
  if (typeof transaction.maxFee !== 'number' || transaction.fee > transaction.maxFee) {
    return false;
  }

  const result = verifyTransactionSignature(
    { ...transaction, chainId: transaction.chainId ?? this.chainId },
    { chainId: this.chainId }
  );
  if (!result.ok) {
    return false;
  }
  return true;
}
```

5. Rename or leave `generateQuantumSignature` for **genesis/block** data; do **not** label it ML-DSA. Prefer:

```js
generateQuantumSignature() {
  const randomBytes = crypto.randomBytes(64);
  return {
    attestationType: 'hash-v0',
    hash: crypto.createHash('sha3-512').update(randomBytes).digest('hex'),
  };
}
```

If that breaks consumers expecting a string, keep string hash but add a code comment that it is **not** ML-DSA; prefer object only if tests allow.

- [ ] **Step 2: Ensure mining reward txs stay unsigned**

Coinbase path already uses `fromAddress: null` — confirm still works.

- [ ] **Step 3: Run quantum tests (may fail until Task 6 init)**

```bash
npx jest tests/quantum.test.js --verbose 2>&1 | tail -40
```

- [ ] **Step 4: Commit (optional)**

```bash
git add src/blockchain/QuantumBlockchain.js
git commit -m "feat(chain): enforce ML-DSA verify and maxFee on mempool"
```

---

### Task 6: Wire consensus + config + app init

**Files:**
- Modify: `src/consensus/QuantumConsensus.js`
- Modify: `config/genesis.mainnet.json`
- Modify: `src/index.js` (or main entry) to `await mlDsa.ready` before serving

- [ ] **Step 1: Consensus**

```js
// constructor
this.quantumProofAlgorithm = 'ML-DSA-65'; // transaction signatures
this.blockAttestationType = 'hash-v0';
```

```js
const { verifyTransactionSignature } = require('../crypto/verifyTx');

verifyQuantumSignature(transaction) {
  const chainId = this.blockchain?.chainId ?? 1337;
  return verifyTransactionSignature(transaction, { chainId }).ok;
}
```

In `generateQuantumProof` for blocks, set:

```js
return {
  attestationType: 'hash-v0',
  algorithm: 'hash-v0', // explicitly NOT ML-DSA-65
  blockHash: block.hash,
  validatorAddress: validator.address,
  timestamp: Date.now(),
  hash: crypto.createHash('sha3-512').update(JSON.stringify({...})).digest('hex'),
};
```

- [ ] **Step 2: Config**

In `config/genesis.mainnet.json` set transaction algorithm field to `ML-DSA-65` and add comment in nearby docs if JSON cannot comment.

- [ ] **Step 3: App bootstrap**

At start of `src/index.js` main / constructor async init:

```js
const { ready: mlDsaReady } = require('./crypto/mlDsa');
// before accepting traffic:
await mlDsaReady;
```

If constructor is sync, add `async init()` called from `start-server.js` / `start-production.sh` path.

- [ ] **Step 4: Commit (optional)**

```bash
git add src/consensus/QuantumConsensus.js config/genesis.mainnet.json src/index.js
git commit -m "feat(consensus): verify txs with ML-DSA; label block attestations hash-v0"
```

---

### Task 7: Fix / extend integration tests

**Files:**
- Modify: `tests/quantum.test.js`

- [ ] **Step 1: Add global ready hook**

At top of `tests/quantum.test.js`:

```js
const { ready: mlDsaReady } = require('../src/crypto/mlDsa');

beforeAll(async () => {
  await mlDsaReady;
});
```

If nested `beforeAll` already exists for `app`, merge await into it.

- [ ] **Step 2: Update transfers to pass maxFee**

Anywhere `createTransaction(addr, amount)` is used for chain inclusion, use:

```js
sender.createTransaction(recipient.address, 25, {}, { maxFee: 10 });
```

- [ ] **Step 3: Add rejection test**

```js
test('rejects forged ML-DSA signature', async () => {
  await mlDsaReady;
  const sender = new QuantumWallet();
  const recipient = new QuantumWallet();
  const tx = sender.createTransaction(recipient.address, 5, {}, { maxFee: 1 });
  tx.signature = 'ab'.repeat(require('../src/crypto/mlDsa').SIZE.signature);
  expect(() => app.blockchain.addTransaction(tx)).toThrow();
});
```

- [ ] **Step 4: Run full suite**

```bash
cd /home/dert/Projects/quantum-blockchain-Genesis-main
npm test 2>&1 | tail -50
```

Expected: all tests green. Fix any fee/maxFee or async init failures.

- [ ] **Step 5: Commit (optional)**

```bash
git add tests/
git commit -m "test: cover ML-DSA integration and forged signature rejection"
```

---

### Task 8: Docs honesty pass

**Files:**
- Modify: `README.md` (sections claiming CRYSTALS-Dilithium simulation)
- Create: `docs/SECURITY-ML-DSA.md`

- [ ] **Step 1: README**

Replace simulation claims with:

- Transaction signatures: **ML-DSA-65 (FIPS 204)** via `@noble/post-quantum`
- Block validator attestations: **hash-v0** (not PQ signatures yet)
- Link to design spec and SECURITY doc

- [ ] **Step 2: Write `docs/SECURITY-ML-DSA.md`**

Include:

- Threat model: what real ML-DSA prevents (forge spend, fee > maxFee, address swap)
- What it does not: block producer identity, bridge mint trust, browser standalone
- Public-good: open verify, no proprietary crypto
- Key sizes table (pk 1952, sk 4032, sig 3309)

- [ ] **Step 3: Final verification**

```bash
npm test
node -e "(async()=>{const {ready}=require('./src/crypto/mlDsa');await ready;console.log('mlDsa ready');})()"
```

- [ ] **Step 4: Commit (optional)**

```bash
git add README.md docs/SECURITY-ML-DSA.md docs/superpowers/
git commit -m "docs: honest ML-DSA-65 transaction crypto; public-good threat model"
```

---

## Spec coverage checklist

| Spec requirement | Task |
|------------------|------|
| `@noble/post-quantum` ML-DSA-65 | 1 |
| SHAKE256 domain seed from BIP-39 | 1 |
| Canonical sorted JSON + domain + chainId | 2 |
| Sign 32-byte hash / encoding id | 2–4 |
| Shared verifyTx | 3 |
| Address ↔ pubkey mandatory | 3–4 |
| maxFee signed; fee ≤ maxFee | 3–5 |
| Size limits key/sig/data | 1, 2, 3 |
| Wallet + chain + consensus wired | 4–6 |
| Block hash-v0 honesty | 5–6, 8 |
| Tests roundtrip + adversarial | 1, 3, 7 |
| README / grant-honest docs | 8 |
| Browser / ML-KEM / UOV | Out of scope |

## Self-review notes

- noble API order: `sign(msg, sk)`, `verify(sig, msg, pk)` — plan wrappers use `(sk,msg)` / `(pk,msg,sig)` for readability; implement exactly as in Task 1 code.
- Bridge mint types remain signature-exempt (existing behavior).
- `isChainValid` currently mis-calls `isTransactionValid(currentBlock)` — **do not fix** in this plan (YAGNI / separate bug).
- No git? Skip commit steps.

---

## Execution handoff

Plan complete and saved to `docs/superpowers/plans/2026-07-18-ml-dsa-dilithium.md`.

**Two execution options:**

1. **Subagent-Driven (recommended)** — fresh subagent per task, review between tasks  
2. **Inline Execution** — run tasks in this session with checkpoints  

Which approach?

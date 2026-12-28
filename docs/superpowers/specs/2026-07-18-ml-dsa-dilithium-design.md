# Design: Real ML-DSA (Dilithium) for Quantum Genesis Node Core

**Date:** 2026-07-18  
**Status:** Approved (user 2026-07-18)  
**Scope:** Node.js core only (`src/wallet`, `src/blockchain`, `src/consensus`, shared crypto)  
**Out of scope (this PR):** Browser standalone WASM, on-chain UOV, ML-KEM encryption, ML-DSA validator block keys  

## Public-good intent

This work is intended as **open infrastructure for the world**, not a closed product:

- Prefer **auditable pure-JS crypto** (`@noble/post-quantum`) so anyone can read, fork, and verify without proprietary SDKs.
- **Honest labels:** only call something ML-DSA when it actually verifies under FIPS 204. Simulated hash theater must not be marketed as Dilithium.
- **No artificial lock-in:** domain-separated seeds and a documented wire format so third parties can reimplement sign/verify in any language.
- Grant funding (if any) backs **implementation + verification + docs**, not exclusive rights. Spec, tests, and reference code stay public.

Grant narrative fit: replace fake PQ claims with a minimal, reproducible ML-DSA-65 transaction layer that others can audit and reuse.

## Goal

Replace simulated “CRYSTALS-Dilithium” (SHA3/random labeled as Dilithium) with **real FIPS 204 ML-DSA-65** so that:

1. Wallets generate real post-quantum keypairs.
2. Transactions produce verifiable ML-DSA signatures over a **canonical, fee-bounded** payload.
3. Consensus and mempool reject forged, swapped, or fee-inflated spends.

If this ships correctly, an attacker with only public data **cannot** forge a spend or inflate `fee` beyond what the signer authorized. Today they can.

## Why it will work

| Claim | Mechanism |
|-------|-----------|
| Real PQ signatures | `@noble/post-quantum` FIPS 204 ML-DSA pure JS |
| Deterministic recovery | BIP-39 → SHAKE256 domain-separated 32-byte seed → ML-DSA keygen |
| No “sig theater” | Single shared `verifyTransactionSignature(tx)` used by wallet, chain, consensus |
| Address ownership | **Mandatory** `publicKeyToAddress(pk) === fromAddress` |
| Fee safety | Signer commits to **`maxFee`**; node may set `0 ≤ fee ≤ maxFee` only |
| Canonical bytes | Versioned sorted-key JSON + `chainId` + domain string — no string glue |
| Mining rewards | `fromAddress === null` skips signature verification |

**Explicit non-goals of this change:** multivariate UOV (guardian-pool), hybrid classical+PQ, ML-KEM, browser WASM.

## Architecture

```
src/crypto/mlDsa.js              # noble boundary: keys, sign, verify, address, seed
src/crypto/txMessage.js          # canonicalTxBytes / messageHash (no crypto primitives)
src/crypto/verifyTx.js           # verifyTransactionSignature — ONLY verify entry point
src/wallet/QuantumWallet.js      # keygen, sign with maxFee, address from real PK
src/blockchain/QuantumBlockchain.js  # quote fee, enforce fee ≤ maxFee, call verifyTx
src/consensus/QuantumConsensus.js    # delegates to verifyTx; honest block attestation labels
tests/ml-dsa.test.js
tests/tx-verify.test.js          # fee bound, address bind, tamper, replay fields
tests/quantum.test.js
```

Standalone browser core stays simulated until a later WASM pass.

## Algorithm choice

| Parameter | Value |
|-----------|--------|
| Standard | FIPS 204 ML-DSA |
| Parameter set | **ML-DSA-65** (≈ Dilithium3 / NIST category 3) |
| Library | `@noble/post-quantum` → `ml_dsa65` |
| Wire name | `ML-DSA-65` |
| Domain | `QuantumGenesis-tx-v1` (included in canonical message) |

Levels 2 / 5 remain one-line config changes later.

## Key material model

| Field | Type | Notes |
|-------|------|--------|
| `seedPhrase` | string | BIP-39 24-word (existing UX) |
| `seed` | 32 bytes | `SHAKE256(bip39Seed \|\| "quantum-genesis-mldsa-v1", 32)` |
| `secretKey` | Uint8Array / hex | ML-DSA-65 secret key |
| `publicKey` | Uint8Array / hex | ML-DSA-65 public key |
| `address` | string | `qb1` + first 39 hex chars of `SHA3-256(publicKey)` |

**Breaking change:** Old SHA256(privateKey) wallets/addresses do not verify. Document in README; no migration of fake historical sigs.

Prefer seed-phrase backup over raw secret-key export.

## Canonical signed message (hard requirement)

All sign and verify paths use **one** encoder: `canonicalTxBytes(fields) → Uint8Array`.

### Schema (version 1)

UTF-8 JSON object with **keys sorted lexicographically**, then SHA3-256 of those bytes is stored as `messageHash`. Sign the **preimage bytes** (or the 32-byte hash — pick one in implementation and never mix; **prefer signing the 32-byte hash** for size/clarity, with `encoding: "sha3-256-canonical-json-v1"` recorded in `quantumProof`).

```json
{
  "amount": "25",
  "chainId": 1337,
  "data": {},
  "domain": "QuantumGenesis-tx-v1",
  "from": "qb1...",
  "maxFee": "0.35",
  "timestamp": 1710000000000,
  "to": "qb1...",
  "v": 1
}
```

### Encoding rules

| Field | Rule |
|-------|------|
| `amount`, `maxFee` | Decimal **strings** with no scientific notation; reject non-finite numbers before encode |
| `timestamp` | Integer milliseconds |
| `data` | Object; keys sorted recursively; max serialized size **8 KiB** |
| `chainId` | Must match node `chainId` (default 1337) |
| `domain` | Constant `QuantumGenesis-tx-v1` |

**Do not** sign with ad-hoc string concatenation.

## Fee model (hard requirement)

Today the chain assigns `fee` **after** wallet sign, and balances debit `amount + fee`. That allows a hostile node to drain via fee inflation.

| Role | Rule |
|------|------|
| Wallet | Before sign, obtain fee quote; set `maxFee ≥ quoted fee` (or user-chosen ceiling). Include `maxFee` in canonical message. |
| Node `addTransaction` | Compute/assign `fee`. **Reject if `fee > maxFee`.** Allow `fee ≤ maxFee`. |
| Signed fields | `maxFee` is signed. Final `fee` is **not** re-signed if within bound. |
| System mint | `fromAddress === null` → no fee / no sig |

Store on the transaction object:

```js
{ amount, maxFee, fee, feeRate, /* ... */ }
```

## Signature fields on transaction

```json
{
  "signature": "<hex ML-DSA-65 signature>",
  "maxFee": 0.35,
  "fee": 0.12,
  "quantumProof": {
    "version": 1,
    "algorithm": "ML-DSA-65",
    "encoding": "sha3-256-canonical-json-v1",
    "domain": "QuantumGenesis-tx-v1",
    "chainId": 1337,
    "publicKey": "<hex>",
    "messageHash": "<hex>"
  }
}
```

`quantumProof` is always a **structured object**, never a bare hex string of random SHA3.

### Block-level attestations (honest labeling)

| Layer | Field / type | Reality this PR |
|-------|----------------|-----------------|
| Transaction | `quantumProof.algorithm = "ML-DSA-65"` | Real verify |
| Block / validator | `attestationType = "hash-v0"` (or keep legacy name but **do not** set algorithm to ML-DSA-65) | Hash-only theater until operator keys exist |

Public docs and grant materials must not claim block attestations are Dilithium until they are.

## Verification rules (`verifyTransactionSignature`)

Single module. All call sites import this only.

For **system mint** (`fromAddress === null`): return valid (no sig).

For **normal spends / burns**:

1. `signature` and `quantumProof` present.
2. `quantumProof.algorithm === "ML-DSA-65"` and `version === 1`.
3. Hex lengths within ML-DSA-65 expected bounds (reject DoS blobs).
4. **`publicKeyToAddress(publicKey) === fromAddress`** (mandatory).
5. Recompute `canonicalTxBytes` from current tx fields (including `maxFee`, `chainId`, domain); recompute hash; must equal `messageHash`.
6. `fee` is a number and **`0 ≤ fee ≤ maxFee`**.
7. `mlDsa.verify(publicKey, signedPayload, signature) === true`.
8. `chainId` in proof/message matches node chain id.

Any failure → invalid; `addTransaction` throws.

## Module APIs

### `src/crypto/mlDsa.js`

```js
// ALGORITHM, DOMAIN constants
// seedFromMnemonic(seedPhrase) → Uint8Array(32)
// generateKeypairFromSeed(seed32) → { publicKey, secretKey }
// generateKeypair() → random
// sign(secretKey, message: Uint8Array) → Uint8Array
// verify(publicKey, message, signature) → boolean
// publicKeyToAddress(publicKey) → string
// toHex / fromHex
// sizeLimits: { publicKey, secretKey, signature } byte lengths for ML-DSA-65
```

### `src/crypto/txMessage.js`

```js
// canonicalTxFields(tx) → plain object (normalized)
// canonicalTxBytes(tx) → Uint8Array
// messageHash(tx) → Uint8Array (32)
```

### `src/crypto/verifyTx.js`

```js
// verifyTransactionSignature(tx, { chainId }) → { ok: true } | { ok: false, reason: string }
```

No other file imports `@noble/post-quantum` directly.

## Error handling

| Case | Behavior |
|------|----------|
| Invalid mnemonic | Throw |
| Verify fails | `{ ok: false, reason }`; chain rejects tx |
| `fee > maxFee` | Reject |
| Address ≠ derived from PK | Reject |
| Wrong algorithm / encoding / domain | Reject |
| Oversized `data` / sig / key | Reject |
| Tampered amount / to / maxFee | Hash mismatch → reject |
| Wrong chainId | Reject |

## Testing

1. **`tests/ml-dsa.test.js`** — deterministic keygen, roundtrip, wrong key fails, address format.
2. **`tests/tx-verify.test.js`**
   - Fee within `maxFee` accepted; `fee > maxFee` rejected.
   - Swap `fromAddress` → reject (address bind).
   - Bit-flip amount / to → reject.
   - Random signature hex → reject.
   - Replayed fields with wrong `chainId` → reject.
3. **`tests/quantum.test.js`** — mine, transfer, balances still work under real crypto.
4. Manual smoke: two wallets, transfer, mine, restore from seed phrase, re-sign.

## Dependencies

```json
"@noble/post-quantum": "^0.6.1"
```

Node ≥20. ESM interop: thin sync facade if possible; else async init documented in implementation plan. Pin exact version in lockfile for grant/repro builds.

## Migration / ops

- Re-genesis or wipe local chains that stored fake proofs once validation is enforced.
- README: “ML-DSA-65 (FIPS 204) via @noble/post-quantum” — remove simulation claims for **tx** path.
- `config/genesis.mainnet.json`: `quantumProofAlgorithm` → `ML-DSA-65` for **transactions**; document block attestation separately.
- Optional: `SECURITY.md` one-pager — threat model (what is real vs hash-v0).

## Success criteria

- [ ] No Node core path labels SHA3-of-random as Dilithium for **transaction** signatures.
- [ ] Shared verify path used by wallet, blockchain, and consensus.
- [ ] Address↔pubkey bind mandatory; fee cannot exceed signed `maxFee`.
- [ ] Canonical message includes domain + chainId; tests cover tamper cases.
- [ ] `npm test` green.
- [ ] BIP-39 restore → same address and can spend.
- [ ] Docs honest about block attestation vs tx ML-DSA.

## Follow-ups (not this PR)

1. ML-DSA operator keys for block attestations (retire `hash-v0`).
2. Browser standalone WASM ML-DSA.
3. ML-KEM for encrypted backups / sealed payloads.
4. Guardian-pool manifests: ML-DSA-65 as smaller alternative to UOV.
5. bech32m addresses / full-hash address encoding.

## Risks

| Risk | Mitigation |
|------|------------|
| ESM/CJS friction | Thin wrapper; Node ≥20; CI smoke |
| Sig size ~3KB | Accept for Genesis; length checks |
| Old addresses break | Document; public-good reset not mainnet fraud |
| Over-claiming in grants/marketing | Spec + README + `attestationType` split |
| Fee UX friction | Wallet quotes then sets `maxFee` with small buffer |

## PR plan (high level)

1. Dep + `mlDsa.js` + unit tests.
2. `txMessage.js` + `verifyTx.js` + adversarial tests.
3. Wire wallet (sign with `maxFee`) + blockchain fee gate + consensus.
4. Docs honesty pass + full test suite.

## Changelog (v2)

- Mandatory address↔pubkey bind.
- Signed `maxFee` with `fee ≤ maxFee` node rule.
- Canonical sorted JSON + domain + chainId (no string glue).
- Single `verifyTx` entry point across wallet / chain / consensus.
- DoS size limits on key/sig/data.
- Honest block `hash-v0` vs tx ML-DSA labeling.
- SHAKE256 domain-separated seed derivation.
- Public-good / open grant framing section.

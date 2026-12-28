# Security: Post-Quantum Crypto (ML-DSA + ML-KEM)

**Status:** Implemented (Node core + browser standalone bundle)  
**Signatures:** FIPS 204 **ML-DSA-65** via [`@noble/post-quantum`](https://github.com/paulmillr/noble-post-quantum)  
**KEM / sealed backup:** FIPS 203 **ML-KEM-768** + AES-256-GCM  
**Domain (tx):** `QuantumGenesis-tx-v1`  
**Domain (blocks):** `QuantumGenesis-block-v1`  
**Design:** [superpowers/specs/2026-07-18-ml-dsa-dilithium-design.md](superpowers/specs/2026-07-18-ml-dsa-dilithium-design.md)

## Public-good / open verify intent

- Auditable pure-JS crypto — fork and reimplement without proprietary SDKs.
- Honest labels only: ML-DSA/ML-KEM only where FIPS primitives actually run.
- Spec, tests, and reference code intended for open review (repo may be private during grant prep).

## What real ML-DSA-65 prevents (transactions)

| Attack | Why it fails |
|--------|----------------|
| **Forge a spend** | Valid ML-DSA-65 signature required over canonical message |
| **Fee > maxFee** | Signer commits to `maxFee`; nodes reject higher fees |
| **Address / key swap** | `publicKeyToAddress(pk) === fromAddress` is mandatory |
| **Silent field tamper** | Sorted-key JSON digest binds amount, parties, data, domain, chainId, maxFee |

## Block operator attestations

| Item | Reality |
|------|---------|
| Type | **ML-DSA-65** (`attestationType: "ML-DSA-65"`) |
| Keys | `secrets/validator-mldsa.json` or `VALIDATOR_MLDSA_*` env (gitignored) |
| Module | `src/crypto/operatorKeys.js` |
| Init | `consensus.initOperatorKeys()` from `app.init()` |

## Sealed wallet backups (ML-KEM)

| Item | Reality |
|------|---------|
| Algorithm | `ML-KEM-768+AES-256-GCM` |
| API | `wallet.exportSealedBackup(recipientKemPk)` / `QuantumWallet.fromSealedBackup(envelope, kemSk)` |
| Modules | `src/crypto/mlKem.js`, `src/crypto/sealedBackup.js` |

## Browser standalone

| File | Role |
|------|------|
| `standalone/quantum-pqc.bundle.js` | Bundled noble ML-DSA + ML-KEM (~60KB) |
| `standalone/quantum-core.js` | Real sign/verify wallet + chain demo |
| `standalone/pqc-demo.html` | Click-to-run smoke demo |

## Key sizes (ML-DSA-65)

| Material | Bytes |
|----------|------:|
| Public key | 1952 |
| Secret key | 4032 |
| Signature | 3309 |

## Related modules

| Module | Role |
|--------|------|
| `src/crypto/mlDsa.js` | Tx signatures |
| `src/crypto/mlKem.js` | KEM |
| `src/crypto/sealedBackup.js` | Sealed backups |
| `src/crypto/operatorKeys.js` | Block operator keys |
| `src/crypto/txMessage.js` / `verifyTx.js` | Canonical msg + verify |

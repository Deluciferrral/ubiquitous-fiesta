# Grok CLI Handoff — Quantum Blockchain Genesis

**Last updated:** 2026-06-27  
**Repo:** `C:\Users\dessnetg\quantum-blockchain-Genesis`  
**Entrypoint:** `node src/index.js`  
**Deploy:** Railway (`railway.json`, `Procfile`)

> Note: `GROK_CLI_HANDOFF.md` did not exist previously; this file supersedes `CLAUDE_HANDOFF.md` for CLI agent continuity.

---

## Current State

| Area | Status |
|------|--------|
| Express API + standalone UI | Running locally on `:3000` |
| BTC ↔ QTC bridge | Implemented (`src/bitcoin/bridge-routes.js`) |
| Simulation mode | Default (`BITCOIN_USE_REAL_NODE=false`) |
| Real Bitcoin wallet | `E:\Bitcoin\genisis\wallet.dat` |
| Active genesis BTC | `bc1qjw0g7c9rne0qa4zvrav952j5zv596lt0uu3239` |
| Tests | 80 total — bridge tests pass; quantum suite had 3 failures (being fixed) |

---

## Security Audit (2026-06-27)

### Critical
1. **Unauthenticated bridge admin** — `/api/bridge/pause` and `/unpause` were open → **fixed** with `ADMIN_API_KEY` + `x-admin-api-key` header.
2. **Wallet secrets over HTTP** — `/api/wallet/seed/generate` returned mnemonics; `/api/wallet/import` allowed `exposeSensitive` → **gated** by `walletSecretsAllowed()` (blocked in production unless `ALLOW_WALLET_SECRET_EXPORT=true`).
3. **Simulation deposit forgery** — any 64-char hash mints QTC without RPC → require `BITCOIN_USE_REAL_NODE=true` + `BITCOIN_DISABLE_SIMULATION=true` for production.
4. **USDC/USDT wallet create** returns `privateKey` in JSON — still open; gate or move to client-side generation.

### High
5. **No rate limiting** on wallet import / bridge lock endpoints.
6. **CORS `*`** in `.env.example` — tighten per deployment origin.
7. **In-memory bridge state** — restarts lose locks/transfers; needs persistence (Redis/Postgres).
8. **`.env.mainnet` untracked** — ensure never committed; add to `.gitignore` if missing.

### Medium
9. **Multi-coin profiles store secrets** in `MultiCoinWalletService.secrets` server-side.
10. **Email order service** — IMAP creds in env; no documented rotation.
11. **E:\Bitcoin chainstate corruption** — real-node bridge unreliable until repaired.

### Low
12. Stale worktrees reference old address `bc1qkm8plv5449r3t53dge6x6rmutk3wtkjlwczx8h`.
13. `pywallet` dumps failed (missing `bsddb`).

---

## Implementation Roadmap

### Phase 1 — Production bridge hardening (this sprint)
- [x] BTC↔QTC conversion rate fix (1 BTC = 1M QTC)
- [x] Bridge API routes + CLI (`npm run bridge`)
- [x] Admin auth on pause/unpause
- [x] Wallet secret export gating
- [ ] Persist bridge transfers (SQLite or JSON ledger with fsync)
- [ ] Require real-node verification in production
- [ ] Rate limit `/api/bridge/lock-bitcoin` and `/api/wallet/import`

### Phase 2 — Wallet & key safety
- [ ] Remove server-side seed generation from hosted deploys
- [ ] USDC/USDT create endpoints return address only
- [ ] Encrypt at-rest wallet map (if server wallets kept)
- [ ] CI secret scanning (gitleaks)

### Phase 3 — Bitcoin mainnet integration
- [ ] Repair `E:\Bitcoin` chainstate / reindex
- [ ] Load `genisis` wallet in proper `wallets/` path
- [ ] Wire `use-my-wallet.ps1` + `.env.mainnet` for Railway secrets
- [ ] BlockCypher or self-hosted RPC with TLS

### Phase 4 — Deploy & observability
- [ ] Railway env: `ADMIN_API_KEY`, `BRIDGE_BITCOIN_ADDRESS`, RPC creds
- [ ] Health check includes bridge paused state + RPC connectivity
- [ ] Structured logs (no secrets)

---

## Commit Plan (small, tested increments)

1. `feat(bridge): add BTC-QTC routes, conversion rate, CLI, tests`
2. `fix(crypto): BigInt-safe keccak rotl64 for Ethereum derivation`
3. `feat(security): admin auth + wallet secret gating`
4. `test: bridge route integration + quantum mock fixes`
5. `docs: add GROK_CLI_HANDOFF.md`

---

## Quick Commands

```bash
npm start
npm test
npm run bridge -- status
npm run bridge -- lock <txHash> 0.01 <qb1-address>
```

### Production env (minimum)

```env
NODE_ENV=production
ADMIN_API_KEY=<strong-random>
BRIDGE_BITCOIN_ADDRESS=bc1qjw0g7c9rne0qa4zvrav952j5zv596lt0uu3239
BITCOIN_USE_REAL_NODE=true
BITCOIN_DISABLE_SIMULATION=true
BITCOIN_ALLOW_SIMULATION_FALLBACK=false
```

---

## Files Touched Recently

- `src/bitcoin/BitcoinBridge.js` — conversion + status helpers
- `src/bitcoin/bridge-routes.js` — REST API
- `src/middleware/security.js` — admin + secret policy
- `scripts/btc-qtc-bridge.js` — CLI
- `tests/bitcoin-bridge.test.js`, `tests/bridge-routes.test.js`

---

## Next Agent Action

1. Run `npm test` — confirm all green.
2. Commit in order above (do **not** commit `.env.mainnet`, `terminals/`, `ENV2/`).
3. Start Phase 1 persistence: `src/bitcoin/BridgeLedger.js` + tests.
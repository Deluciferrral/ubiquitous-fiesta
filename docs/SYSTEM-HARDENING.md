# System hardening (2026-07-18)

Applied to host **omarchy** + Quantum Genesis / related local services.

## Fixed now (verified)

| Surface | Before | After |
|---------|--------|--------|
| Redis (guardian-pool) | `0.0.0.0:6379` | `127.0.0.1:6379` only |
| Postgres (kingdom-connections) | `0.0.0.0:5433` | `127.0.0.1:5433` only |
| MySQL (compose) | would bind all if started | compose: `127.0.0.1:3306` |
| Node :3000 Genesis (Downloads) | `*:3000` | `127.0.0.1:3000` |
| Node :3001 crypto-task-earn | `*:3001` | `127.0.0.1:3001` |
| Node :3002 Dropbox quantum-genesis | `*:3002` | `127.0.0.1:3002` |
| Operator ML-DSA key file | present | mode `0600`, dir `0700`, gitignored |

Compose source of truth: `~/guardian-pool/docker-compose.yml` (loopback ports).

## Genesis app defaults (Projects tree)

- **Bind:** `HOST` / `BIND_HOST` default **`127.0.0.1`** (set `0.0.0.0` only for intentional public)
- **CORS:** allowlist localhost origins (override `CORS_ORIGIN=comma,list`)
- **Headers:** `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`
- **JSON body limit:** `256kb` (`JSON_BODY_LIMIT`)

## Still open / needs sudo or product work

| Item | Risk | Action |
|------|------|--------|
| Postgres password `secret` | Weak if ever re-exposed | Rotate `POSTGRES_PASSWORD`, update clients |
| MySQL defaults `root`/`guardian` | Weak | Set `MYSQL_*` in `.env` before `docker compose up` |
| Dropbox LAN port `17500` | Local discovery | Accept or firewall with sudo |
| KDE Connect `*:1716` | Pairing surface | Disable if unused / firewall |
| Tailscale `100.x` | Intentional mesh | Review ACL if machine is exit node |
| No host firewall rules (ufw needs password) | Defense in depth | `sudo ufw default deny incoming` + allow SSH/Tailscale only |
| Multiple Genesis trees | Drift | Prefer single Projects tree + private GitHub branch |

## Operator keys

```bash
# path
~/Projects/quantum-blockchain-Genesis-main/secrets/validator-mldsa.json
# never commit; already in .gitignore
# env override:
# VALIDATOR_MLDSA_SECRET_KEY=...
# VALIDATOR_MLDSA_PUBLIC_KEY=...
```

## Re-check exposure

```bash
ss -tln | rg '6379|5433|3000|3001|3002'
# LAN should refuse:
nc -vz 192.168.1.154 6379   # Connection refused
nc -vz 127.0.0.1 6379       # succeeds
```

## Intentional public bind

```bash
HOST=0.0.0.0 PORT=3000 node src/index.js
# + reverse proxy TLS + auth + firewall
```

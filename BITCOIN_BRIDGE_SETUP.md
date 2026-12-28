# Bitcoin ↔ QTC Cross-Chain Bridge Setup

## Overview
Lock Bitcoin on mainnet, receive QTC on Quantum Blockchain. Burn QTC, release Bitcoin.

**Bridge Contract Address:** `qb144747c5d6facfb5bc30b9c47ca93a052854c2e6` (Genesis)

---

## Quick Setup

### 1. Get Bitcoin RPC Credentials

**Option A: Use BlockCypher (Easiest - Free)**
```bash
# Go to: https://www.blockcypher.com/
# Sign up → Get API key
export BITCOIN_RPC_URL="https://api.blockcypher.com/v1/btc/main"
export BITCOIN_RPC_USER="your-api-key"
export BITCOIN_RPC_PASSWORD="unused"
```

**Option B: Use Public Node**
```bash
export BITCOIN_RPC_URL="https://btc.blockscale.net"
# No auth required
```

**Option C: Self-hosted Bitcoin Core**
```bash
# Download: https://bitcoin.org/en/download
# Run: bitcoind -server -rpcuser=user -rpcpassword=pass -mainnet

export BITCOIN_RPC_URL="http://127.0.0.1:8332"
export BITCOIN_RPC_USER="user"
export BITCOIN_RPC_PASSWORD="pass"
```

### 2. Create `.env.production`

```env
# Bitcoin Configuration
BITCOIN_NETWORK=mainnet
BITCOIN_USE_REAL_NODE=true
BITCOIN_RPC_URL=https://api.blockcypher.com/v1/btc/main
BITCOIN_RPC_USER=your-blockcypher-api-key
BITCOIN_RPC_PASSWORD=unused
BITCOIN_MIN_CONFIRMATIONS=3
BITCOIN_ALLOW_SIMULATION_FALLBACK=false
BITCOIN_DISABLE_SIMULATION=false

# QTC Genesis Address (Bridge recipient)
BRIDGE_BITCOIN_ADDRESS=bc1qjw0g7c9rne0qa4zvrav952j5zv596lt0uu3239
```

### 3. Deploy to Railway

```bash
git add .env.production
git commit -m "Enable Bitcoin mainnet bridge"
git push
# Railway auto-detects .env.production
```

### 4. Test Bridge

**Lock Bitcoin → Mint QTC:**
```bash
curl -X POST https://quantum-blockchain-genesis-production.up.railway.app/api/bridge/lock-bitcoin \
  -H "Content-Type: application/json" \
  -d '{
    "bitcoinAddress": "bc1q...",
    "amount": 0.1,
    "quantumAddress": "qb1..."
  }'
```

**Response:**
```json
{
  "success": true,
  "lockTx": "txid_here",
  "quantumAddress": "qb1...",
  "amount": 0.1,
  "qtcMinted": 100000,
  "bridgeFee": 100,
  "status": "pending_confirmations"
}
```

---

## Bridge Flow

### Bitcoin → QTC (Lock & Mint)
1. User sends BTC to `bc1qjw0g7c9rne0qa4zvrav952j5zv596lt0uu3239`
2. Bridge monitors for 3 confirmations
3. Bridge mints QTC to user's quantum address
4. Fee: 0.1% deducted

### QTC → Bitcoin (Burn & Release)
1. User burns QTC on Quantum Blockchain
2. Bridge verifies burn transaction
3. Bitcoin released to user's address
4. Fee: 0.1% deducted

---

## Bridge Parameters

| Parameter | Value | Notes |
|-----------|-------|-------|
| Min Confirmations | 3 | Security requirement |
| Bridge Fee | 0.1% | On both directions |
| Genesis Bitcoin Address | `bc1qjw0g7c9rne0qa4zvrav952j5zv596lt0uu3239` | Locked funds go here |
| Min BTC Transfer | 0.001 BTC | ~$50 at current prices |
| Max Daily Transfer | Unlimited | No limits enforced |

---

## Troubleshooting

**Error: "Bitcoin RPC not responding"**
- Verify RPC URL is correct
- Check API key is valid
- Ensure firewall allows outbound HTTPS

**Error: "Address format invalid"**
- Use bech32 format (`bc1...`) for mainnet
- Use `tb1...` for testnet
- Use `bcrt1...` for regtest

**Error: "Insufficient confirmations"**
- Wait for 3 Bitcoin blocks (~30 minutes)
- Check block explorer: https://blockchain.com/

---

## Security Checklist

- ✅ Use HTTPS RPC endpoint (not HTTP)
- ✅ Rotate RPC credentials regularly
- ✅ Monitor bridge balance
- ✅ Enable rate limiting (see SECURE_KEY_HANDLING.md)
- ✅ Audit bridge code before mainnet

---

## API Endpoints

**Lock Bitcoin:**
- `POST /api/bridge/lock-bitcoin`

**Release Bitcoin:**
- `POST /api/bridge/release-bitcoin`

**Bridge Status:**
- `GET /api/bridge/status`

**Check Transfer:**
- `GET /api/bridge/transfer/:txid`

---

## Next Steps

1. **Choose RPC Provider** (BlockCypher recommended for fast setup)
2. **Set Environment Variables** in Railway dashboard
3. **Deploy** with `git push`
4. **Test** with small amount (0.001 BTC)
5. **Monitor** bridge in production dashboard

---

## Local Development on Windows with Real Bitcoin Core (Regtest)

For fast local testing of the BTC Bridge tab (create wallet, faucet, send, lock) **without** the old btc-mock-server, use a real local regtest node.

### One-time setup (PowerShell)

```powershell
cd quantum-blockchain-Genesis
powershell -ExecutionPolicy Bypass -File .\setup-bitcoin-regtest.ps1
```

This script will:
- Verify bitcoind.exe is installed (gives download link if missing: https://bitcoin.org/en/download)
- Write a good `bitcoin.conf` for regtest in `%APPDATA%\Bitcoin`
- Print the exact `BITCOIN_*` environment variables you need
- Create `.env.regtest` with the values

### Run it

1. In **one terminal**, start the real node:

   ```powershell
   & "C:\Program Files\Bitcoin\daemon\bitcoind.exe" -regtest -printtoconsole
   ```

   (It will mine the regtest genesis block quickly.)

2. In **another terminal**, start the Quantum server **with the real node**:

   ```powershell
   cd quantum-blockchain-Genesis
   $env:BITCOIN_NETWORK="regtest"
   $env:BITCOIN_USE_REAL_NODE="true"
   $env:BITCOIN_RPC_URL="http://127.0.0.1:18443"
   $env:BITCOIN_RPC_USER="quantumregtest"
   $env:BITCOIN_RPC_PASSWORD="..."          # from the setup script output
   $env:BITCOIN_ALLOW_SIMULATION_FALLBACK="true"

   node src/index.js
   # or the lighter one that also serves the standalone UI + /api/btc routes:
   # node start-server.js
   ```

3. Open the UI (standalone\index.html served by the server, or the quantum-gui).

   - Go to the **Bridge** tab.
   - The badge should say **real-node-rpc** once diagnostics pass.
   - Create BTC wallet, use faucet (it will call `generatetoaddress` — instant block), send, lock-to-quantum, etc. All backed by real local bitcoind.

### Switching back to pure simulation (no bitcoind)

Just run the old `btc-mock-server` (or omit the BITCOIN_USE_REAL_NODE env). The `/api/btc/*` routes gracefully fall back to in-memory when real mode is not enabled.

### Tips

- Faucet on regtest is extremely fast because the bridge code calls `generatetoaddress`.
- You can stop and restart bitcoind; the regtest chain state lives in `%APPDATA%\Bitcoin\regtest`.
- The higher-level bridge lock/burn endpoints (`/api/bridge/lock-bitcoin`) also become real when the env is set (they use the full `BitcoinQuantumBridge`).

See also: `setup-bitcoin-regtest.ps1`, `start-dev-regtest.bat`, and the comments at the top of `btc-mock-server/server.js`.


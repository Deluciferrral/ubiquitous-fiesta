<#
.SYNOPSIS
    Use your existing Bitcoin Core installation and "genisis" wallet with the Quantum Blockchain Genesis bridge.

.DESCRIPTION
    This script configures the environment to talk to your real Bitcoin Core at E:\Bitcoin
    using the wallet.dat you pointed to (E:\Bitcoin\genisis\wallet.dat / wallet named "genisis").

    It sets the BITCOIN_* variables so that:
      - The main server (node src/index.js)
      - start-server.js (which now mounts /api/btc/*)
      - The Bridge tab in the standalone UI

    ...will use REAL RPC calls against your wallet instead of the btc-mock-server simulation.

    Your current setup (from inspection):
      - bitcoind:           E:\Bitcoin\daemon\bitcoind.exe
      - Main datadir:       E:\Bitcoin
      - Wallet:             "genisis" (loaded via settings.json)
      - Server enabled:     true
      - Pruning:            on (1907 MiB)  -- note: limits deep history scanning

    The address seen in the wallet journal: bc1qmv38h0exjt80ctksw55phsagnqlyclv5evrsv0

.USAGE
    1. Make sure your bitcoind is running with your datadir and the genisis wallet:
       E:\Bitcoin\daemon\bitcoind.exe -datadir=E:\Bitcoin

    2. (Recommended first time) Add RPC credentials if not already present.
       See the section below.

    3. Run this script (it will set env vars in the current session and can launch the server).

    4. In the UI Bridge tab you should see real mode + your wallet's capabilities (faucet won't work on mainnet, but send/lock will if you have funds).

    After running:
        node src\index.js
        # or
        node start-server.js

    Then open the standalone UI or point your controller at http://localhost:3000/api

    The /api/btc/wallet/create etc. will now proxy to your real node (using the "genisis" wallet).

RPC AUTHENTICATION (important)
    Your current settings.json has "server": true but no explicit rpcuser/rpcpassword visible.
    Bitcoin Core will use cookie auth by default (.cookie file in datadir).

    The bridge code (BitcoinNetworkBridge) expects username + password.

    Quick fix options:
    A. Add to your bitcoin.conf (E:\Bitcoin\bitcoin.conf or the one in your datadir):
       rpcuser=youruser
       rpcpassword=yourstrongpass123
       rpcallowip=127.0.0.1
       server=1

    B. Or run bitcoind with -rpcuser=... -rpcpassword=...

    Then set the matching values in the $env: block below or in this script.

    After changing conf, restart bitcoind.

NOTES
    - "genisis" spelling is kept as-is to match your folder/wallet name.
    - If you want to run in regtest with this wallet, it won't directly work (different chain).
      You can create a separate regtest wallet or import the privkeys (after dumping).
    - Pruning is enabled — the bridge may not see very old deposits.
    - Backup your wallet.dat before experimenting!

    Related: setup-bitcoin-regtest.ps1 (for a clean local regtest instead of your real wallet)
#>

$ErrorActionPreference = 'Continue'

Write-Host "=== Quantum Genesis - Use Your Existing 'genisis' Wallet ===" -ForegroundColor Cyan
Write-Host ""

# === Your paths (from the location you provided) ===
$BitcoinRoot     = 'E:\Bitcoin'
$BitcoindExe     = Join-Path $BitcoinRoot 'daemon\bitcoind.exe'
$DataDir         = $BitcoinRoot          # main datadir containing blocks/, settings.json, etc.
$WalletName      = 'genisis'             # as seen in your settings.json

Write-Host "Bitcoin installation : $BitcoinRoot"
Write-Host "bitcoind             : $BitcoindExe"
Write-Host "Data dir             : $DataDir"
Write-Host "Wallet               : $WalletName"
Write-Host ""

if (-not (Test-Path $BitcoindExe)) {
    Write-Host "ERROR: bitcoind.exe not found at expected location." -ForegroundColor Red
    Write-Host "Please adjust the paths in this script." -ForegroundColor Yellow
    exit 1
}

# === Configure environment for the Quantum app to use your real node ===
# Adjust these if you added rpcuser/rpcpassword to your conf.

$env:BITCOIN_NETWORK                  = 'main'          # or 'test' / 'testnet4' if your wallet is on testnet3
$env:BITCOIN_USE_REAL_NODE            = 'true'
$env:BITCOIN_RPC_URL                  = 'http://127.0.0.1:8332'
$env:BITCOIN_RPC_USER                 = 'youruser'      # <-- CHANGE THIS to match your rpcuser or leave for cookie (may need code tweak)
$env:BITCOIN_RPC_PASSWORD             = 'yourstrongpass' # <-- CHANGE THIS
$env:BITCOIN_MIN_CONFIRMATIONS        = '1'             # or 3 for more safety
$env:BITCOIN_ALLOW_SIMULATION_FALLBACK = 'true'         # fall back to sim if RPC fails

Write-Host "Environment variables set for REAL Bitcoin Core mode:" -ForegroundColor Green
Write-Host "  BITCOIN_NETWORK=$($env:BITCOIN_NETWORK)"
Write-Host "  BITCOIN_USE_REAL_NODE=$($env:BITCOIN_USE_REAL_NODE)"
Write-Host "  BITCOIN_RPC_URL=$($env:BITCOIN_RPC_URL)"
Write-Host "  BITCOIN_RPC_USER=$($env:BITCOIN_RPC_USER)"
Write-Host ""

Write-Host "To start the Quantum server with your real wallet:" -ForegroundColor Cyan
Write-Host "    node src\index.js" -ForegroundColor White
Write-Host "    # or the lighter server that also serves the standalone UI:"
Write-Host "    node start-server.js" -ForegroundColor White
Write-Host ""

Write-Host "Make sure bitcoind is running first:" -ForegroundColor Yellow
Write-Host "    & `"$BitcoindExe`" -datadir=`"$DataDir`" -wallet=$WalletName" -ForegroundColor White
Write-Host ""

Write-Host "Once both are running, the Bridge tab should talk to your real 'genisis' wallet via RPC." -ForegroundColor Green
Write-Host "Check /api/btc/diagnostics or the UI badge for 'real-node-rpc'." -ForegroundColor Green
Write-Host ""

# Optional: launch the server right now in this session
$launch = Read-Host "Launch 'node start-server.js' now with these settings? (y/n)"
if ($launch -match '^[Yy]') {
    Write-Host "Starting server... (Ctrl+C to stop)" -ForegroundColor Cyan
    & node start-server.js
}

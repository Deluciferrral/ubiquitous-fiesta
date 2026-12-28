@echo off
setlocal

echo.
echo ===============================================
echo  Quantum + Real Bitcoin Core (regtest)
echo ===============================================
echo.

REM Change to the directory of this script
cd /d "%~dp0"

REM Load common regtest settings (override with your own .env if you want)
set BITCOIN_NETWORK=regtest
set BITCOIN_USE_REAL_NODE=true
set BITCOIN_RPC_URL=http://127.0.0.1:18443
set BITCOIN_MIN_CONFIRMATIONS=1
set BITCOIN_ALLOW_SIMULATION_FALLBACK=true

REM Try to load additional vars (USER, PASSWORD etc) from .env.regtest produced by setup-bitcoin-regtest.ps1
REM This makes "real mode" actually activate (BitcoinNetworkBridge requires the creds for useRealBitcoinNode in older logic).
if exist ".env.regtest" (
    echo Loading Bitcoin RPC credentials from .env.regtest ...
    for /f "usebackq tokens=1,2 delims== eol=#" %%a in (".env.regtest") do (
        if not "%%a"=="" (
            set "%%a=%%b"
        )
    )
) else (
    echo WARNING: .env.regtest not found. Real RPC auth may be missing.
    echo Run first:  powershell -ExecutionPolicy Bypass -File .\setup-bitcoin-regtest.ps1
    echo Then re-run this .bat (or copy the printed values into a .env.regtest file).
)

echo [1/2] Starting the Quantum backend (this will also serve standalone UI + /api/btc/* powered by real bitcoind)
echo.

REM You must start bitcoind -regtest in another window first (see setup-bitcoin-regtest.ps1)
echo IMPORTANT: Make sure bitcoind is already running in regtest mode in another terminal!
echo Example:
echo    "E:\Bitcoin\daemon\bitcoind.exe" -regtest -datadir=%APPDATA%\Bitcoin -printtoconsole
echo.

pause

echo Starting node src\index.js ...
node src\index.js

pause
endlocal
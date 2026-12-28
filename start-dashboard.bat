@echo off
REM Quantum Blockchain   - One-Click Launcher (Windows)

set "SELECTED_NETWORK="

if /I "%~1"=="mainnet" set "SELECTED_NETWORK=mainnet"
if /I "%~1"=="testnet" set "SELECTED_NETWORK=testnet"
if /I "%~1"=="regtest" set "SELECTED_NETWORK=regtest"

if not defined SELECTED_NETWORK (
    echo.
    echo Select network:
    echo [1] mainnet
    echo [2] testnet
    echo [3] regtest
    set /p NETWORK_CHOICE=Enter choice ^(1-3, default 1^): 

    if "%NETWORK_CHOICE%"=="2" (
        set "SELECTED_NETWORK=testnet"
    ) else if "%NETWORK_CHOICE%"=="3" (
        set "SELECTED_NETWORK=regtest"
    ) else (
        set "SELECTED_NETWORK=mainnet"
    )
)

set "BITCOIN_NETWORK=%SELECTED_NETWORK%"
if /I "%SELECTED_NETWORK%"=="mainnet" (
    set "ETHEREUM_NETWORK=mainnet"
) else (
    set "ETHEREUM_NETWORK=sepolia"
)

echo.
echo 🚀 Quantum Blockchain Genesis - Dashboard Launcher
echo ==================================================
echo.
echo 🌐 Network: %SELECTED_NETWORK%
echo    BITCOIN_NETWORK=%BITCOIN_NETWORK%
echo    ETHEREUM_NETWORK=%ETHEREUM_NETWORK%
echo.

REM Check if Node.js is installed
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo ❌ Node.js is not installed. Please install Node.js first.
    pause
    exit /b 1
)

REM Check if npm dependencies are installed
if not exist "node_modules" (
    echo 📦 Installing dependencies...
    call npm install
)

echo 🌐 Starting web server...
echo.

REM Create a simple HTTP server script
(
    echo const http = require('http');
    echo const fs = require('fs');
    echo const path = require('path');
    echo.
    echo const PORT = 3000;
    echo const DASHBOARD_PATH = path.join(__dirname, 'dashboard.html');
    echo.
    echo const server = http.createServer((req, res) =^> {
    echo     if (req.url === '/' ^|^| req.url === '/dashboard') {
    echo         fs.readFile(DASHBOARD_PATH, (err, data) =^> {
    echo             if (err) {
    echo                 res.writeHead(404);
    echo                 res.end('Dashboard not found');
    echo             } else {
    echo                 res.writeHead(200, { 'Content-Type': 'text/html' });
    echo                 res.end(data);
    echo             }
    echo         });
    echo     } else {
    echo         res.writeHead(404);
    echo         res.end('Not Found');
    echo     }
    echo });
    echo.
    echo server.listen(PORT, () =^> {
    echo     console.log(`✅ Dashboard running at http://localhost:${PORT}`);
    echo     console.log('Press Ctrl+C to stop the server');
    echo });
) > _server.js

echo ✅ Dashboard is now running at:
echo    http://localhost:3000
echo.
echo 🌐 Opening in browser...
echo.

REM Open in default browser
start http://localhost:3000

REM Start the server
call node _server.js

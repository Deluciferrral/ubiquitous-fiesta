<#
.SYNOPSIS
    Helper to add RPC username/password to your Bitcoin Core setup at E:\Bitcoin
    so the Quantum bridge can authenticate easily.
#>

$confPath = 'E:\Bitcoin\bitcoin.conf'
$genisisDir = 'E:\Bitcoin\genisis'

Write-Host "This will append RPC settings for local access." -ForegroundColor Cyan
Write-Host "It will create/edit $confPath" -ForegroundColor Yellow

$rpcUser = Read-Host "Enter desired rpcuser (default: quantumbridge)"
if ([string]::IsNullOrWhiteSpace($rpcUser)) { $rpcUser = "quantumbridge" }

$rpcPass = Read-Host "Enter desired rpcpassword (or press Enter for a generated one)"
if ([string]::IsNullOrWhiteSpace($rpcPass)) {
    $rpcPass = -join ((65..90) + (97..122) + (48..57) | Get-Random -Count 24 | ForEach-Object {[char]$_})
    Write-Host "Generated password: $rpcPass" -ForegroundColor Green
}

$rpcBlock = @"

# Added by Quantum Genesis use-my-wallet helper
server=1
rpcuser=$rpcUser
rpcpassword=$rpcPass
rpcallowip=127.0.0.1
rpcbind=127.0.0.1
# Optional: more verbose for debugging
#debug=rpc
"@

# Append to the root conf (Bitcoin Core will pick it up)
Add-Content -Path $confPath -Value $rpcBlock -Encoding UTF8
Write-Host "Appended RPC settings to $confPath" -ForegroundColor Green

Write-Host ""
Write-Host "IMPORTANT: Restart bitcoind after this change." -ForegroundColor Red
Write-Host ""
Write-Host "Then use these environment variables for the Quantum app:" -ForegroundColor Cyan
Write-Host @"
`$env:BITCOIN_RPC_USER = "$rpcUser"
`$env:BITCOIN_RPC_PASSWORD = "$rpcPass"
`$env:BITCOIN_RPC_URL = "http://127.0.0.1:8332"
`$env:BITCOIN_USE_REAL_NODE = "true"
`$env:BITCOIN_NETWORK = "main"   # change to test if your wallet is on testnet3
"@
Write-Host ""
Write-Host "You can now run .\use-my-wallet.ps1 (after updating the credentials in it)" -ForegroundColor Green

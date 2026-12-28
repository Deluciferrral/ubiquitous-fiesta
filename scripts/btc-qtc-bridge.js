#!/usr/bin/env node
/**
 * BTC ↔ QTC bridge CLI
 * Usage:
 *   node scripts/btc-qtc-bridge.js status
 *   node scripts/btc-qtc-bridge.js deposit-info
 *   node scripts/btc-qtc-bridge.js verify <txHash> <btcAmount>
 *   node scripts/btc-qtc-bridge.js lock <txHash> <btcAmount> <quantumAddress>
 *   node scripts/btc-qtc-bridge.js burn <quantumAddress> <qtcAmount> <btcAddress>
 */

const BASE = process.env.BRIDGE_API_URL || 'http://localhost:3000';

async function api(method, path, body) {
    const res = await fetch(`${BASE}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json();
    if (!res.ok) {
        throw new Error(data.error || res.statusText);
    }
    return data;
}

async function main() {
    const [,, command, ...args] = process.argv;

    switch (command) {
        case 'status':
            console.log(JSON.stringify(await api('GET', '/api/bridge/status'), null, 2));
            break;
        case 'deposit-info':
            console.log(JSON.stringify(await api('GET', '/api/bridge/deposit-info'), null, 2));
            break;
        case 'verify': {
            const [txHash, amount] = args;
            console.log(JSON.stringify(await api('POST', '/api/bridge/verify-deposit', {
                bitcoinTxHash: txHash,
                amount: parseFloat(amount)
            }), null, 2));
            break;
        }
        case 'lock': {
            const [txHash, amount, quantumRecipient] = args;
            console.log(JSON.stringify(await api('POST', '/api/bridge/lock-bitcoin', {
                bitcoinTxHash: txHash,
                amount: parseFloat(amount),
                quantumRecipient
            }), null, 2));
            break;
        }
        case 'burn': {
            const [quantumSender, amount, bitcoinRecipient] = args;
            console.log(JSON.stringify(await api('POST', '/api/bridge/burn-quantum', {
                quantumSender,
                amount: parseFloat(amount),
                bitcoinRecipient
            }), null, 2));
            break;
        }
        default:
            console.log(`BTC ↔ QTC Bridge CLI (${BASE})

Commands:
  status
  deposit-info
  verify <txHash> <btcAmount>
  lock <txHash> <btcAmount> <quantumAddress>
  burn <quantumAddress> <qtcAmount> <btcAddress>
`);
            process.exit(command ? 1 : 0);
    }
}

main().catch((err) => {
    console.error('Error:', err.message);
    process.exit(1);
});
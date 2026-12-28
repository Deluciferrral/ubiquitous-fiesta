const { BitcoinNetworkBridge } = require('./BitcoinNetworkBridge');

const bitcoinNetworkBridge = new BitcoinNetworkBridge();

function registerBTCRoutes(app, bridge) {
    bridge = bridge || {}; // allow mounting without the higher-level bridge (used only for a couple of endpoints)
    app.post('/api/btc/wallet/create', (req, res) => {
        try {
            const wallet = bitcoinNetworkBridge.generateWallet();
            res.json({ success: true, wallet });
        } catch (error) {
            res.status(400).json({ error: error.message });
        }
    });

    app.post('/api/btc/faucet', async (req, res) => {
        try {
            const { address } = req.body;
            const faucetResult = await bitcoinNetworkBridge.requestTestnetFunds(address);
            // Return both wrapped (for old clients) and flattened fields so UI + scripts see txId/amount/newBalance-like info
            // when using real regtest (mirrors shape comments in btc-mock-server)
            const flat = {
                success: true,
                txId: faucetResult.txId || faucetResult.blockHashes?.[0],
                amount: faucetResult.amount || 50,
                newBalance: null, // not easily queryable without importprivkey; client can use address-info or explorer
                message: faucetResult.message || (faucetResult.simulated ? 'Simulated faucet' : 'Real regtest faucet via generatetoaddress')
            };
            res.json({ success: true, ...flat, faucetResult });
        } catch (error) {
            res.status(400).json({ error: error.message });
        }
    });

    app.post('/api/btc/send-real', async (req, res) => {
        try {
            const { address, amount } = req.body;
            if (!address || !amount) {
                throw new Error('Missing Bitcoin send address or amount');
            }
            const txId = await bitcoinNetworkBridge.sendBTC(address, amount, { requireReal: true });
            res.json({ success: true, mode: 'real-node-rpc', address, amount, txId });
        } catch (error) {
            res.status(400).json({
                error: error.message,
                help: 'Enable BITCOIN_USE_REAL_NODE=true and configure BITCOIN_RPC_URL, BITCOIN_RPC_USER, BITCOIN_RPC_PASSWORD.'
            });
        }
    });

    app.post('/api/btc/lock-to-quantum', async (req, res) => {
        try {
            const { fromAddress, btcAmount, quantumRecipient } = req.body;
            if (!fromAddress || !btcAmount || !quantumRecipient) {
                throw new Error('Missing required BTC lock parameters');
            }

            const amt = parseFloat(btcAmount);
            const qtcOut = Math.max(0, amt * 10000); // 1 BTC ~ 10k QTC demo rate

            let realInfo = null;
            if (bitcoinNetworkBridge.useRealBitcoinNode) {
                try {
                    // In real mode, at least verify the fromAddress has received funds on chain (via any path)
                    const received = await bitcoinNetworkBridge.callBitcoinRpc('getreceivedbyaddress', [fromAddress, 0]);
                    realInfo = {
                        onChainReceived: received,
                        note: 'Funds at address confirmed on regtest node. (Actual cross-chain lock typically sends to the bridge genesis address then calls /api/bridge/lock-bitcoin with the txid.)'
                    };
                    // Optional: if the address has balance we can consider the "lock" action valid for demo
                } catch (rpcErr) {
                    realInfo = { rpcNote: 'Could not query on-chain balance: ' + rpcErr.message };
                }
            }

            res.json({
                success: true,
                fromAddress,
                btcAmount: amt,
                quantumRecipient,
                qtcOut,
                mode: bitcoinNetworkBridge.useRealBitcoinNode ? 'real-node-rpc' : 'simulation',
                real: realInfo,
                message: realInfo
                    ? 'Real regtest lock simulation recorded (see note). Send BTC to bridge addr + use /api/bridge/lock-bitcoin for production flow.'
                    : 'Simulated lock (no on-chain movement). Use faucet first, then this for demo.'
            });
        } catch (error) {
            res.status(400).json({ error: error.message });
        }
    });

    app.get('/api/btc/address-info/:address', async (req, res) => {
        try {
            if (bridge && typeof bridge.getBitcoinAddressInfo === 'function') {
                const addressInfo = await bridge.getBitcoinAddressInfo(req.params.address);
                res.json(addressInfo);
            } else {
                res.json({ address: req.params.address, note: 'Address info requires full bridge initialization' });
            }
        } catch (error) {
            res.status(400).json({ error: error.message });
        }
    });

    app.get('/api/btc/stats', (req, res) => {
        if (bridge && typeof bridge.getBridgeStats === 'function') {
            res.json(bridge.getBridgeStats());
        } else {
            res.json({ totalLocked: 0, totalMinted: 0, note: 'Stats from higher-level bridge not available in this context' });
        }
    });

    app.get('/api/btc/diagnostics', async (req, res) => {
        try {
            const diagnostics = await bitcoinNetworkBridge.getDiagnostics();
            res.json({
                success: true,
                diagnostics,
                suggestions: diagnostics.rpcConnected
                    ? []
                    : [
                        'Set BITCOIN_USE_REAL_NODE=true to enable real sends.',
                        'Set BITCOIN_RPC_URL, BITCOIN_RPC_USER, and BITCOIN_RPC_PASSWORD.',
                        'Verify your Bitcoin node allows RPC connections from this app.'
                    ]
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });
}

module.exports = { registerBTCRoutes };
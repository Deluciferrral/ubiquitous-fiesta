const { BitcoinQuantumBridge } = require('./BitcoinBridge');
const { requireAdminKey, requireRealBitcoinInProduction } = require('../middleware/security');
const { createRateLimiter } = require('../middleware/rateLimit');

function registerBridgeRoutes(app, bridge) {
    if (!bridge) {
        throw new Error('Bitcoin bridge instance is required');
    }

    const bridgeLockRateLimit = createRateLimiter({
        max: parseInt(process.env.BRIDGE_LOCK_RATE_LIMIT || '10', 10),
        name: 'bridge-lock-bitcoin'
    });

    app.get('/api/bridge/status', (req, res) => {
        try {
            res.json({
                success: true,
                ...bridge.getBridgeStatus(),
                stats: bridge.getBridgeStats()
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.get('/api/bridge/deposit-info', (req, res) => {
        try {
            const status = bridge.getBridgeStatus();
            res.json({
                success: true,
                depositAddress: status.genesisBitcoinAddress,
                network: status.bitcoinNetwork,
                minConfirmations: status.minConfirmations,
                minBtcTransfer: status.minBtcTransfer,
                btcToQtcRate: status.btcToQtcRate,
                bridgeFee: status.bridgeFee,
                example: {
                    btc: 0.1,
                    qtcBeforeFee: bridge.btcToQtc(0.1),
                    qtcAfterFee: bridge.btcToQtc(0.1) * (1 - bridge.bridgeFee)
                },
                instructions: status.flow.lock
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/bridge/verify-deposit', requireRealBitcoinInProduction, async (req, res) => {
        try {
            const { bitcoinTxHash, amount } = req.body;
            if (!bitcoinTxHash) {
                return res.status(400).json({ error: 'bitcoinTxHash is required' });
            }
            const btcAmount = BitcoinQuantumBridge.parsePositiveAmount(amount, 'amount (BTC)');
            const verification = await bridge.verifyBitcoinDeposit(bitcoinTxHash, btcAmount);
            res.json({
                success: true,
                bitcoinTxHash,
                amountBtc: btcAmount,
                qtcMintEstimate: bridge.btcToQtc(btcAmount) * (1 - bridge.bridgeFee),
                ...verification
            });
        } catch (error) {
            res.status(400).json({ error: error.message });
        }
    });

    app.post('/api/bridge/lock-bitcoin', requireRealBitcoinInProduction, bridgeLockRateLimit, async (req, res) => {
        try {
            const { bitcoinTxHash, amount, quantumRecipient } = req.body;
            if (!bitcoinTxHash || !quantumRecipient) {
                return res.status(400).json({
                    error: 'bitcoinTxHash and quantumRecipient are required'
                });
            }
            const result = await bridge.lockBitcoinAndMint(bitcoinTxHash, amount, quantumRecipient);
            res.json({ success: true, ...result });
        } catch (error) {
            res.status(400).json({ error: error.message });
        }
    });

    const handleBurn = async (req, res) => {
        try {
            const { quantumSender, amount, bitcoinRecipient } = req.body;
            if (!quantumSender || !bitcoinRecipient) {
                return res.status(400).json({
                    error: 'quantumSender and bitcoinRecipient are required'
                });
            }
            const result = await bridge.burnQuantumAndUnlock(quantumSender, amount, bitcoinRecipient);
            res.json({ success: true, ...result });
        } catch (error) {
            res.status(400).json({ error: error.message });
        }
    };

    app.post('/api/bridge/burn-quantum', handleBurn);
    app.post('/api/bridge/release-bitcoin', handleBurn);
    app.post('/api/bridge/convert-qtc-btc', handleBurn);

    app.get('/api/bridge/transfer/:transferId', (req, res) => {
        const transfer = bridge.getTransferById(req.params.transferId);
        if (!transfer) {
            return res.status(404).json({ error: 'Transfer not found' });
        }
        res.json({ success: true, transfer });
    });

    app.get('/api/bridge/history/:address', (req, res) => {
        res.json({
            success: true,
            address: req.params.address,
            history: bridge.getTransferHistory(req.params.address)
        });
    });

    app.post('/api/bridge/pause', requireAdminKey, (req, res) => {
        bridge.pauseBridge();
        res.json({ success: true, paused: true });
    });

    app.post('/api/bridge/unpause', requireAdminKey, (req, res) => {
        bridge.unpauseBridge();
        res.json({ success: true, paused: false });
    });
}

module.exports = { registerBridgeRoutes };
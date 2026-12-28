const fs = require('fs');
const os = require('os');
const path = require('path');
const { QuantumBlockchain } = require('../src/blockchain/QuantumBlockchain');
const { BitcoinQuantumBridge } = require('../src/bitcoin/BitcoinBridge');
const { BridgeLedger } = require('../src/bitcoin/BridgeLedger');

function tempLedgerPath() {
    return path.join(os.tmpdir(), `bridge-ledger-test-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
}

describe('BridgeLedger', () => {
    let ledgerPath;

    beforeEach(() => {
        ledgerPath = tempLedgerPath();
    });

    afterEach(() => {
        if (ledgerPath && fs.existsSync(ledgerPath)) {
            fs.unlinkSync(ledgerPath);
        }
    });

    test('serializes and restores bridge state', () => {
        const ledger = new BridgeLedger({ path: ledgerPath });
        const bridge = {
            genesisAddress: 'bc1qtestaddress0000000000000000000000000000',
            bridgeContract: {
                address: 'qb1contract',
                bitcoinAddress: 'bc1qtestaddress0000000000000000000000000000',
                totalLocked: 0.01,
                totalMinted: 9990,
                transactions: [{ type: 'lock_and_mint' }],
                paused: false
            },
            lockedFunds: new Map([['id-1', { amount: 0.01, status: 'locked' }]]),
            pendingTransfers: new Map([['id-2', { amount: 100, status: 'pending' }]]),
            processedBitcoinDeposits: new Set(['abc:0']),
            transfersByAddress: new Map([['qb1addr', [{ transferId: 'id-1' }]]])
        };

        ledger.save(bridge);
        const restored = ledger.load();

        expect(restored.bridgeContract.totalLocked).toBe(0.01);
        expect(restored.lockedFunds.get('id-1').amount).toBe(0.01);
        expect(restored.pendingTransfers.get('id-2').status).toBe('pending');
        expect(restored.processedBitcoinDeposits.has('abc:0')).toBe(true);
        expect(restored.transfersByAddress.get('qb1addr')).toHaveLength(1);
    });

    test('restores locks and deposit deduplication after bridge restart', async () => {
        const blockchain = new QuantumBlockchain();
        const ledgerOptions = { path: ledgerPath };
        const txHash = 'c'.repeat(64);
        const recipient = 'qb1testrecipientaddress000000000000';

        const bridge1 = new BitcoinQuantumBridge(blockchain, { ledgerOptions });
        await bridge1.initializeBridge();
        const lockResult = await bridge1.lockBitcoinAndMint(txHash, 0.01, recipient);

        expect(fs.existsSync(ledgerPath)).toBe(true);

        const blockchain2 = new QuantumBlockchain();
        const bridge2 = new BitcoinQuantumBridge(blockchain2, { ledgerOptions });
        await bridge2.initializeBridge();

        const restoredTransfer = bridge2.getTransferById(lockResult.transferId);
        expect(restoredTransfer).toBeTruthy();
        expect(restoredTransfer.amount).toBe(0.01);
        expect(bridge2.getBridgeStats().totalLocked).toBeCloseTo(0.01, 8);
        expect(bridge2.getBridgeStats().processedDeposits).toBe(1);

        await expect(
            bridge2.lockBitcoinAndMint(txHash, 0.01, recipient)
        ).rejects.toThrow('already processed');
    });

    test('persists paused state across restart', async () => {
        const ledgerOptions = { path: ledgerPath };
        const bridge1 = new BitcoinQuantumBridge(new QuantumBlockchain(), { ledgerOptions });
        await bridge1.initializeBridge();
        bridge1.pauseBridge();

        const bridge2 = new BitcoinQuantumBridge(new QuantumBlockchain(), { ledgerOptions });
        await bridge2.initializeBridge();

        expect(bridge2.isBridgePaused()).toBe(true);
    });
});
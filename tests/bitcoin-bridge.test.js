const fs = require('fs');
const os = require('os');
const path = require('path');
const { QuantumBlockchain } = require('../src/blockchain/QuantumBlockchain');
const { BitcoinQuantumBridge } = require('../src/bitcoin/BitcoinBridge');

function tempLedgerPath() {
    return path.join(os.tmpdir(), `bridge-ledger-unit-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
}

describe('BitcoinQuantumBridge', () => {
    let blockchain;
    let bridge;
    let ledgerPath;

    beforeEach(async () => {
        ledgerPath = tempLedgerPath();
        blockchain = new QuantumBlockchain();
        bridge = new BitcoinQuantumBridge(blockchain, {
            ledgerOptions: { path: ledgerPath }
        });
        await bridge.initializeBridge();
    });

    afterEach(() => {
        if (ledgerPath && fs.existsSync(ledgerPath)) {
            fs.unlinkSync(ledgerPath);
        }
    });

    test('should initialize with stats and conversion rate', () => {
        const stats = bridge.getBridgeStats();
        expect(stats.btcToQtcRate).toBe(1000000);
        expect(stats.bridgeFee).toBe(0.001);
        expect(stats.genesisAddress).toBeDefined();
    });

    test('should convert BTC to QTC at bridge rate', () => {
        expect(bridge.btcToQtc(0.1)).toBe(100000);
        expect(bridge.qtcToBtc(100000)).toBe(0.1);
    });

    test('should lock BTC and mint QTC in simulation mode', async () => {
        const txHash = 'a'.repeat(64);
        const result = await bridge.lockBitcoinAndMint(txHash, 0.01, 'qb1testrecipientaddress000000000000');

        expect(result.success !== false).toBe(true);
        expect(result.qtcMinted).toBeCloseTo(9990, 0);
        expect(result.btcLocked).toBe(0.01);
        expect(bridge.getTransferById(result.transferId)).toBeTruthy();
    });

    test('should reject duplicate deposit processing', async () => {
        const txHash = 'b'.repeat(64);
        await bridge.lockBitcoinAndMint(txHash, 0.01, 'qb1testrecipientaddress000000000000');
        await expect(
            bridge.lockBitcoinAndMint(txHash, 0.01, 'qb1testrecipientaddress000000000000')
        ).rejects.toThrow('already processed');
    });

    test('should expose bridge status with deposit flow', () => {
        const status = bridge.getBridgeStatus();
        expect(status.pair).toBe('BTC ↔ QTC');
        expect(status.flow.lock.step1).toContain('bc1');
    });

    test('should reject simulated deposits in production', async () => {
        const previousNodeEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';

        try {
            await expect(
                bridge.verifyBitcoinDeposit('a'.repeat(64), 0.01)
            ).rejects.toThrow(/simulation is disabled in production/i);
        } finally {
            process.env.NODE_ENV = previousNodeEnv;
        }
    });
});
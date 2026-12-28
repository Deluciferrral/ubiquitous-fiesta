const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { QuantumBlockchain } = require('../src/blockchain/QuantumBlockchain');
const { BitcoinQuantumBridge } = require('../src/bitcoin/BitcoinBridge');
const { registerBridgeRoutes } = require('../src/bitcoin/bridge-routes');

function tempLedgerPath() {
    return path.join(os.tmpdir(), `bridge-ledger-routes-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
}

function buildApp(ledgerPath) {
    const app = express();
    app.use(express.json());
    const blockchain = new QuantumBlockchain();
    const bridge = new BitcoinQuantumBridge(blockchain, {
        ledgerOptions: { path: ledgerPath }
    });
    registerBridgeRoutes(app, bridge);
    return { app, bridge };
}

describe('Bridge routes', () => {
    let app;
    let bridge;
    let ledgerPath;
    const originalEnv = process.env;

    beforeEach(async () => {
        ledgerPath = tempLedgerPath();
        process.env = { ...originalEnv, NODE_ENV: 'test' };
        delete process.env.ADMIN_API_KEY;
        const built = buildApp(ledgerPath);
        app = built.app;
        bridge = built.bridge;
        await bridge.initializeBridge();
    });

    afterEach(() => {
        if (ledgerPath && fs.existsSync(ledgerPath)) {
            fs.unlinkSync(ledgerPath);
        }
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('GET /api/bridge/status exposes pair and deposit address', async () => {
        const res = await request(app).get('/api/bridge/status');
        expect(res.status).toBe(200);
        expect(res.body.pair).toBe('BTC ↔ QTC');
        expect(res.body.genesisBitcoinAddress).toMatch(/^bc1/);
        expect(res.body.btcToQtcRate).toBeGreaterThan(0);
    });

    test('POST /api/bridge/lock-bitcoin mints QTC from simulated BTC deposit', async () => {
        const res = await request(app)
            .post('/api/bridge/lock-bitcoin')
            .send({
                bitcoinTxHash: 'd'.repeat(64),
                amount: 0.01,
                quantumRecipient: 'qb1testrecipientaddress000000000000'
            });

        expect(res.status).toBe(200);
        expect(res.body.qtcMinted).toBeCloseTo(9990, 0);
        expect(res.body.transferId).toBeTruthy();
    });

    test('POST /api/bridge/pause requires admin key when configured', async () => {
        process.env.ADMIN_API_KEY = 'test-admin-key';

        const denied = await request(app).post('/api/bridge/pause').send({});
        expect(denied.status).toBe(401);

        const allowed = await request(app)
            .post('/api/bridge/pause')
            .set('x-admin-api-key', 'test-admin-key')
            .send({});

        expect(allowed.status).toBe(200);
        expect(allowed.body.paused).toBe(true);
    });

    test('POST /api/bridge/lock-bitcoin rejects simulation in production', async () => {
        const previousNodeEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';

        try {
            const res = await request(app)
                .post('/api/bridge/lock-bitcoin')
                .send({
                    bitcoinTxHash: 'e'.repeat(64),
                    amount: 0.01,
                    quantumRecipient: 'qb1testrecipientaddress000000000000'
                });

            expect(res.status).toBe(503);
            expect(res.body.error).toMatch(/real-node verification/i);
        } finally {
            process.env.NODE_ENV = previousNodeEnv;
        }
    });

    test('POST /api/bridge/lock-bitcoin is rate limited', async () => {
        const previousRateLimitFlag = process.env.RATE_LIMIT_ENABLED_IN_TEST;
        const previousLockLimit = process.env.BRIDGE_LOCK_RATE_LIMIT;
        process.env.RATE_LIMIT_ENABLED_IN_TEST = 'true';
        process.env.BRIDGE_LOCK_RATE_LIMIT = '2';

        try {
            const rateLimitLedger = tempLedgerPath();
            const built = buildApp(rateLimitLedger);
            await built.bridge.initializeBridge();
            const limitedApp = built.app;

            const payload = {
                bitcoinTxHash: 'f'.repeat(64),
                amount: 0.01,
                quantumRecipient: 'qb1testrecipientaddress000000000000'
            };

            const first = await request(limitedApp).post('/api/bridge/lock-bitcoin').send(payload);
            const second = await request(limitedApp).post('/api/bridge/lock-bitcoin').send({
                ...payload,
                bitcoinTxHash: '0'.repeat(64)
            });
            const third = await request(limitedApp).post('/api/bridge/lock-bitcoin').send({
                ...payload,
                bitcoinTxHash: '1'.repeat(64)
            });

            expect(first.status).toBe(200);
            expect(second.status).toBe(200);
            expect(third.status).toBe(429);
            expect(third.body.error).toMatch(/too many requests/i);

            if (fs.existsSync(rateLimitLedger)) {
                fs.unlinkSync(rateLimitLedger);
            }
        } finally {
            if (previousRateLimitFlag === undefined) {
                delete process.env.RATE_LIMIT_ENABLED_IN_TEST;
            } else {
                process.env.RATE_LIMIT_ENABLED_IN_TEST = previousRateLimitFlag;
            }
            if (previousLockLimit === undefined) {
                delete process.env.BRIDGE_LOCK_RATE_LIMIT;
            } else {
                process.env.BRIDGE_LOCK_RATE_LIMIT = previousLockLimit;
            }
        }
    });
});
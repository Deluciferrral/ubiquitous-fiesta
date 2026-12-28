const request = require('supertest');
const QuantumGenesisApp = require('../src/index');

describe('wallet import rate limiting', () => {
    let app;
    const originalEnv = process.env;

    beforeEach(() => {
        process.env = {
            ...originalEnv,
            NODE_ENV: 'test',
            BRIDGE_LEDGER_DISABLED: 'true',
            RATE_LIMIT_ENABLED_IN_TEST: 'true',
            WALLET_IMPORT_RATE_LIMIT: '2'
        };
        app = new QuantumGenesisApp();
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('returns 429 after too many import attempts', async () => {
        const payload = {
            seedPhrase: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
        };

        expect((await request(app.app).post('/api/wallet/import').send(payload)).status).toBe(200);
        expect((await request(app.app).post('/api/wallet/import').send(payload)).status).toBe(200);

        const blocked = await request(app.app).post('/api/wallet/import').send(payload);
        expect(blocked.status).toBe(429);
        expect(blocked.body.error).toMatch(/too many requests/i);
    });
});
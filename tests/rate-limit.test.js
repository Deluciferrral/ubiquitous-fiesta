const express = require('express');
const request = require('supertest');
const { createRateLimiter } = require('../src/middleware/rateLimit');

describe('rate limit middleware', () => {
    const originalEnv = process.env;

    beforeEach(() => {
        process.env = {
            ...originalEnv,
            RATE_LIMIT_ENABLED_IN_TEST: 'true',
            RATE_LIMIT_WINDOW_MS: '60000'
        };
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('returns 429 after exceeding the configured limit', async () => {
        const app = express();
        app.use(express.json());
        app.post(
            '/limited',
            createRateLimiter({ max: 2, windowMs: 60000, name: 'test-limited' }),
            (req, res) => res.json({ ok: true })
        );

        expect((await request(app).post('/limited').send({})).status).toBe(200);
        expect((await request(app).post('/limited').send({})).status).toBe(200);

        const blocked = await request(app).post('/limited').send({});
        expect(blocked.status).toBe(429);
        expect(blocked.body.retryAfterSec).toBeGreaterThan(0);
    });
});
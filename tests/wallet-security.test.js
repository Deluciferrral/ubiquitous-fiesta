const request = require('supertest');
const { QuantumWallet } = require('../src/wallet/QuantumWallet');
const { WalletSecretVault } = require('../src/wallet/WalletSecretVault');
const { SecureWalletStore } = require('../src/wallet/SecureWalletStore');
const { MultiCoinWalletService } = require('../src/wallet/MultiCoinWalletService');
const QuantumGenesisApp = require('../src/index');

const TEST_KEY = 'a'.repeat(64);

describe('wallet security', () => {
    const originalEnv = process.env;

    beforeEach(() => {
        process.env = {
            ...originalEnv,
            NODE_ENV: 'test',
            BRIDGE_LEDGER_DISABLED: 'true'
        };
        delete process.env.WALLET_ENCRYPTION_KEY;
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('WalletSecretVault encrypts and decrypts secrets', () => {
        const vault = new WalletSecretVault({
            key: TEST_KEY,
            requireEncryption: false
        });
        const payload = vault.encryptSecret('super-secret-value');
        expect(payload.encrypted).toBe(true);
        expect(vault.decryptSecret(payload)).toBe('super-secret-value');
    });

    test('SecureWalletStore round-trips encrypted wallets', () => {
        const store = new SecureWalletStore({
            vaultOptions: { key: TEST_KEY, requireEncryption: false }
        });
        const wallet = new QuantumWallet();
        store.set(wallet.address, wallet);

        const restored = store.get(wallet.address);
        expect(restored.address).toBe(wallet.address);
        expect(restored.privateKey).toBe(wallet.privateKey);
    });

    test('MultiCoinWalletService stores encrypted profile secrets', () => {
        const service = new MultiCoinWalletService({
            vaultOptions: { key: TEST_KEY, requireEncryption: false }
        });
        const { profile } = service.createWalletProfile({ label: 'secure' });
        const stored = service.getProfile(profile.id);

        expect(stored.secrets.privateKey.encrypted).toBe(true);
        expect(stored.secrets.seedPhrase.encrypted).toBe(true);
        expect(service.getPublicProfile(profile.id).wallets.qtc.address).toContain('qb1');
    });

    test('blocks server-side wallet generation in production', async () => {
        process.env.NODE_ENV = 'production';
        const app = new QuantumGenesisApp();

        const seed = await request(app.app).post('/api/wallet/seed/generate').send({ wordCount: 12 });
        const create = await request(app.app).post('/api/wallet/create').send({});
        const multicoin = await request(app.app).post('/api/wallets/multicoin/create').send({ label: 'x' });
        const usdc = await request(app.app).post('/api/wallet/usdc/create').send({ network: 'mainnet' });

        expect(seed.status).toBe(403);
        expect(create.status).toBe(403);
        expect(multicoin.status).toBe(403);
        expect(usdc.status).toBe(403);
    });

    test('USDC/USDT create omit private keys when secret export is disabled', async () => {
        const secretsSpy = jest
            .spyOn(require('../src/middleware/security'), 'walletSecretsAllowed')
            .mockReturnValue(false);

        const app = new QuantumGenesisApp();

        const usdc = await request(app.app).post('/api/wallet/usdc/create').send({ network: 'mainnet' });
        const usdt = await request(app.app).post('/api/wallet/usdt/create').send({ network: 'mainnet' });

        expect(usdc.status).toBe(200);
        expect(usdc.body.address).toMatch(/^0x/);
        expect(usdc.body.privateKey).toBeUndefined();
        expect(usdc.body.privateKeyRedacted).toBe(true);

        expect(usdt.status).toBe(200);
        expect(usdt.body.address).toMatch(/^0x/);
        expect(usdt.body.privateKey).toBeUndefined();
        expect(usdt.body.privateKeyRedacted).toBe(true);

        secretsSpy.mockRestore();
    });
});
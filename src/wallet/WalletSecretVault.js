const crypto = require('crypto');
const { isProduction } = require('../middleware/security');

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

class WalletSecretVault {
    constructor(options = {}) {
        this.key = this.resolveKey(options.key);
        this.requireEncryption = options.requireEncryption ?? isProduction();
    }

    isEnabled() {
        return Boolean(this.key);
    }

    assertReady() {
        if (this.requireEncryption && !this.isEnabled()) {
            throw new Error('WALLET_ENCRYPTION_KEY is required in production when server wallets are enabled');
        }
    }

    resolveKey(explicitKey) {
        const raw = explicitKey || process.env.WALLET_ENCRYPTION_KEY || '';
        if (!raw) {
            return null;
        }

        const normalized = raw.trim();
        if (/^[0-9a-fA-F]{64}$/.test(normalized)) {
            return Buffer.from(normalized, 'hex');
        }

        const secret = process.env.WALLET_ENCRYPTION_SECRET || normalized;
        return crypto.scryptSync(secret, 'quantum-wallet-vault', 32, SCRYPT_OPTIONS);
    }

    encryptSecret(plaintext) {
        this.assertReady();
        if (!this.isEnabled()) {
            return { plaintext };
        }

        const iv = crypto.randomBytes(IV_BYTES);
        const cipher = crypto.createCipheriv(ALGORITHM, this.key, iv);
        const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
        const tag = cipher.getAuthTag();

        return {
            encrypted: true,
            iv: iv.toString('hex'),
            tag: tag.toString('hex'),
            data: encrypted.toString('hex')
        };
    }

    decryptSecret(payload) {
        if (!payload) {
            return null;
        }
        if (!payload.encrypted) {
            return payload.plaintext ?? null;
        }

        this.assertReady();
        const decipher = crypto.createDecipheriv(
            ALGORITHM,
            this.key,
            Buffer.from(payload.iv, 'hex')
        );
        decipher.setAuthTag(Buffer.from(payload.tag, 'hex'));
        const decrypted = Buffer.concat([
            decipher.update(Buffer.from(payload.data, 'hex')),
            decipher.final()
        ]);
        return decrypted.toString('utf8');
    }

    encryptWalletSecrets(wallet) {
        return {
            privateKey: this.encryptSecret(wallet.privateKey),
            seedPhrase: wallet.seedPhrase || wallet.getSeedPhrase?.()
                ? this.encryptSecret(wallet.seedPhrase || wallet.getSeedPhrase())
                : null
        };
    }

    encryptProfileSecrets(secrets) {
        return {
            privateKey: this.encryptSecret(secrets.privateKey),
            seedPhrase: this.encryptSecret(secrets.seedPhrase)
        };
    }
}

module.exports = { WalletSecretVault };
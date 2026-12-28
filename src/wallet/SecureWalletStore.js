const { QuantumWallet } = require('./QuantumWallet');
const { WalletSecretVault } = require('./WalletSecretVault');

class SecureWalletStore {
    constructor(options = {}) {
        this.vault = options.vault || new WalletSecretVault(options.vaultOptions);
        this.entries = new Map();
    }

    set(address, wallet) {
        if (!(wallet instanceof QuantumWallet)) {
            throw new Error('SecureWalletStore only accepts QuantumWallet instances');
        }

        if (this.vault.isEnabled()) {
            this.entries.set(address, {
                address: wallet.address,
                publicKey: wallet.publicKey,
                secrets: this.vault.encryptWalletSecrets(wallet)
            });
            return;
        }

        this.entries.set(address, { live: wallet });
    }

    get(address) {
        const entry = this.entries.get(address);
        if (!entry) {
            return null;
        }
        if (entry.live) {
            return entry.live;
        }

        const privateKey = this.vault.decryptSecret(entry.secrets.privateKey);
        const seedPhrase = entry.secrets.seedPhrase
            ? this.vault.decryptSecret(entry.secrets.seedPhrase)
            : null;

        return seedPhrase
            ? QuantumWallet.fromSeedPhrase(seedPhrase)
            : QuantumWallet.fromPrivateKey(privateKey);
    }

    has(address) {
        return this.entries.has(address);
    }

    delete(address) {
        return this.entries.delete(address);
    }

    keys() {
        return this.entries.keys();
    }

    get size() {
        return this.entries.size;
    }
}

module.exports = { SecureWalletStore };
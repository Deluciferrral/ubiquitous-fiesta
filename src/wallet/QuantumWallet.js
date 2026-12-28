const crypto = require('crypto');
const { EventEmitter } = require('events');
const bip39 = require('bip39');
const {
    TX_VERSION,
    CHAIN_ID,
    QUANTUM_PROOF_ALGORITHM,
    DEFAULT_DERIVATION_PATH,
    SIGNATURE_SCHEMES,
    canonicalize,
    calculateTransactionHash,
    signTransactionHash,
    verifyTransactionSignature,
    generateQuantumProof,
    verifyQuantumProof,
    derivePrivateKeyFromSeed,
    deriveIdentityPublicKey,
    deriveQuantumAddress,
    deriveEthereumAddress,
    toChecksumAddress,
    isValidQuantumAddress,
    isValidEthereumAddress,
    isValidRecipientAddress,
    encryptSecret,
    decryptSecret
} = require('./QuantumCrypto');

class QuantumTransaction extends EventEmitter {
    constructor(fromAddress, toAddress, amount, data = {}, options = {}) {
        super();

        if (fromAddress !== null && !isValidRecipientAddress(fromAddress)) {
            throw new Error('Invalid sender address');
        }

        if (toAddress !== null && !isValidRecipientAddress(toAddress)) {
            throw new Error('Invalid recipient address');
        }

        if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
            throw new Error('Transaction amount must be a positive number');
        }

        this.version = options.version ?? 1;
        this.chainId = options.chainId ?? CHAIN_ID;
        this.fromAddress = fromAddress;
        this.toAddress = toAddress;
        this.amount = amount;
        this.nonce = options.nonce ?? 0;
        this.timestamp = options.timestamp ?? Date.now();
        this.data = canonicalize(data);
        this.signature = null;
        this.signingPublicKey = null;
        this.signatureScheme = null;
        this.proofAlgorithm = QUANTUM_PROOF_ALGORITHM;
        this.quantumProof = null;
        this._signed = false;
        this.txHash = this.calculateHash();
    }

    calculateHash() {
        return calculateTransactionHash(this);
    }

    getPayload() {
        return {
            version: this.version,
            chainId: this.chainId,
            fromAddress: this.fromAddress,
            toAddress: this.toAddress,
            amount: this.amount,
            nonce: this.nonce,
            timestamp: this.timestamp,
            data: this.data,
            txHash: this.txHash
        };
    }

    signTransaction(signingKey, options = {}) {
        if (this._signed) {
            throw new Error('Transaction is already signed');
        }

        const signerAddress = signingKey.address
            || (signingKey.getPublic && signingKey.getPublic('hex'));

        if (signerAddress !== this.fromAddress) {
            throw new Error('You cannot sign transactions for other wallets!');
        }

        const hashTx = this.calculateHash();

        if (signingKey.privateKey && !signingKey.sign) {
            const signed = signTransactionHash(hashTx, signingKey.privateKey, {
                legacy: options.legacy === true || this.version < TX_VERSION
            });

            this.signature = signed.signature;
            this.signingPublicKey = signed.signingPublicKey;
            this.signatureScheme = signed.signatureScheme;
        } else if (typeof signingKey.sign === 'function') {
            const sig = signingKey.sign(hashTx, 'base64');
            this.signature = sig.toDER('hex');
            this.signingPublicKey = signingKey.getPublic(true, 'hex');
            this.signatureScheme = SIGNATURE_SCHEMES.SECP256K1;
        } else {
            throw new Error('Unsupported signing key');
        }

        this.quantumProof = generateQuantumProof({
            algorithm: this.proofAlgorithm,
            timestamp: this.timestamp,
            hash: this.txHash,
            signature: this.signature,
            signingPublicKey: this.signingPublicKey
        });

        this._signed = true;
        this.emit('signed', this.getPayload());
    }

    verifySignature() {
        return verifyTransactionSignature(this);
    }

    verifyProof() {
        return verifyQuantumProof(this);
    }

    isValid(options = {}) {
        if (this.fromAddress === null) {
            return true;
        }

        if (!this.signature || this.signature.length === 0) {
            throw new Error('No signature in this transaction');
        }

        const requireCryptographicProof = options.strict !== false;

        if (requireCryptographicProof) {
            if (!this.verifySignature()) {
                return false;
            }

            if (!this.verifyProof()) {
                return false;
            }
        }

        return true;
    }

    toJSON() {
        return {
            version: this.version,
            chainId: this.chainId,
            fromAddress: this.fromAddress,
            toAddress: this.toAddress,
            amount: this.amount,
            nonce: this.nonce,
            timestamp: this.timestamp,
            data: this.data,
            signature: this.signature,
            signingPublicKey: this.signingPublicKey,
            signatureScheme: this.signatureScheme,
            proofAlgorithm: this.proofAlgorithm,
            quantumProof: this.quantumProof,
            txHash: this.txHash
        };
    }

    static fromJSON(payload) {
        const transaction = new QuantumTransaction(
            payload.fromAddress,
            payload.toAddress,
            payload.amount,
            payload.data || {},
            {
                version: payload.version,
                chainId: payload.chainId,
                nonce: payload.nonce,
                timestamp: payload.timestamp
            }
        );

        transaction.signature = payload.signature || null;
        transaction.signingPublicKey = payload.signingPublicKey || null;
        transaction.signatureScheme = payload.signatureScheme || null;
        transaction.proofAlgorithm = payload.proofAlgorithm || QUANTUM_PROOF_ALGORITHM;
        transaction.quantumProof = payload.quantumProof || null;
        transaction._signed = !!payload.signature;
        transaction.txHash = payload.txHash || transaction.calculateHash();

        return transaction;
    }

    static verify(transaction) {
        const instance = transaction instanceof QuantumTransaction
            ? transaction
            : QuantumTransaction.fromJSON(transaction);

        return instance.isValid();
    }
}

class QuantumWallet extends EventEmitter {
    constructor(privateKey = null, seedPhrase = null, options = {}) {
        super();
        this.derivationPath = options.derivationPath || DEFAULT_DERIVATION_PATH;
        this.chainId = options.chainId || CHAIN_ID;

        if (seedPhrase) {
            this.seedPhrase = seedPhrase.trim();
            this.privateKey = this.derivePrivateKeyFromSeed(this.seedPhrase, this.derivationPath);
        } else if (privateKey) {
            this.privateKey = privateKey.trim();
            this.seedPhrase = null;
        } else {
            this.seedPhrase = bip39.generateMnemonic(256);
            this.privateKey = this.derivePrivateKeyFromSeed(this.seedPhrase, this.derivationPath);
        }

        this.publicKey = this.generatePublicKey();
        this.address = this.generateAddress();
        this.balance = 0;
        this.transactions = [];
        this.nextNonce = 0;
        this.createdAt = new Date().toISOString();
    }

    derivePrivateKeyFromSeed(seedPhrase, derivationPath = this.derivationPath) {
        if (!bip39.validateMnemonic(seedPhrase)) {
            throw new Error('Invalid seed phrase');
        }

        const seed = bip39.mnemonicToSeedSync(seedPhrase);
        return derivePrivateKeyFromSeed(seed, derivationPath);
    }

    static generateNewSeedPhrase(wordCount = 24) {
        const bits = wordCount === 12 ? 128 : 256;
        return bip39.generateMnemonic(bits);
    }

    static fromSeedPhrase(seedPhrase, options = {}) {
        const normalized = seedPhrase.trim();
        if (!bip39.validateMnemonic(normalized)) {
            throw new Error('Invalid seed phrase');
        }

        return new QuantumWallet(null, normalized, options);
    }

    static fromPrivateKey(privateKey, options = {}) {
        if (!privateKey || typeof privateKey !== 'string') {
            throw new Error('Private key is required');
        }

        return new QuantumWallet(privateKey, null, options);
    }

    static fromJSON(payload) {
        if (payload.seedPhrase) {
            return QuantumWallet.fromSeedPhrase(payload.seedPhrase, {
                derivationPath: payload.derivationPath || DEFAULT_DERIVATION_PATH,
                chainId: payload.chainId || CHAIN_ID
            });
        }

        return QuantumWallet.fromPrivateKey(payload.privateKey, {
            derivationPath: payload.derivationPath || DEFAULT_DERIVATION_PATH,
            chainId: payload.chainId || CHAIN_ID
        });
    }

    static isValidAddress(address, format = 'any') {
        if (format === 'quantum') {
            return isValidQuantumAddress(address);
        }

        if (format === 'ethereum') {
            return isValidEthereumAddress(address);
        }

        return isValidRecipientAddress(address);
    }

    getSeedPhrase() {
        return this.seedPhrase;
    }

    exportForBackup(options = {}) {
        const backup = {
            version: 2,
            chainId: this.chainId,
            derivationPath: this.derivationPath,
            address: this.address,
            publicKey: this.publicKey,
            createdAt: this.createdAt,
            addresses: this.getAllAddresses()
        };

        if (options.includeSecrets === true) {
            backup.seedPhrase = this.seedPhrase;
            backup.privateKey = this.privateKey;
        }

        if (options.password) {
            return {
                encrypted: true,
                payload: encryptSecret(JSON.stringify({
                    ...backup,
                    seedPhrase: this.seedPhrase,
                    privateKey: this.privateKey
                }), options.password)
            };
        }

        return backup;
    }

    static importFromEncryptedBackup(encryptedBackup, password) {
        const decrypted = decryptSecret(encryptedBackup.payload || encryptedBackup, password);
        return QuantumWallet.fromJSON(JSON.parse(decrypted));
    }

    generatePublicKey() {
        return deriveIdentityPublicKey(this.privateKey);
    }

    generateAddress() {
        return deriveQuantumAddress(this.publicKey);
    }

    generateEthereumAddress() {
        return deriveEthereumAddress(this.publicKey);
    }

    toChecksumAddress(address) {
        return toChecksumAddress(address);
    }

    getAllAddresses() {
        return {
            quantum: this.address,
            ethereum: this.generateEthereumAddress(),
            publicKey: this.publicKey
        };
    }

    getNextNonce() {
        return this.nextNonce;
    }

    signTransaction(transaction, options = {}) {
        transaction.signTransaction(this, options);
    }

    createTransaction(toAddress, amount, data = {}, options = {}) {
        if (!isValidRecipientAddress(toAddress)) {
            throw new Error('Invalid recipient address');
        }

        const transaction = new QuantumTransaction(
            this.address,
            toAddress,
            amount,
            data,
            {
                version: options.version ?? TX_VERSION,
                chainId: this.chainId,
                nonce: options.nonce ?? this.nextNonce++
            }
        );

        this.signTransaction(transaction, options);
        this.transactions.push(transaction);
        this.emit('transactionCreated', transaction);
        return transaction;
    }

    async sendTransaction(blockchain, toAddress, amount, data = {}, options = {}) {
        const transaction = this.createTransaction(toAddress, amount, data, options);
        blockchain.addTransaction(transaction);
        return transaction;
    }

    estimateFee(blockchain, amount, feeMarket = {}) {
        const preview = new QuantumTransaction(
            this.address,
            this.address,
            amount,
            feeMarket ? { feeMarket } : {},
            {
                version: TX_VERSION,
                chainId: this.chainId,
                nonce: this.nextNonce
            }
        );

        if (typeof blockchain.quoteTransactionFee === 'function') {
            return blockchain.quoteTransactionFee(preview);
        }

        if (typeof blockchain.calculateTransactionFee === 'function') {
            return {
                fee: blockchain.calculateTransactionFee(preview),
                effectiveFeeRate: blockchain.baseTransactionFeeRate || 0
            };
        }

        return { fee: 0, effectiveFeeRate: 0 };
    }

    getBalance(blockchain) {
        return blockchain.getBalance(this.address);
    }

    getTransactionHistory(blockchain) {
        return blockchain.getTransactionHistory(this.address);
    }

    toJSON() {
        return {
            version: 2,
            chainId: this.chainId,
            derivationPath: this.derivationPath,
            address: this.address,
            publicKey: this.publicKey,
            nextNonce: this.nextNonce,
            createdAt: this.createdAt,
            addresses: this.getAllAddresses()
        };
    }
}

module.exports = {
    QuantumTransaction,
    QuantumWallet,
    TX_VERSION,
    CHAIN_ID,
    SIGNATURE_SCHEMES,
    QUANTUM_PROOF_ALGORITHM
};
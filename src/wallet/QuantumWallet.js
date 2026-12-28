'use strict';

const crypto = require('crypto');
const { EventEmitter } = require('events');
const bip39 = require('bip39');

const {
  ALGORITHM,
  SIZE,
  seedFromMnemonic,
  generateKeypairFromSeed,
  sign,
  publicKeyToAddress,
  toHex,
  fromHex,
} = require('../crypto/mlDsa');
const mlKem = require('../crypto/mlKem');
const { sealBackup, openBackup } = require('../crypto/sealedBackup');
const { DOMAIN, ENCODING, messageHash } = require('../crypto/txMessage');
const { verifyTransactionSignature } = require('../crypto/verifyTx');

/**
 * Quantum-resistant transaction system for DeFi operations (ML-DSA-65)
 */

class QuantumTransaction extends EventEmitter {
  constructor(fromAddress, toAddress, amount, data = {}) {
    super();
    this.fromAddress = fromAddress;
    this.toAddress = toAddress;
    this.amount = amount;
    this.timestamp = Date.now();
    this.data = data;
    this.signature = null;
    this.quantumProof = null;
    this.maxFee = undefined;
    this.chainId = undefined;
    this.txHash = this.calculateHash();
  }

  /**
   * Display / legacy field hash (not the signed message hash).
   */
  calculateHash() {
    return crypto
      .createHash('sha3-256')
      .update(
        String(this.fromAddress) +
          String(this.toAddress) +
          String(this.amount) +
          String(this.timestamp) +
          JSON.stringify(this.data)
      )
      .digest('hex');
  }

  /**
   * Sign with wallet ML-DSA-65 secret key over the canonical message hash.
   * @param {QuantumWallet} wallet
   * @param {{ maxFee?: number, chainId?: number }} opts
   */
  signTransaction(wallet, opts = {}) {
    const publicAddress = wallet.address || (wallet.getPublic && wallet.getPublic('hex'));

    if (publicAddress !== this.fromAddress) {
      throw new Error('You cannot sign transactions for other wallets!');
    }

    const maxFee = opts.maxFee ?? this.maxFee ?? (this.data && this.data.maxFee);
    if (typeof maxFee !== 'number' || !Number.isFinite(maxFee) || maxFee < 0) {
      throw new Error('maxFee must be a finite number >= 0');
    }

    const chainId = opts.chainId ?? this.chainId ?? 1337;
    this.maxFee = maxFee;
    this.chainId = chainId;

    const hash = messageHash({
      fromAddress: this.fromAddress,
      toAddress: this.toAddress,
      amount: this.amount,
      maxFee: this.maxFee,
      timestamp: this.timestamp,
      chainId: this.chainId,
      data: this.data || {},
    });

    const skHex = wallet.secretKey || wallet.privateKey;
    if (!skHex) {
      throw new Error('Wallet has no secretKey');
    }

    this.signature = toHex(sign(fromHex(skHex), hash));

    const messageHashHex = Buffer.from(hash).toString('hex');
    this.quantumProof = {
      version: 1,
      algorithm: ALGORITHM,
      encoding: ENCODING,
      domain: DOMAIN,
      chainId: this.chainId,
      publicKey: wallet.publicKey,
      messageHash: messageHashHex,
    };

    // Align txHash with signed message hash for consumers that key by hash
    this.txHash = messageHashHex;
  }

  /**
   * Verify ML-DSA-65 signature via shared verifyTx helper.
   * fee defaults to 0 for pre-mempool checks (chain assigns fee later).
   * @param {number} chainId
   * @returns {boolean}
   */
  isValid(chainId = 1337) {
    if (this.fromAddress === null) return true;

    const result = verifyTransactionSignature(
      { ...this, fee: this.fee ?? 0 },
      { chainId }
    );
    return result.ok === true;
  }
}

class QuantumWallet {
  /**
   * @param {string|null} privateKey - optional secretKey hex (compat) or 32-byte seed hex
   * @param {string|null} seedPhrase - BIP-39 mnemonic (preferred restore path)
   */
  constructor(privateKey = null, seedPhrase = null) {
    if (seedPhrase) {
      if (!bip39.validateMnemonic(seedPhrase)) {
        throw new Error('Invalid seed phrase');
      }
      this.seedPhrase = seedPhrase;
      const seed = seedFromMnemonic(seedPhrase);
      const kp = generateKeypairFromSeed(seed);
      this.secretKey = toHex(kp.secretKey);
      this.publicKey = toHex(kp.publicKey);
    } else if (!privateKey) {
      // Single source of truth: random 24-word phrase → ML-DSA keypair
      this.seedPhrase = bip39.generateMnemonic(256);
      const seed = seedFromMnemonic(this.seedPhrase);
      const kp = generateKeypairFromSeed(seed);
      this.secretKey = toHex(kp.secretKey);
      this.publicKey = toHex(kp.publicKey);
    } else {
      // Compat: privateKey as 32-byte seed hex, or full ML-DSA secretKey hex
      this.seedPhrase = null;
      const keyBytes = fromHex(privateKey);
      if (keyBytes.length === SIZE.seed) {
        const kp = generateKeypairFromSeed(keyBytes);
        this.secretKey = toHex(kp.secretKey);
        this.publicKey = toHex(kp.publicKey);
      } else if (keyBytes.length === SIZE.secretKey) {
        // Full secret key without public key — cannot address; require seedPhrase
        throw new Error(
          'Cannot restore from secretKey alone; use fromSeedPhrase(seedPhrase) or a 32-byte seed hex'
        );
      } else {
        throw new Error(
          `Invalid privateKey length: expected ${SIZE.seed} or ${SIZE.secretKey} bytes`
        );
      }
    }

    // Compat alias used by older call sites
    this.privateKey = this.secretKey;
    this.address = publicKeyToAddress(this.publicKey);
    this.balance = 0;
    this.transactions = [];

    // ML-KEM-768 keypair for sealed backup receive (lazy-ready via ensureKemKeys)
    this.kemPublicKey = null;
    this.kemSecretKey = null;
    this._kemReady = null;
  }

  /**
   * Ensure ML-KEM keys exist (await mlKem.ready). Idempotent.
   */
  async ensureKemKeys() {
    if (this.kemPublicKey && this.kemSecretKey) return this;
    if (this._kemReady) return this._kemReady;
    this._kemReady = (async () => {
      await mlKem.ready;
      const kp = mlKem.generateKeypair();
      this.kemPublicKey = mlKem.toHex(kp.publicKey);
      this.kemSecretKey = mlKem.toHex(kp.secretKey);
      return this;
    })();
    return this._kemReady;
  }

  /**
   * Seal seedPhrase (or export payload) to a recipient ML-KEM public key.
   * @param {string} recipientKemPublicKeyHex
   */
  async exportSealedBackup(recipientKemPublicKeyHex) {
    await mlKem.ready;
    if (!this.seedPhrase) {
      throw new Error('No seedPhrase on wallet — cannot seal backup');
    }
    return sealBackup(
      {
        seedPhrase: this.seedPhrase,
        address: this.address,
        publicKey: this.publicKey,
        algorithm: ALGORITHM,
        createdAt: new Date().toISOString(),
      },
      recipientKemPublicKeyHex
    );
  }

  /**
   * Open a sealed backup with this wallet's KEM secret key, restore wallet from seed.
   * @param {object} envelope
   * @returns {QuantumWallet}
   */
  async importSealedBackup(envelope) {
    await this.ensureKemKeys();
    const payload = openBackup(envelope, this.kemSecretKey);
    if (!payload.seedPhrase) {
      throw new Error('Sealed backup missing seedPhrase');
    }
    return QuantumWallet.fromSeedPhrase(payload.seedPhrase);
  }

  /**
   * Static: open sealed backup with an explicit KEM secret key hex.
   */
  static async fromSealedBackup(envelope, kemSecretKeyHex) {
    await mlKem.ready;
    const payload = openBackup(envelope, kemSecretKeyHex);
    if (!payload.seedPhrase) {
      throw new Error('Sealed backup missing seedPhrase');
    }
    return QuantumWallet.fromSeedPhrase(payload.seedPhrase);
  }

  /**
   * Generate a new seed phrase
   */
  static generateNewSeedPhrase(wordCount = 24) {
    const bits = wordCount === 12 ? 128 : 256;
    return bip39.generateMnemonic(bits);
  }

  /**
   * Create wallet from existing seed phrase
   */
  static fromSeedPhrase(seedPhrase) {
    if (!bip39.validateMnemonic(seedPhrase)) {
      throw new Error('Invalid seed phrase');
    }
    return new QuantumWallet(null, seedPhrase);
  }

  /**
   * Get the seed phrase for backup
   */
  getSeedPhrase() {
    return this.seedPhrase;
  }

  /**
   * Export wallet info with seed phrase for backup
   */
  exportForBackup() {
    return {
      seedPhrase: this.seedPhrase,
      address: this.address,
      privateKey: this.secretKey,
      publicKey: this.publicKey,
      createdAt: new Date().toISOString(),
    };
  }

  /**
   * Generate Ethereum-compatible address (checksummed hex)
   */
  generateEthereumAddress() {
    const pubKeyHash = crypto
      .createHash('sha3-256')
      .update(this.publicKey)
      .digest('hex');

    const address = '0x' + pubKeyHash.slice(-40);
    return this.toChecksumAddress(address);
  }

  /**
   * Convert address to EIP-55 checksum format
   */
  toChecksumAddress(address) {
    address = address.toLowerCase().replace('0x', '');
    const hash = crypto.createHash('sha256').update(address).digest('hex');

    let checksummed = '0x';
    for (let i = 0; i < address.length; i++) {
      const char = address[i];
      const hashChar = hash[i];
      if (!isNaN(char)) {
        checksummed += char;
      } else {
        checksummed += parseInt(hashChar, 16) >= 8 ? char.toUpperCase() : char;
      }
    }
    return checksummed;
  }

  /**
   * Get all address formats
   */
  getAllAddresses() {
    return {
      quantum: this.address,
      ethereum: this.generateEthereumAddress(),
      publicKey: this.publicKey,
    };
  }

  signTransaction(transaction, opts = {}) {
    transaction.signTransaction(this, opts);
  }

  /**
   * @param {string} toAddress
   * @param {number} amount
   * @param {object} data
   * @param {{ maxFee?: number, chainId?: number }} opts
   */
  createTransaction(toAddress, amount, data = {}, opts = {}) {
    const transaction = new QuantumTransaction(this.address, toAddress, amount, data);
    const maxFee = opts.maxFee ?? data.maxFee ?? Math.max(amount * 0.05, 0.5);
    const chainId = opts.chainId ?? 1337;
    this.signTransaction(transaction, { maxFee, chainId });
    this.transactions.push(transaction);
    return transaction;
  }

  getBalance(blockchain) {
    return blockchain.getBalance(this.address);
  }

  getTransactionHistory(blockchain) {
    return blockchain.getTransactionHistory(this.address);
  }
}

module.exports = { QuantumTransaction, QuantumWallet };

/**
 * Quantum Blockchain Genesis - Standalone browser core
 * Real ML-DSA-65 via quantum-pqc.bundle.js (global QuantumPQC).
 * Load order: quantum-pqc.bundle.js → quantum-core.js → quantum-ui.js
 */

function pqc() {
  if (typeof QuantumPQC === 'undefined') {
    throw new Error('QuantumPQC bundle not loaded — include quantum-pqc.bundle.js first');
  }
  return QuantumPQC;
}

class QuantumCrypto {
  static async sha256(message) {
    const msgUint8 = new TextEncoder().encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  static sha3_256_hex(bytesOrString) {
    const Q = pqc();
    const bytes =
      typeof bytesOrString === 'string'
        ? new TextEncoder().encode(bytesOrString)
        : bytesOrString;
    return Q.toHex(Q.sha3_256(bytes));
  }

  static generateRandomBytes(length) {
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return pqc().toHex(array);
  }
}

class QuantumBlock {
  constructor(index, previousHash, timestamp, data, nonce = 0) {
    this.index = index;
    this.previousHash = previousHash;
    this.timestamp = timestamp;
    this.data = data;
    this.nonce = nonce;
    this.hash = null;
    this.quantumSignature = null;
  }

  async calculateHash() {
    const blockString =
      this.index + this.previousHash + this.timestamp + JSON.stringify(this.data) + this.nonce;
    const sha256Hash = await QuantumCrypto.sha256(blockString);
    return QuantumCrypto.sha3_256_hex(sha256Hash);
  }

  async mineBlock(difficulty) {
    const target = Array(difficulty + 1).join('0');
    while (this.hash === null || this.hash.substring(0, difficulty) !== target) {
      this.nonce++;
      this.hash = await this.calculateHash();
    }
    console.log(`Block mined: ${this.hash}`);
    return this.hash;
  }
}

class QuantumTransaction {
  constructor(fromAddress, toAddress, amount, data = {}) {
    this.fromAddress = fromAddress;
    this.toAddress = toAddress;
    this.amount = amount;
    this.timestamp = Date.now();
    this.data = data || {};
    this.maxFee = undefined;
    this.chainId = 1337;
    this.signature = null;
    this.quantumProof = null;
    this.txHash = null;
  }

  canonicalMessage() {
    const obj = {
      amount: String(this.amount),
      chainId: this.chainId,
      data: this.data,
      domain: 'QuantumGenesis-tx-v1',
      from: this.fromAddress || '',
      maxFee: String(this.maxFee),
      timestamp: this.timestamp,
      to: this.toAddress || '',
      v: 1,
    };
    // Stable key order
    const ordered = {};
    Object.keys(obj)
      .sort()
      .forEach((k) => {
        ordered[k] = obj[k];
      });
    return new TextEncoder().encode(JSON.stringify(ordered));
  }

  messageHashBytes() {
    return pqc().sha3_256(this.canonicalMessage());
  }

  /**
   * @param {{ secretKey: string, publicKey: string, address: string }} wallet
   * @param {{ maxFee?: number, chainId?: number }} opts
   */
  signTransaction(wallet, opts = {}) {
    if (wallet.address !== this.fromAddress) {
      throw new Error('Cannot sign for another wallet');
    }
    this.maxFee = opts.maxFee ?? this.maxFee ?? Math.max(this.amount * 0.05, 0.5);
    this.chainId = opts.chainId ?? this.chainId ?? 1337;

    const Q = pqc();
    const hash = this.messageHashBytes();
    const sig = Q.sign(wallet.secretKey, hash);
    this.signature = Q.toHex(sig);
    this.txHash = Q.toHex(hash);
    this.quantumProof = {
      version: 1,
      algorithm: Q.ALGORITHM,
      encoding: 'sha3-256-canonical-json-v1',
      domain: 'QuantumGenesis-tx-v1',
      chainId: this.chainId,
      publicKey: wallet.publicKey,
      messageHash: this.txHash,
    };
    return this.signature;
  }

  isValid() {
    if (this.fromAddress === null) return true;
    if (!this.signature || !this.quantumProof) return false;
    const Q = pqc();
    const proof = this.quantumProof;
    if (proof.algorithm !== Q.ALGORITHM) return false;
    if (Q.publicKeyToAddress(proof.publicKey) !== this.fromAddress) return false;
    const hash = this.messageHashBytes();
    if (Q.toHex(hash) !== proof.messageHash) return false;
    return Q.verify(proof.publicKey, hash, this.signature);
  }
}

class QuantumWallet {
  constructor(seedHex = null) {
    const Q = pqc();
    let kp;
    if (seedHex) {
      const seed = Q.fromHex(seedHex);
      kp = Q.keygenFromSeed(seed);
      this.seedHex = seedHex;
    } else {
      const seed = new Uint8Array(32);
      crypto.getRandomValues(seed);
      this.seedHex = Q.toHex(seed);
      kp = Q.keygenFromSeed(seed);
    }
    this.secretKey = Q.toHex(kp.secretKey);
    this.publicKey = Q.toHex(kp.publicKey);
    this.privateKey = this.secretKey;
    this.address = Q.publicKeyToAddress(kp.publicKey);
    this.balance = 0;
    this.transactions = [];

    // ML-KEM for sealed backup receive
    const kem = Q.kemKeygen();
    this.kemPublicKey = Q.toHex(kem.publicKey);
    this.kemSecretKey = Q.toHex(kem.secretKey);
  }

  createTransaction(toAddress, amount, data = {}, opts = {}) {
    const transaction = new QuantumTransaction(this.address, toAddress, amount, data);
    transaction.signTransaction(this, opts);
    this.transactions.push(transaction);
    return transaction;
  }

  exportForBackup() {
    return {
      seedHex: this.seedHex,
      address: this.address,
      publicKey: this.publicKey,
      kemPublicKey: this.kemPublicKey,
      algorithm: pqc().ALGORITHM,
      createdAt: new Date().toISOString(),
    };
  }
}

class QuantumBlockchain {
  constructor() {
    this.chain = [];
    this.difficulty = 2;
    this.pendingTransactions = [];
    this.miningReward = 100;
    this.genesisAddress = 'bc1qkm8plv5449r3t53dge6x6rmutk3wtkjlwczx8h';
    this.balances = new Map();
    this.totalSupply = 0;
    this.chainId = 1337;
    this.ready = this.initialize();
  }

  async initialize() {
    const genesisBlock = await this.createGenesisBlock();
    this.chain.push(genesisBlock);
    this.balances.set(this.genesisAddress, 10000);
    this.totalSupply = 10000;
  }

  async createGenesisBlock() {
    const genesisData = {
      message: 'behold light and it is good',
      bitcoinAddress: this.genesisAddress,
      timestamp: Date.now(),
      creator: 'Genesis Team',
      pqc: pqc().ALGORITHM,
    };
    const block = new QuantumBlock(0, '0', new Date().toISOString(), genesisData);
    block.hash = await block.calculateHash();
    return block;
  }

  getLatestBlock() {
    return this.chain[this.chain.length - 1];
  }

  addTransaction(transaction) {
    if (transaction.fromAddress && !transaction.isValid()) {
      throw new Error('Invalid ML-DSA transaction');
    }
    this.pendingTransactions.push(transaction);
  }

  async minePendingTransactions(miningRewardAddress) {
    const rewardTx = new QuantumTransaction(null, miningRewardAddress, this.miningReward);
    rewardTx.signature = null;
    rewardTx.quantumProof = { system: true };
    this.pendingTransactions.push(rewardTx);

    const block = new QuantumBlock(
      this.chain.length,
      this.getLatestBlock().hash,
      Date.now(),
      { transactions: this.pendingTransactions.slice() }
    );
    await block.mineBlock(this.difficulty);
    this.chain.push(block);

    for (const tx of this.pendingTransactions) {
      if (tx.fromAddress) {
        const bal = this.balances.get(tx.fromAddress) || 0;
        this.balances.set(tx.fromAddress, bal - tx.amount);
      }
      if (tx.toAddress) {
        const bal = this.balances.get(tx.toAddress) || 0;
        this.balances.set(tx.toAddress, bal + tx.amount);
      }
    }
    this.pendingTransactions = [];
  }

  getBalance(address) {
    return this.balances.get(address) || 0;
  }
}

// Global exports for quantum-ui.js
if (typeof window !== 'undefined') {
  window.QuantumCrypto = QuantumCrypto;
  window.QuantumBlock = QuantumBlock;
  window.QuantumTransaction = QuantumTransaction;
  window.QuantumWallet = QuantumWallet;
  window.QuantumBlockchain = QuantumBlockchain;
}

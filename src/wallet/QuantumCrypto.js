const crypto = require('crypto');
const { keccak256: web3Keccak256 } = require('web3-utils');
const EC = require('elliptic').ec;

const ec = new EC('secp256k1');

const TX_VERSION = 2;
const CHAIN_ID = 1337;
const QUANTUM_ADDRESS_PREFIX = 'qb1';
const QUANTUM_PROOF_ALGORITHM = 'CRYSTALS-Dilithium-sim';
const DEFAULT_DERIVATION_PATH = 'quantum-blockchain-path';

const SIGNATURE_SCHEMES = {
    LEGACY: 'qtc-sha3-legacy',
    SECP256K1: 'qtc-secp256k1-v2'
};

const KECCAK_ROUNDS = 24;
const KECCAK_RC = [
    0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
    0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x000000000000008an, 0x000000008000000an, 0x000000008000808bn, 0x800000000000008bn,
    0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
    0x000000000000800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n,
    0x0000000080000001n, 0x8000000080008008n
];
const KECCAK_ROT = [
    [0, 36, 3, 41, 18], [1, 44, 10, 45, 2], [62, 6, 43, 15, 61],
    [28, 55, 25, 21, 56], [27, 20, 39, 8, 14]
];

function canonicalize(value) {
    if (value === null || typeof value !== 'object') {
        return value;
    }

    if (Array.isArray(value)) {
        return value.map(canonicalize);
    }

    return Object.keys(value)
        .sort()
        .reduce((sorted, key) => {
            sorted[key] = canonicalize(value[key]);
            return sorted;
        }, {});
}

function canonicalStringify(value) {
    return JSON.stringify(canonicalize(value));
}

function hashSha3_256(value) {
    return crypto.createHash('sha3-256').update(value).digest('hex');
}

function hashSha3_512(value) {
    return crypto.createHash('sha3-512').update(value).digest('hex');
}

function rotl64(value, shift) {
    const lane = BigInt.asUintN(64, BigInt(value));
    const bits = BigInt.asUintN(6, BigInt(shift));
    return ((lane << bits) | (lane >> (64n - bits))) & 0xffffffffffffffffn;
}

function keccakF(state) {
    for (let round = 0; round < KECCAK_ROUNDS; round++) {
        const c = new Array(5).fill(0n);
        const d = new Array(5).fill(0n);

        for (let x = 0; x < 5; x++) {
            c[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
        }

        for (let x = 0; x < 5; x++) {
            d[x] = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1n);
        }

        for (let i = 0; i < 25; i++) {
            state[i] ^= d[i % 5];
        }

        let current = state[1];
        for (let x = 0; x < 5; x++) {
            for (let y = 0; y < 5; y++) {
                const index = x + 5 * y;
                const next = state[KECCAK_ROT[x][y]];
                state[index] = rotl64(current, BigInt(KECCAK_ROT[x][y]));
                current = next;
            }
        }

        for (let y = 0; y < 5; y++) {
            const row = [];
            for (let x = 0; x < 5; x++) {
                row[x] = state[x + 5 * y];
            }

            for (let x = 0; x < 5; x++) {
                state[x + 5 * y] = row[x] ^ ((~row[(x + 1) % 5]) & row[(x + 2) % 5]);
            }
        }

        state[0] ^= KECCAK_RC[round];
    }
}

function keccak256(input) {
    const message = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
    const rate = 136;
    const state = new Array(25).fill(0n);
    let offset = 0;

    while (offset < message.length) {
        const block = message.subarray(offset, offset + rate);
        for (let i = 0; i < block.length; i++) {
            const lane = Math.floor(i / 8);
            const byteOffset = (i % 8) * 8;
            state[lane] ^= BigInt(block[i]) << BigInt(byteOffset);
        }

        offset += block.length;

        if (block.length === rate) {
            keccakF(state);
        }
    }

    const remaining = message.length % rate;
    const padded = Buffer.alloc(rate);
    message.copy(padded, 0, message.length - remaining, message.length);
    padded[remaining] = 0x01;
    padded[rate - 1] |= 0x80;

    for (let i = 0; i < rate; i++) {
        const lane = Math.floor(i / 8);
        const byteOffset = (i % 8) * 8;
        state[lane] ^= BigInt(padded[i]) << BigInt(byteOffset);
    }

    keccakF(state);

    const output = Buffer.alloc(32);
    for (let i = 0; i < 32; i++) {
        const lane = Math.floor(i / 8);
        const byteOffset = (i % 8) * 8;
        output[i] = Number((state[lane] >> BigInt(byteOffset)) & 0xffn);
    }

    return output;
}

function toChecksumAddress(address) {
    const normalized = address.toLowerCase().replace(/^0x/, '');
    if (!/^[0-9a-f]{40}$/.test(normalized)) {
        throw new Error('Invalid Ethereum address');
    }

    const hash = web3Keccak256(normalized).replace(/^0x/, '');
    let checksummed = '0x';

    for (let i = 0; i < normalized.length; i++) {
        const char = normalized[i];
        checksummed += parseInt(hash[i], 16) >= 8 ? char.toUpperCase() : char;
    }

    return checksummed;
}

function secureEqual(left, right) {
    if (typeof left !== 'string' || typeof right !== 'string') {
        return false;
    }

    const leftBuffer = Buffer.from(left, 'hex');
    const rightBuffer = Buffer.from(right, 'hex');

    if (leftBuffer.length !== rightBuffer.length) {
        return false;
    }

    return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function derivePrivateKeyFromSeed(seed, derivationPath = DEFAULT_DERIVATION_PATH) {
    return crypto.createHash('sha256')
        .update(Buffer.concat([seed, Buffer.from(derivationPath)]))
        .digest('hex');
}

function deriveIdentityPublicKey(privateKeyHex) {
    return crypto.createHash('sha256').update(privateKeyHex).digest('hex');
}

function deriveSecp256k1KeyPair(privateKeyHex) {
    const normalized = crypto.createHash('sha256').update(privateKeyHex).digest();
    return ec.keyFromPrivate(normalized);
}

function deriveQuantumAddress(publicKeyHex) {
    const hash = crypto.createHash('sha256').update(publicKeyHex).digest('hex');
    return `${QUANTUM_ADDRESS_PREFIX}${hash.substring(0, 39)}`;
}

function deriveEthereumAddress(publicKeyHex) {
    const pubKeyHash = web3Keccak256(publicKeyHex).replace(/^0x/, '');
    return toChecksumAddress(`0x${pubKeyHash.slice(-40)}`);
}

function buildTransactionHashPayload(transaction) {
    if ((transaction.version || 1) < TX_VERSION) {
        return transaction.fromAddress
            + transaction.toAddress
            + transaction.amount
            + transaction.timestamp
            + JSON.stringify(transaction.data || {});
    }

    return canonicalStringify({
        version: transaction.version,
        chainId: transaction.chainId ?? CHAIN_ID,
        fromAddress: transaction.fromAddress,
        toAddress: transaction.toAddress,
        amount: transaction.amount,
        nonce: transaction.nonce ?? 0,
        timestamp: transaction.timestamp,
        data: transaction.data || {}
    });
}

function calculateTransactionHash(transaction) {
    return hashSha3_256(buildTransactionHashPayload(transaction));
}

function signWithSecp256k1(hashHex, privateKeyHex) {
    const keyPair = deriveSecp256k1KeyPair(privateKeyHex);
    const signature = keyPair.sign(Buffer.from(hashHex, 'hex'));

    return {
        signature: signature.toDER('hex'),
        signingPublicKey: keyPair.getPublic(true, 'hex'),
        signatureScheme: SIGNATURE_SCHEMES.SECP256K1
    };
}

function signLegacy(hashHex, privateKeyHex) {
    return {
        signature: hashSha3_512(privateKeyHex + hashHex),
        signingPublicKey: null,
        signatureScheme: SIGNATURE_SCHEMES.LEGACY
    };
}

function signTransactionHash(hashHex, privateKeyHex, options = {}) {
    if (options.legacy === true) {
        return signLegacy(hashHex, privateKeyHex);
    }

    return signWithSecp256k1(hashHex, privateKeyHex);
}

function verifySecp256k1Signature(hashHex, signatureHex, signingPublicKeyHex) {
    if (!hashHex || !signatureHex || !signingPublicKeyHex) {
        return false;
    }

    try {
        const key = ec.keyFromPublic(signingPublicKeyHex, 'hex');
        return key.verify(Buffer.from(hashHex, 'hex'), signatureHex);
    } catch {
        return false;
    }
}

function verifyLegacySignature(signatureHex) {
    return typeof signatureHex === 'string' && /^[0-9a-f]{128}$/i.test(signatureHex);
}

function verifyTransactionSignature(transaction) {
    if (!transaction.signature) {
        return false;
    }

    const hashHex = calculateTransactionHash(transaction);

    if (transaction.signatureScheme === SIGNATURE_SCHEMES.SECP256K1) {
        return verifySecp256k1Signature(hashHex, transaction.signature, transaction.signingPublicKey);
    }

    if (!transaction.signatureScheme || transaction.signatureScheme === SIGNATURE_SCHEMES.LEGACY) {
        return verifyLegacySignature(transaction.signature);
    }

    return false;
}

function generateQuantumProof({ algorithm, timestamp, hash, signature, signingPublicKey }) {
    const proofData = canonicalize({
        algorithm: algorithm || QUANTUM_PROOF_ALGORITHM,
        timestamp,
        hash,
        signature,
        signingPublicKey: signingPublicKey || null
    });

    return hashSha3_512(canonicalStringify(proofData));
}

function verifyQuantumProof(transaction) {
    if (!transaction.quantumProof) {
        return false;
    }

    const expected = generateQuantumProof({
        algorithm: transaction.proofAlgorithm || QUANTUM_PROOF_ALGORITHM,
        timestamp: transaction.timestamp,
        hash: transaction.txHash,
        signature: transaction.signature,
        signingPublicKey: transaction.signingPublicKey
    });

    return secureEqual(transaction.quantumProof, expected);
}

function isValidQuantumAddress(address) {
    return typeof address === 'string' && /^qb1[0-9a-f]{39}$/i.test(address);
}

function isValidEthereumAddress(address) {
    if (typeof address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
        return false;
    }

    try {
        return toChecksumAddress(address) === address;
    } catch {
        return false;
    }
}

function isValidRecipientAddress(address) {
    if (address === null || address === undefined) {
        return false;
    }

    return isValidQuantumAddress(address)
        || isValidEthereumAddress(address)
        || /^bc1[0-9a-z]{25,62}$/i.test(address)
        || /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(address);
}

function encryptSecret(plaintext, password) {
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.scryptSync(password, salt, 32);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return {
        algorithm: 'aes-256-gcm',
        salt: salt.toString('hex'),
        iv: iv.toString('hex'),
        tag: tag.toString('hex'),
        ciphertext: encrypted.toString('hex')
    };
}

function decryptSecret(payload, password) {
    const key = crypto.scryptSync(password, Buffer.from(payload.salt, 'hex'), 32);
    const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(payload.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(payload.tag, 'hex'));

    return Buffer.concat([
        decipher.update(Buffer.from(payload.ciphertext, 'hex')),
        decipher.final()
    ]).toString('utf8');
}

module.exports = {
    TX_VERSION,
    CHAIN_ID,
    QUANTUM_ADDRESS_PREFIX,
    QUANTUM_PROOF_ALGORITHM,
    DEFAULT_DERIVATION_PATH,
    SIGNATURE_SCHEMES,
    canonicalize,
    canonicalStringify,
    hashSha3_256,
    hashSha3_512,
    keccak256,
    toChecksumAddress,
    secureEqual,
    derivePrivateKeyFromSeed,
    deriveIdentityPublicKey,
    deriveSecp256k1KeyPair,
    deriveQuantumAddress,
    deriveEthereumAddress,
    buildTransactionHashPayload,
    calculateTransactionHash,
    signTransactionHash,
    verifySecp256k1Signature,
    verifyLegacySignature,
    verifyTransactionSignature,
    generateQuantumProof,
    verifyQuantumProof,
    isValidQuantumAddress,
    isValidEthereumAddress,
    isValidRecipientAddress,
    encryptSecret,
    decryptSecret
};
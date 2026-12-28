'use strict';

/**
 * ML-DSA-65 operator keys for block / validator attestations.
 * Loaded from env or secrets file; generated and persisted if missing.
 */

const fs = require('fs');
const path = require('path');
const mlDsa = require('./mlDsa');

const DEFAULT_KEY_PATH = path.join(
  process.cwd(),
  'secrets',
  'validator-mldsa.json'
);

/**
 * @param {{ keyPath?: string, secretKeyHex?: string, publicKeyHex?: string }} opts
 * @returns {Promise<{ publicKey: string, secretKey: string, address: string, source: string }>}
 */
async function loadOrCreateOperatorKeys(opts = {}) {
  await mlDsa.ready;

  if (opts.secretKeyHex && opts.publicKeyHex) {
    return {
      publicKey: opts.publicKeyHex,
      secretKey: opts.secretKeyHex,
      address: mlDsa.publicKeyToAddress(opts.publicKeyHex),
      source: 'opts',
    };
  }

  const envSk = process.env.VALIDATOR_MLDSA_SECRET_KEY;
  const envPk = process.env.VALIDATOR_MLDSA_PUBLIC_KEY;
  if (envSk && envPk) {
    return {
      publicKey: envPk,
      secretKey: envSk,
      address: mlDsa.publicKeyToAddress(envPk),
      source: 'env',
    };
  }

  const keyPath = opts.keyPath || process.env.VALIDATOR_MLDSA_KEY_PATH || DEFAULT_KEY_PATH;

  if (fs.existsSync(keyPath)) {
    const raw = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
    if (!raw.publicKey || !raw.secretKey) {
      throw new Error(`Invalid operator key file: ${keyPath}`);
    }
    return {
      publicKey: raw.publicKey,
      secretKey: raw.secretKey,
      address: raw.address || mlDsa.publicKeyToAddress(raw.publicKey),
      source: keyPath,
    };
  }

  const kp = mlDsa.generateKeypair();
  const record = {
    algorithm: mlDsa.ALGORITHM,
    publicKey: mlDsa.toHex(kp.publicKey),
    secretKey: mlDsa.toHex(kp.secretKey),
    address: mlDsa.publicKeyToAddress(kp.publicKey),
    createdAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  fs.writeFileSync(keyPath, JSON.stringify(record, null, 2), { mode: 0o600 });

  return {
    publicKey: record.publicKey,
    secretKey: record.secretKey,
    address: record.address,
    source: keyPath,
  };
}

/**
 * Sign a block attestation message (block hash + validator address + timestamp).
 * @returns {{ algorithm, publicKey, messageHash, signature, timestamp, validatorAddress, attestationType }}
 */
function signBlockAttestation(operator, block, validatorAddress) {
  const timestamp = Date.now();
  const payload = {
    v: 1,
    domain: 'QuantumGenesis-block-v1',
    blockHash: block.hash,
    previousHash: block.previousHash,
    index: block.index,
    validatorAddress,
    timestamp,
  };
  const message = Buffer.from(JSON.stringify(payload), 'utf8');
  const messageHash = require('crypto').createHash('sha3-256').update(message).digest();
  const signature = mlDsa.sign(mlDsa.fromHex(operator.secretKey), messageHash);

  return {
    attestationType: 'ML-DSA-65',
    algorithm: mlDsa.ALGORITHM,
    domain: 'QuantumGenesis-block-v1',
    publicKey: operator.publicKey,
    validatorAddress,
    timestamp,
    messageHash: messageHash.toString('hex'),
    signature: mlDsa.toHex(signature),
    payload,
  };
}

/**
 * Verify block attestation produced by signBlockAttestation.
 */
function verifyBlockAttestation(attestation, block) {
  if (!attestation || attestation.attestationType !== 'ML-DSA-65') {
    return { ok: false, reason: 'not ML-DSA block attestation' };
  }
  if (attestation.algorithm !== mlDsa.ALGORITHM) {
    return { ok: false, reason: 'algorithm mismatch' };
  }
  if (attestation.payload?.blockHash !== block.hash) {
    return { ok: false, reason: 'blockHash mismatch' };
  }

  const message = Buffer.from(JSON.stringify(attestation.payload), 'utf8');
  const messageHash = require('crypto').createHash('sha3-256').update(message).digest();
  if (messageHash.toString('hex') !== attestation.messageHash) {
    return { ok: false, reason: 'messageHash mismatch' };
  }

  const ok = mlDsa.verify(
    mlDsa.fromHex(attestation.publicKey),
    messageHash,
    mlDsa.fromHex(attestation.signature)
  );
  if (!ok) return { ok: false, reason: 'ML-DSA verify failed' };

  const derived = mlDsa.publicKeyToAddress(attestation.publicKey);
  // optional: bind operator address if provided on validator record
  return { ok: true, operatorAddress: derived };
}

module.exports = {
  loadOrCreateOperatorKeys,
  signBlockAttestation,
  verifyBlockAttestation,
  DEFAULT_KEY_PATH,
};

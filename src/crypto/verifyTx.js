'use strict';

const mlDsa = require('./mlDsa');
const { DOMAIN, ENCODING, messageHash } = require('./txMessage');

/**
 * @param {object} tx
 * @param {{ chainId: number }} opts
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
function verifyTransactionSignature(tx, opts = {}) {
  if (tx.fromAddress === null || tx.fromAddress === undefined) {
    return { ok: true };
  }

  const chainId = opts.chainId;
  if (typeof chainId !== 'number') {
    return { ok: false, reason: 'chainId required' };
  }

  if (!tx.signature || !tx.quantumProof) {
    return { ok: false, reason: 'missing signature or quantumProof' };
  }

  const proof = tx.quantumProof;
  if (typeof proof !== 'object' || proof === null) {
    return { ok: false, reason: 'quantumProof must be object' };
  }
  if (proof.algorithm !== mlDsa.ALGORITHM) {
    return { ok: false, reason: 'unsupported algorithm' };
  }
  if (proof.version !== 1) {
    return { ok: false, reason: 'unsupported proof version' };
  }
  if (proof.encoding !== ENCODING) {
    return { ok: false, reason: 'unsupported encoding' };
  }
  if (proof.domain !== DOMAIN) {
    return { ok: false, reason: 'wrong domain' };
  }
  if (proof.chainId !== chainId) {
    return { ok: false, reason: 'chainId mismatch' };
  }

  let publicKey;
  let signature;
  try {
    publicKey = mlDsa.fromHex(proof.publicKey);
    signature = mlDsa.fromHex(tx.signature);
  } catch {
    return { ok: false, reason: 'invalid hex key or signature' };
  }

  if (publicKey.length !== mlDsa.SIZE.publicKey) {
    return { ok: false, reason: 'publicKey size' };
  }
  if (signature.length !== mlDsa.SIZE.signature) {
    return { ok: false, reason: 'signature size' };
  }

  const derived = mlDsa.publicKeyToAddress(publicKey);
  if (derived !== tx.fromAddress) {
    return { ok: false, reason: 'fromAddress does not match publicKey' };
  }

  if (typeof tx.maxFee !== 'number' || tx.maxFee < 0) {
    return { ok: false, reason: 'maxFee missing' };
  }
  if (typeof tx.fee !== 'number' || tx.fee < 0) {
    return { ok: false, reason: 'fee missing' };
  }
  if (tx.fee > tx.maxFee) {
    return { ok: false, reason: 'fee exceeds maxFee' };
  }

  const txForHash = {
    fromAddress: tx.fromAddress,
    toAddress: tx.toAddress,
    amount: tx.amount,
    maxFee: tx.maxFee,
    timestamp: tx.timestamp,
    chainId,
    data: tx.data || {},
  };

  let hash;
  try {
    hash = messageHash(txForHash);
  } catch (e) {
    return { ok: false, reason: e.message || 'canonical message failed' };
  }

  const expectedHashHex = Buffer.from(hash).toString('hex');
  if (proof.messageHash !== expectedHashHex) {
    return { ok: false, reason: 'messageHash mismatch' };
  }

  if (!mlDsa.verify(publicKey, hash, signature)) {
    return { ok: false, reason: 'ML-DSA verify failed' };
  }

  return { ok: true };
}

module.exports = { verifyTransactionSignature };

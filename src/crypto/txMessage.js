'use strict';

const crypto = require('crypto');

const DOMAIN = 'QuantumGenesis-tx-v1';
const ENCODING = 'sha3-256-canonical-json-v1';
const MAX_DATA_BYTES = 8192;

/**
 * Convert a finite number to a decimal string without scientific notation.
 * @param {number} n
 * @returns {string}
 */
function decimalString(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    throw new Error('amount/maxFee must be a finite number');
  }
  // Avoid scientific notation for ordinary fee/amount ranges
  const s = n.toString();
  if (/e/i.test(s)) {
    return n.toFixed(18).replace(/\.?0+$/, '');
  }
  return s;
}

/**
 * Recursively sort object keys (lexicographic) for canonical JSON.
 * @param {*} value
 * @returns {*}
 */
function sortKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value && typeof value === 'object' && !(value instanceof Uint8Array)) {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeysDeep(value[key]);
    }
    return out;
  }
  return value;
}

/**
 * Build the version-1 canonical transaction object with sorted keys.
 * @param {object} tx
 * @returns {object}
 */
function canonicalTxObject(tx) {
  const from = tx.fromAddress === null || tx.fromAddress === undefined ? '' : String(tx.fromAddress);
  const to = tx.toAddress === null || tx.toAddress === undefined ? '' : String(tx.toAddress);
  const chainId = tx.chainId ?? tx.quantumProof?.chainId;
  if (typeof chainId !== 'number') {
    throw new Error('chainId required for canonical message');
  }
  if (typeof tx.maxFee !== 'number' || !Number.isFinite(tx.maxFee) || tx.maxFee < 0) {
    throw new Error('maxFee required (non-negative finite number)');
  }
  if (typeof tx.amount !== 'number' || !Number.isFinite(tx.amount)) {
    throw new Error('amount required');
  }
  if (typeof tx.timestamp !== 'number') {
    throw new Error('timestamp required');
  }

  const data = tx.data && typeof tx.data === 'object' ? tx.data : {};
  return sortKeysDeep({
    amount: decimalString(tx.amount),
    chainId,
    data,
    domain: DOMAIN,
    from,
    maxFee: decimalString(tx.maxFee),
    timestamp: tx.timestamp,
    to,
    v: 1,
  });
}

/**
 * UTF-8 bytes of the canonical JSON message.
 * @param {object} tx
 * @returns {Buffer}
 */
function canonicalTxBytes(tx) {
  const obj = canonicalTxObject(tx);
  // Data subtree size bound (MAX_DATA_BYTES)
  const dataJson = JSON.stringify(obj.data);
  if (Buffer.byteLength(dataJson, 'utf8') > MAX_DATA_BYTES) {
    throw new Error('data exceeds max size');
  }
  const json = JSON.stringify(obj);
  if (Buffer.byteLength(json, 'utf8') > MAX_DATA_BYTES + 512) {
    throw new Error('canonical message too large');
  }
  return Buffer.from(json, 'utf8');
}

/**
 * SHA3-256 digest of the canonical transaction bytes.
 * @param {object} tx
 * @returns {Buffer}
 */
function messageHash(tx) {
  const bytes = canonicalTxBytes(tx);
  return crypto.createHash('sha3-256').update(bytes).digest();
}

module.exports = {
  DOMAIN,
  ENCODING,
  MAX_DATA_BYTES,
  decimalString,
  sortKeysDeep,
  canonicalTxObject,
  canonicalTxBytes,
  messageHash,
};

'use strict';

/**
 * Seal wallet backup payloads with ML-KEM-768 + AES-256-GCM.
 * Flow: encapsulate → shared secret as AES key → encrypt plaintext JSON.
 */

const crypto = require('crypto');
const mlKem = require('./mlKem');

const BACKUP_VERSION = 1;
const BACKUP_ALG = 'ML-KEM-768+AES-256-GCM';

/**
 * @param {object} payload - e.g. { seedPhrase, address, createdAt }
 * @param {string|Uint8Array} recipientKemPublicKey
 * @returns {object} sealed envelope (JSON-serializable)
 */
function sealBackup(payload, recipientKemPublicKey) {
  const { cipherText, sharedSecret } = mlKem.encapsulate(recipientKemPublicKey);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const iv = crypto.randomBytes(12);
  const key = Buffer.from(sharedSecret);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    version: BACKUP_VERSION,
    algorithm: BACKUP_ALG,
    kemAlgorithm: mlKem.ALGORITHM,
    kemCipherText: mlKem.toHex(cipherText),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: ciphertext.toString('hex'),
    sealedAt: new Date().toISOString(),
  };
}

/**
 * @param {object} envelope - from sealBackup
 * @param {string|Uint8Array} kemSecretKey
 * @returns {object} original payload
 */
function openBackup(envelope, kemSecretKey) {
  if (!envelope || envelope.version !== BACKUP_VERSION) {
    throw new Error('Unsupported backup version');
  }
  if (envelope.algorithm !== BACKUP_ALG) {
    throw new Error('Unsupported backup algorithm');
  }

  const sharedSecret = mlKem.decapsulate(envelope.kemCipherText, kemSecretKey);
  const key = Buffer.from(sharedSecret);
  const iv = Buffer.from(envelope.iv, 'hex');
  const tag = Buffer.from(envelope.tag, 'hex');
  const ciphertext = Buffer.from(envelope.ciphertext, 'hex');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8'));
}

module.exports = {
  BACKUP_VERSION,
  BACKUP_ALG,
  sealBackup,
  openBackup,
};

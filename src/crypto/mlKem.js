'use strict';

/**
 * ML-KEM-768 (FIPS 203) boundary for sealed backups / key encapsulation.
 * Only this module imports @noble/post-quantum/ml-kem.
 */

const ALGORITHM = 'ML-KEM-768';

/** Approximate sizes from noble ml_kem768.lengths */
const SIZE = Object.freeze({
  publicKey: 1184,
  secretKey: 2400,
  ciphertext: 1088,
  sharedSecret: 32,
  seed: 64,
});

let ml_kem768 = null;

const ready = (async () => {
  const kem = await import('@noble/post-quantum/ml-kem.js');
  ml_kem768 = kem.ml_kem768;
})();

function assertReady() {
  if (!ml_kem768) {
    throw new Error('mlKem not initialized — await require("./mlKem").ready first');
  }
}

function toHex(u8) {
  return Buffer.from(u8).toString('hex');
}

function fromHex(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error('Invalid hex');
  }
  return new Uint8Array(Buffer.from(hex, 'hex'));
}

function generateKeypair(seed64) {
  assertReady();
  if (seed64) {
    const seed = seed64 instanceof Uint8Array ? seed64 : fromHex(seed64);
    if (seed.length !== SIZE.seed) {
      throw new Error(`ML-KEM seed must be ${SIZE.seed} bytes`);
    }
    return ml_kem768.keygen(seed);
  }
  return ml_kem768.keygen();
}

/**
 * Encapsulate to recipient public key → { cipherText, sharedSecret }
 */
function encapsulate(publicKey) {
  assertReady();
  const pk = publicKey instanceof Uint8Array ? publicKey : fromHex(publicKey);
  return ml_kem768.encapsulate(pk);
}

/**
 * Decapsulate with secret key → sharedSecret
 */
function decapsulate(cipherText, secretKey) {
  assertReady();
  const ct = cipherText instanceof Uint8Array ? cipherText : fromHex(cipherText);
  const sk = secretKey instanceof Uint8Array ? secretKey : fromHex(secretKey);
  return ml_kem768.decapsulate(ct, sk);
}

module.exports = {
  ready,
  ALGORITHM,
  SIZE,
  generateKeypair,
  encapsulate,
  decapsulate,
  toHex,
  fromHex,
};

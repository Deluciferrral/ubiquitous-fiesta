'use strict';

const crypto = require('crypto');
const bip39 = require('bip39');

const ALGORITHM = 'ML-DSA-65';
const DOMAIN_SEED = 'quantum-genesis-mldsa-v1';

/** FIPS 204 ML-DSA-65 sizes (bytes) — from noble ml_dsa65.lengths */
const SIZE = Object.freeze({
  publicKey: 1952,
  secretKey: 4032,
  seed: 32,
  signature: 3309,
});

let ml_dsa65 = null;
let shake256 = null;

const ready = (async () => {
  const dsa = await import('@noble/post-quantum/ml-dsa.js');
  const hashes = await import('@noble/hashes/sha3.js');
  ml_dsa65 = dsa.ml_dsa65;
  shake256 = hashes.shake256;
})();

function assertReady() {
  if (!ml_dsa65 || !shake256) {
    throw new Error('mlDsa not initialized — await require("./mlDsa").ready first');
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

function seedFromMnemonic(seedPhrase) {
  assertReady();
  if (!bip39.validateMnemonic(seedPhrase)) {
    throw new Error('Invalid seed phrase');
  }
  const bipSeed = bip39.mnemonicToSeedSync(seedPhrase);
  const input = Buffer.concat([bipSeed, Buffer.from(DOMAIN_SEED, 'utf8')]);
  return shake256(input, { dkLen: 32 });
}

function generateKeypairFromSeed(seed32) {
  assertReady();
  const seed = seed32 instanceof Uint8Array ? seed32 : new Uint8Array(seed32);
  if (seed.length !== SIZE.seed) {
    throw new Error(`seed must be ${SIZE.seed} bytes`);
  }
  return ml_dsa65.keygen(seed);
}

function generateKeypair() {
  assertReady();
  return ml_dsa65.keygen();
}

/** Accept only Uint8Array (or Buffer subclass); reject strings/arrays that would become empty or wrong. */
function requireMessageBytes(message) {
  if (!(message instanceof Uint8Array)) {
    throw new Error('message must be Uint8Array or Buffer');
  }
  return message;
}

/** sign(secretKey, message) — message is raw bytes to sign (we sign 32-byte hashes) */
function sign(secretKey, message) {
  assertReady();
  const sk = secretKey instanceof Uint8Array ? secretKey : fromHex(secretKey);
  if (sk.length !== SIZE.secretKey) {
    throw new Error(`secretKey must be ${SIZE.secretKey} bytes`);
  }
  const msg = requireMessageBytes(message);
  return ml_dsa65.sign(msg, sk);
}

/** verify(publicKey, message, signature) — fail-closed; non-byte messages return false */
function verify(publicKey, message, signature) {
  assertReady();
  try {
    if (!(message instanceof Uint8Array)) return false;
    const pk = publicKey instanceof Uint8Array ? publicKey : fromHex(publicKey);
    const sig = signature instanceof Uint8Array ? signature : fromHex(signature);
    if (pk.length !== SIZE.publicKey || sig.length !== SIZE.signature) return false;
    return ml_dsa65.verify(sig, message, pk);
  } catch {
    return false;
  }
}

function publicKeyToAddress(publicKey) {
  const pk = publicKey instanceof Uint8Array ? publicKey : fromHex(publicKey);
  const hash = crypto.createHash('sha3-256').update(Buffer.from(pk)).digest('hex');
  return 'qb1' + hash.substring(0, 39);
}

module.exports = {
  ready,
  ALGORITHM,
  SIZE,
  seedFromMnemonic,
  generateKeypairFromSeed,
  generateKeypair,
  sign,
  verify,
  publicKeyToAddress,
  toHex,
  fromHex,
};

/**
 * Browser PQC entry — bundled to standalone/quantum-pqc.bundle.js (IIFE global QuantumPQC).
 */
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { shake256, sha3_256 } from '@noble/hashes/sha3.js';

function toHex(u8) {
  return Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0) throw new Error('Invalid hex');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

const SIZE = {
  publicKey: 1952,
  secretKey: 4032,
  seed: 32,
  signature: 3309,
};

function publicKeyToAddress(publicKey) {
  const pk = typeof publicKey === 'string' ? fromHex(publicKey) : publicKey;
  const hash = sha3_256(pk);
  return 'qb1' + toHex(hash).substring(0, 39);
}

function keygenFromSeed(seed32) {
  const seed = typeof seed32 === 'string' ? fromHex(seed32) : seed32;
  return ml_dsa65.keygen(seed);
}

function sign(secretKey, message) {
  const sk = typeof secretKey === 'string' ? fromHex(secretKey) : secretKey;
  const msg = message instanceof Uint8Array ? message : new TextEncoder().encode(String(message));
  return ml_dsa65.sign(msg, sk);
}

function verify(publicKey, message, signature) {
  try {
    const pk = typeof publicKey === 'string' ? fromHex(publicKey) : publicKey;
    const sig = typeof signature === 'string' ? fromHex(signature) : signature;
    const msg = message instanceof Uint8Array ? message : new TextEncoder().encode(String(message));
    return ml_dsa65.verify(sig, msg, pk);
  } catch {
    return false;
  }
}

export const QuantumPQC = {
  ALGORITHM: 'ML-DSA-65',
  KEM_ALGORITHM: 'ML-KEM-768',
  SIZE,
  ml_dsa65,
  ml_kem768,
  shake256,
  sha3_256,
  toHex,
  fromHex,
  publicKeyToAddress,
  keygenFromSeed,
  keygen: () => ml_dsa65.keygen(),
  sign,
  verify,
  kemKeygen: () => ml_kem768.keygen(),
  encapsulate: (pk) => ml_kem768.encapsulate(typeof pk === 'string' ? fromHex(pk) : pk),
  decapsulate: (ct, sk) =>
    ml_kem768.decapsulate(
      typeof ct === 'string' ? fromHex(ct) : ct,
      typeof sk === 'string' ? fromHex(sk) : sk
    ),
};

// Browser / IIFE: attach to globalThis for quantum-core.js
const root = typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : global;
root.QuantumPQC = QuantumPQC;

export default QuantumPQC;

const { ready } = require('../src/crypto/mlDsa');
const {
  DOMAIN,
  ENCODING,
  canonicalTxObject,
  canonicalTxBytes,
  messageHash,
  decimalString,
} = require('../src/crypto/txMessage');

describe('txMessage canonical encoding', () => {
  beforeAll(async () => {
    await ready;
  });

  test('domain and encoding constants', () => {
    expect(DOMAIN).toBe('QuantumGenesis-tx-v1');
    expect(ENCODING).toBe('sha3-256-canonical-json-v1');
  });

  test('same fields produce identical hash regardless of key insertion order', () => {
    const a = {
      fromAddress: 'qb1abc',
      toAddress: 'qb1def',
      amount: 25,
      maxFee: 0.35,
      timestamp: 1710000000000,
      chainId: 1337,
      data: { z: 1, a: 2 },
    };
    const b = {
      data: { a: 2, z: 1 },
      chainId: 1337,
      timestamp: 1710000000000,
      maxFee: 0.35,
      amount: 25,
      toAddress: 'qb1def',
      fromAddress: 'qb1abc',
    };
    expect(Buffer.from(messageHash(a)).toString('hex')).toBe(
      Buffer.from(messageHash(b)).toString('hex')
    );
  });

  test('amount change changes hash', () => {
    const base = {
      fromAddress: 'qb1a',
      toAddress: 'qb1b',
      amount: 25,
      maxFee: 0.1,
      timestamp: 1,
      chainId: 1337,
      data: {},
    };
    const h1 = Buffer.from(messageHash(base)).toString('hex');
    const h2 = Buffer.from(messageHash({ ...base, amount: 26 })).toString('hex');
    expect(h1).not.toBe(h2);
  });

  test('rejects oversized data', () => {
    const big = 'x'.repeat(9000);
    expect(() =>
      canonicalTxBytes({
        fromAddress: 'qb1a',
        toAddress: 'qb1b',
        amount: 1,
        maxFee: 0.1,
        timestamp: 1,
        chainId: 1337,
        data: { pad: big },
      })
    ).toThrow(/data/i);
  });

  test('decimalString normalizes numbers', () => {
    expect(decimalString(25)).toBe('25');
    expect(decimalString(0.35)).toBe('0.35');
  });
});

const mlDsa = require('../src/crypto/mlDsa');
const { messageHash: hashTx, DOMAIN: TX_DOMAIN, ENCODING: TX_ENCODING } = require('../src/crypto/txMessage');
const { verifyTransactionSignature } = require('../src/crypto/verifyTx');

function signSpend(walletKeys, overrides = {}) {
  const tx = {
    fromAddress: mlDsa.publicKeyToAddress(walletKeys.publicKey),
    toAddress: 'qb1' + 'ab'.repeat(19) + 'c',
    amount: 25,
    maxFee: 0.5,
    fee: 0.12,
    timestamp: 1710000000000,
    chainId: 1337,
    data: {},
    ...overrides,
  };
  // If fromAddress overridden without matching keys, caller is testing bind failure
  const hash = hashTx(tx);
  const signature = mlDsa.sign(walletKeys.secretKey, hash);
  tx.signature = mlDsa.toHex(signature);
  tx.quantumProof = {
    version: 1,
    algorithm: mlDsa.ALGORITHM,
    encoding: TX_ENCODING,
    domain: TX_DOMAIN,
    chainId: tx.chainId,
    publicKey: mlDsa.toHex(walletKeys.publicKey),
    messageHash: Buffer.from(hash).toString('hex'),
  };
  return tx;
}

describe('verifyTransactionSignature', () => {
  let keys;

  beforeAll(async () => {
    await mlDsa.ready;
    keys = mlDsa.generateKeypairFromSeed(new Uint8Array(32).fill(9));
  });

  test('valid spend passes', () => {
    const tx = signSpend(keys);
    expect(verifyTransactionSignature(tx, { chainId: 1337 }).ok).toBe(true);
  });

  test('system mint skips sig', () => {
    const r = verifyTransactionSignature(
      { fromAddress: null, toAddress: 'qb1x', amount: 100 },
      { chainId: 1337 }
    );
    expect(r.ok).toBe(true);
  });

  test('fee > maxFee fails', () => {
    const tx = signSpend(keys, { maxFee: 0.1, fee: 0.5 });
    // re-sign with maxFee 0.1
    const hash = hashTx(tx);
    tx.signature = mlDsa.toHex(mlDsa.sign(keys.secretKey, hash));
    tx.quantumProof.messageHash = Buffer.from(hash).toString('hex');
    const r = verifyTransactionSignature(tx, { chainId: 1337 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/maxFee/i);
  });

  test('fromAddress not matching publicKey fails', () => {
    const tx = signSpend(keys);
    tx.fromAddress = 'qb1' + '00'.repeat(19) + '0';
    // keep original signature/message — address bind must fail even before or after hash check
    const r = verifyTransactionSignature(tx, { chainId: 1337 });
    expect(r.ok).toBe(false);
  });

  test('tampered amount fails', () => {
    const tx = signSpend(keys);
    tx.amount = 999;
    const r = verifyTransactionSignature(tx, { chainId: 1337 });
    expect(r.ok).toBe(false);
  });

  test('random signature fails', () => {
    const tx = signSpend(keys);
    tx.signature = 'ab'.repeat(mlDsa.SIZE.signature);
    const r = verifyTransactionSignature(tx, { chainId: 1337 });
    expect(r.ok).toBe(false);
  });

  test('wrong chainId fails', () => {
    const tx = signSpend(keys, { chainId: 1337 });
    const r = verifyTransactionSignature(tx, { chainId: 9999 });
    expect(r.ok).toBe(false);
  });
});

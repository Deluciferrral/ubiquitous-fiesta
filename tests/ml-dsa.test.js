const {
  ready,
  ALGORITHM,
  seedFromMnemonic,
  generateKeypairFromSeed,
  sign,
  verify,
  publicKeyToAddress,
  toHex,
  fromHex,
  SIZE,
} = require('../src/crypto/mlDsa');

describe('mlDsa ML-DSA-65', () => {
  beforeAll(async () => {
    await ready;
  });

  test('exports algorithm name', () => {
    expect(ALGORITHM).toBe('ML-DSA-65');
  });

  test('deterministic keygen from fixed seed', () => {
    const seed = new Uint8Array(32).fill(7);
    const a = generateKeypairFromSeed(seed);
    const b = generateKeypairFromSeed(seed);
    expect(toHex(a.publicKey)).toBe(toHex(b.publicKey));
    expect(a.publicKey.length).toBe(SIZE.publicKey);
    expect(a.secretKey.length).toBe(SIZE.secretKey);
  });

  test('sign/verify roundtrip', () => {
    const { publicKey, secretKey } = generateKeypairFromSeed(new Uint8Array(32).fill(1));
    const msg = new TextEncoder().encode('QuantumGenesis-tx-v1');
    const sig = sign(secretKey, msg);
    expect(sig.length).toBe(SIZE.signature);
    expect(verify(publicKey, msg, sig)).toBe(true);
  });

  test('tampered message fails verify', () => {
    const { publicKey, secretKey } = generateKeypairFromSeed(new Uint8Array(32).fill(2));
    const msg = new TextEncoder().encode('hello');
    const sig = sign(secretKey, msg);
    expect(verify(publicKey, new TextEncoder().encode('hallo'), sig)).toBe(false);
  });

  test('address format qb1 + 39 hex', () => {
    const { publicKey } = generateKeypairFromSeed(new Uint8Array(32).fill(3));
    const addr = publicKeyToAddress(publicKey);
    expect(addr).toMatch(/^qb1[0-9a-f]{39}$/);
  });

  test('seedFromMnemonic is deterministic 32 bytes', () => {
    const phrase =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const s1 = seedFromMnemonic(phrase);
    const s2 = seedFromMnemonic(phrase);
    expect(s1).toHaveLength(32);
    expect(toHex(s1)).toBe(toHex(s2));
  });

  test('sign rejects string message', () => {
    const { secretKey } = generateKeypairFromSeed(new Uint8Array(32).fill(4));
    expect(() => sign(secretKey, 'not-bytes')).toThrow(/message must be Uint8Array or Buffer/);
  });

  test('sign rejects wrong-length secretKey', () => {
    const msg = new TextEncoder().encode('hello');
    expect(() => sign(new Uint8Array(32), msg)).toThrow(/secretKey must be/);
    expect(() => sign(toHex(new Uint8Array(16)), msg)).toThrow(/secretKey must be/);
  });

  test('verify returns false for non-byte message', () => {
    const { publicKey, secretKey } = generateKeypairFromSeed(new Uint8Array(32).fill(5));
    const msg = new TextEncoder().encode('hello');
    const sig = sign(secretKey, msg);
    expect(verify(publicKey, 'hello', sig)).toBe(false);
  });
});

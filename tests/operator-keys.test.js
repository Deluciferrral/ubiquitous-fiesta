const path = require('path');
const fs = require('fs');
const os = require('os');
const mlDsa = require('../src/crypto/mlDsa');
const {
  loadOrCreateOperatorKeys,
  signBlockAttestation,
  verifyBlockAttestation,
} = require('../src/crypto/operatorKeys');

describe('operator ML-DSA block attestations', () => {
  let tmpDir;
  let keyPath;

  beforeAll(async () => {
    await mlDsa.ready;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qtc-op-'));
    keyPath = path.join(tmpDir, 'validator-mldsa.json');
  });

  afterAll(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  test('loadOrCreate generates and reloads same keys', async () => {
    const a = await loadOrCreateOperatorKeys({ keyPath });
    const b = await loadOrCreateOperatorKeys({ keyPath });
    expect(a.publicKey).toBe(b.publicKey);
    expect(a.secretKey).toBe(b.secretKey);
    expect(a.address).toMatch(/^qb1[0-9a-f]{39}$/);
  });

  test('sign and verify block attestation', async () => {
    const op = await loadOrCreateOperatorKeys({ keyPath });
    const block = {
      hash: 'abc123',
      previousHash: '0',
      index: 1,
    };
    const att = signBlockAttestation(op, block, 'validator-1');
    expect(att.attestationType).toBe('ML-DSA-65');
    expect(att.algorithm).toBe('ML-DSA-65');
    const r = verifyBlockAttestation(att, block);
    expect(r.ok).toBe(true);
  });

  test('tampered block hash fails', async () => {
    const op = await loadOrCreateOperatorKeys({ keyPath });
    const block = { hash: 'h1', previousHash: '0', index: 2 };
    const att = signBlockAttestation(op, block, 'v1');
    const r = verifyBlockAttestation(att, { hash: 'h2', previousHash: '0', index: 2 });
    expect(r.ok).toBe(false);
  });
});

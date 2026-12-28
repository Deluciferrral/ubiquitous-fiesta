const mlDsa = require('../src/crypto/mlDsa');
const mlKem = require('../src/crypto/mlKem');
const { sealBackup, openBackup, BACKUP_ALG } = require('../src/crypto/sealedBackup');
const { QuantumWallet } = require('../src/wallet/QuantumWallet');

describe('ML-KEM sealed backups', () => {
  beforeAll(async () => {
    await mlDsa.ready;
    await mlKem.ready;
  });

  test('seal and open roundtrip', () => {
    const recipient = mlKem.generateKeypair();
    const payload = { seedPhrase: 'test phrase', address: 'qb1abc' };
    const envelope = sealBackup(payload, recipient.publicKey);
    expect(envelope.algorithm).toBe(BACKUP_ALG);
    const opened = openBackup(envelope, recipient.secretKey);
    expect(opened.seedPhrase).toBe(payload.seedPhrase);
    expect(opened.address).toBe(payload.address);
  });

  test('wrong secret cannot open', () => {
    const a = mlKem.generateKeypair();
    const b = mlKem.generateKeypair();
    const envelope = sealBackup({ seedPhrase: 'secret' }, a.publicKey);
    expect(() => openBackup(envelope, b.secretKey)).toThrow();
  });

  test('wallet exportSealedBackup + fromSealedBackup', async () => {
    const wallet = new QuantumWallet();
    const recipient = mlKem.generateKeypair();
    const envelope = await wallet.exportSealedBackup(mlKem.toHex(recipient.publicKey));
    const restored = await QuantumWallet.fromSealedBackup(
      envelope,
      mlKem.toHex(recipient.secretKey)
    );
    expect(restored.address).toBe(wallet.address);
    expect(restored.seedPhrase).toBe(wallet.seedPhrase);
  });
});

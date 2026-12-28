const { QuantumBlockchain } = require('../src/blockchain/QuantumBlockchain');

describe('QuantumBlockchain validation', () => {
    beforeEach(() => {
        jest.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('validates a freshly mined block by checking block data and contained transactions', async () => {
        const blockchain = new QuantumBlockchain();
        blockchain.difficulty = 1;

        await blockchain.minePendingTransactions('quantum_miner_address');

        expect(blockchain.chain).toHaveLength(2);
        expect(blockchain.isChainValid()).toBe(true);
    });

    test('detects tampered block transaction data', async () => {
        const blockchain = new QuantumBlockchain();
        blockchain.difficulty = 1;

        await blockchain.minePendingTransactions('quantum_miner_address');
        blockchain.chain[1].data.transactions[0].amount = 999999;

        expect(blockchain.isChainValid()).toBe(false);
    });

    test('detects broken previous hash links', async () => {
        const blockchain = new QuantumBlockchain();
        blockchain.difficulty = 1;

        await blockchain.minePendingTransactions('quantum_miner_address');
        blockchain.chain[1].previousHash = 'broken-link';

        expect(blockchain.isChainValid()).toBe(false);
    });
});

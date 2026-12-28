const bitcoin = require('bitcoinjs-lib');
const crypto = require('crypto');
const axios = require('axios');
const { getGenesisBitcoinAddress } = require('../config/genesis');
const { BridgeLedger } = require('./BridgeLedger');
const { isProduction } = require('../middleware/security');

/**
 * Bitcoin integration for Quantum Blockchain Genesis
 * Integrates with the provided Bitcoin address: bc1qjw0g7c9rne0qa4zvrav952j5zv596lt0uu3239 (from inspected wallet E:\Bitcoin\genisis\wallet.dat)
 */

class BitcoinQuantumBridge {
    constructor(quantumBlockchain, options = {}) {
        this.quantumBlockchain = quantumBlockchain;
        this.ledger = options.ledger || new BridgeLedger(options.ledgerOptions);
        this.genesisAddress = getGenesisBitcoinAddress();
        this.bitcoinNetwork = process.env.BITCOIN_NETWORK || 'mainnet';
        // Set network for bitcoinjs-lib based on BITCOIN_NETWORK
        if (this.bitcoinNetwork === 'regtest') {
            this.network = bitcoin.networks.regtest;
        } else if (this.bitcoinNetwork === 'testnet') {
            this.network = bitcoin.networks.testnet;
        } else {
            this.network = bitcoin.networks.bitcoin;
        }
        this.bitcoinRpcUrl = process.env.BITCOIN_RPC_URL || 'http://127.0.0.1:8332';
        this.bitcoinRpcUser = process.env.BITCOIN_RPC_USER || '';
        this.bitcoinRpcPassword = process.env.BITCOIN_RPC_PASSWORD || '';
        this.minimumConfirmations = parseInt(process.env.BITCOIN_MIN_CONFIRMATIONS || '3', 10);
        this.allowSimulationFallback = process.env.BITCOIN_ALLOW_SIMULATION_FALLBACK === 'true';
        this.disableSimulation = process.env.BITCOIN_DISABLE_SIMULATION === 'true';
        // Relaxed: flag enables real attempts; missing creds will cause clear RPC auth errors on first use
        this.useRealBitcoinNode = process.env.BITCOIN_USE_REAL_NODE === 'true';
        this.bridgeContract = null;
        this.lockedFunds = new Map();
        this.pendingTransfers = new Map();
        this.bridgeFee = parseFloat(process.env.BRIDGE_FEE || '0.001'); // 0.1% bridge fee
        this.btcToQtcRate = parseFloat(process.env.BRIDGE_BTC_TO_QTC_RATE || '1000000'); // 1 BTC = 1M QTC
        this.minBtcTransfer = parseFloat(process.env.BRIDGE_MIN_BTC || '0.001');
        
        // Performance optimization: index transfers by address
        this.transfersByAddress = new Map();
        this.processedBitcoinDeposits = new Set();
    }

    // Initialize the bridge with the genesis Bitcoin address
    async initializeBridge() {
        console.log(`Initializing BitcoinQuantum bridge with Genesis address: ${this.genesisAddress} - BitcoinBridge.js:23`);
        const mode = this.useRealBitcoinNode ? 'real-node-rpc' : this.disableSimulation ? 'disabled' : 'simulation';
        console.log(`Bitcoin mode: ${mode} (${this.bitcoinNetwork}) - BitcoinBridge.js:24`);
        
        // Verify the Bitcoin address format only in real node mode
        if (this.useRealBitcoinNode) {
            if (!this.isValidBech32Address(this.genesisAddress)) {
                console.warn(`Bridge Bitcoin address failed strict bech32 validation: ${this.genesisAddress}`);
                console.warn('Continuing startup. Set BRIDGE_BITCOIN_ADDRESS to a valid node-compatible address.');
            }
        } else {
            if (this.disableSimulation) {
                throw new Error('Simulation mode is disabled. Configure real Bitcoin RPC credentials to initialize bridge.');
            }
            console.log('Skipping Bitcoin address format validation in simulation mode');
        }

        const restored = this.ledger.load();
        if (restored?.bridgeContract) {
            this.bridgeContract = restored.bridgeContract;
            this.lockedFunds = restored.lockedFunds;
            this.pendingTransfers = restored.pendingTransfers;
            this.processedBitcoinDeposits = restored.processedBitcoinDeposits;
            this.transfersByAddress = restored.transfersByAddress;

            if (this.bridgeContract.bitcoinAddress !== this.genesisAddress) {
                console.warn(
                    `Ledger genesis address ${this.bridgeContract.bitcoinAddress} differs from config ${this.genesisAddress}; using config address`
                );
                this.bridgeContract.bitcoinAddress = this.genesisAddress;
            }

            console.log(
                `Restored bridge ledger (${this.lockedFunds.size} locks, ${this.pendingTransfers.size} pending, ${this.processedBitcoinDeposits.size} deposits) - BitcoinBridge.js:40`
            );
        } else {
            this.bridgeContract = {
                address: this.generateQuantumAddress(),
                bitcoinAddress: this.genesisAddress,
                totalLocked: 0,
                totalMinted: 0,
                transactions: [],
                quantumProof: this.generateQuantumProof()
            };

            console.log(`Bridge contract deployed at: ${this.bridgeContract.address} - BitcoinBridge.js:40`);
            this.persistBridgeState();
        }

        return this.bridgeContract;
    }

    persistBridgeState() {
        this.ledger.save(this);
    }

    isValidBech32Address(address) {
        try {
            bitcoin.address.fromBech32(address);
            return (address.startsWith('bc1') || address.startsWith('tb1') || address.startsWith('bcrt1')) && address.length >= 42;
        } catch (error) {
            return false;
        }
    }

    async callBitcoinRpc(method, params = []) {
        if (!this.useRealBitcoinNode) {
            throw new Error('Bitcoin RPC mode is disabled. Set BITCOIN_USE_REAL_NODE=true and RPC credentials.');
        }

        const response = await axios.post(
            this.bitcoinRpcUrl,
            {
                jsonrpc: '1.0',
                id: 'quantum-bridge',
                method,
                params
            },
            {
                auth: {
                    username: this.bitcoinRpcUser,
                    password: this.bitcoinRpcPassword
                },
                timeout: 15000
            }
        );

        if (response.data.error) {
            throw new Error(`Bitcoin RPC error (${method}): ${response.data.error.message}`);
        }

        return response.data.result;
    }

    generateQuantumAddress() {
        const hash = crypto.createHash('sha256')
            .update('bridge_' + this.genesisAddress + Date.now())
            .digest('hex');
        return 'qb1' + hash.substring(0, 39);
    }

    generateQuantumProof() {
        return crypto.createHash('sha3-512')
            .update(this.genesisAddress + Date.now())
            .digest('hex');
    }

    static parsePositiveAmount(value, fieldName = 'amount') {
        const amount = typeof value === 'string' ? parseFloat(value) : value;
        if (!Number.isFinite(amount) || amount <= 0) {
            throw new Error(`${fieldName} must be a positive number`);
        }
        return amount;
    }

    assertBridgeActive() {
        if (this.isBridgePaused()) {
            throw new Error('Bridge is paused');
        }
    }

    btcToQtc(btcAmount) {
        return btcAmount * this.btcToQtcRate;
    }

    qtcToBtc(qtcAmount) {
        return qtcAmount / this.btcToQtcRate;
    }

    getBridgeStatus() {
        return {
            pair: 'BTC ↔ QTC',
            paused: this.isBridgePaused(),
            genesisBitcoinAddress: this.genesisAddress,
            bridgeContractAddress: this.bridgeContract?.address || null,
            btcToQtcRate: this.btcToQtcRate,
            bridgeFee: this.bridgeFee,
            minBtcTransfer: this.minBtcTransfer,
            minConfirmations: this.minimumConfirmations,
            bitcoinNetwork: this.bitcoinNetwork,
            realNodeMode: this.useRealBitcoinNode,
            simulationEnabled: !this.disableSimulation && !this.useRealBitcoinNode,
            flow: {
                lock: {
                    step1: `Send BTC to ${this.genesisAddress}`,
                    step2: `Wait for ${this.minimumConfirmations} confirmations`,
                    step3: 'POST /api/bridge/lock-bitcoin with bitcoinTxHash, amount (BTC), quantumRecipient'
                },
                release: {
                    step1: 'POST /api/bridge/burn-quantum with quantumSender, amount (QTC), bitcoinRecipient',
                    step2: 'Bridge burns QTC and sends BTC to bitcoinRecipient'
                }
            }
        };
    }

    getTransferById(transferId) {
        if (this.lockedFunds.has(transferId)) {
            return { transferId, direction: 'btc_to_qtc', ...this.lockedFunds.get(transferId) };
        }
        if (this.pendingTransfers.has(transferId)) {
            return { transferId, direction: 'qtc_to_btc', ...this.pendingTransfers.get(transferId) };
        }
        return null;
    }

    // Lock Bitcoin and mint quantum tokens (Bitcoin -> Quantum)
    async lockBitcoinAndMint(bitcoinTxHash, amount, quantumRecipient) {
        try {
            this.assertBridgeActive();

            // Validate inputs
            if (!bitcoinTxHash || typeof bitcoinTxHash !== 'string') {
                throw new Error('bitcoinTxHash must be a non-empty string');
            }
            amount = BitcoinQuantumBridge.parsePositiveAmount(amount, 'amount (BTC)');
            if (!quantumRecipient || typeof quantumRecipient !== 'string') {
                throw new Error('quantumRecipient must be a non-empty string');
            }
            if (amount < this.minBtcTransfer) {
                throw new Error(`Minimum BTC transfer is ${this.minBtcTransfer}`);
            }
            
            console.log(`Processing Bitcoin lock transaction: ${bitcoinTxHash} - BitcoinBridge.js:69`);
            
            const verification = await this.verifyBitcoinDeposit(bitcoinTxHash, amount);
            if (!verification.isValid) {
                throw new Error('Invalid Bitcoin transaction');
            }

            const outpointKeys = verification.matchedOutputs.map((output) => `${bitcoinTxHash}:${output.vout}`);
            const alreadyProcessed = outpointKeys.some((key) => this.processedBitcoinDeposits.has(key));
            if (alreadyProcessed) {
                throw new Error('Bitcoin deposit already processed');
            }
            outpointKeys.forEach((key) => this.processedBitcoinDeposits.add(key));

            // Convert locked BTC to QTC (minus bridge fee)
            const grossQtc = this.btcToQtc(amount);
            const mintAmount = grossQtc * (1 - this.bridgeFee);
            const transferId = crypto.randomUUID();

            // Lock the funds
            const lockData = {
                bitcoinTxHash,
                amount,
                mintAmount,
                quantumRecipient,
                confirmations: verification.confirmations,
                matchedOutputs: verification.matchedOutputs,
                verifiedLockAmount: verification.totalMatchedAmount,
                timestamp: Date.now(),
                status: 'locked'
            };
            this.lockedFunds.set(transferId, lockData);
            
            // Index by address for fast lookup
            this.indexTransferByAddress(quantumRecipient, {
                transferId,
                type: 'bitcoin_to_quantum',
                amount,
                mintAmount,
                timestamp: lockData.timestamp,
                status: lockData.status
            });

            // Mint quantum tokens
            const mintTransaction = {
                fromAddress: null, // minting
                toAddress: quantumRecipient,
                amount: mintAmount,
                type: 'bitcoin_bridge_mint',
                bitcoinTxHash,
                transferId,
                timestamp: Date.now()
            };

            // Add to quantum blockchain
            this.quantumBlockchain.addTransaction(mintTransaction);
            
            // Update bridge contract
            this.bridgeContract.totalLocked += amount;
            this.bridgeContract.totalMinted += mintAmount;
            this.bridgeContract.transactions.push({
                type: 'lock_and_mint',
                bitcoinTxHash,
                quantumRecipient,
                amount,
                mintAmount,
                transferId,
                timestamp: Date.now()
            });

            console.log(`Minted ${mintAmount} QTC for ${quantumRecipient} (${amount} BTC locked) - BitcoinBridge.js:118`);
            this.persistBridgeState();

            return {
                transferId,
                btcLocked: amount,
                qtcMinted: mintAmount,
                mintAmount,
                feeBtc: amount * this.bridgeFee,
                feeQtc: grossQtc * this.bridgeFee,
                quantumRecipient,
                bitcoinTxHash,
                status: 'locked'
            };

        } catch (error) {
            console.error('Error in lockBitcoinAndMint: - BitcoinBridge.js:122', error);
            throw error;
        }
    }

    // Auto-swap mining rewards to BTC
    async swapMiningRewardToBTC(minerAddress, amount, bitcoinRecipient) {
        try {
            console.log(`🔄 Auto-swapping mining reward: ${amount} tokens → BTC for ${bitcoinRecipient}`);
            
            // Verify miner has sufficient balance
            const balance = this.quantumBlockchain.getBalance(minerAddress);
            if (balance < amount) {
                throw new Error(`Insufficient balance. Expected: ${amount}, Got: ${balance}`);
            }

            // Calculate swap amount (minus bridge fee)
            const swapAmount = amount * (1 - this.bridgeFee);
            const transferId = crypto.randomUUID();

            // Create burn transaction
            const burnTransaction = {
                fromAddress: minerAddress,
                toAddress: null,
                amount: amount,
                type: 'mining_reward_swap',
                bitcoinRecipient,
                transferId,
                timestamp: Date.now()
            };

            // Add to quantum blockchain
            this.quantumBlockchain.addTransaction(burnTransaction);

            // Create Bitcoin transfer
            const transferData = {
                quantumSender: minerAddress,
                bitcoinRecipient,
                amount,
                swapAmount,
                timestamp: Date.now(),
                status: 'completed'
            };
            this.pendingTransfers.set(transferId, transferData);
            
            // Index by address
            this.indexTransferByAddress(minerAddress, {
                transferId,
                type: 'mining_reward_swap',
                amount,
                swapAmount,
                timestamp: transferData.timestamp,
                status: 'completed'
            });

            // Create Bitcoin transaction
            const bitcoinTxHash = await this.createBitcoinTransaction(bitcoinRecipient, swapAmount);

            // Update bridge contract
            this.bridgeContract.totalMinted -= amount;
            this.bridgeContract.transactions.push({
                type: 'mining_reward_swap',
                minerAddress,
                bitcoinRecipient,
                quantumAmount: amount,
                bitcoinAmount: swapAmount,
                bitcoinTxHash,
                transferId,
                timestamp: Date.now()
            });

            console.log(`✅ Mining reward swapped: ${swapAmount} BTC sent to ${bitcoinRecipient}`);
            this.persistBridgeState();

            return { 
                transferId, 
                quantumBurned: amount,
                bitcoinSent: swapAmount, 
                bitcoinTxHash, 
                fee: amount * this.bridgeFee 
            };

        } catch (error) {
            console.error('❌ Error in swapMiningRewardToBTC:', error.message);
            throw error;
        }
    }

    // Burn quantum tokens and unlock Bitcoin (Quantum -> Bitcoin)
    async burnQuantumAndUnlock(quantumSender, amount, bitcoinRecipient) {
        try {
            this.assertBridgeActive();

            // Validate inputs
            if (!quantumSender || typeof quantumSender !== 'string') {
                throw new Error('quantumSender must be a non-empty string');
            }
            amount = BitcoinQuantumBridge.parsePositiveAmount(amount, 'amount (QTC)');
            if (!bitcoinRecipient || typeof bitcoinRecipient !== 'string') {
                throw new Error('bitcoinRecipient must be a non-empty string');
            }
            if (!this.isValidBech32Address(bitcoinRecipient) && this.useRealBitcoinNode) {
                throw new Error('bitcoinRecipient must be a valid bech32 address in real-node mode');
            }
            
            console.log(`Processing quantum burn for ${amount} QTC - BitcoinBridge.js:130`);

            // Verify quantum wallet has sufficient balance
            const balance = this.quantumBlockchain.getBalance(quantumSender);
            if (balance < amount) {
                throw new Error('Insufficient quantum token balance');
            }

            // Convert burned QTC to BTC (minus bridge fee)
            const grossBtc = this.qtcToBtc(amount);
            const unlockAmount = grossBtc * (1 - this.bridgeFee);
            const transferId = crypto.randomUUID();

            // Create burn transaction
            const burnTransaction = {
                fromAddress: quantumSender,
                toAddress: null, // burning
                amount: amount,
                type: 'bitcoin_bridge_burn',
                bitcoinRecipient,
                transferId,
                timestamp: Date.now()
            };

            // Add to quantum blockchain
            this.quantumBlockchain.addTransaction(burnTransaction);

            // Create pending Bitcoin transfer
            const transferData = {
                quantumSender,
                bitcoinRecipient,
                amount,
                unlockAmount,
                timestamp: Date.now(),
                status: 'pending'
            };
            this.pendingTransfers.set(transferId, transferData);
            
            // Index by address for fast lookup
            this.indexTransferByAddress(quantumSender, {
                transferId,
                type: 'quantum_to_bitcoin',
                amount,
                unlockAmount,
                timestamp: transferData.timestamp,
                status: transferData.status
            });

            // In production, this would trigger a Bitcoin transaction
            const bitcoinTxHash = await this.createBitcoinTransaction(bitcoinRecipient, unlockAmount);

            // Update bridge contract
            this.bridgeContract.totalMinted -= amount;
            this.bridgeContract.totalLocked -= unlockAmount;
            this.bridgeContract.transactions.push({
                type: 'burn_and_unlock',
                quantumSender,
                bitcoinRecipient,
                amount,
                unlockAmount,
                bitcoinTxHash,
                transferId,
                timestamp: Date.now()
            });

            transferData.status = 'completed';
            transferData.bitcoinTxHash = bitcoinTxHash;

            console.log(`Unlocked ${unlockAmount} BTC to ${bitcoinRecipient} (${amount} QTC burned) - BitcoinBridge.js:183`);
            this.persistBridgeState();

            return {
                transferId,
                qtcBurned: amount,
                btcUnlocked: unlockAmount,
                unlockAmount,
                bitcoinTxHash,
                feeQtc: amount * this.bridgeFee,
                feeBtc: grossBtc * this.bridgeFee,
                bitcoinRecipient,
                status: 'completed'
            };

        } catch (error) {
            console.error('Error in burnQuantumAndUnlock: - BitcoinBridge.js:187', error);
            throw error;
        }
    }

    async verifyBitcoinDeposit(txHash, expectedAmount) {
        // Validate inputs
        if (!txHash || typeof txHash !== 'string' || txHash.length === 0) {
            throw new Error('Transaction hash must be a non-empty string');
        }
        if (!expectedAmount || typeof expectedAmount !== 'number' || expectedAmount <= 0) {
            throw new Error('Expected amount must be a positive number');
        }
        
        if (this.disableSimulation && !this.useRealBitcoinNode) {
            throw new Error('Simulation mode is disabled. Cannot verify Bitcoin deposits without a real node.');
        }

        if (this.useRealBitcoinNode) {
            try {
                const tx = await this.callBitcoinRpc('getrawtransaction', [txHash, true]);
                const confirmations = tx.confirmations || 0;
                const matchedOutputs = (tx.vout || [])
                    .filter((output) => {
                        const primaryAddress = output.scriptPubKey?.address;
                        const addresses = output.scriptPubKey?.addresses || [];
                        return primaryAddress === this.genesisAddress || addresses.includes(this.genesisAddress);
                    })
                    .map((output) => ({
                        vout: output.n,
                        value: output.value || 0
                    }));
                const totalMatchedAmount = matchedOutputs.reduce((sum, output) => sum + output.value, 0);
                const isValid =
                    confirmations >= this.minimumConfirmations &&
                    matchedOutputs.length > 0 &&
                    totalMatchedAmount >= expectedAmount;

                return {
                    isValid,
                    confirmations,
                    matchedOutputs,
                    totalMatchedAmount
                };
            } catch (error) {
                if (!this.allowSimulationFallback || isProduction()) {
                    throw error;
                }
                console.error('RPC verification failed, reverting to local simulation check - BitcoinBridge.js:212', error.message);
            }
        }

        if (isProduction()) {
            throw new Error(
                'Bitcoin deposit simulation is disabled in production. Set BITCOIN_USE_REAL_NODE=true with valid RPC credentials.'
            );
        }

        const isValid = txHash.length === 64 && expectedAmount > 0;
        return {
            isValid,
            confirmations: 0,
            matchedOutputs: isValid ? [{ vout: 0, value: expectedAmount }] : [],
            totalMatchedAmount: isValid ? expectedAmount : 0
        };
    }

    async verifyBitcoinTransaction(txHash, expectedAmount) {
        console.log(`Verifying Bitcoin transaction ${txHash} for amount ${expectedAmount} - BitcoinBridge.js:195`);

        const verification = await this.verifyBitcoinDeposit(txHash, expectedAmount);
        const isValid = verification.isValid;
        
        if (isValid) {
            console.log('Bitcoin transaction verified successfully - BitcoinBridge.js:204');
        } else {
            console.log('Bitcoin transaction verification failed - BitcoinBridge.js:206');
        }
        
        return isValid;
    }

    async createBitcoinTransaction(recipient, amount) {
        console.log(`Creating Bitcoin transaction to ${recipient} for ${amount} BTC - BitcoinBridge.js:215`);

        if (this.disableSimulation && !this.useRealBitcoinNode) {
            throw new Error('Simulation mode is disabled. Configure real Bitcoin RPC credentials for transaction creation.');
        }

        if (this.useRealBitcoinNode) {
            const txId = await this.callBitcoinRpc('sendtoaddress', [recipient, amount]);
            console.log(`Bitcoin transaction broadcast via RPC: ${txId} - BitcoinBridge.js:219`);
            return txId;
        }

        if (isProduction()) {
            throw new Error(
                'Bitcoin transaction simulation is disabled in production. Configure BITCOIN_USE_REAL_NODE=true with valid RPC credentials.'
            );
        }

        // Simulate transaction creation
        const simulatedTxHash = crypto.createHash('sha256')
            .update(recipient + amount + Date.now())
            .digest('hex');
        
        console.log(`Bitcoin transaction created: ${simulatedTxHash} - BitcoinBridge.js:222`);
        return simulatedTxHash;
    }

    // Query Bitcoin address balance and transactions
    async getBitcoinAddressInfo(address = this.genesisAddress) {
        try {
            console.log(`Querying Bitcoin address: ${address} - BitcoinBridge.js:230`);

            if (this.useRealBitcoinNode) {
                const info = await this.callBitcoinRpc('getaddressinfo', [address]);
                const received = await this.callBitcoinRpc('getreceivedbyaddress', [address, this.minimumConfirmations]);
                const transactions = await this.callBitcoinRpc('listreceivedbyaddress', [this.minimumConfirmations, true, true]);

                const match = (transactions || []).find((entry) => entry.address === address);

                return {
                    address,
                    balance: received,
                    totalReceived: received,
                    totalSent: null,
                    txCount: match ? (match.txids || []).length : 0,
                    transactions: match ? (match.txids || []).map((txid) => ({ txid })) : [],
                    network: this.bitcoinNetwork,
                    isMine: info.ismine,
                    solvable: info.solvable
                };
            }
            
            // Simulate API response
            const addressInfo = {
                address: address,
                balance: 0.5, // BTC
                totalReceived: 1.2,
                totalSent: 0.7,
                txCount: 15,
                transactions: [
                    {
                        txid: 'example_tx_hash_1',
                        amount: 0.1,
                        confirmations: 6,
                        timestamp: Date.now() - 86400000
                    }
                ]
            };

            return addressInfo;
        } catch (error) {
            console.error('Error querying Bitcoin address: - BitcoinBridge.js:251', error);
            throw error;
        }
    }

    // Get bridge statistics
    getBridgeStats() {
        return {
            genesisAddress: this.genesisAddress,
            bridgeContract: this.bridgeContract?.address,
            totalLockedBtc: this.bridgeContract?.totalLocked || 0,
            totalLocked: this.bridgeContract?.totalLocked || 0,
            totalMintedQtc: this.bridgeContract?.totalMinted || 0,
            totalMinted: this.bridgeContract?.totalMinted || 0,
            totalTransactions: this.bridgeContract?.transactions?.length || 0,
            bridgeFee: this.bridgeFee,
            btcToQtcRate: this.btcToQtcRate,
            minBtcTransfer: this.minBtcTransfer,
            paused: this.isBridgePaused(),
            activeLocks: this.lockedFunds.size,
            pendingTransfers: this.pendingTransfers.size,
            processedDeposits: this.processedBitcoinDeposits.size,
            bitcoinNetwork: this.bitcoinNetwork,
            realNodeMode: this.useRealBitcoinNode,
            rpcUrl: this.bitcoinRpcUrl
        };
    }

    // Helper method to index transfers by address
    indexTransferByAddress(address, transferData) {
        if (!this.transfersByAddress.has(address)) {
            this.transfersByAddress.set(address, []);
        }
        this.transfersByAddress.get(address).push(transferData);
    }
    
    // Get transfer history for an address
    getTransferHistory(address) {
        // Use index for O(1) lookup instead of O(n) search
        if (this.transfersByAddress.has(address)) {
            return this.transfersByAddress.get(address).sort((a, b) => b.timestamp - a.timestamp);
        }
        
        return [];
    }

    // Emergency functions
    pauseBridge() {
        this.bridgeContract.paused = true;
        this.persistBridgeState();
        console.log('Bridge has been paused - BitcoinBridge.js:308');
    }

    unpauseBridge() {
        this.bridgeContract.paused = false;
        this.persistBridgeState();
        console.log('Bridge has been unpaused - BitcoinBridge.js:313');
    }

    isBridgePaused() {
        return this.bridgeContract?.paused || false;
    }
}

module.exports = { BitcoinQuantumBridge };
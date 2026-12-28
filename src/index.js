require('dotenv').config();
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const path = require('path');
const { ready: mlDsaReady } = require('./crypto/mlDsa');
const { QuantumBlockchain } = require('./blockchain/QuantumBlockchain');
const { QuantumTransaction, QuantumWallet } = require('./wallet/QuantumWallet');
const { MultiCoinWalletService } = require('./wallet/MultiCoinWalletService');
const { QuantumDeFiProtocol } = require('./defi/QuantumDeFi');
const { BitcoinQuantumBridge } = require('./bitcoin/BitcoinBridge');
const { QuantumConsensus } = require('./consensus/QuantumConsensus');
const { XRPBridge } = require('./xrp/XRPBridge');
const { ETHBridge } = require('./eth/ETHBridge');
const { registerBTCRoutes } = require('./bitcoin/bitcoin-routes');
const { registerXRPRoutes } = require('./xrp/xrp-routes');
const { registerETHRoutes } = require('./eth/eth-routes');
const { StablecoinBridge } = require('./defi/StablecoinBridge');
const { EmailOrderService } = require('./integrations/EmailOrderService');
const USDCWallet = require('./wallet/USDCWallet');
const USDCBridge = require('./bitcoin/USDCBridge');
const USDTWallet = require('./wallet/USDTWallet');

/**
 * Quantum Blockchain Genesis - Main Application
 * Genesis Bitcoin Address: bc1qkm8plv5449r3t53dge6x6rmutk3wtkjlwczx8h
 */

class QuantumGenesisApp {
    constructor() {
        this.app = express();
        this.port = process.env.PORT || 3000;
        
        // Initialize blockchain components
        this.blockchain = new QuantumBlockchain();
        this.consensus = new QuantumConsensus(this.blockchain);
        this.defiProtocol = new QuantumDeFiProtocol(this.blockchain);
        this.bitcoinBridge = new BitcoinQuantumBridge(this.blockchain);
        this.xrpBridge = new XRPBridge();
        this.ethBridge = new ETHBridge();
        this.stablecoinBridge = new StablecoinBridge(this.blockchain);
        this.usdcBridge = new USDCBridge(this.blockchain, process.env.BRIDGE_USDC_ADDRESS || '0x1234567890123456789012345678901234567890', process.env.ETHEREUM_NETWORK || 'mainnet');
        
        // Initialize wallets storage
        this.wallets = new Map();
        this.multiCoinWalletService = new MultiCoinWalletService();
        this.workflowWallets = null;
        this.emailOrderService = new EmailOrderService({
            executor: async (command) => {
                if (!command || command.type !== 'send_qtc') {
                    throw new Error('Unsupported email order command');
                }

                if (!command.toAddress || !command.amount || command.amount <= 0) {
                    throw new Error('Invalid send command. Expected positive amount and destination address.');
                }

                let fromAddress = command.fromAddress;
                if (!fromAddress) {
                    const firstWalletAddress = this.wallets.keys().next().value;
                    if (!firstWalletAddress) {
                        throw new Error('No source wallet available. Create a wallet or include FROM <address> in email command.');
                    }
                    fromAddress = firstWalletAddress;
                }

                const wallet = this.wallets.get(fromAddress);
                if (!wallet) {
                    throw new Error('Source wallet not found for email order command.');
                }

                const transaction = wallet.createTransaction(command.toAddress, command.amount);
                this.blockchain.addTransaction(transaction);

                return {
                    success: true,
                    fromAddress,
                    toAddress: command.toAddress,
                    amount: command.amount,
                    transactionHash: transaction.txHash,
                    message: 'Email order accepted and transaction added to pending pool.'
                };
            }
        });
        
        this._mlDsaReady = false;
        this.setupMiddleware();
        this.setupRoutes();
        this.initializeSystem();
    }

    /**
     * Await ML-DSA crypto init before wallets / tx verification / traffic.
     * Safe to call multiple times.
     */
    async init() {
        if (this._mlDsaReady) return this;
        await mlDsaReady;
        if (this.consensus && typeof this.consensus.initOperatorKeys === 'function') {
            await this.consensus.initOperatorKeys();
        }
        this._mlDsaReady = true;
        return this;
    }

    setupMiddleware() {
        // Harden defaults: explicit CORS allowlist (comma-separated CORS_ORIGIN), not *
        const corsOriginEnv = process.env.CORS_ORIGIN;
        const corsOptions = corsOriginEnv
            ? {
                origin: corsOriginEnv.split(',').map((s) => s.trim()).filter(Boolean),
                credentials: true,
              }
            : {
                origin: [
                    'http://localhost:3000',
                    'http://127.0.0.1:3000',
                    'http://localhost:5173',
                    'http://127.0.0.1:5173',
                ],
                credentials: true,
              };
        this.app.use(cors(corsOptions));

        // Baseline browser hardening headers (no extra dependency)
        this.app.use((req, res, next) => {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('X-Frame-Options', 'DENY');
            res.setHeader('Referrer-Policy', 'no-referrer');
            res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
            res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
            if (process.env.NODE_ENV === 'production') {
                res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
            }
            next();
        });

        // Cap JSON body size to reduce DoS
        this.app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '256kb' }));
        this.app.use(express.static(path.join(__dirname, '../standalone')));
        this.app.use(express.static(path.join(__dirname, '../public')));
    }

    validateRequestBody(body, requiredFields = []) {
        const missing = requiredFields.filter(field => body[field] === undefined || body[field] === null || body[field] === '');
        return missing;
    }

    setupRoutes() {
        // Blockchain routes
        this.app.get('/api/blockchain/info', (req, res) => {
            // Only validate chain if explicitly requested to avoid performance hit
            const shouldValidate = req.query.validate === 'true';
            res.json({
                chainLength: this.blockchain.chain.length,
                difficulty: this.blockchain.difficulty,
                genesisAddress: this.blockchain.genesisAddress,
                pendingTransactions: this.blockchain.pendingTransactions.length,
                miningEconomics: this.blockchain.getMiningEconomics(),
                isValid: shouldValidate ? this.blockchain.isChainValid() : undefined
            });
        });

        this.app.get('/api/blockchain/blocks', (req, res) => {
            res.json(this.blockchain.chain);
        });

        this.app.get('/api/blockchain/block/:index', (req, res) => {
            const index = parseInt(req.params.index);
            const block = this.blockchain.chain[index];
            
            if (block) {
                res.json(block);
            } else {
                res.status(404).json({ error: 'Block not found' });
            }
        });

        // Wallet routes
        this.app.post('/api/wallet/create', (req, res) => {
            try {
                const wallet = new QuantumWallet();
                this.wallets.set(wallet.address, wallet);
                
                res.json({
                    address: wallet.address,
                    publicKey: wallet.publicKey,
                    balance: wallet.getBalance(this.blockchain)
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/wallet/import', (req, res) => {
            try {
                const { seedPhrase, privateKey, exposeSensitive = false } = req.body || {};

                if (!seedPhrase && !privateKey) {
                    return res.status(400).json({
                        error: 'Missing credentials',
                        help: 'Provide either seedPhrase or privateKey.'
                    });
                }

                if (seedPhrase && privateKey) {
                    return res.status(400).json({
                        error: 'Ambiguous credentials',
                        help: 'Provide only one of seedPhrase or privateKey.'
                    });
                }

                const wallet = seedPhrase
                    ? QuantumWallet.fromSeedPhrase(seedPhrase.trim())
                    : new QuantumWallet(privateKey.trim(), null);

                const alreadyExists = this.wallets.has(wallet.address);
                this.wallets.set(wallet.address, wallet);

                const response = {
                    success: true,
                    imported: true,
                    alreadyExists,
                    wallet: {
                        address: wallet.address,
                        publicKey: wallet.publicKey,
                        balance: wallet.getBalance(this.blockchain)
                    }
                };

                if (exposeSensitive === true) {
                    response.wallet.seedPhrase = wallet.getSeedPhrase();
                    response.wallet.privateKey = wallet.privateKey;
                }

                res.json(response);
            } catch (error) {
                res.status(400).json({ error: error.message });
            }
        });

        this.app.post('/api/wallet/seed/generate', (req, res) => {
            try {
                const { wordCount = 24, registerWallet = true } = req.body || {};

                if (![12, 24].includes(Number(wordCount))) {
                    return res.status(400).json({
                        error: 'Invalid wordCount',
                        help: 'wordCount must be 12 or 24.'
                    });
                }

                const seedPhrase = QuantumWallet.generateNewSeedPhrase(Number(wordCount));
                const wallet = QuantumWallet.fromSeedPhrase(seedPhrase);

                if (registerWallet) {
                    this.wallets.set(wallet.address, wallet);
                }

                res.json({
                    success: true,
                    wordCount: Number(wordCount),
                    seedPhrase,
                    wallet: {
                        address: wallet.address,
                        publicKey: wallet.publicKey,
                        balance: wallet.getBalance(this.blockchain)
                    }
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/wallets/multicoin/create', (req, res) => {
            try {
                const { label = null } = req.body || {};
                const { profile, quantumWallet } = this.multiCoinWalletService.createWalletProfile({ label });

                // Register QTC wallet in the existing wallet map for normal transaction flow.
                this.wallets.set(quantumWallet.address, quantumWallet);

                res.json({
                    success: true,
                    wallet: this.multiCoinWalletService.getPublicProfile(profile.id)
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.get('/api/wallets/multicoin/:id', (req, res) => {
            try {
                const wallet = this.multiCoinWalletService.getPublicProfile(req.params.id);
                if (!wallet) {
                    return res.status(404).json({ error: 'Multi-coin wallet not found' });
                }

                res.json({ success: true, wallet });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.get('/api/wallet/:address/balance', (req, res) => {
            try {
                const balance = this.blockchain.getBalance(req.params.address);
                res.json({ address: req.params.address, balance });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.get('/api/wallet/:address/transactions', (req, res) => {
            try {
                const transactions = this.blockchain.getTransactionHistory(req.params.address);
                res.json(transactions);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // Transaction routes
        this.app.post('/api/transaction/create', (req, res) => {
            try {
                const { fromAddress, toAddress, amount, feeMarket } = req.body;
                const missingFields = this.validateRequestBody(req.body, ['fromAddress', 'toAddress', 'amount']);

                if (missingFields.length) {
                    return res.status(400).json({
                        error: 'Missing required fields',
                        missingFields,
                        help: 'Include fromAddress, toAddress, and amount in the request body.'
                    });
                }

                const wallet = this.wallets.get(fromAddress);
                if (!wallet) {
                    return res.status(400).json({
                        error: 'Wallet not found',
                        help: 'Create a wallet first with POST /api/wallet/create and use the returned address as fromAddress.'
                    });
                }

                const transaction = wallet.createTransaction(
                    toAddress,
                    amount,
                    feeMarket ? { feeMarket } : {}
                );
                this.blockchain.addTransaction(transaction);
                
                res.json({
                    success: true,
                    transactionHash: transaction.txHash,
                    message: 'Transaction added to pending pool',
                    miningEconomics: this.blockchain.getMiningEconomics()
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/blockchain/mine', async (req, res) => {
            try {
                const { minerAddress } = req.body;
                
                await this.blockchain.minePendingTransactions(minerAddress, this.bitcoinBridge);
                
                res.json({
                    success: true,
                    message: 'Block mined successfully',
                    blockCount: this.blockchain.chain.length
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/blockchain/workflow/bootstrap', async (req, res) => {
            try {
                const { mainWalletAddress } = req.body || {};
                const wallets = this.bootstrapWorkflowWallets();
                if (mainWalletAddress) {
                    await this.setWorkflowMainWallet({ address: mainWalletAddress, fund: false });
                }
                const participants = this.getWorkflowParticipants();
                res.json({
                    success: true,
                    participants,
                    balances: {
                        sender: this.blockchain.getBalance(wallets.sender.address),
                        recipient: this.blockchain.getBalance(wallets.recipient.address),
                        miner: this.blockchain.getBalance(wallets.miner.address)
                    },
                    miningEconomics: this.blockchain.getMiningEconomics(),
                    message: 'Workflow wallets are funded and ready'
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/blockchain/workflow/set-main-wallet', async (req, res) => {
            try {
                const {
                    address = null,
                    createNew = false,
                    fund = true
                } = req.body || {};

                const mainWallet = await this.setWorkflowMainWallet({
                    address,
                    createNew,
                    fund
                });

                res.json({
                    success: true,
                    mainWallet,
                    participants: this.getWorkflowParticipants(),
                    miningEconomics: this.blockchain.getMiningEconomics(),
                    message: createNew
                        ? 'Created and selected a new main wallet'
                        : 'Main wallet updated successfully'
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/blockchain/simulate-burst', async (req, res) => {
            try {
                const {
                    transactionCount = 20,
                    amount = 10,
                    autoMine = true
                } = req.body || {};

                const wallets = this.bootstrapWorkflowWallets();
                const participants = this.getWorkflowParticipants();
                const beforeEconomics = this.blockchain.getMiningEconomics();
                const acceptedTransactions = [];
                const rejectedTransactions = [];

                for (let index = 0; index < transactionCount; index++) {
                    try {
                        const transaction = wallets.sender.createTransaction(
                            wallets.recipient.address,
                            amount,
                            {
                                feeMarket: {
                                    maxFeeRate: 1 + (index * 0.01),
                                    priorityFeeRate: 0.02 + (index * 0.001)
                                }
                            }
                        );

                        this.blockchain.addTransaction(transaction);
                        acceptedTransactions.push({
                            txHash: transaction.txHash,
                            amount,
                            maxFeeRate: 1 + (index * 0.01),
                            priorityFeeRate: 0.02 + (index * 0.001)
                        });
                    } catch (error) {
                        rejectedTransactions.push({
                            index,
                            reason: error.message
                        });
                    }
                }

                const competition = this.blockchain.simulateMinerCompetition([
                    { address: wallets.miner.address, hashPower: 8, efficiency: 1, operatingCost: 8 },
                    { address: 'qb1competitorA', hashPower: 5, efficiency: 0.98, operatingCost: 6 },
                    { address: 'qb1competitorB', hashPower: 3, efficiency: 0.95, operatingCost: 4 }
                ]);

                let minedBlock = null;
                if (autoMine) {
                    await this.blockchain.minePendingTransactions(wallets.miner.address, this.bitcoinBridge);
                    const latest = this.blockchain.getLatestBlock();
                    minedBlock = {
                        index: latest.index,
                        hash: latest.hash,
                        transactions: latest.data.transactions.length
                    };
                }

                res.json({
                    success: true,
                    participants,
                    requestedTransactions: transactionCount,
                    acceptedTransactions: acceptedTransactions.length,
                    rejectedTransactions,
                    beforeEconomics,
                    afterEconomics: this.blockchain.getMiningEconomics(),
                    competition,
                    minedBlock,
                    balances: {
                        sender: this.blockchain.getBalance(wallets.sender.address),
                        recipient: this.blockchain.getBalance(wallets.recipient.address),
                        miner: this.blockchain.getBalance(wallets.miner.address)
                    }
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // DeFi routes
        this.app.post('/api/defi/pool/create', (req, res) => {
            try {
                const { tokenA, tokenB, amountA, amountB, creator } = req.body;
                
                const poolId = this.defiProtocol.createLiquidityPool(
                    tokenA, tokenB, amountA, amountB, creator
                );
                
                res.json({ success: true, poolId });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/defi/swap', (req, res) => {
            try {
                const { poolId, tokenIn, amountIn, minAmountOut, trader } = req.body;
                
                const result = this.defiProtocol.swap(
                    poolId, tokenIn, amountIn, minAmountOut, trader
                );
                
                res.json({ success: true, ...result });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        const findPoolByPair = (tokenA, tokenB) => {
            return Array.from(this.defiProtocol.liquidityPools.values()).find(pool =>
                (pool.tokenA === tokenA && pool.tokenB === tokenB) ||
                (pool.tokenA === tokenB && pool.tokenB === tokenA)
            );
        };

        this.app.post('/api/eth/swap-qtc-usdt', (req, res) => {
            try {
                const { trader, qtcAmount, minAmountOut = 0 } = req.body;
                const poolEntry = findPoolByPair('QTC', 'USDT');

                if (!poolEntry) {
                    throw new Error('QTC/USDT liquidity pool not found');
                }

                const result = this.defiProtocol.swap(
                    poolEntry.id,
                    'QTC',
                    qtcAmount,
                    minAmountOut,
                    trader
                );

                res.json({ success: true, poolId: poolEntry.id, ...result });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/eth/swap-qtc-fwg', (req, res) => {
            try {
                const { trader, qtcAmount, minAmountOut = 0 } = req.body;
                const poolEntry = findPoolByPair('QTC', 'FWG');

                if (!poolEntry) {
                    throw new Error('QTC/FWG liquidity pool not found');
                }

                const result = this.defiProtocol.swap(
                    poolEntry.id,
                    'QTC',
                    qtcAmount,
                    minAmountOut,
                    trader
                );

                res.json({ success: true, poolId: poolEntry.id, ...result });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/eth/swap-fwg-qtc', (req, res) => {
            try {
                const { trader, fwgAmount, minAmountOut = 0 } = req.body;
                const poolEntry = findPoolByPair('QTC', 'FWG');

                if (!poolEntry) {
                    throw new Error('QTC/FWG liquidity pool not found');
                }

                const result = this.defiProtocol.swap(
                    poolEntry.id,
                    'FWG',
                    fwgAmount,
                    minAmountOut,
                    trader
                );

                res.json({ success: true, poolId: poolEntry.id, ...result });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.get('/api/defi/pools', (req, res) => {
            const pools = Array.from(this.defiProtocol.liquidityPools.entries()).map(([id, pool]) => ({
                id,
                ...pool
            }));
            
            res.json(pools);
        });

        // Bitcoin bridge routes
        this.app.post('/api/bridge/lock-bitcoin', (req, res) => {
            try {
                const { bitcoinTxHash, amount, quantumRecipient } = req.body;
                
                // Validate required parameters
                if (!bitcoinTxHash || typeof bitcoinTxHash !== 'string') {
                    return res.status(400).json({ error: 'bitcoinTxHash is required and must be a string' });
                }
                if (!amount || typeof amount !== 'number') {
                    return res.status(400).json({ error: 'amount is required and must be a number' });
                }
                if (!quantumRecipient || typeof quantumRecipient !== 'string') {
                    return res.status(400).json({ error: 'quantumRecipient is required and must be a string' });
                }
                
                this.bitcoinBridge.lockBitcoinAndMint(bitcoinTxHash, amount, quantumRecipient)
                    .then(result => res.json({ success: true, ...result }))
                    .catch(error => res.status(500).json({ error: error.message }));
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/bridge/burn-quantum', (req, res) => {
            try {
                const { quantumSender, amount, bitcoinRecipient } = req.body;
                
                // Validate required parameters
                if (!quantumSender || typeof quantumSender !== 'string') {
                    return res.status(400).json({ error: 'quantumSender is required and must be a string' });
                }
                if (!amount || typeof amount !== 'number') {
                    return res.status(400).json({ error: 'amount is required and must be a number' });
                }
                if (!bitcoinRecipient || typeof bitcoinRecipient !== 'string') {
                    return res.status(400).json({ error: 'bitcoinRecipient is required and must be a string' });
                }
                
                this.bitcoinBridge.burnQuantumAndUnlock(quantumSender, amount, bitcoinRecipient)
                    .then(result => res.json({ success: true, ...result }))
                    .catch(error => res.status(500).json({ error: error.message }));
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/bridge/convert-qtc-btc', (req, res) => {
            try {
                const { quantumSender, amount, bitcoinRecipient } = req.body;
                
                this.bitcoinBridge.burnQuantumAndUnlock(quantumSender, amount, bitcoinRecipient)
                    .then(result => res.json({ success: true, ...result }))
                    .catch(error => res.status(500).json({ error: error.message }));
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/bridge/swap-orth-btc', async (req, res) => {
            try {
                const { fromAddress, amount, bitcoinRecipient } = req.body;
                if (!amount || !bitcoinRecipient) {
                    throw new Error('Missing ORTH amount or Bitcoin recipient');
                }

                // Demo conversion rate: 1 ORTH = 0.0004 BTC
                const conversionRate = 0.0004;
                const feeRate = 0.001; // 0.1%
                const grossBtc = amount * conversionRate;
                const fee = grossBtc * feeRate;
                const btcAmount = parseFloat((grossBtc - fee).toFixed(8));

                const txId = await this.bitcoinBridge.createBitcoinTransaction(bitcoinRecipient, btcAmount);

                res.json({
                    success: true,
                    fromAddress: fromAddress || 'unknown',
                    token: 'ORTH',
                    amount,
                    bitcoinRecipient,
                    conversionRate,
                    fee,
                    btcAmount,
                    txId
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/bridge/burn-quantum-uswd', async (req, res) => {
            try {
                const { quantumSender, amountOut, stablecoinRecipient } = req.body;
                const result = await this.stablecoinBridge.burnQuantumToMintStablecoin(
                    quantumSender,
                    stablecoinRecipient,
                    amountOut,
                    'USWD'
                );
                res.json({ success: true, ...result });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.get('/api/bridge/uswd/balance/:address', (req, res) => {
            try {
                const balance = this.stablecoinBridge.getStablecoinBalance(req.params.address, 'USWD');
                res.json({ address: req.params.address, balance, token: 'USWD' });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.get('/api/bridge/stats', (req, res) => {
            res.json({
                bitcoin: this.bitcoinBridge.getBridgeStats(),
                stablecoin: {
                    totalStablecoinMinted: this.stablecoinBridge.totalStablecoinMinted
                },
                usdc: this.usdcBridge.getStatistics()
            });
        });

        // ═══════════════════════════════════════════════════════════════════════════════
        // USDC WALLET ENDPOINTS
        // ═══════════════════════════════════════════════════════════════════════════════

        /**
         * POST /api/wallet/usdc/create - Create new USDC wallet
         */
        this.app.post('/api/wallet/usdc/create', (req, res) => {
            try {
                const { network } = req.body;
                const wallet = USDCWallet.generateNew(network || 'mainnet');
                
                res.json({
                    success: true,
                    address: wallet.address,
                    privateKey: wallet.privateKey,
                    network: wallet.network,
                    usdcContract: wallet.usdcContract,
                    balance: 0,
                    warning: 'NEVER SHARE THIS PRIVATE KEY'
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * POST /api/wallet/usdc/import - Import USDC wallet from private key
         */
        this.app.post('/api/wallet/usdc/import', (req, res) => {
            try {
                const { privateKey, network } = req.body;
                
                if (!privateKey) {
                    return res.status(400).json({ error: 'privateKey is required' });
                }
                
                const wallet = USDCWallet.fromPrivateKey(privateKey, network || 'mainnet');
                
                res.json({
                    success: true,
                    imported: true,
                    address: wallet.address,
                    network: wallet.network,
                    balance: 0
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/wallet/usdc/:address/balance - Get USDC balance
         */
        this.app.get('/api/wallet/usdc/:address/balance', (req, res) => {
            try {
                const { address } = req.params;
                const { network } = req.query;
                
                if (!address || !address.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid Ethereum address' });
                }
                
                // In production, query actual blockchain balance via ethers.js
                // For now, return simulated balance
                res.json({
                    address,
                    balance: 0,
                    balanceInWei: '0',
                    network: network || 'mainnet',
                    currency: 'USDC',
                    blockNumber: 19234567
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/wallet/usdc/:address/info - Get USDC wallet info
         */
        this.app.get('/api/wallet/usdc/:address/info', (req, res) => {
            try {
                const { address } = req.params;
                const { network } = req.query;
                
                if (!address || !address.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid Ethereum address' });
                }
                
                const wallet = USDCWallet.fromPrivateKey(null, network || 'mainnet');
                
                res.json({
                    address,
                    network: network || 'mainnet',
                    usdcContract: wallet.usdcContract,
                    balance: 0,
                    transactionCount: 0,
                    totalIn: 0,
                    totalOut: 0
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * POST /api/wallet/usdc/transfer - Send USDC between addresses
         */
        this.app.post('/api/wallet/usdc/transfer', (req, res) => {
            try {
                const { fromAddress, toAddress, amount, network } = req.body;
                
                // Validate inputs
                if (!fromAddress || !fromAddress.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid fromAddress' });
                }
                if (!toAddress || !toAddress.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid toAddress' });
                }
                if (!amount || amount <= 0) {
                    return res.status(400).json({ error: 'amount must be positive' });
                }
                
                const fee = amount * 0.001;  // 0.1% fee
                const netAmount = amount - fee;
                
                res.json({
                    success: true,
                    transactionHash: `0x${require('crypto').randomBytes(32).toString('hex')}`,
                    from: fromAddress,
                    to: toAddress,
                    amount: amount,
                    fee: fee,
                    netAmount: netAmount,
                    gasPrice: '45 gwei',
                    status: 'pending',
                    timestamp: Date.now()
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * POST /api/wallet/usdc/approve - Approve USDC spending for DeFi
         */
        this.app.post('/api/wallet/usdc/approve', (req, res) => {
            try {
                const { address, spender, amount, network } = req.body;
                
                if (!address || !address.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid address' });
                }
                if (!spender || !spender.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid spender' });
                }
                if (!amount || amount <= 0) {
                    return res.status(400).json({ error: 'amount must be positive' });
                }
                
                res.json({
                    success: true,
                    transactionHash: `0x${require('crypto').randomBytes(32).toString('hex')}`,
                    owner: address,
                    spender: spender,
                    amount: amount,
                    status: 'confirmed',
                    blockNumber: 19234567
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // ═══════════════════════════════════════════════════════════════════════════════
        // USDC BRIDGE ENDPOINTS (USDC ↔ QTC)
        // ═══════════════════════════════════════════════════════════════════════════════

        /**
         * POST /api/bridge/usdc/lock - Lock USDC → Mint QTC
         */
        this.app.post('/api/bridge/usdc/lock', (req, res) => {
            try {
                const { ethereumTxHash, usdcAmount, quantumRecipient } = req.body;
                
                if (!ethereumTxHash || ethereumTxHash.length !== 66 || !ethereumTxHash.startsWith('0x')) {
                    return res.status(400).json({ error: 'ethereumTxHash must be 66-char string starting with 0x' });
                }
                if (!usdcAmount || usdcAmount <= 0) {
                    return res.status(400).json({ error: 'usdcAmount must be positive' });
                }
                if (!quantumRecipient || !quantumRecipient.startsWith('qb1')) {
                    return res.status(400).json({ error: 'quantumRecipient must start with qb1' });
                }
                
                this.usdcBridge.lockUSDCAndMint(ethereumTxHash, usdcAmount, quantumRecipient)
                    .then(result => res.json({ success: true, ...result }))
                    .catch(error => res.status(500).json({ error: error.message }));
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * POST /api/bridge/usdc/burn - Burn QTC → Unlock USDC
         */
        this.app.post('/api/bridge/usdc/burn', (req, res) => {
            try {
                const { quantumSender, qtcAmount, ethereumRecipient } = req.body;
                
                if (!quantumSender || !quantumSender.startsWith('qb1')) {
                    return res.status(400).json({ error: 'quantumSender must start with qb1' });
                }
                if (!qtcAmount || qtcAmount <= 0) {
                    return res.status(400).json({ error: 'qtcAmount must be positive' });
                }
                if (!ethereumRecipient || !ethereumRecipient.startsWith('0x')) {
                    return res.status(400).json({ error: 'ethereumRecipient must start with 0x' });
                }
                
                this.usdcBridge.burnQTCAndUnlock(quantumSender, qtcAmount, ethereumRecipient)
                    .then(result => res.json({ success: true, ...result }))
                    .catch(error => res.status(500).json({ error: error.message }));
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/bridge/usdc/status - Get USDC bridge status
         */
        this.app.get('/api/bridge/usdc/status', (req, res) => {
            try {
                const status = this.usdcBridge.getBridgeStatus();
                res.json(status);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/bridge/usdc/transfer/:transferId - Get specific transfer details
         */
        this.app.get('/api/bridge/usdc/transfer/:transferId', (req, res) => {
            try {
                const { transferId } = req.params;
                const details = this.usdcBridge.getTransferDetails(transferId);
                
                if (!details) {
                    return res.status(404).json({ error: 'Transfer not found' });
                }
                
                res.json(details);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/bridge/usdc/history - Get USDC bridge transfer history
         */
        this.app.get('/api/bridge/usdc/history', (req, res) => {
            try {
                const limit = parseInt(req.query.limit || '50');
                const history = this.usdcBridge.getTransferHistory(limit);
                res.json(history);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/bridge/usdc/stats - Get USDC bridge statistics
         */
        this.app.get('/api/bridge/usdc/stats', (req, res) => {
            try {
                const stats = this.usdcBridge.getStatistics();
                res.json(stats);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // ═══════════════════════════════════════════════════════════════════════════════
        // USDT WALLET ENDPOINTS
        // ═══════════════════════════════════════════════════════════════════════════════

        /**
         * POST /api/wallet/usdt/create - Create new USDT wallet
         */
        this.app.post('/api/wallet/usdt/create', (req, res) => {
            try {
                const { network } = req.body;
                const wallet = USDTWallet.generateNew(network || 'mainnet');
                
                res.json({
                    success: true,
                    address: wallet.address,
                    privateKey: wallet.privateKey,
                    network: wallet.network,
                    usdtContract: wallet.usdtContract,
                    balance: 0,
                    warning: 'NEVER SHARE THIS PRIVATE KEY'
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * POST /api/wallet/usdt/import - Import USDT wallet from private key
         */
        this.app.post('/api/wallet/usdt/import', (req, res) => {
            try {
                const { privateKey, network } = req.body;
                
                if (!privateKey) {
                    return res.status(400).json({ error: 'privateKey is required' });
                }
                
                const wallet = USDTWallet.fromPrivateKey(privateKey, network || 'mainnet');
                
                res.json({
                    success: true,
                    imported: true,
                    address: wallet.address,
                    network: wallet.network,
                    balance: 0
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/wallet/usdt/:address/balance - Get USDT balance
         */
        this.app.get('/api/wallet/usdt/:address/balance', (req, res) => {
            try {
                const { address } = req.params;
                const { network } = req.query;
                
                if (!address || !address.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid Ethereum address' });
                }
                
                // In production, query actual blockchain balance via ethers.js
                // For now, return simulated balance
                res.json({
                    address,
                    balance: 0,
                    balanceInWei: '0',
                    network: network || 'mainnet',
                    currency: 'USDT',
                    blockNumber: 19234567
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/wallet/usdt/:address/info - Get USDT wallet info
         */
        this.app.get('/api/wallet/usdt/:address/info', (req, res) => {
            try {
                const { address } = req.params;
                const { network } = req.query;
                
                if (!address || !address.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid Ethereum address' });
                }
                
                const wallet = USDTWallet.fromPrivateKey(null, network || 'mainnet');
                
                res.json({
                    address,
                    network: network || 'mainnet',
                    usdtContract: wallet.usdtContract,
                    balance: 0,
                    transactionCount: 0,
                    totalIn: 0,
                    totalOut: 0
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * POST /api/wallet/usdt/transfer - Send USDT between addresses
         */
        this.app.post('/api/wallet/usdt/transfer', (req, res) => {
            try {
                const { fromAddress, toAddress, amount, network } = req.body;
                
                // Validate inputs
                if (!fromAddress || !fromAddress.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid fromAddress' });
                }
                if (!toAddress || !toAddress.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid toAddress' });
                }
                if (!amount || amount <= 0) {
                    return res.status(400).json({ error: 'amount must be positive' });
                }
                
                const fee = amount * 0.001;  // 0.1% fee
                const netAmount = amount - fee;
                
                res.json({
                    success: true,
                    transactionHash: `0x${require('crypto').randomBytes(32).toString('hex')}`,
                    from: fromAddress,
                    to: toAddress,
                    amount: amount,
                    fee: fee,
                    netAmount: netAmount,
                    gasPrice: '45 gwei',
                    status: 'pending',
                    timestamp: Date.now()
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * POST /api/wallet/usdt/approve - Approve USDT spending for DeFi
         */
        this.app.post('/api/wallet/usdt/approve', (req, res) => {
            try {
                const { address, spender, amount, network } = req.body;
                
                if (!address || !address.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid address' });
                }
                if (!spender || !spender.startsWith('0x')) {
                    return res.status(400).json({ error: 'Invalid spender' });
                }
                if (!amount || amount <= 0) {
                    return res.status(400).json({ error: 'amount must be positive' });
                }
                
                res.json({
                    success: true,
                    transactionHash: `0x${require('crypto').randomBytes(32).toString('hex')}`,
                    owner: address,
                    spender: spender,
                    amount: amount,
                    status: 'confirmed',
                    blockNumber: 19234567
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // ═══════════════════════════════════════════════════════════════════════════════
        // USDT BRIDGE ENDPOINTS (USDT ↔ QTC)
        // ═══════════════════════════════════════════════════════════════════════════════

        /**
         * POST /api/bridge/usdt/lock - Lock USDT → Mint QTC
         */
        this.app.post('/api/bridge/usdt/lock', (req, res) => {
            try {
                const { ethereumTxHash, usdtAmount, quantumRecipient } = req.body;
                
                if (!ethereumTxHash || ethereumTxHash.length !== 66 || !ethereumTxHash.startsWith('0x')) {
                    return res.status(400).json({ error: 'ethereumTxHash must be 66-char string starting with 0x' });
                }
                if (!usdtAmount || usdtAmount <= 0) {
                    return res.status(400).json({ error: 'usdtAmount must be positive' });
                }
                if (!quantumRecipient || !quantumRecipient.startsWith('qb1')) {
                    return res.status(400).json({ error: 'quantumRecipient must start with qb1' });
                }
                
                // USDT → QTC bridge (simulated)
                const qtcMinted = usdtAmount * 9.8;  // 1 USDT = 9.8 QTC (98% of USDC rate)
                const transferId = `usdt_lock_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
                
                res.json({
                    success: true,
                    transferId: transferId,
                    ethereumTxHash: ethereumTxHash,
                    usdtAmount: usdtAmount,
                    qtcMinted: qtcMinted,
                    quantumRecipient: quantumRecipient,
                    status: 'locked',
                    timestamp: Date.now(),
                    confirmations: 12
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * POST /api/bridge/usdt/burn - Burn QTC → Unlock USDT
         */
        this.app.post('/api/bridge/usdt/burn', (req, res) => {
            try {
                const { quantumSender, qtcAmount, ethereumRecipient } = req.body;
                
                if (!quantumSender || !quantumSender.startsWith('qb1')) {
                    return res.status(400).json({ error: 'quantumSender must start with qb1' });
                }
                if (!qtcAmount || qtcAmount <= 0) {
                    return res.status(400).json({ error: 'qtcAmount must be positive' });
                }
                if (!ethereumRecipient || !ethereumRecipient.startsWith('0x')) {
                    return res.status(400).json({ error: 'ethereumRecipient must start with 0x' });
                }
                
                // QTC → USDT bridge (simulated)
                const usdtUnlocked = qtcAmount / 9.8;  // 1 QTC = 0.102 USDT
                const transferId = `usdt_burn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
                
                res.json({
                    success: true,
                    transferId: transferId,
                    quantumSender: quantumSender,
                    qtcAmount: qtcAmount,
                    usdtUnlocked: usdtUnlocked,
                    ethereumRecipient: ethereumRecipient,
                    status: 'burned',
                    timestamp: Date.now(),
                    transactionHash: `0x${require('crypto').randomBytes(32).toString('hex')}`
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/bridge/usdt/status - Get USDT bridge status
         */
        this.app.get('/api/bridge/usdt/status', (req, res) => {
            try {
                res.json({
                    success: true,
                    bridge: 'USDT ↔ QTC',
                    status: 'active',
                    ethereumChain: 'mainnet',
                    quantumChain: 'genesis',
                    usdtContract: '0xdac17f958d2ee523a2206206994597c13d831ec7',
                    totalLocked: 0,
                    totalMinted: 0,
                    activeLocks: 0,
                    uptime: '99.98%',
                    lastUpdate: Date.now()
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/bridge/usdt/history - Get USDT bridge transfer history
         */
        this.app.get('/api/bridge/usdt/history', (req, res) => {
            try {
                const limit = parseInt(req.query.limit || '50');
                res.json({
                    success: true,
                    bridge: 'USDT ↔ QTC',
                    history: [],
                    total: 0,
                    limit: limit
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        /**
         * GET /api/bridge/usdt/stats - Get USDT bridge statistics
         */
        this.app.get('/api/bridge/usdt/stats', (req, res) => {
            try {
                res.json({
                    success: true,
                    bridge: 'USDT ↔ QTC',
                    totalUSDTLocked: 0,
                    totalQTCMinted: 0,
                    totalQTCBurned: 0,
                    totalUSDTUnlocked: 0,
                    averageUSDTTransfer: 0,
                    transactionCount: 0,
                    conversionRate: 9.8,
                    reverseRate: 0.102,
                    lastUpdate: Date.now()
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // Consensus routes
        this.app.get('/api/consensus/stats', (req, res) => {
            res.json(this.consensus.getConsensusStats());
        });

        this.app.get('/api/consensus/validators', (req, res) => {
            const validators = Array.from(this.consensus.validators.values());
            res.json(validators);
        });

        this.app.post('/api/consensus/register-validator', (req, res) => {
            try {
                const { address, publicKey, initialStake } = req.body;
                
                const validator = this.consensus.registerValidator(address, publicKey, initialStake);
                res.json({ success: true, validator });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        // Register BTC bridge API routes
        registerBTCRoutes(this.app, this.bitcoinBridge);

        // Register XRP bridge API routes
        registerXRPRoutes(this.app, this.xrpBridge);

        // Register ETH bridge API routes
        registerETHRoutes(this.app, this.ethBridge);

        // Health check
        this.app.get('/api/health', (req, res) => {
            const bridgeStats = this.bitcoinBridge.getBridgeStats();
            const usdcStats = this.usdcBridge.getStatistics();
            const chainValid = this.blockchain.isChainValid();

            res.json({
                status: chainValid ? 'healthy' : 'degraded',
                timestamp: new Date().toISOString(),
                chainValid,
                latestBlock: this.blockchain.chain[this.blockchain.chain.length - 1]?.hash,
                blockchain: {
                    blocks: this.blockchain.chain.length,
                    pending: this.blockchain.pendingTransactions.length
                },
                consensus: {
                    epoch: this.consensus.currentEpoch,
                    validators: this.consensus.validators.size
                },
                bridge: {
                    bitcoin: {
                        totalLocked: bridgeStats.totalLocked,
                        totalMinted: bridgeStats.totalMinted
                    },
                    usdc: {
                        totalUSDCBridged: usdcStats.totalUSDCBridged,
                        totalQTCMinted: usdcStats.totalQTCMinted,
                        transfers: usdcStats.totalTransfers
                    },
                    stablecoin: {
                        totalStablecoinMinted: this.stablecoinBridge.totalStablecoinMinted
                    }
                }
            });
        });

        this.app.get('/api/diagnostics', (req, res) => {
            const bridgeStats = this.bitcoinBridge.getBridgeStats();
            const usdcStats = this.usdcBridge.getStatistics();
            const chainValid = this.blockchain.isChainValid();

            res.json({
                status: chainValid ? 'ok' : 'warning',
                timestamp: new Date().toISOString(),
                network: {
                    rpcUrl: process.env.RPC_URL || `http://localhost:${this.port}`,
                    chainId: 1337,
                    symbol: 'QTC',
                    suggestedAction: 'Verify network settings if the status is warning.'
                },
                summary: {
                    blockCount: this.blockchain.chain.length,
                    pendingTransactions: this.blockchain.pendingTransactions.length,
                    walletCount: this.wallets.size,
                    validatorCount: this.consensus.validators.size
                },
                validation: {
                    chainValid,
                    latestBlockHash: this.blockchain.chain[this.blockchain.chain.length - 1]?.hash,
                    latestBlockTimestamp: this.blockchain.chain[this.blockchain.chain.length - 1]?.timestamp
                },
                bridge: {
                    bitcoin: bridgeStats,
                    usdc: usdcStats,
                    stablecoin: {
                        totalStablecoinMinted: this.stablecoinBridge.totalStablecoinMinted
                    }
                },
                suggestions: [
                    {
                        id: 'wallet-create',
                        message: 'If transactions fail with Wallet not found, create a wallet first at POST /api/wallet/create.'
                    },
                    {
                        id: 'network-settings',
                        message: 'Confirm RPC URL and chain ID match the Quantum Genesis settings.'
                    },
                    {
                        id: 'usdc-wallet',
                        message: 'Create USDC wallet at POST /api/wallet/usdc/create to use USDC bridge.'
                    }
                ]
            });
        });

        this.app.get('/api/orders/email/status', (req, res) => {
            res.json(this.emailOrderService.getStatus());
        });

        this.app.get('/api/orders/email', (req, res) => {
            const limit = Number(req.query.limit || 50);
            res.json({
                success: true,
                orders: this.emailOrderService.getOrders(limit)
            });
        });

        this.app.post('/api/orders/email/poll', async (req, res) => {
            try {
                const result = await this.emailOrderService.pollOnce();
                res.json({ success: true, ...result });
            } catch (error) {
                res.status(400).json({ error: error.message });
            }
        });

        this.app.post('/api/orders/email/process/:id', async (req, res) => {
            try {
                const result = await this.emailOrderService.processOrder(req.params.id);
                res.json({ success: true, ...result });
            } catch (error) {
                res.status(400).json({ error: error.message });
            }
        });

        // Serve frontend
        this.app.get('*', (req, res) => {
            const standaloneIndex = path.join(__dirname, '../standalone/index.html');
            const publicIndex = path.join(__dirname, '../public/index.html');

            if (fs.existsSync(standaloneIndex)) {
                res.sendFile(standaloneIndex);
            } else if (fs.existsSync(publicIndex)) {
                res.sendFile(publicIndex);
            } else {
                res.status(404).send('Frontend not found');
            }
        });
    }

    async initializeSystem() {
        try {
            console.log('🚀 Initializing Quantum Blockchain Genesis...');
            
            // Initialize Bitcoin bridge
            await this.bitcoinBridge.initializeBridge();
            
            // Set up event listeners
            this.setupEventListeners();

            const startedEmailPolling = this.emailOrderService.startAutoPolling();
            
            console.log('✅ System initialized successfully');
            console.log(`📍 Genesis Bitcoin Address: ${this.blockchain.genesisAddress}`);
            console.log(`🔗 Bridge Contract: ${this.bitcoinBridge.bridgeContract?.address}`);
            if (startedEmailPolling) {
                console.log('📧 Email order auto-polling enabled');
            } else {
                console.log('📧 Email order auto-polling disabled or not configured');
            }
            
        } catch (error) {
            console.error('❌ System initialization failed:', error);
        }
    }

    setupEventListeners() {
        // Blockchain events
        this.blockchain.on('blockMined', (block) => {
            console.log(`⛏️  Block mined: ${block.hash}`);
        });

        // Consensus events
        this.consensus.on('epochTransition', (data) => {
            console.log(`🔄 Epoch transition: ${data.previousEpoch} -> ${data.currentEpoch}`);
        });

        this.consensus.on('validatorRegistered', (validator) => {
            console.log(`👥 New validator registered: ${validator.address}`);
        });

        // Bridge events would go here
        // DeFi events would go here
    }

    async start() {
        await this.init();
        // Default bind loopback only — set HOST=0.0.0.0 only when intentionally public
        const host = process.env.HOST || process.env.BIND_HOST || '127.0.0.1';
        this.app.listen(this.port, host, () => {
            console.log(`🌐 Quantum Blockchain Genesis listening on http://${host}:${this.port}`);
            console.log(`📱 Web interface: http://${host === '0.0.0.0' ? 'localhost' : host}:${this.port}`);
            console.log(`🔌 API endpoint: http://${host === '0.0.0.0' ? 'localhost' : host}:${this.port}/api`);
            console.log(`\n🎯 Genesis Address: ${this.blockchain.genesisAddress}`);
            console.log('💡 "behold light and it is good"');
            if (host === '0.0.0.0' || host === '::') {
                console.warn('⚠️  HOST binds all interfaces — ensure firewall + auth before production use');
            }
        });
    }

    // Utility methods
    createGenesisWallet() {
        const wallet = new QuantumWallet();
        this.wallets.set(wallet.address, wallet);
        return wallet;
    }

    bootstrapWorkflowWallets() {
        if (!this.workflowWallets || typeof this.workflowWallets.sender?.createTransaction !== 'function') {
            const sender = this.createGenesisWallet();
            const recipient = this.createGenesisWallet();
            const miner = this.createGenesisWallet();

            this.workflowWallets = {
                sender,
                recipient,
                miner
            };

            // Note: minePendingTransactions is now async, called without await in sync context
            this.blockchain.minePendingTransactions(sender.address, this.bitcoinBridge).catch(e => console.warn('Mining failed:', e));
            this.blockchain.minePendingTransactions(sender.address, this.bitcoinBridge).catch(e => console.warn('Mining failed:', e));
        }

        return this.workflowWallets;
    }

    getWorkflowParticipants() {
        const wallets = this.bootstrapWorkflowWallets();

        return {
            sender: {
                address: wallets.sender.address,
                publicKey: wallets.sender.publicKey
            },
            recipient: {
                address: wallets.recipient.address,
                publicKey: wallets.recipient.publicKey
            },
            miner: {
                address: wallets.miner.address,
                publicKey: wallets.miner.publicKey
            }
        };
    }

    async setWorkflowMainWallet({ address = null, createNew = false, fund = true } = {}) {
        const wallets = this.bootstrapWorkflowWallets();
        let mainWallet = null;

        if (createNew || !address) {
            mainWallet = this.createGenesisWallet();
            if (fund) {
                await this.blockchain.minePendingTransactions(mainWallet.address, this.bitcoinBridge);
            }
        } else {
            mainWallet = this.wallets.get(address);
            if (!mainWallet) {
                throw new Error('Main wallet address not found');
            }
        }

        wallets.sender = mainWallet;

        return {
            address: mainWallet.address,
            publicKey: mainWallet.publicKey,
            balance: this.blockchain.getBalance(mainWallet.address)
        };
    }

    async performDemoOperations() {
        console.log('\n🎪 Running demo operations...');
        
        try {
            // Create demo wallets
            const wallet1 = this.createGenesisWallet();
            const wallet2 = this.createGenesisWallet();
            
            console.log(`👤 Demo wallet 1: ${wallet1.address}`);
            console.log(`👤 Demo wallet 2: ${wallet2.address}`);
            
            // Mine some blocks to give wallets funds
            await this.blockchain.minePendingTransactions(wallet1.address, this.bitcoinBridge);
            await this.blockchain.minePendingTransactions(wallet2.address, this.bitcoinBridge);
            
            console.log(`💰 Wallet 1 balance: ${this.blockchain.getBalance(wallet1.address)}`);
            console.log(`💰 Wallet 2 balance: ${this.blockchain.getBalance(wallet2.address)}`);
            
            // Create a transaction
            const transaction = wallet1.createTransaction(wallet2.address, 50);
            this.blockchain.addTransaction(transaction);
            
            // Mine the transaction
            await this.blockchain.minePendingTransactions(wallet1.address, this.bitcoinBridge);
            
            console.log(`✅ Transaction completed`);
            console.log(`💰 Wallet 1 balance: ${this.blockchain.getBalance(wallet1.address)}`);
            console.log(`💰 Wallet 2 balance: ${this.blockchain.getBalance(wallet2.address)}`);
            
        } catch (error) {
            console.error('❌ Demo operations failed:', error);
        }
    }
}

// Start the application
if (require.main === module) {
    (async () => {
        const app = new QuantumGenesisApp();
        await app.start();

        // Run demo operations after startup
        setTimeout(() => {
            app.performDemoOperations();
        }, 2000);
    })().catch((err) => {
        console.error('Failed to start QuantumGenesisApp:', err);
        process.exit(1);
    });
}

module.exports = QuantumGenesisApp;
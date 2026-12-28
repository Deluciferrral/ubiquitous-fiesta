const bitcoin = require('bitcoinjs-lib');
const axios = require('axios');
const ecc = require('tiny-secp256k1');
const { ECPairFactory } = require('ecpair');

const ECPair = ECPairFactory(ecc);

class BitcoinNetworkBridge {
    constructor(config = {}) {
        this.networkName = config.network || process.env.BITCOIN_NETWORK || 'testnet';
        this.network = this.networkName === 'regtest'
            ? bitcoin.networks.regtest
            : this.networkName === 'testnet'
                ? bitcoin.networks.testnet
                : bitcoin.networks.bitcoin;

        // Smart default RPC port: regtest uses 18443 (standard), testnet 18332, mainnet 8332
        const defaultPort = this.networkName === 'regtest' ? 18443 : (this.networkName === 'testnet' ? 18332 : 8332);
        const defaultRpcUrl = `http://127.0.0.1:${defaultPort}`;
        this.rpcUrl = config.rpcUrl || process.env.BITCOIN_RPC_URL || defaultRpcUrl;
        this.rpcUser = config.rpcUser || process.env.BITCOIN_RPC_USER || '';
        this.rpcPassword = config.rpcPassword || process.env.BITCOIN_RPC_PASSWORD || '';
        // Enable real mode on explicit flag (creds optional - cookie auth or local may work; calls will surface auth errors)
        this.useRealBitcoinNode = process.env.BITCOIN_USE_REAL_NODE === 'true';
        this.disableSimulation = process.env.BITCOIN_DISABLE_SIMULATION === 'true';
        this.rpcRetryCount = Number(process.env.BITCOIN_RPC_RETRY_COUNT || 2);
        this.rpcRetryDelayMs = Number(process.env.BITCOIN_RPC_RETRY_DELAY_MS || 400);

        if (this.useRealBitcoinNode) {
            console.log(`[BitcoinNetworkBridge] Real Bitcoin Core mode ENABLED (network=${this.networkName}, rpc=${this.rpcUrl})`);
            if (!this.rpcUser || !this.rpcPassword) {
                console.log('[BitcoinNetworkBridge] No RPC_USER/PASSWORD set - will attempt (may require cookie auth or .cookie file in datadir)');
            }
        }
    }

    generateWallet() {
        const keyPair = ECPair.makeRandom({ network: this.network });
        const { address } = bitcoin.payments.p2wpkh({
            pubkey: Buffer.from(keyPair.publicKey),
            network: this.network
        });

        return {
            address,
            privateKeyWIF: keyPair.toWIF(),
            network: this.networkName
        };
    }

    async sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    /**
     * Ensure the connected Bitcoin Core node (its default wallet) has spendable balance.
     * For regtest this mines 101 blocks to a fresh node-controlled address so sendtoaddress works.
     * This fixes the common case where faucets mine to *user* addresses (not spendable by default wallet)
     * so subsequent /send-real would fail with "Insufficient funds".
     */
    async ensureNodeFundsForDemo(minAmount = 5) {
        if (!this.useRealBitcoinNode) return;
        try {
            let bal = 0;
            try {
                bal = await this.callBitcoinRpc('getbalance', []);
            } catch (_) {
                bal = 0;
            }
            if (bal >= minAmount) return;

            // Get (or create) a destination the *current loaded wallet* controls
            let addr;
            try {
                addr = await this.callBitcoinRpc('getnewaddress', []);
            } catch (_) {
                addr = await this.callBitcoinRpc('getrawchangeaddress', []);
            }
            if (!addr) return;

            // 101 to cover maturity (regtest still enforces ~100 blocks for coinbase)
            const blocks = await this.callBitcoinRpc('generatetoaddress', [101, addr]);
            console.log(`[BitcoinNetworkBridge] Mined ${blocks ? blocks.length : 101} regtest blocks to node wallet to fund demo sends (prevBalance=${bal})`);
        } catch (e) {
            // Non-fatal; send will fail later with clear RPC error if still no funds
            console.log('[BitcoinNetworkBridge] ensureNodeFundsForDemo note:', e.message);
        }
    }

    async callBitcoinRpc(method, params = [], retriesLeft = this.rpcRetryCount) {
        if (!this.useRealBitcoinNode) {
            throw new Error('Bitcoin RPC mode is disabled. Set BITCOIN_USE_REAL_NODE=true and RPC credentials.');
        }

        try {
            const response = await axios.post(
                this.rpcUrl,
                {
                    jsonrpc: '1.0',
                    id: 'quantum-bitcoin-bridge',
                    method,
                    params
                },
                {
                    auth: {
                        username: this.rpcUser,
                        password: this.rpcPassword
                    },
                    timeout: 15000
                }
            );

            if (response.data.error) {
                throw new Error(`Bitcoin RPC error (${method}): ${response.data.error.message}`);
            }

            return response.data.result;
        } catch (error) {
            if (retriesLeft > 0) {
                await this.sleep(this.rpcRetryDelayMs);
                return this.callBitcoinRpc(method, params, retriesLeft - 1);
            }

            throw new Error(`Bitcoin RPC request failed after retries (${method}): ${error.message}`);
        }
    }

    async requestTestnetFunds(address) {
        if (!address) {
            throw new Error('Missing Bitcoin address for faucet request');
        }

        if (this.disableSimulation && !this.useRealBitcoinNode) {
            throw new Error('Simulation mode is disabled. Configure real Bitcoin RPC credentials to use faucet/send endpoints.');
        }

        if (!this.useRealBitcoinNode) {
            return {
                success: true,
                simulated: true,
                address,
                amount: 1,
                message: 'Simulated regtest/testnet faucet funding'
            };
        }

        if (this.networkName === 'regtest') {
            const blockHashes = await this.callBitcoinRpc('generatetoaddress', [1, address]);
            return {
                success: true,
                funded: true,
                network: 'regtest',
                blockHashes,
                // Provide tx-like id for UI compatibility (the coinbase is inside the generated block)
                txId: (blockHashes && blockHashes[0]) || ('regtest-mine-' + Date.now()),
                amount: 50, // current regtest subsidy (changes over time but demo value)
                message: 'Mined 1 regtest block paying subsidy to address (use getrawtransaction on the coinbase if needed)'
            };
        }

        const txId = await this.callBitcoinRpc('sendtoaddress', [address, 1]);
        return { success: true, funded: true, network: this.networkName, txId, amount: 1 };
    }

    async sendBTC(address, amount, options = {}) {
        if (!address || !amount) {
            throw new Error('Bitcoin send requires an address and amount');
        }

        const { requireReal = false } = options;

        if (this.disableSimulation && !this.useRealBitcoinNode) {
            throw new Error('Simulation mode is disabled. Configure real Bitcoin RPC credentials for BTC sends.');
        }

        if (requireReal && !this.useRealBitcoinNode) {
            throw new Error('Real Bitcoin send is disabled. Set BITCOIN_USE_REAL_NODE=true and valid RPC credentials.');
        }

        if (!this.useRealBitcoinNode) {
            return {
                simulated: true,
                txId: `simulated-tx-${Date.now()}`,
                address,
                amount
            };
        }

        // Ensure node wallet has mature coins to spend from (fixes "insufficient funds" after only user-address faucets)
        await this.ensureNodeFundsForDemo(Math.max(1, parseFloat(amount) || 1));

        const txId = await this.callBitcoinRpc('sendtoaddress', [address, amount]);
        return txId;
    }

    getConfigDiagnostics() {
        return {
            network: this.networkName,
            mode: this.useRealBitcoinNode ? 'real-node-rpc' : this.disableSimulation ? 'disabled' : 'simulation',
            rpcUrl: this.rpcUrl,
            rpcConfigured: Boolean(this.rpcUser && this.rpcPassword),
            simulationDisabled: this.disableSimulation,
            retries: {
                count: this.rpcRetryCount,
                delayMs: this.rpcRetryDelayMs
            }
        };
    }

    async getDiagnostics() {
        const diagnostics = this.getConfigDiagnostics();

        if (!this.useRealBitcoinNode) {
            return {
                ...diagnostics,
                rpcConnected: false,
                warning: this.disableSimulation
                    ? 'Simulation mode is disabled and real-node RPC credentials are missing.'
                    : 'BITCOIN_USE_REAL_NODE is disabled or RPC credentials are missing.'
            };
        }

        try {
            const blockchainInfo = await this.callBitcoinRpc('getblockchaininfo', []);
            return {
                ...diagnostics,
                rpcConnected: true,
                blockchain: {
                    chain: blockchainInfo.chain,
                    blocks: blockchainInfo.blocks,
                    headers: blockchainInfo.headers,
                    verificationprogress: blockchainInfo.verificationprogress
                }
            };
        } catch (error) {
            return {
                ...diagnostics,
                rpcConnected: false,
                error: error.message
            };
        }
    }
}

module.exports = { BitcoinNetworkBridge };
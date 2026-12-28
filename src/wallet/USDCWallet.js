/**
 * USDC Wallet Implementation
 * USD Coin (USDC) wallet for Quantum Blockchain Genesis
 */

const crypto = require('crypto');

class USDCWallet {
    constructor(privateKey = null, network = 'mainnet') {
        this.network = network;
        this.usdcAddress = this.getUSDCContractAddress(network);
        this.rpcUrl = this.getRpcUrl(network);

        if (privateKey) {
            this.privateKey = privateKey;
            this.address = this.deriveAddress(privateKey);
        } else {
            this.privateKey = this.generatePrivateKey();
            this.address = this.deriveAddress(this.privateKey);
        }

        this.balance = 0;
        this.transactions = [];
        this.allowances = {};
    }

    static generateNew(network = 'mainnet') {
        const wallet = new USDCWallet(null, network);
        return {
            privateKey: wallet.privateKey,
            address: wallet.address,
            network
        };
    }

    static fromPrivateKey(privateKey, network = 'mainnet') {
        if (!privateKey) {
            return new USDCWallet(null, network);
        }
        return new USDCWallet(privateKey, network);
    }

    getUSDCContractAddress(network) {
        const contracts = {
            mainnet: '0xA0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
            sepolia: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
            polygon: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359',
            arbitrum: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
        };

        return contracts[network] || contracts.mainnet;
    }

    getRpcUrl(network) {
        const rpcUrls = {
            mainnet: process.env.ETHEREUM_RPC_URL || 'https://eth.llamarpc.com',
            sepolia: process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com',
            polygon: process.env.POLYGON_RPC_URL || 'https://polygon-rpc.com',
            arbitrum: process.env.ARBITRUM_RPC_URL || 'https://arb1.arbitrum.io/rpc'
        };

        return rpcUrls[network] || rpcUrls.mainnet;
    }

    generatePrivateKey() {
        return '0x' + crypto.randomBytes(32).toString('hex');
    }

    deriveAddress(privateKey) {
        const source = (privateKey || '').replace(/^0x/, '');
        const hash = crypto.createHash('sha256').update(Buffer.from(source, 'hex')).digest('hex');
        return '0x' + hash.slice(0, 40);
    }

    setBalance(amount) {
        this.balance = parseFloat(amount) || 0;
        return this.balance;
    }

    getBalance() {
        return {
            address: this.address,
            balance: this.balance,
            balanceInWei: (this.balance * 1e6).toString(),
            network: this.network,
            currency: 'USDC'
        };
    }

    getWalletInfo() {
        return {
            address: this.address,
            network: this.network,
            usdcContract: this.usdcAddress,
            balance: this.balance,
            transactionCount: this.transactions.length
        };
    }

    approve(spender, amount) {
        this.allowances[spender] = parseFloat(amount) || 0;

        return {
            success: true,
            transactionHash: '0x' + crypto.randomBytes(32).toString('hex'),
            spender,
            amount,
            allowance: this.allowances[spender],
            timestamp: Date.now()
        };
    }

    transfer(toAddress, amount) {
        if (!toAddress || typeof toAddress !== 'string') {
            throw new Error('Invalid recipient address');
        }

        if (!amount || amount <= 0) {
            throw new Error('Invalid transfer amount');
        }

        if (this.balance < amount) {
            throw new Error('Insufficient USDC balance');
        }

        const fee = amount * 0.001;
        const netAmount = amount - fee;
        this.balance -= amount;

        const tx = {
            hash: '0x' + crypto.randomBytes(32).toString('hex'),
            from: this.address,
            to: toAddress,
            amount: netAmount,
            fee,
            totalAmount: amount,
            timestamp: Date.now(),
            network: this.network,
            status: 'pending',
            type: 'transfer'
        };

        this.transactions.push(tx);
        return tx;
    }
}

module.exports = USDCWallet;

/**
 * Razor to Gift Card Converter
 * Handles conversions between Razor tokens and digital gift cards
 * Supports multiple merchants and exchange rates
 */

const { QuantumWallet } = require('../wallet/QuantumWallet');
const { QuantumBlockchain } = require('../blockchain/QuantumBlockchain');

class RazorGiftCardConverter {
    constructor() {
        this.blockchain = new QuantumBlockchain();
        this.exchangeRates = {
            'amazon': 1.0,      // 1 RAZOR = $1 Amazon Gift Card
            'spotify': 0.95,    // 1 RAZOR = $0.95 Spotify
            'netflix': 0.98,    // 1 RAZOR = $0.98 Netflix
            'steam': 1.02,      // 1 RAZOR = $1.02 Steam
            'apple': 0.99,      // 1 RAZOR = $0.99 Apple
            'google': 1.0,      // 1 RAZOR = $1 Google Play
            'playstation': 1.03, // 1 RAZOR = $1.03 PlayStation
            'xbox': 1.01        // 1 RAZOR = $1.01 Xbox
        };
        
        this.merchants = Object.keys(this.exchangeRates);
        this.conversionFee = 0.02; // 2% fee on conversions
        this.minConversionAmount = 5; // Minimum 5 RAZOR
        this.maxConversionAmount = 10000; // Maximum 10,000 RAZOR
        this.conversions = []; // Transaction history
    }

    /**
     * Convert Razor tokens to Gift Card
     * @param {string} fromAddress - Wallet address sending Razor
     * @param {number} razorAmount - Amount of Razor tokens to convert
     * @param {string} merchantName - Target merchant (amazon, spotify, etc.)
     * @returns {object} Conversion result with gift card details
     */
    convertRazorToGiftCard(fromAddress, razorAmount, merchantName) {
        try {
            // Validate inputs
            if (!merchantName || !this.merchants.includes(merchantName.toLowerCase())) {
                throw new Error(
                    `❌ Invalid merchant. Available: ${this.merchants.join(', ')}`
                );
            }

            merchantName = merchantName.toLowerCase();

            if (razorAmount < this.minConversionAmount) {
                throw new Error(
                    `❌ Minimum conversion amount is ${this.minConversionAmount} RAZOR`
                );
            }

            if (razorAmount > this.maxConversionAmount) {
                throw new Error(
                    `❌ Maximum conversion amount is ${this.maxConversionAmount} RAZOR`
                );
            }

            // Calculate conversion
            const exchangeRate = this.exchangeRates[merchantName];
            const grossGiftCardValue = razorAmount * exchangeRate;
            const feeAmount = grossGiftCardValue * this.conversionFee;
            const netGiftCardValue = grossGiftCardValue - feeAmount;

            // Generate gift card code
            const giftCardCode = this.generateGiftCardCode(merchantName);
            const txHash = this.generateTransactionHash();
            const timestamp = new Date().toISOString();

            // Record conversion
            const conversion = {
                id: `GC-${Date.now()}`,
                type: 'razor_to_giftcard',
                fromAddress,
                razorAmount,
                merchant: merchantName,
                exchangeRate,
                grossValue: grossGiftCardValue,
                fee: feeAmount,
                netValue: netGiftCardValue,
                giftCardCode,
                giftCardPin: this.generateGiftCardPin(),
                timestamp,
                txHash,
                status: 'completed'
            };

            this.conversions.push(conversion);

            console.log(`✅ Razor to Gift Card Conversion Successful`);
            console.log(`   Merchant: ${merchantName.toUpperCase()}`);
            console.log(`   Razor Amount: ${razorAmount} RAZOR`);
            console.log(`   Gift Card Value: $${netGiftCardValue.toFixed(2)}`);
            console.log(`   Fee: $${feeAmount.toFixed(2)} (2%)`);
            console.log(`   Gift Card Code: ${giftCardCode}`);

            return conversion;
        } catch (error) {
            console.error('❌ Conversion Error:', error.message);
            throw error;
        }
    }

    /**
     * Convert Gift Card back to Razor tokens
     * @param {string} walletAddress - Wallet to receive Razor
     * @param {string} giftCardCode - Gift card code to redeem
     * @param {number} giftCardValue - Value to convert
     * @returns {object} Redemption result with Razor tokens
     */
    convertGiftCardToRazor(walletAddress, giftCardCode, giftCardValue) {
        try {
            if (!giftCardCode || giftCardCode.length < 10) {
                throw new Error('❌ Invalid gift card code');
            }

            if (giftCardValue <= 0) {
                throw new Error('❌ Gift card value must be positive');
            }

            // Extract merchant from code
            const merchantMatch = giftCardCode.match(/^GC-([A-Z]+)/);
            if (!merchantMatch) {
                throw new Error('❌ Invalid gift card format');
            }

            const merchant = merchantMatch[1].toLowerCase();
            if (!this.merchants.includes(merchant)) {
                throw new Error(`❌ Unknown merchant: ${merchant}`);
            }

            // Calculate reverse conversion
            const exchangeRate = this.exchangeRates[merchant];
            const razorAmount = giftCardValue / exchangeRate;
            const feeAmount = razorAmount * this.conversionFee;
            const netRazorAmount = razorAmount - feeAmount;

            const txHash = this.generateTransactionHash();
            const timestamp = new Date().toISOString();

            // Record redemption
            const redemption = {
                id: `REDEEM-${Date.now()}`,
                type: 'giftcard_to_razor',
                walletAddress,
                giftCardCode,
                giftCardValue,
                merchant,
                exchangeRate,
                grossRazor: razorAmount,
                fee: feeAmount,
                netRazor: netRazorAmount,
                timestamp,
                txHash,
                status: 'completed'
            };

            this.conversions.push(redemption);

            console.log(`✅ Gift Card to Razor Redemption Successful`);
            console.log(`   Merchant: ${merchant.toUpperCase()}`);
            console.log(`   Gift Card Value: $${giftCardValue.toFixed(2)}`);
            console.log(`   Razor Received: ${netRazorAmount.toFixed(8)} RAZOR`);
            console.log(`   Fee: ${feeAmount.toFixed(8)} RAZOR (2%)`);
            console.log(`   Recipient: ${walletAddress}`);

            return redemption;
        } catch (error) {
            console.error('❌ Redemption Error:', error.message);
            throw error;
        }
    }

    /**
     * Batch convert multiple Razor amounts to gift cards
     * @param {string} fromAddress - Source wallet address
     * @param {array} conversions - Array of {razorAmount, merchant}
     * @returns {array} Array of conversion results
     */
    batchConvertRazorToGiftCards(fromAddress, conversions) {
        try {
            if (!Array.isArray(conversions) || conversions.length === 0) {
                throw new Error('❌ Conversions array is empty or invalid');
            }

            const results = [];
            let totalRazor = 0;
            let totalValue = 0;

            for (const {razorAmount, merchant} of conversions) {
                const result = this.convertRazorToGiftCard(fromAddress, razorAmount, merchant);
                results.push(result);
                totalRazor += razorAmount;
                totalValue += result.netValue;
            }

            console.log(`\n📊 Batch Conversion Summary`);
            console.log(`   Total Conversions: ${results.length}`);
            console.log(`   Total Razor Spent: ${totalRazor} RAZOR`);
            console.log(`   Total Gift Card Value: $${totalValue.toFixed(2)}`);

            return results;
        } catch (error) {
            console.error('❌ Batch Conversion Error:', error.message);
            throw error;
        }
    }

    /**
     * Get conversion history
     * @param {string} address - Optional wallet address filter
     * @returns {array} Array of conversions
     */
    getConversionHistory(address = null) {
        if (!address) {
            return this.conversions;
        }

        return this.conversions.filter(
            c => c.fromAddress === address || c.walletAddress === address
        );
    }

    /**
     * Get current exchange rates
     * @param {string} merchant - Optional merchant filter
     * @returns {object} Exchange rates
     */
    getExchangeRates(merchant = null) {
        if (!merchant) {
            return this.exchangeRates;
        }

        if (!this.merchants.includes(merchant.toLowerCase())) {
            throw new Error(`❌ Unknown merchant: ${merchant}`);
        }

        return {
            [merchant.toLowerCase()]: this.exchangeRates[merchant.toLowerCase()]
        };
    }

    /**
     * Update exchange rate for a merchant
     * @param {string} merchant - Merchant name
     * @param {number} rate - New exchange rate
     */
    updateExchangeRate(merchant, rate) {
        if (!this.merchants.includes(merchant.toLowerCase())) {
            throw new Error(`❌ Unknown merchant: ${merchant}`);
        }

        if (rate <= 0 || rate > 2) {
            throw new Error('❌ Exchange rate must be between 0 and 2');
        }

        this.exchangeRates[merchant.toLowerCase()] = rate;
        console.log(`✅ Exchange rate updated: ${merchant} = ${rate}`);
    }

    /**
     * Calculate conversion amount with fees
     * @param {number} razorAmount - Razor amount
     * @param {string} merchant - Merchant name
     * @returns {object} Detailed calculation
     */
    calculateConversion(razorAmount, merchant) {
        try {
            merchant = merchant.toLowerCase();
            if (!this.merchants.includes(merchant)) {
                throw new Error(`❌ Unknown merchant: ${merchant}`);
            }

            const exchangeRate = this.exchangeRates[merchant];
            const grossValue = razorAmount * exchangeRate;
            const fee = grossValue * this.conversionFee;
            const netValue = grossValue - fee;

            return {
                razorAmount,
                merchant,
                exchangeRate,
                grossGiftCardValue: grossValue,
                fee,
                netGiftCardValue: netValue,
                feePercentage: (this.conversionFee * 100)
            };
        } catch (error) {
            console.error('❌ Calculation Error:', error.message);
            throw error;
        }
    }

    /**
     * Display available merchants and rates
     */
    displayMerchants() {
        console.log('\n💳 Available Merchants & Exchange Rates');
        console.log('─'.repeat(50));
        
        this.merchants.forEach(merchant => {
            const rate = this.exchangeRates[merchant];
            console.log(`   ${merchant.toUpperCase().padEnd(15)} | 1 RAZOR = $${rate.toFixed(4)}`);
        });
        
        console.log('─'.repeat(50));
        console.log(`\n⚙️  Conversion Fee: ${(this.conversionFee * 100).toFixed(1)}%`);
        console.log(`📊 Min Amount: ${this.minConversionAmount} RAZOR`);
        console.log(`📈 Max Amount: ${this.maxConversionAmount} RAZOR\n`);
    }

    /**
     * Generate unique gift card code
     * @private
     */
    generateGiftCardCode(merchant) {
        const merchantCode = merchant.substring(0, 3).toUpperCase();
        const timestamp = Date.now().toString(36).toUpperCase();
        const random = Math.random().toString(36).substring(2, 8).toUpperCase();
        return `GC-${merchantCode}-${timestamp}-${random}`;
    }

    /**
     * Generate gift card PIN
     * @private
     */
    generateGiftCardPin() {
        return Math.floor(Math.random() * 1000000).toString().padStart(6, '0');
    }

    /**
     * Generate transaction hash
     * @private
     */
    generateTransactionHash() {
        return '0x' + Math.random().toString(16).substring(2, 66);
    }

    /**
     * Get converter statistics
     */
    getStats() {
        const stats = {
            totalConversions: this.conversions.length,
            totalRazorConverted: 0,
            totalGiftCardValue: 0,
            totalFeesCollected: 0,
            byMerchant: {}
        };

        this.conversions.forEach(c => {
            if (c.type === 'razor_to_giftcard') {
                stats.totalRazorConverted += c.razorAmount;
                stats.totalGiftCardValue += c.netValue;
                stats.totalFeesCollected += c.fee;

                if (!stats.byMerchant[c.merchant]) {
                    stats.byMerchant[c.merchant] = {
                        conversions: 0,
                        volume: 0,
                        value: 0
                    };
                }
                stats.byMerchant[c.merchant].conversions += 1;
                stats.byMerchant[c.merchant].volume += c.razorAmount;
                stats.byMerchant[c.merchant].value += c.netValue;
            }
        });

        return stats;
    }
}

module.exports = RazorGiftCardConverter;

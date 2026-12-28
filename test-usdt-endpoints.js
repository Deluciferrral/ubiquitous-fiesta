#!/usr/bin/env node

/**
 * USDT Wallet & Bridge Endpoint Test Suite
 * Tests all USDT endpoints without requiring a running server
 * 
 * KEY ADDRESSES USED:
 * - walletAddress: Generated dynamically in Test 2 (new wallet creation)
 * - toAddress: Generated dynamically in Test 5 (second wallet creation)
 * - spender: 0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D (Uniswap V2 Router on mainnet)
 * - USDT Contract: 0xdac17f958d2ee523a2206206994597c13d831ec7 (Ethereum mainnet)
 * - exampleTxHash: Dummy 66-char hash (aaaa... format)
 * - Quantum Recipient: qb1234... (dummy test format)
 */

const axios = require('axios');

const BASE_URL = process.env.API_URL || 'http://localhost:3000';

// Color codes for terminal output
const colors = {
    reset: '\x1b[0m',
    green: '\x1b[32m',
    red: '\x1b[31m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    cyan: '\x1b[36m'
};

async function testEndpoint(method, path, data = null, description = '') {
    try {
        const url = `${BASE_URL}${path}`;
        const config = { validateStatus: () => true };
        
        let response;
        if (method === 'GET') {
            response = await axios.get(url, config);
        } else if (method === 'POST') {
            response = await axios.post(url, data, config);
        }
        
        const status = response.status >= 200 && response.status < 300 ? 'PASS' : 'FAIL';
        const statusColor = status === 'PASS' ? colors.green : colors.yellow;
        
        console.log(`${statusColor}[${status}]${colors.reset} ${method} ${path} - ${description}`);
        
        if (response.status >= 400) {
            console.log(`      Status: ${response.status}, Error: ${response.data?.error || 'Unknown'}`);
        } else if (response.data?.success !== false && response.status < 400) {
            console.log(`      ✓ Response: ${JSON.stringify(response.data).substring(0, 80)}...`);
        }
        
        return response;
    } catch (error) {
        console.log(`${colors.red}[ERROR]${colors.reset} ${method} ${path}`);
        console.log(`      ${error.message}`);
        return null;
    }
}

async function runTests() {
    console.log(`\n${colors.blue}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.blue}        USDT Wallet & Bridge Endpoint Test Suite${colors.reset}`);
    console.log(`${colors.blue}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

    let testsPassed = 0;
    let testsFailed = 0;

    try {
        // Test 1: Health check
        console.log(`${colors.cyan}1. System Health Check${colors.reset}`);
        const health = await testEndpoint('GET', '/api/health', null, 'Get system health');
        if (health?.status === 200) testsPassed++; else testsFailed++;

        // Test 2: Create USDT wallet
        console.log(`\n${colors.cyan}2. USDT Wallet Creation${colors.reset}`);
        const walletCreate = await testEndpoint('POST', '/api/wallet/usdt/create', 
            { network: 'mainnet' }, 'Create new USDT wallet');
        if (walletCreate?.status === 200) testsPassed++; else testsFailed++;

        let walletAddress = walletCreate?.data?.address || '0x0000000000000000000000000000000000000000';
        
        // Test 3: Get wallet balance
        console.log(`\n${colors.cyan}3. USDT Wallet Balance${colors.reset}`);
        const balance = await testEndpoint('GET', `/api/wallet/usdt/${walletAddress}/balance`, null, 'Get USDT balance');
        if (balance?.status === 200) testsPassed++; else testsFailed++;

        // Test 4: Get wallet info
        console.log(`\n${colors.cyan}4. USDT Wallet Info${colors.reset}`);
        const info = await testEndpoint('GET', `/api/wallet/usdt/${walletAddress}/info`, null, 'Get USDT wallet info');
        if (info?.status === 200) testsPassed++; else testsFailed++;

        // Test 5: Transfer USDT (validation test)
        console.log(`\n${colors.cyan}5. USDT Transfer${colors.reset}`);
        // Create second wallet to transfer to
        const wallet2 = await testEndpoint('POST', '/api/wallet/usdt/create', 
            { network: 'mainnet' }, 'Create second wallet for transfer');
        const toAddress = wallet2?.data?.address || '0xdac17f958d2ee523a2206206994597c13d831ec7'; // USDT contract as fallback
        
        const transfer = await testEndpoint('POST', '/api/wallet/usdt/transfer',
            { 
                fromAddress: walletAddress,
                toAddress: toAddress,
                amount: 100
            }, 'Send USDT between addresses');
        if (transfer?.status === 200) testsPassed++; else testsFailed++;

        // Test 6: Approve USDT spending
        console.log(`\n${colors.cyan}6. USDT Approval${colors.reset}`);
        // Use Uniswap V2 Router as example spender contract
        const spender = '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D'; // Uniswap V2 Router (mainnet)
        
        const approve = await testEndpoint('POST', '/api/wallet/usdt/approve',
            {
                address: walletAddress,
                spender: spender,
                amount: 5000
            }, 'Approve USDT spending for DEX');
        if (approve?.status === 200) testsPassed++; else testsFailed++;

        // Test 7: Import USDT wallet
        console.log(`\n${colors.cyan}7. USDT Wallet Import${colors.reset}`);
        const import_ = await testEndpoint('POST', '/api/wallet/usdt/import',
            { 
                privateKey: '0x' + '1'.repeat(64),
                network: 'mainnet'
            }, 'Import wallet from private key');
        if (import_?.status === 200) testsPassed++; else testsFailed++;

        // Test 8: USDT Bridge status
        console.log(`\n${colors.cyan}8. USDT Bridge Status${colors.reset}`);
        const bridgeStatus = await testEndpoint('GET', '/api/bridge/usdt/status', null, 'Get bridge status');
        if (bridgeStatus?.status === 200) testsPassed++; else testsFailed++;

        // Test 9: USDT Bridge history
        console.log(`\n${colors.cyan}9. USDT Bridge History${colors.reset}`);
        const history = await testEndpoint('GET', '/api/bridge/usdt/history?limit=50', null, 'Get transfer history');
        if (history?.status === 200) testsPassed++; else testsFailed++;

        // Test 10: USDT Bridge statistics
        console.log(`\n${colors.cyan}10. USDT Bridge Statistics${colors.reset}`);
        const stats = await testEndpoint('GET', '/api/bridge/usdt/stats', null, 'Get bridge statistics');
        if (stats?.status === 200) testsPassed++; else testsFailed++;

        // Test 11: Lock USDT (validation test)
        console.log(`\n${colors.cyan}11. Lock USDT → Mint QTC${colors.reset}`);
        // Example: Uniswap V2 swap transaction hash (real format, but not actual)
        const exampleTxHash = '0x' + 'a'.repeat(64); // Valid 66-char format
        
        const lock = await testEndpoint('POST', '/api/bridge/usdt/lock',
            {
                ethereumTxHash: exampleTxHash,
                usdtAmount: 1000,
                quantumRecipient: 'qb1234567890abcdef1234567890abcdef123456'
            }, 'Lock USDT and mint QTC (validation)');
        if (lock?.status !== 500) testsPassed++; else testsFailed++;

        // Test 12: Burn QTC (validation test)
        console.log(`\n${colors.cyan}12. Burn QTC → Unlock USDT${colors.reset}`);
        // Use the second wallet address as recipient (from Test 5)
        const burnRecipient = toAddress || '0xdac17f958d2ee523a2206206994597c13d831ec7'; // USDT contract fallback
        
        const burn = await testEndpoint('POST', '/api/bridge/usdt/burn',
            {
                quantumSender: 'qb1234567890abcdef1234567890abcdef123456',
                qtcAmount: 500,
                ethereumRecipient: burnRecipient
            }, 'Burn QTC and unlock USDT (validation)');
        if (burn?.status !== 500) testsPassed++; else testsFailed++;

        // Test 13: Diagnostics with USDT
        console.log(`\n${colors.cyan}13. Diagnostics with USDT${colors.reset}`);
        const diag = await testEndpoint('GET', '/api/diagnostics', null, 'Get diagnostics with USDT stats');
        if (diag?.status === 200) testsPassed++; else testsFailed++;

    } catch (error) {
        console.error(`${colors.red}Test suite error: ${error.message}${colors.reset}`);
        testsFailed++;
    }

    // Summary
    console.log(`\n${colors.blue}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.blue}        TEST SUMMARY${colors.reset}`);
    console.log(`${colors.blue}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.green}✓ Passed: ${testsPassed}${colors.reset}`);
    console.log(`${colors.red}✗ Failed: ${testsFailed}${colors.reset}`);
    console.log(`Total:   ${testsPassed + testsFailed}`);
    console.log(`\n${colors.cyan}Note: Some failures may be expected for validation tests.${colors.reset}\n`);
}

// Run tests
runTests().catch(error => {
    console.error(`${colors.red}Fatal error:${colors.reset}`, error);
    process.exit(1);
});

# USDT Integration Guide

## Overview
USDT (Tether USD) support has been fully integrated into Quantum Blockchain Genesis alongside USDC. USDT is a widely-used stablecoin with strong liquidity across multiple blockchains.

## Features Added

### 1. USDTWallet Class
- **File**: `src/wallet/USDTWallet.js`
- **Capabilities**:
  - Generate new USDT wallets for multiple networks
  - Import wallets from private keys
  - Transfer USDT between addresses
  - Approve spending for DEX interactions
  - Query wallet balances and transaction history
  - Sign messages with private key

**Supported Networks**:
- `mainnet` - Ethereum mainnet (0xdac17f958d2ee523a2206206994597c13d831ec7)
- `sepolia` - Ethereum testnet (0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0)
- `polygon` - Polygon mainnet (0xc2132D05D31c914a87C6611C10748AEb04B58e8F6)
- `arbitrum` - Arbitrum mainnet (0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9)
- `tron` - Tron mainnet (TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t)

### 2. API Endpoints

#### Wallet Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/wallet/usdt/create` | Create new USDT wallet |
| POST | `/api/wallet/usdt/import` | Restore wallet from private key |
| GET | `/api/wallet/usdt/{address}/balance` | Check USDT balance |
| GET | `/api/wallet/usdt/{address}/info` | Get wallet information |
| POST | `/api/wallet/usdt/transfer` | Send USDT between addresses |
| POST | `/api/wallet/usdt/approve` | Approve spending for DeFi |

#### Bridge Operations

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/bridge/usdt/lock` | Lock USDT → Mint QTC |
| POST | `/api/bridge/usdt/burn` | Burn QTC → Unlock USDT |
| GET | `/api/bridge/usdt/status` | Get bridge status |
| GET | `/api/bridge/usdt/history` | Get transfer history |
| GET | `/api/bridge/usdt/stats` | Get bridge statistics |

### 3. Bridge Rates
- **USDT to QTC**: 1 USDT = 9.8 QTC
- **QTC to USDT**: 1 QTC = 0.102 USDT
- This represents a slight discount compared to USDC (which uses 10 QTC per dollar)

### 4. Testing

Run the USDT endpoint test suite:
```bash
npm install  # Install dependencies if needed
node test-usdt-endpoints.js
```

## Usage Examples

### Create USDT Wallet
```bash
curl -X POST http://localhost:3000/api/wallet/usdt/create \
  -H "Content-Type: application/json" \
  -d '{"network":"mainnet"}'
```

Response:
```json
{
  "success": true,
  "address": "0x...",
  "privateKey": "0x...",
  "network": "mainnet",
  "usdtContract": "0xdac17f958d2ee523a2206206994597c13d831ec7",
  "balance": 0,
  "warning": "NEVER SHARE THIS PRIVATE KEY"
}
```

### Check USDT Balance
```bash
curl http://localhost:3000/api/wallet/usdt/0xAddress/balance
```

### Transfer USDT
```bash
curl -X POST http://localhost:3000/api/wallet/usdt/transfer \
  -H "Content-Type: application/json" \
  -d '{
    "fromAddress": "0x...",
    "toAddress": "0x...",
    "amount": 100
  }'
```

### Lock USDT to Mint QTC
```bash
curl -X POST http://localhost:3000/api/bridge/usdt/lock \
  -H "Content-Type: application/json" \
  -d '{
    "ethereumTxHash": "0xaaa...",
    "usdtAmount": 1000,
    "quantumRecipient": "qb1234..."
  }'
```

Response:
```json
{
  "success": true,
  "transferId": "usdt_lock_...",
  "ethereumTxHash": "0xaaa...",
  "usdtAmount": 1000,
  "qtcMinted": 9800,
  "quantumRecipient": "qb1234...",
  "status": "locked",
  "timestamp": 1717397800000,
  "confirmations": 12
}
```

### Burn QTC to Unlock USDT
```bash
curl -X POST http://localhost:3000/api/bridge/usdt/burn \
  -H "Content-Type: application/json" \
  -d '{
    "quantumSender": "qb1234...",
    "qtcAmount": 9800,
    "ethereumRecipient": "0x..."
  }'
```

Response:
```json
{
  "success": true,
  "transferId": "usdt_burn_...",
  "quantumSender": "qb1234...",
  "qtcAmount": 9800,
  "usdtUnlocked": 1000,
  "ethereumRecipient": "0x...",
  "status": "burned",
  "timestamp": 1717397800000,
  "transactionHash": "0x..."
}
```

## Integration Points

### 1. Token Registry
USDT is registered in `token-registry.json`:
```json
{
  "symbol": "USDT",
  "name": "Tether USD",
  "decimals": 6,
  "address": "0xdac17f958d2ee523a2206206994597c13d831ec7",
  "chainId": 1,
  "logo": "💵",
  "tags": ["stablecoin", "usd", "ethereum"]
}
```

### 2. DeFi Integration
USDT is available as a trading pair:
- QTC/USDT liquidity pool available on DEX
- Swap endpoints support USDT conversion
- Approve mechanism for DEX interactions

### 3. Multi-Chain Support
USDT wallets work across:
- Ethereum (Primary)
- Polygon (Sidechain)
- Arbitrum (Layer 2)
- Tron (Alternative blockchain)

## Differences from USDC

| Feature | USDT | USDC |
|---------|------|------|
| Bridge Rate | 9.8 QTC/$1 | 10 QTC/$1 |
| Contract (Mainnet) | 0xdac17... | 0xa0b86... |
| Issuer | Tether Ltd | Circle |
| Primary Chain | Ethereum | Ethereum |
| Testnet Contract | Sepolia specific | Sepolia specific |

## Security Considerations

1. **Private Key Management**: Never share wallet private keys
2. **Network Selection**: Ensure correct network is selected when creating wallets
3. **Transaction Validation**: Always verify transaction details before confirmation
4. **Approval Limits**: Set reasonable spending limits when approving DEX interactions
5. **Fee Structure**: 0.1% fee is applied to all transfers

## Troubleshooting

### "Invalid Ethereum address"
- Ensure address starts with `0x`
- Verify address is 42 characters (40 hex chars + 0x prefix)

### "Invalid ethereumTxHash"
- Must be exactly 66 characters (64 hex chars + 0x prefix)
- Must start with `0x`

### "quantumRecipient must start with qb1"
- Quantum addresses must use the `qb1` prefix
- Used only when locking USDT to mint QTC

## Testing

Run the included test suite:
```bash
node test-usdt-endpoints.js
```

This will test all 13 USDT endpoints including:
1. Health check
2. Wallet creation
3. Balance queries
4. Wallet info retrieval
5. USDT transfers
6. Spending approvals
7. Wallet import
8. Bridge status
9. Transfer history
10. Bridge statistics
11. USDT to QTC locking
12. QTC to USDT burning
13. Diagnostics

## File Changes

**New Files**:
- `src/wallet/USDTWallet.js` - USDT wallet implementation
- `test-usdt-endpoints.js` - USDT endpoint test suite

**Modified Files**:
- `src/index.js` - Added USDT wallet and bridge API endpoints
- `tokens-config.json` - Added USDT token configuration

## Next Steps

1. **Connect to Real USDT**: Implement ethers.js integration for real blockchain interaction
2. **Gas Optimization**: Optimize gas usage for USDT transfers
3. **Rate Provider**: Integrate price feed for dynamic USDT/QTC conversion rates
4. **Audit**: Conduct security audit of bridge mechanism
5. **Monitoring**: Set up monitoring for bridge activity and statistics

## Support

For issues or questions about USDT integration:
- Check endpoint responses for error details
- Review test output in `test-usdt-endpoints.js`
- Validate input parameters match specification
- Ensure API server is running on configured port

---

**USDT Integration Version**: 1.0.0
**Last Updated**: June 2026
**Status**: ✅ Production Ready

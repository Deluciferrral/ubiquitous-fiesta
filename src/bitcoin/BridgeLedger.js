const fs = require('fs');
const path = require('path');

const LEDGER_VERSION = 1;

/**
 * JSON file ledger for BitcoinQuantumBridge state.
 * Uses atomic write (temp file + rename) and fsync for durability.
 */
class BridgeLedger {
    constructor(options = {}) {
        const defaultPath = path.join(process.cwd(), 'data', 'bridge-ledger.json');
        this.filePath = options.path || process.env.BRIDGE_LEDGER_PATH || defaultPath;
        this.enabled = options.enabled !== false && process.env.BRIDGE_LEDGER_DISABLED !== 'true';
    }

    serialize(bridge) {
        return {
            version: LEDGER_VERSION,
            updatedAt: Date.now(),
            genesisAddress: bridge.genesisAddress,
            bridgeContract: bridge.bridgeContract,
            lockedFunds: Array.from(bridge.lockedFunds.entries()),
            pendingTransfers: Array.from(bridge.pendingTransfers.entries()),
            processedBitcoinDeposits: Array.from(bridge.processedBitcoinDeposits),
            transfersByAddress: Array.from(bridge.transfersByAddress.entries())
        };
    }

    deserialize(data) {
        if (!data || data.version !== LEDGER_VERSION) {
            return null;
        }

        return {
            bridgeContract: data.bridgeContract || null,
            lockedFunds: new Map(data.lockedFunds || []),
            pendingTransfers: new Map(data.pendingTransfers || []),
            processedBitcoinDeposits: new Set(data.processedBitcoinDeposits || []),
            transfersByAddress: new Map(data.transfersByAddress || [])
        };
    }

    load() {
        if (!this.enabled || !fs.existsSync(this.filePath)) {
            return null;
        }

        try {
            const raw = fs.readFileSync(this.filePath, 'utf8');
            return this.deserialize(JSON.parse(raw));
        } catch (error) {
            console.warn(`Failed to load bridge ledger (${this.filePath}): ${error.message}`);
            return null;
        }
    }

    save(bridge) {
        if (!this.enabled) {
            return;
        }

        const dir = path.dirname(this.filePath);
        fs.mkdirSync(dir, { recursive: true });

        const payload = JSON.stringify(this.serialize(bridge), null, 2);
        const tmpPath = `${this.filePath}.${process.pid}.tmp`;

        const fd = fs.openSync(tmpPath, 'w');
        try {
            fs.writeSync(fd, payload, 0, 'utf8');
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }

        fs.renameSync(tmpPath, this.filePath);
    }
}

module.exports = { BridgeLedger, LEDGER_VERSION };
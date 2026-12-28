function isProduction() {
    return process.env.NODE_ENV === 'production';
}

function walletSecretsAllowed() {
    return process.env.ALLOW_WALLET_SECRET_EXPORT === 'true' || !isProduction();
}

function serverWalletGenerationAllowed() {
    return !isProduction();
}

function rejectServerWalletGeneration(req, res, next) {
    if (!serverWalletGenerationAllowed()) {
        return res.status(403).json({
            error: 'Server-side wallet generation is disabled in production',
            help: 'Generate wallets client-side and import via POST /api/wallet/import.'
        });
    }

    return next();
}

function getAdminApiKey() {
    return process.env.ADMIN_API_KEY || '';
}

function isRealBitcoinConfigured() {
    return process.env.BITCOIN_USE_REAL_NODE === 'true'
        && process.env.BITCOIN_DISABLE_SIMULATION === 'true';
}

function requireRealBitcoinInProduction(req, res, next) {
    if (isProduction() && !isRealBitcoinConfigured()) {
        return res.status(503).json({
            error: 'Bitcoin bridge requires real-node verification in production',
            help: 'Set BITCOIN_USE_REAL_NODE=true and BITCOIN_DISABLE_SIMULATION=true with valid RPC credentials.'
        });
    }

    return next();
}

function requireAdminKey(req, res, next) {
    const configured = getAdminApiKey();
    if (!configured) {
        return res.status(503).json({
            error: 'Admin API not configured',
            help: 'Set ADMIN_API_KEY in the environment to enable this endpoint.'
        });
    }

    const provided = req.get('x-admin-api-key') || req.body?.adminApiKey;
    if (provided !== configured) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    return next();
}

module.exports = {
    isProduction,
    isRealBitcoinConfigured,
    walletSecretsAllowed,
    serverWalletGenerationAllowed,
    rejectServerWalletGeneration,
    getAdminApiKey,
    requireRealBitcoinInProduction,
    requireAdminKey
};
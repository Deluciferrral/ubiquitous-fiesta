function isRateLimitingEnabled() {
    if (process.env.RATE_LIMIT_DISABLED === 'true') {
        return false;
    }
    if (process.env.NODE_ENV === 'test' && process.env.RATE_LIMIT_ENABLED_IN_TEST !== 'true') {
        return false;
    }
    return true;
}

function getClientIp(req) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
        return forwarded.split(',')[0].trim();
    }
    return req.ip || 'unknown';
}

function parsePositiveInt(value, fallback) {
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Fixed-window in-memory rate limiter keyed by client IP.
 */
function createRateLimiter({
    windowMs = parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 60000),
    max = 10,
    name = 'endpoint'
} = {}) {
    const hits = new Map();

    return (req, res, next) => {
        if (!isRateLimitingEnabled()) {
            return next();
        }

        const now = Date.now();
        const key = `${name}:${getClientIp(req)}`;
        const bucket = hits.get(key);

        if (!bucket || now >= bucket.resetAt) {
            hits.set(key, { count: 1, resetAt: now + windowMs });
            return next();
        }

        bucket.count += 1;
        if (bucket.count > max) {
            const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
            res.set('Retry-After', String(retryAfterSec));
            return res.status(429).json({
                error: 'Too many requests',
                retryAfterSec
            });
        }

        return next();
    };
}

module.exports = {
    createRateLimiter,
    getClientIp,
    isRateLimitingEnabled
};
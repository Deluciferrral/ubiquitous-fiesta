(function initQtcApiConfig(global) {
    const PRODUCTION_ORIGIN = 'https://quantum-blockchain-genesis-production.up.railway.app';
    const SHAMIR_TOOL_URL = 'https://bitcoiner.guide/seed/#/shamir';

    const ENDPOINTS = {
        local: {
            id: 'local',
            label: 'Local API (same host)',
            apiBase: '/api',
            appUrl: ''
        },
        production: {
            id: 'production',
            label: 'Railway Production',
            apiBase: `${PRODUCTION_ORIGIN}/api`,
            appUrl: `${PRODUCTION_ORIGIN}/`
        }
    };

    const STORAGE_KEY = 'qtc-api-endpoint';

    function detectDefaultEndpointId() {
        const host = (global.location?.hostname || '').toLowerCase();

        // file:// or other non-http contexts — point at deployed API
        if (!host) {
            return 'production';
        }

        // Same-origin dev/production hosts use relative /api
        if (
            host === 'localhost'
            || host === '127.0.0.1'
            || host === '[::1]'
            || host.endsWith('.railway.app')
        ) {
            return 'local';
        }

        return 'production';
    }

    function getSelectedEndpointId() {
        try {
            return global.localStorage.getItem(STORAGE_KEY) || detectDefaultEndpointId();
        } catch (_error) {
            return detectDefaultEndpointId();
        }
    }

    function setSelectedEndpointId(endpointId) {
        if (!ENDPOINTS[endpointId]) {
            throw new Error(`Unknown API endpoint: ${endpointId}`);
        }
        try {
            global.localStorage.setItem(STORAGE_KEY, endpointId);
        } catch (_error) {
            // Ignore storage failures (private mode, etc.)
        }
    }

    function getEndpoint(endpointId = getSelectedEndpointId()) {
        return ENDPOINTS[endpointId] || ENDPOINTS.production;
    }

    function getApiBase(endpointId) {
        return getEndpoint(endpointId).apiBase;
    }

    function normalizeApiPath(path) {
        let normalized = path.startsWith('/') ? path : `/${path}`;
        // Accept both `/wallet/import` and `/api/wallet/import` style paths.
        if (normalized === '/api') {
            return '/';
        }
        if (normalized.startsWith('/api/')) {
            normalized = normalized.slice(4);
        }
        return normalized.startsWith('/') ? normalized : `/${normalized}`;
    }

    function resolveApiUrl(path, endpointId) {
        return `${getApiBase(endpointId)}${normalizeApiPath(path)}`;
    }

    async function fetchApi(path, options = {}, endpointId) {
        const url = resolveApiUrl(path, endpointId);
        let response;

        try {
            response = await fetch(url, {
                headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
                ...options
            });
        } catch (error) {
            throw new Error(`Network error reaching ${url}: ${error.message}`);
        }

        let data = null;
        const text = await response.text();
        if (text) {
            try {
                data = JSON.parse(text);
            } catch (_error) {
                data = { raw: text };
            }
        }

        if (!response.ok) {
            const message = data?.error || data?.raw || `Request failed (${response.status}) for ${url}`;
            throw new Error(message);
        }

        return data;
    }

    global.QTCApiConfig = {
        PRODUCTION_ORIGIN,
        SHAMIR_TOOL_URL,
        ENDPOINTS,
        getSelectedEndpointId,
        setSelectedEndpointId,
        getEndpoint,
        getApiBase,
        resolveApiUrl,
        fetchApi
    };
})(window);
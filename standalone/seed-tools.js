const { SHAMIR_TOOL_URL, ENDPOINTS, getSelectedEndpointId, setSelectedEndpointId, getApiBase, fetchApi } = window.QTCApiConfig;

function setResult(message, isError = false) {
    const result = document.getElementById('result');
    if (!result) return;
    result.className = `output ${isError ? 'error' : 'ok'}`;
    result.textContent = message;
}

function renderEndpointInfo() {
    const select = document.getElementById('apiEndpoint');
    const info = document.getElementById('apiEndpointInfo');
    if (!select || !info) return;

    const endpoint = ENDPOINTS[select.value] || ENDPOINTS.production;
    info.textContent = `API base: ${endpoint.apiBase}`;
}

async function pingApi() {
    const endpointId = document.getElementById('apiEndpoint')?.value || getSelectedEndpointId();
    setSelectedEndpointId(endpointId);
    renderEndpointInfo();

    try {
        const health = await fetchApi('/health', { method: 'GET' }, endpointId);
        const chainNote = health.chainValid === false
            ? '\nNote: chain reports degraded (still online).'
            : '';
        setResult(
            `API online\n` +
            `Endpoint: ${getApiBase(endpointId)}\n` +
            `Status: ${health.status || 'ok'}\n` +
            `Blocks: ${health.blockchain?.blocks ?? 'n/a'}` +
            chainNote
        );
    } catch (error) {
        setResult(`API check failed: ${error.message}`, true);
    }
}

async function importRecoveredSeed() {
    const endpointId = document.getElementById('apiEndpoint')?.value || getSelectedEndpointId();
    const seedPhrase = (document.getElementById('recoveredSeed')?.value || '').trim();

    if (!seedPhrase) {
        setResult('Paste the recovered BIP39 seed phrase first.', true);
        return;
    }

    setSelectedEndpointId(endpointId);

    try {
        const data = await fetchApi('/wallet/import', {
            method: 'POST',
            body: JSON.stringify({ seedPhrase })
        }, endpointId);

        setResult(
            `Wallet imported to ${getApiBase(endpointId)}\n` +
            `Address: ${data.wallet.address}\n` +
            `Public key: ${data.wallet.publicKey}\n` +
            `Balance: ${data.wallet.balance} QTC\n` +
            `Already loaded: ${data.alreadyExists ? 'yes' : 'no'}`
        );
        document.getElementById('recoveredSeed').value = '';
    } catch (error) {
        setResult(`Import failed: ${error.message}`, true);
    }
}

function initSeedToolsPage() {
    const select = document.getElementById('apiEndpoint');
    if (select) {
        select.value = getSelectedEndpointId();
        select.addEventListener('change', () => {
            setSelectedEndpointId(select.value);
            renderEndpointInfo();
        });
        renderEndpointInfo();
    }

    document.getElementById('openShamirBtn')?.addEventListener('click', () => {
        window.open(SHAMIR_TOOL_URL, '_blank', 'noopener,noreferrer');
    });
    document.getElementById('pingApiBtn')?.addEventListener('click', pingApi);
    document.getElementById('importSeedBtn')?.addEventListener('click', importRecoveredSeed);

    pingApi().catch(() => {
        // Errors are shown in the result panel.
    });
}

document.addEventListener('DOMContentLoaded', initSeedToolsPage);
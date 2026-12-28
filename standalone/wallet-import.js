const state = {
  importedAddress: null
};

function getApiEndpointId() {
  return document.getElementById('apiEndpoint')?.value || window.QTCApiConfig.getSelectedEndpointId();
}

function showResult(message, isError = false) {
  const result = document.getElementById('result');
  if (!result) return;
  result.className = `output ${isError ? 'error' : 'ok'}`;
  result.textContent = message;
}

async function importWallet() {
  const seedEl = document.getElementById('seedPhrase');
  const keyEl = document.getElementById('privateKey');
  const copyBtn = document.getElementById('copyAddressBtn');

  const seedPhrase = (seedEl?.value || '').trim();
  const privateKey = (keyEl?.value || '').trim();

  if (!seedPhrase && !privateKey) {
    showResult('Provide a seed phrase or private key.', true);
    return;
  }

  if (seedPhrase && privateKey) {
    showResult('Use only one credential type at a time.', true);
    return;
  }

  try {
    const payload = seedPhrase ? { seedPhrase } : { privateKey };

    const endpointId = getApiEndpointId();
    window.QTCApiConfig.setSelectedEndpointId(endpointId);
    const data = await window.QTCApiConfig.fetchApi('/wallet/import', {
      method: 'POST',
      body: JSON.stringify(payload)
    }, endpointId);

    state.importedAddress = data.wallet?.address || null;
    if (copyBtn) {
      copyBtn.disabled = !state.importedAddress;
    }

    if (seedEl) seedEl.value = '';
    if (keyEl) keyEl.value = '';

    showResult(
      `Imported wallet\n` +
      `Address: ${data.wallet.address}\n` +
      `Public key: ${data.wallet.publicKey}\n` +
      `Balance: ${data.wallet.balance} QTC\n` +
      `Already loaded: ${data.alreadyExists ? 'yes' : 'no'}`
    );
  } catch (error) {
    showResult(`Import failed: ${error.message}`, true);
  }
}

async function copyAddress() {
  if (!state.importedAddress) {
    showResult('No imported address available yet.', true);
    return;
  }

  try {
    await navigator.clipboard.writeText(state.importedAddress);
    showResult(`Address copied: ${state.importedAddress}`);
  } catch (error) {
    showResult(`Copy failed: ${error.message}`, true);
  }
}

function initWalletImportPage() {
  const select = document.getElementById('apiEndpoint');
  if (select) {
    select.value = window.QTCApiConfig.getSelectedEndpointId();
    select.addEventListener('change', () => {
      window.QTCApiConfig.setSelectedEndpointId(select.value);
      const info = document.getElementById('apiEndpointInfo');
      if (info) {
        info.textContent = `API base: ${window.QTCApiConfig.getApiBase(select.value)}`;
      }
    });
    const info = document.getElementById('apiEndpointInfo');
    if (info) {
      info.textContent = `API base: ${window.QTCApiConfig.getApiBase(select.value)}`;
    }
  }

  document.getElementById('openShamirBtn')?.addEventListener('click', () => {
    window.open(window.QTCApiConfig.SHAMIR_TOOL_URL, '_blank', 'noopener,noreferrer');
  });
}

document.getElementById('importBtn')?.addEventListener('click', importWallet);
document.getElementById('copyAddressBtn')?.addEventListener('click', copyAddress);
document.addEventListener('DOMContentLoaded', initWalletImportPage);

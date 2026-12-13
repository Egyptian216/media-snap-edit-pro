document.addEventListener('DOMContentLoaded', async () => {
  const domainDisplay = document.getElementById('domain-display');
  const disableToggle = document.getElementById('disable-toggle');
  const reloadBtn = document.getElementById('reload-btn');
  const mainControls = document.getElementById('main-controls');
  const unsupportedMsg = document.getElementById('unsupported-msg');

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    mainControls.style.display = 'none';
    unsupportedMsg.style.display = 'block';
    return;
  }

  const urlObj = new URL(tab.url);
  const hostname = urlObj.hostname.replace(/^www\./i, '');
  domainDisplay.textContent = hostname;

  const data = await chrome.storage.local.get(['disabledSites']);
  let disabledSites = Array.isArray(data.disabledSites) ? data.disabledSites : [];
  const initialState = disabledSites.includes(hostname);

  disableToggle.checked = initialState;

  disableToggle.addEventListener('change', async () => {
    const isChecked = disableToggle.checked;
    const currentData = await chrome.storage.local.get(['disabledSites']);
    let list = Array.isArray(currentData.disabledSites) ? currentData.disabledSites : [];

    if (isChecked) {
      if (!list.includes(hostname)) list.push(hostname);
    } else {
      list = list.filter((site) => site !== hostname);
    }

    await chrome.storage.local.set({ disabledSites: list });

    if (isChecked !== initialState) {
      reloadBtn.classList.add('visible');
    } else {
      reloadBtn.classList.remove('visible');
    }
  });

  reloadBtn.addEventListener('click', () => {
    chrome.tabs.reload(tab.id);
    window.close();
  });
});

chrome.runtime.onInstalled.addListener(() => {
  const oldRuleIds = Array.of(3001);

  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: oldRuleIds,
    addRules: [
      {
        id: 3001,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          responseHeaders: [
            { header: 'Access-Control-Allow-Origin', operation: 'set', value: '*' }
          ]
        },
        condition: {
          urlFilter: '*',
          excludedInitiatorDomains: ['youtube.com'],
          excludedRequestDomains: ['googlevideo.com', 'youtube.com'],
          resourceTypes: ['media', 'image']
        }
      }
    ]
  });

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'msp-capture-media',
      title: 'Capture & Edit High-Res Media (Media Snap Pro)',
      contexts: ['image', 'video', 'link', 'page']
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'msp-capture-media' && tab && tab.id) {
    chrome.tabs.sendMessage(tab.id, {
      action: 'TRIGGER_CONTEXT_CAPTURE',
      srcUrl: info.srcUrl || '',
      linkUrl: info.linkUrl || ''
    }).catch(() => {});
  }
});

async function copyImageViaOffscreen(dataUrl) {
  const offscreenUrl = chrome.runtime.getURL('offscreen.html');
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [offscreenUrl]
  });

  if (existingContexts.length === 0) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['CLIPBOARD'],
      justification: 'Write edited media snapshot to clipboard'
    });
  }

  return await chrome.runtime.sendMessage({
    target: 'offscreen',
    action: 'COPY_IMAGE_DATAURL',
    dataUrl
  });
}

async function fetchImageAsDataUrl(url) {
  if (!url || !url.startsWith('http')) throw new Error('Invalid URL');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
      }
    });
    clearTimeout(timeout);

    if (!response.ok) throw new Error('HTTP ' + response.status);
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) throw new Error('Not an image');

    const blob = await response.blob();
    if (!blob || blob.size < 500 || blob.size > 20 * 1024 * 1024) {
      throw new Error('Invalid image size');
    }

    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('FileReader error'));
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'CHECK_SITE_DISABLED') {
    const tabUrl = sender.tab?.url || request.fallbackUrl || '';
    if (!tabUrl || !/^https?:\/\//i.test(tabUrl)) {
      sendResponse({ disabled: false });
      return false;
    }
    try {
      const hostname = new URL(tabUrl).hostname.replace(/^www\./i, '');
      chrome.storage.local.get(['disabledSites'], (res) => {
        const list = Array.isArray(res?.disabledSites) ? res.disabledSites : [];
        sendResponse({ disabled: list.includes(hostname) });
      });
    } catch (e) {
      sendResponse({ disabled: false });
    }
    return true;
  }

  if (request.action === 'FETCH_IMAGE_BG') {
    fetchImageAsDataUrl(request.url)
      .then((dataUrl) => sendResponse({ success: true, dataUrl }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'DOWNLOAD_IMAGE_URL' || request.action === 'DOWNLOAD_DATA_URL') {
    const targetUrl = request.dataUrl || request.url;
    if (!targetUrl) {
      sendResponse({ success: false, error: 'Missing image data' });
      return false;
    }

    chrome.downloads.download(
      {
        url: targetUrl,
        filename: request.filename || `media-snap-${Date.now()}.png`,
        saveAs: false
      },
      (downloadId) => {
        if (chrome.runtime.lastError || !downloadId) {
          sendResponse({
            success: false,
            error: chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Download failed'
          });
        } else {
          sendResponse({ success: true, downloadId });
        }
      }
    );
    return true;
  }

  if (request.action === 'CAPTURE_TAB_FALLBACK') {
    if (!sender.tab || !sender.tab.windowId) {
      sendResponse({ success: false, error: 'No active tab window found.' });
      return false;
    }

    chrome.tabs.captureVisibleTab(
      sender.tab.windowId,
      { format: 'png' },
      (dataUrl) => {
        if (chrome.runtime.lastError || !dataUrl) {
          sendResponse({
            success: false,
            error: chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Capture blocked'
          });
        } else {
          sendResponse({ success: true, dataUrl });
        }
      }
    );
    return true;
  }

  if (request.action === 'COPY_TO_CLIPBOARD_BG') {
    copyImageViaOffscreen(request.dataUrl)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

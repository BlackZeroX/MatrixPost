/**
 * MatrixPost — Service Worker y Reglas de Red
 * Autor: Ortega Avila, Miguel Angel
 */

const APP_URL = chrome.runtime.getURL('app.html');
const PROTECTED_HEADERS = new Set(['origin', 'referer', 'user-agent', 'cookie']);

function getRuleIdForTab(tabId) {
  return 1000 + (Math.abs(Number(tabId) || 1) % 90000);
}

async function applyTabNetRule(tabId, customHeaders = {}) {
  if (!chrome.declarativeNetRequest || !tabId) return;
  const ruleId = getRuleIdForTab(tabId);

  const requestHeaders = [
    { header: 'sec-fetch-site', operation: 'remove' },
    { header: 'sec-fetch-mode', operation: 'remove' },
    { header: 'sec-fetch-dest', operation: 'remove' }
  ];

  let hasCustomOrigin = false;
  Object.entries(customHeaders || {}).forEach(([k, v]) => {
    const lk = k.toLowerCase();
    if (PROTECTED_HEADERS.has(lk)) {
      if (lk === 'origin') hasCustomOrigin = true;
      requestHeaders.push({ header: lk, operation: 'set', value: String(v) });
    }
  });

  if (!hasCustomOrigin) {
    requestHeaders.push({ header: 'origin', operation: 'remove' });
  }

  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [ruleId],
    addRules: [
      {
        id: ruleId,
        priority: 1,
        action: { type: 'modifyHeaders', requestHeaders },
        condition: {
          tabIds: [tabId],
          resourceTypes: ['xmlhttprequest', 'other']
        }
      }
    ]
  });
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (!chrome.declarativeNetRequest) return;
  chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [getRuleIdForTab(tabId)]
  }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'SYNC_NET_HEADERS') {
    const tabId = sender.tab?.id;
    applyTabNetRule(tabId, msg.headers)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});

chrome.action.onClicked.addListener(async () => {
  const existingTabs = await chrome.tabs.query({ url: APP_URL });

  if (existingTabs.length > 0) {
    const tab = existingTabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId) await chrome.windows.update(tab.windowId, { focused: true });
    return;
  }

  await chrome.tabs.create({ url: APP_URL });
});
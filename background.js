/**
 * MatrixPost — Service Worker
 * Autor: Ortega Avila, Miguel Angel
 */

const APP_URL = chrome.runtime.getURL('app.html');

chrome.action.onClicked.addListener(async () => {
  const existingTabs = await chrome.tabs.query({ url: APP_URL });

  if (existingTabs.length > 0) {
    const tab = existingTabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId) {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    return;
  }

  await chrome.tabs.create({ url: APP_URL });
});
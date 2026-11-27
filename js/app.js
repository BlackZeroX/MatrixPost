/**
 * MatrixPost — Punto de Entrada y Controlador Principal
 * Autor: Ortega Avila, Miguel Angel
 */

import {
  state,
  loadState,
  saveState,
  getActiveTab,
  createEmptyRequest,
  createTabFromRequest,
  ensureAtLeastOneTab,
  findNodePath,
  cloneDeep,
  runtimeFiles
} from './state.js';
import { initMatrixRain, showToast, escapeHtml } from './utils.js';
import { executeRequest, cancelActiveRequest } from './http-client.js';
import { initSidebar, renderSidebar } from './ui-sidebar.js';
import { initRequestUI, renderRequestEditor } from './ui-request.js';
import { initResponseUI, renderResponse, renderResponseLoading } from './ui-response.js';
import {
  initModals,
  openImportModal,
  openExportModal,
  openEnvironmentsModal,
  openSaveRequestModal,
  openContainerConfigModal,
  openCodeModal,
  exportSingleCollection
} from './ui-modals.js';

let isSending = false;

async function bootstrap() {
  await loadState();

  const rain = initMatrixRain(state.settings.matrixRain !== false);
  const btnRain = document.getElementById('btn-toggle-rain');
  btnRain.classList.toggle('active', state.settings.matrixRain !== false);
  btnRain.addEventListener('click', () => {
    state.settings.matrixRain = !state.settings.matrixRain;
    rain.setEnabled(state.settings.matrixRain);
    btnRain.classList.toggle('active', state.settings.matrixRain);
    saveState();
  });

  initModals();
  initRequestUI({ onDirty: () => renderTabs() });
  initResponseUI();
  initSidebar({
    onOpenRequest: openRequestInTab,
    onEditContainerConfig: (node, isCollection) =>
      openContainerConfigModal(node, isCollection, { onChanged: () => renderSidebar() }),
    onExportCollection: (col) => exportSingleCollection(col),
    onTabsChanged: () => renderTabs()
  });

  wireTopbar();
  wireTabsAndActions();
  initResizers();
  wireShortcuts();

  renderEnvSelect();
  renderAll();
}

function wireTopbar() {
  document.getElementById('btn-import').addEventListener('click', () => {
    openImportModal({
      onImported: () => {
        renderEnvSelect();
        renderSidebar();
      },
      onImportCurl: (req) => openRequestInTab(req, { forceNewTab: true })
    });
  });

  document.getElementById('btn-export').addEventListener('click', () => openExportModal());

  document.getElementById('btn-code').addEventListener('click', () => {
    const tab = getActiveTab();
    if (tab) openCodeModal(tab);
  });

  document.getElementById('env-select').addEventListener('change', (e) => {
    state.activeEnvId = e.target.value;
    saveState();
    showToast(state.activeEnvId ? 'Entorno cambiado' : 'Sin entorno activo');
  });

  document.getElementById('btn-manage-envs').addEventListener('click', () => {
    openEnvironmentsModal({ onChanged: () => renderEnvSelect() });
  });
}

function wireTabsAndActions() {
  document.getElementById('btn-new-tab').addEventListener('click', () => {
    const tab = createTabFromRequest(createEmptyRequest());
    state.tabs.push(tab);
    state.activeTabId = tab.tabId;
    saveState();
    renderAll();
  });

  document.getElementById('btn-send').addEventListener('click', () => handleSend());
  document.getElementById('btn-cancel').addEventListener('click', () => cancelActiveRequest());
  document.getElementById('btn-save').addEventListener('click', () => handleSave());

  document.getElementById('req-url').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSend();
    }
  });
}

function wireShortcuts() {
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSend();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSave();
    }
  });
}

function openRequestInTab(req, { collectionId = null, requestId = null, forceNewTab = false } = {}) {
  if (!forceNewTab && requestId) {
    const existing = state.tabs.find((t) => t.requestId === requestId);
    if (existing) {
      state.activeTabId = existing.tabId;
      saveState();
      renderAll();
      return;
    }
  }
  const tab = createTabFromRequest(req, { collectionId, requestId, dirty: false });
  state.tabs.push(tab);
  state.activeTabId = tab.tabId;
  saveState();
  renderAll();
}

function closeTab(tabId) {
  const idx = state.tabs.findIndex((t) => t.tabId === tabId);
  if (idx === -1) return;
  runtimeFiles.delete(tabId);
  state.tabs.splice(idx, 1);
  if (state.activeTabId === tabId) {
    const next = state.tabs[idx] || state.tabs[idx - 1];
    state.activeTabId = next ? next.tabId : '';
  }
  ensureAtLeastOneTab();
  saveState();
  renderAll();
}

async function handleSend() {
  if (isSending) return;
  const tab = getActiveTab();
  if (!tab) return;

  isSending = true;
  toggleSendingUI(true);
  renderResponseLoading();

  const startedAt = performance.now();
  try {
    const result = await executeRequest(tab);
    tab.response = result;
    if (result.extracted?.length) {
      const names = result.extracted.map((x) => x.varName).join(', ');
      showToast(`Variables actualizadas: ${names}`);
    }
  } catch (err) {
    const aborted = err?.name === 'AbortError';
    tab.response = {
      error: true,
      aborted,
      timeMs: Math.round(performance.now() - startedAt),
      message: aborted ? 'Petición cancelada por el usuario.' : (err?.message || String(err))
    };
    if (!aborted) showToast(tab.response.message, 'error');
  } finally {
    isSending = false;
    toggleSendingUI(false);
    renderResponse();
    renderSidebar();
  }
}

function toggleSendingUI(sending) {
  document.getElementById('btn-send').classList.toggle('hidden', sending);
  document.getElementById('btn-cancel').classList.toggle('hidden', !sending);
}

function handleSave() {
  const tab = getActiveTab();
  if (!tab) return;

  if (tab.requestId) {
    const found = findNodePath(tab.requestId);
    if (found && found.node.type === 'request') {
      const updated = cloneDeep(tab.request);
      updated.id = found.node.id;
      updated.type = 'request';
      found.list[found.index] = updated;
      tab.dirty = false;
      saveState(true);
      renderTabs();
      renderSidebar();
      showToast(`"${updated.name}" actualizada`);
      return;
    }
  }

  openSaveRequestModal(tab, {
    onSaved: () => {
      renderTabs();
      renderSidebar();
    }
  });
}

function renderEnvSelect() {
  const sel = document.getElementById('env-select');
  sel.innerHTML = '<option value="">Sin entorno</option>';
  state.environments.forEach((env) => {
    const opt = document.createElement('option');
    opt.value = env.id;
    opt.textContent = env.name;
    sel.appendChild(opt);
  });
  if (!state.environments.some((e) => e.id === state.activeEnvId)) {
    state.activeEnvId = '';
  }
  sel.value = state.activeEnvId;
}

function renderTabs() {
  const list = document.getElementById('req-tabs-list');
  list.innerHTML = '';

  state.tabs.forEach((tab) => {
    const el = document.createElement('div');
    el.className = `req-tab ${tab.tabId === state.activeTabId ? 'active' : ''}`;
    const method = (tab.request.method || 'GET').toUpperCase();
    const title = tab.request.name || tab.request.url || 'Nueva Petición';

    el.innerHTML = `
      <span class="method-badge method-${escapeHtml(method)}" style="min-width:auto">${escapeHtml(method)}</span>
      <span class="req-tab-title" title="${escapeHtml(title)}">${escapeHtml(title)}</span>
      ${tab.dirty ? '<span class="req-tab-dirty">*</span>' : ''}
      <button class="req-tab-close" title="Cerrar pestaña">x</button>
    `;

    el.addEventListener('click', (e) => {
      if (e.target.closest('.req-tab-close')) {
        e.stopPropagation();
        closeTab(tab.tabId);
        return;
      }
      if (state.activeTabId !== tab.tabId) {
        state.activeTabId = tab.tabId;
        saveState();
        renderAll();
      }
    });

    list.appendChild(el);
  });
}

function renderAll() {
  renderTabs();
  renderRequestEditor();
  renderResponse();
  renderSidebar();
}

function initResizers() {
  const sidebar = document.getElementById('sidebar');
  const resV = document.getElementById('sidebar-resizer');
  const reqPane = document.getElementById('req-pane');
  const split = document.getElementById('editor-split');
  const resH = document.getElementById('pane-resizer');

  resV.addEventListener('mousedown', (e) => {
    e.preventDefault();
    resV.classList.add('dragging');
    const onMove = (ev) => {
      const nextWidth = Math.min(520, Math.max(190, ev.clientX));
      sidebar.style.width = `${nextWidth}px`;
    };
    const onUp = () => {
      resV.classList.remove('dragging');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });

  resH.addEventListener('mousedown', (e) => {
    e.preventDefault();
    resH.classList.add('dragging');
    const rect = split.getBoundingClientRect();
    const onMove = (ev) => {
      const offset = ev.clientY - rect.top;
      const pct = Math.min(78, Math.max(20, (offset / rect.height) * 100));
      reqPane.style.height = `${pct}%`;
    };
    const onUp = () => {
      resH.classList.remove('dragging');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });
}

bootstrap();
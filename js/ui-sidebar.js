/**
 * MatrixPost — Panel Lateral (Colecciones e Historial)
 * Autor: Ortega Avila, Miguel Angel
 */

import {
  state,
  createId,
  createDefaultAuth,
  createEmptyRequest,
  saveState,
  findNodePath,
  getActiveTab
} from './state.js';
import { escapeHtml, showToast } from './utils.js';

let callbacks = {};

export function initSidebar(cbs = {}) {
  callbacks = cbs;

  document.querySelectorAll('.sidebar-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.sidebarTab = btn.dataset.sidebar;
      saveState();
      renderSidebar();
    });
  });

  document.getElementById('sidebar-search').addEventListener('input', () => renderSidebar());

  document.getElementById('btn-new-collection').addEventListener('click', () => {
    const name = prompt('Nombre de la nueva colección:');
    if (!name || !name.trim()) return;
    state.collections.push({
      id: createId('col'),
      name: name.trim(),
      description: '',
      expanded: true,
      auth: createDefaultAuth('noauth'),
      variables: [],
      items: []
    });
    saveState();
    renderSidebar();
    showToast(`Colección "${name.trim()}" creada`);
  });

  document.getElementById('btn-clear-history').addEventListener('click', () => {
    if (!state.history.length || !confirm('¿Limpiar todo el historial de peticiones?')) return;
    state.history = [];
    saveState();
    renderSidebar();
    showToast('Historial limpiado');
  });

  renderSidebar();
}

export function renderSidebar() {
  const mode = state.settings.sidebarTab || 'collections';
  const query = (document.getElementById('sidebar-search')?.value || '').trim().toLowerCase();
  const container = document.getElementById('sidebar-content');
  const btnNewCol = document.getElementById('btn-new-collection');
  const btnClearHist = document.getElementById('btn-clear-history');

  document.querySelectorAll('.sidebar-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.sidebar === mode);
  });
  btnNewCol.classList.toggle('hidden', mode !== 'collections');
  btnClearHist.classList.toggle('hidden', mode !== 'history');

  container.innerHTML = '';
  if (mode === 'history') {
    renderHistoryList(container, query);
  } else {
    renderCollectionsTree(container, query);
  }
}

function renderCollectionsTree(container, query) {
  if (!state.collections.length) {
    container.innerHTML = '<div class="empty-state">Sin colecciones.<br/>Crea una con "+ Col" o importa un JSON de Postman.</div>';
    return;
  }

  const activeReqId = getActiveTab()?.requestId || '';
  let renderedCount = 0;

  state.collections.forEach((col) => {
    if (query && !nodeMatchesQuery(col, query)) return;
    renderedCount++;

    const group = document.createElement('div');
    group.className = 'tree-group';

    const row = document.createElement('div');
    row.className = 'tree-row';
    const isExpanded = query ? true : col.expanded !== false;
    const authTag = col.auth?.type && col.auth.type !== 'noauth' ? ` [${col.auth.type}]` : '';

    row.innerHTML = `
      <div class="tree-label">
        <span>${isExpanded ? '▾' : '▸'}</span>
        <span class="tree-name" title="${escapeHtml(col.name)}">${escapeHtml(col.name)}${escapeHtml(authTag)}</span>
      </div>
      <div class="tree-actions">
        <button class="btn btn-xs" data-act="add-req" title="Nueva petición">+R</button>
        <button class="btn btn-xs" data-act="add-fld" title="Nueva carpeta">+C</button>
        <button class="btn btn-xs" data-act="auth" title="Auth / Vars de colección">Auth</button>
        <button class="btn btn-xs" data-act="export" title="Exportar Postman JSON">Exp</button>
        <button class="btn btn-xs btn-danger" data-act="delete" title="Eliminar colección">x</button>
      </div>
    `;

    row.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (!act) {
        col.expanded = !isExpanded;
        saveState();
        renderSidebar();
        return;
      }
      e.stopPropagation();
      handleContainerAction(act, col, col.id);
    });

    group.appendChild(row);

    if (isExpanded) {
      const children = document.createElement('div');
      children.className = 'tree-children';
      renderItems(children, col.items || [], col.id, query, activeReqId);
      group.appendChild(children);
    }

    container.appendChild(group);
  });

  if (!renderedCount) {
    container.innerHTML = '<div class="empty-state">Sin coincidencias para el filtro.</div>';
  }
}

function renderItems(parentEl, items, collectionId, query, activeReqId) {
  items.forEach((item) => {
    if (query && !nodeMatchesQuery(item, query)) return;

    if (item.type === 'folder') {
      const group = document.createElement('div');
      group.className = 'tree-group';
      const isExpanded = query ? true : item.expanded !== false;
      const row = document.createElement('div');
      row.className = 'tree-row';
      row.innerHTML = `
        <div class="tree-label">
          <span>${isExpanded ? '▾' : '▸'}</span>
          <span class="tree-name" title="${escapeHtml(item.name)}">📁 ${escapeHtml(item.name)}</span>
        </div>
        <div class="tree-actions">
          <button class="btn btn-xs" data-act="add-req" title="Nueva petición">+R</button>
          <button class="btn btn-xs" data-act="add-fld" title="Nueva subcarpeta">+C</button>
          <button class="btn btn-xs" data-act="auth" title="Auth de carpeta">Auth</button>
          <button class="btn btn-xs btn-danger" data-act="delete" title="Eliminar carpeta">x</button>
        </div>
      `;

      row.addEventListener('click', (e) => {
        const act = e.target.closest('button')?.dataset.act;
        if (!act) {
          item.expanded = !isExpanded;
          saveState();
          renderSidebar();
          return;
        }
        e.stopPropagation();
        handleContainerAction(act, item, collectionId);
      });

      group.appendChild(row);
      if (isExpanded) {
        const sub = document.createElement('div');
        sub.className = 'tree-children';
        renderItems(sub, item.items || [], collectionId, query, activeReqId);
        group.appendChild(sub);
      }
      parentEl.appendChild(group);
      return;
    }

    // Petición individual
    const row = document.createElement('div');
    row.className = `tree-row ${item.id === activeReqId ? 'active' : ''}`;
    const method = (item.method || 'GET').toUpperCase();
    row.innerHTML = `
      <div class="tree-label">
        <span class="method-badge method-${escapeHtml(method)}">${escapeHtml(method)}</span>
        <span class="tree-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
      </div>
      <div class="tree-actions">
        <button class="btn btn-xs" data-act="rename" title="Renombrar">Ren</button>
        <button class="btn btn-xs" data-act="dup" title="Duplicar">Dup</button>
        <button class="btn btn-xs btn-danger" data-act="delete" title="Eliminar">x</button>
      </div>
    `;

    row.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (!act) {
        callbacks.onOpenRequest?.(item, { collectionId, requestId: item.id });
        return;
      }
      e.stopPropagation();
      handleRequestAction(act, item, collectionId);
    });

    parentEl.appendChild(row);
  });
}

function handleContainerAction(act, containerNode, collectionId) {
  if (act === 'add-req') {
    const name = prompt('Nombre de la petición:', 'Nueva Petición');
    if (!name || !name.trim()) return;
    const req = createEmptyRequest({ name: name.trim(), auth: createDefaultAuth('inherit') });
    containerNode.items = containerNode.items || [];
    containerNode.items.push(req);
    containerNode.expanded = true;
    saveState();
    renderSidebar();
    callbacks.onOpenRequest?.(req, { collectionId, requestId: req.id });
  } else if (act === 'add-fld') {
    const name = prompt('Nombre de la carpeta:', 'Nueva Carpeta');
    if (!name || !name.trim()) return;
    containerNode.items = containerNode.items || [];
    containerNode.items.push({
      id: createId('fld'),
      type: 'folder',
      name: name.trim(),
      expanded: true,
      auth: createDefaultAuth('inherit'),
      items: []
    });
    containerNode.expanded = true;
    saveState();
    renderSidebar();
  } else if (act === 'auth') {
    callbacks.onEditContainerConfig?.(containerNode, containerNode.id === collectionId);
  } else if (act === 'export') {
    callbacks.onExportCollection?.(containerNode);
  } else if (act === 'delete') {
    if (!confirm(`¿Eliminar "${containerNode.name}" y todo su contenido?`)) return;
    const found = findNodePath(containerNode.id);
    if (found) {
      const idx = found.list.findIndex((n) => n.id === containerNode.id);
      if (idx !== -1) found.list.splice(idx, 1);
      saveState();
      renderSidebar();
      showToast(`"${containerNode.name}" eliminado`);
    }
  }
}

function handleRequestAction(act, item, collectionId) {
  const found = findNodePath(item.id);
  if (!found) return;

  if (act === 'rename') {
    const name = prompt('Nuevo nombre:', item.name);
    if (!name || !name.trim()) return;
    item.name = name.trim();
    state.tabs.forEach((t) => {
      if (t.requestId === item.id) t.request.name = item.name;
    });
    saveState();
    renderSidebar();
    callbacks.onTabsChanged?.();
  } else if (act === 'dup') {
    const copy = JSON.parse(JSON.stringify(item));
    copy.id = createId('req');
    copy.name = `${item.name} (copia)`;
    found.list.splice(found.index + 1, 0, copy);
    saveState();
    renderSidebar();
    callbacks.onOpenRequest?.(copy, { collectionId, requestId: copy.id });
  } else if (act === 'delete') {
    if (!confirm(`¿Eliminar la petición "${item.name}"?`)) return;
    found.list.splice(found.index, 1);
    saveState();
    renderSidebar();
  }
}

function renderHistoryList(container, query) {
  const filtered = state.history.filter((entry) => {
    if (!query) return true;
    const r = entry.request || {};
    return (r.url || '').toLowerCase().includes(query) || (r.method || '').toLowerCase().includes(query);
  });

  if (!filtered.length) {
    container.innerHTML = '<div class="empty-state">Historial vacío.</div>';
    return;
  }

  filtered.forEach((entry) => {
    const req = entry.request || {};
    const method = (req.method || 'GET').toUpperCase();
    const row = document.createElement('div');
    row.className = 'tree-row';
    const timeStr = new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const status = entry.meta?.status ?? 'ERR';

    row.innerHTML = `
      <div class="tree-label">
        <span class="method-badge method-${escapeHtml(method)}">${escapeHtml(method)}</span>
        <div style="min-width:0;flex:1;">
          <div class="tree-name" title="${escapeHtml(req.url || '')}">${escapeHtml(req.url || '(sin URL)')}</div>
          <span class="history-meta">${escapeHtml(timeStr)} · HTTP ${escapeHtml(String(status))} · ${entry.meta?.timeMs ?? 0}ms</span>
        </div>
      </div>
    `;

    row.addEventListener('click', () => {
      callbacks.onOpenRequest?.(req, { collectionId: null, requestId: null, forceNewTab: true });
    });

    container.appendChild(row);
  });
}

function nodeMatchesQuery(node, query) {
  if ((node.name || '').toLowerCase().includes(query)) return true;
  if ((node.url || '').toLowerCase().includes(query)) return true;
  if (Array.isArray(node.items)) return node.items.some((child) => nodeMatchesQuery(child, query));
  return false;
}
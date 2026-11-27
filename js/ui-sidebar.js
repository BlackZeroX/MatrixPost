/**
 * MatrixPost — Panel Lateral (Colecciones, Grupos de Entornos e Historial)
 * Autor: Ortega Avila, Miguel Angel
 */

import {
  state,
  createId,
  createDefaultAuth,
  createEmptyRequest,
  saveState,
  findNodePath,
  getActiveTab,
  cloneDeep,
  cloneEnvironment
} from './state.js';
import { exportEnvironmentToPostman } from './postman-io.js';
import { escapeHtml, showToast, copyToClipboard, downloadFile } from './utils.js';
import { showContextMenu } from './ui-context-menu.js';
import { matrixConfirm, matrixPrompt } from './ui-dialogs.js';
import {
  createEnvGroup,
  renameEnvGroup,
  deleteEnvGroup,
  moveEnvToGroup,
  moveEnvGroupToParent,
  isDescendantEnvGroup,
  getFlatEnvGroups,
  setEnvDragData,
  getEnvDragData
} from './ui-env-modal.js';

let callbacks = {};

export function initSidebar(cbs = {}) {
  callbacks = cbs;

  const tabsBar = document.querySelector('.sidebar-tabs');
  if (tabsBar && !tabsBar.querySelector('[data-sidebar="environments"]')) {
    const envTab = document.createElement('button');
    envTab.className = 'sidebar-tab';
    envTab.dataset.sidebar = 'environments';
    envTab.textContent = 'Entornos';
    tabsBar.insertBefore(envTab, tabsBar.children[1] || null);
  }

  const toolbar = document.querySelector('.sidebar-toolbar');
  if (toolbar && !document.getElementById('btn-new-env-grp')) {
    const btnGrp = document.createElement('button');
    btnGrp.id = 'btn-new-env-grp';
    btnGrp.className = 'btn btn-sm btn-primary hidden';
    btnGrp.title = 'Nuevo grupo de entornos';
    btnGrp.textContent = '+ Grp';
    btnGrp.addEventListener('click', async () => {
      const name = await matrixPrompt('Nombre del grupo de entornos:', '', { title: 'Nuevo grupo de entornos' });
      if (createEnvGroup(name, '')) callbacks.onEnvChanged?.();
    });

    const btnEnv = document.createElement('button');
    btnEnv.id = 'btn-new-env-side';
    btnEnv.className = 'btn btn-sm hidden';
    btnEnv.title = 'Nuevo entorno';
    btnEnv.textContent = '+ Env';
    btnEnv.addEventListener('click', () => promptNewEnvInGroup(''));

    toolbar.append(btnGrp, btnEnv);
  }

  document.querySelectorAll('.sidebar-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.sidebarTab = btn.dataset.sidebar;
      saveState();
      renderSidebar();
    });
  });

  document.getElementById('sidebar-search').addEventListener('input', () => renderSidebar());
  document.getElementById('btn-new-collection').addEventListener('click', () => promptNewCollection(''));

  document.getElementById('btn-clear-history').addEventListener('click', async () => {
    if (!state.history.length) return;
    const ok = await matrixConfirm('¿Limpiar todo el historial de peticiones?', { title: 'Limpiar historial', confirmText: 'Limpiar', danger: true });
    if (!ok) return;
    state.history = [];
    saveState();
    renderSidebar();
    showToast('Historial limpiado');
  });

  document.getElementById('sidebar-content').addEventListener('contextmenu', (e) => {
    if (e.target.closest('.tree-row') || e.target.closest('.col-group-header')) return;
    const mode = state.settings.sidebarTab || 'collections';
    if (mode === 'history') {
      showContextMenu(e, [
        {
          label: 'Limpiar todo el historial',
          danger: true,
          disabled: !state.history.length,
          onClick: () => document.getElementById('btn-clear-history').click()
        }
      ]);
      return;
    }
    if (mode === 'environments') {
      showContextMenu(e, [
        {
          label: '+ Nuevo grupo de entornos',
          onClick: async () => {
            const name = await matrixPrompt('Nombre del grupo de entornos:', '', { title: 'Nuevo grupo' });
            if (createEnvGroup(name, '')) callbacks.onEnvChanged?.();
          }
        },
        { label: '+ Nuevo entorno', onClick: () => promptNewEnvInGroup('') },
        { label: 'Abrir gestor completo de entornos', onClick: () => callbacks.onEditEnvironment?.(state.activeEnvId || '__globals__') },
        { separator: true },
        { label: 'Expandir grupos', onClick: () => setAllEnvGroupsExpanded(true) },
        { label: 'Colapsar grupos', onClick: () => setAllEnvGroupsExpanded(false) }
      ]);
      return;
    }
    showContextMenu(e, [
      { label: '+ Nueva colección', onClick: () => promptNewCollection('') },
      { label: '+ Nuevo grupo de colecciones', onClick: promptNewCollectionGroup },
      { label: 'Importar Postman JSON / cURL', onClick: () => callbacks.onOpenImport?.() },
      { separator: true },
      { label: 'Expandir todo', onClick: () => setAllExpanded(true) },
      { label: 'Colapsar todo', onClick: () => setAllExpanded(false) }
    ]);
  });

  renderSidebar();
}

async function promptNewEnvInGroup(groupId = '') {
  const name = await matrixPrompt('Nombre del nuevo entorno:', 'QA', { title: 'Nuevo entorno' });
  if (!name || !name.trim()) return;
  const env = { id: createId('env'), name: name.trim(), groupId, values: [] };
  state.environments.push(env);
  state.activeEnvId = env.id;
  saveState(true);
  callbacks.onEnvChanged?.();
  callbacks.onEditEnvironment?.(env.id);
}

function setAllEnvGroupsExpanded(flag) {
  state.envGroups.forEach((g) => { g.expanded = flag; });
  saveState();
  renderSidebar();
}

async function promptNewCollection(groupId = '') {
  const name = await matrixPrompt('Nombre de la nueva colección:', '', { title: 'Nueva colección' });
  if (!name || !name.trim()) return;
  state.collections.push({
    id: createId('col'),
    name: name.trim(),
    groupId,
    description: '',
    expanded: true,
    auth: createDefaultAuth('noauth'),
    variables: [],
    items: []
  });
  saveState(true);
  renderSidebar();
  showToast(`Colección "${name.trim()}" creada`);
}

async function promptNewCollectionGroup() {
  const name = await matrixPrompt('Nombre del grupo de colecciones:', '', { title: 'Nuevo grupo de colecciones' });
  if (!name || !name.trim()) return;
  state.collectionGroups.push({ id: createId('cgrp'), name: name.trim(), expanded: true });
  saveState(true);
  renderSidebar();
  showToast(`Grupo "${name.trim()}" creado`);
}

function setAllExpanded(flag) {
  state.collectionGroups.forEach((g) => { g.expanded = flag; });
  const walk = (nodes) => (nodes || []).forEach((n) => {
    if ('expanded' in n || n.type === 'folder') n.expanded = flag;
    if (Array.isArray(n.items)) walk(n.items);
  });
  walk(state.collections);
  saveState();
  renderSidebar();
}

function reassignIds(node) {
  node.id = createId(node.type === 'folder' ? 'fld' : node.type === 'request' ? 'req' : 'col');
  if (Array.isArray(node.items)) node.items.forEach(reassignIds);
  return node;
}

export function renderSidebar() {
  const mode = state.settings.sidebarTab || 'collections';
  const query = (document.getElementById('sidebar-search')?.value || '').trim().toLowerCase();
  const container = document.getElementById('sidebar-content');
  const btnNewCol = document.getElementById('btn-new-collection');
  const btnClearHist = document.getElementById('btn-clear-history');
  const btnNewEnvGrp = document.getElementById('btn-new-env-grp');
  const btnNewEnv = document.getElementById('btn-new-env-side');

  document.querySelectorAll('.sidebar-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.sidebar === mode);
  });

  btnNewCol.classList.toggle('hidden', mode !== 'collections');
  btnClearHist.classList.toggle('hidden', mode !== 'history');
  if (btnNewEnvGrp) btnNewEnvGrp.classList.toggle('hidden', mode !== 'environments');
  if (btnNewEnv) btnNewEnv.classList.toggle('hidden', mode !== 'environments');

  container.innerHTML = '';
  if (mode === 'history') renderHistoryList(container, query);
  else if (mode === 'environments') renderEnvironmentsSidebar(container, query);
  else renderCollectionsTree(container, query);
}

/* ---------- Vista Sidebar: Entornos Agrupados ---------- */

function wireSidebarEnvDrop(el, targetGroupId) {
  el.addEventListener('dragover', (e) => {
    const drag = getEnvDragData();
    if (!drag) return;
    if (drag.kind === 'grp' && isDescendantEnvGroup(drag.id, targetGroupId)) return;
    e.preventDefault();
    el.classList.add('env-drop-target');
  });
  el.addEventListener('dragleave', () => el.classList.remove('env-drop-target'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('env-drop-target');
    const drag = getEnvDragData();
    if (!drag) return;
    const ok = drag.kind === 'env'
      ? moveEnvToGroup(drag.id, targetGroupId)
      : moveEnvGroupToParent(drag.id, targetGroupId);
    setEnvDragData(null);
    if (ok) callbacks.onEnvChanged?.();
  });
}

function envMatchesQuery(env, query) {
  if (!query) return true;
  if ((env.name || '').toLowerCase().includes(query)) return true;
  return (env.values || []).some((v) => (v.key || '').toLowerCase().includes(query));
}

function envGroupMatchesQuery(grpId, query) {
  const grp = state.envGroups.find((g) => g.id === grpId);
  if (!grp) return false;
  if (grp.name.toLowerCase().includes(query)) return true;
  if (state.environments.some((e) => e.groupId === grpId && envMatchesQuery(e, query))) return true;
  return state.envGroups.some((child) => child.parentId === grpId && envGroupMatchesQuery(child.id, query));
}

function renderEnvironmentsSidebar(container, query) {
  const globalsRow = document.createElement('div');
  globalsRow.className = 'tree-row';
  globalsRow.innerHTML = `
    <div class="tree-label">
      <span>🌐</span>
      <span class="tree-name">Variables Globales (${state.globals.length})</span>
    </div>
  `;
  globalsRow.addEventListener('click', () => callbacks.onEditEnvironment?.('__globals__'));
  container.appendChild(globalsRow);

  if (!state.environments.length && !state.envGroups.length) {
    container.insertAdjacentHTML('beforeend', '<div class="empty-state">Sin entornos.<br/>Crea un grupo con "+ Grp" o un entorno con "+ Env".</div>');
    return;
  }

  const validGroupIds = new Set(state.envGroups.map((g) => g.id));

  const buildEnvRow = (env) => {
    const isActive = state.activeEnvId === env.id;
    const row = document.createElement('div');
    row.className = `tree-row ${isActive ? 'active' : ''}`;
    row.draggable = true;
    row.innerHTML = `
      <div class="tree-label">
        <span class="env-active-dot" title="${isActive ? 'Activo' : 'Clic para activar'}">${isActive ? '●' : '○'}</span>
        <span class="tree-name" title="${escapeHtml(env.name)}">${escapeHtml(env.name)}</span>
      </div>
      <div class="tree-actions">
        <button class="btn btn-xs" data-act="edit" title="Editar variables">Edit</button>
        <button class="btn btn-xs" data-act="clone" title="Clonar entorno">Clon</button>
      </div>
    `;

    row.addEventListener('click', async (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (act === 'edit') { e.stopPropagation(); callbacks.onEditEnvironment?.(env.id); return; }
      if (act === 'clone') {
        e.stopPropagation();
        const name = await matrixPrompt('Nombre para el entorno clonado:', `${env.name} - Copia`, { title: 'Clonar entorno' });
        if (!name || !name.trim()) return;
        const cloned = cloneEnvironment(env.id, name.trim());
        if (cloned) { callbacks.onEnvChanged?.(); showToast(`Entorno "${cloned.name}" clonado`); }
        return;
      }
      state.activeEnvId = isActive ? '' : env.id;
      saveState(true);
      callbacks.onEnvChanged?.();
      showToast(state.activeEnvId ? `Entorno "${env.name}" activado` : 'Sin entorno activo');
    });

    row.addEventListener('dblclick', () => callbacks.onEditEnvironment?.(env.id));
    row.addEventListener('dragstart', (e) => {
      setEnvDragData({ kind: 'env', id: env.id });
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', env.id);
    });
    row.addEventListener('dragend', () => setEnvDragData(null));

    row.addEventListener('contextmenu', (e) => {
      const moveItems = getFlatEnvGroups().map(({ group, path }) => ({
        label: `Mover a: ${path}`,
        disabled: env.groupId === group.id,
        onClick: () => { if (moveEnvToGroup(env.id, group.id)) callbacks.onEnvChanged?.(); }
      }));

      showContextMenu(e, [
        {
          label: isActive ? 'Desactivar entorno' : 'Activar entorno',
          onClick: () => { state.activeEnvId = isActive ? '' : env.id; saveState(true); callbacks.onEnvChanged?.(); }
        },
        { label: 'Editar variables', onClick: () => callbacks.onEditEnvironment?.(env.id) },
        {
          label: 'Clonar entorno',
          onClick: async () => {
            const name = await matrixPrompt('Nombre para el clon:', `${env.name} - Copia`, { title: 'Clonar entorno' });
            if (!name || !name.trim()) return;
            const cloned = cloneEnvironment(env.id, name.trim());
            if (cloned) callbacks.onEnvChanged?.();
          }
        },
        {
          label: 'Renombrar',
          onClick: async () => {
            const name = await matrixPrompt('Nuevo nombre del entorno:', env.name, { title: 'Renombrar entorno' });
            if (!name || !name.trim()) return;
            env.name = name.trim();
            saveState(true);
            callbacks.onEnvChanged?.();
          }
        },
        {
          label: 'Exportar Postman JSON',
          onClick: () => {
            const doc = exportEnvironmentToPostman(env);
            const safe = (env.name || 'environment').replace(/[^\w-]+/g, '_');
            downloadFile(`${safe}.postman_environment.json`, JSON.stringify(doc, null, 2));
            showToast(`Entorno "${env.name}" exportado`);
          }
        },
        ...(moveItems.length || env.groupId ? [{ separator: true }] : []),
        ...moveItems,
        ...(env.groupId ? [{ label: 'Sacar del grupo', onClick: () => { if (moveEnvToGroup(env.id, '')) callbacks.onEnvChanged?.(); } }] : []),
        { separator: true },
        {
          label: 'Eliminar entorno',
          danger: true,
          onClick: async () => {
            const ok = await matrixConfirm(`¿Eliminar el entorno "${env.name}"?`, { title: 'Eliminar entorno', danger: true });
            if (!ok) return;
            state.environments = state.environments.filter((x) => x.id !== env.id);
            if (state.activeEnvId === env.id) state.activeEnvId = '';
            saveState(true);
            callbacks.onEnvChanged?.();
          }
        }
      ]);
    });
    return row;
  };

  const renderGroupBranch = (parentEl, parentId, isRoot) => {
    const groups = state.envGroups.filter((g) =>
      parentId ? g.parentId === parentId : (!g.parentId || !validGroupIds.has(g.parentId))
    );

    groups.forEach((grp) => {
      if (query && !envGroupMatchesQuery(grp.id, query)) return;
      const isExpanded = query ? true : grp.expanded !== false;
      const envs = state.environments.filter((e) => e.groupId === grp.id && envMatchesQuery(e, query));

      const block = document.createElement('div');
      block.className = isRoot ? 'col-group-block' : 'tree-group';

      const head = document.createElement('div');
      head.className = isRoot ? 'col-group-header' : 'tree-row';
      head.draggable = true;
      head.innerHTML = isRoot
        ? `
          <span class="tree-name">${isExpanded ? '▾' : '▸'} [${escapeHtml(grp.name)}] (${envs.length})</span>
          <div class="tree-actions" style="display:inline-flex">
            <button class="btn btn-xs" data-act="add-env" title="Nuevo entorno aquí">+</button>
          </div>
        `
        : `
          <div class="tree-label">
            <span>${isExpanded ? '▾' : '▸'}</span>
            <span class="tree-name" title="${escapeHtml(grp.name)}">📁 ${escapeHtml(grp.name)} (${envs.length})</span>
          </div>
          <div class="tree-actions">
            <button class="btn btn-xs" data-act="add-env" title="Nuevo entorno aquí">+</button>
          </div>
        `;

      head.addEventListener('click', (e) => {
        if (e.target.closest('[data-act="add-env"]')) {
          e.stopPropagation();
          promptNewEnvInGroup(grp.id);
          return;
        }
        grp.expanded = !isExpanded;
        saveState();
        renderSidebar();
      });

      head.addEventListener('dragstart', (e) => {
        setEnvDragData({ kind: 'grp', id: grp.id });
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', grp.id);
      });
      head.addEventListener('dragend', () => setEnvDragData(null));
      wireSidebarEnvDrop(head, grp.id);

      head.addEventListener('contextmenu', (e) => {
        showContextMenu(e, [
          { label: '+ Nuevo entorno en este grupo', onClick: () => promptNewEnvInGroup(grp.id) },
          {
            label: '+ Nuevo subgrupo',
            onClick: async () => {
              const name = await matrixPrompt('Nombre del subgrupo:', '', { title: 'Nuevo subgrupo' });
              if (createEnvGroup(name, grp.id)) { grp.expanded = true; callbacks.onEnvChanged?.(); }
            }
          },
          { separator: true },
          { label: 'Renombrar grupo', onClick: async () => { if (await renameEnvGroup(grp.id)) callbacks.onEnvChanged?.(); } },
          ...(grp.parentId ? [{ label: 'Mover al nivel raíz', onClick: () => { if (moveEnvGroupToParent(grp.id, '')) callbacks.onEnvChanged?.(); } }] : []),
          { separator: true },
          { label: 'Eliminar grupo', danger: true, onClick: async () => { if (await deleteEnvGroup(grp.id)) callbacks.onEnvChanged?.(); } }
        ]);
      });

      block.appendChild(head);
      if (isExpanded) {
        const body = document.createElement('div');
        body.className = isRoot ? 'col-group-body' : 'tree-children';
        renderGroupBranch(body, grp.id, false);
        envs.forEach((env) => body.appendChild(buildEnvRow(env)));
        if (!body.children.length) {
          body.innerHTML = '<div class="empty-state" style="padding:6px">Arrastra un entorno aquí.</div>';
        }
        wireSidebarEnvDrop(body, grp.id);
        block.appendChild(body);
      }
      parentEl.appendChild(block);
    });
  };

  renderGroupBranch(container, '', true);

  const ungrouped = state.environments.filter((e) => (!e.groupId || !validGroupIds.has(e.groupId)) && envMatchesQuery(e, query));
  const zone = document.createElement('div');
  zone.className = 'env-ungrouped-zone';
  zone.innerHTML = '<div class="env-ungrouped-title">Sin grupo</div>';
  wireSidebarEnvDrop(zone, '');

  if (!ungrouped.length) {
    zone.insertAdjacentHTML('beforeend', '<div class="empty-state" style="padding:6px">Ninguno</div>');
  } else {
    ungrouped.forEach((env) => zone.appendChild(buildEnvRow(env)));
  }
  container.appendChild(zone);
}

/* ---------- Vista Sidebar: Colecciones ---------- */

function renderCollectionsTree(container, query) {
  if (!state.collections.length && !state.collectionGroups.length) {
    container.innerHTML = '<div class="empty-state">Sin colecciones.<br/>Clic derecho aquí, usa "+ Col" o importa un JSON de Postman.</div>';
    return;
  }

  const activeReqId = getActiveTab()?.requestId || '';
  const validGroupIds = new Set(state.collectionGroups.map((g) => g.id));
  let renderedCount = 0;

  state.collectionGroups.forEach((grp) => {
    const colsInGrp = state.collections.filter((c) => c.groupId === grp.id);
    const matching = query ? colsInGrp.filter((c) => nodeMatchesQuery(c, query)) : colsInGrp;
    if (query && !matching.length && !grp.name.toLowerCase().includes(query)) return;
    renderedCount++;

    const block = document.createElement('div');
    block.className = 'col-group-block';
    const isExpanded = query ? true : grp.expanded !== false;

    const head = document.createElement('div');
    head.className = 'col-group-header';
    head.innerHTML = `
      <span class="tree-name">${isExpanded ? '▾' : '▸'} [${escapeHtml(grp.name)}] (${colsInGrp.length})</span>
      <div class="tree-actions" style="display:inline-flex">
        <button class="btn btn-xs" data-gact="add-col" title="Nueva colección en este grupo">+</button>
      </div>
    `;

    head.addEventListener('click', (e) => {
      if (e.target.closest('[data-gact="add-col"]')) {
        e.stopPropagation();
        promptNewCollection(grp.id);
        return;
      }
      grp.expanded = !isExpanded;
      saveState();
      renderSidebar();
    });

    head.addEventListener('contextmenu', (e) => {
      showContextMenu(e, [
        { label: '+ Nueva colección en este grupo', onClick: () => promptNewCollection(grp.id) },
        {
          label: 'Renombrar grupo',
          onClick: async () => {
            const name = await matrixPrompt('Nuevo nombre del grupo:', grp.name, { title: 'Renombrar grupo' });
            if (!name || !name.trim()) return;
            grp.name = name.trim();
            saveState(true);
            renderSidebar();
          }
        },
        { separator: true },
        {
          label: 'Eliminar grupo (mantiene colecciones)',
          danger: true,
          onClick: async () => {
            const ok = await matrixConfirm(`¿Eliminar el grupo "${grp.name}"?\nLas colecciones se conservarán fuera del grupo.`, { title: 'Eliminar grupo', danger: true });
            if (!ok) return;
            state.collectionGroups = state.collectionGroups.filter((g) => g.id !== grp.id);
            state.collections.forEach((c) => { if (c.groupId === grp.id) c.groupId = ''; });
            saveState(true);
            renderSidebar();
          }
        }
      ]);
    });

    block.appendChild(head);
    if (isExpanded) {
      const body = document.createElement('div');
      body.className = 'col-group-body';
      if (!matching.length) {
        body.innerHTML = '<div class="empty-state" style="padding:8px">Sin colecciones en este grupo.</div>';
      } else {
        matching.forEach((col) => body.appendChild(buildCollectionNode(col, query, activeReqId)));
      }
      block.appendChild(body);
    }
    container.appendChild(block);
  });

  state.collections
    .filter((c) => !c.groupId || !validGroupIds.has(c.groupId))
    .forEach((col) => {
      if (query && !nodeMatchesQuery(col, query)) return;
      renderedCount++;
      container.appendChild(buildCollectionNode(col, query, activeReqId));
    });

  if (!renderedCount) {
    container.innerHTML = '<div class="empty-state">Sin coincidencias para el filtro.</div>';
  }
}

function buildCollectionNode(col, query, activeReqId) {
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
      <button class="btn btn-xs" data-act="add-fld" title="Nuevo subgrupo">+S</button>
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

  row.addEventListener('contextmenu', (e) => {
    const groupItems = state.collectionGroups.map((g) => ({
      label: `Mover a grupo: ${g.name}`,
      disabled: col.groupId === g.id,
      onClick: () => { col.groupId = g.id; g.expanded = true; saveState(true); renderSidebar(); }
    }));

    showContextMenu(e, [
      { label: '+ Nueva petición', onClick: () => handleContainerAction('add-req', col, col.id) },
      { label: '+ Nuevo subgrupo', onClick: () => handleContainerAction('add-fld', col, col.id) },
      { separator: true },
      { label: 'Configurar Auth y Variables', onClick: () => handleContainerAction('auth', col, col.id) },
      { label: 'Renombrar colección', onClick: () => handleContainerAction('rename', col, col.id) },
      { label: 'Duplicar colección', onClick: () => handleContainerAction('dup', col, col.id) },
      { label: 'Exportar Postman JSON v2.1', onClick: () => handleContainerAction('export', col, col.id) },
      ...(groupItems.length || col.groupId ? [{ separator: true }] : []),
      ...groupItems,
      ...(col.groupId ? [{ label: 'Sacar del grupo', onClick: () => { col.groupId = ''; saveState(true); renderSidebar(); } }] : []),
      { separator: true },
      { label: 'Eliminar colección', danger: true, onClick: () => handleContainerAction('delete', col, col.id) }
    ]);
  });

  group.appendChild(row);

  if (isExpanded) {
    const children = document.createElement('div');
    children.className = 'tree-children';
    renderItems(children, col.items || [], col.id, query, activeReqId);
    group.appendChild(children);
  }
  return group;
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
          <button class="btn btn-xs" data-act="add-fld" title="Nuevo subgrupo anidado">+S</button>
          <button class="btn btn-xs" data-act="auth" title="Auth de subgrupo">Auth</button>
          <button class="btn btn-xs btn-danger" data-act="delete" title="Eliminar subgrupo">x</button>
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

      row.addEventListener('contextmenu', (e) => {
        showContextMenu(e, [
          { label: '+ Nueva petición', onClick: () => handleContainerAction('add-req', item, collectionId) },
          { label: '+ Nuevo subgrupo anidado', onClick: () => handleContainerAction('add-fld', item, collectionId) },
          { separator: true },
          { label: 'Mover subgrupo a...', onClick: () => callbacks.onMoveNode?.(item) },
          { label: 'Configurar Auth de subgrupo', onClick: () => handleContainerAction('auth', item, collectionId) },
          { label: 'Renombrar subgrupo', onClick: () => handleContainerAction('rename', item, collectionId) },
          { label: 'Duplicar subgrupo', onClick: () => handleContainerAction('dup', item, collectionId) },
          { separator: true },
          { label: 'Eliminar subgrupo', danger: true, onClick: () => handleContainerAction('delete', item, collectionId) }
        ]);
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

    row.addEventListener('contextmenu', (e) => {
      showContextMenu(e, [
        { label: 'Abrir', onClick: () => callbacks.onOpenRequest?.(item, { collectionId, requestId: item.id }) },
        { label: 'Abrir en nueva pestaña', onClick: () => callbacks.onOpenRequest?.(item, { collectionId, requestId: item.id, forceNewTab: true }) },
        { separator: true },
        { label: 'Mover a subgrupo / colección...', onClick: () => callbacks.onMoveNode?.(item) },
        { label: 'Copiar como cURL', onClick: () => callbacks.onCopyCurl?.(item, collectionId) },
        { label: 'Copiar URL', disabled: !item.url, onClick: () => copyToClipboard(item.url || '') },
        { separator: true },
        { label: 'Renombrar', onClick: () => handleRequestAction('rename', item, collectionId) },
        { label: 'Duplicar', onClick: () => handleRequestAction('dup', item, collectionId) },
        { label: 'Eliminar', danger: true, onClick: () => handleRequestAction('delete', item, collectionId) }
      ]);
    });

    parentEl.appendChild(row);
  });
}

async function handleContainerAction(act, containerNode, collectionId) {
  if (act === 'add-req') {
    const name = await matrixPrompt('Nombre de la petición:', 'Nueva Petición', { title: 'Nueva petición' });
    if (!name || !name.trim()) return;
    const req = createEmptyRequest({ name: name.trim(), auth: createDefaultAuth('inherit') });
    containerNode.items = containerNode.items || [];
    containerNode.items.push(req);
    containerNode.expanded = true;
    saveState();
    renderSidebar();
    callbacks.onOpenRequest?.(req, { collectionId, requestId: req.id });
  } else if (act === 'add-fld') {
    const name = await matrixPrompt('Nombre del subgrupo:', 'Nuevo Subgrupo', { title: 'Nuevo subgrupo' });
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
  } else if (act === 'rename') {
    const name = await matrixPrompt('Nuevo nombre:', containerNode.name, { title: 'Renombrar' });
    if (!name || !name.trim()) return;
    containerNode.name = name.trim();
    saveState();
    renderSidebar();
  } else if (act === 'dup') {
    const found = findNodePath(containerNode.id);
    if (!found) return;
    const copy = reassignIds(cloneDeep(containerNode));
    copy.name = `${containerNode.name} (copia)`;
    const idx = found.list.findIndex((n) => n.id === containerNode.id);
    found.list.splice(idx + 1, 0, copy);
    saveState();
    renderSidebar();
    showToast(`"${copy.name}" duplicado`);
  } else if (act === 'auth') {
    callbacks.onEditContainerConfig?.(containerNode, containerNode.id === collectionId);
  } else if (act === 'export') {
    callbacks.onExportCollection?.(containerNode);
  } else if (act === 'delete') {
    const ok = await matrixConfirm(`¿Eliminar "${containerNode.name}" y todo su contenido?`, { title: 'Eliminar elemento', danger: true });
    if (!ok) return;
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

async function handleRequestAction(act, item, collectionId) {
  const found = findNodePath(item.id);
  if (!found) return;

  if (act === 'rename') {
    const name = await matrixPrompt('Nuevo nombre de la petición:', item.name, { title: 'Renombrar petición' });
    if (!name || !name.trim()) return;
    item.name = name.trim();
    state.tabs.forEach((t) => {
      if (t.requestId === item.id) t.request.name = item.name;
    });
    saveState();
    renderSidebar();
    callbacks.onTabsChanged?.();
  } else if (act === 'dup') {
    const copy = cloneDeep(item);
    copy.id = createId('req');
    copy.name = `${item.name} (copia)`;
    found.list.splice(found.index + 1, 0, copy);
    saveState();
    renderSidebar();
    callbacks.onOpenRequest?.(copy, { collectionId, requestId: copy.id });
  } else if (act === 'delete') {
    const ok = await matrixConfirm(`¿Eliminar la petición "${item.name}"?`, { title: 'Eliminar petición', danger: true });
    if (!ok) return;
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

    row.addEventListener('contextmenu', (e) => {
      showContextMenu(e, [
        { label: 'Abrir en nueva pestaña', onClick: () => callbacks.onOpenRequest?.(req, { collectionId: null, requestId: null, forceNewTab: true }) },
        { label: 'Copiar como cURL', onClick: () => callbacks.onCopyCurl?.(req, null) },
        { label: 'Copiar URL', disabled: !req.url, onClick: () => copyToClipboard(req.url || '') },
        { separator: true },
        {
          label: 'Eliminar del historial',
          danger: true,
          onClick: () => {
            state.history = state.history.filter((h) => h.id !== entry.id);
            saveState();
            renderSidebar();
          }
        }
      ]);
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
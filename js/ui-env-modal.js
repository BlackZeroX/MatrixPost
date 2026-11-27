/**
 * MatrixPost — Grupos de Entornos y Gestor Visual de 2 Columnas
 * Autor: Ortega Avila, Miguel Angel
 */

import { state, createId, saveState, cloneEnvironment } from './state.js';
import { exportEnvironmentToPostman } from './postman-io.js';
import { renderKvTable } from './ui-request.js';
import { openModal, closeModal } from './ui-modals.js';
import { showContextMenu } from './ui-context-menu.js';
import { matrixConfirm, matrixPrompt } from './ui-dialogs.js';
import { downloadFile, showToast, escapeHtml } from './utils.js';

let dragData = null;

export function setEnvDragData(data) { dragData = data; }
export function getEnvDragData() { return dragData; }

export function createEnvGroup(name, parentId = '') {
  const clean = (name || '').trim();
  if (!clean) return null;
  const grp = { id: createId('egrp'), name: clean, parentId: parentId || '', expanded: true };
  state.envGroups.push(grp);
  saveState(true);
  showToast(`Grupo "${clean}" creado`);
  return grp;
}

export async function renameEnvGroup(groupId) {
  const grp = state.envGroups.find((g) => g.id === groupId);
  if (!grp) return false;
  const name = await matrixPrompt('Nuevo nombre del grupo:', grp.name, { title: 'Renombrar grupo' });
  if (!name || !name.trim()) return false;
  grp.name = name.trim();
  saveState(true);
  return true;
}

export async function deleteEnvGroup(groupId) {
  const grp = state.envGroups.find((g) => g.id === groupId);
  if (!grp) return false;
  const ok = await matrixConfirm(
    `¿Eliminar el grupo "${grp.name}"?\nSus entornos y subgrupos pasarán al nivel superior.`,
    { title: 'Eliminar grupo', danger: true }
  );
  if (!ok) return false;

  const fallbackParent = grp.parentId || '';
  state.envGroups = state.envGroups.filter((g) => g.id !== groupId);
  state.envGroups.forEach((g) => { if (g.parentId === groupId) g.parentId = fallbackParent; });
  state.environments.forEach((e) => { if (e.groupId === groupId) e.groupId = fallbackParent; });
  saveState(true);
  showToast(`Grupo "${grp.name}" eliminado`);
  return true;
}

export function isDescendantEnvGroup(ancestorId, candidateId) {
  if (!ancestorId || !candidateId) return false;
  if (ancestorId === candidateId) return true;
  let cur = state.envGroups.find((g) => g.id === candidateId);
  const visited = new Set();
  while (cur && cur.parentId && !visited.has(cur.id)) {
    visited.add(cur.id);
    if (cur.parentId === ancestorId) return true;
    cur = state.envGroups.find((g) => g.id === cur.parentId);
  }
  return false;
}

export function moveEnvToGroup(envId, groupId = '') {
  const env = state.environments.find((e) => e.id === envId);
  if (!env) return false;
  env.groupId = groupId || '';
  const grp = state.envGroups.find((g) => g.id === groupId);
  if (grp) grp.expanded = true;
  saveState(true);
  return true;
}

export function moveEnvGroupToParent(groupId, parentId = '') {
  const grp = state.envGroups.find((g) => g.id === groupId);
  if (!grp || isDescendantEnvGroup(groupId, parentId)) return false;
  grp.parentId = parentId || '';
  const parent = state.envGroups.find((g) => g.id === parentId);
  if (parent) parent.expanded = true;
  saveState(true);
  return true;
}

export function getEnvGroupPath(groupId) {
  const parts = [];
  let cur = state.envGroups.find((g) => g.id === groupId);
  const visited = new Set();
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    parts.unshift(cur.name);
    cur = cur.parentId ? state.envGroups.find((g) => g.id === cur.parentId) : null;
  }
  return parts.join(' / ');
}

export function getFlatEnvGroups() {
  const out = [];
  const validIds = new Set(state.envGroups.map((g) => g.id));

  const walk = (parentId, prefix) => {
    state.envGroups
      .filter((g) => (parentId ? g.parentId === parentId : (!g.parentId || !validIds.has(g.parentId))))
      .forEach((g) => {
        const path = prefix ? `${prefix} / ${g.name}` : g.name;
        out.push({ group: g, path });
        walk(g.id, path);
      });
  };
  walk('', '');
  return out;
}

export function populateEnvSelectOptions(selectEl, { includeGlobals = false, includeEmpty = false } = {}) {
  selectEl.innerHTML = '';
  if (includeEmpty) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Sin entorno';
    selectEl.appendChild(opt);
  }
  if (includeGlobals) {
    const opt = document.createElement('option');
    opt.value = '__globals__';
    opt.textContent = 'Variables Globales (siempre activas)';
    selectEl.appendChild(opt);
  }

  const validGroupIds = new Set(state.envGroups.map((g) => g.id));
  state.environments
    .filter((e) => !e.groupId || !validGroupIds.has(e.groupId))
    .forEach((env) => {
      const opt = document.createElement('option');
      opt.value = env.id;
      opt.textContent = env.name;
      selectEl.appendChild(opt);
    });

  getFlatEnvGroups().forEach(({ group, path }) => {
    const envsInGrp = state.environments.filter((e) => e.groupId === group.id);
    if (!envsInGrp.length) return;
    const og = document.createElement('optgroup');
    og.label = `▸ ${path}`;
    envsInGrp.forEach((env) => {
      const opt = document.createElement('option');
      opt.value = env.id;
      opt.textContent = env.name;
      og.appendChild(opt);
    });
    selectEl.appendChild(og);
  });
}

function wireDropTarget(el, targetGroupId, onDropped) {
  el.addEventListener('dragover', (e) => {
    if (!dragData) return;
    if (dragData.kind === 'grp' && isDescendantEnvGroup(dragData.id, targetGroupId)) return;
    e.preventDefault();
    el.classList.add('env-drop-target');
  });
  el.addEventListener('dragleave', () => el.classList.remove('env-drop-target'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('env-drop-target');
    if (!dragData) return;
    const ok = dragData.kind === 'env'
      ? moveEnvToGroup(dragData.id, targetGroupId)
      : moveEnvGroupToParent(dragData.id, targetGroupId);
    dragData = null;
    if (ok) onDropped();
  });
}

/* ---------- Modal: Gestor Visual de Grupos y Entornos ---------- */

export function openEnvironmentsModal({ onChanged, initialEnvId } = {}) {
  let selectedId = initialEnvId || state.activeEnvId || '__globals__';

  const notifyAndRedraw = (body) => {
    onChanged?.();
    renderLayout(body);
  };

  const promptCreateEnv = async (groupId, body) => {
    const name = await matrixPrompt('Nombre del nuevo entorno:', 'QA', { title: 'Nuevo entorno' });
    if (!name || !name.trim()) return;
    const env = { id: createId('env'), name: name.trim(), groupId: groupId || '', values: [] };
    state.environments.push(env);
    state.activeEnvId = env.id;
    selectedId = env.id;
    saveState(true);
    notifyAndRedraw(body);
  };

  const renderLayout = (body) => {
    body.innerHTML = '';
    if (selectedId !== '__globals__' && !state.environments.some((e) => e.id === selectedId)) {
      selectedId = '__globals__';
    }

    const layout = document.createElement('div');
    layout.className = 'env-manager-layout';

    const treePane = document.createElement('div');
    treePane.className = 'env-tree-pane';

    const toolbar = document.createElement('div');
    toolbar.className = 'env-tree-toolbar';

    const btnNewGrp = document.createElement('button');
    btnNewGrp.className = 'btn btn-xs btn-primary';
    btnNewGrp.textContent = '+ Grupo';
    btnNewGrp.addEventListener('click', async () => {
      const name = await matrixPrompt('Nombre del grupo de entornos (ej. Proyecto, QA, Prod):', '', { title: 'Nuevo grupo de entornos' });
      if (createEnvGroup(name, '')) notifyAndRedraw(body);
    });

    const btnNewEnv = document.createElement('button');
    btnNewEnv.className = 'btn btn-xs';
    btnNewEnv.textContent = '+ Entorno';
    btnNewEnv.addEventListener('click', () => {
      const curEnv = state.environments.find((e) => e.id === selectedId);
      promptCreateEnv(curEnv?.groupId || '', body);
    });

    toolbar.append(btnNewGrp, btnNewEnv);
    treePane.appendChild(toolbar);

    const globalsRow = document.createElement('div');
    globalsRow.className = `tree-row ${selectedId === '__globals__' ? 'active' : ''}`;
    globalsRow.innerHTML = '<div class="tree-label"><span>🌐</span><span class="tree-name">Variables Globales</span></div>';
    globalsRow.addEventListener('click', () => { selectedId = '__globals__'; renderLayout(body); });
    treePane.appendChild(globalsRow);

    const validGroupIds = new Set(state.envGroups.map((g) => g.id));

    const buildEnvRow = (env) => {
      const isActive = state.activeEnvId === env.id;
      const row = document.createElement('div');
      row.className = `tree-row ${selectedId === env.id ? 'active' : ''}`;
      row.draggable = true;
      row.innerHTML = `
        <div class="tree-label">
          <span class="env-active-dot" title="${isActive ? 'Entorno activo' : 'Inactivo'}">${isActive ? '●' : '○'}</span>
          <span class="tree-name" title="${escapeHtml(env.name)}">${escapeHtml(env.name)}</span>
        </div>
      `;

      row.addEventListener('click', () => { selectedId = env.id; renderLayout(body); });
      row.addEventListener('dblclick', () => {
        state.activeEnvId = env.id;
        saveState(true);
        notifyAndRedraw(body);
        showToast(`Entorno "${env.name}" activado`);
      });
      row.addEventListener('dragstart', (e) => {
        dragData = { kind: 'env', id: env.id };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', env.id);
      });
      row.addEventListener('dragend', () => { dragData = null; });

      row.addEventListener('contextmenu', (e) => {
        const moveItems = getFlatEnvGroups().map(({ group, path }) => ({
          label: `Mover a: ${path}`,
          disabled: env.groupId === group.id,
          onClick: () => { if (moveEnvToGroup(env.id, group.id)) notifyAndRedraw(body); }
        }));
        showContextMenu(e, [
          {
            label: isActive ? 'Desactivar entorno' : 'Activar entorno',
            onClick: () => {
              state.activeEnvId = isActive ? '' : env.id;
              saveState(true);
              notifyAndRedraw(body);
            }
          },
          {
            label: 'Clonar entorno',
            onClick: async () => {
              const name = await matrixPrompt('Nombre para el entorno clonado:', `${env.name} - Copia`, { title: 'Clonar entorno' });
              if (!name || !name.trim()) return;
              const cloned = cloneEnvironment(env.id, name.trim());
              if (cloned) { selectedId = cloned.id; notifyAndRedraw(body); }
            }
          },
          {
            label: 'Renombrar',
            onClick: async () => {
              const name = await matrixPrompt('Nuevo nombre del entorno:', env.name, { title: 'Renombrar entorno' });
              if (!name || !name.trim()) return;
              env.name = name.trim();
              saveState(true);
              notifyAndRedraw(body);
            }
          },
          ...(moveItems.length || env.groupId ? [{ separator: true }] : []),
          ...moveItems,
          ...(env.groupId ? [{ label: 'Sacar del grupo (Sin grupo)', onClick: () => { if (moveEnvToGroup(env.id, '')) notifyAndRedraw(body); } }] : []),
          { separator: true },
          {
            label: 'Eliminar entorno',
            danger: true,
            onClick: async () => {
              const ok = await matrixConfirm(`¿Eliminar el entorno "${env.name}"?`, { title: 'Eliminar entorno', danger: true });
              if (!ok) return;
              state.environments = state.environments.filter((x) => x.id !== env.id);
              if (state.activeEnvId === env.id) state.activeEnvId = '';
              if (selectedId === env.id) selectedId = '__globals__';
              saveState(true);
              notifyAndRedraw(body);
            }
          }
        ]);
      });
      return row;
    };

    const renderGroupNodes = (parentEl, parentId) => {
      const groups = state.envGroups.filter((g) =>
        parentId ? g.parentId === parentId : (!g.parentId || !validGroupIds.has(g.parentId))
      );

      groups.forEach((grp) => {
        const block = document.createElement('div');
        block.className = 'tree-group';
        const isExpanded = grp.expanded !== false;
        const envs = state.environments.filter((e) => e.groupId === grp.id);

        const row = document.createElement('div');
        row.className = 'tree-row';
        row.draggable = true;
        row.innerHTML = `
          <div class="tree-label">
            <span>${isExpanded ? '▾' : '▸'}</span>
            <span class="tree-name" title="${escapeHtml(grp.name)}">📁 ${escapeHtml(grp.name)} (${envs.length})</span>
          </div>
          <div class="tree-actions">
            <button class="btn btn-xs" data-act="add-env" title="Nuevo entorno aquí">+</button>
          </div>
        `;

        row.addEventListener('click', (e) => {
          if (e.target.closest('[data-act="add-env"]')) {
            e.stopPropagation();
            promptCreateEnv(grp.id, body);
            return;
          }
          grp.expanded = !isExpanded;
          saveState();
          renderLayout(body);
        });

        row.addEventListener('dragstart', (e) => {
          dragData = { kind: 'grp', id: grp.id };
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', grp.id);
        });
        row.addEventListener('dragend', () => { dragData = null; });
        wireDropTarget(row, grp.id, () => notifyAndRedraw(body));

        row.addEventListener('contextmenu', (e) => {
          showContextMenu(e, [
            { label: '+ Nuevo entorno en este grupo', onClick: () => promptCreateEnv(grp.id, body) },
            {
              label: '+ Nuevo subgrupo',
              onClick: async () => {
                const name = await matrixPrompt('Nombre del subgrupo:', '', { title: 'Nuevo subgrupo' });
                if (createEnvGroup(name, grp.id)) { grp.expanded = true; notifyAndRedraw(body); }
              }
            },
            { separator: true },
            { label: 'Renombrar grupo', onClick: async () => { if (await renameEnvGroup(grp.id)) notifyAndRedraw(body); } },
            ...(grp.parentId ? [{ label: 'Mover al nivel raíz', onClick: () => { if (moveEnvGroupToParent(grp.id, '')) notifyAndRedraw(body); } }] : []),
            { separator: true },
            { label: 'Eliminar grupo', danger: true, onClick: async () => { if (await deleteEnvGroup(grp.id)) notifyAndRedraw(body); } }
          ]);
        });

        block.appendChild(row);
        if (isExpanded) {
          const children = document.createElement('div');
          children.className = 'tree-children';
          renderGroupNodes(children, grp.id);
          envs.forEach((env) => children.appendChild(buildEnvRow(env)));
          block.appendChild(children);
        }
        parentEl.appendChild(block);
      });
    };

    renderGroupNodes(treePane, '');

    const ungroupedBox = document.createElement('div');
    ungroupedBox.className = 'env-ungrouped-zone';
    ungroupedBox.innerHTML = '<div class="env-ungrouped-title">Sin grupo (arrastra aquí para desagrupar)</div>';
    wireDropTarget(ungroupedBox, '', () => notifyAndRedraw(body));

    const ungrouped = state.environments.filter((e) => !e.groupId || !validGroupIds.has(e.groupId));
    if (!ungrouped.length) {
      ungroupedBox.insertAdjacentHTML('beforeend', '<div class="empty-state" style="padding:6px">Ninguno</div>');
    } else {
      ungrouped.forEach((env) => ungroupedBox.appendChild(buildEnvRow(env)));
    }
    treePane.appendChild(ungroupedBox);

    const varsPane = document.createElement('div');
    varsPane.className = 'env-vars-pane';

    const activeEnv = state.environments.find((e) => e.id === selectedId);
    const header = document.createElement('div');
    header.className = 'env-vars-header';

    if (!activeEnv) {
      header.innerHTML = '<span class="env-vars-title">🌐 Variables Globales (siempre activas)</span>';
      varsPane.appendChild(header);
    } else {
      const title = document.createElement('span');
      title.className = 'env-vars-title';
      const gPath = activeEnv.groupId ? getEnvGroupPath(activeEnv.groupId) : '';
      title.textContent = gPath ? `[${gPath}] ${activeEnv.name}` : activeEnv.name;

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.gap = '6px';
      actions.style.flexWrap = 'wrap';

      const isCurrentActive = state.activeEnvId === activeEnv.id;
      const btnAct = document.createElement('button');
      btnAct.className = `btn btn-xs ${isCurrentActive ? 'active' : 'btn-primary'}`;
      btnAct.textContent = isCurrentActive ? '● Activo' : 'Activar';
      btnAct.addEventListener('click', () => {
        state.activeEnvId = isCurrentActive ? '' : activeEnv.id;
        saveState(true);
        notifyAndRedraw(body);
      });

      const btnClone = document.createElement('button');
      btnClone.className = 'btn btn-xs';
      btnClone.textContent = 'Clonar';
      btnClone.addEventListener('click', async () => {
        const name = await matrixPrompt('Nombre para el entorno clonado:', `${activeEnv.name} - Copia`, { title: 'Clonar entorno' });
        if (!name || !name.trim()) return;
        const cloned = cloneEnvironment(activeEnv.id, name.trim());
        if (cloned) {
          selectedId = cloned.id;
          notifyAndRedraw(body);
          showToast(`Entorno "${cloned.name}" clonado`);
        }
      });

      const btnExp = document.createElement('button');
      btnExp.className = 'btn btn-xs';
      btnExp.textContent = 'Exportar';
      btnExp.addEventListener('click', () => {
        const doc = exportEnvironmentToPostman(activeEnv);
        const safe = (activeEnv.name || 'environment').replace(/[^\w-]+/g, '_');
        downloadFile(`${safe}.postman_environment.json`, JSON.stringify(doc, null, 2));
        showToast(`Entorno "${activeEnv.name}" exportado`);
      });

      const btnDel = document.createElement('button');
      btnDel.className = 'btn btn-xs btn-danger';
      btnDel.textContent = 'Eliminar';
      btnDel.addEventListener('click', async () => {
        const ok = await matrixConfirm(`¿Eliminar el entorno "${activeEnv.name}"?`, { title: 'Eliminar entorno', danger: true });
        if (!ok) return;
        state.environments = state.environments.filter((e) => e.id !== activeEnv.id);
        if (state.activeEnvId === activeEnv.id) state.activeEnvId = '';
        selectedId = '__globals__';
        saveState(true);
        notifyAndRedraw(body);
      });

      actions.append(btnAct, btnClone, btnExp, btnDel);
      header.append(title, actions);
      varsPane.appendChild(header);

      const grpBar = document.createElement('div');
      grpBar.className = 'env-group-bar';
      grpBar.innerHTML = '<span>Grupo asignado:</span>';

      const grpSel = document.createElement('select');
      grpSel.className = 'input-select';
      grpSel.style.flex = '1';
      grpSel.innerHTML = '<option value="">Sin grupo</option>';
      getFlatEnvGroups().forEach(({ group, path }) => {
        const opt = document.createElement('option');
        opt.value = group.id;
        opt.textContent = path;
        grpSel.appendChild(opt);
      });
      grpSel.value = validGroupIds.has(activeEnv.groupId) ? activeEnv.groupId : '';
      grpSel.addEventListener('change', () => {
        moveEnvToGroup(activeEnv.id, grpSel.value);
        notifyAndRedraw(body);
      });

      grpBar.appendChild(grpSel);
      varsPane.appendChild(grpBar);
    }

    const tableWrap = document.createElement('div');
    tableWrap.className = 'env-modal-table';
    const targetList = activeEnv ? activeEnv.values : state.globals;
    renderKvTable(tableWrap, targetList, {
      keyPlaceholder: 'Nombre de variable (ej. base_url)',
      showPreview: false,
      onChange: () => { saveState(); onChanged?.(); }
    });
    varsPane.appendChild(tableWrap);

    layout.append(treePane, varsPane);
    body.appendChild(layout);
  };

  openModal(
    'Entornos y Grupos — Arrastra entornos entre grupos o usa clic derecho',
    renderLayout,
    [{ label: 'Listo', className: 'btn btn-primary', onClick: () => { saveState(true); onChanged?.(); closeModal(); } }],
    { sizeKey: 'environments', width: '980px', height: '620px', resizable: true }
  );
}
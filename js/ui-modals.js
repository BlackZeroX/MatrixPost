/**
 * MatrixPost — Modales Redimensionables (Import/Export, Entornos+Grupos, Clonar, Mover, Código)
 * Autor: Ortega Avila, Miguel Angel
 */

import {
  state,
  createId,
  createDefaultAuth,
  saveState,
  cloneDeep,
  cloneEnvironment,
  isDescendantNode,
  moveNodeToTarget
} from './state.js';
import {
  detectAndImportPostmanJson,
  exportCollectionToPostman,
  exportEnvironmentToPostman,
  parseCurlCommand,
  generateCurlSnippet,
  generateFetchSnippet
} from './postman-io.js';
import { buildPreparedRequest } from './http-client.js';
import { renderAuthForm, renderKvTable } from './ui-request.js';
import { downloadFile, copyToClipboard, showToast, escapeHtml } from './utils.js';

const AUTH_OPTIONS = [
  ['noauth', 'No Auth'],
  ['inherit', 'Inherit auth from parent'],
  ['apikey', 'API Key'],
  ['bearer', 'Bearer Token'],
  ['jwt', 'JWT Bearer'],
  ['basic', 'Basic Auth'],
  ['digest', 'Digest Auth'],
  ['oauth1', 'OAuth 1.0'],
  ['oauth2', 'OAuth 2.0'],
  ['hawk', 'Hawk Authentication'],
  ['awsv4', 'AWS Signature (SigV4)'],
  ['ntlm', 'NTLM Authentication'],
  ['akamai', 'Akamai EdgeGrid'],
  ['asap', 'ASAP (Atlassian)']
];

const modalSizes = {};
let activeSizeKey = null;
let btnMaximize = null;

export function initModals() {
  const overlay = document.getElementById('modal-overlay');
  const dialog = overlay.querySelector('.modal-dialog');
  const closeBtn = document.getElementById('btn-modal-close');

  if (!document.getElementById('btn-modal-max')) {
    const actions = document.createElement('div');
    actions.className = 'modal-header-actions';
    btnMaximize = document.createElement('button');
    btnMaximize.id = 'btn-modal-max';
    btnMaximize.type = 'button';
    btnMaximize.className = 'btn btn-xs';
    btnMaximize.title = 'Maximizar / Restaurar tamaño';
    btnMaximize.textContent = '⤢';
    btnMaximize.addEventListener('click', () => {
      dialog.classList.toggle('modal-maximized');
      btnMaximize.textContent = dialog.classList.contains('modal-maximized') ? '⤡' : '⤢';
    });
    closeBtn.parentNode.insertBefore(actions, closeBtn);
    actions.append(btnMaximize, closeBtn);
  }

  closeBtn.addEventListener('click', closeModal);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !overlay.classList.contains('hidden')) closeModal();
  });
}

export function openModal(title, renderBody, footerButtons = [], options = {}) {
  const overlay = document.getElementById('modal-overlay');
  const dialog = overlay.querySelector('.modal-dialog');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const footerEl = document.getElementById('modal-footer');

  const resizable = options.resizable !== false;
  activeSizeKey = options.sizeKey || null;

  dialog.classList.toggle('modal-resizable', resizable);
  dialog.classList.remove('modal-maximized');
  if (btnMaximize) btnMaximize.textContent = '⤢';

  const saved = activeSizeKey ? modalSizes[activeSizeKey] : null;
  dialog.style.width = saved?.width || options.width || '680px';
  dialog.style.height = saved?.height || options.height || 'auto';

  titleEl.textContent = title;
  bodyEl.innerHTML = '';
  footerEl.innerHTML = '';
  renderBody(bodyEl);

  footerButtons.forEach(({ label, className = 'btn', onClick }) => {
    const btn = document.createElement('button');
    btn.className = className;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    footerEl.appendChild(btn);
  });

  overlay.classList.remove('hidden');
}

export function closeModal() {
  const overlay = document.getElementById('modal-overlay');
  const dialog = overlay.querySelector('.modal-dialog');
  if (activeSizeKey && !dialog.classList.contains('modal-maximized')) {
    const rect = dialog.getBoundingClientRect();
    if (rect.width > 100 && rect.height > 100) {
      modalSizes[activeSizeKey] = { width: `${Math.round(rect.width)}px`, height: `${Math.round(rect.height)}px` };
    }
  }
  overlay.classList.add('hidden');
}

/* ---------- Modal: Importar Postman JSON / cURL ---------- */

export function openImportModal({ onImported, onImportCurl } = {}) {
  let mode = 'postman';
  let textAreaRef = null;

  openModal('Importar Colección, Entorno o cURL', (body) => {
    const tabs = document.createElement('div');
    tabs.className = 'modal-tabs';
    tabs.innerHTML = `
      <button class="btn btn-sm active" data-mode="postman">Postman JSON (v2.0 / v2.1 / Env)</button>
      <button class="btn btn-sm" data-mode="curl">Comando cURL</button>
    `;

    const fileRow = document.createElement('div');
    fileRow.className = 'binary-picker';
    fileRow.innerHTML = '<span>Subir archivo .json:</span>';
    const fileIn = document.createElement('input');
    fileIn.type = 'file';
    fileIn.accept = '.json,application/json';
    fileIn.addEventListener('change', async () => {
      const file = fileIn.files?.[0];
      if (!file) return;
      textAreaRef.value = await file.text();
      showToast(`Archivo "${file.name}" cargado`);
    });
    fileRow.appendChild(fileIn);

    textAreaRef = document.createElement('textarea');
    textAreaRef.className = 'code-area';
    textAreaRef.style.minHeight = '220px';
    textAreaRef.placeholder = 'Pega aquí el JSON exportado de Postman (Colección o Entorno)...';

    tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      mode = btn.dataset.mode;
      tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
      fileRow.classList.toggle('hidden', mode !== 'postman');
      textAreaRef.placeholder = mode === 'postman'
        ? 'Pega aquí el JSON exportado de Postman (Colección o Entorno)...'
        : "curl -X POST 'https://api.ejemplo.com/v1/login' -H 'Content-Type: application/json' -d '{\"user\":\"neo\"}'";
    });

    body.append(tabs, fileRow, textAreaRef);
  }, [
    { label: 'Cancelar', onClick: closeModal },
    {
      label: 'Importar',
      className: 'btn btn-primary',
      onClick: () => {
        const raw = (textAreaRef?.value || '').trim();
        if (!raw) return showToast('Pega el contenido o selecciona un archivo', 'warn');
        try {
          if (mode === 'curl') {
            const req = parseCurlCommand(raw);
            closeModal();
            onImportCurl?.(req);
            showToast('cURL importado en nueva pestaña');
            return;
          }
          const result = detectAndImportPostmanJson(raw);
          if (result.kind === 'collection') {
            state.collections.push(result.data);
            saveState(true);
            showToast(`Colección "${result.data.name}" importada`);
          } else {
            state.environments.push(result.data);
            state.activeEnvId = result.data.id;
            saveState(true);
            showToast(`Entorno "${result.data.name}" importado y activado`);
          }
          closeModal();
          onImported?.();
        } catch (err) {
          showToast(err.message || 'Error al importar', 'error');
        }
      }
    }
  ], { sizeKey: 'import', width: '740px', height: '500px' });
}

/* ---------- Modal: Exportar Colecciones / Entornos ---------- */

export function openExportModal() {
  openModal('Exportar a Postman JSON v2.1', (body) => {
    const colTitle = document.createElement('div');
    colTitle.className = 'auth-note';
    colTitle.textContent = 'Colecciones (formato Postman Collection v2.1):';
    body.appendChild(colTitle);

    if (!state.collections.length) {
      body.insertAdjacentHTML('beforeend', '<div class="empty-state">No hay colecciones para exportar.</div>');
    } else {
      state.collections.forEach((col) => {
        const row = document.createElement('div');
        row.className = 'tree-row';
        row.innerHTML = `<span class="tree-name">${escapeHtml(col.name)}</span>`;
        const btn = document.createElement('button');
        btn.className = 'btn btn-xs btn-primary';
        btn.textContent = 'Descargar JSON';
        btn.addEventListener('click', () => exportSingleCollection(col));
        row.appendChild(btn);
        body.appendChild(row);
      });
    }

    const envTitle = document.createElement('div');
    envTitle.className = 'auth-note';
    envTitle.style.marginTop = '8px';
    envTitle.textContent = 'Entornos (formato Postman Environment):';
    body.appendChild(envTitle);

    if (!state.environments.length) {
      body.insertAdjacentHTML('beforeend', '<div class="empty-state">No hay entornos para exportar.</div>');
    } else {
      state.environments.forEach((env) => {
        const grp = state.envGroups.find((g) => g.id === env.groupId);
        const label = grp ? `[${grp.name}] ${env.name}` : env.name;
        const row = document.createElement('div');
        row.className = 'tree-row';
        row.innerHTML = `<span class="tree-name">${escapeHtml(label)}</span>`;
        const btn = document.createElement('button');
        btn.className = 'btn btn-xs btn-primary';
        btn.textContent = 'Descargar JSON';
        btn.addEventListener('click', () => {
          const doc = exportEnvironmentToPostman(env);
          const safe = (env.name || 'environment').replace(/[^\w-]+/g, '_');
          downloadFile(`${safe}.postman_environment.json`, JSON.stringify(doc, null, 2));
          showToast(`Entorno "${env.name}" exportado`);
        });
        row.appendChild(btn);
        body.appendChild(row);
      });
    }
  }, [{ label: 'Cerrar', onClick: closeModal }], { sizeKey: 'export', width: '680px' });
}

export function exportSingleCollection(col) {
  const doc = exportCollectionToPostman(col);
  const safe = (col.name || 'collection').replace(/[^\w-]+/g, '_');
  downloadFile(`${safe}.postman_collection.json`, JSON.stringify(doc, null, 2));
  showToast(`Colección "${col.name}" exportada (Postman v2.1)`);
}

/* ---------- Helper: Poblar select de entornos con <optgroup> ---------- */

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
  const ungrouped = state.environments.filter((e) => !e.groupId || !validGroupIds.has(e.groupId));

  ungrouped.forEach((env) => {
    const opt = document.createElement('option');
    opt.value = env.id;
    opt.textContent = includeGlobals ? `Entorno: ${env.name}` : env.name;
    selectEl.appendChild(opt);
  });

  state.envGroups.forEach((grp) => {
    const envsInGrp = state.environments.filter((e) => e.groupId === grp.id);
    if (!envsInGrp.length) return;
    const og = document.createElement('optgroup');
    og.label = `▸ ${grp.name}`;
    envsInGrp.forEach((env) => {
      const opt = document.createElement('option');
      opt.value = env.id;
      opt.textContent = env.name;
      og.appendChild(opt);
    });
    selectEl.appendChild(og);
  });
}

/* ---------- Modal: Entornos, Clonado y Grupos de Entornos ---------- */

export function openEnvironmentsModal({ onChanged } = {}) {
  let selectedId = state.activeEnvId || '__globals__';

  const renderContent = (body) => {
    body.innerHTML = '';

    // Fila 1: Selector y acciones de entorno (Nuevo, Clonar, Renombrar, Eliminar)
    const bar = document.createElement('div');
    bar.style.display = 'flex';
    bar.style.gap = '6px';
    bar.style.flexWrap = 'wrap';

    const sel = document.createElement('select');
    sel.className = 'input-select';
    sel.style.flex = '1';
    populateEnvSelectOptions(sel, { includeGlobals: true });

    if (selectedId !== '__globals__' && !state.environments.some((e) => e.id === selectedId)) {
      selectedId = '__globals__';
    }
    sel.value = selectedId;
    sel.addEventListener('change', () => { selectedId = sel.value; renderContent(body); });

    const btnNew = document.createElement('button');
    btnNew.className = 'btn btn-sm btn-primary';
    btnNew.textContent = '+ Entorno';
    btnNew.addEventListener('click', () => {
      const name = prompt('Nombre del nuevo entorno:', 'QA');
      if (!name || !name.trim()) return;
      const curEnv = state.environments.find((e) => e.id === selectedId);
      const env = { id: createId('env'), name: name.trim(), groupId: curEnv?.groupId || '', values: [] };
      state.environments.push(env);
      state.activeEnvId = env.id;
      selectedId = env.id;
      saveState(true);
      onChanged?.();
      renderContent(body);
    });

    bar.append(sel, btnNew);

    const activeEnv = state.environments.find((e) => e.id === selectedId);
    if (activeEnv) {
      const btnClone = document.createElement('button');
      btnClone.className = 'btn btn-sm';
      btnClone.title = 'Clonar este entorno con todas sus variables';
      btnClone.textContent = 'Clonar';
      btnClone.addEventListener('click', () => {
        const name = prompt('Nombre para el entorno clonado:', `${activeEnv.name} - Copia`);
        if (!name || !name.trim()) return;
        const cloned = cloneEnvironment(activeEnv.id, name.trim());
        if (!cloned) return;
        selectedId = cloned.id;
        onChanged?.();
        renderContent(body);
        showToast(`Entorno "${cloned.name}" clonado (${cloned.values.length} variables)`);
      });

      const btnRen = document.createElement('button');
      btnRen.className = 'btn btn-sm';
      btnRen.textContent = 'Renombrar';
      btnRen.addEventListener('click', () => {
        const name = prompt('Nuevo nombre del entorno:', activeEnv.name);
        if (!name || !name.trim()) return;
        activeEnv.name = name.trim();
        saveState(true);
        onChanged?.();
        renderContent(body);
      });

      const btnDel = document.createElement('button');
      btnDel.className = 'btn btn-sm btn-danger';
      btnDel.textContent = 'Eliminar';
      btnDel.addEventListener('click', () => {
        if (!confirm(`¿Eliminar el entorno "${activeEnv.name}"?`)) return;
        state.environments = state.environments.filter((e) => e.id !== activeEnv.id);
        if (state.activeEnvId === activeEnv.id) state.activeEnvId = '';
        selectedId = '__globals__';
        saveState(true);
        onChanged?.();
        renderContent(body);
      });
      bar.append(btnClone, btnRen, btnDel);
    }
    body.appendChild(bar);

    // Fila 2: Gestión de Grupos de Entornos
    const grpBar = document.createElement('div');
    grpBar.className = 'env-group-bar';

    const grpLbl = document.createElement('span');
    grpLbl.textContent = activeEnv ? 'Grupo del entorno:' : 'Grupos de entornos:';
    grpBar.appendChild(grpLbl);

    const grpSel = document.createElement('select');
    grpSel.className = 'input-select';
    grpSel.style.minWidth = '180px';
    grpSel.innerHTML = `<option value="">${activeEnv ? 'Sin grupo' : 'Selecciona un grupo...'}</option>`;
    state.envGroups.forEach((g) => {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.name;
      grpSel.appendChild(opt);
    });
    if (activeEnv) {
      grpSel.value = state.envGroups.some((g) => g.id === activeEnv.groupId) ? activeEnv.groupId : '';
      grpSel.addEventListener('change', () => {
        activeEnv.groupId = grpSel.value;
        saveState(true);
        onChanged?.();
        renderContent(body);
      });
    }

    const btnAddGrp = document.createElement('button');
    btnAddGrp.className = 'btn btn-xs btn-primary';
    btnAddGrp.textContent = '+ Grupo';
    btnAddGrp.addEventListener('click', () => {
      const name = prompt('Nombre del nuevo grupo de entornos (ej. Proyecto A, QA, Prod):');
      if (!name || !name.trim()) return;
      const grp = { id: createId('egrp'), name: name.trim() };
      state.envGroups.push(grp);
      if (activeEnv) activeEnv.groupId = grp.id;
      saveState(true);
      onChanged?.();
      renderContent(body);
      showToast(`Grupo "${grp.name}" creado`);
    });

    const btnRenGrp = document.createElement('button');
    btnRenGrp.className = 'btn btn-xs';
    btnRenGrp.textContent = 'Renombrar Grupo';
    btnRenGrp.addEventListener('click', () => {
      const grp = state.envGroups.find((g) => g.id === grpSel.value);
      if (!grp) return showToast('Selecciona primero un grupo', 'warn');
      const name = prompt('Nuevo nombre del grupo:', grp.name);
      if (!name || !name.trim()) return;
      grp.name = name.trim();
      saveState(true);
      onChanged?.();
      renderContent(body);
    });

    const btnDelGrp = document.createElement('button');
    btnDelGrp.className = 'btn btn-xs btn-danger';
    btnDelGrp.textContent = 'Eliminar Grupo';
    btnDelGrp.addEventListener('click', () => {
      const grp = state.envGroups.find((g) => g.id === grpSel.value);
      if (!grp) return showToast('Selecciona primero un grupo', 'warn');
      if (!confirm(`¿Eliminar el grupo "${grp.name}"? Sus entornos pasarán a "Sin grupo".`)) return;
      state.envGroups = state.envGroups.filter((g) => g.id !== grp.id);
      state.environments.forEach((e) => { if (e.groupId === grp.id) e.groupId = ''; });
      saveState(true);
      onChanged?.();
      renderContent(body);
    });

    grpBar.append(grpSel, btnAddGrp, btnRenGrp, btnDelGrp);
    body.appendChild(grpBar);

    // Tabla de variables
    const tableWrap = document.createElement('div');
    tableWrap.className = 'env-modal-table';
    const targetList = activeEnv ? activeEnv.values : state.globals;
    renderKvTable(tableWrap, targetList, {
      keyPlaceholder: 'Nombre de variable (ej. base_url)',
      showPreview: false,
      onChange: () => { saveState(); onChanged?.(); }
    });
    body.appendChild(tableWrap);
  };

  openModal(
    'Entornos, Grupos y Variables ({{variable}})',
    renderContent,
    [{ label: 'Listo', className: 'btn btn-primary', onClick: () => { saveState(true); onChanged?.(); closeModal(); } }],
    { sizeKey: 'environments', width: '900px', height: '580px', resizable: true }
  );
}

/* ---------- Modal: Guardar Petición en Colección / Subgrupo ---------- */

export function openSaveRequestModal(tab, { onSaved } = {}) {
  let nameInput;
  let targetSelect;

  const destinations = [];
  const collectSubgroups = (items, colId, prefix) => {
    (items || []).forEach((item) => {
      if (item.type === 'folder') {
        destinations.push({ label: `${prefix} / ${item.name}`, colId, targetList: item.items });
        collectSubgroups(item.items, colId, `${prefix} / ${item.name}`);
      }
    });
  };
  state.collections.forEach((col) => {
    col.items = col.items || [];
    destinations.push({ label: col.name, colId: col.id, targetList: col.items });
    collectSubgroups(col.items, col.id, col.name);
  });

  openModal('Guardar Petición', (body) => {
    const rowName = document.createElement('div');
    rowName.className = 'auth-row';
    rowName.innerHTML = '<label>Nombre de petición</label>';
    nameInput = document.createElement('input');
    nameInput.className = 'input-text';
    nameInput.value = tab.request.name || tab.request.url || 'Nueva Petición';
    rowName.appendChild(nameInput);

    const rowDest = document.createElement('div');
    rowDest.className = 'auth-row';
    rowDest.innerHTML = '<label>Colección / Subgrupo</label>';
    targetSelect = document.createElement('select');
    targetSelect.className = 'input-select';

    if (!destinations.length) {
      targetSelect.innerHTML = '<option value="__new__">+ Crear colección "Mi Colección"</option>';
    } else {
      destinations.forEach((d, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = d.label;
        targetSelect.appendChild(opt);
      });
    }
    rowDest.appendChild(targetSelect);

    body.append(rowName, rowDest);
  }, [
    { label: 'Cancelar', onClick: closeModal },
    {
      label: 'Guardar',
      className: 'btn btn-primary',
      onClick: () => {
        const name = (nameInput.value || '').trim() || 'Nueva Petición';
        tab.request.name = name;
        const copy = cloneDeep(tab.request);
        copy.id = createId('req');
        copy.type = 'request';

        let colId;
        if (targetSelect.value === '__new__') {
          const newCol = {
            id: createId('col'),
            name: 'Mi Colección',
            description: '',
            expanded: true,
            auth: createDefaultAuth('noauth'),
            variables: [],
            items: [copy]
          };
          state.collections.push(newCol);
          colId = newCol.id;
        } else {
          const dest = destinations[Number(targetSelect.value)];
          dest.targetList.push(copy);
          colId = dest.colId;
        }

        tab.collectionId = colId;
        tab.requestId = copy.id;
        tab.request.id = copy.id;
        tab.dirty = false;
        saveState(true);
        closeModal();
        onSaved?.();
        showToast(`Petición "${name}" guardada`);
      }
    }
  ], { sizeKey: 'save', width: '580px' });
}

/* ---------- Modal: Mover Petición o Subgrupo ---------- */

export function openMoveNodeModal(node, { onMoved } = {}) {
  let destSelect;
  const targets = [];

  const walk = (items, prefix) => {
    (items || []).forEach((item) => {
      if (item.type !== 'folder') return;
      if (item.id === node.id || (node.type === 'folder' && isDescendantNode(node, item.id))) return;
      const path = `${prefix} / ${item.name}`;
      targets.push({ id: item.id, label: path });
      walk(item.items, path);
    });
  };

  state.collections.forEach((col) => {
    targets.push({ id: col.id, label: col.name });
    walk(col.items, col.name);
  });

  openModal(`Mover "${node.name}"`, (body) => {
    const row = document.createElement('div');
    row.className = 'auth-row';
    row.innerHTML = '<label>Destino (Colección / Subgrupo)</label>';
    destSelect = document.createElement('select');
    destSelect.className = 'input-select';
    targets.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.label;
      destSelect.appendChild(opt);
    });
    row.appendChild(destSelect);
    body.appendChild(row);
  }, [
    { label: 'Cancelar', onClick: closeModal },
    {
      label: 'Mover aquí',
      className: 'btn btn-primary',
      onClick: () => {
        if (!destSelect.value) return;
        const ok = moveNodeToTarget(node.id, destSelect.value);
        if (ok) {
          closeModal();
          onMoved?.();
          showToast(`"${node.name}" movido`);
        } else {
          showToast('No se puede mover a ese destino', 'warn');
        }
      }
    }
  ], { sizeKey: 'move', width: '560px' });
}

/* ---------- Modal: Auth y Variables de Colección / Subgrupo ---------- */

export function openContainerConfigModal(node, isCollection, { onChanged } = {}) {
  node.auth = { ...createDefaultAuth(node.auth?.type || 'noauth'), ...(node.auth || {}) };
  if (isCollection) node.variables = node.variables || [];

  openModal(`${isCollection ? 'Colección' : 'Subgrupo'}: ${node.name}`, (body) => {
    const authRow = document.createElement('div');
    authRow.className = 'auth-row';
    authRow.innerHTML = '<label>Auth heredable</label>';
    const sel = document.createElement('select');
    sel.className = 'input-select';
    AUTH_OPTIONS.forEach(([val, lbl]) => {
      if (isCollection && val === 'inherit') return;
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = lbl;
      sel.appendChild(opt);
    });
    sel.value = node.auth.type;
    authRow.appendChild(sel);

    const authContainer = document.createElement('div');
    authContainer.className = 'auth-fields';
    const redrawAuth = () => renderAuthForm(authContainer, node.auth, () => saveState(), isCollection ? node.id : null);

    sel.addEventListener('change', () => {
      node.auth.type = sel.value;
      saveState();
      redrawAuth();
      onChanged?.();
    });

    redrawAuth();
    body.append(authRow, authContainer);

    if (isCollection) {
      const note = document.createElement('div');
      note.className = 'auth-note';
      note.style.marginTop = '8px';
      note.textContent = 'Variables de colección (sobrescriben Globales, cedidas ante Entorno activo):';
      const varsWrap = document.createElement('div');
      varsWrap.className = 'env-modal-table';
      renderKvTable(varsWrap, node.variables, { keyPlaceholder: 'Variable', onChange: () => saveState() });
      body.append(note, varsWrap);
    }
  }, [
    { label: 'Guardar y Cerrar', className: 'btn btn-primary', onClick: () => { saveState(true); onChanged?.(); closeModal(); } }
  ], { sizeKey: 'container_cfg', width: '820px', height: '560px' });
}

/* ---------- Modal: Generador de Código (cURL / Fetch) ---------- */

export async function openCodeModal(tab) {
  let prepared;
  try {
    prepared = await buildPreparedRequest(tab);
  } catch (err) {
    showToast(err.message, 'warn');
    return;
  }

  let currentLang = 'curl';
  let areaRef = null;

  openModal('Generar Snippet de Código', (body) => {
    const tabs = document.createElement('div');
    tabs.className = 'modal-tabs';
    tabs.innerHTML = `
      <button class="btn btn-sm active" data-lang="curl">cURL</button>
      <button class="btn btn-sm" data-lang="fetch">JavaScript (fetch)</button>
    `;

    areaRef = document.createElement('textarea');
    areaRef.className = 'code-area';
    areaRef.readOnly = true;
    areaRef.style.minHeight = '240px';
    areaRef.value = generateCurlSnippet(prepared);

    tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      currentLang = btn.dataset.lang;
      tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
      areaRef.value = currentLang === 'curl' ? generateCurlSnippet(prepared) : generateFetchSnippet(prepared);
    });

    body.append(tabs, areaRef);
  }, [
    { label: 'Copiar', className: 'btn btn-primary', onClick: () => copyToClipboard(areaRef.value) },
    { label: 'Cerrar', onClick: closeModal }
  ], { sizeKey: 'code', width: '740px', height: '480px' });
}
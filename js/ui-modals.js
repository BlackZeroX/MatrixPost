/**
 * MatrixPost — Modales (Import/Export, Entornos, Guardar, Auth Contenedor, Código)
 * Autor: Ortega Avila, Miguel Angel
 */

import {
  state,
  createId,
  createDefaultAuth,
  saveState,
  cloneDeep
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

export function initModals() {
  const overlay = document.getElementById('modal-overlay');
  document.getElementById('btn-modal-close').addEventListener('click', closeModal);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !overlay.classList.contains('hidden')) closeModal();
  });
}

export function openModal(title, renderBody, footerButtons = []) {
  const overlay = document.getElementById('modal-overlay');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const footerEl = document.getElementById('modal-footer');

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
  document.getElementById('modal-overlay').classList.add('hidden');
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
  ]);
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
        const row = document.createElement('div');
        row.className = 'tree-row';
        row.innerHTML = `<span class="tree-name">${escapeHtml(env.name)}</span>`;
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
  }, [{ label: 'Cerrar', onClick: closeModal }]);
}

export function exportSingleCollection(col) {
  const doc = exportCollectionToPostman(col);
  const safe = (col.name || 'collection').replace(/[^\w-]+/g, '_');
  downloadFile(`${safe}.postman_collection.json`, JSON.stringify(doc, null, 2));
  showToast(`Colección "${col.name}" exportada (Postman v2.1)`);
}

/* ---------- Modal: Gestor de Entornos y Variables Globales ---------- */

export function openEnvironmentsModal({ onChanged } = {}) {
  let selectedId = state.activeEnvId || '__globals__';

  const renderContent = (body) => {
    body.innerHTML = '';

    const bar = document.createElement('div');
    bar.style.display = 'flex';
    bar.style.gap = '6px';
    bar.style.flexWrap = 'wrap';

    const sel = document.createElement('select');
    sel.className = 'input-select';
    sel.style.flex = '1';
    sel.innerHTML = '<option value="__globals__">Variables Globales (siempre activas)</option>';
    state.environments.forEach((env) => {
      const opt = document.createElement('option');
      opt.value = env.id;
      opt.textContent = `Entorno: ${env.name}`;
      sel.appendChild(opt);
    });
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
      const env = { id: createId('env'), name: name.trim(), values: [] };
      state.environments.push(env);
      state.activeEnvId = env.id;
      selectedId = env.id;
      saveState();
      onChanged?.();
      renderContent(body);
    });

    bar.append(sel, btnNew);

    const activeEnv = state.environments.find((e) => e.id === selectedId);
    if (activeEnv) {
      const btnDel = document.createElement('button');
      btnDel.className = 'btn btn-sm btn-danger';
      btnDel.textContent = 'Eliminar';
      btnDel.addEventListener('click', () => {
        if (!confirm(`¿Eliminar el entorno "${activeEnv.name}"?`)) return;
        state.environments = state.environments.filter((e) => e.id !== activeEnv.id);
        if (state.activeEnvId === activeEnv.id) state.activeEnvId = '';
        selectedId = '__globals__';
        saveState();
        onChanged?.();
        renderContent(body);
      });
      bar.appendChild(btnDel);
    }

    body.appendChild(bar);

    const tableWrap = document.createElement('div');
    const targetList = activeEnv ? activeEnv.values : state.globals;
    renderKvTable(tableWrap, targetList, {
      keyPlaceholder: 'Nombre de variable (ej. base_url)',
      onChange: () => { saveState(); onChanged?.(); }
    });
    body.appendChild(tableWrap);
  };

  openModal('Entornos y Variables ({{variable}})', renderContent, [
    { label: 'Listo', className: 'btn btn-primary', onClick: () => { saveState(true); onChanged?.(); closeModal(); } }
  ]);
}

/* ---------- Modal: Guardar Petición en Colección / Carpeta ---------- */

export function openSaveRequestModal(tab, { onSaved } = {}) {
  let nameInput;
  let targetSelect;

  const destinations = [];
  const collectFolders = (items, colId, prefix) => {
    (items || []).forEach((item) => {
      if (item.type === 'folder') {
        destinations.push({ label: `${prefix} / ${item.name}`, colId, targetList: item.items });
        collectFolders(item.items, colId, `${prefix} / ${item.name}`);
      }
    });
  };
  state.collections.forEach((col) => {
    col.items = col.items || [];
    destinations.push({ label: col.name, colId: col.id, targetList: col.items });
    collectFolders(col.items, col.id, col.name);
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
    rowDest.innerHTML = '<label>Colección / Carpeta</label>';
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
  ]);
}

/* ---------- Modal: Auth y Variables de Colección / Carpeta ---------- */

export function openContainerConfigModal(node, isCollection, { onChanged } = {}) {
  node.auth = { ...createDefaultAuth(node.auth?.type || 'noauth'), ...(node.auth || {}) };
  if (isCollection) node.variables = node.variables || [];

  openModal(`${isCollection ? 'Colección' : 'Carpeta'}: ${node.name}`, (body) => {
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
      renderKvTable(varsWrap, node.variables, { keyPlaceholder: 'Variable', onChange: () => saveState() });
      body.append(note, varsWrap);
    }
  }, [
    { label: 'Guardar y Cerrar', className: 'btn btn-primary', onClick: () => { saveState(true); onChanged?.(); closeModal(); } }
  ]);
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
  ]);
}
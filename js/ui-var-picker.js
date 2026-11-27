/**
 * MatrixPost — Selector, Autocompletado y Preview de Variables {{var}}
 * Autor: Ortega Avila, Miguel Angel
 */

import { state, getActiveTab, getVariablesMap } from './state.js';
import { interpolate, copyToClipboard } from './utils.js';

const DYNAMIC_VARS = [
  { key: '$guid', value: 'UUID v4 aleatorio', scope: 'Dinámica' },
  { key: '$timestamp', value: 'Unix epoch (segundos)', scope: 'Dinámica' },
  { key: '$isoTimestamp', value: 'Fecha ISO-8601', scope: 'Dinámica' },
  { key: '$randomInt', value: 'Entero 0 - 1000', scope: 'Dinámica' },
  { key: '$randomEmail', value: 'Correo aleatorio', scope: 'Dinámica' }
];

let popoverEl = null;
let currentState = null;

export function getAvailableVariables(collectionId = null) {
  const list = [];
  const seen = new Set();

  const pushUnique = (items, scope) => {
    (items || []).forEach((v) => {
      if (v && v.enabled !== false && v.key && !seen.has(v.key)) {
        seen.add(v.key);
        list.push({ key: v.key, value: String(v.value ?? ''), scope });
      }
    });
  };

  const env = state.environments.find((e) => e.id === state.activeEnvId);
  if (env) pushUnique(env.values, `Env: ${env.name}`);

  const colId = collectionId ?? getActiveTab()?.collectionId ?? null;
  if (colId) {
    const col = state.collections.find((c) => c.id === colId);
    if (col) pushUnique(col.variables, 'Colección');
  }

  pushUnique(state.globals, 'Global');
  DYNAMIC_VARS.forEach((d) => list.push(d));
  return list;
}

export function insertVarIntoInput(inputEl, varKey, replaceFromIndex = null) {
  if (!inputEl) return;
  const token = `{{${varKey}}}`;
  const val = inputEl.value || '';
  const start = replaceFromIndex !== null ? replaceFromIndex : (inputEl.selectionStart ?? val.length);
  const end = inputEl.selectionEnd ?? val.length;

  inputEl.value = val.slice(0, start) + token + val.slice(end);
  const nextPos = start + token.length;
  inputEl.focus();
  if (typeof inputEl.setSelectionRange === 'function') {
    inputEl.setSelectionRange(nextPos, nextPos);
  }
  inputEl.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Renderiza el preview seleccionable y copiable debajo de cualquier campo con {{var}}
 */
export function updateVarHint(inputEl, hintEl, collectionId = null) {
  if (!hintEl || !inputEl) return;
  const raw = inputEl.value || '';
  const matches = raw.match(/\{\{\s*([^}]+?)\s*\}\}/g);

  if (!matches) {
    hintEl.innerHTML = '';
    hintEl.classList.add('hidden');
    return;
  }

  const vars = getVariablesMap(collectionId ?? getActiveTab()?.collectionId ?? null);
  const resolved = interpolate(raw, vars);
  const unresolved = resolved.match(/\{\{\s*[^}]+\s*\}\}/g);
  const isMasked = inputEl.dataset.secret === '1' && inputEl.type === 'password';

  hintEl.classList.remove('hidden');
  hintEl.innerHTML = '';

  const box = document.createElement('div');
  box.className = `var-preview-box ${unresolved ? 'var-preview-warn' : 'var-preview-ok'}`;

  const content = document.createElement('div');
  content.className = 'var-preview-content';

  const status = document.createElement('span');
  status.className = 'var-preview-status';
  status.textContent = unresolved
    ? `Preview parcial — Sin definir: ${unresolved.join(', ')}`
    : 'Preview resuelto (selecciona o copia):';

  const textEl = document.createElement('code');
  textEl.className = 'var-preview-text';
  textEl.textContent = isMasked
    ? `•••••••• (${resolved.length} caracteres — pulsa "Ver" para mostrar)`
    : resolved;

  // Doble clic selecciona toda la cadena resuelta al instante
  textEl.addEventListener('dblclick', () => {
    const range = document.createRange();
    range.selectNodeContents(textEl);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });

  content.append(status, textEl);

  const btnCopy = document.createElement('button');
  btnCopy.type = 'button';
  btnCopy.className = 'btn btn-xs var-preview-copy';
  btnCopy.title = 'Copiar cadena resuelta';
  btnCopy.textContent = 'Copiar';
  btnCopy.addEventListener('click', () => copyToClipboard(resolved));

  box.append(content, btnCopy);
  hintEl.appendChild(box);
}

function ensurePopover() {
  if (popoverEl) return popoverEl;
  popoverEl = document.createElement('div');
  popoverEl.className = 'var-popover hidden';
  document.body.appendChild(popoverEl);

  document.addEventListener('mousedown', (e) => {
    if (popoverEl && !popoverEl.contains(e.target) && !e.target.closest('.btn-var-pick')) {
      closeVarPopover();
    }
  });
  window.addEventListener('resize', closeVarPopover);
  return popoverEl;
}

export function closeVarPopover() {
  if (popoverEl) popoverEl.classList.add('hidden');
  currentState = null;
}

function renderPopoverItems() {
  if (!currentState || !popoverEl) return;
  const { allVars, filter, activeIndex, inputEl, replaceFrom, showSearch } = currentState;
  const q = (filter || '').toLowerCase();
  const filtered = allVars.filter((v) => !q || v.key.toLowerCase().includes(q) || v.scope.toLowerCase().includes(q));
  currentState.filtered = filtered;
  currentState.activeIndex = Math.max(0, Math.min(activeIndex, filtered.length - 1));

  let listEl = popoverEl.querySelector('.var-popover-list');
  if (!listEl) {
    popoverEl.innerHTML = '';
    if (showSearch) {
      const search = document.createElement('input');
      search.type = 'search';
      search.className = 'input-text var-popover-search';
      search.placeholder = 'Filtrar variable...';
      search.value = filter;
      search.addEventListener('input', () => {
        currentState.filter = search.value;
        currentState.activeIndex = 0;
        renderPopoverItems();
      });
      search.addEventListener('keydown', handlePopoverKeydown);
      popoverEl.appendChild(search);
      setTimeout(() => search.focus(), 0);
    }
    listEl = document.createElement('div');
    listEl.className = 'var-popover-list';
    popoverEl.appendChild(listEl);
  }

  listEl.innerHTML = '';
  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'var-popover-empty';
    empty.textContent = 'Sin variables coincidentes. Crea una en "Entornos".';
    listEl.appendChild(empty);
    return;
  }

  filtered.forEach((v, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `var-popover-item${idx === currentState.activeIndex ? ' active' : ''}`;

    const top = document.createElement('div');
    top.className = 'var-popover-top';
    const nameEl = document.createElement('span');
    nameEl.className = 'var-popover-key';
    nameEl.textContent = `{{${v.key}}}`;
    const scopeEl = document.createElement('span');
    scopeEl.className = 'var-popover-scope';
    scopeEl.textContent = v.scope;
    top.append(nameEl, scopeEl);

    const valEl = document.createElement('div');
    valEl.className = 'var-popover-val';
    valEl.textContent = v.value.length > 48 ? `${v.value.slice(0, 48)}...` : (v.value || '(vacío)');

    btn.append(top, valEl);
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      insertVarIntoInput(inputEl, v.key, replaceFrom);
      closeVarPopover();
    });
    listEl.appendChild(btn);
  });
}

function positionPopover(anchorEl) {
  const rect = anchorEl.getBoundingClientRect();
  popoverEl.classList.remove('hidden');
  const popRect = popoverEl.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const top = spaceBelow >= Math.min(popRect.height, 220) + 12
    ? rect.bottom + 4
    : Math.max(8, rect.top - popRect.height - 4);
  const left = Math.min(rect.left, window.innerWidth - popRect.width - 10);

  popoverEl.style.top = `${Math.max(8, top)}px`;
  popoverEl.style.left = `${Math.max(8, left)}px`;
}

export function openVarPicker(anchorEl, inputEl, { collectionId = null, filter = '', replaceFrom = null, showSearch = true } = {}) {
  ensurePopover();
  popoverEl.innerHTML = '';
  currentState = {
    inputEl,
    allVars: getAvailableVariables(collectionId),
    filtered: [],
    filter,
    activeIndex: 0,
    replaceFrom,
    showSearch
  };
  renderPopoverItems();
  positionPopover(anchorEl);
}

function handlePopoverKeydown(e) {
  if (!currentState || !popoverEl || popoverEl.classList.contains('hidden')) return;
  const len = currentState.filtered.length;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeVarPopover();
  } else if (e.key === 'ArrowDown' && len) {
    e.preventDefault();
    currentState.activeIndex = (currentState.activeIndex + 1) % len;
    renderPopoverItems();
  } else if (e.key === 'ArrowUp' && len) {
    e.preventDefault();
    currentState.activeIndex = (currentState.activeIndex - 1 + len) % len;
    renderPopoverItems();
  } else if ((e.key === 'Enter' || e.key === 'Tab') && len) {
    e.preventDefault();
    const chosen = currentState.filtered[currentState.activeIndex];
    if (chosen) {
      insertVarIntoInput(currentState.inputEl, chosen.key, currentState.replaceFrom);
      closeVarPopover();
    }
  }
}

export function initVarPicker() {
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || el.classList?.contains('var-popover-search') || el.id === 'sidebar-search') return;
    const isEditable = (el.tagName === 'TEXTAREA')
      || (el.tagName === 'INPUT' && ['text', 'password', 'url', 'search'].includes(el.type));
    if (!isEditable) return;

    const pos = el.selectionStart ?? 0;
    const before = (el.value || '').slice(0, pos);
    const match = before.match(/\{\{([a-zA-Z0-9_$.-]*)$/);

    if (match) {
      const replaceFrom = pos - match[0].length;
      if (currentState && currentState.inputEl === el && !currentState.showSearch) {
        currentState.filter = match[1];
        currentState.replaceFrom = replaceFrom;
        renderPopoverItems();
        positionPopover(el);
      } else {
        openVarPicker(el, el, { filter: match[1], replaceFrom, showSearch: false });
      }
    } else if (currentState && currentState.inputEl === el && !currentState.showSearch) {
      closeVarPopover();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (currentState && !currentState.showSearch && e.target === currentState.inputEl) {
      handlePopoverKeydown(e);
    }
  });
}
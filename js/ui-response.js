/**
 * MatrixPost — Visor de Respuestas HTTP y Consola de Petición Enviada
 * Autor: Ortega Avila, Miguel Angel
 */

import { getActiveTab, saveState, upsertVariable } from './state.js';
import {
  escapeHtml,
  highlightJson,
  highlightXml,
  formatBytes,
  copyToClipboard,
  downloadFile,
  showToast
} from './utils.js';
import { showContextMenu } from './ui-context-menu.js';
import { matrixPrompt } from './ui-dialogs.js';

export function initResponseUI() {
  const subtabs = document.getElementById('res-subtabs');
  if (subtabs && !subtabs.querySelector('[data-restab="sent"]')) {
    const btnSent = document.createElement('button');
    btnSent.className = 'pane-tab';
    btnSent.dataset.restab = 'sent';
    btnSent.innerHTML = 'Enviado <span class="badge" id="badge-res-sent"></span>';
    subtabs.appendChild(btnSent);
  }

  document.querySelectorAll('#res-subtabs .pane-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = getActiveTab();
      if (!tab) return;
      tab.activeResTab = btn.dataset.restab;
      saveState();
      renderResponse();
    });
  });

  document.getElementById('btn-copy-res').addEventListener('click', copyFullResponse);
  document.getElementById('btn-download-res').addEventListener('click', downloadFullResponse);

  document.getElementById('res-content').addEventListener('contextmenu', (e) => {
    const tab = getActiveTab();
    const res = tab?.response;
    if (!res || res.error) return;

    const selectedText = window.getSelection()?.toString().trim() || '';
    const items = [];

    if (selectedText) {
      items.push(
        { label: 'Copiar selección', onClick: () => copyToClipboard(selectedText) },
        {
          label: 'Guardar selección como variable {{...}}',
          onClick: async () => {
            const name = await matrixPrompt(
              'Nombre de la variable (sin llaves):',
              'access_token',
              { title: 'Guardar variable' }
            );
            if (!name || !name.trim()) return;
            const clean = selectedText.replace(/^["']|["']$/g, '');
            upsertVariable(name.trim(), clean);
            showToast(`Variable {{${name.trim()}}} guardada`);
          }
        },
        { separator: true }
      );
    }

    items.push(
      { label: 'Copiar respuesta completa', onClick: copyFullResponse },
      { label: 'Descargar respuesta', onClick: downloadFullResponse },
      { separator: true },
      {
        label: tab.activeResTab === 'raw' ? 'Ver en modo Pretty' : 'Ver en modo Raw',
        onClick: () => {
          tab.activeResTab = tab.activeResTab === 'raw' ? 'pretty' : 'raw';
          saveState();
          renderResponse();
        }
      },
      {
        label: 'Ver Headers de respuesta',
        onClick: () => {
          tab.activeResTab = 'headers';
          saveState();
          renderResponse();
        }
      },
      {
        label: 'Inspeccionar petición enviada',
        onClick: () => {
          tab.activeResTab = 'sent';
          saveState();
          renderResponse();
        }
      }
    );

    showContextMenu(e, items);
  });
}

async function copyFullResponse() {
  const res = getActiveTab()?.response;
  if (!res || res.error) return showToast('No hay respuesta para copiar', 'warn');
  const text = res.json ? JSON.stringify(res.json, null, 2) : (res.text || '');
  await copyToClipboard(text);
}

function downloadFullResponse() {
  const tab = getActiveTab();
  const res = tab?.response;
  if (!res || res.error) return showToast('No hay respuesta para descargar', 'warn');
  const isJson = Boolean(res.json) || (res.contentType || '').includes('json');
  const ext = isJson ? 'json' : (res.contentType || '').includes('xml') ? 'xml' : (res.contentType || '').includes('html') ? 'html' : 'txt';
  const content = res.json ? JSON.stringify(res.json, null, 2) : (res.text || '');
  const safeName = (tab.request.name || 'response').replace(/[^\w-]+/g, '_');
  downloadFile(`${safeName}.${ext}`, content, res.contentType || 'text/plain');
  showToast(`Descargado ${safeName}.${ext}`);
}

export function renderResponseLoading() {
  const content = document.getElementById('res-content');
  const statusEl = document.getElementById('res-status');
  statusEl.className = 'meta-pill';
  statusEl.textContent = 'ENVIANDO...';
  content.innerHTML = '<div class="empty-state">[ TRANSMITIENDO PAQUETES EN LA MATRIX... ]</div>';
}

export function renderResponse() {
  const tab = getActiveTab();
  const res = tab?.response || null;
  const activeSub = tab?.activeResTab || 'pretty';

  document.querySelectorAll('#res-subtabs .pane-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.restab === activeSub);
  });

  const statusEl = document.getElementById('res-status');
  const timeEl = document.getElementById('res-time');
  const sizeEl = document.getElementById('res-size');
  const badgeHeaders = document.getElementById('badge-res-headers');
  const badgeTests = document.getElementById('badge-res-tests');
  const badgeSent = document.getElementById('badge-res-sent');
  const content = document.getElementById('res-content');

  if (!res) {
    statusEl.className = 'meta-pill';
    statusEl.textContent = '---';
    timeEl.textContent = '0 ms';
    sizeEl.textContent = '0 B';
    badgeHeaders.textContent = '';
    badgeTests.textContent = '';
    if (badgeSent) badgeSent.textContent = '';
    content.innerHTML = '<div class="empty-state">[ SISTEMA LISTO — PRESIONA ENVIAR PARA EJECUTAR LA PETICIÓN ]</div>';
    return;
  }

  if (res.error) {
    statusEl.className = 'meta-pill status-err';
    statusEl.textContent = res.aborted ? 'CANCELADO' : 'ERROR';
    timeEl.textContent = `${res.timeMs ?? 0} ms`;
    sizeEl.textContent = '0 B';
    badgeHeaders.textContent = '';
    badgeTests.textContent = '';
    if (badgeSent) badgeSent.textContent = '';
    content.innerHTML = `<div class="test-result test-fail"><strong>Error de red / ejecución:</strong><br/>${escapeHtml(res.message || 'Error desconocido')}</div>`;
    return;
  }

  const statusClass = res.status >= 500 ? 'status-5xx'
    : res.status >= 400 ? 'status-4xx'
    : res.status >= 300 ? 'status-3xx'
    : 'status-2xx';

  statusEl.className = `meta-pill ${statusClass}`;
  statusEl.textContent = `${res.status} ${res.statusText}`.trim();
  timeEl.textContent = `${res.timeMs} ms`;
  sizeEl.textContent = formatBytes(res.sizeBytes);

  const headerEntries = Object.entries(res.headers || {});
  badgeHeaders.textContent = headerEntries.length ? `(${headerEntries.length})` : '';

  const tests = res.testResults || [];
  badgeTests.textContent = tests.length ? `(${tests.filter((t) => t.passed).length}/${tests.length})` : '';
  if (badgeSent) badgeSent.textContent = res.sent?.dualAuthWarning ? '!' : '';

  content.innerHTML = '';

  if (res.sent?.dualAuthWarning && activeSub !== 'sent') {
    const warn = document.createElement('div');
    warn.className = 'test-result test-fail';
    warn.innerHTML = `<strong>Aviso de autenticación duplicada:</strong> ${escapeHtml(res.sent.dualAuthWarning)}`;
    content.appendChild(warn);
  }

  if (activeSub === 'pretty') renderPretty(content, res);
  else if (activeSub === 'raw') {
    const pre = document.createElement('pre');
    pre.className = 'res-pre';
    pre.textContent = res.text || '';
    content.appendChild(pre);
  } else if (activeSub === 'preview') renderPreview(content, res);
  else if (activeSub === 'headers') renderHeadersTable(content, headerEntries);
  else if (activeSub === 'tests') renderTestsAndExtractions(content, tests, res.extracted || []);
  else if (activeSub === 'sent') renderSentRequest(content, res.sent);
}

function renderSentRequest(container, sent) {
  if (!sent) {
    container.innerHTML = '<div class="empty-state">Sin detalles de petición enviada.</div>';
    return;
  }

  if (sent.dualAuthWarning) {
    const warn = document.createElement('div');
    warn.className = 'test-result test-fail';
    warn.innerHTML = `<strong>Conflicto detectado:</strong> ${escapeHtml(sent.dualAuthWarning)}`;
    container.appendChild(warn);
  }

  const meta = document.createElement('div');
  meta.className = 'auth-note';
  meta.innerHTML = `<strong>${escapeHtml(sent.method)}</strong> ${escapeHtml(sent.url)}<br/>Origen de Auth: <strong>${escapeHtml(sent.authSource || 'Ninguna')}</strong>`;
  container.appendChild(meta);

  const hTitle = document.createElement('div');
  hTitle.style.margin = '10px 0 4px';
  hTitle.style.color = 'var(--matrix-green)';
  hTitle.textContent = 'Headers enviados:';
  container.appendChild(hTitle);
  renderHeadersTable(container, Object.entries(sent.headers || {}));

  const bTitle = document.createElement('div');
  bTitle.style.margin = '10px 0 4px';
  bTitle.style.color = 'var(--matrix-green)';
  bTitle.textContent = 'Body enviado:';
  container.appendChild(bTitle);

  const pre = document.createElement('pre');
  pre.className = 'res-pre';
  pre.textContent = sent.bodyText || '(sin body)';
  container.appendChild(pre);
}

function renderPretty(container, res) {
  const pre = document.createElement('pre');
  pre.className = 'res-pre';

  if (res.json !== null) {
    pre.innerHTML = highlightJson(JSON.stringify(res.json, null, 2));
  } else if ((res.contentType || '').includes('xml') || (res.contentType || '').includes('html') || /^\s*</.test(res.text || '')) {
    pre.innerHTML = highlightXml(formatXml(res.text || ''));
  } else {
    pre.textContent = res.text || '(Respuesta vacía)';
  }
  container.appendChild(pre);
}

function renderPreview(container, res) {
  const ct = res.contentType || '';
  if (ct.includes('image/svg')) {
    const iframe = document.createElement('iframe');
    iframe.className = 'res-iframe';
    iframe.sandbox = '';
    iframe.srcdoc = res.text || '';
    container.appendChild(iframe);
    return;
  }

  if (ct.includes('html') || /^\s*<!doctype|^\s*<html/i.test(res.text || '')) {
    const iframe = document.createElement('iframe');
    iframe.className = 'res-iframe';
    iframe.sandbox = 'allow-same-origin';
    iframe.srcdoc = res.text || '';
    container.appendChild(iframe);
    return;
  }

  const note = document.createElement('div');
  note.className = 'auth-note';
  note.textContent = 'Vista previa visual disponible para respuestas HTML o SVG. Mostrando contenido plano:';
  const pre = document.createElement('pre');
  pre.className = 'res-pre';
  pre.style.marginTop = '8px';
  pre.textContent = res.json ? JSON.stringify(res.json, null, 2) : (res.text || '');
  container.append(note, pre);
}

function renderHeadersTable(container, entries) {
  if (!entries.length) {
    container.insertAdjacentHTML('beforeend', '<div class="empty-state">No hay encabezados.</div>');
    return;
  }
  const table = document.createElement('table');
  table.className = 'res-table';
  table.innerHTML = '<thead><tr><th>Header</th><th>Valor</th></tr></thead>';
  const tbody = document.createElement('tbody');
  entries.forEach(([k, v]) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td>`;
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  container.appendChild(table);
}

function renderTestsAndExtractions(container, tests, extracted) {
  if (!tests.length && !extracted.length) {
    container.innerHTML = '<div class="empty-state">Sin aserciones ni extracciones configuradas para esta petición.</div>';
    return;
  }

  tests.forEach((t) => {
    const div = document.createElement('div');
    div.className = `test-result ${t.passed ? 'test-pass' : 'test-fail'}`;
    div.innerHTML = `<strong>${t.passed ? 'PASS' : 'FAIL'}</strong> — ${escapeHtml(t.label)} <span style="color:var(--text-muted)">(actual: ${escapeHtml(t.actual)})</span>`;
    container.appendChild(div);
  });

  if (extracted.length) {
    const header = document.createElement('div');
    header.className = 'auth-note';
    header.style.marginTop = '10px';
    header.textContent = 'Variables extraídas y guardadas automáticamente:';
    container.appendChild(header);

    extracted.forEach((ex) => {
      const div = document.createElement('div');
      div.className = 'test-result test-pass';
      div.style.marginTop = '6px';
      div.innerHTML = `<strong>{{${escapeHtml(ex.varName)}}}</strong> = ${escapeHtml(ex.value)}`;
      container.appendChild(div);
    });
  }
}

function formatXml(xml) {
  let formatted = '';
  let indent = 0;
  xml.replace(/(>)(<)(\/*)/g, '$1\n$2$3').split('\n').forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (/^<\/\w/.test(trimmed)) indent = Math.max(indent - 1, 0);
    formatted += `${'  '.repeat(indent)}${trimmed}\n`;
    if (/^<\w[^>]*[^\/]>$/.test(trimmed) && !/<\/\w+>$/.test(trimmed)) indent++;
  });
  return formatted.trim();
}
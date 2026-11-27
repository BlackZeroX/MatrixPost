/**
 * MatrixPost — Cliente HTTP, Tests y Extracción de Variables
 * Autor: Ortega Avila, Miguel Angel
 */

import { getVariablesMap, resolveEffectiveAuth, runtimeFiles, upsertVariable, addToHistory } from './state.js';
import { interpolate, interpolateObject, buildUrlWithParams, getByJsonPath } from './utils.js';
import { applyAuth, parseDigestChallenge, buildDigestHeader } from './auth-engine.js';

let activeController = null;

export function cancelActiveRequest() {
  if (activeController) {
    activeController.abort();
    activeController = null;
  }
}

function normalizeUrlScheme(rawUrl) {
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  const isLocal = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(rawUrl);
  return `${isLocal ? 'http' : 'https'}://${rawUrl}`;
}

async function syncProtectedHeaders(headers) {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
  try {
    await chrome.runtime.sendMessage({ type: 'SYNC_NET_HEADERS', headers });
  } catch {
    /* continuar con fetch estándar */
  }
}

function dedupeHeadersCaseInsensitive(headersObj) {
  const clean = {};
  const seen = new Map();
  Object.entries(headersObj || {}).forEach(([k, v]) => {
    const lk = k.toLowerCase();
    if (seen.has(lk)) delete clean[seen.get(lk)];
    seen.set(lk, k);
    clean[k] = v;
  });
  return clean;
}

/** Prepara URL final, headers, body y auth interpolados */
export async function buildPreparedRequest(tab) {
  const req = tab.request;
  const vars = getVariablesMap(tab.collectionId);
  const method = (req.method || 'GET').toUpperCase();

  // 1. URL + Query params
  const interpolatedParams = (req.params || []).map((p) => ({
    ...p,
    key: interpolate(p.key || '', vars),
    value: interpolate(p.value || '', vars)
  }));
  let rawUrl = interpolate(req.url || '', vars).trim();
  if (!rawUrl) throw new Error('Ingresa una URL válida antes de enviar.');

  const unresolved = rawUrl.match(/\{\{[^}]+\}\}/g);
  if (unresolved) {
    throw new Error(`Variables sin definir en la URL: ${unresolved.join(', ')}. Selecciona o configura un entorno.`);
  }

  rawUrl = normalizeUrlScheme(rawUrl);
  let url = interpolatedParams.length ? buildUrlWithParams(rawUrl, interpolatedParams) : rawUrl;

  // 2. Headers habilitados
  const headers = {};
  (req.headers || []).forEach((h) => {
    if (h.enabled !== false && h.key && h.key.trim()) {
      headers[interpolate(h.key.trim(), vars)] = interpolate(h.value ?? '', vars);
    }
  });
  const hasHeader = (name) => Object.keys(headers).some((k) => k.toLowerCase() === name.toLowerCase());
  const manualAuthHeader = hasHeader('authorization');

  // 3. Body
  let body = undefined;
  let bodyText = '';
  let bodyHasCredentials = false;
  const mode = req.body?.mode || 'none';
  const canHaveBody = !['GET', 'HEAD'].includes(method);

  if (canHaveBody && mode !== 'none') {
    if (mode === 'raw') {
      bodyText = interpolate(req.body.raw || '', vars);
      body = bodyText;
      bodyHasCredentials = /\b(client_secret|client_assertion)\b/i.test(bodyText);
      if (!hasHeader('content-type')) {
        const mimeMap = {
          json: 'application/json',
          xml: 'application/xml',
          html: 'text/html',
          javascript: 'application/javascript',
          text: 'text/plain'
        };
        headers['Content-Type'] = mimeMap[req.body.rawLang] || 'text/plain';
      }
    } else if (mode === 'urlencoded') {
      const usp = new URLSearchParams();
      (req.body.urlencoded || []).forEach((item) => {
        if (item.enabled !== false && item.key) {
          const k = interpolate(item.key, vars);
          const v = interpolate(item.value ?? '', vars);
          if (/^(client_id|client_secret|client_assertion)$/i.test(k.trim())) bodyHasCredentials = true;
          usp.append(k, v);
        }
      });
      bodyText = usp.toString();
      body = bodyText;
      if (!hasHeader('content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (mode === 'formdata') {
      const fd = new FormData();
      const previewLines = [];
      const tabFiles = runtimeFiles.get(tab.tabId)?.formdata || {};
      (req.body.formdata || []).forEach((item, idx) => {
        if (item.enabled === false || !item.key) return;
        const k = interpolate(item.key, vars);
        if (/^(client_id|client_secret|client_assertion)$/i.test(k.trim())) bodyHasCredentials = true;
        if (item.type === 'file') {
          const file = tabFiles[idx];
          if (file) {
            fd.append(k, file, file.name);
            previewLines.push(`${k}=[archivo: ${file.name}]`);
          }
        } else {
          const v = interpolate(item.value ?? '', vars);
          fd.append(k, v);
          previewLines.push(`${k}=${v}`);
        }
      });
      body = fd;
      bodyText = previewLines.join('\n');
    } else if (mode === 'graphql') {
      const query = interpolate(req.body.graphql?.query || '', vars);
      let variables = {};
      const varsRaw = interpolate(req.body.graphql?.variables || '', vars).trim();
      if (varsRaw) {
        try { variables = JSON.parse(varsRaw); } catch { throw new Error('Variables GraphQL no son un JSON válido.'); }
      }
      bodyText = JSON.stringify({ query, variables });
      body = bodyText;
      if (!hasHeader('content-type')) headers['Content-Type'] = 'application/json';
    } else if (mode === 'binary') {
      const binFile = runtimeFiles.get(tab.tabId)?.binary;
      if (!binFile) throw new Error('Selecciona un archivo en la pestaña Body (binary).');
      body = binFile;
      bodyText = `[binario: ${binFile.name} (${binFile.size} B)]`;
      if (!hasHeader('content-type')) headers['Content-Type'] = binFile.type || 'application/octet-stream';
    }
  }

  // 4. Autenticación efectiva (propia o heredada) y deduplicación de headers
  const isInherited = (req.auth?.type || 'noauth') === 'inherit';
  const rawAuth = resolveEffectiveAuth(tab);
  const auth = interpolateObject(rawAuth, vars);
  const authApplied = await applyAuth(auth, { url, method, headers: { ...headers }, bodyText });
  const finalHeaders = dedupeHeadersCaseInsensitive(authApplied.headers);

  const hasFinalAuthHeader = Object.keys(finalHeaders).some((k) => k.toLowerCase() === 'authorization');
  let authSource = 'Ninguna';
  if (auth.type !== 'noauth' && auth.type !== 'inherit') {
    authSource = isInherited ? `Heredada (${auth.type})` : `Pestaña Auth (${auth.type})`;
  } else if (manualAuthHeader) {
    authSource = 'Pestaña Headers (manual)';
  }

  const dualAuthWarning = hasFinalAuthHeader && bodyHasCredentials
    ? `Se envió header Authorization (${authSource}) y credenciales en el Body al mismo tiempo. Cambia Auth a "No Auth" o quita client_id/client_secret del Body.`
    : '';

  return {
    method,
    url: authApplied.url,
    headers: finalHeaders,
    body,
    bodyText,
    auth,
    authSource,
    dualAuthWarning
  };
}

/** Ejecuta la petición, evalúa tests y extrae variables */
export async function executeRequest(tab) {
  cancelActiveRequest();
  activeController = new AbortController();

  const prepared = await buildPreparedRequest(tab);
  await syncProtectedHeaders(prepared.headers);

  const sent = {
    method: prepared.method,
    url: prepared.url,
    headers: prepared.headers,
    bodyText: prepared.bodyText,
    authSource: prepared.authSource,
    dualAuthWarning: prepared.dualAuthWarning
  };

  const start = performance.now();
  const doFetch = (extraHeaders = {}) => fetch(prepared.url, {
    method: prepared.method,
    headers: dedupeHeadersCaseInsensitive({ ...prepared.headers, ...extraHeaders }),
    body: prepared.body,
    credentials: 'omit',
    signal: activeController.signal
  });

  let res;
  try {
    res = await doFetch();

    // Manejo automático de reto 401 para Digest Auth
    if (res.status === 401 && prepared.auth?.type === 'digest') {
      const wwwAuth = res.headers.get('www-authenticate') || '';
      if (/digest/i.test(wwwAuth)) {
        const challenge = parseDigestChallenge(wwwAuth);
        const u = new URL(prepared.url);
        const digestHeader = await buildDigestHeader(
          prepared.auth.digest || {},
          challenge,
          prepared.method,
          `${u.pathname}${u.search}`
        );
        sent.headers = dedupeHeadersCaseInsensitive({ ...sent.headers, Authorization: digestHeader });
        res = await doFetch({ Authorization: digestHeader });
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    const isHttps = prepared.url.startsWith('https://');
    const hint = isHttps
      ? ' Posibles causas: certificado SSL autofirmado (abre el dominio en otra pestaña y acepta el certificado), TLS/VPN bloqueado o servicio caído. Revisa F12 → Network para ver el código net::ERR_*.'
      : ' Posibles causas: servidor apagado, puerto incorrecto o bloqueo de red/VPN. Revisa F12 → Network para ver el código net::ERR_*.';
    throw new Error(`${err.message || 'Failed to fetch'} [${prepared.method} ${prepared.url}].${hint}`);
  } finally {
    activeController = null;
  }

  const timeMs = Math.round(performance.now() - start);
  const resHeaders = {};
  res.headers.forEach((v, k) => { resHeaders[k] = v; });

  const contentType = (resHeaders['content-type'] || '').toLowerCase();
  const buffer = await res.arrayBuffer();
  const sizeBytes = buffer.byteLength;
  const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);

  let json = null;
  if (contentType.includes('json') || /^\s*[\[{]/.test(text)) {
    try { json = JSON.parse(text); } catch { /* no es JSON válido */ }
  }

  const result = {
    status: res.status,
    statusText: res.statusText || '',
    ok: res.ok,
    timeMs,
    sizeBytes,
    contentType,
    headers: resHeaders,
    text,
    json,
    finalUrl: res.url || prepared.url,
    sent,
    testResults: [],
    extracted: []
  };

  result.testResults = evaluateTests(tab.request.tests || [], result);
  result.extracted = runExtractions(tab.request.extractions || [], result);

  addToHistory(tab.request, { status: res.status, timeMs, sizeBytes });
  return result;
}

function evaluateTests(tests, res) {
  return tests
    .filter((t) => t.enabled !== false)
    .map((t) => {
      let actual;
      const target = t.target || 'status';
      if (target === 'status') actual = res.status;
      else if (target === 'time') actual = res.timeMs;
      else if (target === 'body') actual = res.text;
      else if (target === 'header') {
        const foundKey = Object.keys(res.headers).find((k) => k.toLowerCase() === (t.expression || '').toLowerCase());
        actual = foundKey ? res.headers[foundKey] : undefined;
      } else if (target === 'json_path') {
        actual = res.json ? getByJsonPath(res.json, t.expression) : undefined;
      }

      const op = t.operator || 'eq';
      const expected = t.expected ?? '';
      let passed = false;

      if (op === 'exists') passed = actual !== undefined && actual !== null && actual !== '';
      else if (op === 'eq') passed = String(actual) === String(expected);
      else if (op === 'neq') passed = String(actual) !== String(expected);
      else if (op === 'contains') passed = String(actual ?? '').includes(String(expected));
      else if (op === 'lt') passed = Number(actual) < Number(expected);
      else if (op === 'gt') passed = Number(actual) > Number(expected);

      const label = `${target}${t.expression ? ` (${t.expression})` : ''} ${op} ${op === 'exists' ? '' : expected}`;
      return { passed, label, actual: actual === undefined ? 'undefined' : String(actual) };
    });
}

function runExtractions(rules, res) {
  const applied = [];
  rules
    .filter((r) => r.enabled !== false && r.varName)
    .forEach((r) => {
      let value;
      if (r.source === 'json_path' && res.json) {
        value = getByJsonPath(res.json, r.expression);
      } else if (r.source === 'header') {
        const key = Object.keys(res.headers).find((k) => k.toLowerCase() === (r.expression || '').toLowerCase());
        value = key ? res.headers[key] : undefined;
      } else if (r.source === 'regex' && r.expression) {
        try {
          const match = new RegExp(r.expression).exec(res.text);
          value = match ? (match[1] ?? match[0]) : undefined;
        } catch { value = undefined; }
      }

      if (value !== undefined && value !== null) {
        const strVal = typeof value === 'object' ? JSON.stringify(value) : String(value);
        upsertVariable(r.varName.trim(), strVal);
        applied.push({ varName: r.varName.trim(), value: strVal });
      }
    });
  return applied;
}
/**
 * MatrixPost — Importador / Exportador Postman JSON v2.0 / v2.1 y cURL
 * Autor: Ortega Avila, Miguel Angel
 */

import { createId, createDefaultAuth, createEmptyRequest } from './state.js';
import { parseQueryFromUrl } from './utils.js';

const POSTMAN_SCHEMA_V21 = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

/* ---------- Mapeo de Autenticación Postman <-> MatrixPost ---------- */

function authEntriesToObj(entries) {
  if (!entries) return {};
  if (!Array.isArray(entries)) return { ...entries };
  const out = {};
  entries.forEach((e) => { if (e && e.key) out[e.key] = e.value; });
  return out;
}

function objToAuthEntries(obj = {}) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([key, value]) => ({
      key,
      value,
      type: typeof value === 'boolean' ? 'boolean' : 'string'
    }));
}

export function importPostmanAuth(pmAuth) {
  if (!pmAuth || !pmAuth.type) return createDefaultAuth('inherit');
  const rawType = pmAuth.type === 'edgegrid' ? 'akamai' : pmAuth.type;
  const auth = createDefaultAuth(rawType);
  if (rawType === 'noauth' || rawType === 'inherit') return auth;

  const srcKey = pmAuth.type;
  const data = authEntriesToObj(pmAuth[srcKey]);
  if (auth[rawType]) {
    if (rawType === 'oauth2') {
      Object.assign(auth.oauth2, {
        ...data,
        accessToken: data.accessToken ?? data.token ?? '',
        tokenUrl: data.accessTokenUrl ?? data.tokenUrl ?? '',
        authUrl: data.authUrl ?? '',
        clientAuth: data.client_authentication === 'header' ? 'header' : (data.clientAuth || 'body'),
        addTokenTo: data.addTokenTo || 'header'
      });
    } else if (rawType === 'akamai') {
      Object.assign(auth.akamai, {
        accessToken: data.accessToken ?? '',
        clientToken: data.clientToken ?? '',
        clientSecret: data.clientSecret ?? '',
        baseURL: data.baseURL ?? '',
        headersToSign: data.headersToSign ?? ''
      });
    } else {
      Object.assign(auth[rawType], data);
    }
  }
  return auth;
}

export function exportPostmanAuth(auth) {
  if (!auth || !auth.type || auth.type === 'inherit') return undefined;
  if (auth.type === 'noauth') return { type: 'noauth' };

  const pmType = auth.type === 'akamai' ? 'edgegrid' : auth.type;
  const cfg = { ...(auth[auth.type] || {}) };
  if (auth.type === 'oauth2') {
    cfg.accessTokenUrl = cfg.tokenUrl;
    cfg.client_authentication = cfg.clientAuth;
  }
  return { type: pmType, [pmType]: objToAuthEntries(cfg) };
}

/* ---------- Importar Colecciones y Entornos Postman ---------- */

function parsePostmanUrl(pmUrl) {
  if (!pmUrl) return { url: '', params: [] };
  if (typeof pmUrl === 'string') return { url: pmUrl, params: parseQueryFromUrl(pmUrl) };

  let raw = pmUrl.raw || '';
  if (!raw && pmUrl.host) {
    const proto = pmUrl.protocol ? `${pmUrl.protocol}://` : 'https://';
    const host = Array.isArray(pmUrl.host) ? pmUrl.host.join('.') : pmUrl.host;
    const port = pmUrl.port ? `:${pmUrl.port}` : '';
    const path = Array.isArray(pmUrl.path) ? `/${pmUrl.path.join('/')}` : (pmUrl.path || '');
    raw = `${proto}${host}${port}${path}`;
  }

  const params = Array.isArray(pmUrl.query)
    ? pmUrl.query.map((q) => ({
        key: q.key || '',
        value: q.value ?? '',
        description: q.description || '',
        enabled: !q.disabled
      }))
    : parseQueryFromUrl(raw);

  return { url: raw, params };
}

function parsePostmanBody(pmBody) {
  const base = createEmptyRequest().body;
  if (!pmBody || !pmBody.mode) return base;
  base.mode = pmBody.mode === 'file' ? 'binary' : pmBody.mode;

  if (pmBody.mode === 'raw') {
    base.raw = pmBody.raw || '';
    base.rawLang = pmBody.options?.raw?.language || 'json';
  } else if (pmBody.mode === 'urlencoded') {
    base.urlencoded = (pmBody.urlencoded || []).map((u) => ({
      key: u.key || '', value: u.value ?? '', description: u.description || '', enabled: !u.disabled
    }));
  } else if (pmBody.mode === 'formdata') {
    base.formdata = (pmBody.formdata || []).map((f) => ({
      key: f.key || '',
      value: f.type === 'file' ? (f.src || '') : (f.value ?? ''),
      type: f.type === 'file' ? 'file' : 'text',
      description: f.description || '',
      enabled: !f.disabled
    }));
  } else if (pmBody.mode === 'graphql') {
    base.graphql = {
      query: pmBody.graphql?.query || '',
      variables: pmBody.graphql?.variables || '{}'
    };
  }
  return base;
}

function importPostmanItems(items = []) {
  return items.map((entry) => {
    if (Array.isArray(entry.item)) {
      return {
        id: createId('fld'),
        type: 'folder',
        name: entry.name || 'Carpeta',
        expanded: true,
        auth: entry.auth ? importPostmanAuth(entry.auth) : createDefaultAuth('inherit'),
        items: importPostmanItems(entry.item)
      };
    }

    const req = entry.request || {};
    const { url, params } = parsePostmanUrl(req.url);
    const headers = Array.isArray(req.header)
      ? req.header.map((h) => ({
          key: h.key || '', value: h.value ?? '', description: h.description || '', enabled: !h.disabled
        }))
      : [];

    return createEmptyRequest({
      id: createId('req'),
      name: entry.name || url || 'Petición',
      method: (req.method || 'GET').toUpperCase(),
      url,
      params,
      headers,
      auth: req.auth ? importPostmanAuth(req.auth) : createDefaultAuth('inherit'),
      body: parsePostmanBody(req.body)
    });
  });
}

export function detectAndImportPostmanJson(jsonText) {
  const data = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;

  // Entorno Postman
  if (data._postman_variable_scope === 'environment' || (Array.isArray(data.values) && !data.item)) {
    return {
      kind: 'environment',
      data: {
        id: createId('env'),
        name: data.name || 'Entorno Importado',
        values: (data.values || []).map((v) => ({
          key: v.key || '',
          value: v.value ?? '',
          enabled: v.enabled !== false
        }))
      }
    };
  }

  // Colección Postman v2.0 / v2.1
  if (data.info && Array.isArray(data.item)) {
    return {
      kind: 'collection',
      data: {
        id: createId('col'),
        name: data.info.name || 'Colección Importada',
        description: data.info.description || '',
        expanded: true,
        auth: data.auth ? importPostmanAuth(data.auth) : createDefaultAuth('noauth'),
        variables: (data.variable || []).map((v) => ({
          key: v.key || '', value: v.value ?? '', enabled: !v.disabled
        })),
        items: importPostmanItems(data.item)
      }
    };
  }

  throw new Error('JSON no reconocido como Colección (v2.0/v2.1) ni Entorno de Postman.');
}

/* ---------- Exportar a Postman JSON v2.1 ---------- */

function exportPostmanUrl(urlStr = '', params = []) {
  const query = (params || []).filter((p) => p.key).map((p) => ({
    key: p.key, value: p.value ?? '', description: p.description || '', disabled: p.enabled === false
  }));
  const cleanUrl = urlStr || '';
  const pmUrl = { raw: cleanUrl, query };
  try {
    const u = new URL(/^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`);
    pmUrl.protocol = u.protocol.replace(':', '');
    pmUrl.host = u.hostname.split('.');
    if (u.port) pmUrl.port = u.port;
    pmUrl.path = u.pathname.replace(/^\//, '').split('/').filter(Boolean);
  } catch { /* URL con variables {{...}} */ }
  return pmUrl;
}

function exportPostmanBody(body) {
  if (!body || body.mode === 'none') return undefined;
  if (body.mode === 'raw') {
    return { mode: 'raw', raw: body.raw || '', options: { raw: { language: body.rawLang || 'json' } } };
  }
  if (body.mode === 'urlencoded') {
    return {
      mode: 'urlencoded',
      urlencoded: (body.urlencoded || []).map((u) => ({
        key: u.key, value: u.value ?? '', description: u.description || '', disabled: u.enabled === false
      }))
    };
  }
  if (body.mode === 'formdata') {
    return {
      mode: 'formdata',
      formdata: (body.formdata || []).map((f) => ({
        key: f.key,
        type: f.type === 'file' ? 'file' : 'text',
        ...(f.type === 'file' ? { src: f.value || '' } : { value: f.value ?? '' }),
        description: f.description || '',
        disabled: f.enabled === false
      }))
    };
  }
  if (body.mode === 'graphql') {
    return { mode: 'graphql', graphql: { query: body.graphql?.query || '', variables: body.graphql?.variables || '' } };
  }
  if (body.mode === 'binary') return { mode: 'file', file: { src: body.binaryName || '' } };
  return undefined;
}

function exportPostmanItems(items = []) {
  return items.map((node) => {
    if (node.type === 'folder') {
      const folder = { name: node.name, item: exportPostmanItems(node.items || []) };
      const auth = exportPostmanAuth(node.auth);
      if (auth) folder.auth = auth;
      return folder;
    }
    const pmReq = {
      method: node.method || 'GET',
      header: (node.headers || []).filter((h) => h.key).map((h) => ({
        key: h.key, value: h.value ?? '', description: h.description || '', disabled: h.enabled === false
      })),
      url: exportPostmanUrl(node.url, node.params)
    };
    const auth = exportPostmanAuth(node.auth);
    if (auth) pmReq.auth = auth;
    const body = exportPostmanBody(node.body);
    if (body) pmReq.body = body;
    return { name: node.name || 'Petición', request: pmReq, response: [] };
  });
}

export function exportCollectionToPostman(collection) {
  const doc = {
    info: {
      _postman_id: collection.id,
      name: collection.name,
      description: collection.description || '',
      schema: POSTMAN_SCHEMA_V21
    },
    item: exportPostmanItems(collection.items || []),
    variable: (collection.variables || []).map((v) => ({
      key: v.key, value: v.value ?? '', disabled: v.enabled === false
    }))
  };
  const auth = exportPostmanAuth(collection.auth);
  if (auth) doc.auth = auth;
  return doc;
}

export function exportEnvironmentToPostman(env) {
  return {
    id: env.id,
    name: env.name,
    values: (env.values || []).map((v) => ({
      key: v.key, value: v.value ?? '', type: 'default', enabled: v.enabled !== false
    })),
    _postman_variable_scope: 'environment',
    _postman_exported_at: new Date().toISOString(),
    _postman_exported_using: 'MatrixPost by Ortega Avila, Miguel Angel'
  };
}

/* ---------- Importar cURL y Generar Snippets ---------- */

export function parseCurlCommand(curlText = '') {
  const cleaned = curlText.replace(/\\\r?\n/g, ' ').trim();
  const tokens = cleaned.match(/'[^']*'|"([^"\\]|\\.)*"|\S+/g) || [];
  const unquote = (s = '') => s.replace(/^['"]|['"]$/g, '').replace(/\\"/g, '"');

  const req = createEmptyRequest({ name: 'Importada desde cURL', headers: [] });
  let methodSet = false;
  const dataParts = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'curl') continue;
    if ((t === '-X' || t === '--request') && tokens[i + 1]) {
      req.method = unquote(tokens[++i]).toUpperCase();
      methodSet = true;
    } else if ((t === '-H' || t === '--header') && tokens[i + 1]) {
      const h = unquote(tokens[++i]);
      const sep = h.indexOf(':');
      if (sep > 0) {
        req.headers.push({ key: h.slice(0, sep).trim(), value: h.slice(sep + 1).trim(), description: '', enabled: true });
      }
    } else if ((t === '-u' || t === '--user') && tokens[i + 1]) {
      const [username = '', password = ''] = unquote(tokens[++i]).split(':');
      req.auth = createDefaultAuth('basic');
      req.auth.basic = { username, password };
    } else if (['-d', '--data', '--data-raw', '--data-binary', '--data-urlencode'].includes(t) && tokens[i + 1]) {
      dataParts.push(unquote(tokens[++i]));
      if (!methodSet) req.method = 'POST';
    } else if (!t.startsWith('-') && !req.url && /^['"]?https?:\/\//i.test(t)) {
      req.url = unquote(t);
    } else if (t === '--url' && tokens[i + 1]) {
      req.url = unquote(tokens[++i]);
    }
  }

  req.params = parseQueryFromUrl(req.url);
  if (dataParts.length) {
    const joined = dataParts.join('&');
    const ct = req.headers.find((h) => h.key.toLowerCase() === 'content-type')?.value || '';
    if (ct.includes('x-www-form-urlencoded')) {
      req.body.mode = 'urlencoded';
      req.body.urlencoded = [...new URLSearchParams(joined).entries()].map(([key, value]) => ({
        key, value, description: '', enabled: true
      }));
    } else {
      req.body.mode = 'raw';
      req.body.raw = joined;
      req.body.rawLang = ct.includes('xml') ? 'xml' : (/^\s*[\[{]/.test(joined) || ct.includes('json') ? 'json' : 'text');
    }
  }
  return req;
}

export function generateCurlSnippet(prepared) {
  const esc = (s) => String(s).replace(/'/g, `'\\''`);
  const lines = [`curl --location --request ${prepared.method} '${esc(prepared.url)}'`];
  Object.entries(prepared.headers || {}).forEach(([k, v]) => {
    lines.push(`  --header '${esc(`${k}: ${v}`)}'`);
  });
  if (prepared.bodyText) lines.push(`  --data-raw '${esc(prepared.bodyText)}'`);
  return lines.join(' \\\n');
}

export function generateFetchSnippet(prepared) {
  const opts = { method: prepared.method, headers: prepared.headers };
  if (prepared.bodyText) opts.body = prepared.bodyText;
  return `fetch(${JSON.stringify(prepared.url)}, ${JSON.stringify(opts, null, 2)})\n  .then((res) => res.text())\n  .then((data) => console.log(data))\n  .catch((err) => console.error(err));`;
}
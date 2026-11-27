/**
 * MatrixPost — Editor de Peticiones y Formularios de Autenticación
 * Autor: Ortega Avila, Miguel Angel
 */

import { getActiveTab, saveState, createDefaultAuth, runtimeFiles, getVariablesMap } from './state.js';
import { parseQueryFromUrl, buildUrlWithParams, interpolateObject, showToast } from './utils.js';
import { fetchOAuth2Token, generatePkcePair } from './auth-engine.js';
import { openVarPicker, updateVarHint } from './ui-var-picker.js';
import { matrixPrompt } from './ui-dialogs.js';

let onDirtyCb = () => {};
let urlPreviewEl = null;

const AUTH_SCHEMAS = {
  apikey: [
    { key: 'key', label: 'Key', placeholder: 'X-API-Key' },
    { key: 'value', label: 'Value', placeholder: '{{api_key}}' },
    { key: 'in', label: 'Agregar en', type: 'select', options: ['header', 'query'] }
  ],
  bearer: [
    { key: 'token', label: 'Token', placeholder: '{{access_token}}' }
  ],
  jwt: [
    { key: 'algorithm', label: 'Algoritmo', type: 'select', options: ['HS256', 'HS384', 'HS512'] },
    { key: 'secret', label: 'Secret', type: 'password', placeholder: '{{jwt_secret}}' },
    { key: 'isSecretBase64Encoded', label: 'Secret en Base64', type: 'checkbox' },
    { key: 'payload', label: 'Payload (JSON)', type: 'textarea' },
    { key: 'header', label: 'Header extra (JSON)', placeholder: '{}' },
    { key: 'addTokenTo', label: 'Enviar en', type: 'select', options: ['header', 'query'] },
    { key: 'headerPrefix', label: 'Prefijo Header', placeholder: 'Bearer' },
    { key: 'queryParamKey', label: 'Query Param Key', placeholder: 'token' }
  ],
  basic: [
    { key: 'username', label: 'Username', placeholder: '{{username}}' },
    { key: 'password', label: 'Password', type: 'password', placeholder: '{{password}}' }
  ],
  digest: [
    { key: 'username', label: 'Username', placeholder: '{{username}}' },
    { key: 'password', label: 'Password', type: 'password', placeholder: '{{password}}' },
    { key: 'realm', label: 'Realm (auto 401 si vacío)' },
    { key: 'nonce', label: 'Nonce (auto 401 si vacío)' },
    { key: 'algorithm', label: 'Algoritmo', type: 'select', options: ['MD5', 'SHA-256'] },
    { key: 'qop', label: 'QOP', placeholder: 'auth' },
    { key: 'opaque', label: 'Opaque' }
  ],
  oauth1: [
    { key: 'signatureMethod', label: 'Signature Method', type: 'select', options: ['HMAC-SHA1', 'HMAC-SHA256', 'PLAINTEXT'] },
    { key: 'consumerKey', label: 'Consumer Key' },
    { key: 'consumerSecret', label: 'Consumer Secret', type: 'password' },
    { key: 'token', label: 'Access Token' },
    { key: 'tokenSecret', label: 'Token Secret', type: 'password' },
    { key: 'realm', label: 'Realm (opcional)' },
    { key: 'version', label: 'Version', placeholder: '1.0' },
    { key: 'addParamsToHeader', label: 'Enviar en Header', type: 'checkbox' }
  ],
  oauth2: [
    { key: 'accessToken', label: 'Access Token actual', placeholder: '{{access_token}}' },
    { key: 'headerPrefix', label: 'Header Prefix', placeholder: 'Bearer' },
    { key: 'addTokenTo', label: 'Enviar en', type: 'select', options: ['header', 'query'] },
    { key: 'grantType', label: 'Grant Type', type: 'select', options: ['client_credentials', 'password', 'refresh_token', 'authorization_code'] },
    { key: 'tokenUrl', label: 'Access Token URL', placeholder: '{{token_url}}' },
    { key: 'authUrl', label: 'Auth URL (solo Auth Code)', placeholder: '{{auth_url}}' },
    { key: 'redirectUri', label: 'Callback URL', placeholder: 'https://oauth.pstmn.io/v1/callback' },
    { key: 'clientId', label: 'Client ID', placeholder: '{{client_id}}' },
    { key: 'clientSecret', label: 'Client Secret', type: 'password', placeholder: '{{client_secret}}' },
    { key: 'scope', label: 'Scope', placeholder: 'read write' },
    { key: 'username', label: 'Username (Password grant)' },
    { key: 'password', label: 'Password (Password grant)', type: 'password' },
    { key: 'refreshToken', label: 'Refresh Token' },
    { key: 'clientAuth', label: 'Client Auth', type: 'select', options: ['body', 'header'] },
    { key: 'usePkce', label: 'Usar PKCE (S256)', type: 'checkbox' }
  ],
  hawk: [
    { key: 'authId', label: 'Hawk Auth ID' },
    { key: 'authKey', label: 'Hawk Auth Key', type: 'password' },
    { key: 'algorithm', label: 'Algoritmo', type: 'select', options: ['sha256', 'sha1'] },
    { key: 'nonce', label: 'Nonce (auto si vacío)' },
    { key: 'extraData', label: 'ext (extra data)' },
    { key: 'app', label: 'app' },
    { key: 'dlg', label: 'dlg' }
  ],
  awsv4: [
    { key: 'accessKey', label: 'AccessKey', placeholder: '{{aws_access_key}}' },
    { key: 'secretKey', label: 'SecretKey', type: 'password', placeholder: '{{aws_secret_key}}' },
    { key: 'region', label: 'AWS Region', placeholder: 'us-east-1' },
    { key: 'service', label: 'Service Name', placeholder: 'execute-api' },
    { key: 'sessionToken', label: 'Session Token (opcional)' }
  ],
  ntlm: [
    { key: 'username', label: 'Username' },
    { key: 'password', label: 'Password', type: 'password' },
    { key: 'domain', label: 'Domain' },
    { key: 'workstation', label: 'Workstation' }
  ],
  akamai: [
    { key: 'accessToken', label: 'Access Token' },
    { key: 'clientToken', label: 'Client Token' },
    { key: 'clientSecret', label: 'Client Secret', type: 'password' },
    { key: 'baseURL', label: 'Base URL (opcional)' }
  ],
  asap: [
    { key: 'issuer', label: 'Issuer (iss)' },
    { key: 'kid', label: 'Key ID (kid)' },
    { key: 'audience', label: 'Audience (aud)' },
    { key: 'subject', label: 'Subject (sub, opcional)' },
    { key: 'expiry', label: 'Expiry (segundos)', placeholder: '60' },
    { key: 'privateKey', label: 'Private Key (PKCS#8 PEM)', type: 'textarea', placeholder: '-----BEGIN PRIVATE KEY-----' }
  ]
};

export function initRequestUI({ onDirty } = {}) {
  if (onDirty) onDirtyCb = onDirty;

  const methodEl = document.getElementById('req-method');
  const urlEl = document.getElementById('req-url');
  const authSelect = document.getElementById('auth-type');
  const rawLangEl = document.getElementById('raw-lang');

  const urlBar = document.querySelector('.url-bar');
  if (urlBar && !document.getElementById('url-var-preview')) {
    urlPreviewEl = document.createElement('div');
    urlPreviewEl.id = 'url-var-preview';
    urlPreviewEl.className = 'url-var-preview hidden';
    urlBar.insertAdjacentElement('afterend', urlPreviewEl);
  } else {
    urlPreviewEl = document.getElementById('url-var-preview');
  }

  methodEl.addEventListener('change', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.request.method = methodEl.value;
    applyMethodColor(methodEl, methodEl.value);
    markDirty();
  });

  urlEl.addEventListener('input', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.request.url = urlEl.value;
    tab.request.params = parseQueryFromUrl(urlEl.value);
    updateUrlPreview();
    renderParamsTable();
    updateBadges();
    markDirty();
  });

  document.querySelectorAll('#req-subtabs .pane-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = getActiveTab();
      if (!tab) return;
      tab.activeReqTab = btn.dataset.tab;
      activateReqSubtab(tab.activeReqTab);
      saveState();
    });
  });

  authSelect.addEventListener('change', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.request.auth = { ...createDefaultAuth(authSelect.value), ...(tab.request.auth || {}), type: authSelect.value };
    renderAuthSection();
    updateBadges();
    markDirty();
  });

  document.querySelectorAll('input[name="body-mode"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const tab = getActiveTab();
      if (!tab || !radio.checked) return;
      tab.request.body.mode = radio.value;
      renderBodySection();
      updateBadges();
      markDirty();
    });
  });

  rawLangEl.addEventListener('change', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.request.body.rawLang = rawLangEl.value;
    markDirty();
  });

  document.getElementById('btn-format-body').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab || tab.request.body.mode !== 'raw') return;
    try {
      const parsed = JSON.parse(tab.request.body.raw || '');
      tab.request.body.raw = JSON.stringify(parsed, null, 2);
      renderBodySection();
      markDirty();
      showToast('JSON formateado');
    } catch {
      showToast('El cuerpo no es un JSON válido', 'warn');
    }
  });

  document.getElementById('btn-add-test').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.request.tests = tab.request.tests || [];
    tab.request.tests.push({ enabled: true, target: 'status', expression: '', operator: 'eq', expected: '200' });
    renderTestsSection();
    updateBadges();
    markDirty();
  });

  document.getElementById('btn-add-extract').addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.request.extractions = tab.request.extractions || [];
    tab.request.extractions.push({ enabled: true, source: 'json_path', expression: '$.access_token', varName: 'access_token' });
    renderExtractSection();
    updateBadges();
    markDirty();
  });
}

export function updateUrlPreview() {
  const urlEl = document.getElementById('req-url');
  const tab = getActiveTab();
  updateVarHint(urlEl, urlPreviewEl, tab?.collectionId ?? null);
}

function markDirty() {
  const tab = getActiveTab();
  if (tab) tab.dirty = true;
  saveState();
  onDirtyCb();
}

function applyMethodColor(el, method) {
  el.className = `method-select method-${method}`;
}

function activateReqSubtab(name) {
  document.querySelectorAll('#req-subtabs .pane-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.req-pane .tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${name}`));
}

export function renderRequestEditor() {
  const tab = getActiveTab();
  if (!tab) return;
  const req = tab.request;

  const methodEl = document.getElementById('req-method');
  methodEl.value = req.method || 'GET';
  applyMethodColor(methodEl, methodEl.value);

  document.getElementById('req-url').value = req.url || '';
  updateUrlPreview();
  activateReqSubtab(tab.activeReqTab || 'params');

  renderParamsTable();
  renderAuthSection();
  renderHeadersTable();
  renderBodySection();
  renderTestsSection();
  renderExtractSection();
  updateBadges();
}

function renderParamsTable() {
  const tab = getActiveTab();
  if (!tab) return;
  tab.request.params = tab.request.params || [];
  renderKvTable(document.getElementById('params-table'), tab.request.params, {
    showVarPicker: true,
    showPreview: true,
    collectionId: tab.collectionId,
    onChange: () => {
      tab.request.url = buildUrlWithParams(tab.request.url || '', tab.request.params);
      document.getElementById('req-url').value = tab.request.url;
      updateUrlPreview();
      updateBadges();
      markDirty();
    }
  });
}

function renderHeadersTable() {
  const tab = getActiveTab();
  if (!tab) return;
  tab.request.headers = tab.request.headers || [];
  renderKvTable(document.getElementById('headers-table'), tab.request.headers, {
    keyPlaceholder: 'Header (ej. Content-Type)',
    showVarPicker: true,
    showPreview: true,
    collectionId: tab.collectionId,
    onChange: () => { updateBadges(); markDirty(); }
  });
}

export function renderAuthSection() {
  const tab = getActiveTab();
  if (!tab) return;
  tab.request.auth = { ...createDefaultAuth(tab.request.auth?.type || 'noauth'), ...(tab.request.auth || {}) };
  document.getElementById('auth-type').value = tab.request.auth.type;
  renderAuthForm(document.getElementById('auth-fields'), tab.request.auth, () => {
    updateBadges();
    markDirty();
  }, tab.collectionId);
}

/** Reutilizable tanto en la pestaña Auth como en el modal de Colección/Subgrupo */
export function renderAuthForm(container, authObj, onChange, collectionId = null) {
  container.innerHTML = '';
  const type = authObj.type || 'noauth';

  if (type === 'noauth') {
    container.innerHTML = '<div class="auth-note">Esta petición no enviará encabezados de autenticación.</div>';
    return;
  }
  if (type === 'inherit') {
    container.innerHTML = '<div class="auth-note">Heredará automáticamente la autenticación definida en su subgrupo o colección padre.</div>';
    return;
  }

  const schema = AUTH_SCHEMAS[type] || [];
  authObj[type] = { ...createDefaultAuth(type)[type], ...(authObj[type] || {}) };
  const cfg = authObj[type];

  // Normalizar claves heredadas o importadas de Postman en OAuth 2.0
  if (type === 'oauth2') {
    if (!cfg.tokenUrl && cfg.accessTokenUrl) cfg.tokenUrl = cfg.accessTokenUrl;
    if (!cfg.grantType && cfg.grant_type) cfg.grantType = cfg.grant_type;
    if (!cfg.clientId && cfg.client_id) cfg.clientId = cfg.client_id;
    if (!cfg.clientSecret && cfg.client_secret) cfg.clientSecret = cfg.client_secret;
    if (!cfg.clientAuth && cfg.client_authentication) cfg.clientAuth = cfg.client_authentication;
    if (/basic|header/i.test(String(cfg.clientAuth || ''))) cfg.clientAuth = 'header';
    else cfg.clientAuth = 'body';
  }

  schema.forEach((field) => {
    const row = document.createElement('div');
    row.className = 'auth-row';
    const label = document.createElement('label');
    label.textContent = field.label;

    if (field.type === 'select') {
      const input = document.createElement('select');
      input.className = 'input-select';
      field.options.forEach((opt) => {
        const o = document.createElement('option');
        o.value = opt;
        o.textContent = opt;
        input.appendChild(o);
      });
      const validVal = field.options.includes(cfg[field.key]) ? cfg[field.key] : field.options[0];
      cfg[field.key] = validVal;
      input.value = validVal;
      input.addEventListener('change', () => { cfg[field.key] = input.value; onChange(); });
      row.append(label, input);
      container.appendChild(row);
      return;
    }

    if (field.type === 'checkbox') {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'kv-check';
      input.checked = Boolean(cfg[field.key]);
      input.addEventListener('change', () => { cfg[field.key] = input.checked; onChange(); });
      row.append(label, input);
      container.appendChild(row);
      return;
    }

    const col = document.createElement('div');
    col.className = 'auth-field-col';
    const wrap = document.createElement('div');
    wrap.className = 'auth-input-wrap';
    const hint = document.createElement('div');
    hint.className = 'hidden';

    let input;
    if (field.type === 'textarea') {
      input = document.createElement('textarea');
      input.className = 'code-area';
      input.style.minHeight = '72px';
    } else {
      input = document.createElement('input');
      const val = cfg[field.key] ?? '';
      const usesVar = /\{\{[^}]+\}\}/.test(String(val));
      input.type = field.type === 'password' && !usesVar ? 'password' : 'text';
      if (field.type === 'password') input.dataset.secret = '1';
      input.className = 'input-text';
    }

    input.placeholder = field.placeholder || 'Valor o {{variable}}';
    input.value = cfg[field.key] ?? '';
    input.addEventListener('input', () => {
      cfg[field.key] = input.value;
      updateVarHint(input, hint, collectionId);
      onChange();
    });

    wrap.appendChild(input);

    if (field.type === 'password') {
      const btnEye = document.createElement('button');
      btnEye.type = 'button';
      btnEye.className = 'btn btn-xs';
      btnEye.title = 'Mostrar u ocultar valor';
      btnEye.textContent = input.type === 'password' ? 'Ver' : 'Ocult';
      btnEye.addEventListener('click', () => {
        input.type = input.type === 'password' ? 'text' : 'password';
        btnEye.textContent = input.type === 'password' ? 'Ver' : 'Ocult';
        updateVarHint(input, hint, collectionId);
      });
      wrap.appendChild(btnEye);
    }

    const btnVar = document.createElement('button');
    btnVar.type = 'button';
    btnVar.className = 'btn btn-xs btn-var-pick';
    btnVar.title = 'Insertar variable {{...}}';
    btnVar.textContent = '{{}}';
    btnVar.addEventListener('click', () => openVarPicker(btnVar, input, { collectionId }));
    wrap.appendChild(btnVar);

    updateVarHint(input, hint, collectionId);
    col.append(wrap, hint);
    row.append(label, col);
    container.appendChild(row);
  });

  if (type === 'oauth2') {
    const actions = document.createElement('div');
    actions.className = 'auth-actions';

    const btnFetch = document.createElement('button');
    btnFetch.type = 'button';
    btnFetch.className = 'btn btn-sm btn-primary';
    btnFetch.textContent = 'Obtener Nuevo Access Token';
    btnFetch.addEventListener('click', async () => {
      try {
        const activeColId = collectionId ?? getActiveTab()?.collectionId ?? null;
        const vars = getVariablesMap(activeColId);
        const resolved = interpolateObject(cfg, vars);
        if (resolved.grantType === 'authorization_code') {
          const code = await matrixPrompt(
            'Pega el "code" devuelto por el servidor de autorización:',
            '',
            { title: 'Código OAuth 2.0' }
          );
          if (!code) return;
          resolved.code = code.trim();
        }
        btnFetch.disabled = true;
        btnFetch.textContent = 'Solicitando...';
        const data = await fetchOAuth2Token(resolved);
        cfg.accessToken = data.access_token;
        if (data.refresh_token) cfg.refreshToken = data.refresh_token;
        onChange();
        renderAuthForm(container, authObj, onChange, activeColId);
        showToast('Token OAuth 2.0 obtenido y aplicado');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btnFetch.disabled = false;
        btnFetch.textContent = 'Obtener Nuevo Access Token';
      }
    });

    const btnAuthorize = document.createElement('button');
    btnAuthorize.type = 'button';
    btnAuthorize.className = 'btn btn-sm';
    btnAuthorize.textContent = 'Abrir Auth URL (PKCE)';
    btnAuthorize.addEventListener('click', async () => {
      const activeColId = collectionId ?? getActiveTab()?.collectionId ?? null;
      const vars = getVariablesMap(activeColId);
      const resolved = interpolateObject(cfg, vars);
      if (!resolved.authUrl) return showToast('Define primero la Auth URL', 'warn');
      const u = new URL(resolved.authUrl);
      u.searchParams.set('response_type', 'code');
      if (resolved.clientId) u.searchParams.set('client_id', resolved.clientId);
      if (resolved.redirectUri) u.searchParams.set('redirect_uri', resolved.redirectUri);
      if (resolved.scope) u.searchParams.set('scope', resolved.scope);
      if (resolved.usePkce) {
        const pkce = await generatePkcePair();
        cfg.codeVerifier = pkce.verifier;
        u.searchParams.set('code_challenge', pkce.challenge);
        u.searchParams.set('code_challenge_method', 'S256');
        onChange();
      }
      window.open(u.toString(), '_blank', 'noopener');
    });

    actions.append(btnFetch, btnAuthorize);
    container.appendChild(actions);
  }
}

function renderBodySection() {
  const tab = getActiveTab();
  if (!tab) return;
  const body = tab.request.body;
  const mode = body.mode || 'none';

  document.querySelectorAll('input[name="body-mode"]').forEach((r) => { r.checked = r.value === mode; });
  const rawLang = document.getElementById('raw-lang');
  const btnFmt = document.getElementById('btn-format-body');
  rawLang.classList.toggle('hidden', mode !== 'raw');
  btnFmt.classList.toggle('hidden', mode !== 'raw' || body.rawLang !== 'json');
  rawLang.value = body.rawLang || 'json';

  const container = document.getElementById('body-editor-container');
  container.innerHTML = '';

  if (mode === 'none') {
    container.innerHTML = '<div class="empty-state">Esta petición no tiene cuerpo (body).</div>';
  } else if (mode === 'raw') {
    const area = document.createElement('textarea');
    area.className = 'code-area';
    area.placeholder = '{\n  "clave": "{{valor}}"\n}';
    area.value = body.raw || '';
    const preview = document.createElement('div');
    preview.className = 'hidden';

    area.addEventListener('input', () => {
      body.raw = area.value;
      updateVarHint(area, preview, tab.collectionId);
      markDirty();
    });
    updateVarHint(area, preview, tab.collectionId);
    container.append(area, preview);
  } else if (mode === 'urlencoded') {
    body.urlencoded = body.urlencoded || [];
    renderKvTable(container, body.urlencoded, {
      showVarPicker: true,
      showPreview: true,
      collectionId: tab.collectionId,
      onChange: () => markDirty()
    });
  } else if (mode === 'formdata') {
    body.formdata = body.formdata || [];
    renderKvTable(container, body.formdata, {
      isFormData: true,
      tabId: tab.tabId,
      showVarPicker: true,
      showPreview: true,
      collectionId: tab.collectionId,
      onChange: () => markDirty()
    });
  } else if (mode === 'graphql') {
    body.graphql = body.graphql || { query: '', variables: '{}' };
    const split = document.createElement('div');
    split.className = 'graphql-split';

    const colQ = document.createElement('div');
    colQ.className = 'graphql-col';
    colQ.innerHTML = '<label>QUERY</label>';
    const taQ = document.createElement('textarea');
    taQ.className = 'code-area';
    taQ.value = body.graphql.query || '';
    taQ.addEventListener('input', () => { body.graphql.query = taQ.value; markDirty(); });
    colQ.appendChild(taQ);

    const colV = document.createElement('div');
    colV.className = 'graphql-col';
    colV.innerHTML = '<label>GRAPHQL VARIABLES (JSON)</label>';
    const taV = document.createElement('textarea');
    taV.className = 'code-area';
    taV.value = body.graphql.variables || '{}';
    taV.addEventListener('input', () => { body.graphql.variables = taV.value; markDirty(); });
    colV.appendChild(taV);

    split.append(colQ, colV);
    container.appendChild(split);
  } else if (mode === 'binary') {
    const box = document.createElement('div');
    box.className = 'binary-picker';
    const input = document.createElement('input');
    input.type = 'file';
    const info = document.createElement('span');
    info.textContent = body.binaryName ? `Archivo: ${body.binaryName}` : 'Ningún archivo seleccionado';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      const entry = runtimeFiles.get(tab.tabId) || { formdata: {} };
      entry.binary = file;
      runtimeFiles.set(tab.tabId, entry);
      body.binaryName = file.name;
      info.textContent = `Archivo: ${file.name} (${file.size} B)`;
      markDirty();
    });
    box.append(input, info);
    container.appendChild(box);
  }
}

export function renderKvTable(container, rows, {
  onChange,
  isFormData = false,
  tabId = null,
  keyPlaceholder = 'Key',
  showVarPicker = false,
  showPreview = false,
  collectionId = null
} = {}) {
  container.innerHTML = '';
  const table = document.createElement('div');
  table.className = 'kv-table';

  const head = document.createElement('div');
  head.className = `kv-row kv-header ${isFormData ? 'kv-formdata' : ''}`;
  head.innerHTML = isFormData
    ? '<span></span><span>Key</span><span>Tipo</span><span>Value</span><span>Descripción</span><span></span>'
    : '<span></span><span>Key</span><span>Value</span><span>Descripción</span><span></span>';
  table.appendChild(head);

  const drawRows = () => {
    while (table.children.length > 1) table.lastChild.remove();
    rows.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = `kv-row ${isFormData ? 'kv-formdata' : ''}`;
      row.style.alignItems = 'start';

      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.className = 'kv-check';
      chk.style.marginTop = '6px';
      chk.checked = item.enabled !== false;
      chk.addEventListener('change', () => { item.enabled = chk.checked; onChange?.(); });

      const keyIn = document.createElement('input');
      keyIn.className = 'input-text';
      keyIn.placeholder = keyPlaceholder;
      keyIn.value = item.key || '';
      keyIn.addEventListener('input', () => { item.key = keyIn.value; onChange?.(); });

      let typeSel = null;
      if (isFormData) {
        typeSel = document.createElement('select');
        typeSel.className = 'input-select';
        typeSel.innerHTML = '<option value="text">Text</option><option value="file">File</option>';
        typeSel.value = item.type === 'file' ? 'file' : 'text';
        typeSel.addEventListener('change', () => { item.type = typeSel.value; drawRows(); onChange?.(); });
      }

      let valNode;
      if (isFormData && item.type === 'file') {
        valNode = document.createElement('input');
        valNode.type = 'file';
        valNode.className = 'input-text';
        valNode.addEventListener('change', () => {
          const file = valNode.files?.[0];
          if (!file || !tabId) return;
          const entry = runtimeFiles.get(tabId) || { formdata: {} };
          entry.formdata[idx] = file;
          runtimeFiles.set(tabId, entry);
          item.value = file.name;
          onChange?.();
        });
      } else {
        const col = document.createElement('div');
        col.className = 'auth-field-col';
        const wrap = document.createElement('div');
        wrap.className = 'auth-input-wrap';
        const hint = document.createElement('div');
        hint.className = 'hidden';

        const valIn = document.createElement('input');
        valIn.className = 'input-text';
        valIn.placeholder = 'Value o {{var}}';
        valIn.value = item.value ?? '';
        valIn.addEventListener('input', () => {
          item.value = valIn.value;
          if (showPreview) updateVarHint(valIn, hint, collectionId);
          onChange?.();
        });

        wrap.appendChild(valIn);
        if (showVarPicker) {
          const btnV = document.createElement('button');
          btnV.type = 'button';
          btnV.className = 'btn btn-xs btn-var-pick';
          btnV.textContent = '{{}}';
          btnV.title = 'Insertar variable';
          btnV.addEventListener('click', () => openVarPicker(btnV, valIn, { collectionId }));
          wrap.appendChild(btnV);
        }

        if (showPreview) updateVarHint(valIn, hint, collectionId);
        col.append(wrap, hint);
        valNode = col;
      }

      const descIn = document.createElement('input');
      descIn.className = 'input-text';
      descIn.placeholder = 'Descripción';
      descIn.value = item.description || '';
      descIn.addEventListener('input', () => { item.description = descIn.value; onChange?.(); });

      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-xs btn-danger';
      delBtn.textContent = 'x';
      delBtn.addEventListener('click', () => { rows.splice(idx, 1); drawRows(); onChange?.(); });

      row.append(chk, keyIn);
      if (typeSel) row.append(typeSel);
      row.append(valNode, descIn, delBtn);
      table.appendChild(row);
    });

    const addBtn = document.createElement('button');
    addBtn.className = 'btn btn-xs';
    addBtn.style.alignSelf = 'flex-start';
    addBtn.textContent = '+ Fila';
    addBtn.addEventListener('click', () => {
      rows.push({ key: '', value: '', description: '', enabled: true, ...(isFormData ? { type: 'text' } : {}) });
      drawRows();
    });
    table.appendChild(addBtn);
  };

  drawRows();
  container.appendChild(table);
}

function renderTestsSection() {
  const tab = getActiveTab();
  const container = document.getElementById('tests-list');
  container.innerHTML = '';
  const tests = tab?.request?.tests || [];

  tests.forEach((t, idx) => {
    const row = document.createElement('div');
    row.className = 'rule-row';

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.className = 'kv-check';
    chk.checked = t.enabled !== false;
    chk.addEventListener('change', () => { t.enabled = chk.checked; markDirty(); });

    const target = document.createElement('select');
    target.className = 'input-select';
    target.innerHTML = '<option value="status">Status Code</option><option value="time">Tiempo (ms)</option><option value="json_path">JSON Path</option><option value="header">Header</option><option value="body">Body Texto</option>';
    target.value = t.target || 'status';
    target.addEventListener('change', () => { t.target = target.value; markDirty(); });

    const expr = document.createElement('input');
    expr.className = 'input-text';
    expr.placeholder = 'Ruta / Header (ej. $.token)';
    expr.value = t.expression || '';
    expr.addEventListener('input', () => { t.expression = expr.value; markDirty(); });

    const op = document.createElement('select');
    op.className = 'input-select';
    op.innerHTML = '<option value="eq">es igual a</option><option value="neq">distinto de</option><option value="contains">contiene</option><option value="exists">existe</option><option value="lt">menor que</option><option value="gt">mayor que</option>';
    op.value = t.operator || 'eq';
    op.addEventListener('change', () => { t.operator = op.value; markDirty(); });

    const expected = document.createElement('input');
    expected.className = 'input-text';
    expected.placeholder = 'Valor esperado';
    expected.value = t.expected ?? '';
    expected.addEventListener('input', () => { t.expected = expected.value; markDirty(); });

    const del = document.createElement('button');
    del.className = 'btn btn-xs btn-danger';
    del.textContent = 'x';
    del.addEventListener('click', () => { tests.splice(idx, 1); renderTestsSection(); updateBadges(); markDirty(); });

    row.append(chk, target, expr, op, expected, del);
    container.appendChild(row);
  });
}

function renderExtractSection() {
  const tab = getActiveTab();
  const container = document.getElementById('extract-list');
  container.innerHTML = '';
  const rules = tab?.request?.extractions || [];

  rules.forEach((r, idx) => {
    const row = document.createElement('div');
    row.className = 'rule-row extract-row';

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.className = 'kv-check';
    chk.checked = r.enabled !== false;
    chk.addEventListener('change', () => { r.enabled = chk.checked; markDirty(); });

    const src = document.createElement('select');
    src.className = 'input-select';
    src.innerHTML = '<option value="json_path">JSON Path</option><option value="header">Header</option><option value="regex">Regex</option>';
    src.value = r.source || 'json_path';
    src.addEventListener('change', () => { r.source = src.value; markDirty(); });

    const expr = document.createElement('input');
    expr.className = 'input-text';
    expr.placeholder = '$.access_token';
    expr.value = r.expression || '';
    expr.addEventListener('input', () => { r.expression = expr.value; markDirty(); });

    const varName = document.createElement('input');
    varName.className = 'input-text';
    varName.placeholder = 'Variable destino';
    varName.value = r.varName || '';
    varName.addEventListener('input', () => { r.varName = varName.value; markDirty(); });

    const del = document.createElement('button');
    del.className = 'btn btn-xs btn-danger';
    del.textContent = 'x';
    del.addEventListener('click', () => { rules.splice(idx, 1); renderExtractSection(); updateBadges(); markDirty(); });

    row.append(chk, src, expr, varName, del);
    container.appendChild(row);
  });
}

export function updateBadges() {
  const tab = getActiveTab();
  if (!tab) return;
  const r = tab.request;
  const count = (arr) => (arr || []).filter((x) => x.enabled !== false && (x.key || x.varName || x.target)).length;

  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val ? `(${val})` : ''; };
  set('badge-params', count(r.params));
  set('badge-headers', count(r.headers));
  set('badge-tests', count(r.tests));
  set('badge-extract', count(r.extractions));

  const authBadge = document.getElementById('badge-auth');
  if (authBadge) authBadge.textContent = r.auth?.type && r.auth.type !== 'noauth' ? '●' : '';
  const bodyBadge = document.getElementById('badge-body');
  if (bodyBadge) bodyBadge.textContent = r.body?.mode && r.body.mode !== 'none' ? '●' : '';
}
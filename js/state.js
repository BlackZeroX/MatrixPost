/**
 * MatrixPost — Estado Global y Persistencia
 * Autor: Ortega Avila, Miguel Angel
 */

const STORAGE_KEY = 'matrixpost_state_v1';

export function createId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function cloneDeep(obj) {
  return obj === undefined ? undefined : JSON.parse(JSON.stringify(obj));
}

export function createDefaultAuth(type = 'noauth') {
  return {
    type,
    apikey: { key: 'X-API-Key', value: '', in: 'header' },
    bearer: { token: '' },
    jwt: {
      algorithm: 'HS256',
      secret: '',
      isSecretBase64Encoded: false,
      payload: '{"sub":"1234567890","name":"MatrixPost"}',
      addTokenTo: 'header',
      headerPrefix: 'Bearer',
      queryParamKey: 'token',
      header: '{}'
    },
    basic: { username: '', password: '' },
    digest: { username: '', password: '', realm: '', nonce: '', algorithm: 'MD5', qop: 'auth', opaque: '' },
    oauth1: {
      consumerKey: '', consumerSecret: '', token: '', tokenSecret: '',
      signatureMethod: 'HMAC-SHA1', realm: '', version: '1.0', addParamsToHeader: true
    },
    oauth2: {
      grantType: 'client_credentials',
      accessToken: '',
      headerPrefix: 'Bearer',
      addTokenTo: 'header',
      tokenUrl: '',
      authUrl: '',
      redirectUri: 'https://oauth.pstmn.io/v1/callback',
      clientId: '',
      clientSecret: '',
      scope: '',
      username: '',
      password: '',
      refreshToken: '',
      clientAuth: 'body',
      usePkce: true
    },
    hawk: { authId: '', authKey: '', algorithm: 'sha256', user: '', nonce: '', extraData: '', app: '', dlg: '' },
    awsv4: { accessKey: '', secretKey: '', region: 'us-east-1', service: 'execute-api', sessionToken: '' },
    ntlm: { username: '', password: '', domain: '', workstation: '' },
    akamai: { accessToken: '', clientToken: '', clientSecret: '', baseURL: '', headersToSign: '' },
    asap: { issuer: '', kid: '', audience: '', privateKey: '', subject: '', expiry: '60' }
  };
}

export function createEmptyRequest(overrides = {}) {
  return {
    id: createId('req'),
    type: 'request',
    name: 'Nueva Petición',
    method: 'GET',
    url: '',
    params: [],
    headers: [
      { key: 'Accept', value: '*/*', description: '', enabled: true }
    ],
    auth: createDefaultAuth('noauth'),
    body: {
      mode: 'none',
      raw: '',
      rawLang: 'json',
      formdata: [],
      urlencoded: [],
      graphql: { query: '', variables: '{}' },
      binaryName: ''
    },
    tests: [],
    extractions: [],
    ...overrides
  };
}

export function createTabFromRequest(req, meta = {}) {
  return {
    tabId: createId('tab'),
    collectionId: meta.collectionId || null,
    folderId: meta.folderId || null,
    requestId: meta.requestId || req.id || null,
    dirty: Boolean(meta.dirty),
    request: cloneDeep(req),
    response: null,
    activeReqTab: 'params',
    activeResTab: 'pretty'
  };
}

export const state = {
  collections: [],
  environments: [],
  activeEnvId: '',
  globals: [],
  history: [],
  tabs: [],
  activeTabId: '',
  settings: {
    matrixRain: true,
    sidebarTab: 'collections'
  }
};

// Archivos binarios en memoria por tabId (no serializables en storage)
export const runtimeFiles = new Map();

export function getActiveTab() {
  return state.tabs.find((t) => t.tabId === state.activeTabId) || state.tabs[0] || null;
}

export function ensureAtLeastOneTab() {
  if (!state.tabs.length) {
    const tab = createTabFromRequest(createEmptyRequest());
    state.tabs.push(tab);
    state.activeTabId = tab.tabId;
  } else if (!state.tabs.some((t) => t.tabId === state.activeTabId)) {
    state.activeTabId = state.tabs[0].tabId;
  }
}

export async function loadState() {
  let saved = null;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      saved = res[STORAGE_KEY] || null;
    } else {
      const raw = localStorage.getItem(STORAGE_KEY);
      saved = raw ? JSON.parse(raw) : null;
    }
  } catch (err) {
    console.error('Error cargando estado:', err);
  }

  if (saved) {
    state.collections = Array.isArray(saved.collections) ? saved.collections : [];
    state.environments = Array.isArray(saved.environments) ? saved.environments : [];
    state.activeEnvId = saved.activeEnvId || '';
    state.globals = Array.isArray(saved.globals) ? saved.globals : [];
    state.history = Array.isArray(saved.history) ? saved.history : [];
    state.tabs = Array.isArray(saved.tabs) ? saved.tabs.map((t) => ({ ...t, response: null })) : [];
    state.activeTabId = saved.activeTabId || '';
    state.settings = { ...state.settings, ...(saved.settings || {}) };
  }

  ensureAtLeastOneTab();
}

let saveTimer = null;
export function saveState(immediate = false) {
  const persist = async () => {
    const payload = {
      collections: state.collections,
      environments: state.environments,
      activeEnvId: state.activeEnvId,
      globals: state.globals,
      history: state.history.slice(0, 120),
      tabs: state.tabs.map(({ response, ...rest }) => rest),
      activeTabId: state.activeTabId,
      settings: state.settings
    };
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({ [STORAGE_KEY]: payload });
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      }
    } catch (err) {
      console.error('Error guardando estado:', err);
    }
  };

  if (immediate) {
    clearTimeout(saveTimer);
    return persist();
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 250);
}

/** Busca una colección, carpeta o petición y devuelve su ruta jerárquica */
export function findNodePath(targetId) {
  for (const col of state.collections) {
    if (col.id === targetId) return { collection: col, parents: [], node: col, list: state.collections };
    const found = searchItems(col.items || [], targetId, [col]);
    if (found) return { collection: col, ...found };
  }
  return null;
}

function searchItems(items, targetId, parents) {
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.id === targetId) return { parents, node: item, list: items, index: i };
    if (item.type === 'folder' && Array.isArray(item.items)) {
      const sub = searchItems(item.items, targetId, [...parents, item]);
      if (sub) return sub;
    }
  }
  return null;
}

/** Resuelve 'inherit' buscando la autenticación definida en carpeta padre o colección */
export function resolveEffectiveAuth(tab) {
  const reqAuth = tab?.request?.auth || createDefaultAuth('noauth');
  if (reqAuth.type !== 'inherit') return reqAuth;

  if (tab.requestId) {
    const found = findNodePath(tab.requestId);
    if (found) {
      for (let i = found.parents.length - 1; i >= 0; i--) {
        const pAuth = found.parents[i].auth;
        if (pAuth && pAuth.type && pAuth.type !== 'inherit') return pAuth;
      }
    }
  }
  if (tab.collectionId) {
    const col = state.collections.find((c) => c.id === tab.collectionId);
    if (col?.auth && col.auth.type !== 'inherit') return col.auth;
  }
  return createDefaultAuth('noauth');
}

/** Devuelve mapa plano de variables: Globals < Colección < Entorno activo */
export function getVariablesMap(collectionId = null) {
  const map = {};
  const applyList = (list) => {
    (list || []).forEach((v) => {
      if (v && v.enabled !== false && v.key) map[v.key] = v.value ?? '';
    });
  };
  applyList(state.globals);
  if (collectionId) {
    const col = state.collections.find((c) => c.id === collectionId);
    if (col) applyList(col.variables);
  }
  const env = state.environments.find((e) => e.id === state.activeEnvId);
  if (env) applyList(env.values);
  return map;
}

/** Guarda o actualiza una variable extraída en el entorno activo (o en globals si no hay entorno) */
export function upsertVariable(key, value) {
  if (!key) return;
  const env = state.environments.find((e) => e.id === state.activeEnvId);
  const targetList = env ? env.values : state.globals;
  const existing = targetList.find((v) => v.key === key);
  if (existing) {
    existing.value = String(value);
    existing.enabled = true;
  } else {
    targetList.push({ key, value: String(value), enabled: true });
  }
  saveState();
}

export function addToHistory(req, resMeta) {
  state.history.unshift({
    id: createId('hist'),
    timestamp: Date.now(),
    request: cloneDeep(req),
    meta: resMeta
  });
  if (state.history.length > 120) state.history.length = 120;
  saveState();
}
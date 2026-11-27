/**
 * MatrixPost — Motor de Autenticación (14 tipos + OAuth 2.0 Token Fetch & PKCE)
 * Autor: Ortega Avila, Miguel Angel
 */

const enc = new TextEncoder();

function bytesToBase64(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

function utf8ToBase64(str = '') {
  return bytesToBase64(enc.encode(String(str)));
}

function base64UrlEncode(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function shaHash(alg, data) {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  return new Uint8Array(await crypto.subtle.digest(alg, bytes));
}

async function hmacRaw(alg, keyBytes, message) {
  const kBytes = typeof keyBytes === 'string' ? enc.encode(keyBytes) : keyBytes;
  const key = await crypto.subtle.importKey('raw', kBytes, { name: 'HMAC', hash: alg }, false, ['sign']);
  const msgBytes = typeof message === 'string' ? enc.encode(message) : message;
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, msgBytes));
}

function randomToken(len = 16) {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return base64UrlEncode(arr).slice(0, len);
}

function appendQueryParam(urlStr, key, value) {
  const u = new URL(urlStr);
  u.searchParams.set(key, value);
  return u.toString();
}

function normalizeTokenUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const isLocal = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(trimmed);
  return `${isLocal ? 'http' : 'https'}://${trimmed}`;
}

async function syncNetHeaders(headers = {}) {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
  try {
    await chrome.runtime.sendMessage({ type: 'SYNC_NET_HEADERS', headers });
  } catch {
    /* continuar con fetch estándar */
  }
}

/* ---------- MD5 puro (RFC 1321) para Digest Auth ---------- */

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

function md5Hex(str = '') {
  const msg = enc.encode(String(str));
  const bitLen = msg.length * 8;
  const paddedLen = (((msg.length + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let off = 0; off < paddedLen; off += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) M[j] = view.getUint32(off + j * 4, true);

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F;
      let g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }

      const tmp = D;
      D = C;
      C = B;
      const sum = (A + F + MD5_K[i] + M[g]) >>> 0;
      const rot = (sum << MD5_S[i]) | (sum >>> (32 - MD5_S[i]));
      B = (B + rot) >>> 0;
      A = tmp;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return bytesToHex(out);
}

/* ---------- OAuth 2.0: PKCE y Obtención de Access Token ---------- */

export async function generatePkcePair() {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  const verifier = base64UrlEncode(bytes);
  const challenge = base64UrlEncode(await shaHash('SHA-256', verifier));
  return { verifier, challenge };
}

export async function fetchOAuth2Token(rawCfg = {}) {
  const cfg = {
    ...rawCfg,
    tokenUrl: normalizeTokenUrl(rawCfg.tokenUrl || rawCfg.accessTokenUrl || ''),
    grantType: String(rawCfg.grantType || rawCfg.grant_type || 'client_credentials').trim() || 'client_credentials',
    clientId: String(rawCfg.clientId ?? rawCfg.client_id ?? '').trim(),
    clientSecret: String(rawCfg.clientSecret ?? rawCfg.client_secret ?? ''),
    clientAuth: String(rawCfg.clientAuth || rawCfg.client_authentication || 'body').trim() || 'body',
    scope: String(rawCfg.scope ?? '').trim(),
    username: String(rawCfg.username ?? ''),
    password: String(rawCfg.password ?? ''),
    refreshToken: String(rawCfg.refreshToken ?? '').trim(),
    redirectUri: String(rawCfg.redirectUri ?? '').trim(),
    code: String(rawCfg.code ?? '').trim(),
    codeVerifier: String(rawCfg.codeVerifier ?? '').trim()
  };

  if (!cfg.tokenUrl) {
    throw new Error('Define primero la Access Token URL antes de solicitar el token.');
  }

  // Verificar si quedaron variables {{...}} sin resolver
  const keysToCheck = ['tokenUrl', 'clientId', 'clientSecret', 'username', 'password', 'refreshToken', 'scope', 'redirectUri'];
  const unresolved = [];
  keysToCheck.forEach((k) => {
    const found = String(cfg[k] || '').match(/\{\{\s*[^}]+\s*\}\}/g);
    if (found) unresolved.push(...found);
  });
  if (unresolved.length) {
    const uniq = [...new Set(unresolved)].join(', ');
    throw new Error(`Variables sin definir en OAuth 2.0: ${uniq}. Selecciona o configura un entorno activo.`);
  }

  const useHeaderAuth = /^(header|basic)/i.test(cfg.clientAuth) || /basic\s*auth/i.test(cfg.clientAuth);

  if (cfg.grantType === 'client_credentials' && (!cfg.clientId || !cfg.clientSecret)) {
    throw new Error('Falta Client ID o Client Secret para client_credentials.');
  }

  const params = new URLSearchParams();
  params.set('grant_type', cfg.grantType);

  if (cfg.grantType === 'password') {
    if (cfg.username) params.set('username', cfg.username);
    if (cfg.password) params.set('password', cfg.password);
  } else if (cfg.grantType === 'refresh_token') {
    if (cfg.refreshToken) params.set('refresh_token', cfg.refreshToken);
  } else if (cfg.grantType === 'authorization_code') {
    if (cfg.code) params.set('code', cfg.code);
    if (cfg.redirectUri) params.set('redirect_uri', cfg.redirectUri);
    if (cfg.usePkce && cfg.codeVerifier) params.set('code_verifier', cfg.codeVerifier);
  }

  if (cfg.scope) params.set('scope', cfg.scope);

  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json'
  };

  if (useHeaderAuth) {
    if (cfg.clientId || cfg.clientSecret) {
      headers.Authorization = `Basic ${utf8ToBase64(`${cfg.clientId}:${cfg.clientSecret}`)}`;
    }
  } else {
    if (cfg.clientId) params.set('client_id', cfg.clientId);
    if (cfg.clientSecret) params.set('client_secret', cfg.clientSecret);
  }

  await syncNetHeaders(headers);

  console.info('[MatrixPost OAuth2] Solicitando token:', {
    tokenUrl: cfg.tokenUrl,
    grant_type: cfg.grantType,
    clientAuth: useHeaderAuth ? 'header (Basic)' : 'body',
    client_id: cfg.clientId ? `${cfg.clientId.slice(0, 6)}... (${cfg.clientId.length} chars)` : '(vacío)',
    client_secret: cfg.clientSecret ? `(${cfg.clientSecret.length} chars)` : '(vacío)',
    bodyKeys: Array.from(params.keys())
  });

  let res;
  try {
    res = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers,
      body: params.toString(),
      credentials: 'omit'
    });
  } catch (err) {
    throw new Error(`No se pudo conectar a ${cfg.tokenUrl}: ${err.message || 'Failed to fetch'}. Revisa certificado SSL o VPN.`);
  }

  const rawText = await res.text();
  let data = null;
  try { data = JSON.parse(rawText); } catch { /* respuesta no JSON */ }

  if (!res.ok) {
    const detail = data?.error_description || data?.error || data?.message || rawText.slice(0, 260);
    throw new Error(`OAuth 2.0 HTTP ${res.status}: ${detail || res.statusText}`);
  }

  if (!data || !data.access_token) {
    throw new Error(`HTTP ${res.status} recibido sin "access_token": ${rawText.slice(0, 220)}`);
  }

  return data;
}

/* ---------- Digest Auth ---------- */

export function parseDigestChallenge(wwwAuth = '') {
  const challenge = {};
  const re = /([a-zA-Z0-9_-]+)=(?:"([^"]*)"|([^\s,]*))/g;
  let m;
  while ((m = re.exec(wwwAuth)) !== null) {
    challenge[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
  }
  return challenge;
}

export async function buildDigestHeader(cfg = {}, challenge = {}, method = 'GET', uri = '/') {
  const username = cfg.username || '';
  const password = cfg.password || '';
  const realm = cfg.realm || challenge.realm || '';
  const nonce = cfg.nonce || challenge.nonce || '';
  const opaque = cfg.opaque || challenge.opaque || '';
  const algRaw = (cfg.algorithm || challenge.algorithm || 'MD5').toUpperCase();
  const isSha256 = algRaw.startsWith('SHA-256');
  const qopVal = cfg.qop || (challenge.qop ? challenge.qop.split(',')[0].trim() : '');

  const hashFn = async (txt) => (isSha256 ? bytesToHex(await shaHash('SHA-256', txt)) : md5Hex(txt));

  const ha1 = await hashFn(`${username}:${realm}:${password}`);
  const ha2 = await hashFn(`${method.toUpperCase()}:${uri}`);
  const nc = '00000001';
  const cnonce = randomToken(16);

  const response = qopVal
    ? await hashFn(`${ha1}:${nonce}:${nc}:${cnonce}:${qopVal}:${ha2}`)
    : await hashFn(`${ha1}:${nonce}:${ha2}`);

  const parts = [
    `username="${username}"`,
    `realm="${realm}"`,
    `nonce="${nonce}"`,
    `uri="${uri}"`,
    `algorithm=${algRaw}`,
    `response="${response}"`
  ];
  if (qopVal) parts.push(`qop=${qopVal}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  if (opaque) parts.push(`opaque="${opaque}"`);
  return `Digest ${parts.join(', ')}`;
}

/* ---------- JWT Bearer & ASAP ---------- */

async function buildHsJwt(cfg = {}) {
  const alg = cfg.algorithm || 'HS256';
  const hashMap = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' };
  const hashAlg = hashMap[alg] || 'SHA-256';

  let extraHeader = {};
  if (cfg.header && cfg.header.trim()) {
    try { extraHeader = JSON.parse(cfg.header); } catch { /* ignorar */ }
  }
  let payloadObj = {};
  if (cfg.payload && cfg.payload.trim()) {
    try { payloadObj = JSON.parse(cfg.payload); } catch { throw new Error('El Payload JWT no es un JSON válido.'); }
  }

  const headerB64 = base64UrlEncode(enc.encode(JSON.stringify({ alg, typ: 'JWT', ...extraHeader })));
  const payloadB64 = base64UrlEncode(enc.encode(JSON.stringify(payloadObj)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const secretBytes = cfg.isSecretBase64Encoded
    ? base64ToBytes(cfg.secret || '')
    : enc.encode(cfg.secret || '');
  const sig = await hmacRaw(hashAlg, secretBytes, signingInput);
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

async function buildAsapJwt(cfg = {}) {
  const pem = (cfg.privateKey || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  if (!pem) throw new Error('ASAP requiere Private Key en formato PKCS#8 PEM.');

  const keyData = base64ToBytes(pem);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const now = Math.floor(Date.now() / 1000);
  const exp = now + (Number(cfg.expiry) || 60);
  const header = { alg: 'RS256', typ: 'JWT', kid: cfg.kid || '' };
  const payload = {
    iss: cfg.issuer || '',
    aud: cfg.audience || '',
    iat: now,
    exp,
    jti: randomToken(16),
    ...(cfg.subject ? { sub: cfg.subject } : {})
  };

  const signingInput = `${base64UrlEncode(enc.encode(JSON.stringify(header)))}.${base64UrlEncode(enc.encode(JSON.stringify(payload)))}`;
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, enc.encode(signingInput)));
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

/* ---------- OAuth 1.0 ---------- */

function rfc3986(str = '') {
  return encodeURIComponent(String(str)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

async function applyOAuth1(cfg = {}, { url, method, headers }) {
  const u = new URL(url);
  const sigMethod = cfg.signatureMethod || 'HMAC-SHA1';
  const oauthParams = {
    oauth_consumer_key: cfg.consumerKey || '',
    oauth_nonce: randomToken(16),
    oauth_signature_method: sigMethod,
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_version: cfg.version || '1.0'
  };
  if (cfg.token) oauthParams.oauth_token = cfg.token;

  const allPairs = [];
  u.searchParams.forEach((v, k) => allPairs.push([rfc3986(k), rfc3986(v)]));
  Object.entries(oauthParams).forEach(([k, v]) => allPairs.push([rfc3986(k), rfc3986(v)]));
  allPairs.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)));

  const paramStr = allPairs.map(([k, v]) => `${k}=${v}`).join('&');
  const baseUrl = `${u.origin}${u.pathname}`;
  const baseStr = `${method.toUpperCase()}&${rfc3986(baseUrl)}&${rfc3986(paramStr)}`;
  const signingKey = `${rfc3986(cfg.consumerSecret || '')}&${rfc3986(cfg.tokenSecret || '')}`;

  let signature;
  if (sigMethod === 'PLAINTEXT') {
    signature = signingKey;
  } else {
    const alg = sigMethod === 'HMAC-SHA256' ? 'SHA-256' : 'SHA-1';
    signature = bytesToBase64(await hmacRaw(alg, signingKey, baseStr));
  }
  oauthParams.oauth_signature = signature;

  if (cfg.addParamsToHeader !== false) {
    const headerParts = [];
    if (cfg.realm) headerParts.push(`realm="${rfc3986(cfg.realm)}"`);
    Object.entries(oauthParams).forEach(([k, v]) => headerParts.push(`${k}="${rfc3986(v)}"`));
    headers.Authorization = `OAuth ${headerParts.join(', ')}`;
    return { url, headers };
  }

  Object.entries(oauthParams).forEach(([k, v]) => u.searchParams.set(k, v));
  return { url: u.toString(), headers };
}

/* ---------- Hawk, AWS SigV4 y Akamai EdgeGrid ---------- */

async function applyHawk(cfg = {}, { url, method, headers }) {
  const u = new URL(url);
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = cfg.nonce || randomToken(8);
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  const alg = (cfg.algorithm || 'sha256').toLowerCase() === 'sha1' ? 'SHA-1' : 'SHA-256';

  const normalized = [
    'hawk.1.header',
    ts,
    nonce,
    method.toUpperCase(),
    `${u.pathname}${u.search}`,
    u.hostname.toLowerCase(),
    port,
    '',
    cfg.extraData || '',
    ''
  ].join('\n');

  const mac = bytesToBase64(await hmacRaw(alg, cfg.authKey || '', normalized));
  const attrs = [`id="${cfg.authId || ''}"`, `ts="${ts}"`, `nonce="${nonce}"`, `mac="${mac}"`];
  if (cfg.extraData) attrs.push(`ext="${cfg.extraData}"`);
  if (cfg.app) attrs.push(`app="${cfg.app}"`);
  if (cfg.dlg) attrs.push(`dlg="${cfg.dlg}"`);
  headers.Authorization = `Hawk ${attrs.join(', ')}`;
  return { url, headers };
}

async function applyAwsV4(cfg = {}, { url, method, headers, bodyText }) {
  const u = new URL(url);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = cfg.region || 'us-east-1';
  const service = cfg.service || 'execute-api';

  const payloadHash = bytesToHex(await shaHash('SHA-256', bodyText || ''));
  headers['X-Amz-Date'] = amzDate;
  if (cfg.sessionToken) headers['X-Amz-Security-Token'] = cfg.sessionToken;

  const signHeaders = { host: u.host, 'x-amz-date': amzDate };
  if (cfg.sessionToken) signHeaders['x-amz-security-token'] = cfg.sessionToken;

  const sortedKeys = Object.keys(signHeaders).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${signHeaders[k].trim()}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const queryPairs = Array.from(u.searchParams.entries())
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)))
    .map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`)
    .join('&');

  const canonicalRequest = [
    method.toUpperCase(),
    u.pathname || '/',
    queryPairs,
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n');

  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    bytesToHex(await shaHash('SHA-256', canonicalRequest))
  ].join('\n');

  const kDate = await hmacRaw('SHA-256', `AWS4${cfg.secretKey || ''}`, dateStamp);
  const kRegion = await hmacRaw('SHA-256', kDate, region);
  const kService = await hmacRaw('SHA-256', kRegion, service);
  const kSigning = await hmacRaw('SHA-256', kService, 'aws4_request');
  const signature = bytesToHex(await hmacRaw('SHA-256', kSigning, stringToSign));

  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKey || ''}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return { url, headers };
}

async function applyAkamai(cfg = {}, { url, method, headers, bodyText }) {
  const u = new URL(url);
  const now = new Date();
  const ts = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}T${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}:${String(now.getUTCSeconds()).padStart(2, '0')}+0000`;
  const nonce = randomToken(16);
  const authHeader = `EG1-HMAC-SHA256 client_token=${cfg.clientToken || ''};access_token=${cfg.accessToken || ''};timestamp=${ts};nonce=${nonce};`;

  const contentHash = method.toUpperCase() === 'POST' && bodyText
    ? bytesToBase64(await shaHash('SHA-256', bodyText))
    : '';
  const dataToSign = [
    method.toUpperCase(),
    u.protocol.replace(':', ''),
    u.host,
    `${u.pathname}${u.search}`,
    '',
    contentHash,
    authHeader
  ].join('\t');

  const signingKey = bytesToBase64(await hmacRaw('SHA-256', cfg.clientSecret || '', ts));
  const signature = bytesToBase64(await hmacRaw('SHA-256', signingKey, dataToSign));
  headers.Authorization = `${authHeader}signature=${signature}`;
  return { url, headers };
}

/* ---------- Punto de entrada para aplicar Auth a una petición ---------- */

export async function applyAuth(auth, ctx) {
  const type = auth?.type || 'noauth';
  let url = ctx.url;
  const headers = { ...(ctx.headers || {}) };
  const method = ctx.method || 'GET';
  const bodyText = ctx.bodyText || '';

  if (type === 'noauth' || type === 'inherit') return { url, headers };

  if (type === 'apikey') {
    const cfg = auth.apikey || {};
    if (cfg.key) {
      if (cfg.in === 'query') url = appendQueryParam(url, cfg.key, cfg.value || '');
      else headers[cfg.key] = cfg.value || '';
    }
    return { url, headers };
  }

  if (type === 'bearer') {
    const token = auth.bearer?.token || '';
    if (token) headers.Authorization = `Bearer ${token}`;
    return { url, headers };
  }

  if (type === 'basic') {
    const cfg = auth.basic || {};
    headers.Authorization = `Basic ${utf8ToBase64(`${cfg.username || ''}:${cfg.password || ''}`)}`;
    return { url, headers };
  }

  if (type === 'jwt') {
    const cfg = auth.jwt || {};
    const token = await buildHsJwt(cfg);
    if (cfg.addTokenTo === 'query') {
      url = appendQueryParam(url, cfg.queryParamKey || 'token', token);
    } else {
      const prefix = cfg.headerPrefix !== undefined ? cfg.headerPrefix : 'Bearer';
      headers.Authorization = prefix ? `${prefix} ${token}` : token;
    }
    return { url, headers };
  }

  if (type === 'digest') {
    const cfg = auth.digest || {};
    if (cfg.realm && cfg.nonce) {
      const u = new URL(url);
      headers.Authorization = await buildDigestHeader(cfg, {}, method, `${u.pathname}${u.search}`);
    }
    return { url, headers };
  }

  if (type === 'oauth1') {
    return applyOAuth1(auth.oauth1 || {}, { url, method, headers });
  }

  if (type === 'oauth2') {
    const cfg = auth.oauth2 || {};
    const token = cfg.accessToken || '';
    if (token) {
      if (cfg.addTokenTo === 'query') {
        url = appendQueryParam(url, 'access_token', token);
      } else {
        const prefix = cfg.headerPrefix !== undefined ? cfg.headerPrefix : 'Bearer';
        headers.Authorization = prefix ? `${prefix} ${token}` : token;
      }
    }
    return { url, headers };
  }

  if (type === 'hawk') {
    return applyHawk(auth.hawk || {}, { url, method, headers });
  }

  if (type === 'awsv4') {
    return applyAwsV4(auth.awsv4 || {}, { url, method, headers, bodyText });
  }

  if (type === 'ntlm') {
    const cfg = auth.ntlm || {};
    const user = cfg.domain ? `${cfg.domain}\\${cfg.username || ''}` : (cfg.username || '');
    headers.Authorization = `Basic ${utf8ToBase64(`${user}:${cfg.password || ''}`)}`;
    return { url, headers };
  }

  if (type === 'akamai') {
    return applyAkamai(auth.akamai || {}, { url, method, headers, bodyText });
  }

  if (type === 'asap') {
    const token = await buildAsapJwt(auth.asap || {});
    headers.Authorization = `Bearer ${token}`;
    return { url, headers };
  }

  return { url, headers };
}
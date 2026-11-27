/**
 * MatrixPost — Motor de Autenticación (14 tipos Postman)
 * Autor: Ortega Avila, Miguel Angel
 */

const enc = new TextEncoder();

const toBytes = (s) => (s instanceof Uint8Array ? s : enc.encode(String(s ?? '')));
const toHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

function toBase64(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

function fromBase64(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toBase64Url(input) {
  const b64 = typeof input === 'string' ? toBase64(toBytes(input)) : toBase64(input);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function digestBytes(algo, data) {
  return new Uint8Array(await crypto.subtle.digest(algo, toBytes(data)));
}

async function hmacBytes(algo, key, data) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw', toBytes(key), { name: 'HMAC', hash: algo }, false, ['sign']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, toBytes(data)));
}

function randomHex(len = 16) {
  const buf = new Uint8Array(Math.ceil(len / 2));
  crypto.getRandomValues(buf);
  return toHex(buf).slice(0, len);
}

function rfc3986(str = '') {
  return encodeURIComponent(String(str)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function appendQueryParam(urlStr, key, val) {
  const u = new URL(urlStr);
  u.searchParams.set(key, val);
  return u.toString();
}

/* ---------- MD5 compacto (para Digest Auth y HMAC-MD5) ---------- */
function md5Bytes(input) {
  const bytes = toBytes(input);
  const len = bytes.length;
  const words = new Int32Array((((len + 8) >> 6) + 1) << 4);
  for (let i = 0; i < len; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8);
  words[len >> 2] |= 0x80 << ((len % 4) * 8);
  words[words.length - 2] = len * 8;

  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
  const s = [7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) | 0);
  const rotl = (x, n) => (x << n) | (x >>> (32 - n));

  for (let i = 0; i < words.length; i += 16) {
    let [A, B, C, D] = [a, b, c, d];
    for (let j = 0; j < 64; j++) {
      let f, g;
      if (j < 16) { f = (B & C) | (~B & D); g = j; }
      else if (j < 32) { f = (D & B) | (~D & C); g = (5 * j + 1) % 16; }
      else if (j < 48) { f = B ^ C ^ D; g = (3 * j + 5) % 16; }
      else { f = C ^ (B | ~D); g = (7 * j) % 16; }
      const shift = s[(j >> 4) * 4 + (j % 4)];
      const tmp = D;
      D = C;
      C = B;
      B = (B + rotl((A + f + K[j] + words[i + g]) | 0, shift)) | 0;
      A = tmp;
    }
    a = (a + A) | 0; b = (b + B) | 0; c = (c + C) | 0; d = (d + D) | 0;
  }
  const out = new Uint8Array(16);
  new DataView(out.buffer).setUint32(0, a, true);
  new DataView(out.buffer).setUint32(4, b, true);
  new DataView(out.buffer).setUint32(8, c, true);
  new DataView(out.buffer).setUint32(12, d, true);
  return out;
}

const md5Hex = (str) => toHex(md5Bytes(str));

/* ---------- Generadores por tipo de autenticación ---------- */

async function buildJwtToken(cfg) {
  const algoMap = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' };
  const alg = algoMap[cfg.algorithm] ? cfg.algorithm : 'HS256';
  let extraHeader = {};
  try { extraHeader = cfg.header ? JSON.parse(cfg.header) : {}; } catch { /* ignore */ }
  const headerObj = { alg, typ: 'JWT', ...extraHeader };
  const payloadStr = (cfg.payload || '{}').trim() || '{}';
  const signingInput = `${toBase64Url(JSON.stringify(headerObj))}.${toBase64Url(payloadStr)}`;
  const secretBytes = cfg.isSecretBase64Encoded ? fromBase64(cfg.secret || '') : toBytes(cfg.secret || '');
  const sig = await hmacBytes(algoMap[alg], secretBytes, signingInput);
  return `${signingInput}.${toBase64Url(sig)}`;
}

async function buildAsapToken(cfg) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + Math.max(10, Number(cfg.expiry) || 60);
  const header = { alg: 'RS256', typ: 'JWT', kid: cfg.kid || '' };
  const payload = { iss: cfg.issuer || '', aud: cfg.audience || '', iat: now, exp, jti: randomHex(24) };
  if (cfg.subject) payload.sub = cfg.subject;

  const pem = (cfg.privateKey || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  if (!pem) throw new Error('ASAP requiere una clave privada PEM (PKCS#8).');
  const key = await crypto.subtle.importKey(
    'pkcs8', fromBase64(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']
  );
  const input = `${toBase64Url(JSON.stringify(header))}.${toBase64Url(JSON.stringify(payload))}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, toBytes(input));
  return `${input}.${toBase64Url(new Uint8Array(sig))}`;
}

export function parseDigestChallenge(headerVal = '') {
  const params = {};
  const re = /(\w+)=(?:"([^"]*)"|([^\s,]+))/g;
  let m;
  while ((m = re.exec(headerVal)) !== null) params[m[1].toLowerCase()] = m[2] ?? m[3];
  return params;
}

export async function buildDigestHeader(cfg, challenge, method, uri) {
  const realm = challenge.realm || cfg.realm || '';
  const nonce = challenge.nonce || cfg.nonce || '';
  const qop = (challenge.qop || cfg.qop || '').split(',')[0].trim();
  const alg = (challenge.algorithm || cfg.algorithm || 'MD5').toUpperCase();
  const hashFn = async (s) => (alg.startsWith('SHA-256') ? toHex(await digestBytes('SHA-256', s)) : md5Hex(s));

  const nc = '00000001';
  const cnonce = randomHex(16);
  const ha1 = await hashFn(`${cfg.username || ''}:${realm}:${cfg.password || ''}`);
  const ha2 = await hashFn(`${method.toUpperCase()}:${uri}`);
  const response = qop
    ? await hashFn(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : await hashFn(`${ha1}:${nonce}:${ha2}`);

  const parts = [
    `username="${cfg.username || ''}"`, `realm="${realm}"`,
    `nonce="${nonce}"`, `uri="${uri}"`, `response="${response}"`, `algorithm=${alg}`
  ];
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  if (challenge.opaque || cfg.opaque) parts.push(`opaque="${challenge.opaque || cfg.opaque}"`);
  return `Digest ${parts.join(', ')}`;
}

async function buildOAuth1(cfg, method, urlStr) {
  const u = new URL(urlStr);
  const oauthParams = {
    oauth_consumer_key: cfg.consumerKey || '',
    oauth_nonce: randomHex(16),
    oauth_signature_method: cfg.signatureMethod || 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_version: cfg.version || '1.0'
  };
  if (cfg.token) oauthParams.oauth_token = cfg.token;

  const allPairs = [];
  u.searchParams.forEach((v, k) => allPairs.push([rfc3986(k), rfc3986(v)]));
  Object.entries(oauthParams).forEach(([k, v]) => allPairs.push([rfc3986(k), rfc3986(v)]));
  allPairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));

  const baseUrl = `${u.origin}${u.pathname}`;
  const baseStr = `${method.toUpperCase()}&${rfc3986(baseUrl)}&${rfc3986(allPairs.map(([k, v]) => `${k}=${v}`).join('&'))}`;
  const signingKey = `${rfc3986(cfg.consumerSecret || '')}&${rfc3986(cfg.tokenSecret || '')}`;

  let sig;
  if (oauthParams.oauth_signature_method === 'PLAINTEXT') sig = signingKey;
  else {
    const hashAlgo = oauthParams.oauth_signature_method === 'HMAC-SHA256' ? 'SHA-256' : 'SHA-1';
    sig = toBase64(await hmacBytes(hashAlgo, signingKey, baseStr));
  }
  oauthParams.oauth_signature = sig;

  if (cfg.addParamsToHeader !== false) {
    const entries = Object.entries(oauthParams).map(([k, v]) => `${k}="${rfc3986(v)}"`);
    if (cfg.realm) entries.unshift(`realm="${cfg.realm}"`);
    return { header: `OAuth ${entries.join(', ')}`, url: urlStr };
  }
  Object.entries(oauthParams).forEach(([k, v]) => u.searchParams.set(k, v));
  return { header: null, url: u.toString() };
}

async function buildHawkHeader(cfg, method, urlStr) {
  const u = new URL(urlStr);
  const ts = Math.floor(Date.now() / 1000);
  const nonce = cfg.nonce || randomHex(8);
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  const hashAlgo = (cfg.algorithm || 'sha256').toLowerCase() === 'sha1' ? 'SHA-1' : 'SHA-256';
  const normalized = [
    'hawk.1.header', ts, nonce, method.toUpperCase(),
    `${u.pathname}${u.search}`, u.hostname.toLowerCase(), port,
    '', cfg.extraData || '', ''
  ].join('\n');

  const mac = toBase64(await hmacBytes(hashAlgo, cfg.authKey || '', normalized));
  const attrs = [`id="${cfg.authId || ''}"`, `ts="${ts}"`, `nonce="${nonce}"`, `mac="${mac}"`];
  if (cfg.extraData) attrs.push(`ext="${cfg.extraData}"`);
  if (cfg.app) attrs.push(`app="${cfg.app}"`);
  if (cfg.dlg) attrs.push(`dlg="${cfg.dlg}"`);
  return `Hawk ${attrs.join(', ')}`;
}

async function buildAwsV4Headers(cfg, method, urlStr, headers, bodyText = '') {
  const u = new URL(urlStr);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = cfg.region || 'us-east-1';
  const service = cfg.service || 'execute-api';

  const payloadHash = toHex(await digestBytes('SHA-256', bodyText || ''));
  const canonHeadersMap = { host: u.host, 'x-amz-date': amzDate };
  if (cfg.sessionToken) canonHeadersMap['x-amz-security-token'] = cfg.sessionToken;
  Object.entries(headers).forEach(([k, v]) => {
    const lk = k.toLowerCase();
    if (lk === 'content-type') canonHeadersMap[lk] = String(v).trim();
  });

  const sortedKeys = Object.keys(canonHeadersMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${canonHeadersMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const queryPairs = [...u.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const canonicalQuery = queryPairs.map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`).join('&');

  const canonicalReq = [method.toUpperCase(), u.pathname || '/', canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, toHex(await digestBytes('SHA-256', canonicalReq))].join('\n');

  const kDate = await hmacBytes('SHA-256', `AWS4${cfg.secretKey || ''}`, dateStamp);
  const kRegion = await hmacBytes('SHA-256', kDate, region);
  const kService = await hmacBytes('SHA-256', kRegion, service);
  const kSigning = await hmacBytes('SHA-256', kService, 'aws4_request');
  const signature = toHex(await hmacBytes('SHA-256', kSigning, stringToSign));

  const out = {
    'X-Amz-Date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKey || ''}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  };
  if (cfg.sessionToken) out['X-Amz-Security-Token'] = cfg.sessionToken;
  return out;
}

async function buildAkamaiHeader(cfg, method, urlStr, bodyText = '') {
  const u = new URL(urlStr);
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const ts = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}+0000`;
  const nonce = randomHex(32);
  const authHead = `EG1-HMAC-SHA256 client_token=${cfg.clientToken || ''};access_token=${cfg.accessToken || ''};timestamp=${ts};nonce=${nonce};`;
  const contentHash = method.toUpperCase() === 'POST' && bodyText
    ? toBase64(await digestBytes('SHA-256', bodyText.slice(0, 131072)))
    : '';
  const dataToSign = [method.toUpperCase(), u.protocol.replace(':', ''), u.host, `${u.pathname}${u.search}`, '', contentHash, authHead].join('\t');
  const signingKey = toBase64(await hmacBytes('SHA-256', cfg.clientSecret || '', ts));
  const signature = toBase64(await hmacBytes('SHA-256', signingKey, dataToSign));
  return `${authHead}signature=${signature}`;
}

export function buildNtlmType1Header(cfg) {
  const domain = toBytes((cfg.domain || '').toUpperCase());
  const host = toBytes((cfg.workstation || 'MATRIXPOST').toUpperCase());
  const buf = new Uint8Array(32 + domain.length + host.length);
  const dv = new DataView(buf.buffer);
  buf.set(toBytes('NTLMSSP\0'), 0);
  dv.setUint32(8, 1, true);
  dv.setUint32(12, 0x00088207, true);
  dv.setUint16(16, domain.length, true); dv.setUint16(18, domain.length, true); dv.setUint32(20, 32, true);
  dv.setUint16(24, host.length, true);   dv.setUint16(26, host.length, true);   dv.setUint32(28, 32 + domain.length, true);
  buf.set(domain, 32);
  buf.set(host, 32 + domain.length);
  return `NTLM ${toBase64(buf)}`;
}

/* ---------- OAuth 2.0: Obtención directa de token y PKCE ---------- */

export async function generatePkcePair() {
  const verifier = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = toBase64Url(await digestBytes('SHA-256', verifier));
  return { verifier, challenge };
}

export async function fetchOAuth2Token(cfg) {
  if (!cfg.tokenUrl) throw new Error('Especifica la Access Token URL para OAuth 2.0.');
  const params = new URLSearchParams();
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  const grant = cfg.grantType || 'client_credentials';

  params.set('grant_type', grant);
  if (cfg.scope) params.set('scope', cfg.scope);
  if (grant === 'password') {
    params.set('username', cfg.username || '');
    params.set('password', cfg.password || '');
  } else if (grant === 'refresh_token') {
    params.set('refresh_token', cfg.refreshToken || '');
  } else if (grant === 'authorization_code') {
    params.set('code', cfg.code || '');
    if (cfg.redirectUri) params.set('redirect_uri', cfg.redirectUri);
    if (cfg.codeVerifier) params.set('code_verifier', cfg.codeVerifier);
  }

  if (cfg.clientAuth === 'header') {
    headers.Authorization = `Basic ${toBase64(toBytes(`${cfg.clientId || ''}:${cfg.clientSecret || ''}`))}`;
  } else {
    if (cfg.clientId) params.set('client_id', cfg.clientId);
    if (cfg.clientSecret) params.set('client_secret', cfg.clientSecret);
  }

  const res = await fetch(cfg.tokenUrl, { method: 'POST', headers, body: params.toString() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `HTTP ${res.status} al obtener token OAuth2`);
  }
  return data;
}

/* ---------- Punto de entrada principal ---------- */

export async function applyAuth(auth, ctx) {
  let { url, headers } = ctx;
  const { method, bodyText } = ctx;
  if (!auth || auth.type === 'noauth' || auth.type === 'inherit') return { url, headers };

  switch (auth.type) {
    case 'apikey': {
      const c = auth.apikey || {};
      if (c.key) {
        if (c.in === 'query') url = appendQueryParam(url, c.key, c.value || '');
        else headers[c.key] = c.value || '';
      }
      break;
    }
    case 'bearer': {
      const token = auth.bearer?.token || '';
      if (token) headers.Authorization = `Bearer ${token}`;
      break;
    }
    case 'basic': {
      const c = auth.basic || {};
      headers.Authorization = `Basic ${toBase64(toBytes(`${c.username || ''}:${c.password || ''}`))}`;
      break;
    }
    case 'jwt': {
      const c = auth.jwt || {};
      const token = await buildJwtToken(c);
      if (c.addTokenTo === 'query') url = appendQueryParam(url, c.queryParamKey || 'token', token);
      else headers.Authorization = `${c.headerPrefix || 'Bearer'} ${token}`.trim();
      break;
    }
    case 'digest': {
      const c = auth.digest || {};
      if (c.nonce) {
        const u = new URL(url);
        headers.Authorization = await buildDigestHeader(c, {}, method, `${u.pathname}${u.search}`);
      }
      break;
    }
    case 'oauth1': {
      const res = await buildOAuth1(auth.oauth1 || {}, method, url);
      if (res.header) headers.Authorization = res.header;
      url = res.url;
      break;
    }
    case 'oauth2': {
      const c = auth.oauth2 || {};
      if (c.accessToken) {
        if (c.addTokenTo === 'query') url = appendQueryParam(url, 'access_token', c.accessToken);
        else headers.Authorization = `${c.headerPrefix || 'Bearer'} ${c.accessToken}`.trim();
      }
      break;
    }
    case 'hawk':
      headers.Authorization = await buildHawkHeader(auth.hawk || {}, method, url);
      break;
    case 'awsv4': {
      const awsHeaders = await buildAwsV4Headers(auth.awsv4 || {}, method, url, headers, bodyText);
      Object.assign(headers, awsHeaders);
      break;
    }
    case 'akamai':
      headers.Authorization = await buildAkamaiHeader(auth.akamai || {}, method, url, bodyText);
      break;
    case 'asap':
      headers.Authorization = `Bearer ${await buildAsapToken(auth.asap || {})}`;
      break;
    case 'ntlm':
      headers.Authorization = buildNtlmType1Header(auth.ntlm || {});
      break;
  }

  return { url, headers };
}
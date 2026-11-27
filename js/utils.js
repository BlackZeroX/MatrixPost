/**
 * MatrixPost — Utilidades, Interpolación y Efecto Matrix
 * Autor: Ortega Avila, Miguel Angel
 */

const HTML_ENTITIES = {
  '&': '&' + 'amp;',
  '<': '&' + 'lt;',
  '>': '&' + 'gt;',
  '"': '&' + 'quot;',
  "'": '&' + '#39;'
};

export function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (ch) => HTML_ENTITIES[ch]);
}

function resolveDynamicVar(name) {
  switch (name) {
    case '$timestamp': return String(Math.floor(Date.now() / 1000));
    case '$isoTimestamp': return new Date().toISOString();
    case '$guid':
      return crypto.randomUUID
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
          });
    case '$randomInt': return String(Math.floor(Math.random() * 1001));
    case '$randomEmail': return `user_${Math.random().toString(36).slice(2, 8)}@matrix.local`;
    default: return null;
  }
}

export function interpolate(text, vars = {}) {
  if (typeof text !== 'string' || !text.includes('{{')) return text ?? '';
  return text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, rawKey) => {
    const key = rawKey.trim();
    if (Object.prototype.hasOwnProperty.call(vars, key)) return String(vars[key]);
    const dyn = resolveDynamicVar(key);
    return dyn !== null ? dyn : match;
  });
}

export function interpolateObject(obj, vars = {}) {
  if (typeof obj === 'string') return interpolate(obj, vars);
  if (Array.isArray(obj)) return obj.map((v) => interpolateObject(v, vars));
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[k] = interpolateObject(v, vars);
    return out;
  }
  return obj;
}

/** Extrae query params desde una URL respetando placeholders {{var}} */
export function parseQueryFromUrl(urlStr = '') {
  const qIndex = urlStr.indexOf('?');
  if (qIndex === -1) return [];
  const hashIndex = urlStr.indexOf('#', qIndex);
  const queryPart = hashIndex === -1 ? urlStr.slice(qIndex + 1) : urlStr.slice(qIndex + 1, hashIndex);
  if (!queryPart) return [];

  return queryPart.split('&').filter(Boolean).map((pair) => {
    const eqIdx = pair.indexOf('=');
    const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
    const rawVal = eqIdx === -1 ? '' : pair.slice(eqIdx + 1);
    return {
      key: safeDecode(rawKey),
      value: safeDecode(rawVal),
      description: '',
      enabled: true
    };
  });
}

/** Reconstruye la URL con los params habilitados */
export function buildUrlWithParams(baseUrl = '', params = []) {
  const hashIdx = baseUrl.indexOf('#');
  const hash = hashIdx === -1 ? '' : baseUrl.slice(hashIdx);
  const withoutHash = hashIdx === -1 ? baseUrl : baseUrl.slice(0, hashIdx);
  const qIdx = withoutHash.indexOf('?');
  const originPath = qIdx === -1 ? withoutHash : withoutHash.slice(0, qIdx);

  const active = (params || []).filter((p) => p.enabled !== false && (p.key || p.value));
  if (!active.length) return originPath + hash;

  const qs = active
    .map((p) => `${encodePreservingVars(p.key)}=${encodePreservingVars(p.value ?? '')}`)
    .join('&');
  return `${originPath}?${qs}${hash}`;
}

function encodePreservingVars(str = '') {
  return String(str).replace(/(\{\{[^}]+\}\})|([\s\S]+)/g, (m, varToken, plain) =>
    varToken ? varToken : encodeURIComponent(plain)
  );
}

function safeDecode(str) {
  try { return decodeURIComponent(str.replace(/\+/g, ' ')); } catch { return str; }
}

/** Evalúa rutas simples estilo JSONPath: $.data.items[0].token o data.token */
export function getByJsonPath(obj, path = '') {
  if (!obj || !path) return undefined;
  const clean = path.trim().replace(/^\$\.?/, '');
  if (!clean) return obj;
  const tokens = clean
    .replace(/\[(\d+)\]/g, '.$1')
    .replace(/\['([^']+)'\]|\["([^"]+)"\]/g, '.$1$2')
    .split('.')
    .filter(Boolean);
  let current = obj;
  for (const key of tokens) {
    if (current == null || typeof current !== 'object') return undefined;
    current = current[key];
  }
  return current;
}

export function highlightJson(jsonText) {
  const safe = String(jsonText)
    .replace(/&/g, HTML_ENTITIES['&'])
    .replace(/</g, HTML_ENTITIES['<'])
    .replace(/>/g, HTML_ENTITIES['>']);

  return safe.replace(
    /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
    (match) => {
      let cls = 'tok-number';
      if (match.startsWith('"')) cls = match.endsWith(':') ? 'tok-key' : 'tok-string';
      else if (match === 'true' || match === 'false') cls = 'tok-boolean';
      else if (match === 'null') cls = 'tok-null';
      return `<span class="${cls}">${match}</span>`;
    }
  );
}

export function highlightXml(xmlText) {
  const LT = HTML_ENTITIES['<'];
  const GT = HTML_ENTITIES['>'];
  const QUOT = HTML_ENTITIES['"'];
  const tagRe = new RegExp(`(${LT}\\/?[\\w:-]+)((?:(?!${GT}).)*?)(\\/?${GT})`, 'g');
  const attrRe = new RegExp(`([\\w:-]+)=(${QUOT}.*?${QUOT})`, 'g');

  return escapeHtml(xmlText).replace(tagRe, (_, open, attrs = '', close) => {
    const styledAttrs = attrs.replace(
      attrRe,
      '<span class="tok-attr">$1</span>=<span class="tok-string">$2</span>'
    );
    return `<span class="tok-tag">${open}</span>${styledAttrs}<span class="tok-tag">${close}</span>`;
  });
}

export function formatBytes(bytes = 0) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

export function downloadFile(filename, content, mime = 'application/json') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyToClipboard(text) {
  await navigator.clipboard.writeText(text);
  showToast('Copiado al portapapeles');
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'warn' ? 'toast-warn' : ''}`;
  el.textContent = `> ${message}`;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/** Efecto lluvia Matrix en el canvas de fondo */
export function initMatrixRain(enabled = true) {
  const canvas = document.getElementById('matrix-rain');
  if (!canvas) return { setEnabled: () => {} };
  const ctx = canvas.getContext('2d');
  const chars = 'アイウエオカキクケコサシスセソタチツテト0123456789MATRIX<>/{}';
  const fontSize = 14;
  let drops = [];
  let timer = null;
  let isEnabled = enabled;

  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    drops = Array(Math.ceil(canvas.width / fontSize)).fill(1);
  };

  const draw = () => {
    ctx.fillStyle = 'rgba(2, 5, 2, 0.08)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#00ff41';
    ctx.font = `${fontSize}px monospace`;

    for (let i = 0; i < drops.length; i++) {
      const char = chars[Math.floor(Math.random() * chars.length)];
      ctx.fillText(char, i * fontSize, drops[i] * fontSize);
      if (drops[i] * fontSize > canvas.height && Math.random() > 0.975) drops[i] = 0;
      drops[i]++;
    }
  };

  const start = () => {
    if (timer) return;
    canvas.classList.remove('disabled');
    timer = setInterval(draw, 55);
  };

  const stop = () => {
    clearInterval(timer);
    timer = null;
    canvas.classList.add('disabled');
  };

  resize();
  window.addEventListener('resize', resize);
  if (isEnabled) start(); else stop();

  return {
    setEnabled(flag) {
      isEnabled = Boolean(flag);
      if (isEnabled) start(); else stop();
    }
  };
}
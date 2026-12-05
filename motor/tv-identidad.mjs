// Lee, sin conectar, quién responde en el puerto de depuración.
// Si no se puede saber, o el nombre es genérico, no cambia nada (igual que 0.13.22).

export const MENSAJE_GUARDAR = 'Entra en la ventana de TradingView que abrió Profito, inicia sesión y abre un gráfico (NQ).';

const GENERICOS = new Set([
  'mozilla', 'applewebkit', 'chrome', 'safari', 'electron', 'version',
  'mobile', 'edg', 'edge', 'opr', 'opera', 'firefox', 'headlesschrome',
]);

export function mensajePuertoAjeno(nombre) {
  const quien = nombre || 'Otro programa';
  return `${quien} está usando el puerto de TradingView (9222). Ciérralo y vuelve a abrir Profito.`;
}

function nombreLegible(token) {
  const limpio = String(token || '').replace(/[._]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return limpio.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function nombreDeUserAgent(ua) {
  const tokens = String(ua || '').match(/([A-Za-z][\w.-]*)\/(\d[\w.]*)/g) || [];
  for (const tok of tokens) {
    const nombre = tok.split('/')[0];
    if (!nombre || GENERICOS.has(nombre.toLowerCase())) continue;
    if (/tradingview|tvdesktop/i.test(nombre)) continue;
    return nombreLegible(nombre);
  }
  return '';
}

// body: texto de /json/version. ok: si esa petición respondió 200.
// Sin respuesta, JSON ilegible, sin User-Agent o solo tokens genéricos → ajeno false.
export function juzgarVersionCdp(body, ok) {
  if (!ok) return { ajeno: false, aviso: '' };
  let j = null;
  try { j = JSON.parse(String(body ?? '')); } catch { return { ajeno: false, aviso: '' }; }
  if (!j || typeof j !== 'object') return { ajeno: false, aviso: '' };
  const ua = String(j['User-Agent'] || j.userAgent || '').trim();
  const browser = String(j.Browser || j.browser || '').trim();
  if (!ua) return { ajeno: false, aviso: '' };
  if (/tradingview|tvdesktop/i.test(`${browser}\n${ua}`)) return { ajeno: false, aviso: '' };
  const nombre = nombreDeUserAgent(ua);
  if (!nombre) return { ajeno: false, aviso: '' };
  return { ajeno: true, nombre, aviso: mensajePuertoAjeno(nombre) };
}

export function mensajeDeGuardar(motivo) {
  return /guardar 40[13]\b/.test(String(motivo || '')) ? MENSAJE_GUARDAR : '';
}

export function avisoUnaVez(anterior, aviso) {
  const actual = aviso || '';
  return { escribir: !!(actual && actual !== anterior), actual };
}

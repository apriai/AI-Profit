// Lectura del registro de eventos acotada por tiempo. El archivo crece al final:
// para un día o las últimas horas se lee la cola y no se parsea el historial anterior.
import fs from 'node:fs';

const DIA = 86400000;

function stat(file) {
  try { return fs.statSync(file); } catch { return null; }
}

function parsear(texto) {
  const out = [];
  for (const line of texto.split('\n')) {
    if (!line) continue;
    try {
      const x = JSON.parse(line);
      if (x && x.at) out.push(x);
    } catch { /* línea a medias o rota */ }
  }
  return out;
}

function leerTodo(file) {
  try { return parsear(fs.readFileSync(file, 'utf8')); } catch { return []; }
}

// Lee desde el final hasta cruzar `desdeMs`. El archivo crece en orden, pero una
// sola línea con hora vieja (un `at` de otro día pegado al final) no puede cortar
// el día: si no, el historial se queda en el último trade. Se para al ver una
// racha de eventos viejos, que es el borde de verdad.
const RACHA_VIEJA = 40;
export function leerCola(file, desdeMs, chunk = 256 * 1024, opt = null) {
  const st = stat(file);
  if (!st || !st.size) return [];
  const fd = fs.openSync(file, 'r');
  try {
    let pos = st.size;
    let suffix = Buffer.alloc(0);
    const recientes = [];
    let listo = false;
    let seguidosViejos = 0;
    while (pos > 0 && !listo) {
      const n = Math.min(chunk, pos);
      pos -= n;
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, pos);
      const cur = Buffer.concat([buf, suffix]);
      let start = 0;
      if (pos > 0) {
        const nl = cur.indexOf(0x0a);
        if (nl < 0) { suffix = cur; continue; }
        suffix = cur.subarray(0, nl);
        start = nl + 1;
      } else suffix = Buffer.alloc(0);
      const partes = cur.subarray(start).toString('utf8').split('\n');
      for (let i = partes.length - 1; i >= 0; i--) {
        const line = partes[i].replace(/\r$/, '');
        if (!line) continue;
        let ev = null;
        try { ev = JSON.parse(line); } catch { continue; }
        if (!ev) continue;
        // Un fin_trade viejo, sin hora, solo lo pide el dibujo de TradingView.
        // No cuenta como evento viejo: no corta ni reinicia la racha.
        if (!ev.at) {
          if (opt && opt.conservarSinAt) recientes.push(ev);
          continue;
        }
        const t = Date.parse(ev.at);
        if (Number.isFinite(desdeMs) && Number.isFinite(t) && t < desdeMs) {
          if (++seguidosViejos >= RACHA_VIEJA) { listo = true; break; }
          continue;
        }
        seguidosViejos = 0;
        recientes.push(ev);
      }
    }
    recientes.reverse();
    return recientes;
  } finally {
    fs.closeSync(fd);
  }
}

let cache = null;

export function leerEventosDesde(file, desdeMs, chunk) {
  const st = stat(file);
  if (!st) return [];
  const completo = desdeMs == null || !Number.isFinite(+desdeMs);
  if (cache && cache.file === file && cache.mtime === st.mtimeMs && cache.size === st.size) {
    if (cache.desdeMs == null) return completo ? cache.rows : cache.rows.filter(x => Date.parse(x.at) >= +desdeMs);
    if (!completo && cache.desdeMs <= +desdeMs) return cache.rows.filter(x => Date.parse(x.at) >= +desdeMs);
  }
  const rows = completo ? leerTodo(file) : leerCola(file, +desdeMs, chunk);
  cache = { file, mtime: st.mtimeMs, size: st.size, desdeMs: completo ? null : +desdeMs, rows };
  return rows;
}

export function limpiarCacheEventos() { cache = null; }

const fmtRelojNY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});
function relojNY(t) {
  const parts = Object.fromEntries(fmtRelojNY.formatToParts(new Date(t)).map(p => [p.type, p.value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
}
function buscarHoraNY(iso, hora, minuto, semillaUtc) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null;
  const [y, m, d] = iso.split('-').map(Number);
  let t = semillaUtc;
  const want = Date.UTC(y, m - 1, d, hora, minuto);
  for (let i = 0; i < 8; i++) {
    const got = relojNY(t);
    if (got === want) return t;
    t += want - got;
  }
  return t;
}
// 16:00 ET del día de calendario anterior: ahí empieza la sesión que se etiqueta `iso`.
export function inicioDiaFarm(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null;
  const prev = new Date(iso + 'T00:00:00Z');
  prev.setUTCDate(prev.getUTCDate() - 1);
  const dia = prev.toISOString().slice(0, 10);
  const [y, m, d] = dia.split('-').map(Number);
  return buscarHoraNY(dia, 16, 0, Date.UTC(y, m - 1, d, 21, 0, 0));
}
// 00:00 ET de ese día de calendario. El dibujo de TradingView usa el día civil, no la sesión.
export function medianocheNY(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return buscarHoraNY(iso, 0, 0, Date.UTC(y, m - 1, d, 5, 0, 0));
}
// Cola suficiente para el detalle de un cierre. Si la apertura es más vieja, se ensancha.
// Si el cierre no aparece en esa cola, se lee el archivo entero: el detalle queda igual que antes.
const MARGEN_DETALLE_MS = 600000;
export function cargarEventosDetalle(file, atMs) {
  if (!Number.isFinite(atMs)) return [];
  const ms = x => Date.parse(x);
  const cierreDe = f => ms(f.cerradaEn || f.fin || f.at);
  const elegir = (lista) => {
    let f = null, best = 120000;
    for (const x of lista) {
      if (!x || x.type !== 'fin_trade') continue;
      const d = Math.abs(cierreDe(x) - atMs);
      if (d < best) { best = d; f = x; }
    }
    return f;
  };
  const desde = atMs - MARGEN_DETALLE_MS;
  const base = leerEventosDesde(file, desde).filter(x => x && x.at);
  const f = elegir(base);
  if (!f) return leerEventosDesde(file, null).filter(x => x && x.at);
  const t0 = ms(f.abiertaEn) || (cierreDe(f) - (Number(f.duracionSeg) || 0) * 1000);
  const need = t0 - 5000;
  if (Number.isFinite(need) && need < desde) return leerEventosDesde(file, need).filter(x => x && x.at);
  return base;
}

export const MS_HORA = 3600000;
export const MS_DIA = DIA;

// Junta el día que se muestra en Historial y en la barra.
// El bróker a veces devuelve solo el último fill. El registro a veces trae una
// hora vieja en medio. Ninguno de los dos puede esconder el resto del día.
// No envía órdenes. No lee disco: el servidor le pasa lo que ya cargó.
import { mismaCuenta } from './sesion-saldo.mjs';

const r2 = x => Math.round(x * 100) / 100;

export function guardadosDe(historial) {
  const cuentas = historial && historial.cuentas;
  if (!cuentas || typeof cuentas !== 'object') return [];
  const out = [];
  for (const [k, c] of Object.entries(cuentas)) {
    const trades = c && Array.isArray(c.trades) ? c.trades : [];
    for (const t of trades) if (t && typeof t === 'object') out.push({ ...t, cuenta: t.cuenta || k });
  }
  return out;
}

function puntaje(t) {
  let s = 0;
  if (t && typeof t.pnl === 'number' && Number.isFinite(t.pnl)) s += 4;
  if (!t || t.aprox !== true) s += 2;
  if (t && t.fuente === 'broker') s += 1;
  return s;
}

function prefer(a, b) {
  const bGana = puntaje(b) >= puntaje(a);
  const w = bGana ? { ...a, ...b } : { ...b, ...a };
  w.cuenta = (bGana ? b.cuenta || a.cuenta : a.cuenta || b.cuenta) || a.cuenta || b.cuenta;
  return w;
}

function mismo(a, b) {
  if (!a || !b || a.at !== b.at) return false;
  if ((a.direccion || '') !== (b.direccion || '')) return false;
  if (String(a.tamano || '') !== String(b.tamano || '')) return false;
  if (a.cuenta && b.cuenta && !mismaCuenta(a.cuenta, b.cuenta)) return false;
  return true;
}

function cuentasCompat(a, b) {
  if (!a.cuenta || !b.cuenta) return true;
  return mismaCuenta(a.cuenta, b.cuenta);
}

// `vivos` es lo que acaba de armar el bróker y la granja. `guardados` es el
// historial/<dia>.json (también el de una versión anterior). No se borra un
// trade guardado porque esta lectura del bróker no lo trajo.
export function completarDia(vivos, guardados) {
  const out = [];
  for (const t of guardados || []) if (t && t.at) out.push({ ...t });
  for (const t of vivos || []) {
    if (!t || !t.at) continue;
    if (t.fuente === 'granja') {
      const dup = out.some(x => x.fuente !== 'granja' && x.direccion === t.direccion && String(x.tamano || '') === String(t.tamano || '') && cuentasCompat(x, t) && Math.abs(Date.parse(x.at) - Date.parse(t.at)) < 15000);
      if (dup) continue;
    }
    const i = out.findIndex(x => mismo(x, t));
    if (i >= 0) out[i] = prefer(out[i], t);
    else out.push({ ...t });
  }
  out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return out;
}

export function mismaLista(a, b) {
  const k = t => `${t && t.at}|${t && t.direccion}|${t && t.tamano}|${t && t.pnl}`;
  const A = [...(a || [])].map(k).sort();
  const B = [...(b || [])].map(k).sort();
  return A.length === B.length && A.every((x, i) => x === B[i]);
}

export function gruposCuenta(trades) {
  const grupos = [];
  for (const t of trades || []) {
    const id = (t && t.cuenta) || '';
    let g = grupos.find(x => x.id === id || (id && x.id && mismaCuenta(x.id, id)));
    if (!g) { g = { id, trades: [] }; grupos.push(g); }
    g.trades.push(t);
  }
  return grupos;
}

// La caché de fills no se reemplaza con la lectura corta: se acumula por id.
// Si cambia la cuenta, no se mezclan. Se sueltan los de hace más de 48 h.
export function unirEjecuciones(prev, next, ahora = Date.now()) {
  if (!next || !Array.isArray(next.ex)) return prev || next || null;
  if (!prev || !Array.isArray(prev.ex)) return next;
  if (prev.cuenta && next.cuenta && String(prev.cuenta) !== String(next.cuenta)) return next;
  const clave = x => (x && x.id != null && String(x.id) !== '' ? 'id:' + x.id : `t:${x && x.time}|${x && x.price}|${x && x.side}|${x && x.qty}|${x && x.symbol}`);
  const map = new Map();
  for (const x of [...prev.ex, ...next.ex]) if (x) map.set(clave(x), x);
  const corte = ahora - 48 * 3600 * 1000;
  const ex = [...map.values()].filter(x => {
    const t = +x.time;
    return !Number.isFinite(t) || t <= 0 || t >= corte;
  });
  return { ...next, cuenta: next.cuenta || prev.cuenta, ex };
}

export function sumaPnl(trades) {
  return r2((trades || []).reduce((a, t) => a + (typeof t.pnl === 'number' && Number.isFinite(t.pnl) ? t.pnl : 0), 0));
}

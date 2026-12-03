// Junta el día que se muestra en Historial, en la métrica y en la barra.
// Durante el día el bróker solo lee la cuenta activa, y a veces devuelve una
// lista vacía o solo el último fill. Eso no puede tapar el historial/<día>.json
// de las otras cuentas ni un trade que TradingView ya no devuelve.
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

// La clave es cuenta + abierta + at + tamaño. Si el archivo viejo no trae la
// hora de apertura, el trade en vivo con el mismo cierre, tamaño y cuenta es
// el mismo: lo reemplaza, no se duplica. Dos aperturas distintas son dos trades.
function mismo(a, b) {
  if (!a || !b || a.at !== b.at) return false;
  if (String(a.tamano || '') !== String(b.tamano || '')) return false;
  const xa = a.abierta ? String(a.abierta) : '';
  const yb = b.abierta ? String(b.abierta) : '';
  if (xa && yb && xa !== yb) return false;
  if (a.cuenta && b.cuenta && !mismaCuenta(a.cuenta, b.cuenta)) return false;
  return true;
}

// Neto del bróker: el P&L ya trae la comisión real. Un aproximado (granja,
// sin neto, o marcado aprox) no se mezcla con ese trade: se queda uno entero.
const CAMPOS_DINERO = ['pnl', 'pnlBruto', 'comision', 'entrada', 'salida', 'entradaProm', 'salidaProm'];
export function esBrokerNeto(t) {
  return !!(t && t.fuente === 'broker' && t.neto === true && t.aprox !== true && typeof t.pnl === 'number' && Number.isFinite(t.pnl));
}
export function preferirTrade(actual, entrante) {
  if (!actual) return entrante ? { ...entrante } : entrante;
  if (!entrante) return { ...actual };
  const a = esBrokerNeto(actual);
  const b = esBrokerNeto(entrante);
  if (a && !b) return { ...actual };
  if (!a && b) return { ...entrante };
  if (a && b) {
    const incompleto = CAMPOS_DINERO.some((k) => typeof actual[k] === 'number' && (entrante[k] == null || entrante[k] === ''));
    if (incompleto) return { ...actual };
    const cambia = CAMPOS_DINERO.some((k) => typeof actual[k] === 'number' && typeof entrante[k] === 'number' && Math.abs(actual[k] - entrante[k]) >= 0.01);
    if (cambia) return { ...entrante };
    return { ...actual };
  }
  return { ...entrante };
}

function cuentasCompat(a, b) {
  if (!a.cuenta || !b.cuenta) return true;
  return mismaCuenta(a.cuenta, b.cuenta);
}

// `vivos` es lo que acaba de armar el bróker y la granja. `guardados` es el
// historial/<dia>.json (también el de una versión anterior). No se borra un
// trade guardado porque esta lectura del bróker no lo trajo. Si los dos son
// el mismo trade, manda el neto del bróker, entero: un aproximado no le cambia
// el P&L ni un precio.
export function completarDia(vivos, guardados) {
  const out = [];
  // El archivo puede traer la misma cuenta dos veces (el id completo y la
  // máscara). Es un solo trade: no se suma otra vez.
  const meter = (t) => {
    if (!t || !t.at) return;
    const i = out.findIndex(x => mismo(x, t));
    if (i >= 0) out[i] = preferirTrade(out[i], t);
    else out.push({ ...t });
  };
  for (const t of guardados || []) meter(t);
  for (const t of vivos || []) {
    if (!t || !t.at) continue;
    if (t.fuente === 'granja') {
      const dup = out.some(x => x.fuente !== 'granja' && x.direccion === t.direccion && String(x.tamano || '') === String(t.tamano || '') && cuentasCompat(x, t) && Math.abs(Date.parse(x.at) - Date.parse(t.at)) < 15000);
      if (dup) continue;
    }
    meter(t);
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

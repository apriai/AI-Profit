// Saldo al empezar la sesión (16:00 ET → 16:00 ET) y el P&L neto de esa cuenta.
// El neto es el saldo de ahora menos ese saldo inicial: el saldo ya trae las comisiones.
// No envía órdenes. El archivo con los saldos vive en la carpeta de datos y no se sube.
import fs from 'node:fs';
import path from 'node:path';

const ARCHIVO = 'sesion-saldo.json';
const r2 = x => Math.round(x * 100) / 100;
const fmtDiaSesion = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false });

export function diaSesion(t = Date.now()) {
  const p = Object.fromEntries(fmtDiaSesion.formatToParts(new Date(t)).map(x => [x.type, x.value]));
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
  if ((+p.hour % 24) >= 16) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function mismaCuenta(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (!x || !y) return false;
  if (x === y) return true;
  const mask = s => s.replace(/\b([A-Za-z][A-Za-z0-9]{3})[A-Za-z0-9]{4,}([A-Za-z0-9]{3})\b/g, '$1…$2');
  return mask(x) === y || mask(y) === x || mask(x) === mask(y);
}

// Un trade sirve para reconstruir el inicio solo si el bróker lo dio cerrado y neto.
// Un aproximado (la lectura de ejecuciones se quedó a medias) o un pnl vacío no sirve.
export function tradeFiable(t) {
  if (!t || typeof t !== 'object') return false;
  if (t.aprox === true) return false;
  if (typeof t.pnl !== 'number' || !Number.isFinite(t.pnl)) return false;
  if (t.granja === true) return false;
  return t.fuente === 'broker';
}

export function inicioReconstruido(balance, trades) {
  if (typeof balance !== 'number' || !Number.isFinite(balance)) return null;
  if (!Array.isArray(trades) || !trades.length) return null;
  if (!trades.every(tradeFiable)) return null;
  return r2(balance - trades.reduce((a, t) => a + t.pnl, 0));
}

export function esInicioProvisional(fuente) {
  return String(fuente || '') === 'primera lectura';
}

export const FUENTE_CUENTA_NUEVA = 'cuenta nueva: saldo del plan';
// Qué tan firme es cada fuente del saldo de inicio. Una foto se reemplaza solo por una fuente más firme.
const RANGO = {
  'saldo de sesión del bróker': 5,
  [FUENTE_CUENTA_NUEVA]: 4,
  'saldo ya visto al empezar la sesión': 3,
  'saldo menos trades del bróker': 2,
  'primera lectura': 1,
};
export const rangoFuente = f => RANGO[String(f || '')] ?? 0;
export const esInicioFirme = f => rangoFuente(f) >= RANGO[FUENTE_CUENTA_NUEVA];
const finito = x => typeof x === 'number' && Number.isFinite(x);

// ¿La granja ya sabía de esta cuenta antes de la sesión de hoy? Una foto de otro día o
// trades en el historial de otro día. Si sí, no es una cuenta de hoy.
const memoHuella = new Map();
export function huellaPrevia(dir, session, id, store = null) {
  const k = `${dir}|${session}|${id}`;
  const m = memoHuella.get(k);
  if (m && Date.now() - m.at < 60000) return m.v;
  let v = false;
  const st = store || leerStore(dir);
  for (const [k2, porDia] of Object.entries((st && st.cuentas) || {})) {
    if (!mismaCuenta(k2, id)) continue;
    if (Object.keys(porDia || {}).some(d => d < session)) { v = true; break; }
  }
  if (!v) {
    try {
      for (const f of fs.readdirSync(path.join(dir, 'historial'))) {
        const mm = f.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
        if (!mm || mm[1] >= session) continue;
        let h = null;
        try { h = JSON.parse(fs.readFileSync(path.join(dir, 'historial', f), 'utf8').replace(/^\uFEFF/, '')); } catch { continue; }
        if (Object.keys((h && h.cuentas) || {}).some(k2 => mismaCuenta(k2, id))) { v = true; break; }
      }
    } catch {}
  }
  memoHuella.set(k, { at: Date.now(), v });
  return v;
}

// ¿La granja ya traía historia con otras cuentas (alguna con un día anterior)? Si todas las cuentas
// son de hoy es una instalación nueva: se leen todas a la vez y ninguna es «comprada hoy».
export function granjaConHistoria(sodCuentas, id, session) {
  return Object.entries(sodCuentas || {}).some(([k, x]) => k !== id && x && (x.prev || (x.day && x.day < session)));
}

// Una evaluación que la granja ve por primera vez, con la granja ya funcionando y sin ninguna
// huella de otro día, es una cuenta comprada hoy: su sesión de hoy empieza en el saldo del plan.
// La primera lectura no sirve: la cuenta pudo operar antes de que la granja la leyera, y el
// historial (que solo guarda lo que el bróker devolvió con esa cuenta activa) no tiene esos trades.
// Devuelve el saldo del plan, o null si esta cuenta no cumple.
export function inicioCuentaNueva(id, s, sodCuentas, { session, huella = null } = {}) {
  if (!s || s.day !== session || s.gone || s.prev) return null;
  if (s.type && s.type !== 'eval') return null;
  if (esInicioFirme(s.sesionFuente)) return null;
  if (!finito(s.inicio) || !(s.inicio > 0)) return null;
  if (!granjaConHistoria(sodCuentas, id, session)) return null;
  if (typeof huella === 'function' && huella()) return null;
  return s.inicio;
}

export function cuentasNuevasHoy(dir, now = Date.now(), store = null) {
  const session = diaSesion(now);
  let sod = null;
  try { sod = JSON.parse(fs.readFileSync(path.join(dir, 'sod.json'), 'utf8')); } catch { return {}; }
  const cuentas = (sod && sod.accounts) || {};
  const out = {};
  for (const [id, s] of Object.entries(cuentas)) {
    const plan = inicioCuentaNueva(id, s, cuentas, { session, huella: () => huellaPrevia(dir, session, id, store) });
    if (plan != null) out[id] = plan;
  }
  return out;
}

// Una primera lectura tardía no se queda congelada: si más tarde hay saldo de sesión
// del bróker o trades netos del bróker, se corrige el inicio.
export function corregirInicioProvisional(inicio, { balance, trades, sessionStart } = {}) {
  if (!inicio || inicio.prev || !esInicioProvisional(inicio.fuente || inicio.sesionFuente)) return null;
  const anterior = inicio.bal ?? inicio.balance;
  if (typeof sessionStart === 'number' && Number.isFinite(sessionStart)) {
    const bal = r2(sessionStart);
    if (typeof anterior === 'number' && bal === r2(anterior)) return null;
    return { bal, fuente: 'saldo de sesión del bróker' };
  }
  const recon = inicioReconstruido(balance, trades);
  if (recon == null) return null;
  if (typeof anterior === 'number' && recon === r2(anterior)) return null;
  return { bal: recon, fuente: 'saldo menos trades del bróker' };
}

function inicioPara(inicios, id) {
  if (!inicios || !id) return null;
  if (typeof inicios[id] === 'number' && Number.isFinite(inicios[id])) return inicios[id];
  for (const k of Object.keys(inicios)) if (mismaCuenta(k, id) && typeof inicios[k] === 'number' && Number.isFinite(inicios[k])) return inicios[k];
  return null;
}

// Si ya hay foto de esta sesión, no se mueve, salvo que llegue una fuente más firme (ver RANGO):
// saldo de sesión del bróker > cuenta nueva de hoy (saldo del plan) > saldo que el servidor ya vio
// al empezar > saldo − trades netos del bróker > primera lectura. Si no hay foto, se crea con la
// más firme que haya.
export function aplicarLectura(store, { id, balance, now = Date.now(), trades = null, inicioConocido = null, inicioNueva = null } = {}) {
  const session = diaSesion(now);
  const idKey = String(id || '');
  const vacio = { session, sessionStartBalance: null, sessionPnl: null, fuente: null, creado: false };
  if (!idKey) return vacio;
  const cuentas = (store.cuentas ||= {});
  const porDia = (cuentas[idKey] ||= {});
  let snap = porDia[session];
  let creado = false;
  let start = null;
  let fuente = null;
  if (finito(inicioNueva)) {
    start = r2(inicioNueva);
    fuente = FUENTE_CUENTA_NUEVA;
  } else if (finito(inicioConocido)) {
    start = r2(inicioConocido);
    fuente = 'saldo ya visto al empezar la sesión';
  } else {
    const recon = inicioReconstruido(balance, trades);
    if (recon != null) {
      start = recon;
      fuente = 'saldo menos trades del bróker';
    } else if (finito(balance)) {
      start = r2(balance);
      fuente = 'primera lectura';
    }
  }
  const hayFoto = snap && finito(snap.balance);
  if (!hayFoto) {
    if (start == null) return vacio;
    snap = porDia[session] = { balance: start, at: new Date(now).toISOString(), fuente };
    creado = true;
  } else if (start != null && rangoFuente(fuente) > rangoFuente(snap.fuente)) {
    const nuevo = { balance: start, at: new Date(now).toISOString(), fuente };
    if (r2(snap.balance) !== start) nuevo.corregidoDe = snap.balance;
    snap = porDia[session] = nuevo;
    creado = true;
  }
  const sessionStartBalance = snap.balance;
  const sessionPnl = finito(balance) ? r2(balance - sessionStartBalance) : null;
  return { session, sessionStartBalance, sessionPnl, fuente: snap.fuente, creado };
}

export function leerStore(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, ARCHIVO), 'utf8'));
    if (j && j.cuentas && typeof j.cuentas === 'object') return { cuentas: j.cuentas };
  } catch {}
  return { cuentas: {} };
}

export function guardarStore(dir, store) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, ARCHIVO + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, path.join(dir, ARCHIVO));
}

export function iniciosConocidos(dir, state, now = Date.now()) {
  const session = diaSesion(now);
  const out = {};
  try {
    const sod = JSON.parse(fs.readFileSync(path.join(dir, 'sod.json'), 'utf8'));
    for (const [id, s] of Object.entries((sod && sod.accounts) || {})) {
      if (!s || s.day !== session || typeof s.bal !== 'number' || !Number.isFinite(s.bal)) continue;
      // Una primera lectura tardía no manda sobre los trades del bróker.
      if (esInicioProvisional(s.sesionFuente) && !s.prev) continue;
      out[id] = s.bal;
    }
  } catch {}
  for (const [id, a] of Object.entries((state && state.accounts) || {})) {
    if (!a || a.tradingDay !== session || typeof a.startOfDay !== 'number' || !Number.isFinite(a.startOfDay)) continue;
    if (esInicioProvisional(a.sesionFuente)) continue;
    out[id] = a.startOfDay;
  }
  return out;
}

export function tradesHistorial(dir, session, id) {
  let h;
  try { h = JSON.parse(fs.readFileSync(path.join(dir, 'historial', `${session}.json`), 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
  const cuentas = (h && h.cuentas) || {};
  const keys = Object.keys(cuentas).filter(k => mismaCuenta(k, id));
  if (!keys.length) return [];
  return keys.flatMap(k => ((cuentas[k] && cuentas[k].trades) || []).map(t => ({ ...t, cuenta: t.cuenta || k })));
}

export function anotarCuentas(respuesta, store, { now = Date.now(), inicios = {}, nuevas = {}, leerTrades = null } = {}) {
  if (!respuesta || !Array.isArray(respuesta.accounts)) return { respuesta, cambio: false };
  const session = diaSesion(now);
  let cambio = false;
  const accounts = respuesta.accounts.map(a => {
    const id = String((a && (a.name || a.id)) || '');
    if (!id) return a;
    const balance = a && typeof a.balance === 'number' && Number.isFinite(a.balance) ? a.balance : null;
    const ya = store.cuentas && store.cuentas[id] && store.cuentas[id][session];
    const inicioConocido = inicioPara(inicios, id);
    const inicioNueva = inicioPara(nuevas, id);
    let trades = null;
    const provisional = !ya || typeof ya.balance !== 'number' || rangoFuente(ya.fuente) < 2;
    if (provisional && inicioNueva == null && typeof leerTrades === 'function') {
      try { trades = leerTrades(id, session); } catch { trades = null; }
    }
    const r = aplicarLectura(store, { id, balance, now, trades, inicioConocido, inicioNueva });
    if (r.creado) cambio = true;
    if (r.sessionStartBalance == null) return a;
    return { ...a, session: r.session, sessionStartBalance: r.sessionStartBalance, sessionPnl: r.sessionPnl, sessionFuente: r.fuente, sessionFiable: true };
  });
  return { respuesta: { ...respuesta, accounts }, cambio };
}

export function aplicarEnRespuesta(respuesta, { dir, state, now = Date.now() } = {}) {
  if (!respuesta || !Array.isArray(respuesta.accounts) || !dir) return respuesta;
  const store = leerStore(dir);
  const inicios = iniciosConocidos(dir, state, now);
  const nuevas = cuentasNuevasHoy(dir, now, store);
  const anotado = anotarCuentas(respuesta, store, {
    now,
    inicios,
    nuevas,
    leerTrades: (id, session) => tradesHistorial(dir, session, id),
  });
  if (anotado.cambio) guardarStore(dir, store);
  return anotado.respuesta;
}

// Inicio del día de una evaluación que la granja ve por primera vez.
// Manda el saldo de sesión del bróker. Si no viene y la granja no tiene huella de esta cuenta
// en otro día, es una cuenta de hoy: empieza en el saldo del plan (la primera lectura puede
// llegar después de trades que el historial no tiene). Con huella previa (una cuenta que ya
// operó otro día): saldo − trades netos del bróker, y si no, la primera lectura.
export function inicioDiaNuevaEval({ balance, sessionStart, trades, planStart, huella = false } = {}) {
  if (typeof sessionStart === 'number' && Number.isFinite(sessionStart)) {
    return { bal: r2(sessionStart), fuente: 'saldo de sesión del bróker', fiable: true };
  }
  // Cuenta comprada hoy (la granja ya traía otras cuentas y no sabía de esta): empieza en el saldo del plan.
  if (finito(planStart) && planStart > 0 && !huella) {
    return { bal: r2(planStart), fuente: FUENTE_CUENTA_NUEVA, fiable: true };
  }
  const recon = inicioReconstruido(balance, trades);
  if (recon != null) {
    return { bal: recon, fuente: 'saldo menos trades del bróker', fiable: true };
  }
  if (typeof balance === 'number' && Number.isFinite(balance)) {
    return { bal: r2(balance), fuente: 'primera lectura', fiable: true };
  }
  return { bal: null, fuente: null, fiable: false };
}

export function pnlDiaCuenta(netoHist, balance, inicio) {
  if (typeof netoHist === 'number' && Number.isFinite(netoHist)) return r2(netoHist);
  if (typeof balance === 'number' && Number.isFinite(balance) && typeof inicio === 'number' && Number.isFinite(inicio)) return r2(balance - inicio);
  return null;
}

// Lo que se muestra como P&L del día. El saldo de ahora menos el inicio incluye
// todos los trades, también el que acaba de cerrar y el que el historial todavía
// no guardó (a veces el bróker solo devuelve el último). El neto del historial
// solo gana cuando no hay saldo, o cuando el inicio es una primera lectura tardía
// y el historial cuenta más movimiento que ese saldo.
export function pnlDiaEnVivo({ netoHist = null, balance = null, inicio = null, fuente = null } = {}) {
  const porSaldo = finito(balance) && finito(inicio) ? r2(balance - inicio) : null;
  const porHist = finito(netoHist) ? r2(netoHist) : null;
  if (porSaldo == null) return porHist;
  if (porHist == null) return porSaldo;
  if (esInicioProvisional(fuente) && Math.abs(porHist) > Math.abs(porSaldo) + 0.009) return porHist;
  return porSaldo;
}

export function registroNuevaEval({ day, balance, sessionStart, planStart, plan, trades, huella = false } = {}) {
  const ini = inicioDiaNuevaEval({ balance, sessionStart, trades, planStart, huella });
  return {
    day, bal: ini.bal, inicio: planStart, planSaldo: plan, plan, lastBal: balance,
    sesionFuente: ini.fuente, sesionFiable: ini.fiable,
    dayPnl: pnlDiaCuenta(null, balance, ini.bal),
  };
}

// Claves del historial que son esta cuenta. Si el id o la máscara no coinciden, no hay neto:
// una sola cuenta en el archivo no se presta a las demás.
export function netoDeHistorial(historial, id, cerrar) {
  const cuentas = historial && historial.cuentas;
  if (!cuentas || typeof cuentas !== 'object') return { neto: null, coincide: false, claves: 0 };
  const keys = Object.keys(cuentas);
  if (!id || !keys.length) return { neto: null, coincide: false, claves: keys.length };
  const hit = keys.filter(k => k === id || mismaCuenta(k, id));
  if (!hit.length) return { neto: null, coincide: false, claves: keys.length };
  const trades = hit.flatMap(k => (cuentas[k] && Array.isArray(cuentas[k].trades) ? cuentas[k].trades : []));
  if (!trades.length) return { neto: null, coincide: true, claves: keys.length };
  let ses = null;
  try { ses = typeof cerrar === 'function' ? cerrar(trades) : null; } catch { ses = null; }
  const neto = ses && typeof ses.neto === 'number' && Number.isFinite(ses.neto) ? r2(ses.neto) : null;
  return { neto, coincide: true, claves: keys.length };
}

function limpioLog(s, n) {
  return String(s ?? '').replace(/[\r\n\t]/g, ' ').trim().slice(0, n);
}

export function lineaListoHoy(j, ahora = new Date()) {
  if (!j || typeof j !== 'object') return null;
  if (j.on !== true && j.on !== false) return null;
  const id = limpioLog(j.id, 80);
  if (!id) return null;
  const pnl = Number(j.pnl);
  if (!Number.isFinite(pnl)) return null;
  const fecha = limpioLog(j.fecha, 10);
  const dia = limpioLog(j.dia, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null;
  const umbral = Number(j.umbral);
  if (!Number.isFinite(umbral)) return null;
  const fuente = limpioLog(j.fuente, 40).replace(/\s+/g, '-') || 'sesion';
  const at = ahora instanceof Date ? ahora.toISOString() : new Date(ahora).toISOString();
  return `${at} listo-hoy ${j.on ? 'ON' : 'OFF'} ${id} pnl ${pnl} fecha ${fecha} dia ${dia} umbral ${umbral} fuente ${fuente}`;
}

export function lineaSinCoincidencia(id, dia, nClaves, ahora = new Date()) {
  const cuenta = limpioLog(id, 80);
  const d = limpioLog(dia, 10);
  if (!cuenta || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const n = Number.isFinite(+nClaves) ? +nClaves : 0;
  const at = ahora instanceof Date ? ahora.toISOString() : new Date(ahora).toISOString();
  return `${at} netoSesionGuardado sin-coincidencia ${cuenta} dia ${d} claves ${n}`;
}

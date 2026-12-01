// Saldo al empezar la sesión (16:00 ET → 16:00 ET) y el P&L neto de esa cuenta.
// El neto es el saldo de ahora menos ese saldo inicial: el saldo ya trae las comisiones.
// No envía órdenes. El archivo con los saldos vive en la carpeta de datos y no se sube.
import fs from 'node:fs';
import path from 'node:path';

const ARCHIVO = 'sesion-saldo.json';
const r2 = x => Math.round(x * 100) / 100;

export function diaSesion(t = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date(t)).map(x => [x.type, x.value]));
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

// Una primera lectura tardía no se queda congelada: si más tarde hay saldo de sesión
// del bróker o trades netos del bróker, se corrige el inicio.
export function corregirInicioProvisional(inicio, { balance, trades, sessionStart } = {}) {
  if (!inicio || !esInicioProvisional(inicio.fuente || inicio.sesionFuente)) return null;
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

// Si ya hay foto de esta sesión, no se mueve, salvo una «primera lectura»
// tardía: esa se corrige con el saldo de sesión del bróker o con saldo − suma
// de trades netos. Si no hay foto, se usa el saldo que el servidor ya vio al
// empezar (sod / startOfDay), si no es también una primera lectura. Si no hay,
// y todos los trades de la sesión son del bróker y netos, el inicio es saldo −
// suma. Si no, la primera lectura de esta sesión.
export function aplicarLectura(store, { id, balance, now = Date.now(), trades = null, inicioConocido = null } = {}) {
  const session = diaSesion(now);
  const idKey = String(id || '');
  const vacio = { session, sessionStartBalance: null, sessionPnl: null, fuente: null, creado: false };
  if (!idKey) return vacio;
  const cuentas = (store.cuentas ||= {});
  const porDia = (cuentas[idKey] ||= {});
  let snap = porDia[session];
  let creado = false;
  if (snap && typeof snap.balance === 'number' && Number.isFinite(snap.balance)) {
    const corr = corregirInicioProvisional(snap, { balance, trades, sessionStart: inicioConocido });
    if (corr) {
      snap = porDia[session] = { balance: corr.bal, at: new Date(now).toISOString(), fuente: corr.fuente, corregidoDe: snap.balance };
      creado = true;
    }
  }
  if (!snap || typeof snap.balance !== 'number' || !Number.isFinite(snap.balance)) {
    let start = null;
    let fuente = null;
    if (typeof inicioConocido === 'number' && Number.isFinite(inicioConocido)) {
      start = r2(inicioConocido);
      fuente = 'saldo ya visto al empezar la sesión';
    } else {
      const recon = inicioReconstruido(balance, trades);
      if (recon != null) {
        start = recon;
        fuente = 'saldo menos trades del bróker';
      } else if (typeof balance === 'number' && Number.isFinite(balance)) {
        start = r2(balance);
        fuente = 'primera lectura';
      }
    }
    if (start == null) return vacio;
    snap = porDia[session] = { balance: start, at: new Date(now).toISOString(), fuente };
    creado = true;
  }
  const sessionStartBalance = snap.balance;
  const sessionPnl = typeof balance === 'number' && Number.isFinite(balance) ? r2(balance - sessionStartBalance) : null;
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
      if (esInicioProvisional(s.sesionFuente)) continue;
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
  try { h = JSON.parse(fs.readFileSync(path.join(dir, 'historial', `${session}.json`), 'utf8')); } catch { return null; }
  const cuentas = (h && h.cuentas) || {};
  const keys = Object.keys(cuentas).filter(k => mismaCuenta(k, id));
  if (!keys.length) return [];
  return keys.flatMap(k => ((cuentas[k] && cuentas[k].trades) || []).map(t => ({ ...t, cuenta: t.cuenta || k })));
}

export function anotarCuentas(respuesta, store, { now = Date.now(), inicios = {}, leerTrades = null } = {}) {
  if (!respuesta || !Array.isArray(respuesta.accounts)) return { respuesta, cambio: false };
  const session = diaSesion(now);
  let cambio = false;
  const accounts = respuesta.accounts.map(a => {
    const id = String((a && (a.name || a.id)) || '');
    if (!id) return a;
    const balance = a && typeof a.balance === 'number' && Number.isFinite(a.balance) ? a.balance : null;
    const ya = store.cuentas && store.cuentas[id] && store.cuentas[id][session];
    const inicioConocido = inicioPara(inicios, id);
    let trades = null;
    const provisional = !ya || typeof ya.balance !== 'number' || esInicioProvisional(ya.fuente);
    if (provisional && typeof leerTrades === 'function') {
      try { trades = leerTrades(id, session); } catch { trades = null; }
    }
    const r = aplicarLectura(store, { id, balance, now, trades, inicioConocido });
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
  const anotado = anotarCuentas(respuesta, store, {
    now,
    inicios,
    leerTrades: (id, session) => tradesHistorial(dir, session, id),
  });
  if (anotado.cambio) guardarStore(dir, store);
  return anotado.respuesta;
}

// Inicio del día de una evaluación que la granja ve por primera vez.
// Manda el saldo de sesión del bróker. Si no viene, y hay trades netos del bróker,
// el inicio es saldo − suma. Si no, la primera lectura (el P&L del día queda en 0
// hasta que el saldo se mueva). El saldo del plan no sirve: una eval ya existente
// que entra a la granja a mitad de semana no empezó el día en 25.000.
// Una primera lectura tardía (la granja vio la cuenta después de trades de hoy)
// se corrige después con corregirInicioProvisional.
export function inicioDiaNuevaEval({ balance, sessionStart, trades } = {}) {
  if (typeof sessionStart === 'number' && Number.isFinite(sessionStart)) {
    return { bal: r2(sessionStart), fuente: 'saldo de sesión del bróker', fiable: true };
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

export function registroNuevaEval({ day, balance, sessionStart, planStart, plan, trades } = {}) {
  const ini = inicioDiaNuevaEval({ balance, sessionStart, trades });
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

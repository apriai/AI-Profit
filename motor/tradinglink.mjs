// TradingLink Fase 1 — SOLO LECTURA. No coloca órdenes.
// Regla de tipo: fondeada si el tipo o el nombre LFF lo dicen; si no, evaluación. Cualquier nombre se guarda.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import * as orders from './orders.mjs';
import { negocio } from './negocio.mjs';
import { colchon, colchonHooks, CFG as colchonCFG, readAccounts, buildReport, conPnlExacto, diaFarm, fueraDeSesion, cdpEvaluator, PAGE, acctGuard, js, frenaEscaneo, PANEL_PAUSA_MS } from './colchon.mjs';
import { attachReporte } from './tv-reporte.mjs';
import { fijarResumenTv, resumenTvActivo } from './resumen-tv.mjs';
import { attachGex } from './gex.mjs';
import { crearGexWalls, expresionAplicar, expresionMigrarAncho, expresionPrecioNq, GEX_WALLS_NOMBRE } from './gex-walls.mjs';
import { crearPaqueteLogs } from './descargar-logs.mjs';
import { createVistaPrevia } from './tv-vista-previa.mjs';
import { estrategiasPropias } from './estrategias-propias.mjs';
import { execFile } from 'node:child_process';
import { dataDir, ROOT, HTML, TV_CLI } from './rutas.mjs';
import { rulesFor, maxQtyFor } from './account-size.mjs';
import { tipoDe, inicioDe } from './granja-flores.mjs';
import { debeGuardarSaldo, esPapel, filtroFondeadas } from './cuentas.mjs';
import { textoVersion } from './version-api.mjs';
import { anotarPuntos, cerrarSesion, cierreDesdeEjecuciones, roundTrips } from './pnl-sesion.mjs';
import { leerEventosDesde, inicioDiaFarm } from './eventos-ventana.mjs';
import { crearAlgoTv } from './pine-algo.mjs';
import { manejar } from './rutas-api.mjs';
import { leerStore, registroNuevaEval, pnlDiaEnVivo, netoDeHistorial, lineaSinCoincidencia, tradesHistorial, corregirInicioProvisional, inicioCuentaNueva, granjaConHistoria, huellaPrevia, FUENTE_CUENTA_NUEVA } from './sesion-saldo.mjs';
import { completarDia, guardadosDe, mismaLista, gruposCuenta, unirEjecuciones, preferirTrade } from './trades-dia.mjs';
const DIR = dataDir();
console.log('datos:', DIR);
const TV = TV_CLI;
const puertoPedido = Number(process.env.PROFITO_PUERTO);
const PORT = Number.isInteger(puertoPedido) && puertoPedido >= 1 && puertoPedido <= 65535 ? puertoPedido : 8787, EVERY_MS = 5 * 60 * 1000;
const tv = (...a) => new Promise(r => execFile(process.execPath, [TV, ...a], (e, o) => { try { r(JSON.parse(o)); } catch { r({ success: false }); } }));
const ev = async js => (await tv('ui', 'eval', js)).result;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const typeOf = (id, extra = {}) => tipoDe({ id, name: id, ...extra });
function rulesOf(id, extra = {}) {
  const s = (sod.accounts || {})[id] || {};
  return rulesFor({
    id, name: id,
    balance: extra.balance, equity: extra.equity,
    peak: extra.peak ?? s.peak, startOfDay: extra.startOfDay ?? s.bal,
    inicio: extra.inicio ?? s.inicio, planStart: extra.planStart ?? s.planStart,
    lastBal: extra.lastBal ?? s.lastBal, planSaldo: extra.planSaldo ?? s.planSaldo,
  });
}
function guardarPlan(id, size) {
  const s = sod.accounts && sod.accounts[id];
  if (!s) return;
  if (size === '50K') { s.planSaldo = '50K'; s.inicio = 50000; s.plan = '50K'; }
  else if (s.planSaldo !== '50K') { s.planSaldo = '25K'; s.plan = '25K'; if (s.inicio == null) s.inicio = 25000; }
}
function applyPlan(a) {
  if (!a || !a.id) return a;
  const s = (sod.accounts || {})[a.id] || {};
  const r = rulesOf(a.id, { balance: a.balance, equity: a.equity, peak: a.peak, startOfDay: a.startOfDay ?? s.bal, inicio: s.inicio, lastBal: s.lastBal });
  guardarPlan(a.id, r.size);
  a.plan = r.size; a.scale = r.scale; a.planStart = r.start; a.start = r.start;
  a.dd = r.dd; a.dailyLoss = r.dailyLoss; a.profitTarget = r.profitTarget;
  a.lockTriggerOver = r.lockTriggerOver; a.lockFloorOver = r.lockFloorOver; a.atRisk = r.atRisk;
  if (typeof a.balance === 'number') a.totalPnl = Math.round((a.balance - r.start) * 100) / 100;
  a.maxMinis = maxQtyFor('NQ', a); a.maxMicros = maxQtyFor('MNQ', a);
  return a;
}

const num = s => +String(s).replace(/[^0-9.-]/g, '');
let state = { updated: null, accounts: {}, error: null, daily: {} };
// Dia de trading (ET): sesión 18:00 → 16:00 del día siguiente, etiquetada con la fecha de las 16:00. De 16:00 a 18:00 pasa a la sesión siguiente. Una sola regla: diaFarm() en colchon.mjs.
const SOD_FILE = path.join(DIR, 'sod.json');
let sod = { accounts: {}, daily: {} }; try { sod = { accounts: {}, daily: {}, ...JSON.parse(fs.readFileSync(SOD_FILE, 'utf8')) }; } catch {}
// Semilla: al reiniciar, las cuentas no activas no se releen (p.ej. con pausa-lectura.flag); se publica su ÚLTIMO saldo real conocido (sod.lastBal) marcado stale para que la granja pueda marcar quemada una fondeada.
for (const [id, s] of Object.entries(sod.accounts || {})) if (s && s.lastBal != null && !s.gone && !esPapel({ id, name: id })) state.accounts[id] = applyPlan({ id, type: typeOf(id, { type: s.type }), balance: s.lastBal, equity: s.lastBal, profit: null, readAt: s.readAt || null, startOfDay: s.bal, dayPnl: Math.round((s.lastBal - s.bal) * 100) / 100, totalPnl: Math.round((s.lastBal - inicioDe({ id, type: s.type, plan: s.plan })) * 100) / 100, tradingDay: s.day, stale: true });
function tradingDay() { return diaFarm(); }

const readCurrent = () => ev(`(()=>{const n=document.querySelector('[class*=accountName]');const f=[...document.querySelectorAll('[class*=accountSummaryField]')].map(e=>e.innerText.split('\\n'));const p=(document.querySelector('[class*=accountManager]')||{}).innerText||'';return JSON.stringify({id:n&&n.innerText.trim(),f,busy:/Positions\\s*\\(?[1-9]|Orders\\s*\\(?[1-9]/.test(p)})})()`).then(s => JSON.parse(s || '{}'));
const center = () => ev(`(()=>{const r=document.querySelector('[class*=accountName]').getBoundingClientRect();return (r.x+r.width/2|0)+' '+(r.y+r.height/2|0)})()`);
async function openList() { const [x, y] = (await center()).split(' '); await tv('ui', 'mouse', x, y); await sleep(1000); }
async function pick(id) {
  await openList();
  const xy = await ev(`(()=>{const e=[...document.querySelectorAll('*')].filter(e=>e.children.length===0&&e.innerText&&e.innerText.trim()==='${id}').pop();if(!e)return '';const r=e.getBoundingClientRect();return (r.x+r.width/2|0)+' '+(r.y+r.height/2|0)})()`);
  if (!xy) return false; const [x, y] = xy.split(' '); await tv('ui', 'mouse', x, y); await sleep(2000); return true;
}
const listIds = async () => { await openList(); const t = await ev(`(()=>[...new Set((document.body.innerText.match(/\\bLF[EF]\\d{8,}\\b/g)||[]))].join(','))()`); await tv('ui', 'keyboard', 'Escape'); await sleep(300); return (t || '').split(',').filter(Boolean); };
function sessionStartDe(c) {
  const directo = c && c.sessionStart;
  if (typeof directo === 'number' && Number.isFinite(directo)) return directo;
  const id = c && c.id;
  if (!id) return null;
  try {
    const store = leerStore(DIR);
    const snap = store.cuentas && store.cuentas[id] && store.cuentas[id][tradingDay()];
    if (snap && typeof snap.balance === 'number' && Number.isFinite(snap.balance)) return snap.balance;
  } catch {}
  return null;
}
// El letrero de cómo se obtuvo el inicio vale solo para su sesión: al cambiar de día no se arrastra.
function sinFuenteSesion(s) { const o = { ...(s || {}) }; delete o.sesionFuente; delete o.sesionFiable; delete o.corregidoDe; return o; }
function save(c) {
  const g = k => { const r = c.f.find(x => x[0] === k); return r ? num(r[1]) : null; };
  state.accounts[c.id] = { id: c.id, type: typeOf(c.id), balance: g('Account Balance'), equity: g('Equity'), profit: g('Profit'), readAt: new Date().toISOString() };
  const a = state.accounts[c.id], day = tradingDay();
  if (a.balance != null) {
    const s = sod.accounts[c.id];
    // cambio de día: se conservan peak y breachedAt (quema pegajosa; −$600 + −$600 en 2 días = −$1,200 → quemada)
    // cuenta de evaluación vista por primera vez en una granja que ya tenía cuentas: el día empieza en el saldo de sesión del bróker; si no viene, en esta primera lectura (P&L del día 0 hasta que se mueva). No se usa el saldo del plan. Instalación nueva (sod vacío): se mantiene la primera lectura.
    const planAhora = rulesOf(c.id, { balance: a.balance, equity: a.equity, peak: s && s.peak, inicio: s && s.inicio, lastBal: a.balance, planSaldo: s && s.planSaldo });
    const nuevaEval = !s && typeOf(c.id) === 'eval' && Object.keys(sod.accounts).length > 0;
    const tradesHoy = () => { try { return tradesHistorial(DIR, day, c.id); } catch { return null; } };
    if (!s || s.day !== day) {
      if (nuevaEval) {
        const reg = registroNuevaEval({ day, balance: a.balance, sessionStart: sessionStartDe(c), planStart: planAhora.start, plan: planAhora.size, trades: tradesHoy(), huella: !granjaConHistoria(sod.accounts, c.id, day) || huellaPrevia(DIR, day, c.id) });
        sod.accounts[c.id] = { day: reg.day, bal: reg.bal, inicio: reg.inicio, planSaldo: reg.planSaldo, plan: reg.plan, lastBal: reg.lastBal, sesionFuente: reg.sesionFuente, sesionFiable: reg.sesionFiable };
      } else sod.accounts[c.id] = { ...sinFuenteSesion(s), ...(s && s.lastBal != null && !fueraDeSesion() ? { peak: Math.max(planAhora.start, s.peak ?? 0, s.lastBal) } : {}), day, bal: s && s.lastBal != null ? s.lastBal : a.balance, lastBal: a.balance, ...(s && s.day && s.lastBal != null && s.bal != null ? { prev: { day: s.day, pnl: netoSesionGuardado(s.day, c.id) ?? Math.round((s.lastBal - s.bal) * 100) / 100 } } : {}) };
    } else {
      s.lastBal = a.balance;
      // Cuenta comprada hoy cuyo inicio quedó en una primera lectura (o sin letrero, de una versión vieja): se repara sola.
      const plan = inicioCuentaNueva(c.id, s, sod.accounts, { session: day, huella: () => huellaPrevia(DIR, day, c.id) });
      if (plan != null && sessionStartDe(c) == null) { if (s.bal !== plan) s.corregidoDe = s.bal; s.bal = plan; s.sesionFuente = FUENTE_CUENTA_NUEVA; s.sesionFiable = true; }
      else {
        const corr = corregirInicioProvisional(s, { balance: a.balance, trades: tradesHoy(), sessionStart: sessionStartDe(c) });
        if (corr) { s.bal = corr.bal; s.sesionFuente = corr.fuente; s.sesionFiable = true; }
      }
    }
    sod.accounts[c.id].readAt = a.readAt;
    sod.accounts[c.id].lastAt = a.readAt;
    sod.accounts[c.id].type = a.type;
    a.startOfDay = sod.accounts[c.id].bal; a.dayPnl = pnlDelDia(c.id, a.balance, a.startOfDay); a.tradingDay = day;
    if (sod.accounts[c.id].sesionFuente) a.sesionFuente = sod.accounts[c.id].sesionFuente;
    if (sod.accounts[c.id].sesionFiable != null) a.sesionFiable = !!sod.accounts[c.id].sesionFiable;
    applyPlan(a);
    sod.daily[day] = Math.round(Object.values(state.accounts).filter(x => x.tradingDay === day && x.dayPnl != null).reduce((t, x) => t + x.dayPnl, 0) * 100) / 100;
    try { fs.writeFileSync(SOD_FILE, JSON.stringify(sod, null, 2)); } catch {}
    state.daily = sod.daily;
  }
  riesgo(a);
}
// FIX quema fondeada: piso de max loss calculado en el servidor (mismas reglas que Ln() de la granja) para que
// una fondeada que rompe el max loss SIEMPRE se marque, aunque la lectura completa esté en pausa.
const RULES = { start: 25000, dd: 1000, lockTriggerOver: 1100, lockFloorOver: 100 }; // fallback 25K; preferir rulesOf(id)
// PICO = mayor SALDO DE CIERRE de la sesión (18:00 a 16:00 ET). Un saldo intradía no lo sube.
// De las 16:00 a las 18:00 la sesión ya cerró: esa lectura es el cierre. Si la granja estaba apagada en ese hueco, al cambiar el día se usa el último saldo guardado.
const enCierre = () => fueraDeSesion();
function peakDe(id, bal, cierre) { const s = sod.accounts[id] || {}; const R = rulesOf(id); let p = Math.max(R.start, s.peak ?? 0, cierre ? (bal ?? 0) : 0);
  try { const d = JSON.parse(fs.readFileSync(path.join(DIR, 'days.json'), 'utf8'))[id] || []; for (const x of d) p = Math.max(p, x.close ?? 0); } catch {}
  if (sod.accounts[id]) sod.accounts[id].peak = p; return p; }
function riesgo(a) { if (!a || a.balance == null) return; applyPlan(a); const R = rulesOf(a.id); const peak = peakDe(a.id, a.balance, enCierre()), locked = a.type === 'funded' && peak > R.start + R.lockTriggerOver;
  a.peak = peak; a.floor = locked ? R.start + R.lockFloorOver : peak - R.dd; a.locked = locked; const sa = sod.accounts[a.id]; // MAX LOSS: 25K pierde $1,000 desde 25,000; 50K pierde $2,000 desde 50,000 (desde el pico o acumulado) = QUEMADA
  a.breached = a.balance <= a.floor || a.balance <= R.start - R.dd || !!(sa && sa.breachedAt); if (a.breached && sa && !sa.breachedAt) { sa.breachedAt = new Date().toISOString(); try { fs.writeFileSync(SOD_FILE, JSON.stringify(sod, null, 2)); } catch {} } if (a.breached && a.type === "funded") { a.burned = true; a.breachedAt = sa && sa.breachedAt; }
  if (a.breached) console.log('MAX LOSS roto:', a.id, a.type, 'saldo', a.balance, '<= piso', a.floor); }
// Cuentas vivas que no se leyeron en este ciclo (p. ej. pausa-lectura.flag activo o servidor reiniciado): usar el último saldo leído (sod.json)
function rellenar(live) { for (const a of Object.values(state.accounts)) if (a.floor == null) riesgo(a); for (const id of live || []) { if (state.accounts[id] || esPapel({ id, name: id })) continue; const s = sod.accounts[id]; if (!s || s.lastBal == null || s.gone) continue;
  const a = state.accounts[id] = { id, type: typeOf(id, { type: s.type }), balance: s.lastBal, equity: s.lastBal, profit: 0, readAt: s.lastAt || null, stale: true, tradingDay: s.day };
  if (s.day === tradingDay()) { a.startOfDay = s.bal; a.dayPnl = pnlDelDia(id, s.lastBal, s.bal); } applyPlan(a); riesgo(a); } }
let cycling = false, panelHasta = 0;
async function cycle() {
  if (cycling) return; cycling = true;
  try {
    // Saldos por la API interna de TradingView (sin clics): la cuenta activa cada 30 s; todas las cuentas cada 5 min
    // (nunca si hay posiciones/órdenes abiertas ni durante una prueba colchón, para no cambiar de cuenta en mitad de un trade).
    const pausa = fs.existsSync(path.join(DIR, 'pausa-lectura.flag'));
    // Un trade en marcha o un arranque en curso (acctGuard.testActive) cuenta como ocupado: no se inicia
    // un recorrido nuevo de todas las cuentas ni de solo fondeadas. La lectura de la cuenta activa sigue.
    const operando = colchon.status().state === 'running' || acctGuard.testActive;
    // Con el panel de operar abierto no se cambia de cuenta (el pulso caduca solo si la página se cierra).
    const paso = frenaEscaneo({ pausa, panelHasta, operando, lastFull, lastFunded, fullMs: FULL_MS });
    const full = paso.full;
    // Con pausa-lectura.flag NO se recorren las evaluaciones, pero las FONDEADAS (LFF) se siguen leyendo cada 5 min
    // (mismas protecciones: sin posición/orden abierta, TradingView en segundo plano, sin prueba colchón ni arranque, panel cerrado) para evaluar la quema de $1,000.
    const fundedOnly = paso.funded;
    const nombresFondeadas = new Set();
    for (const a of Object.values(state.accounts)) if (tipoDe(a) === 'funded' && a.id) nombresFondeadas.add(a.id);
    for (const [id, s] of Object.entries(sod.accounts || {})) if (s && !s.gone && tipoDe({ id, type: s.type }) === 'funded') nombresFondeadas.add(id);
    const soloFondeadas = fundedOnly ? filtroFondeadas(nombresFondeadas) : null;
    const recorrer = full || !!soloFondeadas;
    const r = await readAccounts({ all: recorrer, only: soloFondeadas }); if (r.error) throw new Error(r.error);
    if (fundedOnly && r.full && !r.busy && !r.visible && !r.aborted) lastFunded = Date.now();
    if (full) lastFull = Date.now();
    if (full && (r.busy || r.visible || r.aborted)) console.log(new Date().toLocaleTimeString(), 'lectura completa ' + (r.aborted ? 'cortada (TradingView pasó a primer plano)' : 'saltada: ' + (r.busy ? 'posición/orden abierta' : 'TradingView en primer plano')) + ' · reintento en 5 min'); // con posicion/orden (r.busy) no cambia de cuenta y se reintenta en 5 min
    if (r.busy || colchon.status().state === 'running' || acctGuard.testActive) lastBusy = Date.now();
    for (const a of r.accounts) if (debeGuardarSaldo(a))
      save({ id: a.name, sessionStart: typeof a.sessionStartBalance === 'number' ? a.sessionStartBalance : (typeof a.sessionStart === 'number' ? a.sessionStart : null), f: [['Account Balance', String(a.balance)], ['Equity', String(a.equity ?? a.balance)], ['Profit', String(a.profit ?? 0)]] });
    // la granja refleja SOLO las cuentas que TradingView tiene ahora (accountsMetainfo); se borran las que ya no existen
    if (Array.isArray(r.live) && r.live.length) { state.live = r.live.map(a => a.name); for (const k of Object.keys(state.accounts)) if (!state.live.includes(k)) { console.log('cuenta ya no está en TradingView, se quita:', k); const previa = state.accounts[k]; delete state.accounts[k]; if (tipoDe(previa || { id: k }) !== 'funded' && sod.accounts[k] && !sod.accounts[k].gone) { sod.accounts[k].gone = new Date().toISOString(); try { fs.writeFileSync(SOD_FILE, JSON.stringify(sod, null, 2)); } catch {} } } for (const id of state.live) if (sod.accounts[id] && sod.accounts[id].gone) delete sod.accounts[id].gone; rellenar(state.live); }
    state.updated = new Date().toISOString(); state.error = null;
  } catch (e) { state.error = String(e.message || e); }
  fs.writeFileSync(path.join(DIR, 'accounts.json'), JSON.stringify(state, null, 2));
  console.log(new Date().toLocaleTimeString(), state.error || Object.values(state.accounts).map(a => `${a.id} ${a.type} $${a.balance}`).join(' · '));
  cycling = false;
}

// ---- Solo lectura para la granja: historial de trades, informes y luces de conexión ----
const maskId = t => String(t ?? '').replace(/\b([A-Za-z][A-Za-z0-9]{3})[A-Za-z0-9]{4,}([A-Za-z0-9]{3})\b/g, '$1…$2');
// Detalle de UN trade para la granja (SOLO LECTURA): junta, desde colchon-eventos.jsonl, el cierre (fin_trade), los movimientos del stop y la comparacion broker/chart de esa operacion.
// Puntos maximos del trade (SOLO LECTURA): peor y mejor P&L visto en las lecturas 1/s de colchon-eventos.jsonl, convertido a puntos.
function maxPuntos(W, t1, tam) { const m = /(\d+)\s*(MNQ|NQ)/i.exec(String(tam || '')); if (!m) return null; const pv = (/^MNQ$/i.test(m[2]) ? 2 : 20) * +m[1]; const v = W.filter(x => x.type === 'lectura' && Date.parse(x.at) <= t1 + 1e3).map(x => x.brokerPl ?? x.chartPl).filter(x => typeof x === 'number' && isFinite(x)); if (!v.length) return null; const q = u => Math.round(u / pv / .25) * .25; return { neg: q(Math.min(0, ...v)), pos: q(Math.max(0, ...v)), n: v.length, fuente: 'lecturas del broker (1/s)' }; }
function detalleTrade(at) {
  const T = Date.parse(at); if (!isFinite(T)) return { ok: false, err: 'Falta la hora del trade' };
  let L = []; try { L = conPnlExacto(fs.readFileSync(path.join(DIR, 'colchon-eventos.jsonl'), 'utf8').split('\n').filter(Boolean).map(x => { try { return JSON.parse(x); } catch { return null; } }).filter(x => x && x.at)); } catch {}
  const ms = x => Date.parse(x), cierre = f => ms(f.cerradaEn || f.fin || f.at);
  let f = null, best = 120e3; for (const x of L) { if (x.type !== 'fin_trade') continue; const d = Math.abs(cierre(x) - T); if (d < best) { best = d; f = x; } }
  if (!f) return { ok: false, err: 'No hay registro detallado de este trade (por ejemplo, un trade manual).' };
  const t0 = ms(f.abiertaEn) || (cierre(f) - (f.duracionSeg || 0) * 1e3), t1 = cierre(f), W = L.filter(x => ms(x.at) >= t0 - 5e3 && ms(x.at) <= t1 + 20e3);
  const intento = m => ((m.intentos || []).find(i => i.ok) || (m.intentos || [])[0] || {});
  const movs = W.filter(x => x.type === 'mover_stop' && ms(x.at) <= t1 + 1e3).map(m => ({ at: m.at, paso: m.paso, precio: m.precio, ok: !!m.ok, verificado: m.verificado ?? null, via: m.via || null, ms: intento(m).ms ?? null, enSeg: Math.round((ms(m.at) - t0) / 100) / 10 }));
  const disparos = W.filter(x => x.type === 'disparo' && ms(x.at) <= t1).map(d => ({ at: d.at, paso: d.paso, pnl: d.pnl, disparoUSD: d.disparoUSD, precio: d.precio, slAntes: d.slAntes }));
  const lec = W.filter(x => x.type === 'lectura' && x.brokerPl != null && x.chartPl != null && ms(x.at) <= t1), dif = lec.map(x => Math.abs(x.brokerPl - x.chartPl));
  const aj = f.ajusteFill ? { ref: f.ajusteFill.ref, fill: f.ajusteFill.fill, slAntes: f.ajusteFill.slAntes, slNuevo: f.ajusteFill.slNuevo, tpAntes: f.ajusteFill.tpAntes, tpNuevo: f.ajusteFill.tpNuevo, seg: f.ajusteFill.seg ?? null, ok: f.ajusteFill.ok !== false, nada: !!f.ajusteFill.nada } : null;
  const lt = f.latencia || {};
  const fin = { direccion: f.direccion, tamano: f.tamano, motivo: f.motivo, estrategia: f.estrategia, estrategiaId: f.estrategiaId, modo: f.modo, cuenta: maskId(f.cuenta), abiertaEn: f.abiertaEn, cerradaEn: f.cerradaEn || f.fin, abiertaET: f.abiertaET, cerradaET: f.cerradaET, duracionSeg: f.duracionSeg ?? null, colchonTrasSeg: f.colchonTrasSeg ?? null, entrada: f.entrada ?? null, pnlFinalUSD: f.pnlFinalUSD ?? null, pnlFinalAprox: !!f.pnlFinalAprox, colchonMovido: !!f.colchonMovido, slColchon: f.slColchon ?? null, colchonUSD: f.colchonUSD ?? null, pasos: f.pasos || [], pasosTotal: f.pasosTotal ?? null, ajusteFill: aj, latencia: { metodo: lt.metodo || null, via: lt.via || null, modificarMs: lt.modificarMs ?? null, confirmarMs: lt.confirmarMs ?? null, totalMs: lt.totalDesdeLecturaMs ?? null }, fuenteLider: f.fuenteLider || null, fuenteModo: f.fuenteModo || null };
  return { ok: true, fin, movs, disparos, puntos: maxPuntos(W, t1, f.tamano), lecturas: { n: lec.length, difMedia: dif.length ? Math.round(dif.reduce((a, b) => a + b, 0) / dif.length * 100) / 100 : null, difMax: dif.length ? Math.round(Math.max(...dif) * 100) / 100 : null } };
}
function tradesFarm(dia, desdeMs) { let L = []; try { L = conPnlExacto(leerEventosDesde(path.join(DIR, 'colchon-eventos.jsonl'), desdeMs).filter(x => x && x.at && diaFarm(Date.parse(x.at)) === dia)); } catch {}
  const out = []; let movs = [];
  for (const x of L) { if (x.type === 'mover_stop' && x.ok) movs.push(x); if (x.type !== 'fin_trade') continue;
    const sid = x.estrategiaId || ''; const cand = [sid && `${sid}-${dia}.md`, `${dia}.md`].filter(Boolean).filter(f => fs.existsSync(path.join(DIR, 'reportes', f)));
    out.push({ at: x.fin || x.at, direccion: x.direccion, tamano: x.tamano, entrada: x.entrada ?? null, salida: x.salida ?? null, pnl: x.pnlFinalUSD ?? null, pnlBruto: x.pnlBruto ?? null, aprox: !!x.pnlFinalAprox, motivo: x.motivo, estrategia: x.estrategia, modo: x.modo, cuenta: maskId(x.cuenta), stopMovido: !!(x.colchonMovido || movs.length), informe: cand[0] || null }); movs = []; }
  const v = out.filter(t => typeof t.pnl === 'number');
  return { dia, total: Math.round(v.reduce((a, t) => a + t.pnl, 0) * 100) / 100, n: out.length, ganados: v.filter(t => t.pnl > 0).length, trades: out.reverse(), dias: [...new Set([...diasConTrades(), ...diasHist()])].sort().reverse() }; }
const HDIR = path.join(DIR, 'historial');
const hKey = t => `${t.at}|${t.direccion}|${t.tamano}`;
function histLeer(dia) { try { return JSON.parse(fs.readFileSync(path.join(HDIR, `${dia}.json`), 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } }
const sinNetoAvisado = new Set();
function avisarSinNeto(dia, id, n) {
  const k = `${dia}|${id}`;
  if (sinNetoAvisado.has(k)) return;
  sinNetoAvisado.add(k);
  const linea = lineaSinCoincidencia(id, dia, n);
  if (!linea) return;
  console.log(linea);
  try { fs.appendFileSync(path.join(DIR, 'listo-hoy.log'), linea + '\n'); } catch {}
}
function netoSesionGuardado(dia, id) {
  const h = histLeer(dia);
  const r = netoDeHistorial(h, id, trades => cerrarSesion(trades, {}));
  if (id && h && h.cuentas && Object.keys(h.cuentas).length && r.coincide === false) avisarSinNeto(dia, id, r.claves);
  return r.neto;
}
function pnlDelDia(id, balance, inicioLectura) {
  const s = sod.accounts[id];
  return pnlDiaEnVivo({
    netoHist: netoSesionGuardado(tradingDay(), id),
    balance,
    inicio: inicioLectura,
    fuente: s && s.sesionFuente,
  });
}
function publicarDia(dia, id, neto) {
  if (typeof neto !== 'number') return;
  for (const a of Object.values(state.accounts)) if (a.id === id || maskId(a.id) === id) { a.dayPnl = neto; a.tradingDay = dia; }
  sod.daily[dia] = Math.round(Object.values(state.accounts).filter(x => x.tradingDay === dia && x.dayPnl != null).reduce((t, x) => t + x.dayPnl, 0) * 100) / 100;
  state.daily = sod.daily;
}
function conNeto(r, id) {
  if (!r || !Array.isArray(r.trades)) return r;
  const ses = cerrarSesion(r.trades, {});
  const base = String(r.fuente || '').replace(/ · neto \([^)]*\)$/, '');
  publicarDia(r.dia, id, ses.neto);
  return { ...r, trades: anotarPuntos(ses.trades), bruto: ses.bruto, total: ses.neto, totalNeto: true, saldoDia: ses.neto, resumen: ses.resumen, ganados: ses.resumen.ganados, n: ses.resumen.n, fuente: base ? `${base} · neto (${ses.fuente})` : `neto (${ses.fuente})` };
}
function aplicarNetoGuardado() {
  const day = tradingDay(); let cambio = false;
  for (const a of Object.values(state.accounts)) { const n = netoSesionGuardado(day, a.id); if (n == null) continue; a.dayPnl = n; a.tradingDay = day; cambio = true; }
  if (cambio) { sod.daily[day] = Math.round(Object.values(state.accounts).filter(x => x.tradingDay === day && x.dayPnl != null).reduce((t, x) => t + x.dayPnl, 0) * 100) / 100; state.daily = sod.daily; }
}
function cubetaCuenta(h, id) {
  const cuentas = h.cuentas ||= {};
  if (cuentas[id]) return id;
  const want = maskId(id);
  for (const k of Object.keys(cuentas)) if (k === want || maskId(k) === want || maskId(k) === id) return k;
  return id;
}
function histGuardar(r) { if (!r || !r.cuenta || !Array.isArray(r.trades)) return; try { fs.mkdirSync(HDIR, { recursive: true });
  const h = histLeer(r.dia) || { dia: r.dia, cuentas: {} }; const clave = cubetaCuenta(h, r.cuenta); const c = h.cuentas[clave] ||= { trades: [] }; const m = new Map(c.trades.map(t => [hKey(t), t]));
  for (const t of r.trades) if (t.fuente === 'broker') m.set(hKey(t), preferirTrade(m.get(hKey(t)), { ...t, cuenta: clave }));
  c.trades = [...m.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const nums = c.trades.map(t => t.pnl).filter(x => typeof x === 'number' && Number.isFinite(x));
  if (nums.length) c.saldoDia = Math.round(nums.reduce((a, x) => a + x, 0) * 100) / 100;
  c.fuente = r.fuente; c.actualizado = new Date().toISOString();
  const tmp = path.join(HDIR, `${r.dia}.json.tmp`); fs.writeFileSync(tmp, JSON.stringify(h, null, 1)); fs.renameSync(tmp, path.join(HDIR, `${r.dia}.json`)); } catch (e) { console.log('historial: no pude guardar', e.message); } }
function histDia(dia, f) { const h = histLeer(dia); if (!h) return null; const cs = Object.entries(h.cuentas || {}); if (!cs.length) return null;
  const tr = cs.flatMap(([k, c]) => c.trades.map(t => ({ ...t, cuenta: k }))); const farm = f.trades.filter(x => !tr.some(t => t.granja && Math.abs(Date.parse(t.at) - Date.parse(x.at)) < 15000));
  const out = [...tr, ...farm.map(m => ({ ...m, fuente: 'granja', granja: true }))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)); const v = out.filter(t => typeof t.pnl === 'number');
  const sd = cs.map(([, c]) => c.saldoDia).filter(x => typeof x === 'number');
  return { dia, total: Math.round(v.reduce((a, t) => a + t.pnl, 0) * 100) / 100, saldoDia: sd.length ? Math.round(sd.reduce((a, x) => a + x, 0) * 100) / 100 : null, n: out.length, ganados: v.filter(t => t.pnl > 0).length, trades: out, dias: f.dias, cuenta: cs.length === 1 ? cs[0][0] : null, fuente: 'historial guardado (' + (cs[0][1].fuente || 'bróker') + ')' }; }
const diaVivo = d => d === diaFarm() || d === diaFarm(Date.now() - 36e5);
const enDia = (t, dia) => { const ms = Date.parse(t && t.at); return !dia || !Number.isFinite(ms) || diaFarm(ms) === dia; };
// Lo que ve la página. tradesDe0, si el bróker contesta, devuelve solo esos fills
// (a veces el último). Aquí se junta con el historial ya guardado —también el de
// una versión anterior y el de las otras cuentas— y con los cierres de la granja.
function conListaCompleta(dia, r, trades) {
  const ses = cerrarSesion(trades, {});
  const grupos = gruposCuenta(ses.trades);
  for (const g of grupos) {
    if (!g.id) continue;
    publicarDia(dia, g.id, cerrarSesion(g.trades, {}).neto);
  }
  const base = String(r.fuente || '').replace(/ · historial guardado$/, '');
  const fuente = /historial guardado/.test(base) ? base : (base ? `${base} · historial guardado` : 'historial guardado');
  return { ...r, trades: anotarPuntos(ses.trades), bruto: ses.bruto, total: ses.neto, totalNeto: true, saldoDia: ses.neto, resumen: ses.resumen, ganados: ses.resumen.ganados, n: ses.resumen.n, cuenta: grupos.length === 1 ? grupos[0].id : null, fuente };
}
async function tradesDe(dia, opt) {
  const r = await tradesDe0(dia, opt);
  if (diaVivo(dia) && r && r.fuente && /bróker/.test(r.fuente) && !/^historial/.test(r.fuente)) histGuardar(r);
  const guardados = guardadosDe(histLeer(dia)).filter(t => enDia(t, dia));
  const vivos = (r && r.trades || []).filter(t => enDia(t, dia));
  const trades = completarDia(vivos, guardados);
  if (mismaLista(trades, r && r.trades)) return r;
  return conListaCompleta(dia, r, trades);
}
async function tradesDe0(dia, opt = {}) {
  const desdeMs = opt.desdeMs === undefined ? inicioDiaFarm(dia) : opt.desdeMs;
  const f = tradesFarm(dia, desdeMs); const b = diaVivo(dia) ? await brokerExecs(opt.fillsDesdeMs) : null;
  if (!b || !b.ex) { const h = histDia(dia, f); if (h) return conNeto(h, h.cuenta); f.fuente = 'informes de la granja (estimado; sin ejecuciones del bróker)'; return conNeto(f); }
  const rt = roundTrips(b.ex).filter(t => diaFarm(Date.parse(t.at)) === dia);
  const farm = [...f.trades]; const out = rt.map(t => { const k = farm.findIndex(x => Math.abs(Date.parse(x.at) - Date.parse(t.at)) < 15000 && x.direccion === t.direccion);
    const m = k >= 0 ? farm.splice(k, 1)[0] : null; return { ...t, aprox: t.fuente === 'broker' ? false : !t.neto, cuenta: maskId(b.cuenta), modo: m ? m.modo : null, estrategia: m ? m.estrategia : 'Manual / fuera de la granja', motivo: m ? m.motivo : null, stopMovido: m ? m.stopMovido : null, informe: m ? m.informe : null, granja: !!m, pnlGranja: m ? m.pnl : null }; });
  for (const m of farm) out.push({ ...m, fuente: 'granja', granja: true });
  out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)); const v = out.filter(t => typeof t.pnl === 'number');
  return conNeto({ dia, total: Math.round(v.reduce((a, t) => a + t.pnl, 0) * 100) / 100, n: out.length, ganados: v.filter(t => t.pnl > 0).length, trades: out, dias: f.dias, cuenta: maskId(b.cuenta),
    fuente: 'ejecuciones reales del bróker (TradingView)' }, b.cuenta); }
function diasHist() { try { return fs.readdirSync(HDIR).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f => f.slice(0, 10)); } catch { return []; } }
function diasConTrades() { try { return [...new Set(fs.readdirSync(path.join(DIR, 'reportes')).map(f => (f.match(/(\d{4}-\d{2}-\d{2})\.md$/) || [])[1]).filter(Boolean))].sort().reverse(); } catch { return []; } }

// === metricas: funciones puras ===
// Resumen del historial de trades de ESTA máquina. No lee negocio.json ni otra contabilidad.
const ISO_DIA = /^\d{4}-\d{2}-\d{2}$/;
const r2m = x => Math.round(x * 100) / 100;
const r1m = x => Math.round(x * 10) / 10;
const shiftISO = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lunesDe = iso => { const w = new Date(iso + 'T00:00:00Z').getUTCDay(); return shiftISO(iso, w === 0 ? -6 : 1 - w); };
function rangoMetricas(params, hoy, conocidos) {
  const desdeQ = params.get('desde'), hastaQ = params.get('hasta');
  const ord = [...(conocidos || [])].filter(d => ISO_DIA.test(d)).sort();
  let desde, hasta;
  if (ISO_DIA.test(desdeQ || '') || ISO_DIA.test(hastaQ || '')) {
    hasta = ISO_DIA.test(hastaQ || '') ? hastaQ : hoy;
    desde = ISO_DIA.test(desdeQ || '') ? desdeQ : (ord[0] || hasta);
  } else {
    const rango = String(params.get('rango') || 'hoy').toLowerCase();
    if (rango === 'semana') { desde = lunesDe(hoy); hasta = hoy; }
    else if (rango === 'mes') { desde = hoy.slice(0, 8) + '01'; hasta = hoy; }
    else if (rango === 'todo') { desde = ord[0] || hoy; hasta = ord.length && ord[ord.length - 1] > hoy ? ord[ord.length - 1] : hoy; }
    else { desde = hasta = hoy; }
  }
  if (desde > hasta) { const t = desde; desde = hasta; hasta = t; }
  return { desde, hasta };
}
function diasEnRango(desde, hasta, hoy, conocidos) {
  const set = new Set((conocidos || []).filter(d => ISO_DIA.test(d) && d >= desde && d <= hasta));
  if (ISO_DIA.test(hoy || '') && hoy >= desde && hoy <= hasta) set.add(hoy);
  return [...set].sort();
}
function fuenteMetricas(rows) {
  if (!rows.length) return 'sin trades en el rango';
  let hist = false, broker = false, farm = false;
  for (const r of rows) { const f = String(r.fuente || ''); if (/^historial/.test(f)) hist = true; else if (/^ejecuciones reales del bróker/.test(f)) broker = true; else farm = true; }
  const bits = []; if (broker) bits.push('ejecuciones del bróker'); if (hist) bits.push('historial guardado'); if (farm) bits.push('estimados de la granja');
  return bits.join(' + ');
}
function agregarMetricas(porDia, meta) {
  const days = []; const all = []; const usados = [];
  for (const r of porDia || []) {
    const trades = (r.trades || []).filter(t => typeof t.pnl === 'number' && isFinite(t.pnl));
    if (!trades.length || !ISO_DIA.test(r.dia || '')) continue;
    const pnl = r2m(trades.reduce((a, t) => a + t.pnl, 0));
    days.push({ dia: r.dia, pnl, n: trades.length, ganados: trades.filter(t => t.pnl > 0).length });
    all.push(...trades); usados.push(r);
  }
  days.sort((a, b) => a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0);
  let cum = 0; const series = days.map(d => { cum = r2m(cum + d.pnl); return { dia: d.dia, pnl: d.pnl, cum }; });
  const wins = all.filter(t => t.pnl > 0), losses = all.filter(t => t.pnl < 0);
  const ganados = wins.length, perdidos = losses.length, n = all.length, decided = ganados + perdidos;
  const grossWin = wins.reduce((a, t) => a + t.pnl, 0), grossLoss = losses.reduce((a, t) => a + t.pnl, 0);
  const totalPnl = r2m(all.reduce((a, t) => a + t.pnl, 0));
  const avgWin = ganados ? r2m(grossWin / ganados) : null;
  const avgLoss = perdidos ? r2m(grossLoss / perdidos) : null;
  const best = days.reduce((m, d) => Math.max(m, d.pnl), days.length ? -Infinity : 0);
  return {
    desde: meta.desde, hasta: meta.hasta, totalPnl, n, ganados, perdidos,
    winRate: decided ? r1m(ganados / decided * 100) : null,
    avgWin, avgLoss,
    winLossRatio: avgWin != null && avgLoss ? r2m(avgWin / Math.abs(avgLoss)) : null,
    dayWinRate: days.length ? r1m(days.filter(d => d.pnl > 0).length / days.length * 100) : null,
    profitFactor: grossLoss < 0 ? r2m(grossWin / Math.abs(grossLoss)) : null,
    bestDayPct: days.length && best > 0 && totalPnl > 0 ? r1m(best / totalPnl * 100) : null,
    days, series, fuente: fuenteMetricas(usados),
  };
}
async function metricasDe(url) {
  const q = new URL(url, 'http://x').searchParams;
  const hoy = diaFarm();
  const horas = Number(q.get('horas'));
  const rango = String(q.get('rango') || 'hoy').toLowerCase();
  const conocidos = [...new Set([...diasConTrades(), ...diasHist()])];
  const { desde, hasta } = rangoMetricas(q, hoy, conocidos);
  const dias = diasEnRango(desde, hasta, hoy, conocidos);
  const abierto = rango === 'todo' && !(horas > 0) && !q.get('desde') && !q.get('hasta');
  const desdeMs = abierto ? null : inicioDiaFarm(desde);
  const fillsDesdeMs = null;
  const porDia = [];
  for (const dia of dias) porDia.push(await tradesDe(dia, { desdeMs, fillsDesdeMs }));
  return agregarMetricas(porDia, { desde, hasta });
}
// === fin metricas puras ===

// Ejecuciones reales del bróker (solo lectura: ab.executions) -> trades ida y vuelta con P&L bruto (sin comisiones)
let execCache = { at: 0, v: null };
function cortarFills(v, sinceMs) { if (!v || !(sinceMs > 0)) return v; return { ...v, ex: (v.ex || []).filter(x => +x.time >= sinceMs) }; }
// La prueba escribe un json {prueba:true, cuenta, ex}. Una lista vacía cuenta
// como lectura del bróker (no como fallo de CDP): así se reproduce el día en
// que TradingView tapa el archivo. Sin la variable, se lee TradingView igual que siempre.
function ejecucionesFijadas() {
  const p = process.env.PROFITO_EJECUCIONES;
  if (!p) return null;
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!j || j.prueba !== true || !Array.isArray(j.ex)) return null;
    return { cuenta: j.cuenta || null, ex: j.ex };
  } catch { return null; }
}
async function brokerExecs(sinceMs) {
  const fija = ejecucionesFijadas();
  if (fija) return cortarFills(fija, sinceMs);
  if (execCache.v && (Date.now() - execCache.at < 20000 || colchon.status().state === 'running')) return cortarFills(execCache.v, sinceMs);
  let E; try { E = await cdpEvaluator(9222); const v = await Promise.race([E.evaluate(`(async function(){${PAGE}var ab=tvBroker(tvTrading());if(!ab||typeof ab.allExecutions!=='function'&&typeof ab.executions!=='function')return null;var n=null;try{var ci=tvWv(ab.currentAccount());var ms=await ab.accountsMetainfo();(ms||[]).forEach(function(m){if(String(m.id)===String(ci))n=m.name})}catch(e){}var l=null;try{l=await ab.allExecutions()}catch(e){}if(!l||!l.length){l=[];var sy=['CME_MINI:MNQZ2026','CME_MINI:NQZ2026'];try{var cs=window.TradingViewApi._activeChartWidgetWV.value().symbol();if(cs&&sy.indexOf(cs)<0)sy.push(cs)}catch(e){}for(var i=0;i<sy.length;i++){try{(await ab.executions(sy[i])||[]).forEach(function(x){if(!l.some(function(y){return String(y.id)===String(x.id)}))l.push(x)})}catch(e){}}}return {cuenta:n,ex:(l||[]).map(function(x){return {id:String(x.id),symbol:x.symbol,price:+x.price,qty:Math.abs(+x.qty),side:+x.side,time:+x.time,comm:x.commission!=null?+x.commission:null}})}})()`), sleep(6000).then(() => null)]);
    if (v) execCache = { at: Date.now(), v: unirEjecuciones(execCache.v, v) }; } catch {} finally { try { E && E.close(); } catch {} }
  return cortarFills(execCache.v, sinceMs); }
// Al cerrar, el motor pide el mismo cierre que la fila del historial (pnl tras cerrarSesion y precio de salida).
colchonHooks.pnlFinalBroker = async ({ openAt, side, cuenta }) => { try { execCache.at = 0; const b = await brokerExecs(); if (!b || !b.ex) return null; return cierreDesdeEjecuciones(b.ex, { openAt, side, cuenta, cuentaBroker: b.cuenta }); } catch { return null; } };
// Reporte de trades en TradingView: el cierre en vivo se dibuja al confirmarse.
// El barrido del día calendario solo corre al pasar el interruptor de No a Sí. No barre al arrancar.
let reporte = null;
try {
  reporte = attachReporte({ dir: DIR, raizOcupada: () => colchon.status().state === 'running' ? colchon.status().symbol : null, activo: () => resumenTvActivo(DIR) });
  colchonHooks.onCierre = (s) => { if (!resumenTvActivo(DIR)) return; try { reporte.alCerrar(s); } catch (e) { console.log('reporte:', e && e.message); } };
  console.log('reporte: Reporte de trades en TradingView listo');
} catch (e) { console.log('reporte: no arrancó; el motor sigue.', e && e.message); }
let gexApi = null;
try {
  gexApi = attachGex({ dir: DIR, tradeAbierto: () => colchon.status().state === 'running' });
  console.log('gex: listo');
} catch (e) { console.log('gex: no arrancó; el motor sigue.', e && e.message); }
// Vista previa del panel: solo dibuja. No abre, no modifica y no cierra órdenes, y no repone reportes.
const vistaPrevia = createVistaPrevia({
  cotizar: async () => { const E = await cdpEvaluator(9222); try { return await E.evaluate(js.lastPrice); } finally { try { E.close(); } catch {} } },
  dibujar: async (expr) => { const E = await cdpEvaluator(9222); try { return await E.evaluate(expr); } finally { try { E.close(); } catch {} } },
});
let conn = { at: 0, v: null };
async function conexion() { if (conn.v && Date.now() - conn.at < 10000) return conn.v;
  let cdp = false; try { const ac = new AbortController(); setTimeout(() => ac.abort(), 1500); cdp = (await fetch('http://127.0.0.1:9222/json/version', { signal: ac.signal })).ok; } catch {}
  const st = colchon.status(); let tdv = conn.v ? conn.v.tradovate : false, real = false, cuenta = conn.v ? conn.v.cuenta : null, broker = conn.v ? conn.v.broker : null;
  if (cdp && st.state !== 'running') { try { const c = await Promise.race([colchon.check(), sleep(4000).then(() => null)]); if (c && c.account) { broker = c.account.broker || c.account.brokerId || null; tdv = /tradovate/i.test(`${broker} ${c.account.brokerId || ''}`) && !!c.account.name; real = !!c.real; cuenta = maskId(c.account.name); } } catch {} }
  if (!cdp) tdv = false; if (st.state === 'running' && st.mode === 'real') real = true;
  conn = { at: Date.now(), v: { servidor: true, tradingview: cdp, tradovate: tdv, broker, real, cuenta, lecturaOk: !state.error, actualizado: state.updated } }; return conn.v; }
const negocioH = negocio({ dir: DIR, port: PORT, day: () => diaFarm() }); // /api/negocio: copia del historial del Negocio (negocio.json)
const propiasH = estrategiasPropias({ port: PORT }); // /api/estrategias-propias: estrategias de esta computadora (raíz, no se sube)
aplicarNetoGuardado();
http.createServer((q, r) => manejar(q, r, {
  propiasH, negocioH, vistaPrevia, colchon, colchonCFG, DIR, state,
  buildReport, diaFarm, maskId, detalleTrade,
  lastFull: () => lastFull, lastBusy: () => lastBusy, quietMs: () => QUIET_MS,
  pulsoPanel: abierto => { panelHasta = abierto ? Date.now() + PANEL_PAUSA_MS : 0; return panelHasta; },
  panelAbierto: () => panelHasta > Date.now(),
  metricasDe, tradesDe, conexion, orders, inicioDiaFarm,
  algoTv: () => algoTv, textoVersion, ROOT, HTML,
  resumenTv: {
    leer: () => ({ ok: true, on: resumenTvActivo(DIR) }),
    fijar: (on) => {
      const antes = resumenTvActivo(DIR);
      const out = fijarResumenTv(DIR, on);
      if (reporte && antes !== out.on) {
        const job = out.on ? reporte.alPrender() : reporte.alApagar();
        Promise.resolve(job).catch(e => console.log('reporte:', e && e.message));
      }
      return out;
    },
  },
  gex: { estado: () => ({ ...(gexApi ? gexApi.estado() : { ok: true, signo: null, gex: null }), walls: gexWalls ? gexWalls.estado() : null }) },
  descargarLogs: (j) => {
    const s = colchon.status();
    return crearPaqueteLogs({
      dir: DIR,
      root: ROOT,
      version: textoVersion(path.join(ROOT, 'VERSION')),
      cuentas: state.accounts,
      conexion,
      ultimoRechazo: s.ultimoRechazo || null,
      colchon: { state: s.state, strategy: s.strategy || null, symbol: s.symbol || null, side: s.side || null, mode: s.mode || null, ultimoRechazo: s.ultimoRechazo || null },
      resumenTradingView: resumenTvActivo(DIR),
      toggles: j && j.toggles,
    });
  },
})).listen(PORT, '127.0.0.1', () => console.log(`Granja: http://localhost:${PORT}`));
let lastFull = 0, lastFunded = 0, lastBusy = Date.now(); const FULL_MS = EVERY_MS, QUIET_MS = 5 * 60 * 1000;
// PROFITO_EJECUCIONES es solo para la prueba del historial: no se abre TradingView
// ni se recorren cuentas. En la granja de verdad esa variable no está.
if (process.env.PROFITO_EJECUCIONES) {
  console.log('ejecuciones de prueba: no se lee TradingView ni se recorren las cuentas');
} else {
  cycle(); setInterval(cycle, 30 * 1000);
  const guardarHist = () => { for (const d of new Set([diaFarm(), diaFarm(Date.now() - 36e5)])) tradesDe(d).catch(() => {}); };
  setInterval(guardarHist, 3 * 60 * 1000);
  setTimeout(guardarHist, 15000);
}

let reinstalarAlgo = () => {};
let gexWalls = null;
let algoTv = { estado: () => ({ conectado: false, algos: [], texto: '', senal: { seq: 0, barra: null, lado: null } }), intentar: async () => algoTv.estado(), sincronizar: async () => algoTv.estado(), fijar: async () => ({ ok: false, ...algoTv.estado() }), oirSenal: async () => algoTv.estado(), lecturaProfito: () => null, anotarAjuste: () => {} };
try {
  algoTv = crearAlgoTv({
    dir: DIR,
    log: (...a) => console.log(...a),
    // Al quitar la instancia vieja y volver a insertar el Pine, los niveles del GEX se escriben ya en el studyId nuevo.
    alReemplazar: async (info) => {
      if (!gexWalls || !info || String(info.nombre) !== GEX_WALLS_NOMBRE) return;
      console.log('gex-walls: estudio nuevo', info.studyId || '', 'reaplico niveles');
      for (let i = 0; i < 8; i++) {
        gexWalls.olvidarAplicado();
        const r = await gexWalls.correr();
        if (!r || r.saltado !== 'ocupado') return;
        await sleep(250);
      }
    },
    evaluar: async (expr) => {
      const E = await cdpEvaluator(9222);
      try { return await Promise.race([E.evaluate(expr), sleep(20000).then(() => { throw new Error('algo: tiempo agotado'); })]); }
      finally { try { E.close(); } catch {} }
    },
  });
  let algoEnCurso = false;
  let algoReintento = null;
  const pasarAlgo = async () => {
    if (algoEnCurso) return;
    algoEnCurso = true;
    try {
      const e = await algoTv.intentar();
      const pendiente = (e.algos || []).some(a => a.estado !== 'instalado');
      if (pendiente) {
        clearTimeout(algoReintento);
        algoReintento = setTimeout(() => { algoReintento = null; pasarAlgo(); }, 60 * 1000);
      }
    } catch (e) {
      console.log('algo:', e && e.message);
      clearTimeout(algoReintento);
      algoReintento = setTimeout(() => { algoReintento = null; pasarAlgo(); }, 60 * 1000);
    } finally { algoEnCurso = false; }
  };
  const verOjos = () => algoTv.sincronizar().catch(e => console.log('algo:', e && e.message));
  const oirSenal = () => algoTv.oirSenal().catch(() => {});
  setTimeout(pasarAlgo, 20000);
  setInterval(pasarAlgo, 10 * 60 * 1000);
  reinstalarAlgo = () => setTimeout(pasarAlgo, 3000);
  setTimeout(verOjos, 25000);
  setInterval(verOjos, 30000);
  setTimeout(oirSenal, 5000);
  setInterval(oirSenal, 1500);
} catch (e) { console.log('algo: no arrancó; el motor sigue.', e && e.message); }
// «Gex - Put/Call Walls»: calcula los niveles 0DTE a las horas de gex-walls.mjs (09:25 y 09:45 en la apertura),
// los pasa a un precio fijo de NQ y los escribe en el estudio. Hasta el corte siguiente no se mueven con la vela.
// Con el panel de operar o un trade abierto no se escribe en el gráfico. El corte y el recálculo del ojo sí se bajan; al cerrarse se aplica lo ya descargado.
try {
  gexWalls = crearGexWalls({
    dir: DIR,
    bloqueado: () => panelHasta > Date.now() || colchon.status().state === 'running',
    // Si el ojo está apagado no se baja ni se calcula. visible null (aún no sincronizado) cuenta como prendido (el default).
    visible: () => {
      try {
        const a = (algoTv.estado().algos || []).find(x => String(x.nombre) === GEX_WALLS_NOMBRE);
        return !a || a.visible !== false;
      } catch { return true; }
    },
    // Si el estudio quedó dañado en TradingView, se quita y pasarAlgo lo reinstala limpio.
    alQuitar: () => { console.log('gex-walls: estudio dañado quitado; se reinstala'); reinstalarAlgo(); },
    aplicar: async (valores, op = {}) => {
      const E = await cdpEvaluator(9222);
      let studyId = '';
      try {
        const a = (algoTv.estado().algos || []).find(x => String(x.nombre) === GEX_WALLS_NOMBRE);
        studyId = (a && a.studyId) || '';
      } catch { /* sin estado: se busca por nombre */ }
      try { return await Promise.race([E.evaluate(expresionAplicar(valores, { reparar: !!op.reparar, studyId })), sleep(20000).then(() => { throw new Error('tiempo agotado'); })]); }
      finally { try { E.close(); } catch {} }
    },
    // «Fixed: ± points»: si el estudio tiene el 20 viejo, pasa a 9 una sola vez. Otro valor no se toca.
    migrarAncho: async ({ migrado } = {}) => {
      const E = await cdpEvaluator(9222);
      let studyId = '';
      try {
        const a = (algoTv.estado().algos || []).find(x => String(x.nombre) === GEX_WALLS_NOMBRE);
        studyId = (a && a.studyId) || '';
      } catch { /* sin estado: se busca por nombre */ }
      try { return await Promise.race([E.evaluate(expresionMigrarAncho({ migrado: !!migrado, studyId })), sleep(8000).then(() => { throw new Error('tiempo agotado'); })]); }
      finally { try { E.close(); } catch {} }
    },
    // Una lectura del gráfico por corte (NQ o MNQ). Cada vela cerrada se divide por el ETF del mismo minuto; si el chart va atrasado no se usa el ETF de ahora. Sin pares, el NQ sale de Yahoo.
    precioNq: async () => {
      const E = await cdpEvaluator(9222);
      try { return await Promise.race([E.evaluate(expresionPrecioNq()), sleep(8000).then(() => { throw new Error('tiempo agotado'); })]); }
      finally { try { E.close(); } catch {} }
    },
  });
  gexWalls.arrancar();
  const fijarOjo = algoTv.fijar.bind(algoTv);
  algoTv.fijar = async (nombre, vis) => {
    const out = await fijarOjo(nombre, vis);
    if (out && out.ok && vis && String(nombre || '').trim().toLowerCase() === GEX_WALLS_NOMBRE.toLowerCase()) {
      gexWalls.prender().catch(e => console.log('gex-walls:', e && e.message));
    }
    return out;
  };
  console.log('gex-walls: listo');
} catch (e) { console.log('gex-walls: no arrancó; el motor sigue.', e && e.message); }

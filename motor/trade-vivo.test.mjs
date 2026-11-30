// Una segunda apertura no apaga el trade en vivo, y Agregar al cierre avisa y no dice «prueba».
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createColchon } from './colchon.mjs';
import { manejar } from './rutas-api.mjs';

const html = fs.readFileSync(new URL('./Granja-de-Cuentas-v2.html', import.meta.url), 'utf8');
const motor = fs.readFileSync(new URL('./colchon.mjs', import.meta.url), 'utf8');
assert.match(motor, /enCurso: true, err: 'Ya hay una operación en curso'/);
assert.doesNotMatch(motor, /Ya hay una prueba corriendo/);
assert.match(motor, /en mitad de la operación/);
assert.match(motor, /cerrada: true, err: 'La operación ya se cerró'/);
assert.doesNotMatch(html, /NO VEO EL STOP/);
assert.doesNotMatch(html, /Ya hay una prueba corriendo/);

const liveRun = html.slice(html.indexOf('function liveRun(s)'), html.indexOf('async function poll(){clearTimeout'));
assert.match(liveRun, /\|\|"Operación"/);
assert.match(liveRun, /data-encurso/);
assert.doesNotMatch(liveRun, /\|\|"Prueba"/);
const viz = html.slice(html.indexOf('window.__tlViz=function'), html.indexOf('// 2) + 3)'));
assert.doesNotMatch(viz, /data-encurso/);
assert.match(viz, /class=rng/);
const resumen = html.slice(html.indexOf('function showSummary(m)'), html.indexOf('window.__tlRefrescarAprox=function'));
assert.match(resumen, /\|\|"Operación"/);
assert.match(resumen, /data-aviso/);
assert.doesNotMatch(resumen, /\|\|"Prueba"/);

const goSrc = html.slice(html.indexOf('async function go(side)'), html.indexOf('function latHTML'));
assert.match(goSrc, /r\.enCurso/);
assert.match(goSrc, /live\.style\.display="block"/);
assert.match(goSrc, /setPhase\("blocked"/);

function correrGo(respuesta, phase) {
  const g = {
    phase,
    accId: '1',
    accs: { ok: true, accounts: [{ id: '1', name: 'Paper' }] },
    ajp: { marcado: false },
    sym: 'MNQ', qty: 1, stratId: 'evaluacion-simple',
    notaCurso: '', notaHasta: 0,
    fases: [],
    polls: 0,
    live: { style: { display: phase === 'running' ? 'block' : 'none' } },
    card: { querySelectorAll: () => [{ disabled: false }], querySelector: () => null },
    vistaPreviaSoltar() {},
    setPhase(p) { g.phase = p; g.fases.push(p); },
    poll() { g.polls++; },
    Date,
    J: async () => respuesta,
  };
  vm.createContext(g);
  return vm.runInContext(`(async()=>{ ${goSrc}; await go('long'); })()`, g).then(() => g);
}

const sigue = await correrGo({ ok: false, enCurso: true, err: 'Ya hay una operación en curso' }, 'running');
assert.equal(sigue.phase, 'running');
assert.deepEqual(sigue.fases, []);
assert.equal(sigue.polls, 1, 'el sondeo sigue');
assert.equal(sigue.live.style.display, 'block');
assert.equal(sigue.notaCurso, 'Ya hay una operación en curso');
assert.ok(sigue.notaHasta > Date.now());

const viejo = await correrGo({ ok: false, err: 'Ya hay una prueba corriendo' }, 'choose');
assert.equal(viejo.phase, 'running');
assert.deepEqual(viejo.fases, ['running']);
assert.equal(viejo.fases.includes('blocked'), false);
assert.equal(viejo.fases.includes('off'), false);
assert.equal(viejo.polls, 1);
assert.equal(viejo.live.style.display, 'block');
assert.match(viejo.notaCurso, /prueba corriendo/);

const fallo = await correrGo({ ok: false, err: 'Sin conexión' }, 'choose');
assert.deepEqual(fallo.fases, ['blocked']);
assert.equal(fallo.polls, 0);

const ok = await correrGo({ ok: true }, 'choose');
assert.deepEqual(ok.fases, ['running']);
assert.equal(ok.polls, 1);
assert.equal(ok.notaCurso, '');

const al = html.slice(html.indexOf('window.__tlAlAgregar = function'), html.indexOf('function money(n)'));
const boxDe = () => ({ textContent: '', classList: { add() {} } });
const ui = { calls: 0, window: { __tlOperacionCerrada() { ui.calls++; } } };
vm.createContext(ui);
vm.runInContext(al, ui);
const caja = boxDe();
const goBtn = { disabled: true };
assert.equal(ui.window.__tlAlAgregar({ ok: false, err: 'No hay una operación abierta' }, caja, goBtn), true);
assert.equal(caja.textContent, 'La operación ya se cerró');
assert.equal(goBtn.disabled, true, 'no se deja reintentar sobre una operación cerrada');
assert.equal(ui.calls, 1);
const caja2 = boxDe();
assert.equal(ui.window.__tlAlAgregar({ ok: false, cerrada: true, err: 'La operación ya se cerró' }, caja2, { disabled: true }), true);
assert.equal(caja2.textContent, 'La operación ya se cerró');
assert.equal(ui.calls, 2);
const caja3 = boxDe();
const go3 = { disabled: true };
assert.equal(ui.window.__tlAlAgregar({ ok: false, err: 'Revisa SL/TP en Tradovate' }, caja3, go3), true);
assert.equal(caja3.textContent, 'Revisa SL/TP en Tradovate');
assert.equal(go3.disabled, false);
assert.equal(ui.calls, 2);
assert.equal(ui.window.__tlAlAgregar({ ok: true, qty: 6 }, boxDe(), { disabled: true }), false);

const opEn = html.indexOf('window.__tlOperacionCerrada=function');
const opSrc = html.slice(opEn, html.indexOf('window.__tlOpenTrade', opEn));
const panel = {
  phase: 'choose', avisoResumen: '', polls: 0, fases: [],
  live: { style: { display: 'none' } },
  setPhase(p) { panel.phase = p; panel.fases.push(p); },
  poll() { panel.polls++; },
  window: {},
};
vm.createContext(panel);
vm.runInContext(opSrc, panel);
panel.window.__tlOperacionCerrada();
assert.equal(panel.avisoResumen, 'La operación ya se cerró');
assert.equal(panel.phase, 'running');
assert.equal(panel.live.style.display, 'block');
assert.equal(panel.polls, 1);

function pagina(viva) {
  let opens = 0;
  const pos = { side: 'long', qty: 1, entry: 21000, price: 21000, stop: 20950, raw: { takeProfit: 21160 }, pnl: 0 };
  return {
    opens: () => opens,
    account: async () => ({ name: 'Practice Demo', broker: 'Tradovate Practice' }),
    accountId: async () => 'p1',
    preparar: async () => ({ accountId: 'p1', name: 'Practice Demo', brokerId: 'paper', tradeSymbol: 'MNQH6' }),
    cotizacion: async () => ({ bid: 20999.75, ask: 21000, last: 21000, leido: Date.now() }),
    position: async () => (viva.si ? { ...pos } : null),
    stop: async () => pos.stop,
    working: async () => [],
    openBracket: async () => { opens++; return 'ok market'; },
    flatten: async () => 'ok',
    ticker: null,
  };
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-vivo-'));
const opts = { pollMs: 30, logFile: path.join(tmp, 'colchon.log'), ignoreClock: true, noTicks: true, flatConfirm: { reads: 1, ms: 0 }, realAllowFile: path.join(tmp, 'no.json') };
const quieto = createColchon(() => pagina({ si: false }), opts);
const sin = await quieto.add({ addQty: 1 });
assert.equal(sin.ok, false);
assert.equal(sin.err, 'No hay una operación abierta');
assert.equal(sin.cerrada, undefined);

const viva = { si: true };
const drv = pagina(viva);
const k = createColchon(() => drv, opts);
const abierto = await k.start({ side: 'long', symbol: 'MNQ', qty: 1, accountId: 'p1', accountName: 'Practice Demo' });
assert.equal(abierto.ok, true, abierto.err);
assert.equal(k.status().state, 'running');
const otra = await k.start({ side: 'short', symbol: 'MNQ', qty: 3, accountId: 'p1', accountName: 'Practice Demo' });
assert.equal(otra.ok, false);
assert.equal(otra.enCurso, true);
assert.equal(otra.err, 'Ya hay una operación en curso');
assert.equal(k.status().state, 'running');
assert.equal(k.status().side, 'long');
assert.equal(k.status().qty, 1);
assert.equal(drv.opens(), 1, 'la segunda apertura no envía otra orden');
viva.si = false;
const hasta = Date.now() + 4000;
while (k.status().state === 'running' && Date.now() < hasta) await new Promise(r => setTimeout(r, 25));
assert.equal(k.status().state, 'done', k.status().error || k.status().state);
const cerrado = await k.add({ addQty: 1 });
assert.equal(cerrado.ok, false);
assert.equal(cerrado.cerrada, true);
assert.equal(cerrado.err, 'La operación ya se cerró');
assert.equal(drv.opens(), 1);

const srv = http.createServer((q, r) => manejar(q, r, {
  propiasH: () => false,
  negocioH: () => false,
  vistaPrevia: { aplicar: async () => ({}) },
  colchon: {
    status: () => ({ state: 'running' }),
    start: async () => ({ ok: false, enCurso: true, err: 'Ya hay una operación en curso' }),
    add: async () => ({ ok: false, cerrada: true, err: 'La operación ya se cerró' }),
    stop: async () => ({ ok: true }),
    summary: () => null,
    strategies: () => [],
    accounts: async () => ({}),
    check: async () => ({}),
  },
  colchonCFG: {}, DIR: tmp, state: { accounts: {} }, buildReport: () => '', diaFarm: () => '2026-11-30', maskId: s => s,
  detalleTrade: () => ({ ok: true }), lastFull: () => 0, lastBusy: () => Date.now(), quietMs: () => 1000,
  metricasDe: async () => ({}), tradesDe: async () => [], conexion: async () => ({}),
  orders: { DRY_RUN: true, bot: { get: () => false, set: v => v }, request: () => ({ ok: true }), confirm: async () => ({ ok: true }), cancel: () => true },
  algoTv: () => ({ estado: () => ({}), fijar: async () => ({}) }), textoVersion: () => '0.13.2', ROOT: tmp, HTML: path.join(tmp, 'no.html'),
}));
await new Promise(res => srv.listen(0, '127.0.0.1', res));
const puerto = srv.address().port;
async function post(ruta) {
  const r = await fetch(`http://127.0.0.1:${puerto}/api/colchon/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  return r.json();
}
const porRuta = await post('start');
assert.equal(porRuta.enCurso, true);
assert.equal(porRuta.err, 'Ya hay una operación en curso');
const porAdd = await post('add');
assert.equal(porAdd.cerrada, true);
assert.equal(porAdd.err, 'La operación ya se cerró');
srv.close();

console.log('trade-vivo ok');

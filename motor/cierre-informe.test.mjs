// Cierre por TP, stop o flat: el resumen y el P&L exacto salen antes del informe.
// Con un registro grande, el estado deja de ser «running» y el resumen aparece en menos de 500 ms.
// El informe diferido, el detalle y el historial quedan iguales, byte a byte, que leyendo el archivo entero.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiDriver, createColchon, buildReport, conPnlExacto, diaFarm, detalleDeLista, filasDeCierres, acctGuard } from './colchon.mjs';
import { cargarEventosDetalle, limpiarCacheEventos, leerEventosDesde, inicioDiaFarm, medianocheNY } from './eventos-ventana.mjs';
import { leerFinTrades, diaCalendarioNY } from './tv-reporte.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const mask = t => String(t ?? '').replace(/\b([A-Za-z][A-Za-z0-9]{3})[A-Za-z0-9]{4,}([A-Za-z0-9]{3})\b/g, '$1…$2');

function diaViejo(t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date(t)).map(x => [x.type, x.value]));
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
  if ((+p.hour % 24) >= 16) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
function informeAnterior(dir, day) {
  let L = [];
  try {
    L = conPnlExacto(fs.readFileSync(path.join(dir, 'colchon-eventos.jsonl'), 'utf8').split('\n').filter(Boolean).map(x => { try { return JSON.parse(x); } catch { return null; } }).filter(x => x && x.at && diaViejo(Date.parse(x.at)) === day));
  } catch {}
  const by = t => L.filter(x => x.type === t), etT = a => new Date(a).toLocaleTimeString('en-US', { timeZone: 'America/New_York' }) + ' ET', o = [`# Informe colchón · ${day}`, ''];
  const fins = by('fin_trade'); o.push(`## Trades (${fins.length})`); for (const f of fins) o.push(`- ${etT(f.at)} · ${f.modo || '?'} · ${f.cuenta || '?'} · ${f.estrategia || '?'} · ${f.direccion} ${f.tamano} · ${f.motivo} · P&L ${f.pnlFinalUSD ?? '?'}${f.alerta ? ' · ⚠ ' + f.alerta : ''}`);
  o.push('', '## Ajuste SL/TP al precio real de fill'); { const aj = by('ajuste_brackets'); if (!aj.length) o.push('- sin ajustes'); for (const x of aj) o.push(`- ${etT(x.at)} ref ${x.ref} · fill ${x.fill} · ${x.nada ? 'sin cambio (fill = referencia)' : `SL ${x.slAntes}→${x.slNuevo} ${x.sl && x.sl.ok ? 'OK' : 'FALLÓ'} · TP ${x.tpAntes}→${x.tpNuevo} ${x.tp && x.tp.ok ? 'OK' : 'FALLÓ'} · ${x.seg ?? '?'} s`}`); }
  o.push('', '## Movimientos del stop'); for (const m of by('mover_stop')) o.push(`- ${etT(m.at)} paso ${m.paso} → ${m.precio}: ${m.ok ? 'OK' : 'FALLÓ'} · intentos: ${(m.intentos || []).map(i => `${i.metodo} ${i.ms ?? '?'} ms ${i.ok ? 'ok' : 'falló'}`).join(', ') || '—'}`);
  const lec = by('lectura').filter(x => x.brokerPl != null && x.chartPl != null), dif = lec.map(x => Math.abs(x.brokerPl - x.chartPl));
  o.push('', '## P&L del bróker vs P&L del chart', lec.length ? `- ${lec.length} lecturas · diferencia media $${(dif.reduce((a, b) => a + b, 0) / dif.length).toFixed(2)} · máx $${Math.max(...dif).toFixed(2)}` : '- sin lecturas con ambas fuentes');
  for (const x of lec.slice(-5)) o.push(`  - ${etT(x.at)} bróker ${x.brokerPl} · chart ${x.chartPl}`);
  o.push('', '## Fuentes de P&L para decidir'); for (const x of by('fuentes_fin')) o.push(`- ${etT(x.at)} modo ${x.modo} · líder final ${x.lider || '—'} · ` + Object.entries(x.fuentes || {}).map(([k, v]) => `${k}: ${v.changes} cambios, hueco medio ${v.gapMedioMs ?? '?'} ms, lidera ${v.lidera ?? 0}`).join(' · '));
  for (const x of by('ticks_fin')) o.push(`- ticks: ${JSON.stringify(x.ticks || {})}`);
  const an = by('anomalia'); if (an.length) { o.push('', '## Anomalías'); for (const x of an.slice(-20)) o.push(`- ${etT(x.at)} ${x.kind} ${x.fuente || ''} ${x.valor ?? x.error ?? ''}`); }
  return o.join('\n') + '\n';
}
function igual(a, b, que) {
  if (a === b) return;
  const A = String(a).split('\n'), B = String(b).split('\n');
  let msg = que + ' difiere';
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) if (A[i] !== B[i]) { msg += `\nlínea ${i + 1}\nnuevo: ${A[i]}\nantes: ${B[i]}`; break; }
  assert.fail(msg);
}
function celebracion(sm) {
  const p = Number(sm && sm.pnlFinalUSD);
  if (!(sm && sm.direccion)) return null;
  if (p > 0) return { tipo: 'gana', grande: sm.motivo === 'Take profit' && !sm.pnlFinalAprox };
  if (p < 0 || sm.motivo === 'Stop loss') return { tipo: 'pierde', grande: false };
  return null;
}
function veces(s, sub) {
  let n = 0, i = 0;
  while ((i = s.indexOf(sub, i)) !== -1) { n++; i += sub.length; }
  return n;
}
function leerTodo(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(x => { try { return JSON.parse(x); } catch { return null; } }).filter(x => x && x.at);
}

{
  const col = fs.readFileSync(path.join(aqui, 'colchon.mjs'), 'utf8');
  const sum = col.slice(col.indexOf('function summarize'), col.indexOf('function actualizarPnl'));
  const act = col.slice(col.indexOf('function actualizarPnl'), col.indexOf('\n  return {', col.indexOf('function actualizarPnl')));
  assert.match(sum, /programarInforme\(\)/);
  assert.doesNotMatch(sum, /buildReport/);
  assert.match(act, /programarInforme\(\)/);
  assert.doesNotMatch(act, /buildReport/);
  const tl = fs.readFileSync(path.join(aqui, 'tradinglink.mjs'), 'utf8');
  const det = tl.slice(tl.indexOf('function detalleTrade'), tl.indexOf('function tradesFarm'));
  assert.match(det, /cargarEventosDetalle/);
  assert.match(det, /detalleDeLista/);
  assert.doesNotMatch(det, /readFileSync/);
  const tv = fs.readFileSync(path.join(aqui, 'tv-reporte.mjs'), 'utf8');
  const lf = tv.slice(tv.indexOf('export function leerFinTrades'), tv.indexOf('export function attachReporte'));
  assert.match(lf, /leerCola/);
  assert.doesNotMatch(lf, /readFileSync/);
}

for (const iso of ['2026-11-25', '2026-07-15', '2026-03-08', '2026-11-01']) {
  const cero = medianocheNY(iso);
  assert.equal(diaCalendarioNY(cero), iso, iso);
  assert.notEqual(diaCalendarioNY(cero - 1), iso, iso);
  assert.equal(diaFarm(inicioDiaFarm(iso)), iso);
}

{
  const dirEv = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-fin-'));
  const file = path.join(dirEv, 'colchon-eventos.jsonl');
  const lineas = [];
  for (let i = 0; i < 1000; i++) lineas.push(JSON.stringify({ at: '2020-01-02T15:00:00.000Z', type: 'fin_trade', n: i, pnlFinalUSD: 99999 }));
  lineas.push(JSON.stringify({ at: new Date().toISOString(), type: 'fin_trade', marca: 'hoy', pnlFinalUSD: 4 }));
  lineas.push(JSON.stringify({ type: 'fin_trade', entrada: 1 }));
  lineas.push('{mal');
  fs.writeFileSync(file, lineas.join('\n') + '\n');
  const fins = leerFinTrades(dirEv);
  assert.ok(fins.some(x => x.marca === 'hoy'));
  assert.ok(fins.some(x => x.entrada === 1 && !x.at));
  assert.equal(fins.some(x => x.pnlFinalUSD === 99999), false);
  fs.rmSync(dirEv, { recursive: true, force: true });
}

function pagina(st) {
  st.orders = [];
  st.positions = [];
  const orders = st.orders, positions = st.positions;
  const ab = {
    _brokerMetainfo: { id: 'Paper', title: 'Paper Trading' },
    currentAccount: () => '1',
    async accountsMetainfo() { return [{ id: '1', name: 'Paper Trading', type: 'demo' }]; },
    setCurrentAccount() {},
    async positions() {
      if (!st.vivo) return [];
      return positions.map(p => ({ ...p, pl: st.pl, lastPrice: st.bar, avgPrice: st.ask, stopLoss: (orders.find(o => o.type === 3) || {}).stopPrice, takeProfit: (orders.find(o => o.type === 1) || {}).limitPrice }));
    },
    async orders() { return st.vivo ? orders.filter(o => o.status === 6).map(o => ({ ...o })) : []; },
    async ordersHistory() { return []; },
    async allExecutions() { return []; },
    async symbolInfo(sy) { return { name: sy }; },
    async placeOrder(o) {
      const id = 'P1';
      positions.push({ id, symbol: o.symbol, side: o.side, qty: o.qty, avgPrice: st.ask });
      orders.push({ id: 'S' + id, parentId: id, symbol: o.symbol, side: -o.side, type: 3, status: 6, qty: o.qty, stopPrice: o.stopLoss });
      orders.push({ id: 'T' + id, parentId: id, symbol: o.symbol, side: -o.side, type: 1, status: 6, qty: o.qty, limitPrice: o.takeProfit });
      return { orderId: id };
    },
    async editPositionBrackets(_id, b) {
      const so = orders.find(o => o.type === 3);
      if (so && b && b.stopLoss != null) so.stopPrice = b.stopLoss;
      const to = orders.find(o => o.type === 1);
      if (to && b && b.takeProfit != null) to.limitPrice = b.takeProfit;
      return true;
    },
    async modifyOrder(o) { const x = orders.find(q => q.id === o.id); if (x) Object.assign(x, o); return true; },
    async closePosition() { st.vivo = false; positions.length = 0; orders.length = 0; return true; },
  };
  const win = {
    TradingView: { bottomWidgetBar: { _widgetControllers: new Map([['paper_trading', { _trading: { activeBroker: () => ab, _ordersService: { activeOrders: () => st.vivo ? orders.filter(o => o.status === 6) : [] } } }]]) } },
    TradingViewApi: { _activeChartWidgetWV: { value: () => ({ symbol: () => 'CME_MINI:MNQ1!', _chartWidget: { model: () => ({ mainSeries: () => ({ symbol: () => 'CME_MINI:MNQ1!', symbolInfo: () => ({ front_contract: 'MNQZ2026' }), quotes: () => ({ bid: st.ask - 0.25, ask: st.ask, last: st.ask }), bars: () => ({ last: () => ({ value: [0, 0, 0, 0, st.bar] }) }) }) }) } }) } },
  };
  const doc = { get visibilityState() { return 'hidden'; }, hasFocus: () => false, querySelector: s => /accountName/.test(s) ? { innerText: 'Paper Trading' } : null };
  const evaluate = async expr => new Function('window', 'document', 'performance', 'return (' + expr + ')')(win, doc, performance);
  return { evaluate };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-cierre-'));
const dir = tmp;
const evFile = path.join(dir, 'colchon-eventos.jsonl');
const logFile = path.join(dir, 'cierre.log');
const VIEJO = '2026-11-02T15:00:00.000Z';
const ahora = Date.now();
const tOpen = ahora - 5 * 3600 * 1000;
const tClose = ahora - 60 * 1000;
const tAntes = ahora - 50 * 1000;
const tDespues = ahora - 40 * 1000;
const iso = t => new Date(t).toISOString();
const N = 100000;
{
  const fd = fs.openSync(evFile, 'w');
  let buf = '';
  const volcar = () => { if (buf) { fs.writeSync(fd, buf); buf = ''; } };
  for (let i = 0; i < N; i++) {
    if (i === 50000) buf += JSON.stringify({ at: VIEJO, type: 'fin_trade', fin: 'viejo', pnlFinalUSD: 99999, motivo: 'Viejo', direccion: 'COMPRA', tamano: '1 MNQ', estrategia: 'Vieja', cuenta: 'Paper Trading', modo: 'paper' }) + '\n';
    buf += `{"at":"${VIEJO}","type":"lectura","n":${i}}\n`;
    if (buf.length > 1000000) volcar();
  }
  volcar();
  const hoy = [
    { at: iso(tOpen), type: 'lectura', brokerPl: -4, chartPl: -4 },
    { at: iso(tOpen + 1000), type: 'mover_stop', paso: 1, precio: 20010, ok: true, intentos: [{ metodo: 'api', ms: 12, ok: true }] },
    { at: iso(tClose), type: 'lectura', brokerPl: 10, chartPl: 10.5 },
    { at: iso(tClose), type: 'fin_trade', fin: 'seed-largo', pnlFinalUSD: 1, pnlFinalAprox: true, motivo: 'Take profit', direccion: 'COMPRA', tamano: '1 MNQ', estrategia: 'Evaluación', estrategiaId: 'evaluacion-simple', modo: 'paper', cuenta: 'LFE099991234025', abiertaEn: iso(tOpen), cerradaEn: iso(tClose), entrada: 20000, colchonMovido: true },
    { at: iso(tClose), type: 'fin_trade_pnl', fin: 'seed-largo', pnlFinalUSD: 4.5, pnlFinalAprox: false, motivo: 'Take profit' },
    { at: iso(tAntes), type: 'ajuste_brackets', ref: 20000, fill: 20000, nada: true, seg: 0 },
    { at: iso(tAntes), type: 'fin_trade', fin: 'seed-antes', pnlFinalUSD: 3.25, pnlFinalAprox: false, motivo: 'Posición cerrada', direccion: 'COMPRA', tamano: '1 MNQ', estrategia: 'Evaluación', modo: 'paper', cuenta: 'Paper Trading', abiertaEn: iso(tAntes - 1000), cerradaEn: iso(tAntes) },
    { at: '2020-01-01T00:00:00.000Z', type: 'lectura', brokerPl: 1, chartPl: 1 },
    { at: iso(tDespues), type: 'anomalia', kind: 'pnl_imposible', fuente: 'x', valor: 1 },
    { at: iso(tDespues), type: 'fuentes_fin', modo: 'broker', lider: 'broker-lectura', fuentes: { 'broker-lectura': { changes: 1, gapMedioMs: 10, lidera: 1 } } },
    { at: iso(tDespues), type: 'ticks_fin', ticks: { a: 1 } },
    { at: iso(tDespues), type: 'fin_trade', fin: 'seed-despues', pnlFinalUSD: 7.75, pnlFinalAprox: false, motivo: 'Take profit', direccion: 'VENTA', tamano: '1 MNQ', estrategia: 'Evaluación', modo: 'paper', cuenta: 'Paper Trading', abiertaEn: iso(tDespues - 1000), cerradaEn: iso(tDespues) },
    { at: '2027-06-01T15:00:00.000Z', type: 'lectura', brokerPl: 50, chartPl: 50 },
    { at: '2027-06-01T15:00:00.000Z', type: 'fin_trade', fin: 'futuro', pnlFinalUSD: 88888, motivo: 'Futuro', direccion: 'COMPRA', tamano: '1 MNQ', estrategia: 'Futura', modo: 'paper', cuenta: 'Paper Trading' },
  ];
  fs.writeSync(fd, hoy.map(x => JSON.stringify(x)).join('\n') + '\n');
  fs.closeSync(fd);
}
assert.ok(fs.statSync(evFile).size > 5e6, 'el registro tiene que ser grande');
const lineasN = fs.readFileSync(evFile, 'utf8').split('\n').filter(Boolean).length;
assert.ok(lineasN >= N, 'líneas ' + lineasN);

const tAntesInforme = performance.now();
const previo = informeAnterior(dir, diaFarm());
const antes = performance.now() - tAntesInforme;
assert.ok(!previo.includes('99999'), 'el informe de hoy no lleva el trade viejo');
assert.ok(previo.includes('P&L 4.5') && previo.includes('P&L 3.25') && previo.includes('P&L 7.75'));

const st = { pl: 0, bar: 20000, ask: 20000, vivo: true, pnl: 12.25, salida: 20000 };
const escrituras = [];
const marcas = [];
const fallos = [];
const tareas = [];
let t0 = 0;
let k = null;
const cola = [];
const origWrite = fs.writeFileSync;
fs.writeFileSync = function (p, data, ...rest) {
  const s = String(p);
  if (s.endsWith('.md') && s.includes(`${path.sep}reportes${path.sep}`)) escrituras.push(String(data));
  else if (s.endsWith(`${path.sep}colchon-resumen.json`)) {
    try {
      const j = JSON.parse(String(data));
      if (j && j.pnlFinalAprox === false && (j.pnlFinalUSD === 12.25 || j.pnlFinalUSD === -8.5 || j.pnlFinalUSD === 1.25)) {
        const ya = escrituras.length;
        const sig = cola.shift();
        setImmediate(() => {
          try {
            marcas.push({
              pnl: j.pnlFinalUSD,
              state: k.status().state,
              startedAt: k.status().startedAt,
              md: escrituras.length,
              ya,
              dt: t0 ? performance.now() - t0 : null,
              resumen: fs.readFileSync(path.join(dir, 'colchon-resumen.json'), 'utf8'),
            });
            if (sig) sig();
          } catch (e) { fallos.push(e); }
        });
      }
    } catch (e) { fallos.push(e); }
  }
  return origWrite.call(fs, p, data, ...rest);
};

try {
  const pg = pagina(st);
  k = createColchon(apiDriver(pg.evaluate), {
    pollMs: 20, logFile, ignoreClock: true, noTicks: true, flatConfirm: { reads: 1, ms: 0 },
    realAllowFile: path.join(dir, 'no.json'), fuente: { modo: 'broker', frescoMs: 2000, pollMs: 20 },
    pnlFinalBroker: async () => ({ pnl: st.pnl, salida: st.salida }),
  });
  async function abrir() {
    st.orders.length = 0;
    st.positions.length = 0;
    st.vivo = true;
    st.pl = 0;
    st.bar = st.ask;
    acctGuard.testActive = false;
    const r = await k.start({ side: 'long', symbol: 'MNQ', qty: 1, strategyId: 'evaluacion-simple', accountId: '1', accountName: 'Paper Trading', tClick: Date.now() });
    if (!r.ok) throw new Error('no abrió: ' + (r.err || r.blocked || ''));
    const tope = Date.now() + 8000;
    while (Date.now() < tope) {
      const s = k.status();
      if (s.state === 'running' && typeof s.tpPrice === 'number' && s.openAt) return s;
      if (s.state === 'error' || s.state === 'blocked' || s.state === 'done' || s.state === 'stopped') {
        throw new Error(s.state + ' ' + (s.error || '') + '\n' + fs.readFileSync(logFile, 'utf8').slice(-1800));
      }
      await new Promise(z => setTimeout(z, 15));
    }
    throw new Error('sin precio de TP\n' + fs.readFileSync(logFile, 'utf8').slice(-1800));
  }
  function aplastar(tipo, s) {
    if (tipo === 'tp') { st.bar = s.tpPrice; st.salida = s.tpPrice; st.pnl = 12.25; t0 = performance.now(); }
    else if (tipo === 'sl') {
      const sl = typeof s.sl === 'number' ? s.sl : s.entry - 315;
      st.bar = sl; st.salida = sl; st.pnl = -8.5;
    } else { st.bar = s.entry + 2; st.salida = s.entry + 2; st.pnl = 1.25; }
    st.vivo = false;
  }
  function lanzar(tipo) {
    const p = (async () => { const s = await abrir(); aplastar(tipo, s); })().catch(e => { fallos.push(e); });
    tareas.push(p);
  }
  cola.push(() => lanzar('sl'), () => lanzar('flat'));

  const abierto = await abrir();
  aplastar('tp', abierto);
  const topeMarca = Date.now() + 8000;
  while (marcas.length < 1 && Date.now() < topeMarca) await new Promise(z => setTimeout(z, 5));
  assert.ok(marcas.length >= 1, 'no apareció el resumen\n' + fs.readFileSync(logFile, 'utf8').slice(-1800));
  const m0 = marcas[0];
  assert.equal(m0.pnl, 12.25);
  assert.notEqual(m0.state, 'running');
  assert.equal(m0.state, 'done');
  assert.ok(m0.dt < 500, 'el resumen tardó ' + m0.dt.toFixed(1) + ' ms');
  assert.equal(m0.md, m0.ya, 'el P&L exacto esperó al informe');
  const sm0 = JSON.parse(m0.resumen);
  assert.equal(sm0.inicio, m0.startedAt);
  assert.equal(sm0.pnlFinalUSD, 12.25);
  assert.equal(sm0.pnlFinalAprox, false);
  assert.equal(sm0.motivo, 'Take profit');
  assert.equal(sm0.estrategia, 'Evaluación');
  assert.equal(sm0.direccion, 'COMPRA');
  assert.ok(m0.resumen.includes('"pnlFinalUSD": 12.25'));
  assert.deepEqual(celebracion(sm0), { tipo: 'gana', grande: true });
  const etA = new Date(sm0.abiertaEn).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit' }) + ' ET';
  const etC = new Date(sm0.cerradaEn).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit' }) + ' ET';
  assert.equal(sm0.abiertaET, etA);
  assert.equal(sm0.cerradaET, etC);

  const topeResto = Date.now() + 12000;
  while ((marcas.length < 3 || tareas.length < 2) && Date.now() < topeResto) await new Promise(z => setTimeout(z, 20));
  await Promise.all(tareas);
  assert.equal(fallos.length, 0, fallos.map(e => e && (e.stack || e.message || e)).join('\n'));
  assert.equal(marcas.length, 3, 'cierres vistos ' + marcas.map(m => m.pnl).join(','));
  const sm1 = JSON.parse(marcas[1].resumen);
  const sm2 = JSON.parse(marcas[2].resumen);
  assert.equal(marcas[1].state, 'done');
  assert.equal(marcas[1].md, marcas[1].ya);
  assert.equal(sm1.pnlFinalUSD, -8.5);
  assert.equal(sm1.pnlFinalAprox, false);
  assert.equal(sm1.motivo, 'Stop loss');
  assert.equal(sm1.inicio, marcas[1].startedAt);
  assert.deepEqual(celebracion(sm1), { tipo: 'pierde', grande: false });
  assert.equal(marcas[2].state, 'done');
  assert.equal(marcas[2].md, marcas[2].ya);
  assert.equal(sm2.pnlFinalUSD, 1.25);
  assert.equal(sm2.pnlFinalAprox, false);
  assert.equal(sm2.motivo, 'Posición cerrada');
  assert.equal(sm2.estrategia, 'Evaluación');
  assert.deepEqual(celebracion(sm2), { tipo: 'gana', grande: false });
  assert.equal(k.status().state, 'done');

  const dia = diaFarm();
  const mdPath = path.join(dir, 'reportes', dia + '.md');
  let disco = '';
  const topeInf = Date.now() + 4000;
  while (Date.now() < topeInf) {
    await new Promise(z => setTimeout(z, 20));
    if (!fs.existsSync(mdPath)) continue;
    disco = fs.readFileSync(mdPath, 'utf8');
    const otro = buildReport(dir, dia);
    if (disco === otro) {
      await new Promise(z => setTimeout(z, 40));
      if (fs.readFileSync(mdPath, 'utf8') === disco && k.status().state !== 'running') break;
    }
  }
  assert.ok(disco.startsWith('# Informe colchón'), 'el informe no quedó escrito');
  for (let i = 1; i < escrituras.length; i++) assert.notEqual(escrituras[i], escrituras[i - 1], 'escritura duplicada del mismo informe');
  assert.ok(escrituras.length >= 1 && escrituras.length <= 3, 'escrituras del informe: ' + escrituras.length);
  assert.equal(disco, escrituras[escrituras.length - 1]);
  limpiarCacheEventos();
  const tInf = performance.now();
  const nuevo = buildReport(dir, dia);
  const informeMs = performance.now() - tInf;
  igual(nuevo, disco, 'informe en disco');
  igual(nuevo, informeAnterior(dir, dia), 'informe de hoy');
  assert.equal(veces(nuevo, 'P&L 12.25'), 1);
  assert.equal(veces(nuevo, 'P&L -8.5'), 1);
  assert.equal(veces(nuevo, 'P&L 1.25'), 1);
  assert.equal(veces(nuevo, 'P&L 4.5'), 1);
  assert.equal(veces(nuevo, 'P&L 3.25'), 1);
  assert.equal(veces(nuevo, 'P&L 7.75'), 1);
  assert.equal(veces(nuevo, '99999'), 0);
  assert.equal(veces(nuevo, '88888'), 0);
  const oldDay = diaViejo(Date.parse(VIEJO));
  const viejoTxt = informeAnterior(dir, oldDay);
  assert.ok(viejoTxt.includes('P&L 99999'));
  igual(buildReport(dir, oldDay), viejoTxt, 'informe del día viejo');

  const full = leerTodo(evFile);
  const viejosEv = conPnlExacto(full.filter(x => diaViejo(Date.parse(x.at)) === dia));
  limpiarCacheEventos();
  const nuevosEv = conPnlExacto(leerEventosDesde(evFile, inicioDiaFarm(dia)).filter(x => x && x.at && diaFarm(Date.parse(x.at)) === dia));
  assert.equal(JSON.stringify(nuevosEv), JSON.stringify(viejosEv));
  const hay = f => fs.existsSync(path.join(dir, 'reportes', f));
  const filasV = filasDeCierres(viejosEv, dia, hay, mask);
  const filasN = filasDeCierres(nuevosEv, dia, hay, mask);
  assert.equal(JSON.stringify(filasN), JSON.stringify(filasV));
  assert.ok(filasN.some(t => t.pnl === 12.25 && t.estrategia === 'Evaluación' && t.motivo === 'Take profit' && t.informe === dia + '.md'));
  assert.ok(filasN.some(t => t.cuenta === 'LFE0…025' && t.pnl === 4.5));

  const momentos = [iso(tClose), ...viejosEv.filter(x => x.type === 'fin_trade' && x.cerradaEn).map(x => x.cerradaEn)];
  for (const at of momentos) {
    const deFull = detalleDeLista(conPnlExacto(full), at, mask);
    limpiarCacheEventos();
    const deCola = detalleDeLista(conPnlExacto(cargarEventosDetalle(evFile, Date.parse(at))), at, mask);
    assert.equal(JSON.stringify(deCola), JSON.stringify(deFull), at);
  }
  const largo = detalleDeLista(conPnlExacto(full), iso(tClose), mask);
  assert.equal(largo.ok, true);
  assert.equal(largo.fin.pnlFinalUSD, 4.5);
  assert.equal(largo.fin.estrategia, 'Evaluación');
  assert.ok(largo.puntos && largo.puntos.n >= 2);
  assert.equal(largo.fin.cuenta, 'LFE0…025');
  const ausente = detalleDeLista(conPnlExacto(full), '2030-01-01T00:00:00.000Z', mask);
  limpiarCacheEventos();
  const ausente2 = detalleDeLista(conPnlExacto(cargarEventosDetalle(evFile, Date.parse('2030-01-01T00:00:00.000Z'))), '2030-01-01T00:00:00.000Z', mask);
  assert.equal(ausente.ok, false);
  assert.equal(JSON.stringify(ausente2), JSON.stringify(ausente));

  const log = fs.readFileSync(logFile, 'utf8');
  assert.match(log, /fin del loop \(tp\)/);
  assert.match(log, /fin del loop \(sl\)/);
  assert.match(log, /fin del loop \(flat\)/);
  assert.match(log, /P&L exacto 12\.25/);
  assert.match(log, /P&L exacto -8\.5/);
  assert.match(log, /P&L exacto 1\.25/);
  assert.ok(m0.dt < antes, `después ${m0.dt.toFixed(1)} no mejoró el antes ${antes.toFixed(1)}`);
  assert.ok(informeMs < 500, 'el informe del día tardó ' + informeMs.toFixed(1) + ' ms');
  console.log(`cierre-informe · antes ${antes.toFixed(1)} ms · después ${m0.dt.toFixed(1)} ms · informe del día ${informeMs.toFixed(1)} ms · escrituras ${escrituras.length}`);
} finally {
  fs.writeFileSync = origWrite;
  acctGuard.testActive = false;
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}

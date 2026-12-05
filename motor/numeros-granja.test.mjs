// Números de la granja, con clics reales, contra un cálculo propio y contra v0.13.14.
// Cada planta (saldo, P&L total, P&L de sesión, piso / DD restante), el historial,
// el tamaño de los contratos y el promedio / SL / TP de Agregar tienen que coincidir.
// El cálculo de abajo no importa el motor: si la pantalla se desvía, la prueba falla.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildDemo } from './agregar-demo.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const repo = path.dirname(aqui);
const htmlAhora = path.join(aqui, 'Granja-de-Cuentas-v2.html');

const TICK = 0.25;
const ceilTick = (x) => Math.ceil(x / TICK - 1e-9) * TICK;
const dinero = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const usd = (n) => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
const px = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Reglas Lucid que la granja usa desde antes de 0.13.14: 25K pierde 1.000 desde el pico,
// 50K pierde 2.000, y una fondeada con el pico por encima del disparo fija el piso en el plan + 100.
function plantaEsperada(a) {
  const start = a.start;
  const bal = a.bal;
  const peak = Math.max(a.peak, start);
  const is50 = Math.max(start, bal, peak) >= 37500;
  const dd = is50 ? 2000 : 1000;
  const target = is50 ? 3000 : 1250;
  const disparo = is50 ? 2100 : 1100;
  const locked = a.type === 'funded' && peak > start + disparo;
  const floor = locked ? start + 100 : peak - dd;
  const pnl = bal - start;
  const ddLeft = Math.max(0, bal - floor);
  const sesion = bal - a.sessionStart;
  return { bal, pnl, sesion, floor, ddLeft, target, falta: Math.max(0, target - pnl), locked };
}

// Promedio, SL y TP al agregar, modo «conservar riesgo y objetivo». MNQ: 2 $/punto, 1 $ de comisión.
// Si el stop ya está del lado de la ganancia, es colchón: el stop nuevo protege ese neto.
function promedioEsperado({ qty, avg, sl, tp, addQty, addPrice }) {
  const pt = 2;
  const comm = 1;
  const Q = qty + addQty;
  const avgExact = (qty * avg + addQty * addPrice) / Q;
  const gross = qty * Math.abs(avg - sl) * pt;
  const enGanancia = sl > avg;
  const base = enGanancia ? dinero(gross - qty * comm) : dinero(gross + qty * comm);
  const slN = enGanancia
    ? ceilTick(avgExact + (base + Q * comm) / (Q * pt))
    : ceilTick(avgExact - (base - Q * comm) / (Q * pt));
  const objetivo = dinero(qty * Math.abs(tp - avg) * pt - qty * comm);
  const tpN = ceilTick(avgExact + (objetivo + Q * comm) / (Q * pt));
  return { avgExact, sl: slN, tp: tpN, Q };
}

assert.equal(promedioEsperado({ qty: 2, avg: 21000, sl: 20980, tp: 21040, addQty: 2, addPrice: 20990 }).sl, 20985.25);
assert.equal(promedioEsperado({ qty: 2, avg: 21000, sl: 20980, tp: 21040, addQty: 2, addPrice: 20990 }).tp, 21015.25);
assert.equal(promedioEsperado({ qty: 4, avg: 20995, sl: 20980, tp: 21040, addQty: 1, addPrice: 20990 }).avgExact, 20994);
assert.equal(promedioEsperado({ qty: 4, avg: 20995, sl: 20980, tp: 21040, addQty: 1, addPrice: 20990 }).sl, 20982.25);
const colchon = promedioEsperado({ qty: 2, avg: 21000, sl: 21010, tp: 21080, addQty: 2, addPrice: 21020 });
assert.equal(colchon.avgExact, 21010);
assert.equal(colchon.sl, 21015.25);
assert.equal(colchon.tp, 21050.25);

const HOY = '2026-12-02';
const TRADES = [
  { at: HOY + 'T15:05:00.000Z', abierta: HOY + 'T15:01:00.000Z', direccion: 'COMPRA', tamano: '4 MNQ', pnl: 120, neto: true, motivo: 'Take profit', cuenta: 'FLOR…001' },
  { at: HOY + 'T16:20:00.000Z', abierta: HOY + 'T16:16:00.000Z', direccion: 'VENTA', tamano: '2 MNQ', pnl: -40, neto: true, motivo: 'Stop loss', cuenta: 'FLOR…001' },
  { at: HOY + 'T17:40:00.000Z', abierta: HOY + 'T17:36:00.000Z', direccion: 'COMPRA', tamano: '8 MNQ', pnl: 80, neto: true, motivo: 'Take profit', cuenta: 'FLOR…001' },
  { at: HOY + 'T18:55:00.000Z', abierta: HOY + 'T18:51:00.000Z', direccion: 'VENTA', tamano: '1 MNQ', pnl: 15, neto: true, motivo: 'Take profit', cuenta: 'FLOR…001' },
];
const SUMA_DIA = TRADES.reduce((s, t) => s + t.pnl, 0);
assert.equal(SUMA_DIA, 175);

const PLANTAS = [
  { id: 1, name: 'Flor Uno', plantName: 'Flor Uno', type: 'eval', start: 25000, bal: 25242, peak: 25300, sessionStart: 25000, at: [-7, -5], pnlToday: 0, pnlDate: '2000-01-01', payouts: [], date: '2026-12-01' },
  { id: 2, name: 'Flor Dos', plantName: 'Flor Dos', type: 'eval', start: 25000, bal: 24880, peak: 25100, sessionStart: 25050, at: [-2, 1], pnlToday: 0, pnlDate: '2000-01-01', payouts: [], date: '2026-11-20' },
  { id: 3, name: 'Arbol Fijo', plantName: 'Arbol Fijo', type: 'funded', start: 25000, bal: 26200, peak: 26400, sessionStart: 26000, at: [5, -5], pnlToday: 0, pnlDate: '2000-01-01', payouts: [{ amount: 250, date: '2026-11-01' }], date: '2026-10-01' },
  { id: 4, name: 'Cincuenta', plantName: 'Cincuenta', type: 'eval', start: 50000, bal: 50414, peak: 50600, sessionStart: 50000, at: [-6, 5], pnlToday: 0, pnlDate: '2000-01-01', payouts: [], date: '2026-12-01' },
];

const ESTRATEGIAS = [
  { id: 'evaluacion-simple', slUsd: 630, tpUsd: 630 },
  { id: 'dia-minimo-colchon', slUsd: 600, tpUsd: 1600 },
  { id: 'dia-minimo-mas-colchon', slUsd: 100, tpUsd: 1600 },
  { id: 'prueba-be', slUsd: 630, tpUsd: 630 },
  { id: 'dos-disparos', slUsd: 300, tpUsd: 630 },
];

function buscarChrome() {
  const c = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', '/usr/local/bin/google-chrome'].filter(Boolean);
  for (const x of c) {
    if (path.isAbsolute(x)) { if (fs.existsSync(x)) return x; continue; }
    const r = spawnSync('which', [x], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.split('\n')[0].trim();
  }
  return null;
}

function dataUrl(src) {
  return 'data:text/javascript;base64,' + Buffer.from(src, 'utf8').toString('base64');
}

function paginaPlantas(html) {
  const flores = fs.readFileSync(path.join(aqui, 'granja-flores.mjs'), 'utf8');
  const cuentas = fs.readFileSync(path.join(aqui, 'cuentas.mjs'), 'utf8').replace(/from\s+['"]\.\/granja-flores\.mjs['"]/g, "from 'granja-flores'");
  const promediar = fs.readFileSync(path.join(aqui, 'agregar-promediar.mjs'), 'utf8');
  const mapa = { imports: {
    '/granja-flores.mjs': dataUrl(flores), 'granja-flores': dataUrl(flores),
    '/cuentas.mjs': dataUrl(cuentas), '/agregar-promediar.mjs': dataUrl(promediar),
  } };
  const broker = PLANTAS.map((a) => ({
    name: a.name, type: a.type, balance: a.bal, peak: a.peak, start: a.start,
    sessionStartBalance: a.sessionStart,
    sessionPnl: a.bal - a.sessionStart, session: HOY, sessionFiable: true, sessionFuente: 'sesion',
  }));
  const semilla = {
    schema: 3, example: false, botEnabled: false, blobColor: 'white', history: [], daily: {},
    accounts: PLANTAS,
  };
  const boot = `(function(){
    var plantas = ${JSON.stringify(semilla)};
    var broker = ${JSON.stringify(broker)};
    var trades = ${JSON.stringify(TRADES)};
    try { localStorage.setItem('granja.v2', JSON.stringify(plantas)); } catch (e) {}
    function json(o){ return Promise.resolve(new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } })); }
    var real = window.fetch;
    window.fetch = function(u, o){
      var path; try { path = new URL(String(u), location.href).pathname; } catch (e) { path = String(u); }
      if (path === '/api/colchon/accounts') return json({ ok: true, accounts: broker });
      if (path === '/accounts.json') return json({ accounts: {}, daily: {} });
      if (path === '/api/colchon/trades') {
        var sum = trades.reduce(function(s, t){ return s + t.pnl; }, 0);
        return json({ ok: true, dia: '${HOY}', trades: trades, n: trades.length, ganados: 3, total: sum, saldoDia: sum, totalNeto: true, dias: ['${HOY}'], fuente: 'prueba' });
      }
      if (path === '/logros.json' || path === '/metas.json' || path === '/api/colchon/status') return json({ ok: true, state: 'idle' });
      if (String(path).indexOf('/api/') === 0) return json({ ok: true });
      return real ? real.apply(this, arguments) : json({});
    };
  })();`;
  const cabeza = '<script>' + boot + '</script>\n<script type="importmap">' + JSON.stringify(mapa) + '</script>\n';
  const i = html.search(/<head[^>]*>/i);
  const fin = i + html.slice(i).match(/<head[^>]*>/i)[0].length;
  return html.slice(0, fin) + cabeza + html.slice(fin);
}

const chrome = buscarChrome();
if (!chrome) {
  if (process.env.GRANJA_E2E === '1' || process.env.CI === 'true') {
    console.error('numeros-granja: no hay Chrome');
    process.exit(1);
  }
  console.log('numeros-granja: SALTADA, no hay Chrome. El cálculo propio sí corrió.');
  process.exit(0);
}

function volcarGit(dest) {
  const fd = fs.openSync(dest, 'w');
  const r = spawnSync('git', ['-C', repo, 'show', 'v0.13.14:motor/Granja-de-Cuentas-v2.html'], { stdio: ['ignore', fd, 'pipe'] });
  fs.closeSync(fd);
  return r.status === 0 && fs.statSync(dest).size > 100000;
}
function traerEtiqueta(dest) {
  // Checkout corto de CI: la etiqueta no viene con el clone. git fetch usa
  // las credenciales del checkout, así que sigue funcionando si el repo es privado.
  const refspecs = [
    ['fetch', '--depth=1', 'origin', 'refs/tags/v0.13.14:refs/tags/v0.13.14'],
    ['fetch', '--depth=1', 'origin', 'tag', 'v0.13.14'],
  ];
  for (const args of refspecs) {
    spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    if (volcarGit(dest)) return true;
  }
  return false;
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'numeros-granja-'));
const viejaPath = path.join(tmp, 'fuente-0.13.14.html');
if (!volcarGit(viejaPath) && !traerEtiqueta(viejaPath)) {
  throw new Error('No pude leer v0.13.14 con git show. En un checkout corto hace falta git fetch de la etiqueta.');
}
const vieja = fs.readFileSync(viejaPath, 'utf8');
const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0', '--user-data-dir=' + path.join(tmp, 'perfil'), '--window-size=1400,1000', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, mal) => {
  let buf = '';
  const t = setTimeout(() => mal(new Error('Chrome no abrió')), 30000);
  proc.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); ok(m[1]); } });
});
const ws = new WebSocket(wsUrl);
await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = () => mal(new Error('ws')); });
let idSig = 0; let sesion = null; const esperando = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && esperando.has(d.id)) { const { ok, mal } = esperando.get(d.id); esperando.delete(d.id); d.error ? mal(new Error(JSON.stringify(d.error))) : ok(d.result); }
};
const cdp = (method, params = {}, s = sesion) => new Promise((ok, mal) => { const id = ++idSig; esperando.set(id, { ok, mal }); ws.send(JSON.stringify({ id, method, params, ...(s ? { sessionId: s } : {}) })); });
const ev = async (expr) => { const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(fn, ms, que) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('Tiempo agotado: ' + que); await dormir(80); } }
async function clic(sel, texto) {
  const p = await ev(`(()=>{
    const nodes=[...document.querySelectorAll(${JSON.stringify(sel)})];
    const b=${texto ? `nodes.find(n=>(n.textContent||"").includes(${JSON.stringify(texto)}))` : 'nodes[0]'};
    if(!b)return null;
    try{b.scrollIntoView({block:"center"});}catch(e){}
    const r=b.getBoundingClientRect();
    if(r.width<2||r.height<2)return {off:true};
    const x=Math.round(r.left+r.width/2), y=Math.round(r.top+r.height/2);
    const t=document.elementFromPoint(x,y);
    return {x,y,off:!!(b.disabled||getComputedStyle(b).pointerEvents==="none"), tapa:t&&!(t===b||b.contains(t))?(t.id||t.tagName):null};
  })()`);
  assert.ok(p, 'existe ' + sel + (texto ? ' «' + texto + '»' : ''));
  assert.equal(p.off, false, sel + ' sin tamaño');
  assert.equal(p.tapa, null, sel + ' tapado por ' + p.tapa);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1, buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1, buttons: 0 });
}

async function plantasYHistorial(html, nombre) {
  const archivo = path.join(tmp, nombre + '.html');
  fs.writeFileSync(archivo, paginaPlantas(html));
  await cdp('Page.navigate', { url: pathToFileURL(archivo).href });
  await hasta(() => ev('document.querySelectorAll(".label").length>=4'), 60000, nombre + ' no plantó las 4 cuentas');
  await hasta(() => ev('!!document.getElementById("tradesBtn")'), 20000, nombre + ' sin historial');
  const out = { plantas: {}, historial: null };
  for (const a of PLANTAS) {
    const esp = plantaEsperada(a);
    let abierta = false;
    for (let i = 0; i < 5 && !abierta; i++) {
      if (await ev('document.getElementById("panel") && document.getElementById("panel").classList.contains("open") && !(document.getElementById("panel").innerText||"").includes(' + JSON.stringify(a.plantName) + ')')) {
        const p = await ev('(()=>{const b=document.querySelector("#panel .close");if(!b)return null;const r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),w:r.width};})()');
        if (p && p.w > 2) {
          await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1, buttons: 1 });
          await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1, buttons: 0 });
          await dormir(200);
        }
      }
      const punto = await ev(`(()=>{
        const b=[...document.querySelectorAll(".label")].find(n=>(n.textContent||"").includes(${JSON.stringify(a.plantName)}));
        if(!b)return null;
        try{b.scrollIntoView({block:"center"});}catch(e){}
        const r=b.getBoundingClientRect();
        const xs=[r.left+10, r.left+r.width/2, r.right-10];
        const ys=[r.top+8, r.top+r.height/2];
        for (const y of ys) for (const x of xs) {
          const t=document.elementFromPoint(Math.round(x), Math.round(y));
          if (t && (t===b || b.contains(t))) return {x:Math.round(x), y:Math.round(y)};
        }
        return null;
      })()`);
      if (punto && punto.x != null) {
        await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: punto.x, y: punto.y, button: 'left', clickCount: 1, buttons: 1 });
        await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: punto.x, y: punto.y, button: 'left', clickCount: 1, buttons: 0 });
        await dormir(250);
      }
      abierta = await ev('document.getElementById("panel").classList.contains("open") && (document.getElementById("panel").innerText||"").includes(' + JSON.stringify(a.plantName) + ')');
    }
    assert.equal(abierta, true, nombre + ' no abrió ' + a.plantName);
    const txt = await ev('document.getElementById("panel").innerText');
    const debe = [['saldo', esp.bal], ['sesion', esp.sesion]];
    if (a.type === 'funded') debe.push(['piso', esp.floor], ['margen', esp.ddLeft]);
    else debe.push(['pnl', esp.pnl], ['dd', esp.ddLeft], ['meta', esp.target]);
    for (const [clave, valor] of debe) {
      const muestra = usd(valor);
      assert.ok(txt.includes(muestra), nombre + ' ' + a.plantName + ' no muestra ' + clave + ' ' + muestra + ' en: ' + txt.slice(0, 500));
    }
    out.plantas[a.plantName] = Object.fromEntries(debe);
    for (let i = 0; i < 3 && await ev('document.getElementById("panel").classList.contains("open")'); i++) {
      const p = await ev('(()=>{const b=document.querySelector("#panel .close")||document.getElementById("panel");const r=b.getBoundingClientRect();return {x:Math.round(r.right-14),y:Math.round(r.top+16)};})()');
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1, buttons: 1 });
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1, buttons: 0 });
      await dormir(200);
    }
  }
  await clic('#tradesBtn');
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===4'), 8000, nombre + ' historial');
  const tot = await ev('(document.querySelector("#tradesView .tot b")||{}).textContent||""');
  assert.ok(tot.includes('175'), nombre + ' P&L del día ' + tot + ' no es la suma 175');
  assert.equal(await ev('document.querySelectorAll("#tradesView .tr[data-i]").length'), 4);
  out.historial = tot;
  console.log('  ok  ' + nombre + ': 4 plantas y el historial suman lo calculado');
  return out;
}

async function promediar(html, nombre) {
  const archivo = path.join(tmp, 'demo-' + nombre + '.html');
  fs.writeFileSync(archivo, buildDemo(html));
  await cdp('Page.navigate', { url: pathToFileURL(archivo).href });
  await hasta(() => ev('!!document.querySelector("#prLive [data-add]") && getComputedStyle(document.getElementById("prLive")).display!=="none"'), 60000, nombre + ' panel');
  await ev('window.__demo.setPrice(20990)');
  await dormir(1200);
  const out = {};
  for (const s of ESTRATEGIAS) {
    const sl = 21000 - s.slUsd / 2;
    const tp = 21000 + s.tpUsd / 2;
    await ev(`(()=>{const t=window.__demo.trade;t.qty=2;t.entry=21000;t.sl=${sl};t.tpPrice=${tp};return true})()`);
    await dormir(1100);
    if (await ev('window.__tlAddOpen===true')) await clic('#prLive [data-addx]');
    await clic('#prLive [data-add]');
    await hasta(() => ev('document.querySelectorAll("#prLive [data-q]").length===4'), 4000, nombre + ' cantidades');
    await clic('#prLive [data-q="2"]');
    await hasta(() => ev('document.querySelector("#prLive [data-q=\\"2\\"]").classList.contains("on")'), 2000, '+2');
    const det = await ev('!!document.querySelector("#prLive details[data-tradedetail] summary")');
    if (det && !(await ev('document.querySelector("#prLive details[data-tradedetail]").open'))) {
      await clic('#prLive details[data-tradedetail] summary');
    }
    const txt = await ev('document.getElementById("prLive").innerText');
    const esp = promedioEsperado({ qty: 2, avg: 21000, sl, tp, addQty: 2, addPrice: 20990 });
    for (const n of [px(esp.avgExact), px(esp.sl), px(esp.tp)]) {
      assert.ok(txt.includes(n), nombre + ' ' + s.id + ' no muestra ' + n + ' en: ' + txt.slice(0, 500));
    }
    out[s.id] = { avg: px(esp.avgExact), sl: px(esp.sl), tp: px(esp.tp) };
    await clic('#prLive [data-addx]');
  }
  // Colchón: el stop ya protege ganancia. Agregar tiene que conservar ese neto.
  await ev('window.__demo.setPrice(21020)');
  await ev('(()=>{const t=window.__demo.trade;t.qty=2;t.entry=21000;t.sl=21010;t.tpPrice=21080;return true})()');
  await dormir(1200);
  if (await ev('window.__tlAddOpen===true')) await clic('#prLive [data-addx]');
  await clic('#prLive [data-add]');
  await hasta(() => ev('document.querySelectorAll("#prLive [data-q]").length===4'), 4000, nombre + ' colchón');
  await clic('#prLive [data-q="2"]');
  const detCol = await ev('!!document.querySelector("#prLive details[data-tradedetail] summary")');
  if (detCol && !(await ev('document.querySelector("#prLive details[data-tradedetail]").open'))) await clic('#prLive details[data-tradedetail] summary');
  const txtCol = await ev('document.getElementById("prLive").innerText');
  const espCol = promedioEsperado({ qty: 2, avg: 21000, sl: 21010, tp: 21080, addQty: 2, addPrice: 21020 });
  for (const n of [px(espCol.avgExact), px(espCol.sl), px(espCol.tp)]) {
    assert.ok(txtCol.includes(n), nombre + ' colchón no muestra ' + n + ' en: ' + txtCol.slice(0, 500));
  }
  out.colchon = { avg: px(espCol.avgExact), sl: px(espCol.sl), tp: px(espCol.tp) };
  await clic('#prLive [data-addx]');
  await ev('window.__demo.setPrice(20990)');
  // Dos promedios seguidos en la misma operación, con el SL y el TP de Evaluación.
  await ev('(()=>{const t=window.__demo.trade;t.qty=2;t.entry=21000;t.sl=20980;t.tpPrice=21040;window.__demo.posts.length=0;return true})()');
  await dormir(1100);
  await clic('#prLive [data-add]');
  await clic('#prLive [data-q="2"]');
  await hasta(() => ev('document.querySelector("#prLive [data-addgo]") && !document.querySelector("#prLive [data-addgo]").disabled'), 4000, nombre + ' Aceptar');
  await clic('#prLive [data-addgo]');
  await hasta(() => ev('window.__demo.trade.qty===4'), 4000, nombre + ' primer promedio');
  assert.equal(await ev('window.__demo.posts.filter(p=>p.url==="/api/colchon/add").length'), 1);
  let txt = '';
  let esp = null;
  for (let intento = 0; intento < 3 && !txt; intento++) {
    if (await ev('window.__tlAddOpen===true')) await clic('#prLive [data-addx]');
    await clic('#prLive [data-add]');
    await hasta(() => ev('document.querySelectorAll("#prLive [data-q]").length===4'), 4000, nombre + ' cantidades del segundo promedio');
    await clic('#prLive [data-q="1"]');
    await dormir(200);
    const det = await ev('!!document.querySelector("#prLive details[data-tradedetail] summary")');
    if (det && !(await ev('document.querySelector("#prLive details[data-tradedetail]").open'))) await clic('#prLive details[data-tradedetail] summary');
    const foto = await ev('(()=>{const t=window.__demo.trade;return {qty:t.qty,entry:t.entry,sl:t.sl,tp:t.tpPrice}})()');
    esp = promedioEsperado({ qty: foto.qty, avg: foto.entry, sl: foto.sl, tp: foto.tp, addQty: 1, addPrice: 20990 });
    const visto = await ev('document.getElementById("prLive").innerText');
    if ([px(esp.avgExact), px(esp.sl), px(esp.tp)].every((n) => visto.includes(n))) txt = visto;
  }
  assert.ok(txt, nombre + ' el segundo promedio no mostró ' + (esp ? px(esp.avgExact) : ''));
  const antes = await ev('window.__demo.posts.length');
  await clic('#prLive [data-addx]');
  await dormir(200);
  assert.equal(await ev('window.__demo.posts.length'), antes, nombre + ' Cancelar mandó una orden');
  out.segundo = { avg: px(esp.avgExact), sl: px(esp.sl), tp: px(esp.tp), qty: 4 };
  console.log('  ok  ' + nombre + ': promedio, SL y TP de las 5 estrategias y un segundo agregado');
  return out;
}

let salida = 0;
try {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' }, null);
  ({ sessionId: sesion } = await cdp('Target.attachToTarget', { targetId, flatten: true }, null));
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });

  const ahora = await plantasYHistorial(fs.readFileSync(htmlAhora, 'utf8'), 'ahora');
  const antes = await plantasYHistorial(vieja, 'v0.13.14');
  assert.deepEqual(ahora, antes, 'las plantas o el historial no coinciden con v0.13.14');

  const proAhora = await promediar(fs.readFileSync(htmlAhora, 'utf8'), 'ahora');
  const proAntes = await promediar(vieja, 'v0.13.14');
  assert.deepEqual(proAhora, proAntes, 'el promedio no coincide con v0.13.14');
  console.log('numeros-granja ok');
} catch (e) {
  console.error('numeros-granja FALLÓ: ' + (e && e.stack || e));
  salida = 1;
} finally {
  try { ws.close(); } catch (e) {}
  proc.kill();
  await dormir(200);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
}
process.exit(salida);

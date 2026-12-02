// El historial de trades tiene que mostrar TODOS los trades del filtro elegido
// (el día del desplegable, y HOY / SEMANA / MES / TODO en Métrica), no solo el último.
// También tiene que seguir ahí después de cerrar y volver a abrir, y mientras el panel
// de una operación se redibuja.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = process.env.GRANJA_HTML || path.join(aqui, 'Granja-de-Cuentas-v2.html');

function buscarChrome() {
  const c = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', '/usr/local/bin/google-chrome', '/usr/bin/google-chrome'].filter(Boolean);
  for (const x of c) {
    if (path.isAbsolute(x)) { if (fs.existsSync(x)) return x; continue; }
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [x], { encoding: 'utf8' });
    if (r.status === 0) return r.stdout.split(/\r?\n/)[0].trim();
  }
  return null;
}

const HOY = '2026-12-02', AYER = '2026-12-01', ANTE = '2026-11-28';
function trade(dia, h, m, dir, pnl, n) {
  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const mm0 = String(Math.max(0, m - 4)).padStart(2, '0');
  return {
    at: `${dia}T${hh}:${mm}:00.000Z`,
    abierta: `${dia}T${hh}:${mm0}:00.000Z`,
    direccion: dir, tamano: `${n} MNQ`, pnl, pnlBruto: pnl + (pnl > 0 ? 1 : -1), neto: true,
    motivo: pnl > 0 ? 'Take profit' : 'Stop loss', cuenta: 'LFE0…011', estrategia: 'Evaluación',
    puntos: pnl > 0 ? 8 : -6,
  };
}
const POR_DIA = {
  [HOY]: [trade(HOY, 15, 5, 'COMPRA', 120, 4), trade(HOY, 16, 20, 'VENTA', -40, 2), trade(HOY, 17, 40, 'COMPRA', 80, 8), trade(HOY, 18, 55, 'VENTA', 15, 1)],
  [AYER]: [trade(AYER, 14, 10, 'COMPRA', 50, 3), trade(AYER, 15, 45, 'VENTA', -20, 3), trade(AYER, 18, 5, 'COMPRA', 90, 5)],
  [ANTE]: [trade(ANTE, 16, 15, 'VENTA', -10, 2), trade(ANTE, 19, 25, 'COMPRA', 30, 2)],
};
const DIAS = [HOY, AYER, ANTE];

const mock = `(function(){
  var porDia = ${JSON.stringify(POR_DIA)};
  var dias = ${JSON.stringify(DIAS)};
  var posts = [];
  window.__histPosts = posts;
  window.fetch = function(u, o){
    var url = new URL(String(u), location.href);
    var p = url.pathname;
    var method = ((o && o.method) || "GET").toUpperCase();
    posts.push(method + " " + p + url.search);
    function json(obj){ return Promise.resolve(new Response(JSON.stringify(obj), { headers: { "content-type": "application/json" } })); }
    if (p === "/api/colchon/trades") {
      var pedido = url.searchParams.get("dia");
      var dia = pedido || "${HOY}";
      var trades = (porDia[dia] || []).slice();
      var sum = trades.reduce(function(a, x){ return a + x.pnl; }, 0);
      return json({ ok: true, dia: dia, trades: trades, n: trades.length, ganados: trades.filter(function(x){ return x.pnl > 0; }).length, total: sum, saldoDia: sum, totalNeto: true, dias: dias, fuente: "prueba" });
    }
    if (p === "/api/colchon/metricas") {
      var rango = url.searchParams.get("rango") || "hoy";
      var usar = rango === "hoy" ? ["${HOY}"] : rango === "semana" ? ["${AYER}", "${HOY}"] : ["${ANTE}", "${AYER}", "${HOY}"];
      var days = usar.map(function(d){
        var ts = porDia[d] || [];
        return { dia: d, pnl: ts.reduce(function(a, x){ return a + x.pnl; }, 0), n: ts.length, ganados: ts.filter(function(x){ return x.pnl > 0; }).length };
      });
      var all = usar.flatMap(function(d){ return porDia[d] || []; });
      var wins = all.filter(function(x){ return x.pnl > 0; }).length;
      return json({ ok: true, desde: usar[0], hasta: usar[usar.length - 1], totalPnl: all.reduce(function(a, x){ return a + x.pnl; }, 0), n: all.length, ganados: wins, perdidos: all.length - wins, winRate: 50, avgWin: 70, avgLoss: -20, winLossRatio: 3.5, dayWinRate: 60, profitFactor: 2, bestDayPct: 40, days: days, series: days.map(function(d, i){ return { dia: d.dia, pnl: d.pnl, cum: d.pnl * (i + 1) }; }), fuente: "prueba" });
    }
    if (p === "/api/colchon/status") return json({ state: "idle" });
    if (p === "/accounts.json" || p === "/logros.json" || p === "/metas.json") return json({});
    if (p.indexOf("/api/") === 0) return json({ ok: true });
    return json({});
  };
  window.__histMas = function (t) { porDia["${HOY}"].push(t); };
})();`;

const chrome = buscarChrome();
if (!chrome) { console.log('historial-lista: SALTADA, no hay Chrome'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'historial-lista-'));
const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0', '--user-data-dir=' + path.join(tmp, 'perfil'), '--window-size=1400,1000', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, mal) => {
  let buf = '';
  const t = setTimeout(() => mal(new Error('Chrome no abrió')), 30000);
  proc.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); ok(m[1]); } });
});
const ws = new WebSocket(wsUrl);
await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = () => mal(new Error('ws')); });
let idSig = 0; let sesion = null; const esperando = new Map(); const errores = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && esperando.has(d.id)) { const { ok, mal } = esperando.get(d.id); esperando.delete(d.id); d.error ? mal(new Error(JSON.stringify(d.error))) : ok(d.result); return; }
  if (d.method === 'Runtime.exceptionThrown') errores.push((d.params.exceptionDetails.exception && d.params.exceptionDetails.exception.description) || d.params.exceptionDetails.text);
};
const cdp = (method, params = {}, s = sesion) => new Promise((ok, mal) => { const id = ++idSig; esperando.set(id, { ok, mal }); ws.send(JSON.stringify({ id, method, params, ...(s ? { sessionId: s } : {}) })); });
const ev = async (expr) => { const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(fn, ms, que) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('Tiempo agotado: ' + que); await dormir(80); } }
async function clic(sel) {
  const p = await ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});if(!b)return null;const r=b.getBoundingClientRect();const x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);const t=document.elementFromPoint(x,y);return {x,y,tapa:t&&!(t===b||b.contains(t))?(t.id||"")+ "." +(typeof t.className==="string"?t.className:""):null};})()`);
  assert.ok(p, 'existe ' + sel);
  assert.equal(p.tapa, null, sel + ' tapado por ' + p.tapa);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
function firma(dia) {
  return POR_DIA[dia].map((t) => (t.pnl > 0 ? '+' : '−') + '$' + Math.abs(t.pnl)).join('|');
}

let salida = 0;
try {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' }, null);
  ({ sessionId: sesion } = await cdp('Target.attachToTarget', { targetId, flatten: true }, null));
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: mock });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: pathToFileURL(htmlPath).href });
  await hasta(() => ev('!!document.getElementById("tradesBtn") && !!document.getElementById("metricaBtn")'), 60000, 'botones de historial');

  await clic('#tradesBtn');
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===' + POR_DIA[HOY].length), 8000, 'lista de hoy');
  const hoy = await ev(`(()=>{const rows=[...document.querySelectorAll("#tradesView .tr[data-i]")];return {n:rows.length, txt:rows.map(r=>r.innerText.replace(/\\s+/g," ").trim()), vis:rows.every(r=>{const b=r.getBoundingClientRect();return getComputedStyle(r).display!=="none"&&b.height>8}), opts:[...document.querySelector("#tradesView select").options].map(o=>o.value), nro:(document.querySelector("#tradesView .tot")||{}).innerText}})()`);
  assert.equal(hoy.n, 4, 'hoy muestra ' + hoy.n + ' filas, no 4');
  assert.equal(hoy.vis, true, 'alguna fila de hoy no se ve');
  assert.deepEqual(hoy.opts, DIAS);
  assert.match(hoy.nro, /4/);
  assert.match(hoy.nro, /\+\$175/, 'el P&L del día no suma los 4 trades: ' + hoy.nro);
  const tops = await ev('[...document.querySelectorAll("#tradesView .tr[data-i]")].map(r=>Math.round(r.getBoundingClientRect().top))');
  assert.equal(new Set(tops).size, tops.length, 'las filas se pisan: ' + tops.join(','));
  for (const t of POR_DIA[HOY]) assert.ok(hoy.txt.some((row) => row.includes('$' + Math.abs(t.pnl)) || row.includes(String(Math.abs(t.pnl)))), 'falta el trade ' + t.pnl + ' en ' + hoy.txt.join(' || '));
  console.log('  ok  hoy muestra los 4 trades y el P&L del día es +$175');

  for (const dia of [AYER, ANTE, HOY]) {
    await ev(`(()=>{const s=document.querySelector("#tradesView select"); s.value=${JSON.stringify(dia)}; s.dispatchEvent(new Event("change",{bubbles:true}));})()`);
    await hasta(() => ev(`document.querySelector("#tradesView select").value===${JSON.stringify(dia)} && document.querySelectorAll("#tradesView .tr[data-i]").length===${POR_DIA[dia].length}`), 5000, 'filtro ' + dia);
    const got = await ev(`(()=>{const rows=[...document.querySelectorAll("#tradesView .tr[data-i]")];return {n:rows.length, vis:rows.every(r=>r.getBoundingClientRect().height>8), txt:rows.map(r=>r.innerText)}})()`);
    assert.equal(got.n, POR_DIA[dia].length, dia + ' muestra ' + got.n);
    assert.equal(got.vis, true, dia + ' tiene filas invisibles');
    for (const t of POR_DIA[dia]) assert.ok(got.txt.some((row) => row.includes(String(Math.abs(t.pnl)))), 'en ' + dia + ' falta ' + t.pnl);
    console.log('  ok  día ' + dia + ' muestra sus ' + POR_DIA[dia].length + ' trades');
  }

  await clic('#tradesBtn');
  await hasta(() => ev('!document.getElementById("tradesView").classList.contains("open")'), 3000, 'cerrar historial');
  await clic('#tradesBtn');
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===' + POR_DIA[HOY].length), 8000, 'reabrir historial');
  assert.equal(await ev('document.querySelectorAll("#tradesView .tr[data-i]").length'), POR_DIA[HOY].length);
  console.log('  ok  al cerrar y abrir otra vez siguen los 4');

  const antes = await ev('document.querySelectorAll("#tradesView .tr[data-i]").length');
  await dormir(2200);
  assert.equal(await ev('document.querySelectorAll("#tradesView .tr[data-i]").length'), antes, 'un redibujo se comió filas');
  console.log('  ok  la lista no se encoge mientras la página sigue viva');

  await ev(`window.__histMas(${JSON.stringify(trade(HOY, 20, 10, 'COMPRA', 60, 2))})`);
  await clic('#tradesBtn');
  await hasta(() => ev('!document.getElementById("tradesView").classList.contains("open")'), 3000, 'cerrar para ver el trade nuevo');
  await clic('#tradesBtn');
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===5'), 8000, 'el cierre nuevo no entró en la lista');
  const suma = await ev('(document.querySelector("#tradesView .tot b")||{}).textContent');
  assert.match(suma, /\+\$235/, 'el P&L del día no se movió al cerrar otro trade: ' + suma);
  console.log('  ok  al cerrar otro trade la lista queda en 5 y el P&L del día en +$235');

  await clic('#metricaBtn');
  await hasta(() => ev('!!document.querySelector("#metricaView .rg button")'), 8000, 'métrica');
  for (const [nombre, nTrades, nDias] of [['hoy', 5, 1], ['semana', 8, 2], ['mes', 10, 3], ['todo', 10, 3]]) {
    await clic('#metricaView .rg button[data-r="' + nombre + '"]');
    await hasta(() => ev(`(document.querySelector("#metricaView .kpis")||{}).innerText&&(document.querySelector("#metricaView .kpis").innerText.includes("${nTrades} trades"))`), 5000, 'métrica ' + nombre);
    const diasVis = await ev('document.querySelectorAll("#metricaView .dy").length');
    assert.equal(diasVis, nDias, nombre + ' muestra ' + diasVis + ' días');
    const on = await ev('document.querySelector("#metricaView .rg button.on").getAttribute("data-r")');
    assert.equal(on, nombre);
    console.log('  ok  métrica ' + nombre.toUpperCase() + ': ' + nTrades + ' trades en ' + nDias + ' día(s)');
  }

  if (errores.length) throw new Error('JS: ' + errores.join('\n'));
  console.log('historial-lista ok');
} catch (e) {
  console.error('historial-lista FALLÓ: ' + (e && e.stack || e));
  if (errores.length) console.error(errores.join('\n'));
  salida = 1;
} finally {
  try { ws.close(); } catch (e) {}
  proc.kill();
  await dormir(200);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
}
process.exit(salida);

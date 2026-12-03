// Clics reales sobre la página, sin simular fetch. El servidor contesta como
// la 0.13.18 (un fill y el registro cortado: 1 fila) y luego como el arreglo
// (el día entero). Los trades son de prueba, de varias cuentas, guardados con
// el formato viejo y con horas a los dos lados de la medianoche UTC.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensamblar, cuerpoAyer, metricasDe, prepararDiaReal } from './ensamble-dia.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const htmlNombre = 'Granja-de-Cuentas-v2.html';

function buscarChrome() {
  const c = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', '/usr/local/bin/google-chrome', '/usr/bin/google-chrome'].filter(Boolean);
  for (const x of c) {
    if (path.isAbsolute(x)) { if (fs.existsSync(x)) return x; continue; }
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [x], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.split(/\r?\n/)[0].trim();
  }
  return null;
}

const tipos = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function servir(fix) {
  let modo = 'vieja';
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const enviar = (code, tipo, cuerpo) => { res.writeHead(code, { 'content-type': tipo, 'cache-control': 'no-store' }); res.end(cuerpo); };
    if (u.pathname === '/api/version') return enviar(200, 'text/plain; charset=utf-8', '0.13.19');
    if (u.pathname === '/api/colchon/trades') {
      const pedido = u.searchParams.get('dia');
      const cuerpo = pedido === fix.ayer ? cuerpoAyer(fix) : ensamblar(fix, modo).cuerpo;
      return enviar(200, 'application/json; charset=utf-8', JSON.stringify(cuerpo));
    }
    if (u.pathname === '/api/colchon/metricas') {
      const cuerpo = ensamblar(fix, modo).cuerpo;
      return enviar(200, 'application/json; charset=utf-8', JSON.stringify(metricasDe(cuerpo)));
    }
    if (u.pathname === '/accounts.json' || u.pathname === '/logros.json' || u.pathname === '/metas.json') return enviar(200, 'application/json; charset=utf-8', JSON.stringify({ accounts: {}, daily: {}, live: [] }));
    if (u.pathname === '/api/colchon/accounts') return enviar(200, 'application/json; charset=utf-8', JSON.stringify({ ok: true, accounts: [], current: null }));
    if (u.pathname === '/api/colchon/strategies') return enviar(200, 'application/json; charset=utf-8', JSON.stringify({ ok: true, default: 'evaluacion-simple', strategies: [] }));
    if (u.pathname === '/api/colchon/status') return enviar(200, 'application/json; charset=utf-8', JSON.stringify({ state: 'idle' }));
    if (u.pathname === '/api/colchon/conexion') return enviar(200, 'application/json; charset=utf-8', JSON.stringify({ servidor: true, tradingview: false, real: false }));
    if (u.pathname.startsWith('/api/')) return enviar(200, 'application/json; charset=utf-8', JSON.stringify({ ok: true }));
    const rel = decodeURIComponent(u.pathname === '/' ? '/' + htmlNombre : u.pathname);
    const file = path.resolve(aqui, '.' + rel);
    if (!file.startsWith(aqui + path.sep) && file !== path.join(aqui, htmlNombre)) return enviar(403, 'text/plain', 'no');
    const ext = path.extname(file);
    if (!tipos[ext] || !fs.existsSync(file) || !fs.statSync(file).isFile()) return enviar(404, 'text/plain', 'no');
    return enviar(200, tipos[ext], fs.readFileSync(file));
  });
  return new Promise((ok) => {
    srv.listen(0, '127.0.0.1', () => ok({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/' + htmlNombre, setModo(m) { modo = m; } }));
  });
}

const chromeBin = buscarChrome();
if (!chromeBin) {
  if (process.env.GRANJA_E2E === '1' || process.env.CI === 'true') { console.error('historial-real: no hay Chrome'); process.exit(1); }
  console.log('historial-real: SALTADA, no hay Chrome');
  process.exit(0);
}

const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'historial-real-'));
const fix = await prepararDiaReal(datos);
const vieja = ensamblar(fix, 'vieja');
const arreglo = ensamblar(fix, 'arreglo');
assert.equal(vieja.cuerpo.trades.length, 1, 'el modo viejo tiene que fallar en 1 fila');
assert.equal(arreglo.cuerpo.trades.length, 5, 'el arreglo tiene que juntar los 5');
assert.ok(arreglo.cuerpo.saldoDia !== vieja.cuerpo.saldoDia);

const srv = await servir(fix);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'historial-real-chrome-'));
const proc = spawn(chromeBin, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0', '--user-data-dir=' + path.join(tmp, 'perfil'), '--window-size=1400,1000', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
async function leerLista() {
  return ev(`(()=>{const rows=[...document.querySelectorAll("#tradesView .tr[data-i]")];const tot=(document.querySelector("#tradesView .tot")||{}).innerText||"";return {n:rows.length,txt:rows.map(r=>r.innerText.replace(/\\s+/g," ").trim()),vis:rows.every(r=>{const b=r.getBoundingClientRect();return getComputedStyle(r).display!=="none"&&b.height>8}),tops:rows.map(r=>Math.round(r.getBoundingClientRect().top)),opts:[...document.querySelectorAll("#tradesView select option")].map(o=>o.value),tot,nro:(document.querySelector("#tradesView .tot b")||{}).textContent||""};})()`);
}
function dinero(n) {
  return String(Math.abs(Math.round(n * 100) / 100));
}

let salida = 0;
try {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' }, null);
  ({ sessionId: sesion } = await cdp('Target.attachToTarget', { targetId, flatten: true }, null));
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: srv.url });
  await hasta(() => ev('!!document.getElementById("tradesBtn") && !!document.getElementById("metricaBtn")'), 60000, 'botones de historial');

  await clic('#tradesBtn');
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===1'), 8000, 'la 0.13.18 debía mostrar 1 fila');
  const uno = await leerLista();
  assert.equal(uno.n, 1, 'vieja muestra ' + uno.n + ' filas');
  assert.ok(uno.txt.some(row => row.includes(dinero(vieja.cuerpo.saldoDia))), 'falta el último trade: ' + uno.txt.join(' || '));
  assert.equal(uno.txt.some(row => row.includes('120')), false, 'la lista vieja no puede colar el trade de las 23:50');
  assert.match(uno.nro, new RegExp('\\$?' + dinero(vieja.cuerpo.saldoDia)));
  console.log('  vieja=' + uno.n + '  P&L ' + uno.nro);

  await clic('#tradesView select');
  await ev(`(()=>{const s=document.querySelector("#tradesView select"); s.value=${JSON.stringify(fix.ayer)}; s.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===' + fix.ayerTrades.length), 5000, 'el día anterior');
  const ayer = await leerLista();
  assert.equal(ayer.n, 2, 'ayer muestra ' + ayer.n);
  assert.ok(ayer.opts.includes(fix.dia) && ayer.opts.includes(fix.ayer));
  console.log('  ayer=' + ayer.n + ' en los dos modos');

  srv.setModo('arreglo');
  await cdp('Page.navigate', { url: srv.url });
  await hasta(() => ev('!!document.getElementById("tradesBtn")'), 60000, 'recarga');
  await clic('#tradesBtn');
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===5'), 8000, 'el arreglo debía mostrar 5 filas');
  const cinco = await leerLista();
  assert.equal(cinco.n, 5, 'arreglo muestra ' + cinco.n);
  assert.equal(cinco.vis, true, 'alguna fila no se ve');
  assert.equal(new Set(cinco.tops).size, cinco.tops.length, 'las filas se pisan: ' + cinco.tops.join(','));
  for (const t of arreglo.cuerpo.trades) assert.ok(cinco.txt.some(row => row.includes(dinero(t.pnl))), 'falta el trade ' + t.pnl + ' en ' + cinco.txt.join(' || '));
  assert.ok(cinco.txt.some(row => row.includes('LFE0') && row.includes('011')));
  assert.ok(cinco.txt.some(row => row.includes('022')), 'falta la otra cuenta');
  assert.match(cinco.nro, new RegExp(dinero(arreglo.cuerpo.saldoDia).replace('.', '\\.')));
  assert.match(cinco.tot, /5/);
  console.log('  arreglo=' + cinco.n + '  P&L ' + cinco.nro);

  await clic('#tradesView select');
  await ev(`(()=>{const s=document.querySelector("#tradesView select"); s.value=${JSON.stringify(fix.ayer)}; s.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===' + fix.ayerTrades.length), 5000, 'ayer con el arreglo');
  assert.equal((await leerLista()).n, 2);
  await ev(`(()=>{const s=document.querySelector("#tradesView select"); s.value=${JSON.stringify(fix.dia)}; s.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===5'), 5000, 'volver a hoy');

  await clic('#tradesView .close');
  await hasta(() => ev('!document.getElementById("tradesView").classList.contains("open")'), 3000, 'cerrar historial');
  await clic('#tradesBtn');
  await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===5'), 8000, 'reabrir');
  assert.equal((await leerLista()).n, 5);
  console.log('  al cerrar y abrir siguen las 5');

  await clic('#metricaBtn');
  await hasta(() => ev('!!document.querySelector("#metricaView .kpis") && document.querySelector("#metricaView .kpis").innerText.includes("5 trades")'), 8000, 'métrica de hoy');
  const met = await ev('document.querySelector("#metricaView .kpis").innerText');
  assert.match(met, /5 trades/);
  assert.match(met, new RegExp(dinero(arreglo.cuerpo.saldoDia).replace('.', '\\.')));
  console.log('  métrica HOY: 5 trades');

  if (errores.length) throw new Error('JS: ' + errores.join('\n'));
  console.log('historial-real ok · vieja=1 arreglo=5');
} catch (e) {
  console.error('historial-real FALLÓ: ' + (e && e.stack || e));
  if (errores.length) console.error(errores.join('\n'));
  salida = 1;
} finally {
  try { ws.close(); } catch (e) {}
  proc.kill();
  srv.srv.close();
  await dormir(200);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  try { fs.rmSync(datos, { recursive: true, force: true }); } catch (e) {}
}
process.exit(salida);

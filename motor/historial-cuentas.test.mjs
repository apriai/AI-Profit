// Siete trades manuales de cuatro cuentas de prueba (no son cuentas reales).
// El camino de la 0.13.18 —y el de la 0.13.14, es el mismo— se queda en la
// cuenta activa. El servidor de verdad, con el arreglo, devuelve los 7.
// TradingView simulado: (a) solo la 025, (b) lista vacía, (c) solo el último fill.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { diaFarm } from './colchon.mjs';
import { inicioDiaFarm } from './eventos-ventana.mjs';
import { roundTrips } from './pnl-sesion.mjs';
import { completarDia, sumaPnl } from './trades-dia.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.dirname(aqui);
const C027 = 'LFE0TEST00027';
const C028 = 'LFE0TEST00028';
const C029 = 'LFE0TEST00029';
const C025 = 'LFE0TEST00025';
const TOTAL = 129;
const N = 7;

function diaAnterior(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function manual(cuenta, at, pnl) {
  return {
    at,
    abierta: new Date(Date.parse(at) - 4 * 60 * 1000).toISOString(),
    direccion: 'COMPRA',
    tamano: '1 MNQ',
    entrada: 21000,
    salida: 21010,
    pnl,
    neto: true,
    fuente: 'broker',
    granja: false,
    cuenta,
  };
}

const dia = diaFarm();
const ayer = diaAnterior(dia);
const inicio = inicioDiaFarm(dia);
assert.equal(typeof inicio, 'number');
const iso = (ms) => new Date(ms).toISOString();
const open = inicio + 8 * 3600000;
const close = open + 4 * 60 * 1000;
const fillsA = [
  { id: 'o25', symbol: 'CME_MINI:MNQZ2026', price: 21000, qty: 1, side: 1, time: open, comm: 0.5 },
  { id: 'c25', symbol: 'CME_MINI:MNQZ2026', price: 20793.75, qty: 1, side: -1, time: close, comm: 0.5 },
];
const fillsC = [fillsA[1]];
const trip = roundTrips(fillsA)[0];
assert.ok(trip, 'el ida y vuelta de la 025 tiene que cerrar');
assert.equal(trip.pnl, -413.5);
assert.equal(trip.tamano, '1 MNQ');
assert.equal(diaFarm(Date.parse(trip.at)), dia);
assert.equal(roundTrips(fillsC).length, 0, 'un solo fill no cierra el trade');
assert.equal(roundTrips([]).length, 0);

// El camino sin arreglo: si el bróker devuelve un array, el archivo no se lee.
// Un array vacío es verdadero, así que `if (!b || !b.ex)` no entra al historial.
function como01318(ex) {
  if (!ex) throw new Error('null sí leería el archivo; la lectura de Josue traía una lista');
  return roundTrips(ex).filter((t) => diaFarm(Date.parse(t.at)) === dia);
}
assert.equal(como01318(fillsA).length, 1, 'sin el arreglo, TradingView con solo la 025 deja 1 trade');
assert.equal(como01318(fillsA)[0].pnl, -413.5);
assert.equal(como01318([]).length, 0, 'sin el arreglo, una lista vacía deja 0');
assert.equal(como01318(fillsC).length, 0, 'sin el arreglo, solo el último fill deja 0');

const de027 = [200.5, 160, 180, 120].map((pnl, i) => manual(C027, iso(inicio + (i + 1) * 3600000), pnl));
const de028 = manual(C028, iso(inicio + 5 * 3600000), -642);
const de029 = manual(C029, iso(inicio + 6 * 3600000), 524);
const de025 = {
  at: trip.at,
  abierta: trip.abierta,
  direccion: trip.direccion,
  tamano: trip.tamano,
  entrada: trip.entrada,
  salida: trip.salida,
  pnl: -413.5,
  neto: true,
  fuente: 'broker',
  granja: false,
  cuenta: C025,
  estrategia: 'guardado-no-debe-quedar',
};
const guardados = [...de027, de028, de029, de025];
assert.equal(guardados.length, N);
assert.equal(sumaPnl(guardados), TOTAL);
for (const t of guardados) assert.equal(diaFarm(Date.parse(t.at)), dia, t.at);
assert.equal(new Set(guardados.map((t) => t.at + '|' + t.abierta)).size, N);

const vivoQuePisa = { ...trip, cuenta: 'LFE0…025', pnl: -400, aprox: true, fuente: 'broker', estrategia: 'en vivo' };
const pisado = completarDia([vivoQuePisa], guardados);
assert.equal(pisado.length, N, 'lo vivo reemplaza, no suma una fila');
assert.equal(pisado.find((t) => String(t.cuenta).includes('025')).pnl, -400);
assert.equal(pisado.find((t) => String(t.cuenta).includes('025')).estrategia, 'en vivo');
assert.equal(pisado.filter((t) => String(t.cuenta).includes('027')).length, 4);
assert.equal(completarDia([], guardados).length, N, 'sin fills siguen los 7');
assert.equal(sumaPnl(completarDia([], guardados)), TOTAL);
assert.equal(completarDia([{ ...vivoQuePisa, abierta: iso(Date.parse(trip.abierta) - 60000), pnl: 1 }], guardados).length, N + 1, 'otra apertura no pisa al guardado');
assert.equal(completarDia([{ ...trip, cuenta: 'LFE0TEST00099', pnl: 5 }], guardados).length, N + 1, 'otra cuenta no pisa a la 025');
assert.equal(completarDia([], [...guardados, { ...de025, cuenta: 'LFE0…025' }]).length, N, 'el id completo y la máscara son el mismo trade');

const ayerAt = iso(inicio - 3600000);
assert.equal(diaFarm(Date.parse(ayerAt)), ayer);
const tradeAyer = manual(C027, ayerAt, 11);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-cuentas-'));
const hdir = path.join(dir, 'historial');
fs.mkdirSync(hdir);
const archivo = {
  dia,
  cuentas: {
    [C027]: { trades: de027, fuente: 'ejecuciones reales del bróker (TradingView)', saldoDia: 660.5 },
    [C028]: { trades: [de028], fuente: 'ejecuciones reales del bróker (TradingView)', saldoDia: -642 },
    [C029]: { trades: [de029], fuente: 'ejecuciones reales del bróker (TradingView)', saldoDia: 524 },
    [C025]: { trades: [de025], fuente: 'ejecuciones reales del bróker (TradingView)', saldoDia: -413.5 },
  },
};
fs.writeFileSync(path.join(hdir, dia + '.json'), JSON.stringify(archivo, null, 1));
fs.writeFileSync(path.join(hdir, ayer + '.json'), JSON.stringify({
  dia: ayer,
  cuentas: { [C027]: { trades: [tradeAyer], fuente: 'ejecuciones reales del bróker (TradingView)', saldoDia: 11 } },
}, null, 1));
const fillsPath = path.join(dir, 'ejecuciones.json');
function escribirFills(ex) {
  const tmp = fillsPath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ prueba: true, cuenta: C025, ex }));
  fs.renameSync(tmp, fillsPath);
}
escribirFills(fillsA);

const tl = fs.readFileSync(path.join(aqui, 'tradinglink.mjs'), 'utf8');
assert.match(tl, /if \(!b \|\| !b\.ex\)/);
assert.match(tl, /completarDia\(vivos, guardados\)/);
assert.match(tl, /PROFITO_EJECUCIONES/);
assert.match(fs.readFileSync(path.join(aqui, 'rutas-api.mjs'), 'utf8'), /application\/json; charset=utf-8/);

function puertoLibre() {
  return new Promise((ok, mal) => {
    const s = net.createServer();
    s.once('error', mal);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => ok(p));
    });
  });
}
const port = await puertoLibre();
let log = '';
const srv = spawn(process.execPath, [path.join(aqui, 'tradinglink.mjs')], {
  cwd: raiz,
  env: {
    ...process.env,
    PROFITO_DATOS: dir,
    PROFITO_EJECUCIONES: fillsPath,
    PROFITO_PUERTO: String(port),
    ESTRATEGIAS_PROPIAS_FILE: path.join(dir, 'estrategias-propias.json'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
srv.stdout.on('data', (d) => { log = (log + d).slice(-12000); });
srv.stderr.on('data', (d) => { log = (log + d).slice(-12000); });
function matar() { try { srv.kill('SIGKILL'); } catch { /* ya salió */ } }
try {
  await new Promise((ok, mal) => {
    const t = setTimeout(() => mal(new Error('el servidor no arrancó\n' + log)), 45000);
    const ver = () => {
      if (log.includes('Granja: http://localhost:' + port)) { clearTimeout(t); ok(); }
    };
    srv.stdout.on('data', ver);
    srv.stderr.on('data', ver);
    srv.on('exit', (code) => { clearTimeout(t); mal(new Error('el servidor salió ' + code + '\n' + log)); });
    ver();
  });
} catch (e) {
  matar();
  throw e;
}

function pedir(ruta) {
  return new Promise((ok, mal) => {
    const req = http.get({ hostname: '127.0.0.1', port, path: ruta }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => ok({ status: res.statusCode, tipo: String(res.headers['content-type'] || ''), buf: Buffer.concat(chunks) }));
    });
    req.on('error', mal);
  });
}

function exigirSiete(j, modo) {
  assert.equal(j.n, N, modo + ' n=' + j.n);
  assert.equal(j.saldoDia, TOTAL, modo + ' saldo=' + j.saldoDia);
  assert.equal(j.ganados, 5, modo + ' ganados=' + j.ganados);
  assert.equal((j.trades || []).length, N, modo + ' filas=' + (j.trades || []).length);
  assert.equal(sumaPnl(j.trades), TOTAL, modo);
  const cuentas = (j.trades || []).map((t) => String(t.cuenta || ''));
  for (const suf of ['027', '028', '029', '025']) assert.ok(cuentas.some((c) => c.endsWith(suf) || c.includes(suf)), modo + ' falta ' + suf + ' ' + cuentas.join(','));
  assert.equal(cuentas.filter((c) => c.includes('025')).length, 1, modo + ' la 025 no puede duplicarse');
  assert.equal(j.trades.filter((t) => String(t.cuenta).includes('027')).length, 4);
  assert.ok(j.trades.every((t) => t.granja === false));
}

let salida = 0;
let chrome = null;
let ws = null;
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-cuentas-chrome-'));
try {
  escribirFills(fillsA);
  const a = await pedir('/api/colchon/trades?dia=' + dia);
  assert.equal(a.status, 200);
  assert.match(a.tipo, /charset=utf-8/i, a.tipo);
  const utf8 = a.buf.toString('utf8');
  assert.match(utf8, /bróker/);
  assert.match(utf8, /…/);
  assert.equal(utf8.includes('brÃ³ker'), false);
  assert.equal(utf8.includes('â€¦'), false);
  // PowerShell 5.1, si el JSON no dice charset, lee esos bytes como Windows-1252.
  const cp1252 = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ' };
  let comoPowerShell = '';
  for (const byte of a.buf) comoPowerShell += cp1252[byte] || String.fromCharCode(byte);
  assert.match(comoPowerShell, /LFE0â€¦025/);
  assert.match(comoPowerShell, /brÃ³ker/);
  const ja = JSON.parse(utf8);
  exigirSiete(ja, '(a) solo la 025');
  const fila025 = ja.trades.find((t) => String(t.cuenta).includes('025'));
  assert.equal(fila025.pnl, -413.5);
  assert.equal(fila025.estrategia, 'Manual / fuera de la granja', 'lo vivo reemplaza al guardado de la 025');
  assert.equal(ja.resumen && ja.resumen.n, N);
  assert.equal(ja.resumen.ganados, 5);
  assert.equal(ja.resumen.pnl, TOTAL);

  escribirFills([]);
  const b = JSON.parse((await pedir('/api/colchon/trades?dia=' + dia)).buf.toString('utf8'));
  exigirSiete(b, '(b) lista vacía');
  assert.equal(b.trades.find((t) => String(t.cuenta).includes('025')).pnl, -413.5);
  assert.equal(b.trades.find((t) => String(t.cuenta).includes('028')).pnl, -642);

  escribirFills(fillsC);
  const c = JSON.parse((await pedir('/api/colchon/trades?dia=' + dia)).buf.toString('utf8'));
  exigirSiete(c, '(c) solo el último fill');
  assert.equal(c.trades.find((t) => String(t.cuenta).includes('025')).pnl, -413.5);
  assert.equal(c.trades.find((t) => String(t.cuenta).includes('029')).pnl, 524);

  const met = JSON.parse((await pedir('/api/colchon/metricas?rango=hoy&horas=24')).buf.toString('utf8'));
  assert.equal(met.n, N, 'métrica n=' + met.n);
  assert.equal(met.totalPnl, TOTAL, 'métrica pnl=' + met.totalPnl);
  assert.equal(met.ganados, 5);

  const ay = JSON.parse((await pedir('/api/colchon/trades?dia=' + ayer)).buf.toString('utf8'));
  assert.equal(ay.n, 1, 'el filtro de día no puede mezclar el otro día');
  assert.equal(ay.saldoDia, 11);

  const guardadoLuego = JSON.parse(fs.readFileSync(path.join(hdir, dia + '.json'), 'utf8'));
  assert.deepEqual(Object.keys(guardadoLuego.cuentas).sort(), [C025, C027, C028, C029].sort(), 'el archivo no pierde cuentas');
  assert.equal(Object.values(guardadoLuego.cuentas).reduce((n, x) => n + x.trades.length, 0), N);
  console.log('  API vieja(a)=1 vieja(b)=0 vieja(c)=0  servidor n=' + ja.n + ' saldo=' + ja.saldoDia + ' métrica=' + met.n);

  function buscarChrome() {
    const cands = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', '/usr/local/bin/google-chrome', '/usr/bin/google-chrome'].filter(Boolean);
    for (const x of cands) {
      if (path.isAbsolute(x)) { if (fs.existsSync(x)) return x; continue; }
      const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [x], { encoding: 'utf8' });
      if (r.status === 0 && r.stdout.trim()) return r.stdout.split(/\r?\n/)[0].trim();
    }
    return null;
  }
  const chromeBin = buscarChrome();
  if (!chromeBin) {
    if (process.env.GRANJA_E2E === '1' || process.env.CI === 'true') throw new Error('no hay Chrome');
    console.log('historial-cuentas: API ok, clics saltados (no hay Chrome)');
  } else {
    escribirFills(fillsA);
    chrome = spawn(chromeBin, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0', '--user-data-dir=' + path.join(perfil, 'perfil'), '--window-size=1400,1000', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let errChrome = '';
    const wsUrl = await new Promise((ok, mal) => {
      const t = setTimeout(() => mal(new Error('Chrome no abrió\n' + errChrome)), 30000);
      chrome.stderr.on('data', (d) => {
        errChrome += d;
        const m = errChrome.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) { clearTimeout(t); ok(m[1]); }
      });
    });
    ws = new WebSocket(wsUrl);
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
      return ev(`(()=>{const rows=[...document.querySelectorAll("#tradesView .tr[data-i]")];const tot=(document.querySelector("#tradesView .tot")||{}).innerText||"";return {n:rows.length,txt:rows.map(r=>r.innerText.replace(/\\s+/g," ").trim()),vis:rows.every(r=>{const b=r.getBoundingClientRect();return getComputedStyle(r).display!=="none"&&b.height>8}),tops:rows.map(r=>Math.round(r.getBoundingClientRect().top)),selects:document.querySelectorAll("#tradesView select").length,opts:[...document.querySelectorAll("#tradesView select option")].map(o=>o.value),tot,pnl:(document.querySelector("#tradesView .tot b")||{}).textContent||""};})()`);
    }
    async function abrirHoy() {
      const abierto = await ev('document.getElementById("tradesView").classList.contains("open")');
      if (!abierto) await clic('#tradesBtn');
      await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===' + N), 8000, '7 filas en Historial');
    }

    const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' }, null);
    ({ sessionId: sesion } = await cdp('Target.attachToTarget', { targetId, flatten: true }, null));
    await cdp('Runtime.enable');
    await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: 'http://127.0.0.1:' + port + '/' });
    await hasta(() => ev('!!document.getElementById("tradesBtn") && !!document.getElementById("metricaBtn") && !!document.getElementById("pnlHoy")'), 60000, 'la granja');
    await hasta(() => ev('document.getElementById("pnlHoy").textContent==="7"'), 15000, 'la barra de hoy');
    const hud = await ev('document.getElementById("tlHudTxt").innerText');
    assert.match(hud, /7/);
    await clic('#tlHudDia');
    const pnlBarra = await hasta(() => ev('(()=>{const t=document.getElementById("tlHudTxt").innerText;return t.includes("129")?t:""})()'), 3000, 'P&L de la barra');
    assert.match(pnlBarra, /129/);
    console.log('  barra: ' + hud.replace(/\s+/g, ' ') + ' → ' + pnlBarra.replace(/\s+/g, ' '));

    await abrirHoy();
    const lista = await leerLista();
    assert.equal(lista.n, N);
    assert.equal(lista.vis, true);
    assert.equal(new Set(lista.tops).size, lista.tops.length, 'las filas se pisan');
    assert.equal(lista.selects, 1, 'el historial filtra por día; no hay un segundo filtro de cuenta');
    assert.match(lista.pnl, /129/);
    assert.match(lista.tot, /7/);
    assert.match(lista.tot, /5\/7/);
    for (const suf of ['027', '028', '029', '025']) assert.ok(lista.txt.some((row) => row.includes(suf)), 'falta la cuenta ' + suf);
    for (const bit of ['642', '524', '413', '200', '160', '180', '120']) assert.ok(lista.txt.some((row) => row.includes(bit)), 'falta ' + bit + ' en ' + lista.txt.join(' || '));
    assert.ok(lista.txt.filter((row) => row.includes('025')).length === 1);
    assert.ok(lista.txt.every((row) => row.includes('MANUAL')));
    console.log('  (a) clic historial=' + lista.n + '  P&L ' + lista.pnl);

    await clic('#tradesView .close');
    await hasta(() => ev('!document.getElementById("tradesView").classList.contains("open")'), 3000, 'cerrar');
    escribirFills([]);
    await abrirHoy();
    const vacia = await leerLista();
    assert.equal(vacia.n, N, '(b) la lista vacía mostró ' + vacia.n);
    assert.match(vacia.pnl, /129/);
    console.log('  (b) clic historial=' + vacia.n + '  P&L ' + vacia.pnl);

    assert.ok(vacia.opts.includes(dia) && vacia.opts.includes(ayer), vacia.opts.join(','));
    await ev(`(()=>{const s=document.querySelector("#tradesView select"); s.value=${JSON.stringify(ayer)}; s.dispatchEvent(new Event("change",{bubbles:true}));})()`);
    await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===1'), 5000, 'el otro día');
    const otroDia = await leerLista();
    assert.equal(otroDia.n, 1);
    assert.ok(otroDia.txt.some((row) => row.includes('11')));
    assert.equal(otroDia.txt.some((row) => row.includes('642')), false, 'el otro día no puede traer el trade de hoy');
    await ev(`(()=>{const s=document.querySelector("#tradesView select"); s.value=${JSON.stringify(dia)}; s.dispatchEvent(new Event("change",{bubbles:true}));})()`);
    await hasta(() => ev('document.querySelectorAll("#tradesView .tr[data-i]").length===' + N), 5000, 'volver a hoy');
    assert.equal((await leerLista()).n, N);

    await clic('#tradesView .close');
    await clic('#metricaBtn');
    await hasta(() => ev('!!document.querySelector("#metricaView .kpis") && document.querySelector("#metricaView .kpis").innerText.includes("7 trades")'), 8000, 'métrica');
    const metTxt = await ev('document.querySelector("#metricaView .kpis").innerText');
    assert.match(metTxt, /7 trades/);
    assert.match(metTxt, /129/);
    assert.match(metTxt, /5 G/);
    console.log('  métrica HOY: 7 trades');

    await clic('#metricaView .close');
    escribirFills(fillsC);
    await abrirHoy();
    const ultimo = await leerLista();
    assert.equal(ultimo.n, N, '(c) solo el último fill mostró ' + ultimo.n);
    assert.match(ultimo.pnl, /129/);
    for (const suf of ['027', '028', '029', '025']) assert.ok(ultimo.txt.some((row) => row.includes(suf)));
    console.log('  (c) clic historial=' + ultimo.n + '  P&L ' + ultimo.pnl);

    await clic('#tradesView .close');
    await hasta(() => ev('!document.getElementById("tradesView").classList.contains("open")'), 3000, 'cerrar otra vez');
    await abrirHoy();
    assert.equal((await leerLista()).n, N);
    if (errores.length) throw new Error('JS: ' + errores.join('\n'));
    console.log('historial-cuentas ok · vieja(a)=1 vieja(b)=0 vieja(c)=0 arreglo=7 saldo=129');
  }
} catch (e) {
  console.error('historial-cuentas FALLÓ: ' + (e && e.stack || e));
  console.error(log.slice(-4000));
  salida = 1;
} finally {
  try { if (ws) ws.close(); } catch { /* cierre */ }
  try { if (chrome) chrome.kill('SIGKILL'); } catch { /* cierre */ }
  matar();
  await new Promise((r) => setTimeout(r, 200));
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch { /* tmp */ }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* tmp */ }
}
process.exit(salida);

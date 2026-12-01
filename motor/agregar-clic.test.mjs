// Prueba de clics REALES en un Chrome sin ventana: los botones de contratos (+1, +2, +5, +10),
// Aceptar, Cancelar, Cerrar operación y «Ver detalle» del panel Agregar/Promediar.
// Carga el HTML real de la granja con una operación de ejemplo (motor/agregar-demo.mjs) y hace
// clic con el ratón de verdad (Input.dispatchMouseEvent), también mientras el panel se redibuja cada segundo.
// Si no hay Chrome en el equipo, se salta (en GitHub Actions sí hay).
// Con GRANJA_HTML=ruta.html se prueba otra versión de la página (por ejemplo la anterior) y con
// GRANJA_VIEJO=1 se omiten las partes que solo existen en el diseño nuevo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildDemo } from './agregar-demo.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const viejo = process.env.GRANJA_VIEJO === '1';
const htmlPath = process.env.GRANJA_HTML || path.join(aqui, 'Granja-de-Cuentas-v2.html');

function buscarChrome() {
  const c = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean);
  for (const x of c) {
    if (path.isAbsolute(x)) { if (fs.existsSync(x)) return x; continue; }
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [x], { encoding: 'utf8' });
    if (r.status === 0) return r.stdout.split(/\r?\n/)[0].trim();
  }
  return null;
}

// Parte estática (corre siempre, aunque no haya Chrome): el cableado de los botones es el de siempre
// y el acomodo de «Ver detalle» ya no puede cortar la conexión de los botones.
{
  const h = fs.readFileSync(htmlPath, 'utf8');
  const quita = (x) => h.includes(x);
  assert.ok(quita('b.onclick = function (ev) { ev.preventDefault(); addQty = +b.getAttribute("data-q"); window.__tlAgregarMontar(live, s); };'), 'botones de contratos: misma función de siempre');
  assert.ok(quita('card.querySelector("[data-addx]").onclick = function (ev) { ev.preventDefault(); window.__tlAddOpen = false; window.__tlAgregarMontar(live, s); };'), 'Cancelar: misma función de siempre');
  assert.ok(quita('fetch("/api/colchon/add", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ addQty: addQty }) })'), 'Aceptar: mismo POST de siempre');
  assert.ok(quita('J("/api/colchon/stop",{flatten:true})'), 'Cerrar operación: mismo POST de siempre');
  if (!viejo) {
    assert.ok(h.indexOf('try { colocarDetalle(detalle); } catch (e) {}') > h.indexOf('if (go && r && r.ok) go.onclick'), 'el acomodo del detalle va DESPUÉS de conectar los botones y protegido');
    assert.ok(h.includes('class="addMoreInner"><div data-tradebits>'), 'liveRun: data-tradebits va dentro de addMoreInner (no es addMoreInner)');
  }
  console.log('  ok  cableado de los botones igual al de siempre y acomodo de Ver detalle protegido');
}

const chrome = buscarChrome();
if (!chrome) { console.log('agregar-clic: SALTADA, no hay Chrome en este equipo'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agregar-clic-'));
const demo = path.join(tmp, 'demo.html');
fs.writeFileSync(demo, buildDemo(fs.readFileSync(htmlPath, 'utf8')));

const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0',
  '--user-data-dir=' + path.join(tmp, 'perfil'), '--window-size=1280,1000', '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });

const wsUrl = await new Promise((ok, mal) => {
  let buf = '';
  const t = setTimeout(() => mal(new Error('Chrome no abrió el puerto de control')), 30000);
  proc.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); ok(m[1]); } });
  proc.on('exit', (c) => mal(new Error('Chrome salió con ' + c)));
});

const ws = new WebSocket(wsUrl);
await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = () => mal(new Error('WebSocket')); });
let idSig = 0; const esperando = new Map(); const errores = []; let sesion = null;
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && esperando.has(d.id)) { const { ok, mal } = esperando.get(d.id); esperando.delete(d.id); d.error ? mal(new Error(JSON.stringify(d.error))) : ok(d.result); return; }
  if (d.method === 'Runtime.exceptionThrown') errores.push((d.params.exceptionDetails.exception && d.params.exceptionDetails.exception.description) || d.params.exceptionDetails.text);
};
const cdp = (method, params = {}, s = sesion) => new Promise((ok, mal) => {
  const id = ++idSig; esperando.set(id, { ok, mal });
  ws.send(JSON.stringify({ id, method, params, ...(s ? { sessionId: s } : {}) }));
});
const ev = async (expr) => {
  const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('evaluate: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(fn, ms, que) {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('Tiempo agotado: ' + que); await dormir(100); }
}

const resultados = [];
const paso = (nombre) => { resultados.push(nombre); console.log('  ok  ' + nombre); };
let salida = 0;
try {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' }, null);
  ({ sessionId: sesion } = await cdp('Target.attachToTarget', { targetId, flatten: true }, null));
  await cdp('Runtime.enable'); await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: pathToFileURL(demo).href });

  await hasta(() => ev('!!document.querySelector("#prLive [data-add]") && getComputedStyle(document.getElementById("prLive")).display!=="none"'), 60000, 'aparece el panel de la operación abierta');
  assert.equal(await ev('getComputedStyle(document.getElementById("fatal")).display'), 'none', 'la página no mostró su pantalla de error');
  paso('el panel de la operación abierta aparece con la operación de ejemplo');

  // La barra de Profito (corre hacia el SL y el TP) sale cuando el estado trae slPts, como un trade real.
  // No basta con sl/tpPrice: __tlViz pide slPts > 0. La mascota no tiene boca.
  assert.equal(await ev('!!document.querySelector("#prLive .rng")'), true, 'está la barra SL–TP');
  assert.equal(await ev('!!document.querySelector("#prLive .rng .tlMas")'), true, 'Profito está en la barra');
  assert.equal(await ev('!!document.querySelector("#prLive .rng .tlMas svg")'), true, 'Profito es el SVG de siempre');
  assert.equal(await ev('!!document.querySelector("#prLive .rng .tlMas svg .ey") && !!document.querySelector("#prLive .rng .tlMas svg .e")'), true, 'tiene los ojos');
  assert.equal(await ev('!document.querySelector("#prLive .rng .tlMas .mo, #prLive .rng .tlMas .mouth, #prLive .rng .tlMas [data-mouth]")'), true, 'Profito no tiene boca');
  assert.equal((()=>{const src=fs.readFileSync(htmlPath,'utf8');return src.includes('window.__tlMascota=function')&&!/__tlMascota=function[\s\S]{0,2500}(mouth|boca)/i.test(src)})(), true, 'el dibujo de Profito no define una boca');
  const barra = await ev('document.querySelector("#prLive .rng").textContent');
  assert.match(barra, /SL/);
  assert.match(barra, /20980/);
  assert.match(barra, /TP/);
  assert.match(barra, /21040/);
  assert.match(barra, /Entrada 21000/);
  paso('la barra de Profito (SL, entrada, TP y la mascota sin boca) aparece con el trade de ejemplo');

  // Clic de ratón real: calcula el centro, comprueba que NINGÚN otro elemento lo tapa y pulsa.
  async function clic(sel) {
    const p = await ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});if(!b)return null;b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const t=document.elementFromPoint(x,y);return{x,y,tapa:t&&!(t===b||b.contains(t))?(t.tagName+"."+t.className):null,off:b.disabled||getComputedStyle(b).pointerEvents==="none"}})()`);
    assert.ok(p, 'existe ' + sel);
    assert.equal(p.tapa, null, sel + ' está tapado por ' + p.tapa);
    assert.equal(p.off, false, sel + ' está desactivado');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  }
  // Si el panel se redibuja justo entre pulsar y soltar, el navegador no cuenta el clic: se repite hasta 3 veces.
  // Un botón sin función conectada falla las 3.
  async function clicHasta(sel, cumple, que) {
    for (let i = 1; i <= 3; i++) {
      await clic(sel);
      const t0 = Date.now();
      while (Date.now() - t0 < 700) { if (await ev(cumple)) return i; await dormir(50); }
    }
    throw new Error('El clic en ' + sel + ' no hizo nada: ' + que);
  }
  const marcado = () => ev('[...document.querySelectorAll("#prLive [data-q].on")].map(b=>+b.dataset.q)');
  const ticks = () => ev('window.__demo.statusCalls');
  const abierto = () => ev('window.__tlAddOpen===true && document.querySelectorAll("#prLive [data-q]").length>0');

  // 1) abrir
  await clicHasta('#prLive [data-add]', 'window.__tlAddOpen===true && document.querySelectorAll("#prLive [data-q]").length>0', 'abrir Agregar/Promediar');
  assert.deepEqual(await ev('[...document.querySelectorAll("#prLive [data-q]")].map(b=>+b.dataset.q)'), [1, 2, 5, 10]);
  assert.deepEqual(await marcado(), [2]);
  paso('Agregar/Promediar abre y ofrece +1, +2, +5, +10 con +2 marcado');

  // 2) cada botón de contratos cambia la selección, el texto, y sobrevive a los redibujos de cada segundo
  const hecho = {};
  for (const q of [5, 10, 1, 5, 2]) {
    await clicHasta(`#prLive [data-q="${q}"]`, `[...document.querySelectorAll("#prLive [data-q].on")].map(b=>+b.dataset.q).join()==="${q}"`, 'marcar +' + q);
    assert.match(await ev('document.querySelector("#prLive [data-addcard]").textContent'), new RegExp('\\+?' + q + ' MNQ'), 'el texto de agregar dice +' + q);
    const antes = await ticks();
    await hasta(async () => (await ticks()) >= antes + 2, 15000, 'dos redibujos del panel');
    assert.deepEqual(await marcado(), [q], '+' + q + ' sigue marcado después de los redibujos');
    assert.equal(await ev('!!document.querySelector("#prLive .rng .tlMas svg")'), true, 'Profito sigue en la barra después del redibujo con +' + q);
    hecho[q] = true;
  }
  paso('+1, +2, +5 y +10 cambian la selección y la mantienen tras los redibujos en vivo');

  // 3) los botones tienen su función conectada (no basta con que se vean)
  assert.equal(await ev('[...document.querySelectorAll("#prLive [data-q],#prLive [data-addx],#prLive [data-addgo]")].every(b=>typeof b.onclick==="function")'), true, 'todos los botones del panel tienen función');
  paso('cada botón del panel tiene su función conectada');

  // 4) Cancelar
  const postsAntes = await ev('window.__demo.posts.length');
  await clicHasta('#prLive [data-addx]', 'window.__tlAddOpen===false', 'Cancelar');
  assert.equal(await ev('window.__demo.posts.length'), postsAntes, 'Cancelar no manda nada al servidor');
  paso('Cancelar cierra el panel sin mandar nada');

  // 5) Aceptar con +5 manda exactamente { addQty: 5 }
  await clicHasta('#prLive [data-add]', 'window.__tlAddOpen===true && document.querySelectorAll("#prLive [data-q]").length>0', 'reabrir');
  await clicHasta('#prLive [data-q="5"]', 'document.querySelector("#prLive [data-q=\\"5\\"]").classList.contains("on")', 'marcar +5');
  assert.equal(await ev('document.querySelector("#prLive [data-addgo]").disabled'), false, 'Aceptar está activo');
  if (!viejo) assert.equal(await ev('document.querySelector("#prLive [data-addgo]").textContent.trim()'), 'Aceptar');
  await clicHasta('#prLive [data-addgo]', 'window.__demo.posts.some(p=>p.url==="/api/colchon/add")', 'Aceptar');
  const adds = await ev('window.__demo.posts.filter(p=>p.url==="/api/colchon/add")');
  assert.deepEqual(adds, [{ url: '/api/colchon/add', body: { addQty: 5 } }], 'Aceptar manda una sola orden con addQty 5');
  await hasta(() => ev('window.__tlAddOpen===false'), 5000, 'el panel se cierra al aceptar');
  assert.equal(await ev('window.__demo.trade.qty'), 7);
  paso('Aceptar manda una sola vez { addQty: 5 } a /api/colchon/add y cierra el panel (2 + 5 = 7 contratos)');
  await hasta(async () => /7 contratos/.test(await ev('document.querySelector("#prLive .hd").textContent')), 8000, 'el panel muestra 7 contratos');

  // 6) Ver detalle: solo en el diseño nuevo
  if (!viejo) {
    await clicHasta('#prLive [data-add]', 'window.__tlAddOpen===true && document.querySelectorAll("#prLive [data-q]").length>0', 'reabrir');
    assert.equal(await ev('!!document.querySelector("#prLive details[data-tradedetail] .kv")'), true, 'kv dentro de Ver detalle');
    await clicHasta('#prLive details[data-tradedetail] summary', 'document.querySelector("#prLive details[data-tradedetail]").open===true', 'abrir Ver detalle');
    const antes = await ticks();
    await hasta(async () => (await ticks()) >= antes + 2, 15000, 'dos redibujos');
    assert.equal(await ev('document.querySelector("#prLive details[data-tradedetail]").open'), true, 'Ver detalle sigue abierto tras los redibujos');
    const txt = await ev('document.querySelector("#prLive details[data-tradedetail]").textContent');
    assert.match(txt, /SL nuevo/); assert.match(txt, /TP nuevo/); assert.match(txt, /DDL/); assert.match(txt, /DD que te queda/);
    paso('Ver detalle abre, muestra SL nuevo / TP nuevo / DDL / DD y sigue abierto tras los redibujos');
    await clicHasta('#prLive [data-addx]', 'window.__tlAddOpen===false', 'cerrar');
    assert.equal(await ev('!!document.querySelector("#prLive details[data-tradedetail]")'), false, 'al cerrar, el detalle vuelve a su sitio');
    assert.equal(await ev('!!document.querySelector("#prLive [data-tradebits] .kv") && !document.querySelector("#prLive [data-adddetalle]")'), true, 'kv y logs siguen a la vista, sin filas de agregar');
    paso('al cerrar Agregar, kv y logs vuelven a su sitio sin restos');
  }

  // 7) Cerrar operación = Detener y cerrar posición
  if (!viejo) assert.equal(await ev('document.querySelector("#prLive [data-stop]").textContent.trim()'), 'Cerrar operación');
  await clicHasta('#prLive [data-stop]', 'window.__demo.posts.some(p=>p.url==="/api/colchon/stop")', 'Cerrar operación');
  const stops = await ev('window.__demo.posts.filter(p=>p.url==="/api/colchon/stop")');
  assert.deepEqual(stops, [{ url: '/api/colchon/stop', body: { flatten: true } }], 'Cerrar operación manda { flatten: true } a /api/colchon/stop');
  assert.equal(await ev('window.__demo.closed'), true);
  paso('Cerrar operación manda { flatten: true } a /api/colchon/stop');

  assert.deepEqual(errores, [], 'la página no lanzó errores de JavaScript: ' + errores.join(' | '));
  paso('ningún error de JavaScript durante la prueba');
  console.log('agregar-clic ok: ' + resultados.length + ' comprobaciones' + (viejo ? ' (diseño anterior)' : ''));
} catch (e) {
  console.error('agregar-clic FALLÓ: ' + (e && e.message));
  if (errores.length) console.error('errores de la página:\n' + errores.join('\n'));
  salida = 1;
} finally {
  try { ws.close(); } catch (e) {}
  proc.kill();
  await dormir(300);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
}
process.exit(salida);

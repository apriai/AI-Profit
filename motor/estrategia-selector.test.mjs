// Clics REALES (Input.dispatchMouseEvent) sobre el selector de estrategia de la granja.
// En 0.13.15 el menú #tlStrDropMenu se cuelga de document.body, fuera de #prCard.
// El pointerdown de fuera llama setPhase("off") y strDropClose() vacía el menú
// antes de que corra el click de [data-pick]. Esta prueba exige que cada estrategia
// quede elegida, que el panel siga en "choose" y que sobreviva a cerrar y reabrir.
// Si no hay Chrome, se salta (en GitHub Actions sí hay).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildDemo } from './agregar-demo.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = process.env.GRANJA_HTML || path.join(aqui, 'Granja-de-Cuentas-v2.html');

function buscarChrome() {
  const c = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    '/usr/local/bin/google-chrome', '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  for (const x of c) {
    if (path.isAbsolute(x)) { if (fs.existsSync(x)) return x; continue; }
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [x], { encoding: 'utf8' });
    if (r.status === 0) return r.stdout.split(/\r?\n/)[0].trim();
  }
  return null;
}

const SERIE = [
  { id: 'evaluacion-simple', name: 'Evaluación', propia: false, params: { SL_USD: 630, TP_USD: 630, STEPS: [], DEFAULT_QTY: { MNQ: 8, NQ: 1 } } },
  { id: 'dia-minimo-colchon', name: 'Rascacielo (Dia Minimo+Colchon)', propia: false, params: { SL_USD: 600, TP_USD: 1600, NET_USD: 100, COMM_RT: { MNQ: 1, NQ: 3.5 }, SLIP_TICKS: 1, TRIGGER_EXTRA_USD: 15, DEFAULT_QTY: { MNQ: 8, NQ: 2 } } },
  { id: 'dia-minimo-mas-colchon', name: 'Dia minimo (+ Colchon)', propia: false, params: { SL_USD: 100, TP_USD: 1600, NET_USD: 100, DEFAULT_QTY: { MNQ: 8, NQ: 2 } } },
  { id: 'prueba-be', name: 'Fast Breakeven', propia: false, params: { SL_USD: 630, TP_USD: 630, STEPS: [{ trigger: 15, lockTicks: 3 }], PROB: 'tp', DEFAULT_QTY: { MNQ: 8, NQ: 1 } } },
  { id: 'dos-disparos', name: 'Dos disparos · 1:2', propia: false, params: { SL_USD: 300, TP_USD: 630, STEPS: [], SCALE_BY_SIZE: { '25K': 1, '50K': 2 }, DEFAULT_QTY: { MNQ: 8, NQ: 1 } } },
];
const PROPIA_INICIAL = {
  id: 'propia-prueba01', name: 'prueba', propia: true,
  params: { SL_USD: 200, TP_USD: 400, STEPS: [{ trigger: 50, lock: 20 }], DEFAULT_QTY: { MNQ: 8, NQ: 1 } },
};

const mockSrc = `(function(){
  var _setInterval = window.setInterval;
  window.setInterval = function (fn, ms) {
    if (ms === 30000 && location.hash.indexOf("acelera-refresco") >= 0 && String(fn).indexOf("loadAccs") >= 0) ms = 250;
    return _setInterval.call(window, fn, ms);
  };
  var serie = ${JSON.stringify(SERIE)};
  var propiaInicial = ${JSON.stringify(PROPIA_INICIAL)};
  var propias = [JSON.parse(JSON.stringify(propiaInicial))];
  window.__selRestaurar = function () {
    if (!propias.some(function (s) { return s.id === propiaInicial.id; })) propias.push(JSON.parse(JSON.stringify(propiaInicial)));
  };
  function todas(){ return serie.concat(propias); }
  var posts = [];
  window.__selPosts = posts;
  function json(o, st){ return Promise.resolve(new Response(JSON.stringify(o), { status: st || 200, headers: { "content-type": "application/json" } })); }
  window.fetch = function(u, o){
    var path, url; try { url = new URL(String(u), location.href); path = url.pathname; } catch (e) { path = String(u); }
    var method = ((o && o.method) || "GET").toUpperCase();
    var body = null; try { body = o && o.body ? JSON.parse(o.body) : null; } catch (e) {}
    if (method !== "GET" && method !== "HEAD") posts.push({ url: path, method: method, body: body });
    if (path === "/api/colchon/strategies") return json({ ok: true, default: "evaluacion-simple", strategies: todas() });
    if (path === "/api/colchon/accounts") return json({ ok: true, current: "PAPER-001", accounts: [
      { id: "PAPER-001", name: "Paper Uno", type: "eval", current: true, allowed: true, real: false, balance: 25000 },
      { id: "PAPER-002", name: "Paper Dos", type: "eval", current: false, allowed: true, real: false, balance: 25100 }
    ] });
    if (path === "/api/colchon/check") return json({ ok: true, real: false, paper: true, msg: "", account: { name: "Paper Uno" } });
    if (path === "/api/colchon/status") return json({ state: "idle" });
    if (path === "/api/colchon/summary") return json({ ok: false });
    if (path === "/api/ajustar-profito") return json({ habilitada: true, guardado: { stop: 21000, qty: 8, lado: "long" } });
    if (path === "/api/vista-previa" || path === "/api/colchon/panel") return json({ ok: true, texto: "" });
    if (path === "/api/estrategias-propias" && method === "GET") return json({ ok: true, strategies: propias.slice() });
    if (path === "/api/estrategias-propias" && method === "POST") {
      var id = (body && body.id) || ("propia-" + Math.random().toString(16).slice(2, 10));
      var s = { id: id, name: body && body.name, propia: true, params: { SL_USD: body && body.sl, TP_USD: body && body.tp, STEPS: (body && body.steps) || [], DEFAULT_QTY: { MNQ: 8, NQ: 1 } } };
      var i = propias.findIndex(function(x){ return x.id === id; });
      if (i >= 0) propias[i] = s; else propias.push(s);
      return json({ ok: true, strategy: s });
    }
    if (path === "/api/estrategias-propias" && method === "DELETE") {
      var q = ""; try { q = url.searchParams.get("id") || ""; } catch (e) {}
      propias = propias.filter(function(s){ return s.id !== q; });
      return json({ ok: true, id: q });
    }
    if (path === "/api/colchon/start") return json({ ok: false, err: "sin enviar en la prueba" });
    if (path === "/accounts.json" || path === "/logros.json" || path === "/metas.json") return json({});
    if (path.indexOf("/api/") === 0) return json({ ok: true });
    return json({ ok: false }, 404);
  };
})();`;

const chrome = buscarChrome();
if (!chrome) { console.log('estrategia-selector: SALTADA, no hay Chrome en este equipo'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estrategia-selector-'));
const proc = spawn(chrome, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0',
  '--user-data-dir=' + path.join(tmp, 'perfil'), '--window-size=1400,1000',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--autoplay-policy=no-user-gesture-required', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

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
  if (d.method === 'Page.javascriptDialogOpening') {
    cdp('Page.handleJavaScriptDialog', { accept: true, promptText: '' }).catch(() => {});
    return;
  }
  if (d.id && esperando.has(d.id)) {
    const { ok, mal } = esperando.get(d.id); esperando.delete(d.id);
    d.error ? mal(new Error(JSON.stringify(d.error))) : ok(d.result);
    return;
  }
  if (d.method === 'Runtime.exceptionThrown') {
    errores.push((d.params.exceptionDetails.exception && d.params.exceptionDetails.exception.description) || d.params.exceptionDetails.text);
  }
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
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('Tiempo agotado: ' + que); await dormir(80); }
}

const resultados = [];
const fallos = [];
function paso(nombre) { resultados.push(nombre); console.log('  ok  ' + nombre); }
async function prueba(nombre, fn) {
  try { await fn(); paso(nombre); }
  catch (e) { const msg = nombre + ': ' + (e && e.message || e); fallos.push(msg); console.error('  FALLÓ ' + msg); }
  finally { try { await ev('window.__tlPropia&&window.__tlPropia.close()'); } catch (e) {} }
}

async function punto(sel, texto) {
  return ev(`(()=>{
    const nodes=[...document.querySelectorAll(${JSON.stringify(sel)})];
    const b=${texto ? `nodes.find(n=>(n.textContent||"").includes(${JSON.stringify(texto)}))` : 'nodes[0]'};
    if(!b)return null;
    const dentro=(x,y)=> { const t=document.elementFromPoint(x,y); return t&&(t===b||b.contains(t)); };
    const medir=()=>{
      const r=b.getBoundingClientRect();
      if(r.width<2||r.height<2)return null;
      const x=Math.round(r.left+r.width/2), y=Math.round(r.top+r.height/2);
      return {x,y,w:r.width,h:r.height,ok:dentro(x,y)};
    };
    let m=medir();
    if(!m||!m.ok){
      try { b.scrollIntoView({ block: "center", inline: "nearest" }); } catch (e) {}
      let p=b.parentElement;
      while(p){
        const s=getComputedStyle(p);
        if(/(auto|scroll)/.test(s.overflowY)&&p.scrollHeight>p.clientHeight+2){
          const br=b.getBoundingClientRect(), pr=p.getBoundingClientRect();
          p.scrollTop += br.top-pr.top-(pr.height-br.height)/2;
          break;
        }
        p=p.parentElement;
      }
      m=medir();
    }
    if(!m)return {off:true,w:0,h:0};
    const t=document.elementFromPoint(m.x,m.y);
    const tapa=t&&!(t===b||b.contains(t));
    return {x:m.x,y:m.y,w:m.w,h:m.h,tapa:tapa?((t.id||t.tagName)+"."+(typeof t.className==="string"?t.className:"")):null,off:!!(b.disabled||getComputedStyle(b).pointerEvents==="none"),txt:(b.textContent||"").slice(0,80)};
  })()`);
}
async function clicEn(x, y) {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, buttons: 0 });
}
async function clic(sel, texto) {
  const p = await punto(sel, texto);
  assert.ok(p, 'existe ' + sel + (texto ? ' «' + texto + '»' : ''));
  assert.equal(p.off, false, sel + ' está desactivado o sin tamaño ' + JSON.stringify(p));
  assert.equal(p.tapa, null, sel + ' está tapado por ' + p.tapa);
  await clicEn(p.x, p.y);
  return p;
}
const VK = { ArrowDown: 40, ArrowUp: 38, Enter: 13, Escape: 27, ' ': 32 };
async function tecla(key) {
  const code = key === ' ' ? 'Space' : key;
  const vk = VK[key];
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
}
async function estado() {
  return ev(`(()=>{
    const pr=window.__prueba&&window.__prueba();
    const card=document.getElementById("prCard");
    const lab=document.querySelector("#prCard .strdd-lab");
    const menu=document.getElementById("tlStrDropMenu");
    let ls=null; try{ls=localStorage.getItem("tl_estrategia")}catch(e){}
    return {phase:pr&&pr.phase, card:card&&getComputedStyle(card).display, lab:lab&&lab.textContent, ls,
      menu:!!(menu&&!menu.hidden),
      propia:!!(document.getElementById("tlPropia")&&document.getElementById("tlPropia").classList.contains("open")),
      msg:(document.querySelector("#tlPropia [data-msg]")||{}).textContent||"",
      focus:document.activeElement&&(document.activeElement.className||document.activeElement.id||document.activeElement.tagName)};
  })()`);
}
async function abrir() {
  await ev('window.__tlPropia&&window.__tlPropia.close()');
  for (let i = 0; i < 6; i++) {
    const st = await estado();
    if (st.phase === 'choose' && st.card === 'block' && !st.propia && await ev('!!document.querySelector("#prCard .strdd-btn")')) return st;
    await ev('window.__tlPropia&&window.__tlPropia.close()');
    await clic('#botToggle');
    await dormir(250);
  }
  throw new Error('el panel no quedó en choose: ' + JSON.stringify(await estado()));
}
async function menuAbierto() {
  await abrir();
  for (let i = 0; i < 25; i++) {
    const abierto = await ev('!!(document.getElementById("tlStrDropMenu")&&!document.getElementById("tlStrDropMenu").hidden)');
    if (!abierto) await clic('#prCard .strdd-btn');
    await dormir(60);
    const ids = await ev('(()=>{const m=document.getElementById("tlStrDropMenu");if(!m||m.hidden)return "";return [...m.querySelectorAll("[data-id]")].map(r=>r.getAttribute("data-id")).join(",")})()');
    const sigue = await ev('!!(document.getElementById("tlStrDropMenu")&&!document.getElementById("tlStrDropMenu").hidden)');
    if (sigue && ids.includes('prueba-be') && ids.includes('dos-disparos') && ids.includes('evaluacion-simple')) return ids.split(',');
    await dormir(120);
  }
  throw new Error('el menú no listó las estrategias: ' + JSON.stringify(await estado()));
}
async function cerrarPorFuera() {
  const p = await ev(`(()=>{
    const card=document.getElementById("prCard");
    const mala=t=>!t||card.contains(t)||(t.closest&&t.closest("#botToggle,#tlStrDropMenu,#tlPropia,#tlAlgosPanel,#prLive,button,a,input,select"));
    const cand=[[640,420],[900,640],[1100,300],[480,700]];
    for(const [x,y] of cand){const t=document.elementFromPoint(x,y);if(!mala(t))return {x,y,tag:t.tagName}}
    return null;
  })()`);
  assert.ok(p, 'no hay un punto fuera del panel para cerrarlo');
  await clicEn(p.x, p.y);
  await hasta(async () => (await estado()).phase !== 'choose', 3000, 'el clic de fuera cierra el panel');
}
function etiqueta(s) { return (s.propia ? '✦ ' : '') + s.name; }
async function assertElegida(s, donde) {
  const st = await estado();
  assert.equal(st.phase, 'choose', donde + ' dejó el panel en ' + st.phase + ' (lab=' + st.lab + ', ls=' + st.ls + ')');
  assert.equal(st.card, 'block', donde + ' ocultó la tarjeta');
  assert.equal(st.ls, s.id, donde + ' no guardó tl_estrategia (quedó ' + st.ls + ')');
  assert.equal(st.lab, etiqueta(s), donde + ' la etiqueta quedó «' + st.lab + '»');
  assert.equal(st.menu, false, donde + ' dejó el menú abierto');
}
async function elegirMenu(s) {
  let ultimo = null;
  const sel = '#tlStrDropMenu [data-id="' + s.id + '"] [data-pick]';
  for (let i = 0; i < 6; i++) {
    await menuAbierto();
    const hay = await ev('!!document.querySelector(' + JSON.stringify(sel) + ')');
    if (!hay) continue;
    try { await clic(sel); } catch (e) { ultimo = { err: String(e && e.message || e) }; continue; }
    await dormir(280);
    ultimo = await estado();
    if (ultimo.phase === 'choose' && ultimo.card === 'block' && ultimo.ls === s.id && ultimo.lab === etiqueta(s) && !ultimo.menu) return;
  }
  assert.fail('menú «' + s.name + '» no quedó elegida: ' + JSON.stringify(ultimo));
}
async function sobrevive(s, donde) {
  await cerrarPorFuera();
  const cerrado = await estado();
  assert.notEqual(cerrado.phase, 'choose', donde + ' el panel no se cerró');
  assert.equal(cerrado.ls, s.id, donde + ' al cerrar se borró tl_estrategia');
  await abrir();
  await dormir(400);
  await assertElegida(s, donde + ' al reabrir');
}

const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' }, null);
({ sessionId: sesion } = await cdp('Target.attachToTarget', { targetId, flatten: true }, null));
await cdp('Runtime.enable');
await cdp('Page.enable');
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: mockSrc });
await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });

let salida = 0;
try {
  await cdp('Page.navigate', { url: pathToFileURL(htmlPath).href });
  await hasta(() => ev('!!document.getElementById("botToggle") && !!window.__prueba && !!window.__tlPropia'), 60000, 'la página lista el panel');
  assert.equal(await ev('getComputedStyle(document.getElementById("fatal")).display'), 'none', 'la página mostró su pantalla de error');
  paso('la granja carga y el panel de operar está en la página');

  await prueba('el menú lista las 5 de serie y la propia «prueba», y la × solo está en las propias', async () => {
    const ids = await menuAbierto();
    assert.deepEqual(ids, [...SERIE.map((s) => s.id), PROPIA_INICIAL.id]);
    const marcas = await ev(`(()=>{const m=document.getElementById("tlStrDropMenu");return [...m.querySelectorAll("[data-id]")].map(r=>({id:r.getAttribute("data-id"),x:!!r.querySelector("[data-del]")}))})()`);
    for (const s of SERIE) assert.equal(marcas.find((r) => r.id === s.id).x, false, s.id + ' no debe llevar ×');
    assert.equal(marcas.find((r) => r.id === PROPIA_INICIAL.id).x, true, 'la propia lleva ×');
    await tecla('Escape');
    await dormir(80);
    assert.equal((await estado()).menu, false, 'Escape no cerró el menú');
    assert.equal((await estado()).phase, 'choose', 'Escape cerró el panel');
  });

  for (const s of [...SERIE, PROPIA_INICIAL]) {
    await prueba('menú: elegir «' + s.name + '» (' + s.id + ') y que sobreviva cerrar/reabrir', async () => {
      await elegirMenu(s);
      await sobrevive(s, 'menú «' + s.name + '»');
    });
  }

  await prueba('modal: crear «prueba mia», queda elegida y sobrevive cerrar/reabrir', async () => {
    await abrir();
    await clic('#prCard [data-propia]');
    await hasta(() => ev('document.getElementById("tlPropia").classList.contains("open") && !!document.querySelector("#tlPropia [data-new]")'), 4000, 'abre Estrategia propia');
    await clic('#tlPropia [data-new]');
    await dormir(80);
    await clic('#tlPropia [data-name]');
    await cdp('Input.insertText', { text: 'prueba mia' });
    await hasta(() => ev('(document.querySelector("#tlPropia [data-name]")||{}).value==="prueba mia"'), 2000, 'el nombre quedó escrito');
    const antes = await ev('window.__selPosts.filter(p=>p.url==="/api/estrategias-propias"&&p.method==="POST").length');
    await clic('#tlPropia [data-save]');
    await hasta(async () => {
      const st = await estado();
      return st.phase === 'choose' && st.lab === '✦ prueba mia' && typeof st.ls === 'string' && st.ls.startsWith('propia-') && st.ls !== PROPIA_INICIAL.id;
    }, 5000, 'guardar no dejó elegida «prueba mia» (' + JSON.stringify(await estado()) + ')');
    const posts = await ev('window.__selPosts.filter(p=>p.url==="/api/estrategias-propias"&&p.method==="POST")');
    assert.equal(posts.length, antes + 1, 'Guardar no hizo POST');
    assert.equal(posts[posts.length - 1].body.name, 'prueba mia');
    assert.equal(posts[posts.length - 1].body.id, undefined, 'Nueva no debe reutilizar el id de otra');
    const creada = { id: (await estado()).ls, name: 'prueba mia', propia: true };
    await clic('#tlPropia .x');
    await hasta(() => ev('!document.getElementById("tlPropia").classList.contains("open")'), 2000, 'cerrar el modal');
    assert.equal((await estado()).phase, 'choose', 'cerrar el modal cerró el panel');
    await sobrevive(creada, 'modal crear');
  });

  await prueba('menú: la propia recién creada también se elige desde el desplegable', async () => {
    await abrir();
    const id = await ev('localStorage.getItem("tl_estrategia")');
    assert.ok(id && id.startsWith('propia-') && id !== PROPIA_INICIAL.id, 'no quedó el id de prueba mia');
    const creada = { id, name: 'prueba mia', propia: true };
    await elegirMenu(SERIE[0]);
    await elegirMenu(creada);
    await sobrevive(creada, 'menú propia creada');
  });

  await prueba('modal: la lista elige «prueba» y «prueba mia», y sobrevive cerrar/reabrir', async () => {
    await abrir();
    await clic('#prCard [data-propia]');
    await hasta(() => ev('document.querySelectorAll("#tlPropia [data-list] button.use").length>=2'), 4000, 'la lista del modal');
    await clic('#tlPropia [data-list] button.use', 'prueba ·');
    await hasta(async () => (await estado()).ls === PROPIA_INICIAL.id && (await estado()).lab === '✦ prueba', 4000, 'la lista no eligió «prueba» (' + JSON.stringify(await estado()) + ')');
    assert.equal((await estado()).phase, 'choose');
    const aviso = (await estado()).msg;
    if (aviso) assert.match(aviso, /Quedó elegida/, 'el modal dijo «' + aviso + '»');
    await clic('#tlPropia .x');
    await sobrevive(PROPIA_INICIAL, 'lista «prueba»');
    await abrir();
    await clic('#prCard [data-propia]');
    await hasta(() => ev('document.querySelectorAll("#tlPropia [data-list] button.use").length>=1'), 4000, 'reabre la lista');
    await clic('#tlPropia [data-list] button.use', 'prueba mia');
    await hasta(async () => (await estado()).lab === '✦ prueba mia', 4000, 'la lista no eligió «prueba mia»');
    const creada = { id: (await estado()).ls, name: 'prueba mia', propia: true };
    assert.ok(creada.id.startsWith('propia-') && creada.id !== PROPIA_INICIAL.id);
    await clic('#tlPropia .x');
    await sobrevive(creada, 'lista «prueba mia»');
  });

  await prueba('teclado: Escape cierra, ArrowDown/Enter abren, las flechas mueven el resalte y Enter/Espacio eligen por el mismo click', async () => {
    const base = SERIE[0];
    await elegirMenu(base);
    await clic('#prCard .strdd-btn');
    await hasta(() => ev('!!(document.getElementById("tlStrDropMenu")&&!document.getElementById("tlStrDropMenu").hidden)'), 2000, 'el clic abre el menú');
    assert.equal(await ev('document.activeElement&&document.activeElement.classList.contains("strdd-btn")'), true, 'el disparador no quedó enfocado');
    const ls0 = (await estado()).ls;
    await tecla('Escape');
    await dormir(80);
    assert.equal((await estado()).menu, false, 'Escape no cerró');
    assert.equal((await estado()).phase, 'choose', 'Escape cerró el panel');
    assert.equal((await estado()).ls, ls0, 'Escape cambió la estrategia');
    await tecla('Enter');
    await hasta(() => ev('!!(document.getElementById("tlStrDropMenu")&&!document.getElementById("tlStrDropMenu").hidden)'), 2000, 'Enter en el disparador no abre');
    await tecla('Escape');
    await dormir(60);
    await tecla('ArrowDown');
    await hasta(() => ev('!!(document.getElementById("tlStrDropMenu")&&!document.getElementById("tlStrDropMenu").hidden)'), 2000, 'ArrowDown en el disparador no abre');
    const marca = () => ev('(()=>{const r=document.querySelector("#tlStrDropMenu .strdd-row.on");return r&&r.getAttribute("data-id")})()');
    assert.equal(await marca(), base.id, 'al abrir, el resalte no está en la estrategia actual');
    await tecla('ArrowDown');
    await dormir(40);
    assert.equal(await marca(), SERIE[1].id, 'ArrowDown no pasó el resalte a la siguiente');
    await tecla('ArrowUp');
    await dormir(40);
    assert.equal(await marca(), base.id, 'ArrowUp no devolvió el resalte');
    await tecla('ArrowDown');
    await dormir(40);
    await tecla('Enter');
    await dormir(200);
    await assertElegida(SERIE[1], 'Enter del teclado');
    await clic('#prCard .strdd-btn');
    await tecla('Escape');
    await dormir(40);
    await tecla('ArrowDown');
    await hasta(() => marca(), 2000, 'reabre con ArrowDown');
    await tecla('ArrowDown');
    await dormir(30);
    await tecla('ArrowDown');
    await dormir(30);
    assert.equal(await marca(), SERIE[3].id, 'desde la estrategia elegida, dos flechas no llegaron a Fast Breakeven');
    await tecla(' ');
    await dormir(200);
    await assertElegida(SERIE[3], 'Espacio del teclado');
    await sobrevive(SERIE[3], 'teclado');
  });

  async function prepararPropia() {
    await ev('window.__selRestaurar()');
    await ev('window.__tlReloadStrats&&window.__tlReloadStrats()');
    await menuAbierto();
    await hasta(async () => {
      const ids = await ev('(()=>{const m=document.getElementById("tlStrDropMenu");if(!m||m.hidden)return "";return [...m.querySelectorAll("[data-id]")].map(r=>r.getAttribute("data-id")).join(",")})()');
      return String(ids).includes(PROPIA_INICIAL.id);
    }, 8000, 'la propia no volvió al menú');
    await tecla('Escape');
  }
  async function elegirRapido(s) {
    await menuAbierto();
    await clic('#tlStrDropMenu [data-id="' + s.id + '"] [data-pick]');
    await hasta(async () => {
      const st = await estado();
      return st.phase === 'choose' && st.ls === s.id && st.lab === etiqueta(s);
    }, 4000, 'no quedó elegida ' + s.name);
  }
  async function fotoPanel() {
    return ev(`(()=>{
      const b=document.querySelector("#prCard .strdd-btn");
      if(b)b.dataset.tlMarca="1";
      const q=document.querySelector("#prCard input[data-q]");
      const a=document.querySelector("#prCard [data-acc]");
      const pr=window.__prueba&&window.__prueba();
      return {phase:pr&&pr.phase, qty:q&&q.value, acc:a&&a.value, ls:localStorage.getItem("tl_estrategia"), lab:(document.querySelector("#prCard .strdd-lab")||{}).textContent};
    })()`);
  }
  async function assertSoloBorro(antes, id, opts) {
    await hasta(async () => {
      const st = await estado();
      if (st.phase !== antes.phase || st.card !== 'block') return false;
      if (opts.menu) {
        const sigue = await ev('!!document.querySelector(' + JSON.stringify('#tlStrDropMenu [data-id="' + id + '"]') + ')');
        if (sigue || !st.menu) return false;
      }
      if (opts.modal) {
        if (!st.propia) return false;
        const sigue = await ev('[...document.querySelectorAll("#tlPropia [data-list] button.use")].some(b=>(b.textContent||"").includes(' + JSON.stringify(PROPIA_INICIAL.name + ' ·') + '))');
        if (sigue) return false;
      }
      if (opts.elegida) return st.ls === 'evaluacion-simple' && st.lab === 'Evaluación';
      return st.ls === antes.ls && st.lab === antes.lab;
    }, 4000, 'la × no terminó de quitar la propia');
    const st = await estado();
    assert.equal(st.phase, antes.phase, 'la × cambió la fase del panel');
    assert.equal(st.card, 'block', 'la × cerró la tarjeta');
    assert.equal(await ev('(document.querySelector("#prCard .strdd-btn")||{}).dataset.tlMarca'), '1', 'la × rearmó la tarjeta');
    const ahora = await ev(`(()=>{
      const q=document.querySelector("#prCard input[data-q]");
      const a=document.querySelector("#prCard [data-acc]");
      return {qty:q&&q.value, acc:a&&a.value, ls:localStorage.getItem("tl_estrategia"), lab:(document.querySelector("#prCard .strdd-lab")||{}).textContent};
    })()`);
    assert.equal(ahora.qty, antes.qty, 'la × cambió la cantidad');
    assert.equal(ahora.acc, antes.acc, 'la × cambió la cuenta');
    if (opts.elegida) {
      assert.equal(ahora.ls, 'evaluacion-simple', 'localStorage no pasó a Evaluación');
      assert.equal(ahora.lab, 'Evaluación', 'la etiqueta no volvió a Evaluación');
    } else {
      assert.equal(ahora.ls, antes.ls, 'localStorage cambió al borrar una que no estaba elegida');
      assert.equal(ahora.lab, antes.lab, 'la etiqueta cambió al borrar una que no estaba elegida');
    }
    if (opts.menu) {
      assert.equal(st.menu, true, 'la × cerró el menú');
      assert.equal(await ev('!!document.querySelector(' + JSON.stringify('#tlStrDropMenu [data-id="' + id + '"]') + ')'), false, 'la propia sigue en el menú');
      assert.equal(await ev('!!document.querySelector(' + JSON.stringify('#tlStrDropMenu [data-id="evaluacion-simple"]') + ')'), true, 'se quitó Evaluación del menú');
    }
    if (opts.modal) {
      assert.equal(st.propia, true, 'la × cerró el modal');
      const sigue = await ev('[...document.querySelectorAll("#tlPropia [data-list] button.use")].some(b=>(b.textContent||"").includes(' + JSON.stringify(PROPIA_INICIAL.name + ' ·') + '))');
      assert.equal(sigue, false, 'la propia sigue en la lista del modal');
    }
  }

  await prueba('la × borra la propia elegida, el panel sigue abierto y queda Evaluación', async () => {
    await elegirMenu(PROPIA_INICIAL);
    await menuAbierto();
    const antes = await fotoPanel();
    const nErr = errores.length;
    const nAntes = await ev('window.__selPosts.filter(p=>p.method==="DELETE").length');
    await clic('#tlStrDropMenu [data-id="' + PROPIA_INICIAL.id + '"] [data-del]');
    await hasta(async () => (await ev('window.__selPosts.filter(p=>p.method==="DELETE").length')) > nAntes, 4000, 'la × no llamó a borrar');
    await assertSoloBorro(antes, PROPIA_INICIAL.id, { elegida: true, menu: true });
    assert.equal(errores.length, nErr, 'la × dejó un error de JavaScript');
    const ids = await menuAbierto();
    assert.equal(ids.includes(PROPIA_INICIAL.id), false, 'la propia borrada sigue en el menú');
    assert.equal(ids.includes('dos-disparos'), true, 'se borró una de serie');
    await tecla('Escape');
  });

  await prueba('la × del modal borra la propia elegida y deja el panel como estaba', async () => {
    await prepararPropia();
    await elegirRapido(PROPIA_INICIAL);
    await clic('#prCard [data-propia]');
    await hasta(() => ev('!!document.querySelector(' + JSON.stringify('#tlPropia button.del[aria-label="Borrar «' + PROPIA_INICIAL.name + '»"]') + ')'), 8000, 'la lista del modal no mostró la ×');
    const antes = await fotoPanel();
    const nErr = errores.length;
    const nAntes = await ev('window.__selPosts.filter(p=>p.method==="DELETE").length');
    await clic('#tlPropia button.del[aria-label="Borrar «' + PROPIA_INICIAL.name + '»"]');
    await hasta(async () => (await ev('window.__selPosts.filter(p=>p.method==="DELETE").length')) > nAntes, 4000, 'la × del modal no llamó a borrar');
    await assertSoloBorro(antes, PROPIA_INICIAL.id, { elegida: true, modal: true });
    assert.equal(errores.length, nErr, 'la × del modal dejó un error de JavaScript');
    await ev('window.__tlPropia&&window.__tlPropia.close()');
  });

  await prueba('la × del menú, 30 veces, solo quita la propia elegida', async () => {
    for (let i = 1; i <= 30; i++) {
      await prepararPropia();
      await elegirRapido(PROPIA_INICIAL);
      await menuAbierto();
      const antes = await fotoPanel();
      const nErr = errores.length;
      const nAntes = await ev('window.__selPosts.filter(p=>p.method==="DELETE").length');
      await clic('#tlStrDropMenu [data-id="' + PROPIA_INICIAL.id + '"] [data-del]');
      await hasta(async () => (await ev('window.__selPosts.filter(p=>p.method==="DELETE").length')) > nAntes, 4000, 'vuelta ' + i + ': la × no llamó a borrar');
      await assertSoloBorro(antes, PROPIA_INICIAL.id, { elegida: true, menu: true });
      assert.equal(errores.length, nErr, 'vuelta ' + i + ': error de JavaScript');
      await tecla('Escape');
    }
  });

  await prueba('la × del modal, 30 veces, solo quita la propia elegida', async () => {
    for (let i = 1; i <= 30; i++) {
      await prepararPropia();
      await elegirRapido(PROPIA_INICIAL);
      await clic('#prCard [data-propia]');
      await hasta(() => ev('!!document.querySelector(' + JSON.stringify('#tlPropia button.del[aria-label="Borrar «' + PROPIA_INICIAL.name + '»"]') + ')'), 8000, 'vuelta ' + i + ': sin × en el modal');
      const antes = await fotoPanel();
      const nErr = errores.length;
      const nAntes = await ev('window.__selPosts.filter(p=>p.method==="DELETE").length');
      await clic('#tlPropia button.del[aria-label="Borrar «' + PROPIA_INICIAL.name + '»"]');
      await hasta(async () => (await ev('window.__selPosts.filter(p=>p.method==="DELETE").length')) > nAntes, 4000, 'vuelta ' + i + ': la × del modal no llamó a borrar');
      await assertSoloBorro(antes, PROPIA_INICIAL.id, { elegida: true, modal: true });
      assert.equal(errores.length, nErr, 'vuelta ' + i + ': error de JavaScript en el modal');
      await ev('window.__tlPropia&&window.__tlPropia.close()');
    }
  });

  await prueba('la × de una propia que no está elegida no toca la selección ni el panel', async () => {
    await prepararPropia();
    await elegirRapido(SERIE[0]);
    await menuAbierto();
    const antes = await fotoPanel();
    const nErr = errores.length;
    const nAntes = await ev('window.__selPosts.filter(p=>p.method==="DELETE").length');
    await clic('#tlStrDropMenu [data-id="' + PROPIA_INICIAL.id + '"] [data-del]');
    await hasta(async () => (await ev('window.__selPosts.filter(p=>p.method==="DELETE").length')) > nAntes, 4000, 'la × no llamó a borrar');
    await assertSoloBorro(antes, PROPIA_INICIAL.id, { elegida: false, menu: true });
    assert.equal(errores.length, nErr, 'error de JavaScript');
    await prepararPropia();
    await clic('#prCard [data-propia]');
    await hasta(() => ev('!!document.querySelector(' + JSON.stringify('#tlPropia button.del[aria-label="Borrar «' + PROPIA_INICIAL.name + '»"]') + ')'), 8000, 'sin × en el modal');
    const antesM = await fotoPanel();
    const nErrM = errores.length;
    const nAntesM = await ev('window.__selPosts.filter(p=>p.method==="DELETE").length');
    await clic('#tlPropia button.del[aria-label="Borrar «' + PROPIA_INICIAL.name + '»"]');
    await hasta(async () => (await ev('window.__selPosts.filter(p=>p.method==="DELETE").length')) > nAntesM, 4000, 'la × del modal no llamó a borrar');
    await assertSoloBorro(antesM, PROPIA_INICIAL.id, { elegida: false, modal: true });
    assert.equal(errores.length, nErrM, 'error de JavaScript en el modal');
    await ev('window.__tlPropia&&window.__tlPropia.close()');
  });

  await prueba('el selector de cuenta cambia de Paper Uno a Paper Dos', async () => {
    await abrir();
    assert.match(await ev('document.querySelector("#prCard [data-acc]").selectedOptions[0].textContent'), /Paper Uno/);
    await clic('#prCard [data-acc]');
    await tecla('ArrowDown');
    await tecla('Enter');
    await dormir(200);
    const txt = await ev('document.querySelector("#prCard [data-acc]").selectedOptions[0].textContent');
    assert.match(txt, /Paper Dos/, 'la cuenta no cambió (' + txt + ')');
    assert.equal((await estado()).phase, 'choose', 'cambiar de cuenta cerró el panel');
  });

  await prueba('el deslizador de contratos cambia la cantidad', async () => {
    await abrir();
    const antes = await ev('+document.querySelector("#prCard input[data-q]").value');
    const p = await ev(`(()=>{const r=document.querySelector("#prCard input[data-q]");const b=r.getBoundingClientRect();return {x0:Math.round(b.left+12),x1:Math.round(b.right-12),y:Math.round(b.top+b.height/2),max:+r.max}})()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x0, y: p.y });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x0, y: p.y, button: 'left', clickCount: 1, buttons: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x1, y: p.y, button: 'left', buttons: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x1, y: p.y, button: 'left', clickCount: 1, buttons: 0 });
    await dormir(150);
    const ahora = await ev('(()=>{const r=document.querySelector("#prCard input[data-q]");return {val:+r.value,txt:document.querySelector("#prCard [data-qn]").textContent}})()');
    if (ahora.val === antes) {
      await clic('#prCard input[data-q]');
      for (let i = 0; i < 4; i++) await tecla('ArrowRight');
      await dormir(80);
    }
    const fin = await ev('(()=>{const r=document.querySelector("#prCard input[data-q]");return {val:+r.value,txt:document.querySelector("#prCard [data-qn]").textContent}})()');
    assert.notEqual(fin.val, antes, 'el deslizador no movió la cantidad (seguía en ' + antes + ')');
    assert.equal(fin.txt, String(fin.val));
    assert.ok(fin.val >= 1 && fin.val <= p.max);
    assert.equal((await estado()).phase, 'choose');
  });

  await prueba('BUY y SELL mandan la estrategia elegida y no cierran por un clic de fuera', async () => {
    const s = SERIE[2];
    await elegirMenu(s);
    async function ladoListo(side) {
      const t0 = Date.now();
      let diag = '';
      while (Date.now() - t0 < 8000) {
        diag = await ev(`(()=>{const b=document.querySelector("#prCard [data-s=${side}]");const pr=window.__prueba&&window.__prueba();return JSON.stringify({phase:pr&&pr.phase,hay:!!b,off:b?!!b.disabled:null,qty:(document.querySelector("#prCard input[data-q]")||{}).value});})()`);
        const d = JSON.parse(diag);
        if (d.hay && d.off === false && d.phase === 'choose') return;
        if (d.phase !== 'choose') { try { await abrir(); } catch (e) {} }
        await dormir(200);
      }
      throw new Error('botón ' + side + ' no quedó activo ' + diag);
    }
    await ladoListo('long');
    const n0 = await ev('window.__selPosts.filter(p=>p.url==="/api/colchon/start").length');
    await clic('#prCard [data-s="long"]');
    await hasta(async () => (await ev('window.__selPosts.filter(p=>p.url==="/api/colchon/start").length')) > n0, 3000, 'BUY no mandó /api/colchon/start');
    const buy = await ev('window.__selPosts.filter(p=>p.url==="/api/colchon/start").slice(-1)[0]');
    assert.equal(buy.body.side, 'long');
    assert.equal(buy.body.strategyId, s.id);
    assert.equal(buy.body.symbol, 'MNQ');
    await abrir();
    await ladoListo('short');
    await clic('#prCard [data-s="short"]');
    await hasta(async () => (await ev('window.__selPosts.filter(p=>p.url==="/api/colchon/start"&&p.body&&p.body.side==="short").length')) >= 1, 3000, 'SELL no mandó');
    const sell = await ev('window.__selPosts.filter(p=>p.url==="/api/colchon/start"&&p.body&&p.body.side==="short").slice(-1)[0]');
    assert.equal(sell.body.strategyId, s.id);
    assert.equal(sell.body.symbol, 'MNQ');
  });

  await prueba('Ajustar a último Profito se activa al soltar el tirador al final', async () => {
    // Un BUY rechazado deja el panel en «Bloqueado» unos segundos. Se recarga la
    // página, como quien vuelve a abrir la granja, y se ajusta desde el panel limpio.
    await cdp('Page.navigate', { url: pathToFileURL(htmlPath).href });
    await hasta(() => ev('!!document.getElementById("botToggle") && getComputedStyle(document.getElementById("fatal")).display==="none"'), 60000, 'recarga para Ajustar');
    await abrir();
    const demo = await ev('!!document.querySelector("#prCard [data-ajp-demo]")');
    if (demo) {
      await clic('#prCard [data-ajp-demo]');
      await dormir(150);
    }
    await hasta(() => ev('!document.querySelector("#prCard [data-ajp]").classList.contains("off")'), 3000, 'el tirador sigue bloqueado');
    const k = await ev(`(()=>{const n=document.querySelector("#prCard [data-ajp-knob]");const t=document.querySelector("#prCard .ajp-track");const a=n.getBoundingClientRect(),b=t.getBoundingClientRect();return {x:Math.round(a.left+a.width/2),y:Math.round(a.top+a.height/2),dx:Math.round(b.right-a.right-2)}})()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: k.x, y: k.y });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: k.x, y: k.y, button: 'left', clickCount: 1, buttons: 1 });
    const pasos = 6;
    for (let i = 1; i <= pasos; i++) {
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: k.x + Math.round(k.dx * i / pasos), y: k.y, button: 'left', buttons: 1 });
      await dormir(30);
    }
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: k.x + k.dx, y: k.y, button: 'left', clickCount: 1, buttons: 0 });
    await dormir(200);
    const aj = await ev('(()=>{const r=document.querySelector("#prCard [data-ajp]");return {on:r.classList.contains("on"),now:r.getAttribute("aria-valuenow"),txt:r.querySelector(".ajp-shimmer").textContent}})()');
    assert.equal(aj.on, true, 'no quedó activo ' + JSON.stringify(aj));
    assert.equal(aj.now, '1');
    assert.equal(aj.txt, 'Activo');
    assert.equal((await estado()).phase, 'choose');
  });

  // Panel de la operación abierta: los botones que 0.13.17 volvió a conectar.
  await prueba('Agregar/Promediar: +1 +2 +5 +10, Cancelar, Aceptar, Ver detalle y Cerrar operación', async () => {
    const demo = path.join(tmp, 'demo.html');
    fs.writeFileSync(demo, buildDemo(fs.readFileSync(htmlPath, 'utf8')));
    await cdp('Page.navigate', { url: pathToFileURL(demo).href });
    await hasta(() => ev('!!document.querySelector("#prLive [data-add]") && getComputedStyle(document.getElementById("prLive")).display!=="none"'), 60000, 'panel de la operación');
    assert.equal(await ev('getComputedStyle(document.getElementById("fatal")).display'), 'none');
    async function clicHasta(sel, cumple, que) {
      for (let i = 1; i <= 3; i++) {
        await clic(sel);
        const t0 = Date.now();
        while (Date.now() - t0 < 700) { if (await ev(cumple)) return; await dormir(50); }
      }
      throw new Error('El clic en ' + sel + ' no hizo nada: ' + que);
    }
    await clicHasta('#prLive [data-add]', 'window.__tlAddOpen===true && document.querySelectorAll("#prLive [data-q]").length>0', 'abrir');
    assert.deepEqual(await ev('[...document.querySelectorAll("#prLive [data-q]")].map(b=>+b.dataset.q)'), [1, 2, 5, 10]);
    for (const q of [1, 2, 5, 10]) {
      await clicHasta('#prLive [data-q="' + q + '"]', 'document.querySelector("#prLive [data-q=\\"' + q + '\\"]").classList.contains("on")', '+' + q);
    }
    const antes = await ev('window.__demo.statusCalls');
    await hasta(async () => (await ev('window.__demo.statusCalls')) >= antes + 2, 15000, 'redibujos');
    assert.equal(await ev('document.querySelector("#prLive [data-q=\\"10\\"]").classList.contains("on")'), true, '+10 no sobrevivió al redibujo');
    await clicHasta('#prLive [data-addx]', 'window.__tlAddOpen===false', 'Cancelar');
    await clicHasta('#prLive [data-add]', 'window.__tlAddOpen===true', 'reabrir');
    await clicHasta('#prLive [data-q="5"]', 'document.querySelector("#prLive [data-q=\\"5\\"]").classList.contains("on")', '+5');
    await clicHasta('#prLive [data-addgo]', 'window.__demo.posts.some(p=>p.url==="/api/colchon/add")', 'Aceptar');
    const adds = await ev('window.__demo.posts.filter(p=>p.url==="/api/colchon/add")');
    assert.deepEqual(adds, [{ url: '/api/colchon/add', body: { addQty: 5 } }]);
    await clicHasta('#prLive [data-add]', 'window.__tlAddOpen===true', 'reabrir detalle');
    await clicHasta('#prLive details[data-tradedetail] summary', 'document.querySelector("#prLive details[data-tradedetail]").open===true', 'Ver detalle');
    const ticks = await ev('window.__demo.statusCalls');
    await hasta(async () => (await ev('window.__demo.statusCalls')) >= ticks + 2, 15000, 'redibujos del detalle');
    assert.equal(await ev('document.querySelector("#prLive details[data-tradedetail]").open'), true);
    await clicHasta('#prLive [data-addx]', 'window.__tlAddOpen===false', 'cerrar detalle');
    await clicHasta('#prLive [data-stop]', 'window.__demo.posts.some(p=>p.url==="/api/colchon/stop")', 'Cerrar operación');
    const stops = await ev('window.__demo.posts.filter(p=>p.url==="/api/colchon/stop")');
    assert.deepEqual(stops, [{ url: '/api/colchon/stop', body: { flatten: true } }]);
  });

  await prueba('el refresco de cuentas no cierra el menú ni se come el clic de la ×', async () => {
    await cdp('Page.navigate', { url: pathToFileURL(htmlPath).href + '#acelera-refresco' });
    await hasta(() => ev('!!document.getElementById("botToggle") && !!window.__prueba && !!window.__tlPropia'), 120000, 'la página del refresco');
    await elegirMenu(PROPIA_INICIAL);
    await menuAbierto();
    let cierres = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 1600) {
      const abierto = await ev('!!(document.getElementById("tlStrDropMenu")&&!document.getElementById("tlStrDropMenu").hidden&&document.querySelector(' + JSON.stringify('#tlStrDropMenu [data-id="' + PROPIA_INICIAL.id + '"] [data-del]') + '))');
      if (!abierto) cierres++;
      await dormir(40);
    }
    assert.equal(cierres, 0, 'el refresco de cuentas cerró el menú mientras estaba abierto');
    const nAntes = await ev('window.__selPosts.filter(p=>p.method==="DELETE").length');
    await clic('#tlStrDropMenu [data-id="' + PROPIA_INICIAL.id + '"] [data-del]');
    await hasta(async () => (await ev('window.__selPosts.filter(p=>p.method==="DELETE").length')) > nAntes, 4000, 'la × no llamó a borrar durante el refresco');
    await hasta(async () => {
      const st = await estado();
      return st.phase === 'choose' && st.lab === 'Evaluación';
    }, 4000, 'al borrar durante el refresco no quedó Evaluación');
  });

  if (errores.length) throw new Error('errores de JavaScript:\n' + errores.join('\n'));
  paso('ningún error de JavaScript durante la prueba');
} catch (e) {
  fallos.push('corte: ' + (e && e.message || e));
  console.error('estrategia-selector CORTE: ' + (e && e.stack || e));
  if (errores.length) console.error('errores de la página:\n' + errores.join('\n'));
} finally {
  try { ws.close(); } catch (e) {}
  proc.kill();
  await dormir(200);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
}

console.log('--- resumen estrategia-selector: ' + resultados.length + ' ok, ' + fallos.length + ' fallos ---');
for (const f of fallos) console.log('  FALLÓ ' + f);
if (fallos.length) process.exit(1);
console.log('estrategia-selector ok');

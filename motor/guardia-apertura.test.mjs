// Un BUY no deja una posición sola, y el cambio de cuenta no depende de la ventana.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acctGuard, apiDriver, createColchon, js } from './colchon.mjs';
import { armarStatus } from './descargar-logs.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function hasta(fn, ms, que) {
  const t0 = Date.now();
  let last;
  for (;;) {
    last = await fn();
    if (last) return last;
    if (Date.now() - t0 > ms) throw new Error('Tiempo agotado: ' + que);
    await sleep(25);
  }
}

function leer(dir) {
  const log = fs.existsSync(path.join(dir, 'colchon.log')) ? fs.readFileSync(path.join(dir, 'colchon.log'), 'utf8') : '';
  const evPath = path.join(dir, 'colchon-eventos.jsonl');
  const jsonl = fs.existsSync(evPath)
    ? fs.readFileSync(evPath, 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x))
    : [];
  let status = null;
  const st = path.join(dir, 'status.json');
  if (fs.existsSync(st)) status = JSON.parse(fs.readFileSync(st, 'utf8'));
  return { log, jsonl, status };
}

function rechazoDe(dir, paso) {
  const b = leer(dir);
  const evs = b.jsonl.filter((e) => e.type === 'rechazo' && e.paso === paso);
  assert.ok(evs.length >= 1, 'falta el evento ' + paso + ' en colchon-eventos.jsonl');
  assert.match(b.log, new RegExp('RECHAZO \\[' + paso + '\\]'));
  assert.ok(b.status && b.status.ultimoRechazo, 'status.json sin ultimoRechazo');
  assert.equal(b.status.ultimoRechazo.paso, undefined, 'status.json no guarda el paso');
  assert.match(b.status.ultimoRechazo.hora, /ET$/);
  const zip = armarStatus({ ultimoRechazo: b.status.ultimoRechazo });
  assert.deepEqual(zip.ultimoRechazo, b.status.ultimoRechazo);
  return { ...b, ev: evs[evs.length - 1] };
}

function motor(drv, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guardia-'));
  const k = createColchon(drv, {
    pollMs: 30,
    logFile: path.join(dir, 'colchon.log'),
    ignoreClock: true,
    noTicks: true,
    flatConfirm: { reads: 1, ms: 0 },
    reintentoMs: 10,
    cierrePausaMs: 5,
    stopEsperaMs: 2000,
    realAllowFile: path.join(dir, 'no-allow.json'),
    ...extra,
  });
  return { k, dir };
}

const pedido = { side: 'long', symbol: 'MNQ', qty: 1, accountId: '1', accountName: 'Paper Trading', strategyId: 'evaluacion-simple', tClick: 1 };

function base(over = {}) {
  const d = {
    prepN: 0,
    opens: 0,
    flats: 0,
    pos: { qty: 1, entry: 21000, price: 21000, side: 'long' },
    async preparar(id, name) {
      d.prepN++;
      return { accountId: String(id || '1'), name: name || 'Paper Trading', broker: 'Paper', brokerId: 'paper', tradeSymbol: 'MNQH6' };
    },
    async openBracket() { d.opens++; return 'ok market 1'; },
    async position() { return d.pos; },
    async flatten() { d.flats++; d.pos = null; return 'ok'; },
    async cancelBrackets() { return 'ok'; },
    async stop() { return null; },
    async working() { return []; },
    async cotizacion() { return { bid: 21000, ask: 21000.25, last: 21000, leido: Date.now() }; },
    async modifyStop() { return { verified: null, method: 'api' }; },
    async account() { return { name: 'Paper Trading', broker: 'Paper' }; },
    async accountId() { return '1'; },
  };
  return Object.assign(d, over);
}

async function con(drv, extra, fn) {
  acctGuard.testActive = false;
  const box = motor(drv, extra);
  try { await fn(box, drv); }
  finally {
    try { if (drv.soltar) drv.soltar(); } catch {}
    try { await Promise.race([box.k.stop({ flatten: false }), sleep(4000)]); } catch {}
    acctGuard.testActive = false;
  }
}

function tvFalsa({ fg = false, cur0 = '2', posiciones = [], ordenes = [], demora = 30, ignorar = 0, nombres, botonFijo, botonTarda = 0, domPegado = false } = {}) {
  const accs = nombres || [{ id: '1', name: 'Paper Trading', type: 'demo' }, { id: '2', name: 'Paper Dos', type: 'demo' }];
  let cur = cur0;
  let llamadas = 0;
  let botonLibre = !botonFijo && !botonTarda;
  const ab = {
    _brokerMetainfo: { id: 'paper', title: 'Paper' },
    llamadas: () => llamadas,
    currentAccount: () => cur,
    async accountsMetainfo() { return accs.map((a) => ({ ...a })); },
    setCurrentAccount(id) {
      llamadas++;
      if (llamadas <= ignorar) return;
      const aplicar = () => { cur = String(id); };
      if (demora > 0) setTimeout(aplicar, demora);
      else aplicar();
      if (botonTarda > 0) setTimeout(() => { botonLibre = true; }, botonTarda);
    },
    async positions() { return posiciones.map((p) => ({ ...p })); },
    async orders() { return []; },
    async symbolInfo(sy) { return { name: sy }; },
  };
  const nombreDe = (id) => (accs.find((a) => a.id === id) || {}).name || '';
  const nombreVisible = () => (domPegado ? nombreDe(cur0) : nombreDe(cur));
  const etiquetaBoton = () => (botonFijo && !botonLibre ? botonFijo : nombreVisible());
  const trading = { activeBroker: () => ab, _ordersService: { activeOrders: () => ordenes } };
  const serie = {
    symbol: () => 'CME_MINI:MNQ1!',
    symbolInfo: () => ({ front_contract: 'MNQH6' }),
    quotes: () => ({ bid: 21000, ask: 21000.25, last: 21000 }),
    bars: () => ({ last: () => ({ value: [0, 0, 0, 0, 21000] }) }),
  };
  const win = {
    TradingView: { bottomWidgetBar: { _widgetControllers: new Map([['paper_trading', { _trading: trading }]]) } },
    TradingViewApi: {
      _activeChartWidgetWV: {
        value: () => ({
          symbol: () => 'CME_MINI:MNQ1!',
          _chartWidget: { model: () => ({ mainSeries: () => serie }) },
        }),
      },
    },
  };
  const doc = {
    get hidden() { return !fg; },
    get visibilityState() { return fg ? 'visible' : 'hidden'; },
    hasFocus: () => fg,
    querySelector: (s) => /accountName|account-name|accountSelector|account-selector|accountControl|account-control/.test(s) ? { get innerText() { return nombreVisible(); } } : null,
    querySelectorAll(s) {
      if (/buySell|sideControl|orderTicket|orderWidget|orderPanel|side-control/.test(s)) return [{ get innerText() { return 'Buy\n' + etiquetaBoton(); } }];
      if (/accountName|account-name|accountSelector|account-selector|accountControl|account-control|data-name="account"/.test(s)) {
        const n = this.querySelector(s);
        return n ? [n] : [];
      }
      return [];
    },
  };
  const evaluate = async (expr) => new Function('window', 'document', 'performance', 'return (' + expr + ')')(win, doc, performance);
  return { evaluate, cuenta: () => cur, llamadas: () => llamadas };
}

{
  const html = fs.readFileSync(path.join(aqui, 'Granja-de-Cuentas-v2.html'), 'utf8');
  const src = fs.readFileSync(path.join(aqui, 'colchon.mjs'), 'utf8');
  assert.doesNotMatch(html, /NO VEO EL STOP/);
  assert.doesNotMatch(src, /NO VEO EL STOP/);
  assert.match(html, /J\("\/api\/colchon\/stop",\{flatten:true\}\)/);
  assert.match(html, /esc\(motivo\)/);
  assert.match(html, /phase==="blocked"&&setPhase\("off"\),6000/);
  assert.doesNotMatch(html, /Confirmar cierre/);
  assert.match(src, /RECHAZO \[/);
  assert.match(src, /ultimoRechazo/);
  assert.doesNotMatch(js.preparar('1', 'Paper Trading', 'MNQ'), /return \{error:'TradingView está en primer plano/);
  assert.match(js.preparar('1', 'Paper Trading', 'MNQ'), /if\(id===want\)/);
  assert.doesNotMatch(js.preparar('1', 'Paper Trading', 'MNQ'), /id===want&&!ajena/);
  assert.match(js.switchAccount('1', 'Paper Trading'), /TradingView está en primer plano: no se cambia de cuenta/);
  const go = html.slice(html.indexOf('async function go(side)'), html.indexOf('function latHTML'));
  assert.match(go, /Elige una cuenta/);
  assert.match(go, /accountName:sa\.name/);
  assert.match(go, /tClick/);
  assert.match(go, /\/api\/colchon\/start/);
  assert.doesNotMatch(go, /\/api\/colchon\/check/);
  assert.match(html, /phase==="aviso"&&setPhase\("off"\),6000/);
  console.log('  ok  cableado, sin popup de stop, Bloqueado muestra el motivo');
}

await con(base(), {}, async ({ k, dir }, d) => {
  const r = await k.start(pedido);
  assert.equal(r.ok, true, r.err);
  await hasta(() => k.status().state === 'running', 2000, 'en curso');
  const r2 = await k.start(pedido);
  assert.equal(r2.enCurso, true);
  assert.equal(r2.err, 'Ya hay una operación en curso');
  const b = rechazoDe(dir, 'en-curso');
  assert.equal(b.status.ultimoRechazo.cuenta, 'Paper Trading');
  assert.equal(b.status.ultimoRechazo.motivo, 'Ya hay una operación en curso');
  assert.equal(k.status().state, 'running', 'el segundo BUY no tumba la operación');
  assert.equal(d.flats, 0);
  console.log('  ok  878 ya en curso queda anotado y no aplana');
});

await con(base({
  async preparar(id, name) {
    this.prepN++;
    await new Promise((r) => { this.soltar = r; });
    return { accountId: String(id || '1'), name: name || 'Paper Trading', broker: 'Paper', brokerId: 'paper', tradeSymbol: 'MNQH6' };
  },
}), {}, async ({ k, dir }, d) => {
  const p = k.start(pedido);
  await hasta(() => acctGuard.testActive === true, 2000, 'lectura');
  const r2 = await k.start({ ...pedido, accountName: 'Paper Dos' });
  assert.equal(r2.waitingLectura, true);
  assert.match(r2.err, /esperando lectura/);
  const b = rechazoDe(dir, 'lectura');
  assert.equal(b.ev.cuenta, 'Paper Dos');
  d.soltar();
  const r = await p;
  assert.equal(r.ok, true, r.err);
  console.log('  ok  879 esperando lectura queda anotado');
});

await con(base({ async preparar() { this.prepN++; throw new Error('no debía'); } }), {}, async ({ k, dir }, d) => {
  const r = await k.start({ side: 'long', symbol: 'MNQ', qty: 1, accountName: 'Paper Trading', accountId: '', tClick: 1 });
  assert.match(r.err, /Elige una cuenta/);
  assert.equal(d.prepN, 0);
  assert.equal(rechazoDe(dir, 'cuenta').status.ultimoRechazo.motivo, 'Elige una cuenta');
  const mala = await k.start({ ...pedido, strategyId: 'no-existe' });
  assert.match(mala.err, /Estrategia desconocida/);
  assert.match(leer(dir).log, /RECHAZO \[estrategia\]/);
  const lado = await k.start({ ...pedido, side: 'lado' });
  assert.match(lado.err, /Parámetros inválidos/);
  assert.match(leer(dir).log, /RECHAZO \[parametros\]/);
  const qty = await k.start({ ...pedido, qty: 99 });
  assert.match(qty.err, /Cantidad inválida/);
  assert.match(leer(dir).log, /RECHAZO \[cantidad\]/);
  assert.equal(d.prepN, 0);
  console.log('  ok  899 sin cuenta, estrategia, parámetros y cantidad');
});

await con(base({ async preparar() { this.prepN++; throw new Error('Cuenta no encontrada'); } }), {}, async ({ k, dir }, d) => {
  const r = await k.start(pedido);
  assert.match(r.err, /Cuenta no encontrada/);
  assert.equal(d.prepN, 1, 'un error permanente no se reintenta');
  const b = rechazoDe(dir, 'preparar');
  assert.equal(b.status.ultimoRechazo.cuenta, 'Paper Trading');
  assert.equal(b.status.ultimoRechazo.motivo, 'Cuenta no encontrada');
  assert.equal(b.ev.paso, 'preparar');
  assert.doesNotMatch(b.log, /reintento/);
  console.log('  ok  907 preparar permanente, una vez, en log, jsonl y status.json');
});

await con(base({
  async preparar() {
    this.prepN++;
    return { accountId: '1', name: '', brokerId: 'x', tradeSymbol: 'MNQH6' };
  },
}), {}, async ({ k, dir }) => {
  const r = await k.start({ ...pedido, accountName: '' });
  assert.match(r.err, /No veo la cuenta/);
  assert.equal(r.blocked, true);
  assert.equal(rechazoDe(dir, 'permiso').ev.motivo, r.err);
  console.log('  ok  914 sin nombre de cuenta');
});

await con(base({
  async preparar() {
    return { accountId: '2', name: 'Paper Trading', broker: 'Paper', brokerId: 'paper', tradeSymbol: 'MNQH6' };
  },
}), {}, async ({ k, dir }) => {
  const r = await k.start(pedido);
  assert.match(r.err, /La cuenta activa no es la elegida/);
  assert.equal(rechazoDe(dir, 'cuenta-activa').status.ultimoRechazo.motivo, r.err);
  console.log('  ok  915 la cuenta activa no es la elegida');
});

await con(base({
  async preparar(id, name) {
    this.prepN++;
    if (this.prepN < 3) throw new Error('Sin conexión con TradingView (CDP 9222): ECONNRESET');
    return { accountId: String(id || '1'), name: name || 'Paper Trading', broker: 'Paper', brokerId: 'paper', tradeSymbol: 'MNQH6' };
  },
}), {}, async ({ k, dir }, d) => {
  const r = await k.start(pedido);
  assert.equal(r.ok, true, r.err);
  assert.equal(d.prepN, 3);
  assert.equal(d.opens, 1);
  const log = leer(dir).log;
  assert.match(log, /reintento 1 de 2/);
  assert.match(log, /reintento 2 de 2/);
  assert.doesNotMatch(log, /RECHAZO \[preparar\]/);
  console.log('  ok  Sin conexión se reintenta dos veces y abre');
});

await con(base({
  async preparar() {
    this.prepN++;
    throw new Error('no se cambia de cuenta: 1 posición(es) y 0 orden(es) abiertas en la cuenta activa · TradingView en primer plano');
  },
}), {}, async ({ k, dir }, d) => {
  const r = await k.start(pedido);
  assert.match(r.err, /no se cambia de cuenta/);
  assert.equal(d.prepN, 1);
  assert.doesNotMatch(leer(dir).log, /reintento/);
  console.log('  ok  cuenta ocupada no se reintenta');
});

await con(base({
  async preparar(id, name) {
    this.prepN++;
    if (this.prepN < 2) throw new Error('no se cambia de cuenta: no pude leer posiciones/órdenes (timeout)');
    return { accountId: String(id || '1'), name: name || 'Paper Trading', broker: 'Paper', brokerId: 'paper', tradeSymbol: 'MNQH6' };
  },
}), {}, async ({ k }, d) => {
  const r = await k.start(pedido);
  assert.equal(r.ok, true, r.err);
  assert.equal(d.prepN, 2);
  console.log('  ok  no poder leer posiciones sí se reintenta');
});

{
  const tv = tvFalsa({ fg: true, cur0: '2' });
  await con(base({
    async preparar(id, name, sym) {
      this.prepN++;
      const r = await tv.evaluate(js.preparar(id, name, sym));
      if (!r || r.error) throw new Error((r && r.error) || 'No pude preparar');
      return r;
    },
    async accountId() { return tv.cuenta(); },
  }), {}, async ({ k, dir }, d) => {
    const r = await k.start(pedido);
    assert.equal(r.ok, true, r.err);
    assert.equal(tv.cuenta(), '1');
    assert.equal(d.prepN, 1);
    assert.equal(d.opens, 1);
    assert.match(leer(dir).log, /estaba en primer plano y la cuenta activa estaba plana/);
    console.log('  ok  TradingView delante y cuenta plana: cambia y abre');
  });
}

{
  const tv = tvFalsa({ fg: true, cur0: '2', posiciones: [{ id: 'X', symbol: 'CME_MINI:MNQZ2026', qty: 1, side: 1, avgPrice: 20000 }] });
  await con(base({
    async preparar(id, name, sym) {
      this.prepN++;
      const r = await tv.evaluate(js.preparar(id, name, sym));
      if (!r || r.error) throw new Error((r && r.error) || 'No pude preparar');
      return r;
    },
  }), {}, async ({ k }, d) => {
    const r = await k.start(pedido);
    assert.match(r.err, /no se cambia de cuenta/);
    assert.match(r.err, /primer plano/);
    assert.equal(tv.cuenta(), '2');
    assert.equal(d.prepN, 1);
    assert.equal(d.opens, 0);
    console.log('  ok  TradingView delante con posición: no cambia de cuenta');
  });
}

{
  const tv = tvFalsa({ fg: false, cur0: '2', demora: 2200 });
  const t0 = Date.now();
  await con(base({
    async preparar(id, name, sym) {
      this.prepN++;
      const r = await tv.evaluate(js.preparar(id, name, sym));
      if (!r || r.error) throw new Error((r && r.error) || 'No pude preparar');
      return r;
    },
    async accountId() { return tv.cuenta(); },
  }), {}, async ({ k }, d) => {
    const r = await k.start(pedido);
    assert.equal(r.ok, true, r.err);
    assert.equal(tv.cuenta(), '1');
    assert.equal(tv.llamadas(), 1, 'un cambio lento no se reintenta');
    assert.equal(d.opens, 1);
    assert.ok(Date.now() - t0 < 6000, 'esperó de más: ' + (Date.now() - t0));
    assert.ok(Date.now() - t0 > 2000, 'no esperó los 2 s del cambio');
    console.log('  ok  el cambio tarda 2.2 s, una sola llamada, y abre');
  });
}

{
  const tv = tvFalsa({ fg: false, cur0: '2', demora: 80, domPegado: true, botonFijo: 'EVAL 625', nombres: [{ id: '1', name: 'Paper Trading', type: 'demo' }, { id: '2', name: 'EVAL 625', type: 'demo' }] });
  const t0 = Date.now();
  await con(base({
    async preparar(id, name, sym) {
      const r = await tv.evaluate(js.preparar(id, name, sym));
      if (!r || r.error) throw new Error((r && r.error) || 'No pude preparar');
      return r;
    },
    async accountId() { return tv.cuenta(); },
  }), {}, async ({ k }, d) => {
    const r = await k.start(pedido);
    assert.equal(r.ok, true, r.err);
    assert.equal(tv.llamadas(), 1);
    assert.equal(tv.cuenta(), '1');
    assert.equal(d.opens, 1);
    assert.ok(Date.now() - t0 < 2500, 'esperó a que el DOM se repintara: ' + (Date.now() - t0));
    console.log('  ok  el nombre pintado se queda en EVAL 625 y abre igual porque el id ya cambió');
  });
}

{
  const tv = tvFalsa({ fg: false, cur0: '2', demora: 1600, domPegado: true });
  const t0 = Date.now();
  await con(base({
    async preparar(id, name, sym) {
      const r = await tv.evaluate(js.preparar(id, name, sym));
      if (!r || r.error) throw new Error((r && r.error) || 'No pude preparar');
      return r;
    },
    async accountId() { return tv.cuenta(); },
  }), {}, async ({ k }, d) => {
    const ventana = await tv.evaluate('(async function(){return {hidden:document.hidden,vis:document.visibilityState,focus:document.hasFocus()}})()');
    assert.equal(ventana.hidden, true);
    assert.equal(ventana.vis, 'hidden');
    assert.equal(ventana.focus, false);
    const r = await k.start(pedido);
    assert.equal(r.ok, true, r.err);
    assert.equal(tv.cuenta(), '1');
    assert.equal(tv.llamadas(), 1);
    assert.equal(d.opens, 1);
    const ms = Date.now() - t0;
    assert.ok(ms > 1500, 'no esperó el cambio lento: ' + ms);
    assert.ok(ms < 6000, 'se fue a los 10 s por el DOM quieto: ' + ms);
    console.log('  ok  ventana oculta (hidden) y DOM sin repintar: abre cuando currentAccount cambia');
  });
}

{
  const tv = tvFalsa({ fg: true, cur0: '2', demora: 400, domPegado: true });
  await con(base({
    async preparar(id, name, sym) {
      const r = await tv.evaluate(js.preparar(id, name, sym));
      if (!r || r.error) throw new Error((r && r.error) || 'No pude preparar');
      return r;
    },
    async accountId() { return tv.cuenta(); },
  }), {}, async ({ k, dir }, d) => {
    const ventana = await tv.evaluate('(async function(){return {hidden:document.hidden,vis:document.visibilityState,focus:document.hasFocus()}})()');
    assert.equal(ventana.hidden, false);
    assert.equal(ventana.vis, 'visible');
    assert.equal(ventana.focus, true);
    const r = await k.start(pedido);
    assert.equal(r.ok, true, r.err);
    assert.equal(tv.cuenta(), '1');
    assert.equal(d.opens, 1);
    assert.match(leer(dir).log, /estaba en primer plano y la cuenta activa estaba plana/);
    console.log('  ok  primer plano con el DOM quieto: el BUY cambia y abre');
  });
}

{
  const drv = apiDriver(async () => ({ error: 'la cuenta no quedó activa', current: '2', pedida: '1' }));
  await assert.rejects(() => drv.preparar('1', 'Paper Dos', 'MNQ'), (e) => {
    assert.equal(e.current, '2');
    assert.match(e.message, /cuenta activa 2/);
    return true;
  });
  await con(base({
    async preparar() {
      this.prepN++;
      const e = new Error('la cuenta no quedó activa');
      e.current = '2';
      throw e;
    },
  }), {}, async ({ k, dir }, d) => {
    const r = await k.start(pedido);
    assert.match(r.err, /cuenta activa 2/);
    assert.match(leer(dir).log, /RECHAZO \[preparar\]/);
    assert.match(leer(dir).log, /cuenta activa 2/);
    assert.equal(d.opens, 0);
    assert.equal(d.prepN, 1);
    console.log('  ok  el rechazo de preparar guarda la cuenta que seguía activa');
  });
}

{
  const tv = tvFalsa({ fg: false, cur0: '2', ignorar: 1, demora: 1200, domPegado: true });
  await con(base({
    async preparar(id, name, sym) {
      const r = await tv.evaluate(js.preparar(id, name, sym));
      if (!r || r.error) throw new Error((r && r.error) || 'No pude preparar');
      return r;
    },
    async accountId() { return tv.cuenta(); },
  }), {}, async ({ k }, d) => {
    const r = await k.start(pedido);
    assert.equal(r.ok, true, r.err);
    assert.equal(tv.llamadas(), 2);
    assert.equal(tv.cuenta(), '1');
    assert.equal(d.opens, 1);
    console.log('  ok  el primer cambio no hace efecto y el segundo abre');
  });
}

{
  const nombres = [{ id: '1', name: 'Paper Dos', type: 'demo' }, { id: '2', name: 'EVAL 625', type: 'demo' }];
  const tv = tvFalsa({ fg: false, cur0: '2', ignorar: 9, demora: 0, botonFijo: 'EVAL 625', nombres });
  await con(base({
    async preparar(id, name, sym) {
      this.prepN++;
      const r = await tv.evaluate(js.preparar(id, name, sym));
      if (!r || r.error) throw new Error((r && r.error) || 'No pude preparar');
      return r;
    },
  }), {}, async ({ k, dir }, d) => {
    const r = await k.start({ ...pedido, accountId: '1', accountName: 'Paper Dos' });
    assert.match(r.err, /no quedó activa/i);
    assert.match(r.err, /EVAL 625/);
    assert.match(r.err, /Paper Dos/);
    assert.match(r.err, /Se intentó 3 veces/);
    assert.equal(tv.llamadas(), 3);
    assert.equal(tv.cuenta(), '2');
    assert.equal(d.opens, 0);
    assert.equal(d.prepN, 1, 'el fallo del cambio no vuelve a preparar entero');
    const b = rechazoDe(dir, 'preparar');
    assert.match(b.status.ultimoRechazo.motivo, /EVAL 625/);
    assert.equal(b.status.ultimoRechazo.cuenta, 'Paper Dos');
    console.log('  ok  si no cambia, 3 intentos y el motivo nombra EVAL 625');
  });
}

await con(base({
  pos: null,
  openBracket() {
    return new Promise((resolve) => {
      this.soltar = () => {
        this.pos = { qty: 5, entry: 21000, price: 21000, side: 'long' };
        resolve('ok market 5 MNQ fill visto en 0.95 s');
      };
    });
  },
}), {}, async ({ k, dir }, d) => {
  const p = k.start(pedido);
  await hasta(() => k.status().abriendo === true, 2000, 'abriendo');
  const pStop = k.stop({ flatten: true });
  await sleep(40);
  assert.equal(d.flats, 0, 'no aplana antes del fill');
  assert.match(leer(dir).log, /stop durante la apertura/);
  assert.equal(leer(dir).log.includes('flatten ->'), false);
  d.soltar();
  d.soltar = null;
  const r = await p;
  const st = await pStop;
  assert.equal(r.ok, true, r.err);
  assert.equal(st.ok, true);
  assert.equal(k.status().state, 'stopped');
  assert.equal(k.status().reason, 'stop');
  assert.equal(d.pos, null);
  const log = leer(dir).log;
  const iStop = log.indexOf('stop durante la apertura');
  const iOpen = log.indexOf('open ->');
  const iFlat = log.indexOf('flatten ->');
  assert.ok(iStop >= 0 && iStop < iOpen && iOpen < iFlat, log);
  assert.match(log, /loop terminado: stopped/);
  assert.match(log, /cuenta plana \(apertura\)/);
  console.log('  ok  stop durante la apertura aplana después del fill');
});

await con(base({
  pos: { qty: 1, entry: 21000, price: 21000, side: 'long' },
  async flatten() {
    this.flats++;
    if (this.flats >= 3) this.pos = null;
    return 'ok';
  },
}), { cierreIntentos: 4 }, async ({ k, dir }, d) => {
  const r = await k.start(pedido);
  assert.equal(r.ok, true, r.err);
  await hasta(() => k.status().state === 'running', 2000, 'running');
  await k.stop({ flatten: true });
  assert.equal(k.status().state, 'stopped');
  assert.ok(d.flats >= 3);
  const log = leer(dir).log;
  assert.match(log, /posición abierta \(stop\) intento 1/);
  assert.match(log, /intento 3/);
  assert.equal(log.split('loop terminado').length - 1, 1);
  console.log('  ok  el bucle no termina hasta ver la cuenta plana');
});

await con(base({
  pos: { qty: 1, entry: 21000, price: 21000, side: 'long' },
  async flatten() { this.flats++; return 'ok'; },
}), { stopEsperaMs: 350, cierreIntentos: 2 }, async ({ k, dir }, d) => {
  const r = await k.start(pedido);
  assert.equal(r.ok, true, r.err);
  await hasta(() => k.status().state === 'running', 2000, 'running');
  const st = await k.stop({ flatten: true });
  assert.equal(st.vigilando, true);
  assert.equal(k.status().state, 'running');
  assert.doesNotMatch(leer(dir).log, /loop terminado/);
  d.pos = null;
  await hasta(() => k.status().state === 'stopped', 3000, 'plana al fin');
  assert.match(leer(dir).log, /loop terminado: stopped/);
  console.log('  ok  si no se puede aplanar, sigue vigilando y avisa');
});

await con(base(), {}, async ({ k }) => {
  const r = await k.start(pedido);
  assert.equal(r.ok, true, r.err);
  await hasta(() => k.status().state === 'running', 2000, 'running');
  const planted = Date.now() - 597127;
  k.status().bracketsDesde = planted;
  await k.stop({ flatten: false });
  await hasta(() => k.status().state !== 'running', 2000, 'stopped');
  const r2 = await k.start(pedido);
  assert.equal(r2.ok, true, r2.err);
  const b = k.status().bracketsDesde;
  assert.notEqual(b, planted);
  assert.ok(b == null || Math.abs(Date.now() - b) < 8000, 'bracketsDesde heredado: ' + b);
  console.log('  ok  bracketsDesde no se hereda del trade anterior');
});

await con(base({
  cur: '1',
  async accountId() { return this.cur; },
}), {}, async ({ k, dir }, d) => {
  const r = await k.start(pedido);
  assert.equal(r.ok, true, r.err);
  await hasta(() => k.status().state === 'running', 2000, 'running');
  d.cur = '9';
  await hasta(() => k.status().state === 'error', 2000, 'cuenta cambiada');
  assert.equal(d.flats, 0);
  assert.match(leer(dir).log, /no se aplana la cuenta nueva/);
  console.log('  ok  si cambia la cuenta no se aplana la nueva');
});

await con(base(), {}, async ({ k, dir }) => {
  const r = await k.anotarRechazo({ cuenta: 'Paper Trading', motivo: 'Elige una cuenta', paso: 'cliente' });
  assert.equal(r.ok, true);
  assert.equal(r.ultimoRechazo.motivo, 'Elige una cuenta');
  assert.equal(rechazoDe(dir, 'cliente').status.ultimoRechazo.cuenta, 'Paper Trading');
  console.log('  ok  rechazo del cliente en log, jsonl y status.json');
});

console.log('guardia-apertura nodo ok');

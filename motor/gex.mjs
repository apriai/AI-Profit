// Pastilla del GEX. No envía órdenes.
// El signo de la pastilla es el GEX neto de SPY 0DTE (el mismo conjunto de contratos que las líneas
// del gráfico). El globo también muestra QQQ 0DTE y el GEX total de QQQ (todos los vencimientos).
// Si la descarga falla, se anota y se deja el signo anterior.
import fs from 'node:fs';
import path from 'node:path';
import { contratos0dte, contratosDeVencimiento, proximoVencimiento, hoyET } from './gex-walls.mjs';

// CBOE sirve las cadenas en cdn-api.cboe.com. El host viejo cdn.cboe.com responde 307 a esta misma ruta.
export const URL_QQQ = 'https://cdn-api.cboe.com/api/global/delayed_quotes/options/QQQ.json';
export const URL_SPY = 'https://cdn-api.cboe.com/api/global/delayed_quotes/options/SPY.json';
export const CADA_MS = 20 * 60 * 1000;
export const TOPE_BANDA = 0.25;
export const BARRIDO = 0.20;
export const PASO_BARRIDO = 0.0025;
const LOG = 'gex.log';
const MS_ANIO = 365.25 * 24 * 60 * 60 * 1000;
const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
const AGENTE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

export function parseOpcion(symbol) {
  const m = /^[A-Z]{1,6}(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(String(symbol || ''));
  if (!m) return null;
  const year = 2000 + Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day, tipo: m[4], strike: Number(m[5]) / 1000 };
}

// Días de media sesión (NYSE): las opciones vencen a la 1:00 PM ET, no a las 4:00 PM.
export const MEDIA_SESION = new Set(['2026-11-27', '2026-12-24', '2027-11-26', '2027-12-23']);
// Feriados NYSE (día completo cerrado). Sábado y domingo se ven aparte.
export const FERIADOS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
  '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);

export function fechaClave(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function horaVence(year, month, day) {
  return MEDIA_SESION.has(fechaClave(year, month, day)) ? 13 : 16;
}

export function instanteExpira(year, month, day) {
  const hora = horaVence(year, month, day);
  let utc = Date.UTC(year, month - 1, day, 21, 0, 0);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  for (let i = 0; i < 4; i++) {
    const partes = Object.fromEntries(fmt.formatToParts(new Date(utc)).map(p => [p.type, p.value]));
    const visto = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute);
    utc += Date.UTC(year, month - 1, day, hora, 0) - visto;
  }
  return utc;
}

export function vigente(op, ahora) {
  if (!op) return false;
  return ahora < instanteExpira(op.year, op.month, op.day);
}

export function gammaBS(S, K, iv, T, r = 0) {
  if (!(S > 0) || !(K > 0) || !(iv > 0) || !(T > 0)) return 0;
  const vol = iv > 3 ? iv / 100 : iv;
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + 0.5 * vol * vol) * T) / (vol * sqrtT);
  return Math.exp(-0.5 * d1 * d1) * INV_SQRT_2PI / (S * vol * sqrtT);
}

export function aporteGex(gamma, oi, spot, tipo) {
  if (!(gamma > 0) || !(oi > 0) || !(spot > 0)) return 0;
  const signo = tipo === 'P' ? -1 : 1;
  return signo * gamma * oi * 100 * spot * spot * 0.01;
}

function contratosDe(json, ahora) {
  const data = json && json.data;
  const spot = data && Number(data.current_price);
  const lista = data && Array.isArray(data.options) ? data.options : null;
  if (!(spot > 0) || !lista) throw new Error('JSON inválido');
  const vivos = [];
  for (const crudo of lista) {
    const op = parseOpcion(crudo && crudo.option);
    if (!op || !vigente(op, ahora)) continue;
    const oi = Number(crudo.open_interest);
    const gamma = Number(crudo.gamma);
    const iv = Number(crudo.iv);
    if (!(oi > 0)) continue;
    const expira = instanteExpira(op.year, op.month, op.day);
    vivos.push({ ...op, oi, gamma: gamma > 0 ? gamma : 0, iv: iv > 0 ? iv : 0, T: (expira - ahora) / MS_ANIO });
  }
  return { spot, vivos };
}

function muro(vivos, tipo, spot) {
  const min = spot * (1 - TOPE_BANDA);
  const max = spot * (1 + TOPE_BANDA);
  const porStrike = new Map();
  for (const c of vivos) {
    if (c.tipo !== tipo || c.strike < min || c.strike > max || !(c.gamma > 0)) continue;
    porStrike.set(c.strike, (porStrike.get(c.strike) || 0) + c.gamma * c.oi);
  }
  let mejor = null;
  for (const [strike, peso] of porStrike) {
    if (!mejor || peso > mejor.peso || (peso === mejor.peso && Math.abs(strike - spot) < Math.abs(mejor.strike - spot))) mejor = { strike, peso };
  }
  return mejor ? mejor.strike : null;
}

function cruce(serie, spot) {
  let mejor = null;
  for (let i = 0; i < serie.length; i++) {
    const a = serie[i];
    if (a.gex === 0) {
      const dist = Math.abs(a.spot - spot);
      if (!mejor || dist < mejor.dist) mejor = { precio: a.spot, dist, gexDesde: 0, gexHasta: 0 };
      continue;
    }
    const b = serie[i + 1];
    if (!b) continue;
    if ((a.gex > 0 && b.gex < 0) || (a.gex < 0 && b.gex > 0)) {
      const t = Math.abs(a.gex) / (Math.abs(a.gex) + Math.abs(b.gex));
      const precio = a.spot + (b.spot - a.spot) * t;
      const dist = Math.abs(precio - spot);
      if (!mejor || dist < mejor.dist) mejor = { precio, dist, gexDesde: a.gex, gexHasta: b.gex };
    }
  }
  return mejor;
}

export function calcularGex(json, opts = {}) {
  const ahora = opts.ahora != null ? opts.ahora : Date.now();
  const r = opts.r || 0;
  const { spot, vivos } = contratosDe(json, ahora);
  let gex = 0;
  for (const c of vivos) gex += aporteGex(c.gamma, c.oi, spot, c.tipo);
  const serie = [];
  const utiles = vivos.filter(c => c.iv > 0 && c.T > 0);
  for (let p = -BARRIDO; p <= BARRIDO + 1e-12; p += PASO_BARRIDO) {
    const S = spot * (1 + p);
    let neto = 0;
    for (const c of utiles) neto += aporteGex(gammaBS(S, c.strike, c.iv, c.T, r), c.oi, S, c.tipo);
    serie.push({ spot: S, gex: neto });
  }
  const flip = cruce(serie, spot);
  return {
    spot,
    gex,
    signo: gex > 0 ? '+' : gex < 0 ? '-' : '0',
    callQqq: muro(vivos, 'C', spot),
    putQqq: muro(vivos, 'P', spot),
    flipQqq: flip ? flip.precio : null,
    gexDesde: flip ? flip.gexDesde : null,
    gexHasta: flip ? flip.gexHasta : null,
    contratos: vivos.length,
  };
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function signoDe(gex) {
  if (gex > 0) return '+';
  if (gex < 0) return '-';
  return '0';
}

export function netoContratos(contratos, spot) {
  let gex = 0;
  for (const c of contratos || []) gex += aporteGex(c.gamma, c.oi, spot, c.tipo);
  return gex;
}

// Horas tal como vienen en el JSON de CBOE: `timestamp` es la publicación; `last_trade_time` es el precio.
export function marcasCboe(json) {
  const data = (json && json.data) || {};
  const pub = json && json.timestamp != null && json.timestamp !== '' ? json.timestamp : data.timestamp;
  const precio = data.last_trade_time || data.lastTradeTime;
  return {
    publicado: pub != null && pub !== '' ? String(pub) : null,
    precio: precio != null && precio !== '' ? String(precio) : null,
  };
}

// GEX neto del mismo conjunto que las líneas: contratos0dte y, si hoy no hay, el vencimiento siguiente.
export function gex0dte(json, ahora = Date.now()) {
  const marcas = marcasCboe(json);
  const hoy = contratos0dte(json, ahora);
  let pack = hoy;
  let clave = hoyET(ahora);
  let fallback = false;
  if (!hoy.contratos.length) {
    const prox = proximoVencimiento(json, ahora);
    if (prox) {
      pack = contratosDeVencimiento(json, ahora, prox.clave);
      clave = prox.clave;
      fallback = pack.contratos.length > 0;
    }
  }
  if (!pack.contratos.length) {
    return { gex: null, signo: null, contratos: 0, vencimiento: null, fallback: false, spot: pack.spot > 0 ? pack.spot : null, ...marcas };
  }
  const gex = netoContratos(pack.contratos, pack.spot);
  return { gex, signo: signoDe(gex), contratos: pack.contratos.length, vencimiento: clave, fallback, spot: pack.spot, ...marcas };
}

function fechaCorta(clave) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(clave || ''));
  if (!m) return '';
  const mes = MESES[Number(m[2]) - 1];
  return mes ? `${Number(m[3])} ${mes}` : '';
}

function signoVisible(x) {
  if (!x || x.signo == null) return 'sin dato';
  if (x.signo === '-') return '−';
  return x.signo;
}

// Textos del globo. El signo de la pastilla es SPY 0DTE; aquí van los tres.
export function textoTooltip({ spy0, qqq0, total } = {}) {
  const sufijo = (x) => (x && x.fallback && x.vencimiento ? ` · sig. ${fechaCorta(x.vencimiento)}` : '');
  return {
    spy: `SPY 0DTE · ${signoVisible(spy0)}${sufijo(spy0)}`,
    qqq: `QQQ 0DTE · ${signoVisible(qqq0)}${sufijo(qqq0)}`,
    total: `GEX Total · ${signoVisible(total)}`,
  };
}

// SPY 0DTE manda el signo. total es el GEX de QQQ con todos los vencimientos (calcularGex).
export function resumenBadge(qqqJson, spyJson, ahora = Date.now()) {
  const calc = calcularGex(qqqJson, { ahora });
  const qqq0 = gex0dte(qqqJson, ahora);
  const spy0 = gex0dte(spyJson, ahora);
  const total = {
    gex: calc.gex, signo: calc.signo, contratos: calc.contratos, vencimiento: 'todos', fallback: false, spot: calc.spot,
    ...marcasCboe(qqqJson),
  };
  return { calc, spy0, qqq0, total, tip: textoTooltip({ spy0, qqq0, total }) };
}

export function aNq(nivelQqq, nq, spot) {
  if (!(nivelQqq > 0) || !(nq > 0) || !(spot > 0)) return null;
  return nivelQqq * (nq / spot);
}

export function nivelesNq(calc, nq) {
  return {
    callNq: aNq(calc.callQqq, nq, calc.spot),
    putNq: aNq(calc.putQqq, nq, calc.spot),
    flipNq: aNq(calc.flipQqq, nq, calc.spot),
    callQqq: calc.callQqq,
    putQqq: calc.putQqq,
    flipQqq: calc.flipQqq,
    gex: calc.gex,
    signo: calc.signo,
    spot: calc.spot,
    nq,
  };
}

function redondo(v) {
  return v == null || !Number.isFinite(v) ? '' : v.toFixed(2);
}

export function mismaLinea(a, b) {
  if (!a || !b) return false;
  return redondo(a.callNq) === redondo(b.callNq) && redondo(a.putNq) === redondo(b.putNq) && redondo(a.flipNq) === redondo(b.flipNq);
}

function n(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1000) return String(Math.round(v));
  const r = Math.round(v * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2);
}

function trozoGex(nombre, x, todos) {
  if (!x || x.signo == null) return `${nombre} sin dato · vence — · precio — · publicado —`;
  const vence = todos ? 'vence todos' : `vence ${x.vencimiento || '—'}${x.fallback ? ' (siguiente)' : ' (0DTE)'}`;
  return `${nombre} ${x.signo} gex ${n(Math.abs(x.gex))} · ${vence} · precio ${x.precio || '—'} · publicado ${x.publicado || '—'}`;
}

export function lineaGex(r) {
  const at = r.at || new Date().toISOString();
  if (r.saltado) return `${at} saltado: trade abierto`;
  if (r.error && r.descargaMs == null) return `${at} error: ${r.error}`;
  const spyMs = r.spyMs != null ? ` · spy ${r.spyMs} ms` : '';
  const spyB = r.spyBytes != null ? ` · spy ${r.spyBytes} B` : '';
  const tres = (r.spy0 || r.qqq0 || r.total)
    ? ` · ${trozoGex('SPY 0DTE', r.spy0)} · ${trozoGex('QQQ 0DTE', r.qqq0)} · ${trozoGex('QQQ Total', r.total, true)}`
    : '';
  const base = `${at} descarga ${r.descargaMs} ms${spyMs} · json ${r.bytes} B${spyB} · cálculo ${r.calculoMs} ms · dibujo ${r.dibujoMs} ms · total ${r.totalMs} ms · gex ${n(r.gex)} · signo ${r.signo || '—'} · flip QQQ ${n(r.flipQqq)} NQ ${n(r.flipNq)} · call QQQ ${n(r.callQqq)} NQ ${n(r.callNq)} · put QQQ ${n(r.putQqq)} NQ ${n(r.putNq)}${tres}`;
  return r.error ? `${base} · error: ${r.error}` : r.nota ? `${base} · ${r.nota}` : base;
}

const TEXTOS_VIEJOS = ['Call wall GEX', 'Put wall GEX', 'Gamma flip'];

export function expresionLimpiar() {
  const textos = JSON.stringify(TEXTOS_VIEJOS);
  return `(async function(){
    var TEXTOS={}; ${textos}.forEach(function(t){ TEXTOS[t]=1; });
    var api=window.TradingViewApi; if(!api||typeof api.chartsCount!=='function') return {ok:false,n:0};
    var n=0, charts=0; try{ charts=api.chartsCount(); }catch(e){ return {ok:false,n:0}; }
    for(var i=0;i<charts;i++){
      var c=null; try{ c=api.chart(i); }catch(e){ continue; }
      if(!c) continue;
      var sym=''; try{ sym=c.symbol()||''; }catch(e2){}
      var x=String(sym).toUpperCase().replace(/^.*:/,'');
      if(!/^MNQ/.test(x) && !/^NQ/.test(x)) continue;
      var shapes=[]; try{ shapes=c.getAllShapes()||[]; }catch(e3){ shapes=[]; }
      for(var k=0;k<shapes.length;k++){
        var sh=shapes[k], id=sh&&(sh.id||sh), texto='';
        try{ var ent=c.getShapeById(id); var pr=ent&&ent.getProperties&&ent.getProperties(); texto=(pr&&(pr.text||pr.title))||''; }catch(e4){}
        if(TEXTOS[texto]){ try{ c.removeEntity(id); n++; }catch(e5){} }
      }
    }
    return {ok:true,n:n};
  })()`;
}

async function limpiarMurosPorDefecto() {
  const { cdpEvaluator } = await import('./colchon.mjs');
  const E = await cdpEvaluator(9222);
  try { return await E.evaluate(expresionLimpiar()); }
  finally { try { E.close(); } catch {} }
}

export async function bajarCadena(url, fetchImpl = globalThis.fetch) {
  const t0 = Date.now();
  const res = await fetchImpl(url, { headers: { 'User-Agent': AGENTE, Referer: 'https://www.cboe.com/', Accept: 'application/json' } });
  if (!res || !res.ok) throw new Error(`HTTP ${res && res.status ? res.status : 'sin respuesta'}`);
  const texto = await res.text();
  let json;
  try { json = JSON.parse(texto); } catch { throw new Error('JSON inválido'); }
  return { json, bytes: Buffer.byteLength(texto), ms: Date.now() - t0 };
}

export async function bajarQqq(fetchImpl = globalThis.fetch) {
  return bajarCadena(URL_QQQ, fetchImpl);
}

function anotar(dir, texto) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, LOG), texto + '\n');
  } catch {}
}

export function crearGex(opts = {}) {
  if (!opts.dir) throw new Error('gex: falta dir');
  const ahora = opts.ahora || (() => Date.now());
  const tradeAbierto = opts.tradeAbierto || (() => false);
  const bajar = opts.bajar || (() => bajarQqq(opts.fetch));
  const bajarSpy = opts.bajarSpy || (() => bajarCadena(URL_SPY, opts.fetch));
  const limpiar = opts.limpiar || limpiarMurosPorDefecto;
  let ultimo = null;
  let ocupado = false;
  let timer = null;
  let limpio = false;

  async function correr() {
    if (ocupado) return { saltado: 'ocupado' };
    ocupado = true;
    const t0 = ahora();
    const at = new Date(t0).toISOString();
    try {
      if (tradeAbierto()) {
        const linea = lineaGex({ at, saltado: true });
        anotar(opts.dir, linea);
        return { saltado: true, linea };
      }
      let qqqPack, spyPack;
      try { [qqqPack, spyPack] = await Promise.all([bajar(), bajarSpy()]); }
      catch (e) {
        const linea = lineaGex({ at, error: String(e && e.message || e) });
        anotar(opts.dir, linea);
        return { error: String(e && e.message || e), linea };
      }
      const tCalc = ahora();
      let calc, spy0, qqq0, total, tip;
      try {
        const res = resumenBadge(qqqPack.json, spyPack.json, t0);
        calc = res.calc; spy0 = res.spy0; qqq0 = res.qqq0; total = res.total; tip = res.tip;
      }
      catch (e) {
        const linea = lineaGex({ at, descargaMs: qqqPack.ms, spyMs: spyPack.ms, bytes: qqqPack.bytes, spyBytes: spyPack.bytes, calculoMs: ahora() - tCalc, dibujoMs: 0, totalMs: ahora() - t0, error: String(e && e.message || e) });
        anotar(opts.dir, linea);
        return { error: String(e && e.message || e), linea };
      }
      const calculoMs = ahora() - tCalc;
      // El signo que ve la pastilla es SPY 0DTE. `gex`/`signo` del renglón histórico siguen siendo el total de QQQ.
      ultimo = { signo: spy0.signo, gex: spy0.gex, at, spy0dte: spy0, qqq0dte: qqq0, total, tip };
      const linea = lineaGex({
        at, descargaMs: qqqPack.ms, spyMs: spyPack.ms, bytes: qqqPack.bytes, spyBytes: spyPack.bytes,
        calculoMs, dibujoMs: 0, totalMs: ahora() - t0,
        gex: calc.gex, signo: calc.signo, flipQqq: calc.flipQqq, callQqq: calc.callQqq, putQqq: calc.putQqq,
        spy0, qqq0, total,
      });
      anotar(opts.dir, linea);
      return { ok: true, linea, calc, spy0, qqq0, total, tip };
    } catch (e) {
      const linea = lineaGex({ at, error: String(e && e.message || e) });
      anotar(opts.dir, linea);
      return { error: String(e && e.message || e), linea };
    } finally { ocupado = false; }
  }

  function arrancar() {
    if (!limpio) {
      limpio = true;
      Promise.resolve().then(() => limpiar()).catch(() => {});
    }
    correr().catch(() => {});
    timer = setInterval(() => { correr().catch(() => {}); }, opts.cadaMs || CADA_MS);
    return api;
  }
  function detener() { if (timer) clearInterval(timer); timer = null; }
  function estado() {
    if (!ultimo) return { ok: true, signo: null, gex: null, at: null, spy0dte: null, qqq0dte: null, total: null, tip: textoTooltip({}) };
    return {
      ok: true, signo: ultimo.signo, gex: ultimo.gex, at: ultimo.at,
      spy0dte: ultimo.spy0dte, qqq0dte: ultimo.qqq0dte, total: ultimo.total, tip: ultimo.tip,
    };
  }
  const api = { correr, arrancar, detener, estado };
  return api;
}

export function attachGex(opts = {}) {
  const gex = crearGex(opts);
  try { gex.arrancar(); } catch (e) { console.log('gex: no arrancó; el motor sigue.', e && e.message); }
  return gex;
}

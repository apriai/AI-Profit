import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aNq, aporteGex, calcularGex, crearGex, expresionLimpiar, gammaBS, gex0dte, instanteExpira, lineaGex, mismaLinea, parseOpcion, resumenBadge, textoTooltip, CADA_MS, URL_QQQ, URL_SPY } from './gex.mjs';

assert.equal(URL_QQQ, 'https://cdn-api.cboe.com/api/global/delayed_quotes/options/QQQ.json');
assert.equal(URL_SPY, 'https://cdn-api.cboe.com/api/global/delayed_quotes/options/SPY.json');

const AHORA = Date.parse('2026-11-25T15:00:00.000Z');
assert.equal(new Date(instanteExpira(2026, 11, 24)).toISOString(), '2026-11-24T21:00:00.000Z');
assert.equal(new Date(instanteExpira(2026, 7, 16)).toISOString(), '2026-07-16T20:00:00.000Z');
// Media sesión (día después de Thanksgiving, Nochebuena): vence a la 1:00 PM ET.
assert.equal(new Date(instanteExpira(2026, 11, 27)).toISOString(), '2026-11-27T18:00:00.000Z');
assert.equal(new Date(instanteExpira(2026, 12, 24)).toISOString(), '2026-12-24T18:00:00.000Z');
assert.equal(parseOpcion('QQQ261219C00110000').strike, 110);
assert.equal(parseOpcion('QQQ261219P00090000').tipo, 'P');

const pdf = Math.exp(-0.005) / Math.sqrt(2 * Math.PI);
assert.ok(Math.abs(gammaBS(100, 100, 0.2, 1, 0) - pdf / 20) < 1e-12);
assert.equal(gammaBS(100, 100, 0, 1, 0), 0);

const json = {
  data: {
    current_price: 100,
    options: [
      { option: 'QQQ261219C00110000', gamma: 0.02, open_interest: 50, iv: 0.2 },
      { option: 'QQQ261219P00090000', gamma: 0.01, open_interest: 80, iv: 0.25 },
      { option: 'QQQ261124C00100000', gamma: 5, open_interest: 9999, iv: 0.3 },
      { option: 'QQQ261219C00140000', gamma: 0.5, open_interest: 10, iv: 0.2 },
    ],
  },
};
const suma = 0.02 * 50 - 0.01 * 80 + 0.5 * 10;
const neto = suma * 100 * 100 * 100 * 0.01;
const calc = calcularGex(json, { ahora: AHORA, r: 0 });
assert.equal(calc.gex, neto);
assert.equal(calc.signo, '+');
assert.equal(calc.callQqq, 110);
assert.equal(calc.putQqq, 90);
assert.equal(calc.contratos, 3);
assert.equal(aNq(110, 20000, 100), 22000);
assert.equal(aNq(90, 20000, 100), 18000);
assert.ok(calc.flipQqq > 80 && calc.flipQqq < 120);
assert.ok(calc.gexDesde === 0 || calc.gexHasta === 0 || calc.gexDesde * calc.gexHasta < 0);

const soloCall = calcularGex({
  data: { current_price: 100, options: [{ option: 'QQQ261219C00100000', gamma: 0.02, open_interest: 10, iv: 0.2 }] },
}, { ahora: AHORA, r: 0 });
assert.equal(soloCall.flipQqq, null);
assert.equal(soloCall.putQqq, null);
assert.equal(aporteGex(0.02, 10, 100, 'C'), soloCall.gex);

assert.equal(CADA_MS, 20 * 60 * 1000);

// SPY 0DTE: el signo sale solo de los contratos que vencen hoy. Un call enorme de diciembre no lo voltea.
const spyHoy = {
  timestamp: '2026-11-25 10:05:01',
  data: {
    current_price: 100,
    last_trade_time: '2026-11-25T10:01:02',
    options: [
      { option: 'SPY261125P00090000', gamma: 0.02, open_interest: 50, iv: 0.2 },
      { option: 'SPY261125C00110000', gamma: 0.01, open_interest: 10, iv: 0.2 },
      { option: 'SPY261219C00100000', gamma: 0.5, open_interest: 5000, iv: 0.2 },
    ],
  },
};
const spyNeto = (-0.02 * 50 + 0.01 * 10) * 100 * 100 * 100 * 0.01;
const spy0 = gex0dte(spyHoy, AHORA);
assert.ok(spyNeto < 0);
assert.equal(spy0.gex, spyNeto);
assert.equal(spy0.signo, '-');
assert.equal(spy0.fallback, false);
assert.equal(spy0.vencimiento, '2026-11-25');
assert.equal(spy0.contratos, 2);
assert.equal(spy0.precio, '2026-11-25T10:01:02');
assert.equal(spy0.publicado, '2026-11-25 10:05:01');

// Sin 0DTE hoy: el vencimiento siguiente, no el que viene después. El put lejano no entra.
const spySig = {
  timestamp: '2026-11-25 10:06:00',
  data: {
    current_price: 100,
    last_trade_time: '2026-11-25T10:02:00',
    options: [
      { option: 'SPY261126C00110000', gamma: 0.04, open_interest: 100, iv: 0.2 },
      { option: 'SPY261126P00090000', gamma: 0.01, open_interest: 10, iv: 0.2 },
      { option: 'SPY261219P00090000', gamma: 0.9, open_interest: 9000, iv: 0.2 },
    ],
  },
};
const sigNeto = (0.04 * 100 - 0.01 * 10) * 100 * 100 * 100 * 0.01;
const spySig0 = gex0dte(spySig, AHORA);
assert.ok(sigNeto > 0);
assert.equal(spySig0.gex, sigNeto);
assert.equal(spySig0.signo, '+');
assert.equal(spySig0.fallback, true);
assert.equal(spySig0.vencimiento, '2026-11-26');
assert.equal(spySig0.contratos, 2);

// Pasadas las 16:00 ET el 0DTE de hoy ya venció: también cae al siguiente.
const tarde = Date.parse('2026-11-25T22:00:00.000Z');
const spyTarde = gex0dte({
  data: {
    current_price: 100,
    options: [
      { option: 'SPY261125C00100000', gamma: 0.2, open_interest: 500, iv: 0.2 },
      { option: 'SPY261126P00090000', gamma: 0.05, open_interest: 100, iv: 0.2 },
    ],
  },
}, tarde);
assert.equal(spyTarde.fallback, true);
assert.equal(spyTarde.vencimiento, '2026-11-26');
assert.equal(spyTarde.signo, '-');
assert.equal(spyTarde.contratos, 1);

const tip = textoTooltip({
  spy0: { signo: '+', fallback: false, vencimiento: '2026-11-25' },
  qqq0: { signo: '-', fallback: true, vencimiento: '2026-11-26' },
  total: { signo: '+' },
});
assert.equal(tip.spy, 'SPY 0DTE · +');
assert.equal(tip.qqq, 'QQQ 0DTE · − · sig. 26 nov');
assert.equal(tip.total, 'GEX Total · +');
assert.deepEqual(textoTooltip({}), { spy: 'SPY 0DTE · sin dato', qqq: 'QQQ 0DTE · sin dato', total: 'GEX Total · sin dato' });
assert.equal(textoTooltip({ spy0: { signo: '0', contratos: 3, vencimiento: '2026-11-25', fallback: false } }).spy, 'SPY 0DTE · 0');

const badge = resumenBadge(json, spyHoy, AHORA);
assert.equal(badge.spy0.signo, '-');
assert.equal(badge.total.signo, '+');
assert.equal(badge.total.gex, neto);
assert.equal(badge.qqq0.fallback, true);
assert.equal(badge.qqq0.vencimiento, '2026-12-19');
assert.equal(badge.qqq0.signo, '+');
assert.equal(badge.tip.spy, 'SPY 0DTE · −');
assert.equal(badge.tip.total, 'GEX Total · +');
assert.match(lineaGex({ at: 't', descargaMs: 1, bytes: 2, calculoMs: 3, dibujoMs: 0, totalMs: 4, gex: neto, signo: '+', spy0: badge.spy0, qqq0: badge.qqq0, total: badge.total }), /SPY 0DTE - gex 9000 · vence 2026-11-25 \(0DTE\) · precio 2026-11-25T10:01:02 · publicado 2026-11-25 10:05:01/);
assert.match(lineaGex({ at: 't', descargaMs: 1, bytes: 2, calculoMs: 3, dibujoMs: 0, totalMs: 4, spy0: badge.spy0, qqq0: badge.qqq0, total: badge.total }), /QQQ 0DTE \+ gex .* · vence 2026-12-19 \(siguiente\)/);
assert.match(lineaGex({ at: 't', descargaMs: 1, bytes: 2, calculoMs: 3, dibujoMs: 0, totalMs: 4, spy0: badge.spy0, qqq0: badge.qqq0, total: badge.total }), /QQQ Total \+ gex .* · vence todos · precio — · publicado —/);
assert.equal(lineaGex({ at: 't', saltado: true }), 't saltado: trade abierto');
assert.match(lineaGex({ at: 't', error: 'HTTP 403' }), /error: HTTP 403/);
assert.equal(mismaLinea({ callNq: 22000.004, putNq: 18000, flipNq: 20100.2 }, { callNq: 22000, putNq: 18000.001, flipNq: 20100.204 }), true);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-'));
let abierto = true;
let fallo = null;
let limpiezas = 0;
const gex = crearGex({
  dir,
  ahora: () => AHORA,
  tradeAbierto: () => abierto,
  bajar: async () => {
    if (fallo) throw new Error(fallo);
    return { json, bytes: 1234, ms: 40 };
  },
  bajarSpy: async () => {
    if (fallo) throw new Error(fallo);
    return { json: spyHoy, bytes: 80, ms: 12 };
  },
  limpiar: async () => { limpiezas++; return { ok: true, n: 0 }; },
});
const salto = await gex.correr();
assert.equal(salto.saltado, true);
assert.match(fs.readFileSync(path.join(dir, 'gex.log'), 'utf8'), /saltado: trade abierto/);
assert.equal(gex.estado().signo, null);

abierto = false;
const uno = await gex.correr();
assert.equal(uno.ok, true);
assert.equal(gex.estado().signo, '-');
assert.equal(gex.estado().gex, spyNeto);
assert.equal(gex.estado().total.signo, '+');
assert.equal(gex.estado().total.gex, neto);
assert.equal(gex.estado().spy0dte.vencimiento, '2026-11-25');
assert.equal(gex.estado().tip.spy, 'SPY 0DTE · −');
assert.equal(gex.estado().tip.qqq, 'QQQ 0DTE · + · sig. 19 dic');
assert.equal(gex.estado().tip.total, 'GEX Total · +');
assert.match(uno.linea, /descarga 40 ms/);
assert.match(uno.linea, /spy 12 ms/);
assert.match(uno.linea, /json 1234 B/);
assert.match(uno.linea, /spy 80 B/);
assert.match(uno.linea, /call QQQ 110/);
assert.match(uno.linea, /put QQQ 90/);
assert.match(uno.linea, /signo \+/);
assert.match(uno.linea, /SPY 0DTE - gex 9000 · vence 2026-11-25 \(0DTE\) · precio 2026-11-25T10:01:02 · publicado 2026-11-25 10:05:01/);
assert.match(uno.linea, /QQQ 0DTE \+ gex .* · vence 2026-12-19 \(siguiente\)/);
assert.match(uno.linea, /QQQ Total \+ gex .* · vence todos/);
assert.doesNotMatch(uno.linea, /dibujo [1-9]/);

fallo = 'HTTP 403';
const tres = await gex.correr();
assert.match(tres.linea, /error: HTTP 403/);
assert.equal(gex.estado().signo, '-');

gex.arrancar();
await Promise.resolve();
assert.equal(limpiezas, 1);
gex.detener();

const expr = expresionLimpiar();
assert.match(expr, /removeEntity/);
assert.match(expr, /Call wall GEX/);
assert.match(expr, /Put wall GEX/);
assert.match(expr, /Gamma flip/);
assert.doesNotMatch(expr, /createShape/);
assert.doesNotMatch(expr, /placeOrder/);

const html = fs.readFileSync(new URL('./Granja-de-Cuentas-v2.html', import.meta.url), 'utf8');
const menu = html.slice(html.indexOf('Resumen de trades en TradingView'), html.indexOf('tlDescargarLogs'));
assert.doesNotMatch(menu, /Muros GEX/);
assert.doesNotMatch(html, /id="tlGexTV"/);
assert.doesNotMatch(html, /\/api\/gex-tv/);
const hud = html.slice(html.indexOf('id="tlHudDia"'), html.indexOf('id="tlAlgosBtn"'));
assert.match(hud, /id="tlGexBadge"/);
assert.match(hud, /Día de rango|GEX no disponible/);
assert.doesNotMatch(hud, /Gamma flip|Call wall|Put wall|act\. HH/);
assert.match(html, /\/api\/gex/);
assert.match(html, /label:"Día de rango"/);
assert.match(html, /label:"Día de expansión"/);
assert.match(html, /el día tiende a expandirse/);
const tips = html.slice(html.indexOf('var STATES={'), html.indexOf('function apply(state)'));
assert.match(tips, /sign:"GEX \+",label:"Día de rango",title:"GEX \+ · Día de rango"/);
assert.match(tips, /sign:"GEX −",label:"Día de expansión",title:"GEX − · Día de expansión"/);
assert.doesNotMatch(tips, /label:"[^"]*SPY/);
assert.doesNotMatch(tips, /title:"[^"]*SPY/);
assert.doesNotMatch(tips, /sign:"[^"]*SPY/);
assert.match(tips, /Gamma neta positiva: el día tiende a quedarse en rango\./);
assert.match(tips, /Gamma neta negativa: el día tiende a expandirse\./);
assert.match(tips, /tip:"GEX no disponible"/);
assert.match(tips, /TIP0=\{spy:"SPY 0DTE · sin dato",qqq:"QQQ 0DTE · sin dato",total:"GEX Total · sin dato"\}/);
assert.doesNotMatch(tips, /en QQQ/);
assert.match(html, /class="gexTipWhen"/);
assert.match(html, /data-k="spy">SPY 0DTE · sin dato/);
assert.match(html, /data-k="qqq">QQQ 0DTE · sin dato/);
assert.match(html, /data-k="total">GEX Total · sin dato/);
assert.match(html, /data-k="signo"/);
assert.match(html, /data-k="muros"/);
assert.match(html, /el\.textContent=\(tipJ&&tipJ\[k\]\)\|\|TIP0\[k\]/);
assert.match(html, /Signo · sin dato/);
assert.match(html, /Muros · sin dato/);
assert.match(html, /fmtCuando\(j&&j\.at\)/);
assert.match(html, /fmtCuando\(w&&w\.at\)/);
assert.match(html, /#hud \.gexBadge:hover \.gexTip,#hud \.gexBadge:focus-within \.gexTip\{display:block\}/);
assert.match(html, /#hud \.gexBadge \.gexTip\{[^}]*width:min\(240px,calc\(100vw - 32px\)\)/);
assert.match(html, /#hud \.gexBadge \.gexTipLine\{display:block;white-space:nowrap/);
assert.match(html, /#hud \.gexBadge\{position:relative;display:inline-flex;align-items:center;padding:4px 11px 5px;border-radius:11px/);
assert.match(html, /#hud \.gexBadge\.gex-rango\{color:#d8ffe4/);
assert.match(html, /#hud \.gexBadge\.gex-expansion\{color:#fff0d4/);
assert.match(html, /#hud \.gexBadge\.gex-off\{color:#c9c3d6/);
const iniFmt = html.indexOf('function fmtCuando(iso, ahora)');
const finFmt = html.indexOf('\n  var STATES', iniFmt);
assert.ok(iniFmt > 0 && finFmt > iniFmt, 'fmtCuando en la pastilla');
const fmtCuando = (0, eval)('(' + html.slice(iniFmt, finFmt).trim() + ')');
const ref = new Date(2026, 10, 26, 15, 4, 0);
assert.equal(fmtCuando(new Date(2026, 10, 26, 12, 39, 0).toISOString(), ref.toISOString()), 'hoy 12:39 p. m.');
assert.equal(fmtCuando(new Date(2026, 10, 26, 0, 7, 0).toISOString(), ref.toISOString()), 'hoy 12:07 a. m.');
assert.equal(fmtCuando(new Date(2026, 10, 26, 12, 0, 0).toISOString(), ref.toISOString()), 'hoy 12:00 p. m.');
assert.equal(fmtCuando(new Date(2026, 10, 25, 9, 5, 0).toISOString(), ref.toISOString()), '25 nov, 9:05 a. m.');
assert.equal(fmtCuando(new Date(2025, 0, 3, 18, 2, 0).toISOString(), ref.toISOString()), '3 ene 2025, 6:02 p. m.');
assert.equal(fmtCuando('', ref.toISOString()), 'sin dato');
assert.equal(fmtCuando(null, ref.toISOString()), 'sin dato');
assert.equal(fmtCuando('no-es-fecha', ref.toISOString()), 'sin dato');
assert.doesNotMatch(html, /hudClock/);
assert.match(html, /let clk=0/);

console.log('gex ok');

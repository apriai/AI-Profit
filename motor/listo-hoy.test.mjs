// «Listo por hoy» usa el P&L de sesión de esa cuenta y el día de la sesión.
// El de otra cuenta, una fecha vieja o un inicio que no es fiable no encienden el letrero.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { cerrarSesion } from './pnl-sesion.mjs';
import { manejar } from './rutas-api.mjs';
import {
  inicioDiaNuevaEval, pnlDiaCuenta, registroNuevaEval, netoDeHistorial, lineaListoHoy, lineaSinCoincidencia,
} from './sesion-saldo.mjs';

const html = fs.readFileSync(new URL('./Granja-de-Cuentas-v2.html', import.meta.url), 'utf8');
const bloque = html.slice(html.indexOf('<script id="tl-sesion-pnl">'), html.indexOf('</script>', html.indexOf('<script id="tl-sesion-pnl">')) + '</script>'.length);
const fuente = bloque.replace(/^<script id="tl-sesion-pnl">/, '').replace(/<\/script>$/, '');
const sandbox = { window: {}, Intl, Date, Math, Number, String, Object };
vm.createContext(sandbox);
vm.runInContext(fuente, sandbox);
const { pnlFila, listoPorHoy, diaSesion } = sandbox.window.__tlSesion;

const A = 'LFE00000000000028';
const B = 'LFE00000000000027';
const ahora = Date.parse('2026-11-30T17:40:00Z');
const realNow = Date.now;
Date.now = () => ahora;
const hoy = diaSesion(ahora);
try {
  assert.equal(hoy, '2026-11-30');

  sandbox.window.__tlSesionSaldo = {
    [A]: { balance: 25054, sessionStartBalance: 25000, sessionPnl: 54, dia: hoy, fiable: true, fuente: 'sesion' },
    [B]: { balance: 24363.5, sessionStartBalance: 25000, sessionPnl: -636.5, dia: hoy, fiable: true, fuente: 'sesion' },
  };
  assert.equal(pnlFila({ name: A, pnlToday: -636.5, pnlDate: hoy }), 54, 'la fila de A no hereda el P&L de B');
  assert.equal(pnlFila({ name: B }), -636.5);
  const signoA = listoPorHoy({ name: A, pnlToday: -636.5, pnlDate: hoy, dailyLoss: 600 }, 600);
  assert.equal(signoA.on, false, 'la pérdida de otra cuenta no enciende el letrero');
  assert.equal(signoA.pnl, 54);
  const signoB = listoPorHoy({ name: B, dailyLoss: 600 }, 600);
  assert.equal(signoB.on, true, 'la cuenta que sí pasó el límite sigue en Listo por hoy');
  assert.equal(signoB.pnl, -636.5);
  assert.equal(signoB.fecha, hoy);

  sandbox.window.__tlSesionSaldo = {
    [A]: { balance: 24200, sessionStartBalance: 25000, sessionPnl: -800, dia: '2026-11-29', fiable: true, fuente: 'sesion' },
  };
  const viejo = listoPorHoy({ name: A, pnlToday: -800, pnlDate: '2026-11-29', dailyLoss: 600 }, 600);
  assert.equal(viejo.on, false, 'una fecha que no es el día de la sesión no enciende el letrero');
  assert.equal(viejo.pnl, -800, 'el número sigue siendo el de la fila');

  sandbox.window.__tlSesionSaldo = {};
  const soloGuardado = listoPorHoy({ name: A, bal: 24200, pnlToday: -900, pnlDate: '2026-11-29' }, 600);
  assert.equal(soloGuardado.on, false, 'el pnlToday viejo del navegador no enciende el letrero');
  assert.equal(pnlFila({ name: A, bal: 24200, pnlToday: -900, pnlDate: '2026-11-29' }), 0);

  const sinInicio = listoPorHoy({ name: A, bal: 24300, pnlToday: -700, pnlDate: hoy }, 600);
  assert.equal(sinInicio.on, false, 'sin saldo de inicio de sesión no hay letrero');
  assert.equal(sinInicio.fiable, false);

  sandbox.window.__tlSesionSaldo = {
    [A]: { balance: 24400, sessionStartBalance: 25000, sessionPnl: -600, dia: hoy, fiable: true, fuente: 'sesion' },
  };
  assert.equal(listoPorHoy({ name: A, start: 25000, dailyLoss: 600 }, 600).on, true, '−600 en 25K enciende');
  sandbox.window.__tlSesionSaldo[A].sessionPnl = -599.99;
  assert.equal(listoPorHoy({ name: A }, 600).on, false, 'por encima de −600 no enciende');
  sandbox.window.__tlSesionSaldo[A].sessionPnl = -600.01;
  assert.equal(listoPorHoy({ name: A }, 600).on, true);
  sandbox.window.__tlSesionSaldo[A].sessionPnl = -600;
  assert.equal(listoPorHoy({ name: A }, 1200).on, false, 'el límite de 50K no usa el de 25K');
} finally {
  Date.now = realNow;
}

const maskB = 'LFE0…027';
const histUna = { cuentas: { [maskB]: { trades: [{ pnl: -636.5, neto: true }] } } };
const ajena = netoDeHistorial(histUna, A, trades => cerrarSesion(trades, {}));
assert.equal(ajena.coincide, false);
assert.equal(ajena.neto, null, 'sin coincidencia no se usa la única cuenta del archivo');
const propia = netoDeHistorial(histUna, B, trades => cerrarSesion(trades, {}));
assert.equal(propia.coincide, true);
assert.equal(propia.neto, -636.5, 'la máscara de la misma cuenta sí coincide');
const histDos = {
  cuentas: {
    [A]: { trades: [{ pnl: 54, neto: true }] },
    [B]: { trades: [{ pnl: -636.5, neto: true }] },
  },
};
assert.equal(netoDeHistorial(histDos, A, trades => cerrarSesion(trades, {})).neto, 54);
assert.equal(netoDeHistorial({ cuentas: {} }, A, () => ({ neto: -1 })).neto, null);

// Con huella previa (la granja ya conocía la cuenta de otro día): primera lectura.
const primera = registroNuevaEval({ day: hoy, balance: 25054, sessionStart: null, planStart: 25000, plan: '25K', huella: true });
assert.equal(primera.bal, 25054, 'sin saldo de sesión, el día empieza en la primera lectura');
assert.equal(primera.dayPnl, 0, 'el P&L del día es 0 hasta que el saldo se mueva');
assert.equal(primera.inicio, 25000, 'el plan sigue en 25.000');
assert.equal(primera.sesionFiable, true);
assert.equal(primera.sesionFuente, 'primera lectura');
assert.equal(pnlDiaCuenta(null, 25054, primera.bal), 0);
// Cuenta de hoy (sin huella): el día empieza en el saldo del plan, no en la primera lectura.
const deHoy = registroNuevaEval({ day: hoy, balance: 25054, sessionStart: null, planStart: 25000, plan: '25K' });
assert.equal(deHoy.bal, 25000);
assert.equal(deHoy.sesionFuente, 'cuenta nueva: saldo del plan');
assert.equal(deHoy.dayPnl, 54);
const conBroker = inicioDiaNuevaEval({ balance: 25054, sessionStart: 24800, planStart: 25000 });
assert.equal(conBroker.bal, 24800);
assert.equal(conBroker.fuente, 'saldo de sesión del bróker');
assert.equal(pnlDiaCuenta(null, 25054, conBroker.bal), 254);
const conTrades = inicioDiaNuevaEval({
  balance: 25414,
  sessionStart: null,
  trades: [{ pnl: -79, fuente: 'broker' }, { pnl: 493, fuente: 'broker' }],
});
assert.equal(conTrades.bal, 25000, 'con trades netos no se usa la primera lectura tardía');
assert.equal(conTrades.fuente, 'saldo menos trades del bróker');
assert.equal(pnlDiaCuenta(null, 25414, conTrades.bal), 414);
assert.equal(inicioDiaNuevaEval({}).fiable, false);
assert.equal(pnlDiaCuenta(null, null, null), null);

const marca = new Date('2026-11-30T17:40:00Z');
const linea = lineaListoHoy({ id: A, on: true, pnl: -600, fecha: '2026-11-30', dia: '2026-11-30', umbral: 600, fuente: 'sesion' }, marca);
assert.match(linea, /listo-hoy ON LFE00000000000028 pnl -600 fecha 2026-11-30 dia 2026-11-30 umbral 600 fuente sesion/);
assert.equal(lineaListoHoy({ id: A, on: true, pnl: 1, fecha: 'ayer', dia: '2026-11-30', umbral: 600 }), null);
const sin = lineaSinCoincidencia(A, '2026-11-30', 1, marca);
assert.match(sin, /netoSesionGuardado sin-coincidencia LFE00000000000028 dia 2026-11-30 claves 1/);

const motor = fs.readFileSync(new URL('./tradinglink.mjs', import.meta.url), 'utf8');
assert.match(motor, /registroNuevaEval/);
assert.match(motor, /netoDeHistorial/);
assert.doesNotMatch(motor, /keys\.length !== 1/);
assert.doesNotMatch(motor, /bal: planAhora\.start/);
assert.match(html, /listoPorHoy\(n\.a,lim0\)/);
assert.match(html, /dayPn<=-lim0/);
assert.equal(html.includes('!!n.a.pnlDate'), false, 'el letrero ya no se fía de una fecha guardada cualquiera');
assert.equal(html.includes('Number(n.a.pnlToday)'), false, 'el letrero ya no usa el P&L guardado en el navegador');
assert.match(html, /Listo por hoy · P&L /);
assert.match(html, /\/api\/listo-hoy/);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listo-hoy-'));
const server = http.createServer((q, r) => manejar(q, r, {
  propiasH: () => false,
  negocioH: () => false,
  DIR: dir,
  orders: { DRY_RUN: true, bot: { get: () => false, set: () => false }, request: () => ({}), confirm: async () => ({}), cancel: () => false },
  state: { accounts: {} },
}));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const puerto = server.address().port;
const cuerpo = JSON.stringify({ id: A, on: false, pnl: 54, fecha: '2026-11-30', dia: '2026-11-30', umbral: 600, fuente: 'sesion' });
const res = await new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: puerto, method: 'POST', path: '/api/listo-hoy', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(cuerpo) } }, (r) => {
    let b = ''; r.setEncoding('utf8'); r.on('data', c => { b += c; }); r.on('end', () => resolve({ status: r.statusCode, body: b }));
  });
  req.on('error', reject);
  req.write(cuerpo);
  req.end();
});
server.close();
assert.equal(res.status, 200);
assert.equal(JSON.parse(res.body).ok, true);
const log = fs.readFileSync(path.join(dir, 'listo-hoy.log'), 'utf8');
assert.match(log, /listo-hoy OFF LFE00000000000028 pnl 54 fecha 2026-11-30 dia 2026-11-30 umbral 600 fuente sesion/);

console.log('listo-hoy ok');

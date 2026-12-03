import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  diaSesion, aplicarLectura, inicioReconstruido, tradeFiable, leerStore, aplicarEnRespuesta,
  inicioDiaNuevaEval, registroNuevaEval, corregirInicioProvisional, iniciosConocidos,
  tradesHistorial, huellaPrevia,
} from './sesion-saldo.mjs';

const iso = s => new Date(s).toISOString();

// Viernes 13 nov 2026, EST. 15:59 sigue en la sesión que cierra ese viernes; 16:01 abre la siguiente.
assert.equal(diaSesion(Date.parse('2026-11-13T20:59:00Z')), '2026-11-13', 'viernes 15:59 ET');
assert.equal(diaSesion(Date.parse('2026-11-13T21:00:00Z')), '2026-11-14', 'viernes 16:00 ET');
assert.equal(diaSesion(Date.parse('2026-11-13T21:01:00Z')), '2026-11-14', 'viernes 16:01 ET');
assert.equal(diaSesion(Date.parse('2026-11-14T20:59:00Z')), '2026-11-14', 'sábado 15:59 ET sigue en la sesión del viernes 16:00');
assert.equal(diaSesion(Date.parse('2026-11-14T21:01:00Z')), '2026-11-15', 'sábado 16:01 ET abre otra sesión');

// Cambio de marzo 2026 (a las 02:00). Las 16:00 quedan en EDT.
assert.equal(diaSesion(Date.parse('2026-03-08T19:59:00Z')), '2026-03-08', '8 mar 15:59 EDT');
assert.equal(diaSesion(Date.parse('2026-03-08T20:01:00Z')), '2026-03-09', '8 mar 16:01 EDT');
// Cambio de noviembre 2026. Las 16:00 ya son EST.
assert.equal(diaSesion(Date.parse('2026-11-01T20:59:00Z')), '2026-11-01', '1 nov 15:59 EST');
assert.equal(diaSesion(Date.parse('2026-11-01T21:01:00Z')), '2026-11-02', '1 nov 16:01 EST');

const ahora = Date.parse('2026-11-23T13:54:00Z'); // 8:54 ET
const sucios = [
  { pnl: 248.5, aprox: true, fuente: 'broker', motivo: 'Detenido manualmente' },
  { pnl: null, aprox: true, motivo: 'Error' },
];
assert.equal(tradeFiable(sucios[0]), false);
assert.equal(tradeFiable(sucios[1]), false);
assert.equal(inicioReconstruido(24173, sucios), null, 'un trade aproximado no reconstruye el inicio');

const store = { cuentas: {} };
let r = aplicarLectura(store, { id: 'CUENTA-A', balance: 24802.5, now: ahora, trades: sucios });
assert.equal(r.fuente, 'primera lectura');
assert.equal(r.sessionStartBalance, 24802.5);
assert.equal(r.sessionPnl, 0);
assert.equal(r.session, '2026-11-23');
r = aplicarLectura(store, { id: 'CUENTA-A', balance: 24173, now: ahora + 3 * 3600e3, trades: sucios });
assert.equal(r.sessionStartBalance, 24802.5, 'la foto de la sesión no se mueve');
assert.equal(r.sessionPnl, -629.5, 'saldo de ahora menos el de las 8:54');

// Sin foto: el saldo que el servidor ya guardó al empezar la sesión manda sobre el saldo de ahora.
const conSemilla = { cuentas: {} };
r = aplicarLectura(conSemilla, { id: 'CUENTA-A', balance: 24173, now: ahora + 3 * 3600e3, inicioConocido: 24802.5, trades: sucios });
assert.equal(r.fuente, 'saldo ya visto al empezar la sesión');
assert.equal(r.sessionStartBalance, 24802.5);
assert.equal(r.sessionPnl, -629.5);

// Al cruzar las 16:00 la sesión nueva guarda su propio inicio y no reusa el anterior.
const cruce = { cuentas: {} };
const antes = Date.parse('2026-11-23T20:59:00Z');
const despues = Date.parse('2026-11-23T21:01:00Z');
aplicarLectura(cruce, { id: 'CUENTA-A', balance: 24000, now: antes });
aplicarLectura(cruce, { id: 'CUENTA-A', balance: 23950, now: despues });
assert.equal(cruce.cuentas['CUENTA-A'][diaSesion(antes)].balance, 24000);
assert.equal(cruce.cuentas['CUENTA-A'][diaSesion(despues)].balance, 23950);
r = aplicarLectura(cruce, { id: 'CUENTA-A', balance: 23900, now: despues + 60e3 });
assert.equal(r.session, diaSesion(despues));
assert.equal(r.sessionStartBalance, 23950);
assert.equal(r.sessionPnl, -50);

// Trades limpios del bróker: el inicio es el saldo menos esa suma.
const limpios = [
  { pnl: -400, aprox: false, fuente: 'broker' },
  { pnl: -229.5, fuente: 'broker' },
];
assert.equal(inicioReconstruido(24173, limpios), 24802.5);
r = aplicarLectura({ cuentas: {} }, { id: 'CUENTA-A', balance: 24173, now: ahora, trades: limpios });
assert.equal(r.fuente, 'saldo menos trades del bróker');
assert.equal(r.sessionStartBalance, 24802.5);
assert.equal(r.sessionPnl, -629.5);

// Sin saldo no hay foto y el P&L de sesión queda vacío (la página suma trades solo en ese caso).
r = aplicarLectura({ cuentas: {} }, { id: 'CUENTA-A', balance: null, now: ahora, trades: sucios });
assert.equal(r.sessionStartBalance, null);
assert.equal(r.sessionPnl, null);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sesion-saldo-'));
assert.deepEqual(leerStore(dir).cuentas, {}, 'sin archivo, no hay foto');
fs.mkdirSync(path.join(dir, 'historial'));
fs.writeFileSync(path.join(dir, 'sod.json'), JSON.stringify({ accounts: { 'CUENTA-A': { day: '2026-11-23', bal: 24802.5 } } }));
fs.writeFileSync(path.join(dir, 'historial', '2026-11-23.json'), JSON.stringify({
  cuentas: { 'CUENTA-A': { trades: sucios } },
}));
const tarde = Date.parse('2026-11-23T18:00:00Z');
const out = aplicarEnRespuesta({ ok: true, accounts: [{ name: 'CUENTA-A', balance: 24173 }] }, { dir, state: {}, now: tarde });
assert.equal(out.accounts[0].sessionStartBalance, 24802.5);
assert.equal(out.accounts[0].sessionPnl, -629.5);
assert.equal(out.accounts[0].session, '2026-11-23');
fs.writeFileSync(path.join(dir, 'sod.json'), JSON.stringify({ accounts: { 'CUENTA-A': { day: '2026-11-23', bal: 24173 } } }));
const out2 = aplicarEnRespuesta({ ok: true, accounts: [{ name: 'CUENTA-A', balance: 24100 }] }, { dir, state: {}, now: tarde + 1000 });
assert.equal(out2.accounts[0].sessionStartBalance, 24802.5, 'una foto guardada no se reemplaza');
assert.equal(out2.accounts[0].sessionPnl, -702.5);
assert.ok(fs.existsSync(path.join(dir, 'sesion-saldo.json')));


// Cuenta nueva de hoy (caso Josue, 1 dic 2026): la granja la vio tarde.
// Saldo actual 25,414. Primera lectura 24,921 (ya había un −79). Trades netos +414.
// El inicio de sesión es 25,000, no 24,921. El P&L de sesión es +414, no +493.
const josueTrades = [
  { pnl: -79, fuente: 'broker' },
  { pnl: 493, fuente: 'broker' },
];
assert.equal(inicioReconstruido(25414, josueTrades), 25000);
assert.equal(inicioDiaNuevaEval({ balance: 25414, sessionStart: null, trades: josueTrades }).bal, 25000);
assert.equal(inicioDiaNuevaEval({ balance: 25414, sessionStart: null, trades: josueTrades }).fuente, 'saldo menos trades del bróker');
const regJosue = registroNuevaEval({ day: '2026-12-01', balance: 25414, sessionStart: null, planStart: 25000, plan: '25K', trades: josueTrades, huella: true });
assert.equal(regJosue.bal, 25000);
assert.equal(regJosue.inicio, 25000, 'el plan sigue en 25.000');
assert.equal(regJosue.dayPnl, 414);
assert.notEqual(regJosue.dayPnl, 493);

// Primera lectura sola, sin trades: se guarda, y más tarde se corrige.
const tardePrimera = { cuentas: {} };
const ahoraJosue = Date.parse('2026-12-01T16:00:00Z'); // 11:00 ET del 1 dic, sesión del 1
r = aplicarLectura(tardePrimera, { id: 'LFE00000000000029', balance: 24921, now: ahoraJosue });
assert.equal(r.fuente, 'primera lectura');
assert.equal(r.sessionStartBalance, 24921);
assert.equal(r.sessionPnl, 0);
r = aplicarLectura(tardePrimera, { id: 'LFE00000000000029', balance: 25414, now: ahoraJosue + 3600e3, trades: josueTrades });
assert.equal(r.fuente, 'saldo menos trades del bróker');
assert.equal(r.sessionStartBalance, 25000, 'la primera lectura tardía se corrige');
assert.equal(r.sessionPnl, 414);
assert.equal(r.creado, true);
assert.equal(tardePrimera.cuentas['LFE00000000000029'][r.session].corregidoDe, 24921);

// sod.json con primera lectura 24,921 no impide la corrección por trades.
const dirJosue = fs.mkdtempSync(path.join(os.tmpdir(), 'sesion-saldo-josue-'));
fs.mkdirSync(path.join(dirJosue, 'historial'));
fs.writeFileSync(path.join(dirJosue, 'sod.json'), JSON.stringify({
  accounts: {
    'LFE00000000000028': { day: '2026-12-01', bal: 25100, inicio: 25000, lastBal: 25154, type: 'eval', prev: { day: '2026-11-30', pnl: 54 } },
    'LFE00000000000029': { day: '2026-12-01', bal: 24921, inicio: 25000, lastBal: 25414, type: 'eval', sesionFuente: 'primera lectura', sesionFiable: true },
  },
}));
fs.writeFileSync(path.join(dirJosue, 'historial', '2026-12-01.json'), JSON.stringify({
  cuentas: { 'LFE00000000000029': { trades: josueTrades } },
}));
const iniciosMalos = iniciosConocidos(dirJosue, { accounts: { 'LFE00000000000029': { startOfDay: 24921, tradingDay: '2026-12-01', sesionFuente: 'primera lectura' } } }, ahoraJosue);
assert.equal(iniciosMalos['LFE00000000000029'], undefined, 'una primera lectura tardía no se usa como inicio conocido');
const outJosue = aplicarEnRespuesta(
  { ok: true, accounts: [{ name: 'LFE00000000000029', balance: 25414 }] },
  { dir: dirJosue, state: { accounts: { 'LFE00000000000029': { startOfDay: 24921, tradingDay: '2026-12-01', sesionFuente: 'primera lectura' } } }, now: ahoraJosue + 3600e3 },
);
assert.equal(outJosue.accounts[0].sessionStartBalance, 25000);
assert.equal(outJosue.accounts[0].sessionPnl, 414);
assert.equal(outJosue.accounts[0].sessionFuente, 'cuenta nueva: saldo del plan', 'sin huella previa es una cuenta de hoy: arranca en el saldo del plan');

const corr = corregirInicioProvisional(
  { bal: 24921, sesionFuente: 'primera lectura' },
  { balance: 25414, trades: josueTrades },
);
assert.equal(corr.bal, 25000);
assert.equal(corregirInicioProvisional({ bal: 25000, sesionFuente: 'saldo menos trades del bróker' }, { balance: 25414, trades: josueTrades }), null, 'un inicio ya reconstruido no se toca');

const dirBom = fs.mkdtempSync(path.join(os.tmpdir(), 'sesion-bom-'));
fs.mkdirSync(path.join(dirBom, 'historial'));
fs.writeFileSync(path.join(dirBom, 'historial', '2026-12-02.json'), '\uFEFF' + JSON.stringify({
  dia: '2026-12-02',
  cuentas: { LFE0TEST00027: { trades: [{ at: '2026-12-02T16:00:00.000Z', pnl: 10, fuente: 'broker', neto: true }] } },
}));
assert.equal(tradesHistorial(dirBom, '2026-12-02', 'LFE0TEST00027').length, 1, 'un historial con BOM se lee');
assert.equal(huellaPrevia(dirBom, '2026-12-03', 'LFE0TEST00027'), true, 'la huella de otro día también lee el BOM');

console.log('sesion-saldo ok', iso(tarde));

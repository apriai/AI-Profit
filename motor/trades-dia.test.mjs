// El bróker a veces devuelve solo el último fill, y una línea con hora vieja
// en el registro cortaba el día. Con datos como los de una sesión real (varias
// cuentas, trades a los dos lados de la medianoche UTC, historial de la versión
// anterior) la 0.13.18 se queda en 1 trade y el arreglo muestra los 5.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { diaFarm } from './colchon.mjs';
import { leerCola } from './eventos-ventana.mjs';
import { roundTrips } from './pnl-sesion.mjs';
import { completarDia, guardadosDe, sumaPnl, unirEjecuciones } from './trades-dia.mjs';
import { ensamblar, leerColaVieja, prepararDiaReal } from './ensamble-dia.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trades-dia-'));
const fix = await prepararDiaReal(dir);

assert.equal(fix.dia, '2026-12-03');
assert.equal(diaFarm(Date.parse('2026-12-02T23:50:00.000Z')), '2026-12-03');
assert.equal(diaFarm(Date.parse('2026-12-03T00:10:00.000Z')), '2026-12-03');
assert.equal(diaFarm(Date.parse('2026-12-02T20:30:00.000Z')), '2026-12-02', 'antes de las 16:00 ET es otro día');
assert.equal(fix.ultimo.direccion, 'VENTA');
assert.equal(fix.ultimo.tamano, '3 MNQ');
assert.equal(fix.ultimo.pnl, 59);
assert.equal(roundTrips(fix.fills).length, 1);
assert.equal(fix.suma, 274);

const guardado = JSON.parse(fs.readFileSync(path.join(dir, 'historial', fix.dia + '.json'), 'utf8'));
assert.equal(guardado.cuentas[fix.A].trades[0].puntos, undefined, 'el archivo viejo no trae puntos');
assert.equal(guardado.cuentas[fix.A].trades[0].fuente, 'broker');
assert.equal(guardado.cuentas[fix.B].trades.length, 1);
assert.ok(!guardado.cuentas[fix.A].trades.some(t => t.at === '2026-12-02T23:50:00.000Z'), 'ese cierre solo está en el registro');

const fins = xs => xs.filter(x => x.type === 'fin_trade');
assert.equal(fins(leerCola(fix.eventos, fix.inicio)).length, 3);
assert.equal(fins(leerCola(fix.eventos, fix.inicio, 48)).length, 3, 'un trozo chico no puede perder el trade de antes de la línea vieja');
assert.equal(fins(leerColaVieja(fix.eventos, fix.inicio, 48)).length, 1, 'la lectura de 0.13.18 se queda en el último');

const crudo = completarDia(
  [
    { ...fix.ultimo, cuenta: 'LFE0…011', fuente: 'broker', neto: true },
    { at: '2026-12-02T23:50:00.000Z', direccion: 'COMPRA', tamano: '4 MNQ', pnl: 120, fuente: 'granja', cuenta: fix.A },
  ],
  guardadosDe(fix.historial).filter(t => diaFarm(Date.parse(t.at)) === fix.dia),
);
assert.equal(crudo.length, 5);
assert.equal(sumaPnl(crudo), 274);
assert.ok(crudo.some(t => t.at === '2026-12-02T23:50:00.000Z' && t.pnl === 120));
assert.ok(crudo.some(t => t.at === '2026-12-03T00:10:00.000Z' && t.pnl === -40));
assert.ok(crudo.some(t => t.cuenta === fix.B && t.pnl === 55));

const vieja = ensamblar(fix, 'vieja', 48);
const arreglo = ensamblar(fix, 'arreglo', 48);
assert.equal(vieja.cuerpo.trades.length, 1);
assert.equal(vieja.cuerpo.saldoDia, 59);
assert.equal(arreglo.cuerpo.trades.length, 5);
assert.equal(arreglo.cuerpo.n, 5);
assert.notEqual(arreglo.cuerpo.saldoDia, 59);
assert.ok(arreglo.cuerpo.trades.some(t => t.at === '2026-12-02T23:50:00.000Z'));
assert.ok(arreglo.cuerpo.trades.some(t => t.at === '2026-12-03T00:10:00.000Z'));
assert.ok(arreglo.trades.some(t => t.cuenta === fix.B));
console.log('  vieja=' + vieja.cuerpo.trades.length + ' saldo=' + vieja.cuerpo.saldoDia + '  arreglo=' + arreglo.cuerpo.trades.length + ' saldo=' + arreglo.cuerpo.saldoDia);

const separados = completarDia([
  { at: '2026-12-03T15:00:00.000Z', direccion: 'COMPRA', tamano: '1 MNQ', pnl: 10, fuente: 'broker', cuenta: 'LFE0…011' },
  { at: '2026-12-03T15:00:10.000Z', direccion: 'COMPRA', tamano: '1 MNQ', pnl: 12, fuente: 'broker', cuenta: 'LFE0…011' },
], []);
assert.equal(separados.length, 2, 'dos trades del bróker a 10 s no se funden');
const granja = { at: '2026-12-03T15:00:05.000Z', direccion: 'COMPRA', tamano: '1 MNQ', pnl: 99, fuente: 'granja', cuenta: fix.A };
assert.equal(completarDia([granja], [separados[1]]).length, 1);
assert.equal(completarDia([{ ...granja, tamano: '8 MNQ', pnl: 50 }], [separados[1]]).length, 2, 'otro tamaño a los 5 s es otro trade');

const guardado025 = { at: '2026-12-03T18:40:00.000Z', abierta: '2026-12-03T18:36:00.000Z', tamano: '1 MNQ', pnl: -413.5, pnlBruto: -412.5, comision: 1, entrada: 21000, salida: 20793.75, entradaProm: 21000, salidaProm: 20793.75, neto: true, fuente: 'broker', cuenta: 'LFE0TEST00025' };
const otraCuenta = { at: '2026-12-03T15:00:00.000Z', abierta: '2026-12-03T14:56:00.000Z', tamano: '1 MNQ', pnl: 10, fuente: 'broker', cuenta: 'LFE0TEST00027' };
const vivoAprox = { ...guardado025, cuenta: 'LFE0…025', pnl: -400, pnlBruto: -399, comision: 0, aprox: true };
const porClave = completarDia([vivoAprox], [guardado025, otraCuenta]);
assert.equal(porClave.length, 2, 'la cuenta activa no se come el trade de la otra');
const quedo = porClave.find(t => String(t.cuenta).includes('025'));
assert.equal(quedo.pnl, -413.5, 'un aproximado no pisa el neto del bróker');
assert.equal(quedo.pnlBruto, -412.5);
assert.equal(quedo.comision, 1);
assert.equal(quedo.entrada, 21000);
const vivoNeto = { ...guardado025, cuenta: 'LFE0…025', pnl: -400, pnlBruto: -399, comision: 1, neto: true, aprox: false, entrada: 1 };
const reemplazo = completarDia([vivoNeto], [guardado025]).find(t => String(t.cuenta).includes('025'));
assert.equal(reemplazo.pnl, -400, 'otro neto del bróker reemplaza el trade entero');
assert.equal(reemplazo.entrada, 1, 'no se mezcla la entrada guardada con el P&L nuevo');
assert.equal(reemplazo.pnlBruto, -399);
const sinComision = { ...guardado025, cuenta: 'LFE0…025' };
delete sinComision.comision;
assert.equal(completarDia([sinComision], [guardado025]).find(t => String(t.cuenta).includes('025')).comision, 1, 'un neto incompleto no borra la comisión guardada');
assert.equal(completarDia([], [guardado025, otraCuenta]).length, 2, 'sin fills se quedan los guardados');
assert.equal(completarDia([{ ...vivoAprox, abierta: '2026-12-03T18:30:00.000Z' }], [guardado025]).length, 2, 'otra apertura es otro trade');

const ahora = Date.parse('2026-12-03T19:00:00.000Z');
const prev = { cuenta: fix.A, ex: [
  { id: 'early-open', symbol: 'CME_MINI:MNQZ2026', price: 21000, qty: 4, side: 1, time: Date.parse('2026-12-02T23:46:00.000Z') },
  { id: 'early-close', symbol: 'CME_MINI:MNQZ2026', price: 21015, qty: 4, side: -1, time: Date.parse('2026-12-02T23:50:00.000Z') },
] };
const unido = unirEjecuciones(prev, { cuenta: fix.A, ex: fix.fills }, ahora);
assert.equal(unido.ex.length, 4, 'la lectura corta no borra los fills ya vistos');
assert.equal(roundTrips(unido.ex).length, 2);
assert.equal(unirEjecuciones(prev, { cuenta: fix.B, ex: fix.fills }, ahora).ex.length, 2, 'otra cuenta no se mezcla');
const viejo = unirEjecuciones(
  { cuenta: fix.A, ex: [{ id: 'ayer', symbol: 'CME_MINI:MNQZ2026', price: 1, qty: 1, side: 1, time: Date.parse('2026-12-01T00:00:00.000Z') }] },
  { cuenta: fix.A, ex: fix.fills },
  ahora,
);
assert.ok(!viejo.ex.some(x => x.id === 'ayer'));

const tl = fs.readFileSync(path.join(aqui, 'tradinglink.mjs'), 'utf8');
const ev = fs.readFileSync(path.join(aqui, 'eventos-ventana.mjs'), 'utf8');
assert.match(tl, /completarDia\(vivos, guardados\)/);
assert.match(tl, /unirEjecuciones\(execCache\.v, v\)/);
assert.match(ev, /seguidosViejos/);
assert.doesNotMatch(ev, /t < desdeMs\) \{ listo = true; break; \}/);

console.log('trades-dia ok');

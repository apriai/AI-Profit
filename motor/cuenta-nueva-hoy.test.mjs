// Cuenta de evaluación comprada hoy (LucidFlex 25K, 1 dic 2026): saldo 25,242, P&L total +242 desde 25,000.
// La granja la leyó por primera vez en 24,921 (ya había un −79 que el historial nunca tuvo) y el P&L de sesión
// salía +321 en vez de +242. Estas pruebas parten del estado ya guardado en la PC (sod.json, sesion-saldo.json,
// historial) y comprueban que se repara solo, sin borrar archivos.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  aplicarEnRespuesta, aplicarLectura, leerStore, inicioCuentaNueva, granjaConHistoria, registroNuevaEval,
  FUENTE_CUENTA_NUEVA, rangoFuente,
} from './sesion-saldo.mjs';

const HOY = '2026-12-01';
const AHORA = Date.parse('2026-12-01T19:30:00Z'); // 14:30 ET, sesión del 1 dic
const ID = 'LFE00000000000029';
const OTRA = 'LFE00000000000028';

// Los +321 que la granja sí vio, netos del bróker. El −79 de antes de la primera lectura no está.
const tradesVistos = [{ at: '2026-12-01T18:10:00.000Z', direccion: 'COMPRA', tamano: '1 MNQ', pnl: 321, fuente: 'broker', aprox: false }];

function montar({ sod029, snap029 = null, historial = { [HOY]: { [ID]: tradesVistos } }, extraSod = {}, otra = true }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuenta-nueva-'));
  const accounts = {
    ...(otra ? { [OTRA]: { day: HOY, bal: 25100, inicio: 25000, lastBal: 25154, type: 'eval', prev: { day: '2026-11-30', pnl: 54 } } } : {}),
    ...(sod029 ? { [ID]: sod029 } : {}),
    ...extraSod,
  };
  fs.writeFileSync(path.join(dir, 'sod.json'), JSON.stringify({ accounts, daily: {} }));
  if (snap029) fs.writeFileSync(path.join(dir, 'sesion-saldo.json'), JSON.stringify({ cuentas: { [ID]: snap029 } }));
  fs.mkdirSync(path.join(dir, 'historial'));
  for (const [dia, cuentas] of Object.entries(historial)) {
    fs.writeFileSync(path.join(dir, 'historial', `${dia}.json`), JSON.stringify({ dia, cuentas: Object.fromEntries(Object.entries(cuentas).map(([k, trades]) => [k, { trades }])) }));
  }
  return dir;
}
const sodMala = extra => ({ day: HOY, bal: 24921, inicio: 25000, planSaldo: '25K', plan: '25K', lastBal: 25242, type: 'eval', ...extra });
const leer = (dir, bal = 25242, id = ID) => aplicarEnRespuesta({ ok: true, accounts: [{ name: id, balance: bal }, { name: OTRA, balance: 25154 }] }, { dir, state: { accounts: {} }, now: AHORA });
const cuenta = (r, id = ID) => r.accounts.find(a => a.name === id);

// 1. sod con la marca «primera lectura» y la foto congelada por el código viejo («saldo ya visto…», 24,921).
{
  const dir = montar({
    sod029: sodMala({ sesionFuente: 'primera lectura', sesionFiable: true }),
    snap029: { [HOY]: { balance: 24921, at: '2026-12-01T15:00:00.000Z', fuente: 'saldo ya visto al empezar la sesión' } },
  });
  const c = cuenta(leer(dir));
  assert.equal(c.sessionStartBalance, 25000);
  assert.equal(c.sessionPnl, 242, 'la sesión de una cuenta de hoy es el P&L total');
  assert.equal(c.sessionFuente, FUENTE_CUENTA_NUEVA);
  const guardado = leerStore(dir).cuentas[ID][HOY];
  assert.equal(guardado.balance, 25000, 'la foto mala se reemplaza en el archivo');
  assert.equal(guardado.corregidoDe, 24921);
  // Idempotente: otra lectura no cambia nada ni vuelve a escribir.
  assert.equal(cuenta(leer(dir, 25300)).sessionPnl, 300);
  assert.equal(cuenta(leer(dir, 25242)).sessionStartBalance, 25000);
}

// 2. Sin la marca (entrada de una versión vieja) y con la misma foto congelada.
{
  const dir = montar({
    sod029: sodMala({}),
    snap029: { [HOY]: { balance: 24921, at: '2026-12-01T15:00:00.000Z', fuente: 'saldo ya visto al empezar la sesión' } },
  });
  const c = cuenta(leer(dir));
  assert.equal(c.sessionStartBalance, 25000);
  assert.equal(c.sessionPnl, 242);
  assert.equal(c.sessionFuente, FUENTE_CUENTA_NUEVA);
}

// 3. Sin marca y sin foto: se crea en el saldo del plan, no en 24,921.
{
  const c = cuenta(leer(montar({ sod029: sodMala({}) })));
  assert.equal(c.sessionStartBalance, 25000);
  assert.equal(c.sessionPnl, 242);
}

// 4. La foto que dejó 0.13.15 (saldo − trades del historial = 24,921: el mismo error).
{
  const dir = montar({
    sod029: sodMala({ sesionFuente: 'primera lectura', sesionFiable: true }),
    snap029: { [HOY]: { balance: 24921, at: '2026-12-01T16:00:00.000Z', fuente: 'saldo menos trades del bróker' } },
  });
  assert.equal(cuenta(leer(dir)).sessionPnl, 242);
}

// 5. El −79 no era una comisión que crece con los trades: con más trades vistos el desfase de 79 sigue igual.
{
  const dir = montar({
    sod029: sodMala({ sesionFuente: 'primera lectura', sesionFiable: true }),
    historial: { [HOY]: { [ID]: [...tradesVistos, { at: '2026-12-01T18:40:00.000Z', direccion: 'VENTA', tamano: '1 MNQ', pnl: -172, fuente: 'broker', aprox: false }] } },
  });
  assert.equal(cuenta(leer(dir, 25070)).sessionPnl, 70, 'sesión = total (25,070 − 25,000), no 149');
}

// 6. NO se repara: la cuenta ya operaba otro día (historial de otro día o foto de otra sesión).
{
  const dirH = montar({
    sod029: sodMala({ sesionFuente: 'primera lectura', sesionFiable: true }),
    historial: { [HOY]: { [ID]: tradesVistos }, '2026-11-30': { [ID]: [{ at: '2026-11-30T17:00:00.000Z', pnl: -79, fuente: 'broker', aprox: false }] } },
  });
  const c = cuenta(leer(dirH));
  assert.notEqual(c.sessionFuente, FUENTE_CUENTA_NUEVA, 'con historial de otro día no es una cuenta de hoy');
  assert.equal(c.sessionStartBalance, 24921, 'queda el inicio de saldo − trades del bróker');
  const dirS = montar({
    sod029: sodMala({ sesionFuente: 'primera lectura', sesionFiable: true }),
    snap029: { '2026-11-30': { balance: 25000, at: '2026-11-30T20:00:00.000Z', fuente: 'primera lectura' } },
  });
  assert.notEqual(cuenta(leer(dirS)).sessionFuente, FUENTE_CUENTA_NUEVA, 'con foto de otra sesión tampoco');
}

// 7. NO se repara: instalación nueva (todas las cuentas son de hoy, ninguna con día anterior).
{
  const sodNuevo = { day: HOY, bal: 25300, inicio: 25000, lastBal: 25400, type: 'eval' };
  const dir = montar({ sod029: sodMala({}), otra: false, extraSod: { [OTRA]: sodNuevo } });
  assert.equal(cuenta(leer(dir)).sessionStartBalance, 24921, 'sin historia de la granja no se inventa el saldo del plan');
  const dir2 = montar({ sod029: sodMala({ sesionFuente: 'primera lectura', sesionFiable: true }), otra: false, extraSod: { [OTRA]: { ...sodNuevo, sesionFuente: 'primera lectura' } } });
  assert.notEqual(cuenta(leer(dir2)).sessionFuente, FUENTE_CUENTA_NUEVA);
}

// 8. NO se repara: fondeada, cuenta con día anterior (la marca vieja se arrastraba al cambiar de día) o saldo del bróker.
{
  const dirF = montar({ sod029: sodMala({ type: 'funded' }) });
  assert.notEqual(cuenta(leer(dirF)).sessionFuente, FUENTE_CUENTA_NUEVA);
  // Cuenta 028 con la marca arrastrada de ayer y su saldo de inicio bueno (25,100): manda el saldo ya visto, no la primera lectura.
  const dirP = montar({ sod029: sodMala({ sesionFuente: 'primera lectura' }), extraSod: { [OTRA]: { day: HOY, bal: 25100, inicio: 25000, lastBal: 25154, type: 'eval', prev: { day: '2026-11-30', pnl: 54 }, sesionFuente: 'primera lectura' } } });
  const r = leer(dirP);
  assert.equal(cuenta(r, OTRA).sessionStartBalance, 25100);
  assert.equal(cuenta(r, OTRA).sessionPnl, 54);
  const dirB = montar({ sod029: sodMala({ bal: 24950, sesionFuente: 'saldo de sesión del bróker', sesionFiable: true }) });
  assert.equal(cuenta(leer(dirB)).sessionStartBalance, 24950, 'el saldo de sesión del bróker no se pisa');
  assert.notEqual(cuenta(leer(dirB)).sessionFuente, FUENTE_CUENTA_NUEVA);
}

// 9. Funciones puras.
{
  const sod = { [OTRA]: { day: HOY, prev: { pnl: 1 } }, [ID]: sodMala({ sesionFuente: 'primera lectura' }) };
  assert.equal(inicioCuentaNueva(ID, sod[ID], sod, { session: HOY, huella: () => false }), 25000);
  assert.equal(inicioCuentaNueva(ID, sod[ID], sod, { session: HOY, huella: () => true }), null);
  assert.equal(inicioCuentaNueva(ID, { ...sod[ID], day: '2026-11-30' }, sod, { session: HOY }), null);
  assert.equal(inicioCuentaNueva(ID, { ...sod[ID], prev: { pnl: 1 } }, sod, { session: HOY }), null);
  assert.equal(granjaConHistoria(sod, ID, HOY), true);
  assert.equal(granjaConHistoria({ [ID]: sod[ID] }, ID, HOY), false, 'una sola cuenta no es historia');
  const reg = registroNuevaEval({ day: HOY, balance: 25242, sessionStart: null, planStart: 25000, plan: '25K' });
  assert.equal(reg.bal, 25000);
  assert.equal(reg.dayPnl, 242);
  assert.equal(reg.sesionFuente, FUENTE_CUENTA_NUEVA);
  assert.equal(registroNuevaEval({ day: HOY, balance: 25242, sessionStart: 24950, planStart: 25000 }).bal, 24950, 'el bróker manda');
  assert.equal(registroNuevaEval({ day: HOY, balance: 25242, planStart: 25000, huella: true }).bal, 25242, 'con huella previa: primera lectura');
  // La primera lectura no sigue al saldo: una foto igual de débil no se mueve.
  const store = { cuentas: {} };
  aplicarLectura(store, { id: ID, balance: 24921, now: AHORA });
  assert.equal(aplicarLectura(store, { id: ID, balance: 25242, now: AHORA }).sessionStartBalance, 24921);
  assert.ok(rangoFuente(FUENTE_CUENTA_NUEVA) > rangoFuente('saldo ya visto al empezar la sesión'));
}

// 10. tradinglink: al cambiar de día no se arrastra el letrero, y la reparación usa la misma regla.
{
  const src = fs.readFileSync(new URL('./tradinglink.mjs', import.meta.url), 'utf8');
  assert.match(src, /function sinFuenteSesion\(s\)/);
  assert.match(src, /\.\.\.sinFuenteSesion\(s\)/);
  assert.match(src, /inicioCuentaNueva\(c\.id, s, sod\.accounts/);
  assert.match(src, /!granjaConHistoria\(sod\.accounts, c\.id, day\)/);
}

console.log('cuenta-nueva-hoy ok');

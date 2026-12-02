// El P&L del día tiene que sumar todos los trades y moverse cuando cierra otro.
// En 0.13.16 pnlDiaCuenta se queda en el neto del historial: si ese archivo solo
// trae el último trade, el número no sigue el saldo. pnlDiaEnVivo usa el saldo
// vivo menos el inicio. Una primera lectura tardía sigue prefiriendo el historial
// cuando ese neto es más grande.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cerrarSesion } from './pnl-sesion.mjs';
import { pnlDiaCuenta, pnlDiaEnVivo, netoDeHistorial, FUENTE_CUENTA_NUEVA } from './sesion-saldo.mjs';

const FUENTE_VIEJA = 'primera lectura';

// Lo que hacía 0.13.17: el historial gana aunque el saldo ya se movió.
assert.equal(pnlDiaCuenta(50, 25200, 25000), 50, 'el helper viejo se queda en el último trade guardado');

// Evaluación comprada hoy. Historial con un solo trade (+50). El saldo ya es 25.200 (+200).
assert.equal(pnlDiaEnVivo({ netoHist: 50, balance: 25200, inicio: 25000, fuente: FUENTE_CUENTA_NUEVA }), 200);
// Cierra otro trade: el saldo pasa a 25.350 y el historial sigue en +50.
assert.equal(pnlDiaEnVivo({ netoHist: 50, balance: 25350, inicio: 25000, fuente: FUENTE_CUENTA_NUEVA }), 350);
// Cuando el historial alcanza al saldo, coinciden.
assert.equal(pnlDiaEnVivo({ netoHist: 350, balance: 25350, inicio: 25000, fuente: FUENTE_CUENTA_NUEVA }), 350);

// Cuenta que ya operaba. El día empezó en 25.100. El historial solo tiene el último (+40).
assert.equal(pnlDiaEnVivo({ netoHist: 40, balance: 25240, inicio: 25100, fuente: null }), 140);
assert.equal(pnlDiaEnVivo({ netoHist: 40, balance: 25310, inicio: 25100, fuente: 'saldo ya visto al empezar la sesión' }), 210);

// Primera lectura tardía: el historial tiene más movimiento que el saldo desde esa lectura.
assert.equal(pnlDiaEnVivo({ netoHist: 140, balance: 25240, inicio: 25200, fuente: FUENTE_VIEJA }), 140);
// Si después el saldo se aleja más que ese historial, manda el saldo.
assert.equal(pnlDiaEnVivo({ netoHist: 140, balance: 25400, inicio: 25200, fuente: FUENTE_VIEJA }), 200);

// Sin saldo, queda el neto del historial. Sin ninguno, null.
assert.equal(pnlDiaEnVivo({ netoHist: 80, balance: null, inicio: null }), 80);
assert.equal(pnlDiaEnVivo({}), null);

const trades = [
  { pnl: 120, neto: true },
  { pnl: -40, neto: true },
  { pnl: 80, neto: true },
  { pnl: 15, neto: true },
];
const id = 'LFE00000000000011';
const hist = { cuentas: { [id]: { trades: trades.slice() } } };
assert.equal(netoDeHistorial(hist, id, t => cerrarSesion(t, {})).neto, 175, 'suma los cuatro, no el último');
hist.cuentas[id].trades.push({ pnl: 60, neto: true });
assert.equal(netoDeHistorial(hist, id, t => cerrarSesion(t, {})).neto, 235, 'el cierre nuevo entra en la suma');

const motor = fs.readFileSync(new URL('./tradinglink.mjs', import.meta.url), 'utf8');
assert.match(motor, /pnlDiaEnVivo\(/, 'el P&L que se guarda usa el saldo vivo');
assert.doesNotMatch(motor, /return pnlDiaCuenta\(netoSesionGuardado/, 'ya no se queda en el neto viejo del historial');

console.log('pnl-dia-vivo ok');

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { instanteExpira } from './gex.mjs';
import {
  GEX_WALLS_NOMBRE, HORAS_ET, CABECERAS, URLS, URLS_COTIZ, gammaBS, gexDe, contratos0dte, nivelesEtf, zeroGamma, aNq,
  ANCHO_ZONA, decidirMigracionAncho, expresionMigrarAncho,
  valoresInputs, turnoActual, diaDeMercado, expresionAplicar, expresionPrecioNq, crearGexWalls, lineaWalls,
  proximoVencimiento, R, horasEntre, horasParedes, HORARIO, CORTE_APERTURA, CORTES_EXTRA, INPUTS, INPUTS_BASE, INPUTS_NQ, preciosNqFijos,
  UMBRAL_TOP2, BIT_TOP2, evaluarTop2, textoTop5, registroTop5,
  horaPrecioCboe, cotizacionDeYahoo, resolverLado, aplicarLados, bajarCotizacion, textoRatio, VENTANA_VIVO_MS,
  VELAS_RATIO_MIN, VELAS_RATIO_MAX, mediana, velasAlineadas, barrasNqDelCorte, atrasoChartMin, ratiosDelCorte, partesET,
  TICK_NQ, aTickNq, mismoNivel, canonizarNiveles, textoUnido, aNqRatio,
} from './gex-walls.mjs';

// Horario: 09:30 pasa a 09:25 y se añade 09:45. Después de las 10:00, cada 30 minutos.
assert.deepEqual(HORARIO, { desde: '08:00', hasta: '16:00', cadaMin: 30 });
assert.deepEqual(CORTE_APERTURA, { quita: '09:30', pone: '09:25' });
assert.deepEqual(CORTES_EXTRA, ['09:45']);
assert.ok(horasEntre('08:00', '16:00', 30).includes('09:30'));
assert.deepEqual(HORAS_ET, horasParedes('08:00', '16:00', 30));
{
  const esperado = horasEntre('08:00', '16:00', 30).map(h => h === '09:30' ? '09:25' : h);
  esperado.push('09:45');
  esperado.sort((a, b) => {
    const [ah, am] = a.split(':').map(Number);
    const [bh, bm] = b.split(':').map(Number);
    return ah * 60 + am - (bh * 60 + bm);
  });
  assert.deepEqual(HORAS_ET, esperado);
}
assert.equal(HORAS_ET[0], '08:00');
assert.equal(HORAS_ET[1], '08:30');
assert.equal(HORAS_ET[2], '09:00');
assert.equal(HORAS_ET[3], '09:25');
assert.equal(HORAS_ET[4], '09:45');
assert.equal(HORAS_ET[5], '10:00');
assert.equal(HORAS_ET[6], '10:30');
assert.equal(HORAS_ET.at(-1), '16:00');
assert.equal(HORAS_ET.length, 18);
assert.ok(!HORAS_ET.includes('09:30'));
assert.ok(!HORAS_ET.includes('09:50'));
assert.ok(!HORAS_ET.includes('16:30'));
// Cabeceras de CBOE de la especificación.
assert.match(CABECERAS['User-Agent'], /Chrome\/130/);
assert.equal(CABECERAS.Referer, 'https://www.cboe.com/');
assert.equal(CABECERAS.Origin, 'https://www.cboe.com');
assert.equal(URLS.QQQ, 'https://cdn-api.cboe.com/api/global/delayed_quotes/options/QQQ.json');
assert.equal(URLS.SPY, 'https://cdn-api.cboe.com/api/global/delayed_quotes/options/SPY.json');

// Media sesión: el día después de Thanksgiving vence a la 1:00 PM ET (18:00 UTC). Un día normal, 4:00 PM.
assert.equal(new Date(instanteExpira(2026, 11, 27)).toISOString(), '2026-11-27T18:00:00.000Z');
assert.equal(new Date(instanteExpira(2026, 12, 24)).toISOString(), '2026-12-24T18:00:00.000Z');
assert.equal(new Date(instanteExpira(2026, 11, 30)).toISOString(), '2026-11-30T21:00:00.000Z');
assert.equal(diaDeMercado(Date.parse('2026-11-26T15:00:00Z')), false); // Thanksgiving
assert.equal(diaDeMercado(Date.parse('2026-11-28T15:00:00Z')), false); // sábado
assert.equal(diaDeMercado(Date.parse('2026-11-27T15:00:00Z')), true);
assert.equal(turnoActual(Date.parse('2026-11-27T12:59:00Z')), null); // 7:59 ET
assert.equal(turnoActual(Date.parse('2026-11-27T13:00:00Z')), '2026-11-27 08:00');
assert.equal(turnoActual(Date.parse('2026-11-27T13:30:00Z')), '2026-11-27 08:30');
assert.equal(turnoActual(Date.parse('2026-11-27T14:24:00Z')), '2026-11-27 09:00'); // 9:24 todavía es el de las 9:00
assert.equal(turnoActual(Date.parse('2026-11-27T14:25:00Z')), '2026-11-27 09:25');
assert.equal(turnoActual(Date.parse('2026-11-27T14:35:00Z')), '2026-11-27 09:25');
assert.equal(turnoActual(Date.parse('2026-11-27T14:44:00Z')), '2026-11-27 09:25'); // 9:44 todavía es el de las 09:25
assert.equal(turnoActual(Date.parse('2026-11-27T14:45:00Z')), '2026-11-27 09:45');
assert.equal(turnoActual(Date.parse('2026-11-27T14:50:00Z')), '2026-11-27 09:45'); // 9:50 ET pertenece al corte de las 09:45
assert.equal(turnoActual(Date.parse('2026-11-27T14:59:00Z')), '2026-11-27 09:45');
assert.equal(turnoActual(Date.parse('2026-11-27T15:00:00Z')), '2026-11-27 10:00');
assert.equal(turnoActual(Date.parse('2026-12-02T14:24:00Z')), '2026-12-02 09:00');
assert.equal(turnoActual(Date.parse('2026-12-02T14:25:00Z')), '2026-12-02 09:25');
assert.equal(turnoActual(Date.parse('2026-12-02T14:44:00Z')), '2026-12-02 09:25');
assert.equal(turnoActual(Date.parse('2026-12-02T14:45:00Z')), '2026-12-02 09:45');
assert.equal(turnoActual(Date.parse('2026-12-02T14:50:00Z')), '2026-12-02 09:45'); // 9:50 ET del 2 dic
assert.equal(turnoActual(Date.parse('2026-12-02T14:59:00Z')), '2026-12-02 09:45');
assert.equal(turnoActual(Date.parse('2026-12-02T15:00:00Z')), '2026-12-02 10:00');
assert.equal(turnoActual(Date.parse('2026-11-27T16:10:00Z')), '2026-11-27 11:00');
assert.equal(turnoActual(Date.parse('2026-11-27T17:00:00Z')), '2026-11-27 12:00');
assert.equal(turnoActual(Date.parse('2026-11-27T21:00:00Z')), '2026-11-27 16:00');
assert.equal(turnoActual(Date.parse('2026-11-27T21:20:00Z')), '2026-11-27 16:00'); // después de las 16:00 se queda el último
assert.equal(turnoActual(Date.parse('2026-11-26T17:00:00Z')), null);

// Black-Scholes de la especificación (r = 0.04).
const S = 100, K = 101, iv = 0.2, T = 30 / 525600, r = 0.04;
const d1 = (Math.log(S / K) + (r + iv * iv / 2) * T) / (iv * Math.sqrt(T));
const esperado = Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI) / (S * iv * Math.sqrt(T));
assert.ok(Math.abs(gammaBS(S, K, iv, T) - esperado) < 1e-15);
assert.equal(gammaBS(S, K, 0, T), 0);
assert.equal(gexDe(0.05, 10, 100), 0.05 * 10 * 100 * 100 * 100 * 0.01);

// 9:50 ET del 27/11 (media sesión): T = 190 minutos ÷ 525,600.
const AHORA = Date.parse('2026-11-27T14:50:00Z');
const json = { data: { current_price: 100, options: [
  { option: 'QQQ261127C00105000', gamma: 0.08, open_interest: 1000, iv: 0.2 },
  { option: 'QQQ261127C00102000', gamma: 0.10, open_interest: 300, iv: 0.2 },
  { option: 'QQQ261127P00095000', gamma: 0.06, open_interest: 2000, iv: 0.25 },
  { option: 'QQQ261127P00098000', gamma: 0, open_interest: 400, iv: 0.22 }, // sin gamma de CBOE → BS
  { option: 'QQQ261127C00099000', gamma: 0.2, open_interest: 0, iv: 0.2 }, // OI 0 → fuera
  { option: 'QQQ261130C00100000', gamma: 9, open_interest: 99999, iv: 0.2 }, // no es 0DTE
] } };
const base = contratos0dte(json, AHORA);
assert.equal(base.contratos.length, 4);
assert.ok(base.contratos.every(c => Math.abs(c.T - 190 / 525600) < 1e-12));
const niv = nivelesEtf(json, AHORA);
assert.equal(niv.contratos, 4);
assert.equal(niv.call, 105); // 0.08×1000 > 0.10×300
assert.equal(niv.put, 95);
const gBS98 = gammaBS(100, 98, 0.22, 190 / 525600);
const put98 = gexDe(gBS98, 400, 100);
const put95 = gexDe(0.06, 2000, 100);
const call105 = gexDe(0.08, 1000, 100);
assert.equal(niv.top, [[105, call105], [95, put95], [98, put98], [102, gexDe(0.1, 300, 100)]].sort((a, b) => b[1] - a[1])[0][0]);
assert.ok(niv.zeroGamma === null || (niv.zeroGamma >= 95 && niv.zeroGamma <= 105));
// Sin 0DTE (Thanksgiving): nada. El vencimiento más próximo es el 27 (media sesión).
const THANKS = Date.parse('2026-11-26T15:00:00Z');
assert.equal(nivelesEtf(json, THANKS).contratos, 0);
assert.equal(proximoVencimiento(json, THANKS).clave, '2026-11-27');
assert.equal(nivelesEtf(json, THANKS, R, '2026-11-27').contratos, 4);
assert.equal(nivelesEtf(json, THANKS, R, '2026-11-27').call, 105);
// Después del vencimiento de media sesión (1:00 PM ET): nada de 0DTE; el próximo es el 30.
assert.equal(nivelesEtf(json, Date.parse('2026-11-27T18:01:00Z')).contratos, 0);
assert.equal(proximoVencimiento(json, Date.parse('2026-11-27T18:01:00Z')).clave, '2026-11-30');
assert.equal(proximoVencimiento(json, AHORA).clave, '2026-11-27');

// Zero Gamma: cruce interpolado más cercano al spot, rejilla ±5 % en 0.1 %.
const zgJson = { data: { current_price: 100, options: [
  { option: 'QQQ261127C00102000', gamma: 0.1, open_interest: 1000, iv: 0.2 },
  { option: 'QQQ261127P00098000', gamma: 0.1, open_interest: 1000, iv: 0.2 },
] } };
const zg = nivelesEtf(zgJson, AHORA).zeroGamma;
assert.ok(zg > 99.5 && zg < 100.5, `zero gamma simétrico cerca de 100: ${zg}`);
assert.equal(zeroGamma([{ tipo: 'C', strike: 100, oi: 10, iv: 0.2, T: 0.001 }], 100), null);

// NQ = ETF × (NQ ÷ ETF), a 0.25.
assert.equal(aNq(650, 26302, 636.86), Math.round(650 * 26302 / 636.86 * 4) / 4);
assert.equal(aNq(650, 26302, 636.86) % 0.25, 0);
assert.equal(aNq(0, 26302, 636.86), null);
// El mismo strike sale el mismo precio de NQ (el Pine compara con ==). Un dólar de strike no se aplasta al tick de 0.25.
{
  const qF = { spot: 650.62, call: 650, put: 650, top: 640, zeroGamma: 651.86, call2: 660, put2: 660 };
  const sF = { spot: 728.32, call: 730, put: 727, top: 727, zeroGamma: 735.7, call2: 735, put2: 730 };
  const f = preciosNqFijos(qF, sF, 26779);
  assert.equal(f.nqQqqCall, f.nqQqqPut);
  assert.equal(f.nqQqqCall, aNq(650, 26779, 650.62));
  assert.equal(f.nqSpyPut, f.nqSpyTop);
  assert.equal(f.nqSpyCall2, aNq(735, 26779, 728.32));
  assert.equal(f.nqQqqCall2, aNq(660, 26779, 650.62));
  assert.ok(Math.abs(f.nqQqqCall - f.nqQqqTop) >= 1);
  assert.ok(Math.abs(aNq(650, 26779, 650.62) - aNq(651, 26779, 650.62)) >= 1);
  assert.equal(f.nqRatioQqq, Math.round((26779 / 650.62) * 10000) / 10000);
  assert.equal(f.nqRatioSpy, Math.round((26779 / 728.32) * 10000) / 10000);
  assert.equal(JSON.parse(JSON.stringify(f)).nqQqqCall, f.nqQqqPut);
  assert.equal(preciosNqFijos({ spot: 0 }, { spot: 0 }, 26779), null);
  assert.equal(preciosNqFijos(qF, sF, 0), null);
  assert.equal(preciosNqFijos({ spot: 100, call: null, put: null, top: null }, { spot: 100 }, 20000).nqQqqCall, 0);
}
assert.deepEqual(valoresInputs({ call: 650, put: 640, top: 640, zeroGamma: 643.6249 }, { call: 730, put: 700, top: 700, zeroGamma: null }),
  { qqqCall: 650, qqqPut: 640, qqqTop: 640, spyCall: 730, spyPut: 700, spyTop: 700, qqqZG: 643.62, spyZG: 0,
    qqqCall2: 0, qqqPut2: 0, spyCall2: 0, spyPut2: 0, qqqFlags: 0, spyFlags: 0,
    qqqTop2: 0, qqqTop2Pct: 0, spyTop2: 0, spyTop2Pct: 0,
    qqqTopSign: 0, qqqTop2Sign: 0, spyTopSign: 0, spyTop2Sign: 0 });

// La expresión solo toca los inputs del estudio.
const expr = expresionAplicar({ qqqCall: 650 });
new vm.Script(expr);
assert.match(expr, /setInputValues/);
assert.match(expr, /Live ratio/);
assert.match(expr, /Gex - Put\/Call Walls/);
assert.doesNotMatch(expr, /placeOrder|closePosition|activeBroker|setSymbol|createShape/);
// Solo quita el estudio propio, solo si pide reparar y solo si está dañado (sin sus inputs in_N).
assert.equal((expr.match(/removeEntity/g) || []).length, 2);
assert.match(expr, /if\(vistos===0 && danado\(actual\)\)\{\s*if\(J\.reparar && typeof c\.removeEntity==='function'\)\{ try\{ c\.removeEntity\(id\)/);
// Nunca vuelve a escribir la lista completa de getInputValues (incluye los inputs internos de Pine).
assert.doesNotMatch(expr, /setInputValues\(actual\)/);
assert.match(expr, /setInputValues\(cambios\)/);

// Motor: con el panel abierto el corte se descarga a su hora. La aplicación espera, y al cerrarse no vuelve a bajar.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-walls-'));
let reloj = Date.parse('2026-11-27T14:51:00Z');
let panel = true;
let bajadas = 0;
const aplicados = [];
const w = crearGexWalls({
  dir,
  ahora: () => reloj,
  bloqueado: () => panel,
  bajar: async (sym) => { bajadas++; return { json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 7 }; },
  aplicar: async (v) => { aplicados.push(v); return { ok: true, cambio: true }; },
});
const pendiente945 = await w.correr();
assert.equal(pendiente945.saltado, 'panel');
assert.equal(pendiente945.descargado, true);
assert.equal(bajadas, 2);
assert.equal(aplicados.length, 0);
assert.equal(w.estado().turno, '2026-11-27 09:45');
assert.equal(w.estado().aplicado, false);
panel = false;
const uno = await w.correr();
assert.equal(uno.ok, true);
assert.equal(bajadas, 2, 'al cerrar el panel aplica el corte ya descargado');
assert.equal(aplicados.length, 1);
assert.equal(aplicados[0].qqqCall, 105);
assert.equal(w.estado().turno, '2026-11-27 09:45');
assert.equal(w.estado().aplicado, true);
const log = fs.readFileSync(path.join(dir, 'gex.log'), 'utf8');
assert.match(log, /walls 2026-11-27 09:45 descarga QQQ 7 ms · SPY 7 ms · cálculo \d+ ms \(zero γ \d+ ms\) · aplicar \d+ ms · total \d+ ms/);
// Mismo turno: no vuelve a bajar.
assert.equal((await w.correr()).nada, true);
assert.equal(bajadas, 2);
// 11:00 con un trade abierto: se descarga; al cerrarse se aplica sin otra descarga.
reloj = Date.parse('2026-11-27T16:00:30Z');
panel = true;
assert.equal((await w.correr()).saltado, 'panel');
assert.equal(bajadas, 4);
assert.equal(aplicados.length, 1);
panel = false;
assert.equal((await w.correr()).ok, true);
assert.equal(bajadas, 4);
assert.equal(aplicados.length, 2);
assert.equal(w.estado().turno, '2026-11-27 11:00');
// 12:30 ET (media sesión, aún antes del vencimiento de la 1:00 PM) con el panel o un trade abierto: se descarga; al cerrarse se aplica una vez.
reloj = Date.parse('2026-11-27T17:30:00Z');
panel = true;
assert.equal((await w.correr()).saltado, 'panel');
assert.equal(bajadas, 6);
assert.equal(aplicados.length, 2);
panel = false;
const tarde = await w.correr();
assert.equal(tarde.ok, true, JSON.stringify(tarde));
assert.equal(bajadas, 6);
assert.equal(aplicados.length, 3);
assert.equal(w.estado().turno, '2026-11-27 12:30');
assert.equal((await w.correr()).nada, true);
// Feriado sin niveles guardados: se calculan los del vencimiento más próximo y se guardan.
const dirFer = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-fer-nuevo-'));
const aplicadosFer = [];
let bajoFer = 0;
const ferNuevo = crearGexWalls({
  dir: dirFer,
  ahora: () => Date.parse('2026-11-26T15:00:00Z'),
  bajar: async (sym) => { bajoFer++; return { json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 7 }; },
  aplicar: async (v) => { aplicadosFer.push(v); return { ok: true, cambio: true }; },
});
const rFer = await ferNuevo.correr();
assert.equal(rFer.ok, true);
assert.equal(bajoFer, 2);
assert.equal(aplicadosFer.length, 1);
assert.equal(aplicadosFer[0].qqqCall, 105);
assert.match(fs.readFileSync(path.join(dirFer, 'gex.log'), 'utf8'), /ultimo dato \(vencimiento 2026-11-27\)/);
assert.ok(fs.existsSync(path.join(dirFer, 'gex-niveles.json')));
assert.equal(ferNuevo.estado().turno, 'arranque');
assert.equal((await ferNuevo.correr()).nada, true, 'ya aplicado: no vuelve a bajar en el feriado');
assert.equal(bajoFer, 2);
// Lo último calculado se guarda y, tras un reinicio en feriado, se vuelve a poner en el estudio sin bajar nada.
assert.ok(fs.existsSync(path.join(dir, 'gex-niveles.json')));
const reaplicados = [];
let bajo = 0;
const reinicio = crearGexWalls({
  dir, ahora: () => Date.parse('2026-11-26T15:00:00Z'),
  bajar: async () => { bajo++; throw new Error('no'); },
  aplicar: async (v) => { reaplicados.push(v); return { ok: true, cambio: true }; },
});
assert.equal((await reinicio.correr()).ok, true);
assert.equal(bajo, 0);
assert.equal(reaplicados.length, 1);
assert.equal(reaplicados[0].qqqCall, 105);
assert.equal(reinicio.estado().turno, '2026-11-27 12:30');
assert.equal((await reinicio.correr()).nada, true, 'ya aplicado: no vuelve a escribir');
// Archivo roto o incompleto: se ignora y se calcula el vencimiento próximo (sin pegarle a CBOE de verdad).
const dirLimpio = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-fer-'));
fs.writeFileSync(path.join(dirLimpio, 'gex-niveles.json'), '{"turno":"x","valores":{"qqqCall":1}}');
const aplicadosRoto = [];
let bajoRoto = 0;
const roto = crearGexWalls({
  dir: dirLimpio,
  ahora: () => Date.parse('2026-11-26T15:00:00Z'),
  bajar: async (sym) => { bajoRoto++; return { json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 7 }; },
  aplicar: async (v) => { aplicadosRoto.push(v); return { ok: true, cambio: true }; },
});
assert.equal((await roto.correr()).ok, true);
assert.equal(bajoRoto, 2);
assert.equal(aplicadosRoto[0].qqqCall, 105);
assert.match(fs.readFileSync(path.join(dirLimpio, 'gex.log'), 'utf8'), /ultimo dato \(vencimiento 2026-11-27\)/);

// En un día de mercado el horario normal sustituye el «ultimo dato» por los 0DTE del día.
{
  const dirR = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-reemplazo-'));
  let relojR = Date.parse('2026-11-26T15:00:00Z');
  const aplicadosR = [];
  const wr = crearGexWalls({
    dir: dirR,
    ahora: () => relojR,
    bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 7 }),
    aplicar: async (v) => { aplicadosR.push({ t: relojR, v }); return { ok: true, cambio: true }; },
  });
  assert.equal((await wr.correr()).ok, true);
  assert.match(fs.readFileSync(path.join(dirR, 'gex.log'), 'utf8'), /ultimo dato \(vencimiento 2026-11-27\)/);
  assert.equal(wr.estado().turno, 'arranque');
  relojR = Date.parse('2026-11-27T14:51:00Z');
  assert.equal((await wr.correr()).ok, true);
  assert.equal(wr.estado().turno, '2026-11-27 09:45');
  const lineas = fs.readFileSync(path.join(dirR, 'gex.log'), 'utf8').trim().split('\n');
  assert.match(lineas[lineas.length - 1], /walls 2026-11-27 09:45/);
  assert.doesNotMatch(lineas[lineas.length - 1], /ultimo dato/);
  assert.equal(aplicadosR[1].v.qqqCall, 105);
}

// Estudio dañado: se pide quitarlo una sola vez por sesión; después de quitarlo se avisa para reinstalar y se reintenta pasado el plazo.
{
  const dirD = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-danado-'));
  let relojD = Date.parse('2026-11-27T14:51:00Z');
  const pedidos = [];
  let avisos = 0;
  let estadoEstudio = 'danado';
  const wd = crearGexWalls({
    dir: dirD,
    ahora: () => relojD,
    alQuitar: () => { avisos++; },
    bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 7 }),
    aplicar: async (v, op) => {
      pedidos.push(op && op.reparar);
      if (estadoEstudio === 'danado') { estadoEstudio = 'quitado'; return { ok: false, motivo: 'estudio dañado: lo quité para reinstalarlo', quitado: true }; }
      if (estadoEstudio === 'quitado') return { ok: false, motivo: 'no está en el gráfico' };
      return { ok: true, cambio: true };
    },
  });
  assert.ok((await wd.correr()).error);
  assert.equal(avisos, 1);
  assert.deepEqual(pedidos, [true]);
  relojD += 2000;
  assert.equal((await wd.correr()).espera, true, 'aún no pasan los 4 s: no insiste');
  relojD += 3000;
  assert.ok((await wd.correr()).error); // aún no reinstalado
  assert.deepEqual(pedidos, [true, false], 'después de quitar una vez, ya no pide quitar');
  estadoEstudio = 'sano';
  relojD += 5000;
  assert.equal((await wd.correr()).ok, true, 'reaplica a los pocos segundos, sin esperar 2 min');
  assert.equal(avisos, 1);
}

// Ojo apagado: no baja ni calcula, ni al arrancar ni en un horario.
{
  const dirO = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ojo-off-'));
  fs.writeFileSync(path.join(dirO, 'gex-niveles.json'), JSON.stringify({
    turno: '2026-11-27 09:30', at: 't',
    valores: { qqqCall: 105, qqqPut: 95, qqqTop: 105, spyCall: 0, spyPut: 0, spyTop: 0, qqqZG: 0, spyZG: 0 },
  }));
  let bajoO = 0, aplicadosO = [];
  let ojo = false;
  const wo = crearGexWalls({
    dir: dirO,
    ahora: () => Date.parse('2026-11-27T14:51:00Z'),
    visible: () => ojo,
    bajar: async () => { bajoO++; throw new Error('no debería bajar'); },
    aplicar: async (v) => { aplicadosO.push(v); return { ok: true, cambio: true }; },
  });
  assert.equal((await wo.correr()).saltado, 'ojo');
  assert.equal(bajoO, 0);
  assert.equal(aplicadosO.length, 0);
  assert.match(fs.readFileSync(path.join(dirO, 'gex.log'), 'utf8'), /ojo apagado: no calcula/);
  assert.equal((await wo.correr()).saltado, 'ojo');
  assert.equal(fs.readFileSync(path.join(dirO, 'gex.log'), 'utf8').trim().split('\n').length, 1, 'un solo aviso');
  // Al prender: primero lo guardado (sin bajar), luego un cálculo nuevo que lo sustituye.
  let fase = 'antes';
  const dirP = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ojo-on-'));
  fs.copyFileSync(path.join(dirO, 'gex-niveles.json'), path.join(dirP, 'gex-niveles.json'));
  const aplicadosP = [];
  let bajoP = 0;
  const wp = crearGexWalls({
    dir: dirP,
    ahora: () => Date.parse('2026-11-27T14:51:00Z'),
    visible: () => true,
    bajar: async (sym) => {
      assert.equal(fase, 'calcular', 'no baja hasta haber mostrado lo guardado');
      assert.ok(aplicadosP.length >= 1, 'ya se escribió lo guardado');
      assert.equal(aplicadosP[0].qqqCall, 105);
      bajoP++;
      return { json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 7 };
    },
    aplicar: async (v) => { aplicadosP.push({ ...v }); return { ok: true, cambio: true }; },
  });
  fase = 'calcular';
  const pr = await wp.prender();
  assert.equal(pr.ok, true, JSON.stringify(pr));
  assert.equal(bajoP, 2);
  assert.ok(aplicadosP.length >= 2);
  assert.equal(aplicadosP[0].qqqCall, 105);
  const logP = fs.readFileSync(path.join(dirP, 'gex.log'), 'utf8');
  assert.match(logP, /al prender · ultimo guardado/);
  const lineasP = logP.trim().split('\n');
  assert.ok(lineasP.length >= 2, 'primero lo guardado, luego el cálculo');
  assert.match(lineasP[0], /ultimo guardado/);
  assert.doesNotMatch(lineasP[lineasP.length - 1], /al prender · ultimo guardado/);
  // Panel o trade abierto al prender: no escribe, sí recalcula, y al cerrarse aplica sin otra descarga.
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ojo-panel-'));
  fs.copyFileSync(path.join(dirO, 'gex-niveles.json'), path.join(dirB, 'gex-niveles.json'));
  let panelB = true, bajoB = 0, aplicadosB = [];
  const wb = crearGexWalls({
    dir: dirB,
    ahora: () => Date.parse('2026-11-27T14:51:00Z'),
    visible: () => true,
    bloqueado: () => panelB,
    bajar: async (sym) => { bajoB++; return { json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 7 }; },
    aplicar: async (v) => { aplicadosB.push(v); return { ok: true, cambio: true }; },
  });
  const pb = await wb.prender();
  assert.equal(pb.saltado, 'panel');
  assert.equal(pb.descargado, true);
  assert.equal(bajoB, 2);
  assert.equal(aplicadosB.length, 0);
  for (let i = 0; i < 4; i++) assert.equal((await wb.correr()).saltado, 'panel');
  assert.equal(bajoB, 2, 'el ojo no se queda forzando otra descarga');
  assert.equal(aplicadosB.length, 0, 'con el panel abierto no se reescribe');
  panelB = false;
  assert.equal((await wb.correr()).ok, true);
  assert.equal(bajoB, 2);
  assert.equal(aplicadosB.length, 1);
  assert.equal(aplicadosB[0].qqqCall, 105);
}

// Error de CBOE: se anota y espera antes de reintentar.
let rota = 0;
const err = crearGexWalls({ dir, ahora: () => reloj, bajar: async () => { rota++; throw new Error('QQQ HTTP 403'); } });
assert.match((await err.correr()).linea, /error: QQQ HTTP 403/);
assert.equal((await err.correr()).espera, true);
assert.equal(rota, 2); // QQQ y SPY en la primera vuelta, nada en la segunda
assert.match(lineaWalls({ at: 't', turno: 'x', error: 'e' }), /t walls x error: e/);


// Si aplicar falla, no reescribe el estudio en cada vuelta de 15 s: espera y reintenta pasado el plazo.
{
  let ahoraMs = Date.parse('2026-11-27T14:51:00Z');
  let intentos = 0;
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-walls-fallo-'));
  const f = crearGexWalls({
    dir: d2,
    ahora: () => ahoraMs,
    bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 7 }),
    aplicar: async () => { intentos++; return { ok: false, motivo: 'no se confirmaron los inputs' }; },
  });
  assert.ok((await f.correr()).error);
  assert.equal(intentos, 1);
  for (let i = 0; i < 6; i++) { ahoraMs += 15000; assert.equal((await f.correr()).espera, true); }
  assert.equal(intentos, 1, 'en 90 s no vuelve a escribir');
  ahoraMs += 60000;
  await f.correr();
  assert.equal(intentos, 2, 'pasados 2 min reintenta una vez');
}
// El código del aplicar compara con tolerancia y devuelve el ojo a como estaba.
assert.match(expresionAplicar({ qqqCall: 650 }), /Math\.abs\(x-y\)<=0\.005/);
assert.match(expresionAplicar({ qqqCall: 650 }), /restaurado/);

// Manifiesto: «Gex - Put/Call Walls» va justo debajo de Profito Algoritmo.
const man = JSON.parse(fs.readFileSync(new URL('./pine/manifest.json', import.meta.url), 'utf8'));
assert.deepEqual(man.map(m => m.nombre), ['Profito Algoritmo', GEX_WALLS_NOMBRE, 'Session Levels (High/Lows)']);
const sess = fs.readFileSync(new URL('./pine/' + man[2].archivo, import.meta.url), 'utf8');
assert.match(sess, /indicator\("Session Levels \(High\/Lows\)"/);
assert.doesNotMatch(sess, /indicator\("NQ Session Levels/);
assert.equal(man.find(m => m.nombre === 'Session Levels (High/Lows)').version, '3');
assert.match(sess, /label\.new\(bar_index \+ lblOff, y, txt,/);
assert.doesNotMatch(sess, /str\.tostring\(y/);
assert.doesNotMatch(sess, /format\.mintick/);
for (const nombre of ['Yesterday High', 'Yesterday Low', 'Overnight High', 'Overnight Low']) {
  assert.match(sess, new RegExp('"' + nombre + '"'));
}
const pine = fs.readFileSync(new URL('./pine/' + man[1].archivo, import.meta.url), 'utf8');
assert.match(pine, /indicator\("Gex - Put\/Call Walls", shorttitle = "Gex - Put\/Call Walls"/);
assert.match(pine, /"Live ratio", "Mode"/);
assert.match(pine, /float fixedHW\s+= input\.float\(9\.0/);
assert.doesNotMatch(pine, /input\.float\(20\.0,\s*"Fixed: ± points"/);
assert.match(pine, /int\s+fillTr\s+= input\.int\(88/);
assert.match(pine, /line\.style_dotted, showSZG/);
assert.match(pine, /"NQ Zero Gamma"/);
assert.match(pine, /"SPY Zero Gamma"/);
assert.match(pine, /str\.tostring\(math\.round\(strike\)\)/);
assert.doesNotMatch(pine, /str\.tostring\(y/);
assert.doesNotMatch(pine, /#,##0/);
assert.doesNotMatch(sess, /str\.tostring\(y/);
assert.doesNotMatch(sess, /format\.mintick/);
assert.match(sess, /profito-marca: sesion-etiqueta-v3/);
assert.match(pine, /profito-marca: gex-etiqueta-v12/);
const html = fs.readFileSync(new URL('./Granja-de-Cuentas-v2.html', import.meta.url), 'utf8');
assert.match(html, /if \(a\.estado === 'instalado'\) return 'Instalado';/);
assert.doesNotMatch(html, /'instalado v' \+/);
const preparar = fs.readFileSync(new URL('../instalador/preparar.mjs', import.meta.url), 'utf8');
assert.match(preparar, /'gex-walls\.mjs'/);
assert.match(preparar, /'pine\/gex-put-call-walls\.pine'/);
assert.match(preparar, /'pine\/session-levels\.pine'/);
assert.match(html, /#tlAlgosPanel \.bajar\{[^}]*width:auto/);
assert.match(html, /#tlAlgosPanel \.bajar\{[^}]*white-space:nowrap/);
assert.match(html, /#tlAlgosPanel \.bajar\{[^}]*font:600 10px/);
assert.doesNotMatch(html, /#tlAlgosPanel \.bajar\{[^}]*width:40%/);
assert.doesNotMatch(html, /#tlAlgosPanel \.bajar\{[^}]*(?<!max-)width:100%/);
const server = fs.readFileSync(new URL('./tradinglink.mjs', import.meta.url), 'utf8');
assert.match(server, /crearGexWalls\(/);
assert.match(server, /panelHasta > Date\.now\(\) \|\| colchon\.status\(\)\.state === 'running'/);
assert.match(server, /visible: \(\) =>/);
assert.match(server, /GEX_WALLS_NOMBRE/);
assert.match(server, /gexWalls\.prender\(\)/);
assert.match(server, /precioNq:/);
assert.match(server, /expresionPrecioNq\(\)/);
assert.match(server, /expresionMigrarAncho\(/);
assert.match(server, /alReemplazar/);
assert.match(server, /olvidarAplicado\(\)/);
assert.match(server, /r\.saltado !== 'ocupado'/);
assert.match(server, /expresionAplicar\(valores, \{ reparar: !!op\.reparar, studyId \}\)/);


// ════════════════════════ Wall 2 (nivel secundario) y ⚡ (doble fuerza) ════════════════════════
{
  const ORIG42 = [ // los 42 inputs del Pine de v0.10.70, en su orden: in_0..in_41 no se pueden mover
    ['string', 'Mode'], ['float', 'QQQ Call Wall'], ['float', 'QQQ Put Wall'], ['float', 'QQQ Top GEX'], ['float', 'SPY Call Wall'],
    ['float', 'SPY Put Wall'], ['float', 'SPY Top GEX'], ['float', 'QQQ Zero Gamma'], ['float', 'SPY Zero Gamma'],
    ['float', 'NQ: QQQ Call Wall'], ['float', 'NQ: QQQ Put Wall'], ['float', 'NQ: QQQ Top GEX'], ['float', 'NQ: SPY Call Wall'],
    ['float', 'NQ: SPY Put Wall'], ['float', 'NQ: SPY Top GEX'], ['float', 'NQ: QQQ Zero Gamma'], ['float', 'NQ: SPY Zero Gamma'],
    ['float', 'NQ / QQQ'], ['float', 'NQ / SPY'], ['string', 'Zone width'], ['float', 'Fixed: ± points'], ['float', 'QQQ strike spacing ($)'],
    ['float', 'SPY strike spacing ($)'], ['float', 'ATR %: ± % of ATR'], ['int', 'ATR length'], ['timeframe', 'ATR timeframe'],
    ['int', 'Zone transparency (0-100)'], ['bool', 'Thin zone border'], ['bool', 'Faint center line in zones'], ['int', 'Center line transparency'],
    ['bool', 'Show QQQ Zero γ (solid)'], ['bool', 'Show SPY Zero γ (dotted)'], ['color', 'QQQ Zero γ color'], ['color', 'SPY Zero γ color'],
    ['int', 'Wall label offset (bars)'], ['int', 'Top GEX label offset (bars)'], ['color', 'QQQ Call Wall'], ['color', 'SPY Call Wall'],
    ['color', 'QQQ Put Wall'], ['color', 'SPY Put Wall'], ['color', 'QQQ Top GEX'], ['color', 'SPY Top GEX'],
  ];
  const NUEVOS = ['QQQ Call Wall 2', 'QQQ Put Wall 2', 'SPY Call Wall 2', 'SPY Put Wall 2', 'Show secondary walls', 'NQ: QQQ Call Wall 2',
    'NQ: QQQ Put Wall 2', 'NQ: SPY Call Wall 2', 'NQ: SPY Put Wall 2', 'Show ⚡ on double-strength levels', 'QQQ Double flags', 'SPY Double flags',
    'QQQ Top GEX 2', 'QQQ Top GEX 2 %', 'SPY Top GEX 2', 'SPY Top GEX 2 %', 'NQ: QQQ Top GEX 2', 'NQ: SPY Top GEX 2', 'Top GEX 2 min ratio',
    'QQQ Top GEX sign', 'QQQ Top GEX 2 sign', 'SPY Top GEX sign', 'SPY Top GEX 2 sign', 'Show \u{1F525} when main levels share a strike'];
  const pineTxt = fs.readFileSync(new URL('./pine/gex-put-call-walls.pine', import.meta.url), 'utf8');
  const leerInputs = (txt) => txt.split('\n').flatMap(l => {
    const m = l.match(/input\.(float|bool|string|int|color|timeframe)\((.*)/); if (!m) return [];
    const qs = [...m[2].matchAll(/"([^"]*)"/g)].map(x => x[1]);
    return [[m[1], (m[1] === 'string' || m[1] === 'timeframe') ? qs[1] : qs[0]]];
  });
  const inputsNuevoPine = leerInputs(pineTxt);

  // ── Pine estático ──
  assert.deepEqual(inputsNuevoPine.slice(0, 42), ORIG42, 'los 42 inputs originales siguen en su sitio y orden');
  assert.deepEqual(inputsNuevoPine.slice(42).map(x => x[1]), NUEVOS, 'todo input nuevo va DESPUÉS de in_41');
  assert.equal(inputsNuevoPine.length, 66);
  assert.equal(new Set(NUEVOS).size, NUEVOS.length);
  assert.match(pineTxt, /^\/\/@version=6/);
  assert.match(pineTxt, /max_boxes_count = 20, max_lines_count = 20, max_labels_count = 20/);
  assert.ok((pineTxt.match(/^var box /gm) || []).length <= 20);
  assert.ok((pineTxt.match(/^var line /gm) || []).length <= 20);
  assert.ok((pineTxt.match(/^var label /gm) || []).length <= 20);
  assert.equal((pineTxt.match(/^var box /gm) || []).length, 12);
  assert.equal((pineTxt.match(/^var line /gm) || []).length, 14);
  assert.equal((pineTxt.match(/^var label /gm) || []).length, 14);
  // Pine no tiene operadores de bits: las banderas se leen con piso y módulo, nunca con & | << >>.
  assert.doesNotMatch(pineTxt.replace(/"[^"]*"/g, '""').replace(/\/\/.*$/gm, ''), /[&|]|<<|>>|bitand|bitor/);
  assert.match(pineTxt, /hasBit\(int f, int b\) =>\n\s+math\.floor\(f \/ b\) % 2 == 1/);
  assert.ok(pineTxt.includes('nm + " \u26A1"'));
  assert.ok(!pineTxt.includes('\uFE0F'), 'sin selector de emoji (TradingView lo muestra raro)');
  assert.match(pineTxt, /str\.replace\(label\.get_text\(lb\), nm, nm \+ " \u26A1", 0\)/);
  // Sin tabuladores (Pine es sensible a la sangría).
  assert.doesNotMatch(pineTxt, /\t/);
  // El manifiesto sube de versión: con la misma versión el instalador no reinstala el Pine (plan «nada»).
  const man2 = JSON.parse(fs.readFileSync(new URL('./pine/manifest.json', import.meta.url), 'utf8'));
  assert.equal(man2.find(m => m.nombre === GEX_WALLS_NOMBRE).version, '12');
  // El precio dibujado en Fixed no sigue el ratio vivo. La etiqueta sigue usando el strike del ETF.
  assert.match(pineTxt, /halfWidth\(qqqStep, useLive \? qR : qqqRatioIn\)/);
  assert.match(pineTxt, /halfWidth\(spyStep, useLive \? sR : spyRatioIn\)/);
  assert.match(pineTxt, /sameLvl\(qqqCW, yQCW, qqqTop, yQTop\)/);
  assert.match(pineTxt, /sameLvl\(spyCW, ySCW, spyTop, ySTop\)/);
  assert.match(pineTxt, /drawLabel\(lbQCW,\s+yQCW,\s+nQCW,\s+qqqCW,/);
  assert.match(pineTxt, /drawLabel\(lbSCW,\s+ySCW,\s+nSCW,\s+spyCW,/);
  assert.match(pineTxt, /drawLabel\(lbQCW2, yQCW2, nQCW2, qqqCW2,/);
  assert.match(pineTxt, /drawLabel\(lbSPW2, ySPW2, nSPW2, spyPW2,/);
  assert.match(pineTxt, /string txt = name \+ " \(" \+ str\.tostring\(math\.round\(strike\)\) \+ "\)"/);
  assert.match(pineTxt, /label\.new\(bar_index \+ off, y, txt/);
  assert.doesNotMatch(pineTxt, /#,##0\.00/);
  // Empates del mismo ETF, un solo texto con +. Los 42 originales no se mueven. El signo queda en in_61..in_64 y el 🔥 en in_65.
  assert.match(pineTxt, /sameLvl\(float etfA, float yA, float etfB, float yB\) =>\n\s+\(etfA > 0 and etfB > 0 and etfA == etfB\) or \(yA > 0 and yB > 0 and math\.abs\(yA - yB\) <= \(syminfo\.mintick > 0 \? syminfo\.mintick : 0\.25\)\)/);
  assert.match(pineTxt, /w2txt\(bool onCall, bool onPut\) =>\n\s+onCall and onPut \? " \+ Call \+ Put Wall 2" : onCall \? " \+ Call Wall 2" : onPut \? " \+ Put Wall 2" : ""/);
  assert.match(pineTxt, /"NQ Call \+ Put Wall"/);
  assert.match(pineTxt, /"SPY Call \+ Put Wall"/);
  assert.match(pineTxt, /" \+ Top GEX"/);
  assert.match(pineTxt, /"NQ Call \+ Put Wall 2"/);
  assert.match(pineTxt, /"SPY Call \+ Put Wall 2"/);
  assert.match(pineTxt, /"NQ Top GEX 2" \+ signo\(qqqTop2Sign\) \+ " · "/);
  assert.match(pineTxt, /"SPY Top GEX 2" \+ signo\(spyTop2Sign\) \+ " · "/);
  assert.match(pineTxt, /signo\(int s\) =>\n\s+s > 0 \? " \(\+\)" : s < 0 \? " \(−\)" : ""/);
  assert.match(pineTxt, /t2txt\(bool on, int s\) =>\n\s+on \? " \+ Top GEX 2" \+ signo\(s\) : ""/);
  assert.match(pineTxt, /input\.float\(0\.80, "Top GEX 2 min ratio"/);
  assert.match(pineTxt, /string nQTop = "NQ Top GEX" \+ signo\(qqqTopSign\) \+ w2txt\(qC2_Top, qP2_Top\)\n/);
  assert.match(pineTxt, /string nSTop = "SPY Top GEX" \+ signo\(spyTopSign\) \+ w2txt\(sC2_Top, sP2_Top\)\n/);
  assert.ok(pineTxt.includes('fuego(bool on) =>\n    on ? " \u{1F525}" : ""'));
  assert.ok(pineTxt.includes('input.bool(true, "Show \u{1F525} when main levels share a strike"'));
  assert.match(pineTxt, /qFireCW = showFire and qOnCW >= 2/);
  assert.match(pineTxt, /qFirePW = showFire and qPW_Top/);
  assert.match(pineTxt, /sFireCW = showFire and sOnCW >= 2/);
  assert.match(pineTxt, /sFirePW = showFire and sPW_Top/);
  assert.match(pineTxt, /t2txt\(qT2onCW, qqqTop2Sign\) \+ fuego\(qFireCW\)/);
  assert.match(pineTxt, /t2txt\(sT2onPW, spyTop2Sign\) \+ fuego\(sFirePW\)/);
  assert.doesNotMatch(pineTxt, /nQTop2 =[\s\S]{0,120}fuego/);
  assert.doesNotMatch(pineTxt, /nSTop2 =[\s\S]{0,120}fuego/);
  assert.doesNotMatch(pineTxt, /nQCW2 =[\s\S]{0,160}fuego/);
  assert.doesNotMatch(pineTxt, /nQTop =[\s\S]{0,80}fuego/);
  assert.equal(inputsNuevoPine.findIndex(x => x[1] === 'QQQ Top GEX sign'), 61);
  assert.equal(inputsNuevoPine.findIndex(x => x[1] === 'SPY Top GEX 2 sign'), 64);
  assert.equal(inputsNuevoPine.findIndex(x => x[1] === 'Show \u{1F525} when main levels share a strike'), 65);
  assert.doesNotMatch(pineTxt, /sameLvl\(qT2, qTop\)/);
  assert.doesNotMatch(pineTxt, /sameLvl\(sT2, sTop\)/);
  assert.doesNotMatch(pineTxt, /sameLvl\(qqqTop2, yQTop2, qqqTop, yQTop\)/);
  assert.doesNotMatch(pineTxt, /sameLvl\(spyTop2, ySTop2, spyTop, ySTop\)/);
  assert.match(pineTxt, /sameLvl\(qqqTop2, yQTop2, qqqCW, yQCW\)/);
  assert.match(pineTxt, /sameLvl\(spyTop2, ySTop2, spyPW, ySPW\)/);
  assert.doesNotMatch(pineTxt, /addBolt\(lbQTop2/);
  assert.doesNotMatch(pineTxt, /addBolt\(lbSTop2/);
  assert.match(pineTxt, /drawLineDot\(lnQTop2, yQTop2, cQTop, showQTop2\)/);
  assert.match(pineTxt, /style = line\.style_dotted/);
  assert.match(pineTxt, /drawZoneSec\(bxQTop2, yQTop2, hwQ, cQTop, showQTop2\)/);
  assert.match(pineTxt, /float yQTop2 = useLive \? conv\(qqqTop2, qR\) : fixed\(fxQqqTop2\)/);
  assert.match(pineTxt, /float ySTop2 = useLive \? conv\(spyTop2, sR\) : fixed\(fxSpyTop2\)/);
  assert.match(pineTxt, /qW2put = qW2same and hasBit\(qqqFlg, 16\) and not hasBit\(qqqFlg, 8\)/);
  assert.match(pineTxt, /showQPW {2}= not qCW_PW/);
  assert.match(pineTxt, /showSPW {2}= not sCW_PW/);
  assert.doesNotMatch(pineTxt, /Call\/Put/);

  // ── INPUTS ──
  assert.equal(INPUTS_BASE, 8);
  assert.deepEqual(INPUTS.slice(0, 8).map(x => x[1]), ['qqqCall', 'qqqPut', 'qqqTop', 'spyCall', 'spyPut', 'spyTop', 'qqqZG', 'spyZG']);
  assert.deepEqual(INPUTS.slice(8).map(x => x[0]), ['QQQ Call Wall 2', 'QQQ Put Wall 2', 'SPY Call Wall 2', 'SPY Put Wall 2', 'QQQ Double flags', 'SPY Double flags', 'QQQ Top GEX 2', 'QQQ Top GEX 2 %', 'SPY Top GEX 2', 'SPY Top GEX 2 %', 'QQQ Top GEX sign', 'QQQ Top GEX 2 sign', 'SPY Top GEX sign', 'SPY Top GEX 2 sign']);
  assert.deepEqual(INPUTS.filter(x => x[2]).map(x => [x[1], x[2]]), [['qqqTopSign', 'in_61'], ['qqqTop2Sign', 'in_62'], ['spyTopSign', 'in_63'], ['spyTop2Sign', 'in_64']]);
  for (const [nombre] of INPUTS) assert.ok(inputsNuevoPine.some(x => x[0] !== 'color' && x[1] === nombre), `el Pine tiene el input «${nombre}»`);

  // ── Datos reales de CBOE (lun 30-nov, bajados el 28-nov 12:39 ET): los 8 niveles son los del baseline v0.10.70 ──
  const fx = JSON.parse(fs.readFileSync(new URL('./pruebas-datos/gex-cboe-2026-11-30.json', import.meta.url), 'utf8'));
  const ahoraFx = Date.parse(fx.descargaISO);
  const rq = nivelesEtf(fx.QQQ, ahoraFx, R, '2026-11-30');
  const rs = nivelesEtf(fx.SPY, ahoraFx, R, '2026-11-30');
  assert.deepEqual([rq.spot, rq.contratos, rq.call, rq.put, rq.top], [650.62, 387, 650, 650, 640]);
  assert.deepEqual([rs.spot, rs.contratos, rs.call, rs.put, rs.top], [728.32, 476, 730, 727, 727]);
  assert.ok(Math.abs(rq.zeroGamma - 651.8584498240639) < 1e-6);
  assert.ok(Math.abs(rs.zeroGamma - 735.6963268949888) < 1e-6);
  // Wall 2 y ⚡ con esos datos.
  assert.deepEqual([rq.call2, rq.put2, rq.flags], [660, 660, 16]); // 660: los dos Wall 2; el put es el color (bit 16)
  assert.deepEqual([rs.call2, rs.put2, rs.flags], [735, 730, 1]);  // put #2 = 730 = Call Wall → la etiqueta nombra Put Wall 2
  assert.ok(Math.abs(rs.call2 - rs.zeroGamma) < 1, 'Zero Gamma no cuenta: Call Wall 2 a 0.70 del Zero Gamma sigue saliendo');
  assert.equal(aNq(660, 26779, 650.62), 27165);
  assert.equal(aNq(735, 26779, 728.32), 27024.5);
  assert.deepEqual(valoresInputs(rq, rs), {
    qqqCall: 650, qqqPut: 650, qqqTop: 640, qqqZG: 651.86, qqqCall2: 660, qqqPut2: 660, qqqFlags: 16,
    spyCall: 730, spyPut: 727, spyTop: 727, spyZG: 735.7, spyCall2: 735, spyPut2: 730, spyFlags: 1,
    qqqTop2: 0, qqqTop2Pct: 0, spyTop2: 0, spyTop2Pct: 0,
    qqqTopSign: -1, qqqTop2Sign: 0, spyTopSign: -1, spyTop2Sign: 0,
  });
  // En este corte real el #2 no llega al 80 %: Top GEX 2 no se publica, pero el top 5 sí queda para medirlo.
  assert.equal(rq.top2, null);
  assert.equal(rs.top2, null);
  assert.equal(rq.top2Info.strike, 630);
  assert.equal(rs.top2Info.strike, 724);
  assert.match(rq.top2Info.texto, /oculto: el #2 \(630\) es 59\.77% del #1, bajo el 80%/);
  assert.match(rs.top2Info.texto, /oculto: el #2 \(724\) es 56\.47% del #1, bajo el 80%/);
  assert.equal(rq.top5.length, 5);
  assert.equal(rq.top5[0].strike, 640);
  assert.equal(rq.top5[0].pct, 100);
  assert.equal(rq.top5[1].strike, 630);
  assert.ok(rq.top5[1].ratio < UMBRAL_TOP2);
  assert.equal(rq.topSign, -1);
  assert.equal(rs.topSign, -1);
  assert.equal(rq.top2Sign, 0, 'oculto: el input del signo queda en 0');
  assert.equal(rq.top5[0].signo, '-');
  assert.equal(rq.top5[1].signo, '-');
  assert.equal(rs.top2Info.signo, '-');

  // ── Cadenas sintéticas: filas [strike, OI calls, OI puts], gamma fija → el GEX es proporcional al OI ──
  const AHORA2 = Date.parse('2026-11-30T14:00:00Z');
  const cadena = (filas, spot = 100) => ({ data: { current_price: spot, options: filas.flatMap(([k, c, p]) => {
    const ks = String(Math.round(k * 1000)).padStart(8, '0'); const o = [];
    if (c) o.push({ option: `QQQ261130C${ks}`, open_interest: c, gamma: 0.01, iv: 0.2 });
    if (p) o.push({ option: `QQQ261130P${ks}`, open_interest: p, gamma: 0.01, iv: 0.2 });
    return o;
  }) } });
  const niv2 = (filas) => nivelesEtf(cadena(filas), AHORA2, R, '2026-11-30');
  const w = (r) => [r.call2, r.put2, r.flags];
  const BASE = [[100, 1000, 0], [90, 0, 900]]; // Call Wall 100, Put Wall 90, Top 100
  // En BASE el Put Wall es el 90 % del Top, así que Top GEX 2 cae ahí: bit 32, sin cambiar Call/Put Wall 2.
  const EN_PUT = 32;

  // Umbral del 50 %: exactamente 50 % entra (>=), 499/1000 no, 501/1000 sí.
  assert.deepEqual(w(niv2([...BASE, [120, 500, 0]])), [120, null, EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [120, 499, 0]])), [null, null, EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [120, 501, 0]])), [120, null, EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [120, 0, 450]])), [null, 120, EN_PUT]); // lado put: 450/900 = 50 % exacto
  assert.deepEqual(w(niv2([...BASE, [120, 0, 449]])), [null, null, EN_PUT]);
  // «No pegado»: a 2 strikes o menos de Call Wall, Put Wall o Top se descarta; a 3 pasa. Eso no enciende los bits 1/2/4.
  assert.deepEqual(w(niv2([...BASE, [102, 800, 0]])), [null, null, EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [103, 800, 0]])), [103, null, EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [98, 800, 0]])), [null, null, EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [97, 800, 0]])), [97, null, EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [92, 0, 700]])), [null, null, EN_PUT]); // put a 2 del Put Wall
  assert.deepEqual(w(niv2([...BASE, [93, 0, 700]])), [null, 93, EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [102, 0, 700]])), [null, null, EN_PUT]); // put a 2 del Call Wall/Top
  assert.deepEqual(w(niv2([...BASE, [103, 0, 700]])), [null, 103, EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [91, 700, 0]])), [null, null, EN_PUT]); // a 1 del Put Wall: pegado, sin bit de Wall 2
  // Mismo strike que un nivel dibujado: se publica el strike (la etiqueta lo nombra) y el Pine no dibuja otra línea.
  assert.deepEqual(w(niv2([...BASE, [90, 700, 0]])), [90, null, 2]);          // call #2 = Put Wall; el neto del 90 baja del 80 %
  assert.deepEqual(w(niv2([[100, 1000, 0], [90, 0, 900], [100, 0, 700]])), [null, 100, 1]); // put #2 = Call Wall
  assert.deepEqual(w(niv2([[100, 1000, 0], [98, 0, 900], [100, 0, 700]])), [null, 100, 1]); // solo el nivel EXACTO (Put Wall a 2 strikes: no)
  assert.deepEqual(w(niv2([[100, 1000, 950], [90, 0, 500], [120, 100, 0]])), [null, 90, 4]); // put #2 = Top GEX (≠ paredes)
  assert.equal(niv2([[100, 1000, 950], [90, 0, 500], [120, 100, 0]]).top, 90);
  assert.deepEqual(w(niv2([[100, 1000, 800], [90, 700, 900]])), [90, 100, 7 + EN_PUT]); // call #2 = Put Wall, put #2 = Call Wall = Top; Top GEX 2 también en el 90
  assert.deepEqual(w(niv2([...BASE, [90, 400, 0]])), [null, null, 0]); // mismo strike pero <50 %: no es doble fuerza, y el neto queda bajo el 80 %
  // Empate call2 == put2 apartado de los niveles: se quedan los dos. Bit 16 = put más fuerte; empate exacto = call (bit 8).
  assert.deepEqual(w(niv2([...BASE, [130, 600, 800]])), [130, 130, 16 + EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [130, 900, 600]])), [130, 130, 8 + EN_PUT]);
  assert.deepEqual(w(niv2([...BASE, [130, 800, 800]])), [130, 130, 8 + EN_PUT]);
  // Sin Wall 2. BASE sí lleva Top GEX 2 en el Put Wall (bit 32). Un solo strike no.
  assert.deepEqual(w(niv2([[100, 1000, 1000]])), [null, null, 0]);
  assert.deepEqual(w(niv2(BASE)), [null, null, EN_PUT]);
  assert.deepEqual(w(niv2([[100, 1000, 0], [110, 600, 0], [120, 300, 0]])), [110, null, 0]); // solo calls: el put nunca inventa Wall 2
  assert.deepEqual(w(niv2([[100, 0, 1000], [110, 0, 600], [120, 0, 300]])), [null, 110, 0]);
  const vacia = nivelesEtf({ data: { current_price: 100, options: [] } }, AHORA2, R, '2026-11-30');
  assert.deepEqual([vacia.contratos, vacia.call, vacia.put, vacia.top, vacia.call2, vacia.put2, vacia.flags, vacia.zeroGamma], [0, null, null, null, null, null, 0, null]);
  assert.equal(nivelesEtf(json, THANKS).flags, 0); // sin 0DTE hoy
  const basura = { data: { current_price: 100, options: [
    { option: 'QQQ261130C00100000', open_interest: 'abc', gamma: 0.01, iv: 0.2 }, { option: 'QQQ261130C00110000', open_interest: 500, gamma: 'x', iv: 'y' },
    { option: 'QQQ261130P00090000', open_interest: 500, gamma: NaN, iv: 0.2 }, { option: 'QQQ261130P00095000', open_interest: null, gamma: 0.01, iv: 0.2 },
    { option: 'QQQ261130P00085000', open_interest: 400, gamma: 0.01, iv: 0.2 }, { option: 'basura' }, null,
  ] } };
  const rb = nivelesEtf(basura, AHORA2, R, '2026-11-30');
  for (const k of ['call', 'put', 'top', 'call2', 'put2']) assert.ok(rb[k] === null || Number.isFinite(rb[k]), `${k} no es NaN`);
  assert.ok(Number.isInteger(rb.flags) && rb.flags >= 0 && rb.flags <= 63);
  assert.throws(() => nivelesEtf({}, AHORA2, R, '2026-11-30'), /JSON inválido/);

  // ── Top GEX 2: 2.º strike por |GEX|, solo si >= 80 % del #1. Nunca se funde con Top 1. ──
  assert.equal(UMBRAL_TOP2, 0.80);
  const t2 = (filas, umbral) => {
    const r = niv2(filas);
    return umbral == null ? r : nivelesEtf(cadena(filas), AHORA2, R, '2026-11-30', umbral);
  };
  {
    const r = t2([[100, 1000, 0], [90, 0, 100], [102, 850, 0]]);
    assert.equal(r.top, 100);
    assert.equal(r.top2, 102);
    assert.equal(r.top2Pct, 85);
    assert.equal(r.topSign, 1, 'calls: neto positivo');
    assert.equal(r.top2Sign, 1);
    assert.equal(r.top5[0].signo, '+');
    assert.equal(r.top5[1].signo, '+');
    assert.notEqual(r.top2, r.top);
    assert.equal(r.flags & BIT_TOP2, 0, 'línea propia: sin ⚡');
    assert.match(r.top2Info.texto, /mostrado 85% strike 102: línea propia/);
    assert.equal(r.call2, null, 'a 2 strikes del Call Wall no es Call Wall 2, pero sí Top GEX 2');
  }
  {
    const r = t2([[100, 1000, 0], [90, 0, 100], [102, 800, 0]]);
    assert.equal(r.top2, 102);
    assert.equal(r.top2Pct, 80, '80 % exacto se muestra');
    assert.equal(r.top2Sign, 1);
  }
  {
    const r = t2([[100, 1000, 0], [90, 0, 100], [102, 799, 0]]);
    assert.equal(r.top2, null, '79.9 % se oculta');
    assert.equal(r.top2Pct, 0);
    assert.equal(r.top2Sign, 0, 'oculto: no se publica el signo');
    assert.equal(r.top2Info.signo, '+', 'el registro sí guarda el signo del candidato');
    assert.match(r.top2Info.texto, /oculto: el #2 \(102\) es 79\.90% del #1, bajo el 80%/);
    assert.equal(r.top2Info.strike, 102, 'el candidato queda en el registro aunque no se dibuje');
  }
  {
    const r = t2([[100, 1000, 0], [90, 0, 100], [102, 1000, 0]]);
    assert.equal(r.top, 100);
    assert.equal(r.top2, 102);
    assert.equal(r.top2Pct, 100);
    assert.notEqual(r.top2, r.top, 'empate de |GEX|: el segundo strike no se junta con Top 1');
    assert.equal(r.flags & BIT_TOP2, 0);
  }
  {
    const r = t2([[100, 1000, 0], [101, 900, 0]]);
    assert.equal(r.top, 100);
    assert.equal(r.top2, 101);
    assert.notEqual(r.top2, r.top);
    assert.equal(r.flags & BIT_TOP2, 0, 'pegado a Top 1 sigue siendo otra línea, sin ⚡');
  }
  {
    const r = t2([[90, 0, 1000], [100, 850, 0]]);
    assert.equal(r.top, 90);
    assert.equal(r.call, 100);
    assert.equal(r.top2, 100);
    assert.equal(r.flags & BIT_TOP2, BIT_TOP2);
    assert.match(r.top2Info.texto, /en call \(strike 100\)/);
    assert.notEqual(r.top2, r.top);
  }
  {
    const r = t2([[100, 1000, 0], [90, 0, 850]]);
    assert.equal(r.top, 100);
    assert.equal(r.put, 90);
    assert.equal(r.top2, 90);
    assert.equal(r.flags & BIT_TOP2, BIT_TOP2);
    assert.match(r.top2Info.texto, /en put \(strike 90\)/);
    assert.equal(r.topSign, 1);
    assert.equal(r.top2Sign, -1, 'el Put Wall es neto negativo');
    assert.equal(valoresInputs(r, {}).qqqTop2Sign, -1);
    assert.equal(valoresInputs({}, {}).spyTopSign, 0, 'sin dato no inventa un signo');
  }
  {
    const r = t2([[100, 1000, 0], [90, 0, 100], [130, 850, 0]]);
    assert.equal(r.call2, 130);
    assert.equal(r.top2, 130);
    assert.equal(r.top, 100);
    assert.notEqual(r.top2, r.top);
    assert.equal(r.flags & BIT_TOP2, BIT_TOP2);
    assert.match(r.top2Info.texto, /en call2 \(strike 130\)/);
  }
  {
    const r = t2([[110, 1000, 0], [90, 800, 900], [70, 0, 850]]);
    assert.equal(r.put2, 70);
    assert.equal(r.top2, 70);
    assert.equal(r.top, 110);
    assert.notEqual(r.top2, r.top);
    assert.equal(r.flags & BIT_TOP2, BIT_TOP2);
    assert.match(r.top2Info.texto, /en put2 \(strike 70\)/);
  }
  {
    const filas = [[100, 1000, 0], [90, 0, 100], [120, 600, 0]];
    assert.equal(t2(filas).top2, null, '60 % no pasa el 80 % de fábrica');
    const flojo = t2(filas, 0.5);
    assert.equal(flojo.top2, 120, 'el umbral es el argumento, no un número clavado');
    assert.equal(flojo.top2Pct, 60);
  }
  {
    const r = t2([[100, 1000, 0]]);
    assert.equal(r.top2, null);
    assert.match(r.top2Info.texto, /no hay segundo strike/);
    assert.equal(r.top5.length, 1);
    assert.equal(r.top5[0].pct, 100);
  }
  {
    const dirT = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-top2-'));
    const libro = (sym, filas) => ({ json: { data: { current_price: 100, options: filas.flatMap(([k, c, p]) => {
      const ks = String(Math.round(k * 1000)).padStart(8, '0');
      const o = [];
      if (c) o.push({ option: `${sym}261130C${ks}`, open_interest: c, gamma: 0.01, iv: 0.2 });
      if (p) o.push({ option: `${sym}261130P${ks}`, open_interest: p, gamma: 0.01, iv: 0.2 });
      return o;
    }) } }, bytes: 1, ms: 1 });
    const g = crearGexWalls({
      dir: dirT,
      ahora: () => Date.parse('2026-11-30T15:00:00Z'),
      bajar: async (sym) => libro(sym, sym === 'QQQ' ? [[100, 1000, 0], [90, 0, 100], [102, 850, 0]] : [[100, 1000, 0], [90, 0, 850]]),
      aplicar: async () => ({ ok: true, cambio: true }),
    });
    assert.equal((await g.correr()).ok, true);
    const logT = fs.readFileSync(path.join(dirT, 'gex.log'), 'utf8');
    assert.match(logT, /Top GEX 2 QQQ mostrado 85% strike 102: línea propia/);
    assert.match(logT, /Top GEX 2 SPY mostrado 85% en put \(strike 90\)/);
    assert.match(logT, /top5 2026-11-30 10:00 umbral 80% · QQQ #1 100 gex /);
    const row = JSON.parse(fs.readFileSync(path.join(dirT, 'gex-top5.jsonl'), 'utf8').trim());
    assert.equal(row.qqq.topSigno, '+');
    assert.equal(row.qqq.top2.signo, '+');
    assert.equal(row.qqq.top5[0].signo, '+');
    assert.equal(row.spy.topSigno, '+');
    assert.equal(row.spy.top2.signo, '-');
    assert.match(logT, /signo top QQQ \+ SPY \+/);
    assert.equal(row.qqq.top2.mostrado, true);
    assert.equal(row.qqq.top2.merge, null);
    assert.equal(row.qqq.top2.pct, 85);
    assert.equal(row.qqq.top5[1].strike, 102);
    assert.equal(row.qqq.top5[1].pct, 85);
    assert.equal(row.spy.top2.mostrado, true);
    assert.equal(row.spy.top2.merge, 'put');
    assert.match(textoTop5('QQQ', { top5: row.qqq.top5, top2Info: { texto: row.qqq.top2.porque } }), /#2 102 gex .+ 85%/);
    assert.equal(registroTop5({ at: row.at, turno: row.turno, qqq: { top5: row.qqq.top5, top2Info: { texto: row.qqq.top2.porque, mostrado: true, strike: 102, pct: 85, gex: row.qqq.top2.gex, ratio: row.qqq.top2.ratio, merge: null } }, spy: { top5: [], top2Info: { texto: 'oculto: sin datos' } } }).qqq.top2.mostrado, true);
    assert.equal(g.estado().valores.qqqTop2, 102);
    assert.equal(g.estado().valores.qqqTop2Pct, 85);
    assert.equal(g.estado().valores.spyTop2, 90);
    assert.equal(g.estado().valores.spyFlags & BIT_TOP2, BIT_TOP2);
    const guardado = JSON.parse(fs.readFileSync(path.join(dirT, 'gex-niveles.json'), 'utf8'));
    assert.equal(guardado.valores.qqqTop2, 102);
    assert.equal(guardado.valores.spyTop2Pct, 85);
  }

  // Los 8 niveles de siempre = un cálculo independiente (argmax por strike) en 400 cadenas al azar, y las reglas se cumplen siempre.
  let semilla = 20261130;
  const azar = () => { semilla = (semilla + 0x6D2B79F5) | 0; let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let conW2 = 0, conBolt = 0;
  for (let n = 0; n < 400; n++) {
    const filas = []; const k0 = 80 + Math.floor(azar() * 40); const cuantos = 2 + Math.floor(azar() * 14);
    for (let i = 0; i < cuantos; i++) filas.push([k0 + i * (azar() < 0.2 ? 5 : 1), azar() < 0.2 ? 0 : Math.floor(azar() * 2000), azar() < 0.2 ? 0 : Math.floor(azar() * 2000)]);
    const js = cadena(filas); const r = nivelesEtf(js, AHORA2, R, '2026-11-30');
    const { contratos, spot } = contratosDeVencimientoTest(js);
    if (!contratos.length) { assert.deepEqual(w(r), [null, null, 0]); continue; }
    const mapa = new Map();
    for (const c of contratos) { const g = gexDe(c.gamma > 0 ? c.gamma : gammaBS(spot, c.strike, c.iv, c.T, R), c.oi, spot); const x = mapa.get(c.strike) || { call: 0, put: 0 }; if (c.tipo === 'C') x.call += g; else x.put -= g; mapa.set(c.strike, x); }
    const arg = (f) => { let k = null, v = -Infinity; for (const [s2, x] of mapa) { const y = f(x); if (y > v) { v = y; k = s2; } } return k; };
    assert.equal(r.call, arg(x => x.call)); assert.equal(r.put, arg(x => Math.abs(x.put))); assert.equal(r.top, arg(x => Math.abs(x.call + x.put)));
    const occ = [r.call, r.put, r.top];
    const encima = (k) => occ.some(o => o != null && o === k);
    if (r.call2 != null) {
      const g = mapa.get(r.call2).call;
      assert.ok(g > 0 && g >= 0.5 * mapa.get(r.call).call, 'call2 cumple el 50 %');
      if (encima(r.call2)) assert.notEqual(r.call2, r.call, 'Call Wall 2 no es el Call Wall');
      else { conW2++; assert.ok(occ.every(o => o == null || Math.abs(r.call2 - o) > 2)); }
    }
    if (r.put2 != null) {
      const g = Math.abs(mapa.get(r.put2).put);
      assert.ok(g > 0 && g >= 0.5 * Math.abs(mapa.get(r.put).put), 'put2 cumple el 50 %');
      if (encima(r.put2)) assert.notEqual(r.put2, r.put, 'Put Wall 2 no es el Put Wall');
      else { conW2++; assert.ok(occ.every(o => o == null || Math.abs(r.put2 - o) > 2)); }
    }
    if (r.call2 != null && r.put2 != null && r.call2 === r.put2 && !encima(r.call2)) {
      const x = mapa.get(r.call2);
      const putGana = Math.abs(x.put) > x.call;
      assert.equal(!!(r.flags & 16), putGana, 'bit 16 = put más fuerte');
      assert.equal(!!(r.flags & 8), !putGana, 'bit 8 = call más fuerte o empate');
    } else assert.equal(r.flags & 24, 0, 'bits 8 y 16 solo en el empate de Wall 2 apartado');
    if (r.call2 != null && r.call2 === r.put) assert.ok(r.flags & 2);
    if (r.call2 != null && r.call2 === r.top) assert.ok(r.flags & 4);
    if (r.put2 != null && r.put2 === r.call) assert.ok(r.flags & 1);
    if (r.put2 != null && r.put2 === r.top) assert.ok(r.flags & 4);
    assert.ok(Number.isInteger(r.flags) && r.flags >= 0 && r.flags <= 63);
    assert.ok(r.top2 == null || r.top2 !== r.top, 'Top GEX 2 nunca es Top GEX 1');
    const absDe = (k) => {
      if (k == null || !mapa.has(k)) return 0;
      const x = mapa.get(k);
      return Math.abs(x.call + x.put);
    };
    let k2 = null; let v2 = -Infinity;
    for (const [s2, x] of mapa) {
      if (s2 === r.top) continue;
      const y = Math.abs(x.call + x.put);
      if (y > v2) { v2 = y; k2 = s2; }
    }
    const g1 = absDe(r.top);
    const pasaTop2 = k2 != null && k2 !== r.top && g1 > 0 && v2 > 0 && v2 >= g1 * UMBRAL_TOP2 - Math.abs(g1) * 1e-9;
    if (pasaTop2) {
      assert.equal(r.top2, k2);
      assert.equal(!!(r.flags & BIT_TOP2), [r.call, r.put, r.call2, r.put2].some(o => o === r.top2));
      assert.ok(r.top2Pct >= 80);
    } else {
      assert.equal(r.top2, null);
      assert.equal(r.flags & BIT_TOP2, 0);
      assert.equal(r.top2Pct, 0);
    }
    if (r.flags & 8) assert.ok(r.call2 != null && r.call2 === r.put2);
    if (r.flags & 16) assert.ok(r.put2 != null && r.call2 === r.put2);
    assert.ok(!((r.flags & 8) && (r.flags & 16)));
    if (r.flags) conBolt++;
  }
  assert.ok(conW2 > 50 && conBolt > 10, `el azar cubre Wall 2 (${conW2}) y ⚡ (${conBolt})`);
  function contratosDeVencimientoTest(js) { // lectura independiente de la cadena sintética
    const out = []; for (const o of js.data.options) { const m = o.option.match(/^QQQ(\d{6})([CP])(\d{8})$/); if (!m || !(o.open_interest > 0)) continue; out.push({ tipo: m[2], strike: +m[3] / 1000, oi: o.open_interest, gamma: o.gamma, iv: o.iv, T: (Date.parse('2026-11-30T21:00:00Z') - AHORA2) / 60000 / 525600 }); }
    return { contratos: out, spot: js.data.current_price };
  }

  // ── Banderas ⚡: codificación en bits y entrega a los inputs ──
  for (let v = 0; v <= 31; v++) {
    assert.equal(valoresInputs({ flags: v }, { flags: 31 - v }).qqqFlags, v);
    assert.equal(valoresInputs({ flags: v }, { flags: 31 - v }).spyFlags, 31 - v);
  }
  assert.equal(valoresInputs(null, null).qqqFlags, 0);
  assert.equal(valoresInputs({}, {}).spyFlags, 0);
  assert.equal(valoresInputs({ flags: undefined }, { flags: NaN }).spyFlags, 0);
  const bit = (n) => ({ 1: 'call wall', 2: 'put wall', 4: 'top', 8: 'call wall 2', 16: 'put wall 2', 32: 'top gex 2' })[n];
  assert.deepEqual([1, 2, 4, 8, 16, 32].map(bit), ['call wall', 'put wall', 'top', 'call wall 2', 'put wall 2', 'top gex 2']);
  assert.equal(BIT_TOP2, 32);
  assert.equal(UMBRAL_TOP2, 0.80);
  assert.equal(valoresInputs({ flags: 32, top2: 102, top2Pct: 85 }, { flags: 0 }).qqqFlags, 32);
  assert.equal(valoresInputs({ flags: 32, top2: 102, top2Pct: 85 }, { flags: 0 }).qqqTop2, 102);
  assert.equal(valoresInputs({ flags: 32, top2: 102, top2Pct: 85 }, { flags: 0 }).qqqTop2Pct, 85);
  assert.match(lineaWalls({ at: '2026-11-30T15:00:00Z', turno: '2026-11-30 10:00', qqq: rq, spy: rs, qqqMs: 1, spyMs: 1, calculoMs: 1, zgMs: 1, totalMs: 1 }), /call2\/put2 QQQ 660\/660 SPY 735\/730 · ⚡ QQQ 16 SPY 1/);

  // ── expresionAplicar contra un TradingView simulado ──
  const tvFalso = (tipos, { info = true, modo = 'Fixed NQ levels' } = {}) => {
    const ins = tipos.map(([t, nombre], i) => ({ id: 'in_' + i, name: nombre, type: t, value: nombre === 'Mode' ? modo : 0 }));
    let vis = true;
    const st = { getInputValues: () => ins.map(x => ({ id: x.id, value: x.value })),
      setInputValues: (a) => { for (const c of a) ins.find(x => x.id === c.id).value = c.value; }, isVisible: () => vis, setVisible: (v) => { vis = v; } };
    if (info) st.getInputsInfo = () => ins.map(x => ({ id: x.id, name: x.name, type: x.type }));
    const chart = { getAllStudies: () => [{ id: 's1', name: GEX_WALLS_NOMBRE }], getStudyById: () => st, removeEntity() {} };
    return { ins, api: { activeChart: () => chart } };
  };
  const correrTv = async (tv, valores) => vm.runInNewContext(expresionAplicar(valores), { window: { TradingViewApi: tv.api }, setTimeout: (f) => f(), Promise, Object, Number, String, isFinite, Math });
  const V14 = valoresInputs(rq, rs);
  const tocados = (tv) => tv.ins.filter(x => x.value !== 0 && x.name !== 'Mode').map(x => x.id + ':' + x.name);
  // Pine NUEVO: Mode + 8 + 4 wall 2 + 2 flags + 2 Top GEX 2 + 2 % = 19. Cada valor va al input de su nombre.
  { const tv = tvFalso(inputsNuevoPine); const r = await correrTv(tv, V14);
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.aplicados, 23);
    const val = (n) => tv.ins.find(x => x.type !== 'color' && x.name === n).value;
    assert.equal(val('Mode'), 'Live ratio'); assert.equal(val('QQQ Call Wall'), 650); assert.equal(val('SPY Zero Gamma'), 735.7);
    assert.equal(val('QQQ Call Wall 2'), 660); assert.equal(val('QQQ Put Wall 2'), 660); assert.equal(val('SPY Call Wall 2'), 735); assert.equal(val('SPY Put Wall 2'), 730);
    assert.equal(val('QQQ Double flags'), 16); assert.equal(val('SPY Double flags'), 1);
    assert.equal(val('QQQ Top GEX 2'), 0, 'en este corte el #2 no llega al 80 %');
    assert.equal(val('QQQ Top GEX 2 %'), 0);
    assert.equal(val('SPY Top GEX 2'), 0);
    assert.equal(val('NQ: QQQ Put Wall'), 0, 'los NQ fijos no se tocan'); assert.equal(val('NQ: QQQ Top GEX'), 0);
    assert.equal(val('NQ: QQQ Top GEX 2'), 0);
    assert.equal(val('QQQ Top GEX sign'), -1);
    assert.equal(val('SPY Top GEX sign'), -1);
    assert.equal(val('QQQ Top GEX 2 sign'), 0);
    assert.match(r.signos, /QQQ top - \(in_61=-1\) · QQQ top 2 0 \(in_62=0\) · SPY top - \(in_63=-1\) · SPY top 2 0 \(in_64=0\)/);
    assert.equal(tv.ins.length, 66); }
  // getInputsInfo solo trae title (sin name): el signo igual se escribe en su input.
  { const tv = tvFalso(inputsNuevoPine);
    tv.api.activeChart().getStudyById().getInputsInfo = () => tv.ins.filter(x => x.type !== 'color').map(x => ({ id: x.id, title: x.name, type: x.type }));
    const r = await correrTv(tv, V14);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(tv.ins.find(x => x.name === 'QQQ Top GEX sign').value, -1);
    assert.match(r.signos, /in_61=-1/); }
  // Pine VIEJO (42 inputs, sin Wall 2): solo escribe Mode + los 8 originales; nada de in_N para los nuevos.
  for (const info of [true, false]) {
    const tv = tvFalso(ORIG42, { info }); const r = await correrTv(tv, V14);
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.aplicados, 9);
    assert.deepEqual(tocados(tv), ['in_1:QQQ Call Wall', 'in_2:QQQ Put Wall', 'in_3:QQQ Top GEX', 'in_4:SPY Call Wall', 'in_5:SPY Put Wall', 'in_6:SPY Top GEX', 'in_7:QQQ Zero Gamma', 'in_8:SPY Zero Gamma']);
    assert.ok(tv.ins.slice(9, 18).every(x => x.value === 0), 'in_9..in_17 (NQ fijos y ratios) intactos');
    assert.equal(tv.ins[0].value, 'Live ratio'); }
  // Valores sin las claves opcionales (llamada antigua con solo los 8): se omiten, nunca se escribe «undefined».
  { const tv = tvFalso(inputsNuevoPine); const { qqqCall2, qqqPut2, spyCall2, spyPut2, qqqFlags, spyFlags, qqqTop2, qqqTop2Pct, spyTop2, spyTop2Pct, qqqTopSign, qqqTop2Sign, spyTopSign, spyTop2Sign, ...solo8 } = V14;
    const r = await correrTv(tv, solo8); assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.aplicados, 9);
    assert.ok(tv.ins.every(x => x.value !== undefined && x.value !== 'undefined')); assert.equal(tv.ins.find(x => x.name === 'QQQ Put Wall 2').value, 0); }
  // Pine intermedio (Wall 2 pero sin banderas): escribe 13 y omite las banderas.
  { const tv = tvFalso(inputsNuevoPine.filter(x => !/Double flags|⚡/.test(x[1]))); const r = await correrTv(tv, V14);
    assert.equal(r.ok, true); assert.equal(r.aplicados, 21);
    assert.equal(tv.ins.find(x => x.name === 'QQQ Put Wall 2').value, 660); }
  // Segunda pasada igual: sin cambios (compara con tolerancia). Un input distinto: se aplica solo ese.
  { const tv = tvFalso(inputsNuevoPine); await correrTv(tv, V14);
    assert.equal((await correrTv(tv, V14)).cambio, false);
    assert.equal((await correrTv(tv, { ...V14, qqqFlags: 0 })).ok, true);
    assert.equal(tv.ins.find(x => x.name === 'QQQ Double flags').value, 0); }

  // El studyId nuevo gana aunque la instancia vieja (mismo nombre) siga primera. Si ese id ya no está, se usa el nombre.
  {
    const insDe = () => inputsNuevoPine.map(([t, nombre], i) => ({ id: 'in_' + i, name: nombre, type: t, value: nombre === 'Mode' ? 'Fixed NQ levels' : 0 }));
    const viejoIns = insDe();
    const nuevoIns = insDe();
    const estudios = [
      { id: '8x0fCt', name: GEX_WALLS_NOMBRE, ins: viejoIns },
      { id: 'nuevoId', name: GEX_WALLS_NOMBRE, ins: nuevoIns },
    ];
    const st = (s) => ({
      getInputValues: () => s.ins.map(x => ({ id: x.id, value: x.value })),
      setInputValues: (a) => { for (const c of a) s.ins.find(x => x.id === c.id).value = c.value; },
      isVisible: () => true,
      getInputsInfo: () => s.ins.map(x => ({ id: x.id, name: x.name, type: x.type })),
    });
    const api = { activeChart: () => ({
      getAllStudies: () => estudios.map(s => ({ id: s.id, name: s.name })),
      getStudyById: (id) => { const s = estudios.find(x => x.id === id); return s ? st(s) : null; },
      removeEntity() {},
    }) };
    const ctx = { window: { TradingViewApi: api }, setTimeout: (f) => f(), Promise, Object, Number, String, isFinite, Math };
    const r = await vm.runInNewContext(expresionAplicar(V14, { studyId: 'nuevoId' }), ctx);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.studyId, 'nuevoId');
    assert.equal(nuevoIns.find(x => x.name === 'QQQ Call Wall').value, 650);
    assert.equal(viejoIns.find(x => x.name === 'QQQ Call Wall').value, 0, 'la instancia vieja no recibe los niveles');
    const rNombre = await vm.runInNewContext(expresionAplicar(V14, { studyId: 'ya-no-esta' }), ctx);
    assert.equal(rNombre.ok, true, JSON.stringify(rNombre));
    assert.equal(rNombre.studyId, '8x0fCt');
    assert.equal(viejoIns.find(x => x.name === 'QQQ Call Wall').value, 650);
  }

  // ── Guardado viejo (sin claves de Wall 2): se rellena con 0 y no se pierden los 8 de siempre ──
  const dirViejo = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-viejo-'));
  const viejo = { turno: '2026-11-27 12:00', at: '2026-11-27T17:00:00Z', valores: { qqqCall: 650, qqqPut: 640, qqqTop: 640, spyCall: 730, spyPut: 700, spyTop: 700, qqqZG: 643.62, spyZG: 718.68 } };
  fs.writeFileSync(path.join(dirViejo, 'gex-niveles.json'), JSON.stringify(viejo));
  const gViejo = crearGexWalls({ dir: dirViejo, ahora: () => Date.parse('2026-11-27T17:05:00Z'), bajar: async () => { throw new Error('no baja'); }, aplicar: async () => ({ ok: true }) });
  assert.deepEqual(gViejo.estado().valores, { ...viejo.valores, qqqCall2: 0, qqqPut2: 0, spyCall2: 0, spyPut2: 0, qqqFlags: 0, spyFlags: 0, qqqTop2: 0, qqqTop2Pct: 0, spyTop2: 0, spyTop2Pct: 0, qqqTopSign: 0, qqqTop2Sign: 0, spyTopSign: 0, spyTop2Sign: 0 });
  // Un guardado al que le falta un nivel ORIGINAL sigue descartándose.
  const dirMalo = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-malo-'));
  fs.writeFileSync(path.join(dirMalo, 'gex-niveles.json'), JSON.stringify({ ...viejo, valores: { ...viejo.valores, qqqZG: 'x' } }));
  assert.equal(crearGexWalls({ dir: dirMalo, ahora: () => Date.now(), bajar: async () => { throw new Error('x'); }, aplicar: async () => ({ ok: true }) }).estado().valores, null);

  // ── De punta a punta (lun 30-nov 10:00 ET): la granja manda los 14 valores, guarda y vuelve a leerlos ──
  const dirFin = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-fin-'));
  const aplicadosFin = [];
  const gFin = crearGexWalls({ dir: dirFin, ahora: () => Date.parse('2026-11-30T15:00:00Z'),
    bajar: async (sym) => ({ json: fx[sym], bytes: 1, ms: 1 }), aplicar: async (v) => { aplicadosFin.push(v); return { ok: true, cambio: true }; } });
  const rFin = await gFin.correr(); assert.equal(rFin.ok, true, JSON.stringify(rFin));
  assert.deepEqual(aplicadosFin[0], { ...V14, qqqZG: aplicadosFin[0].qqqZG, spyZG: aplicadosFin[0].spyZG });
  assert.ok(aplicadosFin[0].qqqZG > 600 && aplicadosFin[0].qqqZG < 700 && aplicadosFin[0].spyZG > 700 && aplicadosFin[0].spyZG < 780); // Zero Gamma depende de la hora
  assert.match(fs.readFileSync(path.join(dirFin, 'gex.log'), 'utf8'), /· ⚡ QQQ 16 SPY 1/);
  assert.match(fs.readFileSync(path.join(dirFin, 'gex.log'), 'utf8'), /top5 2026-11-30 10:00 umbral 80%/);
  assert.match(fs.readFileSync(path.join(dirFin, 'gex.log'), 'utf8'), /Top GEX 2 QQQ oculto: el #2 \(630\) es 59\.77% del #1, bajo el 80%/);
  assert.match(fs.readFileSync(path.join(dirFin, 'gex.log'), 'utf8'), /Top GEX 2 SPY oculto: el #2 \(724\) es 56\.47% del #1, bajo el 80%/);
  const top5Fin = fs.readFileSync(path.join(dirFin, 'gex-top5.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(top5Fin.length, 1, 'un corte, una fila');
  assert.equal(top5Fin[0].umbral, 0.8);
  assert.equal(top5Fin[0].turno, '2026-11-30 10:00');
  assert.deepEqual(top5Fin[0].qqq.top5.map(f => f.strike), rq.top5.map(f => f.strike));
  assert.deepEqual(top5Fin[0].spy.top5.map(f => [f.strike, f.pct]), rs.top5.map(f => [f.strike, f.pct]));
  assert.equal(top5Fin[0].qqq.top2.mostrado, false);
  assert.equal(top5Fin[0].qqq.top2.strike, 630);
  assert.equal(top5Fin[0].spy.top2.mostrado, false);
  assert.match(top5Fin[0].qqq.top2.porque, /bajo el 80%/);
  await gFin.correr();
  assert.equal(fs.readFileSync(path.join(dirFin, 'gex-top5.jsonl'), 'utf8').trim().split('\n').length, 1, 'el mismo corte no vuelve a anotar el top 5');
  const gFin2 = crearGexWalls({ dir: dirFin, ahora: () => Date.parse('2026-11-30T15:05:00Z'), bajar: async () => { throw new Error('x'); }, aplicar: async () => ({ ok: true }) });
  assert.equal(gFin2.estado().valores.qqqFlags, 16); assert.equal(gFin2.estado().valores.spyFlags, 1);

  // Guardado de las 15:30 sin claves de signo, ya pasadas las 16:00: no se espera a las 8:00.
  // La cadena es la muestra de CBOE (no una cuenta). El gamma del JSON alcanza para el signo.
  const dirSigNo = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-sinsigno-'));
  fs.writeFileSync(path.join(dirSigNo, 'gex-niveles.json'), JSON.stringify({
    turno: '2026-11-30 15:30', at: '2026-11-30T20:30:00Z',
    valores: { qqqCall: 650, qqqPut: 640, qqqTop: 640, spyCall: 730, spyPut: 700, spyTop: 700, qqqZG: 643.62, spyZG: 718.68 },
  }));
  const aplicadosSig = [];
  const gSigNo = crearGexWalls({
    dir: dirSigNo, ahora: () => Date.parse('2026-11-30T23:00:00Z'),
    bajar: async (sym) => ({ json: fx[sym], bytes: 1, ms: 1 }),
    aplicar: async (v) => { aplicadosSig.push(v); return { ok: true, cambio: true }; },
  });
  assert.equal((await gSigNo.correr()).ok, true);
  const guardadoSig = JSON.parse(fs.readFileSync(path.join(dirSigNo, 'gex-niveles.json'), 'utf8'));
  assert.equal(guardadoSig.valores.qqqTopSign, -1);
  assert.equal(guardadoSig.valores.spyTopSign, -1);
  assert.equal(aplicadosSig.at(-1).qqqTopSign, -1);
  assert.equal(aplicadosSig.at(-1).spyTopSign, -1);
  assert.notEqual(aplicadosSig[0].qqqTopSign, aplicadosSig.at(-1).qqqTopSign, 'el reaplicar del guardado viejo iba en 0; el cálculo lo sustituye');

  // El registro dice qué signo quedó escrito en TradingView (datos de muestra de CBOE, no una cuenta).
  const dirSig = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-signo-'));
  const gSig = crearGexWalls({ dir: dirSig, ahora: () => Date.parse('2026-11-30T15:00:00Z'),
    bajar: async (sym) => ({ json: fx[sym], bytes: 1, ms: 1 }),
    aplicar: async () => ({ ok: true, cambio: true, signos: 'QQQ top - (in_61=-1) · QQQ top 2 0 (in_62=0) · SPY top - (in_63=-1) · SPY top 2 0 (in_64=0)' }) });
  assert.equal((await gSig.correr()).ok, true);
  assert.match(fs.readFileSync(path.join(dirSig, 'gex.log'), 'utf8'), /signo escrito en TradingView QQQ top - \(in_61=-1\) · QQQ top 2 0 \(in_62=0\) · SPY top - \(in_63=-1\) · SPY top 2 0 \(in_64=0\)/);
}

assert.doesNotMatch(fs.readFileSync(new URL('./orders.mjs', import.meta.url), 'utf8'), /gex-walls/);

// ════════════════════════ Muros fijos en cada corte de 30 min ════════════════════════
// El precio de NQ se lee una vez. QQQ y SPY quedan en un número que no vuelve a seguir la vela.
{
  const qF = { spot: 650.62, call: 650, put: 650, top: 640, zeroGamma: 651.86, call2: 660, put2: 660, top2: 630, top2Pct: 83, topSign: -1, top2Sign: 1, flags: 16, contratos: 10 };
  const sF = { spot: 728.32, call: 730, put: 727, top: 727, zeroGamma: 735.7, call2: 735, put2: 730, top2: 720, top2Pct: 88, topSign: 1, top2Sign: -1, flags: 1, contratos: 10 };
  const fijos = preciosNqFijos(qF, sF, 26779);
  const conNq = { ...valoresInputs(qF, sF), ...fijos };
  assert.equal(conNq.qqqCall, 650);
  assert.equal(conNq.spyCall2, 735);
  assert.equal(conNq.nqQqqCall, conNq.nqQqqPut, 'Call y Put del mismo strike comparten el precio de NQ');
  assert.equal(conNq.nqSpyPut, conNq.nqSpyTop);

  const pineTxt = fs.readFileSync(new URL('./pine/gex-put-call-walls.pine', import.meta.url), 'utf8');
  const leerInputs = (txt) => txt.split('\n').flatMap(l => {
    const m = l.match(/input\.(float|bool|string|int|color|timeframe)\((.*)/); if (!m) return [];
    const qs = [...m[2].matchAll(/"([^"]*)"/g)].map(x => x[1]);
    return [[m[1], (m[1] === 'string' || m[1] === 'timeframe') ? qs[1] : qs[0]]];
  });
  const tipos = leerInputs(pineTxt);
  assert.equal(tipos.length, 66, 'el signo del Top queda en in_61..in_64; el 🔥 es in_65 y no mueve los 42 originales');
  const tvFalso = (lista, { info = true } = {}) => {
    const ins = lista.map(([t, nombre], i) => ({ id: 'in_' + i, name: nombre, type: t, value: nombre === 'Mode' ? 'Live ratio' : 0 }));
    const st = {
      getInputValues: () => ins.map(x => ({ id: x.id, value: x.value })),
      setInputValues: (a) => { for (const c of a) ins.find(x => x.id === c.id).value = c.value; },
      isVisible: () => true,
    };
    if (info) st.getInputsInfo = () => ins.filter(x => x.type !== 'color').map(x => ({ id: x.id, name: x.name, type: x.type }));
    const chart = { getAllStudies: () => [{ id: 's1', name: GEX_WALLS_NOMBRE }], getStudyById: () => st };
    return { ins, api: { activeChart: () => chart } };
  };
  const correrTv = (tv, valores) => vm.runInNewContext(expresionAplicar(valores), { window: { TradingViewApi: tv.api }, setTimeout: (f) => f(), Promise, Object, Number, String, isFinite, Math });
  const val = (tv, n) => tv.ins.find(x => x.type !== 'color' && x.name === n).value;

  // Pine actual: Mode fijo y los precios de NQ. El strike del ETF se sigue escribiendo (la etiqueta lo muestra entre paréntesis).
  {
    const tv = tvFalso(tipos);
    const r = await correrTv(tv, conNq);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(val(tv, 'Mode'), 'Fixed NQ levels');
    assert.equal(val(tv, 'QQQ Call Wall'), 650);
    assert.equal(val(tv, 'QQQ Put Wall'), 650);
    assert.equal(val(tv, 'SPY Put Wall'), 727);
    assert.equal(val(tv, 'SPY Call Wall 2'), 735);
    assert.equal(val(tv, 'QQQ Double flags'), 16);
    assert.equal(val(tv, 'SPY Double flags'), 1);
    assert.equal(val(tv, 'NQ: QQQ Call Wall'), conNq.nqQqqCall);
    assert.equal(val(tv, 'NQ: QQQ Put Wall'), conNq.nqQqqPut);
    assert.equal(val(tv, 'NQ: SPY Put Wall'), conNq.nqSpyPut);
    assert.equal(val(tv, 'NQ: SPY Top GEX'), conNq.nqSpyTop);
    assert.equal(val(tv, 'NQ: QQQ Call Wall 2'), conNq.nqQqqCall2);
    assert.equal(val(tv, 'NQ: SPY Put Wall 2'), conNq.nqSpyPut2);
    assert.equal(val(tv, 'QQQ Top GEX 2'), 630);
    assert.equal(val(tv, 'QQQ Top GEX 2 %'), 83);
    assert.equal(val(tv, 'SPY Top GEX 2 %'), 88);
    assert.equal(val(tv, 'NQ: QQQ Top GEX 2'), conNq.nqQqqTop2);
    assert.equal(val(tv, 'NQ: SPY Top GEX 2'), conNq.nqSpyTop2);
    assert.equal(val(tv, 'QQQ Top GEX sign'), -1, 'Fixed no se salta el signo');
    assert.equal(val(tv, 'QQQ Top GEX 2 sign'), 1);
    assert.equal(val(tv, 'SPY Top GEX sign'), 1);
    assert.equal(val(tv, 'SPY Top GEX 2 sign'), -1);
    assert.match(r.signos, /QQQ top - \(in_61=-1\) · QQQ top 2 \+ \(in_62=1\) · SPY top \+ \(in_63=1\) · SPY top 2 - \(in_64=-1\)/);
    assert.equal(conNq.nqQqqTop2, aNq(630, 26779, 650.62));
    assert.notEqual(conNq.nqQqqTop2, conNq.nqQqqTop, 'Top GEX 2 no comparte el precio de Top 1');
    assert.equal(val(tv, 'NQ / QQQ'), conNq.nqRatioQqq);
    assert.equal(val(tv, 'NQ / SPY'), conNq.nqRatioSpy);
    assert.equal((await correrTv(tv, conNq)).cambio, false, 'el mismo corte no reescribe');
  }
  // Sin precios de NQ (guardado viejo): sigue en Live ratio y no toca los fijos.
  {
    const tv = tvFalso(tipos);
    const r = await correrTv(tv, valoresInputs(qF, sF));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(val(tv, 'Mode'), 'Live ratio');
    assert.equal(val(tv, 'NQ: QQQ Call Wall'), 0);
    assert.equal(val(tv, 'NQ: SPY Call Wall'), 0);
    assert.equal(val(tv, 'NQ / QQQ'), 0);
  }
  // Pine viejo (42 inputs) y sin getInputsInfo: los 8 de NQ caen en in_9..in_16. Wall 2 no existe y no se inventa.
  {
    const viejo = tipos.slice(0, 42);
    for (const info of [true, false]) {
      const tv = tvFalso(viejo, { info });
      const r = await correrTv(tv, conNq);
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(val(tv, 'Mode'), 'Fixed NQ levels');
      assert.equal(val(tv, 'NQ: QQQ Call Wall'), conNq.nqQqqCall);
      assert.equal(val(tv, 'NQ: SPY Zero Gamma'), conNq.nqSpyZG);
      assert.equal(val(tv, 'NQ / SPY'), conNq.nqRatioSpy);
      assert.equal(val(tv, 'QQQ Call Wall'), 650);
      assert.ok(tv.ins.every(x => x.id !== 'in_47'));
      assert.ok(tv.ins.every(x => x.value !== -1), 'sin in_61 el signo no se escribe en otro input');
    }
  }
  // getInputsInfo caído en el Pine nuevo: los respaldo in_9..in_18, in_47..in_50 e in_61..in_64 siguen clavando QQQ y SPY.
  // Fixed NQ levels no se salta el signo. El reinicio reaplica estos mismos valores.
  {
    const tv = tvFalso(tipos, { info: false });
    const r = await correrTv(tv, conNq);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(val(tv, 'Mode'), 'Fixed NQ levels');
    assert.equal(tv.ins[9].value, conNq.nqQqqCall);
    assert.equal(tv.ins[12].value, conNq.nqSpyCall);
    assert.equal(tv.ins[47].value, conNq.nqQqqCall2);
    assert.equal(tv.ins[50].value, conNq.nqSpyPut2);
    assert.equal(tv.ins[58].value, conNq.nqQqqTop2);
    assert.equal(tv.ins[59].value, conNq.nqSpyTop2);
    assert.equal(tv.ins[61].value, -1);
    assert.equal(tv.ins[62].value, 1);
    assert.equal(tv.ins[63].value, 1);
    assert.equal(tv.ins[64].value, -1);
    assert.equal(val(tv, 'QQQ Call Wall'), 650);
    assert.equal(val(tv, 'QQQ Double flags'), 0, 'sin el nombre, las banderas no se adivinan en un in_N');
    assert.match(r.signos, /QQQ top - \(in_61=-1\) · QQQ top 2 \+ \(in_62=1\) · SPY top \+ \(in_63=1\) · SPY top 2 - \(in_64=-1\)/);
  }

  // Precio del gráfico: NQ y MNQ sí; ES, QQQ o un precio vacío no.
  const leerPx = (symbol, price, front) => vm.runInNewContext(expresionPrecioNq(), {
    window: { TradingViewApi: { _activeChartWidgetWV: { value: () => ({ _chartWidget: { model: () => ({ mainSeries: () => ({
      symbol: () => symbol,
      symbolInfo: () => (front ? { front_contract: front } : null),
      bars: () => ({ last: () => ({ value: [0, 0, 0, 0, price] }) }),
    }) }) } }) } } },
  });
  assert.equal(leerPx('CME_MINI:NQ1!', 26779).price, 26779);
  assert.equal(leerPx('CME_MINI:MNQ1!', 20150.25).price, 20150.25);
  assert.equal(leerPx('CME_MINI:MNQ1!', 21000, 'MNQZ2026').ok, true);
  assert.equal(leerPx('CME_MINI:ES1!', 7000).ok, false);
  assert.equal(leerPx('NASDAQ:QQQ', 650).ok, false);
  assert.equal(leerPx('AMEX:SPY', 728).ok, false);
  assert.equal(leerPx('CME_MINI:NQ1!', 0).motivo, 'sin precio');
  assert.equal(vm.runInNewContext(expresionPrecioNq(), { window: {} }).motivo, 'sin-tv');
  const tVela = 1764680400;
  const leerVelas = vm.runInNewContext(expresionPrecioNq(), {
    window: { TradingViewApi: {
      activeChart: () => ({ resolution: () => '1' }),
      _activeChartWidgetWV: { value: () => ({ _chartWidget: { model: () => ({ mainSeries: () => ({
        symbol: () => 'CME_MINI:NQ1!',
        symbolInfo: () => null,
        bars: () => ({
          _items: [0, 1, 2, 3].map(i => ({ value: [tVela + i * 60, 26000 + i, 26010, 25990, 26040 + i] })),
          last: () => ({ value: [tVela + 180, 26003, 26010, 25990, 26043] }),
        }),
      }) }) } }) },
    } },
  });
  assert.equal(leerVelas.ok, true);
  assert.equal(leerVelas.price, 26043);
  assert.equal(leerVelas.resolucion, '1');
  assert.equal(leerVelas.barras.length, 4);
  assert.equal(leerVelas.barras[0].precio, 26040);
  assert.equal(leerVelas.barras[3].timeMs, (tVela + 180) * 1000);
  assert.equal(leerVelas.barras[3].precio, 26043);
  const srcPx = expresionPrecioNq();
  assert.doesNotMatch(srcPx, /placeOrder|closePosition|setSymbol|createShape|setInputValues/);
  assert.doesNotMatch(expresionAplicar(conNq), /mainSeries|bars\(\)|placeOrder|closePosition|setSymbol|createShape/);

  // 8:00 ET (pre-market): se congela con el futuro, que ya cotiza. En el mismo corte el precio vivo no se vuelve a leer.
  const dirF = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-fijo-'));
  let relojF = Date.parse('2026-11-27T13:00:00Z');
  let px = 20000;
  let falla = '';
  let lecturas = 0;
  const aplicadosF = [];
  const gf = crearGexWalls({
    dir: dirF,
    ahora: () => relojF,
    precioNq: async () => {
      lecturas++;
      if (falla) return { ok: false, motivo: falla };
      return { ok: true, price: px, symbol: 'CME_MINI:MNQ1!' };
    },
    // El ratio sale de velas cerradas alineadas (NQ y ETF a 100), no del precio vivo ni del spot de CBOE.
    cotizar: async () => {
      const base = Math.floor(relojF / 60000) * 60000;
      const barrasNq = [];
      const barrasEtf = [];
      for (let i = 1; i <= 8; i++) {
        const min = base - i * 60000;
        barrasNq.push({ timeMs: min, precio: px });
        barrasEtf.push({ timeMs: min, precio: 100 });
      }
      return {
        nq: { barras: barrasNq },
        qqq: { precio: 100, timeMs: relojF - 90 * 1000, barras: barrasEtf },
        spy: { precio: 100, timeMs: relojF - 90 * 1000, barras: barrasEtf.map(b => ({ ...b })) },
      };
    },
    bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 7 }),
    aplicar: async (v) => { aplicadosF.push(JSON.parse(JSON.stringify(v))); return { ok: true, cambio: true }; },
  });
  const r0 = await gf.correr();
  assert.equal(r0.ok, true, JSON.stringify(r0));
  assert.equal(lecturas, 1);
  assert.equal(gf.estado().turno, '2026-11-27 08:00');
  assert.equal(aplicadosF[0].qqqCall, 105);
  assert.equal(aplicadosF[0].nqQqqCall, aNq(105, 20000, 100));
  assert.equal(aplicadosF[0].nqQqqPut, aNq(95, 20000, 100));
  assert.equal(aplicadosF[0].nqSpyCall, aNq(102, 20000, 100));
  assert.equal(aplicadosF[0].nqSpyPut, aNq(98, 20000, 100));
  assert.equal(aplicadosF[0].nqRatioQqq, 200);
  assert.match(fs.readFileSync(path.join(dirF, 'gex.log'), 'utf8'), /NQ 20000 fijo/);
  px = 20500;
  assert.equal((await gf.correr()).nada, true);
  assert.equal(lecturas, 1, 'en el mismo corte no se relee NQ aunque el precio se mueva');
  assert.equal(aplicadosF.length, 1);
  relojF += 2 * 60 * 1000;
  assert.equal((await gf.correr()).ok, true);
  assert.equal(lecturas, 1, 'verificar no vuelve a leer el precio');
  assert.equal(aplicadosF.at(-1).nqQqqCall, aNq(105, 20000, 100));
  // 8:30, mismo precio: se lee otra vez, el nivel no cambia.
  relojF = Date.parse('2026-11-27T13:30:00Z');
  px = 20000;
  assert.equal((await gf.correr()).ok, true);
  assert.equal(lecturas, 2);
  assert.equal(gf.estado().turno, '2026-11-27 08:30');
  assert.equal(aplicadosF.at(-1).nqQqqCall, aNq(105, 20000, 100));
  assert.equal(aplicadosF.at(-1).nqSpyCall, aNq(102, 20000, 100));
  // 9:00: el precio nuevo mueve el muro una sola vez.
  relojF = Date.parse('2026-11-27T14:00:00Z');
  px = 20150.25;
  assert.equal((await gf.correr()).ok, true);
  assert.equal(lecturas, 3);
  assert.equal(aplicadosF.at(-1).nqQqqCall, aNq(105, 20150.25, 100));
  assert.notEqual(aplicadosF.at(-1).nqQqqCall, aNq(105, 20000, 100));
  assert.equal(aplicadosF.at(-1).nqQqqCall % 0.25, 0);
  assert.match(fs.readFileSync(path.join(dirF, 'gex.log'), 'utf8'), /NQ 20150\.25 fijo/);
  // El gráfico no es NQ: no se pisa el corte anterior y no se aplica un precio equivocado.
  const nAplicados = aplicadosF.length;
  relojF = Date.parse('2026-11-27T14:30:00Z');
  falla = 'el gráfico no es NQ';
  const mal = await gf.correr();
  assert.match(mal.error, /no es NQ/);
  assert.equal(gf.estado().turno, '2026-11-27 09:00');
  assert.equal(aplicadosF.length, nAplicados);
  relojF += 15000;
  assert.equal((await gf.correr()).espera, true);
  assert.equal(aplicadosF.length, nAplicados);
  // Feriado: se vuelven a poner los precios guardados, sin leer NQ ni bajar CBOE.
  let lecturasH = 0;
  const aplicadosH = [];
  const h = crearGexWalls({
    dir: dirF,
    ahora: () => Date.parse('2026-11-26T15:00:00Z'),
    precioNq: async () => { lecturasH++; return { ok: true, price: 30000 }; },
    bajar: async () => { throw new Error('no'); },
    aplicar: async (v) => { aplicadosH.push(v); return { ok: true, cambio: true }; },
  });
  assert.equal((await h.correr()).ok, true);
  assert.equal(lecturasH, 0);
  assert.equal(aplicadosH[0].nqQqqCall, aNq(105, 20150.25, 100));
  assert.equal(aplicadosH[0].nqSpyPut, aNq(98, 20150.25, 100));
  assert.equal(aplicadosH[0].qqqCall, 105);
  assert.match(fs.readFileSync(path.join(dirF, 'gex.log'), 'utf8'), /NQ 20150\.25 fijo/);
}

// Sin precio de NQ no se aplican niveles a medias ni se da por hecho el corte.
{
  const dirE = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-sin-nq-'));
  let n = 0;
  let aplicadosE = 0;
  const ge = crearGexWalls({
    dir: dirE,
    ahora: () => Date.parse('2026-11-27T13:00:00Z'),
    precioNq: async () => { n++; return { ok: false, motivo: 'sin-tv' }; },
    cotizar: async () => ({ nq: null, qqq: null, spy: null }),
    bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 1, ms: 1 }),
    aplicar: async () => { aplicadosE++; return { ok: true }; },
  });
  const e1 = await ge.correr();
  assert.match(e1.error, /sin-tv/);
  assert.equal(ge.estado().valores, null);
  assert.equal(aplicadosE, 0);
  assert.equal(n, 1);
  assert.match(fs.readFileSync(path.join(dirE, 'gex.log'), 'utf8'), /precio NQ: sin-tv/);
}

// Tras recrear el estudio, olvidarAplicado vuelve a escribir los niveles ya, sin bajar CBOE otra vez.
{
  const dirR = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-reemplazo-'));
  let bajos = 0;
  const escritos = [];
  const g = crearGexWalls({
    dir: dirR,
    ahora: () => Date.parse('2026-11-27T14:51:00Z'),
    bajar: async (sym) => { bajos++; return { json: sym === 'QQQ' ? json : zgJson, bytes: 1, ms: 1 }; },
    aplicar: async (v) => { escritos.push(v); return { ok: true, cambio: true, studyId: 'nuevoId' }; },
  });
  assert.equal((await g.correr()).ok, true);
  assert.equal(bajos, 2);
  assert.equal(escritos.length, 1);
  assert.equal((await g.correr()).nada, true);
  g.olvidarAplicado();
  const ya = await g.correr();
  assert.equal(ya.ok, true, JSON.stringify(ya));
  assert.equal(bajos, 2, 'reaplica lo guardado sin volver a bajar');
  assert.equal(escritos.length, 2);
  assert.equal(escritos[1].qqqCall, escritos[0].qqqCall);
  assert.equal((await g.correr()).nada, true);
}

// ════════════════════════ Ratio del mismo instante (no NQ vivo / spot atrasado de CBOE) ════════════════════════
// Lo visto el 30-nov-2026 entre las 10:30 y las 11:00 ET: el NQ vivo subió +100.25 y el spot atrasado de CBOE
// casi no se movió. Partir uno entre el otro inflaba el ratio y corría un strike quieto ~70 puntos.
{
  const NQ1 = 26931.50, NQ2 = 27031.75;
  const QQQ1 = 655.70, QQQ_ATRASADO = 656.42;
  const SPY1 = 731.10, SPY_ATRASADO = 731.36;
  const T1 = Date.parse('2026-11-30T15:30:00.000Z'); // 10:30 ET
  const T2 = Date.parse('2026-11-30T16:00:00.000Z'); // 11:00 ET
  const T_CBOE = Date.parse('2026-11-30T15:45:00.000Z'); // last_trade_time, ~15 min atrás
  assert.equal(horaPrecioCboe({ timestamp: '2026-11-30 16:15:13', data: { current_price: QQQ_ATRASADO } }), null);
  assert.equal(horaPrecioCboe({ timestamp: '2026-11-30 16:15:13', data: { current_price: 656.04, last_trade_time: '2026-11-30T11:01:12' } }), Date.parse('2026-11-30T16:01:12.000Z'));
  assert.equal(horaPrecioCboe({ data: { last_trade_time: '2026-07-15 10:00:00' } }), Date.parse('2026-07-15T14:00:00.000Z'));
  const yahooPre = cotizacionDeYahoo({ chart: { result: [{ meta: {
    regularMarketPrice: 650, regularMarketTime: 1_000,
    preMarketPrice: QQQ1, preMarketTime: 2_000,
  }, timestamp: [2_000], indicators: { quote: [{ close: [QQQ1] }] } }] } });
  assert.equal(yahooPre.precio, QQQ1);
  assert.equal(yahooPre.timeMs, 2_000_000);
  assert.ok(URLS_COTIZ.NQ.includes('v8/finance/chart') && URLS_COTIZ.NQ.includes('NQ%3DF'));
  assert.ok(URLS_COTIZ.QQQ.endsWith('includePrePost=true') && URLS_COTIZ.SPY.includes('/SPY?'));
  assert.equal(VENTANA_VIVO_MS, 2 * 60 * 1000);

  const qqqVivo2 = QQQ1 * (NQ2 / NQ1);
  const spyVivo2 = SPY1 * (NQ2 / NQ1);
  const ratioQ = Math.round((NQ1 / QQQ1) * 10000) / 10000;
  const ratioS = Math.round((NQ1 / SPY1) * 10000) / 10000;
  // Con estos precios el ratio redondeado es 41.0729 y 36.8370. El sesgo (NQ vivo / spot atrasado) da 41.1806 y 36.9609.
  assert.equal(ratioQ.toFixed(4), '41.0729');
  assert.equal(ratioS.toFixed(4), '36.8370');
  assert.equal(Math.round((NQ2 / QQQ_ATRASADO) * 10000) / 10000, 41.1806);
  assert.equal(Math.round((NQ2 / SPY_ATRASADO) * 10000) / 10000, 36.9609);
  const falso660 = aNq(660, NQ2, QQQ_ATRASADO);
  const quieto660 = aNq(660, NQ1, QQQ1);
  assert.equal(quieto660, 27108);
  assert.equal(falso660, 27179.25);
  assert.equal(aNq(655, NQ1, QQQ1), 26902.75);
  assert.equal(aNq(655, NQ2, QQQ_ATRASADO), 26973.25);
  assert.ok(falso660 - quieto660 > 60, `el sesgo viejo mueve 660 de ${quieto660} a ${falso660}`);

  // Aunque el ETF «vivo» esté dentro de los 2 min, no se parte el NQ del gráfico. Sin velas queda el ratio anterior.
  const vivoRechazado = resolverLado({
    nqVivo: NQ2, ahora: T2,
    yahooEtf: { precio: QQQ_ATRASADO, timeMs: T2 - 90 * 1000, barras: [] },
    yahooNq: { barras: [] },
    cboeSpot: QQQ_ATRASADO, cboeTimeMs: T_CBOE, ratioPrevio: ratioQ,
  });
  assert.equal(vivoRechazado.fuente, 'anterior');
  assert.equal(vivoRechazado.ratio, ratioQ);
  assert.match(vivoRechazado.aviso, /no uso el precio vivo/);
  assert.notEqual(vivoRechazado.ratio, Math.round((NQ2 / QQQ_ATRASADO) * 10000) / 10000);
  const baseMed = Math.floor(T2 / 60000) * 60000;
  const barrasNqMed = [];
  const barrasQMed = [];
  for (let i = 1; i <= 8; i++) {
    const min = baseMed - i * 60000;
    barrasNqMed.push({ timeMs: min, precio: NQ1 });
    barrasQMed.push({ timeMs: min, precio: QQQ1 });
  }
  const med = resolverLado({
    nqVivo: NQ2, ahora: T2,
    yahooEtf: { precio: QQQ_ATRASADO, timeMs: T2 - 90 * 1000, barras: barrasQMed },
    yahooNq: { barras: barrasNqMed },
    cboeSpot: QQQ_ATRASADO, cboeTimeMs: T_CBOE, ratioPrevio: 99,
  });
  assert.equal(med.fuente, 'mediana');
  assert.equal(med.velas, 3);
  assert.equal(med.nq, null);
  assert.equal(med.ratio, ratioQ);
  assert.equal(aNqRatio(660, med.ratio), quieto660);
  assert.equal(aNqRatio(655, med.ratio), aNq(655, NQ1, QQQ1));
  assert.notEqual(med.ratio, Math.round((NQ2 / QQQ_ATRASADO) * 10000) / 10000);

  // ETF atrasado y sin velas: no se parte el NQ vivo. Se queda el ratio anterior y el strike no se mueve.
  const atras = resolverLado({
    nqVivo: NQ2, ahora: T2,
    yahooEtf: { precio: QQQ_ATRASADO, timeMs: T_CBOE, barras: [] },
    yahooNq: { barras: [] },
    cboeSpot: QQQ_ATRASADO, cboeTimeMs: T_CBOE, ratioPrevio: ratioQ,
  });
  assert.equal(atras.fuente, 'anterior');
  assert.equal(atras.ratio, ratioQ);
  assert.equal(atras.nq, null);
  const previos = { qqqCall: 660, qqqPut: 655, nqQqqCall: quieto660, nqQqqPut: aNq(655, NQ1, QQQ1) };
  const pegado = aplicarLados({ call: 660, put: 655, top: null, zeroGamma: null, call2: null, put2: null }, { spot: 0 }, atras, { ok: false }, previos);
  assert.equal(pegado.nqQqqCall, quieto660);
  assert.equal(pegado.nqQqqPut, aNq(655, NQ1, QQQ1));
  assert.equal(pegado.nqRatioQqq, ratioQ);
  assert.notEqual(pegado.nqQqqCall, falso660);

  // Sin ratio anterior, el print de CBOE se empareja con la vela de NQ de esa misma hora (no con el NQ vivo).
  const nqEnCboe = 26950;
  const conBarra = resolverLado({
    nqVivo: NQ2, ahora: T2,
    yahooEtf: { precio: QQQ_ATRASADO, timeMs: T_CBOE, barras: [] },
    yahooNq: { barras: [{ timeMs: T_CBOE, precio: nqEnCboe }] },
    cboeSpot: QQQ_ATRASADO, cboeTimeMs: T_CBOE, ratioPrevio: null,
  });
  assert.equal(conBarra.fuente, 'cboe+nq');
  assert.equal(conBarra.nq, nqEnCboe);
  assert.equal(conBarra.etf, QQQ_ATRASADO);
  assert.notEqual(conBarra.nq, NQ2);
  assert.ok(Math.abs(aNq(660, conBarra.nq, conBarra.etf) - falso660) > 20);

  // Velas del mismo minuto, las dos atrasadas: tampoco entra el NQ vivo.
  const porVela = resolverLado({
    nqVivo: NQ2, ahora: T2,
    yahooEtf: { precio: QQQ_ATRASADO, timeMs: T_CBOE, barras: [{ timeMs: T_CBOE, precio: 656.1 }] },
    yahooNq: { barras: [{ timeMs: T_CBOE, precio: nqEnCboe }, { timeMs: T2, precio: NQ2 }] },
    cboeSpot: QQQ_ATRASADO, cboeTimeMs: T_CBOE, ratioPrevio: ratioQ,
  });
  assert.equal(porVela.fuente, 'pocas');
  assert.equal(porVela.velas, 1);
  assert.equal(porVela.nq, null);
  assert.equal(porVela.ratio, Math.round((nqEnCboe / 656.1) * 10000) / 10000);
  assert.notEqual(porVela.ratio, Math.round((NQ2 / 656.1) * 10000) / 10000);
  assert.match(porVela.aviso, /pocas velas alineadas \(1 de 3\)/);
  // Una vela de hace más de 20 min no se usa: se queda el ratio anterior.
  const vieja = resolverLado({
    nqVivo: NQ2, ahora: T2,
    yahooEtf: { precio: QQQ1, timeMs: T2 - 30 * 60 * 1000, barras: [{ timeMs: T2 - 30 * 60 * 1000, precio: QQQ1 }] },
    yahooNq: { barras: [{ timeMs: T2 - 30 * 60 * 1000, precio: NQ1 }] },
    cboeSpot: QQQ_ATRASADO, cboeTimeMs: T2 - 30 * 60 * 1000, ratioPrevio: ratioQ,
  });
  assert.equal(vieja.fuente, 'anterior');
  const nada = resolverLado({ nqVivo: NQ2, ahora: T2, cboeSpot: QQQ_ATRASADO, cboeTimeMs: T_CBOE, ratioPrevio: null });
  assert.equal(nada.ok, false);
  assert.equal(nada.fuente, 'ninguna');
  assert.match(textoRatio({ qqq: med, spy: { ok: true, fuente: 'vivo', nq: NQ2, nqMs: T2, etf: spyVivo2, etfMs: T2, ratio: ratioS } }), /ratio QQQ mediana 3 velas 2026-11-30T15:57:00\.000Z–2026-11-30T15:59:00\.000Z = 41\.0729/);
  assert.match(textoRatio({ qqq: med, spy: { ok: true, fuente: 'vivo', nq: NQ2, nqMs: T2, etf: spyVivo2, etfMs: T2, ratio: ratioS } }), /SPY 733\.82 @ 2026-11-30T16:00:00\.000Z = 36\.8370/);

  const pedidos = [];
  const baja = await bajarCotizacion(async (url) => {
    pedidos.push(url);
    if (String(url).includes('/SPY?')) return { ok: false, status: 500 };
    const esNq = String(url).includes('NQ%3DF');
    const precio = esNq ? NQ2 : qqqVivo2;
    return { ok: true, json: async () => ({ chart: { result: [{ meta: { regularMarketPrice: precio, regularMarketTime: T2 / 1000 }, timestamp: [T2 / 1000], indicators: { quote: [{ close: [precio] }] } }] } }) };
  });
  assert.equal(baja.qqq.precio, qqqVivo2);
  assert.equal(baja.nq.precio, NQ2);
  assert.equal(baja.spy, null);
  assert.equal(pedidos.length, 3);
  assert.ok(pedidos.some(u => u === URLS_COTIZ.NQ));

  // De punta a punta: el strike quieto no persigue al NQ. Si Yahoo cae, se queda el ratio y no se aplica el sesgo.
  const cadena = (spot, sym, call, put) => ({ data: {
    current_price: spot,
    last_trade_time: '2026-11-30T10:45:00',
    options: [
      { option: `${sym}261130C${String(call * 1000).padStart(8, '0')}`, gamma: 0.02, open_interest: 1000, iv: 0.2 },
      { option: `${sym}261130P${String(put * 1000).padStart(8, '0')}`, gamma: 0.02, open_interest: 1000, iv: 0.2 },
    ],
  } });
  const dirS = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-sync-'));
  let relojS = T1;
  let nqS = NQ1;
  let modo = 'vivo';
  const aplicadosS = [];
  const gs = crearGexWalls({
    dir: dirS,
    ahora: () => relojS,
    precioNq: async () => ({ ok: true, price: nqS, symbol: 'CME_MINI:NQ1!' }),
    cotizar: async () => {
      if (modo === 'cae') throw new Error('yahoo caído');
      if (modo === 'atrasado') {
        const viejo = relojS - 15 * 60 * 1000;
        return { nq: { barras: [] }, qqq: { precio: QQQ_ATRASADO, timeMs: viejo, barras: [] }, spy: { precio: SPY_ATRASADO, timeMs: viejo, barras: [] } };
      }
      const base = Math.floor(relojS / 60000) * 60000;
      const barrasNq = [];
      const barrasQ = [];
      const barrasP = [];
      for (let i = 1; i <= 8; i++) {
        const min = base - i * 60000;
        barrasNq.push({ timeMs: min, precio: NQ1 });
        barrasQ.push({ timeMs: min, precio: QQQ1 });
        barrasP.push({ timeMs: min, precio: SPY1 });
      }
      // El precio suelto va 90 s atrás (dentro de la ventana vieja de 2 min). La mediana no lo usa.
      return {
        nq: { barras: barrasNq },
        qqq: { precio: QQQ_ATRASADO, timeMs: relojS - 90 * 1000, barras: barrasQ },
        spy: { precio: SPY_ATRASADO, timeMs: relojS - 90 * 1000, barras: barrasP },
      };
    },
    bajar: async (sym) => ({
      json: sym === 'QQQ' ? cadena(modo === 'vivo' && relojS === T1 ? QQQ1 : QQQ_ATRASADO, 'QQQ', 660, 655) : cadena(modo === 'vivo' && relojS === T1 ? SPY1 : SPY_ATRASADO, 'SPY', 735, 730),
      bytes: 10, ms: 3,
    }),
    aplicar: async (v) => { aplicadosS.push(JSON.parse(JSON.stringify(v))); return { ok: true, cambio: true }; },
  });
  assert.equal((await gs.correr()).ok, true);
  assert.equal(aplicadosS[0].qqqCall, 660);
  assert.equal(aplicadosS[0].qqqPut, 655);
  assert.equal(aplicadosS[0].spyCall, 735);
  assert.equal(aplicadosS[0].spyPut, 730);
  assert.equal(aplicadosS[0].nqQqqCall, quieto660);
  assert.equal(aplicadosS[0].nqQqqPut, aNq(655, NQ1, QQQ1));
  assert.equal(aplicadosS[0].nqRatioQqq, ratioQ);
  assert.equal(aplicadosS[0].nqRatioSpy, ratioS);
  relojS = T2;
  nqS = NQ2;
  modo = 'salto';
  assert.equal((await gs.correr()).ok, true);
  assert.equal(aplicadosS[1].qqqCall, 660, 'la etiqueta del strike sigue');
  assert.equal(aplicadosS[1].spyPut, 730);
  assert.equal(aplicadosS[1].nqQqqCall, quieto660);
  assert.equal(aplicadosS[1].nqQqqPut, aplicadosS[0].nqQqqPut);
  assert.equal(aplicadosS[1].nqSpyCall, aplicadosS[0].nqSpyCall);
  assert.equal(aplicadosS[1].nqSpyPut, aplicadosS[0].nqSpyPut);
  assert.equal(aplicadosS[1].nqRatioQqq, ratioQ);
  assert.equal(aplicadosS[1].nqRatioSpy, ratioS);
  assert.notEqual(aplicadosS[1].nqQqqCall, falso660);
  const logS = fs.readFileSync(path.join(dirS, 'gex.log'), 'utf8');
  assert.match(logS, /ratio QQQ mediana 3 velas 2026-11-30T15:57:00\.000Z–2026-11-30T15:59:00\.000Z = 41\.0729/);
  assert.match(logS, /ratio SPY mediana 3 velas 2026-11-30T15:57:00\.000Z–2026-11-30T15:59:00\.000Z = 36\.8370/);
  assert.doesNotMatch(logS, /ratio QQQ vivo/);
  assert.doesNotMatch(logS, /41\.1806/);
  relojS = Date.parse('2026-11-30T16:30:00.000Z');
  nqS = 27132;
  modo = 'atrasado';
  assert.equal((await gs.correr()).ok, true);
  assert.equal(aplicadosS[2].nqQqqCall, quieto660);
  assert.equal(aplicadosS[2].nqQqqPut, aplicadosS[0].nqQqqPut);
  assert.equal(aplicadosS[2].nqSpyCall, aplicadosS[0].nqSpyCall);
  assert.equal(aplicadosS[2].nqRatioQqq, ratioQ);
  assert.match(fs.readFileSync(path.join(dirS, 'gex.log'), 'utf8'), /ratio QQQ anterior NQ — @ — QQQ — @ — = 41\.0729/);
  assert.match(fs.readFileSync(path.join(dirS, 'gex.log'), 'utf8'), /ratio SPY anterior/);

  const dirN = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-sync-nada-'));
  let aplicadosN = 0;
  const gn = crearGexWalls({
    dir: dirN,
    ahora: () => T2,
    precioNq: async () => ({ ok: true, price: NQ2 }),
    cotizar: async () => { throw new Error('yahoo caído'); },
    bajar: async (sym) => ({ json: cadena(sym === 'QQQ' ? QQQ_ATRASADO : SPY_ATRASADO, sym, sym === 'QQQ' ? 660 : 735, sym === 'QQQ' ? 655 : 730), bytes: 4, ms: 1 }),
    aplicar: async () => { aplicadosN++; return { ok: true }; },
  });
  const malS = await gn.correr();
  assert.match(malS.error, /sin cotización sincronizada/);
  assert.match(malS.error, /yahoo caído/);
  assert.equal(aplicadosN, 0);
  assert.equal(gn.estado().valores, null);
  assert.match(fs.readFileSync(path.join(dirN, 'gex.log'), 'utf8'), /no uso el spot atrasado de CBOE/);
  assert.doesNotMatch(fs.readFileSync(path.join(dirN, 'gex.log'), 'utf8'), /41\.1806/);
}

// ════════════════════════ Mismo strike, un solo precio de NQ (muestra, no TradingView) ════════════════════════
// Lo visto el 2026-11-30 22:43 ET: QQQ 657 como Call Wall en 27041.50 y como Top GEX en 27041.25.
// Estos números son de muestra. No se leyó el gráfico en vivo.
assert.equal(TICK_NQ, 0.25);
assert.equal(aTickNq(27041.5), 27041.5);
assert.equal(aTickNq(27041.25), 27041.25);
assert.equal(aNqRatio(657, 41.1587), 27041.25, 'el ratio redondeado del caso deja el strike nuevo un tick más abajo');
assert.equal(mismoNivel(657, 27041.5, 657, 27041.25), true, 'mismo strike aunque el NQ difiera');
assert.equal(mismoNivel(656, 27041.5, 657, 27041.25), true, 'a un tick también es la misma línea');
assert.equal(mismoNivel(657, 27041.5, 656, 27000), false);
assert.equal(mismoNivel(0, 0, 0, 0), false);
assert.equal(mismoNivel(657, 27041.5, 658, 27041.5 + 0.5), false, 'dos ticks ya no se juntan si el strike es otro');

const guardadoSplit = {
  qqqCall: 657, qqqPut: 640, qqqTop: 657,
  nqQqqCall: 27041.5, nqQqqPut: 26300, nqQqqTop: 27041.25,
  spyCall: 735, spyPut: 700, spyTop: 735,
  nqSpyCall: 26500.25, nqSpyPut: 25200, nqSpyTop: 26500,
};
const canonSplit = canonizarNiveles(guardadoSplit);
assert.equal(canonSplit.valores.nqQqqCall, 27041.5);
assert.equal(canonSplit.valores.nqQqqTop, 27041.5, 'el guardado partido se queda con el precio del Call Wall');
assert.equal(canonSplit.valores.nqQqqPut, 26300);
assert.equal(canonSplit.valores.nqSpyCall, 26500.25);
assert.equal(canonSplit.valores.nqSpyTop, 26500.25);
assert.equal(canonSplit.valores.nqSpyPut, 25200);
assert.match(textoUnido(canonSplit.unidos.find(u => u.etf === 'QQQ' && u.strike === 657)), /unidos por strike QQQ 657: call \+ top \(27041\.50 y 27041\.25 → 27041\.50\)/);
assert.match(textoUnido(canonSplit.unidos.find(u => u.etf === 'SPY' && u.strike === 735)), /unidos por strike SPY 735: call \+ top \(26500\.25 y 26500\.00 → 26500\.25\)/);

{
  const ladoAnt = { ok: true, fuente: 'anterior', ratio: 41.1587, nq: null, etf: null };
  const infNuevo = {};
  // El Top acaba de llegar al 657. Antes el Call ya estaba en 27041.50. La cuenta suelta del ratio daría 27041.25.
  const recien = aplicarLados(
    { call: 657, put: 640, top: 657, zeroGamma: 651.2, call2: null, put2: null, top2: null },
    { spot: 0 },
    ladoAnt, { ok: false },
    { qqqCall: 657, qqqPut: 640, qqqTop: 650, nqQqqCall: 27041.5, nqQqqPut: 26300, nqQqqTop: aNqRatio(650, 41.1587) },
    infNuevo,
  );
  assert.equal(recien.nqQqqCall, 27041.5);
  assert.equal(recien.nqQqqTop, 27041.5);
  assert.notEqual(recien.nqQqqTop, 27041.25);
  assert.equal(recien.nqQqqPut, 26300, 'un strike distinto no se mueve');
  assert.match(textoUnido(infNuevo.unidos.find(u => u.strike === 657)), /unidos por strike QQQ 657: call \+ top/);
  const infYa = {};
  const ya = aplicarLados(
    { call: 657, put: 640, top: 657, call2: 630, put2: null, top2: null },
    { call: 735, put: 700, top: 735 },
    ladoAnt, { ...ladoAnt, ratio: 36.05 },
    guardadoSplit,
    infYa,
  );
  assert.equal(ya.nqQqqCall, ya.nqQqqTop);
  assert.equal(ya.nqQqqCall, 27041.5);
  assert.equal(ya.nqSpyCall, ya.nqSpyTop);
  assert.equal(ya.nqSpyCall, 26500.25);
  assert.equal(ya.nqSpyPut, 25200);
  assert.match(textoUnido(infYa.unidos.find(u => u.etf === 'SPY')), /unidos por strike SPY 735: call \+ top/);
  const vivo657 = { ok: true, fuente: 'vivo', nq: 27020, etf: 656.04, ratio: Math.round((27020 / 656.04) * 10000) / 10000 };
  const infVivo = {};
  const vivoOut = aplicarLados(
    { call: 657, put: 640, top: 657, call2: 657, put2: null, top2: 640, zeroGamma: 650.12 },
    { call: 735, put: 735, top: 700, call2: null, put2: null, top2: null, zeroGamma: null },
    vivo657,
    { ...vivo657, etf: 730.2, ratio: Math.round((27020 / 730.2) * 10000) / 10000 },
    null,
    infVivo,
  );
  assert.equal(vivoOut.nqQqqCall, vivoOut.nqQqqTop);
  assert.equal(vivoOut.nqQqqCall, vivoOut.nqQqqCall2);
  assert.equal(vivoOut.nqQqqCall, aNq(657, 27020, 656.04));
  assert.equal(vivoOut.nqQqqPut, vivoOut.nqQqqTop2);
  assert.ok(Math.abs(vivoOut.nqQqqCall - vivoOut.nqQqqPut) >= 1);
  assert.equal(vivoOut.nqSpyCall, vivoOut.nqSpyPut);
  assert.notEqual(vivoOut.nqSpyCall, vivoOut.nqSpyTop);
  assert.equal(vivoOut.nqQqqZG, aNq(650.12, 27020, 656.04), 'Zero Gamma no se aplasta al strike');
  assert.match(textoUnido(infVivo.unidos.find(u => u.etf === 'QQQ' && u.strike === 657)), /call \+ top \+ call2/);
  assert.match(textoUnido(infVivo.unidos.find(u => u.etf === 'SPY' && u.strike === 735)), /call \+ put/);
}
{
  const f657 = preciosNqFijos(
    { spot: 656.04, call: 657, put: 640, top: 657, call2: 657, put2: 630, top2: 640, zeroGamma: 650.12 },
    { spot: 730.2, call: 735, put: 735, top: 735, call2: 720, put2: 735, top2: 700, zeroGamma: 728.4 },
    27020,
  );
  assert.equal(f657.nqQqqCall, f657.nqQqqTop);
  assert.equal(f657.nqQqqCall, f657.nqQqqCall2);
  assert.equal(f657.nqQqqCall, aNq(657, 27020, 656.04));
  assert.equal(f657.nqQqqPut, f657.nqQqqTop2);
  assert.notEqual(f657.nqQqqCall, f657.nqQqqPut);
  assert.equal(f657.nqSpyCall, f657.nqSpyPut);
  assert.equal(f657.nqSpyCall, f657.nqSpyTop);
  assert.equal(f657.nqSpyPut2, f657.nqSpyCall);
  assert.equal(f657.nqQqqZG, aNq(650.12, 27020, 656.04));
}

// La etiqueta replica las reglas del Pine con estos números. No se dibujó en TradingView.
function signoTxtMuro(s) { return s > 0 ? ' (+)' : s < 0 ? ' (\u2212)' : ''; }
function etiquetasMuro(p) {
  const pref = p.prefijo === 'SPY' ? 'SPY' : 'NQ';
  const m = (a, ya, b, yb) => mismoNivel(a, ya, b, yb);
  const call = p.call || 0, put = p.put || 0, top = p.top || 0;
  const c2 = p.call2 || 0, p2 = p.put2 || 0, t2 = p.top2 || 0;
  const yC = p.yCall || 0, yP = p.yPut || 0, yT = p.yTop || 0;
  const yC2 = p.yCall2 || 0, yP2 = p.yPut2 || 0, yT2 = p.yTop2 || 0;
  const CW_PW = m(call, yC, put, yP), CW_Top = m(call, yC, top, yT), PW_Top = m(put, yP, top, yT);
  const C2_CW = m(c2, yC2, call, yC), C2_PW = m(c2, yC2, put, yP), C2_Top = m(c2, yC2, top, yT);
  const P2_CW = m(p2, yP2, call, yC), P2_PW = m(p2, yP2, put, yP), P2_Top = m(p2, yP2, top, yT);
  const W2same = m(c2, yC2, p2, yP2);
  const showFire = p.showFire !== false, showBolt = p.showBolt !== false, showW2 = p.showW2 !== false;
  const flags = Number(p.flags) || 0;
  const has = (b) => Math.floor(flags / b) % 2 === 1;
  const W2put = W2same && has(16) && !has(8);
  const clashCW2 = (!(c2 > 0) && !(yC2 > 0)) || C2_CW || C2_PW || C2_Top;
  const clashPW2 = (!(p2 > 0) && !(yP2 > 0)) || P2_CW || P2_PW || P2_Top;
  const showCW2 = showW2 && !clashCW2 && !W2put;
  const showPW2 = showW2 && !clashPW2 && (W2put || !W2same);
  const showPW = !CW_PW, showTop = !(CW_Top || PW_Top);
  const fireCW = showFire && (1 + (CW_PW ? 1 : 0) + (CW_Top ? 1 : 0)) >= 2;
  const firePW = showFire && PW_Top;
  const top2Need = Math.round((p.top2Min == null ? 0.8 : p.top2Min) * 100);
  const t2ok = t2 > 0 && yT2 > 0 && Number(p.top2Pct) >= top2Need;
  const T2_CW = t2ok && m(t2, yT2, call, yC);
  const T2_PW = t2ok && m(t2, yT2, put, yP);
  const T2_C2 = t2ok && m(t2, yT2, c2, yC2);
  const T2_P2 = t2ok && m(t2, yT2, p2, yP2);
  const t2onCW = T2_CW, t2onPW = T2_PW && !T2_CW;
  const t2onC2 = T2_C2 && !T2_CW && !T2_PW && showCW2;
  const t2onP2 = T2_P2 && !T2_CW && !T2_PW && showPW2 && !t2onC2;
  const showTop2 = t2ok && !T2_CW && !T2_PW && !T2_C2 && !T2_P2;
  const w2 = (onC, onP) => (onC && onP ? ' + Call + Put Wall 2' : onC ? ' + Call Wall 2' : onP ? ' + Put Wall 2' : '');
  const t2txt = (on) => (on ? ` + Top GEX 2${signoTxtMuro(p.top2Sign)}` : '');
  const fuego = (on) => (on ? ' \u{1F525}' : '');
  const nCW = `${CW_PW ? `${pref} Call + Put Wall` : `${pref} Call Wall`}${CW_Top ? ` + Top GEX${signoTxtMuro(p.topSign)}` : ''}${w2(C2_CW, P2_CW)}${t2txt(t2onCW)}${fuego(fireCW)}`;
  const nPW = `${PW_Top ? `${pref} Put Wall + Top GEX${signoTxtMuro(p.topSign)}` : `${pref} Put Wall`}${w2(C2_PW, P2_PW)}${t2txt(t2onPW)}${fuego(firePW)}`;
  const nTop = `${pref} Top GEX${signoTxtMuro(p.topSign)}${w2(C2_Top, P2_Top)}`;
  const nCW2 = `${W2same ? `${pref} Call + Put Wall 2` : `${pref} Call Wall 2`}${t2txt(t2onC2)}`;
  const nPW2 = `${W2same ? `${pref} Call + Put Wall 2` : `${pref} Put Wall 2`}${t2txt(t2onP2)}`;
  const nTop2 = `${pref} Top GEX 2${signoTxtMuro(p.top2Sign)} · ${p.top2Pct || 0} %`;
  const boltCW = showBolt && (C2_CW || P2_CW || has(1) || (CW_PW && has(2)) || (CW_Top && has(4)) || t2onCW || (has(32) && T2_CW));
  const boltPW = showBolt && showPW && (C2_PW || P2_PW || has(2) || (PW_Top && has(4)) || t2onPW || (has(32) && T2_PW && !T2_CW));
  const boltTop = showBolt && showTop && (C2_Top || P2_Top || has(4));
  const boltCW2 = showBolt && (has(8) || (W2same && !W2put && !clashCW2) || t2onC2 || (has(32) && T2_C2 && !T2_CW && !T2_PW));
  const boltPW2 = showBolt && ((W2put && !clashPW2) || (has(16) && !W2same) || t2onP2 || (has(32) && T2_P2 && !T2_CW && !T2_PW && !t2onC2));
  const linea = (show, y, name, strike, bolt) => {
    if (!show || !(y > 0)) return null;
    const nm = bolt ? `${name} \u26A1` : name;
    return `${nm} (${Number.isInteger(Number(strike)) ? String(strike) : String(strike)})`;
  };
  return {
    call: linea(yC > 0, yC, nCW, call, boltCW),
    put: linea(showPW, yP, nPW, put, boltPW),
    top: linea(showTop, yT, nTop, top, boltTop),
    call2: linea(showCW2, yC2, nCW2, c2, boltCW2),
    put2: linea(showPW2, yP2, nPW2, p2, boltPW2),
    top2: linea(showTop2, yT2, nTop2, t2, false),
  };
}
{
  const et = etiquetasMuro({ prefijo: 'NQ', call: 657, put: 640, top: 657, yCall: 27041.5, yPut: 26300, yTop: 27041.25, topSign: 1 });
  assert.equal(et.call, 'NQ Call Wall + Top GEX (+) \u{1F525} (657)');
  assert.equal(et.call.includes('27,041'), false);
  assert.equal(et.top, null, 'el Top no dibuja otra etiqueta');
  assert.equal(et.call.includes('\u26A1'), false, 'Call + Top no lleva rayo');
  assert.equal(et.put.includes('\u{1F525}'), false);
  const es = etiquetasMuro({ prefijo: 'SPY', call: 735, put: 700, top: 735, yCall: 26500.25, yPut: 25200, yTop: 26500, topSign: -1 });
  assert.equal(es.call, 'SPY Call Wall + Top GEX (\u2212) \u{1F525} (735)');
  assert.equal(es.top, null);
  const ambos = etiquetasMuro({
    prefijo: 'NQ', call: 657, put: 640, top: 657, call2: 657,
    yCall: 27041.5, yPut: 26300, yTop: 27041.25, yCall2: 27041.5, topSign: 1, flags: 1,
  });
  assert.equal(ambos.call, 'NQ Call Wall + Top GEX (+) + Call Wall 2 \u{1F525} \u26A1 (657)');
  assert.equal(ambos.call2, null);
  const sobre = etiquetasMuro({
    prefijo: 'NQ', call: 657, put: 640, top: 650, top2: 657,
    yCall: 27041.5, yPut: 26300, yTop: 26700, yTop2: 27041.25,
    topSign: 1, top2Sign: -1, top2Pct: 85, flags: 32,
  });
  assert.equal(sobre.call, 'NQ Call Wall + Top GEX 2 (\u2212) \u26A1 (657)');
  assert.equal(sobre.top2, null);
  assert.equal(sobre.call.includes('\u{1F525}'), false, 'un solo nivel principal no enciende el fuego');
  const solo2 = etiquetasMuro({
    prefijo: 'NQ', call: 657, put: 640, top: 650, top2: 630,
    yCall: 27041.5, yPut: 26300, yTop: 26700, yTop2: 25800, topSign: 1, top2Sign: 1, top2Pct: 83,
  });
  assert.match(solo2.top2, /^NQ Top GEX 2 \(\+\) · 83 % /);
  assert.equal(solo2.top2.includes('\u{1F525}'), false);
  assert.equal(solo2.top2.includes('\u26A1'), false);
  const tres = etiquetasMuro({
    prefijo: 'SPY', call: 735, put: 735, top: 735, yCall: 26500.25, yPut: 26500, yTop: 26500.25, topSign: 1,
  });
  assert.equal(tres.call, 'SPY Call + Put Wall + Top GEX (+) \u{1F525} (735)');
  assert.equal(tres.put, null);
  assert.equal(tres.top, null);
  const noConTop1 = etiquetasMuro({
    prefijo: 'NQ', call: 640, put: 630, top: 657, top2: 658,
    yCall: 26000, yPut: 25500, yTop: 27041.5, yTop2: 27041.25,
    topSign: 1, top2Sign: -1, top2Pct: 85,
  });
  assert.ok(noConTop1.top && noConTop1.top2, 'Top GEX 2 no se junta con Top GEX 1');
  assert.equal(noConTop1.top.includes('Top GEX 2'), false);
  assert.equal(noConTop1.top, 'NQ Top GEX (+) (657)');
  const putSolo = etiquetasMuro({
    prefijo: 'SPY', call: 740, put: 735, top: 730, yCall: 27200, yPut: 26800, yTop: 26400, topSign: -1,
  });
  assert.equal(putSolo.put, 'SPY Put Wall (735)');
  assert.equal(putSolo.put.includes('26,800'), false);
}

{
  const dirU = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-unidos-'));
  fs.writeFileSync(path.join(dirU, 'gex-niveles.json'), JSON.stringify({
    turno: '2026-11-30 14:30', at: '2026-11-30T19:30:00.000Z', nq: 27000,
    valores: {
      ...guardadoSplit,
      qqqZG: 650, spyZG: 720,
      nqRatioQqq: 41.1587, nqRatioSpy: 36.05,
      qqqTopSign: 1, qqqTop2Sign: 0, spyTopSign: -1, spyTop2Sign: 0,
    },
  }));
  const T15 = Date.parse('2026-11-30T20:00:00.000Z');
  const cadenaU = (sym, spot, filas) => ({ data: {
    current_price: spot, last_trade_time: '2026-11-30T14:45:00',
    options: filas.flatMap(([k, c, p]) => {
      const id = String(k * 1000).padStart(8, '0');
      const o = [];
      if (c) o.push({ option: `${sym}261130C${id}`, gamma: 0.02, open_interest: c, iv: 0.2 });
      if (p) o.push({ option: `${sym}261130P${id}`, gamma: 0.02, open_interest: p, iv: 0.2 });
      return o;
    }),
  } });
  const aplicadosU = [];
  const gu = crearGexWalls({
    dir: dirU, ahora: () => T15,
    precioNq: async () => ({ ok: true, price: 27040, symbol: 'CME_MINI:NQ1!' }),
    cotizar: async () => { throw new Error('yahoo caído'); },
    bajar: async (sym) => ({
      json: sym === 'QQQ' ? cadenaU('QQQ', 656, [[657, 5000, 100], [640, 100, 3000]]) : cadenaU('SPY', 730, [[735, 5000, 100], [700, 100, 3000]]),
      bytes: 20, ms: 2,
    }),
    aplicar: async (v) => { aplicadosU.push(JSON.parse(JSON.stringify(v))); return { ok: true, cambio: true }; },
  });
  const enDisco = JSON.parse(fs.readFileSync(path.join(dirU, 'gex-niveles.json'), 'utf8'));
  assert.equal(enDisco.valores.nqQqqCall, enDisco.valores.nqQqqTop);
  assert.equal(enDisco.valores.nqQqqCall, 27041.5);
  assert.equal(enDisco.valores.nqSpyCall, enDisco.valores.nqSpyTop);
  const rU = await gu.correr();
  assert.equal(rU.ok, true, JSON.stringify(rU));
  const ultU = aplicadosU.at(-1);
  assert.equal(ultU.qqqCall, 657);
  assert.equal(ultU.qqqTop, 657);
  assert.equal(ultU.qqqPut, 640);
  assert.equal(ultU.nqQqqCall, ultU.nqQqqTop);
  assert.equal(ultU.nqQqqCall, 27041.5);
  assert.equal(ultU.nqQqqPut, 26300);
  assert.equal(ultU.spyCall, 735);
  assert.equal(ultU.spyTop, 735);
  assert.equal(ultU.spyPut, 700);
  assert.equal(ultU.nqSpyCall, ultU.nqSpyTop);
  assert.equal(ultU.nqSpyCall, 26500.25);
  assert.equal(ultU.nqSpyPut, 25200);
  assert.equal(ultU.unidos, undefined, 'la unión no se escribe como input');
  const logU = fs.readFileSync(path.join(dirU, 'gex.log'), 'utf8');
  assert.match(logU, /unidos por strike QQQ 657: call \+ top/);
  assert.match(logU, /27041\.50 y 27041\.25 → 27041\.50/);
  assert.match(logU, /unidos por strike SPY 735: call \+ top/);
  assert.match(logU, /26500\.25 y 26500\.00 → 26500\.25/);
}

// ════════════════════════ Mediana del ratio y el corte del 2 dic 2026 ════════════════════════
// Los +34 / +23 / −11 puntos son el hueco que dejó el precio vivo (hasta 2 min atrás) entre PCs.
// Estos precios arman ese hueco. No están copiados de un log: el log no está en el repositorio.
{
  assert.equal(VELAS_RATIO_MIN, 3);
  assert.equal(VELAS_RATIO_MAX, 3);
  assert.equal(mediana([42, 80, 42, 42, 42]), 42);
  assert.equal(mediana([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 5.5);
  const apertura = Date.parse('2026-12-02T14:30:05.000Z'); // 09:30:05 ET
  const base = Math.floor(apertura / 60000) * 60000;
  const barrasNq = [];
  const barrasQ = [];
  for (let i = 1; i <= 8; i++) {
    const min = base - i * 60000;
    barrasNq.push({ timeMs: min + 5000, precio: 26040 });
    barrasQ.push({ timeMs: min + 20000, precio: 620 });
  }
  // Minutos que no coinciden: no entran en la mediana.
  barrasNq.push({ timeMs: base - 15 * 60000, precio: 10000 });
  barrasQ.push({ timeMs: base - 14 * 60000, precio: 100 });
  // Vela que todavía no cierra, con un ratio que movería el muro si se colara.
  barrasNq.push({ timeMs: base + 1000, precio: 30000 });
  barrasQ.push({ timeMs: base + 1000, precio: 500 });
  // Más vieja que los 20 min.
  barrasNq.push({ timeMs: base - 25 * 60000, precio: 10000 });
  barrasQ.push({ timeMs: base - 25 * 60000, precio: 100 });
  const pares = velasAlineadas(barrasNq, barrasQ, apertura);
  assert.equal(pares.length, 3);
  assert.ok(pares.every(p => p.ratio === 42));
  assert.equal(mediana(pares.map(p => p.ratio)), 42);
  const strike = 650;
  const nqVivo = 26120;
  const nivel = aNqRatio(strike, 42);
  assert.equal(nivel, 27300);
  const pcs = [
    { nombre: 'A', objetivo: 27334, delta: 34 },
    { nombre: 'B', objetivo: 27323, delta: 23 },
    { nombre: 'C', objetivo: 27289, delta: -11 },
  ];
  const niveles = [];
  for (const pc of pcs) {
    const qqq = strike * nqVivo / pc.objetivo;
    assert.equal(aNq(strike, nqVivo, qqq) - nivel, pc.delta, pc.nombre);
    const lado = resolverLado({
      nqVivo, ahora: apertura,
      yahooNq: { barras: barrasNq },
      yahooEtf: { precio: qqq, timeMs: apertura - 90 * 1000, barras: barrasQ },
      ratioPrevio: 99,
    });
    assert.equal(lado.fuente, 'mediana', pc.nombre);
    assert.equal(lado.ratio, 42, pc.nombre);
    assert.equal(aNqRatio(strike, lado.ratio), nivel, pc.nombre);
    niveles.push(aNqRatio(strike, lado.ratio));
  }
  assert.equal(new Set(niveles).size, 1, 'las tres PCs quedan en el mismo nivel');

  // Una vela desfasada 60 s no se alinea. Quince segundos, sí.
  const min = base - 60000;
  assert.equal(velasAlineadas(
    [{ timeMs: min, precio: 26040 }],
    [{ timeMs: min + 60000, precio: 620 }],
    apertura,
  ).length, 0);
  assert.equal(velasAlineadas(
    [{ timeMs: min, precio: 26040 }],
    [{ timeMs: min + 15000, precio: 620 }],
    apertura,
  ).length, 1);

  // De 12 velas solo entran las 3 más nuevas (ratios 1, 2 y 3). La mediana es 2, no el promedio de las doce.
  const muchasNq = [];
  const muchasQ = [];
  for (let i = 1; i <= 12; i++) {
    const m = base - i * 60000;
    const ratio = i <= 10 ? i : 1000;
    muchasNq.push({ timeMs: m, precio: ratio * 100 });
    muchasQ.push({ timeMs: m, precio: 100 });
  }
  const tres = velasAlineadas(muchasNq, muchasQ, apertura);
  assert.equal(tres.length, 3);
  assert.deepEqual(tres.map(p => p.ratio), [1, 2, 3]);
  assert.equal(mediana(tres.map(p => p.ratio)), 2);
  const ladoTres = resolverLado({ ahora: apertura, yahooNq: { barras: muchasNq }, yahooEtf: { barras: muchasQ } });
  assert.equal(ladoTres.fuente, 'mediana');
  assert.equal(ladoTres.velas, 3);
  assert.equal(ladoTres.ratio, 2);
  // La más nueva está en 80 y las otras dos en 42: la mediana se queda en 42. El promedio de las tres sería ~54.7.
  const picoNq = [];
  const picoQ = [];
  for (let i = 1; i <= 10; i++) {
    const m = base - i * 60000;
    picoNq.push({ timeMs: m, precio: (i === 1 ? 80 : 42) * 100 });
    picoQ.push({ timeMs: m, precio: 100 });
  }
  const pico = velasAlineadas(picoNq, picoQ, apertura);
  assert.deepEqual(pico.map(p => p.ratio), [80, 42, 42]);
  assert.equal(mediana(pico.map(p => p.ratio)), 42);

  // Menos de 3: se usa la mediana de las que hay y se anota. El precio vivo no entra.
  const pocasNq = barrasNq.slice(0, 2);
  const pocasQ = barrasQ.slice(0, 2);
  const qqqVivo = strike * nqVivo / 27334;
  const pocas = resolverLado({
    nqVivo, ahora: apertura,
    yahooNq: { barras: pocasNq },
    yahooEtf: { precio: qqqVivo, timeMs: apertura - 60 * 1000, barras: pocasQ },
    ratioPrevio: 99,
  });
  assert.equal(pocas.fuente, 'pocas');
  assert.equal(pocas.velas, 2);
  assert.equal(pocas.ratio, 42);
  assert.match(pocas.aviso, /pocas velas alineadas \(2 de 3\); no uso el precio vivo/);
  assert.equal(aNqRatio(strike, pocas.ratio), nivel);
  assert.equal(aNq(strike, nqVivo, qqqVivo) - nivel, 34);
  const pocasSinVivo = resolverLado({
    ahora: apertura,
    yahooNq: { barras: pocasNq },
    yahooEtf: { barras: pocasQ },
    ratioPrevio: 99,
  });
  assert.equal(pocasSinVivo.fuente, 'pocas');
  assert.equal(pocasSinVivo.velas, 2);
  assert.match(pocasSinVivo.aviso, /pocas velas alineadas \(2 de 3\)/);
  const ninguna = resolverLado({ ahora: apertura, yahooNq: { barras: [] }, yahooEtf: { barras: [] }, ratioPrevio: 99 });
  assert.equal(ninguna.fuente, 'anterior');
  assert.match(ninguna.aviso, /pocas velas alineadas \(0 de 3\)/);
}

function cadenaDia(sym, yymmdd, spot, call, put, marca) {
  return {
    timestamp: marca.publicado,
    data: {
      current_price: spot,
      last_trade_time: marca.precio,
      options: [
        { option: `${sym}${yymmdd}C${String(call * 1000).padStart(8, '0')}`, gamma: 0.02, open_interest: 1000, iv: 0.2 },
        { option: `${sym}${yymmdd}P${String(put * 1000).padStart(8, '0')}`, gamma: 0.02, open_interest: 1000, iv: 0.2 },
      ],
    },
  };
}
function velasFijas(ahora, n, nq, etf) {
  const base = Math.floor(ahora / 60000) * 60000;
  const barrasNq = [];
  const barrasEtf = [];
  for (let i = 1; i <= n; i++) {
    const min = base - i * 60000;
    barrasNq.push({ timeMs: min, precio: nq });
    barrasEtf.push({ timeMs: min, precio: etf });
  }
  return { barrasNq, barrasEtf };
}

// El ojo a las 09:35 también usa la mediana, no el precio vivo de la apertura.
{
  const reloj = Date.parse('2026-12-02T14:35:00.000Z');
  const marca = { precio: '2026-12-02T09:34:00', publicado: '2026-12-02 14:34:40' };
  const qqqVivo = 650 * 26120 / 27334;
  const velas = velasFijas(reloj, 8, 26040, 620);
  const spyV = velasFijas(reloj, 8, 26040, 500);
  const dirOjo = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ojo-mediana-'));
  const aplicados = [];
  const g = crearGexWalls({
    dir: dirOjo,
    ahora: () => reloj,
    precioNq: async () => ({ ok: true, price: 26120, symbol: 'CME_MINI:NQ1!' }),
    cotizar: async () => ({
      nq: { barras: velas.barrasNq },
      qqq: { precio: qqqVivo, timeMs: reloj - 90 * 1000, barras: velas.barrasEtf },
      spy: { precio: 490, timeMs: reloj - 90 * 1000, barras: spyV.barrasEtf },
    }),
    bajar: async (sym) => ({
      json: sym === 'QQQ' ? cadenaDia('QQQ', '261202', 620, 650, 640, marca) : cadenaDia('SPY', '261202', 500, 505, 490, marca),
      bytes: 20, ms: 4,
    }),
    aplicar: async (v) => { aplicados.push(JSON.parse(JSON.stringify(v))); return { ok: true, cambio: true }; },
  });
  const pr = await g.prender();
  assert.equal(pr.ok, true, JSON.stringify(pr));
  assert.equal(aplicados.at(-1).nqQqqCall, 27300);
  assert.notEqual(aplicados.at(-1).nqQqqCall, 27334);
  assert.equal(g.estado().turno, '2026-12-02 09:25');
  const logOjo = fs.readFileSync(path.join(dirOjo, 'gex.log'), 'utf8');
  assert.match(logOjo, /ratio QQQ mediana 3 velas/);
  assert.match(logOjo, /corte 09:25 corrido 09:35:00 retraso 600 s/);
  assert.match(logOjo, /CBOE QQQ precio 2026-12-02T09:34:00 publicado 2026-12-02 14:34:40/);
  assert.doesNotMatch(logOjo, /ratio QQQ vivo/);
}

// Panel, CBOE, ojo y ocupado: una línea por causa y por corte. El corte tarde anota el retraso y la hora de CBOE.
{
  const dirL = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-log-causa-'));
  let reloj = Date.parse('2026-12-02T15:00:05.000Z');
  let panel = true;
  let bajos = 0;
  const marca = { precio: '2026-12-02T10:03:00', publicado: '2026-12-02 15:03:50' };
  const g = crearGexWalls({
    dir: dirL,
    ahora: () => reloj,
    bloqueado: () => panel,
    precioNq: async () => ({ ok: true, price: 26040 }),
    cotizar: async () => {
      const v = velasFijas(reloj, 8, 26040, 620);
      const s = velasFijas(reloj, 8, 26040, 500);
      return { nq: { barras: v.barrasNq }, qqq: { precio: 620, timeMs: reloj, barras: v.barrasEtf }, spy: { precio: 500, timeMs: reloj, barras: s.barrasEtf } };
    },
    bajar: async (sym) => {
      bajos++;
      return {
        json: sym === 'QQQ' ? cadenaDia('QQQ', '261202', 620, 650, 640, marca) : cadenaDia('SPY', '261202', 500, 505, 490, marca),
        bytes: 10, ms: 2,
      };
    },
    aplicar: async () => ({ ok: true, cambio: true }),
  });
  for (let i = 0; i < 4; i++) assert.equal((await g.correr()).saltado, 'panel');
  assert.equal(bajos, 2, 'la primera vuelta descarga; las siguientes no repiten');
  const lee = () => fs.readFileSync(path.join(dirL, 'gex.log'), 'utf8');
  const pendientes = () => lee().trim().split('\n').filter(l => l.includes('aplicación pendiente: panel o trade abierto'));
  assert.equal(pendientes().length, 1);
  assert.match(pendientes()[0], /walls 2026-12-02 10:00/);
  assert.match(pendientes()[0], /corte 10:00 corrido 10:00:05 retraso 5 s/);
  assert.match(pendientes()[0], /aplicar —/);
  panel = false;
  reloj = Date.parse('2026-12-02T15:03:58.000Z');
  const bajosAlAplicar = bajos;
  const hecho = await g.correr();
  assert.equal(hecho.ok, true, JSON.stringify(hecho));
  assert.equal(bajos, bajosAlAplicar, 'aplicar no vuelve a descargar');
  assert.match(lee(), /corte 10:00 corrido 10:00:05 retraso 5 s/);
  assert.match(lee(), /aplicado 10:03:58 retraso 238 s · panel o trade abierto/);
  assert.match(lee(), /CBOE QQQ precio 2026-12-02T10:03:00 publicado 2026-12-02 15:03:50/);
  assert.match(lee(), /CBOE SPY precio 2026-12-02T10:03:00 publicado 2026-12-02 15:03:50/);
  assert.equal(pendientes().length, 1, 'la aplicación no repite la línea de la descarga');
  assert.equal(lee().trim().split('\n').filter(l => l.includes('aplicado 10:03:58')).length, 1);
  panel = true;
  reloj = Date.parse('2026-12-02T15:30:10.000Z');
  assert.equal((await g.correr()).saltado, 'panel');
  assert.equal((await g.correr()).saltado, 'panel');
  assert.equal(bajos, bajosAlAplicar + 2);
  const paneles = pendientes();
  assert.equal(paneles.length, 2);
  assert.match(paneles[1], /walls 2026-12-02 10:30/);
  assert.match(paneles[1], /corte 10:30 corrido 10:30:10 retraso 10 s/);

  const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-log-cboe-'));
  let relojC = Date.parse('2026-12-02T14:50:00.000Z');
  let fallos = 0;
  const gc = crearGexWalls({
    dir: dirC,
    ahora: () => relojC,
    reintentoMs: 2 * 60 * 1000,
    bajar: async () => { fallos++; throw new Error('QQQ HTTP 403'); },
  });
  assert.match((await gc.correr()).linea, /error: QQQ HTTP 403/);
  for (let i = 0; i < 5; i++) {
    relojC += 15000;
    assert.equal((await gc.correr()).espera, true);
  }
  relojC = Date.parse('2026-12-02T14:52:30.000Z');
  assert.match((await gc.correr()).linea, /QQQ HTTP 403/);
  const logC = () => fs.readFileSync(path.join(dirC, 'gex.log'), 'utf8');
  assert.equal(logC().trim().split('\n').filter(l => l.includes('QQQ HTTP 403')).length, 1, 'mismo corte: un solo aviso del fallo');
  assert.match(logC(), /espera 120 s/);
  relojC = Date.parse('2026-12-02T14:59:00.000Z');
  assert.match((await gc.correr()).linea, /QQQ HTTP 403/);
  assert.equal(logC().trim().split('\n').filter(l => l.includes('QQQ HTTP 403')).length, 1, 'el reintento del mismo corte no repite');
  relojC = Date.parse('2026-12-02T15:00:20.000Z');
  assert.equal((await gc.correr()).espera, true);
  assert.equal((await gc.correr()).espera, true);
  const esperas = logC().trim().split('\n').filter(l => l.includes('espera: fallo de CBOE'));
  assert.equal(esperas.length, 1);
  assert.match(esperas[0], /walls 2026-12-02 10:00 espera: fallo de CBOE \(QQQ HTTP 403\)/);
  assert.equal(fallos, 6, 'tres intentos, QQQ y SPY en cada uno');

  const dirJ = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-log-ojo-'));
  let relojJ = Date.parse('2026-12-02T15:00:00.000Z');
  const gj = crearGexWalls({
    dir: dirJ,
    ahora: () => relojJ,
    visible: () => false,
    bajar: async () => { throw new Error('no'); },
  });
  assert.equal((await gj.correr()).saltado, 'ojo');
  assert.equal((await gj.correr()).saltado, 'ojo');
  relojJ = Date.parse('2026-12-02T15:30:00.000Z');
  assert.equal((await gj.correr()).saltado, 'ojo');
  const ojos = fs.readFileSync(path.join(dirJ, 'gex.log'), 'utf8').trim().split('\n');
  assert.equal(ojos.length, 2);
  assert.match(ojos[0], /walls 2026-12-02 10:00 ojo apagado: no calcula/);
  assert.match(ojos[1], /walls 2026-12-02 10:30 ojo apagado: no calcula/);

  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-log-ocupado-'));
  let avise;
  const puerta = new Promise(r => { avise = r; });
  let sigue;
  const seguir = new Promise(r => { sigue = r; });
  const gb = crearGexWalls({
    dir: dirB,
    ahora: () => Date.parse('2026-11-27T15:00:00.000Z'),
    bajar: async (sym) => {
      avise();
      await seguir;
      return { json: sym === 'QQQ' ? json : zgJson, bytes: 1, ms: 1 };
    },
    aplicar: async () => ({ ok: true, cambio: true }),
  });
  const primero = gb.correr();
  await puerta;
  assert.equal((await gb.correr()).saltado, 'ocupado');
  assert.equal((await gb.correr()).saltado, 'ocupado');
  sigue();
  assert.equal((await primero).ok, true);
  assert.equal(fs.readFileSync(path.join(dirB, 'gex.log'), 'utf8').trim().split('\n').filter(l => l.includes('saltado: ocupado')).length, 1);

  const dirR = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-log-reaplica-'));
  let relojR = Date.parse('2026-11-27T15:00:00.000Z');
  let cambios = 0;
  const gr = crearGexWalls({
    dir: dirR,
    ahora: () => relojR,
    bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 1, ms: 1 }),
    aplicar: async () => { cambios++; return { ok: true, cambio: cambios === 1 }; },
  });
  assert.equal((await gr.correr()).ok, true);
  const antes = fs.readFileSync(path.join(dirR, 'gex.log'), 'utf8').trim().split('\n').length;
  relojR += 2 * 60 * 1000;
  const otra = await gr.correr();
  assert.equal(otra.ok, true);
  assert.equal(otra.cambio, false);
  assert.equal(cambios, 2);
  assert.equal(fs.readFileSync(path.join(dirR, 'gex.log'), 'utf8').trim().split('\n').length, antes, 'reaplicar sin cambio no repite la línea');
}

// Panel abierto: la descarga del corte es en su minuto. La aplicación espera y, al cerrarse, no vuelve a bajar.
// Si llega otro corte mientras tanto, se descarga ese y se aplica el más reciente.
{
  const dirP = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-panel-descarga-'));
  let reloj = Date.parse('2026-12-02T15:00:00.000Z'); // 10:00:00 ET
  let panel = true;
  let bajos = 0;
  const aplicados = [];
  const marca = { precio: '2026-12-02T10:00:00', publicado: '2026-12-02 15:00:02' };
  const g = crearGexWalls({
    dir: dirP,
    ahora: () => reloj,
    bloqueado: () => panel,
    bajar: async (sym) => {
      bajos++;
      const call = reloj >= Date.parse('2026-12-02T15:30:00.000Z') ? 660 : 650;
      const json = sym === 'QQQ'
        ? cadenaDia('QQQ', '261202', 620, call, call - 10, marca)
        : cadenaDia('SPY', '261202', 500, 505, 490, marca);
      return { json, bytes: 20, ms: 3 };
    },
    aplicar: async (v) => { aplicados.push(v.qqqCall); return { ok: true, cambio: true }; },
  });
  const primero = await g.correr();
  assert.equal(primero.saltado, 'panel');
  assert.equal(primero.descargado, true);
  assert.equal(bajos, 2, 'descarga QQQ y SPY en el minuto exacto del corte');
  assert.equal(aplicados.length, 0, 'con el panel abierto no escribe en el gráfico');
  assert.equal(g.estado().turno, '2026-12-02 10:00');
  assert.equal(g.estado().aplicado, false);
  const lee = () => fs.readFileSync(path.join(dirP, 'gex.log'), 'utf8');
  const lineas = () => lee().trim().split('\n');
  const nDescarga = lineas().length;
  for (let i = 0; i < 3; i++) {
    reloj += 15000;
    assert.equal((await g.correr()).saltado, 'panel');
  }
  assert.equal(bajos, 2, 'las vueltas de 15 s no vuelven a descargar el mismo corte');
  assert.equal(aplicados.length, 0);
  assert.equal(lineas().length, nDescarga, 'el aviso del panel no se repite');
  assert.equal(lineas().filter(l => l.includes('aplicación pendiente: panel o trade abierto')).length, 1);
  assert.match(lee(), /corte 10:00 corrido 10:00:00 retraso 0 s/);

  panel = false;
  reloj = Date.parse('2026-12-02T15:04:10.000Z'); // 10:04:10 ET
  const rAplica = await g.correr();
  assert.equal(rAplica.ok, true, JSON.stringify(rAplica));
  assert.equal(bajos, 2, 'al cerrar el panel aplica sin descargar otra vez');
  assert.deepEqual(aplicados, [650]);
  assert.equal(g.estado().aplicado, true);
  assert.match(lee(), /aplicado 10:04:10 retraso 250 s · panel o trade abierto/);
  assert.equal(lineas().filter(l => l.includes('aplicado 10:04:10')).length, 1);
  assert.equal(lineas().filter(l => l.includes('aplicación pendiente')).length, 1);
  const nAplicado = lineas().length;
  assert.equal((await g.correr()).nada, true);
  assert.equal(lineas().length, nAplicado, 'ya aplicado: no duplica la línea');

  panel = true;
  reloj = Date.parse('2026-12-02T15:30:00.000Z'); // 10:30:00 ET, otro corte con el panel abierto
  assert.equal((await g.correr()).descargado, true);
  assert.equal(bajos, 4);
  assert.deepEqual(aplicados, [650], 'el corte de las 10:30 todavía no se escribe');
  reloj = Date.parse('2026-12-02T15:45:00.000Z'); // 10:45 ET, el panel sigue abierto: no es un corte nuevo
  assert.equal((await g.correr()).saltado, 'panel');
  assert.equal(bajos, 4);
  panel = false;
  reloj = Date.parse('2026-12-02T15:46:20.000Z'); // 10:46:20 ET
  assert.equal((await g.correr()).ok, true);
  assert.equal(bajos, 4, 'se aplica el corte de las 10:30, que es el más reciente, sin bajar de nuevo');
  assert.deepEqual(aplicados, [650, 660]);
  assert.match(lee(), /walls 2026-12-02 10:30/);
  assert.match(lee(), /aplicado 10:46:20 retraso 980 s · panel o trade abierto/);
  assert.equal(lineas().filter(l => l.includes('aplicación pendiente')).length, 2, 'una línea de descarga por corte');
  assert.equal(lineas().filter(l => l.includes('aplicado 10:46:20')).length, 1);
}

// Ojo prendido con el panel abierto: no escribe, y los cortes de las 09:45 y las 10:00 se bajan a su hora.
{
  const dirOjo = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ojo-cortes-'));
  fs.writeFileSync(path.join(dirOjo, 'gex-niveles.json'), JSON.stringify({
    turno: '2026-12-02 09:00', at: '2026-12-02T14:00:00.000Z',
    valores: {
      qqqCall: 600, qqqPut: 590, qqqTop: 600, spyCall: 500, spyPut: 490, spyTop: 500, qqqZG: 0, spyZG: 0,
      qqqTopSign: 1, qqqTop2Sign: 0, spyTopSign: 1, spyTop2Sign: 0,
    },
  }));
  let reloj = Date.parse('2026-12-02T14:41:00.000Z'); // 09:41 ET
  let panel = true;
  let bajos = 0;
  const bajados = [];
  const aplicados = [];
  const marca = { precio: '2026-12-02T09:41:00', publicado: '2026-12-02 14:41:02' };
  const g = crearGexWalls({
    dir: dirOjo,
    ahora: () => reloj,
    bloqueado: () => panel,
    bajar: async (sym) => {
      bajos++;
      const call = reloj >= Date.parse('2026-12-02T15:00:00.000Z') ? 660 : reloj >= Date.parse('2026-12-02T14:45:00.000Z') ? 650 : 640;
      if (sym === 'QQQ') bajados.push(call);
      const json = sym === 'QQQ'
        ? cadenaDia('QQQ', '261202', 620, call, call - 10, marca)
        : cadenaDia('SPY', '261202', 500, 505, 490, marca);
      return { json, bytes: 20, ms: 3 };
    },
    aplicar: async (v) => { aplicados.push(v.qqqCall); return { ok: true, cambio: true }; },
  });
  const ojo = await g.prender();
  assert.equal(ojo.saltado, 'panel');
  assert.equal(ojo.descargado, true);
  assert.equal(aplicados.length, 0, 'prender con el panel abierto no escribe');
  assert.deepEqual(bajados, [640], 'el recálculo del ojo se baja en el acto');
  for (let i = 0; i < 8; i++) {
    reloj += 15000; // sigue en el corte de las 09:25, hasta las 09:43
    assert.equal((await g.correr()).saltado, 'panel');
  }
  assert.equal(bajos, 2, 'las vueltas de 15 s no repiten la descarga ni se queda el ojo forzando');
  assert.equal(aplicados.length, 0);
  reloj = Date.parse('2026-12-02T14:45:00.000Z'); // 09:45 ET
  assert.equal((await g.correr()).descargado, true);
  assert.deepEqual(bajados, [640, 650]);
  assert.equal(g.estado().turno, '2026-12-02 09:45');
  reloj = Date.parse('2026-12-02T15:00:00.000Z'); // 10:00 ET
  assert.equal((await g.correr()).descargado, true);
  assert.deepEqual(bajados, [640, 650, 660]);
  assert.equal(g.estado().turno, '2026-12-02 10:00');
  reloj = Date.parse('2026-12-02T15:20:00.000Z'); // 10:20 ET, el panel sigue abierto
  assert.equal((await g.correr()).saltado, 'panel');
  assert.equal(bajados.length, 3, 'el corte de las 10:00 no se vuelve a bajar a las 10:20');
  assert.equal(aplicados.length, 0);
  panel = false;
  assert.equal((await g.correr()).ok, true);
  assert.deepEqual(aplicados, [660], 'al cerrar se aplica el corte más reciente, sin otra descarga');
  assert.equal(bajados.length, 3);
}

// Un corte ya bajado se aplica al cerrar el panel aunque el siguiente esté en espera por un fallo de CBOE.
{
  const dirF = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-panel-fallo-'));
  let reloj = Date.parse('2026-12-02T14:25:00.000Z'); // 09:25 ET
  let panel = false;
  let fallar = false;
  let bajos = 0;
  const aplicados = [];
  const marca = { precio: '2026-12-02T09:25:00', publicado: '2026-12-02 14:25:02' };
  const g = crearGexWalls({
    dir: dirF,
    ahora: () => reloj,
    bloqueado: () => panel,
    reintentoMs: 2 * 60 * 1000,
    bajar: async (sym) => {
      bajos++;
      if (fallar) throw new Error('QQQ HTTP 403');
      const call = reloj >= Date.parse('2026-12-02T15:00:00.000Z') ? 660 : reloj >= Date.parse('2026-12-02T14:45:00.000Z') ? 650 : 640;
      const json = sym === 'QQQ'
        ? cadenaDia('QQQ', '261202', 620, call, call - 10, marca)
        : cadenaDia('SPY', '261202', 500, 505, 490, marca);
      return { json, bytes: 20, ms: 3 };
    },
    aplicar: async (v) => { aplicados.push(v.qqqCall); return { ok: true, cambio: true }; },
  });
  assert.equal((await g.correr()).ok, true);
  assert.deepEqual(aplicados, [640]);
  panel = true;
  reloj = Date.parse('2026-12-02T14:45:00.000Z'); // 09:45 ET
  assert.equal((await g.correr()).descargado, true);
  assert.deepEqual(aplicados, [640], 'el 09:45 queda guardado y todavía no se escribe');
  assert.equal(g.estado().turno, '2026-12-02 09:45');
  fallar = true;
  reloj = Date.parse('2026-12-02T15:00:00.000Z'); // 10:00 ET, CBOE falla
  const fallo = await g.correr();
  assert.match(fallo.linea, /QQQ HTTP 403/);
  assert.equal(g.estado().turno, '2026-12-02 09:45');
  const bajosTrasFallo = bajos;
  reloj = Date.parse('2026-12-02T15:01:00.000Z'); // 10:01 ET, dentro de la espera de 2 min
  panel = false;
  const aplicado = await g.correr();
  assert.equal(aplicado.ok, true, JSON.stringify(aplicado));
  assert.deepEqual(aplicados, [640, 650], 'se aplica el 09:45 sin esperar a que CBOE del 10:00 responda');
  assert.equal(bajos, bajosTrasFallo, 'la espera del fallo no dispara otra descarga');
  reloj = Date.parse('2026-12-02T15:01:15.000Z');
  assert.equal((await g.correr()).espera, true);
  assert.equal(bajos, bajosTrasFallo);
  fallar = false;
  reloj = Date.parse('2026-12-02T15:02:00.000Z'); // se cumple la espera
  assert.equal((await g.correr()).ok, true);
  assert.deepEqual(aplicados, [640, 650, 660]);
  assert.equal(g.estado().turno, '2026-12-02 10:00');
}

// El NQ del ratio sale de las velas de 1 min del gráfico. Yahoo NQ=F solo si el chart no está.
{
  const ahora = Date.parse('2026-11-27T15:00:00.000Z');
  const base = Math.floor(ahora / 60000) * 60000;
  const chartBarras = [];
  for (let i = 1; i <= 5; i++) chartBarras.push({ timeMs: base - i * 60000, precio: 26040 });
  chartBarras.push({ timeMs: base + 15000, precio: 26120 });
  const etf = (px) => ({ precio: px, timeMs: ahora - 90 * 1000, barras: [1, 2, 3, 4, 5].map(i => ({ timeMs: base - i * 60000, precio: px })) });
  const yahooA = { barras: [1, 2, 3].map(i => ({ timeMs: base - i * 60000, precio: 25000 })) };
  const yahooB = { barras: [1, 2, 3].map(i => ({ timeMs: base - i * 60000, precio: 27000 })) };
  const chart = { ok: true, resolucion: '1', price: 26120, barras: chartBarras };
  const elegido = barrasNqDelCorte({ chart, yahooNq: yahooA, ahora });
  assert.equal(elegido.origen, 'chart');
  assert.equal(elegido.aviso, 'NQ chart en vivo');
  assert.equal(atrasoChartMin(chartBarras, ahora), 0);
  assert.equal(elegido.barras.length, 5, 'la vela del minuto en curso no entra');
  assert.ok(elegido.barras.every(b => b.precio === 26040));
  const ladoA = resolverLado({ ahora, nqVivo: 26120, barrasNq: elegido.barras, avisoNq: elegido.aviso, yahooNq: yahooA, yahooEtf: etf(620) });
  const ladoB = resolverLado({ ahora, nqVivo: 27000, barrasNq: elegido.barras, avisoNq: elegido.aviso, yahooNq: yahooB, yahooEtf: etf(620) });
  assert.equal(ladoA.fuente, 'mediana');
  assert.equal(ladoA.velas, 3);
  assert.equal(ladoA.ratio, 42);
  assert.equal(ladoB.ratio, ladoA.ratio, 'dos PCs con el mismo chart dan el mismo ratio');
  assert.match(ladoA.aviso, /NQ chart en vivo/);
  assert.match(ladoA.aviso, /09:57–09:59 ET/);
  const soloA = resolverLado({ ahora, yahooNq: yahooA, yahooEtf: etf(620) });
  const soloB = resolverLado({ ahora, yahooNq: yahooB, yahooEtf: etf(620) });
  assert.notEqual(soloA.ratio, soloB.ratio, 'Yahoo atrasado y distinto sí parte el ratio');
  assert.notEqual(ladoA.ratio, soloA.ratio);
  const fb = barrasNqDelCorte({ chart: { ok: false, motivo: 'sin-tv' }, yahooNq: yahooA, ahora });
  assert.equal(fb.origen, 'yahoo');
  assert.match(fb.aviso, /NQ Yahoo \(sin-tv\)/);
  const ladoFb = resolverLado({ ahora, barrasNq: fb.barras, avisoNq: fb.aviso, yahooEtf: etf(620) });
  assert.equal(ladoFb.ratio, soloA.ratio);
  assert.match(ladoFb.aviso, /NQ Yahoo \(sin-tv\)/);
  const marco = barrasNqDelCorte({ chart: { ok: true, resolucion: '5', barras: chartBarras }, yahooNq: yahooA, ahora });
  assert.equal(marco.origen, 'yahoo');
  assert.match(marco.aviso, /está en 5, no en 1 minuto/);
  const vacio = barrasNqDelCorte({ chart: { ok: true, resolucion: '1', barras: [] }, yahooNq: yahooA, ahora });
  assert.match(vacio.aviso, /no trae velas/);
  const sinCerradas = barrasNqDelCorte({
    chart: { ok: true, resolucion: '1', barras: [{ timeMs: base + 1000, precio: 26120 }] },
    yahooNq: yahooA, ahora,
  });
  assert.match(sinCerradas.aviso, /no trae velas de 1 minuto cerradas/);

  const cotizarPc = (yahooPrecio) => async () => ({
    nq: { barras: [1, 2, 3].map(i => ({ timeMs: base - i * 60000, precio: yahooPrecio })) },
    qqq: etf(620),
    spy: etf(500),
  });
  const correrPc = async (yahooPrecio) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-chart-'));
    const aplicados = [];
    const g = crearGexWalls({
      dir,
      ahora: () => ahora,
      precioNq: async () => ({ ok: true, price: 26120, symbol: 'CME_MINI:NQ1!', resolucion: '1', barras: chartBarras }),
      cotizar: cotizarPc(yahooPrecio),
      bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 1 }),
      aplicar: async (v) => { aplicados.push(JSON.parse(JSON.stringify(v))); return { ok: true, cambio: true }; },
    });
    const r = await g.correr();
    return { r, aplicados, log: fs.readFileSync(path.join(dir, 'gex.log'), 'utf8') };
  };
  const pc1 = await correrPc(25000);
  const pc2 = await correrPc(27000);
  assert.equal(pc1.r.ok, true, JSON.stringify(pc1.r));
  assert.equal(pc2.r.ok, true, JSON.stringify(pc2.r));
  assert.equal(pc1.aplicados[0].nqRatioQqq, 42);
  assert.equal(pc1.aplicados[0].nqQqqCall, pc2.aplicados[0].nqQqqCall);
  assert.equal(pc1.aplicados[0].nqRatioQqq, pc2.aplicados[0].nqRatioQqq);
  assert.equal(pc1.aplicados[0].nqRatioSpy, pc2.aplicados[0].nqRatioSpy);
  assert.match(pc1.log, /NQ chart en vivo/);
  assert.match(pc1.log, /09:57–09:59 ET/);
  assert.doesNotMatch(pc1.log, /NQ Yahoo/);
  assert.equal(pc1.aplicados[0].nqQqqCall, aNqRatio(pc1.aplicados[0].qqqCall, 42));

  const dirFb = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-yahoo-'));
  const aplicadosFb = [];
  const gFb = crearGexWalls({
    dir: dirFb,
    ahora: () => ahora,
    precioNq: async () => ({ ok: false, motivo: 'sin-tv' }),
    cotizar: cotizarPc(25000),
    bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 1 }),
    aplicar: async (v) => { aplicadosFb.push(JSON.parse(JSON.stringify(v))); return { ok: true, cambio: true }; },
  });
  const rFb = await gFb.correr();
  assert.equal(rFb.ok, true, JSON.stringify(rFb));
  const logFb = fs.readFileSync(path.join(dirFb, 'gex.log'), 'utf8');
  assert.match(logFb, /NQ Yahoo \(sin-tv\)/);
  assert.equal(aplicadosFb[0].nqRatioQqq, soloA.ratio);
  assert.notEqual(aplicadosFb[0].nqQqqCall, pc1.aplicados[0].nqQqqCall);
}

// El NQ gratis va ~10 min atrasado y el ETF del chart va en vivo. Se divide por el ETF del mismo minuto.
{
  const ahora = Date.parse('2026-11-27T15:00:00.000Z');
  const base = Math.floor(ahora / 60000) * 60000;
  const qqqBarras = [];
  const spyBarras = [];
  for (let i = 1; i <= 15; i++) {
    const min = base - i * 60000;
    const reciente = i <= 3;
    qqqBarras.push({ timeMs: min, precio: reciente ? 630 : 620 });
    spyBarras.push({ timeMs: min, precio: reciente ? 504 : 496 });
  }
  qqqBarras.push({ timeMs: base + 5000, precio: 700 });
  spyBarras.push({ timeMs: base + 5000, precio: 800 });
  const etfQ = { precio: 700, timeMs: ahora - 20 * 1000, barras: qqqBarras };
  const etfS = { precio: 800, timeMs: ahora - 20 * 1000, barras: spyBarras };
  const vivo = [];
  for (let i = 1; i <= 6; i++) vivo.push({ timeMs: base - i * 60000, precio: 26460 });
  vivo.push({ timeMs: base + 5000, precio: 30000 });
  const atrasadas = [{ timeMs: base - 10 * 60000 + 5000, precio: 30000 }];
  for (let i = 11; i <= 15; i++) atrasadas.push({ timeMs: base - i * 60000, precio: 26040 + (i - 11) * 0.25 });
  const yahooTrampa = { barras: [1, 2, 3].map(i => ({ timeMs: base - i * 60000, precio: 1 })) };
  assert.equal(atrasoChartMin(vivo, ahora), 0);
  assert.equal(atrasoChartMin(atrasadas, ahora), 10);
  const ev = barrasNqDelCorte({ chart: { ok: true, resolucion: '1', barras: vivo }, ahora });
  const ea = barrasNqDelCorte({ chart: { ok: true, resolucion: '1', barras: atrasadas }, ahora });
  assert.equal(ev.aviso, 'NQ chart en vivo');
  assert.equal(ea.aviso, 'NQ chart 10 min atrasado');
  assert.ok(ev.barras.every(b => b.precio === 26460));
  assert.ok(ea.barras.every(b => b.precio !== 30000), 'la vela abierta del feed atrasado no entra');
  const ladoV = resolverLado({
    ahora, nqVivo: 30000, barrasNq: ev.barras, avisoNq: ev.aviso, origenNq: 'chart',
    yahooEtf: etfQ, yahooNq: yahooTrampa,
  });
  const ladoA = resolverLado({
    ahora, nqVivo: 30000, barrasNq: ea.barras, avisoNq: ea.aviso, origenNq: 'chart',
    yahooEtf: etfQ, yahooNq: yahooTrampa,
  });
  assert.equal(ladoV.fuente, 'mediana');
  assert.equal(ladoV.velas, 3);
  assert.equal(ladoV.ratio, 42);
  assert.equal(ladoV.desdeMs, base - 3 * 60000);
  assert.equal(ladoV.hastaMs, base - 60000);
  assert.match(ladoV.aviso, /NQ chart en vivo/);
  assert.match(ladoV.aviso, /09:57–09:59 ET/);
  assert.equal(ladoA.fuente, 'mediana');
  assert.equal(ladoA.velas, 3);
  assert.equal(ladoA.desdeMs, base - 13 * 60000);
  assert.equal(ladoA.hastaMs, base - 11 * 60000);
  assert.match(ladoA.aviso, /NQ chart 10 min atrasado/);
  assert.match(ladoA.aviso, /09:47–09:49 ET/);
  assert.ok(Math.abs(aNqRatio(650, ladoV.ratio) - aNqRatio(650, ladoA.ratio)) <= 0.5, `${ladoV.ratio} vs ${ladoA.ratio}`);
  assert.ok(Math.abs(ladoA.ratio - Math.round((26040.25 / 700) * 10000) / 10000) > 1, 'no se parte el NQ atrasado contra el ETF de ahora');

  const cotizar = async () => ({ nq: yahooTrampa, qqq: etfQ, spy: etfS });
  const correr = async (barras) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-atraso-'));
    const aplicados = [];
    const g = crearGexWalls({
      dir, ahora: () => ahora, cotizar,
      precioNq: async () => ({ ok: true, price: 30000, symbol: 'CME_MINI:NQ1!', resolucion: '1', barras }),
      bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 1 }),
      aplicar: async (v) => { aplicados.push(JSON.parse(JSON.stringify(v))); return { ok: true, cambio: true }; },
    });
    const r = await g.correr();
    return { r, aplicados, log: fs.readFileSync(path.join(dir, 'gex.log'), 'utf8') };
  };
  const pcVivo = await correr(vivo);
  const pcAtraso = await correr(atrasadas);
  assert.equal(pcVivo.r.ok, true, JSON.stringify(pcVivo.r));
  assert.equal(pcAtraso.r.ok, true, JSON.stringify(pcAtraso.r));
  assert.ok(Math.abs(pcVivo.aplicados[0].nqQqqCall - pcAtraso.aplicados[0].nqQqqCall) <= 0.5);
  assert.ok(Math.abs(pcVivo.aplicados[0].nqSpyCall - pcAtraso.aplicados[0].nqSpyCall) <= 0.5);
  assert.match(pcVivo.log, /2026-11-27T14:57:00\.000Z–2026-11-27T14:59:00\.000Z/);
  assert.match(pcVivo.log, /NQ chart en vivo/);
  assert.match(pcVivo.log, /método directo/);
  assert.doesNotMatch(pcVivo.log, /NQ\/QQQ × QQQ\/SPY/);
  assert.match(pcAtraso.log, /2026-11-27T14:47:00\.000Z–2026-11-27T14:49:00\.000Z/);
  assert.match(pcAtraso.log, /NQ chart 10 min atrasado/);
  assert.match(pcAtraso.log, /método NQ\/QQQ × QQQ\/SPY/);
  assert.doesNotMatch(pcAtraso.log, /NQ Yahoo/);

  const dirSin = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-sin-chart-'));
  const aplicadosSin = [];
  const gSin = crearGexWalls({
    dir: dirSin, ahora: () => ahora,
    precioNq: async () => ({ ok: false, motivo: 'sin-tv' }),
    cotizar: async () => ({
      nq: { barras: [1, 2, 3].map(i => ({ timeMs: base - i * 60000, precio: 26460 })) },
      qqq: etfQ, spy: etfS,
    }),
    bajar: async (sym) => ({ json: sym === 'QQQ' ? json : zgJson, bytes: 10, ms: 1 }),
    aplicar: async (v) => { aplicadosSin.push(JSON.parse(JSON.stringify(v))); return { ok: true, cambio: true }; },
  });
  const rSin = await gSin.correr();
  assert.equal(rSin.ok, true, JSON.stringify(rSin));
  const logSin = fs.readFileSync(path.join(dirSin, 'gex.log'), 'utf8');
  assert.match(logSin, /NQ Yahoo \(sin-tv\)/);
  assert.match(logSin, /09:57–09:59 ET/);
  assert.match(logSin, /método directo/);
  assert.doesNotMatch(logSin, /NQ\/QQQ × QQQ\/SPY/);
  assert.equal(aplicadosSin[0].nqRatioQqq, 42);
  assert.equal(aplicadosSin[0].nqRatioSpy, pcVivo.aplicados[0].nqRatioSpy);
  assert.equal(aplicadosSin[0].nqQqqCall, pcVivo.aplicados[0].nqQqqCall);

  const soloReciente = {
    precio: 700, timeMs: ahora - 20 * 1000,
    barras: [1, 2, 3].map(i => ({ timeMs: base - i * 60000, precio: 630 })).concat([{ timeMs: base + 5000, precio: 700 }]),
  };
  const ladoHueco = resolverLado({
    ahora, nqVivo: 30000, barrasNq: ea.barras, avisoNq: ea.aviso, origenNq: 'chart',
    yahooEtf: soloReciente,
    yahooNq: { barras: [1, 2, 3].map(i => ({ timeMs: base - i * 60000, precio: 26460 })) },
  });
  assert.equal(ladoHueco.ratio, 42);
  assert.equal(ladoHueco.hastaMs, base - 60000);
  assert.match(ladoHueco.aviso, /NQ chart 10 min atrasado/);
  assert.match(ladoHueco.aviso, /sin pares del mismo minuto/);
  assert.match(ladoHueco.aviso, /NQ Yahoo/);
  assert.match(ladoHueco.aviso, /09:57–09:59 ET/);
}

// «Fixed: ± points»: el 20 viejo pasa a 9 una sola vez. Otro valor, o un 20 puesto después, se queda.
{
  assert.deepEqual(ANCHO_ZONA, { viejo: 20, nuevo: 9, nombre: 'Fixed: ± points', id: 'in_20' });
  assert.equal(decidirMigracionAncho(20, false).migrar, true);
  assert.equal(decidirMigracionAncho(20, false).nuevo, 9);
  assert.equal(decidirMigracionAncho(15, false).migrar, false);
  assert.equal(decidirMigracionAncho(15, false).marcar, true);
  assert.equal(decidirMigracionAncho(9, false).migrar, false);
  assert.equal(decidirMigracionAncho(20.25, false).migrar, false);
  assert.equal(decidirMigracionAncho(20, true).migrar, false);
  const srcAncho = expresionMigrarAncho();
  assert.match(srcAncho, /setInputValues\(\[\{id:idIn,value:J\.nuevo\}\]\)/);
  assert.doesNotMatch(srcAncho, /placeOrder|closePosition|setSymbol|createShape/);

  const tvAncho = (valor, { info = true, idAncho = 'in_20' } = {}) => {
    const ins = [
      { id: 'in_0', name: 'Mode', type: 'string', value: 'Live ratio' },
      { id: 'in_1', name: 'QQQ Call Wall', type: 'float', value: 650 },
      { id: idAncho, name: 'Fixed: ± points', type: 'float', value: valor },
      { id: 'in_21', name: 'QQQ strike spacing ($)', type: 'float', value: 1 },
    ];
    const escrituras = [];
    const st = {
      getInputValues: () => ins.map(x => ({ id: x.id, value: x.value })),
      setInputValues: (a) => {
        escrituras.push(JSON.parse(JSON.stringify(a)));
        for (const c of a) {
          const row = ins.find(x => x.id === c.id);
          if (row) row.value = c.value;
        }
      },
    };
    if (info) st.getInputsInfo = () => ins.map(x => ({ id: x.id, name: x.name, type: x.type }));
    return { ins, escrituras, api: { activeChart: () => ({ getAllStudies: () => [{ id: 's1', name: GEX_WALLS_NOMBRE }], getStudyById: () => st }) } };
  };
  const correrAncho = (tv, opts) => vm.runInNewContext(expresionMigrarAncho(opts), {
    window: { TradingViewApi: tv.api }, setTimeout: (f) => f(), Promise, Object, Number, String, isFinite, Math,
  });
  const anchoDe = (tv) => tv.ins.find(x => x.name === 'Fixed: ± points').value;
  const de20 = tvAncho(20);
  const r20 = await correrAncho(de20);
  assert.equal(r20.ok, true, JSON.stringify(r20));
  assert.equal(r20.escrito, true);
  assert.equal(r20.anterior, 20);
  assert.equal(r20.nuevo, 9);
  assert.equal(r20.id, 'in_20');
  assert.equal(anchoDe(de20), 9);
  assert.deepEqual(de20.escrituras, [[{ id: 'in_20', value: 9 }]]);
  assert.equal(de20.ins.find(x => x.name === 'QQQ Call Wall').value, 650);
  assert.equal(de20.ins.find(x => x.name === 'QQQ strike spacing ($)').value, 1);
  const de15 = tvAncho(15);
  const r15 = await correrAncho(de15);
  assert.equal(r15.escrito, false);
  assert.equal(anchoDe(de15), 15);
  assert.equal(de15.escrituras.length, 0);
  const de9 = tvAncho(9);
  assert.equal((await correrAncho(de9)).escrito, false);
  assert.equal(anchoDe(de9), 9);
  assert.equal(de9.escrituras.length, 0);
  const ya = tvAncho(20);
  assert.equal((await correrAncho(ya, { migrado: true })).escrito, false);
  assert.equal(anchoDe(ya), 20);
  assert.equal(ya.escrituras.length, 0);
  const porNombre = tvAncho(20, { idAncho: 'in_77' });
  const rNom = await correrAncho(porNombre);
  assert.equal(rNom.id, 'in_77');
  assert.deepEqual(porNombre.escrituras, [[{ id: 'in_77', value: 9 }]]);
  const sinInfo = tvAncho(20, { info: false });
  assert.equal((await correrAncho(sinInfo)).id, 'in_20');
  assert.equal(anchoDe(sinInfo), 9);

  const armar = (dir, migrarAncho, bloqueado = () => false) => crearGexWalls({
    dir,
    ahora: () => Date.parse('2026-11-26T15:00:00Z'),
    bloqueado,
    migrarAncho,
    bajar: async () => { throw new Error('no'); },
    aplicar: async () => ({ ok: true }),
  });
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ancho-'));
  let valor = 20;
  let llamadas = 0;
  const migrar = async () => {
    llamadas++;
    if (valor === 20) {
      const anterior = valor;
      valor = 9;
      return { ok: true, escrito: true, anterior, nuevo: 9, valor: anterior };
    }
    return { ok: true, escrito: false, visto: true, valor };
  };
  await armar(dirA, migrar).correr();
  assert.equal(valor, 9);
  assert.equal(llamadas, 1);
  assert.match(fs.readFileSync(path.join(dirA, 'gex.log'), 'utf8'), /ancho de zona 20 → 9/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dirA, 'gex-ancho-zona.json'), 'utf8')).migrado, true);
  await armar(dirA, migrar).correr();
  assert.equal(llamadas, 1, 'al reiniciar no se vuelve a migrar');
  assert.equal(valor, 9);
  valor = 20;
  await armar(dirA, migrar).correr();
  assert.equal(valor, 20, 'un 20 puesto después de migrar se respeta');
  assert.equal(llamadas, 1);
  assert.equal(fs.readFileSync(path.join(dirA, 'gex.log'), 'utf8').split('ancho de zona').length - 1, 1);

  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ancho15-'));
  let v15 = 15;
  let c15 = 0;
  const migrar15 = async () => { c15++; return { ok: true, escrito: false, visto: true, valor: v15 }; };
  await armar(dirB, migrar15).correr();
  assert.equal(v15, 15);
  assert.equal(c15, 1);
  assert.doesNotMatch(fs.readFileSync(path.join(dirB, 'gex.log'), 'utf8'), /ancho de zona/);
  v15 = 20;
  await armar(dirB, migrar15).correr();
  assert.equal(v15, 20);
  assert.equal(c15, 1);

  const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ancho9-'));
  let v9 = 9;
  const migrar9 = async () => ({ ok: true, escrito: false, visto: true, valor: v9 });
  await armar(dirC, migrar9).correr();
  assert.equal(v9, 9);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dirC, 'gex-ancho-zona.json'), 'utf8')).anterior, 9);

  let panel = true;
  let cPanel = 0;
  const dirP = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ancho-panel-'));
  const gPanel = armar(dirP, async () => { cPanel++; return { ok: true, escrito: true, anterior: 20, nuevo: 9 }; }, () => panel);
  await gPanel.correr();
  assert.equal(cPanel, 0, 'con el panel abierto no se escribe el ancho');
  panel = false;
  await gPanel.correr();
  assert.equal(cPanel, 1);

  const dirEspera = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-ancho-espera-'));
  let relojAncho = Date.parse('2026-12-02T15:00:00.000Z');
  let cEspera = 0;
  const gEspera = crearGexWalls({
    dir: dirEspera,
    ahora: () => relojAncho,
    migrarAncho: async () => { cEspera++; return { ok: false, motivo: 'sin-tv' }; },
    bajar: async () => { throw new Error('no'); },
    aplicar: async () => ({ ok: true }),
  });
  await gEspera.correr();
  assert.equal(cEspera, 1);
  relojAncho += 15000;
  await gEspera.correr();
  assert.equal(cEspera, 1, 'sin la marca no se llama a TradingView en cada vuelta de 15 s');
  relojAncho += 105000;
  await gEspera.correr();
  assert.equal(cEspera, 2, 'a los 120 s se reintenta');
}

// Velas reales del 2 dic 2026 (Yahoo 1 min). El chart 10 min atrasado queda a ±3 pt del chart en vivo.
{
  const velasDia = JSON.parse(fs.readFileSync(new URL('./fixtures/velas-2026-12-02.json', import.meta.url), 'utf8'));
  const barrasDe = (filas) => filas.map(([timeMs, precio]) => ({ timeMs, precio }));
  const nqDia = barrasDe(velasDia.nq);
  const qqqDia = barrasDe(velasDia.qqq);
  const spyDia = barrasDe(velasDia.spy);
  const yahooN = { barras: nqDia };
  const yahooQ = { barras: qqqDia, precio: qqqDia.at(-1).precio, timeMs: qqqDia.at(-1).timeMs };
  const yahooS = { barras: spyDia, precio: spyDia.at(-1).precio, timeMs: spyDia.at(-1).timeMs };
  const corteMs = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return Date.UTC(2026, 11, 2, h + 5, m);
  };
  const precioAntes = (barras, T) => {
    let px = 0;
    for (const b of barras) if (b.timeMs < T) px = b.precio;
    return px;
  };
  const chartEn = (hasta) => ({
    ok: true, resolucion: '1',
    barras: nqDia.filter(b => b.timeMs < hasta).concat([{ timeMs: hasta + 1000, precio: 1 }]),
  });
  const medianaDe = (a) => {
    const s = [...a].sort((x, y) => x - y);
    const i = Math.floor(s.length / 2);
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  };
  assert.equal(partesET(corteMs('08:00')).hour, 8);
  assert.equal(partesET(corteMs('09:45')).minute, 45);
  assert.equal(partesET(corteMs('16:00')).hour, 16);
  const dQ = [];
  const dS = [];
  const dBug = [];
  for (const hora of HORAS_ET) {
    const T = corteMs(hora);
    const ev = barrasNqDelCorte({ chart: chartEn(T), ahora: T });
    const ea = barrasNqDelCorte({ chart: chartEn(T - 10 * 60000), ahora: T });
    assert.equal(ev.origen, 'chart', hora);
    assert.ok(ev.atrasoMin <= 1, `${hora} atraso vivo ${ev.atrasoMin}`);
    assert.equal(ea.origen, 'chart', hora);
    assert.ok(ea.atrasoMin >= 9, `${hora} atraso ${ea.atrasoMin}`);
    const vivo = ratiosDelCorte({
      ahora: T, barrasNq: ev.barras, avisoNq: ev.aviso, origenNq: 'chart', atrasoMin: ev.atrasoMin,
      yahooNq: yahooN, yahooQqq: yahooQ, yahooSpy: yahooS,
    });
    const atras = ratiosDelCorte({
      ahora: T, barrasNq: ea.barras, avisoNq: ea.aviso, origenNq: 'chart', atrasoMin: ea.atrasoMin,
      yahooNq: yahooN, yahooQqq: yahooQ, yahooSpy: yahooS,
    });
    const qDir = resolverLado({ ahora: T, barrasNq: ev.barras, avisoNq: ev.aviso, origenNq: 'chart', yahooEtf: yahooQ, yahooNq: yahooN });
    const sDir = resolverLado({ ahora: T, barrasNq: ev.barras, avisoNq: ev.aviso, origenNq: 'chart', yahooEtf: yahooS, yahooNq: yahooN });
    const qAtr = resolverLado({ ahora: T, barrasNq: ea.barras, avisoNq: ea.aviso, origenNq: 'chart', yahooEtf: yahooQ, yahooNq: yahooN });
    const sAtr = resolverLado({ ahora: T, barrasNq: ea.barras, avisoNq: ea.aviso, origenNq: 'chart', yahooEtf: yahooS, yahooNq: yahooN });
    assert.equal(vivo.qqq.ratio, qDir.ratio, `${hora} QQQ en vivo`);
    assert.equal(vivo.spy.ratio, sDir.ratio, `${hora} SPY en vivo`);
    assert.equal(vivo.qqq.metodo, 'directo', hora);
    assert.equal(vivo.spy.metodo, 'directo', hora);
    assert.equal(atras.qqq.ratio, qAtr.ratio, `${hora} QQQ atrasado sigue directo`);
    assert.equal(atras.spy.metodo, 'NQ/QQQ × QQQ/SPY', hora);
    assert.match(atras.spy.aviso, /método NQ\/QQQ × QQQ\/SPY/);
    const qqqPx = precioAntes(qqqDia, T);
    const spyPx = precioAntes(spyDia, T);
    assert.ok(qqqPx > 0 && spyPx > 0, hora);
    const dq = Math.abs(aNqRatio(qqqPx, vivo.qqq.ratio) - aNqRatio(qqqPx, atras.qqq.ratio));
    const ds = Math.abs(aNqRatio(spyPx, vivo.spy.ratio) - aNqRatio(spyPx, atras.spy.ratio));
    const db = Math.abs(aNqRatio(spyPx, vivo.spy.ratio) - aNqRatio(spyPx, sAtr.ratio));
    assert.ok(dq <= 3, `${hora} QQQ ${dq} pt`);
    assert.ok(ds <= 3, `${hora} SPY ${ds} pt`);
    dQ.push(dq); dS.push(ds); dBug.push(db);
  }
  assert.equal(dQ.length, HORAS_ET.length);
  assert.ok(Math.max(...dBug) > 50, `el SPY directo del chart atrasado sigue lejos (máx ${Math.max(...dBug)})`);
  const n2 = (n) => (Math.round(n * 100) / 100).toFixed(2);
  console.log(`velas reales 2026-12-02 (${dQ.length} cortes): QQQ mediana ${n2(medianaDe(dQ))} máx ${n2(Math.max(...dQ))} pt · SPY mediana ${n2(medianaDe(dS))} máx ${n2(Math.max(...dS))} pt · SPY directo mediana ${n2(medianaDe(dBug))} máx ${n2(Math.max(...dBug))} pt`);

  const T10 = corteMs('10:00');
  const barrasYahoo = nqDia.filter(b => b.timeMs < T10);
  const yahoo = ratiosDelCorte({
    ahora: T10, barrasNq: barrasYahoo, avisoNq: 'NQ Yahoo (sin-tv)', origenNq: 'yahoo', atrasoMin: 10,
    yahooNq: yahooN, yahooQqq: yahooQ, yahooSpy: yahooS,
  });
  const yq = resolverLado({ ahora: T10, barrasNq: barrasYahoo, avisoNq: 'NQ Yahoo (sin-tv)', origenNq: 'yahoo', yahooEtf: yahooQ, yahooNq: yahooN });
  const ys = resolverLado({ ahora: T10, barrasNq: barrasYahoo, avisoNq: 'NQ Yahoo (sin-tv)', origenNq: 'yahoo', yahooEtf: yahooS, yahooNq: yahooN });
  assert.equal(yahoo.qqq.ratio, yq.ratio);
  assert.equal(yahoo.spy.ratio, ys.ratio);
  assert.equal(yahoo.qqq.metodo, 'directo');
  assert.equal(yahoo.spy.metodo, 'directo');
  assert.doesNotMatch(yahoo.spy.aviso, /QQQ\/SPY/);
}

// Dos PCs en el primer segundo y a los 47 s del corte usan la misma vela cerrada.
{
  const tA = Date.parse('2026-12-02T15:00:00.300Z');
  const tB = Date.parse('2026-12-02T15:00:47.000Z');
  const base = Math.floor(tA / 60000) * 60000;
  const mins = [4, 3, 2, 1].map(i => base - i * 60000);
  const nqPx = [40000, 41000, 42000, 43000];
  const qqqBarras = mins.map(m => ({ timeMs: m, precio: 1000 })).concat([{ timeMs: base + 1000, precio: 1000 }]);
  const spyBarras = mins.map(m => ({ timeMs: m, precio: 800 })).concat([{ timeMs: base + 1000, precio: 800 }]);
  const hasta959 = mins.map((m, i) => ({ timeMs: m, precio: nqPx[i] }));
  const con1000 = hasta959.concat([{ timeMs: base + 20000, precio: 99999 }]);
  const con1000temprano = hasta959.concat([{ timeMs: tA + 200, precio: 99999 }]);
  const yahooQ = { barras: qqqBarras, precio: 1000, timeMs: tA };
  const yahooS = { barras: spyBarras, precio: 800, timeMs: tA };
  const leer = (barras, ahora) => {
    const e = barrasNqDelCorte({ chart: { ok: true, resolucion: '1', barras }, ahora });
    return ratiosDelCorte({
      ahora, barrasNq: e.barras, avisoNq: e.aviso, origenNq: 'chart', atrasoMin: e.atrasoMin,
      yahooQqq: yahooQ, yahooSpy: yahooS,
    });
  };
  const a = leer(hasta959, tA);
  const b = leer(con1000, tB);
  const c = leer(con1000temprano, tA);
  assert.equal(atrasoChartMin(hasta959, tA), 1);
  assert.equal(atrasoChartMin(con1000, tB), 0);
  assert.equal(a.qqq.ratio, 42);
  assert.equal(a.qqq.desdeMs, base - 3 * 60000);
  assert.equal(a.qqq.hastaMs, base - 60000);
  assert.equal(a.spy.metodo, 'directo');
  assert.equal(b.qqq.ratio, a.qqq.ratio);
  assert.equal(b.spy.ratio, a.spy.ratio);
  assert.equal(c.qqq.ratio, a.qqq.ratio);
  assert.equal(c.spy.ratio, a.spy.ratio);
  assert.equal(b.qqq.desdeMs, a.qqq.desdeMs);
  assert.equal(b.qqq.hastaMs, a.qqq.hastaMs);
  assert.equal(c.qqq.desdeMs, a.qqq.desdeMs);
}

// Un corte que esperó por CBOE deja la causa en la misma línea del retraso.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gex-causa-cboe-'));
  let reloj = Date.parse('2026-12-02T15:00:00.000Z');
  let falla = true;
  const marca = { precio: '2026-12-02T10:02:00', publicado: '2026-12-02 15:02:05' };
  const g = crearGexWalls({
    dir,
    ahora: () => reloj,
    reintentoMs: 120000,
    precioNq: async () => {
      const v = velasFijas(reloj, 8, 26040, 620);
      return { ok: true, price: 26040, resolucion: '1', barras: v.barrasNq.concat([{ timeMs: Math.floor(reloj / 60000) * 60000 + 1000, precio: 1 }]) };
    },
    cotizar: async () => {
      const v = velasFijas(reloj, 8, 26040, 620);
      const s = velasFijas(reloj, 8, 26040, 500);
      return { nq: { barras: v.barrasNq }, qqq: { precio: 620, timeMs: reloj, barras: v.barrasEtf }, spy: { precio: 500, timeMs: reloj, barras: s.barrasEtf } };
    },
    bajar: async (sym) => {
      if (falla) throw new Error('QQQ HTTP 403');
      return {
        json: sym === 'QQQ' ? cadenaDia('QQQ', '261202', 620, 650, 640, marca) : cadenaDia('SPY', '261202', 500, 505, 490, marca),
        bytes: 10, ms: 2,
      };
    },
    aplicar: async () => ({ ok: true, cambio: true }),
  });
  assert.match((await g.correr()).linea, /QQQ HTTP 403/);
  falla = false;
  reloj = Date.parse('2026-12-02T15:02:05.000Z');
  const bien = await g.correr();
  assert.equal(bien.ok, true, JSON.stringify(bien));
  assert.match(bien.linea, /corte 10:00 corrido 10:02:05 retraso 125 s · causa CBOE \(QQQ HTTP 403\)/);
  assert.match(fs.readFileSync(path.join(dir, 'gex.log'), 'utf8'), /corte 10:00 corrido 10:02:05 retraso 125 s · causa CBOE \(QQQ HTTP 403\)/);
}

console.log('gex-walls ok');

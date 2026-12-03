// «Gex - Put/Call Walls»: niveles 0DTE de QQQ y SPY para el indicador Pine del mismo nombre.
// Top GEX 2 es el 2.º strike por |call GEX + put GEX|, solo si llega a UMBRAL_TOP2 (0.80) del primero.
// Nunca es el mismo strike que Top GEX 1. Si cae en un muro ya dibujado, no es otra línea: bit 32.
// El mismo strike de QQQ o de SPY (Call, Put, Top y los «2») sale en un solo precio de NQ. Un tick de diferencia no abre otra línea.
// Fórmulas tal cual la especificación (GEX = gamma × OI × 100 × spot² × 0.01; calls +, puts −;
// gamma de Black-Scholes con r = 0.04 si CBOE no la trae; Zero Gamma en una rejilla de ±5 % en pasos de 0.1 %).
// La granja calcula de 8:00 a 16:00 ET (HORAS_ET; más una vez al arrancar). El corte de las 09:30 va a las 09:25
// y se añade uno a las 09:45. En cada corte lee una vez el precio del gráfico (NQ o MNQ) y pasa los strikes a un
// precio fijo de NQ («Fixed NQ levels»). El ratio NQ/QQQ y NQ/SPY es la mediana de las últimas 3 velas de 1 minuto
// ya cerradas del NQ del gráfico, cada una dividida por el QQQ o SPY del mismo minuto. El gráfico gratis marca
// NQ ~10 min atrasado y el ETF en vivo: no se parte ese NQ contra el ETF de ahora. Si esas velas no son las más
// recientes, SPY = (mediana NQ/QQQ de ese tramo) × (QQQ/SPY de las 3 últimas velas cerradas). Con el chart en
// vivo, y si el NQ sale de Yahoo, SPY sigue siendo el NQ/SPY directo. El registro dice el minuto, el atraso y el
// método. La vela del minuto ET en curso no entra, haya llegado o no su primera operación. Sin pares de ese
// minuto, el NQ sale de Yahoo NQ=F alineado, luego el print de CBOE, luego el ratio anterior. Tampoco se usa el
// spot atrasado de CBOE (`current_price`, ~15 min; el `timestamp` del JSON es la hora de publicación, no la del
// precio). Hasta el corte siguiente las líneas no se mueven con la vela.
// «Fixed: ± points» se migra una sola vez: si el estudio tiene exactamente 20 (el default de 0.10.68–0.13.3) pasa a 9.
// Otro valor no se toca. El flag queda en disco: un 20 puesto después a mano se respeta. Si TradingView no
// responde, el siguiente intento espera 120 s: no se llama en cada vuelta de 15 s.
// No envía órdenes.
// Con el panel de operar abierto o un trade abierto no se escribe en el gráfico, ni al prender el ojo.
// La descarga del corte y el recálculo del ojo sí corren a su hora y quedan guardados. Al cerrarse se aplica eso, sin volver a bajar.
// Si el corte siguiente está en espera por un fallo de CBOE, se aplica el que ya se bajó. Si el ojo está apagado no se baja ni se calcula.
// Al prenderlo, con el panel cerrado, se muestran antes los últimos niveles guardados y luego se calcula uno nuevo.
import fs from 'node:fs';
import path from 'node:path';
import { parseOpcion, instanteExpira, fechaClave, FERIADOS } from './gex.mjs';

export const GEX_WALLS_NOMBRE = 'Gex - Put/Call Walls';
// Fácil de cambiar: de `desde` a `hasta`, cada `cadaMin` minutos, hora de Nueva York, días de mercado.
export const HORARIO = { desde: '08:00', hasta: '16:00', cadaMin: 30 };
// 08:00, 08:30, 09:00, 09:25, 09:45, 10:00, 10:30… 16:00. Después de las 10:00 sigue cada 30 minutos.
export const CORTE_APERTURA = { quita: '09:30', pone: '09:25' };
export const CORTES_EXTRA = ['09:45'];
export function horasEntre(desde, hasta, cadaMin) {
  const [dh, dm] = String(desde).split(':').map(Number);
  const [hh, hm] = String(hasta).split(':').map(Number);
  const ini = dh * 60 + dm, fin = hh * 60 + hm, paso = Number(cadaMin);
  if (!(paso > 0) || !Number.isFinite(ini) || !Number.isFinite(fin) || fin < ini) throw new Error('horario inválido');
  const out = [];
  for (let m = ini; m <= fin; m += paso) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return out;
}
export function horasParedes(desde = HORARIO.desde, hasta = HORARIO.hasta, cadaMin = HORARIO.cadaMin, corte = CORTE_APERTURA, extras = CORTES_EXTRA) {
  const horas = horasEntre(desde, hasta, cadaMin).map(h => (h === corte.quita ? corte.pone : h));
  for (const extra of extras || []) {
    if (!horas.includes(extra)) horas.push(extra);
  }
  horas.sort((a, b) => {
    const [ah, am] = a.split(':').map(Number);
    const [bh, bm] = b.split(':').map(Number);
    return ah * 60 + am - (bh * 60 + bm);
  });
  return horas;
}
export const HORAS_ET = horasParedes();
// CBOE sirve las cadenas en cdn-api.cboe.com. El host viejo cdn.cboe.com responde 307 a esta misma ruta.
export const URLS = {
  QQQ: 'https://cdn-api.cboe.com/api/global/delayed_quotes/options/QQQ.json',
  SPY: 'https://cdn-api.cboe.com/api/global/delayed_quotes/options/SPY.json',
};
// Cotización sincronizada, sin clave. QQQ y SPY salen de Yahoo, vela de 1 minuto. El NQ sale del gráfico
// (su timestamp real, atrasado o no) y se divide por el ETF de ese mismo minuto. Yahoo NQ=F solo respalda
// si el gráfico no está o no comparte minuto con el ETF. Un precio suelto no entra en el ratio.
export const URLS_COTIZ = {
  NQ: 'https://query1.finance.yahoo.com/v8/finance/chart/NQ%3DF?interval=1m&range=1d&includePrePost=true',
  QQQ: 'https://query1.finance.yahoo.com/v8/finance/chart/QQQ?interval=1m&range=1d&includePrePost=true',
  SPY: 'https://query1.finance.yahoo.com/v8/finance/chart/SPY?interval=1m&range=1d&includePrePost=true',
};
export const VENTANA_VIVO_MS = 2 * 60 * 1000;
export const TOPE_ATRASO_MS = 20 * 60 * 1000;
// Mediana del ratio: las últimas 3 velas cerradas y alineadas. Con menos, se anota el respaldo.
export const VELAS_RATIO_MIN = 3;
export const VELAS_RATIO_MAX = 3;
export const CABECERAS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  Referer: 'https://www.cboe.com/',
  Origin: 'https://www.cboe.com',
  Accept: 'application/json',
};
export const R = 0.04;
export const MIN_ANIO = 525600;
export const PASOS_ZG = 50; // −50..+50 → 101 precios
export const PASO_ZG = 0.001; // 0.1 %
const LOG = 'gex.log';
const TOP5_LOG = 'gex-top5.jsonl';
const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
// 2.º strike por |GEX neto|. Se publica solo si |GEX| >= este tanto del Top. El Pine tiene el mismo defecto.
export const UMBRAL_TOP2 = 0.80;
// Bit nuevo, encima de los 5 de siempre (1, 2, 4, 8, 16). Un guardado viejo (0..31) sigue valiendo.
export const BIT_TOP2 = 32;
// Orden de los inputs en el Pine (in_0 = Mode, in_1..in_8 = niveles ETF).
export const INPUTS = [
  ['QQQ Call Wall', 'qqqCall'], ['QQQ Put Wall', 'qqqPut'], ['QQQ Top GEX', 'qqqTop'],
  ['SPY Call Wall', 'spyCall'], ['SPY Put Wall', 'spyPut'], ['SPY Top GEX', 'spyTop'],
  ['QQQ Zero Gamma', 'qqqZG'], ['SPY Zero Gamma', 'spyZG'],
  // Wall 2: appended so the original 8 keep their names and order (in_1..in_8).
  ['QQQ Call Wall 2', 'qqqCall2'], ['QQQ Put Wall 2', 'qqqPut2'],
  ['SPY Call Wall 2', 'spyCall2'], ['SPY Put Wall 2', 'spyPut2'],
  // v2: bitmask of levels with "double strength" (1 call wall, 2 put wall, 4 top GEX, 8 call wall 2, 16 put wall 2).
  ['QQQ Double flags', 'qqqFlags'], ['SPY Double flags', 'spyFlags'],
  // Top GEX 2, al final: un Pine viejo no tiene estos nombres y no se escriben.
  ['QQQ Top GEX 2', 'qqqTop2'], ['QQQ Top GEX 2 %', 'qqqTop2Pct'],
  ['SPY Top GEX 2', 'spyTop2'], ['SPY Top GEX 2 %', 'spyTop2Pct'],
  // 1 = neto positivo, −1 = neto negativo, 0 = sin signo (un Pine o un guardado viejo).
  // El tercer campo es el in_N del Pine de ahora (van después de Top GEX 2; el interruptor del 🔥 es in_65 y no se escribe).
  // Si getInputsInfo no trae el nombre, se usan solo cuando ese id existe. Un Pine viejo no tiene in_61 y no se toca.
  ['QQQ Top GEX sign', 'qqqTopSign', 'in_61'], ['QQQ Top GEX 2 sign', 'qqqTop2Sign', 'in_62'],
  ['SPY Top GEX sign', 'spyTopSign', 'in_63'], ['SPY Top GEX 2 sign', 'spyTop2Sign', 'in_64'],
];
// Everything after the original 8 is optional: if the chart's Pine has no input with that name it is skipped,
// unless that row has an in_N and the study actually has it (the four sign inputs). Keep this count in sync with the original 8 above.
export const INPUTS_BASE = 8;
// Precios de NQ ya convertidos. El Pine los dibuja tal cual cuando Mode = "Fixed NQ levels" y no los vuelve a
// multiplicar por el cierre vivo. Los nombres ya existían: no se agregan inputs ni se mueve su orden.
// [nombre en el Pine, clave, in_N de respaldo si getInputsInfo no trae el nombre]. Wall 2 solo si ese in_N existe.
export const INPUTS_NQ = [
  ['NQ: QQQ Call Wall', 'nqQqqCall', 'in_9'],
  ['NQ: QQQ Put Wall', 'nqQqqPut', 'in_10'],
  ['NQ: QQQ Top GEX', 'nqQqqTop', 'in_11'],
  ['NQ: SPY Call Wall', 'nqSpyCall', 'in_12'],
  ['NQ: SPY Put Wall', 'nqSpyPut', 'in_13'],
  ['NQ: SPY Top GEX', 'nqSpyTop', 'in_14'],
  ['NQ: QQQ Zero Gamma', 'nqQqqZG', 'in_15'],
  ['NQ: SPY Zero Gamma', 'nqSpyZG', 'in_16'],
  ['NQ / QQQ', 'nqRatioQqq', 'in_17'],
  ['NQ / SPY', 'nqRatioSpy', 'in_18'],
  ['NQ: QQQ Call Wall 2', 'nqQqqCall2', 'in_47'],
  ['NQ: QQQ Put Wall 2', 'nqQqqPut2', 'in_48'],
  ['NQ: SPY Call Wall 2', 'nqSpyCall2', 'in_49'],
  ['NQ: SPY Put Wall 2', 'nqSpyPut2', 'in_50'],
  // Después de los inputs de Wall 2 y de las banderas. Si el Pine no tiene ese in_N, no se adivina.
  ['NQ: QQQ Top GEX 2', 'nqQqqTop2', 'in_58'],
  ['NQ: SPY Top GEX 2', 'nqSpyTop2', 'in_59'],
];
// Ancho de la zona. El default viejo (0.10.68–0.13.3) era 20; el Pine nuevo arranca en 9.
// in_20 es el id de «Fixed: ± points» en el orden original. Si el nombre está, se usa ese id.
export const ANCHO_ZONA = { viejo: 20, nuevo: 9, nombre: 'Fixed: ± points', id: 'in_20' };
export function decidirMigracionAncho(valor, migrado) {
  if (migrado) return { migrar: false, marcar: true };
  const n = Number(valor);
  if (!Number.isFinite(n)) return { migrar: false, marcar: false };
  if (Math.abs(n - ANCHO_ZONA.viejo) <= 0.005) return { migrar: true, marcar: true, anterior: n, nuevo: ANCHO_ZONA.nuevo };
  return { migrar: false, marcar: true, anterior: n, nuevo: null };
}

const FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
});
const FMT_SEG = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
export function partesET(ms) {
  const p = Object.fromEntries(FMT.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, weekday: p.weekday };
}
export function relojET(ms) {
  const p = Object.fromEntries(FMT_SEG.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${p.hour}:${p.minute}:${p.second}`;
}
export function hoyET(ms) { const p = partesET(ms); return fechaClave(p.year, p.month, p.day); }
export function diaDeMercado(ms) {
  const p = partesET(ms);
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  return !FERIADOS.has(fechaClave(p.year, p.month, p.day));
}
// Última hora de HORAS_ET ya pasada hoy (ET), o null si aún no llega la primera.
// De las 09:25 a las 09:44 es el corte de las 09:25. De las 09:45 a las 09:59, el de las 09:45.
export function turnoActual(ms, horas = HORAS_ET) {
  if (!diaDeMercado(ms)) return null;
  const p = partesET(ms);
  const min = p.hour * 60 + p.minute;
  let turno = null;
  for (const h of horas) {
    const [hh, mm] = h.split(':').map(Number);
    if (hh * 60 + mm <= min) turno = h;
  }
  return turno ? `${hoyET(ms)} ${turno}` : null;
}

// d1 = (ln(S/K) + (r + iv²/2)·T) / (iv·√T); gamma = e^(−d1²/2) / √(2π) / (S·iv·√T)
export function gammaBS(S, K, iv, T, r = R) {
  if (!(S > 0) || !(K > 0) || !(iv > 0) || !(T > 0)) return 0;
  const raiz = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + iv * iv / 2) * T) / (iv * raiz);
  return Math.exp(-d1 * d1 / 2) * INV_SQRT_2PI / (S * iv * raiz);
}
export function gexDe(gamma, oi, spot) { return gamma * oi * 100 * spot * spot * 0.01; }

// Contratos de un vencimiento (clave YYYY-MM-DD), con OI > 0, antes de que expire (1 PM en media sesión).
export function contratosDeVencimiento(json, ahora, clave, { vencido = false } = {}) {
  const data = json && json.data;
  const spot = data && Number(data.current_price);
  const lista = data && Array.isArray(data.options) ? data.options : null;
  if (!(spot > 0) || !lista) throw new Error('JSON inválido');
  const out = [];
  let vence = null;
  for (const crudo of lista) {
    const op = parseOpcion(crudo && crudo.option);
    if (!op || fechaClave(op.year, op.month, op.day) !== clave) continue;
    const oi = Number(crudo.open_interest);
    if (!(oi > 0)) continue;
    vence = instanteExpira(op.year, op.month, op.day);
    const T = (vence - ahora) / 60000 / MIN_ANIO;
    const g = Number(crudo.gamma);
    const iv = Number(crudo.iv);
    // Después de las 16:00 el 0DTE ya venció. Si el guardado no trae el signo, se usa el gamma de CBOE
    // (no Black-Scholes con un T inventado) para no esperar a las 8:00.
    if (!(T > 0)) {
      if (!vencido || !(g > 0)) continue;
      out.push({ tipo: op.tipo, strike: op.strike, oi, gamma: g, iv: iv > 0 ? iv : 0, T: 1 / MIN_ANIO });
      continue;
    }
    out.push({ tipo: op.tipo, strike: op.strike, oi, gamma: g > 0 ? g : 0, iv: iv > 0 ? iv : 0, T });
  }
  return { spot, contratos: out, vence };
}

// Solo los contratos que vencen hoy (YYMMDD = hoy ET).
export function contratos0dte(json, ahora) {
  return contratosDeVencimiento(json, ahora, hoyET(ahora));
}

// El vencimiento más próximo que aún no expiró, con algún contrato de OI > 0.
export function proximoVencimiento(json, ahora) {
  const lista = json && json.data && Array.isArray(json.data.options) ? json.data.options : null;
  if (!lista) throw new Error('JSON inválido');
  let mejor = null;
  for (const crudo of lista) {
    const op = parseOpcion(crudo && crudo.option);
    if (!op) continue;
    if (!(Number(crudo.open_interest) > 0)) continue;
    const vence = instanteExpira(op.year, op.month, op.day);
    if (!(vence > ahora)) continue;
    const clave = fechaClave(op.year, op.month, op.day);
    if (!mejor || vence < mejor.vence) mejor = { clave, vence };
  }
  return mejor;
}

function mejor(mapa, valor) {
  let k = null; let v = -Infinity;
  for (const [strike, x] of mapa) { const s = valor(x); if (s > v) { v = s; k = strike; } }
  return k;
}

// 2nd-biggest strike by `valor`, kept only if |GEX| >= 50% of #1 and more than 2 strikes from every
// already-drawn level for that ETF (Call Wall 1, Put Wall 1, Top GEX). Equality counts as the same zone.
// paso = 1 (QQQ/SPY 0DTE are $1 strikes): skip if |k2 − level| ≤ 2. Returns null when the rule fails.
function segundo(mapa, valor, k1, ocupados, paso = 1) {
  if (k1 == null) return null;
  let k = null; let v = -Infinity;
  for (const [strike, x] of mapa) {
    if (strike === k1) continue;
    const s = valor(x);
    if (s > v) { v = s; k = strike; }
  }
  if (k == null) return null;
  const g1 = valor(mapa.get(k1));
  const g2 = valor(mapa.get(k));
  if (!(g2 > 0) || !(g2 >= 0.5 * g1)) return null; // a side with no GEX at all (g2 = 0) never gets a Wall 2
  for (const n of ocupados) {
    if (n == null) continue;
    if (Math.abs(k - n) <= 2 * paso) return null;
  }
  return k;
}

// v2 "double strength": the 2nd-biggest strike (>= 50% of #1, same test as segundo) sits on the EXACT same strike as a
// level already drawn (Call Wall 1, Put Wall 1, Top GEX). Within 2 strikes but not equal does NOT count. Returns the strike or null.
// That strike is written to the Wall 2 input (see nivelesEtf) so the label can name which Wall 2 landed there.
function duplicado(mapa, valor, k1, ocupados) {
  if (k1 == null) return null;
  let k = null; let v = -Infinity;
  for (const [strike, x] of mapa) {
    if (strike === k1) continue;
    const s = valor(x);
    if (s > v) { v = s; k = strike; }
  }
  if (k == null) return null;
  const g2 = valor(mapa.get(k));
  if (!(g2 > 0) || !(g2 >= 0.5 * valor(mapa.get(k1)))) return null;
  return ocupados.some(n => n != null && n === k) ? k : null;
}

// Call Wall 2 and Put Wall 2 on the same strike are both kept. The Pine draws one
// "Call + Put Wall 2" label and uses `fuerte` for the color: put only when |put GEX|
// is strictly larger; a tie stays with the call (bit 16 vs bit 8).
function mismoStrikeWall2(mapa, call2, put2) {
  if (call2 == null || put2 == null || call2 !== put2) return null;
  const x = mapa.get(call2) || { call: 0, put: 0 };
  return Math.abs(x.put) > x.call ? 'put' : 'call';
}

export function zeroGamma(contratos, spot, r = R) {
  const rejilla = [];
  for (let i = -PASOS_ZG; i <= PASOS_ZG; i++) {
    const S = spot * (1 + i * PASO_ZG);
    let neto = 0;
    for (const c of contratos) {
      const g = gexDe(gammaBS(S, c.strike, c.iv, c.T, r), c.oi, S);
      neto += c.tipo === 'P' ? -g : g;
    }
    rejilla.push({ S, neto });
  }
  let elegido = null;
  for (let i = 0; i < rejilla.length; i++) {
    const a = rejilla[i];
    let precio = null;
    if (a.neto === 0) precio = a.S;
    else if (i + 1 < rejilla.length) {
      const b = rejilla[i + 1];
      if (b.neto !== 0 && Math.sign(a.neto) !== Math.sign(b.neto)) precio = a.S + (b.S - a.S) * (a.neto / (a.neto - b.neto));
    }
    if (precio != null && (elegido == null || Math.abs(precio - spot) < Math.abs(elegido - spot))) elegido = precio;
  }
  return elegido;
}

function netoGex(x) { return (x && x.call || 0) + (x && x.put || 0); }
function absNeto(x) { return Math.abs(netoGex(x)); }
// 1 positivo, −1 negativo, 0 si el neto es 0 o no hay strike. El 0 no pinta paréntesis.
export function signoNumero(gex) {
  if (gex > 0) return 1;
  if (gex < 0) return -1;
  return 0;
}
export function signoMarca(codigo) {
  if (codigo > 0) return '+';
  if (codigo < 0) return '-';
  if (codigo === 0) return '0';
  return '—';
}

// 2.º mayor con el mismo desempate que `mejor` (el primero que se insertó gana el empate). Se salta el #1.
function segundoPor(mapa, valor, k1) {
  if (k1 == null) return null;
  let k = null; let v = -Infinity;
  for (const [strike, x] of mapa) {
    if (strike === k1) continue;
    const s = valor(x);
    if (s > v) { v = s; k = strike; }
  }
  return k;
}

function top5De(mapa) {
  const usados = new Set();
  const filas = [];
  for (let i = 0; i < 5; i++) {
    let k = null; let v = -Infinity;
    for (const [strike, x] of mapa) {
      if (usados.has(strike)) continue;
      const s = absNeto(x);
      if (s > v) { v = s; k = strike; }
    }
    if (k == null || !(v > 0)) break;
    usados.add(k);
    const neto = netoGex(mapa.get(k));
    filas.push({ n: filas.length + 1, strike: k, gex: Math.round(neto * 100) / 100, abs: v, signo: signoMarca(signoNumero(neto)) });
  }
  const base = filas.length ? filas[0].abs : 0;
  return filas.map(row => ({
    n: row.n,
    strike: row.strike,
    gex: row.gex,
    pct: base > 0 ? Math.round(100 * row.abs / base) : 0,
    ratio: base > 0 ? Math.round((row.abs / base) * 10000) / 10000 : 0,
    signo: row.signo,
  }));
}

function mergeTop2(strike, call, put, call2, put2) {
  if (strike == null) return null;
  const partes = [];
  if (strike === call) partes.push('call');
  if (strike === put) partes.push('put');
  if (strike === call2) partes.push('call2');
  if (strike === put2) partes.push('put2');
  return partes.length ? partes.join('+') : null;
}

function pasaUmbralTop2(g2, g1, umbral) {
  if (!(g2 > 0) || !(g1 > 0)) return false;
  return g2 >= g1 * umbral - Math.abs(g1) * 1e-9;
}

// Top GEX 2: el 2.º strike por |call+put|. No es Top 1 (se salta ese strike). Se muestra solo si
// |GEX| >= umbral del #1. `merge` nombra el muro del mismo strike (call, put, call2, put2); nunca «top».
export function evaluarTop2(mapa, top, call, put, call2, put2, umbralTop2 = UMBRAL_TOP2) {
  const umbral = Number.isFinite(umbralTop2) ? umbralTop2 : UMBRAL_TOP2;
  const top5 = top5De(mapa);
  const g1 = top != null && mapa.has(top) ? absNeto(mapa.get(top)) : 0;
  const k2 = segundoPor(mapa, absNeto, top);
  const g2 = k2 != null ? absNeto(mapa.get(k2)) : 0;
  const ratio = g1 > 0 && k2 != null ? g2 / g1 : null;
  const pct = ratio == null ? null : Math.round(ratio * 100);
  const pasa = k2 != null && k2 !== top && pasaUmbralTop2(g2, g1, umbral);
  const merge = pasa ? mergeTop2(k2, call, put, call2, put2) : null;
  const um = Math.round(umbral * 100);
  const pctTxt = ratio == null ? null : (Math.round(ratio * 10000) / 100).toFixed(2);
  const neto2 = k2 != null ? netoGex(mapa.get(k2)) : null;
  const signo2 = signoMarca(signoNumero(neto2));
  let texto;
  if (k2 == null) texto = 'oculto: no hay segundo strike';
  else if (!pasa) texto = `oculto: el #2 (${k2}) es ${pctTxt}% del #1, bajo el ${um}% signo ${signo2}`;
  else if (merge) texto = `mostrado ${pct}% en ${merge} (strike ${k2}): una línea, + Top GEX 2 y ⚡ signo ${signo2}`;
  else texto = `mostrado ${pct}% strike ${k2}: línea propia signo ${signo2}`;
  const netoTop = top != null && mapa.has(top) ? netoGex(mapa.get(top)) : 0;
  return {
    topSign: signoNumero(netoTop),
    top2: pasa ? k2 : null,
    top2Pct: pasa && pct != null ? pct : 0,
    // El input del signo del #2 solo va si la línea se publica. Si no, 0 = sin paréntesis.
    top2Sign: pasa ? signoNumero(neto2) : 0,
    top5,
    top2Info: {
      strike: k2,
      gex: neto2 == null ? null : Math.round(neto2 * 100) / 100,
      pct,
      ratio: ratio == null ? null : Math.round(ratio * 10000) / 10000,
      mostrado: pasa,
      merge,
      signo: k2 == null ? null : signo2,
      texto,
      umbral,
    },
  };
}

function sinTop2() {
  return {
    top2: null,
    top2Pct: 0,
    top5: [],
    topSign: 0,
    top2Sign: 0,
    top2Info: { strike: null, gex: null, pct: null, ratio: null, mostrado: false, merge: null, signo: null, texto: 'oculto: sin contratos', umbral: UMBRAL_TOP2 },
  };
}

export function nivelesEtf(json, ahora, r = R, claveVence, umbralTop2 = UMBRAL_TOP2, extra = {}) {
  const { spot, contratos, vence } = contratosDeVencimiento(json, ahora, claveVence || hoyET(ahora), { vencido: !!(extra && extra.vencido) });
  if (!contratos.length) return { spot, contratos: 0, call: null, put: null, top: null, call2: null, put2: null, flags: 0, zeroGamma: null, zgMs: 0, vence, ...sinTop2() };
  const porStrike = new Map();
  for (const c of contratos) {
    const gamma = c.gamma > 0 ? c.gamma : gammaBS(spot, c.strike, c.iv, c.T, r);
    const g = gexDe(gamma, c.oi, spot);
    const x = porStrike.get(c.strike) || { call: 0, put: 0 };
    if (c.tipo === 'C') x.call += g; else x.put -= g;
    porStrike.set(c.strike, x);
  }
  const call = mejor(porStrike, x => x.call);
  const put = mejor(porStrike, x => Math.abs(x.put));
  const top = mejor(porStrike, x => Math.abs(x.call + x.put));
  const ocupados = [call, put, top];
  const c2 = segundo(porStrike, x => x.call, call, ocupados);
  const p2 = segundo(porStrike, x => Math.abs(x.put), put, ocupados);
  // Exact overlap with a level already drawn is not a second line. Publish the strike anyway
  // so the Pine can name it ("Call Wall + Put Wall 2") instead of only drawing ⚡.
  const cDup = duplicado(porStrike, x => x.call, call, ocupados);
  const pDup = duplicado(porStrike, x => Math.abs(x.put), put, ocupados);
  const call2 = c2 != null ? c2 : cDup;
  const put2 = p2 != null ? p2 : pDup;
  // v2 flags (bits): 1 call wall, 2 put wall, 4 top GEX, 8 call wall 2, 16 put wall 2, 32 Top GEX 2.
  // Bits 1/2/4 = a Wall 2 sits on that level. Bits 8/16 = Call Wall 2 and Put Wall 2 share a
  // strike that is NOT already drawn; the bit is the stronger side's color (tie → call, bit 8).
  // Bit 32 = Top GEX 2 cae en un muro ya dibujado (call, put, call2 o put2). No se pone si va en su línea.
  let flags = 0;
  for (const k of [cDup, pDup]) {
    if (k == null) continue;
    if (k === call) flags |= 1;
    if (k === put) flags |= 2;
    if (k === top) flags |= 4;
  }
  const fuerte = mismoStrikeWall2(porStrike, c2, p2);
  if (fuerte === 'call') flags |= 8;
  else if (fuerte === 'put') flags |= 16;
  const top2Eval = evaluarTop2(porStrike, top, call, put, call2, put2, umbralTop2);
  if (top2Eval.top2Info.merge) flags |= BIT_TOP2;
  return {
    spot,
    contratos: contratos.length,
    call,
    put,
    top,
    call2,
    put2,
    topSign: top2Eval.topSign,
    top2: top2Eval.top2,
    top2Pct: top2Eval.top2Pct,
    top2Sign: top2Eval.top2Sign,
    top5: top2Eval.top5,
    top2Info: top2Eval.top2Info,
    flags,
    ...(() => { const t = Date.now(); const zg = zeroGamma(contratos, spot, r); return { zeroGamma: zg, zgMs: Date.now() - t }; })(),
    vence,
  };
}

// NQ = ETF × (NQ ÷ ETF), redondeado a 0.25 (el tick de NQ). Un strike se convierte una sola vez:
// Call Wall, Put Wall, Top GEX y los niveles «2» de ese strike reciben ese mismo precio.
export const TICK_NQ = 0.25;
export function aNq(nivel, nq, etf) {
  if (!(nivel > 0) || !(nq > 0) || !(etf > 0)) return null;
  return Math.round(nivel * (nq / etf) * 4) / 4;
}
export function aTickNq(v) {
  const n = Number(v);
  if (!(n > 0)) return 0;
  return Math.round(n * 4) / 4;
}

// Un corte: los 12 niveles (y el ratio NQ/ETF) quedan en un precio de NQ que ya no depende del tick.
// `nq` y `spot` tienen que ser del mismo instante. `fijarNq` no llama aquí con el NQ vivo y el `current_price`
// atrasado de CBOE: arma los niveles con `resolverLado`. Esta función queda para un par que ya viene sincronizado.
export function preciosNqFijos(q, s, nq) {
  if (!(nq > 0)) return null;
  const L = { qqq: q || {}, spy: s || {} };
  if (!(L.qqq.spot > 0) && !(L.spy.spot > 0)) return null;
  // Un strike, un precio. Zero Gamma no es un strike: se convierte aparte.
  const cache = new Map();
  const nivel = (sym, campo) => {
    const src = L[sym];
    const bruto = src[campo];
    if (!(bruto > 0) || !(src.spot > 0)) return 0;
    if (campo === 'zeroGamma') {
      const z = aNq(bruto, nq, src.spot);
      return z == null ? 0 : z;
    }
    const strike = redondeoEtf(bruto);
    const clave = `${sym}:${strike}`;
    if (!cache.has(clave)) {
      const p = aNq(strike, nq, src.spot);
      cache.set(clave, p == null ? 0 : p);
    }
    return cache.get(clave);
  };
  const out = {
    nqQqqCall: nivel('qqq', 'call'), nqQqqPut: nivel('qqq', 'put'), nqQqqTop: nivel('qqq', 'top'),
    nqSpyCall: nivel('spy', 'call'), nqSpyPut: nivel('spy', 'put'), nqSpyTop: nivel('spy', 'top'),
    nqQqqZG: nivel('qqq', 'zeroGamma'), nqSpyZG: nivel('spy', 'zeroGamma'),
    nqQqqCall2: nivel('qqq', 'call2'), nqQqqPut2: nivel('qqq', 'put2'),
    nqSpyCall2: nivel('spy', 'call2'), nqSpyPut2: nivel('spy', 'put2'),
    nqQqqTop2: nivel('qqq', 'top2'), nqSpyTop2: nivel('spy', 'top2'),
  };
  if (L.qqq.spot > 0) out.nqRatioQqq = Math.round((nq / L.qqq.spot) * 10000) / 10000;
  if (L.spy.spot > 0) out.nqRatioSpy = Math.round((nq / L.spy.spot) * 10000) / 10000;
  return out;
}

// `last_trade_time` de CBOE es la hora del print, en America/New_York y sin zona («2026-11-30T11:01:12»).
// El `timestamp` de arriba del JSON es la hora en que publicaron el archivo (UTC, casi «ahora»): no es la del precio.
export function instanteEnET(year, month, day, hour, minute, second = 0) {
  let utc = Date.UTC(year, month - 1, day, hour + 5, minute, second);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  for (let i = 0; i < 4; i++) {
    const partes = Object.fromEntries(fmt.formatToParts(new Date(utc)).map(p => [p.type, p.value]));
    const visto = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute, +partes.second);
    utc += Date.UTC(year, month - 1, day, hour, minute, second) - visto;
  }
  return utc;
}
export function horaPrecioCboe(json) {
  const data = json && json.data;
  const raw = data && (data.last_trade_time || data.lastTradeTime);
  if (raw == null || raw === '') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(raw).trim());
  if (!m) return null;
  return instanteEnET(+m[1], +m[2], +m[3], +m[4], +m[5], m[6] ? +m[6] : 0);
}
// `timestamp` es la publicación del archivo; `last_trade_time` es la hora del precio. Igual que marcasCboe en gex.mjs.
export function marcasSnapshot(json) {
  const data = (json && json.data) || {};
  const pub = json && json.timestamp != null && json.timestamp !== '' ? json.timestamp : data.timestamp;
  const precio = data.last_trade_time || data.lastTradeTime;
  return {
    publicado: pub != null && pub !== '' ? String(pub) : null,
    precio: precio != null && precio !== '' ? String(precio) : null,
  };
}
// '2026-12-02 10:00' → instante de ese minuto en Nueva York.
export function instanteTurno(turno) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(turno || ''));
  if (!m) return null;
  return instanteEnET(+m[1], +m[2], +m[3], +m[4], +m[5], 0);
}

function candidatoYahoo(precio, tiempo) {
  const p = Number(precio);
  const t = Number(tiempo);
  if (!(p > 0) || !(t > 0)) return null;
  return { precio: p, timeMs: t > 1e12 ? t : t * 1000 };
}
// regularMarketPrice y, si es más fresco, el pre o el post (a las 8:00 el regular puede ser el cierre de ayer).
export function cotizacionDeYahoo(json) {
  const res = json && json.chart && Array.isArray(json.chart.result) ? json.chart.result[0] : null;
  if (!res || !res.meta) return null;
  const meta = res.meta;
  const opciones = [
    candidatoYahoo(meta.regularMarketPrice, meta.regularMarketTime),
    candidatoYahoo(meta.preMarketPrice, meta.preMarketTime),
    candidatoYahoo(meta.postMarketPrice, meta.postMarketTime),
  ].filter(Boolean).sort((a, b) => b.timeMs - a.timeMs);
  const mejor = opciones[0] || null;
  const ts = Array.isArray(res.timestamp) ? res.timestamp : [];
  const closes = (((res.indicators || {}).quote || [])[0] || {}).close || [];
  const barras = [];
  for (let i = 0; i < ts.length; i++) {
    const precio = Number(closes[i]);
    const t = Number(ts[i]);
    if (precio > 0 && t > 0) barras.push({ timeMs: t * 1000, precio });
  }
  if (!mejor && !barras.length) return null;
  return { precio: mejor ? mejor.precio : null, timeMs: mejor ? mejor.timeMs : null, barras };
}

function porMinuto(barras) {
  const m = new Map();
  for (const b of barras || []) {
    if (!(b && b.precio > 0) || !(b.timeMs > 0)) continue;
    const min = Math.floor(b.timeMs / 60000) * 60000;
    const prev = m.get(min);
    if (!prev || b.timeMs >= prev.timeMs) m.set(min, b);
  }
  return m;
}
export function mediana(valores) {
  const a = [];
  for (const v of valores || []) {
    const n = Number(v);
    if (n > 0 && Number.isFinite(n)) a.push(n);
  }
  a.sort((x, y) => x - y);
  if (!a.length) return null;
  const i = Math.floor(a.length / 2);
  return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
}
// Velas de 1 min ya cerradas, NQ y ETF en el mismo minuto, de la más nueva a la más vieja (como mucho 3).
// La vela del minuto en curso no entra: todavía no cerró. Un minuto que solo está en un lado tampoco.
export function velasAlineadas(barrasNq, barrasEtf, ahora, topeMs = TOPE_ATRASO_MS) {
  const t = Number(ahora);
  if (!Number.isFinite(t)) return [];
  const minutoActual = Math.floor(t / 60000) * 60000;
  const nq = porMinuto(barrasNq);
  const etf = porMinuto(barrasEtf);
  const pares = [];
  for (const [min, b] of nq) {
    const e = etf.get(min);
    if (!e || !(b.precio > 0) || !(e.precio > 0)) continue;
    if (min >= minutoActual) continue;
    if (t - min > topeMs) continue;
    pares.push({ min, nq: b.precio, nqMs: b.timeMs, etf: e.precio, etfMs: e.timeMs, ratio: b.precio / e.precio });
  }
  pares.sort((a, b) => b.min - a.min);
  return pares.slice(0, VELAS_RATIO_MAX);
}

function ladoOk(fuente, nq, nqMs, etf, etfMs) {
  return { ok: true, fuente, nq, nqMs, etf, etfMs, ratio: Math.round((nq / etf) * 10000) / 10000 };
}
function ladoDeVelas(pares, fuente, aviso) {
  const m = mediana(pares.map(p => p.ratio));
  if (!(m > 0)) return null;
  return {
    ok: true,
    fuente,
    // Sin un par suelto: el strike se convierte con la mediana, no con la última vela.
    nq: null,
    nqMs: null,
    etf: null,
    etfMs: null,
    ratio: Math.round(m * 10000) / 10000,
    velas: pares.length,
    desdeMs: pares[pares.length - 1].min,
    hastaMs: pares[0].min,
    aviso: [aviso, `${minutoET(pares[pares.length - 1].min)}–${minutoET(pares[0].min)} ET`].filter(Boolean).join(' · '),
  };
}
function minutoDe(ms) { return Math.floor(Number(ms) / 60000) * 60000; }
function minutoET(ms) {
  const p = partesET(ms);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}
function extremoMinutos(barras) {
  let max = 0;
  for (const b of barras || []) {
    if (!(b && b.timeMs > 0)) continue;
    const min = minutoDe(b.timeMs);
    if (min > max) max = min;
  }
  return max;
}
// Minutos entre el reloj del corte y la vela más nueva del gráfico (la que todavía está abierta en ese feed).
// 0 o 1: tiempo real. 10: el NQ gratis de TradingView.
export function atrasoChartMin(barras, ahora) {
  const t = Number(ahora);
  const ultima = extremoMinutos(barras);
  if (!Number.isFinite(t) || !ultima) return null;
  return Math.round((minutoDe(t) - ultima) / 60000);
}
function textoAtraso(minutos) {
  if (minutos == null) return 'NQ chart';
  if (minutos <= 1) return 'NQ chart en vivo';
  return `NQ chart ${minutos} min atrasado`;
}
function esMarcoUnMinuto(barras) {
  const mins = [];
  for (const b of barras || []) {
    if (!(b && b.timeMs > 0)) continue;
    const min = Math.floor(b.timeMs / 60000) * 60000;
    if (!mins.includes(min)) mins.push(min);
  }
  mins.sort((a, b) => a - b);
  if (mins.length < 2) return true;
  let minD = Infinity;
  for (let i = 1; i < mins.length; i++) minD = Math.min(minD, mins[i] - mins[i - 1]);
  return minD <= 2 * 60 * 1000;
}
function cerradasNq(barras, ahora) {
  const t = Number(ahora);
  const minutoActual = Number.isFinite(t) ? minutoDe(t) : Infinity;
  const abierto = extremoMinutos(barras);
  const atraso = Number.isFinite(t) && abierto ? Math.round((minutoActual - abierto) / 60000) : 0;
  // La vela del minuto ET en curso no entra, aunque su primera operación todavía no haya llegado.
  // En un feed atrasado (2 min o más) la más nueva sigue abierta en ese feed: tampoco entra.
  // Con atraso 0 o 1 la anterior ya cerró. Así 10:00:00.3 y 10:00:47 usan las mismas tres velas.
  const quitarAbierta = atraso >= 2 ? abierto : 0;
  const out = [];
  for (const b of barras || []) {
    if (!(b && b.precio > 0) || !(b.timeMs > 0)) continue;
    const min = minutoDe(b.timeMs);
    if (min >= minutoActual) continue;
    if (quitarAbierta && min >= quitarAbierta) continue;
    out.push({ timeMs: b.timeMs, precio: b.precio });
  }
  return out;
}
// El NQ del ratio son las velas de 1 min ya cerradas del gráfico. Yahoo NQ=F solo si el chart no sirve,
// y el aviso dice por qué. Sin `chart` (una lectura vieja que solo trae el precio) se queda Yahoo, en silencio.
export function barrasNqDelCorte({ chart, yahooNq, ahora } = {}) {
  const yahoo = (yahooNq && yahooNq.barras) || [];
  const yahooDe = (causa) => ({ barras: yahoo, origen: 'yahoo', aviso: `NQ Yahoo (${causa})` });
  if (!chart) return { barras: yahoo, origen: 'yahoo', aviso: '' };
  if (chart.ok === false) return yahooDe(chart.motivo || 'sin datos del gráfico');
  if (!Array.isArray(chart.barras)) return { barras: yahoo, origen: 'yahoo', aviso: '' };
  const res = String(chart.resolucion || '');
  if (res && res !== '1') return yahooDe(`el gráfico está en ${res}, no en 1 minuto`);
  const barras = chart.barras.filter(b => b && b.precio > 0 && b.timeMs > 0);
  if (!barras.length) return yahooDe('el gráfico no trae velas');
  if (!res && !esMarcoUnMinuto(barras)) return yahooDe('el gráfico no está en 1 minuto');
  const cerradas = cerradasNq(barras, ahora);
  if (!cerradas.length) return yahooDe('el gráfico no trae velas de 1 minuto cerradas');
  return { barras: cerradas, origen: 'chart', aviso: textoAtraso(atrasoChartMin(barras, ahora)), atrasoMin: atrasoChartMin(barras, ahora) };
}
// Un lado (QQQ o SPY). Cada vela de NQ se divide por el ETF del mismo minuto, nunca por el precio de ahora.
// El 2 dic 2026 un NQ vivo partido por un ETF suelto movió los muros entre PCs.
// 1) Mediana de las últimas 3 velas de 1 min cerradas del gráfico, alineadas con el ETF de ese minuto.
// 2) Si hay menos de 3 pero al menos una, la mediana de esas (queda anotado).
// 3) Sin ningún par del mismo minuto: velas de Yahoo NQ=F alineadas, luego el print de CBOE, luego el ratio anterior.
export function resolverLado({ nqVivo, ahora, yahooNq, yahooEtf, barrasNq, avisoNq, origenNq, cboeSpot, cboeTimeMs, ratioPrevio, ventanaMs = VENTANA_VIVO_MS, topeMs = TOPE_ATRASO_MS } = {}) {
  const t = Number(ahora);
  const etf = yahooEtf || null;
  const vivoDisponible = !!(nqVivo > 0 && etf && etf.precio > 0 && etf.timeMs > 0 && Number.isFinite(t) && Math.abs(etf.timeMs - t) <= ventanaMs);
  let barras = Array.isArray(barrasNq) ? barrasNq : (yahooNq && yahooNq.barras);
  let avisoN = avisoNq || '';
  let origenUsado = origenNq === 'chart' ? 'chart' : 'yahoo';
  let pares = velasAlineadas(barras, etf && etf.barras, t, topeMs);
  if (origenNq === 'chart' && pares.length === 0) {
    origenUsado = 'yahoo';
    avisoN = [avisoN, 'sin pares del mismo minuto', 'NQ Yahoo'].filter(Boolean).join('; ');
    barras = (yahooNq && yahooNq.barras) || [];
    pares = velasAlineadas(barras, etf && etf.barras, t, topeMs);
  }
  const conOrigen = (lado) => {
    if (lado && typeof lado === 'object') lado.origenUsado = origenUsado;
    return lado;
  };
  const unir = (resto) => [avisoN, resto].filter(Boolean).join('; ');
  if (pares.length >= VELAS_RATIO_MIN) return conOrigen(ladoDeVelas(pares, 'mediana', avisoN));
  const avisoPocas = `pocas velas alineadas (${pares.length} de ${VELAS_RATIO_MIN})${vivoDisponible ? '; no uso el precio vivo' : ''}`;
  if (pares.length >= 1) return conOrigen(ladoDeVelas(pares, 'pocas', unir(avisoPocas)));
  if (cboeSpot > 0 && cboeTimeMs > 0 && Number.isFinite(t) && t - cboeTimeMs <= topeMs && cboeTimeMs - t <= 60000) {
    const min = Math.floor(cboeTimeMs / 60000) * 60000;
    let barra = null;
    for (const b of barras || []) {
      if (!(b && b.precio > 0) || !(b.timeMs > 0)) continue;
      if (Math.floor(b.timeMs / 60000) * 60000 !== min) continue;
      if (!barra || b.timeMs >= barra.timeMs) barra = b;
    }
    if (barra && Math.abs(barra.timeMs - cboeTimeMs) <= 60000) {
      const lado = ladoOk('cboe+nq', barra.precio, barra.timeMs, cboeSpot, cboeTimeMs);
      lado.aviso = unir(avisoPocas);
      return conOrigen(lado);
    }
  }
  if (ratioPrevio > 0) return conOrigen({ ok: true, fuente: 'anterior', ratio: ratioPrevio, nq: null, nqMs: null, etf: null, etfMs: null, aviso: unir(avisoPocas) });
  return conOrigen({ ok: false, fuente: 'ninguna', ratio: null, nq: null, nqMs: null, etf: null, etfMs: null, aviso: unir(avisoPocas) });
}

function anotarMetodo(lado, metodo) {
  if (!lado || !lado.ok) return lado;
  lado.metodo = metodo;
  const frase = metodo === 'directo' ? 'método directo' : `método ${metodo}`;
  if (!lado.aviso || !String(lado.aviso).includes(frase)) lado.aviso = [lado.aviso, frase].filter(Boolean).join(' · ');
  return lado;
}
// Mediana QQQ/SPY de las últimas 3 velas de 1 min cerradas y emparejadas por minuto.
export function ratioQqqSobreSpy(barrasQqq, barrasSpy, ahora, topeMs = TOPE_ATRASO_MS) {
  const pares = velasAlineadas(barrasQqq, barrasSpy, ahora, topeMs);
  if (!pares.length) return null;
  const m = mediana(pares.map(p => p.ratio));
  if (!(m > 0)) return null;
  return {
    ratio: Math.round(m * 10000) / 10000,
    velas: pares.length,
    desdeMs: pares[pares.length - 1].min,
    hastaMs: pares[0].min,
  };
}
// Con el chart atrasado, NQ/SPY de hace 10 min no sirve: se arma con el NQ/QQQ de esas velas y el QQQ/SPY de ahora.
// Chart en vivo y el respaldo de Yahoo se quedan en el cociente directo. El aviso dice qué método se usó.
export function ratiosDelCorte({ ahora, barrasNq, avisoNq, origenNq, atrasoMin, yahooNq, yahooQqq, yahooSpy, nqVivo, cboeQ, cboeS, ratioPrevioQ, ratioPrevioS } = {}) {
  const qqq = resolverLado({
    nqVivo, ahora, yahooNq, yahooEtf: yahooQqq, barrasNq, avisoNq, origenNq,
    cboeSpot: cboeQ && cboeQ.spot, cboeTimeMs: cboeQ && cboeQ.timeMs, ratioPrevio: ratioPrevioQ,
  });
  const directoSpy = () => resolverLado({
    nqVivo, ahora, yahooNq, yahooEtf: yahooSpy, barrasNq, avisoNq, origenNq,
    cboeSpot: cboeS && cboeS.spot, cboeTimeMs: cboeS && cboeS.timeMs, ratioPrevio: ratioPrevioS,
  });
  const atrasado = origenNq === 'chart' && qqq.origenUsado === 'chart' && atrasoMin >= 2
    && qqq.ok && (qqq.fuente === 'mediana' || qqq.fuente === 'pocas') && qqq.ratio > 0;
  let spy;
  if (atrasado) {
    const cruz = ratioQqqSobreSpy(yahooQqq && yahooQqq.barras, yahooSpy && yahooSpy.barras, ahora);
    if (cruz && cruz.ratio > 0) {
      spy = {
        ok: true,
        fuente: qqq.fuente,
        nq: null, nqMs: null, etf: null, etfMs: null,
        ratio: Math.round(qqq.ratio * cruz.ratio * 10000) / 10000,
        velas: qqq.velas,
        desdeMs: qqq.desdeMs,
        hastaMs: qqq.hastaMs,
        origenUsado: 'chart',
        metodo: 'NQ/QQQ × QQQ/SPY',
        aviso: [
          qqq.aviso,
          `método NQ/QQQ × QQQ/SPY ${cruz.velas} velas ${minutoET(cruz.desdeMs)}–${minutoET(cruz.hastaMs)} ET`,
        ].filter(Boolean).join(' · '),
      };
    } else spy = anotarMetodo(directoSpy(), 'directo (sin QQQ/SPY actual)');
  } else spy = anotarMetodo(directoSpy(), 'directo');
  anotarMetodo(qqq, 'directo');
  return { qqq, spy };
}

export function aNqRatio(nivel, ratio) {
  if (!(nivel > 0) || !(ratio > 0)) return null;
  return Math.round(nivel * ratio * 4) / 4;
}

const LADOS_NQ = {
  qqq: [
    ['call', 'nqQqqCall', 'qqqCall'], ['put', 'nqQqqPut', 'qqqPut'], ['top', 'nqQqqTop', 'qqqTop'],
    ['zeroGamma', 'nqQqqZG', 'qqqZG'], ['call2', 'nqQqqCall2', 'qqqCall2'], ['put2', 'nqQqqPut2', 'qqqPut2'],
    ['top2', 'nqQqqTop2', 'qqqTop2'],
  ],
  spy: [
    ['call', 'nqSpyCall', 'spyCall'], ['put', 'nqSpyPut', 'spyPut'], ['top', 'nqSpyTop', 'spyTop'],
    ['zeroGamma', 'nqSpyZG', 'spyZG'], ['call2', 'nqSpyCall2', 'spyCall2'], ['put2', 'nqSpyPut2', 'spyPut2'],
    ['top2', 'nqSpyTop2', 'spyTop2'],
  ],
};
function redondeoEtf(v) { return v > 0 ? Math.round(v * 100) / 100 : 0; }

function precioDeStrike(strike, lado) {
  if (!(strike > 0) || !lado || !lado.ok) return 0;
  const v = lado.nq > 0 && lado.etf > 0 ? aNq(strike, lado.nq, lado.etf) : aNqRatio(strike, lado.ratio);
  return v == null ? 0 : v;
}
// El primer nivel que ya tenía este strike (call, put, top, call2, put2, top2) presta su precio de NQ.
// Así un strike quieto no se mueve, y uno que acaba de coincidir no nace a un tick de distancia.
function precioPrevioStrike(strike, filas, previos) {
  if (!previos || !(strike > 0)) return 0;
  for (const [campo, claveNq, claveEtf] of filas) {
    if (campo === 'zeroGamma') continue;
    if (redondeoEtf(previos[claveEtf]) !== strike) continue;
    const prevNq = Number(previos[claveNq]);
    if (prevNq > 0) return aTickNq(prevNq);
  }
  return 0;
}
export function textoUnido(u) {
  const partes = (u && u.partes || []).join(' + ');
  let linea = `unidos por strike ${u.etf} ${u.strike}: ${partes}`;
  if (u && u.distintos && u.distintos.length > 1) {
    linea += ` (${u.distintos.map(p => aTickNq(p).toFixed(2)).join(' y ')} → ${aTickNq(u.precio).toFixed(2)})`;
  }
  return linea;
}
// Igual que el Pine: mismo strike del ETF, o precios de NQ a no más de un tick.
export function mismoNivel(etfA, yA, etfB, yB, tick = TICK_NQ) {
  const a = Number(etfA), b = Number(etfB), ya = Number(yA), yb = Number(yB);
  const strike = a > 0 && b > 0 && a === b;
  const cerca = ya > 0 && yb > 0 && Math.abs(ya - yb) <= tick + 1e-9;
  return strike || cerca;
}
// Un guardado puede traer el mismo strike con dos precios de NQ (un tick). Se queda el primero.
export function canonizarNiveles(valores) {
  const out = { ...(valores || {}) };
  const unidos = [];
  for (const [etf, filas] of [['QQQ', LADOS_NQ.qqq], ['SPY', LADOS_NQ.spy]]) {
    const grupos = new Map();
    for (const [campo, claveNq, claveEtf] of filas) {
      if (campo === 'zeroGamma') continue;
      const strike = redondeoEtf(out[claveEtf]);
      if (!(strike > 0)) continue;
      if (!grupos.has(strike)) grupos.set(strike, []);
      grupos.get(strike).push({ campo, claveNq });
    }
    for (const [strike, grupo] of grupos) {
      if (grupo.length < 2) continue;
      const llegados = [];
      for (const g of grupo) {
        const p = Number(out[g.claveNq]);
        if (!(p > 0)) continue;
        const t = aTickNq(p);
        if (!llegados.includes(t)) llegados.push(t);
      }
      const precio = llegados[0] || 0;
      if (!(precio > 0)) continue;
      for (const g of grupo) out[g.claveNq] = precio;
      unidos.push({ etf, strike, partes: grupo.map(g => g.campo), precio, distintos: llegados.length > 1 ? llegados : null });
    }
  }
  return { valores: out, unidos };
}
// Con fuente «anterior» un strike que no cambió conserva el precio de NQ ya escrito (no se recalcula con un ratio redondeado).
// Si varios niveles caen en ese strike, todos usan ese único precio: no se vuelve a convertir el que acaba de llegar.
export function aplicarLados(q, s, ladoQ, ladoS, previos, informe) {
  const out = {};
  const unidos = [];
  const poner = (etf, niv, lado, filas, claveRatio) => {
    if (!lado || !lado.ok) return;
    const grupos = new Map();
    for (const fila of filas) {
      const [campo, claveNq] = fila;
      if (campo === 'zeroGamma') continue;
      const strike = redondeoEtf(niv && niv[campo]);
      if (!(strike > 0)) { out[claveNq] = 0; continue; }
      if (!grupos.has(strike)) grupos.set(strike, []);
      grupos.get(strike).push(fila);
    }
    const canon = new Map();
    for (const [strike, grupo] of grupos) {
      let precio = lado.fuente === 'anterior' ? precioPrevioStrike(strike, filas, previos) : 0;
      if (!(precio > 0)) precio = precioDeStrike(strike, lado);
      canon.set(strike, precio);
      if (grupo.length < 2 || !(precio > 0)) continue;
      const llegados = [];
      for (const [, claveNq, claveEtf] of grupo) {
        const prevEtf = previos ? redondeoEtf(previos[claveEtf]) : 0;
        const prevNq = previos ? Number(previos[claveNq]) : NaN;
        const suelto = lado.fuente === 'anterior' && prevNq > 0 && prevEtf === strike
          ? aTickNq(prevNq)
          : precioDeStrike(strike, lado);
        if (suelto > 0 && !llegados.includes(suelto)) llegados.push(suelto);
      }
      unidos.push({ etf, strike, partes: grupo.map(g => g[0]), precio, distintos: llegados.length > 1 ? llegados : null });
    }
    for (const [campo, claveNq, claveEtf] of filas) {
      if (campo !== 'zeroGamma') {
        const strike = redondeoEtf(niv && niv[campo]);
        out[claveNq] = strike > 0 ? (canon.get(strike) || 0) : 0;
        continue;
      }
      const nivel = niv && niv[campo];
      const prevEtf = previos ? Number(previos[claveEtf]) : NaN;
      const prevNq = previos ? Number(previos[claveNq]) : NaN;
      let v = null;
      if (lado.fuente === 'anterior' && prevNq > 0 && redondeoEtf(nivel) === prevEtf && prevEtf > 0) v = prevNq;
      else if (lado.nq > 0 && lado.etf > 0) v = aNq(nivel, lado.nq, lado.etf);
      else v = aNqRatio(nivel, lado.ratio);
      out[claveNq] = v == null ? 0 : v;
    }
    if (lado.ratio > 0) out[claveRatio] = lado.ratio;
  };
  poner('QQQ', q, ladoQ, LADOS_NQ.qqq, 'nqRatioQqq');
  poner('SPY', s, ladoS, LADOS_NQ.spy, 'nqRatioSpy');
  if (informe) informe.unidos = unidos;
  return out;
}

function pxLog(v) { return !(v > 0) ? '—' : (Math.round(v * 100) / 100).toFixed(2); }
function tmLog(ms) { return ms > 0 ? new Date(ms).toISOString() : '—'; }
export function textoRatio(ratio) {
  if (!ratio) return '';
  const uno = (sym, etfNom, d) => {
    if (!d) return `ratio ${sym} ninguna`;
    const r = d.ratio > 0 ? Number(d.ratio).toFixed(4) : '—';
    const aviso = d.aviso ? ` · ${d.aviso}` : '';
    if (d.fuente === 'mediana' || d.fuente === 'pocas') {
      const n = d.velas || 0;
      return `ratio ${sym} ${d.fuente} ${n} velas ${tmLog(d.desdeMs)}–${tmLog(d.hastaMs)} = ${r}${aviso}`;
    }
    return `ratio ${sym} ${d.fuente || 'ninguna'} NQ ${pxLog(d.nq)} @ ${tmLog(d.nqMs)} ${etfNom} ${pxLog(d.etf)} @ ${tmLog(d.etfMs)} = ${r}${aviso}`;
  };
  const extra = ratio.error ? ` cotización ${ratio.error}` : '';
  return ` · ${uno('QQQ', 'QQQ', ratio.qqq)} · ${uno('SPY', 'SPY', ratio.spy)}${extra}`;
}

export async function bajarCotizacion(fetchImpl = globalThis.fetch) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 8000);
  const headers = { 'User-Agent': CABECERAS['User-Agent'], Accept: 'application/json' };
  try {
    const entradas = await Promise.all(['NQ', 'QQQ', 'SPY'].map(async (sym) => {
      try {
        const res = await fetchImpl(URLS_COTIZ[sym], { headers, signal: ac.signal });
        if (!res || !res.ok) return [sym, null];
        const json = typeof res.json === 'function' ? await res.json() : JSON.parse(await res.text());
        return [sym, cotizacionDeYahoo(json)];
      } catch { return [sym, null]; }
    }));
    const o = Object.fromEntries(entradas);
    return { nq: o.NQ || null, qqq: o.QQQ || null, spy: o.SPY || null };
  } finally { clearTimeout(timer); }
}

function signoInput(v) {
  const n = Number(v);
  if (n > 0) return 1;
  if (n < 0) return -1;
  return 0;
}
export function valoresInputs(q, s) {
  const r2 = v => (v > 0 ? Math.round(v * 100) / 100 : 0);
  return {
    qqqCall: r2(q && q.call), qqqPut: r2(q && q.put), qqqTop: r2(q && q.top),
    spyCall: r2(s && s.call), spyPut: r2(s && s.put), spyTop: r2(s && s.top),
    qqqZG: r2(q && q.zeroGamma), spyZG: r2(s && s.zeroGamma),
    qqqCall2: r2(q && q.call2), qqqPut2: r2(q && q.put2),
    spyCall2: r2(s && s.call2), spyPut2: r2(s && s.put2),
    qqqFlags: r2(q && q.flags), spyFlags: r2(s && s.flags),
    qqqTop2: r2(q && q.top2), qqqTop2Pct: r2(q && q.top2Pct),
    spyTop2: r2(s && s.top2), spyTop2Pct: r2(s && s.top2Pct),
    qqqTopSign: signoInput(q && q.topSign), qqqTop2Sign: signoInput(q && q.top2Sign),
    spyTopSign: signoInput(s && s.topSign), spyTop2Sign: signoInput(s && s.top2Sign),
  };
}

// Escribe los niveles ETF en el estudio «Gex - Put/Call Walls». Si el corte trae precios de NQ (`nqQqqCall` y el resto),
// pone Mode = "Fixed NQ levels" y escribe esos precios: el Pine no vuelve a multiplicar por el cierre vivo.
// Sin esos precios (un guardado viejo, o aún no hay lectura de NQ) deja Mode = "Live ratio" y no toca los NQ fijos.
// Solo se escriben los inputs que cambian (nunca la lista completa que devuelve getInputValues): esa lista trae también
// los inputs internos de Pine («text», «pineId», «pineVersion», «pineFeatures») y escribirlos de vuelta, ya sin su envoltorio
// {v, f, t}, deja el estudio dañado en TradingView («runtime error» / no se puede leer el Pine).
// Si el estudio ya está dañado (TradingView lo dejó sin inputs) y `reparar` es true, se quita del gráfico para que la granja lo reinstale.
export function expresionAplicar(valores, { nombre = GEX_WALLS_NOMBRE, studyId = '', reparar = false } = {}) {
  const job = JSON.stringify({ nombre, studyId: String(studyId || ''), valores, inputs: INPUTS, base: INPUTS_BASE, inputsNq: INPUTS_NQ, reparar: !!reparar });
  return `(async function(){
    var J=${job};
    var api=window.TradingViewApi; if(!api||typeof api.activeChart!=='function') return {ok:false,motivo:'sin-tv'};
    var c=null; try{ c=api.activeChart(); }catch(e){} if(!c) return {ok:false,motivo:'sin-tv'};
    function buscar(){
      var lista=[]; try{ lista=c.getAllStudies()||[]; }catch(e){}
      var porNombre='';
      for(var i=0;i<lista.length;i++){
        var s=lista[i]||{};
        var n=String(s.name||s.title||s.description||'').trim().toLowerCase();
        if(J.studyId && String(s.id)===J.studyId) return String(s.id);
        if(!porNombre && n===J.nombre.toLowerCase()) porNombre=String(s.id);
      }
      return porNombre;
    }
    function lee(st){ try{ if(st&&typeof st.isVisible==='function') return st.isVisible()!==false; }catch(e){} return null; }
    // TradingView puede devolver los decimales un poco distintos (float32): se compara con tolerancia de medio centavo.
    function igual(a,b){
      if(typeof b==='number'||typeof a==='number'){ var x=Number(a), y=Number(b); return isFinite(x)&&isFinite(y)&&Math.abs(x-y)<=0.005; }
      return String(a)===String(b);
    }
    var id=buscar(); if(!id) return {ok:false,motivo:'no está en el gráfico'};
    var st=null; try{ st=c.getStudyById(id); }catch(e){}
    if(!st||typeof st.getInputValues!=='function'||typeof st.setInputValues!=='function') return {ok:false,motivo:'sin inputs'};
    var nombres={}; try{ var info=typeof st.getInputsInfo==='function'?st.getInputsInfo():[]; for(var k=0;k<info.length;k++){ var it=info[k]; if(!it||String(it.type||'').toLowerCase()==='color') continue; var nom=''; if(it.name&&String(it.name).trim()&&String(it.name).trim()!==String(it.id||'')) nom=String(it.name).trim(); else if(it.title&&String(it.title).trim()&&String(it.title).trim()!==String(it.id||'')) nom=String(it.title).trim(); if(nom&&!nombres[nom]) nombres[nom]=it.id; } }catch(e){}
    var actual=st.getInputValues()||[];
    function esta(id){ for(var e=0;e<actual.length;e++){ if(String(actual[e].id)===String(id)) return true; } return false; }
    var ids={}; ids.mode=nombres['Mode']||'in_0';
    // El signo no depende del modo: Live, Fixed NQ levels y el reaplicar del reinicio pasan por aquí.
    // Sin nombre (getInputsInfo caído) el signo usa su in_N, igual que los precios de NQ. Las banderas siguen sin adivinarse.
    for(var m=0;m<J.inputs.length;m++){ var fila=J.inputs[m]; var hallado=nombres[fila[0]]; if(hallado&&esta(hallado)) ids[fila[1]]=hallado; else if(m<J.base) ids[fila[1]]='in_'+(m+1); else if(fila[2]&&esta(fila[2])) ids[fila[1]]=fila[2]; }
    function marcaSigno(v){ var n=Number(v); if(n>0) return '+'; if(n<0) return '-'; if(n===0) return '0'; return '?'; }
    function textoSignos(lista){
      var def=[['qqqTopSign','QQQ top'],['qqqTop2Sign','QQQ top 2'],['spyTopSign','SPY top'],['spyTop2Sign','SPY top 2']];
      var partes=[], fuente=lista||[];
      for(var i=0;i<def.length;i++){
        var clave=def[i][0], etq=def[i][1], sid=ids[clave];
        if(!sid){ partes.push(etq+' sin input'); continue; }
        var visto, hay=false;
        for(var j=0;j<fuente.length;j++){ if(String(fuente[j].id)===String(sid)){ visto=fuente[j].value; hay=true; break; } }
        partes.push(etq+' '+marcaSigno(hay?visto:NaN)+' ('+sid+'='+(hay?visto:'?')+')');
      }
      return partes.join(' · ');
    }
    var quiero={};
    var fijo=false;
    // Solo se congela si este corte trae precios de NQ y el estudio tiene los inputs de QQQ y de SPY.
    if(J.valores && J.valores.nqQqqCall!==undefined && J.inputsNq){
      for(var ni=0;ni<J.inputsNq.length;ni++){
        var def=J.inputsNq[ni], nk=def[1];
        if(J.valores[nk]===undefined) continue;
        var nid=nombres[def[0]]||'';
        if(!nid || !esta(nid)) nid=(def[2] && esta(def[2]))?def[2]:'';
        if(nid) ids[nk]=nid;
      }
      if(ids.nqQqqCall && ids.nqSpyCall){
        fijo=true;
        for(var ni2=0;ni2<J.inputsNq.length;ni2++){
          var nk2=J.inputsNq[ni2][1];
          if(ids[nk2] && J.valores[nk2]!==undefined) quiero[ids[nk2]]=J.valores[nk2];
        }
      }
    }
    quiero[ids.mode]=fijo?'Fixed NQ levels':'Live ratio';
    for(var m2=0;m2<J.inputs.length;m2++){ var clave=J.inputs[m2][1]; if(ids[clave] && (m2<J.base || J.valores[clave]!==undefined)) quiero[ids[clave]]=J.valores[clave]; }
    var esperados=Object.keys(quiero).length;
    function tiene(k){ return Object.prototype.hasOwnProperty.call(quiero,k); }
    var vistos=0; for(var a=0;a<actual.length;a++){ if(tiene(actual[a].id)) vistos++; }
    // Estudio dañado: TradingView lo dejó sin sus inputs (ninguno de los in_N). Se quita para que la granja lo reinstale limpio.
    function danado(lista){ if(!lista.length) return true; for(var d=0;d<lista.length;d++){ if(/^in_\\d+$/.test(String(lista[d].id))) return false; } return true; }
    if(vistos===0 && danado(actual)){
      if(J.reparar && typeof c.removeEntity==='function'){ try{ c.removeEntity(id); return {ok:false, motivo:'estudio dañado: lo quité para reinstalarlo', danado:true, quitado:true, studyId:id, signos:textoSignos(actual)}; }catch(e){} }
      return {ok:false, motivo:'estudio dañado', danado:true, studyId:id, signos:textoSignos(actual)};
    }
    if(vistos<esperados) return {ok:false,motivo:'inputs distintos ('+vistos+')', signos:textoSignos(actual)};
    var cambios=[];
    for(var a2=0;a2<actual.length;a2++){ if(tiene(actual[a2].id) && !igual(actual[a2].value,quiero[actual[a2].id])) cambios.push({id:actual[a2].id, value:quiero[actual[a2].id]}); }
    var ya=[]; for(var y=0;y<actual.length;y++){ if(tiene(actual[y].id)) ya.push(actual[y].id+'='+actual[y].value); }
    if(!cambios.length) return {ok:true, studyId:id, aplicados:vistos, cambio:false, visible:lee(st), leidos:ya.join(' '), motivo:'', signos:textoSignos(actual)};
    // El ojo manda: lo que tenía antes de escribir (visible u oculto) es lo que queda después.
    var vis=lee(st);
    st.setInputValues(cambios);
    // Cada input reejecuta el Pine: se espera a que TradingView termine (hasta ~6 s) y se confirma leyendo de nuevo.
    var id2=id, st2=st, bien=0, despues=[];
    for(var w=0;w<20;w++){
      await new Promise(function(r){ setTimeout(r,300); });
      id2=buscar()||id2; try{ st2=c.getStudyById(id2)||st2; }catch(e){}
      despues=(st2&&st2.getInputValues&&st2.getInputValues())||[]; bien=0;
      for(var b2=0;b2<despues.length;b2++){ if(tiene(despues[b2].id) && igual(despues[b2].value,quiero[despues[b2].id])) bien++; }
      if(bien===vistos) break;
    }
    var restaurado=false;
    if(vis!==null && st2 && lee(st2)!==vis){
      try{ st2.setVisible(vis); restaurado=true; }catch(e){}
      if(lee(st2)!==vis){ try{
        var w2=api._activeChartWidgetWV.value()._chartWidget; var mo=w2.model(); var inner=mo.model?mo.model():mo; var all=inner.dataSources?inner.dataSources():[];
        for(var z=0;z<all.length;z++){ var sid=''; try{ sid=all[z].id&&(typeof all[z].id==='function'?all[z].id():all[z].id); }catch(e){}
          if(String(sid)===String(id2)){ var pv=all[z].properties&&all[z].properties().visible; if(pv&&typeof pv.setValue==='function'){ pv.setValue(vis); restaurado=true; } } }
      }catch(e){} }
    }
    var roto=bien===0 && danado(despues);
    var leidos=[]; for(var l=0;l<despues.length;l++){ if(tiene(despues[l].id)) leidos.push(despues[l].id+'='+despues[l].value); }
    return {leidos:leidos.join(' '), ok:bien===vistos, studyId:id2, aplicados:bien, cambio:true, restaurado:restaurado, visible:lee(st2), danado:roto||undefined, motivo:bien===vistos?'':(roto?'estudio dañado tras escribir':'no se confirmaron los inputs'), signos:textoSignos(despues)};
  })()`;
}

// Lee «Fixed: ± points» y, si todavía no se migró y vale exactamente 20, lo deja en 9.
// setInputValues recibe solo ese input. El resto del estudio no se escribe.
export function expresionMigrarAncho({ migrado = false, nombre = GEX_WALLS_NOMBRE, studyId = '' } = {}) {
  const job = JSON.stringify({
    nombre,
    studyId: String(studyId || ''),
    migrado: !!migrado,
    nombreInput: ANCHO_ZONA.nombre,
    idRespaldo: ANCHO_ZONA.id,
    viejo: ANCHO_ZONA.viejo,
    nuevo: ANCHO_ZONA.nuevo,
  });
  return `(async function(){
    var J=${job};
    var api=window.TradingViewApi; if(!api||typeof api.activeChart!=='function') return {ok:false,motivo:'sin-tv'};
    var c=null; try{ c=api.activeChart(); }catch(e){} if(!c) return {ok:false,motivo:'sin-tv'};
    function buscar(){
      var lista=[]; try{ lista=c.getAllStudies()||[]; }catch(e){}
      var porNombre='';
      for(var i=0;i<lista.length;i++){
        var s=lista[i]||{};
        var n=String(s.name||s.title||s.description||'').trim().toLowerCase();
        if(J.studyId && String(s.id)===J.studyId) return String(s.id);
        if(!porNombre && n===J.nombre.toLowerCase()) porNombre=String(s.id);
      }
      return porNombre;
    }
    var id=buscar(); if(!id) return {ok:false,motivo:'no está en el gráfico'};
    var st=null; try{ st=c.getStudyById(id); }catch(e){}
    if(!st||typeof st.getInputValues!=='function'||typeof st.setInputValues!=='function') return {ok:false,motivo:'sin inputs'};
    var nombres={};
    try{
      var info=typeof st.getInputsInfo==='function'?st.getInputsInfo():[];
      for(var k=0;k<info.length;k++){
        var it=info[k]; if(!it) continue;
        var nom='';
        if(it.name&&String(it.name).trim()&&String(it.name).trim()!==String(it.id||'')) nom=String(it.name).trim();
        else if(it.title&&String(it.title).trim()&&String(it.title).trim()!==String(it.id||'')) nom=String(it.title).trim();
        if(nom&&!nombres[nom]) nombres[nom]=it.id;
      }
    }catch(e2){}
    var actual=st.getInputValues()||[];
    function esta(x){ for(var e=0;e<actual.length;e++){ if(String(actual[e].id)===String(x)) return true; } return false; }
    var idIn=nombres[J.nombreInput]||'';
    if(!idIn||!esta(idIn)) idIn=(J.idRespaldo&&esta(J.idRespaldo))?J.idRespaldo:'';
    if(!idIn) return {ok:false,motivo:'sin ancho'};
    var valor=null, hay=false;
    for(var i=0;i<actual.length;i++){ if(String(actual[i].id)===String(idIn)){ valor=actual[i].value; hay=true; break; } }
    if(!hay) return {ok:false,motivo:'sin ancho'};
    if(J.migrado) return {ok:true,migrado:true,valor:valor,escrito:false,id:String(idIn)};
    var n=Number(valor);
    if(!(isFinite(n)&&Math.abs(n-J.viejo)<=0.005)) return {ok:true,valor:valor,escrito:false,visto:true,id:String(idIn)};
    st.setInputValues([{id:idIn,value:J.nuevo}]);
    var bien=false;
    for(var w=0;w<5;w++){
      await new Promise(function(r){ setTimeout(r,50); });
      var despues=[]; try{ despues=(st.getInputValues&&st.getInputValues())||[]; }catch(e3){ despues=[]; }
      for(var b=0;b<despues.length;b++){
        if(String(despues[b].id)===String(idIn)&&Math.abs(Number(despues[b].value)-J.nuevo)<=0.005) bien=true;
      }
      if(bien) break;
    }
    if(!bien) return {ok:false,motivo:'no se confirmó el ancho',valor:valor,escrito:false,id:String(idIn)};
    return {ok:true,valor:valor,anterior:n,nuevo:J.nuevo,escrito:true,id:String(idIn)};
  })()`;
}

// Precio y velas del gráfico activo, una lectura por corte. El futuro ya cotiza en pre-market (antes de las 9:30).
// Solo NQ o MNQ: el precio es el mismo. Otro símbolo no se usa, para no clavar los muros en un mercado distinto.
// Las velas son las mismas filas de 1 min que ya lee la granja (tiempo en value[0], cierre en value[4]).
export function expresionPrecioNq() {
  return `(function(){
    try{
      var api=window.TradingViewApi; if(!api||!api._activeChartWidgetWV) return {ok:false,motivo:'sin-tv'};
      var w=api._activeChartWidgetWV.value()._chartWidget;
      var ms=w.model().mainSeries();
      var sym=''; try{ sym=String(ms.symbol()||''); }catch(e){}
      var fr=''; try{ var si=ms.symbolInfo&&ms.symbolInfo(); fr=si&&si.front_contract?String(si.front_contract):''; }catch(e2){}
      var nombre=(fr||sym).toUpperCase().replace(/^.*:/,'');
      if(!/^M?NQ/.test(nombre)) return {ok:false,motivo:'el gráfico no es NQ',symbol:sym,front:fr};
      var res='';
      try{ var ac=api.activeChart&&api.activeChart(); if(ac&&typeof ac.resolution==='function') res=String(ac.resolution()||''); }catch(eR){}
      var bars=null; try{ bars=ms.bars&&ms.bars(); }catch(eB){}
      var raw=[];
      try{
        if(bars&&bars._items&&bars._items.length){
          var a=bars._items, i0=Math.max(0, a.length-12);
          for(var i=i0;i<a.length;i++) if(a[i]) raw.push(a[i]);
        } else if(bars&&typeof bars.last==='function'){
          var last=bars.last(); if(last) raw.push(last);
        }
      }catch(eI){}
      var px=NaN; try{ px=+bars.last().value[4]; }catch(e3){}
      var barras=[];
      for(var j=0;j<raw.length;j++){
        var v=raw[j].value!=null?raw[j].value:raw[j];
        if(!v) continue;
        var t=+v[0], c=+v[4];
        if(!(c>0)||!(t>1e8)) continue;
        if(t<1e12) t=Math.round(t*1000);
        barras.push({timeMs:t, precio:c});
      }
      if(!(px>0)&&barras.length) px=barras[barras.length-1].precio;
      if(!(px>0)) return {ok:false,motivo:'sin precio',symbol:sym,front:fr,resolucion:res,barras:barras};
      return {ok:true,price:px,symbol:sym,front:fr,resolucion:res,barras:barras};
    }catch(e){ return {ok:false,motivo:String(e&&e.message||e)}; }
  })()`;
}

export async function bajarEtf(sym, fetchImpl = globalThis.fetch) {
  const t0 = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 20000);
  let res;
  try { res = await fetchImpl(URLS[sym], { headers: CABECERAS, signal: ac.signal }); }
  finally { clearTimeout(timer); }
  if (!res || !res.ok) throw new Error(`${sym} HTTP ${res && res.status ? res.status : 'sin respuesta'}`);
  const texto = await res.text();
  let json;
  try { json = JSON.parse(texto); } catch { throw new Error(`${sym} JSON inválido`); }
  return { json, bytes: Buffer.byteLength(texto), ms: Date.now() - t0 };
}

function n2(v) { return v == null || !Number.isFinite(v) ? '—' : (Math.round(v * 100) / 100).toString(); }
function fmtMarca(m) {
  if (!m || (!m.precio && !m.publicado)) return 'precio — publicado —';
  return `precio ${m.precio || '—'} publicado ${m.publicado || '—'}`;
}
// Hora del corte, hora en que corrió, retraso en segundos y la hora real del JSON de CBOE.
function sufijoCorte(r) {
  const partes = [];
  const slot = instanteTurno(r && r.turno);
  const corrido = Date.parse(r && r.at || '');
    if (slot > 0 && Number.isFinite(corrido)) {
      const retraso = Math.max(0, Math.round((corrido - slot) / 1000));
      let txt = `corte ${String(r.turno).slice(-5)} corrido ${relojET(corrido)} retraso ${retraso} s`;
      if (retraso > 0 && r.causaRetraso) txt += ` · ${r.causaRetraso}`;
      partes.push(txt);
    }
  const q = r && r.qqq && r.qqq.cboeMarcas;
  const s = r && r.spy && r.spy.cboeMarcas;
  if (q || s) partes.push(`CBOE QQQ ${fmtMarca(q)} · CBOE SPY ${fmtMarca(s)}`);
  return partes.length ? ` · ${partes.join(' · ')}` : '';
}
export function lineaWalls(r) {
  const at = r.at || new Date().toISOString();
  const cab = `${at} walls ${r.turno || 'arranque'}`;
  if (r.error && r.qqqMs == null) return `${cab} error: ${r.error}`;
  const q = r.qqq || {}; const s = r.spy || {};
  const t = `descarga QQQ ${r.qqqMs} ms · SPY ${r.spyMs} ms · cálculo ${r.calculoMs} ms (zero γ ${r.zgMs} ms) · aplicar ${r.aplicarMs == null ? '—' : r.aplicarMs + ' ms'} · total ${r.totalMs} ms`;
  const niv = `QQQ ${n2(q.spot)} call ${n2(q.call)} put ${n2(q.put)} top ${n2(q.top)} zg ${n2(q.zeroGamma)} (${q.contratos || 0}) · SPY ${n2(s.spot)} call ${n2(s.call)} put ${n2(s.put)} top ${n2(s.top)} zg ${n2(s.zeroGamma)} (${s.contratos || 0}) · call2/put2 QQQ ${n2(q.call2)}/${n2(q.put2)} SPY ${n2(s.call2)}/${n2(s.put2)} · ⚡ QQQ ${q.flags || 0} SPY ${s.flags || 0} · Top GEX 2 QQQ ${q.top2Info ? q.top2Info.texto : '—'} · Top GEX 2 SPY ${s.top2Info ? s.top2Info.texto : '—'} · signo top QQQ ${signoMarca(q.topSign)} SPY ${signoMarca(s.topSign)}`;
  const fijo = r.nq > 0 ? ` · NQ ${n2(r.nq)} fijo` : '';
  return `${cab} ${t} · ${niv}${fijo}${textoRatio(r.ratio)}${sufijoCorte(r)}${r.error ? ` · error: ${r.error}` : r.nota ? ` · ${r.nota}` : ''}`;
}

const GUARDADO = 'gex-niveles.json';
const ANCHO_FLAG = 'gex-ancho-zona.json';
function leerAnchoMigrado(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, ANCHO_FLAG), 'utf8'));
    return !!(j && j.migrado === true);
  } catch { return false; }
}
function guardarAnchoMigrado(dir, extra) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `${ANCHO_FLAG}.tmp-${process.pid}`);
    fs.writeFileSync(tmp, JSON.stringify({ migrado: true, ...(extra || {}) }));
    fs.renameSync(tmp, path.join(dir, ANCHO_FLAG));
    return true;
  } catch { return false; }
}
function leerGuardado(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, GUARDADO), 'utf8'));
    if (!j || !j.valores || typeof j.valores !== 'object' || !j.turno) return null;
    // The original 8 keys must be present. Wall 2 keys may be missing in an older save; fill them with 0.
    const base = ['qqqCall', 'qqqPut', 'qqqTop', 'spyCall', 'spyPut', 'spyTop', 'qqqZG', 'spyZG'];
    if (!base.every(k => Number.isFinite(Number(j.valores[k])))) return null;
    const clavesSigno = ['qqqTopSign', 'qqqTop2Sign', 'spyTopSign', 'spyTop2Sign'];
    const faltaSigno = clavesSigno.some(k => !Number.isFinite(Number(j.valores[k])));
    for (const [, k] of INPUTS) {
      if (!Number.isFinite(Number(j.valores[k]))) j.valores[k] = 0;
    }
    const nq = Number(j.nq);
    const canon = canonizarNiveles(j.valores);
    return { turno: String(j.turno), at: String(j.at || ''), valores: canon.valores, nq: nq > 0 ? nq : null, qqq: {}, spy: {}, qqqMs: 0, spyMs: 0, calculoMs: 0, zgMs: 0, t0: Date.now(), faltaSigno, unidosCargados: canon.unidos };
  } catch { return null; }
}
function guardar(dir, u) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `${GUARDADO}.tmp-${process.pid}`);
    const guardado = { turno: u.turno, at: u.at, valores: u.valores };
    if (u.nq > 0) guardado.nq = u.nq;
    fs.writeFileSync(tmp, JSON.stringify(guardado));
    fs.renameSync(tmp, path.join(dir, GUARDADO));
  } catch {}
}

function anotar(dir, texto) {
  try { fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(path.join(dir, LOG), texto + '\n'); } catch {}
}

export function textoTop5(sym, niv) {
  const info = (niv && niv.top2Info) || { texto: 'oculto: sin datos' };
  const filas = (niv && niv.top5) || [];
  const lista = filas.length
    ? filas.map(f => `#${f.n} ${f.strike} gex ${f.gex} signo ${f.signo || '—'} ${f.pct}%`).join(' · ')
    : 'sin strikes';
  return `${sym} ${lista} · Top GEX 2 ${info.texto}`;
}

export function registroTop5(r, umbral = UMBRAL_TOP2) {
  const lado = (niv) => {
    const info = (niv && niv.top2Info) || {};
    return {
      top5: (niv && niv.top5) || [],
      top2: {
        strike: info.strike == null ? null : info.strike,
        gex: info.gex == null ? null : info.gex,
        pct: info.pct == null ? null : info.pct,
        ratio: info.ratio == null ? null : info.ratio,
        signo: info.signo == null ? null : info.signo,
        mostrado: !!info.mostrado,
        merge: info.merge || null,
        porque: info.texto || 'oculto: sin datos',
      },
      topSigno: signoMarca(niv && niv.topSign),
    };
  };
  return { at: r.at, turno: r.turno || null, umbral, qqq: lado(r.qqq), spy: lado(r.spy) };
}

// Una línea legible en gex.log y un jsonl (top 5, % del #1, y si Top GEX 2 se muestra o no y por qué).
export function anotarTop5(dir, r) {
  const um = Math.round(UMBRAL_TOP2 * 100);
  anotar(dir, `${r.at} top5 ${r.turno || 'arranque'} umbral ${um}% · ${textoTop5('QQQ', r.qqq)} · ${textoTop5('SPY', r.spy)}`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, TOP5_LOG), JSON.stringify(registroTop5(r)) + '\n');
  } catch {}
}

export function crearGexWalls(opts = {}) {
  if (!opts.dir) throw new Error('gex-walls: falta dir');
  const ahora = opts.ahora || (() => Date.now());
  const bloqueado = opts.bloqueado || (() => false); // panel de operar o trade abierto
  const visible = opts.visible || (() => true); // el ojo: apagado = no baja ni calcula
  const bajar = opts.bajar || (sym => bajarEtf(sym, opts.fetch));
  const aplicar = opts.aplicar || (async () => ({ ok: false, motivo: 'sin-tv' }));
  const horas = opts.horas || HORAS_ET;
  let hecho = null; // turno ya calculado
  let arranque = true;
  // Lo último calculado se guarda: tras un reinicio, una actualización del indicador o un feriado se vuelve a poner lo de antes.
  let ultimo = leerGuardado(opts.dir); // { turno, at, valores, qqq, spy }
  if (ultimo && Array.isArray(ultimo.unidosCargados) && ultimo.unidosCargados.some(u => u.distintos && u.distintos.length > 1)) {
    const atCarga = new Date(ahora()).toISOString();
    for (const u of ultimo.unidosCargados) {
      if (u.distintos && u.distintos.length > 1) anotar(opts.dir, `${atCarga} ${textoUnido(u)}`);
    }
    guardar(opts.dir, ultimo);
  }
  // Último ratio que sí salió de precios del mismo instante. Si la cotización falla, se reusa y no se parte el NQ vivo entre el spot atrasado.
  let ratioPrevio = {
    qqq: ultimo && Number(ultimo.valores.nqRatioQqq) > 0 ? Number(ultimo.valores.nqRatioQqq) : null,
    spy: ultimo && Number(ultimo.valores.nqRatioSpy) > 0 ? Number(ultimo.valores.nqRatioSpy) : null,
  };
  let aplicadoFirma = '';
  let estadoTxt = 'pendiente';
  let ocupado = false;
  let timer = null;
  let falloHasta = 0;
  let ultimoMotivo = '';
  let verificado = 0;
  let aplicarFalloHasta = 0;
  let rapidos = 0; // reintentos rápidos seguidos con el estudio ausente (tope: después vuelve a la espera de 2 min)
  let reparado = false; // un estudio dañado se quita una sola vez por sesión (no entra en bucle)
  let forzarCalculo = false; // al prender el ojo: mostrar lo guardado y calcular uno fresco
  let signoAgotado = false; // un guardado sin signo ya se intentó y no había contratos: no se repite cada 15 s
  let falloCausa = '';
  let falloMsg = '';
  let causaCboe = '';
  let anchoProximo = 0;
  let aplicacionPendiente = false; // el corte ya se descargó; falta escribirlo porque el panel o un trade estaba abierto
  let mostradoAlPrender = false; // lo guardado, al prender el ojo, se escribe una sola vez y nunca con el panel abierto
  let anchoMigrado = leerAnchoMigrado(opts.dir);
  const causasAvisadas = new Set();
  let ultimaLinea = '';

  function anotarLocal(texto) {
    if (!texto || texto === ultimaLinea) return;
    ultimaLinea = texto;
    anotar(opts.dir, texto);
  }
  // Una línea por causa y por corte. El bucle de 15 s no vuelve a escribir la misma.
  function anotarCausa(turno, causa, texto) {
    const clave = `${turno || 'sin-turno'}|${causa}`;
    if (causasAvisadas.has(clave)) return;
    causasAvisadas.add(clave);
    anotarLocal(texto);
  }
  function marcarFallo(turno, causa, msg, linea) {
    const esperaS = Math.round((opts.reintentoMs || 2 * 60 * 1000) / 1000);
    falloCausa = causa;
    falloMsg = msg;
    if (causa === 'cboe' && msg) causaCboe = msg;
    falloHasta = ahora() + (opts.reintentoMs || 2 * 60 * 1000);
    const texto = linea && /espera \d+ s/.test(linea) ? linea : `${linea} (espera ${esperaS} s)`;
    anotarCausa(turno, causa, texto);
  }
  function ojoOn() { try { return visible() !== false; } catch { return true; } }


  async function calcular(turno, { reserva = false, vencido = false } = {}) {
    const t0 = ahora();
    const at = new Date(t0).toISOString();
    let qqqP, spyP;
    try {
      [qqqP, spyP] = await Promise.all([bajar('QQQ'), bajar('SPY')]);
    } catch (e) {
      const linea = lineaWalls({ at, turno, error: String(e && e.message || e) });
      estadoTxt = 'error. No pude bajar CBOE. Lo reintento.';
      return { error: String(e && e.message || e), linea };
    }
    const tC = ahora();
    let qqq, spy, zgMs = 0, nota = '';
    try {
      qqq = nivelesEtf(qqqP.json, t0, R, undefined, UMBRAL_TOP2, { vencido });
      spy = nivelesEtf(spyP.json, t0, R, undefined, UMBRAL_TOP2, { vencido });
      if (!qqq.contratos && !spy.contratos && reserva) {
        const candidatos = [];
        try { const p = proximoVencimiento(qqqP.json, t0); if (p) candidatos.push(p); } catch {}
        try { const p = proximoVencimiento(spyP.json, t0); if (p) candidatos.push(p); } catch {}
        candidatos.sort((a, b) => a.vence - b.vence);
        const elegido = candidatos[0];
        if (elegido) {
          qqq = nivelesEtf(qqqP.json, t0, R, elegido.clave);
          spy = nivelesEtf(spyP.json, t0, R, elegido.clave);
          nota = `ultimo dato (vencimiento ${elegido.clave})`;
        }
      }
      qqq.cboeMs = horaPrecioCboe(qqqP.json);
      spy.cboeMs = horaPrecioCboe(spyP.json);
      qqq.cboeMarcas = marcasSnapshot(qqqP.json);
      spy.cboeMarcas = marcasSnapshot(spyP.json);
      zgMs = (qqq.zgMs || 0) + (spy.zgMs || 0);
    } catch (e) {
      const linea = lineaWalls({ at, turno, qqqMs: qqqP.ms, spyMs: spyP.ms, calculoMs: ahora() - tC, zgMs: 0, totalMs: ahora() - t0, qqq, spy, error: String(e && e.message || e) });
      return { error: String(e && e.message || e), linea };
    }
    const calculoMs = ahora() - tC;
    return { at, turno, t0, qqq, spy, qqqMs: qqqP.ms, spyMs: spyP.ms, calculoMs, zgMs, valores: valoresInputs(qqq, spy), nota };
  }

  async function escribir(notaBase, { totalMs } = {}) {
    const tA = ahora();
    let res;
    try { res = await aplicar(ultimo.valores, { reparar: !reparado }); } catch (e) { res = { ok: false, motivo: String(e && e.message || e) }; }
    if (res && res.quitado) { reparado = true; if (opts.alQuitar) { try { opts.alQuitar(); } catch {} } }
    const aplicarMs = ahora() - tA;
    const motivo = res && res.ok ? '' : `aplicar: ${(res && res.motivo) || 'error'}`;
    const signosTxt = res && res.signos ? String(res.signos) : '';
    const signoEscrito = !!(res && res.ok && signosTxt && !signosTxt.includes('sin input'));
    const signoTv = signosTxt ? `${signoEscrito ? 'signo escrito en TradingView' : 'signo en TradingView'} ${signosTxt}` : '';
    const nota = [notaBase, res && res.restaurado ? 'ojo restaurado' : '', res && res.visible === false ? 'oculto' : '', res && res.leidos ? `leído ${res.leidos}` : '', signoTv].filter(Boolean).join(' · ');
    const linea = lineaWalls({ ...ultimo, aplicarMs, totalMs: totalMs != null ? totalMs : aplicarMs, error: motivo, nota });
    const cambio = !!(res && res.ok && res.cambio !== false);
    // Reaplicar cada 2 min, sin cambio, repetía la misma línea. Un corte de verdad sigue anotándose.
    const repetido = notaBase === 'reaplicado' && !cambio && motivo === ultimoMotivo;
    if (!repetido && (notaBase || motivo !== ultimoMotivo || cambio || signoTv)) anotarLocal(linea);
    ultimoMotivo = motivo;
    verificado = ahora();
    const sinEstudio = !!(res && (res.quitado || res.motivo === 'no está en el gráfico'));
    aplicarFalloHasta = res && res.ok ? 0 : ahora() + (sinEstudio && rapidos < 15 ? (opts.reintentoReinstalarMs || 4000) : (opts.reintentoAplicarMs || 2 * 60 * 1000));
    if (res && res.ok) rapidos = 0; else if (sinEstudio) rapidos++;
    if (res && res.ok) { aplicadoFirma = firma(ultimo); estadoTxt = 'instalado'; }
    else {
      estadoTxt = `pendiente. ${(res && res.motivo) || 'error'}`;
      if (sinEstudio && rapidos < 15 && timer && opts.pronto !== false) { const t2 = setTimeout(() => { correr().catch(() => {}); }, (opts.reintentoReinstalarMs || 4000) + 200); if (t2.unref) t2.unref(); }
    }
    return { res, aplicarMs, linea, cambio, ok: !!(res && res.ok) };
  }

  // Una lectura de NQ por corte. Cada vela cerrada se divide por el ETF de su minuto. Yahoo NQ=F solo si no hay pares.
  // Si no hay velas ni un ratio anterior, no se marca el turno: no se parte el NQ vivo entre un ETF atrasado.
  async function fijarNq(r) {
    if (!opts.precioNq) return { ok: true };
    if (!(r.qqq && r.qqq.contratos) && !(r.spy && r.spy.contratos)) return { ok: true };
    let lee = null;
    let chartError = '';
    try { lee = await opts.precioNq(); }
    catch (e) { chartError = String(e && e.message || e); lee = { ok: false, motivo: chartError }; }
    if (lee && lee.ok === false && /no es NQ/.test(String(lee.motivo || ''))) {
      return { ok: false, motivo: `precio NQ: ${lee.motivo}` };
    }
    const px = typeof lee === 'number' ? lee : (lee && lee.ok !== false ? Number(lee.price) : NaN);
    const t = ahora();
    let cotiz = null;
    let cotizError = '';
    try { cotiz = await (opts.cotizar || bajarCotizacion)(); }
    catch (e) { cotizError = String(e && e.message || e); }
    const chart = chartError
      ? { ok: false, motivo: chartError }
      : (lee && lee.ok === false)
        ? lee
        : (lee && Array.isArray(lee.barras) ? lee : null);
    const elegido = barrasNqDelCorte({ chart, yahooNq: cotiz && cotiz.nq, ahora: t });
    if (!(px > 0) && !(elegido.barras && elegido.barras.length)) {
      return { ok: false, motivo: `precio NQ: ${(lee && lee.motivo) || chartError || 'sin precio'}` };
    }
    const previos = ultimo && ultimo.valores;
    const lados = ratiosDelCorte({
      ahora: t, nqVivo: px, yahooNq: cotiz && cotiz.nq,
      yahooQqq: cotiz && cotiz.qqq, yahooSpy: cotiz && cotiz.spy,
      barrasNq: elegido.barras, avisoNq: elegido.aviso, origenNq: elegido.origen, atrasoMin: elegido.atrasoMin,
      cboeQ: r.qqq && { spot: r.qqq.spot, timeMs: r.qqq.cboeMs },
      cboeS: r.spy && { spot: r.spy.spot, timeMs: r.spy.cboeMs },
      ratioPrevioQ: ratioPrevio.qqq, ratioPrevioS: ratioPrevio.spy,
    });
    const qqq = lados.qqq;
    const spy = lados.spy;
    r.ratio = { qqq, spy, error: cotizError };
    const necesitaQ = !!(r.qqq && r.qqq.contratos);
    const necesitaS = !!(r.spy && r.spy.contratos);
    if ((necesitaQ && !qqq.ok) || (necesitaS && !spy.ok)) {
      const extra = cotizError ? `: ${cotizError}` : '';
      return { ok: false, motivo: `ratio: sin cotización sincronizada (no uso el spot atrasado de CBOE)${extra}` };
    }
    const informe = {};
    Object.assign(r.valores, aplicarLados(r.qqq, r.spy, qqq, spy, previos, informe));
    r.unidos = informe.unidos || [];
    if (qqq.ok && qqq.fuente !== 'anterior') ratioPrevio.qqq = qqq.ratio;
    if (spy.ok && spy.fuente !== 'anterior') ratioPrevio.spy = spy.ratio;
    if (px > 0) r.nq = px;
    return { ok: true };
  }

  // Una sola vez por instalación: el 20 viejo de la zona pasa a 9. Con el panel abierto no se escribe.
  async function migrarAnchoSiToca() {
    if (anchoMigrado || !opts.migrarAncho || bloqueado()) return;
    const t0 = ahora();
    if (t0 < anchoProximo) return;
    let r;
    try { r = await opts.migrarAncho({ migrado: false }); }
    catch {
      anchoProximo = t0 + (opts.reintentoAnchoMs || 120000);
      return;
    }
    if (!r || r.ok === false) {
      anchoProximo = t0 + (opts.reintentoAnchoMs || 120000);
      return;
    }
    const iso = new Date(ahora()).toISOString();
    if (r.escrito) {
      if (!guardarAnchoMigrado(opts.dir, { anterior: r.anterior, nuevo: r.nuevo, at: iso })) return;
      anchoMigrado = true;
      anotar(opts.dir, `${iso} walls ancho de zona ${r.anterior} → ${r.nuevo}`);
      return;
    }
    if (r.visto && Number.isFinite(Number(r.valor))) {
      if (!guardarAnchoMigrado(opts.dir, { anterior: Number(r.valor), nuevo: null, at: iso })) return;
      anchoMigrado = true;
    }
  }

  async function correr() {
    if (ocupado) {
      const t = ahora();
      const turno = turnoActual(t, horas);
      anotarCausa(turno, 'ocupado', `${new Date(t).toISOString()} walls ${turno || 'sin turno'} saltado: ocupado`);
      return { saltado: 'ocupado' };
    }
    ocupado = true;
    try {
      await migrarAnchoSiToca();
      const t = ahora();
      const turno = turnoActual(t, horas);
      const iso = new Date(t).toISOString();
      if (!ojoOn()) {
        forzarCalculo = false;
        mostradoAlPrender = false;
        estadoTxt = 'ojo apagado';
        anotarCausa(turno, 'ojo', `${iso} walls ${turno || 'sin turno'} ojo apagado: no calcula`);
        return { saltado: 'ojo' };
      }
      const forzar = forzarCalculo;
      // En un feriado o al instalar por primera vez, si no hay niveles guardados, se calculan los del vencimiento más próximo.
      const quiereSigno = !!(ultimo && ultimo.faltaSigno && !signoAgotado);
      const toca = forzar || quiereSigno || (turno ? turno !== hecho : (arranque && (diaDeMercado(t) || !ultimo)));
      const verificar = !forzar && ultimo && aplicadoFirma === firma(ultimo) && t - verificado >= (opts.verificarMs || 2 * 60 * 1000);
      if (!toca && !verificar && (!ultimo || aplicadoFirma === firma(ultimo))) return { nada: true };
      const saltarPanel = (linea) => {
        estadoTxt = 'pendiente. Espera a que cierres el panel de operar o el trade.';
        anotarCausa(turno, 'panel', linea || `${iso} walls ${turno || 'sin turno'} aplicación pendiente: panel o trade abierto`);
      };
      // Con el panel abierto no se escribe. El recálculo del ojo y el corte nuevo se bajan igual.
      // Lo guardado, al prender, se muestra una sola vez y solo si el panel está cerrado.
      if (forzar && ultimo && !bloqueado() && !mostradoAlPrender) {
        await escribir('al prender · ultimo guardado');
        mostradoAlPrender = true;
      }
      if (bloqueado() && !toca) { saltarPanel(); return { saltado: 'panel' }; }
      let calculadoAhora = false;
      if (toca) {
        if (t < falloHasta) {
          const porque = falloCausa === 'ratio' ? 'fallo de cotización' : 'fallo de CBOE';
          anotarCausa(turno, falloCausa || 'cboe', `${iso} walls ${turno || 'sin turno'} espera: ${porque}${falloMsg ? ` (${falloMsg})` : ''}`);
          // El corte siguiente espera, pero el que ya se bajó se aplica en cuanto el panel se cierra.
          if (bloqueado() || !aplicacionPendiente) return { espera: true };
        } else {
          // Antes de bajar, si el estudio aún no tiene lo guardado, se pone para que no se vea vacío mientras calcula.
          // Con el panel abierto no. Si ya hay un corte sin escribir, tampoco: el nuevo lo sustituye si esta bajada sale bien.
          if (!bloqueado() && !forzar && !aplicacionPendiente && ultimo && aplicadoFirma !== firma(ultimo)) await escribir('ultimo guardado');
          const r = await calcular(turno || 'arranque', { reserva: !ultimo, vencido: quiereSigno });
          if (r.error) {
            marcarFallo(turno, 'cboe', r.error, r.linea);
            if (bloqueado() || !aplicacionPendiente) return r;
            } else {
              if (causaCboe) r.causaRetraso = `causa CBOE (${causaCboe})`;
              anotarTop5(opts.dir, r);
            const fijo = await fijarNq(r);
            if (!fijo.ok) {
              const linea = lineaWalls({ ...r, aplicarMs: null, totalMs: ahora() - r.t0, error: fijo.motivo });
              marcarFallo(turno, 'ratio', fijo.motivo, linea);
              if (bloqueado() || !aplicacionPendiente) return { error: fijo.motivo, linea };
            } else {
              causaCboe = '';
              falloCausa = '';
              falloMsg = '';
              falloHasta = 0;
              if (Array.isArray(r.unidos)) {
                for (const u of r.unidos) anotarLocal(`${r.at} ${textoUnido(u)}`);
              }
              hecho = turno; arranque = false;
              forzarCalculo = false;
              mostradoAlPrender = false;
              if (!r.qqq.contratos && !r.spy.contratos) {
                if (quiereSigno) signoAgotado = true;
                const linea = lineaWalls({ ...r, aplicarMs: null, totalMs: ahora() - r.t0, nota: 'sin opciones 0DTE hoy' });
                anotarLocal(linea);
                estadoTxt = 'pendiente. Hoy no hay opciones 0DTE.';
                return { sin0dte: true, linea };
              }
              ultimo = r;
              guardar(opts.dir, ultimo);
              calculadoAhora = true;
            }
          }
        }
      }
      if (bloqueado()) {
        if (calculadoAhora) aplicacionPendiente = true;
        const linea = calculadoAhora && ultimo ? lineaWalls({
          ...ultimo,
          aplicarMs: null,
          totalMs: ultimo.t0 ? ahora() - ultimo.t0 : null,
          nota: [ultimo.nota, 'descargado', 'aplicación pendiente: panel o trade abierto'].filter(Boolean).join(' · '),
        }) : undefined;
        saltarPanel(linea);
        return { saltado: 'panel', descargado: !!calculadoAhora };
      }
      // Si aplicar falló, no se vuelve a escribir en el estudio en cada vuelta de 15 s: se espera (por defecto 2 min).
      if (!calculadoAhora && t < aplicarFalloHasta) return { espera: true };
      const notaAplicar = (() => {
        if (calculadoAhora) { aplicacionPendiente = false; return ultimo.nota || ''; }
        if (!aplicacionPendiente || !ultimo) return 'reaplicado';
        const tNow = ahora();
        const slot = instanteTurno(ultimo.turno);
        const base = slot > 0 ? slot : Date.parse(ultimo.at || '');
        const retraso = Number.isFinite(base) ? Math.max(0, Math.round((tNow - base) / 1000)) : 0;
        const extra = `aplicado ${relojET(tNow)} retraso ${retraso} s · panel o trade abierto`;
        return ultimo.nota ? `${ultimo.nota} · ${extra}` : extra;
      })();
      const pendiente = !calculadoAhora && aplicacionPendiente;
      const out = await escribir(notaAplicar, { totalMs: calculadoAhora && ultimo.t0 ? ahora() - ultimo.t0 : undefined });
      if (out.ok) aplicacionPendiente = false;
      else if (pendiente) aplicacionPendiente = true;
      if (out.ok) return { ok: true, cambio: out.cambio, linea: out.linea };
      return { error: (out.res && out.res.motivo) || 'error', linea: out.linea };
    } finally { ocupado = false; }
  }
  function firma(u) { return u ? `${u.turno}|${JSON.stringify(u.valores)}` : ''; }
  // Si el estudio se reinstaló o TradingView se reabrió, se vuelve a aplicar lo último.
  function olvidarAplicado() { aplicadoFirma = ''; }
  // El ojo se acaba de prender: con el panel cerrado muestra lo guardado y calcula uno nuevo.
  // Con el panel abierto calcula igual y no escribe; la aplicación espera a que se cierre.
  function prender() { forzarCalculo = true; mostradoAlPrender = false; return correr(); }
  function arrancar() {
    correr().catch(() => {});
    timer = setInterval(() => { correr().catch(() => {}); }, opts.cadaMs || 15000);
    return api;
  }
  function detener() { if (timer) clearInterval(timer); timer = null; }
  function estado() {
    return { ok: true, turno: ultimo ? ultimo.turno : null, at: ultimo ? ultimo.at : null, valores: ultimo ? ultimo.valores : null, aplicado: !!aplicadoFirma && aplicadoFirma === firma(ultimo), texto: estadoTxt, ojo: ojoOn() };
  }
  const api = { correr, arrancar, detener, estado, olvidarAplicado, prender };
  return api;
}

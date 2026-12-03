// Arma la lista que veía la 0.13.18 y la lista arreglada, con las mismas funciones
// que el servidor. Sirve para la prueba. El servidor no lo importa.
import { leerCola, inicioDiaFarm } from './eventos-ventana.mjs';
import { roundTrips, cerrarSesion } from './pnl-sesion.mjs';
import { diaFarm } from './colchon.mjs';
import { completarDia, guardadosDe, sumaPnl } from './trades-dia.mjs';

import fs from 'node:fs';
import path from 'node:path';

const mask = id => String(id ?? '').replace(/\b([A-Za-z][A-Za-z0-9]{3})[A-Za-z0-9]{4,}([A-Za-z0-9]{3})\b/g, '$1…$2');

// La lectura de 0.13.18: se detiene en la primera línea más vieja que el día.
export function leerColaVieja(file, desdeMs, chunk = 256 * 1024) {
  const st = fs.statSync(file);
  const fd = fs.openSync(file, 'r');
  try {
    let pos = st.size;
    let suffix = Buffer.alloc(0);
    const recientes = [];
    let listo = false;
    while (pos > 0 && !listo) {
      const n = Math.min(chunk, pos);
      pos -= n;
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, pos);
      const cur = Buffer.concat([buf, suffix]);
      let start = 0;
      if (pos > 0) {
        const nl = cur.indexOf(0x0a);
        if (nl < 0) { suffix = cur; continue; }
        suffix = cur.subarray(0, nl);
        start = nl + 1;
      } else suffix = Buffer.alloc(0);
      const partes = cur.subarray(start).toString('utf8').split('\n');
      for (let i = partes.length - 1; i >= 0; i--) {
        const line = partes[i].replace(/\r$/, '');
        if (!line) continue;
        let ev = null;
        try { ev = JSON.parse(line); } catch { continue; }
        if (!ev || !ev.at) continue;
        const t = Date.parse(ev.at);
        if (Number.isFinite(desdeMs) && Number.isFinite(t) && t < desdeMs) { listo = true; break; }
        recientes.push(ev);
      }
    }
    recientes.reverse();
    return recientes;
  } finally {
    fs.closeSync(fd);
  }
}

function vivosDe(eventos, fills, dia, cuenta) {
  const farm = eventos
    .filter(x => x.type === 'fin_trade' && diaFarm(Date.parse(x.at)) === dia)
    .map(x => ({
      at: x.fin || x.at, direccion: x.direccion, tamano: x.tamano, pnl: x.pnlFinalUSD ?? null,
      motivo: x.motivo || null, cuenta: x.cuenta, fuente: 'granja', granja: true,
      estrategia: 'Manual / fuera de la granja',
    }));
  const rt = roundTrips(fills).filter(t => diaFarm(Date.parse(t.at)) === dia);
  const pool = [...farm];
  const out = rt.map(t => {
    const k = pool.findIndex(x => Math.abs(Date.parse(x.at) - Date.parse(t.at)) < 15000 && x.direccion === t.direccion);
    const m = k >= 0 ? pool.splice(k, 1)[0] : null;
    return {
      ...t, aprox: false, cuenta: mask(cuenta), modo: null,
      estrategia: 'Manual / fuera de la granja', motivo: m ? m.motivo : null,
      granja: !!m, pnlGranja: m ? m.pnl : null,
    };
  });
  for (const m of pool) out.push(m);
  out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return out;
}

export function ensamblar(fix, modo, chunk) {
  const eventos = (modo === 'vieja' ? leerColaVieja : leerCola)(fix.eventos, fix.inicio, chunk);
  const vivos = vivosDe(eventos, fix.fills, fix.dia, fix.A);
  const trades = modo === 'vieja'
    ? vivos
    : completarDia(vivos, guardadosDe(fix.historial).filter(t => diaFarm(Date.parse(t.at)) === fix.dia));
  const ses = cerrarSesion(trades, {});
  return {
    vivos, trades, ses,
    cuerpo: {
      ok: true, dia: fix.dia, trades: ses.trades, n: ses.resumen.n, ganados: ses.resumen.ganados,
      total: ses.neto, saldoDia: ses.neto, bruto: ses.bruto, totalNeto: true,
      dias: [fix.dia, fix.ayer], resumen: ses.resumen,
      fuente: modo === 'vieja' ? 'ejecuciones reales del bróker (TradingView)' : 'ejecuciones reales del bróker (TradingView) · historial guardado',
      cuenta: modo === 'vieja' ? mask(fix.A) : null,
    },
  };
}

export function cuerpoAyer(fix) {
  const ses = cerrarSesion(fix.ayerTrades, {});
  return {
    ok: true, dia: fix.ayer, trades: ses.trades, n: ses.resumen.n, ganados: ses.resumen.ganados,
    total: ses.neto, saldoDia: ses.neto, bruto: ses.bruto, totalNeto: true,
    dias: [fix.dia, fix.ayer], resumen: ses.resumen, fuente: 'historial guardado',
  };
}

// Día realista para las pruebas: varias cuentas, trades a ambos lados de la
// medianoche UTC, guardados como los escribía la versión vieja (sin puntos),
// y el bróker devolviendo solo el último. No es una cuenta real.
export function prepararDiaReal(dir) {
  const A = 'LFE0TEST00011';
  const B = 'LFE0TEST00022';
  const cierre = Date.parse('2026-12-03T18:40:00.000Z');
  const fills = [
    { id: 'open-last', symbol: 'CME_MINI:MNQZ2026', price: 21000, qty: 3, side: -1, time: cierre - 4 * 60 * 1000, comm: 0.5 },
    { id: 'close-last', symbol: 'CME_MINI:MNQZ2026', price: 20990, qty: 3, side: 1, time: cierre, comm: 0.5 },
  ];
  const ultimo = roundTrips(fills)[0];
  const base = [
    { at: '2026-12-02T23:50:00.000Z', direccion: 'COMPRA', tamano: '4 MNQ', pnl: 120, cuenta: A },
    { at: '2026-12-03T00:10:00.000Z', direccion: 'VENTA', tamano: '2 MNQ', pnl: -40, cuenta: A },
    { at: '2026-12-03T15:00:00.000Z', direccion: 'COMPRA', tamano: '1 MNQ', pnl: 80, cuenta: A },
    { at: ultimo.at, direccion: ultimo.direccion, tamano: ultimo.tamano, pnl: ultimo.pnl, cuenta: A },
    { at: '2026-12-03T16:20:00.000Z', direccion: 'COMPRA', tamano: '2 MNQ', pnl: 55, cuenta: B },
  ];
  const dia = diaFarm(Date.parse(base[0].at));
  const fila = t => ({
    at: t.at,
    abierta: new Date(Date.parse(t.at) - 4 * 60 * 1000).toISOString(),
    direccion: t.direccion, tamano: t.tamano, entrada: 21000, salida: 21010,
    pnl: t.pnl, pnlBruto: t.pnl + 1, neto: true, fuente: 'broker', cuenta: t.cuenta,
  });
  // El de las 23:50 solo está en el registro. Si una línea vieja corta la lectura,
  // ese trade desaparece. Los otros ya estaban guardados por la versión anterior.
  const soloEnRegistro = base[0];
  const guardados = base.slice(1);
  const deA = guardados.filter(t => t.cuenta === A).map(fila);
  const deB = guardados.filter(t => t.cuenta === B).map(fila);
  const historial = {
    dia,
    cuentas: {
      [A]: { trades: deA, fuente: 'ejecuciones reales del bróker (TradingView)' },
      [B]: { trades: deB, fuente: 'ejecuciones reales del bróker (TradingView)' },
    },
  };
  fs.mkdirSync(path.join(dir, 'historial'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'historial', `${dia}.json`), JSON.stringify(historial));
  const ayer = '2026-12-02';
  const ayerTrades = [
    fila({ at: '2026-12-02T15:00:00.000Z', direccion: 'VENTA', tamano: '1 MNQ', pnl: -10, cuenta: A }),
    fila({ at: '2026-12-02T18:00:00.000Z', direccion: 'COMPRA', tamano: '2 MNQ', pnl: 25, cuenta: A }),
  ];
  fs.writeFileSync(path.join(dir, 'historial', `${ayer}.json`), JSON.stringify({
    dia: ayer,
    cuentas: { [A]: { trades: ayerTrades, fuente: 'ejecuciones reales del bróker (TradingView)' } },
  }));
  const fin = t => JSON.stringify({ at: t.at, type: 'fin_trade', fin: t.at, direccion: t.direccion, tamano: t.tamano, pnlFinalUSD: t.pnl, cuenta: t.cuenta, motivo: 'Take profit' });
  const lines = [];
  const inicio = inicioDiaFarm(dia);
  const primero = Date.parse(soloEnRegistro.at);
  for (let t = primero - 40 * 60 * 1000; t < primero; t += 60 * 1000) lines.push(JSON.stringify({ at: new Date(t).toISOString(), type: 'lectura', brokerPl: 1 }));
  lines.push(fin(soloEnRegistro));
  lines.push(fin(guardados[0]));
  lines.push(JSON.stringify({ at: '2020-01-01T00:00:00.000Z', type: 'lectura', note: 'hora vieja en medio del dia' }));
  lines.push(JSON.stringify({ at: '2026-12-03T18:30:00.000Z', type: 'lectura', brokerPl: 2 }));
  lines.push(fin(deA[deA.length - 1]));
  const eventos = path.join(dir, 'colchon-eventos.jsonl');
  fs.writeFileSync(eventos, lines.join('\n') + '\n');
  return { dia, ayer, ayerTrades, inicio, A, B, fills, ultimo, soloEnRegistro, trades: base.map(fila), historial, eventos, suma: sumaPnl(base) };
}

export function metricasDe(cuerpo) {
  const trades = (cuerpo.trades || []).filter(t => typeof t.pnl === 'number');
  const pnl = Math.round(trades.reduce((a, t) => a + t.pnl, 0) * 100) / 100;
  const ganados = trades.filter(t => t.pnl > 0).length;
  return {
    ok: true, desde: cuerpo.dia, hasta: cuerpo.dia, totalPnl: pnl, n: trades.length,
    ganados, perdidos: trades.length - ganados, days: [{ dia: cuerpo.dia, pnl, n: trades.length, ganados }],
    series: [{ dia: cuerpo.dia, pnl, cum: pnl }], fuente: cuerpo.fuente || 'historial',
  };
}

// Suite de la granja que bloquea una release si falla.
// Cubre el selector (cada estrategia, propias y de prueba), los filtros del
// historial, el P&L del día, la cuenta, los contratos, BUY y SELL, Ajustar,
// promediar, Aceptar, Cancelar, Ver detalle y Cerrar operación.
// En CI (GRANJA_E2E=1 o CI=true) la falta de Chrome es un fallo, no un salto.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const obligatorio = process.env.GRANJA_E2E === '1' || process.env.CI === 'true';

function buscarChrome() {
  const c = [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    '/usr/local/bin/google-chrome', '/usr/bin/google-chrome'].filter(Boolean);
  for (const x of c) {
    if (path.isAbsolute(x)) { if (fs.existsSync(x)) return x; continue; }
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [x], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.split(/\r?\n/)[0].trim();
  }
  return null;
}

const nodo = [
  'pnl-dia-vivo.test.mjs',
  'sesion-pnl.test.mjs',
  'sesion-saldo.test.mjs',
  'cuenta-nueva-hoy.test.mjs',
  'listo-hoy.test.mjs',
  'trades-dia.test.mjs',
  'eventos-ventana.test.mjs',
  'cierre-informe.test.mjs',
  'guardia-apertura.test.mjs',
  '../instalador/preparar.test.mjs',
];
const clic = [
  'estrategia-selector.test.mjs',
  'historial-lista.test.mjs',
  'historial-real.test.mjs',
  'historial-cuentas.test.mjs',
  'agregar-clic.test.mjs',
  'numeros-granja.test.mjs',
];

function correr(archivo) {
  console.log('--- ' + archivo);
  const r = spawnSync(process.execPath, [path.join(aqui, archivo)], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('granja-e2e FALLÓ en ' + archivo + ' (salida ' + r.status + ')');
    process.exit(r.status || 1);
  }
}

for (const a of nodo) correr(a);

const chrome = buscarChrome();
if (!chrome) {
  if (obligatorio) {
    console.error('granja-e2e: no hay Chrome. La release no puede salir sin la prueba de clics.');
    process.exit(1);
  }
  console.log('granja-e2e: sin Chrome, se saltan los clics. Los cálculos de P&L sí corrieron.');
  process.exit(0);
}
process.env.CHROME_BIN = chrome;
for (const a of clic) correr(a);
console.log('granja-e2e ok');

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOTOR, preparar } from './preparar.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-profito-'));
preparar(root, dest);

const debe = [
  'VERSION',
  'motor/tradinglink.mjs',
  'motor/colchon.mjs',
  'motor/Granja-de-Cuentas-v2.html',
  'motor/version-api.mjs',
  'motor/pnl-sesion.mjs',
  'motor/pine-algo.mjs',
  'motor/pine/ai-profit-camp-algo.pine',
  'motor/granja-flores.mjs',
  'motor/cuentas.mjs',
  'acceso/navegador-granja.mjs',
  'motor/pine/manifest.json',
  'motor/sonidos/clic-burbuja.wav',
  'motor/sonidos/despertar-wuhu.wav',
  'motor/rutas-api.mjs',
  'motor/ajustar-profito.mjs',
  'motor/eventos-ventana.mjs',
  'motor/trades-dia.mjs',
  'acceso/profito-estado.mjs',
  'acceso/aviso-actualizacion.mjs',
  'acceso/aviso-actualizacion.ps1',
  'acceso/AI Profit.cmd',
  'acceso/AI Profit.vbs',
  'acceso/oculto.vbs',
  'acceso/lanzar-tradingview.vbs',
  'acceso/profito-bandeja.ps1',
  'acceso/profito-bandeja.mjs',
  'acceso/profito-log.mjs',
  'acceso/profito-arranque.ps1',
  'acceso/abrir-granja.ps1',
  'acceso/Abrir Granja.bat',
  'acceso/abrir-tradingview.ps1',
  'assets/abrir-granja-icon.ico',
  'assets/profito.ico',
  'assets/propfarm-logo.png',
  'assets/favicon-192.png',
  'assets/favicon-512.png',
  'assets/apple-touch-icon.png',
  'assets/manifest.webmanifest',
  'assets/carga/1-escenario.jpg',
  'assets/carga/2-multitud-islas.jpg',
  'assets/carga/3-granja-cerca.jpg',
  'assets/carga/4-isla-granja.jpg',
  'datos/LEEME.md',
  'tradingview-mcp/package.json',
  'tradingview-mcp/node_modules/chrome-remote-interface/index.js',
];
for (const rel of debe) assert.ok(fs.existsSync(path.join(dest, rel)), rel);
assert.ok(!fs.existsSync(path.join(dest, 'accounts.json')));
assert.ok(!fs.existsSync(path.join(dest, 'datos/accounts.json')));
assert.ok(!fs.existsSync(path.join(dest, 'negocio.json')));
assert.ok(!fs.existsSync(path.join(dest, 'acceso/profito-estado.test.mjs')));
assert.ok(!fs.existsSync(path.join(dest, 'motor/test-cuentas-50k.mjs')));
const version = fs.readFileSync(path.join(dest, 'VERSION'), 'utf8').trim();
assert.match(version, /^\d+\.\d+\.\d+$/);

function archivosCitados(texto) {
  const out = new Set();
  const add = (s) => {
    const base = String(s || '').replace(/\\/g, '/').split('/').pop();
    if (/^[A-Za-z0-9 ._-]+\.(mjs|js|bat|cmd|ps1|vbs)$/.test(base)) out.add(base);
  };
  for (const m of texto.matchAll(/%~dp0([^\s"%]+)/g)) add(m[1]);
  for (const m of texto.matchAll(/path\.join\(AQUI,\s*'([^']+)'\)/g)) add(m[1]);
  for (const m of texto.matchAll(/['"]([^'"\r\n]+\.(?:mjs|js|bat|cmd|ps1|vbs))['"]/g)) add(m[1]);
  return [...out];
}
const accesoDir = path.join(root, 'acceso');
for (const name of fs.readdirSync(accesoDir)) {
  if (!/\.(mjs|js|bat|cmd|ps1|vbs)$/i.test(name) || /\.test\.mjs$/.test(name)) continue;
  const texto = fs.readFileSync(path.join(accesoDir, name), 'utf8');
  for (const citado of archivosCitados(texto)) {
    if (citado === name || !fs.existsSync(path.join(accesoDir, citado))) continue;
    assert.ok(fs.existsSync(path.join(dest, 'acceso', citado)), `${name} usa ${citado} y no está en el paquete`);
  }
}
const enMotor = new Set(MOTOR);
for (const nombre of MOTOR) {
  if (!nombre.endsWith('.mjs')) continue;
  const texto = fs.readFileSync(path.join(root, 'motor', nombre), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  for (const m of texto.matchAll(/(?:from\s+|import\s*\(\s*)['"](\.\/[^'"]+\.mjs)['"]/g)) {
    const rel = path.posix.normalize(path.posix.join(path.posix.dirname(nombre), m[1]));
    assert.ok(enMotor.has(rel), `${nombre} importa ${rel} y no está en MOTOR`);
    assert.ok(fs.existsSync(path.join(dest, 'motor', rel)), `${rel} no se copió al paquete`);
  }
}
console.log('preparar ok', version);

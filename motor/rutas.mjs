// Rutas del repositorio. El motor vive en motor/; los datos personales no.
// Una instalación que ya tenía cuentas en la raíz sigue usándolas ahí.
// Una carpeta nueva escribe en datos/. No mueve archivos ni envía órdenes.
// En la app de Mac (/Applications/Profito.app) el paquete puede ser de solo
// lectura y se reemplaza al actualizar: los datos van a
// ~/Library/Application Support/Profito y se quedan entre actualizaciones.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MOTOR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(MOTOR, '..');
export const HTML = path.join(MOTOR, 'Granja-de-Cuentas-v2.html');
export const TV_CLI = path.join(ROOT, 'tradingview-mcp/src/cli/index.js');
export const TV_PKG = path.join(ROOT, 'tradingview-mcp/package.json');

const MARCADORES = [
  'accounts.json',
  'sod.json',
  'days.json',
  'negocio.json',
  'real-allowlist.json',
  'colchon-fuente.json',
  'logros.json',
  'metas.json',
  'colchon-eventos.jsonl',
  'historial',
];

export function dentroDeApp(root) {
  const norm = String(root || '').replace(/\\/g, '/');
  return /\/[^/]+\.app\/Contents(\/|$)/.test(norm);
}

export function dirSoporteMac(home) {
  return path.join(home, 'Library', 'Application Support', 'Profito');
}

function tieneDatos(dir) {
  return MARCADORES.some(nombre => fs.existsSync(path.join(dir, nombre)));
}

// opts permite probar sin tocar la carpeta real. Sin opts, es el arranque del motor.
export function resolverDatos({
  root = ROOT,
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
  mkdir = true,
} = {}) {
  if (env && env.PROFITO_DATOS) {
    const dir = path.resolve(String(env.PROFITO_DATOS));
    if (mkdir) fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  if (platform === 'darwin' && dentroDeApp(root)) {
    const dir = dirSoporteMac(home);
    if (mkdir) fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  const datos = path.join(root, 'datos');
  if (tieneDatos(root) && !tieneDatos(datos)) return root;
  if (mkdir) fs.mkdirSync(datos, { recursive: true });
  return datos;
}

export function dataDir() {
  return resolverDatos();
}

// Estrategias propias: en Windows y en una carpeta de desarrollo siguen en la raíz
// (ahí ya las tiene quien instaló). Dentro de Profito.app van con el resto de datos.
export function archivoEstrategias({
  root = ROOT,
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
} = {}) {
  if (env && env.ESTRATEGIAS_PROPIAS_FILE) return env.ESTRATEGIAS_PROPIAS_FILE;
  if (platform === 'darwin' && dentroDeApp(root)) {
    return path.join(resolverDatos({ root, platform, home, env }), 'estrategias-propias.json');
  }
  return path.join(root, 'estrategias-propias.json');
}

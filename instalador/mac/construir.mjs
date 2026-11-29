// Arma Profito.app y, en macOS, el disco Profito-Mac.dmg.
// Node va en dos copias: arm64 (Apple Silicon) y x64 (Intel).
// No incluye cuentas ni saldos. No envía órdenes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { preparar } from '../preparar.mjs';
import { BUNDLE_ID, NODE_SHA, NODE_VERSION, miembroNodo, plist, textoLeeme, urlNodo } from './app.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(aqui, '..', '..');

function sha256(archivo) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(archivo));
  return h.digest('hex');
}

function bajar(url, dest, suma) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest) && sha256(dest) === suma) return dest;
  execFileSync('curl', ['-fsSL', '--retry', '3', '--retry-delay', '2', '-o', dest, url], { stdio: 'inherit' });
  const got = sha256(dest);
  if (got !== suma) {
    fs.rmSync(dest, { force: true });
    throw new Error(`SHA-256 de ${path.basename(dest)} no coincide: ${got}`);
  }
  return dest;
}

function extraerNodo(tarball, arq, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  execFileSync('tar', [
    '-xzf', tarball,
    '-C', dest,
    '--strip-components=1',
    miembroNodo(arq, 'bin/node'),
    miembroNodo(arq, 'LICENSE'),
  ], { stdio: 'inherit' });
  const bin = path.join(dest, 'bin', 'node');
  if (!fs.existsSync(bin)) throw new Error(`No quedó el node ${arq}`);
  fs.chmodSync(bin, 0o755);
  return bin;
}

export function construir({
  rootDir = root,
  sinDmg = process.argv.includes('--sin-dmg') || process.platform !== 'darwin',
} = {}) {
  const version = fs.readFileSync(path.join(rootDir, 'VERSION'), 'utf8').trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`VERSION no es x.y.z: ${version}`);
  const stage = path.join(rootDir, 'instalador', 'stage', 'mac');
  const dmgDir = path.join(stage, 'dmg');
  const app = path.join(dmgDir, 'Profito.app');
  const cache = path.join(stage, 'cache');
  fs.rmSync(dmgDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  const resources = path.join(app, 'Contents', 'Resources');
  fs.mkdirSync(resources, { recursive: true });

  const appRoot = path.join(resources, 'app');
  preparar(rootDir, appRoot);
  const icono = path.join(rootDir, 'assets', 'abrir-granja-icon.icns');
  if (!fs.existsSync(icono)) throw new Error('Falta assets/abrir-granja-icon.icns');
  fs.copyFileSync(icono, path.join(resources, 'AppIcon.icns'));
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), plist({ version }), 'utf8');
  fs.writeFileSync(path.join(app, 'Contents', 'PkgInfo'), 'APPL????', 'utf8');
  const lanzador = fs.readFileSync(path.join(aqui, 'lanzador.sh'));
  const exe = path.join(app, 'Contents', 'MacOS', 'Profito');
  fs.writeFileSync(exe, lanzador);
  fs.chmodSync(exe, 0o755);

  for (const arq of ['arm64', 'x64']) {
    const tar = bajar(urlNodo(arq), path.join(cache, `node-v${NODE_VERSION}-darwin-${arq}.tar.gz`), NODE_SHA[arq]);
    const dir = arq === 'arm64' ? 'node-arm64' : 'node-x64';
    extraerNodo(tar, arq, path.join(resources, dir));
  }

  fs.writeFileSync(path.join(dmgDir, 'LEEME.txt'), textoLeeme(), 'utf8');

  const dist = path.join(rootDir, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const dmg = path.join(dist, 'Profito-Mac.dmg');
  if (sinDmg) {
    // El enlace se crea dentro del disco ya montado. Aquí solo se deja
    // para que una carpeta de prueba se vea igual, sin copiar /Applications.
    const enlace = path.join(dmgDir, 'Applications');
    if (!fs.existsSync(enlace)) fs.symlinkSync('/Applications', enlace);
    console.log(`APP ${app}`);
    console.log(`BUNDLE ${BUNDLE_ID} ${version}`);
    console.log('Sin disco: este sistema no es macOS o se pidió --sin-dmg.');
    return { app, dmg: null, version };
  }
  fs.rmSync(cache, { recursive: true, force: true });
  crearDisco(app, path.join(dmgDir, 'LEEME.txt'), dmg);
  console.log(`LISTO ${dmg}`);
  return { app, dmg, version };
}

// Crear el disco desde una carpeta seguiría el enlace a /Applications y llenaría el runner.
// Se arma una imagen del tamaño de la app, se copia con ditto y el enlace se crea ya montado.
function crearDisco(app, leeme, dmg) {
  const mb = Number(execFileSync('du', ['-sm', app], { encoding: 'utf8' }).trim().split(/\s+/)[0]) + 128;
  const tmp = dmg + '.tmp.dmg';
  fs.rmSync(tmp, { force: true });
  fs.rmSync(dmg, { force: true });
  execFileSync('hdiutil', ['create', '-size', `${mb}m`, '-fs', 'HFS+', '-volname', 'Profito', tmp], { stdio: 'inherit' });
  const punto = fs.mkdtempSync(path.join(os.tmpdir(), 'profito-mnt-'));
  let montado = false;
  try {
    execFileSync('hdiutil', ['attach', tmp, '-mountpoint', punto, '-nobrowse'], { stdio: 'inherit' });
    montado = true;
    execFileSync('ditto', [app, path.join(punto, 'Profito.app')], { stdio: 'inherit' });
    fs.copyFileSync(leeme, path.join(punto, 'LEEME.txt'));
    fs.symlinkSync('/Applications', path.join(punto, 'Applications'));
    execFileSync('hdiutil', ['detach', punto], { stdio: 'inherit' });
    montado = false;
    const sinExt = dmg.replace(/\.dmg$/, '');
    execFileSync('hdiutil', ['convert', tmp, '-format', 'UDZO', '-imagekey', 'zlib-level=9', '-o', sinExt], { stdio: 'inherit' });
  } finally {
    if (montado) {
      try { execFileSync('hdiutil', ['detach', punto, '-force'], { stdio: 'inherit' }); } catch { /* ya se desmontó */ }
    }
    fs.rmSync(tmp, { force: true });
  }
  if (!fs.existsSync(dmg) && fs.existsSync(dmg + '.dmg')) fs.renameSync(dmg + '.dmg', dmg);
  if (!fs.existsSync(dmg)) throw new Error(`No se escribió ${dmg}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  construir();
}

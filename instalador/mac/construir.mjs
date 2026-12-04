// Arma Profito.app y, en macOS, el instalador Profito-Mac.pkg.
// Node va en dos copias: arm64 (Apple Silicon) y x64 (Intel).
// No incluye cuentas ni saldos. No envía órdenes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { preparar } from '../preparar.mjs';
import { BUNDLE_ID, NODE_SHA, NODE_VERSION, PAQUETE, fusionarTextosPlist, miembroNodo, plist, plistComponentes, urlNodo, xmlDistribucion } from './app.mjs';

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

function esUniversal(bin) {
  try {
    const info = execFileSync('lipo', ['-info', bin], { encoding: 'utf8' });
    return info.includes('arm64') && info.includes('x86_64');
  } catch {
    return false;
  }
}

function copiarGuiones(resources) {
  for (const nombre of ['lanzador.sh', 'arrancar.sh', 'cerrar-lanzador.sh']) {
    const dest = path.join(resources, nombre);
    fs.copyFileSync(path.join(aqui, nombre), dest);
    fs.chmodSync(dest, 0o755);
  }
}

function escribirPlistCara(app, appletPlist) {
  const plistPath = path.join(app, 'Contents', 'Info.plist');
  let extras = {};
  if (appletPlist && fs.existsSync(appletPlist)) {
    const json = execFileSync('plutil', ['-convert', 'json', '-o', '-', appletPlist], { encoding: 'utf8' });
    extras = JSON.parse(json);
  }
  fs.writeFileSync(plistPath, fusionarTextosPlist(fs.readFileSync(plistPath, 'utf8'), extras), 'utf8');
}

function compilarCocoa(exe) {
  execFileSync('xcrun', [
    'clang', '-fobjc-arc', '-mmacosx-version-min=11.0',
    '-arch', 'arm64', '-arch', 'x86_64',
    '-framework', 'Cocoa',
    '-o', exe,
    path.join(aqui, 'salir.m'),
  ], { stdio: 'inherit' });
  fs.chmodSync(exe, 0o755);
}

// En Mac la cara es un applet (o Cocoa, si el stub no es universal) para
// recibir quit. El lanzador sigue siendo el script, en Resources.
function instalarLanzador(app) {
  const resources = path.join(app, 'Contents', 'Resources');
  copiarGuiones(resources);
  const exe = path.join(app, 'Contents', 'MacOS', 'Profito');
  if (process.platform !== 'darwin') {
    fs.copyFileSync(path.join(resources, 'lanzador.sh'), exe);
    fs.chmodSync(exe, 0o755);
    return;
  }
  let puesto = false;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'profito-applet-'));
  try {
    const compilado = path.join(tmp, 'Applet.app');
    execFileSync('osacompile', ['-s', '-o', compilado, path.join(aqui, 'salir.applescript')], { stdio: 'inherit' });
    const stub = path.join(compilado, 'Contents', 'MacOS', 'applet');
    if (esUniversal(stub)) {
      fs.copyFileSync(stub, exe);
      fs.chmodSync(exe, 0o755);
      fs.cpSync(
        path.join(compilado, 'Contents', 'Resources', 'Scripts'),
        path.join(resources, 'Scripts'),
        { recursive: true },
      );
      escribirPlistCara(app, path.join(compilado, 'Contents', 'Info.plist'));
      fs.writeFileSync(path.join(app, 'Contents', 'PkgInfo'), 'APPLaplt', 'utf8');
      puesto = true;
      console.log('CARA applet universal');
    } else {
      const info = execFileSync('lipo', ['-info', stub], { encoding: 'utf8' }).trim();
      console.log(`El applet no es universal (${info}). Compilo la cara en Cocoa.`);
    }
  } catch (e) {
    console.log(`osacompile no sirvió (${e instanceof Error ? e.message : e}). Compilo la cara en Cocoa.`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (!puesto) {
    compilarCocoa(exe);
    escribirPlistCara(app, null);
    console.log('CARA cocoa universal');
  }
  if (!esUniversal(exe)) {
    throw new Error('La cara de Profito no quedó universal (arm64 y x86_64).');
  }
}

// Se firma al final, cuando node ya está dentro. Firmar antes y luego
// copiar node rompe el sello: codesign dice que falta un recurso.
function firmarApp(app) {
  if (process.platform !== 'darwin') return;
  const resources = path.join(app, 'Contents', 'Resources');
  for (const rel of ['node-arm64/bin/node', 'node-x64/bin/node']) {
    execFileSync('codesign', ['--force', '--sign', '-', path.join(resources, rel)], { stdio: 'inherit' });
  }
  execFileSync('codesign', ['--force', '--sign', '-', '--identifier', BUNDLE_ID, app], { stdio: 'inherit' });
}

export function construir({
  rootDir = root,
  sinPkg = process.argv.includes('--sin-pkg') || process.platform !== 'darwin',
} = {}) {
  const version = fs.readFileSync(path.join(rootDir, 'VERSION'), 'utf8').trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`VERSION no es x.y.z: ${version}`);
  const stage = path.join(rootDir, 'instalador', 'stage', 'mac');
  const payload = path.join(stage, 'payload');
  const app = path.join(payload, 'Profito.app');
  const cache = path.join(stage, 'cache');
  fs.rmSync(payload, { recursive: true, force: true });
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
  instalarLanzador(app);

  for (const arq of ['arm64', 'x64']) {
    const tar = bajar(urlNodo(arq), path.join(cache, `node-v${NODE_VERSION}-darwin-${arq}.tar.gz`), NODE_SHA[arq]);
    const dir = arq === 'arm64' ? 'node-arm64' : 'node-x64';
    extraerNodo(tar, arq, path.join(resources, dir));
  }
  firmarApp(app);

  const dist = path.join(rootDir, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const pkg = path.join(dist, 'Profito-Mac.pkg');
  if (sinPkg) {
    console.log(`APP ${app}`);
    console.log(`BUNDLE ${BUNDLE_ID} ${version}`);
    console.log('Sin instalador: este sistema no es macOS o se pidió --sin-pkg.');
    return { app, pkg: null, version };
  }
  fs.rmSync(cache, { recursive: true, force: true });
  crearPkg({ stage, payload, version, pkg });
  console.log(`LISTO ${pkg}`);
  return { app, pkg, version };
}

function crearPkg({ stage, payload, version, pkg }) {
  const scripts = path.join(stage, 'scripts');
  const recursos = path.join(stage, 'recursos');
  fs.rmSync(scripts, { recursive: true, force: true });
  fs.rmSync(recursos, { recursive: true, force: true });
  fs.mkdirSync(scripts, { recursive: true });
  const post = path.join(scripts, 'postinstall');
  fs.copyFileSync(path.join(aqui, 'postinstall'), post);
  fs.chmodSync(post, 0o755);
  fs.cpSync(path.join(aqui, 'recursos'), recursos, { recursive: true });
  const componente = path.join(stage, PAQUETE);
  const componentes = path.join(stage, 'componentes.plist');
  fs.writeFileSync(componentes, plistComponentes(), 'utf8');
  fs.rmSync(componente, { force: true });
  fs.rmSync(pkg, { force: true });
  execFileSync('pkgbuild', [
    '--root', payload,
    '--identifier', BUNDLE_ID,
    '--version', version,
    '--install-location', '/Applications',
    '--component-plist', componentes,
    '--scripts', scripts,
    '--min-os-version', '11.0',
    componente,
  ], { stdio: 'inherit' });
  const distribucion = path.join(stage, 'distribution.xml');
  fs.writeFileSync(distribucion, xmlDistribucion({ version }), 'utf8');
  execFileSync('productbuild', [
    '--distribution', distribucion,
    '--resources', recursos,
    '--package-path', stage,
    pkg,
  ], { stdio: 'inherit' });
  if (!fs.existsSync(pkg)) throw new Error(`No se escribió ${pkg}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  construir();
}

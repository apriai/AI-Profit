import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUNDLE_ID, NODE_SHA, NODE_VERSION,
  miembroNodo, nodoDeArq, nombreNodo, plist, rutaNodo, textoLeeme, urlNodo,
} from './app.mjs';

assert.equal(nodoDeArq('arm64'), 'arm64');
assert.equal(nodoDeArq('aarch64'), 'arm64');
assert.equal(nodoDeArq('x86_64'), 'x64');
assert.equal(nodoDeArq('x64'), 'x64');
assert.equal(nodoDeArq('ppc'), null);
assert.equal(nombreNodo('arm64'), 'node-arm64');
assert.equal(nombreNodo('x64'), 'node-x64');
assert.equal(
  rutaNodo('/Applications/Profito.app/Contents/Resources', 'arm64'),
  path.join('/Applications/Profito.app/Contents/Resources', 'node-arm64', 'bin', 'node'),
);
assert.equal(
  rutaNodo('/Applications/Profito.app/Contents/Resources', 'x86_64'),
  path.join('/Applications/Profito.app/Contents/Resources', 'node-x64', 'bin', 'node'),
);
assert.equal(rutaNodo('/tmp', 'sparc'), null);
assert.equal(urlNodo('arm64'), `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-darwin-arm64.tar.gz`);
assert.equal(urlNodo('x64'), `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-darwin-x64.tar.gz`);
assert.equal(miembroNodo('arm64', 'bin/node'), `node-v${NODE_VERSION}-darwin-arm64/bin/node`);
assert.match(NODE_SHA.arm64, /^[a-f0-9]{64}$/);
assert.match(NODE_SHA.x64, /^[a-f0-9]{64}$/);
assert.notEqual(NODE_SHA.arm64, NODE_SHA.x64);

const texto = plist({ version: '0.12.0' });
assert.match(texto, new RegExp(`<string>${BUNDLE_ID}</string>`));
assert.match(texto, /<key>CFBundleShortVersionString<\/key>\s*<string>0\.12\.0<\/string>/);
assert.match(texto, /<key>CFBundleExecutable<\/key>\s*<string>Profito<\/string>/);
assert.match(texto, /<key>CFBundleIconFile<\/key>\s*<string>AppIcon<\/string>/);
assert.match(texto, /<key>CFBundleName<\/key>\s*<string>Profito<\/string>/);
assert.doesNotMatch(texto, /NO VEO EL STOP/);

const leeme = textoLeeme();
assert.match(leeme, /Arrastra Profito a la carpeta Aplicaciones/);
assert.match(leeme, /Application Support/);
assert.match(leeme, /Intel/);
assert.match(leeme, /No se envían órdenes/);

const lanzador = fs.readFileSync(new URL('./lanzador.sh', import.meta.url), 'utf8');
assert.match(lanzador, /^#!\/bin\/bash\n/);
assert.match(lanzador, /node-arm64\/bin\/node/);
assert.match(lanzador, /node-x64\/bin\/node/);
assert.match(lanzador, /--remote-debugging-port=9222/);
assert.match(lanzador, /8787/);
assert.match(lanzador, /https:\/\/www\.tradingview\.com\/desktop\//);
assert.match(lanzador, /Google Chrome/);
assert.match(lanzador, /Library\/Application Support\/Profito/);
assert.match(lanzador, /tradinglink\.log/);
assert.match(lanzador, /AI_PROFIT_DRY_RUN/);
assert.match(lanzador, /display dialog/);
assert.doesNotMatch(lanzador, /open -a Terminal|tell application "Terminal"/);
assert.doesNotMatch(lanzador, /powershell|taskkill|LOCALAPPDATA|cmd\.exe/i);
assert.doesNotMatch(lanzador, /NO VEO EL STOP/);
execFileSync('bash', ['-n', fileURLToPath(new URL('./lanzador.sh', import.meta.url))], { stdio: 'pipe' });
execFileSync('bash', ['-n', fileURLToPath(new URL('./probar.sh', import.meta.url))], { stdio: 'pipe' });

const construir = fs.readFileSync(new URL('./construir.mjs', import.meta.url), 'utf8');
assert.match(construir, /Profito-Mac\.dmg/);
assert.match(construir, /hdiutil/);
assert.match(construir, /ditto/);
assert.match(construir, /symlinkSync\('\/Applications'/);
assert.doesNotMatch(construir, /-srcfolder/);
assert.match(construir, /abrir-granja-icon\.icns/);
assert.doesNotMatch(construir, /accounts\.json/);

console.log('app mac ok');

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUNDLE_ID, NODE_SHA, NODE_VERSION,
  miembroNodo, nodoDeArq, nombreNodo, plist, plistComponentes, rutaNodo, urlNodo, xmlDistribucion,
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

const xml = xmlDistribucion({ version: '0.12.0' });
assert.match(xml, /bienvenida\.html/);
assert.match(xml, /listo\.html/);
assert.match(xml, /onConclusion="none"/);
assert.match(xml, /hostArchitectures="arm64,x86_64"/);
assert.match(xml, /version="0\.12\.0"/);
assert.match(xml, new RegExp(`id="${BUNDLE_ID}"`));
assert.doesNotMatch(xml, /NO VEO EL STOP/);
const componentes = plistComponentes();
assert.match(componentes, /<key>BundleIsRelocatable<\/key>\s*<false\/>/);
assert.match(componentes, /<string>Profito\.app<\/string>/);
const bienvenida = fs.readFileSync(new URL('./recursos/bienvenida.html', import.meta.url), 'utf8');
const listo = fs.readFileSync(new URL('./recursos/listo.html', import.meta.url), 'utf8');
assert.match(bienvenida, /Continuar/);
assert.match(bienvenida, /Instalar/);
assert.match(bienvenida, /Escritorio/);
assert.match(bienvenida, /No hay que arrastrar nada/);
assert.match(listo, /Listo\. Abre/);
assert.match(listo, /Escritorio/);
assert.match(listo, /Aplicaciones/);
assert.match(listo, /No se envían órdenes/);
const post = fs.readFileSync(new URL('./postinstall', import.meta.url), 'utf8');
assert.match(post, /^#!\/bin\/bash\n/);
assert.match(post, /com\.apple\.quarantine/);
assert.match(post, /\/Applications\/Profito\.app/);
assert.match(post, /ln -s \/Applications\/Profito\.app/);
assert.match(post, /Desktop/);
assert.doesNotMatch(post, /(^|\s)open(\s|$)/);
assert.doesNotMatch(post, /NO VEO EL STOP/);

const lanzador = fs.readFileSync(new URL('./lanzador.sh', import.meta.url), 'utf8');
assert.match(lanzador, /^#!\/bin\/bash\n/);
assert.match(lanzador, /node-arm64\/bin\/node/);
assert.match(lanzador, /node-x64\/bin\/node/);
assert.match(lanzador, /--remote-debugging-port=9222/);
assert.match(lanzador, /8787/);
assert.match(lanzador, /https:\/\/www\.tradingview\.com\/desktop\//);
assert.match(lanzador, /Google Chrome\.app\/Contents\/MacOS\/Google Chrome/);
assert.match(lanzador, /Microsoft Edge\.app\/Contents\/MacOS\/Microsoft Edge/);
assert.match(lanzador, /Brave Browser\.app\/Contents\/MacOS\/Brave Browser/);
assert.match(lanzador, /--app="\$URL"/);
assert.match(lanzador, /--user-data-dir="\$PERFIL"/);
assert.match(lanzador, /--autoplay-policy=no-user-gesture-required/);
assert.match(lanzador, /--no-first-run/);
assert.match(lanzador, /--no-default-browser-check/);
assert.match(lanzador, /PERFIL="\$SUPPORT\/navegador"/);
assert.doesNotMatch(lanzador, /open -a "Google Chrome"/);
assert.match(lanzador, /Library\/Application Support\/Profito/);
assert.match(lanzador, /tradinglink\.log/);
assert.match(lanzador, /AI_PROFIT_DRY_RUN/);
assert.match(lanzador, /display dialog/);
assert.doesNotMatch(lanzador, /open -a Terminal|tell application "Terminal"/);
assert.doesNotMatch(lanzador, /powershell|taskkill|cmd\.exe/i);
assert.doesNotMatch(lanzador, /NO VEO EL STOP/);
execFileSync('bash', ['-n', fileURLToPath(new URL('./lanzador.sh', import.meta.url))], { stdio: 'pipe' });
execFileSync('bash', ['-n', fileURLToPath(new URL('./probar.sh', import.meta.url))], { stdio: 'pipe' });
execFileSync('bash', ['-n', fileURLToPath(new URL('./postinstall', import.meta.url))], { stdio: 'pipe' });

const construir = fs.readFileSync(new URL('./construir.mjs', import.meta.url), 'utf8');
assert.match(construir, /Profito-Mac\.pkg/);
assert.match(construir, /pkgbuild/);
assert.match(construir, /productbuild/);
assert.match(construir, /--install-location', '\/Applications'/);
assert.match(construir, /--component-plist/);
assert.match(construir, /plistComponentes/);
assert.doesNotMatch(construir, /hdiutil/);
assert.doesNotMatch(construir, /Profito-Mac\.dmg/);
assert.match(construir, /abrir-granja-icon\.icns/);
assert.doesNotMatch(construir, /accounts\.json/);

console.log('app mac ok');

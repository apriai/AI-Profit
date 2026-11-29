import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { archivoEstrategias, dataDir, dentroDeApp, dirSoporteMac, resolverDatos } from './rutas.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rutas-profito-'));

assert.equal(dentroDeApp('/Applications/Profito.app/Contents/Resources/app'), true);
assert.equal(dentroDeApp('/Applications/Profito.app/Contents'), true);
assert.equal(dentroDeApp('/Users/ana/Documents/TradingLink'), false);
assert.equal(dentroDeApp('C:\\Users\\ana\\AppData\\Local\\Profito'), false);
assert.equal(dentroDeApp('C:\\Apps\\Profito.app\\Contents\\Resources\\app'), true);
assert.equal(dirSoporteMac('/Users/ana'), path.join('/Users/ana', 'Library', 'Application Support', 'Profito'));

const casa = path.join(tmp, 'casa');
const app = path.join(tmp, 'Profito.app', 'Contents', 'Resources', 'app');
fs.mkdirSync(app, { recursive: true });
fs.writeFileSync(path.join(app, 'accounts.json'), '{}');
const soporte = resolverDatos({ root: app, platform: 'darwin', home: casa, env: {} });
assert.equal(soporte, path.join(casa, 'Library', 'Application Support', 'Profito'));
assert.equal(fs.existsSync(soporte), true);
assert.equal(fs.readFileSync(path.join(app, 'accounts.json'), 'utf8'), '{}');

const otra = resolverDatos({ root: app, platform: 'win32', home: casa, env: {} });
assert.equal(otra, app);
const vacia = path.join(tmp, 'Vacia.app', 'Contents', 'Resources', 'app');
fs.mkdirSync(vacia, { recursive: true });
const enDatos = resolverDatos({ root: vacia, platform: 'win32', home: casa, env: {} });
assert.equal(enDatos, path.join(vacia, 'datos'));
assert.equal(enDatos.includes('Application Support'), false);

const dev = path.join(tmp, 'carpeta');
fs.mkdirSync(dev);
fs.writeFileSync(path.join(dev, 'sod.json'), '{}');
const legado = resolverDatos({ root: dev, platform: 'darwin', home: casa, env: {} });
assert.equal(legado, dev);
assert.equal(fs.existsSync(path.join(dev, 'datos')), false);

const nueva = path.join(tmp, 'nueva');
fs.mkdirSync(nueva);
const datos = resolverDatos({ root: nueva, platform: 'linux', home: casa, env: {} });
assert.equal(datos, path.join(nueva, 'datos'));
assert.equal(fs.existsSync(datos), true);

const forzado = path.join(tmp, 'forzado');
const conEnv = resolverDatos({
  root: app, platform: 'darwin', home: casa,
  env: { PROFITO_DATOS: forzado },
});
assert.equal(conEnv, path.resolve(forzado));
assert.equal(fs.existsSync(forzado), true);

assert.equal(
  archivoEstrategias({ root: app, platform: 'darwin', home: casa, env: {} }),
  path.join(soporte, 'estrategias-propias.json'),
);
assert.equal(
  archivoEstrategias({ root: dev, platform: 'darwin', home: casa, env: {} }),
  path.join(dev, 'estrategias-propias.json'),
);
assert.equal(
  archivoEstrategias({ root: app, platform: 'win32', home: casa, env: {} }),
  path.join(app, 'estrategias-propias.json'),
);
const propio = path.join(tmp, 'mio.json');
assert.equal(
  archivoEstrategias({ root: app, platform: 'darwin', home: casa, env: { ESTRATEGIAS_PROPIAS_FILE: propio } }),
  propio,
);

const real = dataDir();
assert.equal(typeof real, 'string');
assert.equal(real.includes(`${path.sep}Profito.app${path.sep}`), false);

console.log('rutas ok');

// Revisión estática. No abre TradingView y no compila el Pine en su servidor.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { revisarPine } from './pine-sintaxis.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pineDir = path.join(here, 'pine');
const archivos = fs.readdirSync(pineDir).filter(n => n.endsWith('.pine')).sort();
assert.ok(archivos.includes('gex-put-call-walls.pine'));

for (const nombre of archivos) {
  const src = fs.readFileSync(path.join(pineDir, nombre), 'utf8');
  const mal = revisarPine(src, nombre);
  assert.deepEqual(mal, [], nombre + (mal[0] ? ` línea ${mal[0].linea}: ${mal[0].texto}` : ''));
}

const gex = fs.readFileSync(path.join(pineDir, 'gex-put-call-walls.pine'), 'utf8');
const lineas = gex.split('\n');
const decl = lineas.findIndex(l => l.includes('vacioNq(float etf, float y) =>'));
assert.ok(decl >= 0, 'sigue la función de Wall 2 vacío');
assert.equal(lineas[decl].trim(), 'vacioNq(float etf, float y) =>');
assert.equal(/^\s*bool\s+vacioNq\s*\(/.test(lineas[decl]), false);

// El caso que rompió la 0.13.10: tipo delante del nombre, línea 199 del script de entonces.
const roto = [
  '// comentario {text} no cuenta',
  'hasBit(int f, int b) =>',
  '    math.floor(f / b) % 2 == 1',
  'bool vacioNq(float etf, float y) =>',
  '    not (etf > 0) and not (y > 0)',
  'string aviso = "el {text} de un texto sí vale"',
  'int suelto = 1',
].join('\n');
const hallados = revisarPine(roto, 'muestra.pine');
assert.equal(hallados.length, 1);
assert.equal(hallados[0].linea, 4);
assert.equal(hallados[0].columna, 1);
assert.equal(hallados[0].clase, 'metodo');
assert.match(hallados[0].texto, /bool vacioNq\(\.\.\.\) =>/);
assert.match(hallados[0].texto, /is not a valid method keyword/);

const hueco = 'label.new(bar_index, close, {text})\n';
const h = revisarPine(hueco, 'hueco.pine');
assert.equal(h.length, 1);
assert.equal(h[0].clase, 'hueco');
assert.equal(h[0].linea, 1);
assert.match(h[0].texto, /\{text\}/);

const plantilla = 'x = `hola ${nombre}`\n';
const p = revisarPine(plantilla, 'js.pine');
assert.ok(p.some(e => e.clase === 'plantilla'));
assert.ok(p.some(e => e.clase === 'hueco'));

console.log('pine-sintaxis ok');

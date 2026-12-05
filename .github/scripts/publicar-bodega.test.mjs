import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BODEGA_REPO, NOTAS, esMayor, publicarBodega, tituloDe } from './publicar-bodega.mjs';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

eq(esMayor('v0.13.24', 'v0.13.23'), true);
eq(esMayor('v0.13.24', 'v0.13.24'), false);
eq(esMayor('v0.13.23', 'v0.13.24'), false);
eq(tituloDe('v0.13.24'), 'AI Profit v0.13.24');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bodega-'));
const exe = path.join(dir, 'Profito-Setup.exe');
fs.writeFileSync(exe, 'x');
const token = 'token-de-prueba-bodega-0123456789';
const shaAjeno = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function fake(mapa) {
  const llamadas = [];
  const ejecutar = (argv, tok, input) => {
    llamadas.push({ argv, token: tok, input });
    const clave = argv.join(' ');
    ok(!clave.includes(token), 'el token no va en los argumentos');
    if (input) ok(!String(input).includes(token), 'el token no va en el cuerpo');
    ok(!clave.includes(shaAjeno), 'no se usa el SHA del código como destino');
    for (const [re, res] of mapa) if (re.test(clave)) return typeof res === 'function' ? res() : res;
    return { status: 1, stdout: '', stderr: 'sin fake ' + clave };
  };
  return { ejecutar, llamadas };
}

const sinToken = publicarBodega({ token: '', tag: 'v0.13.24', assets: [exe], ejecutar: () => { throw new Error('no'); } });
eq(sinToken.estado, 'omitido');

const mala = publicarBodega({ token, tag: 'latest', assets: [exe], ejecutar: () => { throw new Error('no'); } });
eq(mala.estado, 'aviso');

const falta = publicarBodega({ token, tag: 'v0.13.24', assets: [path.join(dir, 'no.exe')], ejecutar: () => { throw new Error('no'); } });
eq(falta.estado, 'aviso');

function mapaNuevo() {
  return [
    [/commits\/main/, { status: 0, stdout: 'abc\n', stderr: '' }],
    [/release view --json tagName/, { status: 1, stdout: '', stderr: 'no latest' }],
    [/release view v0\.13\.24 --repo .*--json assets/, { status: 0, stdout: 'Profito-Setup.exe\n', stderr: '' }],
    [/release view v0\.13\.24 --repo apriai\/Profito-Descargas$/, { status: 1, stdout: '', stderr: 'no release' }],
    [/release create /, { status: 0, stdout: '', stderr: '' }],
    [/repos\/apriai\/Profito-Descargas\/releases\/latest/, { status: 0, stdout: 'v0.13.24\n', stderr: '' }],
    [/repos\/apriai\/AI-Profit\/releases\/latest/, { status: 0, stdout: 'v0.13.24\n', stderr: '' }],
    [/curl -sI https:\/\/github.com\/apriai\/Profito-Descargas/, { status: 0, stdout: 'location: https://github.com/apriai/Profito-Descargas/releases/tag/v0.13.24\n', stderr: '' }],
    [/curl -sI https:\/\/github.com\/apriai\/AI-Profit/, { status: 0, stdout: 'location: https://github.com/apriai/AI-Profit/releases/tag/v0.13.24\n', stderr: '' }],
  ];
}

const nuevo = fake(mapaNuevo());
const pub = publicarBodega({ token, tag: 'v0.13.24', assets: [exe], ejecutar: nuevo.ejecutar });
eq(pub.estado, 'ok', pub.detalle);
eq(pub.latest, true);
const crear = nuevo.llamadas.find((c) => c.argv.join(' ').includes('release create'));
ok(crear, 'crea la release');
ok(crear.argv.includes('--target') && crear.argv.includes('main'));
ok(crear.argv.includes('--repo') && crear.argv.includes(BODEGA_REPO));
ok(crear.argv.includes('--latest'));
ok(!crear.argv.includes('--latest=false'));
ok(crear.argv.includes(exe));
ok(crear.argv.includes(NOTAS));
eq(crear.token, token);
const origen = nuevo.llamadas.find((c) => c.argv.join(' ').includes('repos/apriai/AI-Profit/releases/latest'));
eq(origen.token, null, 'AI-Profit se lee con el token del workflow, no con el de la bodega');
const curlBodega = nuevo.llamadas.find((c) => c.argv[0] === 'curl' && c.argv.join(' ').includes('Profito-Descargas'));
eq(curlBodega.token, null);

const vacio = fake([
  [/commits\/main/, { status: 1, stdout: '', stderr: 'empty' }],
  [/contents\/README.md/, { status: 0, stdout: '', stderr: '' }],
  ...mapaNuevo().slice(1),
]);
const conReadme = publicarBodega({ token, tag: 'v0.13.24', assets: [exe], ejecutar: vacio.ejecutar });
eq(conReadme.estado, 'ok', conReadme.detalle);
const put = vacio.llamadas.find((c) => c.argv.includes('PUT'));
ok(put && put.input && put.input.includes('instaladores'));
const json = JSON.parse(put.input);
ok(Buffer.from(json.content, 'base64').toString('utf8').includes('Profito-Setup.exe'));

const putMal = fake([
  [/commits\/main/, { status: 1, stdout: '', stderr: 'empty' }],
  [/contents\/README.md/, { status: 1, stdout: '', stderr: '403' }],
]);
eq(publicarBodega({ token, tag: 'v0.13.24', assets: [exe], ejecutar: putMal.ejecutar }).estado, 'aviso');
ok(!putMal.llamadas.some((c) => c.argv.join(' ').includes('release create')));

const cae = fake([
  [/commits\/main/, { status: 0, stdout: 'abc\n', stderr: '' }],
  [/release view --json tagName/, { status: 1, stdout: '', stderr: '' }],
  [/release view v0\.13\.24 --repo/, { status: 1, stdout: '', stderr: '' }],
  [/release create /, { status: 1, stdout: '', stderr: 'boom' }],
  [/release upload /, { status: 1, stdout: '', stderr: 'tambíen' }],
]);
const fallo = publicarBodega({ token, tag: 'v0.13.24', assets: [exe], ejecutar: cae.ejecutar });
eq(fallo.estado, 'aviso');
ok(fallo.detalle.includes('no publiqué'));

function publicarSobre(latest) {
  const f = fake([
    [/commits\/main/, { status: 0, stdout: 'abc\n', stderr: '' }],
    [/release view --json tagName/, { status: 0, stdout: latest + '\n', stderr: '' }],
    [/release view v0\.13\.24 --repo .*--json assets/, { status: 0, stdout: 'Profito-Setup.exe\n', stderr: '' }],
    [/release view v0\.13\.24 --repo apriai\/Profito-Descargas$/, { status: 0, stdout: 'existe\n', stderr: '' }],
    [/release edit /, { status: 0, stdout: '', stderr: '' }],
    [/release upload /, { status: 0, stdout: '', stderr: '' }],
    [/repos\/apriai\/Profito-Descargas\/releases\/latest/, { status: 0, stdout: 'v0.13.24\n', stderr: '' }],
    [/repos\/apriai\/AI-Profit\/releases\/latest/, { status: 0, stdout: 'v0.13.24\n', stderr: '' }],
    [/curl /, { status: 0, stdout: 'https://github.com/apriai/Profito-Descargas/releases/tag/v0.13.24\nhttps://github.com/apriai/AI-Profit/releases/tag/v0.13.24\n', stderr: '' }],
  ]);
  const r = publicarBodega({ token, tag: 'v0.13.24', assets: [exe], ejecutar: f.ejecutar });
  const edit = f.llamadas.find((c) => c.argv.includes('release') && c.argv.includes('edit'));
  return { r, edit };
}

const misma = publicarSobre('v0.13.24');
eq(misma.r.estado, 'ok', misma.r.detalle);
ok(misma.edit.argv.includes('--latest') && !misma.edit.argv.includes('--latest=false'), 'la misma etiqueta sigue siendo Latest');

const vieja = publicarSobre('v0.13.23');
ok(vieja.edit.argv.includes('--latest') && !vieja.edit.argv.includes('--latest=false'));

const futura = fake([
  [/commits\/main/, { status: 0, stdout: 'abc\n', stderr: '' }],
  [/release view --json tagName/, { status: 0, stdout: 'v0.13.25\n', stderr: '' }],
  [/release view v0\.13\.24 --repo .*--json assets/, { status: 0, stdout: 'Profito-Setup.exe\n', stderr: '' }],
  [/release view v0\.13\.24 --repo apriai\/Profito-Descargas$/, { status: 0, stdout: 'existe\n', stderr: '' }],
  [/release edit /, { status: 0, stdout: '', stderr: '' }],
  [/release upload /, { status: 0, stdout: '', stderr: '' }],
]);
const noLatest = publicarBodega({ token, tag: 'v0.13.24', assets: [exe], ejecutar: futura.ejecutar });
eq(noLatest.estado, 'ok');
eq(noLatest.latest, false);
const editFutura = futura.llamadas.find((c) => c.argv.includes('edit'));
ok(editFutura.argv.includes('--latest=false'));
ok(!futura.llamadas.some((c) => c.argv[0] === 'curl'), 'si no es Latest no hace falta comprobar las dos URLs');

const redir = fake(mapaNuevo().map(([re, res]) => (
  re.source.startsWith('curl -sI https:\\/\\/github.com\\/apriai\\/Profito-Descargas')
    ? [re, { status: 0, stdout: 'location: https://github.com/apriai/Profito-Descargas/releases/tag/v0.0.1\n', stderr: '' }]
    : [re, res]
)));
const malRedirect = publicarBodega({ token, tag: 'v0.13.24', assets: [exe], ejecutar: redir.ejecutar });
eq(malRedirect.estado, 'aviso');
ok(malRedirect.detalle.includes('no redirige'));

const cli = fs.readFileSync(fileURLToPath(new URL('./publicar-bodega.mjs', import.meta.url)), 'utf8');
ok(cli.includes("process.exit(0)") === false);
ok(cli.includes('::warning::'));

console.log(`publicar-bodega: ${n} comprobaciones`);

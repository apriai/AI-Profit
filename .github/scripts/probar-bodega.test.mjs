import assert from 'node:assert/strict';
import { probarBodega } from './probar-bodega.mjs';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

const token = 'token-de-prueba-bodega-0123456789';
const repo = 'apriai/Profito-Descargas';

eq(probarBodega({ token: '', runId: '1', ejecutar: () => { throw new Error('no'); } }).ok, false);
eq(probarBodega({ token: 'corto', runId: '1', ejecutar: () => { throw new Error('no'); } }).ok, false);

function mundo({ latestDespues, crearFalla, vacio, noBorra } = {}) {
  const llamadas = [];
  let creado = false;
  let borrado = false;
  let nLatest = 0;
  const ejecutar = (argv, tok, input) => {
    llamadas.push({ argv, token: tok, input });
    const s = argv.join(' ');
    ok(!s.includes(token) && !(input && String(input).includes(token)), 'el token no sale en la llamada');
    ok(!s.includes('Profito-Setup.exe') && !s.includes('Profito-Mac.pkg'), 'no sube un instalador');
    if (s.includes('--jq') && s.includes('.full_name')) return { status: 0, stdout: repo + '\n', stderr: '' };
    if (s.includes('releases/latest')) {
      nLatest += 1;
      if (nLatest > 1 && latestDespues) return { status: 0, stdout: latestDespues + '\n', stderr: '' };
      return { status: 1, stdout: '', stderr: '404' };
    }
    if (s.includes('commits/main')) return vacio ? { status: 1, stdout: '', stderr: 'empty' } : { status: 0, stdout: 'abc\n', stderr: '' };
    if (s.includes('contents/README.md')) return { status: 0, stdout: '', stderr: '' };
    if (s.includes('release create')) {
      creado = true;
      ok(s.includes('--draft') && s.includes('--latest=false') && s.includes('--target') && s.includes('main'), s);
      ok(s.includes('probe-bodega-99'), s);
      return crearFalla ? { status: 1, stdout: '', stderr: 'no commits' } : { status: 0, stdout: '', stderr: '' };
    }
    if (s.includes('release delete')) {
      borrado = true;
      return { status: 0, stdout: '', stderr: '' };
    }
    if (s.includes('release view')) {
      if (borrado) return noBorra ? { status: 0, stdout: 'sigue\n', stderr: '' } : { status: 1, stdout: '', stderr: 'gone' };
      if (!creado) return { status: 1, stdout: '', stderr: 'no' };
      return { status: 0, stdout: '{"draft":true,"assets":"probe-bodega-99.txt"}\n', stderr: '' };
    }
    return { status: 1, stdout: '', stderr: 'sin fake ' + s };
  };
  return { ejecutar, llamadas };
}

const bien = mundo();
const okRun = probarBodega({ token, runId: '99', repo, ejecutar: bien.ejecutar });
eq(okRun.ok, true, okRun.detalle);
ok(bien.llamadas.some((c) => c.argv.includes('delete') && c.argv.includes('--cleanup-tag')));
ok(!bien.llamadas.some((c) => c.argv.includes('PUT')));

const vacio = mundo({ vacio: true });
const conReadme = probarBodega({ token, runId: '99', repo, ejecutar: vacio.ejecutar });
eq(conReadme.ok, true, conReadme.detalle);
eq(conReadme.readme, true);
const put = vacio.llamadas.find((c) => c.argv.includes('PUT'));
ok(put && JSON.parse(put.input).message.includes('instaladores'));

const roto = mundo({ crearFalla: true });
const fallo = probarBodega({ token, runId: '99', repo, ejecutar: roto.ejecutar });
eq(fallo.ok, false);
ok(fallo.detalle.includes('no pude crear'));
ok(roto.llamadas.some((c) => c.argv.includes('delete')), 'intenta borrar aunque crear falle');

const movio = mundo({ latestDespues: 'v9.9.9' });
const cambio = probarBodega({ token, runId: '99', repo, ejecutar: movio.ejecutar });
eq(cambio.ok, false);
ok(cambio.detalle.includes('v9.9.9'));

const queda = mundo({ noBorra: true });
const sucio = probarBodega({ token, runId: '99', repo, ejecutar: queda.ejecutar });
eq(sucio.ok, false);
ok(sucio.detalle.includes('no pude borrar'));

const ciego = mundo();
const noLee = probarBodega({
  token,
  runId: '99',
  repo,
  ejecutar: (argv, tok) => {
    if (argv.join(' ').includes('.full_name')) return { status: 1, stdout: '', stderr: '403' };
    return ciego.ejecutar(argv, tok);
  },
});
eq(noLee.ok, false);
ok(noLee.detalle.includes('no lee'));

console.log(`probar-bodega: ${n} comprobaciones`);

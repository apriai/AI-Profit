import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decidir, evaluar, versionDistinta, yaEstaProbada } from './granja-ya-probada.mjs';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

eq(decidir({ eventName: 'pull_request', mode: 'prueba', saltar: false, yaProbada: true, versionCambio: true }), 'si');
eq(decidir({ eventName: 'push', mode: 'release', saltar: true, yaProbada: false, versionCambio: false }), 'no');
eq(decidir({ eventName: 'push', mode: 'release', saltar: false, yaProbada: true, versionCambio: false }), 'no');
eq(decidir({ eventName: 'push', mode: 'prueba', saltar: false, yaProbada: false, versionCambio: true }), 'no');
eq(decidir({ eventName: 'push', mode: 'prueba', saltar: false, yaProbada: false, versionCambio: false }), 'si');
eq(decidir({ eventName: 'push', mode: 'release', saltar: false, yaProbada: false, versionCambio: true }), 'si');
eq(decidir({ eventName: 'workflow_dispatch', mode: 'release', saltar: false, yaProbada: false, versionCambio: false }), 'si');

let llamadas = 0;
const pr = evaluar(
  { GITHUB_EVENT_NAME: 'pull_request', GRANJA_DECIDIR: 'prueba' },
  { yaProbada: () => { llamadas++; return true; }, versionCambio: () => { llamadas++; return true; } },
);
eq(pr.correr, 'si');
eq(llamadas, 0, 'en el pull request no consulta el historial');

const roto = evaluar(
  { GITHUB_EVENT_NAME: 'push', GRANJA_DECIDIR: 'release' },
  { yaProbada: () => { throw new Error('api'); }, versionCambio: () => true },
);
eq(roto.correr, 'si');
eq(roto.motivo, 'sin historial de pruebas');

const ya = evaluar(
  { GITHUB_EVENT_NAME: 'push', GRANJA_DECIDIR: 'prueba' },
  { yaProbada: () => true, versionCambio: () => { throw new Error('no debía'); } },
);
eq(ya.correr, 'no');

const version = evaluar(
  { GITHUB_EVENT_NAME: 'push', GRANJA_DECIDIR: 'prueba' },
  { yaProbada: () => false, versionCambio: () => true },
);
eq(version.correr, 'no');

const releaseNueva = evaluar(
  { GITHUB_EVENT_NAME: 'push', GRANJA_DECIDIR: 'release' },
  { yaProbada: () => false, versionCambio: () => true },
);
eq(releaseNueva.correr, 'si');

const manual = evaluar(
  { GITHUB_EVENT_NAME: 'workflow_dispatch', GRANJA_DECIDIR: 'release', SALTAR_E2E: 'true' },
  { yaProbada: () => false, versionCambio: () => false },
);
eq(manual.correr, 'no');

eq(versionDistinta({ antes: '', leer: () => '0.13.24' }), false);
eq(versionDistinta({ antes: '0'.repeat(40), leer: () => '0.13.24' }), false);
eq(versionDistinta({
  antes: 'a'.repeat(40),
  leer: (rev) => (rev === 'WORK' ? '0.13.24' : '0.13.23'),
}), true);
eq(versionDistinta({
  antes: 'b'.repeat(40),
  leer: () => { throw new Error('shallow'); },
}), false, 'si no se puede leer, no se da por cambiada');

const repo = 'apriai/AI-Profit';
const mismo = yaEstaProbada({
  sha: 'abc',
  repo,
  mensaje: '',
  arbol: () => { throw new Error('no'); },
  api: (ruta) => {
    if (ruta.endsWith('/check-runs')) return [{ name: 'granja', conclusion: 'success', head_sha: 'abc' }];
    throw new Error(ruta);
  },
});
eq(mismo, { ok: true, via: 'mismo-commit' });

function apiPr({ treeHead, conclusion = 'success', headSha = 'head', pulls = [{ number: 5, head: { sha: 'head' } }] }) {
  return (ruta) => {
    if (ruta.endsWith('/commits/merge/check-runs')) return [];
    if (ruta.endsWith('/commits/merge/pulls')) return pulls;
    if (ruta.endsWith('/pulls/5') || ruta.endsWith('/pulls/8')) return { number: 5, head: { sha: headSha } };
    if (ruta.endsWith('/commits/head/check-runs')) return [{ name: 'granja', conclusion, head_sha: headSha }];
    throw new Error(ruta);
  };
}

eq(yaEstaProbada({
  sha: 'merge',
  repo,
  mensaje: 'Merge pull request #5 from apriai/x',
  arbol: (rev) => (rev === 'head' ? 'ARBOL' : 'OTRO'),
  api: apiPr({ treeHead: 'ARBOL' }),
}).ok, false);

eq(yaEstaProbada({
  sha: 'merge',
  repo,
  mensaje: 'Merge pull request #5 from apriai/x',
  arbol: () => 'ARBOL',
  api: apiPr({}),
}), { ok: true, via: 'pr-5' });

eq(yaEstaProbada({
  sha: 'merge',
  repo,
  mensaje: 'El resumen (#8)',
  arbol: () => 'ARBOL',
  api: apiPr({ pulls: [] }),
}), { ok: true, via: 'pr-8' });

eq(yaEstaProbada({
  sha: 'merge',
  repo,
  mensaje: 'Merge pull request #5 from apriai/x',
  arbol: () => 'ARBOL',
  api: apiPr({ conclusion: 'failure' }),
}).ok, false);

eq(yaEstaProbada({
  sha: 'merge',
  repo,
  mensaje: '',
  arbol: () => 'ARBOL',
  api: () => [],
}), { ok: false, via: 'sin-prueba' });

const out = path.join(os.tmpdir(), `granja-decidir-${process.pid}.txt`);
const script = fileURLToPath(new URL('./granja-ya-probada.mjs', import.meta.url));
const cli = spawnSync(process.execPath, [script], {
  env: { ...process.env, GITHUB_EVENT_NAME: 'pull_request', GITHUB_OUTPUT: out, GRANJA_DECIDIR: 'prueba' },
  encoding: 'utf8',
});
eq(cli.status, 0, cli.stderr);
eq(fs.readFileSync(out, 'utf8'), 'correr=si\n');

console.log(`granja-ya-probada: ${n} comprobaciones`);

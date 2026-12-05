// Comprueba que BODEGA_TOKEN puede crear y borrar una release de prueba en
// apriai/Profito-Descargas. No marca Latest y no sube Profito-Setup.exe ni
// Profito-Mac.pkg. Borra el borrador al terminar.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BODEGA_REPO, README_BODEGA, asegurarReadme, ejecutarProceso, recortar } from './publicar-bodega.mjs';

function dormir(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function conReintento(fn, veces, pausa) {
  let ultimo;
  for (let i = 0; i < veces; i++) {
    ultimo = fn();
    if (ultimo && ultimo.status === 0) return ultimo;
    if (pausa && i + 1 < veces) pausa();
  }
  return ultimo || { status: 1, stdout: '', stderr: '' };
}

function leerLatest(ejecutar, repo, token) {
  const r = ejecutar(['gh', 'api', `repos/${repo}/releases/latest`, '--jq', '.tag_name'], token);
  if (r.status !== 0) return 'ninguna';
  return String(r.stdout || '').trim() || 'ninguna';
}

export function probarBodega({
  token,
  runId,
  repo = BODEGA_REPO,
  ejecutar,
  readme = README_BODEGA,
  reintentos = 1,
  pausa,
  escribirArchivo,
}) {
  if (!token || String(token).trim().length < 10) {
    return { ok: false, detalle: 'BODEGA_TOKEN no está visible para el workflow' };
  }
  const tag = `probe-bodega-${runId}`;
  if (!/^probe-bodega-[A-Za-z0-9._-]+$/.test(tag)) return { ok: false, detalle: 'etiqueta de prueba insegura' };

  const identidad = ejecutar(['gh', 'api', `repos/${repo}`, '--jq', '.full_name'], token);
  if (identidad.status !== 0 || !String(identidad.stdout || '').includes(repo)) {
    return { ok: false, detalle: 'el token no lee ' + repo + ': ' + (recortar(identidad.stderr || identidad.stdout, token) || 'sin respuesta') };
  }

  const antes = leerLatest(ejecutar, repo, token);
  const base = asegurarReadme({ repo, ejecutar, token, readme });
  if (base.error) return { ok: false, detalle: base.error, tag, latest: antes };

  const archivo = escribirArchivo
    ? escribirArchivo()
    : path.join(os.tmpdir(), `probe-bodega-${runId}.txt`);
  if (!escribirArchivo) fs.writeFileSync(archivo, 'probe-bodega\n');
  if (path.basename(archivo) === 'Profito-Setup.exe' || path.basename(archivo) === 'Profito-Mac.pkg') {
    return { ok: false, detalle: 'la prueba no puede subir un instalador real', tag };
  }

  let error = '';
  const veces = Math.max(1, reintentos);
  const crear = conReintento(
    () => ejecutar([
      'gh', 'release', 'create', tag, archivo,
      '--repo', repo,
      '--draft',
      '--latest=false',
      '--target', 'main',
      '--title', `Prueba ${tag}`,
      '--notes', 'Se borra sola. No es una versión de Profito.',
    ], token),
    veces,
    pausa,
  );
  if (crear.status !== 0) {
    error = 'no pude crear la release de prueba: ' + (recortar(crear.stderr || crear.stdout, token) || 'falló');
  } else {
    const ver = ejecutar(['gh', 'release', 'view', tag, '--repo', repo, '--json', 'isDraft,assets', '--jq', '{draft:.isDraft,assets:([.assets[].name]|join(","))}'], token);
    const vista = String(ver.stdout || '');
    if (ver.status !== 0 || !vista.includes('probe-bodega') || !vista.includes('true')) {
      error = 'la release de prueba no quedó como borrador con el archivo';
    }
  }

  let sigue;
  for (let i = 0; i < veces; i++) {
    ejecutar(['gh', 'release', 'delete', tag, '--repo', repo, '--yes', '--cleanup-tag'], token);
    sigue = ejecutar(['gh', 'release', 'view', tag, '--repo', repo], token);
    if (sigue.status !== 0) break;
    if (pausa && i + 1 < veces) pausa();
  }
  const despues = leerLatest(ejecutar, repo, token);
  if (!error && sigue.status === 0) error = `no pude borrar la release de prueba ${tag}`;
  if (!error && antes !== despues) error = `releases/latest cambió de ${antes} a ${despues}`;
  if (error) return { ok: false, detalle: error, tag, latest: despues };
  const notaReadme = base.creo ? ' Se creó README.md porque el repositorio estaba vacío.' : '';
  return { ok: true, detalle: `probe ${tag} creada y borrada; latest sigue ${antes}.${notaReadme}`, tag, latest: antes, readme: !!base.creo };
}

function resumen(texto) {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, texto + '\n');
}

function main() {
  const token = process.env.BODEGA_TOKEN || '';
  if (token) console.log(`BODEGA_TOKEN presente, longitud ${token.length}`);
  const r = probarBodega({
    token,
    runId: process.env.GITHUB_RUN_ID || `local-${Date.now()}`,
    ejecutar: ejecutarProceso,
    reintentos: 3,
    pausa: () => dormir(2000),
  });
  console.log(r.ok ? `PROBE_OK ${r.detalle}` : `PROBE_FALLO ${r.detalle}`);
  resumen(r.ok ? `Bodega: ${r.detalle}` : `Bodega falló: ${r.detalle}`);
  if (!r.ok) {
    console.log(`::error::${r.detalle}`);
    process.exit(1);
  }
}

const esCli = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (esCli) main();

// Copia una release ya publicada en AI-Profit al repositorio público
// apriai/Profito-Descargas. No toca órdenes. Si el token falta o la copia
// falla, no lanza: el caller publica igual en AI-Profit.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const BODEGA_REPO = 'apriai/Profito-Descargas';
export const ORIGEN_REPO = 'apriai/AI-Profit';
export const NOTAS = 'Instaladores: Profito-Setup.exe (Windows) y Profito-Mac.pkg (Mac Intel y Apple Silicon).';
export const README_BODEGA = `# Profito-Descargas

Este repositorio solo publica los instaladores de Profito.

- Windows: Profito-Setup.exe
- Mac: Profito-Mac.pkg

No hay código aquí. No hace falta clonar nada.
`;

export function tituloDe(tag) {
  return `AI Profit ${tag}`;
}

export function recortar(texto, token) {
  let s = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (token) s = s.split(token).join('***');
  s = s.replace(/github_pat_[A-Za-z0-9_]+/g, '***').replace(/ghp_[A-Za-z0-9]+/g, '***');
  return s;
}

function parte(texto) {
  const m = String(texto || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function esMayor(a, b) {
  const pa = parte(a);
  const pb = parte(b);
  if (!pa) return false;
  if (!pb) return true;
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return true;
    if (pa[i] < pb[i]) return false;
  }
  return false;
}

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

export function asegurarReadme({ repo, ejecutar, token, readme = README_BODEGA }) {
  const ver = ejecutar(['gh', 'api', `repos/${repo}/commits/main`, '--jq', '.sha'], token);
  if (ver.status === 0 && String(ver.stdout || '').trim()) return { creo: false };
  const body = JSON.stringify({
    message: 'Inicial: este repositorio solo publica instaladores.',
    content: Buffer.from(readme, 'utf8').toString('base64'),
  });
  const put = ejecutar(['gh', 'api', '--method', 'PUT', `repos/${repo}/contents/README.md`, '--input', '-'], token, body);
  if (put.status !== 0) return { creo: false, error: recortar(put.stderr || put.stdout, token) || 'no pude crear el README' };
  return { creo: true };
}

export function publicarBodega({
  token,
  tag,
  assets,
  titulo,
  notas,
  origenRepo = ORIGEN_REPO,
  bodegaRepo = BODEGA_REPO,
  ejecutar,
  readme = README_BODEGA,
  reintentos = 1,
  pausa,
}) {
  if (!token || !String(token).trim()) {
    return { estado: 'omitido', detalle: 'no está BODEGA_TOKEN; la release de AI-Profit sigue' };
  }
  if (!/^v\d+\.\d+\.\d+$/.test(String(tag || ''))) {
    return { estado: 'aviso', detalle: `etiqueta inesperada: ${tag}` };
  }
  const lista = assets || [];
  if (!lista.length) return { estado: 'aviso', detalle: 'no hay archivo que publicar' };
  for (const a of lista) {
    if (!a || !fs.existsSync(a)) return { estado: 'aviso', detalle: `no está el archivo ${a}` };
  }

  const gh = (args, tok = token) => ejecutar(['gh', ...args], tok);
  const veces = Math.max(1, reintentos);

  const base = asegurarReadme({ repo: bodegaRepo, ejecutar, token, readme });
  if (base.error) return { estado: 'aviso', detalle: 'no pude preparar Profito-Descargas: ' + base.error };

  let marcarLatest = true;
  const actual = gh(['release', 'view', '--json', 'tagName', '--jq', '.tagName', '--repo', bodegaRepo]);
  if (actual.status === 0) {
    const otro = String(actual.stdout || '').trim();
    if (otro === tag) marcarLatest = true;
    else if (otro && !esMayor(tag, otro)) marcarLatest = false;
  }
  const latestFlag = marcarLatest ? '--latest' : '--latest=false';
  const tituloFinal = titulo || tituloDe(tag);
  const notasFinal = notas || NOTAS;

  const ver = gh(['release', 'view', tag, '--repo', bodegaRepo]);
  if (ver.status !== 0) {
    const crear = conReintento(
      () => gh(['release', 'create', tag, ...lista, '--target', 'main', latestFlag, '--title', tituloFinal, '--notes', notasFinal, '--repo', bodegaRepo]),
      veces,
      pausa,
    );
    if (crear.status !== 0) {
      const subir = gh(['release', 'upload', tag, ...lista, '--clobber', '--repo', bodegaRepo]);
      if (subir.status !== 0) {
        return { estado: 'aviso', detalle: 'no publiqué en Profito-Descargas: ' + recortar(`${crear.stderr || ''} ${subir.stderr || ''}`, token) };
      }
      if (marcarLatest) {
        const edit = gh(['release', 'edit', tag, '--latest', '--repo', bodegaRepo]);
        if (edit.status !== 0) return { estado: 'aviso', detalle: 'subí el archivo pero no quedó como Latest' };
      }
    }
  } else {
    const edit = gh(['release', 'edit', tag, '--draft=false', '--prerelease=false', latestFlag, '--repo', bodegaRepo]);
    if (edit.status !== 0) return { estado: 'aviso', detalle: 'no pude editar la release de Profito-Descargas' };
    const subir = gh(['release', 'upload', tag, ...lista, '--clobber', '--repo', bodegaRepo]);
    if (subir.status !== 0) return { estado: 'aviso', detalle: 'no pude subir el archivo a Profito-Descargas' };
  }

  const tiene = gh(['release', 'view', tag, '--repo', bodegaRepo, '--json', 'assets', '--jq', '[.assets[].name] | join(",")']);
  if (tiene.status !== 0) return { estado: 'aviso', detalle: 'la release de Profito-Descargas no se pudo leer' };
  for (const a of lista) {
    const nombre = path.basename(a);
    if (!String(tiene.stdout || '').includes(nombre)) return { estado: 'aviso', detalle: `la release no lista ${nombre}` };
  }

  if (marcarLatest) {
    const bodegaLatest = gh(['api', `repos/${bodegaRepo}/releases/latest`, '--jq', '.tag_name']);
    if (bodegaLatest.status !== 0 || String(bodegaLatest.stdout || '').trim() !== tag) {
      return { estado: 'aviso', detalle: `Profito-Descargas releases/latest devolvió '${String(bodegaLatest.stdout || '').trim()}'` };
    }
    const origenLatest = ejecutar(['gh', 'api', `repos/${origenRepo}/releases/latest`, '--jq', '.tag_name'], null);
    if (origenLatest.status !== 0 || String(origenLatest.stdout || '').trim() !== tag) {
      return { estado: 'aviso', detalle: `AI-Profit releases/latest devolvió '${String(origenLatest.stdout || '').trim()}'` };
    }
    const cb = ejecutar(['curl', '-sI', `https://github.com/${bodegaRepo}/releases/latest`], null);
    const co = ejecutar(['curl', '-sI', `https://github.com/${origenRepo}/releases/latest`], null);
    const redir = (r) => `${r.stdout || ''}\n${r.stderr || ''}`;
    if (!redir(cb).includes(`/releases/tag/${tag}`)) return { estado: 'aviso', detalle: 'la página latest de Profito-Descargas no redirige a la etiqueta' };
    if (!redir(co).includes(`/releases/tag/${tag}`)) return { estado: 'aviso', detalle: 'la página latest de AI-Profit no redirige a la etiqueta' };
  }

  return {
    estado: 'ok',
    detalle: `publicado ${tag} en ${bodegaRepo}`,
    latest: marcarLatest,
    urls: lista.map((a) => `https://github.com/${bodegaRepo}/releases/download/${tag}/${path.basename(a)}`),
  };
}

export function ejecutarProceso(argv, token, input) {
  const env = { ...process.env };
  if (token) {
    env.GH_TOKEN = token;
    env.GITHUB_TOKEN = token;
  }
  const r = spawnSync(argv[0], argv.slice(1), {
    env,
    encoding: 'utf8',
    input: input == null ? undefined : input,
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    status: r.status === 0 ? 0 : 1,
    stdout: r.stdout || '',
    stderr: `${r.stderr || ''}${r.error ? r.error.message : ''}`,
  };
}

function leerArgs(argv) {
  const out = { assets: [] };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tag') out.tag = argv[++i];
    else if (a === '--asset') out.assets.push(argv[++i]);
    else if (a === '--origen') out.origen = argv[++i];
    else if (a === '--bodega') out.bodega = argv[++i];
    else throw new Error(`argumento desconocido: ${a}`);
  }
  return out;
}

function main() {
  try {
    const args = leerArgs(process.argv);
    const r = publicarBodega({
      token: process.env.BODEGA_TOKEN || '',
      tag: args.tag,
      assets: args.assets,
      origenRepo: args.origen || ORIGEN_REPO,
      bodegaRepo: args.bodega || BODEGA_REPO,
      ejecutar: ejecutarProceso,
      reintentos: 3,
      pausa: () => dormir(2000),
    });
    console.log(`BODEGA ${r.estado}: ${r.detalle}`);
    if (r.urls) for (const u of r.urls) console.log(`BODEGA_URL ${u}`);
    if (r.estado !== 'ok') console.log(`::warning::${r.detalle}`);
  } catch (e) {
    const msg = recortar(e && e.message, process.env.BODEGA_TOKEN || '');
    console.log(`::warning::Bodega: ${msg}`);
  }
}

const esCli = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (esCli) main();

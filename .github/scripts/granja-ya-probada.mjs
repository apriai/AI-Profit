// Decide si hay que volver a correr la prueba larga de la granja.
// En un pull request siempre corre. En main o al publicar se salta solo
// cuando ese mismo árbol ya tiene la prueba «granja» en verde, o (en el
// workflow de main) cuando VERSION cambió y la va a correr el instalador.
// Si no se puede comprobar, se corre.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function decidir({ eventName, mode, saltar, yaProbada, versionCambio }) {
  if (eventName === 'pull_request') return 'si';
  if (mode === 'release' && saltar) return 'no';
  if (yaProbada) return 'no';
  if (mode === 'prueba' && versionCambio) return 'no';
  return 'si';
}

function tieneExito(payload, sha) {
  const list = Array.isArray(payload) ? payload : [];
  return list.some((c) => c && c.name === 'granja' && c.conclusion === 'success' && (!c.head_sha || c.head_sha === sha));
}

export function yaEstaProbada({ sha, repo, mensaje, arbol, api }) {
  if (!sha || !repo) return { ok: false, via: 'sin-sha' };
  const checks = api(`repos/${repo}/commits/${sha}/check-runs`);
  if (tieneExito(checks, sha)) return { ok: true, via: 'mismo-commit' };
  const pulls = api(`repos/${repo}/commits/${sha}/pulls`) || [];
  const nums = new Set();
  for (const p of pulls) {
    if (p && p.number) nums.add(Number(p.number));
  }
  const msg = String(mensaje || '');
  for (const re of [/Merge pull request #(\d+)/g, /\(#(\d+)\)/g]) {
    for (const m of msg.matchAll(re)) nums.add(Number(m[1]));
  }
  const tree = arbol(sha);
  if (!tree) return { ok: false, via: 'sin-arbol' };
  for (const n of nums) {
    const pr = api(`repos/${repo}/pulls/${n}`);
    const head = pr && pr.head && pr.head.sha;
    if (!head) continue;
    const delHead = api(`repos/${repo}/commits/${head}/check-runs`);
    if (!tieneExito(delHead, head)) continue;
    if (arbol(head) === tree) return { ok: true, via: `pr-${n}` };
  }
  return { ok: false, via: 'sin-prueba' };
}

export function versionDistinta({ antes, leer }) {
  if (!antes || !/^[0-9a-f]{40}$/i.test(antes) || /^0+$/.test(antes)) return false;
  try {
    const prev = String(leer(antes) || '').trim();
    const now = String(leer('WORK') || '').trim();
    if (!/^\d+\.\d+\.\d+$/.test(prev) || !/^\d+\.\d+\.\d+$/.test(now)) return false;
    return prev !== now;
  } catch {
    return false;
  }
}

export function evaluar(env, deps) {
  const eventName = env.GITHUB_EVENT_NAME || '';
  const mode = env.GRANJA_DECIDIR === 'release' ? 'release' : 'prueba';
  const saltar = env.SALTAR_E2E === 'true' || env.SALTAR_E2E === '1';
  let ya = false;
  let versionCambio = false;
  let motivo = '';
  if (eventName !== 'pull_request') {
    try {
      ya = !!deps.yaProbada();
    } catch (e) {
      motivo = 'sin historial de pruebas';
      ya = false;
    }
    if (!ya && mode === 'prueba') {
      try {
        versionCambio = !!deps.versionCambio();
      } catch {
        versionCambio = false;
      }
    }
  }
  const correr = decidir({ eventName, mode, saltar, yaProbada: ya, versionCambio });
  return { correr, ya, versionCambio, motivo };
}

function apiReal(ruta) {
  const esPullUnico = /\/pulls\/\d+$/.test(ruta);
  const esChecks = ruta.includes('/check-runs');
  const jq = esChecks
    ? '.check_runs[] | {name,conclusion,head_sha}'
    : esPullUnico
      ? '{number:.number,head:{sha:.head.sha}}'
      : '.[] | {number:.number,head:{sha:.head.sha}}';
  const args = ['api', '--header', 'Accept: application/vnd.github+json'];
  if (!esPullUnico) args.push('--paginate');
  args.push('--jq', jq, ruta);
  const r = spawnSync('gh', args, { encoding: 'utf8' });
  if (r.status !== 0) {
    if (!esChecks && !esPullUnico) return [];
    throw new Error((r.stderr || r.stdout || 'gh api').trim());
  }
  const txt = (r.stdout || '').trim();
  if (!txt) return esPullUnico ? null : [];
  if (esPullUnico) return JSON.parse(txt);
  return txt.split(/\n/).filter(Boolean).map((l) => JSON.parse(l));
}

function arbol(rev) {
  const leer = () => {
    const r = spawnSync('git', ['rev-parse', `${rev}^{tree}`], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : '';
  };
  const listo = leer();
  if (listo) return listo;
  spawnSync('git', ['fetch', '--depth=1', 'origin', rev], { encoding: 'utf8' });
  return leer();
}

function mensajeHead() {
  const r = spawnSync('git', ['log', '-1', '--format=%B'], { encoding: 'utf8' });
  return r.stdout || '';
}

function leerVersion(rev) {
  if (rev === 'WORK') return fs.readFileSync('VERSION', 'utf8');
  let r = spawnSync('git', ['show', `${rev}:VERSION`], { encoding: 'utf8' });
  if (r.status !== 0) {
    spawnSync('git', ['fetch', '--depth=1', 'origin', rev], { encoding: 'utf8' });
    r = spawnSync('git', ['show', `${rev}:VERSION`], { encoding: 'utf8' });
  }
  if (r.status !== 0) throw new Error('sin VERSION');
  return r.stdout;
}

function main() {
  const r = evaluar(process.env, {
    yaProbada: () => yaEstaProbada({
      sha: process.env.GITHUB_SHA,
      repo: process.env.GITHUB_REPOSITORY,
      mensaje: mensajeHead(),
      arbol,
      api: apiReal,
    }).ok,
    versionCambio: () => versionDistinta({ antes: process.env.EVENT_BEFORE || '', leer: leerVersion }),
  });
  console.log(`granja: correr=${r.correr} yaProbada=${r.ya} versionCambio=${r.versionCambio} ${r.motivo}`.trim());
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `correr=${r.correr}\n`);
}

const esCli = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (esCli) main();

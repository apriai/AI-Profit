import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {
  ALGO_NOMBRE, ALGO_VERSION, FUENTE_PINE, PINE_DIR, RETIRADOS, crearAlgoTv, esElAlgo, estudiosAlgo, exprAlgo, exprMirar, exprOjos, exprQuitar, formasEstudio, insertarEstudio, leerFuente, marcaFuente, mismoEstudioId, planAlgo, textoAlgo, textoMotivo, ultimoInputDe,
} from './pine-algo.mjs';

const fuente = leerFuente(FUENTE_PINE);
assert.match(fuente, /indicator\("Profito Algoritmo", "Profito Algoritmo", overlay = true\)/);
assert.match(fuente, /maxCloseW = input\.float\(12\.0, "Mecha Max Cierre %"\)/);
assert.match(fuente, /low - 2 \* syminfo\.mintick/);
assert.match(fuente, /high \+ 2 \* syminfo\.mintick/);
assert.match(fuente, /linewidth = 6/);
assert.equal(ALGO_NOMBRE, 'Profito Algoritmo');
assert.equal(ALGO_VERSION, '1');
assert.equal(esElAlgo('profito algoritmo'), true);
assert.equal(esElAlgo('  PROFITO ALGORITMO '), true);
assert.equal(esElAlgo('Envolvente M1 Final'), false);
assert.equal(esElAlgo('Ai Profit Camp Algo'), false);
assert.equal(estudiosAlgo([{ name: 'PROFITO ALGORITMO' }, { name: 'VWAP' }]).length, 1);

assert.equal(planAlgo({ enGrafico: 1, versionGuardada: '1' }), 'nada');
assert.equal(planAlgo({ enGrafico: 1, versionGuardada: '' }), 'actualizar');
assert.equal(planAlgo({ enGrafico: 0, versionGuardada: '1' }), 'instalar');
assert.equal(planAlgo({ enGrafico: 2, versionGuardada: '1' }), 'deduplicar');
const idCamp = 'script$user;4637f0d246f54b92a991cbfa83a7f992';
const idSms = 'script$user;c372e364a273408e83cec7ca380539ca';
assert.equal(formasEstudio(idCamp)[0], 'USER;4637f0d246f54b92a991cbfa83a7f992');
assert.equal(formasEstudio(idSms)[0], 'USER;c372e364a273408e83cec7ca380539ca');
assert.equal(mismoEstudioId(idCamp, 'USER;4637f0d246f54b92a991cbfa83a7f992'), true);
assert.equal(mismoEstudioId('PUB;abc', 'script$pub;abc'), true);
assert.equal(mismoEstudioId('STD;abc', 'Script$STD;abc'), true);
assert.equal(formasEstudio('script$future;abc123')[0], 'FUTURE;abc123');
function grafico35() {
  const llamadas = [];
  const chart = {
    _chartWidget: {
      model() {
        return {
          createStudyInserter(desc) {
            llamadas.push(desc);
            return {
              async insert(fn) {
                await fn({ inputs: {} });
                if (desc.type !== 'pine' || desc.pineVersion !== 'last' || desc.pineId !== 'USER;4637f0d246f54b92a991cbfa83a7f992') {
                  throw new Error('bad descriptor ' + JSON.stringify(desc));
                }
                return { id: () => 'd9IHvG' };
              },
            };
          },
        };
      },
    },
    async createStudy(e) {
      llamadas.push(e);
      if (typeof e !== 'string') throw new Error('Failed to create study');
      if (String(e).toLowerCase() === 'bollinger bands') return 'bb-id';
      throw new Error('unexpected study id:' + e);
    },
  };
  return { chart, llamadas };
}
const metaJson = { id: 'Script$USER;4637f0d246f54b92a991cbfa83a7f992@tv-scripting-101', description: 'Profito Algoritmo' };
const roto = grafico35();
await assert.rejects(() => roto.chart.createStudy(metaJson), /Failed to create study/);
await assert.rejects(() => roto.chart.createStudy('Profito Algoritmo'), /unexpected study id/);
await assert.rejects(() => roto.chart.createStudy(idCamp), /unexpected study id/);
const bueno = grafico35();
assert.equal(await insertarEstudio(bueno.chart, idCamp, 'Profito Algoritmo'), 'd9IHvG');
assert.deepEqual(bueno.llamadas[0], { type: 'pine', pineId: 'USER;4637f0d246f54b92a991cbfa83a7f992', pineVersion: 'last' });
assert.equal(bueno.llamadas.some(x => typeof x === 'string' || (x && x.description)), false);
assert.equal(await insertarEstudio(grafico35().chart, metaJson.id, 'Profito Algoritmo'), 'd9IHvG');
const bandas = grafico35();
assert.equal(await insertarEstudio(bandas.chart, 'STD;BB', 'Bollinger Bands'), 'bb-id');
assert.match(textoMotivo('unexpected study id:' + idCamp), /Lo reintento/);
assert.match(textoMotivo('sin-broker'), /Lo reintento/);
assert.equal(textoAlgo({ nombre: 'Profito Algoritmo', estado: 'instalado', version: '2' }), 'Algo TradingView: Profito Algoritmo instalado v2');
assert.equal(textoAlgo({ nombre: 'Profito Algoritmo', estado: 'pendiente' }), 'Algo TradingView: Profito Algoritmo pendiente');
assert.equal(textoAlgo({ nombre: 'Profito Algoritmo', estado: 'instalando' }), 'Algo TradingView: Profito Algoritmo instalando');
assert.equal(textoAlgo({ nombre: 'Profito Algoritmo', estado: 'error' }), 'Algo TradingView: Profito Algoritmo error');

const expr = exprAlgo({ source: fuente, versionGuardada: '', studyIdGuardado: '' });
assert.match(expr, /getAllStudies/);
assert.match(expr, /Profito Algoritmo/);
assert.match(exprAlgo({ source: 'x', nombre: 'Profito Algoritmo', anterior: 'Ai Profit Camp Algo' }), /Ai Profit Camp Algo/);
assert.match(expr, /pine-facade\/save\/new/);
assert.match(expr, /pine-facade\/save\/next/);
assert.doesNotMatch(expr, /placeOrder|modifyOrder|closePosition|editPositionBrackets|cancelOrder|setCurrentAccount|setSymbol|activeBroker|paper_trading|positions\(|activeOrders|sin-broker|sin-posiciones/);
assert.match(expr, /formasEstudio/);
assert.match(expr, /createStudyInserter/);
assert.match(expr, /type: 'pine'/);
assert.match(expr, /function pineIdDe/);
assert.doesNotMatch(expr, /insertStudy\(/);
assert.match(exprAlgo({ source: 'x', nombre: 'Smart Money Algo', anterior: 'Smart Money Structure' }), /Smart Money Structure/);
new vm.Script(expr);
const mira = exprMirar({ nombre: ALGO_NOMBRE, studyId: 's1' });
assert.match(mira, /"mirar":true/);
assert.doesNotMatch(mira, /pine-facade|createStudy|setVisible|placeOrder|activeBroker|setSymbol|setCurrentAccount/);
new vm.Script(mira);
const ojos = exprOjos({ accion: 'fijar', nombre: ALGO_NOMBRE, visible: false });
assert.match(ojos, /setVisible/);
assert.doesNotMatch(ojos, /placeOrder|closePosition|activeBroker|positions\(|activeOrders|setCurrentAccount|setSymbol/);
new vm.Script(ojos);
assert.match(exprOjos({ nombres: [ALGO_NOMBRE], accion: 'leer' }), /accion==='leer'/);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'algo-tv-'));
const vistos = [];
let algo;
algo = crearAlgoTv({
  dir,
  pineDir: PINE_DIR,
  evaluar: async (codigo) => {
    vistos.push(codigo);
    if (codigo.includes('"mirar":true')) return { ok: true, mirar: true, enGrafico: 0, visible: null, studyId: '' };
    if (codigo.includes('"accion":"fijar"')) return { ok: true, visible: false, studyId: 's1' };
    assert.equal(algo.estado().fase, 'instalando');
    assert.equal(algo.estado().algos.some(a => a.estado === 'instalando'), true);
    return { ok: true, estado: 'instalado', version: '2', enGrafico: 1, visible: true, studyId: 's1', scriptId: 'USER;1', plan: 'instalar' };
  },
  log: () => {},
});
assert.match(algo.estado().texto, /Profito Algoritmo pendiente/);
assert.equal(algo.estado().algos.some(a => a.nombre === 'Smart Money Algo'), false);
const hecho = await algo.intentar();
assert.match(hecho.texto, /Profito Algoritmo instalado v2/);
assert.equal(hecho.fase, 'listos');
assert.equal(hecho.algos.length, 3);
assert.deepEqual(hecho.algos.map(a => a.nombre), ['Profito Algoritmo', 'Gex - Put/Call Walls', 'Session Levels (High/Lows)']);
const estudios = vistos.filter(c => c.includes('pine-facade/save/new'));
assert.equal(estudios.length, 3);
assert.equal(estudios.filter(c => c.includes('"nombre":"Gex - Put/Call Walls"')).length, 1);
assert.equal(estudios.filter(c => c.includes('"nombre":"Session Levels (High/Lows)"')).length, 1);
assert.equal(estudios.filter(c => c.includes('"nombre":"Profito Algoritmo"')).length, 1);
assert.equal(estudios.filter(c => c.includes('Smart Money')).length, 0);
assert.match(estudios[0], /formasEstudio/);
assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'algo-tv.json'), 'utf8')).algos['Profito Algoritmo'].version, '2');
assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'algo-tv.json'), 'utf8')).algos['Smart Money Algo'], undefined);
const ojo = await algo.fijar('Profito Algoritmo', false);
assert.equal(ojo.ok, true);
assert.equal(ojo.algos[0].visible, false);
assert.notEqual(ojo.fase, 'instalando');
assert.equal(vistos.some(c => c.includes('setVisible')), true);

const enTrade = crearAlgoTv({
  dir: fs.mkdtempSync(path.join(os.tmpdir(), 'algo-trade-')),
  pineDir: PINE_DIR,
  evaluar: async (codigo) => codigo.includes('"mirar":true')
    ? { ok: true, mirar: true, enGrafico: 0, visible: null, studyId: '' }
    : { ok: true, estado: 'instalado', version: '1', enGrafico: 1, visible: false, studyId: 's9', scriptId: 'USER;9', plan: 'instalar' },
});
const durante = await enTrade.intentar();
assert.match(durante.texto, /Profito Algoritmo instalado v2/);
assert.equal(durante.algos.find(a => a.nombre === 'Profito Algoritmo').visible, false);

const caido = crearAlgoTv({
  dir: fs.mkdtempSync(path.join(os.tmpdir(), 'algo-caido-')),
  pineDir: PINE_DIR,
  evaluar: async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:9222'); },
});
assert.match((await caido.intentar()).texto, /pendiente/);
assert.equal((await caido.intentar()).conectado, false);

let fallo;
fallo = crearAlgoTv({
  dir: fs.mkdtempSync(path.join(os.tmpdir(), 'algo-fallo-')),
  pineDir: PINE_DIR,
  evaluar: async (codigo) => {
    if (codigo.includes('"mirar":true')) return { ok: true, mirar: true, enGrafico: 0, visible: null, studyId: '' };
    assert.equal(fallo.estado().fase, 'instalando');
    return { ok: false, estado: 'error', motivo: 'guardar 401' };
  },
});
const mal = await fallo.intentar();
assert.match(mal.texto, /pendiente/);
assert.equal(mal.fase, null);
assert.equal(mal.algos.every(a => a.estado === 'pendiente'), true);

const dirYa = fs.mkdtempSync(path.join(os.tmpdir(), 'algo-ya-'));
fs.writeFileSync(path.join(dirYa, 'algo-tv.json'), JSON.stringify({ algos: {
  'Profito Algoritmo': { estado: 'instalado', version: '2', visible: true, studyId: 's1', montado: '2' },
  'Smart Money Algo': { estado: 'instalado', version: '1', visible: false, studyId: idSms },
} }));
const vistosYa = [];
const ya = crearAlgoTv({
  dir: dirYa,
  pineDir: PINE_DIR,
  evaluar: async (codigo) => {
    vistosYa.push(codigo);
    if (codigo.includes('"quitar":true')) {
      assert.match(codigo, /Smart Money Algo/);
      assert.match(codigo, /Smart Money Structure/);
      assert.ok(codigo.includes(idSms));
      assert.match(codigo, /removeEntity/);
      assert.doesNotMatch(codigo, /placeOrder|closePosition|activeBroker|positions\(|activeOrders/);
      return { ok: true, quitados: 1 };
    }
    if (!codigo.includes('"mirar":true')) throw new Error('no debía guardar');
    return { ok: true, mirar: true, enGrafico: 1, visible: true, studyId: 's1', viejos: 0 };
  },
});
const quieto = await ya.intentar();
assert.equal(quieto.fase, null);
assert.equal(vistosYa.some(c => c.includes('pine-facade')), false);
assert.equal(quieto.algos.find(a => a.nombre === 'Smart Money Algo'), undefined);
assert.ok(JSON.parse(fs.readFileSync(path.join(dirYa, 'algo-tv.json'), 'utf8')).quitados.includes('Smart Money Algo'));
const otra = await ya.intentar();
assert.equal(vistosYa.filter(c => c.includes('"quitar":true')).length, 1, 'se quita una sola vez');
assert.equal(otra.algos.find(a => a.nombre === 'Profito Algoritmo').visible, true);
assert.equal(RETIRADOS[0].pineId, 'USER;c372e364a273408e83cec7ca380539ca');
const quitar = exprQuitar({ nombres: ['Smart Money Algo'], ids: [idSms] });
assert.match(quitar, /removeEntity/);
assert.doesNotMatch(quitar, /placeOrder|closePosition|activeOrders|positions\(/);

const dirVisto = fs.mkdtempSync(path.join(os.tmpdir(), 'algo-visto-'));
const vistosVisto = [];
const visto = crearAlgoTv({
  dir: dirVisto,
  pineDir: PINE_DIR,
  evaluar: async (codigo) => {
    vistosVisto.push(codigo);
    if (codigo.includes('"mirar":true')) {
      const camp = codigo.includes('Profito Algoritmo');
      return { ok: true, mirar: true, enGrafico: camp ? 1 : 0, visible: camp ? true : null, studyId: camp ? 'd9IHvG' : '', viejos: 0 };
    }
    assert.match(codigo, /Profito Algoritmo/);
    return { ok: true, estado: 'instalado', visible: true, studyId: 'd9IHvG', scriptId: idCamp, plan: 'nada' };
  },
});
const vistoHecho = await visto.intentar();
assert.equal(vistoHecho.algos.find(a => a.nombre === 'Profito Algoritmo').estado, 'instalado');
assert.equal(JSON.parse(fs.readFileSync(path.join(dirVisto, 'algo-tv.json'), 'utf8')).algos['Profito Algoritmo'].studyId, 'd9IHvG');
assert.equal(vistosVisto.filter(c => c.includes('createStudyInserter') && c.includes('"nombre":"Profito Algoritmo"')).length, 0);

const migraDir = fs.mkdtempSync(path.join(os.tmpdir(), 'algo-migra-'));
fs.writeFileSync(path.join(migraDir, 'algo-tv.json'), JSON.stringify({ algos: {
  'Ai Profit Camp Algo': { estado: 'instalado', version: '1', visible: false, studyId: idCamp },
} }));
let migra;
const vistosMigra = [];
migra = crearAlgoTv({
  dir: migraDir,
  pineDir: PINE_DIR,
  evaluar: async (codigo) => {
    vistosMigra.push(codigo);
    if (codigo.includes('"mirar":true')) {
      return { ok: true, mirar: true, enGrafico: 0, visible: null, studyId: '', viejos: 1, visibleViejo: false };
    }
    assert.equal(migra.estado().fase, 'instalando');
    if (codigo.includes('"nombre":"Gex - Put/Call Walls"')) return { ok: true, estado: 'instalado', visible: true, studyId: 'gx1', scriptId: 'USER;gx', plan: 'instalar' };
    if (codigo.includes('"nombre":"Session Levels (High/Lows)"')) return { ok: true, estado: 'instalado', visible: true, studyId: 'sl1', scriptId: 'USER;sl', plan: 'instalar' };
    assert.match(codigo, /Ai Profit Camp Algo/);
    assert.match(codigo, /Profito Algoritmo/);
    assert.match(codigo, /formasEstudio/);
    return { ok: true, estado: 'instalado', visible: false, studyId: 'd9IHvG', scriptId: idCamp, plan: 'migrar' };
  },
});
const migrado = await migra.intentar();
assert.equal(migrado.fase, 'listos');
assert.equal(migrado.algos.find(a => a.nombre === 'Profito Algoritmo').visible, false);
assert.equal(migrado.algos.find(a => a.nombre === 'Ai Profit Camp Algo'), undefined);
assert.equal(migrado.algos.every(a => a.estado === 'instalado'), true);

let rechazo;
rechazo = crearAlgoTv({
  dir: fs.mkdtempSync(path.join(os.tmpdir(), 'algo-id-')),
  pineDir: PINE_DIR,
  evaluar: async (codigo) => {
    if (codigo.includes('"mirar":true')) return { ok: true, mirar: true, enGrafico: 0, visible: null, studyId: '', viejos: 0 };
    assert.equal(rechazo.estado().fase, 'instalando');
    return { ok: false, estado: 'error', motivo: 'unexpected study id:' + idCamp };
  },
});
const malId = await rechazo.intentar();
assert.equal(malId.fase, null);
assert.match(malId.texto, /pendiente/);
assert.match(malId.texto, /no aceptó el id del estudio/);
assert.match(malId.algos[0].motivo, /unexpected study id:script\$user;4637f0d246f54b92a991cbfa83a7f992/);

const html = fs.readFileSync(new URL('./Granja-de-Cuentas-v2.html', import.meta.url), 'utf8');
const server = fs.readFileSync(new URL('./tradinglink.mjs', import.meta.url), 'utf8');
const rutas = fs.readFileSync(new URL('./rutas-api.mjs', import.meta.url), 'utf8');
assert.match(html, /window\.__tlDia=_pd;const Wo=/);
assert.match(html, /id="tlAlgosBtn"/);
assert.match(html, /id="tlAlgosPanel"/);
assert.match(html, /__tlCard/);
assert.match(html, /__tlTap/);
assert.match(html, /__tlToggle/);
assert.match(html, /\/api\/algo-tv/);
assert.match(html, /id="tlAlgoAviso"/);
assert.match(html, /#tlAlgosPanel\{[^}]*background:#1a1230;color:#fff;opacity:1/);
assert.match(html, /#tlAlgosPanel \.tit\{[^}]*opacity:1;color:#fff/);
assert.match(html, /document\.body\.appendChild\(panel\)/);
assert.equal(html.includes('#tlAlgosPanel.off{opacity:.4}'), false);
assert.equal(html.includes('id="tlAlgosPanel" class="glass"'), false);
assert.equal(html.includes('#tlAlgosPanel .tit{font-size:11px;letter-spacing:.4px;text-transform:uppercase;opacity:.55'), false);
assert.match(html, /class="cola"/);
assert.match(html, /anclarAviso/);
assert.ok(html.indexOf('id="tlAlgosBtn"') < html.indexOf('id="tlAlgoAviso"'));
assert.match(html, /Instalando Profito Algoritmo en tu TradingView\. Tarda de 1 a 2 minutos\. Es normal que veas moverse el gráfico y el editor de Pine\./);
assert.match(html, /Profito Algoritmo listo/);
assert.match(html, /j\.fase === 'instalando'/);
assert.match(rutas, /q\.method === 'POST'/);
assert.match(rutas, /algoTv\.fijar/);
assert.ok(rutas.indexOf("'/api/algo-tv'") < rutas.indexOf("q.method === 'POST' || q.url === '/bot'"), 'el ojo no cae en el POST genérico');
assert.match(server, /algoTv\.sincronizar/);
assert.doesNotMatch(server.slice(server.indexOf('crearAlgoTv(')), /ocupado:/);
assert.doesNotMatch(fs.readFileSync(new URL('./orders.mjs', import.meta.url), 'utf8'), /pine-algo|Profito Algoritmo|Ai Profit Camp Algo/);

// Actualizar: la instancia ya montada se quita y se vuelve a insertar (save/next no cambia su revisión).
{
  function FormData() {}
  FormData.prototype.append = function () {};
  async function correrEnGrafico({ nombre, version, versionGuardada, forzar = false, estudios, quita = true, ultimoInput = '', marca = '', pineVersion = '9.0' }) {
    const estado = estudios.map(s => ({ visible: true, inputs: [], ...s, inputs: (s.inputs || []).map(i => ({ ...i })) }));
    const llamadas = [];
    let n = 0;
    const chart = {
      getAllStudies: () => estado.map(s => ({ id: s.id, name: s.name })),
      getStudyById: (id) => {
        const s = estado.find(x => x.id === id);
        if (!s) return null;
        return {
          isVisible: () => s.visible !== false,
          setVisible: (v) => { llamadas.push(['visible', id, v]); s.visible = v; },
          getInputValues: () => s.inputs.map(i => ({ ...i })),
          setInputValues: (arr) => {
            llamadas.push(['inputs', id, arr.map(i => i.id)]);
            for (const it of arr) {
              const actual = s.inputs.find(x => x.id === it.id);
              if (actual) actual.value = it.value;
            }
          },
        };
      },
      removeEntity: (id) => {
        llamadas.push(['quitar', id]);
        if (!quita) return;
        const i = estado.findIndex(s => s.id === id);
        if (i >= 0) estado.splice(i, 1);
      },
      _chartWidget: {
        model: () => ({
          createStudyInserter: (desc) => ({
            insert: async (fn) => {
              llamadas.push(['insert', desc]);
              await fn({ inputs: {} });
              const id = 'nuevo' + (++n);
              estado.push({
                id, name: nombre, visible: true,
                inputs: [
                  { id: 'in_0', value: 'Live ratio' }, { id: 'in_1', value: 0 }, { id: 'in_2', value: 'Solid' },
                  { id: 'text', value: '' }, { id: 'pineId', value: desc.pineId }, { id: 'pineVersion', value: 'last' }, { id: 'pineFeatures', value: '{}' },
                ],
              });
              return { id: () => id };
            },
          }),
        }),
      },
    };
    const fetch = async (url) => {
      llamadas.push(['fetch', String(url)]);
      if (String(url).includes('/list')) return { ok: true, json: async () => [{ scriptName: nombre, scriptIdPart: 'USER;abc123', version: '8.0' }] };
      if (String(url).includes('/save/')) return { ok: true, json: async () => ({ success: true, result: { metaInfo: { scriptIdPart: 'USER;abc123', pine: { version: pineVersion } } } }) };
      if (String(url).includes('/get/')) return { ok: true, json: async () => ({ version: pineVersion, source: marca ? `input.bool(true, "${marca}")\n` : 'indicator("x")\n' }) };
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const expr = exprAlgo({ source: 'indicator("' + nombre + '")\n', nombre, version, versionGuardada, studyIdGuardado: estudios[0] && estudios[0].id, forzarReemplazo: forzar, ultimoInput, marca });
    const r = await vm.runInNewContext(expr, {
      window: { TradingViewApi: { activeChart: () => chart } },
      document: { querySelectorAll: () => [] },
      fetch, FormData, setTimeout: (fn) => fn(),
    });
    return { r, estado, llamadas };
  }
  const viejosInputs = [
    { id: 'in_0', value: 'Fixed NQ levels' }, { id: 'in_1', value: 650 }, { id: 'in_2', value: 'Dashed' },
    { id: 'text', value: 'IL' }, { id: 'pineId', value: 'USER;abc123' }, { id: 'pineVersion', value: '2' }, { id: 'pineFeatures', value: '{"indicator":1}' },
  ];
  for (const nombre of ['Gex - Put/Call Walls', 'Profito Algoritmo', 'Session Levels (High/Lows)']) {
    const oculto = nombre.startsWith('Gex');
    const { r, estado, llamadas } = await correrEnGrafico({
      nombre, version: '3', versionGuardada: '2',
      estudios: [{ id: '8x0fCt', name: nombre, visible: !oculto, inputs: viejosInputs }],
    });
    assert.equal(r.ok, true, nombre + ' ' + JSON.stringify(r));
    assert.equal(r.plan, 'actualizar', nombre);
    assert.equal(r.reemplazado, true, nombre);
    assert.equal(r.studyId, 'nuevo1', nombre);
    assert.equal(r.visible, !oculto, nombre);
    assert.equal(estado.length, 1, nombre + ' queda una sola copia');
    assert.equal(estado[0].id, 'nuevo1', nombre);
    assert.equal(estado.some(s => s.id === '8x0fCt'), false, nombre + ' quita la instancia vieja');
    assert.equal(estado[0].visible, !oculto, nombre + ' conserva visible u oculto');
    assert.equal(estado[0].inputs.find(i => i.id === 'in_1').value, 650, nombre + ' conserva in_1');
    assert.equal(estado[0].inputs.find(i => i.id === 'in_2').value, 'Dashed', nombre);
    assert.equal(estado[0].inputs.find(i => i.id === 'pineVersion').value, 'last', nombre + ' no reancla pineVersion');
    assert.equal(estado[0].inputs.find(i => i.id === 'pineId').value, 'USER;abc123');
    assert.equal(llamadas.some(c => c[0] === 'inputs' && c[2].some(id => id === 'pineVersion' || id === 'pineId' || id === 'text')), false, nombre);
    const ins = llamadas.find(c => c[0] === 'insert');
    assert.equal(JSON.stringify(ins[1]), JSON.stringify({ type: 'pine', pineId: 'USER;abc123', pineVersion: '9.0' }));
    assert.equal(llamadas.filter(c => c[0] === 'quitar').map(c => c[1]).includes('8x0fCt'), true);
  }
  const igual = await correrEnGrafico({
    nombre: 'Gex - Put/Call Walls', version: '3', versionGuardada: '3',
    estudios: [{ id: '8x0fCt', name: 'Gex - Put/Call Walls', inputs: viejosInputs }],
  });
  assert.equal(igual.r.plan, 'nada');
  assert.equal(igual.r.reemplazado, undefined);
  assert.equal(igual.r.studyId, '8x0fCt');
  assert.equal(igual.llamadas.some(c => c[0] === 'quitar' || c[0] === 'insert' || c[0] === 'fetch'), false, 'la misma versión montada no se toca');
  const forzado = await correrEnGrafico({
    nombre: 'Gex - Put/Call Walls', version: '3', versionGuardada: '3', forzar: true,
    estudios: [{ id: '8x0fCt', name: 'Gex - Put/Call Walls', visible: false, inputs: viejosInputs }],
  });
  assert.equal(forzado.r.reemplazado, true);
  assert.equal(forzado.r.studyId, 'nuevo1');
  assert.equal(forzado.r.visible, false);
  assert.equal(forzado.estado.filter(s => s.name === 'Gex - Put/Call Walls').length, 1);
  const dos = await correrEnGrafico({
    nombre: 'Session Levels (High/Lows)', version: '2', versionGuardada: '1',
    estudios: [
      { id: 'a', name: 'Session Levels (High/Lows)', inputs: viejosInputs },
      { id: 'b', name: 'Session Levels (High/Lows)', inputs: viejosInputs },
    ],
  });
  assert.equal(dos.r.ok, true, JSON.stringify(dos.r));
  assert.equal(dos.estado.length, 1);
  assert.equal(dos.estado[0].id, 'nuevo1');
  assert.equal(dos.llamadas.filter(c => c[0] === 'insert').length, 1, 'no duplica');
  const pegado = await correrEnGrafico({
    nombre: 'Profito Algoritmo', version: '3', versionGuardada: '2', quita: false,
    estudios: [{ id: '8x0fCt', name: 'Profito Algoritmo', inputs: viejosInputs }],
  });
  assert.equal(pegado.r.ok, false);
  assert.match(pegado.r.motivo, /no pude quitar/);
  assert.equal(pegado.llamadas.some(c => c[0] === 'insert'), false, 'si no sale la vieja, no se agrega otra');
  assert.equal(pegado.estado.length, 1);
  const viejoFuente = await correrEnGrafico({
    nombre: 'Gex - Put/Call Walls', version: '8', versionGuardada: '7',
    ultimoInput: 'in_65',
    estudios: [{ id: '8x0fCt', name: 'Gex - Put/Call Walls', inputs: viejosInputs }],
  });
  assert.equal(viejoFuente.r.ok, false, JSON.stringify(viejoFuente.r));
  assert.equal(viejoFuente.r.fuenteVieja, true);
  assert.match(viejoFuente.r.motivo, /in_65/);
  assert.ok(viejoFuente.llamadas.filter(c => c[0] === 'insert').length >= 2, 'si falta el input nuevo, reintenta el insert');
  assert.equal(viejoFuente.llamadas.find(c => c[0] === 'insert')[1].pineVersion, '9.0');
  const muestra = exprAlgo({ source: 'x', nombre: 'Gex - Put/Call Walls', version: '3', versionGuardada: '2', forzarReemplazo: true });
  assert.match(muestra, /poner\(guardado\|\|id, pineVer\)/);
  assert.match(muestra, /in_\\d\+/);
  assert.doesNotMatch(muestra, /placeOrder|modifyOrder|closePosition|cancelOrder|activeBroker/);

  // Sin número de revisión no se inserta «last»: el gráfico se quedaría con las etiquetas viejas.
  for (const nombre of ['Gex - Put/Call Walls', 'Session Levels (High/Lows)']) {
    const sin = await correrEnGrafico({
      nombre, version: '9', versionGuardada: '8', forzar: true, pineVersion: '',
      estudios: [{ id: '8x0fCt', name: nombre, inputs: viejosInputs }],
    });
    assert.equal(sin.r.ok, false, nombre + ' ' + JSON.stringify(sin.r));
    assert.match(sin.r.motivo, /no inserto last/);
    assert.equal(sin.r.fuenteVieja, true, nombre);
    assert.equal(sin.llamadas.some(c => c[0] === 'insert'), false, nombre + ' no inserta la caché');
    assert.equal(sin.estado.some(s => s.id === '8x0fCt'), true, nombre + ' deja la instancia hasta tener revisión');
  }
}

// El registro ya dice v3, pero la instancia del gráfico nunca se volvió a insertar: se repone una vez.
{
  const dirStuck = fs.mkdtempSync(path.join(os.tmpdir(), 'algo-montado-'));
  fs.writeFileSync(path.join(dirStuck, 'algo-tv.json'), JSON.stringify({ algos: {
    'Gex - Put/Call Walls': { estado: 'instalado', version: '3', visible: false, studyId: '8x0fCt' },
    'Profito Algoritmo': { estado: 'instalado', version: '2', visible: true, studyId: 'p1', montado: '2' },
    'Session Levels (High/Lows)': { estado: 'instalado', version: '3', visible: true, studyId: 'sl1', montado: '3' },
  } }));
  const avisos = [];
  const codigos = [];
  const stuck = crearAlgoTv({
    dir: dirStuck,
    pineDir: PINE_DIR,
    alReemplazar: async (info) => { avisos.push(info); },
    evaluar: async (codigo) => {
      codigos.push(codigo);
      if (codigo.includes('"mirar":true')) {
        if (codigo.includes('"nombre":"Gex - Put/Call Walls"')) return { ok: true, mirar: true, enGrafico: 1, visible: false, studyId: '8x0fCt', viejos: 0 };
        if (codigo.includes('Session Levels')) return { ok: true, mirar: true, enGrafico: 1, visible: true, studyId: 'sl1', viejos: 0 };
        return { ok: true, mirar: true, enGrafico: 1, visible: true, studyId: 'p1', viejos: 0 };
      }
      assert.equal(codigo.includes('"forzar":true'), true);
      assert.equal(codigo.includes('"nombre":"Gex - Put/Call Walls"'), true);
      assert.equal(codigo.includes('"versionGuardada":"3"'), true);
      return { ok: true, estado: 'instalado', version: '3', visible: false, studyId: 'Nw9', scriptId: 'USER;gx', plan: 'actualizar', reemplazado: true };
    },
  });
  const primero = await stuck.intentar();
  assert.equal(primero.algos.find(a => a.nombre === 'Gex - Put/Call Walls').estado, 'instalado');
  assert.deepEqual(avisos, [{ nombre: 'Gex - Put/Call Walls', studyId: 'Nw9', visible: false }]);
  const disco = JSON.parse(fs.readFileSync(path.join(dirStuck, 'algo-tv.json'), 'utf8'));
  assert.equal(disco.algos['Gex - Put/Call Walls'].montado, '12');
  assert.equal(disco.algos['Gex - Put/Call Walls'].studyId, 'Nw9');
  assert.equal(disco.algos['Profito Algoritmo'].studyId, 'p1');
  const antes = codigos.length;
  await stuck.intentar();
  assert.equal(avisos.length, 1, 'la segunda vuelta no vuelve a quitar el estudio');
  assert.equal(codigos.slice(antes).some(c => c.includes('pine-facade') || c.includes('"forzar":true')), false);
}

const fuenteGex = leerFuente(path.join(PINE_DIR, 'gex-put-call-walls.pine'));
assert.equal(ultimoInputDe(fuenteGex), 'in_65');
assert.equal(marcaFuente(fuenteGex), 'gex-etiqueta-v12');
assert.equal(marcaFuente(leerFuente(path.join(PINE_DIR, 'session-levels.pine'))), 'sesion-etiqueta-v3');

// El registro ya dice la versión montada, pero el estudio del gráfico no tiene el último input.
{
  const dirCorto = fs.mkdtempSync(path.join(os.tmpdir(), 'algo-corto-'));
  fs.writeFileSync(path.join(dirCorto, 'algo-tv.json'), JSON.stringify({ algos: {
    'Gex - Put/Call Walls': { estado: 'instalado', version: '8', visible: true, studyId: 'HMV2lN', montado: '8', scriptId: 'USER;000b3fea3e5642be837996603ab161c7' },
    'Profito Algoritmo': { estado: 'instalado', version: '2', visible: true, studyId: 'p1', montado: '2' },
    'Session Levels (High/Lows)': { estado: 'instalado', version: '3', visible: true, studyId: 'sl1', montado: '3' },
  } }));
  const avisos = [];
  const g = crearAlgoTv({
    dir: dirCorto,
    pineDir: PINE_DIR,
    log: (...a) => avisos.push(a.join(' ')),
    evaluar: async (codigo) => {
      if (codigo.includes('"mirar":true')) {
        if (codigo.includes('"nombre":"Gex - Put/Call Walls"')) return { ok: true, mirar: true, enGrafico: 1, visible: true, studyId: 'HMV2lN', viejos: 0, maxIn: 53 };
        return { ok: true, mirar: true, enGrafico: 1, visible: true, studyId: 'x', viejos: 0, maxIn: 999 };
      }
      assert.equal(codigo.includes('"nombre":"Gex - Put/Call Walls"'), true);
      assert.equal(codigo.includes('"forzar":true'), true);
      assert.equal(codigo.includes('"ultimoInput":"in_65"'), true);
      assert.equal(codigo.includes('USER;000b3fea3e5642be837996603ab161c7'), true);
      return { ok: false, estado: 'error', motivo: 'el estudio nuevo no trae in_65 (sigue la revisión vieja)', fuenteVieja: true };
    },
  });
  const corto = await g.intentar();
  assert.match(avisos.join('\n'), /el estudio no trae in_65/);
  assert.match(avisos.join('\n'), /Sigue la revisión vieja/);
  assert.equal(corto.algos.find(a => a.nombre === 'Gex - Put/Call Walls').estado, 'pendiente');
  const discoCorto = JSON.parse(fs.readFileSync(path.join(dirCorto, 'algo-tv.json'), 'utf8'));
  assert.equal(discoCorto.algos['Gex - Put/Call Walls'].montado, '8', 'no se marca montada una revisión que no trae el input');
}

// Subir el manifiesto obliga a quitar y volver a insertar Gex y Session Levels, aunque los inputs no cambien.
{
  const dirBump = fs.mkdtempSync(path.join(os.tmpdir(), 'algo-bump-'));
  fs.writeFileSync(path.join(dirBump, 'algo-tv.json'), JSON.stringify({ algos: {
    'Gex - Put/Call Walls': { estado: 'instalado', version: '11', visible: true, studyId: 'g1', montado: '11' },
    'Profito Algoritmo': { estado: 'instalado', version: '2', visible: true, studyId: 'p1', montado: '2' },
    'Session Levels (High/Lows)': { estado: 'instalado', version: '2', visible: true, studyId: 's1', montado: '2' },
  } }));
  const forzados = [];
  const bump = crearAlgoTv({
    dir: dirBump,
    pineDir: PINE_DIR,
    evaluar: async (codigo) => {
      if (codigo.includes('"mirar":true')) {
        const id = codigo.includes('Session Levels') ? 's1' : codigo.includes('Gex') ? 'g1' : 'p1';
        return { ok: true, mirar: true, enGrafico: 1, visible: true, studyId: id, viejos: 0, maxIn: 999 };
      }
      const nombre = codigo.includes('Session Levels') ? 'Session Levels (High/Lows)' : codigo.includes('Gex - Put/Call Walls') ? 'Gex - Put/Call Walls' : 'Profito Algoritmo';
      if (codigo.includes('"forzar":true')) forzados.push(nombre);
      if (nombre === 'Gex - Put/Call Walls') assert.equal(codigo.includes('profito-marca: gex-etiqueta-v12'), true);
      if (nombre === 'Session Levels (High/Lows)') assert.equal(codigo.includes('profito-marca: sesion-etiqueta-v3'), true);
      return { ok: true, estado: 'instalado', visible: true, studyId: 'nuevo', scriptId: 'USER;x', plan: 'actualizar', reemplazado: true, pineVersion: '14.0' };
    },
  });
  await bump.intentar();
  assert.deepEqual(forzados.sort(), ['Gex - Put/Call Walls', 'Session Levels (High/Lows)']);
}

console.log('pine-algo ok');

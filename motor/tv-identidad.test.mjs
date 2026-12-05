import assert from 'node:assert/strict';
import fs from 'node:fs';
import { avisoUnaVez, juzgarVersionCdp, mensajeDeGuardar, MENSAJE_GUARDAR, mensajePuertoAjeno } from './tv-identidad.mjs';

const UA_TV = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) TradingView/3.5.0 Chrome/122.0.6261.129 Electron/29.1.4 Safari/537.36';
const UA_FIFINE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) fifine_Genie/1.6.84 Chrome/122.0.6261.129 Electron/29.1.4 Safari/537.36';
const BODY_FIFINE = JSON.stringify({ Browser: 'Chrome/122.0.6261.129', 'User-Agent': UA_FIFINE });
const FRASE = 'Fifine Genie está usando el puerto de TradingView (9222). Ciérralo y vuelve a abrir Profito.';

const tv = juzgarVersionCdp(JSON.stringify({ Browser: 'Chrome/122.0.6261.129', 'User-Agent': UA_TV }), true);
assert.equal(tv.ajeno, false);
assert.equal(tv.aviso, '');

const fifine = juzgarVersionCdp(BODY_FIFINE, true);
assert.equal(fifine.ajeno, true);
assert.equal(fifine.nombre, 'Fifine Genie');
assert.equal(fifine.aviso, FRASE);
assert.equal(mensajePuertoAjeno('Fifine Genie'), FRASE);

const caido = juzgarVersionCdp('', false);
assert.equal(caido.ajeno, false);
assert.equal(caido.aviso, '');

const basura = juzgarVersionCdp('no-es-json', true);
assert.equal(basura.ajeno, false);
const sinUa = juzgarVersionCdp(JSON.stringify({ Browser: 'Chrome/122.0.6261.129' }), true);
assert.equal(sinUa.ajeno, false);
const generico = juzgarVersionCdp(JSON.stringify({ Browser: 'Chrome/122.0.6261.129', 'User-Agent': 'Mozilla/5.0 Chrome/122.0.6261.129 Electron/29.1.4 Safari/537.36' }), true);
assert.equal(generico.ajeno, false);

assert.equal(mensajeDeGuardar('guardar 403'), MENSAJE_GUARDAR);
assert.equal(mensajeDeGuardar('guardar 401'), MENSAJE_GUARDAR);
assert.equal(mensajeDeGuardar('guardar 500'), '');
assert.equal(mensajeDeGuardar('lista 403'), '');
assert.equal(mensajeDeGuardar(''), '');

const html = fs.readFileSync(new URL('./Granja-de-Cuentas-v2.html', import.meta.url), 'utf8');
assert.ok(html.includes(MENSAJE_GUARDAR));
assert.ok(html.includes('/guardar 40[13]\\b/'));
assert.ok(html.includes('c.tradingviewAviso'));
const razonSrc = html.slice(html.indexOf('function razon(m)'), html.indexOf('function etiqueta(a)'));
const razon = (0, eval)(`(${razonSrc})`);
assert.equal(razon('guardar 403'), MENSAJE_GUARDAR);
assert.equal(razon('guardar 401'), MENSAJE_GUARDAR);
assert.equal(razon('guardar 500'), 'guardar 500');
assert.equal(razon('lista 403'), 'lista 403');
assert.equal(razon('sin-tv'), 'TradingView no está abierto. Lo reintento.');

const motor = fs.readFileSync(new URL('./tradinglink.mjs', import.meta.url), 'utf8');
assert.ok(motor.includes("fetch('http://127.0.0.1:9222/json/version'"));
assert.ok(motor.includes('avisoUnaVez'));

let v = avisoUnaVez('', FRASE);
assert.equal(v.escribir, true);
v = avisoUnaVez(v.actual, FRASE);
assert.equal(v.escribir, false);
v = avisoUnaVez(v.actual, '');
assert.equal(v.escribir, false);
v = avisoUnaVez(v.actual, FRASE);
assert.equal(v.escribir, true);

console.log('tv-identidad ok');

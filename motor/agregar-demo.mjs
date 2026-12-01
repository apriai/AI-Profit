// Arma una copia de la granja que se abre con doble clic, sin servidor, con una operación abierta de ejemplo.
// Usa el HTML real de motor/Granja-de-Cuentas-v2.html sin tocarlo: solo le pone delante
// (1) los tres módulos que la página pide por «/algo.mjs», dentro de la propia página, y
// (2) un servidor de mentira para /api/*: la operación es de ejemplo y no habla con ningún broker.
// Lo usan la prueba motor/agregar-clic.test.mjs y el comando:
//   node motor/agregar-demo.mjs salida.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));

const leer = (n) => fs.readFileSync(path.join(aqui, n), 'utf8');
const dataUrl = (src) => 'data:text/javascript;base64,' + Buffer.from(src, 'utf8').toString('base64');

// Servidor de mentira dentro de la página. Operación de ejemplo: 2 MNQ largos, entrada 21000, SL 20980 (20 pts), TP 21040 (40 pts).
// Manda slPts y tpPts como el estado real, que es lo que usa la barra de la mascota (__tlViz).
// window.__demo deja ver lo que la página mandó (posts) y deja fijar el precio en las pruebas.
export function mockScript(version) {
  return `(function(){
var VERSION=${JSON.stringify(version)};
var BASE={side:"long",symbol:"MNQ",qty:2,entry:21000,sl:20980,tpPrice:21040,slPts:20,tpPts:40};
var trade,closed,fixed=null,n=0,posts=[],statusCalls=0;
function reset(){trade=JSON.parse(JSON.stringify(BASE));closed=false;posts.length=0;n=0}
reset();
function price(){if(fixed!=null)return fixed;n++;return 20996+[0,.25,.5,.25,0,-.25,-.5,-.25][n%8]}
function pnl(p){return Math.round((p-trade.entry)*trade.qty*2*100)/100}
function status(){statusCalls++;var p=price();
 var slPts=Math.abs(trade.entry-trade.sl),tpPts=Math.abs(trade.tpPrice-trade.entry);
 var base={side:trade.side,symbol:trade.symbol,qty:trade.qty,entry:trade.entry,sl:trade.sl,slPts:slPts,tpPrice:trade.tpPrice,tpPts:tpPts,tp:tpPts,price:p,pnl:pnl(p),
  startedAt:"2026-12-01T19:00:00.000Z",step:0,steps:[],log:["Operación de ejemplo"],latency:{},
  strategy:{name:"Ejemplo"},account:{name:"EJEMPLO-001"}};
 if(!closed){base.state="running";return base}
 base.state="stopped";base.reason="stop";
 base.summary={direccion:"COMPRA",tamano:trade.qty+" "+trade.symbol,motivo:"Detenido manualmente",estrategia:"Ejemplo",modo:"",pnlFinalUSD:pnl(p),inicio:"2026-12-01T19:00:00.000Z",fin:"2026-12-01T19:05:00.000Z"};
 return base}
function json(o,st){return Promise.resolve(new Response(JSON.stringify(o),{status:st||200,headers:{"content-type":"application/json"}}))}
var realFetch=window.fetch;
window.fetch=function(u,o){var path;try{path=new URL(String(u),"http://demo.local").pathname}catch(e){path=String(u)}
 var body=null;try{body=o&&o.body?JSON.parse(o.body):null}catch(e){}
 if(path==="/api/colchon/status")return json(status());
 if(path==="/api/colchon/add"){posts.push({url:path,body:body});
  var q=+((body&&body.addQty)||0),px=price();
  trade.entry=Math.round(((trade.entry*trade.qty+px*q)/(trade.qty+q))*100)/100;trade.qty+=q;
  return json({ok:true,qty:trade.qty})}
 if(path==="/api/colchon/stop"){posts.push({url:path,body:body});closed=true;return json({ok:true})}
 if(path==="/api/colchon/summary")return json(closed?status().summary:{});
 if(path==="/api/version")return Promise.resolve(new Response(VERSION,{status:200}));
 if(path==="/accounts.json")return json({});
 if(/^\\/api\\//.test(path))return json({ok:false,err:"demo"},404);
 return realFetch.apply(this,arguments)};
window.__demo={posts:posts,reset:reset,setPrice:function(p){fixed=p},get trade(){return trade},get closed(){return closed},get statusCalls(){return statusCalls}};
document.addEventListener("DOMContentLoaded",function(){
 var b=document.createElement("div");
 b.style.cssText="position:fixed;right:10px;bottom:8px;z-index:99999;display:flex;gap:8px;align-items:center;font:11px/1.2 system-ui,sans-serif;color:#fff;background:rgba(20,10,40,.78);border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:6px 9px";
 b.innerHTML='<span>DEMO · operación de ejemplo, no manda nada a ningún broker</span><button type="button" style="font:inherit;border-radius:8px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.12);color:#fff;padding:3px 8px;cursor:pointer">Reiniciar demo</button>';
 b.querySelector("button").onclick=function(){window.__demo.reset();location.reload()};
 document.body.appendChild(b)});
})();`;
}

export function buildDemo(html, opciones = {}) {
  const version = opciones.version || fs.readFileSync(path.join(aqui, '..', 'VERSION'), 'utf8').trim();
  const flores = leer('granja-flores.mjs');
  const cuentas = leer('cuentas.mjs').replace(/from\s+['"]\.\/granja-flores\.mjs['"]/g, "from 'granja-flores'");
  const promediar = leer('agregar-promediar.mjs');
  const mapa = { imports: {
    '/granja-flores.mjs': dataUrl(flores),
    'granja-flores': dataUrl(flores),
    '/cuentas.mjs': dataUrl(cuentas),
    '/agregar-promediar.mjs': dataUrl(promediar),
  } };
  const cabeza = '<script>' + mockScript(version) + '</script>\n<script type="importmap">' + JSON.stringify(mapa) + '</script>\n';
  const i = html.search(/<head[^>]*>/i);
  if (i < 0) throw new Error('El HTML no tiene <head>');
  const fin = i + html.slice(i).match(/<head[^>]*>/i)[0].length;
  return html.slice(0, fin) + '\n' + cabeza + html.slice(fin);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const salida = process.argv[2];
  if (!salida) { console.error('Uso: node motor/agregar-demo.mjs salida.html'); process.exit(1); }
  const html = leer('Granja-de-Cuentas-v2.html');
  fs.writeFileSync(salida, buildDemo(html));
  console.log('Demo escrita en ' + salida);
}

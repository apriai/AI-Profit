// Revisión estática del Pine, sin TradingView. No compila el script.
// Cubre dos fallos que el compilador de TradingView rechaza y que esta revisión sí ve:
// 1) Una función con tipo delante del nombre (`bool vacioNq(...) =>`). En Pine v6 eso se lee como método
//    y el guardado responde «"{text}" is not a valid method keyword» (el {text} es la plantilla de ellos).
// 2) Un `{nombre}` fuera de un texto o un comentario: un hueco de plantilla que no se rellenó.
// No ve errores de tipos, de argumentos ni de series. Eso solo lo dice el compilador de TradingView.

const TIPOS = new Set(['bool', 'int', 'float', 'string', 'color', 'line', 'label', 'box', 'table', 'array', 'matrix', 'map']);

function sinComentario(linea) {
  let out = '';
  let comilla = '';
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (comilla) {
      out += c;
      if (c === '\\' && i + 1 < linea.length) { out += linea[++i]; continue; }
      if (c === comilla) comilla = '';
      continue;
    }
    if (c === '"' || c === "'") { comilla = c; out += c; continue; }
    if (c === '/' && linea[i + 1] === '/') break;
    out += c;
  }
  return out;
}

// Quita textos y comentarios y deja el resto, para buscar `{...}` que no sea un str.format dentro de comillas.
export function codigoPine(source) {
  const lineas = [];
  let comilla = '';
  for (const linea of String(source).split('\n')) {
    let out = '';
    for (let i = 0; i < linea.length; i++) {
      const c = linea[i];
      if (comilla) {
        if (c === '\\' && i + 1 < linea.length) { i++; continue; }
        if (c === comilla) comilla = '';
        continue;
      }
      if (c === '"' || c === "'") { comilla = c; continue; }
      if (c === '/' && linea[i + 1] === '/') break;
      out += c;
    }
    lineas.push(out);
  }
  return lineas;
}

export function revisarPine(source, nombre = 'pine') {
  const errores = [];
  const crudo = String(source).split('\n');
  const codigo = codigoPine(source);
  crudo.forEach((linea, i) => {
    const cuerpo = sinComentario(linea).trim();
    const m = /^(?:export\s+)?([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*\(.*\)\s*=>\s*$/.exec(cuerpo);
    if (m && TIPOS.has(m[1]) && m[1] !== 'method') {
      errores.push({
        archivo: nombre,
        linea: i + 1,
        columna: 1,
        clase: 'metodo',
        texto: `«${m[1]} ${m[2]}(...) =>» Pine v6 lo lee como método («is not a valid method keyword»). Escríbela ${m[2]}(...) =>`,
      });
    }
    const huecos = codigo[i].match(/\{[A-Za-z_][A-Za-z0-9_]*\}|\{[0-9]+\}|\$\{/g) || [];
    for (const h of huecos) {
      errores.push({
        archivo: nombre,
        linea: i + 1,
        columna: codigo[i].indexOf(h) + 1,
        clase: 'hueco',
        texto: `hueco sin rellenar ${h} fuera de un texto`,
      });
    }
    if (codigo[i].includes('`')) {
      errores.push({
        archivo: nombre,
        linea: i + 1,
        columna: codigo[i].indexOf('`') + 1,
        clase: 'plantilla',
        texto: 'comilla invertida: una plantilla de JavaScript no es Pine',
      });
    }
  });
  return errores;
}

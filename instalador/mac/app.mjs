// Piezas puras del paquete de Mac. No descarga Node ni crea el disco.
import path from 'node:path';

export const NODE_VERSION = '22.23.4';
export const BUNDLE_ID = 'com.apriai.profito';
export const NODE_SHA = {
  arm64: 'c9e1dbc748b33ed2d14f42445191ecaf14c56259c7a9a26d0042c49ec2b66428',
  x64: 'efcc2b0db6f94bf53eddb038fe2b370277a042bd29e4f19b8f8e23598795b819',
};

export function nodoDeArq(arch) {
  if (arch === 'arm64' || arch === 'aarch64') return 'arm64';
  if (arch === 'x86_64' || arch === 'x64') return 'x64';
  return null;
}

export function nombreNodo(arq) {
  return arq === 'arm64' ? 'node-arm64' : 'node-x64';
}

export function rutaNodo(resources, arch) {
  const arq = nodoDeArq(arch);
  if (!arq) return null;
  return path.join(resources, nombreNodo(arq), 'bin', 'node');
}

export function urlNodo(arq) {
  return `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-darwin-${arq}.tar.gz`;
}

export function miembroNodo(arq, rel) {
  return `node-v${NODE_VERSION}-darwin-${arq}/${rel}`;
}

export function plist({ version }) {
  const v = String(version || '').trim();
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>es</string>
  <key>CFBundleExecutable</key>
  <string>Profito</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>${BUNDLE_ID}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Profito</string>
  <key>CFBundleDisplayName</key>
  <string>Profito</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${v}</string>
  <key>CFBundleVersion</key>
  <string>${v}</string>
  <key>LSMinimumSystemVersion</key>
  <string>11.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSAppleEventsUsageDescription</key>
  <string>Profito abre TradingView conectado a la granja. No envía órdenes.</string>
</dict>
</plist>
`;
}

export function xmlEscape(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

// La cara (applet o Cocoa) tiene que recibir quit al apagar el Mac.
// Estas claves no cambian el icono ni el nombre.
const CLAVES_QUIT = [
  ['CFBundleSignature', 'aplt'],
  ['LSMultipleInstancesProhibited', true],
  ['LSRequiresCarbon', true],
  ['OSAAppletShowStartupScreen', false],
];

function lineaPlist(clave, valor) {
  if (typeof valor === 'boolean') {
    return `  <key>${clave}</key>\n  ${valor ? '<true/>' : '<false/>'}`;
  }
  if (typeof valor === 'string') {
    return `  <key>${clave}</key>\n  <string>${xmlEscape(valor)}</string>`;
  }
  return '';
}

const NO_COPIAR = new Set([
  'NSSupportsSuddenTermination',
  'NSSupportsAutomaticTermination',
]);

export function fusionarTextosPlist(xml, extras) {
  const out = String(xml);
  const lineas = [];
  const ya = new Set();
  const poner = (clave, valor) => {
    if (ya.has(clave) || NO_COPIAR.has(clave)) return;
    ya.add(clave);
    if (out.includes(`<key>${clave}</key>`)) return;
    const linea = lineaPlist(clave, valor);
    if (linea) lineas.push(linea);
  };
  for (const [clave, valor] of CLAVES_QUIT) poner(clave, valor);
  for (const [clave, valor] of Object.entries(extras || {})) poner(clave, valor);
  if (!lineas.length) return out;
  return out.replace('</dict>', `${lineas.join('\n')}\n</dict>`);
}

export const PAQUETE = 'Profito-componente.pkg';

// Sin esto, el instalador de Mac «encuentra» el Profito.app de la carpeta de
// construcción y lo actualiza ahí, en vez de copiarlo a /Applications.
export function plistComponentes() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<array>
  <dict>
    <key>BundleHasStrictIdentifier</key>
    <true/>
    <key>BundleIsRelocatable</key>
    <false/>
    <key>BundleIsVersionChecked</key>
    <false/>
    <key>BundleOverwriteAction</key>
    <string>upgrade</string>
    <key>RootRelativeBundlePath</key>
    <string>Profito.app</string>
  </dict>
</array>
</plist>
`;
}

export function xmlDistribucion({ version }) {
  const v = String(version || '').trim();
  return `<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
  <title>Profito</title>
  <welcome file="bienvenida.html" mime-type="text/html"/>
  <conclusion file="listo.html" mime-type="text/html"/>
  <options customize="never" require-scripts="false" hostArchitectures="arm64,x86_64"/>
  <domains enable_localSystem="true" enable_currentUserHome="false" enable_anywhere="false"/>
  <choices-outline>
    <line choice="profito"/>
  </choices-outline>
  <choice id="profito" title="Profito" description="La granja de cuentas. Se instala en Aplicaciones y deja un acceso en el Escritorio.">
    <pkg-ref id="${BUNDLE_ID}"/>
  </choice>
  <pkg-ref id="${BUNDLE_ID}" version="${v}" auth="root" onConclusion="none">${PAQUETE}</pkg-ref>
</installer-gui-script>
`;
}

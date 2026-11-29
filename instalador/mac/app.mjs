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

export function textoLeeme() {
  return `Profito para Mac

1. Arrastra Profito a la carpeta Aplicaciones.
2. La primera vez, si macOS dice que no puede comprobar la app:
   clic derecho sobre Profito, elige Abrir y confirma Abrir.
   (El disco no está firmado con una cuenta de Apple de pago.)
3. Doble clic. Se abre TradingView, el servidor y la granja en Chrome.
   Si no tienes Chrome, se abre el navegador que tengas.
4. Si falta TradingView Desktop, Profito te ofrece descargarlo.

Mientras la granja está encendida, Profito sigue en el Dock.
Si lo cierras, se apaga solo el servidor de esta Mac.
TradingView sigue abierto. No se envían órdenes al abrir ni al cerrar.

Tus cuentas, el historial y los registros quedan en
Biblioteca → Application Support → Profito
(dentro de tu usuario). Actualizar la app no los borra.

Sirve en Mac con chip Apple (M1, M2, M3…) y en Mac Intel.
No hace falta Terminal, Homebrew ni Rosetta.
`;
}

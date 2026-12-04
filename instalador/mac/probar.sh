#!/bin/bash
# Prueba Profito-Mac.pkg. No abre TradingView y no envía órdenes.
# Instala en este Mac (/Applications) si sudo no pide contraseña, que es el caso
# del runner de GitHub Actions. El servidor de prueba se apaga al terminar.
set -u

raiz="$(cd "$(dirname "$0")/../.." && pwd)"
pkg="$raiz/dist/Profito-Mac.pkg"
version="$(tr -d '[:space:]' < "$raiz/VERSION")"
exp="${TMPDIR:-/tmp}/profito-pkg.$$"
rm -rf "$exp"
trap 'rm -rf "$exp"' EXIT

fallo() { echo "FALLO: $*" >&2; exit 1; }

[[ "$(uname -s)" == "Darwin" ]] || fallo "estas pruebas corren en macOS"
[[ -f "$pkg" ]] || fallo "no está $pkg (corre primero construir.mjs)"

pkgutil --expand-full "$pkg" "$exp" || fallo "no pude expandir el pkg"
[[ -f "$exp/Distribution" ]] || fallo "falta Distribution"
grep -q 'bienvenida.html' "$exp/Distribution" || fallo "la distribución no abre la bienvenida"
grep -q 'listo.html' "$exp/Distribution" || fallo "la distribución no cierra con la pantalla de listo"
grep -q 'onConclusion="none"' "$exp/Distribution" || fallo "el instalador abriría la app al terminar"
grep -q 'hostArchitectures="arm64,x86_64"' "$exp/Distribution" || fallo "el instalador no admite Intel y Apple Silicon"
grep -q 'Listo. Abre' "$exp/Resources/listo.html" || fallo "la pantalla final no dice que abra Profito"
grep -q 'Continuar' "$exp/Resources/bienvenida.html" || fallo "la bienvenida no dice Continuar"
grep -q 'Instalar' "$exp/Resources/bienvenida.html" || fallo "la bienvenida no dice Instalar"

info="$(find "$exp" -name PackageInfo -print -quit)"
[[ -n "$info" ]] || fallo "falta PackageInfo"
grep -q 'install-location="/Applications"' "$info" || fallo "no se instala en /Applications"
grep -q 'identifier="com.apriai.profito"' "$info" || fallo "el identificador del paquete no es com.apriai.profito"
base="$(dirname "$info")"
[[ -d "$base/Payload/Profito.app" ]] || fallo "el paquete no trae Profito.app"
[[ -f "$base/Scripts/postinstall" ]] || fallo "falta postinstall"
ls -l "$base/Scripts/postinstall"
grep -q 'com.apple.quarantine' "$base/Scripts/postinstall" || fallo "postinstall no quita la cuarentena"
grep -q 'ln -s /Applications/Profito.app' "$base/Scripts/postinstall" || fallo "postinstall no deja el acceso del Escritorio"
bash -n "$base/Scripts/postinstall" || fallo "postinstall no es un script válido"
if grep -E -q '(^|[[:space:]])open([[:space:]]|$)' "$base/Scripts/postinstall"; then
  fallo "postinstall abriría la app como root"
fi
cara_pkg="$base/Payload/Profito.app"
[[ -x "$cara_pkg/Contents/MacOS/Profito" ]] || fallo "la cara del paquete no es ejecutable"
[[ -f "$cara_pkg/Contents/Resources/lanzador.sh" ]] || fallo "falta lanzador.sh en el paquete"
[[ -f "$cara_pkg/Contents/Resources/arrancar.sh" ]] || fallo "falta arrancar.sh en el paquete"
[[ -f "$cara_pkg/Contents/Resources/cerrar-lanzador.sh" ]] || fallo "falta cerrar-lanzador.sh en el paquete"
grep -q 'lsof -nP' "$cara_pkg/Contents/Resources/lanzador.sh" || fallo "el lanzador no mira quién tiene la conexión"
grep -q 'Otro programa está usando la conexión de la granja' "$cara_pkg/Contents/Resources/lanzador.sh" || fallo "falta el aviso si otro programa usa la conexión"
bash -n "$cara_pkg/Contents/Resources/lanzador.sh" || fallo "lanzador.sh no es un script válido"
file "$cara_pkg/Contents/MacOS/Profito" | grep -q 'Mach-O' || fallo "la cara de Profito no es un programa"
lipo -info "$cara_pkg/Contents/MacOS/Profito" | grep -q 'arm64' || fallo "la cara no tiene Apple Silicon"
lipo -info "$cara_pkg/Contents/MacOS/Profito" | grep -q 'x86_64' || fallo "la cara no tiene Intel"
if [[ -f "$cara_pkg/Contents/Resources/Scripts/main.scpt" ]]; then
  osadecompile "$cara_pkg/Contents/Resources/Scripts/main.scpt" | grep -q 'continue quit' || fallo "el applet no continúa el quit"
  grep -a -q 'APPLaplt' "$cara_pkg/Contents/PkgInfo" || fallo "el applet no tiene la firma aplt"
else
  otool -L "$cara_pkg/Contents/MacOS/Profito" | grep -q 'Cocoa' || fallo "la cara no es applet ni Cocoa"
fi
[[ -x "$base/Payload/Profito.app/Contents/Resources/node-arm64/bin/node" ]] || fallo "falta node arm64 en el paquete"
[[ -x "$base/Payload/Profito.app/Contents/Resources/node-x64/bin/node" ]] || fallo "falta node x64 en el paquete"
file "$base/Payload/Profito.app/Contents/Resources/node-arm64/bin/node" | grep -q 'arm64' || fallo "node-arm64 no es arm64"
file "$base/Payload/Profito.app/Contents/Resources/node-x64/bin/node" | grep -q 'x86_64' || fallo "node-x64 no es x86_64"

sudo -n true || fallo "hace falta sudo sin contraseña para instalar el pkg"
if ! sudo -n installer -pkg "$pkg" -target / ; then
  echo "----- /var/log/install.log -----" >&2
  sudo -n tail -n 120 /var/log/install.log >&2 || true
  fallo "installer no pudo instalar Profito-Mac.pkg"
fi

app="/Applications/Profito.app"
[[ -d "$app" ]] || fallo "no quedó $app"
[[ -x "$app/Contents/MacOS/Profito" ]] || fallo "el Profito instalado no es ejecutable"
[[ -f "$app/Contents/Resources/app/motor/tradinglink.mjs" ]] || fallo "falta el motor instalado"
[[ -f "$app/Contents/Resources/app/VERSION" ]] || fallo "falta VERSION instalada"
plutil -lint "$app/Contents/Info.plist" >/dev/null || fallo "Info.plist inválido"
id="$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")"
corta="$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")"
[[ "$id" == "com.apriai.profito" ]] || fallo "bundle id: $id"
[[ "$corta" == "$version" ]] || fallo "la versión del plist ($corta) no es $version"
if xattr -p com.apple.quarantine "$app" >/dev/null 2>&1; then
  fallo "Profito.app sigue en cuarentena"
fi

usuario="$(stat -f '%Su' /dev/console 2>/dev/null || true)"
home="$(dscl . -read "/Users/${usuario}" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"
acceso="$home/Desktop/Profito.app"
[[ -L "$acceso" ]] || fallo "no hay acceso en el Escritorio de $usuario ($acceso)"
[[ "$(readlink "$acceso")" == "/Applications/Profito.app" ]] || fallo "el acceso no apunta a /Applications/Profito.app"

arm="$app/Contents/Resources/node-arm64/bin/node"
x64="$app/Contents/Resources/node-x64/bin/node"
nativo="$(uname -m)"
if [[ "$nativo" == "arm64" ]]; then
  got="$("$arm" -p process.arch)"
  [[ "$got" == "arm64" ]] || fallo "el node arm64 instalado arrancó como $got"
else
  got="$("$x64" -p process.arch)"
  [[ "$got" == "x64" ]] || fallo "el node Intel instalado arrancó como $got"
fi

cara="$app/Contents/MacOS/Profito"
file "$cara" | grep -q 'Mach-O' || fallo "el Profito instalado no es un programa"
lipo -info "$cara" | grep -q 'arm64' || fallo "el Profito instalado no tiene Apple Silicon"
lipo -info "$cara" | grep -q 'x86_64' || fallo "el Profito instalado no tiene Intel"
codesign -v "$cara" || fallo "la firma de la cara no cuadra"
if [[ -f "$app/Contents/Resources/Scripts/main.scpt" ]]; then
  grep -a -q 'APPLaplt' "$app/Contents/PkgInfo" || fallo "el Profito instalado no tiene la firma aplt"
fi
seco="$(AI_PROFIT_DRY_RUN=1 "$app/Contents/Resources/lanzador.sh")" || fallo "el dry-run del lanzador instalado salió mal"
echo "$seco"
echo "$seco" | grep -q "^ARCH=$nativo$" || fallo "el dry-run no vio la arquitectura $nativo"
echo "$seco" | grep -q "Library/Application Support/Profito" || fallo "el dry-run no nombró Application Support"
echo "$seco" | grep -q "Granja-de-Cuentas-v2.html" || fallo "el dry-run no nombró la granja"
echo "$seco" | grep -q '^PROFILE=.*/Library/Application Support/Profito/navegador$' || fallo "el dry-run no usa el perfil aparte de la ventana"
echo "$seco" | grep -q '^APP_FLAG=--app=http://localhost:8787/Granja-de-Cuentas-v2.html$' || fallo "el dry-run no abre en modo app"
grep -q -- '--user-data-dir=' "$app/Contents/Resources/lanzador.sh" || fallo "el lanzador instalado no tiene perfil propio"
grep -q 'Google Chrome.app/Contents/MacOS/Google Chrome' "$app/Contents/Resources/lanzador.sh" || fallo "el lanzador instalado no busca el Chrome de Mac"
grep -q 'se cierra Profito: se apaga el servidor local' "$app/Contents/Resources/lanzador.sh" || fallo "el cierre no apaga el servidor"

if curl -fsS -o /dev/null --max-time 2 http://127.0.0.1:8787/ ; then
  fallo "el puerto 8787 ya está ocupado: no arranco otro servidor"
fi

if [[ "${CI:-}" == "true" ]]; then
  casa="$HOME"
else
  casa="$(mktemp -d "${TMPDIR:-/tmp}/profito-casa.XXXXXX")"
fi
datos="$casa/Library/Application Support/Profito"
log="$datos/tradinglink-prueba.log"
mkdir -p "$datos"
if [[ "$nativo" == "arm64" ]]; then nodo="$arm"; else nodo="$x64"; fi
HOME="$casa" "$nodo" "$app/Contents/Resources/app/motor/tradinglink.mjs" >"$log" 2>&1 &
pid="$!"
limpiar() {
  rm -rf "$exp"
  if [[ -n "${pid:-}" ]]; then
    kill "$pid" 2>/dev/null || true
    pkill -P "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
}
trap limpiar EXIT

ok=0
i=0
while [[ "$i" -lt 25 ]]; do
  if curl -fsS -o /tmp/profito-granja.html --max-time 2 http://127.0.0.1:8787/; then
    ok=1
    break
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    break
  fi
  i=$((i + 1))
  sleep 1
done
if [[ "$ok" != "1" ]]; then
  echo "----- registro -----" >&2
  cat "$log" >&2 || true
  fallo "la granja instalada no respondió HTTP 200"
fi
grep -q 'tl-version' /tmp/profito-granja.html || fallo "la respuesta no es la granja"
[[ -d "$datos" ]] || fallo "no se creó $datos"
grep -q 'Library/Application Support/Profito' "$log" || fallo "el servidor no anunció la carpeta de datos"
echo "HTTP 200 y datos en $datos"
echo "OK Profito-Mac.pkg $version"

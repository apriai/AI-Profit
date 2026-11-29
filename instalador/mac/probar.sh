#!/bin/bash
# Prueba el Profito.app ya armado. No abre TradingView y no envía órdenes.
# El servidor de prueba escribe en una carpeta temporal, salvo en GitHub Actions,
# donde se comprueba ~/Library/Application Support/Profito del usuario del runner.
set -u

raiz="$(cd "$(dirname "$0")/../.." && pwd)"
app="$raiz/instalador/stage/mac/dmg/Profito.app"
dmg="$raiz/dist/Profito-Mac.dmg"
version="$(tr -d '[:space:]' < "$raiz/VERSION")"

fallo() { echo "FALLO: $*" >&2; exit 1; }

[[ "$(uname -s)" == "Darwin" ]] || fallo "estas pruebas corren en macOS"
[[ -d "$app" ]] || fallo "no está $app (corre primero construir.mjs)"
[[ -f "$dmg" ]] || fallo "no está $dmg"
mnt="$(mktemp -d "${TMPDIR:-/tmp}/profito-dmg.XXXXXX")"
hdiutil attach "$dmg" -mountpoint "$mnt" -nobrowse >/dev/null || fallo "no pude montar el disco"
desmontar() { hdiutil detach "$mnt" >/dev/null 2>&1 || hdiutil detach "$mnt" -force >/dev/null 2>&1 || true; }
trap desmontar EXIT
[[ -d "$mnt/Profito.app" ]] || fallo "el disco no trae Profito.app"
[[ -L "$mnt/Applications" ]] || fallo "el disco no trae el enlace a Aplicaciones"
[[ -f "$mnt/LEEME.txt" ]] || fallo "el disco no trae LEEME.txt"
desmontar
trap - EXIT
[[ -x "$app/Contents/MacOS/Profito" ]] || fallo "el lanzador no es ejecutable"
[[ -f "$app/Contents/Resources/AppIcon.icns" ]] || fallo "falta el icono"
[[ -f "$app/Contents/Resources/app/motor/tradinglink.mjs" ]] || fallo "falta el motor"
[[ -f "$app/Contents/Resources/app/VERSION" ]] || fallo "falta VERSION dentro de la app"

plutil -lint "$app/Contents/Info.plist" >/dev/null || fallo "Info.plist inválido"
id="$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")"
corta="$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")"
[[ "$id" == "com.apriai.profito" ]] || fallo "bundle id: $id"
[[ "$corta" == "$version" ]] || fallo "la versión del plist ($corta) no es $version"
grep -q 'remote-debugging-port=9222' "$app/Contents/MacOS/Profito" || fallo "el lanzador no pide el puerto 9222"
grep -q 'node-arm64' "$app/Contents/MacOS/Profito" || fallo "el lanzador no nombra node-arm64"
grep -q 'node-x64' "$app/Contents/MacOS/Profito" || fallo "el lanzador no nombra node-x64"
grep -q 'tradingview.com/desktop' "$app/Contents/MacOS/Profito" || fallo "falta el enlace de descarga de TradingView"
grep -q 'Google Chrome' "$app/Contents/MacOS/Profito" || fallo "falta Chrome"
grep -q 'Library/Application Support/Profito' "$app/Contents/MacOS/Profito" || fallo "el lanzador no usa Application Support"
grep -q 'AI_PROFIT_DRY_RUN' "$app/Contents/MacOS/Profito" || fallo "falta el dry-run"

arm="$app/Contents/Resources/node-arm64/bin/node"
x64="$app/Contents/Resources/node-x64/bin/node"
[[ -x "$arm" && -x "$x64" ]] || fallo "faltan los dos Node"
file "$arm" | grep -q 'arm64' || fallo "node-arm64 no es arm64: $(file "$arm")"
file "$x64" | grep -q 'x86_64' || fallo "node-x64 no es x86_64: $(file "$x64")"

nativo="$(uname -m)"
if [[ "$nativo" == "arm64" ]]; then
  got="$("$arm" -p process.arch)"
  [[ "$got" == "arm64" ]] || fallo "el node arm64 arrancó como $got"
  if "$x64" -p process.arch >/tmp/profito-x64-arch 2>/tmp/profito-x64-err; then
    [[ "$(cat /tmp/profito-x64-arch)" == "x64" ]] || fallo "el node Intel arrancó como $(cat /tmp/profito-x64-arch)"
  else
    echo "El node Intel no se ejecutó en este Apple Silicon (file confirma x86_64). Rosetta no hace falta para usar Profito."
  fi
else
  got="$("$x64" -p process.arch)"
  [[ "$got" == "x64" ]] || fallo "el node Intel arrancó como $got"
  if "$arm" -p process.arch >/tmp/profito-arm-arch 2>/tmp/profito-arm-err; then
    [[ "$(cat /tmp/profito-arm-arch)" == "arm64" ]] || fallo "el node arm64 arrancó como $(cat /tmp/profito-arm-arch)"
  else
    echo "El node arm64 no se ejecutó en este Intel (file confirma arm64)."
  fi
fi

seco="$(AI_PROFIT_DRY_RUN=1 "$app/Contents/MacOS/Profito")" || fallo "el dry-run salió mal"
echo "$seco"
echo "$seco" | grep -q "^ARCH=$nativo$" || fallo "el dry-run no vio la arquitectura $nativo"
echo "$seco" | grep -q "Library/Application Support/Profito" || fallo "el dry-run no nombró Application Support"
echo "$seco" | grep -q "Granja-de-Cuentas-v2.html" || fallo "el dry-run no nombró la granja"
case "$nativo" in
  arm64) echo "$seco" | grep -q 'node-arm64/bin/node' || fallo "el dry-run no eligió node-arm64" ;;
  x86_64) echo "$seco" | grep -q 'node-x64/bin/node' || fallo "el dry-run no eligió node-x64" ;;
esac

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
  fallo "la granja no respondió HTTP 200"
fi
grep -q 'tl-version' /tmp/profito-granja.html || fallo "la respuesta no es la granja"
[[ -d "$datos" ]] || fallo "no se creó $datos"
grep -q 'Library/Application Support/Profito' "$log" || fallo "el servidor no anunció la carpeta de datos"
echo "HTTP 200 y datos en $datos"
echo "OK Profito.app $version"

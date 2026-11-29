#!/bin/bash
# Profito para Mac. El doble clic no abre Terminal.
# Abre TradingView con el puerto 9222 (solo si aún no escucha),
# el servidor de la granja y la página en Chrome.
# No envía órdenes. Cerrar Profito en el Dock apaga el servidor local
# y deja TradingView abierto.

MACOS="$(cd "$(dirname "$0")" && pwd)"
CONTENTS="$(cd "$MACOS/.." && pwd)"
RES="$CONTENTS/Resources"
APP="$RES/app"
SERVER="$APP/motor/tradinglink.mjs"
SUPPORT="$HOME/Library/Application Support/Profito"
LOG="$SUPPORT/tradinglink.log"
# Perfil aparte, el mismo papel que la carpeta navegador de Windows:
# así Chrome no añade una pestaña a la ventana que la persona ya tiene abierta.
PERFIL="$SUPPORT/navegador"
URL="http://localhost:8787/Granja-de-Cuentas-v2.html"

mkdir -p "$SUPPORT"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >>"$LOG" 2>/dev/null || true
}

aviso() {
  # $1 título  $2 texto  $3 botón opcional  $4 url opcional
  if [[ -n "${3:-}" && -n "${4:-}" ]]; then
    osascript - "$1" "$2" "$3" "$4" <<'APPLESCRIPT' >/dev/null 2>&1 || true
on run argv
  set titulo to item 1 of argv
  set texto to item 2 of argv
  set boton to item 3 of argv
  set destino to item 4 of argv
  set r to display dialog texto buttons {"Cerrar", boton} default button boton with title titulo with icon caution
  if button returned of r is boton then
    open location destino
  end if
end run
APPLESCRIPT
  else
    osascript - "$1" "$2" <<'APPLESCRIPT' >/dev/null 2>&1 || true
on run argv
  display dialog (item 2 of argv) buttons {"Cerrar"} default button "Cerrar" with title (item 1 of argv) with icon caution
end run
APPLESCRIPT
  fi
}

# Chrome primero, luego Edge y Brave. El binario se lanza directo, no con
# «open -a»: eso metería la granja como pestaña en el Chrome que ya está abierto.
buscar_chromium() {
  local candidatos=(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    "$HOME/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
    "$HOME/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
  )
  local c
  for c in "${candidatos[@]}"; do
    if [[ -x "$c" ]]; then
      printf '%s\n' "$c"
      return 0
    fi
  done
  return 1
}

abrir_granja() {
  local bin
  bin="$(buscar_chromium || true)"
  if [[ -n "$bin" ]]; then
    mkdir -p "$PERFIL"
    log "granja en ventana propia: $bin"
    nohup "$bin" \
      --autoplay-policy=no-user-gesture-required \
      --app="$URL" \
      --user-data-dir="$PERFIL" \
      --no-first-run \
      --no-default-browser-check \
      >/dev/null 2>&1 &
    disown || true
    return 0
  fi
  log "sin Chrome, Edge ni Brave; se abre el navegador predeterminado"
  open "$URL" || aviso "Profito" "No pude abrir el navegador."
}

arq="$(uname -m)"
case "$arq" in
  arm64) NODE="$RES/node-arm64/bin/node" ;;
  x86_64) NODE="$RES/node-x64/bin/node" ;;
  *)
    aviso "Profito" "Este Mac tiene un procesador que Profito no reconoce ($arq)."
    exit 1
    ;;
esac

if [[ "${AI_PROFIT_DRY_RUN:-}" == "1" ]]; then
  echo "ARCH=$arq"
  echo "NODE=$NODE"
  echo "SERVER=$SERVER"
  echo "SUPPORT=$SUPPORT"
  echo "LOG=$LOG"
  echo "URL=$URL"
  echo "PROFILE=$PERFIL"
  echo "APP_FLAG=--app=$URL"
  bin="$(buscar_chromium || true)"
  if [[ -n "$bin" ]]; then
    echo "BROWSER=$bin"
  else
    echo "BROWSER=default"
  fi
  exit 0
fi

if [[ ! -x "$NODE" ]]; then
  log "falta el node de $arq"
  aviso "Profito" "Falta Node para este Mac dentro de Profito. Vuelve a bajar el disco e instálalo otra vez."
  exit 1
fi
if [[ ! -f "$SERVER" ]]; then
  log "falta tradinglink.mjs"
  aviso "Profito" "Falta el servidor de la granja dentro de Profito. Vuelve a bajar el disco e instálalo otra vez."
  exit 1
fi

tv_instalado() {
  [[ -d "/Applications/TradingView.app" ]] && return 0
  [[ -d "$HOME/Applications/TradingView.app" ]] && return 0
  local p
  p="$(osascript -e 'POSIX path of (path to application "TradingView")' 2>/dev/null || true)"
  p="${p//$'\r'/}"
  p="${p//$'\n'/}"
  p="${p%/}"
  [[ -n "$p" && -d "$p" ]] && return 0
  return 1
}

if ! tv_instalado; then
  log "TradingView no está instalado"
  aviso "Profito" "Profito necesita TradingView Desktop para abrir la granja.

Instálalo y vuelve a abrir Profito." "Descargar TradingView" "https://www.tradingview.com/desktop/"
  exit 0
fi

escucha() {
  curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:${1}${2}"
}

if ! escucha 9222 /json/version; then
  log "TradingView no escucha en 9222: se cierra y se vuelve a abrir. No envía órdenes."
  osascript -e 'quit app "TradingView"' >/dev/null 2>&1 || true
  sleep 2
  if ! open -a TradingView --args --remote-debugging-port=9222; then
    log "no pude abrir TradingView"
    aviso "Profito" "No pude abrir TradingView. Si ya está instalado, ciérralo y vuelve a abrir Profito." "Descargar TradingView" "https://www.tradingview.com/desktop/"
  fi
else
  log "TradingView ya escucha en 9222: no se reinicia"
fi

SERVIDOR_NUEVO=0
PID=""
if ! escucha 8787 /; then
  log "encendiendo el servidor ($arq)"
  cd "$APP" || { aviso "Profito" "No pude entrar a la carpeta de Profito."; exit 1; }
  "$NODE" "$SERVER" >>"$LOG" 2>&1 &
  PID="$!"
  printf '%s\n' "$PID" >"$SUPPORT/tradinglink.pid"
  SERVIDOR_NUEVO=1
  i=0
  while [[ "$i" -lt 20 ]]; do
    if escucha 8787 /; then
      break
    fi
    if ! kill -0 "$PID" 2>/dev/null; then
      log "el servidor se cerró al arrancar"
      break
    fi
    i=$((i + 1))
    sleep 1
  done
else
  log "el servidor ya estaba en el puerto 8787"
fi

if ! escucha 8787 /; then
  aviso "Profito" "No pude abrir la granja. Cierra Profito en el Dock, si aparece, y ábrelo otra vez.

El registro está en Biblioteca → Application Support → Profito → tradinglink.log"
else
  abrir_granja
fi

if [[ "$SERVIDOR_NUEVO" == "1" && -n "$PID" ]]; then
  trap 'log "se cierra Profito: se apaga el servidor local. TradingView sigue abierto."; kill "$PID" 2>/dev/null || true; exit 0' TERM INT HUP
  wait "$PID" || true
fi
exit 0

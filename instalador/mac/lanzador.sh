#!/bin/bash
# Profito para Mac. El doble clic no abre Terminal.
# Abre TradingView con el puerto 9222 (solo si aún no escucha),
# el servidor de la granja y la página en Chrome.
# No envía órdenes. Cerrar Profito (Dock, Cmd+Q, apagado o cierre de sesión)
# apaga el servidor local y deja TradingView abierto.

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
PUERTO="${AI_PROFIT_PUERTO:-8787}"
URL="http://localhost:${PUERTO}/Granja-de-Cuentas-v2.html"

mkdir -p "$SUPPORT"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >>"$LOG" 2>/dev/null || true
}

en_prueba() {
  [[ "${AI_PROFIT_PRUEBA:-}" == "1" ]]
}

aviso() {
  # $1 título  $2 texto  $3 botón opcional  $4 url opcional
  if en_prueba; then
    printf 'AVISO\t%s\n' "$2"
    return 0
  fi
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

# Quién escucha, sin abrir nada. Vacío si no hay nadie o si falta lsof.
pids_en_escucha() {
  if ! command -v lsof >/dev/null 2>&1; then
    if [[ "${LSOF_AVISADO:-0}" != "1" ]]; then
      log "no está lsof; miro el pid guardado"
      LSOF_AVISADO=1
    fi
    return 0
  fi
  lsof -nP -iTCP:"$PUERTO" -sTCP:LISTEN -t 2>/dev/null | awk 'NF && !visto[$0]++'
}

pid_guardado() {
  local f="$SUPPORT/tradinglink.pid"
  [[ -f "$f" ]] || return 1
  local p
  p="$(tr -cd '0-9' < "$f")"
  [[ -n "$p" ]] || return 1
  printf '%s\n' "$p"
}

comando_de() {
  ps -o command= -p "$1" 2>/dev/null | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' || true
}

# Nombre corto para el aviso: sin rutas y sin números.
nombre_visible() {
  local pid="$1"
  local comm
  comm="$(ps -o comm= -p "$pid" 2>/dev/null || true)"
  comm="${comm##*/}"
  comm="$(printf '%s' "$comm" | tr -cd '[:alpha:]._-')"
  while [[ "$comm" == *..* ]]; do
    comm="${comm//../.}"
  done
  comm="${comm#.}"
  comm="${comm%.}"
  if [[ -z "$comm" ]]; then
    comm="otro"
  fi
  printf '%s' "$comm"
}

es_de_profito() {
  local pid="$1"
  local cmd guardado
  cmd="$(comando_de "$pid")"
  guardado="$(pid_guardado || true)"
  if [[ -n "$guardado" && "$pid" == "$guardado" ]]; then
    return 0
  fi
  if [[ "$cmd" == *tradinglink.mjs* ]]; then
    return 0
  fi
  # El node que va dentro de Profito.app, no un node cualquiera.
  if [[ "$cmd" == *"/Profito.app/"* && "$cmd" == *"/bin/node"* ]]; then
    return 0
  fi
  if [[ -n "${NODE:-}" && -n "$cmd" && "$cmd" == "$NODE"* ]]; then
    return 0
  fi
  return 1
}

# TERM y, si sigue unos segundos, KILL. No toca otro pid.
cerrar_pid() {
  local pid="$1"
  local porque="${2:-}"
  if [[ -z "$pid" || "$pid" == "$$" || "$pid" == "1" ]]; then
    return 0
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    return 0
  fi
  local hijos
  hijos="$(pgrep -P "$pid" 2>/dev/null | tr '\n' ' ' || true)"
  log "TERM pid $pid ${porque}"
  if [[ -n "${hijos// }" ]]; then
    # shellcheck disable=SC2086
    kill -TERM $hijos 2>/dev/null || true
  fi
  kill -TERM "$pid" 2>/dev/null || true
  local i=0
  while [[ "$i" -lt 15 ]]; do
    if ! kill -0 "$pid" 2>/dev/null; then
      if [[ -n "${hijos// }" ]]; then
        # shellcheck disable=SC2086
        kill -KILL $hijos 2>/dev/null || true
      fi
      log "terminó pid $pid"
      return 0
    fi
    sleep 0.2
    i=$((i + 1))
  done
  log "KILL pid $pid ${porque}"
  if [[ -n "${hijos// }" ]]; then
    # shellcheck disable=SC2086
    kill -KILL $hijos 2>/dev/null || true
  fi
  kill -KILL "$pid" 2>/dev/null || true
  i=0
  while [[ "$i" -lt 10 ]]; do
    if ! kill -0 "$pid" 2>/dev/null; then
      log "forzado pid $pid"
      return 0
    fi
    sleep 0.1
    i=$((i + 1))
  done
  log "no pude cerrar pid $pid"
  return 1
}

# 0 = se puede arrancar. 1 = otro programa, ya se avisó.
liberar_conexion() {
  local pids="" pid cmd nombre propios="" ajenos=""
  pids="$(pids_en_escucha | tr '\n' ' ')"
  # Si lsof no está, el pid guardado es el respaldo. Si lsof dice que no hay
  # nadie, la conexión está libre: un pid viejo reutilizado no la ocupa.
  if [[ -z "${pids// }" ]] && ! command -v lsof >/dev/null 2>&1; then
    pid="$(pid_guardado || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      log "no está lsof; el pid guardado $pid sigue vivo"
      pids="$pid"
    fi
  fi
  if [[ -z "${pids// }" ]]; then
    return 0
  fi
  for pid in $pids; do
    [[ -n "$pid" && "$pid" != "$$" && "$pid" != "1" ]] || continue
    if es_de_profito "$pid"; then
      propios="$propios $pid"
    else
      ajenos="$ajenos $pid"
    fi
  done
  if [[ -n "${ajenos// }" ]]; then
    for pid in $ajenos; do
      cmd="$(comando_de "$pid")"
      log "otro programa usa la conexión de la granja: pid $pid comando: ${cmd:-desconocido}"
    done
    pid="${ajenos# }"
    pid="${pid%% *}"
    nombre="$(nombre_visible "$pid")"
    aviso "Profito" "Otro programa está usando la conexión de la granja (${nombre}). Ciérralo o reinicia el Mac y abre Profito otra vez."
    return 1
  fi
  for pid in $propios; do
    cmd="$(comando_de "$pid")"
    log "Profito tenía la conexión sin responder: pid $pid comando: ${cmd:-desconocido}"
    cerrar_pid "$pid" "servidor de Profito"
  done
  local i=0
  while [[ "$i" -lt 25 ]]; do
    pids="$(pids_en_escucha | tr -d '[:space:]')"
    if [[ -z "$pids" ]]; then
      log "la conexión quedó libre"
      return 0
    fi
    sleep 0.2
    i=$((i + 1))
  done
  log "la conexión sigue ocupada después de cerrar Profito"
  return 0
}

APAGANDO=0
apagar_servidor() {
  if [[ "$APAGANDO" == "1" ]]; then
    return 0
  fi
  APAGANDO=1
  # Mientras apagamos, otra TERM no corta la espera ni relanza esto.
  trap '' TERM INT HUP
  log "se cierra Profito: se apaga el servidor local. TradingView sigue abierto."
  if [[ -n "${PID:-}" ]]; then
    cerrar_pid "$PID" "cierre de Profito"
    if ! kill -0 "$PID" 2>/dev/null; then
      rm -f "$SUPPORT/tradinglink.pid" 2>/dev/null || true
    fi
  fi
  exit 0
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

escucha() {
  curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:${1}${2}"
}

if ! en_prueba; then
  if ! tv_instalado; then
    log "TradingView no está instalado"
    aviso "Profito" "Profito necesita TradingView Desktop para abrir la granja.

Instálalo y vuelve a abrir Profito." "Descargar TradingView" "https://www.tradingview.com/desktop/"
    exit 0
  fi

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
fi

SERVIDOR_NUEVO=0
PID=""
if ! escucha "$PUERTO" /; then
  if ! liberar_conexion; then
    exit 0
  fi
  log "encendiendo el servidor ($arq)"
  cd "$APP" || { aviso "Profito" "No pude entrar a la carpeta de Profito."; exit 1; }
  "$NODE" "$SERVER" >>"$LOG" 2>&1 &
  PID="$!"
  printf '%s\n' "$PID" >"$SUPPORT/tradinglink.pid"
  SERVIDOR_NUEVO=1
  i=0
  while [[ "$i" -lt 20 ]]; do
    if escucha "$PUERTO" /; then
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
  log "el servidor ya estaba en el puerto $PUERTO"
fi

if ! escucha "$PUERTO" /; then
  aviso "Profito" "No pude abrir la granja. Cierra Profito en el Dock, si aparece, y ábrelo otra vez.

El registro está en Biblioteca → Application Support → Profito → tradinglink.log"
else
  if ! en_prueba; then
    abrir_granja
  fi
fi

if [[ "$SERVIDOR_NUEVO" == "1" && -n "$PID" ]]; then
  trap apagar_servidor TERM INT HUP
  log "servidor listo; Profito sigue abierto hasta que se cierre"
  wait "$PID" || true
fi
exit 0

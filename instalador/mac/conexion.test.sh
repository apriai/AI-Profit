#!/bin/bash
# Prueba corta del lanzador de Mac, en Linux con lsof.
# No abre la granja, no hace clic y no toca TradingView.
# osascript y open, si se llamaran, quedan anotados y fallan.
set -u

raiz="$(cd "$(dirname "$0")" && pwd)"
PUERTO=8787
fallo() { echo "FALLO: $*" >&2; exit 1; }
ok() { echo "ok: $*"; }

command -v lsof >/dev/null || fallo "falta lsof"
command -v python3 >/dev/null || fallo "falta python3"
bash -n "$raiz/lanzador.sh" || fallo "bash -n lanzador.sh"
bash -n "$raiz/arrancar.sh" || fallo "bash -n arrancar.sh"
bash -n "$raiz/cerrar-lanzador.sh" || fallo "bash -n cerrar-lanzador.sh"
bash -n "$raiz/probar.sh" || fallo "bash -n probar.sh"

if lsof -nP -iTCP:"$PUERTO" -sTCP:LISTEN -t >/dev/null 2>&1; then
  fallo "la conexión de prueba ya está ocupada; no sigo"
fi

tmp="$(mktemp -d "${TMPDIR:-/tmp}/profito-conexion.XXXXXX")"
home="$tmp/casa"
stubs="$tmp/bin"
soporte=""
lanz_pid=""
pids=()

mkdir -p "$stubs" "$home"
cat > "$stubs/osascript" << 'EOF'
#!/bin/bash
printf 'osascript %s\n' "$*" >> "${PROFITO_LLAMADAS:?}"
exit 99
EOF
cat > "$stubs/open" << 'EOF'
#!/bin/bash
printf 'open %s\n' "$*" >> "${PROFITO_LLAMADAS:?}"
exit 99
EOF
chmod 755 "$stubs/osascript" "$stubs/open"
export PROFITO_LLAMADAS="$tmp/llamadas.txt"
: > "$PROFITO_LLAMADAS"
export PATH="$stubs:/usr/bin:/bin"
export AI_PROFIT_PUERTO="$PUERTO"

limpiar() {
  local antes=$-
  set +e
  if [[ -n "${lanz_pid:-}" ]]; then
    kill -KILL "$lanz_pid" 2>/dev/null
    wait "$lanz_pid" 2>/dev/null
  fi
  lanz_pid=""
  if [[ -n "${soporte:-}" && -f "$soporte/tradinglink.pid" ]]; then
    local p
    p="$(tr -cd '0-9' < "$soporte/tradinglink.pid")"
    [[ -n "$p" ]] && kill -KILL "$p" 2>/dev/null
  fi
  local p
  if [[ ${#pids[@]} -gt 0 ]]; then
    for p in "${pids[@]}"; do
      [[ -n "$p" ]] && kill -KILL "$p" 2>/dev/null
    done
  fi
  pids=()
  while read -r p; do
    [[ -n "$p" ]] && kill -KILL "$p" 2>/dev/null
  done < <(lsof -nP -iTCP:"$PUERTO" -sTCP:LISTEN -t 2>/dev/null || true)
  if [[ -n "${soporte:-}" ]]; then
    rm -f "$soporte/tradinglink.pid" "$soporte/tradinglink.log"
  fi
  case "$antes" in
    *e*) set -e ;;
  esac
}
trap 'limpiar; rm -rf "$tmp"' EXIT

anotar() { pids+=("$1"); }

# El proceso no queda como trabajo de este script: al matarlo no ensucia la salida.
en_fondo() {
  /bin/bash -c 'nohup "$@" >/dev/null 2>&1 & echo $!' _ "$@"
}

sonda() {
  curl -fsS -o /dev/null --max-time "${1:-1}" "http://127.0.0.1:${PUERTO}/" 2>/dev/null
}

libre() {
  [[ -z "$(lsof -nP -iTCP:"$PUERTO" -sTCP:LISTEN -t 2>/dev/null | tr -d '[:space:]')" ]]
}

esperar_libre() {
  local i=0
  while [[ "$i" -lt 30 ]]; do
    if libre; then return 0; fi
    sleep 0.1
    i=$((i + 1))
  done
  return 1
}

sin_osascript() {
  if [[ -s "$PROFITO_LLAMADAS" ]]; then
    fallo "se llamó a osascript u open: $(cat "$PROFITO_LLAMADAS")"
  fi
}

# --- el applet señala al lanzador y el script sale enseguida ---
cara="$tmp/cara"
mkdir -p "$cara"
cp "$raiz/arrancar.sh" "$raiz/cerrar-lanzador.sh" "$cara/"
cat > "$cara/lanzador.sh" << EOF
#!/bin/bash
hijo=""
trap 'printf listo > "$tmp/recibo"; [[ -n "\$hijo" ]] && kill "\$hijo" 2>/dev/null; exit 0' TERM
sleep 60 &
hijo=\$!
wait "\$hijo"
EOF
chmod 755 "$cara/lanzador.sh" "$cara/arrancar.sh" "$cara/cerrar-lanzador.sh"
ini="$(python3 -c 'import time; print(time.time())')"
HOME="$home" /bin/bash "$cara/arrancar.sh" || fallo "arrancar.sh salió mal"
fin="$(python3 -c 'import time; print(time.time())')"
python3 -c 'import sys; ini=float(sys.argv[1]); fin=float(sys.argv[2]); sys.exit(0 if fin-ini < 2 else 1)' "$ini" "$fin" \
  || fallo "arrancar.sh tardó demasiado"
apid="$(tr -cd '0-9' < "$home/Library/Application Support/Profito/applet.pid")"
[[ -n "$apid" ]] || fallo "arrancar no guardó el pid"
anotar "$apid"
kill -0 "$apid" 2>/dev/null || fallo "el lanzador no siguió vivo después de arrancar"
cmd="$(ps -o command= -p "$apid" 2>/dev/null || true)"
[[ "$cmd" == *lanzador.sh* ]] || fallo "el pid guardado no es el lanzador: $cmd"
HOME="$home" /bin/bash "$cara/cerrar-lanzador.sh" || fallo "cerrar-lanzador.sh salió mal"
i=0
while [[ "$i" -lt 20 ]]; do
  if ! kill -0 "$apid" 2>/dev/null; then break; fi
  sleep 0.1
  i=$((i + 1))
done
kill -0 "$apid" 2>/dev/null && fallo "el quit no cerró el lanzador"
[[ -f "$tmp/recibo" ]] || fallo "el lanzador no atendió TERM"
ok "quit: arrancar sale ya y TERM cierra el lanzador"
limpiar
pids=()

# --- utilidades del servidor falso ---
cat > "$tmp/colgar.py" << 'PY'
import socket, sys, time
s = socket.socket()
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind(("127.0.0.1", int(sys.argv[1])))
s.listen(8)
while True:
    c, _ = s.accept()
    try:
        c.settimeout(30)
        c.recv(1024)
    except Exception:
        pass
    time.sleep(3600)
PY
cat > "$tmp/servir.py" << 'PY'
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"ok")
    def log_message(self, fmt, *args):
        return
class S(ThreadingHTTPServer):
    allow_reuse_address = True
S(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
PY
cat > "$tmp/node-falso" << 'PY'
#!/bin/bash
exec /usr/bin/python3 -c '
import os, signal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
puerto = int(os.environ.get("AI_PROFIT_PUERTO", "8787"))
if os.environ.get("PROFITO_IGNORA_TERM") == "1":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"ok")
    def log_message(self, fmt, *args):
        return
class S(ThreadingHTTPServer):
    allow_reuse_address = True
S(("127.0.0.1", puerto), H).serve_forever()
'
PY
chmod 755 "$tmp/node-falso"

armar_app() {
  local app="$tmp/Profito.app"
  rm -rf "$app"
  mkdir -p "$app/Contents/MacOS" \
    "$app/Contents/Resources/app/motor" \
    "$app/Contents/Resources/node-x64/bin" \
    "$app/Contents/Resources/node-arm64/bin"
  cp "$raiz/lanzador.sh" "$app/Contents/MacOS/Profito"
  chmod 755 "$app/Contents/MacOS/Profito"
  cp "$tmp/node-falso" "$app/Contents/Resources/node-x64/bin/node"
  cp "$tmp/node-falso" "$app/Contents/Resources/node-arm64/bin/node"
  chmod 755 "$app/Contents/Resources/node-x64/bin/node" "$app/Contents/Resources/node-arm64/bin/node"
  printf '%s\n' '# prueba' > "$app/Contents/Resources/app/motor/tradinglink.mjs"
  printf '%s\n' "$app"
}

esperar_pid_escucha() {
  local pid="$1"
  local i=0
  while [[ "$i" -lt 30 ]]; do
    if lsof -nP -iTCP:"$PUERTO" -sTCP:LISTEN -t 2>/dev/null | awk -v p="$pid" '$1==p { ok=1 } END { exit !ok }'; then
      return 0
    fi
    sleep 0.1
    i=$((i + 1))
  done
  return 1
}

lanzar() {
  local app="$1"
  soporte="$home/Library/Application Support/Profito"
  mkdir -p "$soporte"
  rm -f "$soporte/tradinglink.log"
  : > "$PROFITO_LLAMADAS"
  if [[ "${PROFITO_IGNORA_TERM:-}" == "1" ]]; then
    HOME="$home" AI_PROFIT_PRUEBA=1 AI_PROFIT_PUERTO="$PUERTO" PROFITO_IGNORA_TERM=1 \
      "$app/Contents/MacOS/Profito" >"$tmp/salida.txt" 2>"$tmp/error.txt" &
  else
    HOME="$home" AI_PROFIT_PRUEBA=1 AI_PROFIT_PUERTO="$PUERTO" \
      "$app/Contents/MacOS/Profito" >"$tmp/salida.txt" 2>"$tmp/error.txt" &
  fi
  lanz_pid=$!
  anotar "$lanz_pid"
}

esperar_lanzador_muerto() {
  local tope="$1"
  local i=0
  local pasos=$((tope * 10))
  while [[ "$i" -lt "$pasos" ]]; do
    if ! kill -0 "$lanz_pid" 2>/dev/null; then return 0; fi
    sleep 0.1
    i=$((i + 1))
  done
  return 1
}

# --- si ya responde, no se reinicia ---
mkdir -p "$tmp/vivo"
cp "$tmp/servir.py" "$tmp/vivo/tradinglink.mjs"
vivo="$(en_fondo /usr/bin/python3 "$tmp/vivo/tradinglink.mjs" "$PUERTO")"
anotar "$vivo"
i=0
while [[ "$i" -lt 30 ]]; do
  if sonda; then break; fi
  sleep 0.1
  i=$((i + 1))
done
sonda || fallo "el servidor de prueba no respondió"
app="$(armar_app)"
unset PROFITO_IGNORA_TERM || true
lanzar "$app"
esperar_lanzador_muerto 8 || fallo "con la granja respondiendo, el lanzador no salió"
kill -0 "$vivo" 2>/dev/null || fallo "se cerró el servidor que sí respondía"
grep -q 'ya estaba' "$soporte/tradinglink.log" || fallo "no anotó que el servidor ya estaba"
sin_osascript
ok "si la granja responde, no se reinicia"
limpiar
esperar_libre || fallo "la conexión no quedó libre"

# --- otro programa: no se mata y hay aviso, sin números ---
mkdir -p "$tmp/ajeno"
cp "$tmp/colgar.py" "$tmp/ajeno/ocupante.py"
ajeno="$(en_fondo /usr/bin/python3 "$tmp/ajeno/ocupante.py" "$PUERTO")"
anotar "$ajeno"
esperar_pid_escucha "$ajeno" || fallo "el otro programa no escuchaba"
app="$(armar_app)"
lanzar "$app"
esperar_lanzador_muerto 8 || {
  echo "----- salida -----" >&2
  cat "$tmp/salida.txt" >&2 || true
  echo "----- log -----" >&2
  cat "$soporte/tradinglink.log" >&2 || true
  fallo "con otro programa, el lanzador no salió"
}
kill -0 "$ajeno" 2>/dev/null || fallo "se cerró el otro programa"
linea="$(grep 'Otro programa está usando la conexión de la granja' "$tmp/salida.txt" || true)"
[[ -n "$linea" ]] || fallo "no mostró el aviso: $(cat "$tmp/salida.txt")"
[[ "$linea" != *puerto* ]] || fallo "el aviso dice puerto: $linea"
[[ ! "$linea" =~ [0-9] ]] || fallo "el aviso tiene un número: $linea"
[[ "$linea" =~ \([A-Za-z._-]+\) ]] || fallo "el aviso no nombra al programa: $linea"
grep -F "pid $ajeno" "$soporte/tradinglink.log" >/dev/null || fallo "el registro no tiene el pid"
grep -F "comando:" "$soporte/tradinglink.log" >/dev/null || fallo "el registro no tiene el comando"
sin_osascript
ok "otro programa: no se cierra y el aviso no lleva números"
limpiar
esperar_libre || fallo "la conexión no quedó libre tras el otro programa"

# --- Profito colgado (el comando trae tradinglink.mjs): se cierra y arranca ---
mkdir -p "$tmp/propio"
cp "$tmp/colgar.py" "$tmp/propio/tradinglink.mjs"
colgado="$(en_fondo /usr/bin/python3 "$tmp/propio/tradinglink.mjs" "$PUERTO")"
anotar "$colgado"
esperar_pid_escucha "$colgado" || fallo "el Profito colgado no escuchaba"
sonda 1 && fallo "el colgado no debía responder"
app="$(armar_app)"
lanzar "$app"
i=0
while [[ "$i" -lt 80 ]]; do
  if ! kill -0 "$colgado" 2>/dev/null \
    && sonda \
    && [[ -f "$soporte/tradinglink.log" ]] \
    && grep -q 'servidor listo' "$soporte/tradinglink.log"; then
    break
  fi
  sleep 0.25
  i=$((i + 1))
done
kill -0 "$colgado" 2>/dev/null && fallo "no cerró el Profito que no respondía"
sonda || {
  echo "----- log -----" >&2
  cat "$soporte/tradinglink.log" >&2 || true
  fallo "después de cerrar el colgado, la granja no arrancó"
}
grep -F "pid $colgado" "$soporte/tradinglink.log" >/dev/null || fallo "el registro no anota el Profito cerrado"
grep -F "tradinglink.mjs" "$soporte/tradinglink.log" >/dev/null || fallo "el registro no anota el comando"
nuevo="$(tr -cd '0-9' < "$soporte/tradinglink.pid")"
[[ -n "$nuevo" && "$nuevo" != "$colgado" ]] || fallo "no quedó un servidor nuevo"
kill -0 "$nuevo" 2>/dev/null || fallo "el servidor nuevo no está vivo"
sin_osascript
ok "Profito colgado: se cierra y arranca otro"
limpiar
esperar_libre || fallo "la conexión no quedó libre tras el colgado"

# --- el pid guardado también cuenta, aunque el comando no diga tradinglink ---
mkdir -p "$soporte"
porpid="$(en_fondo /usr/bin/python3 "$tmp/ajeno/ocupante.py" "$PUERTO")"
anotar "$porpid"
esperar_pid_escucha "$porpid" || fallo "el pid guardado no escuchaba"
mkdir -p "$soporte"
printf '%s\n' "$porpid" > "$soporte/tradinglink.pid"
app="$(armar_app)"
lanzar "$app"
i=0
while [[ "$i" -lt 80 ]]; do
  if ! kill -0 "$porpid" 2>/dev/null && sonda; then
    break
  fi
  sleep 0.25
  i=$((i + 1))
done
kill -0 "$porpid" 2>/dev/null && fallo "no cerró el pid guardado"
sonda || fallo "no arrancó tras el pid guardado"
sin_osascript
ok "el pid guardado se cierra si no responde"
limpiar
esperar_libre || fallo "la conexión no quedó libre tras el pid guardado"

# --- TERM al lanzador: el node que ignora TERM muere y el lanzador sale en menos de 5 s ---
unset PROFITO_IGNORA_TERM || true
export PROFITO_IGNORA_TERM=1
app="$(armar_app)"
lanzar "$app"
i=0
while [[ "$i" -lt 40 ]]; do
  if [[ -f "$soporte/tradinglink.log" ]] && grep -q 'servidor listo' "$soporte/tradinglink.log"; then
    break
  fi
  if ! kill -0 "$lanz_pid" 2>/dev/null; then
    echo "----- log -----" >&2
    cat "$soporte/tradinglink.log" >&2 || true
    echo "----- salida -----" >&2
    cat "$tmp/salida.txt" >&2 || true
    fallo "el lanzador murió antes de quedar listo"
  fi
  sleep 0.25
  i=$((i + 1))
done
grep -q 'servidor listo' "$soporte/tradinglink.log" || fallo "el servidor de la prueba de quit no quedó listo"
nodepid="$(tr -cd '0-9' < "$soporte/tradinglink.pid")"
kill -0 "$nodepid" 2>/dev/null || fallo "el node de la prueba no está vivo"
# Confirma que ignora TERM, si no la prueba no cubre el KILL.
kill -TERM "$nodepid" 2>/dev/null || true
sleep 0.3
kill -0 "$nodepid" 2>/dev/null || fallo "el node de prueba murió con TERM; no se prueba el KILL"
ini="$(python3 -c 'import time; print(time.time())')"
kill -TERM "$lanz_pid" 2>/dev/null || fallo "no pude mandar TERM al lanzador"
i=0
while [[ "$i" -lt 50 ]]; do
  if ! kill -0 "$lanz_pid" 2>/dev/null; then break; fi
  sleep 0.1
  i=$((i + 1))
done
fin="$(python3 -c 'import time; print(time.time())')"
if kill -0 "$lanz_pid" 2>/dev/null; then
  fallo "el lanzador no salió tras TERM"
fi
python3 -c 'import sys; ini=float(sys.argv[1]); fin=float(sys.argv[2]); sys.exit(0 if fin-ini < 5 else 1)' "$ini" "$fin" \
  || fallo "el lanzador tardó $(python3 -c "print(round(float('$fin')-float('$ini'), 2))") s, más de 5"
kill -0 "$nodepid" 2>/dev/null && fallo "el node sigue vivo después del quit"
grep -q 'se cierra Profito: se apaga el servidor local' "$soporte/tradinglink.log" || fallo "el registro no dice que se apaga el servidor"
grep -q 'KILL' "$soporte/tradinglink.log" || fallo "no hizo falta KILL y el node ignoraba TERM"
seg="$(python3 -c "print(round(float('$fin')-float('$ini'), 2))")"
sin_osascript
ok "TERM: el node muere y el lanzador sale en ${seg} s"
unset PROFITO_IGNORA_TERM || true
limpiar
esperar_libre || fallo "la conexión no quedó libre al final"

echo "conexion mac ok"

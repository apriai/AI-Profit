#!/bin/bash
# Lo llama el applet al abrir Profito. Arranca el lanzador y sale enseguida,
# para que la app pueda atender quit (Cmd+Q, apagado, cierre de sesión).
set -u
aqui="$(cd "$(dirname "$0")" && pwd)"
lanzador="$aqui/lanzador.sh"
soporte="$HOME/Library/Application Support/Profito"
mkdir -p "$soporte"
if [[ ! -f "$lanzador" ]]; then
  printf 'falta el lanzador\n' >&2
  exit 1
fi
nohup /bin/bash "$lanzador" >/dev/null 2>&1 &
echo $! > "$soporte/applet.pid"
exit 0

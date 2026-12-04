#!/bin/bash
# Lo llama el applet al recibir quit. Solo señala al lanzador de Profito.
# El lanzador apaga el servidor (TERM y, si hace falta, KILL) y sale.
pidfile="$HOME/Library/Application Support/Profito/applet.pid"
[[ -f "$pidfile" ]] || exit 0
pid="$(tr -cd '0-9' < "$pidfile")"
[[ -n "$pid" && "$pid" != "1" ]] || exit 0
cmd="$(ps -o command= -p "$pid" 2>/dev/null || true)"
case "$cmd" in
  *lanzador.sh*)
    kill -TERM "$pid" 2>/dev/null || true
    ;;
esac
exit 0

-- Cara de Profito. Recibe quit (Dock, Cmd+Q, apagado y cierre de sesión)
-- y le pide al lanzador que apague el servidor antes de salir.
-- No guarda propiedades: un applet las escribiría dentro de la app.

on run
  set arrancar to POSIX path of (path to resource "arrancar.sh")
  do shell script "/bin/bash " & quoted form of arrancar
end run

on idle
  try
    set pidFile to (POSIX path of (path to home folder)) & "Library/Application Support/Profito/applet.pid"
    set pidLanzador to do shell script "tr -cd 0123456789 < " & quoted form of pidFile
    if pidLanzador is "" then error "sin pid"
    do shell script "kill -0 " & pidLanzador
  on error
    quit
  end try
  return 2
end idle

on quit
  try
    set cerrar to POSIX path of (path to resource "cerrar-lanzador.sh")
    do shell script "/bin/bash " & quoted form of cerrar
  end try
  continue quit
end quit

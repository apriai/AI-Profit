# Si algo falla

## 404 al bajar el instalador

La release todavía no está publicada o la dirección no es la de `Profito-Descargas`. No pidas un token. No clones. No bajes el zip del código. Espera a que el dueño publique el instalador y vuelve a intentarlo: averigua otra vez la última release (`tag_name` de `releases/latest`) y baja `Profito-Setup.exe` o `Profito-Mac.pkg`.

## El instalador no abre

Vuelve a bajar el mismo archivo de `releases/latest`. No instales Node en el sistema: el instalador ya lo trae. Si dice que hay un trade abierto, espera a que termine y ábrelo otra vez.

## La carpeta ya existía

Si `%LOCALAPPDATA%\Profito` ya es una instalación de este programa, abrir el instalador la actualiza y deja las cuentas. No copies archivos de otra PC encima. No borres esa carpeta para «empezar de cero» si la persona quiere conservar sus cuentas.

## TradingView no está

Instálalo desde el sitio oficial de TradingView (aplicación de escritorio o Microsoft Store). El instalador de Profito no lo trae.

## TradingView no se conecta

No lances `taskkill` a mano y no le preguntes nada a la persona. Vuelve a abrir el acceso **AI Profit**: es quien cierra y reabre TradingView conectado. Si TradingView se abrió desde el menú Inicio, normalmente no queda conectado; el acceso lo arregla solo.

## La granja no abre

El servidor no tiene ventana. Si el icono junto al reloj no está, el servidor está apagado: vuelve a abrir **AI Profit**. Si otro programa ocupa la conexión de la granja, tampoco arranca; no lo cierres a ciegas. A la persona dile solo: «No pude abrir la granja. Cierra y vuelve a abrir AI Profit.» Los detalles quedan en `%LOCALAPPDATA%\Profito\datos\logs`.

## No se ven cuentas

Hasta que entres en tu TradingView / Tradovate / Lucid, la lista puede ir vacía. Eso es normal en una instalación nueva. No pegues un `accounts.json` de otra computadora.

## Quiero operar en real

Eso no es parte de instalar. Las cuentas Lucid se pueden elegir sin crear `real-allowlist.json`. La granja pide confirmación antes de un trade real. No lo hagas durante este recorrido y no pulses Comprar ni Vender.

## Deshacer

Usa **Quitar Profito** o `Desinstalar AI Profit.exe`. No borres TradingView. Si no estás seguro de que esa carpeta la creó el instalador, no la borres a mano. Las cuentas guardadas están dentro: quien quiera conservarlas no debe borrarla.

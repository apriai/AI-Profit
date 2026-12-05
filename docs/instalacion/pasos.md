# Pasos de instalación (Windows 10 u 11 x64)

Versión de programa: la **última release** publicada en `apriai/Profito-Descargas`. No hay número fijo: se averigua en el paso 2.

La descarga es el instalador, no el zip del código:

`https://github.com/apriai/Profito-Descargas/releases/latest/download/Profito-Setup.exe`

En Mac:

`https://github.com/apriai/Profito-Descargas/releases/latest/download/Profito-Mac.pkg`

Si esa URL responde **404**, detente. No se usa token, ni `git clone`, ni el zip del código.

El instalador de Windows copia el programa a `%LOCALAPPDATA%\Profito`, crea el acceso **AI Profit** en el Escritorio y no pregunta la carpeta. En Mac, el `.pkg` deja Profito en Aplicaciones y un acceso en el Escritorio.

## 1. Carpeta

En PowerShell:

```powershell
$escritorio = [Environment]::GetFolderPath('Desktop')
$instalado = Join-Path $env:LOCALAPPDATA 'Profito'
```

- Si `$instalado` no existe, sigue al paso 2.
- Si existe y `VERSION` ya es la última release, no vuelvas a instalar. Pasa a [Reabrir](#reabrir).
- Si existe y `VERSION` es otra, eso es una actualización. Lee [Actualizar](#actualizar). Si hay una operación en curso (comprobación interna, sin preguntar), espera a que termine. Si el instalador avisa de un trade abierto, ciérralo y ábrelo de nuevo cuando el trade haya terminado.

## 2. Bajar el instalador

Sin sesión y sin token:

```powershell
$rel = Invoke-RestMethod 'https://api.github.com/repos/apriai/Profito-Descargas/releases/latest'
$tag = $rel.tag_name
$version = $tag -replace '^v', ''
$exe = Join-Path $env:TEMP 'Profito-Setup.exe'
Invoke-WebRequest -Uri 'https://github.com/apriai/Profito-Descargas/releases/latest/download/Profito-Setup.exe' -OutFile $exe
```

`$tag` es la etiqueta (`tag_name`) y `$version` es la misma sin la `v`. Si la API no responde, abre `https://github.com/apriai/Profito-Descargas/releases/latest`: te lleva a la página de la última versión y la etiqueta está al final de la dirección (`.../releases/tag/<etiqueta>`). No uses una versión anterior ni la rama `main`.

Si la descarga da 404, detente. No bajes el zip del código.

Abre el instalador:

```powershell
Start-Process $exe
```

La persona pulsa Instalar y después Abrir. No pulses Comprar ni Vender y no hagas clic dentro de TradingView.

## 3. Comprobar lo instalado

El archivo `%LOCALAPPDATA%\Profito\VERSION` tiene que ser exactamente `$version`. Si no, detente y no digas que está instalado.

En el Escritorio tiene que estar el acceso **AI Profit**.

El instalador ya trae Node. No instales Node en Windows y no bajes un zip de Node aparte.

Si `acceso\comprobar-instalacion.mjs` está en la carpeta, puedes correrlo con el Node de esa carpeta y `--ultima`. Ese script no descarga programas, no borra y no cierra TradingView. Con `--ultima` consulta la última release y comprueba que `VERSION` sea esa etiqueta sin la `v`. `instalado` es verdadero solo si además responde el servidor de la granja.

## 4. Cuentas de esta persona

En la ventana de TradingView entra a TradingView, Tradovate y Lucid. Las contraseñas no se escriben en el chat ni en un comando.

La granja lee las cuentas de **esa** sesión y las guarda en esta PC. Al abrir otro día, las vuelve a cargar. No se copia el archivo de otra persona.

No crees `real-allowlist.json`. Sin ese archivo todas las cuentas Lucid se pueden operar, aunque el nombre no empiece por LFE o LFF. Paper y demo siguen siendo paper. Operar sigue pidiendo confirmación. No pulses Comprar ni Vender durante la instalación.

Prueba sin órdenes: en la granja, panel Negocio, botón **Demo**. Son datos inventados de esa carga de página. No pulses Comprar ni Vender. No hagas clic dentro de TradingView.

## Reabrir

Doble clic en **AI Profit**. Si TradingView no está conectado, el acceso lo cierra y lo vuelve a abrir conectado, sin preguntar. El servidor no arranca solo al encender la PC. El icono junto al reloj es el servidor: Cerrar Profito lo apaga, sin cerrar TradingView ni las órdenes. Los datos se quedan en `%LOCALAPPDATA%\Profito`. Los registros están en `%LOCALAPPDATA%\Profito\datos\logs`.

## Actualizar

Solo si no hay una operación en curso (comprobación interna, sin preguntar).

1. Averigua la última release como en el paso 2 y baja otra vez `Profito-Setup.exe`. No uses la rama `main` ni el zip del código.
2. Ábrelo. El instalador sustituye el programa y deja las cuentas. Si avisa que hay un trade abierto, espera y vuelve a abrirlo.
3. `VERSION` tiene que quedar en la etiqueta nueva, sin la `v`.

Si la última release es la misma versión que ya está instalada, no hay actualización.

## Mac

Baja `https://github.com/apriai/Profito-Descargas/releases/latest/download/Profito-Mac.pkg` y ábrelo. Continuar, luego Instalar. Profito queda en Aplicaciones y en el Escritorio. No bajes el zip del código ni uses Terminal para clonar.

## Quitar

Usa **Quitar Profito** en el menú Inicio, o `Desinstalar AI Profit.exe` dentro de `%LOCALAPPDATA%\Profito`. Eso no borra TradingView. Si la persona quiere conservar las cuentas, no borres la carpeta a mano: los datos están ahí.

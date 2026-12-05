# Instalar Profito con un bot de Grok (Windows 10 u 11, 64 bits)

Esta guía instala **la última versión publicada** de Profito con el instalador, no con el zip del código. No fija ningún número de versión: el bot lo averigua al instalar. No usa la rama `main` ni clona el repositorio.

En Windows el archivo es:

`https://github.com/apriai/Profito-Descargas/releases/latest/download/Profito-Setup.exe`

En Mac (Intel y Apple Silicon) el archivo es:

`https://github.com/apriai/Profito-Descargas/releases/latest/download/Profito-Mac.pkg`

El programa queda en tu PC, arranca un servidor solo en tu PC y abre la granja en el navegador. Tus cuentas aparecen después de que **tú** entres en TradingView, Tradovate y Lucid. No se copia la instalación de nadie más.

Detalle, lista de comprobaciones y problemas: [docs/instalacion/](docs/instalacion/).

## Antes de pegar el prompt

1. Windows 10 u 11, procesador de 64 bits. En Mac, usa el `.pkg` de arriba y ábrelo: Continuar e Instalar. No hace falta Terminal.
2. Los instaladores están en un repositorio **público**. El bot averigua la etiqueta en `https://api.github.com/repos/apriai/Profito-Descargas/releases/latest` (campo `tag_name`) y baja el instalador de esa release, sin autenticación. Si la descarga responde 404, el bot se detiene. No pegues un token de GitHub, no uses `git clone` y no bajes el zip del código.
3. TradingView Desktop ya instalado, o lo instalas tú desde la página oficial de TradingView cuando la guía lo pida. No va dentro del instalador.
4. Al abrir **AI Profit**, si TradingView no está conectado con la granja, el acceso lo cierra y lo vuelve a abrir ya conectado, solo y sin preguntar. Eso no cierra posiciones ni stops en el bróker.

Bajar el instalador no es tenerlo instalado. Instalado significa: el instalador terminó, el acceso **AI Profit** está en el Escritorio, `VERSION` es la etiqueta de la última release sin la `v`, y la granja abre en el navegador.

## Prompt para copiar y pegar

Copia desde la línea `Eres el bot` hasta el final del bloque. El bot trabaja en **tu** Windows. No le pidas que use un agente en la nube para instalar esto.

```
Eres el bot de Grok en MI computadora con Windows. Instala Profito (TradingLink) solo con la guía INSTALAR-CON-GROKBOT.md y docs/instalacion/ del propio paquete, si ya lo tienes, o con el instalador público. No uses un agente en la nube.

Reglas:
- Descubre mi Escritorio con [Environment]::GetFolderPath('Desktop'). No uses una ruta de otra persona ni inventes un usuario.
- Averigua la última versión: abre https://api.github.com/repos/apriai/Profito-Descargas/releases/latest y usa su tag_name como etiqueta. Si esa dirección no responde, abre https://github.com/apriai/Profito-Descargas/releases/latest y toma la etiqueta del final de la dirección a la que te lleva (.../releases/tag/<etiqueta>). Baja https://github.com/apriai/Profito-Descargas/releases/latest/download/Profito-Setup.exe. En Mac baja https://github.com/apriai/Profito-Descargas/releases/latest/download/Profito-Mac.pkg. Si responde 404, DETENTE. No pidas ni uses un token de GitHub. No hagas git clone. No bajes el zip del código.
- La única versión de programa es esa etiqueta de la última release. No uses la rama main ni una versión anterior. Después de instalar, el archivo VERSION tiene que ser la etiqueta sin la v. Si no, DETENTE.
- No instales Node en el sistema y no bajes un zip de Node aparte: el instalador ya lo trae. No ejecutes npm ci ni npm install.
- No copies accounts.json, sod.json, negocio.json, real-allowlist.json ni ningún dato de otra PC.
- No crees real-allowlist.json. Sin ese archivo todas las cuentas Lucid se pueden operar, aunque el nombre no empiece por LFE o LFF. Paper y demo siguen siendo paper. No hace falta una lista para probar.
- No ejecutes taskkill. No abras, modifiques ni canceles órdenes. No hagas clic dentro de TradingView.
- No me pidas contraseñas, cookies ni tokens en el chat. Eso se escribe solo en las ventanas de TradingView, Tradovate y Lucid.
- No me pidas confirmación ni me avises por TradingView. Si no está conectado con la granja, el acceso AI Profit lo cierra y lo vuelve a abrir conectado, solo. Antes de actualizar, haz tú, sin preguntarme, la comprobación interna de operación en curso de «Notas técnicas internas» (`docs/instalacion/notas-internas.md`): si hay una operación en curso, espera a que termine. Si el instalador dice que hay un trade abierto, espera y ábrelo otra vez.
- Lo técnico (direcciones locales y números de conexión) está en «Notas técnicas internas» (`docs/instalacion/notas-internas.md`). Úsalo tú, pero nunca me lo digas ni me lo leas. Si algo falla, dímelo con palabras sencillas, por ejemplo «No pude abrir la granja. Cierra y vuelve a abrir AI Profit.»
- Bajar el instalador no es instalar. Solo di «instalado» si el acceso AI Profit está en el Escritorio, VERSION es la etiqueta de la última release sin la v, y la comprobación interna del servidor de «Notas técnicas internas» (`docs/instalacion/notas-internas.md`) pasa.
- La prueba sin órdenes es el botón Demo del panel Negocio en la página. No pulses Comprar ni Vender.
- Al terminar, el acceso del Escritorio se llama AI Profit. Lo crea el instalador. El programa queda en la carpeta local de Profito, no en una carpeta de código.

Pasos: sigue docs/instalacion/pasos.md. Si esa copia nombra otra versión fija, manda la última release.
```

Ese acceso del Escritorio se llama **AI Profit**. Es el mismo programa.

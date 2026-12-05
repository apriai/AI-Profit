# Comprobaciones

Cada línea es un sí o un no. No abras un trade para comprobar.

| Comprobación | Sí | No |
|---|---|---|
| El instalador es el de la última release (`tag_name` de `releases/latest`): `Profito-Setup.exe` en Windows o `Profito-Mac.pkg` en Mac. Si la URL dio 404, el bot se detuvo | Sigue | No está instalado |
| No se bajó el zip del código ni se usó `git clone` | Sigue | Detente y usa el instalador |
| `VERSION` es esa etiqueta sin la `v` | Sigue | No digas instalado |
| El acceso `AI Profit` está en el Escritorio | El día a día es ese doble clic | Vuelve a abrir el instalador |
| La granja abre en el navegador | El servidor local está en marcha | Bajar el instalador no cuenta como instalado |
| TradingView está conectado con la granja | Sigue | La granja abre igual; el bróker se conecta cuando TradingView quede conectado |
| En la granja, la luz de TradingView se enciende después de entrar tú a tu sesión | Tu TradingView está enlazado | No copies cuentas de otra PC |
| En la granja se ven **tus** cuentas después de ese inicio de sesión, y al cerrar y volver a abrir siguen en esta PC | Los datos son de esta PC | No pegues un archivo de cuentas de otra computadora |
| Botón Demo del Negocio, sin pulsar Comprar ni Vender | Prueba sin órdenes | Un trade real no es parte de la instalación |
| No existe `real-allowlist.json` creado por el bot | Las cuentas Lucid no necesitan ese archivo | No lo crees para «probar» |

`archivoCuentas: true` en el comprobador solo dice que el archivo existe. No debe imprimir su contenido.

Las comprobaciones técnicas de cada fila (direcciones locales) están en «Notas técnicas internas» (`docs/instalacion/notas-internas.md`). Son para el bot, no para mostrarlas.

<p align="center">
  <img src="assets/polka.png" width="82" height="82" alt="Polka">
</p>
<h1 align="center">Polka</h1>
<p align="center"><b>Una biblioteca local y gratuita para enlaces, notas y archivos.</b><br>Reúne referencias, conéctalas en un tablero y crea un plan de estudio. No necesitas una cuenta.</p>
<p align="center">
  <a href="https://kuderr.github.io/polka/es.html">Sitio web</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest">Descargar</a> ·
  <a href="docs/GUIDE.md">Guía de uso</a> ·
  <a href="docs/MCP.md">Conectar un agente</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip">Código fuente en ZIP</a>
</p>
<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <b>Español</b> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>
<p align="center">
  <a href="https://github.com/kuderr/polka/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kuderr/polka/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/kuderr/polka/releases"><img alt="Última versión" src="https://img.shields.io/github/v/release/kuderr/polka?label=Polka&color=36735c"></a>
</p>

<img src="site/media/es/board.png" alt="Tablero de iluminación en Unreal Engine con las referencias originales, notas y ejercicios.">

<p align="center">
  <a href="https://kuderr.github.io/polka/features-es.html"><b>Funciones</b></a> · Vídeos con la interfaz en español<br>
  <a href="https://kuderr.github.io/polka/server-es.html"><b>Ejecutar en un servidor</b></a> · Linux, systemd y un túnel SSH
</p>

La aplicación, la extensión del navegador y el [sitio web](https://kuderr.github.io/polka/es.html) están disponibles en ocho idiomas. Elige el idioma de la aplicación en **Ajustes → General → Idioma**. El sitio web usa el idioma del navegador hasta que elijas otro. Para volver a la selección automática, elige **Idioma del sistema**.

## Empieza con el ejemplo

1. En una biblioteca vacía, elige **Probar con un ejemplo de Unreal Engine**. Verás seis tarjetas y un plan de tres pasos en **Para hoy**.
2. Pega varios enlaces a la vez. Polka detecta los duplicados y carga en segundo plano los títulos y las vistas previas disponibles.
3. Selecciona varias tarjetas y haz clic en **Al tablero**. Pulsa `N` para añadir una nota adhesiva, `C` para conectar dos bloques y `Shift+1` para ver el tablero completo.
4. Vuelve al estante y arrastra una tarjeta a la lista **Para hoy** del panel de proyectos. La próxima vez que abras la lista, continuarás por el primer paso pendiente.

Para copiar la carpeta de un curso, elige [**Añadir → Carpeta**](docs/FOLDER_IMPORT.md). Marca los archivos en el árbol y revisa la selección en **Mapa**. En **Archivos omitidos** verás los duplicados y los demás motivos de exclusión.

Haz clic con el botón derecho en una carpeta, una selección de tarjetas, un paso de la lista o un elemento del tablero para ver las acciones disponibles. También puedes enfocar un elemento con el teclado y pulsar `Shift+F10`. Haz clic con el botón derecho en un espacio vacío para pegar un enlace en el estante o colocar una nota adhesiva en el tablero.

[Configurar la sincronización por carpeta](https://kuderr.github.io/polka/es.html#sync) · [Conectar un agente](https://kuderr.github.io/polka/es.html#connect) · [Comparar tiempos de respuesta en bibliotecas de 10 000 a 100 000 tarjetas](https://kuderr.github.io/polka/es.html#speed)

## Instalación

Si trabajas en un solo equipo, basta con la aplicación de escritorio. Incluye la biblioteca, la interfaz web y el servidor MCP.

Por defecto, la aplicación de escritorio comprueba los cambios a diario y conserva un día de [copias de seguridad](docs/BACKUPS.md). Puedes compartir tarjetas o un tablero en [un archivo `.polka`](docs/EXCHANGE.md).

| Plataforma | Descarga |
| --- | --- |
| Windows x64 · WebView2 | [EXE portátil](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [Instalador](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple Silicon e Intel | [DMG universal](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [Paquete DEB](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome y Edge | [Extensión en ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) |
| Alojamiento propio | [Servidor opcional para las tres plataformas](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) |
| Código fuente | [ZIP de la versión publicada](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [Rama principal actual](https://github.com/kuderr/polka/archive/refs/heads/main.zip) |

Los ejecutables de Windows no están firmados y la aplicación para macOS no cuenta con la certificación de Apple. Es posible que el sistema bloquee la ejecución. Verifica la descarga con las [sumas de comprobación SHA-256](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt). En Debian, ejecuta `sudo apt install ./Polka-linux-amd64.deb` desde la carpeta de descarga.

Para abrir la biblioteca de escritorio en el navegador, ve a **Ajustes → Biblioteca → Abrir sitio web**. Los elementos que añadas desde la extensión o por MCP aparecerán automáticamente en la ventana abierta. GitHub Pages solo aloja el sitio web público de Polka.

## Organiza tus fuentes

| Estante | Lista de estudio |
| --- | --- |
| ![Proyecto con carpetas y seis tarjetas de referencia](site/media/es/cards.png) | ![Lección de iluminación y tres pasos para hoy](site/media/es/study.png) |
| Arrastra las tarjetas a las carpetas, cambia su posición u ordénalas por fecha. | Cambia el orden de los pasos y márcalos a medida que los completes. |

Puedes elegir en cada carpeta si quieres ver los elementos de sus subcarpetas. La **Galería** muestra las imágenes sin recortarlas. Previsualiza notas en Markdown con tareas y enlaces. Selecciona una tarjeta del tablero y elige **Enfocar → Todos los elementos conectados** para ver la cadena completa. Registra el progreso en el tablero o en una lista de estudio.

- Pulsa **+** junto a [**Colecciones inteligentes**](docs/GUIDE.md#smart-collections) en la barra lateral. Filtra por carpeta, etiquetas, tipo o fecha. Los nuevos resultados aparecerán automáticamente.
- Haz clic en la [vista previa del documento](docs/PREVIEW.md#document-thumbnails) en la tarjeta para abrir el lector. Pulsa `Z` para ver el contenido a pantalla completa. En la tarjeta, `I` muestra u oculta el panel de información.
- Abre **Dónde se usa** en el menú de una tarjeta para ir a su carpeta, al paso correspondiente de la lista o a su posición en un tablero.
- **Copiar como Markdown** en el menú de una carpeta o lista copia los títulos y enlaces. Las listas de estudio incluyen casillas que indican el progreso. De las notas y los archivos solo se copia el título. Pulsa `Shift+M` para copiar las tarjetas seleccionadas.
- Abre **Captura rápida** con `Ctrl+Shift+Space` desde cualquier aplicación mientras Polka esté en marcha. Para reunir varios enlaces, activa la captura del portapapeles durante cinco minutos. Revisa los enlaces antes de guardarlos.
- Elige [**Ventana de referencia**](docs/REFERENCE.md) en el menú de la aplicación de escritorio para mantener el tablero en primer plano. Si el atajo está disponible, pulsa `⌥⇧R` en Mac o `Alt+Shift+R` en Windows y Linux para mostrar u ocultar la ventana. Elige **Desbloquear tablero** para mover tarjetas y añadir imágenes arrastrándolas.
- Abre la **Búsqueda** con `Ctrl+K`. Usa `Ctrl+B` para mostrar u ocultar el panel lateral. En la aplicación de escritorio, usa de `Ctrl+1` a `Ctrl+8` para ir a una pestaña por su posición y `Ctrl+9` para ir a la última. Pulsa `Alt+1` para abrir el estante, `Alt+2` para la galería, `Alt+3` para la lista y `Alt+4` para el tablero. En macOS, usa `⌘` en lugar de `Ctrl` y `⌥` en lugar de `Alt`. Personaliza los atajos de las vistas en **Ajustes → Atajos de teclado**.
- En **Ajustes → General → Tema**, elige **Claro** u **Oscuro**. Con **Del sistema**, Polka se adapta a la apariencia del dispositivo.

### Chrome y Edge

[Conecta la extensión descomprimida](https://kuderr.github.io/polka/es.html#clipper). Abre Polka en este equipo y pulsa Conectar en la extensión. Confirma la conexión en Polka si coinciden los seis dígitos.

**Atajos predeterminados** · `Alt+Shift+H` guardar la página o las pestañas seleccionadas · `Alt+Shift+J` guardar con etiquetas · `Alt+Shift+K` guardar con captura · `Alt+Shift+L` guardar el momento actual del vídeo.

En Mac, usa `Option` en lugar de `Alt`.

## Conecta un agente

En la aplicación de escritorio, abre **Ajustes → Agentes · MCP** y elige tu agente en la lista. Verás dos bloques, cada uno con un icono para copiar el contenido.

- Para configurar la conexión manualmente, copia el texto de **Comando de conexión** y ejecútalo en una terminal. Si el bloque contiene una configuración, incorpórala a los ajustes del cliente.
- Si prefieres que el agente configure la conexión, copia las **Instrucciones para el agente** y envíaselas en el chat.

Una vez establecida la conexión, prueba a pedirle un plan de estudio.

> Busca tres referencias sobre iluminación en Unreal Engine que haya guardado en Polka. Propón un ejercicio práctico para cada una. Enséñame el plan antes de guardarlo.

De forma predeterminada, los agentes pueden leer y añadir elementos. Para mover tarjetas a la papelera se necesita **Acceso total**. MCP no permite vaciar la papelera. Los clientes compatibles ofrecen las plantillas `today`, `sources`, `study` y `board`. Consulta la [pantalla de conexión](site/media/es/preferences.png) o los [ejemplos para Codex, Claude Code, Cursor y otros clientes](docs/MCP.md).

### Servidor MCP independiente (opcional)

Ejecuta uno de estos comandos en el equipo que contiene la biblioteca. El script comprueba la suma SHA-256 del archivo ZIP e instala solo el servidor. La configuración del cliente queda intacta.

**Windows x64 · PowerShell 5.1+**

```powershell
& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p } finally { [IO.File]::Delete($p) } }
```

**macOS · Linux x86_64**

```sh
curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh
```

Usa la ruta que aparece en la terminal con el argumento `--mcp`. Para registrar el servidor en Codex, usa `-Client codex` o `--client codex`. [Primer inicio y ejemplos](docs/MCP.md#standalone-installation).

## Tus datos

Polka guarda la biblioteca en tu equipo. Si activas las vistas previas de enlaces, Polka consulta sitios web públicos. Un agente puede enviar el texto que lea al proveedor de su modelo.

- **Para sincronizar sin servidor**, abre **Ajustes → Biblioteca → Elegir carpeta** en ambos equipos. Elige una carpeta local de iCloud Drive, OneDrive, Dropbox o un servicio similar. Espera a que termine la subida desde el primer equipo antes de elegir la misma carpeta en el segundo. Polka guarda allí los archivos y el catálogo de la biblioteca. La aplicación del servicio en la nube se encarga de transferirlos. Cada equipo mantiene su propia base de datos SQLite local. Trabaja en un solo equipo a la vez. Si hay un conflicto, Polka conserva ambas versiones y te pide que elijas una. La carpeta no está cifrada. [Configuración de la carpeta y recuperación de datos](docs/FOLDERS.md).
- **Para una transferencia puntual**, usa **Ajustes → Copia de seguridad → Guardar ZIP**. Importa el archivo en una biblioteca vacía, por ejemplo, en un Mac nuevo. Guarda el ZIP en un lugar seguro porque contiene tus materiales sin cifrar.
- **Para compartir una sola base de datos entre varios dispositivos**, puedes [ejecutar Polka en un servidor Linux](docs/SERVER.md) y conectarte por un túnel SSH o por HTTPS en una red privada. En la aplicación de escritorio, abre **Ajustes → Biblioteca → Conectar a otra biblioteca**.

## Desarrollo

Instala Node.js 24.13 o posterior, Rust y las [dependencias necesarias para Tauri 2](https://v2.tauri.app/start/prerequisites/). Si solo compilas el servidor, puedes prescindir de las bibliotecas del entorno gráfico.

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
```

Desde el directorio del proyecto, compila el servidor independiente y ejecuta las pruebas.

```sh
npm run server
npm test
npm run test:browser
npm run test:load
```

Para las pruebas en el navegador, instala Chrome o ejecuta `npm exec -- playwright-core install chromium --no-shell` y define `CHROME_CHANNEL=chromium`. La aplicación de escritorio utiliza Tauri 2. React y shadcn/ui se encargan de la interfaz. El código en Rust gestiona SQLite, el servidor HTTP local y MCP.

[Guía de compilación](docs/GUIDE.md#development) · [Pruebas y rendimiento](docs/STATUS.md) · [Sitio web y publicaciones](docs/PUBLISHING.md) · [Historial de cambios](CHANGELOG.md) · [Avisos de terceros](docs/THIRD_PARTY.txt)

## Licencia

Polka se distribuye bajo la [licencia MIT](LICENSE). Al distribuir copias del software o partes sustanciales de él, conserva los avisos de derechos de autor y de permiso. Los componentes de terceros mantienen sus propias licencias.

// Localized setup notes and benchmark labels, rendered into each static page.
export const guide = {
  ru: {
    storage: {
      nav: 'Данные',
      title: 'Где хранятся данные',
      lead: 'Polka работает без аккаунта и интернета. По умолчанию карточки, заметки и вложения хранятся на компьютере. Если включены превью, Polka запрашивает обложки у сайтов.',
      modes: ['На диске', 'Облачная папка', 'Свой сервер'],
      paths: ['Этот компьютер', 'Твоя папка', 'Второй компьютер', 'Сервер Linux'],
      host: 'Как запустить Polka на своём сервере',
      access:
        'Установи Polka на Linux одной командой. На каждом компьютере открой SSH-туннель и введи ключ из файла access.key. Ключ даёт полный доступ к библиотеке.',
      remote:
        'Библиотека хранится на твоём сервере. Открой её в приложении или браузере с нескольких устройств одновременно. Домашний компьютер можно выключить.',
      local:
        'Выбери любую папку для копии библиотеки. Polka будет обновлять её после изменений. Рабочая база остаётся на компьютере.',
      cloud:
        'Выбери папку iCloud Drive, OneDrive или Dropbox. Пока Polka запущена, она обновляет содержимое папки и подхватывает изменения. Файлы между компьютерами переносит твой облачный клиент.',
      how: 'Как настроить синхронизацию',
      steps: [
        'Сохрани отдельный ZIP в разделе «Настройки → Резервная копия».',
        'Открой «Настройки → Библиотека → Папка с данными». Выбери папку в облаке. Внутри появится каталог Polka.',
        'Дождись передачи файлов. На втором компьютере сделай их доступными офлайн и выбери ту же родительскую папку.',
      ],
      safety:
        'Работай на устройствах по очереди. Если обе копии изменились, Polka предложит выбрать версию, а остальные сохранит в ZIP. Содержимое папки и архивы не зашифрованы.',
      zip: 'Как перенести библиотеку через ZIP',
      zipInfo:
        'В «Настройках» открой «Резервная копия» и сохрани ZIP. Перенеси его на другой компьютер и импортируй в пустую библиотеку в том же разделе. Доски, списки, прогресс и вложения останутся с тобой.',
    },
    speed: {
      title: 'Скорость на большой полке',
      lead: 'Polka {version} на {cpu}. Для каждого размера библиотеки показана медиана пяти замеров.',
      label: 'Карточек в библиотеке',
      metrics: ['Открытие библиотеки', 'Поиск по библиотеке', 'Добавление заметки'],
      ms: 'мс',
      scale: 'На каждом графике своя шкала от нуля до наибольшего времени для этой операции.',
      method: 'Условия теста и замеры для ZIP',
      notes: [
        'Браузер и локальный сервер уже работали. Мы использовали тестовые карточки, отключили загрузку обложек и включили настройку «Уменьшение движения».',
        'Измеряли время до появления первой карточки, результата поиска или вставленной заметки. Каждый замер включает ещё два кадра браузера. На твоём компьютере время может отличаться.',
      ],
      archive:
        'Затем мы добавили ещё {added} карточек, скачали ZIP без вложений и восстановили его в пустой библиотеке.',
      columns: ['Карточек', 'Скачивание', 'Восстановление'],
      test: 'Код теста',
    },
    connect: [
      'Клиент запускает Polka с флагом --mcp на этом компьютере и общается с ней через stdio. Polka подставляет путь к программе, поэтому HTTP-адрес и путь к базе данных не нужны.',
      'Отправь промпт агенту на этом компьютере. В новом чате спроси «Сколько у меня материалов в Polka?»',
    ],
    guide: {
      title: 'Первые шаги',
      install: [
        'Запусти установщик Polka-Setup.exe. Портативная версия — Polka.exe. Нужен WebView2.',
        'Открой DMG и перетащи Polka.app в папку «Программы».',
        'В папке с пакетом выполни sudo apt install ./Polka-linux-amd64.deb',
      ],
      start: 'Первая подборка',
      begin:
        'Создай проект через «…» и вставь несколько ссылок с новой строки. Выдели карточки и добавь их в «На сегодня» или отправь на доску. Действия с папкой и карточками доступны по правому клику.',
      extension: 'Расширение для браузера',
      steps: [
        'Распакуй ZIP расширения. В chrome://extensions или edge://extensions включи режим разработчика и загрузи распакованную папку с manifest.json.',
        'В Polka открой «Настройки → Расширение», скопируй подключение и вставь его в параметры расширения. Нажми «Подключить».',
      ],
      server: 'Нужен ли сервер?',
      web: 'Веб-версия уже встроена в приложение. Выбери «Настройки → Библиотека → Открыть сайт». По одноразовой ссылке откроется та же библиотека. Для доступа с нескольких устройств можно запустить Polka на своём сервере с Linux.',
    },
  },
  en: {
    storage: {
      nav: 'Storage',
      title: 'Where to keep your library',
      lead: 'Polka works offline without an account. Cards, notes and attachments stay on your computer. When link previews are on, Polka contacts the site to fetch a cover image.',
      modes: ['On disk', 'Cloud folder', 'Own server'],
      paths: ['This computer', 'Your folder', 'Second computer', 'Linux server'],
      host: 'How to run Polka on your own server',
      access:
        'Install Polka on Linux with one command. Open an SSH tunnel on each computer and sign in with the key from access.key. The key grants full access to the library.',
      remote:
        'Your library lives on your server. Open it in the app or a browser on several devices at once, even when your home computer is off.',
      local:
        'Choose any folder for a copy of your library. Polka updates the copy after each change. The working database stays on your computer.',
      cloud:
        'Choose a folder in iCloud Drive, OneDrive or Dropbox. While Polka is running, it saves changes to the folder and picks up new ones. Your cloud app transfers the files between computers.',
      how: 'Set up sync',
      steps: [
        'Save a separate ZIP file under Settings → Backup.',
        'Go to Settings → Library → Library folder. Choose a cloud folder. A subfolder named Polka will appear inside.',
        'Wait for the transfer to finish. On the second computer, make the files available offline and select the same parent folder.',
      ],
      safety:
        'Use one computer at a time. If both copies change, Polka asks you to pick a version and saves the others as ZIP files. The folder contents and ZIP files are unencrypted.',
      zip: 'One-time transfer',
      zipInfo:
        'Open Settings → Backup and save a ZIP file. Transfer it to the other computer and import it into an empty library under Backup. Your boards, lists, progress and attachments go with you.',
    },
    speed: {
      title: 'Speed with large libraries',
      lead: 'Polka {version} on {cpu}. Each time is the median of five runs per library size.',
      label: 'Cards in the library',
      metrics: ['Opening the library', 'Search to results', 'Paste to visible note'],
      ms: 'ms',
      scale: 'Each chart runs from zero to the longest median time for that action.',
      method: 'Test setup and ZIP timings',
      notes: [
        'The browser and local server were already running. We used synthetic cards with cover loading off and reduced motion on.',
        'We timed the first visible card, search result and pasted note. Each measurement includes two more browser frames. Times may vary on your computer.',
      ],
      archive:
        'We then added {added} cards, downloaded a ZIP without attachments and restored it into an empty library.',
      columns: ['Cards in ZIP', 'Download', 'Restore'],
      test: 'Test code',
    },
    connect: [
      'The client starts Polka locally with --mcp and communicates with it over stdio. Polka fills in the path to the app, so you don’t need an HTTP URL or a database path.',
      'Send the prompt to an agent on this computer. In a new chat, ask “How many items are in my Polka library?”',
    ],
    guide: {
      title: 'Getting started',
      install: [
        'Run Polka-Setup.exe to install Polka. Polka.exe is portable. Both require WebView2.',
        'Open the DMG and drag Polka.app into Applications.',
        'In the package folder, run sudo apt install ./Polka-linux-amd64.deb',
      ],
      start: 'Your first collection',
      begin:
        'Create a project from the “…” menu and paste a few links, one per line. Select the cards and add them to Today or send them to a board. Right-click a folder or card for more actions.',
      extension: 'Browser extension',
      steps: [
        'Extract the extension ZIP file. Go to chrome://extensions or edge://extensions, turn on developer mode and load the unpacked folder containing manifest.json.',
        'In Polka, open Settings → Extension. Click Copy connection, paste the details into the extension options and click Connect.',
      ],
      server: 'Do I need a server?',
      web: 'The desktop app includes the web version. Choose Settings → Library → Open in browser to open the same library with a one-time sign-in link. For access from multiple devices, you can run Polka on a Linux server.',
    },
  },
  es: {
    storage: {
      nav: 'Datos',
      title: 'Dónde guardar tu biblioteca',
      lead: 'Polka funciona sin cuenta ni conexión a internet. Las tarjetas, notas y archivos adjuntos se guardan en tu equipo. Con las vistas previas activadas, Polka accede al sitio del enlace para obtener la portada.',
      modes: ['En disco', 'Carpeta en la nube', 'Servidor propio'],
      paths: ['Este equipo', 'Tu carpeta', 'Segundo equipo', 'Servidor Linux'],
      host: 'Cómo ejecutar Polka en tu propio servidor',
      access:
        'Instala Polka en Linux con un solo comando. Abre un túnel SSH en cada equipo e inicia sesión con la clave de access.key. La clave da acceso completo a la biblioteca.',
      remote:
        'La biblioteca se guarda en tu servidor. Puedes abrirla en la aplicación o en el navegador desde varios dispositivos a la vez, incluso si tu equipo de casa está apagado.',
      local:
        'Elige cualquier carpeta para guardar una copia de tu biblioteca. Polka la actualiza después de cada cambio. La base de datos de trabajo se queda en tu equipo.',
      cloud:
        'Elige una carpeta de iCloud Drive, OneDrive o Dropbox. Mientras está abierta, Polka guarda los cambios en la carpeta y recoge los que llegan. La aplicación de tu servicio en la nube transfiere los archivos entre equipos.',
      how: 'Configurar la sincronización',
      steps: [
        'Guarda un ZIP aparte en Ajustes → Copia de seguridad.',
        'Abre Ajustes → Biblioteca → Carpeta de datos. Elige una carpeta en la nube. Dentro se creará una carpeta llamada Polka.',
        'Espera a que termine la transferencia. En el otro equipo, habilita el acceso sin conexión a los archivos y elige la misma carpeta principal.',
      ],
      safety:
        'Usa un equipo a la vez. Si cambian ambas copias, Polka te pedirá que elijas una versión y guardará las demás en archivos ZIP. El contenido de la carpeta y los ZIP se guardan sin cifrar.',
      zip: 'Transferencia única',
      zipInfo:
        'En Ajustes → Copia de seguridad, guarda un ZIP. Pásalo al otro equipo e impórtalo en una biblioteca vacía desde la misma sección. Conservarás los tableros, las listas, tu progreso y los archivos adjuntos.',
    },
    speed: {
      title: 'Velocidad con bibliotecas grandes',
      lead: 'Polka {version} en {cpu}. Cada tiempo es la mediana de cinco pruebas por tamaño de biblioteca.',
      label: 'Tarjetas en la biblioteca',
      metrics: ['Abrir la biblioteca', 'De buscar a ver resultados', 'De pegar a ver la nota'],
      ms: 'ms',
      scale: 'Cada gráfico va de cero a la mediana más alta de esa acción.',
      method: 'Condiciones de la prueba y tiempos del ZIP',
      notes: [
        'El navegador y el servidor local ya estaban en marcha. Usamos tarjetas de prueba, desactivamos la carga de portadas y activamos el movimiento reducido.',
        'Medimos cuánto tarda en aparecer la primera tarjeta, el resultado de búsqueda o la nota pegada. Cada medición incluye dos fotogramas más del navegador. Los tiempos pueden variar en tu equipo.',
      ],
      archive:
        'Después añadimos {added} tarjetas, descargamos un ZIP sin adjuntos y lo restauramos en una biblioteca vacía.',
      columns: ['Tarjetas en el ZIP', 'Descarga', 'Restauración'],
      test: 'Código de la prueba',
    },
    connect: [
      'El cliente inicia Polka en tu equipo con --mcp y se comunica con la aplicación por stdio. Polka incluye la ruta del programa, así que no necesitas una URL HTTP ni la ruta de la base de datos.',
      'Envía las instrucciones al agente de este equipo. En un chat nuevo, pregunta «¿Cuántos materiales tengo en Polka?».',
    ],
    guide: {
      title: 'Primeros pasos',
      install: [
        'Ejecuta Polka-Setup.exe para instalar Polka. Polka.exe es la versión portátil. Ambas requieren WebView2.',
        'Abre el DMG y arrastra Polka.app a Aplicaciones.',
        'En la carpeta del paquete, ejecuta sudo apt install ./Polka-linux-amd64.deb',
      ],
      start: 'Tu primera colección',
      begin:
        'Crea un proyecto desde el menú «…» y pega varios enlaces, uno por línea. Selecciona las tarjetas y añádelas a «Para hoy» o envíalas a un tablero. Haz clic derecho en una carpeta o tarjeta para ver sus opciones.',
      extension: 'Extensión del navegador',
      steps: [
        'Descomprime el ZIP de la extensión. En chrome://extensions o edge://extensions, activa el modo de desarrollador y carga la carpeta descomprimida que contiene manifest.json.',
        'En Polka, abre Ajustes → Extensión. Pulsa «Copiar datos de conexión», pega los datos en las opciones de la extensión y pulsa «Conectar».',
      ],
      server: '¿Necesito un servidor?',
      web: 'La aplicación de escritorio incluye la versión web. Elige Ajustes → Biblioteca → Abrir sitio web para acceder a la misma biblioteca con un enlace de un solo uso. Para acceder desde varios dispositivos, puedes ejecutar Polka en un servidor Linux.',
    },
  },
  'pt-BR': {
    storage: {
      nav: 'Dados',
      title: 'Onde guardar sua biblioteca',
      lead: 'O Polka funciona sem conta e sem internet. Cartões, notas e anexos ficam no computador. Com as prévias de links ativadas, o Polka acessa o site para buscar a capa.',
      modes: ['No disco', 'Pasta na nuvem', 'Servidor próprio'],
      paths: ['Este computador', 'Sua pasta', 'Outro computador', 'Servidor Linux'],
      host: 'Como rodar o Polka no seu servidor',
      access:
        'Instale o Polka no Linux com um único comando. Abra um túnel SSH em cada computador e entre com a chave do arquivo access.key. Ela dá acesso total à biblioteca.',
      remote:
        'A biblioteca fica no seu servidor. Você pode abri-la no aplicativo ou no navegador em vários dispositivos ao mesmo tempo, mesmo com o computador de casa desligado.',
      local:
        'Escolha qualquer pasta para guardar uma cópia da biblioteca. O Polka atualiza a cópia a cada alteração. O banco de dados em uso fica no computador.',
      cloud:
        'Escolha uma pasta do iCloud Drive, OneDrive ou Dropbox. Enquanto estiver aberto, o Polka salva as alterações na pasta e aplica as que chegam. O aplicativo do serviço de nuvem transfere os arquivos entre os computadores.',
      how: 'Como configurar a sincronização',
      steps: [
        'Salve um ZIP separado em Configurações → Backup.',
        'Abra Configurações → Biblioteca → Pasta de dados. Escolha uma pasta na nuvem. Nela será criada uma subpasta chamada Polka.',
        'Aguarde a transferência. No outro computador, deixe os arquivos disponíveis offline e selecione a mesma pasta acima da pasta Polka.',
      ],
      safety:
        'Use um computador por vez. Se as duas cópias mudarem, o Polka pedirá que você escolha uma versão e salvará as demais em arquivos ZIP. O conteúdo da pasta e os arquivos ZIP ficam sem criptografia.',
      zip: 'Transferência única',
      zipInfo:
        'Em Configurações → Backup, salve um ZIP. Transfira o arquivo para o outro computador e importe-o para uma biblioteca vazia na mesma seção. Você mantém seus quadros, listas, progresso e anexos.',
    },
    speed: {
      title: 'Desempenho em bibliotecas grandes',
      lead: 'Polka {version} com {cpu}. Cada tempo é a mediana de cinco testes por tamanho de biblioteca.',
      label: 'Cartões na biblioteca',
      metrics: ['Abrir a biblioteca', 'Da busca ao resultado', 'Da colagem à exibição da nota'],
      ms: 'ms',
      scale: 'Cada gráfico vai de zero à maior mediana daquela ação.',
      method: 'Condições do teste e tempos do ZIP',
      notes: [
        'O navegador e o servidor local já estavam em execução. Usamos cartões de teste, desativamos o carregamento de capas e ativamos a redução de movimento.',
        'Medimos o tempo até aparecer o primeiro cartão, o resultado da busca ou a nota colada. Cada medição inclui mais dois quadros do navegador. Os tempos podem variar no seu computador.',
      ],
      archive:
        'Depois adicionamos mais {added} cartões, baixamos um ZIP sem anexos e restauramos o arquivo em uma biblioteca vazia.',
      columns: ['Cartões no ZIP', 'Download', 'Restauração'],
      test: 'Código do teste',
    },
    connect: [
      'O cliente inicia o Polka no seu computador com --mcp e se comunica com ele via stdio. O Polka preenche o caminho do aplicativo, então você não precisa de uma URL HTTP nem do caminho do banco de dados.',
      'Envie as instruções ao agente neste computador. Em uma nova conversa, pergunte “Quantos materiais tenho no Polka?”',
    ],
    guide: {
      title: 'Primeiros passos',
      install: [
        'Execute Polka-Setup.exe para instalar o Polka. Polka.exe é a versão portátil. Ambas exigem WebView2.',
        'Abra o DMG e arraste Polka.app para a pasta Aplicativos.',
        'Na pasta do pacote, execute sudo apt install ./Polka-linux-amd64.deb',
      ],
      start: 'Sua primeira coleção',
      begin:
        'Crie um projeto pelo menu “…” e cole vários links, um por linha. Selecione os cartões e adicione-os a “Para hoje” ou envie-os para um quadro. Clique com o botão direito em uma pasta ou cartão para ver as opções.',
      extension: 'Extensão do navegador',
      steps: [
        'Descompacte o ZIP da extensão. Em chrome://extensions ou edge://extensions, ative o modo do desenvolvedor e carregue a pasta descompactada que contém manifest.json.',
        'No Polka, abra Configurações → Extensão. Clique em “Copiar dados de conexão”, cole os dados nas opções da extensão e clique em “Conectar”.',
      ],
      server: 'Preciso de um servidor?',
      web: 'O aplicativo já inclui a versão web. Acesse Configurações → Biblioteca → Abrir site para entrar na mesma biblioteca com um link de uso único. Para acessar de vários dispositivos, você pode executar o Polka em um servidor Linux.',
    },
  },
  de: {
    storage: {
      nav: 'Daten',
      title: 'Wo deine Bibliothek liegt',
      lead: 'Polka funktioniert offline und ohne Konto. Karten, Notizen und Anhänge bleiben auf deinem Rechner. Bei aktivierter Linkvorschau ruft Polka das Titelbild von der verlinkten Website ab.',
      modes: ['Lokal', 'Cloud-Ordner', 'Eigener Server'],
      paths: ['Dieser Rechner', 'Dein Ordner', 'Zweiter Rechner', 'Linux-Server'],
      host: 'Polka auf dem eigenen Server starten',
      access:
        'Installiere Polka unter Linux mit einem Befehl. Öffne auf jedem Rechner einen SSH-Tunnel und melde dich mit dem Schlüssel aus access.key an. Er gewährt vollen Zugriff auf die Bibliothek.',
      remote:
        'Deine Bibliothek liegt auf deinem Server. Du kannst sie auf mehreren Geräten gleichzeitig in der App oder im Browser öffnen, auch wenn dein Rechner zu Hause ausgeschaltet ist.',
      local:
        'Wähle einen beliebigen Ordner für eine Kopie deiner Bibliothek. Polka aktualisiert sie nach jeder Änderung. Die aktive Datenbank bleibt auf deinem Rechner.',
      cloud:
        'Wähle einen Ordner in iCloud Drive, OneDrive oder Dropbox. Solange die App läuft, speichert Polka dort Änderungen und übernimmt neue von anderen Geräten. Deine Cloud-App überträgt die Dateien zwischen den Rechnern.',
      how: 'Synchronisierung einrichten',
      steps: [
        'Speichere unter Einstellungen → Sicherung eine separate ZIP-Datei.',
        'Öffne Einstellungen → Bibliothek → Datenordner. Wähle einen Cloud-Ordner. Darin entsteht der Unterordner Polka.',
        'Warte das Ende der Übertragung ab. Stelle die Dateien auf dem zweiten Rechner offline bereit und wähle denselben übergeordneten Ordner.',
      ],
      safety:
        'Arbeite jeweils an einem Rechner. Ändern sich beide Kopien, lässt Polka dich eine Version auswählen und sichert die übrigen als ZIP-Dateien. Der Ordnerinhalt und die ZIP-Dateien sind unverschlüsselt.',
      zip: 'Bibliothek einmalig übertragen',
      zipInfo:
        'Speichere unter Einstellungen → Sicherung eine ZIP-Datei. Übertrage sie auf den anderen Rechner und importiere sie dort im selben Bereich in eine leere Bibliothek. Boards, Listen, Fortschritt und Anhänge bleiben erhalten.',
    },
    speed: {
      title: 'Tempo bei großen Bibliotheken',
      lead: 'Polka {version} auf einem {cpu}. Jede Zeit ist der Median aus fünf Messungen pro Bibliotheksgröße.',
      label: 'Karten in der Bibliothek',
      metrics: ['Bibliothek öffnen', 'Von der Suche zum Ergebnis', 'Vom Einfügen zur sichtbaren Notiz'],
      ms: 'ms',
      scale: 'Jedes Diagramm reicht von null bis zum höchsten Median für diesen Vorgang.',
      method: 'Testbedingungen und Zeiten für ZIP-Dateien',
      notes: [
        'Browser und lokaler Server liefen bereits. Wir verwendeten Testkarten, deaktivierten das Laden der Titelbilder und aktivierten die Einstellung für reduzierte Bewegung.',
        'Wir haben gemessen, wie lange es dauert, bis die erste Karte, das Suchergebnis oder die eingefügte Notiz erscheint. Jede Messung umfasst zwei weitere Browserframes. Auf deinem Rechner können die Zeiten abweichen.',
      ],
      archive:
        'Anschließend haben wir {added} weitere Karten hinzugefügt, eine ZIP-Datei ohne Anhänge heruntergeladen und sie in einer leeren Bibliothek wiederhergestellt.',
      columns: ['Karten im ZIP', 'Download', 'Wiederherstellung'],
      test: 'Testcode',
    },
    connect: [
      'Der Client startet Polka lokal mit --mcp und kommuniziert über stdio mit der App. Polka trägt den Programmpfad ein, daher brauchst du weder eine HTTP-URL noch den Pfad zur Datenbank.',
      'Sende den Prompt an den Agenten auf diesem Computer. Frage in einem neuen Chat „Wie viele Einträge habe ich in Polka?“',
    ],
    guide: {
      title: 'Erste Schritte',
      install: [
        'Starte Polka-Setup.exe zur Installation. Polka.exe ist die portable Version. Beide benötigen WebView2.',
        'Öffne die DMG-Datei und ziehe Polka.app in den Ordner „Programme“.',
        'Führe im Paketordner sudo apt install ./Polka-linux-amd64.deb aus.',
      ],
      start: 'Deine erste Sammlung',
      begin:
        'Erstelle über das Menü „…“ ein Projekt und füge mehrere Links ein, einen pro Zeile. Wähle die Karten aus und füge sie zu „Heute“ hinzu oder schicke sie auf ein Board. Ein Rechtsklick auf einen Ordner oder eine Karte zeigt die verfügbaren Aktionen.',
      extension: 'Browsererweiterung',
      steps: [
        'Entpacke die ZIP-Datei der Erweiterung. Aktiviere unter chrome://extensions oder edge://extensions den Entwicklermodus und lade den entpackten Ordner mit der Datei manifest.json.',
        'Öffne in Polka Einstellungen → Erweiterung. Klicke auf „Verbindungsdaten kopieren“, füge die Daten in den Optionen der Erweiterung ein und klicke auf „Verbinden“.',
      ],
      server: 'Brauche ich einen Server?',
      web: 'Die Desktop-App enthält die Webversion. Unter Einstellungen → Bibliothek → Website öffnen gelangst du über einen Einmallink zur selben Bibliothek. Für den Zugriff von mehreren Geräten kannst du Polka auf einem Linux-Server ausführen.',
    },
  },
  fr: {
    storage: {
      nav: 'Données',
      title: 'Où garder votre bibliothèque',
      lead: 'Polka fonctionne hors ligne et sans compte. Fiches, notes et pièces jointes restent sur votre ordinateur. Si les aperçus des liens sont activés, Polka contacte le site pour récupérer la couverture.',
      modes: ['En local', 'Dossier cloud', 'Votre serveur'],
      paths: ['Cet ordinateur', 'Votre dossier', 'Autre ordinateur', 'Serveur Linux'],
      host: 'Comment lancer Polka sur votre serveur',
      access:
        'Installez Polka sous Linux en une commande. Ouvrez un tunnel SSH sur chaque ordinateur et connectez-vous avec la clé du fichier access.key. Elle donne un accès complet à la bibliothèque.',
      remote:
        'Votre bibliothèque reste sur votre serveur. Ouvrez-la dans l’application ou le navigateur sur plusieurs appareils en même temps, même si votre ordinateur à la maison est éteint.',
      local:
        'Choisissez un dossier pour la copie de votre bibliothèque. Polka la met à jour à chaque modification. La base active reste sur votre ordinateur.',
      cloud:
        'Choisissez un dossier dans iCloud Drive, OneDrive ou Dropbox. Tant que l’application est ouverte, Polka y enregistre vos modifications et récupère celles des autres appareils. Votre service cloud transfère les fichiers entre les ordinateurs.',
      how: 'Configurer la synchronisation',
      steps: [
        'Enregistrez un fichier ZIP à part dans Réglages → Sauvegarde.',
        'Ouvrez Réglages → Bibliothèque → Dossier de données. Choisissez un dossier dans le cloud. Polka y crée un sous-dossier nommé Polka.',
        'Attendez la fin du transfert. Sur le second ordinateur, rendez les fichiers disponibles hors ligne et choisissez le même dossier parent.',
      ],
      safety:
        'Utilisez un seul ordinateur à la fois. Si les deux copies changent, Polka vous invite à choisir une version et enregistre les autres au format ZIP. Le contenu du dossier et les archives ZIP ne sont pas chiffrés.',
      zip: 'Transfert ponctuel',
      zipInfo:
        'Dans Réglages → Sauvegarde, enregistrez un fichier ZIP. Transférez-le sur l’autre ordinateur puis, dans la même rubrique, importez-le dans une bibliothèque vide. Vous conservez vos tableaux, listes, progrès et pièces jointes.',
    },
    speed: {
      title: 'Vitesse des grandes bibliothèques',
      lead: 'Polka {version} sur {cpu}. Chaque durée est la médiane de cinq essais par taille de bibliothèque.',
      label: 'Fiches dans la bibliothèque',
      metrics: [
        'Ouverture de la bibliothèque',
        'De la recherche aux résultats',
        'Du collage à la note visible',
      ],
      ms: 'ms',
      scale: 'Chaque graphique va de zéro à la médiane la plus élevée pour cette action.',
      method: 'Conditions de mesure et durée des opérations ZIP',
      notes: [
        'Le navigateur et le serveur local étaient déjà lancés. Nous avons utilisé des fiches de test, désactivé le chargement des couvertures et activé la réduction des animations.',
        'Nous avons mesuré le délai d’affichage de la première fiche, du résultat de recherche ou de la note collée. Chaque mesure inclut deux images supplémentaires du navigateur. Les durées peuvent varier sur votre ordinateur.',
      ],
      archive:
        'Nous avons ensuite ajouté {added} fiches, téléchargé un ZIP sans pièces jointes et restauré son contenu dans une bibliothèque vide.',
      columns: ['Fiches', 'Téléchargement', 'Restauration'],
      test: 'Code du test',
    },
    connect: [
      'Le client lance Polka sur cet ordinateur avec --mcp et communique avec l’application via stdio. Polka renseigne le chemin du programme, sans avoir besoin de l’URL HTTP ni du chemin de la base de données.',
      'Envoyez le prompt à l’agent sur cet ordinateur. Dans une nouvelle conversation, demandez « Combien d’éléments ai-je dans Polka ? »',
    ],
    guide: {
      title: 'Premiers pas',
      install: [
        'Lancez Polka-Setup.exe pour installer Polka. Polka.exe est la version portable. Les deux nécessitent WebView2.',
        'Ouvrez le DMG et glissez Polka.app dans le dossier Applications.',
        'Dans le dossier du paquet, exécutez sudo apt install ./Polka-linux-amd64.deb',
      ],
      start: 'Votre première collection',
      begin:
        'Créez un projet depuis le menu « … » et collez plusieurs liens, un par ligne. Sélectionnez les fiches et ajoutez-les à « Aujourd’hui » ou envoyez-les sur un tableau. Un clic droit sur un dossier ou une fiche affiche les actions disponibles.',
      extension: 'Extension de navigateur',
      steps: [
        'Décompressez le ZIP de l’extension. Dans chrome://extensions ou edge://extensions, activez le mode développeur et chargez le dossier décompressé qui contient manifest.json.',
        'Dans Polka, ouvrez Réglages → Extension. Cliquez sur « Copier les infos de connexion », collez-les dans les options de l’extension et cliquez sur « Connecter ».',
      ],
      server: 'Faut-il un serveur ?',
      web: 'L’application de bureau intègre la version web. Choisissez Réglages → Bibliothèque → Ouvrir le site pour accéder à la même bibliothèque via un lien à usage unique. Pour y accéder depuis plusieurs appareils, vous pouvez lancer Polka sur un serveur Linux.',
    },
  },
  ja: {
    storage: {
      nav: 'データ',
      title: 'ライブラリの保存先を選ぶ',
      lead: 'Polka はアカウントなしでオフラインでも使えます。カード、メモ、添付ファイルはパソコンに保存されます。リンクのプレビューが有効な場合は、リンク先のサイトからカバー画像を取得します。',
      modes: ['ローカル', 'クラウド', '自分のサーバー'],
      paths: ['このパソコン', '選んだフォルダ', '2 台目のパソコン', 'Linux サーバー'],
      host: '自分のサーバーで Polka を起動するには',
      access:
        'コマンド 1 つで Linux に Polka をインストールできます。各パソコンで SSH トンネルを開き、access.key の鍵でログインします。この鍵でライブラリ内のすべてのデータを閲覧、変更、削除できます。',
      remote:
        'ライブラリは自分のサーバーに保存されます。自宅のパソコンの電源を切っても、複数の端末からアプリやブラウザーで同時に開けます。',
      local:
        'ライブラリのコピーを保存するフォルダは自由に選べます。変更のたびに Polka がコピーを更新します。作業用のデータベースはパソコンに残ります。',
      cloud:
        'iCloud Drive、OneDrive、Dropbox のいずれかでフォルダを選びます。Polka の起動中は、変更をそのフォルダに保存し、ほかの端末から届いた変更を取り込みます。パソコン間のファイル転送はクラウドサービスのアプリが行います。',
      how: '同期の設定方法',
      steps: [
        '「設定 → バックアップ」で別途 ZIP ファイルを保存します。',
        '「設定 → ライブラリ → データフォルダ」でクラウド上のフォルダを選びます。その中に Polka フォルダが作成されます。',
        'ファイルの転送が終わったら、2 台目のパソコンでファイルをオフラインでも使えるようにし、同じ親フォルダを選びます。',
      ],
      safety:
        '作業は 1 台ずつ行ってください。両方で変更があった場合、Polka で使うバージョンを選ぶと、残りは ZIP で保存されます。フォルダの中身と ZIP ファイルは暗号化されません。',
      zip: 'ライブラリを一度だけ移す',
      zipInfo:
        '「設定 → バックアップ」で ZIP ファイルを保存し、別のパソコンに移します。同じ設定画面から空のライブラリに読み込むと、ボード、リスト、進捗、添付ファイルも引き継げます。',
    },
    speed: {
      title: '大規模なライブラリでの速度',
      lead: '{cpu} で Polka {version} を実行しました。各値はカード数ごとに 5 回測定した中央値です。',
      label: 'ライブラリのカード数',
      metrics: ['ライブラリを開く', '検索から結果の表示まで', 'メモの貼り付けから表示まで'],
      ms: 'ミリ秒',
      scale: '各グラフの縦軸はゼロから、その操作の中央値のうち最大の値までを示します。',
      method: '測定条件と ZIP の処理時間',
      notes: [
        'ブラウザとローカルサーバーは起動済みです。テスト用のカードを使い、カバー画像の読み込みをオフにし、視差効果を減らす設定をオンにしました。',
        '最初のカード、検索結果、貼り付けたメモが表示されるまでの時間に、ブラウザの描画 2 フレーム分を加えています。結果はお使いの環境によって変わります。',
      ],
      archive:
        'その後、カードを {added} 枚追加して添付ファイルなしの ZIP をダウンロードし、空のライブラリに復元しました。',
      columns: ['カード数', 'ダウンロード', '復元'],
      test: 'テストコード',
    },
    connect: [
      'クライアントはこのパソコンで Polka を --mcp 付きで起動し、stdio で通信します。Polka がアプリのパスを自動入力するので、HTTP の URL やデータベースのパスは不要です。',
      'このパソコンのエージェントにプロンプトを送り、新しいチャットで「Polka の資料は何件ありますか？」と質問します。',
    ],
    guide: {
      title: 'はじめに',
      install: [
        'Polka-Setup.exe でインストールします。ポータブル版は Polka.exe です。どちらも WebView2 が必要です。',
        'DMG を開き、Polka.app を「アプリケーション」フォルダにドラッグします。',
        'パッケージのあるフォルダで sudo apt install ./Polka-linux-amd64.deb を実行します。',
      ],
      start: '最初のコレクション',
      begin:
        '「…」メニューからプロジェクトを作成し、リンクを 1 行に 1 件ずつ貼り付けます。カードを選んで「今日の予定」に追加したり、ボードに送ったりできます。フォルダやカードを右クリックすると操作メニューが開きます。',
      extension: 'ブラウザ拡張機能',
      steps: [
        '拡張機能の ZIP を展開します。chrome://extensions または edge://extensions でデベロッパーモードを有効にし、展開先で manifest.json を含むフォルダを読み込みます。',
        'Polka の「設定 → 拡張機能」で「接続情報をコピー」をクリックします。拡張機能のオプションに貼り付け、「接続」をクリックします。',
      ],
      server: 'サーバーは必要ですか？',
      web: 'デスクトップアプリにはウェブ版が組み込まれています。「設定 → ライブラリ → ウェブ版を開く」を選ぶと、1 回限りのログインリンクで同じライブラリが開きます。複数の端末から利用する場合は、Linux サーバーで Polka を実行できます。',
    },
  },
  'zh-CN': {
    storage: {
      nav: '数据',
      title: '选择资料库的存储位置',
      lead: 'Polka 无需注册，离线也能用。卡片、笔记和附件都保存在电脑上。开启链接预览后，Polka 会访问链接指向的网站，获取封面图片。',
      modes: ['本地磁盘', '云盘文件夹', '自建服务器'],
      paths: ['这台电脑', '所选文件夹', '另一台电脑', 'Linux 服务器'],
      host: '如何在自己的服务器上运行 Polka',
      access:
        '用一条命令在 Linux 上安装 Polka。在每台电脑上建立 SSH 隧道，然后用 access.key 中的密钥登录。此密钥拥有整个资料库的全部访问权限。',
      remote:
        '资料库存放在自己的服务器上。即使家里的电脑已关机，你也能在多台设备上同时通过应用或浏览器打开资料库。',
      local:
        '选择任意文件夹来存放资料库副本。每次修改后，Polka 都会更新副本。日常使用的数据库仍保存在这台电脑上。',
      cloud:
        '选择 iCloud Drive、OneDrive 或 Dropbox 中的文件夹。Polka 运行时会将更改写入该文件夹，并自动获取其他设备的更改。云盘客户端负责在电脑之间传输文件。',
      how: '设置同步',
      steps: [
        '在“设置 → 备份”中单独保存一份 ZIP 文件。',
        '打开“设置 → 资料库 → 数据文件夹”，选择一个云盘文件夹。里面会自动创建一个名为 Polka 的子文件夹。',
        '等待文件传输完成。在另一台电脑上将这些文件设为离线可用，再选择同一个上级文件夹。',
      ],
      safety:
        '请轮流使用两台电脑。如果两份资料库都有更改，Polka 会请你选择一个版本，并将其他版本保存为 ZIP 文件。文件夹内容和 ZIP 文件均未加密。',
      zip: '一次性迁移资料库',
      zipInfo:
        '在“设置 → 备份”中保存 ZIP 文件。将它传到另一台电脑，在同一设置页面导入空资料库。白板、清单、学习进度和附件都会保留。',
    },
    speed: {
      title: '大型资料库的响应速度',
      lead: '在 {cpu} 上运行 Polka {version}。每种资料库规模测试 5 次，取中位数。',
      label: '资料库中的卡片数',
      metrics: ['打开资料库', '从搜索到显示结果', '从粘贴到显示笔记'],
      ms: '毫秒',
      scale: '每张图表的纵轴从零开始，上限为该操作耗时中位数的最大值。',
      method: '测试条件和 ZIP 处理时间',
      notes: [
        '浏览器和本地服务器均已启动。测试使用模拟卡片，关闭了封面加载，并启用了减少动态效果的设置。',
        '计时到首张卡片、搜索结果或粘贴的笔记出现，再加上浏览器绘制两帧的时间。实际用时因电脑而异。',
      ],
      archive: '随后又添加了 {added} 张卡片，下载了不含附件的 ZIP 文件，并将其恢复到空资料库中。',
      columns: ['ZIP 内卡片数', '下载', '恢复'],
      test: '测试代码',
    },
    connect: [
      '客户端在本机用 --mcp 参数启动 Polka，通过 stdio 与其通信。Polka 会自动填入程序路径，无需提供 HTTP URL 或数据库路径。',
      '把提示词发给这台电脑上的智能体，再开一个新对话，问“我的 Polka 里有多少条资料？”',
    ],
    guide: {
      title: '快速入门',
      install: [
        '运行 Polka-Setup.exe 安装 Polka。便携版为 Polka.exe。两个版本都需要 WebView2。',
        '打开 DMG，将 Polka.app 拖到“应用程序”文件夹。',
        '在安装包所在的文件夹中运行 sudo apt install ./Polka-linux-amd64.deb',
      ],
      start: '收集第一组资料',
      begin:
        '通过“…”菜单创建项目，粘贴多个链接，每行一个。选中卡片，把它们加入“今日计划”或发送到白板。右键点击文件夹或卡片可查看操作菜单。',
      extension: '浏览器扩展',
      steps: [
        '解压扩展程序的 ZIP 文件。打开 chrome://extensions 或 edge://extensions，启用开发者模式，加载解压后包含 manifest.json 的文件夹。',
        '在 Polka 中打开“设置 → 扩展程序”，点击“复制连接信息”。将信息粘贴到扩展程序的选项中，点击“连接”。',
      ],
      server: '需要服务器吗？',
      web: '桌面应用已内置网页版。选择“设置 → 资料库 → 打开网页版”，即可通过一次性登录链接打开同一个资料库。如需从多台设备访问，可以在 Linux 服务器上运行 Polka。',
    },
  },
}

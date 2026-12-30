// Localized setup notes and benchmark labels, rendered into each static page.
export const guide = {
  ru: {
    storage: {
      nav: 'Данные',
      title: 'Где хранятся данные',
      lead: 'Polka работает без аккаунта и интернета. По умолчанию карточки, заметки и вложения хранятся на компьютере. Если включены превью, Polka запрашивает обложки у сайтов.',
      modes: ['На диске', 'Между устройствами'],
      paths: ['Этот компьютер', 'Твоя папка', 'Второй компьютер'],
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
      lead: 'Выбери размер библиотеки и сравни время отклика.',
      label: 'Карточек в библиотеке',
      metrics: ['До первой карточки', 'Поиск по библиотеке', 'Добавление заметки'],
      ms: 'мс',
      second: 'с',
      scale: 'На каждом графике своя шкала от нуля до наибольшего времени для этой операции.',
      method: 'Как измеряли',
      notes: [
        'Медиана пяти запусков для каждого размера. Windows 11, Chromium, локальный сервер Polka. В тесте использованы синтетические карточки, загрузка обложек и анимации отключены.',
        'Открытие считаем с перехода на страницу до первой карточки. Поиск и вставка включают отрисовку и два кадра браузера. На твоём компьютере время может отличаться.',
      ],
      test: 'Код теста',
    },
    connect: [
      'Отправь промпт из Polka агенту на этом компьютере. Приложение уже подставило путь и настройки библиотеки.',
      'Открой новый чат и спроси «Сколько у меня материалов в Polka?». Агент может читать и добавлять материалы.',
    ],
    mcp: {
      title: 'Установить MCP без приложения',
      lead: 'Проверь скрипт и выполни команду для своей системы. Установщик сверит SHA-256 архива и установит только сервер Polka.',
      codex: 'Сразу подключить к Codex (нужен Codex CLI)',
      copy: 'Скопировать команду',
      first:
        'Чтобы создать новую библиотеку, один раз запусти сервер без аргументов. Когда появится локальный адрес, нажми Ctrl+C.',
      manual: 'Для ручного подключения укажи в клиенте путь, который выведет установщик, и аргумент --mcp.',
    },
    guide: {
      title: 'Первые шаги',
      install: [
        'Запусти Polka.exe или установи Polka-Setup.exe в свой профиль. Для обеих версий нужен WebView2.',
        'Открой DMG и перетащи Polka.app в папку «Программы».',
        'В папке с пакетом выполни sudo apt install ./Polka-linux-amd64.deb и открой Polka из меню приложений.',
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
      web: 'Для приложения, расширения и агентов хватает самой Polka. Открой «Настройки → Библиотека → Открыть сайт», чтобы работать в браузере на этом компьютере. Отдельный сервер пригодится для одновременной работы с одной библиотекой.',
    },
  },
  en: {
    storage: {
      nav: 'Storage',
      title: 'Where to keep your library',
      lead: 'Polka works offline without an account. Cards, notes and attachments stay on your computer. When link previews are on, Polka contacts the site to fetch a cover image.',
      modes: ['On disk', 'Across devices'],
      paths: ['This computer', 'Your folder', 'Second computer'],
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
      lead: 'Choose a library size to compare response times.',
      label: 'Cards in the library',
      metrics: ['Time to first card', 'Search to results', 'Paste to visible note'],
      ms: 'ms',
      second: 's',
      scale: 'Each chart runs from zero to the longest median time for that action.',
      method: 'How we measured',
      notes: [
        'Median of five runs per library size on Windows 11 with Chromium and a local Polka server. We used synthetic cards with cover loading and animations turned off.',
        'Opening time starts when you navigate to the page. Search and paste times include rendering and two browser frames. Times may vary on your computer.',
      ],
      test: 'Test code',
    },
    connect: [
      'Send the prompt from Polka to an agent on this computer. The app fills in its path and library settings.',
      'Open a new chat and ask “How many items are in my Polka library?” The agent can read and add items.',
    ],
    mcp: {
      title: 'Install MCP without the desktop app',
      lead: 'Review the script and run the command for your system. The installer checks the archive’s SHA-256 checksum and installs only the Polka server.',
      codex: 'Also connect to Codex (requires Codex CLI)',
      copy: 'Copy command',
      first:
        'To create a new library, run the server once without arguments. Press Ctrl+C when the local address appears.',
      manual: 'For manual setup, give your client the path printed by the installer and the argument --mcp.',
    },
    guide: {
      title: 'Getting started',
      install: [
        'Run Polka.exe or use Polka-Setup.exe to install it for your user account. Both versions require WebView2.',
        'Open the DMG and drag Polka.app into Applications.',
        'From the folder containing the package, run sudo apt install ./Polka-linux-amd64.deb and open Polka from the applications menu.',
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
      web: 'The desktop app is all you need for the extension and agents. Go to Settings → Library → Open in browser to work in a browser on this computer. A separate server lets you use the same library on several devices at once.',
    },
  },
  es: {
    storage: {
      nav: 'Datos',
      title: 'Dónde guardar tu biblioteca',
      lead: 'Polka funciona sin cuenta ni conexión a internet. Las tarjetas, notas y archivos adjuntos se guardan en tu equipo. Con las vistas previas activadas, Polka accede al sitio del enlace para obtener la portada.',
      modes: ['En disco', 'Entre dispositivos'],
      paths: ['Este equipo', 'Tu carpeta', 'Segundo equipo'],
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
      lead: 'Elige el tamaño de la biblioteca y compara los tiempos de respuesta.',
      label: 'Tarjetas en la biblioteca',
      metrics: ['Hasta la primera tarjeta', 'De buscar a ver resultados', 'De pegar a ver la nota'],
      ms: 'ms',
      second: 's',
      scale: 'Cada gráfico va de cero a la mediana más alta de esa acción.',
      method: 'Cómo lo medimos',
      notes: [
        'Mediana de cinco pruebas por tamaño en Windows 11 con Chromium y un servidor local de Polka. Usamos tarjetas de prueba y desactivamos las animaciones y la carga de portadas.',
        'Medimos la apertura desde que el navegador empieza a abrir la página. Los tiempos de búsqueda y pegado incluyen el renderizado y dos fotogramas del navegador. Pueden variar en tu equipo.',
      ],
      test: 'Código de la prueba',
    },
    connect: [
      'Envía el mensaje de Polka a un agente en este equipo. La aplicación ya incluye la ruta y los ajustes de la biblioteca.',
      'Abre un chat nuevo y pregunta «¿Cuántos materiales tengo en Polka?». El agente puede leer y añadir materiales.',
    ],
    mcp: {
      title: 'Instalar MCP sin la aplicación de escritorio',
      lead: 'Revisa el script y ejecuta el comando para tu sistema. El instalador comprueba la suma SHA-256 del archivo e instala solo el servidor de Polka.',
      codex: 'Conectar también a Codex (requiere Codex CLI)',
      copy: 'Copiar comando',
      first:
        'Para crear una biblioteca nueva, ejecuta el servidor una vez sin argumentos. Pulsa Ctrl+C cuando aparezca la dirección local.',
      manual:
        'Para conectar el cliente manualmente, indica la ruta que muestra el instalador y el argumento --mcp.',
    },
    guide: {
      title: 'Primeros pasos',
      install: [
        'Ejecuta Polka.exe o instala la aplicación en tu perfil con Polka-Setup.exe. Ambas versiones requieren WebView2.',
        'Abre el DMG y arrastra Polka.app a Aplicaciones.',
        'En la carpeta del paquete, ejecuta sudo apt install ./Polka-linux-amd64.deb y abre Polka desde el menú de aplicaciones.',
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
      web: 'La aplicación de Polka basta para usar la extensión y los agentes. Abre Ajustes → Biblioteca → Abrir sitio web para trabajar en el navegador de este equipo. Un servidor aparte permite usar la misma biblioteca desde varios equipos a la vez.',
    },
  },
  'pt-BR': {
    storage: {
      nav: 'Dados',
      title: 'Onde guardar sua biblioteca',
      lead: 'O Polka funciona sem conta e sem internet. Cartões, notas e anexos ficam no computador. Com as prévias de links ativadas, o Polka acessa o site para buscar a capa.',
      modes: ['No disco', 'Entre dispositivos'],
      paths: ['Este computador', 'Sua pasta', 'Outro computador'],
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
      lead: 'Escolha o tamanho da biblioteca e compare os tempos de resposta.',
      label: 'Cartões na biblioteca',
      metrics: ['Até o primeiro cartão', 'Da busca ao resultado', 'Da colagem à exibição da nota'],
      ms: 'ms',
      second: 's',
      scale: 'Cada gráfico vai de zero à maior mediana daquela ação.',
      method: 'Como medimos',
      notes: [
        'Mediana de cinco testes por tamanho de biblioteca no Windows 11, com Chromium e um servidor local do Polka. Usamos cartões de teste e desativamos as animações e o carregamento de capas.',
        'A medição começa ao abrir a página. Os tempos de busca e colagem incluem a renderização e dois quadros do navegador. Os resultados podem variar no seu computador.',
      ],
      test: 'Código do teste',
    },
    connect: [
      'Envie o prompt do Polka a um agente neste computador. O aplicativo já inclui o caminho e os ajustes da biblioteca.',
      'Abra uma nova conversa e pergunte “Quantos materiais tenho no Polka?”. O agente pode ler e adicionar materiais.',
    ],
    mcp: {
      title: 'Instalar o MCP sem o aplicativo de desktop',
      lead: 'Revise o script e execute o comando do seu sistema. O instalador verifica a soma SHA-256 do arquivo e instala apenas o servidor do Polka.',
      codex: 'Conectar também ao Codex (requer o Codex CLI)',
      copy: 'Copiar comando',
      first:
        'Para criar uma biblioteca, execute o servidor uma vez sem argumentos. Pressione Ctrl+C quando o endereço local aparecer.',
      manual:
        'Na configuração manual do cliente, informe o caminho exibido pelo instalador e o argumento --mcp.',
    },
    guide: {
      title: 'Primeiros passos',
      install: [
        'Execute Polka.exe ou instale o aplicativo no seu perfil com Polka-Setup.exe. As duas versões exigem WebView2.',
        'Abra o DMG e arraste Polka.app para a pasta Aplicativos.',
        'Na pasta do pacote, execute sudo apt install ./Polka-linux-amd64.deb e abra o Polka pelo menu de aplicativos.',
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
      web: 'O aplicativo do Polka basta para usar a extensão e os agentes. Acesse Configurações → Biblioteca → Abrir site para trabalhar no navegador deste computador. Com um servidor separado, vários computadores podem usar a mesma biblioteca ao mesmo tempo.',
    },
  },
  de: {
    storage: {
      nav: 'Daten',
      title: 'Wo deine Bibliothek liegt',
      lead: 'Polka funktioniert offline und ohne Konto. Karten, Notizen und Anhänge bleiben auf deinem Rechner. Bei aktivierter Linkvorschau ruft Polka das Titelbild von der verlinkten Website ab.',
      modes: ['Auf dem Rechner', 'Auf mehreren Geräten'],
      paths: ['Dieser Rechner', 'Dein Ordner', 'Zweiter Rechner'],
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
      lead: 'Wähle die Größe der Bibliothek und vergleiche die Reaktionszeiten.',
      label: 'Karten in der Bibliothek',
      metrics: ['Bis zur ersten Karte', 'Von der Suche zum Ergebnis', 'Vom Einfügen zur sichtbaren Notiz'],
      ms: 'ms',
      second: 's',
      scale: 'Jedes Diagramm reicht von null bis zum höchsten Median für diesen Vorgang.',
      method: 'So haben wir gemessen',
      notes: [
        'Median aus fünf Durchläufen pro Größe unter Windows 11 mit Chromium und lokalem Polka-Server. Wir haben Testkarten verwendet und Animationen sowie das Laden von Titelbildern deaktiviert.',
        'Die Zeit bis zur ersten Karte messen wir ab dem Seitenaufruf. Bei Suche und Einfügen zählen das Rendern und zwei Browserframes mit. Auf deinem Rechner können die Zeiten abweichen.',
      ],
      test: 'Testcode',
    },
    connect: [
      'Sende den Prompt aus Polka an einen Agenten auf diesem Computer. Die App fügt den Pfad und die Bibliothekseinstellungen ein.',
      'Öffne einen neuen Chat und frage „Wie viele Einträge habe ich in Polka?“. Der Agent kann Einträge lesen und hinzufügen.',
    ],
    mcp: {
      title: 'MCP ohne Desktop-App installieren',
      lead: 'Prüfe das Skript und führe den Befehl für dein System aus. Das Skript überprüft die SHA-256-Prüfsumme des Archivs und installiert nur den Polka-Server.',
      codex: 'Auch mit Codex verbinden (erfordert Codex CLI)',
      copy: 'Befehl kopieren',
      first:
        'Für eine neue Bibliothek starte den Server einmal ohne Argumente. Drücke Strg+C, sobald die lokale Adresse erscheint.',
      manual:
        'Bei der manuellen Einrichtung gib im Client den vom Skript angezeigten Pfad und das Argument --mcp an.',
    },
    guide: {
      title: 'Erste Schritte',
      install: [
        'Starte Polka.exe oder installiere die App mit Polka-Setup.exe in deinem Benutzerprofil. Beide Versionen benötigen WebView2.',
        'Öffne die DMG-Datei und ziehe Polka.app in den Ordner „Programme“.',
        'Führe im Ordner mit dem Paket sudo apt install ./Polka-linux-amd64.deb aus und öffne Polka über das Anwendungsmenü.',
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
      web: 'Für Erweiterung und Agenten reicht die Polka-App. Über Einstellungen → Bibliothek → Website öffnen kannst du hier im Browser arbeiten. Mit einem eigenen Server kannst du dieselbe Bibliothek auf mehreren Geräten gleichzeitig nutzen.',
    },
  },
  fr: {
    storage: {
      nav: 'Données',
      title: 'Où garder votre bibliothèque',
      lead: 'Polka fonctionne hors ligne et sans compte. Fiches, notes et pièces jointes restent sur votre ordinateur. Si les aperçus des liens sont activés, Polka contacte le site pour récupérer la couverture.',
      modes: ['Sur le disque', 'Entre appareils'],
      paths: ['Cet ordinateur', 'Votre dossier', 'Autre ordinateur'],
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
      lead: 'Choisissez la taille de la bibliothèque et comparez les temps de réponse.',
      label: 'Fiches dans la bibliothèque',
      metrics: [
        'Affichage de la première fiche',
        'De la recherche aux résultats',
        'Du collage à la note visible',
      ],
      ms: 'ms',
      second: 's',
      scale: 'Chaque graphique va de zéro à la médiane la plus élevée pour cette action.',
      method: 'Méthode de mesure',
      notes: [
        'Médiane de cinq essais par taille de bibliothèque sous Windows 11 avec Chromium et un serveur Polka local. Nous avons utilisé des fiches fictives et désactivé les animations et le chargement des couvertures.',
        'La mesure démarre à l’ouverture de la page. Pour la recherche et le collage, elle inclut le rendu et deux images du navigateur. Les temps peuvent varier sur votre ordinateur.',
      ],
      test: 'Code du test',
    },
    connect: [
      'Envoyez le prompt de Polka à un agent sur cet ordinateur. L’application renseigne le chemin et les réglages de la bibliothèque.',
      'Ouvrez une nouvelle conversation et demandez « Combien d’éléments ai-je dans Polka ? ». L’agent peut lire et ajouter des éléments.',
    ],
    mcp: {
      title: 'Installer MCP sans l’application de bureau',
      lead: 'Vérifiez le script et exécutez la commande pour votre système. Le script vérifie la somme SHA-256 de l’archive et installe uniquement le serveur Polka.',
      codex: 'Connecter aussi Polka à Codex (nécessite Codex CLI)',
      copy: 'Copier la commande',
      first:
        'Pour créer une bibliothèque, lancez le serveur une fois sans argument. Appuyez sur Ctrl+C dès que l’adresse locale apparaît.',
      manual:
        'Pour une configuration manuelle, indiquez dans le client le chemin affiché par le script et l’argument --mcp.',
    },
    guide: {
      title: 'Premiers pas',
      install: [
        'Lancez Polka.exe ou installez l’application dans votre profil avec Polka-Setup.exe. Les deux versions nécessitent WebView2.',
        'Ouvrez le DMG et glissez Polka.app dans le dossier Applications.',
        'Dans le dossier du paquet, exécutez sudo apt install ./Polka-linux-amd64.deb puis ouvrez Polka depuis le menu des applications.',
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
      web: 'L’application Polka suffit pour l’extension et les agents. Allez dans Réglages → Bibliothèque → Ouvrir le site pour travailler dans le navigateur de cet ordinateur. Un serveur dédié permet d’utiliser la même bibliothèque sur plusieurs appareils en même temps.',
    },
  },
  ja: {
    storage: {
      nav: 'データ',
      title: 'ライブラリの保存先を選ぶ',
      lead: 'Polka はアカウントなしでオフラインでも使えます。カード、メモ、添付ファイルはパソコンに保存されます。リンクのプレビューが有効な場合は、リンク先のサイトからカバー画像を取得します。',
      modes: ['ディスクに保存', '端末間で同期'],
      paths: ['このパソコン', '選んだフォルダ', '2 台目のパソコン'],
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
      lead: 'ライブラリのサイズを選んで応答時間を比較できます。',
      label: 'ライブラリのカード数',
      metrics: ['最初のカードが表示されるまで', '検索から結果の表示まで', 'メモの貼り付けから表示まで'],
      ms: 'ミリ秒',
      second: '秒',
      scale: '各グラフの縦軸はゼロから、その操作の中央値のうち最大の値までを示します。',
      method: '測定方法',
      notes: [
        'カード数ごとに 5 回測定した中央値です。Windows 11 上で Chromium と Polka のローカルサーバーを使用しました。テスト用のカードを使い、カバー画像の読み込みとアニメーションは無効にしています。',
        '最初のカードの表示時間はページへの移動を開始した時点から測定します。検索と貼り付けの時間には、描画とブラウザの 2 フレーム分を含みます。結果はお使いの環境によって変わります。',
      ],
      test: 'テストコード',
    },
    connect: [
      'Polka でコピーしたプロンプトをこのパソコンのエージェントに送ります。アプリのパスとライブラリの設定は自動で入力されます。',
      '新しいチャットで「Polka の資料は何件ありますか？」と質問してください。エージェントは資料の閲覧と追加ができます。',
    ],
    mcp: {
      title: 'デスクトップアプリなしで MCP をインストール',
      lead: 'スクリプトを確認し、お使いの環境に合ったコマンドを実行します。インストーラーはアーカイブの SHA-256 チェックサムを検証し、Polka サーバーのみをインストールします。',
      codex: 'Codex にも接続する（Codex CLI が必要）',
      copy: 'コマンドをコピー',
      first:
        '新しいライブラリを作るには、引数なしでサーバーを一度起動します。ローカルアドレスが表示されたら Ctrl+C を押します。',
      manual: '手動で接続する場合は、インストーラーが表示するパスと引数 --mcp をクライアントに指定します。',
    },
    guide: {
      title: 'はじめに',
      install: [
        'Polka.exe を実行するか、Polka-Setup.exe で現在のユーザー用にインストールします。どちらも WebView2 が必要です。',
        'DMG を開き、Polka.app を「アプリケーション」フォルダにドラッグします。',
        'パッケージのあるフォルダで sudo apt install ./Polka-linux-amd64.deb を実行し、アプリケーションメニューから Polka を開きます。',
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
      web: 'Polka アプリだけで拡張機能やエージェントも使えます。このパソコンのブラウザで作業するには「設定 → ライブラリ → ウェブ版を開く」を選びます。別途サーバーを用意すると、複数の端末から同時に同じライブラリを使えます。',
    },
  },
  'zh-CN': {
    storage: {
      nav: '数据',
      title: '选择资料库的存储位置',
      lead: 'Polka 无需注册，离线也能用。卡片、笔记和附件都保存在电脑上。开启链接预览后，Polka 会访问链接指向的网站，获取封面图片。',
      modes: ['存到本地', '跨设备同步'],
      paths: ['这台电脑', '所选文件夹', '另一台电脑'],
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
      lead: '选择资料库大小，比较响应时间。',
      label: '资料库中的卡片数',
      metrics: ['首张卡片显示用时', '从搜索到显示结果', '从粘贴到显示笔记'],
      ms: '毫秒',
      second: '秒',
      scale: '每张图表的纵轴从零开始，上限为该操作耗时中位数的最大值。',
      method: '测试方法',
      notes: [
        '每种规模测试 5 次，取中位数。测试环境为 Windows 11、Chromium 和本地 Polka 服务器。使用模拟卡片，关闭封面加载和动画。',
        '打开用时从开始跳转到页面时算起。搜索和粘贴用时包含页面渲染和浏览器绘制两帧的时间。实际用时因电脑而异。',
      ],
      test: '测试代码',
    },
    connect: [
      '将 Polka 中的提示词发给这台电脑上的智能体。应用已自动填入路径和资料库设置。',
      '新建对话并询问“我的 Polka 里有多少条资料？”。智能体可以读取和添加资料。',
    ],
    mcp: {
      title: '单独安装 MCP，无需桌面应用',
      lead: '查看脚本并运行适用于你系统的命令。安装程序会验证压缩包的 SHA-256 校验和，仅安装 Polka 服务器。',
      codex: '同时连接到 Codex（需要 Codex CLI）',
      copy: '复制命令',
      first: '如需创建资料库，请先不带参数运行一次服务器。看到本地地址后，按 Ctrl+C。',
      manual: '手动配置时，请在客户端中填写安装程序显示的路径，并添加参数 --mcp。',
    },
    guide: {
      title: '快速入门',
      install: [
        '直接运行 Polka.exe，或用 Polka-Setup.exe 为当前用户安装。两个版本都需要 WebView2。',
        '打开 DMG，将 Polka.app 拖到“应用程序”文件夹。',
        '在安装包所在的文件夹中运行 sudo apt install ./Polka-linux-amd64.deb，然后从应用程序菜单打开 Polka。',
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
      web: '只需使用 Polka 应用即可连接浏览器扩展和智能体。选择“设置 → 资料库 → 打开网页版”，就能在这台电脑的浏览器中使用 Polka。如需在多台设备上同时使用同一个资料库，可以单独部署服务器。',
    },
  },
}

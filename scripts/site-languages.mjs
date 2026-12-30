// Build-time copy. Each published page ships only its own language.
// Hero lines contain the first line, the rest of the headline and the emphasized word.
export const copy = {
  ru: {
    name: 'Русский',
    short: 'RU',
    og: 'ru_RU',
    title: 'Polka — личная библиотека ссылок, заметок и файлов',
    description:
      'Сохраняй ссылки, заметки и файлы, связывай их на доске и собирай планы занятий. Бесплатно для Windows, macOS и Linux. Без аккаунта.',
    nav: {
      top: 'Наверх',
      skip: 'Перейти к загрузкам',
      label: 'Навигация',
      menu: 'Меню',
      language: 'Язык',
      demo: 'Как работает',
      agents: 'Агенты',
      download: 'Скачать',
    },
    hero: {
      lines: ['Все находки', 'на одной ', 'полке.'],
      lead: 'Сохраняй ссылки, заметки и файлы. Собирай их в проекты, связывай на доске и составляй планы занятий.',
      benefits: ['Бесплатно', 'Без аккаунта', 'Данные на устройстве'],
      platforms: 'Все платформы',
      os: 'Скачать для {os}',
      zip: 'Исходники ZIP',
      replay: 'Повторить анимацию папки',
      image: 'Мятная папка Polka с двумя снимками леса и наброском освещения',
    },
    gallery: {
      label: 'Экраны Polka',
      zoom: 'Увеличить',
      cards: [
        'Полка',
        'Перетаскивай карточки между папками. Выдели несколько, чтобы скопировать подборку в Markdown.',
        'Шесть карточек и дерево проекта о свете в Unreal Engine',
      ],
      board: [
        'Доска',
        'Соединяй источники и рисуй. Пункт «Где используется» откроет нужную доску или шаг плана.',
        'Доска со связями между кадрами, заметками и документацией',
      ],
      study: [
        'План занятий',
        'Возвращайся к первому незавершённому шагу. Скопируй список в Markdown вместе с отметками о прогрессе.',
        'Материал об освещении и три шага на сегодня',
      ],
    },
    shortcuts: {
      label: 'Быстрые действия',
      capture: [
        'Поймай мысль',
        'Пока Polka работает, быстрый ввод доступен поверх любой программы. Сочетания клавиш можно менять в настройках.',
      ],
      paste: [
        'Сохрани всё разом',
        'Вставь сразу несколько ссылок. Polka найдёт повторы и загрузит доступные заголовки и обложки в фоне.',
      ],
      video: [
        'С нужной секунды',
        'Расширение для Chrome и Edge сохранит ссылку с текущим временем на YouTube, в доступных плеерах Vimeo и в видеофайлах, открытых по прямой ссылке.',
      ],
    },
    agents: {
      title: 'Попроси агента',
      lead: 'Выбери Codex, Claude Code, Cursor или другой клиент в настройках MCP в Polka. Скопируй команду или отправь агенту запрос на подключение.',
      privacy:
        'Можно оставить только чтение. Материалы, которые запрашивает агент, могут попасть в контекст модели.',
      docs: 'Как подключить',
      label: 'Запросы для агента',
      setup: [
        'Подключить',
        'Подключи локальную Polka по MCP через stdio (--mcp --read-only). Уточни путь к Polka и значение POLKA_DATA, если задано. Сохрани прочие настройки. Не проси ключи. Вызови только library_overview и назови число активных материалов и уровень доступа.',
      ],
      today: [
        'Сегодня',
        'Покажи первый незавершённый шаг в списке «На сегодня» в Polka. Что я могу успеть за 15 минут?',
      ],
      sources: [
        'Источники',
        'Найди в Polka три источника про свет в Unreal Engine. Для каждого дай ссылку и коротко объясни, чем он полезен.',
      ],
      study: [
        'План',
        'Собери из материалов Polka про Lumen план на три вечера. К каждому занятию добавь практику. Пока покажи черновик.',
      ],
      board: [
        'Доска',
        'Сравни кадры из проекта про освещение в Polka. Предложи, как связать их на доске. Пока ничего не меняй.',
      ],
      copy: 'Скопировать запрос',
      copied: 'Скопировано',
      selected: 'Выделено · Ctrl/Cmd+C',
    },
    downloads: {
      title: 'Скачать Polka',
      lead: 'Интерфейс доступен на восьми языках. Выбери сборку для своего устройства. Перед обновлением сохрани копию библиотеки.',
      release: 'Страница релиза',
      portable: 'Без установки',
      installer: 'Установщик',
      extension: 'Расширение',
      server: 'Веб-сервер',
      source: 'Исходники',
      notice:
        'У сборок Windows нет подписи издателя. Сборка для Mac не проходила нотариальную проверку Apple. Система может заблокировать запуск.',
      install: 'Установка',
    },
    footer: {
      label: 'Дополнительно',
      guide: 'Руководство',
      changes: 'Что нового',
      issues: 'Сообщить об ошибке',
      license: 'Лицензия MIT',
    },
    viewer: {
      label: 'Экран приложения',
      close: 'Закрыть',
    },
  },
  en: {
    name: 'English',
    short: 'EN',
    og: 'en_US',
    title: 'Polka — your personal reference library',
    description:
      'Collect links, notes and files, connect them on a board and build your own study plan. Free for Windows, macOS and Linux. No account needed.',
    nav: {
      top: 'Back to top',
      skip: 'Skip to downloads',
      label: 'Site navigation',
      menu: 'Menu',
      language: 'Language',
      demo: 'How it works',
      agents: 'Agents',
      download: 'Download',
    },
    hero: {
      lines: ['All your finds', 'on one ', 'shelf.'],
      lead: 'Save links, notes and files. Organize them into projects, connect them on a board and build your own study plans.',
      benefits: ['Free', 'No account', 'Stored on your device'],
      platforms: 'All platforms',
      os: 'Download for {os}',
      zip: 'Source ZIP',
      replay: 'Replay the folder animation',
      image: 'A mint folder holding forest photos and a little drawing of the sun',
    },
    gallery: {
      label: 'Polka screens',
      zoom: 'Enlarge',
      cards: [
        'Shelf',
        'Drag cards into folders. Select a few to copy the collection as Markdown.',
        'Six lighting references and a project tree in Polka',
      ],
      board: [
        'Board',
        'Sketch and connect references. Open “Where it’s used” on a card to jump to its board or study step.',
        'A board linking landscape shots to notes and documentation',
      ],
      study: [
        'Study plan',
        'Pick up at the first unfinished step. Copy your checklist as Markdown, complete with progress.',
        'A lighting tutorial and a three-step study plan',
      ],
    },
    shortcuts: {
      label: 'Quick actions',
      capture: [
        'Capture a thought',
        'With Polka running, open quick capture over any app. Change keyboard shortcuts in settings.',
      ],
      paste: [
        'Paste a whole list',
        'Paste several links at once. Polka spots duplicates and fetches available titles and previews in the background.',
      ],
      video: [
        'Save the moment',
        'The Chrome and Edge extension saves a link to the current time on YouTube, supported Vimeo players and video files opened directly in the browser.',
      ],
    },
    agents: {
      title: 'Ask your agent',
      lead: 'Choose Codex, Claude Code, Cursor or another client in Polka’s MCP settings. Copy the command or send your agent the setup prompt.',
      privacy: 'You can grant read-only access. Materials an agent requests may be shared with its model.',
      docs: 'How to connect',
      label: 'Agent prompts',
      setup: [
        'Connect',
        'Connect local Polka via MCP over stdio (--mcp --read-only). Ask for the app path and POLKA_DATA if set. Keep other settings. Never ask for keys. Call only library_overview and report the active item count and access level.',
      ],
      today: [
        'Today',
        'Find the first unfinished step in my Polka list for today. What could I do in 15 minutes?',
      ],
      sources: [
        'Sources',
        'Find three sources on lighting in Unreal Engine in Polka. Link to each one and explain what makes it useful.',
      ],
      study: [
        'Plan',
        'Turn my Polka materials on Lumen into a three-evening plan. Give me one exercise per session. Show me a draft first.',
      ],
      board: [
        'Board',
        'Find the reference cards in my lighting project in Polka. Suggest connections for a board. Leave the library unchanged.',
      ],
      copy: 'Copy prompt',
      copied: 'Copied',
      selected: 'Selected · Ctrl/Cmd+C',
    },
    downloads: {
      title: 'Download Polka',
      lead: 'The app is available in eight languages. Choose your platform and back up your library before updating.',
      release: 'Latest release',
      portable: 'Portable',
      installer: 'Installer',
      extension: 'Extension',
      server: 'Web server',
      source: 'Source code',
      notice:
        'Windows builds are unsigned. The macOS build has no Apple notarization. Your system may block the launch.',
      install: 'Install guide',
    },
    footer: {
      label: 'Resources',
      guide: 'Guide',
      changes: 'Changelog',
      issues: 'Report an issue',
      license: 'MIT license',
    },
    viewer: {
      label: 'App screen',
      close: 'Close',
    },
  },
  es: {
    name: 'Español',
    short: 'ES',
    og: 'es_ES',
    title: 'Polka — tu biblioteca personal de enlaces, notas y archivos',
    description:
      'Guarda enlaces, notas y archivos, relaciónalos en un tablero y crea planes de estudio. Gratis para Windows, macOS y Linux. Sin necesidad de registrarte.',
    nav: {
      top: 'Volver arriba',
      skip: 'Ir a las descargas',
      label: 'Navegación',
      menu: 'Menú',
      language: 'Idioma',
      demo: 'Cómo funciona',
      agents: 'Agentes',
      download: 'Descargar',
    },
    hero: {
      lines: ['Tus hallazgos', 'en un solo ', 'lugar.'],
      lead: 'Guarda enlaces, notas y archivos. Agrúpalos por proyecto, conéctalos en un tablero y crea tus propios planes de estudio.',
      benefits: ['Gratis', 'Sin cuenta', 'Datos en tu dispositivo'],
      platforms: 'Plataformas',
      os: 'Descargar para {os}',
      zip: 'Código en ZIP',
      replay: 'Repetir la animación de la carpeta',
      image: 'Una carpeta verde menta con fotos de un bosque y un boceto del sol',
    },
    gallery: {
      label: 'Vistas de Polka',
      zoom: 'Ampliar',
      cards: [
        'Estante',
        'Arrastra tarjetas a las carpetas. Selecciona varias para copiar la colección en Markdown.',
        'Seis referencias de iluminación y el árbol del proyecto en Polka',
      ],
      board: [
        'Tablero',
        'Dibuja y conecta referencias. Consulta dónde se usa una tarjeta para ir al tablero o al paso del plan.',
        'Un tablero que conecta fotos de paisajes, notas y documentación',
      ],
      study: [
        'Plan de estudio',
        'Retoma el primer paso pendiente. Copia la lista en Markdown con las tareas ya completadas marcadas.',
        'Un tutorial de iluminación y un plan de estudio de tres pasos',
      ],
    },
    shortcuts: {
      label: 'Acciones rápidas',
      capture: [
        'Apunta una idea',
        'Con Polka en marcha, abre la captura rápida desde cualquier aplicación. Puedes cambiar los atajos de teclado en los ajustes.',
      ],
      paste: [
        'Pega toda la lista',
        'Pega varios enlaces a la vez. Polka detecta duplicados y carga los títulos y las vistas previas disponibles en segundo plano.',
      ],
      video: [
        'Guarda el momento',
        'La extensión de Chrome y Edge guarda un enlace al segundo actual en YouTube, en reproductores de Vimeo compatibles y en vídeos abiertos directamente en el navegador.',
      ],
    },
    agents: {
      title: 'Pídeselo a tu agente',
      lead: 'Elige Codex, Claude Code, Cursor u otro cliente en los ajustes de MCP de Polka. Copia el comando o envía a tu agente la solicitud de conexión.',
      privacy:
        'Puedes limitar el acceso a la lectura. El agente puede compartir con su modelo los materiales que consulte.',
      docs: 'Cómo conectar',
      label: 'Solicitudes para el agente',
      setup: [
        'Conectar',
        'Conecta Polka por MCP vía stdio (--mcp --read-only). Pregúntame la ruta de Polka y el valor de POLKA_DATA si se usa. Conserva los demás ajustes. No pidas claves. Llama solo a library_overview e indica el número de materiales activos y el nivel de acceso.',
      ],
      today: [
        'Hoy',
        'Busca el primer paso pendiente en mi lista de hoy en Polka. ¿Qué puedo hacer en 15 minutos?',
      ],
      sources: [
        'Fuentes',
        'Busca en Polka tres fuentes sobre iluminación en Unreal Engine. Incluye el enlace de cada una y explica por qué es útil.',
      ],
      study: [
        'Plan',
        'Prepara un plan de tres tardes con mis materiales de Polka sobre Lumen. Incluye un ejercicio por sesión. Enséñame primero un borrador.',
      ],
      board: [
        'Tablero',
        'Compara las referencias de mi proyecto de iluminación en Polka. Sugiere cómo conectarlas en un tablero. Deja la biblioteca sin cambios.',
      ],
      copy: 'Copiar solicitud',
      copied: 'Copiada',
      selected: 'Seleccionada · Ctrl/Cmd+C',
    },
    downloads: {
      title: 'Descargar Polka',
      lead: 'La aplicación está disponible en ocho idiomas. Elige la versión para tu dispositivo y haz una copia de seguridad de tu biblioteca antes de actualizar.',
      release: 'Última versión',
      portable: 'Portátil',
      installer: 'Instalador',
      extension: 'Extensión',
      server: 'Servidor web',
      source: 'Código fuente',
      notice:
        'Las versiones para Windows no tienen firma digital. Apple no ha certificado la versión de macOS. El sistema podría bloquear el inicio.',
      install: 'Guía de instalación',
    },
    footer: {
      label: 'Recursos',
      guide: 'Guía',
      changes: 'Novedades',
      issues: 'Informar de un error',
      license: 'Licencia MIT',
    },
    viewer: {
      label: 'Vista de la aplicación',
      close: 'Cerrar',
    },
  },
  'pt-BR': {
    name: 'Português (Brasil)',
    short: 'PT',
    og: 'pt_BR',
    title: 'Polka — sua biblioteca pessoal de links, notas e arquivos',
    description:
      'Guarde links, notas e arquivos, conecte tudo em um quadro e crie planos de estudo. Grátis para Windows, macOS e Linux. Não precisa de conta.',
    nav: {
      top: 'Voltar ao topo',
      skip: 'Ir para os downloads',
      label: 'Navegação',
      menu: 'Menu',
      language: 'Idioma',
      demo: 'Como funciona',
      agents: 'Agentes',
      download: 'Baixar',
    },
    hero: {
      lines: ['Tudo à mão,', 'num só ', 'lugar.'],
      lead: 'Salve links, notas e arquivos. Organize tudo por projeto, conecte ideias em um quadro e monte seus planos de estudo.',
      benefits: ['Grátis', 'Sem conta', 'Dados no seu dispositivo'],
      platforms: 'Plataformas',
      os: 'Baixar para {os}',
      zip: 'Código em ZIP',
      replay: 'Repetir a animação da pasta',
      image: 'Uma pasta verde-menta com fotos de uma floresta e um desenho do sol',
    },
    gallery: {
      label: 'Telas do Polka',
      zoom: 'Ampliar',
      cards: [
        'Estante',
        'Arraste cartões para as pastas. Selecione vários para copiar a coleção em Markdown.',
        'Seis referências de iluminação e a árvore do projeto no Polka',
      ],
      board: [
        'Quadro',
        'Desenhe e conecte referências. Veja onde cada cartão é usado e abra o quadro ou a etapa do plano.',
        'Um quadro conecta fotos de paisagens, notas e documentação',
      ],
      study: [
        'Plano de estudo',
        'Retome os estudos na primeira etapa pendente. Copie a lista em Markdown com as etapas concluídas marcadas.',
        'Um tutorial de iluminação e um plano de estudo em três etapas',
      ],
    },
    shortcuts: {
      label: 'Ações rápidas',
      capture: [
        'Anote uma ideia',
        'Com o Polka aberto, acesse a captura rápida de qualquer aplicativo. Ajuste os atalhos de teclado nas configurações.',
      ],
      paste: [
        'Cole a lista toda',
        'Cole vários links de uma vez. O Polka identifica links repetidos e carrega os títulos e as prévias disponíveis em segundo plano.',
      ],
      video: [
        'Guarde o momento',
        'A extensão para Chrome e Edge salva um link para o segundo atual no YouTube, em players do Vimeo compatíveis e em vídeos abertos diretamente no navegador.',
      ],
    },
    agents: {
      title: 'Peça ao seu agente',
      lead: 'Escolha Codex, Claude Code, Cursor ou outro cliente nas configurações de MCP do Polka. Copie o comando ou envie o pedido de conexão ao agente.',
      privacy:
        'Você pode permitir apenas leitura. O agente pode compartilhar com o modelo os materiais que consultar.',
      docs: 'Como conectar',
      label: 'Pedidos para o agente',
      setup: [
        'Conectar',
        'Conecte o Polka por MCP via stdio (--mcp --read-only). Pergunte o caminho do app e o valor de POLKA_DATA, se definido. Preserve os demais ajustes. Não peça chaves. Chame apenas library_overview e informe o total de materiais ativos e o nível de acesso.',
      ],
      today: [
        'Hoje',
        'Encontre a primeira etapa pendente na minha lista de hoje no Polka. O que dá para fazer em 15 minutos?',
      ],
      sources: [
        'Fontes',
        'Encontre no Polka três fontes sobre iluminação no Unreal Engine. Inclua o link de cada uma e explique por que é útil.',
      ],
      study: [
        'Plano',
        'Monte um plano para três noites com meus materiais do Polka sobre Lumen. Inclua um exercício por sessão. Mostre o rascunho primeiro.',
      ],
      board: [
        'Quadro',
        'Compare as referências do meu projeto de iluminação no Polka e sugira conexões para um quadro. Mantenha a biblioteca como está.',
      ],
      copy: 'Copiar pedido',
      copied: 'Copiado',
      selected: 'Selecionado · Ctrl/Cmd+C',
    },
    downloads: {
      title: 'Baixar o Polka',
      lead: 'O aplicativo está disponível em oito idiomas. Escolha a versão para seu dispositivo e faça uma cópia da biblioteca antes de atualizar.',
      release: 'Última versão',
      portable: 'Portátil',
      installer: 'Instalador',
      extension: 'Extensão',
      server: 'Servidor web',
      source: 'Código-fonte',
      notice:
        'As versões para Windows não têm assinatura digital. A versão para macOS não passou pela notarização da Apple. O sistema pode bloquear a abertura.',
      install: 'Guia de instalação',
    },
    footer: {
      label: 'Recursos',
      guide: 'Guia',
      changes: 'Novidades',
      issues: 'Relatar um erro',
      license: 'Licença MIT',
    },
    viewer: {
      label: 'Tela do aplicativo',
      close: 'Fechar',
    },
  },
  de: {
    name: 'Deutsch',
    short: 'DE',
    og: 'de_DE',
    title: 'Polka — deine persönliche Bibliothek für Links, Notizen und Dateien',
    description:
      'Sammle Links, Notizen und Dateien, verbinde sie auf einem Board und erstelle Lernpläne. Kostenlos für Windows, macOS und Linux. Ohne Konto.',
    nav: {
      top: 'Nach oben',
      skip: 'Zu den Downloads',
      label: 'Navigation',
      menu: 'Menü',
      language: 'Sprache',
      demo: 'So geht’s',
      agents: 'Agenten',
      download: 'Download',
    },
    hero: {
      lines: ['Ein Regal', 'für deine ', 'Ideen.'],
      lead: 'Speichere Links, Notizen und Dateien. Ordne sie Projekten zu, verbinde sie auf einem Board und erstelle deine eigenen Lernpläne.',
      benefits: ['Kostenlos', 'Ohne Konto', 'Lokal gespeichert'],
      platforms: 'Alle Plattformen',
      os: 'Download für {os}',
      zip: 'Quellcode (ZIP)',
      replay: 'Ordneranimation wiederholen',
      image: 'Ein mintgrüner Ordner mit Waldfotos und einer Skizze der Sonne',
    },
    gallery: {
      label: 'Ansichten in Polka',
      zoom: 'Vergrößern',
      cards: [
        'Regal',
        'Ziehe Karten in Ordner. Wähle mehrere aus, um die Sammlung als Markdown zu kopieren.',
        'Sechs Lichtreferenzen und die Projektstruktur in Polka',
      ],
      board: [
        'Board',
        'Zeichne und verbinde Quellen. Über die Verweise auf einer Karte gelangst du direkt zum Board oder zum Lernschritt.',
        'Ein Board verbindet Landschaftsbilder, Notizen und Dokumentation',
      ],
      study: [
        'Lernplan',
        'Mach beim ersten offenen Schritt weiter. Kopiere die Liste mit abgehakten Aufgaben als Markdown.',
        'Ein Tutorial zur Beleuchtung und ein Lernplan mit drei Schritten',
      ],
    },
    shortcuts: {
      label: 'Schnellzugriff',
      capture: [
        'Ideen festhalten',
        'Während Polka läuft, kannst du die Schnelleingabe in jeder App öffnen. Die Tastenkürzel lassen sich in den Einstellungen ändern.',
      ],
      paste: [
        'Listen einfügen',
        'Füge mehrere Links auf einmal ein. Polka erkennt Duplikate und lädt verfügbare Titel und Vorschaubilder im Hintergrund.',
      ],
      video: [
        'Den Moment merken',
        'Die Erweiterung für Chrome und Edge speichert Links mit Zeitstempel auf YouTube, in unterstützten Vimeo-Playern und bei direkt im Browser geöffneten Videodateien.',
      ],
    },
    agents: {
      title: 'Frag deinen Agenten',
      lead: 'Wähle in den MCP-Einstellungen von Polka Codex, Claude Code, Cursor oder einen anderen Client. Kopiere den Befehl oder schicke deinem Agenten die Anleitung.',
      privacy:
        'Du kannst den Zugriff auf das Lesen beschränken. Der Agent kann abgerufene Inhalte an sein Modell weitergeben.',
      docs: 'Verbindung einrichten',
      label: 'Anfragen an den Agenten',
      setup: [
        'Verbinden',
        'Verbinde Polka per MCP über stdio (--mcp --read-only). Frage nach dem App-Pfad und ggf. nach POLKA_DATA. Behalte die übrigen Einstellungen bei. Frage nie nach Schlüsseln. Rufe nur library_overview auf und nenne die Zahl aktiver Inhalte und die Zugriffsstufe.',
      ],
      today: [
        'Heute',
        'Suche in meiner heutigen Polka-Liste den ersten offenen Schritt. Was schaffe ich in 15 Minuten?',
      ],
      sources: [
        'Quellen',
        'Finde in Polka drei Quellen zur Beleuchtung in Unreal Engine. Gib zu jeder Quelle einen Link an und erkläre kurz, wofür sie nützlich ist.',
      ],
      study: [
        'Plan',
        'Erstelle aus meinen Polka-Materialien zu Lumen einen Lernplan für drei Abende. Gib mir pro Abend eine Übung. Zeige mir zuerst einen Entwurf.',
      ],
      board: [
        'Board',
        'Vergleiche die Referenzen meines Beleuchtungsprojekts in Polka. Schlage Verbindungen für ein Board vor. Lass die Bibliothek unverändert.',
      ],
      copy: 'Anfrage kopieren',
      copied: 'Kopiert',
      selected: 'Markiert · Strg/Cmd+C',
    },
    downloads: {
      title: 'Polka herunterladen',
      lead: 'Polka ist in acht Sprachen verfügbar. Wähle die Version für dein Gerät und sichere deine Bibliothek vor dem Update.',
      release: 'Aktuelle Version',
      portable: 'Portabel',
      installer: 'Installer',
      extension: 'Erweiterung',
      server: 'Webserver',
      source: 'Quellcode',
      notice:
        'Die Windows-Versionen sind nicht signiert. Die macOS-Version wurde von Apple nicht notarisiert. Dein System kann den Start blockieren.',
      install: 'Installation',
    },
    footer: {
      label: 'Weitere Links',
      guide: 'Anleitung',
      changes: 'Neuigkeiten',
      issues: 'Fehler melden',
      license: 'MIT-Lizenz',
    },
    viewer: {
      label: 'App-Ansicht',
      close: 'Schließen',
    },
  },
  fr: {
    name: 'Français',
    short: 'FR',
    og: 'fr_FR',
    title: 'Polka — votre bibliothèque de liens, de notes et de fichiers',
    description:
      'Enregistrez liens, notes et fichiers, reliez-les sur un tableau et créez des plans d’étude. Gratuit pour Windows, macOS et Linux. Sans compte.',
    nav: {
      top: 'Haut de page',
      skip: 'Aller aux téléchargements',
      label: 'Navigation',
      menu: 'Menu',
      language: 'Langue',
      demo: 'Découvrir',
      agents: 'Agents',
      download: 'Télécharger',
    },
    hero: {
      lines: ['Vos trouvailles', 'au même ', 'endroit.'],
      lead: 'Enregistrez vos liens, notes et fichiers. Classez‑les par projet, reliez‑les sur un tableau et créez vos plans d’étude.',
      benefits: ['Gratuit', 'Sans compte', 'Stockage local'],
      platforms: 'Plateformes',
      os: 'Télécharger pour {os}',
      zip: 'Code en ZIP',
      replay: 'Rejouer l’animation du dossier',
      image: 'Un dossier vert menthe contenant des photos de forêt et un croquis du soleil',
    },
    gallery: {
      label: 'Aperçus de Polka',
      zoom: 'Agrandir',
      cards: [
        'Étagère',
        'Glissez les fiches dans des dossiers. Sélectionnez-en plusieurs pour les copier au format Markdown.',
        'Six références sur l’éclairage et l’arborescence du projet dans Polka',
      ],
      board: [
        'Tableau',
        'Dessinez et reliez vos sources. Depuis une fiche, retrouvez les tableaux et les étapes où elle est utilisée.',
        'Un tableau reliant paysages, notes et documentation',
      ],
      study: [
        'Plan d’étude',
        'Reprenez à la première étape en attente. Copiez votre liste en Markdown en conservant les cases cochées.',
        'Un tutoriel sur l’éclairage et un plan d’étude en trois étapes',
      ],
    },
    shortcuts: {
      label: 'Actions rapides',
      capture: [
        'Notez une idée',
        'Quand Polka est en cours d’exécution, ouvrez la saisie rapide depuis n’importe quelle application. Personnalisez les raccourcis dans les réglages.',
      ],
      paste: [
        'Collez une liste',
        'Collez plusieurs liens à la fois. Polka repère les doublons et récupère en arrière-plan les titres et les aperçus disponibles.',
      ],
      video: [
        'Gardez le bon moment',
        'L’extension pour Chrome et Edge enregistre un lien vers la seconde en cours sur YouTube, dans les lecteurs Vimeo compatibles et pour les fichiers vidéo ouverts directement dans le navigateur.',
      ],
    },
    agents: {
      title: 'Demandez à votre agent',
      lead: 'Dans les réglages MCP de Polka, choisissez Codex, Claude Code, Cursor ou un autre client. Copiez la commande ou envoyez la demande de connexion à votre agent.',
      privacy:
        'Vous pouvez limiter l’accès à la lecture. L’agent peut transmettre à son modèle les contenus qu’il consulte.',
      docs: 'Guide de connexion',
      label: 'Demandes pour l’agent',
      setup: [
        'Connexion',
        'Connecte Polka via MCP sur stdio (--mcp --read-only). Demande le chemin de Polka et, si nécessaire, POLKA_DATA. Garde les autres réglages. Ne demande aucune clé. Appelle seulement library_overview et indique le nombre d’éléments actifs et le niveau d’accès.',
      ],
      today: [
        'Aujourd’hui',
        'Trouve la première étape à faire dans ma liste du jour sur Polka. Que puis-je faire en 15 minutes ?',
      ],
      sources: [
        'Sources',
        'Trouve dans Polka trois sources sur l’éclairage dans Unreal Engine. Donne un lien pour chacune et explique brièvement son intérêt.',
      ],
      study: [
        'Plan',
        'Prépare un plan sur trois soirées à partir de mes ressources Polka sur Lumen. Ajoute un exercice par séance. Montre-moi d’abord le brouillon.',
      ],
      board: [
        'Tableau',
        'Compare les images de mon projet d’éclairage dans Polka. Suggère des liens sur un tableau. Laisse la bibliothèque intacte.',
      ],
      copy: 'Copier la demande',
      copied: 'Copiée',
      selected: 'Sélectionnée · Ctrl/Cmd+C',
    },
    downloads: {
      title: 'Télécharger Polka',
      lead: 'L’application est disponible en huit langues. Choisissez la version adaptée à votre appareil et sauvegardez votre bibliothèque avant la mise à jour.',
      release: 'Dernière version',
      portable: 'Portable',
      installer: 'Installateur',
      extension: 'Extension',
      server: 'Serveur web',
      source: 'Code source',
      notice:
        'Les versions Windows ne sont pas signées. La version macOS n’a pas été notariée par Apple. Votre système peut bloquer le lancement.',
      install: 'Guide d’installation',
    },
    footer: {
      label: 'Ressources',
      guide: 'Guide',
      changes: 'Nouveautés',
      issues: 'Signaler un problème',
      license: 'Licence MIT',
    },
    viewer: {
      label: 'Aperçu de l’application',
      close: 'Fermer',
    },
  },
  ja: {
    name: '日本語',
    short: 'JA',
    og: 'ja_JP',
    title: 'Polka — リンク、メモ、ファイルをまとめる自分だけのライブラリ',
    description:
      'リンクやメモ、ファイルを保存し、ボードでつなげて学習プランを作成。Windows、macOS、Linux で無料で使えます。アカウントは不要です。',
    nav: {
      top: 'ページの先頭へ',
      skip: 'ダウンロードへ移動',
      label: 'サイト内の移動',
      menu: 'メニュー',
      language: '言語',
      demo: '使い方',
      agents: 'エージェント',
      download: 'ダウンロード',
    },
    hero: {
      lines: ['見つけたものを', 'ひとつの', '棚に。'],
      lead: 'リンク、メモ、ファイルを保存。プロジェクトごとに整理し、ボードでつなげて自分だけの学習プランを作れます。',
      benefits: ['無料', '登録不要', '端末に保存'],
      platforms: 'すべての OS',
      os: '{os} 版をダウンロード',
      zip: 'ソース ZIP',
      replay: 'フォルダのアニメーションを再生',
      image: '森の写真と太陽のスケッチが入ったミントグリーンのフォルダ',
    },
    gallery: {
      label: 'Polka の画面',
      zoom: '拡大',
      cards: [
        '本棚',
        'カードをフォルダにドラッグ。複数のカードを選択し、Markdown 形式でまとめてコピーできます。',
        'ライティングの資料 6 件とプロジェクトツリー',
      ],
      board: [
        'ボード',
        '図を描いて資料をつなぎましょう。カードから、そのカードを使っているボードや学習ステップに移動できます。',
        '風景写真、メモ、ドキュメントを線でつないだボード',
      ],
      study: [
        '学習プラン',
        '未完了のステップから再開。チェックの状態を含めてリストを Markdown 形式でコピーできます。',
        'ライティングの解説と 3 ステップの学習プラン',
      ],
    },
    shortcuts: {
      label: 'ショートカット',
      capture: [
        'ひらめきをメモ',
        'Polka の起動中はどのアプリからでもクイック入力を開けます。ショートカットは設定で変更できます。',
      ],
      paste: [
        'リストをまとめて貼り付け',
        '複数のリンクを一度に貼り付けると、重複を検出し、取得できるタイトルとプレビューをバックグラウンドで読み込みます。',
      ],
      video: [
        '今の再生位置を保存',
        'Chrome と Edge の拡張機能で、再生位置付きのリンクを保存できます。YouTube、対応する Vimeo プレーヤー、ブラウザで直接開いた動画ファイルで使えます。',
      ],
    },
    agents: {
      title: 'エージェントに相談',
      lead: 'Polka の MCP 設定で Codex、Claude Code、Cursor などのクライアントを選択。接続コマンドをコピーするか、エージェントに接続を依頼しましょう。',
      privacy:
        '読み取り専用に設定できます。エージェントが取得した資料は、利用中のモデルに送信される場合があります。',
      docs: '接続方法',
      label: 'エージェントへの依頼例',
      setup: [
        '接続',
        'ローカルの Polka を MCP（stdio）で接続してください（--mcp --read-only）。アプリのパスと、設定済みなら POLKA_DATA の値を私に確認してください。ほかの設定は維持し、キーは求めず、library_overview だけを呼び出して有効な資料の件数とアクセス権限を教えてください。',
      ],
      today: [
        '今日',
        'Polka の今日のリストから、最初の未完了ステップを見つけてください。15 分でどこまで進められますか？',
      ],
      sources: [
        '資料',
        'Polka から Unreal Engine のライティングに関する資料を 3 件探してください。リンクを添えて、それぞれが何に役立つかを簡潔に説明してください。',
      ],
      study: [
        'プラン',
        'Polka の Lumen に関する資料を使って、3 日間の夜の学習プランを作ってください。各回に実習を 1 つ入れ、まずは下書きを見せてください。',
      ],
      board: [
        'ボード',
        'Polka のライティングプロジェクトの参考画像を比較し、ボードでどうつなげるか提案してください。ライブラリは変更しないでください。',
      ],
      copy: '依頼文をコピー',
      copied: 'コピーしました',
      selected: '選択済み · Ctrl/Cmd+C',
    },
    downloads: {
      title: 'Polka をダウンロード',
      lead: 'アプリは 8 言語に対応しています。お使いの端末に合ったバージョンを選び、更新前にライブラリをバックアップしてください。',
      release: '最新リリース',
      portable: 'ポータブル版',
      installer: 'インストーラー',
      extension: '拡張機能',
      server: 'ウェブサーバー',
      source: 'ソースコード',
      notice:
        'Windows 版は未署名です。macOS 版は Apple の公証を受けていません。OS により起動がブロックされる場合があります。',
      install: 'インストール方法',
    },
    footer: {
      label: '関連リンク',
      guide: 'ガイド',
      changes: '更新履歴',
      issues: '不具合を報告',
      license: 'MIT ライセンス',
    },
    viewer: {
      label: 'アプリの画面',
      close: '閉じる',
    },
  },
  'zh-CN': {
    name: '简体中文',
    short: '中文',
    og: 'zh_CN',
    title: 'Polka — 你的个人链接、笔记和文件资料库',
    description:
      '收藏链接、笔记和文件，在白板上建立关联，制定学习计划。免费支持 Windows、macOS 和 Linux，无需注册。',
    nav: {
      top: '返回顶部',
      skip: '跳到下载区',
      label: '网站导航',
      menu: '菜单',
      language: '语言',
      demo: '使用方法',
      agents: '智能体',
      download: '下载',
    },
    hero: {
      lines: ['所有收藏，', '都在', '一处。'],
      lead: '保存链接、笔记和文件，按项目整理资料，在白板上建立关联，制定自己的学习计划。',
      benefits: ['免费使用', '无需注册', '数据保存在本机'],
      platforms: '所有平台',
      os: '下载 {os} 版',
      zip: '源码 ZIP',
      replay: '重播文件夹动画',
      image: '薄荷绿色的文件夹里装着森林照片和一张太阳草图',
    },
    gallery: {
      label: 'Polka 界面',
      zoom: '放大',
      cards: [
        '书架',
        '将卡片拖入文件夹，也可以选中多张卡片，一次复制为 Markdown。',
        '六份灯光参考资料和项目目录树',
      ],
      board: [
        '白板',
        '自由绘图，连接资料。查看卡片的使用位置，直接跳到对应的白板或学习步骤。',
        '将风景照片、笔记和文档连接起来的白板',
      ],
      study: [
        '学习计划',
        '从第一个未完成的步骤继续学习。将清单复制为 Markdown，保留完成进度。',
        '灯光教程和分三步完成的学习计划',
      ],
    },
    shortcuts: {
      label: '快捷操作',
      capture: [
        '随手记下想法',
        'Polka 运行时，可以在任何应用上方打开快速输入窗口。在设置中可以自定义快捷键。',
      ],
      paste: ['批量粘贴链接', '一次粘贴多个链接。Polka 会识别重复内容，并在后台获取可用的标题和预览图。'],
      video: [
        '记住这一秒',
        '使用 Chrome 或 Edge 扩展保存带播放时间的链接。支持 YouTube、兼容的 Vimeo 播放器以及在浏览器中直接打开的视频文件。',
      ],
    },
    agents: {
      title: '让智能体来帮忙',
      lead: '在 Polka 的 MCP 设置中选择 Codex、Claude Code、Cursor 或其他客户端。你可以复制命令，也可以把连接提示词发给智能体。',
      privacy: '可以设置为只读。智能体读取的资料可能会发送给它使用的模型。',
      docs: '连接指南',
      label: '智能体提示词',
      setup: [
        '连接',
        '请通过 MCP 的 stdio 方式连接本机 Polka（--mcp --read-only）。请向我确认应用路径和 POLKA_DATA 的值（如已设置）。保留其他配置，不要索取密钥。仅调用 library_overview，报告有效资料数量和访问权限。',
      ],
      today: ['今天', '在 Polka 的今日清单中找到第一个未完成的步骤。15 分钟内我能完成什么？'],
      sources: ['资料', '在 Polka 中找出三份关于虚幻引擎灯光的资料，附上各自的链接，并简要说明它们的用途。'],
      study: [
        '计划',
        '根据我在 Polka 中收藏的 Lumen 资料，为我安排三个晚上的学习计划。每晚加一道实践练习，先给我看草稿。',
      ],
      board: [
        '白板',
        '比较我在 Polka 灯光项目中的参考图，建议如何在白板上将它们连接起来。请保持资料库不变。',
      ],
      copy: '复制提示词',
      copied: '已复制',
      selected: '已选中 · Ctrl/Cmd+C',
    },
    downloads: {
      title: '下载 Polka',
      lead: '应用支持八种语言。请选择适合你设备的版本，并在更新前备份资料库。',
      release: '最新版本',
      portable: '便携版',
      installer: '安装程序',
      extension: '浏览器扩展',
      server: '网页服务器',
      source: '源代码',
      notice: 'Windows 版没有发布者签名，macOS 版未通过 Apple 公证流程。系统可能会阻止应用启动。',
      install: '安装指南',
    },
    footer: {
      label: '更多资源',
      guide: '使用指南',
      changes: '更新日志',
      issues: '报告问题',
      license: 'MIT 许可证',
    },
    viewer: {
      label: '应用界面',
      close: '关闭',
    },
  },
}
export const locales = Object.keys(copy)
export const pagePath = (lang) => (lang === 'ru' ? 'index.html' : lang.toLowerCase() + '.html')
export const picturePath = (lang, name) =>
  'media/' + (lang === 'ru' ? '' : lang.toLowerCase() + '/') + name + '.png'

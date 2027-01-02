export default {
  title: 'Was du mit Polka machen kannst',
  lead: 'Schau dir an, wie aus Lektionen, Screenshots und Notizen zur Beleuchtung in Unreal Engine ein Lernplan entsteht.',
  subjects: {
    capture: [
      'Links ohne Duplikate',
      'Einer der vier Links ist doppelt. Die drei neuen Karten zeigen Titelbilder aus dem Polka-Beispielprojekt.',
      [
        'Klicke auf „Hinzufügen“ und füge die Links ein. Trenne sie durch Zeilenumbrüche oder Leerzeichen.',
        'Solange Polka läuft, öffnest du die Schnelleingabe mit Ctrl+Shift+Space aus jeder App.',
        'Mit der Erweiterung für Chrome oder Edge speicherst du auf YouTube mit Alt+Shift+L einen Link zur aktuellen Stelle im Video.',
      ],
    ],
    shelf: [
      'Karten und Notizen im Regal',
      'Verschiebe drei Karten in „Referenzen“ und füge eine Notiz zu zwei Lichtvarianten hinzu.',
      [
        'Halte Ctrl gedrückt, wähle die Karten aus und ziehe sie auf einen Ordner in der Seitenleiste.',
        'Klicke im Ordner auf „Hinzufügen“, notiere deine Aufgaben und öffne die gespeicherte Karte im Regal.',
        'Das Kürzel Ctrl+K für die Suche in der Bibliothek kannst du in den Einstellungen ändern.',
      ],
    ],
    gallery: [
      'Galerie ohne Zuschnitt',
      'Alle fünf Bilder werden größer. Das Panorama und die Aufnahmen im Hochformat bleiben vollständig sichtbar.',
      [
        'Öffne die Galerie und wähle im Sortiermenü „Große Karten“.',
        'Mit dem Filter „Bilder“ siehst du nur Fotos und Illustrationen.',
        'Wähle unter „Ordneransicht“ die Option „Auch Inhalte aus Unterordnern“, um Aufnahmen aus verschiedenen Unterordnern zu vergleichen.',
      ],
    ],
    detail: [
      'Aufgaben und Links auf einer Karte',
      'Hake „Schatten vergleichen“ ab, öffne die Lektion über Nebel und kehre zur Karte zurück. Zwei von drei Aufgaben sind erledigt.',
      [
        'Klicke auf das Plus neben „Aufgaben“ oder „Links“, um eine Aufgabe hinzuzufügen oder mehrere Links auf einmal einzufügen.',
        'Beim Abhaken ändert sich die entsprechende Zeile in der Markdown-Notiz. So brauchst du nur eine Liste zu führen.',
        'Klicke im Editor auf „Aufräumen“. Wähle aus, welche Zeilen du in Aufgaben umwandeln und welche Links du separat auflisten möchtest.',
      ],
    ],
    board: [
      'Verbindungen auf dem Board',
      'Verschiebe eine Haftnotiz und verbinde sie mit der daneben. Die beiden bisherigen Verbindungen bleiben erhalten.',
      [
        'Wähle Karten im Regal aus und klicke auf „Aufs Board“.',
        'Drücke N für eine neue Haftnotiz. Ziehe eine Linie von einem Punkt am Rand der Notiz zu einem anderen Block.',
        'Polka speichert das Board automatisch. Über „Als PNG speichern“ kannst du ein Bild davon teilen.',
      ],
    ],
    focus: [
      'Eine Idee im Fokus',
      'Im Fokus siehst du nur die Haftnotiz und die beiden damit verbundenen Karten.',
      [
        'Wähle die Haftnotiz aus und klicke auf „Fokus“. Wähle in der Ansicht „Direkt verbundene Elemente“ die Option „Andere ausblenden“.',
        'Mit „Alle verbundenen Elemente“ folgst du den Verbindungen über den ersten Schritt hinaus.',
        'Mit Esc kehrst du zur vorherigen Ansicht zurück. Alle Blöcke bleiben an ihrem Platz.',
      ],
    ],
    study: [
      'Dein Lernplan für heute',
      'Klicke in der Lektion zu Lumen auf „Gelernt“. Die Lektion über Nebel öffnet sich und im Lernplan sind noch zwei Schritte offen.',
      [
        'Ziehe Karten in die Liste „Heute“ und bringe die Schritte in die gewünschte Reihenfolge.',
        'Beim nächsten Öffnen der Liste zeigt Polka den ersten offenen Schritt.',
        'Aktiviere auf dem Board „Fortschritt anzeigen“ und wähle eine Lernliste aus. So kannst du deren Schritte direkt auf den Karten abhaken.',
      ],
    ],
    storage: [
      'Dateien und Sicherungen',
      'In den Einstellungen findest du den Pfad zu deinen Anhängen und die Schaltfläche „ZIP speichern“.',
      [
        'Standardmäßig speichert Polka Dateien auf deinem Computer. Unter „Bibliothek“ kannst du den Ordner öffnen.',
        'Für eine einmalige Übertragung speicherst du die ZIP-Datei unter „Sicherung“ und stellst sie in einer leeren Bibliothek wieder her.',
        'Wähle zum Synchronisieren einen Ordner in deinem Cloud-Speicher. Warte, bis alle Dateien übertragen sind, bevor du den zweiten Computer verbindest.',
      ],
    ],
    agents: [
      'Einen Agenten verbinden',
      'Öffne in den Einstellungen „Agenten · MCP“, wähle Claude Code und kopiere den Prompt.',
      [
        'Der Client startet Polka lokal mit --mcp und kommuniziert über stdio mit der App.',
        'Polka trägt den Programmpfad ein, daher brauchst du weder eine HTTP-URL noch den Pfad zur Datenbank.',
        'Sende den Prompt nur an einen vertrauenswürdigen Agenten, da er Texte aus der Bibliothek an den Modellanbieter senden kann.',
      ],
    ],
  },
  preview: {
    title: 'In Entwicklung',
    notice:
      'Diese Funktionen sind im Test-Build verfügbar. In Polka {version} sind sie noch nicht enthalten.',
    settings: 'Einstellungen → Tastenkürzel → In jeder App → Referenzfenster',
    explore: 'Neue Funktionen ansehen',
    shortcuts: {
      reference: [
        'Referenzfenster im Vordergrund',
        'Solange Polka läuft, blendet das Kürzel das Fenster ein oder aus. Darin wählst du mit Ctrl+K ein anderes Board oder Material. Ist das Kürzel belegt, öffne das Fenster im Polka-Menü und lege in den Einstellungen ein anderes fest.',
      ],
      tabs: [
        'Neuer Tab in der Desktop-App',
        'Wähle einen Ordner oder ein Board. Ctrl+W schließt den Tab, Ctrl+Shift+T öffnet ihn wieder. Im Browser verwendest du die Tab-Schaltflächen in Polka.',
      ],
      images: [
        'Schnellansicht für Bilder',
        'Setze den Fokus auf ein Bild im Regal oder auf dem Board und drücke Q. Blättere mit den Pfeiltasten. Enter öffnet die Karte, Esc führt zurück. Im Regal wählst du Bilder mit der Leertaste aus. Halte die Leertaste beim Ziehen gedrückt, um das Board zu verschieben.',
      ],
    },
    screens: {
      picker: 'Board oder Material auswählen',
      preview: 'Bilder durchsehen und auswählen',
    },
    examples: {
      reference: [
        'Das Board im Blick behalten',
        'Referenzfenster mit drei Bildern, einer Notiz zum Licht und einem Regler für die Deckkraft',
        [
          'Öffne das Referenzfenster im Polka-Menü oder über das Symbol in der Taskleiste. Wähle ein Board oder eine Karte aus der Bibliothek und passe die Deckkraft an. Das Fenster bleibt im Vordergrund.',
          'Öffne einen Ordner und ein Board in benachbarten Tabs. Wenn du zum Ordner zurückkehrst, bleiben Suche und Auswahl erhalten.',
        ],
      ],
      selection: [
        'Von der Suche aufs Board',
        'Zwei Tabs und drei ausgewählte Karten für das Board',
        [
          'Suche in einem Ordner, auch in dessen Unterordnern oder in der ganzen Bibliothek. Speichere eine Sammlung nach Ordner, Tags, Typ und Datum. Neue Treffer kommen automatisch hinzu.',
          'Vergleiche Bilder mit Q. Markiere im Regal die passenden Bilder und wähle „Aufs Board“. Polka überspringt Karten, die schon dort sind.',
          'Im Kartenmenü ist „Heute“ direkt erreichbar. Die Befehle zum Kopieren, Exportieren und Teilen einer Datei stehen zusammen.',
        ],
      ],
      passage: [
        'Zur passenden Stelle springen',
        'Treffer für Lumen in einer Notiz zur Bildtiefe',
        [
          'Öffne eine Notiz aus den Suchergebnissen. In der Trefferleiste springt Enter zum nächsten Treffer und Shift+Enter zum vorherigen. Esc führt zurück zu den Ergebnissen.',
          'Ab macOS 13 kannst du die lokale Texterkennung für englischen und russischen Text in PNG- und JPEG-Bildschirmfotos aktivieren.',
        ],
      ],
      reader: [
        'Weiterlesen',
        'PDF mit Seitenminiaturen links und hervorgehobener aktueller Seite',
        [
          'Scrolle durch das PDF oder springe über die Miniaturen links direkt zu einer Seite. Blende die Seitenleiste zum Lesen aus.',
          'Polka merkt sich Leseposition und Zoom. Audio und Video bleiben an der gespeicherten Stelle pausiert, bis du die Wiedergabe startest.',
        ],
      ],
    },
  },
}

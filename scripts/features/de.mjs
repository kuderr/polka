export default {
  title: 'Was du mit Polka machen kannst',
  lead: 'Schau dir an, wie aus Lektionen, Screenshots und Notizen zur Beleuchtung in Unreal Engine ein Lernplan entsteht.',
  subjects: {
    capture: [
      'Die Bibliothek füllen',
      'Einer der vier Links ist doppelt. Die drei neuen Karten zeigen Titelbilder aus dem Polka-Beispielprojekt.',
      [
        'Klicke auf „Hinzufügen“ und füge die Links ein. Trenne sie durch Zeilenumbrüche oder Leerzeichen.',
        'Wähle „Hinzufügen → Ordner“. Markiere im Ordnerbaum die Dateien und Unterordner, die du kopieren möchtest. Polka überspringt Dateien mit gleichem Inhalt.',
        'Bei Karten ohne Titelbild zeigt Polka nach Möglichkeit die erste PDF-Seite oder ein Einzelbild aus dem Video.',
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
        'Ziehe von einer freien Stelle aus einen Rahmen um die gewünschten Blöcke. Zum Verschieben der Arbeitsfläche ziehst du mit gedrückter Leertaste oder mit der mittleren Maustaste.',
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
  screens: {
    settings: 'Tastenkürzel einrichten',
    picker: 'Board oder Material auswählen',
  },
  examples: {
    quick: [
      'Eine Notiz aus jeder App',
      'Schnelleingabe über einem Text zum Licht im Wald',
      [
        'Solange Polka läuft, öffnest du die Schnelleingabe mit Ctrl+Shift+Space aus jeder App.',
        'Schreibe deine Idee auf und drücke Ctrl+Enter. Polka speichert die Notiz im Eingang und du kannst direkt weiterschreiben.',
      ],
    ],
    browser: [
      'Seite und Screenshot aus dem Browser',
      'Lektion über Licht im Nebel in einem Browser mit der Polka-Erweiterung',
      [
        'Mit der Polka-Erweiterung für Chrome oder Edge speicherst du die Seite mit Alt+Shift+H.',
        'Du hast auf derselben Seite ein passendes Bild gefunden? Alt+Shift+K ergänzt die vorhandene Karte um einen Screenshot.',
        'Mit der Erweiterung für Chrome oder Edge speicherst du auf YouTube mit Alt+Shift+L einen Link zur aktuellen Stelle im Video.',
      ],
    ],
    reference: [
      'Das Board im Blick behalten',
      'Board mit drei Bildern und einer Notiz über der Polka-Website im Browser',
      [
        'Mit Alt+Shift+R zeigst oder verbirgst du das Fenster über anderen Apps. Wähle ein Board oder eine Karte und passe die Deckkraft an.',
        'Wähle „Board entsperren“, um Karten zu verschieben oder Fotos vom Computer hineinzuziehen. Polka speichert die Änderungen im Board.',
        'Ist das Kürzel belegt, öffne das Fenster im Polka-Menü und ändere das Kürzel in den Einstellungen. Ctrl+K öffnet die Suche im Fenster.',
      ],
    ],
    selection: [
      'Von der Suche aufs Board',
      'Zwei Tabs und drei ausgewählte Karten für das Board',
      [
        'Suche in einem Ordner, auch in dessen Unterordnern oder in der ganzen Bibliothek. Speichere eine Sammlung nach Ordner, Tags, Typ und Datum. Neue Treffer kommen automatisch hinzu.',
        'Öffne einen Ordner und ein Board in benachbarten Tabs. Wenn du zum Ordner zurückkehrst, bleiben Suche und Auswahl erhalten.',
        'Markiere im Regal die Karten mit der Leertaste und wähle „Aufs Board“. Polka überspringt Karten, die schon dort sind.',
      ],
    ],
    preview: [
      'Durch Karten blättern',
      'Karte mit Foto und Vorschaubildern',
      [
        'Öffne eine Karte per Klick oder mit Enter. Blättere mit den Pfeiltasten oder wähle unten ein Vorschaubild. Ein Klick vergrößert das Foto. Z schaltet auf Vollbild um. Mit Esc verlässt du das Vollbild, mit einem zweiten Druck schließt du die Karte.',
        'Mit I blendest du den Infobereich in beiden Ansichten ein oder aus. Die Notiz bleibt unter dem Foto. Polka merkt sich deine Wahl auf diesem Gerät.',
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
        'Wähle bei PDF und PPTX links eine Miniatur oder gib unten die Seiten- oder Foliennummer ein.',
        'Polka merkt sich Leseposition und Zoom. Audio und Video laufen beim Starten an der gespeicherten Stelle weiter.',
        'Unter „Lesen“ kannst du CSV- und TSV-Zeilen durchsuchen, JSON-Zweige aufklappen und formatiertes Markdown lesen.',
        'Die Vorschau von DOCX, XLSX und PPTX vereinfacht das Layout. Formeln werden nicht neu berechnet.',
      ],
    ],
  },
}

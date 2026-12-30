export default {
  title: 'Polka auf deinem eigenen Server',
  lead: 'Für die Arbeit an einem Computer reicht die Desktop-App. Möchtest du dieselbe Bibliothek auf mehreren Geräten öffnen, starte Polka auf deinem eigenen Linux-Server.',
  labels: {
    install: 'Installieren und starten',
    check: 'Status prüfen',
    stop: 'Anhalten',
    start: 'Starten',
    linger: 'Nach der Abmeldung weiterlaufen',
    remove: 'Dienst entfernen',
    tunnel: 'SSH-Tunnel öffnen',
    address: 'Adresse auf deinem Computer',
    key: 'Pfad zur Schlüsseldatei',
    copy: 'Kopieren',
    copied: 'Kopiert',
    retry: 'Markiert · Ctrl/Cmd+C',
  },
  sections: {
    server: [
      'Polka unter Linux installieren',
      'Du brauchst Linux x64 mit glibc 2.36 oder neuer, systemd --user, curl, unzip und sha256sum.',
      [
        'Melde dich auf dem Server mit dem Benutzerkonto an, dem die Bibliothek gehören soll. Führe den Installationsbefehl ohne sudo aus.',
        'Das Installationsprogramm lädt den Server herunter, prüft die SHA-256-Prüfsumme und startet Polka im Hintergrund. Es zeigt dir den Pfad zur Schlüsseldatei an.',
        'Standardmäßig liegt die Bibliothek in ~/.local/share/Polka/Library. Jeweils nur ein Polka-Prozess kann diesen Ordner öffnen. Mehrere Geräte können sich mit ihm verbinden.',
      ],
    ],
    service: [
      'Den Dienst verwalten',
      'Polka startet bei der Anmeldung unter Linux. Führe die Befehle auf dem Server mit demselben Benutzerkonto aus.',
      [
        'Prüfe den Dienst mit systemctl --user. Der Status active (running) zeigt an, dass der Server läuft.',
        'Um den Server vorübergehend anzuhalten, stoppe den Dienst. Wenn du ihn wieder brauchst, führe den Startbefehl aus.',
        'Mit loginctl enable-linger läuft Polka nach der Abmeldung von SSH weiter und startet nach einem Neustart schon vor deiner ersten Anmeldung. Das gilt für alle Dienste deines Benutzerkontos.',
        'Wenn du den Dienst entfernst, startet Polka nicht mehr automatisch. Das Programm und die Bibliothek bleiben auf der Festplatte.',
      ],
    ],
    remote: [
      'Einen SSH-Tunnel öffnen',
      'Wenn du dich bereits per SSH mit deinem Server verbindest, kannst du darüber auch auf Polka zugreifen. Gib den Serverport nicht für das Internet frei.',
      [
        'Ersetze user@host im Befehl durch deinen Linux-Benutzernamen und die Serveradresse. Lass das @ dazwischen stehen. Führe den Befehl auf dem Computer aus, von dem aus du arbeiten möchtest.',
        'Solange der Tunnel aktiv ist, leitet er Verbindungen von Port 37842 auf deinem Computer an Port 37841 auf dem Server weiter. Verwende zur Anmeldung die lokale Adresse in diesem Abschnitt.',
        'Falls auf dem Server schon ein privater HTTPS-Reverse-Proxy läuft, kannst du ihn so einrichten, dass er Anfragen an Port 37841 auf 127.0.0.1 weiterleitet. Verwende dann die Adresse des Proxys.',
      ],
    ],
    login: [
      'Bei der Bibliothek anmelden',
      'Alle Geräte verwenden denselben Schlüssel. Wer den Server erreicht und den Schlüssel kennt, kann alle deine Inhalte lesen, ändern und löschen. Es gibt keine getrennten Konten oder Passwörter.',
      [
        'Öffne auf dem Server die Datei access.key unter dem bei der Installation angezeigten Pfad und kopiere den gesamten Inhalt. Behalte den Schlüssel für dich. Die Erweiterung hat einen eigenen Schlüssel namens capture.key, der nur das Hinzufügen von Inhalten erlaubt.',
        'Öffne die Adresse des Tunnels im Browser, füge den Schlüssel in das Feld „Zugangsschlüssel“ ein und klicke auf „Anmelden“. Der Browser speichert den Schlüssel in deinem Profil. Wähle auf einem gemeinsam genutzten Computer „Einstellungen → Abmelden“ und schließe alle Polka-Tabs.',
        'Wähle in der App „Einstellungen → Bibliothek → Andere Bibliothek verbinden“. Gib dieselbe Adresse und denselben Schlüssel ein und klicke auf „Verbinden“. Deine lokale Bibliothek bleibt auf diesem Computer.',
      ],
    ],
    revoke: [
      'Den Schlüssel ersetzen',
      'Sobald du den gemeinsamen Schlüssel ersetzt, verliert der alte Schlüssel auf allen Geräten seine Gültigkeit.',
      [
        'Speichere deine Änderungen und halte den Polka-Dienst auf dem Server an.',
        'Verschiebe access.key in einen privaten Ordner außerhalb der Bibliothek. Falls Unbefugte den Schlüssel gesehen haben könnten, verschiebe auch capture.key. Lass polka.sqlite und den Ordner files an ihrem Platz.',
        'Starte den Dienst. Polka erstellt neue Schlüssel für die verschobenen Dateien. Deine Karten und Anhänge bleiben erhalten.',
        'Melde dich in deinen Browsern erneut an und verbinde die Desktop-Apps neu. Wenn du capture.key ersetzt hast, kopiere die neuen Verbindungsdaten für die Erweiterung.',
      ],
    ],
    trouble: [
      'Wenn die Verbindung nicht klappt',
      'Prüfe zuerst den Dienst, dann den Tunnel und zuletzt den Schlüssel.',
      [
        'Falls systemctl --user nicht verfügbar ist, melde dich direkt auf dem Server mit dem Konto an, über das du Polka installiert hast. Prüfe, ob die systemd-Benutzerinstanz für dieses Konto läuft.',
        'Startet der Dienst nicht, prüfe, ob Port 37841 belegt ist oder ein anderer Polka-Prozess den Bibliotheksordner bereits geöffnet hat.',
        'Lädt die Seite nicht, prüfe die SSH-Verbindung und Port 37842 auf deinem Computer. Öffne den Tunnel nach einem Verbindungsabbruch erneut.',
        'Wird der Schlüssel abgelehnt, kopiere den Inhalt der aktuellen Datei access.key auf dem Server. Mit dem Dateipfad oder dem Schlüssel der Erweiterung kannst du dich nicht anmelden.',
      ],
    ],
  },
}

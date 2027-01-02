<p align="center">
  <img src="assets/polka.png" width="82" height="82" alt="Polka">
</p>
<h1 align="center">Polka</h1>
<p align="center"><b>Eine kostenlose lokale Bibliothek für Links, Notizen und Dateien.</b><br>Sammle Quellen, verknüpfe sie auf einem Board und erstelle einen Lernplan. Du brauchst kein Konto.</p>
<p align="center">
  <a href="https://kuderr.github.io/polka/de.html">Website</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest">Download</a> ·
  <a href="docs/GUIDE.md">Anleitung</a> ·
  <a href="docs/MCP.md">Agenten verbinden</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip">Quellcode (ZIP)</a>
</p>
<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <b>Deutsch</b> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>
<p align="center">
  <a href="https://github.com/kuderr/polka/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kuderr/polka/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/kuderr/polka/releases"><img alt="Aktuelle Version" src="https://img.shields.io/github/v/release/kuderr/polka?label=Polka&color=36735c"></a>
</p>

<img src="site/media/de/board.png" alt="Board zur Beleuchtung in Unreal Engine mit den ursprünglichen Quellen, Notizen und Übungen.">

<p align="center">
  <a href="https://kuderr.github.io/polka/features-de.html"><b>Funktionen</b></a> · Videos mit deutscher Benutzeroberfläche<br>
  <a href="https://kuderr.github.io/polka/server-de.html"><b>Auf einem Server starten</b></a> · Linux, systemd und ein SSH-Tunnel
</p>

Die App, die Browsererweiterung und die [Website](https://kuderr.github.io/polka/de.html) sind in acht Sprachen verfügbar. Die Sprache der App wählst du unter **Einstellungen → Allgemein → Sprache**. Die Website übernimmt die Sprache deines Browsers, bis du selbst eine auswählst. Mit **Systemsprache** kehrst du zur automatischen Auswahl zurück.

## Das Beispiel ausprobieren

1. Wähle in einer leeren Bibliothek **Beispiel mit Unreal Engine ausprobieren**. Du erhältst sechs Karten und einen Lernplan mit drei Schritten für **Heute**.
2. Füge mehrere Links auf einmal ein. Polka erkennt Duplikate und lädt verfügbare Titel und Vorschaubilder im Hintergrund.
3. Wähle Karten aus und klicke auf **Aufs Board**. Mit `N` erstellst du eine Haftnotiz, mit `C` verbindest du zwei Blöcke und mit `Shift+1` zeigst du das ganze Board im Fenster an.
4. Kehre zum Regal zurück und ziehe eine Karte auf **Heute** in der Projektleiste. Wenn du die Liste wieder öffnest, machst du beim ersten offenen Schritt weiter.

Um einen Kursordner zu kopieren, wähle [**Hinzufügen → Ordner**](docs/FOLDER_IMPORT.md). Markiere die Dateien im Ordnerbaum und prüfe die Auswahl unter **Karte**. Unter **Übersprungene Dateien** siehst du Duplikate und weitere Ausschlussgründe.

Klicke mit der rechten Maustaste auf einen Ordner, eine Auswahl von Karten, einen Lernschritt oder ein Element auf dem Board, um die verfügbaren Aktionen zu sehen. Du kannst das Element auch mit der Tastatur ansteuern und `Shift+F10` drücken. Per Rechtsklick auf eine freie Stelle kannst du im Regal einen Link einfügen oder auf dem Board eine Haftnotiz platzieren.

[Ordnersynchronisierung einrichten](https://kuderr.github.io/polka/de.html#sync) · [Agenten verbinden](https://kuderr.github.io/polka/de.html#connect) · [Reaktionszeiten bei 10.000 bis 100.000 Karten vergleichen](https://kuderr.github.io/polka/de.html#speed)

## Installation

Wenn du Polka auf einem Computer nutzt, reicht die Desktop-App. Sie enthält die Bibliothek, die Weboberfläche und den MCP-Server.

Die Desktop-App prüft standardmäßig täglich auf Änderungen und bewahrt [Sicherungen](docs/BACKUPS.md) einen Tag lang auf. Teile Karten oder ein Board als [`.polka`-Datei](docs/EXCHANGE.md).

| Plattform | Download |
| --- | --- |
| Windows x64 · WebView2 | [Portable EXE](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [Installationsprogramm](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple Silicon und Intel | [Universelles DMG](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [DEB-Paket](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome und Edge | [Erweiterung (ZIP)](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) |
| Eigener Server | [Optionaler Server für alle drei Plattformen](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) |
| Quellcode | [ZIP der veröffentlichten Version](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [Aktueller Stand von main](https://github.com/kuderr/polka/archive/refs/heads/main.zip) |

Die Windows-Programme sind nicht digital signiert. Die macOS-App wurde von Apple nicht notarisiert. Dein Betriebssystem kann den Start blockieren. Vergleiche die Prüfsumme der heruntergeladenen Datei mit den [SHA-256-Prüfsummen](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt). Unter Debian führst du im Downloadordner `sudo apt install ./Polka-linux-amd64.deb` aus.

Über **Einstellungen → Bibliothek → Website öffnen** öffnest du die Bibliothek der Desktop-App im Browser. Neue Einträge aus der Erweiterung oder über MCP erscheinen automatisch im geöffneten Fenster. Auf GitHub Pages liegt nur die öffentliche Produktwebsite.

## Mit Quellen arbeiten

| Regal | Lernliste |
| --- | --- |
| ![Projektordner und sechs Karten mit Quellen zur Beleuchtung](site/media/de/cards.png) | ![Lektion zur Beleuchtung und drei Lernschritte für heute](site/media/de/study.png) |
| Ziehe Karten in Ordner, ordne sie neu an oder sortiere sie nach Datum. | Ändere die Reihenfolge der Schritte und hake erledigte Aufgaben ab. |

Du kannst für jeden Ordner festlegen, ob Einträge aus Unterordnern erscheinen. Die **Galerie** zeigt Bilder ohne Zuschnitt. Öffne die Vorschau deiner Markdown-Notizen mit Aufgaben und Links. Wähle auf dem Board eine Karte und dann **Fokus → Alle verbundenen Elemente**, um die ganze Kette zu sehen. Halte deinen Fortschritt auf dem Board oder in einer ausgewählten Lernliste fest.

- Klicke in der Seitenleiste neben [**Intelligente Sammlungen**](docs/GUIDE.md#smart-collections) auf **+**. Filtere nach Ordner, Tags, Typ oder Datum. Neue Treffer kommen automatisch hinzu.
- Klicke auf die große [Dokumentvorschau](docs/PREVIEW.md#document-thumbnails) in der Karte, um die Datei zu lesen. Mit `Z` wechselst du ins Vollbild. Mit `I` blendest du in der Karte den Infobereich ein oder aus.
- Wähle im Menü einer Karte **Verwendet in**. Von dort gelangst du zu ihrem Ordner, zum passenden Lernschritt oder zu ihrer Position auf einem Board.
- Mit **Als Markdown kopieren** im Ordner- oder Listenmenü kopierst du Titel und Links. Bei Lernlisten werden die Kontrollkästchen samt aktuellem Stand übernommen, bei Notizen und Dateien nur die Titel. Mit `Shift+M` kopierst du die ausgewählten Karten.
- Solange Polka läuft, öffnest du die **Schnelleingabe** mit `Ctrl+Shift+Space` aus jeder App. Starte eine fünfminütige Sitzung, um mehrere Links aus der Zwischenablage zu sammeln. Prüfe sie vor dem Speichern.
- Wähle im Menü der Desktop-App [**Referenzfenster**](docs/REFERENCE.md), damit das Board im Vordergrund bleibt. Ist das Kürzel verfügbar, blendest du das Fenster mit `⌥⇧R` auf dem Mac oder `Alt+Shift+R` unter Windows und Linux ein und aus. Wähle **Board entsperren**, um Karten zu verschieben und Bilder hineinzuziehen.
- Mit `Ctrl+K` öffnest du die **Suche**. `Ctrl+B` blendet die Seitenleiste ein oder aus. In der Desktop-App wechselst du mit `Ctrl+1` bis `Ctrl+8` zum jeweiligen Tab und mit `Ctrl+9` zum letzten Tab. `Alt+1` öffnet das Regal, `Alt+2` die Galerie, `Alt+3` die Liste und `Alt+4` das Board. Unter macOS verwendest du `⌘` statt `Ctrl` und `⌥` statt `Alt`. Unter **Einstellungen → Tastenkürzel** kannst du die Kürzel für die Ansichten ändern.
- Unter **Einstellungen → Allgemein → Design** kannst du **Hell** oder **Dunkel** wählen. Mit **System** übernimmt Polka die Einstellung deines Geräts.

### Chrome und Edge

[Verbinde die entpackte Erweiterung](https://kuderr.github.io/polka/de.html#clipper). Öffne Polka auf diesem Computer und klicke in der Erweiterung auf „Verbinden“. Bestätige die Verbindung in Polka, wenn die sechs Ziffern übereinstimmen.

**Standardkürzel** · `Alt+Shift+H` Seite oder markierte Tabs speichern · `Alt+Shift+J` mit Tags speichern · `Alt+Shift+K` mit Bildschirmfoto speichern · `Alt+Shift+L` aktuelle Videoposition speichern.

Auf dem Mac drückst du `Option` statt `Alt`.

## Einen Agenten verbinden

Öffne in der Desktop-App **Einstellungen → Agenten · MCP** und wähle deinen Agenten aus der Liste. Du siehst zwei Blöcke mit jeweils einem Kopiersymbol.

- Für die manuelle Einrichtung kopierst du den **Verbindungsbefehl** und führst ihn im Terminal aus. Steht im Block eine Konfiguration, füge sie in die Einstellungen deines Clients ein.
- Soll dein Agent die Verbindung einrichten, kopiere den **Prompt für den Agenten** und sende ihn im Chat.

Sobald die Verbindung steht, kannst du den Agenten um einen Lernplan bitten.

> Finde in meiner Bibliothek drei gespeicherte Quellen zur Beleuchtung in Unreal Engine. Schlage zu jeder Quelle eine praktische Übung vor. Zeig mir den Plan, bevor du ihn speicherst.

Standardmäßig können Agenten Einträge lesen und hinzufügen. Nur mit **Vollzugriff** können sie Karten in den Papierkorb verschieben. Über MCP lässt sich der Papierkorb nicht leeren. Kompatible Clients bieten die Prompts `today`, `sources`, `study` und `board` an. Hier findest du die [Verbindungseinstellungen](site/media/de/preferences.png) und [Beispiele für Codex, Claude Code, Cursor und weitere Clients](docs/MCP.md).

### Eigenständiger MCP-Server (optional)

Führe auf dem Computer mit deiner Bibliothek einen der Befehle aus. Das Skript überprüft die SHA-256-Prüfsumme der ZIP-Datei und installiert nur den Server. Deine Clienteinstellungen bleiben unverändert.

**Windows x64 · PowerShell 5.1+**

```powershell
& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p } finally { [IO.File]::Delete($p) } }
```

**macOS · Linux x86_64**

```sh
curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh
```

Verwende den angezeigten Pfad mit dem Argument `--mcp`. Für die Registrierung in Codex gibt es die Option `-Client codex` oder `--client codex`. [Erster Start und Beispiele](docs/MCP.md#standalone-installation).

## Deine Daten

Polka speichert deine Bibliothek lokal. Wenn du die Linkvorschau aktivierst, ruft Polka öffentliche Websites auf. Ein Agent kann abgerufene Texte an den Anbieter seines Modells senden.

- **Zum Synchronisieren ohne Server** öffnest du auf beiden Computern **Einstellungen → Bibliothek → Ordner wählen**. Wähle einen lokalen Ordner in iCloud Drive, OneDrive, Dropbox oder einem ähnlichen Dienst. Warte, bis der erste Computer alles hochgeladen hat. Wähle erst dann auf dem zweiten Computer denselben Ordner aus. Polka speichert darin deine Dateien und den Bibliothekskatalog. Deine Cloud-App übernimmt die Übertragung. Jeder Computer behält seine eigene lokale SQLite-Datenbank. Arbeite jeweils nur an einem Computer. Bei widersprüchlichen Änderungen sichert Polka beide Versionen und bittet dich, eine auszuwählen. Der Ordner ist unverschlüsselt. [Ordner einrichten und Daten wiederherstellen](docs/FOLDERS.md).
- **Für eine einmalige Übertragung** wählst du **Einstellungen → Sicherung → ZIP speichern**. Importiere das Archiv in eine leere Bibliothek, etwa auf einem neuen Mac. Bewahre die ZIP-Datei sicher auf, da sie deine Materialien unverschlüsselt enthält.
- **Um dieselbe Datenbank auf mehreren Geräten zu nutzen**, kannst du [Polka auf einem Linux-Server ausführen](docs/SERVER.md) und dich über einen SSH-Tunnel oder per HTTPS im privaten Netzwerk verbinden. Öffne in der Desktop-App **Einstellungen → Bibliothek → Andere Bibliothek verbinden**.

## Entwicklung

Installiere Node.js ab Version 24.13, Rust und die [für Tauri 2 benötigten Pakete](https://v2.tauri.app/start/prerequisites/). Wenn du nur den Server kompilierst, brauchst du keine Desktop-Bibliotheken.

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
```

Mit diesen Befehlen erstellst du im Projektverzeichnis den eigenständigen Server und führst die Tests aus.

```sh
npm run server
npm test
npm run test:browser
npm run test:load
```

Für die Browsertests kannst du Chrome installieren oder `npm exec -- playwright-core install chromium --no-shell` ausführen und `CHROME_CHANNEL=chromium` setzen. Die Desktop-App basiert auf Tauri 2. React und shadcn/ui stellen die Oberfläche dar. Rust übernimmt die Anbindung an SQLite, den lokalen HTTP-Server und MCP.

[Anleitung zum Kompilieren](docs/GUIDE.md#development) · [Tests und Leistungsmessungen](docs/STATUS.md) · [Website und Veröffentlichungen](docs/PUBLISHING.md) · [Änderungsprotokoll](CHANGELOG.md) · [Hinweise zu Drittanbietern](docs/THIRD_PARTY.txt)

## Lizenz

Polka steht unter der [MIT-Lizenz](LICENSE). Wenn du Kopien oder wesentliche Teile der Software weitergibst, füge den Urheberrechtsvermerk und die Nutzungserlaubnis bei. Für Komponenten von Drittanbietern gelten die jeweiligen Lizenzen.

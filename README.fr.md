<p align="center">
  <img src="assets/polka.png" width="82" height="82" alt="Polka">
</p>
<h1 align="center">Polka</h1>
<p align="center"><b>Une bibliothèque locale et gratuite pour vos liens, notes et fichiers.</b><br>Rassemblez vos sources, reliez-les sur un tableau et préparez un plan d’étude. Aucun compte requis.</p>
<p align="center">
  <a href="https://kuderr.github.io/polka/fr.html">Site web</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest">Télécharger</a> ·
  <a href="docs/GUIDE.md">Guide d’utilisation</a> ·
  <a href="docs/MCP.md">Connecter un agent</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip">Code source (ZIP)</a>
</p>
<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <b>Français</b> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>
<p align="center">
  <a href="https://github.com/kuderr/polka/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kuderr/polka/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/kuderr/polka/releases"><img alt="Dernière version" src="https://img.shields.io/github/v/release/kuderr/polka?label=Polka&color=36735c"></a>
</p>

<img src="site/media/fr/board.png" alt="Tableau sur l’éclairage dans Unreal Engine avec les sources d’origine, des notes et des exercices.">

<p align="center">
  <a href="https://kuderr.github.io/polka/features-fr.html"><b>Fonctions</b></a> · Vidéos avec l’interface en français<br>
  <a href="https://kuderr.github.io/polka/server-fr.html"><b>Lancer sur un serveur</b></a> · Linux, systemd et tunnel SSH
</p>

L’application, l’extension de navigateur et le [site web](https://kuderr.github.io/polka/fr.html) sont disponibles en huit langues. Choisissez la langue de l’application dans **Réglages → Général → Langue**. Le site reprend la langue de votre navigateur jusqu’à ce que vous en choisissiez une autre. Sélectionnez **Langue du système** pour rétablir la détection automatique.

## Découvrir Polka avec un exemple

1. Dans une bibliothèque vide, choisissez **Essayer avec un exemple Unreal Engine**. Vous obtenez six fiches et un plan en trois étapes dans la liste **Aujourd’hui**.
2. Collez plusieurs liens à la fois. Polka repère les doublons et récupère en arrière-plan les titres et les aperçus disponibles.
3. Sélectionnez des fiches et cliquez sur **Au tableau**. Appuyez sur `N` pour ajouter un pense-bête, sur `C` pour relier deux blocs et sur `Shift+1` pour afficher tout le tableau.
4. Revenez à l’étagère et faites glisser une fiche sur **Aujourd’hui** dans le volet des projets. À la prochaine ouverture de la liste, vous reprendrez à la première étape encore à faire.

Pour copier un dossier de cours, choisissez [**Ajouter → Dossier**](docs/FOLDER_IMPORT.md). Cochez les fichiers dans l’arborescence et vérifiez la sélection dans **Carte**. Ouvrez **Fichiers ignorés** pour voir les doublons et les autres motifs d’exclusion.

Faites un clic droit sur un dossier, une sélection de fiches, une étape ou un élément du tableau pour voir les actions disponibles. Vous pouvez aussi atteindre l’élément au clavier et appuyer sur `Shift+F10`. Un clic droit dans un espace vide permet de coller un lien sur l’étagère ou de placer un pense-bête sur le tableau.

[Configurer la synchronisation par dossier](https://kuderr.github.io/polka/fr.html#sync) · [Connecter un agent](https://kuderr.github.io/polka/fr.html#connect) · [Comparer les temps de réponse avec 10 000 à 100 000 fiches](https://kuderr.github.io/polka/fr.html#speed)

## Installation

Sur un seul ordinateur, l’application de bureau suffit. Elle comprend la bibliothèque, l’interface web et le serveur MCP.

Par défaut, l’application de bureau vérifie les modifications chaque jour et conserve un jour de [sauvegardes](docs/BACKUPS.md). Partagez des fiches ou un tableau dans [un fichier `.polka`](docs/EXCHANGE.md).

| Plateforme | Téléchargement |
| --- | --- |
| Windows x64 · WebView2 | [EXE portable](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [Programme d’installation](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple Silicon et Intel | [DMG universel](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [Paquet DEB](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome et Edge | [Extension (ZIP)](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) |
| Auto-hébergement | [Serveur facultatif pour les trois plateformes](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) |
| Code source | [ZIP de la version publiée](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [État actuel de la branche main](https://github.com/kuderr/polka/archive/refs/heads/main.zip) |

Les exécutables Windows ne sont pas signés et l’application macOS n’a pas été notariée par Apple. Votre système peut bloquer le lancement. Vérifiez le fichier téléchargé à l’aide des [sommes de contrôle SHA-256](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt). Sous Debian, exécutez `sudo apt install ./Polka-linux-amd64.deb` depuis le dossier de téléchargement.

Dans l’application de bureau, choisissez **Réglages → Bibliothèque → Ouvrir le site** pour ouvrir votre bibliothèque dans un navigateur. Les éléments ajoutés via l’extension ou MCP apparaissent automatiquement dans la fenêtre ouverte. GitHub Pages héberge uniquement le site public de Polka.

## Organiser vos sources

| Étagère | Liste d’étude |
| --- | --- |
| ![Dossiers d’un projet et six fiches de référence](site/media/fr/cards.png) | ![Cours sur l’éclairage et trois étapes pour aujourd’hui](site/media/fr/study.png) |
| Faites glisser les fiches dans des dossiers, réorganisez-les ou triez-les par date. | Modifiez l’ordre des étapes et cochez-les au fur et à mesure. |

Choisissez pour chaque dossier si les ressources des sous-dossiers doivent apparaître. La **Galerie** affiche les images sans les recadrer. Prévisualisez vos notes Markdown avec leurs tâches et leurs liens. Sélectionnez une fiche sur le tableau et choisissez **Mode concentration → Tous les éléments reliés** pour voir toute la chaîne. Suivez votre progression sur le tableau ou dans une liste d’étude.

- Cliquez sur **+** à côté de [**Collections dynamiques**](docs/GUIDE.md#smart-collections) dans la barre latérale. Filtrez par dossier, étiquette, type ou date. Les nouvelles ressources correspondantes apparaissent automatiquement.
- Cliquez sur l’[aperçu du document](docs/PREVIEW.md#document-thumbnails) dans la fiche pour ouvrir le lecteur. Appuyez sur `Z` pour passer en plein écran. Dans la fiche, `I` affiche ou masque le panneau d’informations.
- Dans le menu d’une fiche, choisissez **Utilisé dans** pour accéder à son dossier, à une étape du plan ou à son emplacement sur un tableau.
- Dans le menu d’un dossier ou d’une liste, choisissez **Copier au format Markdown** pour copier les titres et les liens. Les listes d’étude conservent leurs cases à cocher et leur état. Pour les notes et les fichiers, seul le titre est copié. Appuyez sur `Shift+M` pour copier les fiches sélectionnées.
- Lorsque Polka est en cours d’exécution, `Ctrl+Shift+Space` ouvre la **Saisie rapide** depuis n’importe quelle application. Lancez une session de collecte de cinq minutes pour récupérer plusieurs liens depuis le presse-papiers, puis vérifiez-les avant de les enregistrer.
- Choisissez [**Fenêtre de référence**](docs/REFERENCE.md) dans le menu de l’application de bureau pour garder le tableau au premier plan. Si le raccourci est disponible, affichez ou masquez la fenêtre avec `⌥⇧R` sur Mac ou `Alt+Shift+R` sous Windows et Linux. Choisissez **Déverrouiller le tableau** pour déplacer les fiches et y déposer des images.
- Ouvrez la **Recherche** avec `Ctrl+K`. `Ctrl+B` affiche ou masque le volet latéral. Dans l’application de bureau, utilisez les raccourcis de `Ctrl+1` à `Ctrl+8` pour sélectionner un onglet par sa position et `Ctrl+9` pour rejoindre le dernier. Appuyez sur `Alt+1` pour ouvrir l’étagère, `Alt+2` pour la galerie, `Alt+3` pour la liste et `Alt+4` pour le tableau. Sous macOS, `⌘` remplace `Ctrl` et `⌥` remplace `Alt`. Personnalisez les raccourcis des vues dans **Réglages → Raccourcis clavier**.
- Dans **Réglages → Général → Thème**, choisissez **Clair** ou **Sombre**. Avec **Système**, Polka suit les réglages de votre appareil.

### Chrome et Edge

[Connectez l’extension décompressée](https://kuderr.github.io/polka/fr.html#clipper). Ouvrez Polka sur cet ordinateur et cliquez sur « Connecter » dans l’extension. Validez la connexion dans Polka si les six chiffres correspondent.

**Raccourcis par défaut** · `Alt+Shift+H` enregistrer la page ou les onglets sélectionnés · `Alt+Shift+J` enregistrer avec des étiquettes · `Alt+Shift+K` enregistrer avec une capture · `Alt+Shift+L` enregistrer la position de lecture.

Sur Mac, utilisez `Option` au lieu de `Alt`.

## Connecter un agent

Dans l’application de bureau, ouvrez **Réglages → Agents · MCP** et choisissez votre agent dans la liste. Deux blocs apparaissent, chacun avec une icône de copie.

- Pour configurer la connexion vous-même, copiez le contenu du bloc **Commande de connexion** et exécutez-le dans un terminal. Si le bloc affiche une configuration, ajoutez-la aux réglages de votre client.
- Pour confier la configuration à votre agent, copiez le **Prompt pour l’agent** et envoyez-le dans la conversation.

Une fois la connexion établie, essayez de demander un plan d’étude à votre agent.

> Trouve dans ma bibliothèque trois sources sur l’éclairage dans Unreal Engine. Propose un exercice pratique pour chaque source. Montre-moi le plan avant de l’enregistrer.

Par défaut, les agents peuvent lire et ajouter des éléments. Seul le niveau **Accès complet** permet de déplacer des fiches dans la corbeille. MCP ne permet pas de la vider. Les clients compatibles proposent les prompts `today`, `sources`, `study` et `board`. Consultez [l’écran de connexion](site/media/fr/preferences.png) ou les [exemples pour Codex, Claude Code, Cursor et d’autres clients](docs/MCP.md).

### Serveur MCP autonome (facultatif)

Exécutez une seule commande sur l’ordinateur qui héberge la bibliothèque. Le script vérifie la somme de contrôle SHA-256 du fichier ZIP et installe uniquement le serveur. Les réglages du client restent inchangés.

**Windows x64 · PowerShell 5.1+**

```powershell
& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p } finally { [IO.File]::Delete($p) } }
```

**macOS · Linux x86_64**

```sh
curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh
```

Utilisez le chemin affiché avec l’argument `--mcp`. Pour enregistrer le serveur dans Codex, utilisez `-Client codex` ou `--client codex`. [Premier lancement et exemples](docs/MCP.md#standalone-installation).

## Vos données

Polka conserve votre bibliothèque sur votre ordinateur. Si vous activez les aperçus de liens, Polka envoie des requêtes à des sites publics. Un agent peut transmettre les textes consultés au fournisseur de son modèle.

- **Pour synchroniser vos données sans serveur**, ouvrez **Réglages → Bibliothèque → Choisir un dossier** sur les deux ordinateurs. Choisissez un dossier local dans iCloud Drive, OneDrive, Dropbox ou un service similaire. Attendez la fin de l’envoi des fichiers depuis le premier ordinateur avant de sélectionner ce même dossier sur le second. Polka y enregistre vos fichiers et le catalogue de la bibliothèque. Votre application de synchronisation transfère les fichiers. Chaque ordinateur conserve sa propre base SQLite locale. Travaillez sur un seul ordinateur à la fois. En cas de conflit, Polka conserve les deux versions et vous demande d’en choisir une. Le dossier n’est pas chiffré. [Configuration du dossier et récupération des données](docs/FOLDERS.md).
- **Pour un transfert ponctuel**, choisissez **Réglages → Sauvegarde → Enregistrer le ZIP**. Importez l’archive dans une bibliothèque vide, par exemple sur un nouveau Mac. Gardez le ZIP en lieu sûr, car il contient tout le contenu de votre bibliothèque en clair.
- **Pour utiliser une même base de données sur plusieurs appareils**, vous pouvez [héberger Polka sur un serveur Linux](docs/SERVER.md) et vous connecter par un tunnel SSH ou en HTTPS sur un réseau privé. Dans l’application de bureau, ouvrez **Réglages → Bibliothèque → Se connecter à une autre bibliothèque**.

## Développement

Installez Node.js 24.13 ou une version ultérieure, Rust et les [prérequis de Tauri 2](https://v2.tauri.app/start/prerequisites/). La compilation du serveur seul ne nécessite pas les bibliothèques graphiques de l’application de bureau.

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
```

Depuis le dossier du projet, compilez le serveur autonome et lancez les tests.

```sh
npm run server
npm test
npm run test:browser
npm run test:load
```

Pour les tests dans le navigateur, installez Chrome ou exécutez `npm exec -- playwright-core install chromium --no-shell` puis définissez `CHROME_CHANNEL=chromium`. L’application de bureau repose sur Tauri 2. React et shadcn/ui assurent l’affichage de l’interface. Rust gère SQLite, le serveur HTTP local et MCP.

[Guide de compilation](docs/GUIDE.md#development) · [Vérifications et performances](docs/STATUS.md) · [Site et publications](docs/PUBLISHING.md) · [Historique des versions](CHANGELOG.md) · [Mentions relatives aux composants tiers](docs/THIRD_PARTY.txt)

## Licence

Polka est disponible sous [licence MIT](LICENSE). Conservez les mentions de droits d’auteur et d’autorisation lorsque vous distribuez des copies du logiciel ou des parties substantielles de celui-ci. Les composants tiers restent soumis à leurs propres licences.

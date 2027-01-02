export default {
  title: 'Ce que vous pouvez faire avec Polka',
  lead: 'Découvrez comment organiser les leçons, les captures d’écran et les notes d’un projet sur l’éclairage dans Unreal Engine pour en faire un plan d’étude.',
  subjects: {
    capture: [
      'Enrichir la bibliothèque',
      'Un des quatre liens est en double. Les trois nouvelles fiches reprennent les couvertures du projet d’exemple de Polka.',
      [
        'Cliquez sur « Ajouter » et collez les liens sur des lignes distinctes ou séparez-les par des espaces.',
        'Choisissez « Ajouter → Dossier ». Cochez les fichiers et sous-dossiers à copier dans l’arborescence. Polka ignore les fichiers au contenu identique.',
        'Si la fiche n’a pas de couverture, Polka affiche la première page du PDF ou une image de la vidéo quand elle est disponible.',
      ],
    ],
    shelf: [
      'Fiches et notes sur l’étagère',
      'Déplacez trois fiches dans « Références » et ajoutez une note pour comparer deux éclairages.',
      [
        'Maintenez Ctrl enfoncé, sélectionnez les fiches et faites-les glisser sur un dossier de la barre latérale.',
        'Dans le dossier, cliquez sur « Ajouter », notez vos tâches et ouvrez la fiche enregistrée sur l’étagère.',
        'Ctrl+K lance une recherche dans toute la bibliothèque et vous pouvez modifier ce raccourci dans les réglages.',
      ],
    ],
    gallery: [
      'Une galerie sans recadrage',
      'Les cinq images s’agrandissent. Le panorama et les photos au format portrait restent visibles en entier.',
      [
        'Ouvrez la galerie et choisissez « Grandes fiches » dans le menu de tri.',
        'Le filtre « Images » affiche uniquement les photos et les illustrations.',
        'Dans « Affichage du dossier », choisissez « Tout, sous-dossiers compris » pour comparer des images de différents sous-dossiers.',
      ],
    ],
    detail: [
      'Tâches et liens sur une même fiche',
      'Cochez « Comparer les ombres », ouvrez la leçon sur le brouillard et revenez à la fiche. Deux tâches sur trois sont terminées.',
      [
        'Cliquez sur le signe + à côté de « Tâches » ou de « Liens » pour ajouter une tâche ou coller plusieurs liens à la fois.',
        'Cocher une tâche met à jour la ligne correspondante dans la note Markdown. Vous n’avez qu’une seule liste à tenir à jour.',
        'Dans l’éditeur, cliquez sur « Mettre au propre ». Choisissez les lignes à transformer en tâches et les liens à afficher séparément.',
      ],
    ],
    board: [
      'Des liens entre les idées',
      'Déplacez un pense-bête et reliez-le à son voisin. Les deux connexions existantes restent en place.',
      [
        'Sélectionnez des fiches sur l’étagère et cliquez sur « Au tableau ».',
        'Appuyez sur N pour créer un pense-bête. Tracez une ligne depuis un point sur son bord jusqu’à un autre bloc.',
        'Polka enregistre le tableau automatiquement. Choisissez « Enregistrer en PNG » pour en partager une image.',
        'Fais glisser la souris depuis une zone vide pour encadrer les blocs à sélectionner. Pour déplacer la toile, fais-la glisser en maintenant la barre d’espace ou le bouton central de la souris enfoncé.',
      ],
    ],
    focus: [
      'Une idée à la fois',
      'Le mode concentration laisse à l’écran le pense-bête et les deux fiches qui lui sont reliées.',
      [
        'Sélectionnez le pense-bête et cliquez sur « Mode concentration ». Dans la vue « Éléments directement reliés », choisissez « Masquer le reste ».',
        'Choisissez « Tous les éléments reliés » pour suivre les connexions au-delà du premier lien.',
        'Appuyez sur Échap (Esc) pour revenir à la vue précédente. Les blocs restent à leur place.',
      ],
    ],
    study: [
      'Le programme du jour',
      'Cliquez sur « Étudié » dans la leçon sur Lumen. La leçon sur le brouillard s’ouvre et il reste deux étapes dans le plan.',
      [
        'Faites glisser les fiches dans « Aujourd’hui » et classez les étapes dans l’ordre souhaité.',
        'À votre retour dans la liste, Polka ouvre la première étape en attente.',
        'Sur le tableau, activez « Afficher la progression » et choisissez une liste d’étude pour cocher ses étapes directement sur les fiches.',
      ],
    ],
    storage: [
      'Fichiers et sauvegardes',
      'Dans les réglages, retrouvez le chemin des pièces jointes et le bouton « Enregistrer le ZIP ».',
      [
        'Par défaut, Polka stocke les fichiers sur votre ordinateur. Ouvrez leur dossier depuis la rubrique « Bibliothèque ».',
        'Pour un transfert ponctuel, enregistrez le ZIP dans « Sauvegarde » et restaurez l’archive dans une bibliothèque vide.',
        'Pour synchroniser vos données, choisissez un dossier dans votre espace de stockage en ligne. Attendez la fin du transfert des fichiers avant de connecter le second ordinateur.',
      ],
    ],
    agents: [
      'Connexion à un agent',
      'Dans les réglages, ouvrez « Agents · MCP », choisissez Claude Code et copiez le prompt de connexion.',
      [
        'Le client lance Polka sur cet ordinateur avec --mcp et communique avec l’application via stdio.',
        'Polka renseigne le chemin du programme, sans avoir besoin de l’URL HTTP ni du chemin de la base de données.',
        'Confiez ce prompt à un agent de confiance, car il peut transmettre vos textes au fournisseur de son modèle.',
      ],
    ],
  },
  screens: {
    settings: 'Réglages des raccourcis',
    picker: 'Choisir un tableau ou une ressource',
  },
  examples: {
    quick: [
      'Une note depuis n’importe quelle application',
      'Saisie rapide au-dessus d’un texte sur la lumière en forêt',
      [
        'Quand Polka est en cours d’exécution, appuyez sur Ctrl+Shift+Space dans n’importe quelle application pour ouvrir la saisie rapide.',
        'Notez votre idée et appuyez sur Ctrl+Enter. Polka enregistre la note dans la boîte de réception et vous retrouvez votre texte.',
      ],
    ],
    browser: [
      'Une page et une capture du navigateur',
      'Leçon sur la lumière dans la brume ouverte dans un navigateur avec l’extension Polka',
      [
        'Avec l’extension Polka pour Chrome ou Edge, appuyez sur Alt+Shift+H pour enregistrer la page.',
        'Une image vous plaît sur cette même page ? Alt+Shift+K ajoute une capture à la fiche existante.',
        'Avec l’extension pour Chrome ou Edge, appuyez sur Alt+Shift+L sur YouTube pour enregistrer un lien vers la seconde en cours.',
      ],
    ],
    reference: [
      'Garder le tableau sous les yeux',
      'Tableau avec trois images et une note au-dessus du site de Polka dans le navigateur',
      [
        'Appuyez sur Alt+Shift+R pour afficher ou masquer la fenêtre au-dessus des autres applications. Choisissez un tableau ou une fiche et réglez l’opacité.',
        'Choisissez « Déverrouiller le tableau » pour déplacer les fiches ou faire glisser des photos depuis votre ordinateur. Polka enregistre les changements sur le tableau.',
        'Si le raccourci est pris, ouvrez la fenêtre via le menu Polka et modifiez le raccourci dans les réglages. Ctrl+K ouvre la recherche dans la fenêtre.',
      ],
    ],
    selection: [
      'De la recherche au tableau',
      'Deux onglets et trois fiches sélectionnées pour le tableau',
      [
        'Cherche dans un dossier, inclus ses sous-dossiers ou parcours toute la bibliothèque. Enregistre une collection par dossier, étiquettes, type et date. Les nouveaux résultats s’y ajoutent automatiquement.',
        'Ouvre un dossier et un tableau dans deux onglets voisins. En revenant au dossier, tu retrouveras ta recherche et ta sélection.',
        'Sur l’étagère, sélectionne les fiches avec la barre d’espace et choisis « Au tableau ». Polka ignore les fiches déjà présentes.',
      ],
    ],
    preview: [
      'Parcourir les fiches',
      'Fiche avec photo et vignettes',
      [
        'Clique sur une fiche ou appuie sur Enter pour l’ouvrir. Utilise les flèches ou les vignettes du bas pour naviguer. Clique sur la photo pour l’agrandir. Appuie sur Z pour passer en plein écran, puis sur Esc pour en sortir et encore une fois pour fermer la fiche.',
        'Dans les deux modes, appuie sur I pour masquer ou réafficher le panneau d’informations. La note reste sous la photo. Polka mémorise ton choix sur cet appareil.',
        'Dans le menu de la fiche, « Aujourd’hui » reste à portée de main. Les commandes pour copier, exporter et partager un fichier sont regroupées.',
      ],
    ],
    passage: [
      'Retrouver un passage',
      'Occurrences de Lumen dans une note sur la profondeur de la scène',
      [
        'Ouvre une note depuis les résultats. Dans la barre de recherche de la note, Enter passe à l’occurrence suivante et Shift+Enter à la précédente. Esc te ramène aux résultats.',
        'À partir de macOS 13, tu peux activer la reconnaissance locale de texte pour rechercher des mots anglais et russes dans les captures PNG et JPEG.',
      ],
    ],
    reader: [
      'Reprendre la lecture',
      'PDF avec les vignettes à gauche et la page en cours en surbrillance',
      [
        'Pour un PDF ou un PPTX, choisissez une vignette à gauche ou saisissez le numéro de page ou de diapositive en bas.',
        'Polka retient votre position et le zoom. Les pistes audio et les vidéos reprennent au même endroit à la prochaine lecture.',
        'Cliquez sur « Lire » pour rechercher des lignes dans les fichiers CSV et TSV, déplier les branches JSON ou lire le Markdown mis en forme.',
        'L’aperçu des fichiers DOCX, XLSX et PPTX simplifie la mise en page. Les formules ne sont pas recalculées.',
      ],
    ],
  },
}

export default {
  title: 'Ce que vous pouvez faire avec Polka',
  lead: 'Découvrez comment organiser les leçons, les captures d’écran et les notes d’un projet sur l’éclairage dans Unreal Engine pour en faire un plan d’étude.',
  subjects: {
    capture: [
      'Des liens sans doublons',
      'Un des quatre liens est en double. Les trois nouvelles fiches reprennent les couvertures du projet d’exemple de Polka.',
      [
        'Cliquez sur « Ajouter » et collez les liens sur des lignes distinctes ou séparez-les par des espaces.',
        'Quand Polka est en cours d’exécution, appuyez sur Ctrl+Shift+Space dans n’importe quelle application pour ouvrir la saisie rapide.',
        'Avec l’extension pour Chrome ou Edge, appuyez sur Alt+Shift+L sur YouTube pour enregistrer un lien vers la seconde en cours.',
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
  preview: {
    title: 'En développement',
    notice:
      'Ces fonctions sont disponibles dans la version de test. Elles ne figurent pas encore dans Polka {version}.',
    settings: 'Réglages → Raccourcis clavier → Dans toute application → Fenêtre de référence',
    explore: 'Découvrir les nouveautés',
    shortcuts: {
      reference: [
        'Référence au premier plan',
        'Quand Polka est ouvert, ce raccourci affiche ou masque la fenêtre. Dans celle-ci, Ctrl+K permet de changer de tableau ou de ressource. Si le raccourci est pris, ouvre la fenêtre depuis le menu de Polka et choisis un autre raccourci dans les réglages.',
      ],
      tabs: [
        'Nouvel onglet dans l’application de bureau',
        'Choisis un dossier ou un tableau. Ctrl+W ferme l’onglet et Ctrl+Shift+T le rouvre. Dans le navigateur, utilise les boutons des onglets de Polka.',
      ],
      images: [
        'Aperçu rapide des images',
        'Place le curseur sur une image de l’étagère ou du tableau avec le clavier, puis appuie sur Q. Parcours les images avec les flèches. Enter ouvre la fiche et Esc te ramène en arrière. Sur l’étagère, la barre d’espace sélectionne une image. Sur le tableau, maintiens-la enfoncée et fais glisser la toile.',
      ],
    },
    screens: {
      picker: 'Choisir un tableau ou une ressource',
      preview: 'Parcourir et sélectionner des images',
    },
    examples: {
      reference: [
        'Garder le tableau sous les yeux',
        'Fenêtre de référence avec trois images, une note sur la lumière et le réglage de l’opacité',
        [
          'Ouvre « Fenêtre de référence » depuis le menu de Polka ou la zone de notification. Choisis un tableau ou une fiche de la bibliothèque et règle l’opacité. La fenêtre reste au premier plan.',
          'Ouvre un dossier et un tableau dans deux onglets voisins. En revenant au dossier, tu retrouveras ta recherche et ta sélection.',
        ],
      ],
      selection: [
        'De la recherche au tableau',
        'Deux onglets et trois fiches sélectionnées pour le tableau',
        [
          'Cherche dans un dossier, inclus ses sous-dossiers ou parcours toute la bibliothèque. Enregistre une collection par dossier, étiquettes, type et date. Les nouveaux résultats s’y ajoutent automatiquement.',
          'Appuie sur Q pour comparer les images. Sélectionne celles qui t’intéressent sur l’étagère et choisis « Au tableau ». Polka ignore les fiches déjà présentes.',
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
          'Fais défiler le PDF en continu ou choisis une page dans les vignettes à gauche. Masque le volet pour agrandir la zone de lecture.',
          'Polka retient ta position et le niveau de zoom. Les fichiers audio et vidéo restent en pause à l’endroit mémorisé jusqu’à ce que tu relances la lecture.',
        ],
      ],
    },
  },
}

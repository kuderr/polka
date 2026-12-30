export default {
  title: 'Héberger Polka sur votre serveur',
  lead: 'Pour travailler sur un seul ordinateur, l’application de bureau suffit. Pour ouvrir la même bibliothèque sur plusieurs appareils, installez Polka sur votre propre serveur Linux.',
  labels: {
    install: 'Installer et démarrer',
    check: 'Vérifier l’état',
    stop: 'Arrêter',
    start: 'Démarrer',
    linger: 'Rester actif après la déconnexion',
    remove: 'Supprimer le service',
    tunnel: 'Ouvrir un tunnel SSH',
    address: 'Adresse sur votre ordinateur',
    key: 'Chemin du fichier de clé',
    copy: 'Copier',
    copied: 'Copié',
    retry: 'Sélectionné · Ctrl/Cmd+C',
  },
  sections: {
    server: [
      'Installer Polka sous Linux',
      'Il vous faut Linux x64 avec glibc 2.36 ou une version ultérieure, systemd --user, curl, unzip et sha256sum.',
      [
        'Connectez-vous au serveur avec le compte qui sera propriétaire de la bibliothèque. Exécutez la commande d’installation sans sudo.',
        'Le programme d’installation télécharge le serveur, vérifie la somme de contrôle SHA-256 et démarre Polka en arrière-plan. Il affiche ensuite le chemin du fichier de clé.',
        'Par défaut, Polka stocke la bibliothèque dans ~/.local/share/Polka/Library. Un seul processus Polka à la fois peut ouvrir ce dossier. Plusieurs appareils peuvent se connecter à ce processus.',
      ],
    ],
    service: [
      'Gérer le service',
      'Polka démarre quand vous ouvrez une session Linux. Exécutez ces commandes sur le serveur avec le même compte.',
      [
        'Vérifiez l’état du service avec systemctl --user. L’état active (running) indique que le serveur fonctionne.',
        'Pour suspendre le serveur, arrêtez le service. Exécutez la commande de démarrage quand vous en avez de nouveau besoin.',
        'Avec loginctl enable-linger, Polka reste actif après la déconnexion SSH. Si le serveur redémarre, Polka se lance avant votre première connexion. Ce réglage s’applique à tous les services de votre compte.',
        'La suppression du service désactive le démarrage automatique. Le programme et la bibliothèque restent sur le disque.',
      ],
    ],
    remote: [
      'Ouvrir un tunnel SSH',
      'Si vous accédez déjà à votre serveur par SSH, utilisez cette connexion pour accéder à Polka. N’exposez pas le port du serveur à Internet.',
      [
        'Remplacez user@host par votre nom d’utilisateur Linux et l’adresse du serveur, en gardant le signe @ entre les deux. Exécutez la commande sur l’ordinateur depuis lequel vous souhaitez travailler.',
        'Tant que le tunnel est actif, le port 37842 de votre ordinateur redirige les connexions vers le port 37841 du serveur. Pour vous connecter, utilisez l’adresse locale indiquée dans cette section.',
        'Si le serveur dispose déjà d’un proxy inverse HTTPS privé, vous pouvez le configurer pour transmettre les requêtes à l’adresse 127.0.0.1 sur le port 37841. Utilisez alors l’adresse du proxy.',
      ],
    ],
    login: [
      'Se connecter à la bibliothèque',
      'Tous les appareils utilisent la même clé. Toute personne qui peut joindre le serveur et possède cette clé peut lire, modifier et supprimer l’ensemble de vos ressources. Il n’y a ni comptes individuels ni mots de passe.',
      [
        'Sur le serveur, ouvrez access.key à l’emplacement indiqué par le programme d’installation et copiez tout son contenu. Gardez cette clé pour vous. L’extension dispose d’une clé distincte, capture.key, qui autorise uniquement l’ajout de ressources.',
        'Dans votre navigateur, ouvrez l’adresse du tunnel, collez la clé dans « Clé d’accès » et cliquez sur « Se connecter ». Le navigateur mémorise la clé dans votre profil. Sur un ordinateur partagé, choisissez « Réglages → Se déconnecter » et fermez tous les onglets Polka.',
        'Dans l’application de bureau, choisissez « Réglages → Bibliothèque → Se connecter à une autre bibliothèque ». Saisissez la même adresse et la même clé, puis cliquez sur « Se connecter ». Votre bibliothèque locale reste sur cet ordinateur.',
      ],
    ],
    revoke: [
      'Remplacer la clé',
      'Quand vous remplacez la clé commune, l’ancienne clé cesse de fonctionner sur tous les appareils.',
      [
        'Enregistrez vos modifications et arrêtez le service Polka sur le serveur.',
        'Déplacez access.key dans un dossier privé en dehors de la bibliothèque. Si quelqu’un a pu voir la clé, déplacez aussi capture.key. Laissez polka.sqlite et le dossier files à leur place.',
        'Démarrez le service. Polka crée de nouvelles clés pour remplacer les fichiers déplacés. Vos fiches et pièces jointes restent intactes.',
        'Reconnectez-vous dans vos navigateurs et rétablissez la connexion dans vos applications de bureau. Si vous avez remplacé capture.key, copiez à nouveau les infos de connexion de l’extension.',
      ],
    ],
    trouble: [
      'En cas de problème de connexion',
      'Vérifiez d’abord le service, puis le tunnel et enfin la clé.',
      [
        'Si systemctl --user est indisponible, connectez-vous directement au serveur avec le compte qui a servi à installer Polka. Vérifiez que systemd est en cours d’exécution pour ce compte.',
        'Si le service ne démarre pas, vérifiez si le port 37841 est occupé ou si un autre processus Polka a déjà ouvert le dossier de la bibliothèque.',
        'Si la page ne se charge pas, vérifiez la connexion SSH et le port 37842 sur votre ordinateur. En cas de coupure, ouvrez à nouveau le tunnel.',
        'Si la clé est refusée, copiez le contenu du fichier access.key actuel sur le serveur. Ni le chemin du fichier ni la clé de l’extension ne permettent de se connecter.',
      ],
    ],
  },
}

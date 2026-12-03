# Scan Facile

Scanner de documents très simple, en français, fait pour la mère du propriétaire (peu à l'aise avec la technologie, téléphone Android). Appli web publiée sur GitHub Pages : https://hichamabd.github.io/ScanFacile/

C'est une version simplifiée de **Pocket Scanner** (dépôt `hichamAbd/Scanner`), l'appli du propriétaire. **Ne jamais modifier Pocket Scanner pour Scan Facile** : il veut garder sa version telle quelle.

Le propriétaire n'est pas développeur et travaille depuis un iPhone : messages courts, mots simples, pas de code dans la conversation.

## Le brief (décidé lors de l'entretien, 3 déc. 2026)

- **Pour qui** : sa mère. Téléphone Android. Français uniquement, vouvoiement.
- **Parcours** (inspiré de l'outil de scan de Notes sur iPhone) :
  1. Accueil : un seul gros bouton « Prendre une photo » (ouvre l'appareil photo), une astuce (feuille sur une table foncée), 3 étapes.
  2. La page est trouvée et redressée automatiquement. Écran « Page N » : « Garder cette page » / « Reprendre la photo », plus « Tourner » et « Bords ».
  3. Les ronds des coins n'apparaissent que si la feuille n'a pas été trouvée, ou si elle touche « Bords ». Seulement les 4 coins (pas de poignées de pli). Si elle bouge un coin, les plis détectés sont oubliés (page redressée d'un seul tenant).
  4. Après « Garder » : « Page N gardée » → « Ajouter une page » ou « Terminé ».
  5. « Prêt à envoyer » : les pages (toucher une page pour la tourner, corriger ses bords ou la supprimer), gros bouton « Envoyer » (menu de partage Android : WhatsApp, Gmail…), bouton « Garder sur mon téléphone » (téléchargement, visible dans la Galerie), « Ajouter une page », « Nouveau document ».
- **Rendu** : la photo d'origine seulement (redressée et recadrée), **aucun filtre**, pas de réglages.
- **Fichiers envoyés** : toujours des photos JPEG, une par page (pas de PDF).
- **Annuler une erreur** : « Reprendre la photo » ; supprimer une page ou commencer un nouveau document demande toujours confirmation (feuille en bas d'écran, pas de `confirm()` du navigateur) ; le bouton retour d'Android revient en arrière dans l'appli (photo en cours abandonnée, page modifiée enregistrée) au lieu de la fermer.
- **Plusieurs fichiers enregistrés** : Android demande une autorisation la première fois ; l'appli prévient avant (« Répondez « Autoriser » »), une seule fois (`localStorage` `scanfacile-several-ok`).
- **Look** : direction « Lisible » : blanc, encre marine, un bleu franc (`#1d4fd8`, `#7aa2ff` en sombre). Police Atkinson Hyperlegible (conçue par le Braille Institute pour les malvoyants). Texte de base 20 px, boutons principaux 80 px, autres ≥ 60 px. Clair et sombre suivent le réglage du téléphone.
- **Nom** : Scan Facile. Icône : le même dessin que Pocket Scanner, en bleu.

## Règles de la maison

- Aucune requête vers un serveur extérieur : police, icônes et code sont dans le dépôt. La politique de sécurité du contenu (`index.html`) n'autorise que les fichiers de l'appli (plus `blob:` et `data:` pour les images). Pas de style en ligne dans le HTML : classes, ou `el.style` en JavaScript.
- Pas de suivi, pas de pub, pas de compte, pas de cookie. Rien n'est envoyé nulle part, sauf quand elle partage elle-même.
- Fonctionne hors ligne (`sw.js`).
- Sur le téléphone : base IndexedDB `scanfacile` (le document en cours : photo d'origine, coins, plis, rotation, JPEG et miniature de chaque page), pour que rien ne se perde si Android ferme l'appli pendant que l'appareil photo est ouvert. Effacée par « Nouveau document ». `localStorage` : seulement `scanfacile-several-ok`.
- Tous les noms de stockage et de cache commencent par `scanfacile` (plusieurs applis partagent hichamabd.github.io).
- Dépôt public : aucune donnée perso, aucun secret, aucun document de test réel.
- Zoom fixe (pas de pincement ni de double-tape), comme Pocket Scanner.
- Zones sûres respectées, cibles tactiles ≥ 44 px (en pratique ≥ 56), `prefers-reduced-motion` respecté.

## Fichiers

- `index.html` : les 5 écrans (`s-start`, `s-review`, `s-edges`, `s-next`, `s-doc`), la feuille de question, l'attente, le message.
- `css/app.css` : tout le style (couleurs en haut, mode sombre juste après).
- `js/engine.js` : **copie** du moteur de Pocket Scanner (détection de la page, plis, redressement). Seules différences : la photo est passée en paramètre (`outputLayout(q, folds, largeur, hauteur)`, `warp(mise en page, ImageData)`) et pas de choix de format. Si la détection est améliorée dans Pocket Scanner, recopier ici les sections « Automatic page detection » et « Geometry: straighten » de son `index.html` en gardant ces adaptations.
- `js/app.js` : le parcours, l'éditeur des coins (celui de Pocket Scanner, simplifié, ronds plus grands), l'envoi, l'enregistrement IndexedDB, le bouton retour.
- `sw.js` : hors ligne. **Changer `CACHE` (scanfacile-v1 → v2…) à chaque modification de fichier**, et ajouter tout nouveau fichier à `FILES`.
- `fonts/` : Atkinson Hyperlegible 400 et 700, latin (licence OFL incluse).
- `icons/` : icônes, générées par `node tools/make-icons.js icons` (Playwright).

## Publication

Une seule branche, `gh-pages`, servie directement par GitHub Pages. Pousser dessus suffit, sans pull request (permission permanente du propriétaire). Vérifier ensuite : `gh api repos/hichamAbd/ScanFacile --jq .has_pages` et le dernier « pages build and deployment » dans `gh api repos/hichamAbd/ScanFacile/actions/runs`.

L'appli figure sur son Shelf (dépôt `hichamAbd/Shelf`, `js/apps.js`). Si le nom, le but ou l'adresse change, mettre l'entrée du Shelf à jour.

## Tester

Servir le dossier (`python3 -m http.server`) et l'ouvrir dans un navigateur sans tête, en émulation Android (Pixel 7), à 412, 360 et 320 px, en clair et en sombre : photo d'une feuille (images de test générées, jamais de vrais documents) → Garder → Ajouter une page → Terminé → Envoyer (simuler `navigator.share`) → Garder sur mon téléphone → ouvrir une page, Tourner, Retour → bouton retour sur une nouvelle photo → photo sans feuille (écran des bords) → supprimer une page → recharger (le document revient) → hors ligne → Nouveau document.

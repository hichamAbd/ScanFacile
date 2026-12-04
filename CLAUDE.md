# Scan Facile

Scanner de documents le plus simple possible, en français, fait pour la mère du propriétaire (peu à l'aise avec la technologie, téléphone Android). Appli web publiée sur GitHub Pages : https://hichamabd.github.io/ScanFacile/

C'est une version simplifiée de **Pocket Scanner** (dépôt `hichamAbd/Scanner`), l'appli du propriétaire. **Ne jamais modifier Pocket Scanner pour Scan Facile** : il veut garder sa version telle quelle.

Le propriétaire n'est pas développeur et travaille depuis un iPhone : messages courts, mots simples, pas de code dans la conversation.

## Le brief

Décidé lors de l'entretien (3 déc. 2026), puis **simplifié à sa demande le 4 déc. 2026 : une seule page, « photo, bords, envoyer », rien d'autre.** Ne pas rajouter de plusieurs pages, de filtres, de rotation ou d'enregistrement sans qu'il le demande.

- **Pour qui** : sa mère. Téléphone Android. Français uniquement, vouvoiement.
- **Trois écrans** :
  1. **Accueil** : un seul gros bouton « Prendre une photo » (ouvre l'appareil photo), une astuce (feuille sur une table foncée), les 3 étapes.
     Sous le bouton, **seulement dans le navigateur** (jamais quand l'appli est ouverte depuis l'écran d'accueil) : une carte « Ajouter à l'écran d'accueil » (ajoutée à sa demande le 4 déc. 2026). Aucun site ne peut s'installer tout seul : dans Chrome, l'appli intercepte `beforeinstallprompt` et montre son propre gros bouton, puis Chrome demande « Installer » ; si elle refuse, une consigne (menu ⋮) s'affiche ; `appinstalled` → message « C'est fait » et la carte disparaît. Dans les autres navigateurs (Samsung Internet, Firefox, iPhone), sans l'évènement, une consigne s'affiche au bout de 3 s. Dans Chrome sans l'évènement (appli déjà installée), rien ne s'affiche.
  2. **« Vérifiez les bords »** : toujours affiché après la photo, avec les 4 ronds déjà placés sur la feuille par la détection automatique. Elle corrige si besoin, puis « Valider ». Si la feuille n'est pas trouvée, le texte le dit et les ronds sont au milieu. Seulement les 4 coins ; les plis détectés sont gardés tant qu'elle ne bouge aucun coin. Bouton secondaire « Reprendre la photo ».
  3. **« Votre page est prête »** : la page redressée, gros bouton « Envoyer » (menu de partage Android : WhatsApp, Gmail… ; une seule photo JPEG), bouton secondaire « Reprendre la photo ».
- **Rendu** : la photo d'origine seulement (redressée et recadrée), aucun filtre, aucun réglage, pas de rotation.
- **Pas de** : plusieurs pages, PDF, « Garder sur mon téléphone », suppression, confirmation.
- **Bouton retour d'Android** : revient d'un écran (page prête → bords → accueil) au lieu de quitter l'appli.
- **Rien n'est gardé** sur le téléphone : chaque ouverture repart de zéro. (La première version gardait les pages dans IndexedDB `scanfacile` et `localStorage` `scanfacile-several-ok` ; `app.js` les efface au démarrage.)
- **Look** : direction « Lisible » : blanc, encre marine, un bleu franc (`#1d4fd8`, `#7aa2ff` en sombre). Police Atkinson Hyperlegible (conçue par le Braille Institute pour les malvoyants). Texte de base 20 px, boutons principaux 80 px, autres ≥ 60 px. Clair et sombre suivent le réglage du téléphone.
- **Nom** : Scan Facile. Icône : le même dessin que Pocket Scanner, en bleu.

## Règles de la maison

- Aucune requête vers un serveur extérieur : police, icônes et code sont dans le dépôt. La politique de sécurité du contenu (`index.html`) n'autorise que les fichiers de l'appli (plus `blob:` et `data:` pour les images). Pas de style en ligne dans le HTML : classes, ou `el.style` en JavaScript.
- Pas de suivi, pas de pub, pas de compte, pas de cookie. Rien n'est envoyé nulle part, sauf quand elle partage elle-même.
- Fonctionne hors ligne (`sw.js`).
- Tous les noms de stockage et de cache commencent par `scanfacile` (plusieurs applis partagent hichamabd.github.io).
- Dépôt public : aucune donnée perso, aucun secret, aucun document de test réel.
- Zoom fixe (pas de pincement ni de double-tape), comme Pocket Scanner.
- Zones sûres respectées, cibles tactiles ≥ 56 px, `prefers-reduced-motion` respecté.

## Fichiers

- `index.html` : les 3 écrans (`s-start`, `s-edges`, `s-result`), l'attente, le message.
- `css/app.css` : tout le style (couleurs en haut, mode sombre juste après).
- `js/engine.js` : **copie** du moteur de Pocket Scanner (détection de la page, plis, redressement). Seules différences : la photo est passée en paramètre (`outputLayout(q, folds, largeur, hauteur)`, `warp(mise en page, ImageData)`) et pas de choix de format. Si la détection est améliorée dans Pocket Scanner, recopier ici les sections « Automatic page detection » et « Geometry: straighten » de son `index.html` en gardant ces adaptations.
- `js/app.js` : les 3 étapes, l'éditeur des coins (celui de Pocket Scanner, simplifié, ronds plus grands), l'envoi, le bouton retour.
- `sw.js` : hors ligne. **Changer `CACHE` (scanfacile-v3 → v4…) à chaque modification de fichier**, et ajouter tout nouveau fichier à `FILES`.
- `fonts/` : Atkinson Hyperlegible 400 et 700, latin (licence OFL incluse).
- `icons/` : icônes, générées par `node tools/make-icons.js icons` (Playwright).

## Publication

Une seule branche, `gh-pages`, servie directement par GitHub Pages. Pousser dessus suffit, sans pull request (permission permanente du propriétaire). Vérifier ensuite : `gh api repos/hichamAbd/ScanFacile --jq .has_pages` et le dernier « pages build and deployment » dans `gh api repos/hichamAbd/ScanFacile/actions/runs`.

L'appli figure sur son Shelf (dépôt `hichamAbd/Shelf`, `js/apps.js`). Si le nom, le but ou l'adresse change, mettre l'entrée du Shelf à jour.

## Tester

Servir le dossier (`python3 -m http.server`) et l'ouvrir dans un navigateur sans tête, en émulation Android (Pixel 7), à 412, 360 et 320 px, en clair et en sombre, avec des images de test générées (jamais de vrais documents) : photo d'une feuille → bords déjà placés → Valider → Envoyer (simuler `navigator.share` : une seule photo) → bouton retour (page prête → bords → accueil, sans quitter) → Reprendre la photo → photo sans feuille (ronds à placer à la main) → sans menu de partage (téléchargement) → hors ligne. Carte d'installation : simuler `beforeinstallprompt` (avec `prompt()` et `userChoice`) puis `appinstalled` ; refus ; agent Samsung Internet sans l'évènement (consigne après 3 s) ; `display-mode: standalone` (rien).

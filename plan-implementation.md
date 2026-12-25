# Gaze Pop — Faisabilité et plan d’implémentation

## Décision

Développer le POC en **Three.js / WebXR**, avec le **Pixel 3 comme appareil de rendu et de suivi** et le **Daydream View comme viseur**. Le jeu au regard convient à ce montage puisqu’il suffit de tourner la tête. Chrome Android sait ouvrir des sessions WebXR en s’appuyant sur Cardboard. Google a arrêté la prise en charge de l’ancienne application Daydream, dont le fonctionnement peut être dégradé dès Android 11. [Intégration Cardboard dans Chromium](https://chromium.googlesource.com/chromium/src/+/main/device/vr/README.md) · [État du service Daydream](https://support.google.com/daydream/answer/7185096?hl=fr)

## Vérifications sur le matériel

| Vérification | Résultat |
| --- | --- |
| Mac | Apple Silicon, Node 26.15.1, npm 11.21.3 et ADB utilisables. Les quatre versions npm de la spec existent dans le registre. |
| Pixel 3 | Android 12, API 31, Chrome 159.0.8154.112. Google VR Services et l’application Daydream sont installés. |
| Liaison locale | Page de diagnostic servie par le Mac et ouverte dans Chrome sur le Pixel via `adb reverse`. Chrome confirme le contexte sécurisé, WebGL 2 et `isSessionSupported('immersive-vr') === true`. |
| Entrée en VR | Chrome a affiché l’assistant de profil Cardboard. Après avoir passé le scan, `requestSession('immersive-vr')` s’est résolu et `getViewerPose()` a renvoyé les deux yeux, chacun avec une zone de rendu de 755 × 755 px. |
| Sortie stéréo | La capture ADB locale `artifacts/pixel-faisabilite.png` montre les deux surfaces colorées rendues avec la distorsion appliquée par Chrome. |
| Cadence | Environ 60 rappels WebXR/s sur 120 intervalles avec deux aplats de couleur. Le coût de la scène du jeu et la cadence après cinq minutes restent à mesurer. |

Le viseur est le **Daydream View 2017 Charbon (G014A)**. Le profil de secours utilisé pendant le diagnostic suffit pour produire deux images. Pour l’essai dans le casque, le préréglage communautaire **Daydream View (2017)** de Sites in VR est une piste pour générer un QR à scanner depuis le menu de Chrome. Il reste à vérifier que Chrome accepte ce QR, que les images fusionnent confortablement et que le monde suit les rotations. [Annonce du coloris Charcoal](https://blog.google/products-and-platforms/products/google-ar-vr/pixel-2-and-daydream-view-new-experiences-ar-and-vr/) · [Référence Google G014A](https://storage.googleapis.com/gweb-sustainability.appspot.com/pdf/MAR2018_PRODUCT-REPORTS/GoogleDaydreamView_ProductEnvironmentalReport.pdf) · [Préréglages Sites in VR, figure 4](https://periodicorease.pro.br/rease/pt-br/article/download/10638/4440/16877#page=10)

## Résultat de l’implémentation

- Le build statique et la vérification Playwright passent. Les six captures ont été inspectées, dont la session stéréo IWER. Le build se charge avec les requêtes vers les autres origines bloquées.
- Le Pixel a exécuté le jeu dans Chrome via ADB Wi-Fi après retrait du câble. La télémétrie a confirmé l’entrée au regard, le score, la fin de manche et la relance, avec un score observé de 15. L’utilisateur a confirmé que le rendu lui semblait bon. La capture locale `artifacts/pixel-vr.png` montre les deux yeux, le score et les particules d’une cible touchée.
- Sur les 53 premières secondes de la session immersive, Chrome a fourni 3 225 intervalles de frame, soit environ 61 rappels/s. Le 95e centile était de 17 ms. Cette mesure courte reste à compléter par un essai de cinq minutes.

## Extension télécommande

Le décodage, le laser, le clic, le recentrage Home et le retour au regard ont été vérifiés avec des trames simulées. Playwright couvre aussi un abonnement GATT simulé pendant une session IWER. Sur le Pixel 3, le premier essai s’est arrêté sur une erreur GATT 133. Lors de l’essai suivant, la liaison GATT, la découverte du service et l’abonnement aux notifications ont réussi. Une lecture GATT de diagnostic a également renvoyé une réponse. Chrome n’a reçu aucune notification de mouvement ou de clic, y compris après un nouvel abonnement et pendant la réaction du voyant du pavé tactile. L’interface distingue donc la liaison Bluetooth d’un flux de données actif. Après association BLE dans les réglages Android et une nouvelle sélection dans Chrome, le Pixel a reçu des notifications de 20 octets, toutes décodées par le jeu lors du relevé. Un essai avec la télécommande réelle dans le viseur a confirmé le démarrage de la manche, le laser et les tirs au pavé tactile. La capture stéréo locale `artifacts/pixel-daydream-remote.png` montre le laser et le score en cours de manche.

## Ordre d’implémentation

1. **Tester d’abord la chaîne Three.js sur le Pixel.** Initialiser Vite dans le dossier courant avec les versions de la spec et un lockfile. Servir une grille fixe, un réticule et un objet proche de l’axe. Entrer en VR sur le Pixel via USB, vérifier les deux vues et faire un court essai dans le viseur pour valider le profil optique, le sens des rotations et la fermeture de session. Ce contrôle précède le développement du jeu.
2. **Implémenter la boucle de jeu.** Utiliser une pose de tête commune au rendu du réticule et au rayon de visée. Ajouter les trois états, les cinq cibles déterministes, le maintien de 0,6 s et la manche de 30 s. Vérifier la réinitialisation du maintien, l’incrément unique du score, la réapparition et la relance d’une manche. Ajouter ensuite le HUD, les particules recyclées et les effets audio courts.
3. **Automatiser les vérifications sur Mac.** Installer IWER en mode développement avant la création du renderer, activer explicitement les deux vues et piloter le temps de simulation avec Playwright. Produire et inspecter les six PNG. Vérifier aussi la logique et les transitions par assertions, le chargement du build statique sans requêtes externes et l’absence d’erreur WebGL. IWER valide le parcours WebXR du code et les captures sur Mac. [Documentation IWER](https://meta-quest.github.io/immersive-web-emulation-runtime/api/xr-device.html)
4. **Valider le jeu complet dans le casque.** Tester le build sur le Pixel avec la procédure ADB de la spec. Relever les intervalles entre frames pendant le jeu, vérifier la visée, la lisibilité et la chauffe après cinq minutes. Si la cadence baisse, essayer une résolution XR réduite avant la session, puis mesurer à nouveau. L’essai se termine par une manche complète au regard et une relance depuis le panneau final.

Si le prototype échoue dans les lentilles malgré un profil adapté, isoler le problème optique avant d’investir dans un autre moteur. Un APK Cardboard natif serait pertinent si le blocage concerne spécifiquement Chrome, par exemple si une gestion plus fine du profil est nécessaire.

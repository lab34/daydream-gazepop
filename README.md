# Gaze Pop

Gaze Pop est un mini-jeu de réalité virtuelle pour le Pixel 3 et le Google Daydream View 2017. Maintiens le regard sur une cible pendant 0,6 seconde pour la faire éclater. Une manche dure 30 secondes et se joue sans télécommande.

## Jouer

1. Dans le Finder, double-clique sur [Lancer Gaze Pop.command](<Lancer Gaze Pop.command>). Laisse la fenêtre Terminal ouverte pendant la partie. Le lanceur compile le jeu et démarre le serveur. Si Gaze Pop tourne déjà, il réutilise le serveur actif.
2. Si le Pixel 3 est connecté en ADB, le lanceur ouvre le jeu dans Chrome. Il privilégie le Wi-Fi et peut aussi utiliser l’USB. La page est aussi accessible sur le Mac à l’adresse `http://127.0.0.1:5173/` avec **Jouer à l’écran**.
3. Sur le Pixel, touche **Entrer en VR** et autorise Chrome si nécessaire. Tiens le téléphone devant toi en paysage, comme il sera dans le casque, puis insère-le. Vise la sphère **JOUER**.

Si tu connectes le Pixel après avoir lancé le serveur, double-clique de nouveau sur le lanceur. Pour arrêter un serveur démarré par le lanceur, appuie sur **Ctrl+C** dans sa fenêtre Terminal.

## Comment ça fonctionne

Le Mac sert les fichiers du jeu sur `127.0.0.1:5173`. Le serveur écoute sur la boucle locale du Mac. **ADB reverse** crée un tunnel qui relie le port 5173 du Pixel au port 5173 du Mac, via le Wi-Fi ou l’USB.

```text
Chrome sur le Pixel          Tunnel ADB Wi-Fi ou USB          Serveur sur le Mac
http://localhost:5173/  ────────────────────────────────►  http://127.0.0.1:5173/
```

Chrome ouvre donc `http://localhost:5173/` sur le Pixel. Cette adresse locale permet à WebXR de fonctionner en HTTP. Ensuite, Chrome exécute le jeu et rend les deux yeux sur le Pixel grâce à Cardboard. Le Daydream View sert de viseur optique. [Démarrage d’une session WebXR](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API/Startup_and_shutdown) · [Intégration Cardboard dans Chromium](https://chromium.googlesource.com/chromium/src/+/main/device/vr/README.md)

## Prérequis et reconnexion

- **Mac** — Node.js et npm. Le projet a été vérifié avec Node 26.15.1. Le lanceur installe les dépendances depuis le lockfile avec `npm ci` si Vite manque.
- **Pixel en USB** — ADB sur le Mac (`brew install --cask android-platform-tools` si nécessaire), débogage USB actif sur le Pixel et autorisation donnée au Mac.
- **Pixel en Wi-Fi** — Le Pixel 3 et le Mac doivent être appairés et joignables sur le même réseau. Active le **Débogage sans fil** dans les options développeur du Pixel. `adb devices -l` doit afficher une ligne Wi-Fi à l’état `device`. Si l’association disparaît, utilise **Associer l’appareil avec un code d’association** sur le Pixel et `adb pair ADRESSE:PORT` sur le Mac. [Guide ADB Wi-Fi](https://developer.android.com/tools/adb#connect-to-a-device-over-wi-fi)

## Développement

```bash
npm ci                          # Installer les dépendances
npm run dev                     # Serveur Vite avec rechargement pendant les modifications
npm run build                   # Construire le site statique dans dist/
npx playwright install chromium # Installer le navigateur des tests
npm run verify                  # Compiler et tester, puis générer les six PNG dans artifacts/
```

Pour ouvrir Chrome ou prendre une capture avec un Pixel en Wi-Fi, remplace `SERIE_WIFI` par l’identifiant Wi-Fi indiqué dans la première colonne de `adb devices -l` et garde le serveur en route.

```bash
ANDROID_SERIAL=SERIE_WIFI npm run capture:pixel -- --open
ANDROID_SERIAL=SERIE_WIFI npm run capture:pixel
```

La capture est écrite dans `artifacts/pixel-vr.png`. En USB, tu peux retirer le préfixe `ANDROID_SERIAL=SERIE_WIFI`. Le lanceur accepte aussi `--server-only` depuis le Terminal pour démarrer le serveur sans ouvrir Chrome sur le Pixel.

[Spécification du jeu](spec.md) · [Faisabilité et résultats des essais](plan-implementation.md)

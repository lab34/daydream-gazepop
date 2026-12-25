# Spécification — POC WebXR « Gaze Pop » (macOS → Pixel 3 / Daydream View)

## 1. Objectif et périmètre

Démontrer de bout en bout la faisabilité du workflow de développement assisté par agent IA pour le casque **Google Daydream View** hébergeant un **Pixel 3 sous Android 12**. Chrome fournit la session WebXR via **Cardboard** et le Daydream View sert de viseur optique. Voir [l’étude de faisabilité et le plan](plan-implementation.md).

1. Développer et compiler sur **macOS** une scène WebXR / Three.js autonome.
2. Donner à l'agent IA un retour visuel fiable et déterministe sur macOS (captures PNG automatisées + émulation WebXR via IWER).
3. Valider le jeu en stéréoscopie réelle sur le **Pixel 3** via `adb reverse` (sans HTTPS ni déploiement serveur).

**Hors périmètre (phase ultérieure)** : conteneur Docker/homelab, certificat TLS, PWA / Service Worker, plateforme Daydream historique, assets externes (modèles 3D, images, polices, CDN), frameworks UI (React, Vue, etc.).

---

## 2. Le mini-jeu : « Gaze Pop »

Un jeu de tir au regard strictement **3DoF** conçu pour rester trivial à coder, immédiatement testable et sans cinétose.

* **Caméra** : tête centrée à `(0, 1.6, 0)` dans la scène. En VR, utiliser un espace de référence `local` et orienter la tête avec la pose WebXR, en conservant les projections et l'écart des yeux fournis par Chrome. Aligner l’avant de la scène à la première pose orientée près de l’horizon. En diagnostic, piloter la caméra avec yaw/pitch en ordre `'YXZ'`.
* **Décor minimaliste** : fond sobre dégradé ou uni sombre (ex. `#0f172a`), sol mat avec grille spatiale procédurale (`GridHelper` ou texture canvas), 1 `HemisphereLight` + 1 `DirectionalLight`. **Aucune ombre dynamique ni post-traitement.**
* **Cibles** : **5 cibles** simultanées (`IcosahedronGeometry` low-poly, rayon `0,45 m`, `MeshLambertMaterial` aux couleurs contrastées) réparties dans le secteur avant (azimut de `-69°` à `+69°` par rapport au cap initial, élévation nominale de `0°` à `+30°`, distance `4,0 m` à `6,0 m`, sans chevauchement angulaire). Le cap du secteur reste fixe aux réapparitions et aux relances. Une cible est visible droit devant au début de la manche. Les nouvelles positions restent distinctes et hors de l’axe immédiat du regard. Légère oscillation verticale sinusoïdale.
* **Interaction par défaut (regard / *gaze*)** :
  * Un réticule central (point + anneau de progression `RingGeometry`) est ancré devant la tête au centre des deux yeux. Ajuster sa profondeur pour limiter l’écart de mise au point avec les cibles.
  * Un `Raycaster` part du centre de la tête, avec la pose de la frame courante. Utiliser le même rayon en diagnostic et en VR.
  * Maintenir le regard sur une cible pendant **`0,6 s`** remplit l'anneau de `0 %` à `100 %`, puis détruit la cible : `+1` point, éclatement de 8–10 petits cubes recyclés, éclatement sonore synthétisé via Web Audio API, réapparition immédiate d'une nouvelle cible ailleurs.
  * Quitter la cible ou perdre la pose avant `0,6 s` réinitialise l’anneau. Suspendre la simulation si la page ou la session est masquée.
* **Télécommande Daydream en option** — connexion Web Bluetooth depuis le bouton d’accueil, via le sélecteur Chrome. Les notifications GATT de 20 octets donnent une orientation 3DoF. Le laser utilise une position de main estimée. Le clic du pavé sélectionne ou tire, Home recentre le cap sur celui du casque. Le regard reprend si le flux Bluetooth s’arrête. [Protocole de la télécommande](https://github.com/krnelpan1c/Daydream-Controller-SteamVR/blob/main/Daydream_Controller_Protocol_Report.txt)
* **Machine à états (3 états)** :
  * `IDLE` : titre `GAZE POP` en `CanvasTexture` + cible sphérique « JOUER » devant le joueur (`z = -4 m`, `y = 1.15 m`) pour laisser le temps d’insérer le téléphone activable par `0,6 s` de regard.
  * `PLAYING` : manche de **`30 s`**. HUD flottant minimaliste en `CanvasTexture` (score + temps restant) placé face au joueur (`z = -5 m`, `y = 2.6 m`). Le HUD sert de repère fixe et se consulte en regardant de nouveau vers l’avant. Aucun HUD en DOM HTML pendant la session VR.
  * `GAME_OVER` : panneau final avec le score + cible « REJOUER » déclenchable au regard. Orienter cet ensemble vers le joueur à la fin de la manche, dans la limite du secteur avant, puis le fixer dans la scène.
* **Audio** : effets brefs au début de manche, à l’éclatement et à la fin. Synthèse Web Audio API avec balayage de fréquence et bruit filtré pour le *pop*. Le toucher sur le bouton VR ou le clic sur le mode écran débloque la lecture.
* **Contraintes matérielles Pixel 3 / Daydream View** :
  * Cible : **environ 60 images/s** en jeu, à mesurer sur le Pixel 3 pendant cinq minutes.
  * Plafonner le ratio de pixels en mode fenêtre. En VR, commencer à la résolution de Chrome et ajuster au besoin avec `renderer.xr.setFramebufferScaleFactor()` avant l’ouverture de la session.
  * **Build autonome** : l’application se charge avec ses seuls fichiers locaux, via le serveur de développement ou un serveur statique (ni CDN ni ressource distante).

---

## 3. Prérequis et installation sur macOS

### Outils système

* **Node.js** : utiliser la version `26.15.1` déjà installée sur ce Mac. Vite `8.4.6` accepte aussi Node `^20.19.0 || >=22.12.0`.
* **Homebrew + `adb`** (pour la validation sur Pixel 3) :
  ```bash
  brew install --cask android-platform-tools
  ```
* **Google Chrome** sur macOS (inspection manuelle et accès à `chrome://inspect`).

### Initialisation du projet

```bash
# Depuis le dossier qui contient spec.md
npm init -y
npm pkg set type="module"
npm install three@0.188.0
npm install -D vite@8.4.6 playwright@1.66.1 iwer@2.9.2
npx playwright install chromium
```

### Scripts `package.json` à configurer

* `"dev"` : `vite`
* `"build"` : `vite build`
* `"preview"` : `vite preview`
* `"verify"` : `npm run build && node scripts/verify-render.mjs`
* `"capture:pixel"` : `bash scripts/capture-pixel.sh`

### Conventions d'API impératives (Three.js 0.188 / IWER 2.9)

* Importer `VRButton` depuis `'three/addons/webxr/VRButton.js'` (ne pas utiliser `three/examples/jsm/...`).
* Utiliser **`THREE.Timer`** (`timer.connect(document)` puis `timer.update(timestamp)` une fois par frame) dans **`renderer.setAnimationLoop((timestamp) => ...)`**. Ne **jamais** utiliser `THREE.Clock` (déprécié depuis r183) ni `PCFSoftShadowMap` (supprimé depuis r186).
* Activer `renderer.xr.enabled = true`.
* Initialiser **IWER** (`import { XRDevice, metaQuest3 } from 'iwer'`) **avant** de créer le renderer ou d’interroger `navigator.xr`, avec `xrDevice.installRuntime({ forceInstall: true })` (indispensable dans Chromium car `navigator.xr` existe déjà).

---

## 4. Architecture du projet

```text
daydream-game1/
├── index.html
├── package.json
├── vite.config.js
├── src/
│   ├── main.js               # Bootstrap, chargement conditionnel d'IWER, VRButton, boucle
│   ├── game/
│   │   ├── prng.js           # PRNG déterministe (Mulberry32) initialisé par seed
│   │   ├── scene.js          # WebGLRenderer, scène, lumières, sol grille, caméra
│   │   ├── gameState.js      # États IDLE/PLAYING/GAME_OVER, spawn cibles, score, timer, particules
│   │   ├── gaze.js           # Réticule, anneau de progression, raycast 3DoF
│   │   ├── hud.js            # Panneaux CanvasTexture (titre, score, chronomètre, fin)
│   │   ├── daydreamRemote.js # GATT, décodeur de trames BLE et pointeur laser
│   │   └── audio.js          # Effets sonores synthétisés avec Web Audio API
│   └── dev/
│       ├── debug.js          # Paramètres URL et API window.__vrDebug (dev uniquement)
│       └── iwerSetup.js      # Emulation WebXR via iwer (?xr=mock en dev uniquement)
├── scripts/
│   ├── verify-render.mjs     # Capture Playwright déterministe + assertions automatiques
│   └── capture-pixel.sh      # adb reverse, capture d'écran Pixel 3, forward CDP
└── artifacts/                # Captures générées conservées localement
```

### Configuration `vite.config.js`

* `server: { host: '127.0.0.1', port: 5173, strictPort: true }` (fermé au réseau local par défaut ; compatible `adb reverse`).
* `build: { outDir: 'dist', target: 'es2022' }` et `base: './'` pour garantir que le build statique sera immédiatement déployable en conteneur lors de la phase homelab.

---

## 5. Boucle visuelle et contrat de diagnostic (macOS)

En mode développement (`import.meta.env.DEV`), l'application doit lire les paramètres URL suivants :

* `dev=1` : active la caméra de diagnostic pilotable (hors session XR) et masque tout overlay inutile.
* `yaw=<deg>` / `pitch=<deg>` : orientation initiale de la caméra (`rotation.order = 'YXZ'`).
* `state=<idle|playing|gameover>` : force l'état de la machine à états.
* `seed=<int>` : graine du PRNG pour des positions de cibles reproductibles.
* `freeze=1` : fige l'avancement automatique du temps (les ticks ne se font que via `window.__vrDebug.step(dt)`).
* `xr=mock` : charge dynamiquement `src/dev/iwerSetup.js` avant `VRButton.createButton(renderer)`.

### API globale `window.__vrDebug` (exposée uniquement en `import.meta.env.DEV`)

* `setCameraPose(yawDeg, pitchDeg)` : oriente la caméra (ou met à jour le quaternion de l'appareil IWER si actif).
* `aimAtTarget(index)` : oriente exactement la caméra vers la cible d'indice `index` (utile pour valider le *gaze* de façon fiable).
* `setState(state)` : force `IDLE`, `PLAYING` ou `GAME_OVER`.
* `step(dtSeconds)` : avance la simulation (oscillations, progression du regard, particules, chronomètre) de façon déterministe et force un rendu.
* `popTarget(index)` : déclenche immédiatement l'éclatement d'une cible.
* `feedDaydreamReport(bytes)` injecte une trame simulée. `disconnectDaydream()` réactive le regard.
* `getSnapshot()` : retourne `{ state, score, timeLeft, gazeProgress, targetCount, isPresenting, targetPositions, webglError, frameCount }`.

### Comportement attendu de `scripts/verify-render.mjs` (`npm run verify`)

1. Démarre le serveur de dev Vite en processus enfant (réutilise le port `5173` uniquement si le serveur sert bien cette application) et le termine proprement dans un bloc `finally`.
2. Lance Chromium via Playwright en `1280×720` :
   * **Par défaut sur macOS** : ne **pas** passer `--disable-gpu` ni `--use-angle=swiftshader` (Chromium headless utilise Metal nativement).
   * **Repli optionnel** : si `process.env.FORCE_SWIFTSHADER === '1'`, ajouter `--use-angle=swiftshader --enable-unsafe-swiftshader`.
3. Échoue avec un code de sortie non nul si au moins une condition survient :
   * erreur `console.error` ou `pageerror` ;
   * contexte WebGL absent ou perdu (`gl.isContextLost()`) ;
   * erreur de compilation/link de shader GLSL ;
   * capture PNG quasi uniforme (écran noir/blanc ou canvas vide).
4. Génère **7 captures reproductibles** dans `artifacts/` (en attendant au moins 2 frames rendues avant chaque capture) :
   * `01-idle-front.png` (`?dev=1&state=idle&seed=42&freeze=1`, yaw `0°`, pitch `0°`) ;
   * `02-playing-front.png` (`?dev=1&state=playing&seed=42&freeze=1`, yaw `0°`, pitch `5°`) ;
   * `03-playing-right60.png` (idem avec `yaw=-60`) ;
   * `04-playing-gaze-half.png` (`aimAtTarget(0)` puis `step(0.3)` → anneau de progression visible à ~50 % sur la cible) ;
   * `05-gameover.png` (après `popTarget(0)` puis passage à `GAME_OVER`, score `>= 1`) ;
   * `06-iwer-xr.png` (`?xr=mock&seed=42`, clic sur le bouton `Enter VR`, assertions `isPresenting === true` et deux vues de dimensions positives avec `xrDevice.stereoEnabled = true`, puis capture et fermeture propre de session) ;
   * `07-daydream-remote.png` pendant la visée sur une cible avec une télécommande simulée.
5. **Action obligatoire de l'agent** : ouvrir et inspecter visuellement les 7 PNG générés (lisibilité du HUD, centrage du réticule, présence et contraste des cibles, anneau de remplissage visible sur `04`, rendu stéréo/session active sur `06`).

---

## 6. Boucle de validation matérielle (Pixel 3 + Daydream View)

Préparation du Pixel 3 : débogage USB activé et Chrome au premier plan sur `http://localhost:5173`. Toucher « Entrer en VR » avant d’insérer le téléphone. Le viseur est un **Daydream View 2017 Charbon (G014A)**, que l’application Daydream reconnaissait via NFC. Le scanner QR de Chrome appartient à Cardboard. Le profil de secours permet de vérifier la sortie stéréo. Pour l’essai porté, évaluer le profil Cardboard « Daydream View (2017) » décrit dans le plan. Si l’insertion ouvre l’ancienne application Daydream, refaire le test en désactivant temporairement le NFC.

Depuis le Mac, démarrer `npm run dev` ou `npm run preview` après un build. Dans un second terminal :

```bash
npm run capture:pixel -- --open  # Configure ADB et ouvre Chrome sur le Pixel
npm run capture:pixel           # Capture la session déjà ouverte
```

Le script configure le tunnel ADB pour `http://localhost:5173` et le transfert DevTools sur le port 9222. En Wi-Fi, utiliser le débogage sans fil d’Android, puis sélectionner la ligne Wi-Fi de `adb devices` avec `ANDROID_SERIAL=<identifiant-Wi-Fi> npm run capture:pixel -- --open`. Le serveur reste accessible au Pixel via son adresse locale. Avec `--setup`, il configure les ports sans ouvrir Chrome. Il réutilise les redirections existantes si elles correspondent aux ports attendus. L’option `?scale=0.8` permet de refaire le test avec une résolution VR réduite. [Appairage ADB Wi-Fi](https://developer.android.com/tools/adb#connect-to-a-device-over-wi-fi)

* **Ce que valide la capture `pixel-vr.png`** : rendu stéréoscopique double œil avec distorsion optique, absence d'écran noir et absence de boîte de dialogue Chrome bloquante.
* **Ce qui reste à valider dans le casque** — rendu net et fusion confortable des deux images avec le profil de ce viseur, suivi 3DoF dans les trois axes, manche complète au regard, fluidité et chauffe après cinq minutes.

---

## 7. Critères d'acceptation

* [x] `npm run build` réussit sans erreur ni avertissement bloquant et génère un dossier `dist/` strictement statique.
* [x] `npm run verify` s'exécute jusqu'au bout avec code de sortie `0`, zéro `console.error`/`pageerror` et contexte WebGL sain.
* [x] Les captures dans `artifacts/` ont été générées et inspectées visuellement par l'agent.
* [x] Le build de production se charge depuis le serveur local en bloquant toute requête de l’application vers une autre origine.
* [x] `scripts/capture-pixel.sh` fonctionne et documente le test sur `http://localhost:5173`.
* [x] Le jeu termine une manche dans le Daydream View sur le Pixel 3. L’essai couvre le suivi, la visée, le score et la relance. L’utilisateur a confirmé que le rendu lui semblait bon.
* [ ] Mesurer la cadence et la chauffe après cinq minutes dans le casque.
* [x] Le dossier `dist/` est déployable tel quel sur un serveur statique pour la phase suivante.

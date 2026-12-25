# Gaze Pop

Gaze Pop is a short VR target game for the Pixel 3 and the 2017 Google Daydream View. Hold your gaze on a target for 0.6 seconds to pop it. Rounds last 30 seconds, and all targets stay within the front sector. You can play without a controller.

![Gaze Pop on desktop with three visible targets, the gaze progress ring, score and timer](docs/gaze-pop.png)

## Play

1. In Finder, double-click [Lancer Gaze Pop.command](<Lancer Gaze Pop.command>). The launcher builds and serves the game, or reuses the running Gaze Pop server. Keep the Terminal window open while you play.
2. When the Pixel 3 is connected through ADB, the launcher opens the game in Chrome on the phone. It prefers Wi-Fi and also works over USB. To play on the Mac, open `http://127.0.0.1:5173/` and click **Jouer à l’écran** (Play on screen).
3. On the Pixel, tap **Entrer en VR** (Enter VR) and grant Chrome permission if prompted. Hold the phone in landscape at eye level, facing straight ahead, then insert it in the viewer. Look at the **JOUER** (Play) sphere to start.

Tap **Tester le son** (Test sound) before putting on the headset to check the phone’s media volume.

If you connect the Pixel after starting the server, double-click the launcher again. To stop a server started by the launcher, press **Ctrl+C** in its Terminal window.

## Optional Daydream controller

On the start screen in Chrome, wake the controller and tap **Connecter la télécommande** (Connect controller). Select **Daydream controller** in Chrome’s Bluetooth picker, then tap **Entrer en VR**. Start from the game’s picker. Chrome or Android can still ask for Bluetooth permission or confirmation.

- Aim the laser and click the touchpad to select **JOUER**, pop a target or select **REJOUER**.
- Look and point in the same direction, then press **Home** to align the laser’s heading with the headset.
- Gaze selection resumes whenever the controller disconnects or stops sending usable reports.

If Chrome establishes the link but the game stays on **aucun mouvement reçu** (no movement received), try bonding the controller once in the Pixel's Bluetooth settings. On the tested Pixel 3, Chrome started receiving reports after this step. Return to the game and select the controller again in Chrome. The **Télécommande prête** message confirms that the game is receiving usable reports.

The game subscribes to the controller’s GATT notifications through Web Bluetooth. Other apps connected to the controller, firmware behaviour and browser permissions can affect discovery or streaming. Orientation gives rotation in three axes. The laser starts at an estimated hand position. [Web Bluetooth in Chrome](https://developer.chrome.com/docs/capabilities/bluetooth) · [Daydream controller protocol](https://github.com/krnelpan1c/Daydream-Controller-SteamVR/blob/main/Daydream_Controller_Protocol_Report.txt)

## How it works

The Mac serves the game on its loopback interface. **ADB reverse** connects port 5173 on the Pixel to port 5173 on the Mac over Wi-Fi or USB.

```text
Chrome on the Pixel             ADB via Wi-Fi or USB            Mac server
http://localhost:5173/  ────────────────────────────────►  http://127.0.0.1:5173/
```

Chrome treats `localhost` as a secure context, so WebXR can run over HTTP for this setup. Chrome runs the game and renders both eyes on the Pixel using Cardboard. The Daydream View provides the optics. [Starting WebXR sessions](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API/Startup_and_shutdown) · [Cardboard in Chromium](https://chromium.googlesource.com/chromium/src/+/main/device/vr/README.md)

## Requirements and reconnection

- **Mac** — Node.js and npm. The project was tested with Node 26.15.1. The launcher installs dependencies from the lockfile with `npm ci` if Vite is missing.
- **Pixel over USB** — Install ADB on the Mac with `brew install --cask android-platform-tools` if needed. Enable USB debugging on the Pixel and authorize the Mac when prompted.
- **Pixel over Wi-Fi** — Connect both devices to the same network and enable **Wireless debugging** in the Pixel's developer options. If the Mac is not paired yet, choose **Pair device with pairing code** on the Pixel and run `adb pair ADDRESS:PORT` on the Mac. Check that the Wi-Fi entry in `adb devices -l` shows `device`. [Android wireless debugging guide](https://developer.android.com/tools/adb#connect-to-a-device-over-wi-fi)

## Development

```bash
npm ci                          # Install dependencies
npm run dev                     # Start Vite with live reload
npm run build                   # Build the static site in dist/
npx playwright install chromium # Install the test browser
npm run verify                  # Build, test and save seven PNGs to artifacts/
```

To open Chrome or take a capture over Wi-Fi, replace `WIFI_SERIAL` with the Wi-Fi device identifier in the first column of `adb devices -l`. Keep the Mac server running.

```bash
ANDROID_SERIAL=WIFI_SERIAL npm run capture:pixel -- --open
ANDROID_SERIAL=WIFI_SERIAL npm run capture:pixel
```

The capture is saved to `artifacts/pixel-vr.png`. For USB, omit the `ANDROID_SERIAL=WIFI_SERIAL` prefix. To start the Mac server without opening Chrome on the Pixel, run `./Lancer\ Gaze\ Pop.command --server-only` from Terminal.

In development mode, `window.__vrDebug.feedDaydreamReport(bytes)` injects a 20-byte report through the decoder. `disconnectDaydream()` clears the simulation. The verification script also runs a simulated GATT connection inside IWER.

[Game specification (French)](spec.md) · [Feasibility study and test results (French)](plan-implementation.md)

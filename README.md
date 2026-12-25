# Gaze Pop

Gaze Pop is a short VR target game for the Pixel 3 and the 2017 Google Daydream View. Hold your gaze on a target for 0.6 seconds to pop it. Rounds last 30 seconds, and all targets stay within the front sector. You can play without a controller.

![Gaze Pop on desktop with three visible targets, the gaze progress ring, score and timer](docs/gaze-pop.png)

## Play

1. In Finder, double-click [Lancer Gaze Pop.command](<Lancer Gaze Pop.command>). The launcher builds and serves the game, or reuses the running Gaze Pop server. Keep the Terminal window open while you play.
2. When the Pixel 3 is connected through ADB, the launcher opens the game in Chrome on the phone. It prefers Wi-Fi and also works over USB. To play on the Mac, open `http://127.0.0.1:5173/` and click **Jouer à l’écran** (Play on screen).
3. On the Pixel, tap **Entrer en VR** (Enter VR) and grant Chrome permission if prompted. Hold the phone in landscape at eye level, facing straight ahead, then insert it in the viewer. Look at the **JOUER** (Play) sphere to start.

Tap **Tester le son** (Test sound) before putting on the headset to check the phone’s media volume.

If you connect the Pixel after starting the server, double-click the launcher again. To stop a server started by the launcher, press **Ctrl+C** in its Terminal window.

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
npm run verify                  # Build, test and save six PNGs to artifacts/
```

To open Chrome or take a capture over Wi-Fi, replace `WIFI_SERIAL` with the Wi-Fi device identifier in the first column of `adb devices -l`. Keep the Mac server running.

```bash
ANDROID_SERIAL=WIFI_SERIAL npm run capture:pixel -- --open
ANDROID_SERIAL=WIFI_SERIAL npm run capture:pixel
```

The capture is saved to `artifacts/pixel-vr.png`. For USB, omit the `ANDROID_SERIAL=WIFI_SERIAL` prefix. To start the Mac server without opening Chrome on the Pixel, run `./Lancer\ Gaze\ Pop.command --server-only` from Terminal.

[Game specification (French)](spec.md) · [Feasibility study and test results (French)](plan-implementation.md)

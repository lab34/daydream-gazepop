import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';

const vite = resolve('node_modules/vite/bin/vite.js');
const output = resolve('artifacts');
const dev = 'http://127.0.0.1:5173';
const preview = 'http://127.0.0.1:5188';
const servers = [];
const errors = [];

async function identify(url, isDev) {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(1000) });
  } catch {
    return false;
  }
  const html = await response.text();
  assert(response.ok && html.includes('<title>Gaze Pop</title>'), `Port occupé par une autre application : ${url}`);
  assert.equal(html.includes('/@vite/client'), isDev, `Mauvais type de serveur sur ${url}`);
  return true;
}

async function start(url, isDev) {
  if (await identify(url, isDev)) return;
  const args = isDev ? [] : ['preview', '--port', new URL(url).port];
  const server = spawn(process.execPath, [vite, ...args], { stdio: 'inherit' });
  servers.push(server);
  for (let attempt = 0; attempt < 50 && server.exitCode === null; attempt++) {
    await delay(100);
    if (await identify(url, isDev)) return;
  }
  throw new Error(`Serveur Vite indisponible sur ${url}`);
}

async function frames(page) {
  const count = await page.evaluate(() => window.__vrDebug.getSnapshot().frameCount);
  await page.waitForFunction((previous) => window.__vrDebug.getSnapshot().frameCount >= previous + 2, count);
  const snapshot = await page.evaluate(() => window.__vrDebug.getSnapshot());
  assert.equal(snapshot.webglError, false, 'Contexte WebGL ou shader en erreur');
  return snapshot;
}

function verifyPixels(buffer, filename) {
  const { data, width, height } = PNG.sync.read(buffer);
  const buckets = new Map();
  let total = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let y = 0; y < height; y += 3) {
    for (let x = 0; x < width; x += 3) {
      const index = (y * width + x) * 4;
      const r = data[index], g = data[index + 1], b = data[index + 2];
      const light = (r * 0.2126 + g * 0.7152 + b * 0.0722);
      min = Math.min(min, light);
      max = Math.max(max, light);
      const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
      total++;
    }
  }
  assert(buckets.size >= 8 && max - min > 55
    && Math.max(...buckets.values()) / total < 0.985, `Capture quasi uniforme : ${filename}`);
}

async function capture(page, filename) {
  const snapshot = await frames(page);
  const buffer = await page.screenshot({ path: resolve(output, filename) });
  verifyPixels(buffer, filename);
  console.log(`Vérifiée : ${filename}`);
  return snapshot;
}

function watch(page) {
  page.on('console', (entry) => {
    if (entry.type() === 'error') errors.push(entry.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return page;
}

async function open(page, query) {
  await page.goto(`${dev}/?${query}`);
  await page.waitForFunction(() => Boolean(window.__vrDebug));
  return frames(page);
}

function verifyFrontSector(positions) {
  assert.equal(positions.length, 5);
  const targets = positions.map(([x, y, z]) => {
    const height = y - 1.6;
    const distance = Math.hypot(x, height, z);
    const azimuth = Math.abs(Math.atan2(x, -z) * 180 / Math.PI);
    assert(azimuth <= 69.000001 && z < -0.45, 'Une cible sort du secteur avant');
    return { direction: [x / distance, height / distance, z / distance], radius: Math.asin(0.45 / distance) };
  });
  targets.forEach((target, index) => {
    for (const other of targets.slice(index + 1)) {
      const dot = target.direction.reduce((sum, axis, k) => sum + axis * other.direction[k], 0);
      assert(Math.acos(dot) > target.radius + other.radius, 'Deux cibles se chevauchent');
    }
  });
}

async function verifyAudio(page) {
  const cues = await page.evaluate(async () => {
    const { createAudio } = await import('/src/game/audio.js');
    const offline = [];
    window.AudioContext = function () {
      const context = new OfflineAudioContext(1, 22050, 44100);
      context.resume = () => Promise.resolve();
      offline.push(context);
      return context;
    };
    return Promise.all(['start', 'pop', 'end'].map(async (cue) => {
      const audio = createAudio();
      audio.unlock();
      audio.play(cue);
      const samples = (await offline.at(-1).startRendering()).getChannelData(0);
      let peak = 0;
      let lastSound = 0;
      samples.forEach((sample, index) => {
        peak = Math.max(peak, Math.abs(sample));
        if (Math.abs(sample) > 0.001) lastSound = index;
      });
      return { cue, peak, duration: lastSound / 44100 };
    }));
  });
  for (const { cue, peak, duration } of cues) {
    assert(peak > 0.2 && peak < 0.65 && duration > 0.12 && duration < 0.45, `Effet audio invalide : ${cue}`);
  }
  assert(cues[1].duration < cues[0].duration && cues[0].duration < cues[2].duration);
}

function daydreamPacket({ orientation = [0, 0, 0], buttons = 0 } = {}) {
  const packet = new Uint8Array(20);
  orientation.forEach((value, axis) => {
    const raw = Math.round(value * 4095 / (2 * Math.PI)) & 0x1fff;
    for (let bit = 0; bit < 13; bit++) {
      const position = 14 + axis * 13 + bit;
      packet[position >> 3] |= ((raw >> (12 - bit)) & 1) << (7 - (position & 7));
    }
  });
  packet[18] = buttons;
  return Array.from(packet);
}

async function verifyDaydreamRemote(page, common) {
  const decoded = await page.evaluate(async () => {
    const { decodeDaydreamReport } = await import('/src/game/daydreamRemote.js');
    const encoded = '5893FE27EB00EFFF041000B0000003FF51FBBF1F';
    const storage = Uint8Array.from((`00${encoded}00`).match(/../g), (byte) => Number.parseInt(byte, 16));
    return {
      packet: decodeDaydreamReport(new DataView(storage.buffer, 1, 20)),
      invalid: decodeDaydreamReport(new DataView(storage.buffer)),
    };
  });
  assert.equal(decoded.invalid, null);
  const { packet } = decoded;
  assert.equal(packet.timestamp, 177);
  assert.equal(packet.sequence, 4);
  assert.deepEqual(packet.orientation.map((value) => Math.round(value * 4095 / (2 * Math.PI))), [-15, 2027, 29]);
  assert.deepEqual(packet.accelerationRaw, [-4, 520, 11]);
  assert.deepEqual(packet.gyroscopeRaw, [0, 0, -6]);
  assert.deepEqual(packet.touch, [143, 221]);
  assert.deepEqual([packet.click, packet.home, packet.app, packet.volumeDown, packet.volumeUp], Array(5).fill(true));

  await open(page, `${common}&state=playing`);
  const feed = (packetOptions, seconds = 0) => page.evaluate(([bytes, dt]) => {
    window.__vrDebug.feedDaydreamReport(bytes);
    window.__vrDebug.step(dt);
    return window.__vrDebug.getSnapshot();
  }, [daydreamPacket(packetOptions), seconds]);

  const centered = await feed({}, 0.8);
  assert.equal(centered.remote.visible, true);
  assert.equal(centered.score, 0, 'Le laser seul ne doit pas compter comme un tir');
  const direction = centered.targetPositions[0].map((component, axis) => component - centered.remote.origin[axis]);
  const magnitude = Math.hypot(...direction);
  const angle = Math.acos(-direction[2] / magnitude);
  const axisLength = Math.hypot(direction[0], direction[1]);
  const aim = [angle * direction[1] / axisLength, -angle * direction[0] / axisLength, 0];
  assert.equal((await feed({ orientation: aim })).remote.hit, true);
  await capture(page, '07-daydream-remote.png');
  assert.equal((await feed({ orientation: aim, buttons: 1 })).score, 1);
  assert.equal((await feed({ orientation: aim, buttons: 1 })).score, 1, 'Un clic maintenu ne peut tirer deux fois');
  const offTarget = await feed({ orientation: [0, 0.7, 0] });
  assert(Math.abs(offTarget.remote.forward[0]) > 0.6);
  const missed = await feed({ orientation: [0, 0.7, 0], buttons: 1 });
  assert.equal(missed.score, 1, 'Tirer dans le vide ne rapporte pas de point');

  await page.evaluate(() => window.__vrDebug.setCameraPose(-30, 0));
  const home = await feed({ orientation: [0, 0.7, 0], buttons: 2 });
  assert(Math.abs(home.remote.forward[0] - 0.5) < 0.01, 'Home doit suivre le cap du casque');
  await page.evaluate(() => {
    const debug = window.__vrDebug;
    debug.disconnectDaydream();
    debug.aimAtTarget(1);
    debug.step(0.6);
  });
  const fallback = await frames(page);
  assert.equal(fallback.remote.visible, false);
  assert.equal(fallback.score, 2, 'Le regard doit reprendre après déconnexion');
}

let browser;
try {
  await mkdir(output, { recursive: true });
  await start(dev, true);
  await start(preview, false);
  browser = await chromium.launch({
    args: process.env.FORCE_SWIFTSHADER === '1'
      ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
  });
  const page = watch(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
  const common = 'dev=1&seed=42&freeze=1';

  await open(page, `${common}&state=idle`);
  assert.equal((await capture(page, '01-idle-front.png')).state, 'IDLE');
  await page.evaluate(() => {
    window.__vrDebug.aimAtTarget(0);
    window.__vrDebug.step(0.6);
  });
  assert.equal((await frames(page)).state, 'PLAYING');

  await open(page, `${common}&state=playing&pitch=5`);
  const front = await capture(page, '02-playing-front.png');
  verifyFrontSector(front.targetPositions);
  assert.equal(front.timeLeft, 30);

  await open(page, `${common}&state=playing&yaw=-60&pitch=5`);
  const right = await capture(page, '03-playing-right60.png');
  assert.deepEqual(right.targetPositions, front.targetPositions);

  await page.evaluate(() => {
    window.__vrDebug.aimAtTarget(0);
    window.__vrDebug.step(0.3);
  });
  const half = await capture(page, '04-playing-gaze-half.png');
  assert(Math.abs(half.gazeProgress - 0.5) < 0.03);
  assert.equal(half.score, 0);

  await page.evaluate(() => {
    window.__vrDebug.setCameraPose(0, -70);
    window.__vrDebug.step(0.1);
  });
  assert.equal((await frames(page)).gazeProgress, 0);
  await page.evaluate(() => {
    window.__vrDebug.aimAtTarget(0);
    window.__vrDebug.step(0.6);
  });
  const afterHit = await frames(page);
  assert.equal(afterHit.score, 1);
  assert.equal(afterHit.targetCount, 5);
  assert.notDeepEqual(afterHit.targetPositions[0], half.targetPositions[0]);

  await page.evaluate(() => window.__vrDebug.step(window.__vrDebug.getSnapshot().timeLeft));
  const ended = await capture(page, '05-gameover.png');
  assert.equal(ended.state, 'GAME_OVER');
  assert.equal(ended.score, 1);
  assert.equal(ended.timeLeft, 0);
  await page.evaluate(() => {
    window.__vrDebug.aimAtTarget(0);
    window.__vrDebug.step(0.6);
  });
  const replay = await frames(page);
  assert.equal(replay.state, 'PLAYING');
  assert.equal(replay.score, 0);

  const respawns = await page.evaluate(() => {
    const debug = window.__vrDebug;
    return Array.from({ length: 240 }, (_, index) => {
      const target = index % 5;
      debug.aimAtTarget(target);
      debug.step(0.016);
      debug.popTarget(target);
      return debug.getSnapshot().targetPositions;
    });
  });
  respawns.forEach(verifyFrontSector);
  await page.evaluate(() => {
    const debug = window.__vrDebug;
    debug.setCameraPose(-150, 0);
    debug.step(debug.getSnapshot().timeLeft);
    debug.aimAtTarget(0);
    debug.step(0.6);
  });
  const rearReplay = await frames(page);
  assert.equal(rearReplay.state, 'PLAYING');
  assert.equal(rearReplay.score, 0);
  verifyFrontSector(rearReplay.targetPositions);
  assert.equal(rearReplay.targetPositions[0][0], 0, 'La relance doit conserver le cap initial');
  await verifyAudio(page);
  await verifyDaydreamRemote(page, common);

  await page.addInitScript(() => {
    const characteristic = new EventTarget();
    const device = new EventTarget();
    const trace = {};
    characteristic.startNotifications = async () => { trace.notifications = true; };
    device.gatt = {
      async connect() { return this; },
      async getPrimaryService(uuid) {
        trace.service = uuid;
        return {
          async getCharacteristic(uuid) {
            trace.characteristic = uuid;
            return characteristic;
          },
        };
      },
      disconnect() {},
    };
    Object.defineProperty(navigator, 'bluetooth', {
      value: {
        async requestDevice(options) {
          trace.request = options;
          return device;
        },
      },
    });
    window.testDaydreamGatt = {
      trace,
      notify(buttons = 0) {
        characteristic.value = new DataView(new ArrayBuffer(20));
        characteristic.value.setUint8(18, buttons);
        characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
      },
      disconnect() { device.dispatchEvent(new Event('gattserverdisconnected')); },
    };
  });
  await open(page, 'xr=mock&seed=42&freeze=1');
  await page.getByRole('button', { name: 'Connecter la télécommande', exact: true }).click();
  await page.getByRole('button', { name: 'Déconnecter la télécommande', exact: true }).waitFor();
  const { request, service, characteristic, notifications } = await page.evaluate(() => window.testDaydreamGatt.trace);
  assert.equal(service, '0000fe55-0000-1000-8000-00805f9b34fb');
  assert.equal(characteristic, '00000001-1000-1000-8000-00805f9b34fb');
  assert(request.optionalServices.includes(service) && notifications);
  assert.equal((await frames(page)).remote.stream, 'waiting');

  await page.getByRole('button', { name: 'Entrer en VR' }).click();
  await page.waitForFunction(() => {
    const { isPresenting, xrViews } = window.__vrDebug.getSnapshot();
    return isPresenting && xrViews.filter(({ width, height }) => width > 0 && height > 0).length === 2;
  });
  const stereo = await capture(page, '06-iwer-xr.png');
  assert.deepEqual(stereo.xrViews.map(({ eye }) => eye), ['left', 'right']);
  const remoteXr = await page.evaluate(() => {
    const debug = window.__vrDebug;
    window.testDaydreamGatt.notify();
    debug.step(0);
    return debug.getSnapshot().remote;
  });
  assert.equal(remoteXr.status, 'connected');
  assert.equal(remoteXr.stream, 'streaming');
  assert.equal(remoteXr.notificationCount, 1);
  assert.equal(remoteXr.lastNotificationSize, 20);
  assert.equal(remoteXr.visible, true);
  assert.equal(remoteXr.hit, true, 'Le rayon doit atteindre la sphère JOUER dans la session XR');
  const remoteStart = await page.evaluate(() => {
    const debug = window.__vrDebug;
    window.testDaydreamGatt.notify(1);
    debug.step(0);
    return debug.getSnapshot().state;
  });
  assert.equal(remoteStart, 'PLAYING');
  await page.waitForFunction(() => window.__vrDebug.getSnapshot().remote.stream === 'silent');
  const staleRemote = await page.evaluate(() => {
    const debug = window.__vrDebug;
    debug.step(0);
    return debug.getSnapshot().remote;
  });
  assert.equal(staleRemote.visible, false, 'Le laser doit disparaître si les notifications cessent');
  await page.evaluate(() => window.testDaydreamGatt.disconnect());
  assert.equal((await frames(page)).remote.visible, false);
  assert.equal((await frames(page)).remote.status, 'disconnected');
  await page.evaluate(() => window.__vrDebug.endSession());
  await page.waitForFunction(() => !window.__vrDebug.getSnapshot().isPresenting);
  await page.close();

  const production = watch(await browser.newPage());
  const external = [];
  await production.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === preview) return route.continue();
    external.push(url.href);
    return route.abort();
  });
  await production.goto(`${preview}/?dev=1&xr=mock`);
  await production.locator('canvas').waitFor();
  await production.getByRole('button', { name: 'Tester le son' }).click();
  await production.getByRole('button', { name: 'Jouer à l’écran' }).click();
  await production.waitForFunction(() => document.getElementById('desktop').hidden);
  assert.equal(await production.evaluate(() => typeof window.__vrDebug), 'undefined');
  assert.deepEqual(external, [], 'Requêtes externes dans le build');
  assert.deepEqual(errors, [], 'Erreurs dans le navigateur');
  console.log('Transitions, secteur avant, sons, télécommande Daydream simulée, stéréo IWER et build statique vérifiés.');
} finally {
  try {
    await browser?.close();
  } finally {
    for (const server of servers) {
      if (server.exitCode === null) server.kill();
    }
  }
}

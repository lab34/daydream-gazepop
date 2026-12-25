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

  await open(page, 'xr=mock&seed=42&freeze=1');
  await page.getByRole('button', { name: 'Entrer en VR' }).click();
  await page.waitForFunction(() => {
    const { isPresenting, xrViews } = window.__vrDebug.getSnapshot();
    return isPresenting && xrViews.filter(({ width, height }) => width > 0 && height > 0).length === 2;
  });
  const stereo = await capture(page, '06-iwer-xr.png');
  assert.deepEqual(stereo.xrViews.map(({ eye }) => eye), ['left', 'right']);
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
  console.log('Transitions, secteur avant, effets sonores, stéréo IWER et build statique vérifiés.');
} finally {
  try {
    await browser?.close();
  } finally {
    for (const server of servers) {
      if (server.exitCode === null) server.kill();
    }
  }
}

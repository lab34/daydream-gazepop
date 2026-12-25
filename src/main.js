import './style.css';
import * as THREE from 'three';
import { createScene, EYE_HEIGHT, FORWARD } from './game/scene.js';
import { createHud } from './game/hud.js';
import { createGaze } from './game/gaze.js';
import { createAudio } from './game/audio.js';
import { createGame } from './game/gameState.js';
import { createDaydreamRemote } from './game/daydreamRemote.js';

const parameters = new URLSearchParams(location.search);
const diagnostic = import.meta.env.DEV && parameters.get('dev') === '1';
const frozen = import.meta.env.DEV && parameters.get('freeze') === '1';
let mock = null;
if (import.meta.env.DEV && parameters.get('xr') === 'mock') {
  const { installMock } = await import('./dev/iwerSetup.js');
  mock = installMock();
}
const { VRButton } = await import('three/addons/webxr/VRButton.js');

const container = document.getElementById('game');
const controls = document.getElementById('controls');
const desktopButton = document.getElementById('desktop');
const soundCheck = document.getElementById('sound-check');
const status = document.getElementById('status');
const remoteButton = document.getElementById('remote');
const remoteStatus = document.getElementById('remote-status');
const { renderer, scene, camera, rig, resize } = createScene(container);
const { xr } = renderer;
const hud = createHud(scene);
const gaze = createGaze(scene);
const audio = createAudio();
const bluetooth = navigator.bluetooth;
const remote = createDaydreamRemote(scene, bluetooth, (state, stage, error) => {
  remoteButton.disabled = state === 'connecting';
  remoteButton.textContent = state === 'connected'
    ? 'Déconnecter la télécommande' : 'Connecter la télécommande';
  const messages = {
    idle: '',
    connecting: stage === 'gatt' ? 'Télécommande sélectionnée. Liaison Bluetooth en cours…'
      : 'Choisissez la télécommande dans Chrome.',
    connected: {
      waiting: 'Liaison Bluetooth établie. En attente des mouvements de la télécommande…',
      streaming: 'Télécommande prête. Clic sur le pavé pour tirer, Home pour recentrer.',
      silent: 'Télécommande reliée, mais aucun mouvement reçu. Vous pouvez jouer au regard.',
    }[stage],
    disconnected: 'Télécommande déconnectée. Vous pouvez jouer au regard.',
    error: 'Connexion impossible. Réveillez la télécommande et réessayez, ou jouez au regard.',
  };
  if (state === 'error' && error.name === 'SecurityError') {
    remoteStatus.textContent = 'Chrome a refusé l’accès Bluetooth. Vous pouvez jouer au regard.';
  } else if (state === 'error' && stage === 'gatt') {
    remoteStatus.textContent = 'Télécommande détectée, mais la liaison Bluetooth a échoué. Réveillez-la et réessayez, ou jouez au regard.';
  } else {
    remoteStatus.textContent = messages[state];
  }
});
const seed = import.meta.env.DEV && parameters.has('seed')
  ? Number(parameters.get('seed')) : crypto.getRandomValues(new Uint32Array(1))[0];
const game = createGame(scene, hud, gaze, remote, audio, seed);

xr.setReferenceSpaceType('local');
const scale = Number(parameters.get('scale'));
if (Number.isFinite(scale) && scale >= 0.5 && scale <= 1) xr.setFramebufferScaleFactor(scale);

const head = {
  position: new THREE.Vector3(0, EYE_HEIGHT, 0),
  orientation: new THREE.Quaternion(),
  forward: new THREE.Vector3(0, 0, -1),
  valid: true,
};

const mouseOrientation = new THREE.Euler(0, 0, 0, 'YXZ');
const recenter = new THREE.Quaternion();
const rawForward = new THREE.Vector3();
const vertical = new THREE.Vector3(0, 1, 0);
let centered = false;
let desktopActive = false;
let drag = null;

function setAngles(yaw, pitch) {
  mouseOrientation.set(
    THREE.MathUtils.degToRad(THREE.MathUtils.clamp(pitch, -89, 89)),
    THREE.MathUtils.degToRad(yaw), 0, 'YXZ',
  );
  if (mock) {
    const { x, y, z, w } = new THREE.Quaternion().setFromEuler(mouseOrientation);
    mock.quaternion.set(x, y, z, w);
  }
}

function orientBy(dx, dy) {
  setAngles(
    THREE.MathUtils.radToDeg(mouseOrientation.y) + dx,
    THREE.MathUtils.radToDeg(mouseOrientation.x) + dy,
  );
}

const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (event) => {
  if (!desktopActive || xr.isPresenting || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
});
canvas.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  orientBy((drag.x - event.clientX) * 0.22, (event.clientY - drag.y) * 0.22);
  drag.x = event.clientX;
  drag.y = event.clientY;
});
canvas.addEventListener('lostpointercapture', () => { drag = null; });
const directions = { ArrowLeft: [5, 0], ArrowRight: [-5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] };
window.addEventListener('keydown', (event) => {
  if (!desktopActive || xr.isPresenting || !Object.hasOwn(directions, event.key)) return;
  event.preventDefault();
  orientBy(...directions[event.key]);
});

desktopButton.addEventListener('click', () => {
  audio.unlock();
  desktopActive = true;
  desktopButton.hidden = true;
  game.setState('PLAYING');
  status.textContent = 'Glissez ou utilisez les flèches pour viser';
});

soundCheck.addEventListener('click', () => {
  audio.unlock();
  audio.play('start');
});

remoteButton.disabled = !bluetooth;
if (!bluetooth) remoteStatus.textContent = 'Bluetooth Web indisponible. Vous pouvez jouer au regard.';
remoteButton.addEventListener('click', () => {
  if (remote.status === 'connected') {
    remote.disconnect();
  } else {
    void remote.connect();
  }
});
window.addEventListener('pagehide', () => remote.disconnect());

if (!diagnostic) {
  const button = VRButton.createButton(renderer);
  if (button instanceof HTMLButtonElement) {
    function translateButton() {
      if (button.textContent === 'ENTER VR') {
        button.textContent = 'Entrer en VR';
        status.textContent = desktopActive ? 'Glissez ou utilisez les flèches pour viser' : '';
      } else if (button.textContent === 'VR NOT SUPPORTED' || button.textContent === 'VR NOT ALLOWED') {
        button.hidden = true;
        if (!desktopActive) status.textContent = 'VR immersive indisponible sur cet appareil';
      }
    }
    new MutationObserver(translateButton).observe(button, { childList: true });
    button.addEventListener('click', audio.unlock, { capture: true });
    remoteButton.after(button);
  } else {
    status.textContent = 'VR immersive indisponible sur cet appareil';
  }
} else {
  controls.hidden = true;
}

const timer = new THREE.Timer();
timer.connect(document);
let frameCount = 0;
let xrViews = [];
let previousXrTimestamp;
let trackingFrames = false;
const xrFrameTimes = [];
let glError = 0;
let shaderError = false;
const gl = renderer.getContext();
renderer.debug.onShaderError = (context, program, vertex, fragment) => {
  shaderError = true;
  console.error('Erreur WebGL', context.getProgramInfoLog(program),
    context.getShaderInfoLog(vertex), context.getShaderInfoLog(fragment));
};
canvas.addEventListener('webglcontextlost', () => {
  status.textContent = 'Rendu graphique interrompu. Rechargez la page.';
  controls.hidden = false;
});

xr.addEventListener('sessionstart', () => {
  controls.hidden = true;
  game.setState('IDLE');
  recenter.identity();
  remote.recenter();
  centered = false;
  timer.reset();
  previousXrTimestamp = undefined;
  xrFrameTimes.length = 0;
});

xr.addEventListener('sessionend', () => {
  rig.position.set(0, 0, 0);
  rig.quaternion.identity();
  camera.position.set(0, EYE_HEIGHT, 0);
  camera.rotation.copy(mouseOrientation);
  resize();
  xrViews = [];
  timer.reset();
  game.setState('IDLE');
  gaze.reset();
  remote.recenter();
  controls.hidden = diagnostic;
  desktopButton.hidden = false;
  desktopActive = false;
  status.textContent = '';
});

function readPose(frame) {
  if (xr.isPresenting) {
    const session = frame?.session;
    const space = xr.getReferenceSpace();
    const pose = session && space && frame.getViewerPose(space);
    head.valid = Boolean(pose) && session.visibilityState === 'visible';
    if (!pose) return;
    const { orientation, position } = pose.transform;
    head.orientation.set(orientation.x, orientation.y, orientation.z, orientation.w);
    rawForward.copy(FORWARD).applyQuaternion(head.orientation);
    // Wait until the phone is held near the horizon before setting the forward direction.
    if (!centered && head.valid && Math.abs(rawForward.y) < 0.5) {
      recenter.setFromAxisAngle(vertical, -Math.atan2(-rawForward.x, -rawForward.z));
      centered = true;
    }
    head.valid &&= centered;
    // Cancel head translation while preserving Chrome's original per-eye transforms.
    rig.quaternion.copy(recenter);
    rig.position.set(-position.x, -position.y, -position.z).applyQuaternion(recenter);
    rig.position.y += EYE_HEIGHT;
    rig.updateMatrixWorld(true);
    head.orientation.premultiply(recenter);
    if (import.meta.env.DEV) {
      const layer = session.renderState.baseLayer;
      const eyeCameras = xr.getCamera().cameras;
      xrViews = pose.views.map((view, index) => {
        const viewport = layer?.getViewport(view);
        const cameraViewport = eyeCameras[index]?.viewport;
        return { eye: view.eye, width: viewport?.width ?? cameraViewport?.z ?? 0,
          height: viewport?.height ?? cameraViewport?.w ?? 0 };
      });
    }
  } else {
    head.valid = !document.hidden;
    camera.rotation.copy(mouseOrientation);
    head.orientation.copy(camera.quaternion);
  }
  head.forward.copy(FORWARD).applyQuaternion(head.orientation);
}

function draw() {
  gaze.draw(head, !remote.forward && (desktopActive || diagnostic || xr.isPresenting));
  renderer.render(scene, camera);
  frameCount++;
  if (import.meta.env.DEV && frameCount % 60 === 1) glError ||= gl.getError();
}

renderer.setAnimationLoop((timestamp, frame) => {
  timer.update(timestamp);
  readPose(frame);
  if (import.meta.env.DEV && xr.isPresenting && frame?.session.visibilityState === 'visible') {
    if (previousXrTimestamp !== undefined && trackingFrames && xrFrameTimes.length < 36_000) {
      xrFrameTimes.push(timestamp - previousXrTimestamp);
    }
    previousXrTimestamp = timestamp;
  }
  if (!frozen) game.tick(Math.min(timer.getDelta(), 0.1), head, desktopActive || diagnostic || xr.isPresenting);
  draw();
});

if (import.meta.env.DEV) {
  const { installDebug } = await import('./dev/debug.js');
  installDebug({
    renderer, mock, game, gaze, remote, head, setAngles, readPose, draw,
    getFrameInfo: () => ({ frameCount, xrViews, trackingReady: head.valid, webglError: gl.isContextLost() || shaderError || glError || false }),
    startFrameSample() { xrFrameTimes.length = 0; trackingFrames = true; },
    getFrameSample: () => [...xrFrameTimes],
  }, parameters);
}

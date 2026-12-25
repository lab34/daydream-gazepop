import * as THREE from 'three';
import { mulberry32 } from './prng.js';
import { EYE_HEIGHT } from './scene.js';

export const ROUND_TIME = 30;
const RADIUS = 0.45;
const COLORS = ['#67ddba', '#ffc175', '#8eafff', '#f59cbe', '#e3dc79'];
const MAX_YAW = THREE.MathUtils.degToRad(69);
const GAZE_EXCLUSION_DOT = Math.cos(THREE.MathUtils.degToRad(19));
const COLUMNS = [0, -33, 33, -66, 66];
// Two rows leave enough space for the targets' radii and vertical motion.
const SLOTS = [4, 26].flatMap((elevation) => COLUMNS.map((azimuth) => ({ azimuth, elevation })));
const START_SLOTS = [0, 1, 2, 8, 9];
const ACTION_DISTANCE = 4;
const PHASE_SPEED = 1.65;
const actionGeometry = new THREE.IcosahedronGeometry(0.37, 2);

export function createGame(scene, hud, gaze, remote, audio, seed) {
  const random = mulberry32(seed);
  const targetGeometry = new THREE.IcosahedronGeometry(RADIUS, 1);
  const action = new THREE.Mesh(actionGeometry, new THREE.MeshLambertMaterial({
    color: COLORS[0], flatShading: true,
  }));
  scene.add(action);
  const targets = COLORS.map((color) => {
    const mesh = new THREE.Mesh(targetGeometry, new THREE.MeshLambertMaterial({ color, flatShading: true }));
    scene.add(mesh);
    return { mesh, slot: -1, originY: 0, phase: 0 };
  });
  const targetMeshes = targets.map(({ mesh }) => mesh);
  const actionMeshes = [action];

  const popGeometry = new THREE.BoxGeometry(0.095, 0.095, 0.095);
  const particles = Array.from({ length: 60 }, () => {
    const mesh = new THREE.Mesh(popGeometry, new THREE.MeshBasicMaterial());
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, remaining: 0, velocity: new THREE.Vector3() };
  });
  let nextParticle = 0;
  let state;
  let score = 0;
  let timeLeft = ROUND_TIME;
  let simulationTime = 0;

  const candidate = new THREE.Vector3();
  const bestDirection = new THREE.Vector3();

  function directionFor(slot, centered = false) {
    const { azimuth, elevation } = SLOTS[slot];
    const horizontal = THREE.MathUtils.degToRad(azimuth + (centered ? 0 : (random() - 0.5) * 6));
    const vertical = THREE.MathUtils.degToRad(centered ? 0 : elevation + (random() - 0.5) * 2.5);
    const xz = Math.cos(vertical);
    return candidate.set(Math.sin(horizontal) * xz, Math.sin(vertical), -Math.cos(horizontal) * xz);
  }

  function place(target, slot, direction, phase) {
    target.slot = slot;
    target.mesh.position.copy(direction).multiplyScalar(4 + random() * 2);
    target.originY = target.mesh.position.y + EYE_HEIGHT;
    target.mesh.position.y = target.originY;
    target.phase = phase;
  }

  function respawn(target, forward) {
    const occupied = new Set(targets.map(({ slot }) => slot));
    const offset = Math.floor(random() * SLOTS.length);
    let bestSlot;
    let bestDot = Infinity;
    for (let index = 0; index < SLOTS.length; index++) {
      const slot = (offset + index) % SLOTS.length;
      if (occupied.has(slot)) continue;
      const direction = directionFor(slot);
      const dot = direction.dot(forward);
      if (dot < GAZE_EXCLUSION_DOT) {
        place(target, slot, direction, random() * Math.PI * 2);
        return;
      }
      if (dot < bestDot) {
        bestSlot = slot;
        bestDot = dot;
        bestDirection.copy(direction);
      }
    }
    place(target, bestSlot, bestDirection, random() * Math.PI * 2);
  }

  function spawnRound() {
    targets.forEach((target, index) => {
      const slot = START_SLOTS[index];
      place(target, slot, directionFor(slot, index === 0), index ? random() * Math.PI * 2 : 0);
      target.mesh.rotation.set(0.2, random() * Math.PI, 0.2);
    });
  }

  function setState(next, yaw = 0) {
    if (!['IDLE', 'PLAYING', 'GAME_OVER'].includes(next)) {
      throw new RangeError(`État inconnu : ${next}`);
    }
    state = next;
    gaze.reset();
    remote.hide();
    if (state === 'PLAYING') {
      score = 0;
      simulationTime = 0;
      timeLeft = ROUND_TIME;
      spawnRound();
      audio.play('start');
    }
    if (state === 'IDLE') {
      score = 0;
      timeLeft = ROUND_TIME;
    }
    if (state === 'GAME_OVER') timeLeft = 0;

    for (const { mesh } of targets) mesh.visible = state === 'PLAYING';
    for (const particle of particles) {
      particle.remaining = 0;
      particle.mesh.visible = false;
    }
    action.visible = state !== 'PLAYING';
    const height = EYE_HEIGHT - (state === 'GAME_OVER' ? 0.8 : 0.45);
    const actionYaw = state === 'GAME_OVER' ? THREE.MathUtils.clamp(yaw, -MAX_YAW, MAX_YAW) : 0;
    action.position.set(-Math.sin(actionYaw) * ACTION_DISTANCE, height, -Math.cos(actionYaw) * ACTION_DISTANCE);
    hud.setState(state, score, action.position, actionYaw);
    hud.update(score, timeLeft);
  }

  function popTarget(index, forward) {
    const target = targets[index];
    if (state !== 'PLAYING' || !target) return;
    score++;
    gaze.reset();
    audio.play('pop');
    // Keep visual randomness independent of the target sequence.
    const burst = mulberry32(score);
    for (let count = 0; count < 9; count++) {
      const particle = particles[nextParticle];
      nextParticle = (nextParticle + 1) % particles.length;
      particle.mesh.position.copy(target.mesh.position);
      particle.mesh.material.color.copy(target.mesh.material.color);
      particle.mesh.visible = true;
      particle.mesh.scale.setScalar(1);
      particle.velocity.set((burst() - 0.5) * 3, 0.3 + burst() * 1.5, (burst() - 0.5) * 3);
      particle.remaining = 0.55;
    }
    respawn(target, forward);
    hud.update(score, timeLeft);
  }

  function select(dt, head, objects) {
    const pointer = remote.cast(head, objects);
    if (pointer) {
      gaze.reset();
      return pointer.firing ? pointer.hit : null;
    }
    return gaze.update(dt, head, objects);
  }

  function tick(dt, head, active) {
    if (!active || !head.valid) {
      gaze.reset();
      remote.hide();
      return;
    }
    if (state === 'PLAYING') {
      simulationTime += dt;
      timeLeft = Math.max(0, ROUND_TIME - simulationTime);
      if (timeLeft <= 1e-8) {
        setState('GAME_OVER', Math.atan2(-head.forward.x, -head.forward.z));
        audio.play('end');
        return;
      }

      for (const { mesh, originY, phase } of targets) {
        mesh.position.y = originY + Math.sin(simulationTime * PHASE_SPEED + phase) * 0.14;
        mesh.rotation.y += dt * 0.55;
        mesh.updateMatrixWorld();
      }
      for (const particle of particles) {
        if (!particle.mesh.visible) continue;
        particle.remaining -= dt;
        particle.mesh.visible = particle.remaining > 0;
        particle.mesh.position.addScaledVector(particle.velocity, dt);
        particle.velocity.y -= dt * 3.6;
        particle.mesh.rotation.x += dt * 5;
        particle.mesh.scale.setScalar(Math.max(0, particle.remaining / 0.55));
      }
      hud.update(score, timeLeft);
      const hit = select(dt, head, targetMeshes);
      if (hit) popTarget(targetMeshes.indexOf(hit), remote.forward ?? head.forward);
      return;
    }

    action.rotation.y += dt * 0.6;
    action.updateMatrixWorld();
    if (select(dt, head, actionMeshes)) setState('PLAYING');
  }

  setState('IDLE');
  return {
    setState, tick, popTarget,
    get state() { return state; },
    get score() { return score; },
    get timeLeft() { return timeLeft; },
    get targetPositions() { return state === 'PLAYING' ? targets.map(({ mesh }) => mesh.position.toArray()) : []; },
    targetAt(index) {
      return state === 'PLAYING' ? targets[index]?.mesh.position : action.position;
    },
  };
}

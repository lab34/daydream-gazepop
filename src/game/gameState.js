import * as THREE from 'three';
import { mulberry32 } from './prng.js';
import { EYE_HEIGHT } from './scene.js';

export const ROUND_TIME = 30;
const RADIUS = 0.45;
const COLORS = ['#67ddba', '#ffc175', '#8eafff', '#f59cbe', '#e3dc79'];
// Allow room for the radii of two near targets and their vertical motion.
const MIN_ANGLE = THREE.MathUtils.degToRad(19);
const MIN_DOT = Math.cos(MIN_ANGLE);
const ACTION_DISTANCE = 4;
const PHASE_SPEED = 1.65;
const actionGeometry = new THREE.IcosahedronGeometry(0.37, 2);

export function createGame(scene, hud, gaze, audio, seed) {
  const random = mulberry32(seed);
  const targetGeometry = new THREE.IcosahedronGeometry(RADIUS, 1);
  const action = new THREE.Mesh(actionGeometry, new THREE.MeshLambertMaterial({
    color: COLORS[0], flatShading: true,
  }));
  scene.add(action);
  const targets = COLORS.map((color) => {
    const mesh = new THREE.Mesh(targetGeometry, new THREE.MeshLambertMaterial({ color, flatShading: true }));
    scene.add(mesh);
    return { mesh, direction: new THREE.Vector3(), originY: 0, phase: 0 };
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

  function place(target, azimuth, elevation, distance, phase) {
    const xz = Math.cos(elevation);
    target.direction.set(Math.sin(azimuth) * xz, Math.sin(elevation), -Math.cos(azimuth) * xz);
    target.mesh.position.copy(target.direction).multiplyScalar(distance);
    target.originY = target.mesh.position.y + EYE_HEIGHT;
    target.mesh.position.y = target.originY;
    target.phase = phase;
  }

  function respawn(target, forward) {
    const isClear = () => (
      candidate.dot(forward) < MIN_DOT &&
      candidate.dot(target.direction) < MIN_DOT &&
      targets.every((other) => other === target || candidate.dot(other.direction) < MIN_DOT)
    );
    for (let attempt = 0; attempt < 56; attempt++) {
      const azimuth = attempt < 20 ? random() * Math.PI * 2 : (attempt - 20) * Math.PI / 18;
      const elevation = THREE.MathUtils.degToRad(attempt < 20 ? 2 + random() * 28 : 15);
      const xz = Math.cos(elevation);
      candidate.set(Math.sin(azimuth) * xz, Math.sin(elevation), -Math.cos(azimuth) * xz);
      if (isClear()) {
        place(target, azimuth, elevation, 4 + random() * 2, random() * Math.PI * 2);
        return;
      }
    }
    throw new Error('Aucun emplacement libre pour la cible');
  }

  function spawnRound(yaw) {
    const separation = 2 * Math.PI / targets.length;
    targets.forEach((target, index) => {
      const azimuth = -yaw + index * separation + (index ? (random() - 0.5) * 0.23 : 0);
      const elevation = index ? THREE.MathUtils.degToRad(5 + random() * 24) : 0;
      place(target, azimuth, elevation, 4 + random() * 2, index ? random() * Math.PI * 2 : 0);
      target.mesh.rotation.set(0.2, random() * Math.PI, 0.2);
    });
  }

  function setState(next, yaw = 0) {
    if (!['IDLE', 'PLAYING', 'GAME_OVER'].includes(next)) {
      throw new RangeError(`État inconnu : ${next}`);
    }
    state = next;
    gaze.reset();
    if (state === 'PLAYING') {
      score = 0;
      simulationTime = 0;
      timeLeft = ROUND_TIME;
      spawnRound(yaw);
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
    action.position.set(-Math.sin(yaw) * ACTION_DISTANCE, height, -Math.cos(yaw) * ACTION_DISTANCE);
    hud.setState(state, score, action.position, yaw);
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

  function tick(dt, head, active) {
    if (!active || !head.valid) {
      gaze.reset();
      return;
    }
    const yaw = Math.atan2(-head.forward.x, -head.forward.z);
    if (state === 'PLAYING') {
      simulationTime += dt;
      timeLeft = Math.max(0, ROUND_TIME - simulationTime);
      if (timeLeft <= 1e-8) {
        setState('GAME_OVER', yaw);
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
      const hit = gaze.update(dt, head, targetMeshes);
      if (hit) popTarget(targetMeshes.indexOf(hit), head.forward);
      return;
    }

    action.rotation.y += dt * 0.6;
    action.updateMatrixWorld();
    if (gaze.update(dt, head, actionMeshes)) {
      const actionYaw = Math.atan2(-action.position.x, -action.position.z);
      setState('PLAYING', actionYaw);
    }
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

import * as THREE from 'three';
import { FORWARD } from './scene.js';

export const DAYDREAM_SERVICE = '0000fe55-0000-1000-8000-00805f9b34fb';
export const DAYDREAM_REPORT = '00000001-1000-1000-8000-00805f9b34fb';
const DEVICE_NAME = 'Daydream controller';
const REPORT_BYTES = 20;
const RAD_PER_UNIT = 2 * Math.PI / 4095;
const REPORT_TIMEOUT_MS = 750;
const INITIAL_REPORT_TIMEOUT_MS = 3000;
const RANGE = 8;
const UP = new THREE.Vector3(0, 1, 0);
const HAND_OFFSET = new THREE.Vector3(0.25, -0.32, -0.25);

// MSB first. See Daydream_Controller_Protocol_Report.txt in Daydream-Controller-SteamVR.
export function decodeDaydreamReport(report) {
  if (!(report instanceof DataView) || report.byteLength !== REPORT_BYTES) return null;
  function bits(start, length) {
    let value = 0;
    for (let bit = start; bit < start + length; bit++) {
      value = (value << 1) | ((report.getUint8(bit >> 3) >> (7 - (bit & 7))) & 1);
    }
    return value;
  }
  function signedVector(start) {
    return [start, start + 13, start + 26].map((offset) => {
      const value = bits(offset, 13);
      return value >= 4096 ? value - 8192 : value;
    });
  }

  const buttons = report.getUint8(18);
  return {
    timestamp: bits(0, 9),
    sequence: bits(9, 5),
    orientation: signedVector(14).map((value) => value * RAD_PER_UNIT),
    accelerationRaw: signedVector(53),
    gyroscopeRaw: signedVector(92),
    touch: [bits(131, 8), bits(139, 8)],
    click: Boolean(buttons & 0x01),
    home: Boolean(buttons & 0x02),
    app: Boolean(buttons & 0x04),
    volumeDown: Boolean(buttons & 0x08),
    volumeUp: Boolean(buttons & 0x10),
  };
}

export function createDaydreamRemote(scene, bluetooth, onStatus) {
  const material = new THREE.MeshBasicMaterial({ color: '#87bdff', toneMapped: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 1, 6), material);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), material);
  beam.visible = false;
  dot.visible = false;
  scene.add(beam, dot);

  const ray = new THREE.Raycaster();
  ray.far = RANGE;
  const hits = [];
  const orientation = new THREE.Quaternion();
  const calibration = new THREE.Quaternion();
  const uncalibrated = new THREE.Vector3();
  const result = { forward: new THREE.Vector3(), hit: null, firing: false };
  let device = null;
  let characteristic = null;
  let status = 'idle';
  let stream = null;
  let streamTimer;
  let lastReport = -Infinity;
  let previous = null;
  let pendingClick = false;
  let needsCenter = true;
  let simulated = false;
  let reportCount = 0;
  let notificationCount = 0;
  let lastNotificationSize = null;

  function setStatus(next, stage, error) {
    status = next;
    onStatus(status, stage, error);
  }

  function hide() {
    beam.visible = false;
    dot.visible = false;
    pendingClick = false;
    result.hit = null;
  }

  function resetPose() {
    previous = null;
    reportCount = 0;
    notificationCount = 0;
    lastNotificationSize = null;
    lastReport = -Infinity;
    needsCenter = true;
    calibration.identity();
    hide();
  }

  function receive(report) {
    if (import.meta.env.DEV) {
      notificationCount++;
      lastNotificationSize = report?.byteLength ?? null;
    }
    const packet = decodeDaydreamReport(report);
    if (!packet) return;
    if (import.meta.env.DEV) reportCount++;
    if (!simulated && performance.now() - lastReport > REPORT_TIMEOUT_MS) {
      previous = null;
      pendingClick = false;
    }
    lastReport = performance.now();
    if (status === 'connected' && stream !== 'streaming') {
      stream = 'streaming';
      setStatus('connected', stream);
    }

    const [x, y, z] = packet.orientation;
    const angle = Math.hypot(x, y, z);
    const scale = angle > 0 ? Math.sin(angle / 2) / angle : 0.5;
    orientation.set(x * scale, y * scale, z * scale, Math.cos(angle / 2));

    if (previous && packet.home && !previous.home) {
      needsCenter = true;
    }
    if (previous && packet.click && !previous.click) pendingClick = true;
    previous = packet;
  }

  function onReport(event) {
    receive(event.target.value);
  }

  function clearConnection() {
    clearInterval(streamTimer);
    stream = null;
    characteristic?.removeEventListener('characteristicvaluechanged', onReport);
    device?.removeEventListener('gattserverdisconnected', onDisconnect);
    characteristic = null;
    device = null;
    resetPose();
  }

  function onDisconnect() {
    clearConnection();
    setStatus('disconnected');
  }

  function disconnect() {
    const server = device?.gatt;
    clearConnection();
    server?.disconnect();
    setStatus('idle');
  }

  async function connect() {
    if (!bluetooth || status === 'connecting' || status === 'connected') return;
    let stage = 'chooser';
    setStatus('connecting', stage);
    let selected;
    try {
      selected = await bluetooth.requestDevice({
        filters: [{ namePrefix: DEVICE_NAME }, { services: [DAYDREAM_SERVICE] }],
        optionalServices: [DAYDREAM_SERVICE],
      });
      device = selected;
      selected.addEventListener('gattserverdisconnected', onDisconnect, { once: true });
      stage = 'gatt';
      setStatus('connecting', stage);
      const server = await selected.gatt.connect();
      stage = 'notifications';
      const service = await server.getPrimaryService(DAYDREAM_SERVICE);
      const report = await service.getCharacteristic(DAYDREAM_REPORT);
      if (device !== selected) return;
      characteristic = report;
      report.addEventListener('characteristicvaluechanged', onReport);
      await report.startNotifications();
      if (device !== selected) return;
      const subscribedAt = performance.now();
      stream = previous ? 'streaming' : 'waiting';
      setStatus('connected', stream);
      streamTimer = setInterval(() => {
        const now = performance.now();
        const stale = previous
          ? now - lastReport > REPORT_TIMEOUT_MS
          : now - subscribedAt > INITIAL_REPORT_TIMEOUT_MS;
        if (stale && stream !== 'silent') {
          stream = 'silent';
          setStatus('connected', stream);
        }
      }, 250);
    } catch (error) {
      if (selected && device !== selected) return;
      clearConnection();
      selected?.gatt.disconnect();
      setStatus(error.name === 'NotFoundError' && !selected ? 'idle' : 'error', stage, error);
    }
  }

  function cast(head, objects) {
    if (!previous || (!simulated && performance.now() - lastReport > REPORT_TIMEOUT_MS)) {
      hide();
      return null;
    }

    if (needsCenter) {
      uncalibrated.copy(FORWARD).applyQuaternion(orientation);
      if (Math.hypot(uncalibrated.x, uncalibrated.z) < 0.2
        || Math.hypot(head.forward.x, head.forward.z) < 0.2) {
        hide();
        return null;
      }
      const headYaw = Math.atan2(-head.forward.x, -head.forward.z);
      const remoteYaw = Math.atan2(-uncalibrated.x, -uncalibrated.z);
      calibration.setFromAxisAngle(UP, headYaw - remoteYaw);
      needsCenter = false;
    }

    result.forward.copy(FORWARD).applyQuaternion(orientation).applyQuaternion(calibration);
    ray.ray.origin.copy(head.position).add(HAND_OFFSET);
    ray.ray.direction.copy(result.forward);
    hits.length = 0;
    ray.intersectObjects(objects, false, hits);
    const hit = hits[0];
    result.hit = hit?.object ?? null;
    result.firing = pendingClick;
    pendingClick = false;

    const length = hit?.distance ?? RANGE;
    beam.position.copy(ray.ray.origin).addScaledVector(result.forward, length * 0.5);
    beam.quaternion.setFromUnitVectors(UP, result.forward);
    beam.scale.y = length;
    beam.visible = true;
    dot.visible = Boolean(hit);
    if (hit) dot.position.copy(hit.point).addScaledVector(result.forward, -0.015);
    material.color.set(hit ? '#a4f5d6' : '#87bdff');
    return result;
  }

  return {
    connect, disconnect, cast, hide,
    get status() { return status; },
    get forward() { return beam.visible ? result.forward : null; },
    recenter() {
      needsCenter = true;
      hide();
    },
    ...(import.meta.env.DEV && {
      simulate(report) {
        if (!simulated) resetPose();
        simulated = true;
        receive(report);
      },
      stopSimulation() {
        simulated = false;
        resetPose();
      },
      snapshot() {
        return {
          status, stream, simulated, reports: reportCount, notificationCount, lastNotificationSize,
          visible: beam.visible, hit: dot.visible,
          forward: beam.visible ? result.forward.toArray() : null,
          origin: beam.visible ? ray.ray.origin.toArray() : null,
        };
      },
    }),
  };
}

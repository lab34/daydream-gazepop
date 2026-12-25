import * as THREE from 'three';

const HOLD_TIME = 0.6;
const SEGMENTS = 96;
const DEPTH = 3.85;

export function createGaze(scene) {
  const reticle = new THREE.Group();
  reticle.renderOrder = 20;
  const material = new THREE.MeshBasicMaterial({
    color: '#f5fff9', depthTest: false, depthWrite: false, toneMapped: false,
  });
  const point = new THREE.Mesh(new THREE.CircleGeometry(0.012, 20), material);
  const track = new THREE.Mesh(new THREE.RingGeometry(0.044, 0.054, SEGMENTS), material.clone());
  track.material.color.set('#b2d8cf');
  track.material.transparent = true;
  track.material.opacity = 0.65;
  const fillGeometry = new THREE.RingGeometry(0.041, 0.059, SEGMENTS, 1, Math.PI / 2, -Math.PI * 2);
  const fill = new THREE.Mesh(fillGeometry, material.clone());
  fill.material.side = THREE.DoubleSide;
  fill.material.color.set('#a4f5d6');
  reticle.add(point, track, fill);
  scene.add(reticle);

  const raycaster = new THREE.Raycaster();
  const hits = [];
  let previous = null;
  let held = 0;

  function reset() {
    previous = null;
    held = 0;
  }

  return {
    reset,
    get progress() { return Math.min(1, held / HOLD_TIME); },
    update(dt, head, objects) {
      if (!head.valid) {
        reset();
        return null;
      }

      raycaster.set(head.position, head.forward);
      hits.length = 0;
      const hit = raycaster.intersectObjects(objects, false, hits)[0]?.object ?? null;
      if (hit !== previous) {
        previous = hit;
        held = 0;
      }
      if (!hit) return null;
      held += dt;
      if (held + 1e-8 >= HOLD_TIME) {
        reset();
        return hit;
      }
      return null;
    },
    draw(head, active) {
      reticle.visible = head.valid && active;
      reticle.position.copy(head.position).addScaledVector(head.forward, DEPTH);
      reticle.quaternion.copy(head.orientation);
      fillGeometry.setDrawRange(0, Math.round(SEGMENTS * this.progress) * 6);
      track.visible = previous !== null;
    },
  };
}

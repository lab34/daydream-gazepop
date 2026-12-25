import * as THREE from 'three';

export const EYE_HEIGHT = 1.6;
export const FORWARD = new THREE.Vector3(0, 0, -1);

export function createScene(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.xr.enabled = true;
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b1421');
  scene.fog = new THREE.FogExp2('#0b1421', 0.045);

  const camera = new THREE.PerspectiveCamera(59, 1, 0.05, 54);
  camera.rotation.order = 'YXZ';
  camera.position.y = EYE_HEIGHT;
  const rig = new THREE.Group();
  scene.add(rig);
  rig.add(camera);

  const skyLight = new THREE.HemisphereLight('#ceeaff', '#57747d', 2);
  const keyLight = new THREE.DirectionalLight('#fff0d3', 2.2);
  keyLight.position.set(-4, 8, 3);
  scene.add(skyLight, keyLight);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshBasicMaterial({ color: '#101f2d' }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const grid = new THREE.GridHelper(80, 80, '#506a77', '#2a4354');
  grid.position.y = 0.01;
  scene.add(grid);

  const ringMaterial = new THREE.MeshBasicMaterial({
    color: '#497770',
    side: THREE.DoubleSide,
  });
  for (const radius of [3, 7, 11]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.018, radius, 96), ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.015;
    scene.add(ring);
  }

  function resize() {
    const { clientWidth, clientHeight } = container;
    camera.aspect = clientWidth / Math.max(1, clientHeight);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(0.57 / Math.min(1, camera.aspect)));
    camera.updateProjectionMatrix();
    renderer.setSize(clientWidth, clientHeight, false);
  }
  window.addEventListener('resize', resize);
  resize();

  return { renderer, scene, camera, rig, resize };
}

import * as THREE from 'three';

const MINT = '#a4f5d6';
const MUTED = '#9bafbf';
const WHITE = '#f0f9fc';

function panel(scene, width, height, physicalWidth, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(physicalWidth, physicalWidth * height / width),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }),
  );
  scene.add(mesh);
  return {
    mesh,
    draw(data) {
      context.clearRect(0, 0, width, height);
      paint(context, data);
      texture.needsUpdate = true;
    },
  };
}

function text(context, value, x, y, { size, color = WHITE, weight = 600, font = 'system-ui' }) {
  context.font = `${weight} ${size}px ${font}`;
  context.fillStyle = color;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(value, x, y);
}

function surface(context, width, height, radius) {
  context.beginPath();
  context.roundRect(3, 3, width - 6, height - 6, radius);
  context.fillStyle = '#102331';
  context.fill();
  context.strokeStyle = '#385c69';
  context.lineWidth = 3;
  context.stroke();
}

export function createHud(scene) {
  const title = panel(scene, 1024, 440, 4.7, (context) => {
    text(context, 'GAZE POP', 512, 146, { size: 148, color: MINT, weight: 900 });
    context.fillStyle = '#558e89';
    context.fillRect(401, 235, 222, 4);
    text(context, 'Visez une cible pendant 0,6 s', 512, 314, { size: 44, color: WHITE });
    text(context, '5 cibles · 30 secondes', 512, 382, { size: 32, color: MUTED });
  });
  title.mesh.position.set(0, 3.03, -5.2);
  title.draw();

  const stats = panel(scene, 512, 170, 2.55, (context, { score, seconds }) => {
    surface(context, 512, 170, 23);
    context.fillStyle = '#385c69';
    context.fillRect(255, 31, 2, 108);
    text(context, 'SCORE', 128, 45, { size: 27, color: MUTED, weight: 700 });
    text(context, 'TEMPS', 384, 45, { size: 27, color: MUTED, weight: 700 });
    text(context, String(score).padStart(2, '0'), 128, 104, { size: 62, color: MINT, font: 'monospace' });
    text(context, `${String(seconds).padStart(2, '0')} s`, 384, 104, { size: 56, color: seconds <= 5 ? '#ffd092' : WHITE, font: 'monospace' });
  });

  const result = panel(scene, 768, 288, 3.7, (context, score) => {
    surface(context, 768, 288, 28);
    text(context, 'MANCHE TERMINÉE', 384, 64, { size: 42, color: MUTED, weight: 750 });
    text(context, String(score).padStart(2, '0'), 384, 151, { size: 104, color: MINT, weight: 800, font: 'monospace' });
    text(context, score === 1 ? 'CIBLE TOUCHÉE' : 'CIBLES TOUCHÉES', 384, 236, { size: 34, color: WHITE });
  });

  const action = panel(scene, 576, 112, 2.55, (context, label) => {
    text(context, label, 288, 56, { size: 58, color: MINT, weight: 850 });
  });

  let previousScore = -1;
  let previousSeconds = -1;
  return {
    setState(state, score, actionPosition, yaw) {
      title.mesh.visible = state === 'IDLE';
      stats.mesh.visible = state === 'PLAYING';
      if (stats.mesh.visible) {
        stats.mesh.position.set(0, 2.6, -5).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
        stats.mesh.rotation.y = yaw;
      }
      result.mesh.visible = state === 'GAME_OVER';
      action.mesh.visible = state !== 'PLAYING';
      if (action.mesh.visible) {
        action.draw(state === 'IDLE' ? 'JOUER' : 'REJOUER');
        action.mesh.position.copy(actionPosition);
        action.mesh.position.y += state === 'GAME_OVER' ? 0.68 : -0.72;
        action.mesh.rotation.y = yaw;
      }
      if (result.mesh.visible) {
        result.draw(score);
        result.mesh.position.set(0, 0, -5).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
        result.mesh.position.y = 2.68;
        result.mesh.rotation.y = yaw;
      }
    },
    update(score, timeLeft) {
      const seconds = Math.ceil(timeLeft);
      if (score !== previousScore || seconds !== previousSeconds) {
        stats.draw({ score, seconds });
        previousScore = score;
        previousSeconds = seconds;
      }
    },
  };
}

export function installDebug(app, parameters) {
  const { renderer, mock, game, gaze, remote, head, setAngles, readPose, draw,
    getFrameInfo, startFrameSample, getFrameSample } = app;
  const initialState = parameters.get('state');
  if (['idle', 'playing', 'gameover'].includes(initialState)) {
    game.setState(initialState === 'gameover' ? 'GAME_OVER' : initialState.toUpperCase());
  }
  setAngles(Number(parameters.get('yaw')) || 0, Number(parameters.get('pitch')) || 0);
  window.__vrDebug = {
    setCameraPose: setAngles,
    aimAtTarget(index) {
      const target = game.targetAt(index);
      if (!target) throw new RangeError(`Cible introuvable : ${index}`);
      const direction = target.clone().sub(head.position);
      const degrees = 180 / Math.PI;
      setAngles(
        Math.atan2(-direction.x, -direction.z) * degrees,
        Math.atan2(direction.y, Math.hypot(direction.x, direction.z)) * degrees,
      );
    },
    feedDaydreamReport(bytes) {
      remote.simulate(new DataView(Uint8Array.from(bytes).buffer));
    },
    disconnectDaydream() { remote.stopSimulation(); },
    setState(state) {
      game.setState(state, Math.atan2(-head.forward.x, -head.forward.z));
    },
    step(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60) {
        throw new RangeError('Durée de simulation hors limites');
      }
      if (renderer.xr.isPresenting) {
        game.tick(seconds, head, true);
        return;
      }
      readPose();
      const steps = Math.max(1, Math.ceil(seconds * 60));
      for (let index = 0; index < steps; index++) game.tick(seconds / steps, head, true);
      draw();
    },
    popTarget(index) { game.popTarget(index, head.forward); },
    getSnapshot() {
      const targetPositions = game.targetPositions;
      return {
        state: game.state, score: game.score, timeLeft: game.timeLeft, gazeProgress: gaze.progress,
        targetCount: targetPositions.length, targetPositions, isPresenting: renderer.xr.isPresenting,
        remote: remote.snapshot(),
        ...getFrameInfo(),
      };
    },
    endSession() { return renderer.xr.getSession()?.end(); },
    startFrameSample,
    getFrameSample,
    isEmulated: Boolean(mock),
  };
}

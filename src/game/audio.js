export function createAudio() {
  let audio;
  return {
    unlock() {
      if (!window.AudioContext) return;
      audio ??= new AudioContext();
      audio.resume().catch(() => {});
    },
    play(cue) {
      if (audio?.state !== 'running') return;
      const start = audio.currentTime;
      const isEnd = cue === 'end';
      const duration = isEnd ? 0.22 : 0.11;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(isEnd ? 390 : 620, start);
      oscillator.frequency.exponentialRampToValueAtTime(isEnd ? 210 : 270, start + duration);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + duration);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    },
  };
}

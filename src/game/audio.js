const CUES = {
  start: { duration: 0.24, from: 630, to: 1120, type: 'triangle', volume: 0.26 },
  pop: { duration: 0.16, from: 900, to: 390, type: 'sine', volume: 0.27 },
  end: { duration: 0.40, from: 850, to: 410, type: 'triangle', volume: 0.25 },
};

const SILENCE = 0.0001;

export function createAudio() {
  let audio;
  let noise;
  let resuming = false;

  function envelope(start, duration, volume) {
    const gain = audio.createGain();
    gain.gain.setValueAtTime(SILENCE, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.006);
    gain.gain.linearRampToValueAtTime(volume * 0.7, start + duration * 0.28);
    gain.gain.linearRampToValueAtTime(SILENCE, start + duration);
    gain.connect(audio.destination);
    return gain;
  }

  function playPopNoise(start) {
    const duration = 0.085;
    if (!noise) {
      noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
      const samples = noise.getChannelData(0);
      for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
    }
    const source = audio.createBufferSource();
    source.buffer = noise;
    const filter = audio.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2300, start);
    filter.frequency.exponentialRampToValueAtTime(850, start + duration);
    const gain = envelope(start, duration, 0.23);
    source.connect(filter).connect(gain);
    source.start(start);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
  }

  return {
    unlock() {
      if (!window.AudioContext) return;
      audio ??= new AudioContext();
      resuming = true;
      audio.resume().catch(() => {}).finally(() => { resuming = false; });
    },
    play(cue) {
      if (!audio || (audio.state !== 'running' && !resuming)) return;
      const { duration, from, to, type, volume } = CUES[cue];
      const start = audio.currentTime;
      const oscillator = audio.createOscillator();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(from, start);
      oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
      const gain = envelope(start, duration, volume);
      oscillator.connect(gain);
      oscillator.start(start);
      oscillator.stop(start + duration);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      if (cue === 'pop') playPopNoise(start);
    },
  };
}

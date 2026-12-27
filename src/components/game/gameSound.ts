let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playTone(
  frequency: number,
  durationSec: number,
  type: OscillatorType,
  gainPeak: number,
  delaySec = 0
) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  } catch {
    // ignore audio restrictions
  }
}

export function playGameSound(
  effect: 'correct' | 'combo' | 'wrong' | 'finish' | 'start',
  enabled: boolean
) {
  if (!enabled) return;
  if (effect === 'correct') {
    playTone(587.33, 0.12, 'triangle', 0.12, 0);
    playTone(880, 0.18, 'triangle', 0.1, 0.08);
    return;
  }
  if (effect === 'combo') {
    playTone(587.33, 0.1, 'triangle', 0.12, 0);
    playTone(783.99, 0.1, 'triangle', 0.12, 0.07);
    playTone(1046.5, 0.22, 'triangle', 0.12, 0.14);
    return;
  }
  if (effect === 'wrong') {
    playTone(240, 0.18, 'sawtooth', 0.06, 0);
    playTone(185, 0.22, 'sawtooth', 0.05, 0.1);
    return;
  }
  if (effect === 'start') {
    playTone(440, 0.09, 'sine', 0.09, 0);
    playTone(659.25, 0.14, 'sine', 0.09, 0.08);
    return;
  }
  if (effect === 'finish') {
    playTone(523.25, 0.12, 'triangle', 0.1, 0);
    playTone(659.25, 0.12, 'triangle', 0.1, 0.1);
    playTone(783.99, 0.12, 'triangle', 0.1, 0.2);
    playTone(1046.5, 0.3, 'triangle', 0.11, 0.3);
  }
}

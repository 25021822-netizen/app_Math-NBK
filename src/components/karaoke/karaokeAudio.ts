import { KaraokeSong } from './karaokeTypes';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Bộ phát nhạc nền karaoke tổng hợp bằng Web Audio API (không phụ thuộc file MP3 bên ngoài / không lỗi 404).
 */
export class KaraokeBackingSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private timerId: number | null = null;
  private step = 0;
  private isPlaying = false;
  private currentVolume = 0.28;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.currentVolume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setVolume(vol: number) {
    this.currentVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.currentVolume, this.ctx.currentTime, 0.04);
    }
  }

  public start(song: KaraokeSong, elapsedSec = 0) {
    this.stop();
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    this.isPlaying = true;
    const eighthSec = 60 / song.bpm / 2;
    this.step = Math.max(0, Math.floor(elapsedSec / eighthSec));

    const triggerStep = () => {
      if (!this.isPlaying || !this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      const chordIdx = Math.floor(this.step / 8) % song.chords.length;
      const beatInBar = this.step % 8;

      // Chord pad ở đầu mỗi ô nhịp
      if (beatInBar === 0) {
        const chord = song.chords[chordIdx];
        chord.forEach((midi, i) => {
          const osc = this.ctx!.createOscillator();
          const gain = this.ctx!.createGain();
          osc.type = i === 0 ? 'triangle' : 'sine';
          osc.frequency.value = midiToFreq(midi);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(i === 0 ? 0.16 : 0.065, now + 0.05);
          gain.gain.exponentialRampToValueAtTime(0.001, now + eighthSec * 7.8);
          osc.connect(gain);
          gain.connect(this.masterGain!);
          osc.start(now);
          osc.stop(now + eighthSec * 8);
        });
      }

      // Kick nhẹ ở phách 1 và 5
      if (beatInBar === 0 || beatInBar === 4) {
        const kick = this.ctx.createOscillator();
        const kGain = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(125, now);
        kick.frequency.exponentialRampToValueAtTime(42, now + 0.11);
        kGain.gain.setValueAtTime(0.28, now);
        kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        kick.connect(kGain);
        kGain.connect(this.masterGain);
        kick.start(now);
        kick.stop(now + 0.16);
      }

      // Hi-hat nhẹ bằng osc tần số cao
      if (beatInBar % 2 === 1) {
        const hh = this.ctx.createOscillator();
        const hGain = this.ctx.createGain();
        hh.type = 'square';
        hh.frequency.value = 5200;
        hGain.gain.setValueAtTime(0.018, now);
        hGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.035);
        hh.connect(hGain);
        hGain.connect(this.masterGain);
        hh.start(now);
        hh.stop(now + 0.04);
      }

      // Giai điệu dẫn (giúp dễ bắt nhịp khi hát)
      if (song.melody.length > 0) {
        const mNote = song.melody[this.step % song.melody.length];
        if (mNote > 0) {
          const mel = this.ctx.createOscillator();
          const mGain = this.ctx.createGain();
          mel.type = 'triangle';
          mel.frequency.value = midiToFreq(mNote);
          mGain.gain.setValueAtTime(0.001, now);
          mGain.gain.linearRampToValueAtTime(0.09, now + 0.02);
          mGain.gain.exponentialRampToValueAtTime(0.001, now + eighthSec * 1.8);
          mel.connect(mGain);
          mGain.connect(this.masterGain);
          mel.start(now);
          mel.stop(now + eighthSec * 1.9);
        }
      }

      this.step += 1;
    };

    triggerStep();
    this.timerId = window.setInterval(triggerStep, Math.round(eighthSec * 1000));
  }

  public stop() {
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  public dispose() {
    this.stop();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
  }
}

/**
 * Âm thanh cổ vũ nhẹ khi bấm Thả tim / Vỗ tay / Hò reo.
 */
export function playKaraokeSfx(kind: 'heart' | 'clap' | 'cheer' | 'stage_up') {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.value = 0.07;
    gain.connect(ctx.destination);

    const osc = ctx.createOscillator();
    if (kind === 'heart') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
    } else if (kind === 'clap') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(120, now + 0.08);
    } else if (kind === 'stage_up') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(554, now + 0.09);
      osc.frequency.setValueAtTime(659, now + 0.18);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523, now);
      osc.frequency.exponentialRampToValueAtTime(1046, now + 0.22);
    }
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.28);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 380);
  } catch {
    // ignore audio autoplay restriction
  }
}

/**
 * Bộ thu âm micro thật với Web Audio Analyser để đo cường độ giọng hát (0..1) + tùy chọn nghe lại tiếng mình (mặc định tắt để tránh hú).
 */
export class KaraokeMicController {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private monitorGain: GainNode | null = null;
  private dataArr: Uint8Array<ArrayBuffer> | null = null;
  private active = false;

  public async enable(monitorSelf = false): Promise<{ ok: boolean; error?: string }> {
    if (this.active) return { ok: true };
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return { ok: false, error: 'Trình duyệt không hỗ trợ micro.' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const monitorGain = ctx.createGain();
      monitorGain.gain.value = monitorSelf ? 0.5 : 0;

      source.connect(analyser);
      source.connect(monitorGain);
      monitorGain.connect(ctx.destination);

      this.stream = stream;
      this.ctx = ctx;
      this.analyser = analyser;
      this.source = source;
      this.monitorGain = monitorGain;
      this.dataArr = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.active = true;
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Chưa cấp quyền micro. Bạn vẫn có thể lên sân khấu hát cùng nhạc nền và lời bài hát!',
      };
    }
  }

  public setMonitor(enabled: boolean) {
    if (this.monitorGain && this.ctx) {
      this.monitorGain.gain.setTargetAtTime(enabled ? 0.5 : 0, this.ctx.currentTime, 0.04);
    }
  }

  public getLevel(): number {
    if (!this.active || !this.analyser || !this.dataArr) return 0;
    this.analyser.getByteTimeDomainData(this.dataArr);
    let sum = 0;
    for (let i = 0; i < this.dataArr.length; i += 1) {
      const v = (this.dataArr[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.dataArr.length);
    return Math.min(1, rms * 3.8);
  }

  public isActive(): boolean {
    return this.active;
  }

  public disable() {
    this.active = false;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
    this.monitorGain = null;
    this.dataArr = null;
  }
}

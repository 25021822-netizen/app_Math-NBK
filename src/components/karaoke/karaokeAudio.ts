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
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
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

let sharedSfxCtx: AudioContext | null = null;

function getSharedSfxContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedSfxCtx || sharedSfxCtx.state === 'closed') {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedSfxCtx = new AudioCtx();
  }
  if (sharedSfxCtx.state === 'suspended') {
    void sharedSfxCtx.resume().catch(() => {});
  }
  return sharedSfxCtx;
}

let lastSfxAtMs = 0;

/**
 * Âm thanh cổ vũ nhẹ khi bấm Thả tim / Vỗ tay / Hò reo (dùng chung 1 AudioContext để tránh giới hạn trình duyệt).
 */
export function playKaraokeSfx(kind: 'heart' | 'clap' | 'cheer' | 'stage_up') {
  if (typeof window === 'undefined') return;
  const nowMs = Date.now();
  if (kind !== 'stage_up' && nowMs - lastSfxAtMs < 350) return;
  lastSfxAtMs = nowMs;
  try {
    const ctx = getSharedSfxContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.value = kind === 'stage_up' ? 0.065 : 0.032;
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
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // ignore
      }
    };
  } catch {
    // ignore audio autoplay restriction
  }
}

export interface KaraokeVoiceChunkPayload {
  pcm16Base64: string;
  sampleRate: number;
}

function int16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32(b64: string): Float32Array<ArrayBuffer> {
  const binary = atob(b64);
  const byteLen = binary.length & ~1;
  const bytes = new Uint8Array(new ArrayBuffer(byteLen));
  for (let i = 0; i < byteLen; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const out = new Float32Array(new ArrayBuffer(int16.length * 4));
  for (let i = 0; i < int16.length; i += 1) {
    out[i] = int16[i] / 32768;
  }
  return out;
}

function downsampleToInt16(input: Float32Array, inRate: number, outRate: number): Int16Array {
  if (inRate <= outRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inRate / outRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < outLen) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i += 1) {
      accum += input[i];
      count += 1;
    }
    const sample = count > 0 ? Math.max(-1, Math.min(1, accum / count)) : 0;
    out[offsetResult] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

/**
 * Bộ thu âm micro thật với Web Audio Analyser để đo cường độ giọng hát (0..1),
 * phát trực tiếp luồng PCM 16kHz tới cả phòng qua WebSocket, và tùy chọn nghe lại tiếng mình (mặc định tắt để tránh hú).
 */
export class KaraokeMicController {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private monitorGain: GainNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private dataArr: Uint8Array<ArrayBuffer> | null = null;
  private active = false;
  private enableSeq = 0;

  public async enable(
    monitorSelf = false,
    onAudioChunk?: (chunk: KaraokeVoiceChunkPayload) => void,
    onTrackEnded?: () => void
  ): Promise<{ ok: boolean; error?: string }> {
    if (this.active) return { ok: true };
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return { ok: false, error: 'Trình duyệt không hỗ trợ micro.' };
    }
    const mySeq = ++this.enableSeq;

    // Tạo và mở khóa AudioContext NGAY TRONG lượt bấm của người dùng (trước khi await popup quyền mic)
    // để tránh bị Chrome/Safari tạo AudioContext ở trạng thái suspended gây mất tiếng hoàn toàn
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return { ok: false, error: 'Trình duyệt không hỗ trợ Web Audio API.' };
    }
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (firstErr) {
        const name = (firstErr as { name?: string })?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          throw firstErr;
        }
        // Fallback tối giản cho micro/trình duyệt không hỗ trợ đầy đủ ràng buộc lọc nhiễu
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      // Nếu người dùng đã rời sân khấu/tắt mic trong lúc đang chờ cấp quyền thì dừng ngay track để không rò rỉ mic
      if (mySeq !== this.enableSeq) {
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => {});
        return { ok: false, error: 'Đã hủy mở micro.' };
      }
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.addEventListener('ended', () => {
          if (this.stream === stream && this.active) {
            this.disable();
            onTrackEnded?.();
          }
        });
      }
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const monitorGain = ctx.createGain();
      monitorGain.gain.value = monitorSelf ? 0.5 : 0;

      source.connect(analyser);
      source.connect(monitorGain);
      monitorGain.connect(ctx.destination);

      let processor: ScriptProcessorNode | null = null;
      let silentGain: GainNode | null = null;
      if (onAudioChunk && typeof ctx.createScriptProcessor === 'function') {
        const targetRate = 16000;
        processor = ctx.createScriptProcessor(2048, 1, 1);
        silentGain = ctx.createGain();
        silentGain.gain.value = 0;

        processor.onaudioprocess = (ev) => {
          if (!this.active) return;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => {});
          }
          const input = ev.inputBuffer.getChannelData(0);
          // Ngưỡng im lặng thấp (0.0015) để bắt nhạy cả giọng hát nhỏ trên micro laptop
          let peak = 0;
          for (let i = 0; i < input.length; i += 4) {
            const v = Math.abs(input[i]);
            if (v > peak) peak = v;
          }
          if (peak < 0.0015) return;
          const pcm = downsampleToInt16(input, ctx.sampleRate, targetRate);
          if (pcm.length > 0) {
            onAudioChunk({
              pcm16Base64: int16ToBase64(pcm),
              sampleRate: Math.min(targetRate, ctx.sampleRate),
            });
          }
        };

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);
      }

      this.stream = stream;
      this.ctx = ctx;
      this.analyser = analyser;
      this.source = source;
      this.monitorGain = monitorGain;
      this.processor = processor;
      this.silentGain = silentGain;
      this.dataArr = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.active = true;
      return { ok: true };
    } catch (err) {
      void ctx.close().catch(() => {});
      const errName = (err as { name?: string })?.name || '';
      const msg =
        errName === 'NotFoundError' || errName === 'DevicesNotFoundError'
          ? 'Không tìm thấy thiết bị micro trên máy. Hãy cắm micro và thử lại.'
          : errName === 'NotReadableError' || errName === 'TrackStartError'
            ? 'Micro đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng đó và thử lại.'
            : 'Chưa cấp quyền micro. Hãy cho phép quyền micro trong trình duyệt để cả phòng nghe thấy bạn hát!';
      return { ok: false, error: msg };
    }
  }

  public setMonitor(enabled: boolean) {
    if (this.monitorGain && this.ctx) {
      this.monitorGain.gain.setTargetAtTime(enabled ? 0.5 : 0, this.ctx.currentTime, 0.04);
    }
  }

  public getLevel(): number {
    if (!this.active || !this.analyser || !this.dataArr) return 0;
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    this.analyser.getByteTimeDomainData(this.dataArr);
    let sum = 0;
    for (let i = 0; i < this.dataArr.length; i += 1) {
      const v = (this.dataArr[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.dataArr.length);
    return Math.min(1, rms * 6.0);
  }

  public isActive(): boolean {
    return this.active;
  }

  public disable() {
    this.enableSeq += 1;
    this.active = false;
    if (this.processor) {
      try {
        this.processor.onaudioprocess = null;
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // ignore
      }
      this.silentGain = null;
    }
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

/**
 * Bộ phát giọng hát trực tiếp từ người đang hát trên sân khấu bằng Web Audio API + jitter buffer mượt.
 */
export class KaraokeVoicePlayer {
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private nextPlayTime = 0;
  private muted = false;
  private volume = 0.95;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : this.volume;
      this.gainNode.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  public unlock(onRunning?: () => void): boolean {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'running') {
      onRunning?.();
      return true;
    }
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') onRunning?.();
        })
        .catch(() => {});
    }
    return false;
  }

  public isSuspended(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'suspended');
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1.5, vol));
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public playChunk(pcm16Base64: string, sampleRate = 16000): { blocked: boolean; rms: number } {
    if (this.muted || !pcm16Base64) return { blocked: false, rms: 0 };
    const ctx = this.ensureContext();
    if (!ctx || !this.gainNode) return { blocked: false, rms: 0 };

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
      return { blocked: true, rms: 0 };
    }

    try {
      const floats = base64ToFloat32(pcm16Base64);
      if (floats.length === 0) return { blocked: false, rms: 0 };
      let sum = 0;
      for (let i = 0; i < floats.length; i += 4) {
        sum += floats[i] * floats[i];
      }
      const rms = Math.min(1, Math.sqrt(sum / Math.max(1, floats.length / 4)) * 3.8);

      const safeRate = Math.max(8000, Math.min(48000, Math.floor(sampleRate) || 16000));
      const buffer = ctx.createBuffer(1, floats.length, safeRate);
      buffer.copyToChannel(floats, 0);

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.gainNode);
      src.onended = () => {
        try {
          src.disconnect();
        } catch {
          // ignore
        }
      };

      const now = ctx.currentTime;
      // Giữ bộ đệm trễ nhỏ (~80ms) để nối liền các đoạn giọng không bị giật/rè
      if (this.nextPlayTime < now || this.nextPlayTime - now > 0.65) {
        this.nextPlayTime = now + 0.08;
      }
      src.start(this.nextPlayTime);
      this.nextPlayTime += buffer.duration;
      return { blocked: false, rms };
    } catch {
      return { blocked: false, rms: 0 };
    }
  }

  public dispose() {
    this.nextPlayTime = 0;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.gainNode = null;
    }
  }
}

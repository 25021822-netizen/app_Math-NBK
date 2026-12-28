import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2 } from 'lucide-react';

interface GameAudioPlayerProps {
  audioUrl: string;
  audioName?: string;
  compact?: boolean;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5] as const;

function isSafeAudioSrc(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/files/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Trình phát file nghe gọn nhẹ, tối ưu bộ nhớ:
 * - Dùng `preload="metadata"` để không tải toàn bộ file trước khi bấm nghe.
 * - Giải phóng bộ đệm âm thanh ngay khi chuyển câu hoặc gỡ component.
 */
export const GameAudioPlayer: React.FC<GameAudioPlayerProps> = ({
  audioUrl,
  audioName,
  compact = false,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [loadError, setLoadError] = useState(false);

  const safeSrc = useMemo(() => (isSafeAudioSrc(audioUrl) ? audioUrl.trim() : ''), [audioUrl]);

  useEffect(() => {
    const el = audioRef.current;
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setLoadError(false);

    return () => {
      if (el) {
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch {
          // ignore cleanup error
        }
      }
    };
  }, [safeSrc]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  if (!safeSrc) return null;

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
      return;
    }
    try {
      setLoadError(false);
      await el.play();
      setIsPlaying(true);
    } catch {
      setLoadError(true);
      setIsPlaying(false);
    }
  };

  const handleRestart = async () => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = 0;
    setCurrentTime(0);
    try {
      setLoadError(false);
      await el.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
    }
  };

  const handleSeek = (val: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(val)) return;
    el.currentTime = val;
    setCurrentTime(val);
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
  };

  return (
    <div
      className={`rounded-2xl border border-slate-200 bg-slate-50/80 ${
        compact ? 'px-3 py-2.5' : 'px-4 py-3.5'
      } space-y-2`}
    >
      <audio
        ref={audioRef}
        src={safeSrc}
        preload="metadata"
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onError={() => {
          setLoadError(true);
          setIsPlaying(false);
        }}
      />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Tạm dừng file nghe' : 'Phát file nghe'}
          className="w-10 h-10 rounded-xl bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          {isPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
        </button>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5 truncate">
              <Volume2 size={13} className="text-blue-600 shrink-0" />
              <span className="truncate">{audioName || 'File nghe câu hỏi'}</span>
            </span>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
              {formatAudioTime(currentTime)} / {duration > 0 ? formatAudioTime(duration) : '--:--'}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={duration > 0 ? duration : 0}
            step={0.1}
            value={Math.min(currentTime, duration > 0 ? duration : 0)}
            disabled={duration <= 0}
            onChange={(e) => handleSeek(Number(e.target.value))}
            aria-label="Tua file nghe"
            className="w-full h-1.5 accent-blue-600 cursor-pointer disabled:opacity-50"
          />
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleRestart}
            title="Nghe lại từ đầu"
            aria-label="Nghe lại từ đầu"
            className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer transition-colors"
          >
            <RotateCcw size={13} />
          </button>
          <button
            type="button"
            onClick={cycleSpeed}
            title="Đổi tốc độ phát"
            className="h-8 px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-mono text-[11px] font-bold cursor-pointer transition-colors tabular-nums"
          >
            {playbackRate}x
          </button>
        </div>
      </div>

      {loadError && (
        <p className="text-[11px] text-rose-700 font-medium">
          Không thể phát file nghe này. Hãy kiểm tra lại đường dẫn hoặc tải lại tệp MP3.
        </p>
      )}
    </div>
  );
};

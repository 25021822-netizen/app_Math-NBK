import React, { useEffect, useMemo, useState } from 'react';
import {
  GAME_SUBJECTS,
  GAME_SUBJECT_SHORT_LABELS,
  GameSubject,
} from '../../types/math';
import {
  Atom,
  BookOpen,
  Calculator,
  Check,
  Clock,
  Dna,
  FlaskConical,
  Globe,
  Landmark,
  Languages,
  RotateCcw,
  Scale,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

export interface GameTimerSettings {
  enabled: boolean;
  mcqSeconds: number;
  trueFalseSeconds: number;
  shortAnswerSeconds: number;
}

export const DEFAULT_GAME_TIMER_SETTINGS: GameTimerSettings = {
  enabled: false,
  mcqSeconds: 90,
  trueFalseSeconds: 180,
  shortAnswerSeconds: 180,
};

interface GameSettingsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  /** Rỗng = luyện tất cả 10 môn */
  selectedSubjects: GameSubject[];
  onChangeSubjects: (next: GameSubject[]) => void;
  timerSettings: GameTimerSettings;
  onChangeTimerSettings: (next: GameTimerSettings) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

interface SubjectMeta {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  activeCard: string;
  activeIcon: string;
  idleIcon: string;
}

const SUBJECT_META: Record<GameSubject, SubjectMeta> = {
  'Toán Học': {
    icon: Calculator,
    activeCard: 'bg-blue-50 border-blue-600 text-slate-900',
    activeIcon: 'bg-blue-600 text-white',
    idleIcon: 'bg-blue-50 text-blue-700',
  },
  'Vật Lý': {
    icon: Atom,
    activeCard: 'bg-sky-50 border-sky-600 text-slate-900',
    activeIcon: 'bg-sky-600 text-white',
    idleIcon: 'bg-sky-50 text-sky-700',
  },
  'Hóa Học': {
    icon: FlaskConical,
    activeCard: 'bg-teal-50 border-teal-600 text-slate-900',
    activeIcon: 'bg-teal-600 text-white',
    idleIcon: 'bg-teal-50 text-teal-700',
  },
  'Ngữ Văn': {
    icon: BookOpen,
    activeCard: 'bg-rose-50 border-rose-600 text-slate-900',
    activeIcon: 'bg-rose-600 text-white',
    idleIcon: 'bg-rose-50 text-rose-700',
  },
  'Tiếng Anh': {
    icon: Languages,
    activeCard: 'bg-amber-50 border-amber-600 text-slate-900',
    activeIcon: 'bg-amber-600 text-white',
    idleIcon: 'bg-amber-50 text-amber-700',
  },
  'Tiếng Trung': {
    icon: Languages,
    activeCard: 'bg-red-50 border-red-600 text-slate-900',
    activeIcon: 'bg-red-600 text-white',
    idleIcon: 'bg-red-50 text-red-700',
  },
  'Lịch Sử': {
    icon: Landmark,
    activeCard: 'bg-orange-50 border-orange-600 text-slate-900',
    activeIcon: 'bg-orange-600 text-white',
    idleIcon: 'bg-orange-50 text-orange-700',
  },
  'Địa Lý': {
    icon: Globe,
    activeCard: 'bg-emerald-50 border-emerald-600 text-slate-900',
    activeIcon: 'bg-emerald-600 text-white',
    idleIcon: 'bg-emerald-50 text-emerald-700',
  },
  'Sinh Học': {
    icon: Dna,
    activeCard: 'bg-green-50 border-green-600 text-slate-900',
    activeIcon: 'bg-green-600 text-white',
    idleIcon: 'bg-green-50 text-green-700',
  },
  'Pháp Luật': {
    icon: Scale,
    activeCard: 'bg-slate-100 border-slate-800 text-slate-900',
    activeIcon: 'bg-slate-900 text-white',
    idleIcon: 'bg-slate-100 text-slate-700',
  },
};

const NATURAL_SCIENCE_PRESET: GameSubject[] = ['Toán Học', 'Vật Lý', 'Hóa Học', 'Sinh Học'];
const SOCIAL_SCIENCE_PRESET: GameSubject[] = ['Ngữ Văn', 'Lịch Sử', 'Địa Lý', 'Pháp Luật'];

function clampSeconds(raw: number, fallback: number): number {
  if (!Number.isFinite(raw)) return fallback;
  return Math.max(10, Math.min(600, Math.round(raw)));
}

export const GameSettingsPanel: React.FC<GameSettingsPanelProps> = ({
  isOpen,
  onClose,
  selectedSubjects,
  onChangeSubjects,
  timerSettings,
  onChangeTimerSettings,
  soundEnabled,
  onToggleSound,
}) => {
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const isAllMode = selectedSubjects.length === 0;
  const activeCount = isAllMode ? GAME_SUBJECTS.length : selectedSubjects.length;

  const selectedSummary = useMemo(() => {
    if (isAllMode) return `Tất cả ${GAME_SUBJECTS.length} môn học`;
    return selectedSubjects.map((s) => GAME_SUBJECT_SHORT_LABELS[s] || s).join(', ');
  }, [isAllMode, selectedSubjects]);

  if (!isOpen) return null;

  const flashNotice = (text: string) => {
    setSavedNotice(text);
    window.setTimeout(() => {
      setSavedNotice((prev) => (prev === text ? null : prev));
    }, 1800);
  };

  const isSubjectActive = (subject: GameSubject) =>
    isAllMode || selectedSubjects.includes(subject);

  const handleToggleSubject = (subject: GameSubject) => {
    if (isAllMode) {
      onChangeSubjects([subject]);
      flashNotice(`Đã chọn ${GAME_SUBJECT_SHORT_LABELS[subject]}.`);
      return;
    }

    const exists = selectedSubjects.includes(subject);
    if (exists) {
      const remaining = selectedSubjects.filter((s) => s !== subject);
      onChangeSubjects(remaining);
      flashNotice(
        remaining.length === 0
          ? 'Đã chuyển về tất cả môn.'
          : 'Đã cập nhật danh sách môn.'
      );
      return;
    }

    const next = [...selectedSubjects, subject];
    if (next.length >= GAME_SUBJECTS.length) {
      onChangeSubjects([]);
      flashNotice(`Đã chọn tất cả ${GAME_SUBJECTS.length} môn.`);
    } else {
      onChangeSubjects(next);
      flashNotice(`Đã thêm ${GAME_SUBJECT_SHORT_LABELS[subject]}.`);
    }
  };

  const applyPreset = (preset: GameSubject[], label: string) => {
    onChangeSubjects(preset);
    flashNotice(`Đã chọn: ${label}.`);
  };

  const updateTimerField = (
    field: 'mcqSeconds' | 'trueFalseSeconds' | 'shortAnswerSeconds',
    rawVal: number
  ) => {
    const fallback = DEFAULT_GAME_TIMER_SETTINGS[field];
    onChangeTimerSettings({
      ...timerSettings,
      [field]: clampSeconds(rawVal, fallback),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Cài đặt trò chơi"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] rounded-3xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header modal */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4 shrink-0">
          <div className="space-y-0.5">
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
              Cài đặt trò chơi
            </h2>
            <p className="text-xs text-slate-500">
              Tự động lưu cho các lần luyện tập tiếp theo
              {savedNotice ? (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="text-emerald-700 font-semibold">{savedNotice}</span>
                </>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt"
            className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Nội dung cuộn gọn */}
        <div className="px-6 py-5 overflow-y-auto space-y-6">
          {/* 1. Chọn môn luyện tập */}
          <section className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-slate-900">Môn học luyện tập</h3>
                <p className="text-xs text-slate-500">
                  Có thể chọn nhiều môn cùng lúc ({activeCount}/{GAME_SUBJECTS.length} môn đang bật)
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => applyPreset([], 'Tất cả môn')}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                    isAllMode
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Tất cả
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(NATURAL_SCIENCE_PRESET, 'Tự nhiên')}
                  className="h-8 px-2.5 rounded-lg text-[11px] font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  Tự nhiên
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(SOCIAL_SCIENCE_PRESET, 'Xã hội')}
                  className="h-8 px-2.5 rounded-lg text-[11px] font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  Xã hội
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {GAME_SUBJECTS.map((subj) => {
                const meta = SUBJECT_META[subj];
                const Icon = meta.icon;
                const active = isSubjectActive(subj);
                return (
                  <button
                    key={subj}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleToggleSubject(subj)}
                    className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-all duration-150 cursor-pointer min-h-[54px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      active
                        ? meta.activeCard
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50/70'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        active ? meta.activeIcon : meta.idleIcon
                      }`}
                    >
                      <Icon size={16} />
                    </div>
                    <span className="text-xs font-bold text-slate-900 truncate flex-1">
                      {subj}
                    </span>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                        active
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'border-slate-300 bg-white text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      <Check size={11} strokeWidth={3} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Chế độ đếm ngược (tùy chọn, người chơi tự thao tác) */}
          <section className="pt-5 border-t border-slate-100 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                  <Clock size={18} />
                </div>
                <div className="space-y-0.5">
                  <h3 className="text-sm font-bold text-slate-900">Chế độ đếm ngược</h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Khi bật, bạn tự thao tác tạm dừng, tiếp tục, đặt lại đồng hồ và tự chốt đáp án kể cả khi hết giờ.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={timerSettings.enabled}
                onClick={() => {
                  const nextEnabled = !timerSettings.enabled;
                  onChangeTimerSettings({
                    ...timerSettings,
                    enabled: nextEnabled,
                  });
                  flashNotice(nextEnabled ? 'Đã bật đồng hồ đếm ngược.' : 'Đã tắt đồng hồ đếm ngược.');
                }}
                className={`h-9 px-3.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  timerSettings.enabled
                    ? 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {timerSettings.enabled ? 'Đang bật' : 'Đang tắt'}
              </button>
            </div>

            {timerSettings.enabled && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700">
                    Thời gian gợi ý cho mỗi câu (giây)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeTimerSettings({
                        ...DEFAULT_GAME_TIMER_SETTINGS,
                        enabled: true,
                      });
                      flashNotice('Đã đặt lại thời gian mặc định.');
                    }}
                    className="text-blue-700 hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>Mặc định (90 / 180 / 180)</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
                  {(
                    [
                      { key: 'mcqSeconds' as const, label: 'Trắc nghiệm' },
                      { key: 'trueFalseSeconds' as const, label: 'Đúng / Sai' },
                      { key: 'shortAnswerSeconds' as const, label: 'Trả lời ngắn' },
                    ] as const
                  ).map((row) => (
                    <label
                      key={row.key}
                      className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5 block"
                    >
                      <span className="text-[11px] font-semibold text-slate-600 block">
                        {row.label}
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={10}
                          max={600}
                          step={10}
                          value={timerSettings[row.key]}
                          onChange={(e) =>
                            updateTimerField(row.key, Number(e.target.value))
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono font-bold text-sm text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                        <span className="text-xs text-slate-500 shrink-0">giây</span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 3. Âm thanh phản hồi */}
          <section className="pt-5 border-t border-slate-100 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Âm thanh phản hồi</h3>
                <p className="text-xs text-slate-500">
                  Phát âm báo ngắn khi bắt đầu hoặc trả lời câu hỏi.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={soundEnabled}
              onClick={onToggleSound}
              className={`h-9 px-3.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                soundEnabled
                  ? 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {soundEnabled ? 'Đang bật' : 'Đang tắt'}
            </button>
          </section>
        </div>

        {/* Footer modal */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600 min-w-0 truncate">
            Đang chọn: <strong className="text-slate-900">{selectedSummary}</strong>
            {timerSettings.enabled && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="text-amber-700 font-semibold">Bật đếm ngược</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
};

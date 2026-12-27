import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GameMode,
  GamePlayerStats,
  GameQuestion,
  TeachingSubject,
  UserProfile,
} from '../../types/math';
import { isAnswerEquivalent } from '../../lib/scoringEngine';
import { MathView } from '../MathView';
import { ExamImage } from '../common/ExamImage';
import { playGameSound } from './gameSound';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Flame,
  Heart,
  Infinity as InfinityIcon,
  Play,
  RotateCcw,
  Send,
  Trophy,
  Upload,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';

type PlayPhase = 'TITLE_MENU' | 'PLAYING' | 'ROUND_SUMMARY';

interface GamePlayPanelProps {
  currentUser: UserProfile;
  gameQuestions: GameQuestion[];
  myStats: GamePlayerStats | null;
  isTeacherOrAdmin: boolean;
  onRecordAnswer: (payload: {
    answeredDelta: number;
    correctDelta: number;
    scoreDelta: number;
    currentStreak: number;
    bestStreak: number;
    gamesPlayedDelta?: number;
    questionId?: string;
    isCorrect?: boolean;
  }) => Promise<unknown> | void;
  onOpenLeaderboard: () => void;
  onOpenManageQuestions: () => void;
}

const MODE_CONFIGS: {
  id: GameMode;
  title: string;
  subtitle: string;
  detail: string;
  accentClass: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}[] = [
  {
    id: 'speed_60',
    title: 'Tốc Độ 60 Giây',
    subtitle: 'Chạy đua thời gian · Nhân điểm combo',
    detail: 'Trả lời càng nhanh càng nhiều câu trong 60s. Chuỗi đúng liên tiếp nhân điểm đến x4.',
    accentClass: 'bg-blue-600 text-white',
    icon: Clock,
  },
  {
    id: 'survival_3',
    title: 'Sinh Tồn 3 Tim',
    subtitle: 'Mất 1 tim khi trả lời sai',
    detail: 'Không giới hạn thời gian mỗi câu. Thử thách kỷ lục chuỗi đúng dài nhất của bạn.',
    accentClass: 'bg-rose-600 text-white',
    icon: Heart,
  },
  {
    id: 'practice',
    title: 'Luyện Tập Tự Do',
    subtitle: 'Không áp lực thời gian · Có lời giải',
    detail: 'Làm liên tục để tích lũy tổng số câu hoàn thành và leo hạng toàn server.',
    accentClass: 'bg-emerald-600 text-white',
    icon: InfinityIcon,
  },
];

const DIFFICULTY_LABEL: Record<string, string> = {
  nb: 'Nhận biết',
  th: 'Thông hiểu',
  vd: 'Vận dụng',
  vdc: 'Vận dụng cao',
};

const SPEED_ROUND_SECONDS = 60;
const SOUND_STORAGE_KEY = 'math_liki_game_sound';

function shuffleQuestions(list: GameQuestion[], solvedIds: Set<string>): GameQuestion[] {
  const unseen = list.filter((q) => !solvedIds.has(q.id));
  const seen = list.filter((q) => solvedIds.has(q.id));
  const shuffle = (arr: GameQuestion[]) => {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return [...shuffle(unseen), ...shuffle(seen)];
}

function getBasePoints(difficulty: string): number {
  if (difficulty === 'vdc') return 25;
  if (difficulty === 'vd') return 20;
  if (difficulty === 'th') return 15;
  return 10;
}

export const GamePlayPanel: React.FC<GamePlayPanelProps> = ({
  currentUser,
  gameQuestions,
  myStats,
  isTeacherOrAdmin,
  onRecordAnswer,
  onOpenLeaderboard,
  onOpenManageQuestions,
}) => {
  const userGrade: 10 | 11 | 12 =
    currentUser.grade === 10 || currentUser.grade === 11 ? currentUser.grade : 12;

  const [selectedMode, setSelectedMode] = useState<GameMode>('speed_60');
  const [gradeFilter, setGradeFilter] = useState<'all' | 10 | 11 | 12>(userGrade);
  const [subjectFilter, setSubjectFilter] = useState<'all' | TeachingSubject>('all');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SOUND_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });

  const [phase, setPhase] = useState<PlayPhase>('TITLE_MENU');
  const [deck, setDeck] = useState<GameQuestion[]>([]);
  const [deckIndex, setDeckIndex] = useState<number>(0);
  const [timeLeft, setTimeLeft] = useState<number>(SPEED_ROUND_SECONDS);
  const [livesLeft, setLivesLeft] = useState<number>(3);

  const [roundAnswered, setRoundAnswered] = useState<number>(0);
  const [roundCorrect, setRoundCorrect] = useState<number>(0);
  const [roundScore, setRoundScore] = useState<number>(0);
  const [roundStreak, setRoundStreak] = useState<number>(0);
  const [roundBestStreak, setRoundBestStreak] = useState<number>(0);

  const [shortInput, setShortInput] = useState<string>('');
  const [lastFeedback, setLastFeedback] = useState<{
    submittedAnswer: string;
    isCorrect: boolean;
    earnedPoints: number;
    correctAnswer: string;
    explanation?: string;
  } | null>(null);

  const phaseRef = useRef<PlayPhase>(phase);
  phaseRef.current = phase;
  const finishRecordedRef = useRef<boolean>(false);
  const autoNextTimeoutRef = useRef<number | null>(null);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SOUND_STORAGE_KEY, next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const gradeCounts = useMemo(() => {
    const counts = { all: gameQuestions.length, 10: 0, 11: 0, 12: 0 };
    gameQuestions.forEach((q) => {
      if (q.grade === 10) counts[10] += 1;
      else if (q.grade === 11) counts[11] += 1;
      else counts[12] += 1;
    });
    return counts;
  }, [gameQuestions]);

  const eligibleQuestions = useMemo(() => {
    return gameQuestions.filter((q) => {
      if (gradeFilter !== 'all' && q.grade !== gradeFilter) return false;
      if (subjectFilter !== 'all' && (q.subject || 'Toán Học') !== subjectFilter) return false;
      return true;
    });
  }, [gameQuestions, gradeFilter, subjectFilter]);

  const currentQuestion = deck[deckIndex] || null;

  const clearAutoNext = useCallback(() => {
    if (autoNextTimeoutRef.current !== null) {
      window.clearTimeout(autoNextTimeoutRef.current);
      autoNextTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearAutoNext();
  }, [clearAutoNext]);

  const finishRound = useCallback(
    (finalStreak?: number, finalBestStreak?: number) => {
      clearAutoNext();
      if (phaseRef.current !== 'PLAYING') return;
      phaseRef.current = 'ROUND_SUMMARY';
      setPhase('ROUND_SUMMARY');
      playGameSound('finish', soundEnabled);
      if (!finishRecordedRef.current) {
        finishRecordedRef.current = true;
        void onRecordAnswer({
          answeredDelta: 0,
          correctDelta: 0,
          scoreDelta: 0,
          currentStreak: finalStreak ?? roundStreak,
          bestStreak: Math.max(finalBestStreak ?? roundBestStreak, myStats?.bestStreak || 0),
          gamesPlayedDelta: 1,
        });
      }
    },
    [clearAutoNext, myStats?.bestStreak, onRecordAnswer, roundBestStreak, roundStreak, soundEnabled]
  );

  // Đếm ngược cho chế độ Tốc Độ 60s
  useEffect(() => {
    if (phase !== 'PLAYING' || selectedMode !== 'speed_60') return;
    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          finishRound();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, selectedMode, finishRound]);

  const startGame = () => {
    if (eligibleQuestions.length === 0) return;
    clearAutoNext();
    finishRecordedRef.current = false;
    const solvedSet = new Set(myStats?.answeredCorrectQuestionIds || []);
    const shuffled = shuffleQuestions(eligibleQuestions, solvedSet);
    setDeck(shuffled);
    setDeckIndex(0);
    setTimeLeft(SPEED_ROUND_SECONDS);
    setLivesLeft(3);
    setRoundAnswered(0);
    setRoundCorrect(0);
    setRoundScore(0);
    setRoundStreak(0);
    setRoundBestStreak(0);
    setShortInput('');
    setLastFeedback(null);
    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    playGameSound('start', soundEnabled);
  };

  const advanceQuestion = useCallback(() => {
    clearAutoNext();
    if (phaseRef.current !== 'PLAYING') return;
    setShortInput('');
    setLastFeedback(null);
    if (deckIndex + 1 < deck.length) {
      setDeckIndex((idx) => idx + 1);
      return;
    }
    // Hết vòng đề thì xáo lại tiếp tục (Tốc Độ / Sinh Tồn / Luyện Tập đều chơi liên tục)
    const reshuffled = shuffleQuestions(deck, new Set());
    setDeck(reshuffled);
    setDeckIndex(0);
  }, [clearAutoNext, deck, deckIndex]);

  const handleSubmitAnswer = useCallback(
    (rawAns: string) => {
      if (phase !== 'PLAYING' || !currentQuestion || lastFeedback) return;
      const cleaned = rawAns.trim();
      if (!cleaned) return;

      const isCorrect =
        currentQuestion.type === 'mcq'
          ? cleaned.toUpperCase() === currentQuestion.correctAnswer.trim().toUpperCase()
          : isAnswerEquivalent(cleaned, currentQuestion.correctAnswer.trim());

      const nextStreak = isCorrect ? roundStreak + 1 : 0;
      const nextBestStreak = Math.max(roundBestStreak, nextStreak);
      const multiplier =
        nextStreak >= 8 ? 4 : nextStreak >= 5 ? 3 : nextStreak >= 3 ? 2 : 1;
      const earnedPoints = isCorrect
        ? getBasePoints(currentQuestion.difficulty) * multiplier
        : 0;

      setRoundAnswered((v) => v + 1);
      if (isCorrect) {
        setRoundCorrect((v) => v + 1);
        setRoundScore((v) => v + earnedPoints);
      }
      setRoundStreak(nextStreak);
      setRoundBestStreak(nextBestStreak);

      const feedback = {
        submittedAnswer: currentQuestion.type === 'mcq' ? cleaned.toUpperCase() : cleaned,
        isCorrect,
        earnedPoints,
        correctAnswer: currentQuestion.correctAnswer,
        explanation: currentQuestion.explanation,
      };
      setLastFeedback(feedback);

      playGameSound(
        isCorrect ? (nextStreak >= 3 ? 'combo' : 'correct') : 'wrong',
        soundEnabled
      );

      void onRecordAnswer({
        answeredDelta: 1,
        correctDelta: isCorrect ? 1 : 0,
        scoreDelta: earnedPoints,
        currentStreak: nextStreak,
        bestStreak: Math.max(nextBestStreak, myStats?.bestStreak || 0),
        questionId: currentQuestion.id,
        isCorrect,
      });

      if (selectedMode === 'survival_3' && !isCorrect) {
        const nextLives = Math.max(0, livesLeft - 1);
        setLivesLeft(nextLives);
        if (nextLives === 0) {
          autoNextTimeoutRef.current = window.setTimeout(() => {
            finishRound(nextStreak, nextBestStreak);
          }, 1100);
          return;
        }
      }

      if (selectedMode === 'speed_60') {
        autoNextTimeoutRef.current = window.setTimeout(() => {
          advanceQuestion();
        }, isCorrect ? 550 : 950);
      }
    },
    [
      advanceQuestion,
      currentQuestion,
      finishRound,
      lastFeedback,
      livesLeft,
      myStats?.bestStreak,
      onRecordAnswer,
      phase,
      roundBestStreak,
      roundStreak,
      selectedMode,
      soundEnabled,
    ]
  );

  // Phím tắt A/B/C/D hoặc 1/2/3/4 và Enter khi đang chơi
  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (lastFeedback && e.key === 'Enter') {
        e.preventDefault();
        if (selectedMode === 'survival_3' && livesLeft === 0) {
          finishRound();
        } else {
          advanceQuestion();
        }
        return;
      }

      if (isTyping || lastFeedback || !currentQuestion || currentQuestion.type !== 'mcq') {
        return;
      }

      const keyMap: Record<string, string> = {
        '1': 'A',
        '2': 'B',
        '3': 'C',
        '4': 'D',
        a: 'A',
        b: 'B',
        c: 'C',
        d: 'D',
      };
      const picked = keyMap[e.key.toLowerCase()];
      if (picked && currentQuestion.options?.some((o) => o.key === picked)) {
        e.preventDefault();
        handleSubmitAnswer(picked);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    advanceQuestion,
    currentQuestion,
    finishRound,
    handleSubmitAnswer,
    lastFeedback,
    livesLeft,
    phase,
    selectedMode,
  ]);

  const roundAccuracy =
    roundAnswered > 0 ? Math.round((roundCorrect / roundAnswered) * 100) : 0;

  if (phase === 'TITLE_MENU') {
    return (
      <div className="space-y-6">
        {/* Bộ lọc khối lớp & môn học */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-600">Chọn bộ câu hỏi theo khối</div>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100">
              {(
                [
                  { id: 'all' as const, label: `Tất cả (${gradeCounts.all})` },
                  { id: 10 as const, label: `Khối 10 (${gradeCounts[10]})` },
                  { id: 11 as const, label: `Khối 11 (${gradeCounts[11]})` },
                  { id: 12 as const, label: `Khối 12 (${gradeCounts[12]})` },
                ] as const
              ).map((g) => (
                <button
                  key={String(g.id)}
                  type="button"
                  onClick={() => setGradeFilter(g.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                    gradeFilter === g.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-end gap-3 flex-wrap">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-600">Môn học</div>
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100">
                {(['all', 'Toán Học', 'Vật Lý', 'Hóa Học'] as const).map((sub) => (
                  <button
                    key={sub}
                    type="button"
                    onClick={() => setSubjectFilter(sub)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      subjectFilter === sub
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {sub === 'all' ? 'Tất cả' : sub.replace(' Học', '')}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={toggleSound}
              title={soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{soundEnabled ? 'Âm thanh: Bật' : 'Âm thanh: Tắt'}</span>
            </button>
          </div>
        </div>

        {/* 3 chế độ chơi */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          {MODE_CONFIGS.map((mode) => {
            const Icon = mode.icon;
            const active = selectedMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => setSelectedMode(mode.id)}
                className={`p-5 rounded-2xl border text-left flex flex-col gap-3 transition-all cursor-pointer ${
                  active
                    ? 'bg-slate-900 border-slate-900 text-white shadow-md'
                    : 'bg-white border-slate-200 text-slate-900 hover:border-slate-300 hover:bg-slate-50/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      active ? 'bg-white/15 text-white' : mode.accentClass
                    }`}
                  >
                    <Icon size={20} />
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      active ? 'text-amber-300' : 'text-slate-400'
                    }`}
                  >
                    {active ? 'Đang chọn' : 'Chọn chế độ'}
                  </span>
                </div>
                <div className="space-y-1">
                  <h4 className="text-base font-bold leading-snug">{mode.title}</h4>
                  <p className={`text-xs font-medium ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                    {mode.subtitle}
                  </p>
                </div>
                <p className={`text-xs leading-relaxed mt-auto ${active ? 'text-slate-300' : 'text-slate-600'}`}>
                  {mode.detail}
                </p>
              </button>
            );
          })}
        </div>

        {/* Nút bắt đầu hoặc trạng thái trống */}
        {eligibleQuestions.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-3">
            <h4 className="text-sm font-bold text-slate-900">
              Chưa có câu hỏi nào cho bộ lọc hiện tại
            </h4>
            <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
              {isTeacherOrAdmin
                ? 'Hãy tải lên câu hỏi mới hoặc lấy nhanh từ Kho Đề Thi / Ngân Hàng Câu Hỏi để học sinh bắt đầu chơi và đua top.'
                : gradeFilter !== 'all' && gradeCounts.all > 0
                  ? `Khối ${gradeFilter} hiện chưa có câu hỏi trò chơi. Bạn có thể chuyển sang "Tất cả" để luyện ngay với ${gradeCounts.all} câu hỏi đang có.`
                  : 'Giáo viên chưa tải câu hỏi trò chơi lên server. Vui lòng quay lại sau nhé.'}
            </p>
            <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
              {gradeFilter !== 'all' && gradeCounts.all > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setGradeFilter('all');
                    setSubjectFilter('all');
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  Chơi tất cả khối ({gradeCounts.all} câu)
                </button>
              )}
              {isTeacherOrAdmin && (
                <button
                  type="button"
                  onClick={onOpenManageQuestions}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload size={14} />
                  <span>Tải câu hỏi lên ngay</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-bold text-slate-900 tabular-nums">
                Sẵn sàng với {eligibleQuestions.length} câu hỏi{' '}
                {gradeFilter === 'all' ? '(tất cả khối)' : `(Khối ${gradeFilter})`}
              </div>
              <div className="text-xs text-slate-500">
                Mọi câu trả lời đều tự động cộng vào tổng số câu hoàn thành và bảng xếp hạng toàn server.
                {' · '}Mẹo phím tắt: A/B/C/D hoặc 1/2/3/4
              </div>
            </div>
            <button
              type="button"
              onClick={startGame}
              className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center gap-2 shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play size={16} />
              <span>Bắt đầu chơi</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  if (phase === 'ROUND_SUMMARY') {
    return (
      <div className="max-w-2xl mx-auto py-4 space-y-6">
        <div className="p-6 sm:p-8 rounded-2xl bg-slate-900 text-white text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center mx-auto">
            <Trophy size={28} />
          </div>
          <div className="space-y-1">
            <h3 className="text-2xl font-extrabold tracking-tight">Hoàn thành lượt chơi</h3>
            <p className="text-sm text-slate-300">
              {selectedMode === 'speed_60'
                ? 'Tốc Độ 60 Giây'
                : selectedMode === 'survival_3'
                  ? 'Sinh Tồn 3 Tim'
                  : 'Luyện Tập Tự Do'}
              {' · '}Đã ghi nhận kết quả lên bảng xếp hạng toàn server
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 tabular-nums">
            <div className="p-3 rounded-xl bg-white/10">
              <div className="text-xs text-slate-300">Số câu làm</div>
              <div className="text-xl font-extrabold font-mono mt-0.5">{roundAnswered}</div>
            </div>
            <div className="p-3 rounded-xl bg-white/10">
              <div className="text-xs text-slate-300">Trả lời đúng</div>
              <div className="text-xl font-extrabold font-mono text-emerald-400 mt-0.5">
                {roundCorrect}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/10">
              <div className="text-xs text-slate-300">Độ chính xác</div>
              <div className="text-xl font-extrabold font-mono text-sky-300 mt-0.5">
                {roundAccuracy}%
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/10">
              <div className="text-xs text-slate-300">Điểm lượt này</div>
              <div className="text-xl font-extrabold font-mono text-amber-300 mt-0.5">
                +{roundScore}
              </div>
            </div>
          </div>

          <div className="text-xs text-slate-300 tabular-nums pt-1">
            Chuỗi đúng cao nhất lượt này: <strong className="text-white">{roundBestStreak}</strong>
            {' · '}Tổng tích lũy cá nhân:{' '}
            <strong className="text-white">{myStats?.totalAnswered || roundAnswered} câu</strong>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={startGame}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw size={14} />
              <span>Chơi lại ngay</span>
            </button>
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs flex items-center gap-2 cursor-pointer"
            >
              <Trophy size={14} />
              <span>Xem bảng xếp hạng</span>
            </button>
            <button
              type="button"
              onClick={() => setPhase('TITLE_MENU')}
              className="px-4 py-2.5 rounded-xl border border-white/25 hover:bg-white/10 text-white font-semibold text-xs cursor-pointer"
            >
              Đổi chế độ
            </button>
          </div>
        </div>
      </div>
    );
  }

  // PHASE: PLAYING
  const comboMultiplier =
    roundStreak >= 8 ? 4 : roundStreak >= 5 ? 3 : roundStreak >= 3 ? 2 : 1;

  return (
    <div className="space-y-4">
      {/* HUD gọn phía trên */}
      <div className="p-3.5 sm:px-5 rounded-2xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 tabular-nums">
        <div className="flex items-center gap-4 flex-wrap text-xs">
          <span className="font-bold text-white">
            Câu {roundAnswered + (lastFeedback ? 0 : 1)}
          </span>
          <span className="text-slate-500">·</span>
          <span className="flex items-center gap-1.5 font-mono font-bold text-amber-300">
            <Zap size={14} />
            {roundScore}đ
          </span>
          <span className="flex items-center gap-1.5 font-mono font-bold text-emerald-400">
            <Flame size={14} />
            Chuỗi {roundStreak}
            {comboMultiplier > 1 ? ` (x${comboMultiplier})` : ''}
          </span>
          {selectedMode === 'speed_60' && (
            <span
              className={`flex items-center gap-1.5 font-mono font-extrabold ${
                timeLeft <= 10 ? 'text-rose-400' : 'text-sky-300'
              }`}
            >
              <Clock size={14} />
              {timeLeft}s
            </span>
          )}
          {selectedMode === 'survival_3' && (
            <span className="flex items-center gap-1.5 font-mono font-bold text-rose-400">
              <Heart size={14} />
              Mạng: {livesLeft}/3
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleSound}
            className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            title={soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
          >
            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
          <button
            type="button"
            onClick={() => finishRound()}
            className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Kết thúc & lưu
          </button>
        </div>
      </div>

      {/* Thanh tiến độ thời gian cho chế độ Tốc Độ 60s */}
      {selectedMode === 'speed_60' && (
        <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
          <div
            className={`h-full transition-all duration-500 ${
              timeLeft <= 10 ? 'bg-rose-500' : timeLeft <= 20 ? 'bg-amber-500' : 'bg-blue-600'
            }`}
            style={{ width: `${Math.max(0, Math.min(100, (timeLeft / SPEED_ROUND_SECONDS) * 100))}%` }}
          />
        </div>
      )}

      {/* Thẻ câu hỏi chính */}
      {currentQuestion && (
        <div className="p-5 sm:p-7 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-slate-500">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-slate-800">Khối {currentQuestion.grade}</span>
              <span aria-hidden="true">·</span>
              <span>{currentQuestion.subject || 'Toán Học'}</span>
              <span aria-hidden="true">·</span>
              <span>{currentQuestion.topic}</span>
              <span aria-hidden="true">·</span>
              <span>{DIFFICULTY_LABEL[currentQuestion.difficulty] || 'Thông hiểu'}</span>
            </div>
            <span className="font-mono tabular-nums text-slate-600">
              +{getBasePoints(currentQuestion.difficulty)}đ gốc
            </span>
          </div>

          <div className="text-base sm:text-lg font-semibold text-slate-900 leading-relaxed">
            <MathView math={currentQuestion.prompt} />
          </div>

          {currentQuestion.imageUrl && (
            <ExamImage
              src={currentQuestion.imageUrl}
              alt="Hình minh họa câu hỏi"
              className="max-h-60 rounded-xl border border-slate-200 bg-white object-contain"
            />
          )}

          {currentQuestion.type === 'mcq' && Array.isArray(currentQuestion.options) ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {currentQuestion.options.map((opt) => {
                const isPicked =
                  lastFeedback?.submittedAnswer.toUpperCase() === opt.key.toUpperCase();
                const isRight =
                  currentQuestion.correctAnswer.trim().toUpperCase() === opt.key.toUpperCase();

                let cardCls =
                  'bg-white border-slate-200 text-slate-800 hover:border-blue-500 hover:bg-blue-50/40';
                let keyCls = 'bg-slate-100 text-slate-700';

                if (lastFeedback) {
                  if (isRight) {
                    cardCls = 'bg-emerald-50 border-emerald-500 text-emerald-950 font-semibold';
                    keyCls = 'bg-emerald-600 text-white';
                  } else if (isPicked && !isRight) {
                    cardCls = 'bg-rose-50 border-rose-400 text-rose-950 font-semibold';
                    keyCls = 'bg-rose-600 text-white';
                  } else {
                    cardCls = 'bg-slate-50 border-slate-200 text-slate-400';
                  }
                }

                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={Boolean(lastFeedback)}
                    onClick={() => handleSubmitAnswer(opt.key)}
                    className={`min-h-[56px] p-3.5 rounded-xl border text-left flex items-start gap-3 transition-all cursor-pointer disabled:cursor-default ${cardCls}`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg font-mono font-bold text-xs flex items-center justify-center shrink-0 ${keyCls}`}
                    >
                      {opt.key}
                    </span>
                    <div className="text-sm flex-1 min-w-0 leading-relaxed space-y-1.5">
                      {opt.text && <MathView math={opt.text} />}
                      {opt.imageUrl && (
                        <ExamImage
                          src={opt.imageUrl}
                          alt={`Đáp án ${opt.key}`}
                          className="max-h-24 rounded-lg border border-slate-200 bg-white object-contain"
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmitAnswer(shortInput);
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="text"
                disabled={Boolean(lastFeedback)}
                value={lastFeedback ? lastFeedback.submittedAnswer : shortInput}
                onChange={(e) => setShortInput(e.target.value)}
                placeholder="Nhập đáp án ngắn (VD: 12, -3.5, 3/4)..."
                className="flex-1 h-11 px-4 rounded-xl border border-slate-300 bg-white font-mono font-bold text-sm text-slate-900 focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              <button
                type="submit"
                disabled={Boolean(lastFeedback) || !shortInput.trim()}
                className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send size={14} />
                <span>Chốt đáp án</span>
              </button>
            </form>
          )}

          {/* Phản hồi ngay sau khi trả lời */}
          {lastFeedback && (
            <div
              className={`p-4 rounded-xl border space-y-2 ${
                lastFeedback.isCorrect
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm">
                  {lastFeedback.isCorrect ? (
                    <>
                      <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                      <span>Chính xác! +{lastFeedback.earnedPoints} điểm</span>
                    </>
                  ) : (
                    <>
                      <XCircle size={18} className="text-rose-600 shrink-0" />
                      <span>
                        Chưa đúng · Đáp án chuẩn:{' '}
                        <strong className="font-mono">{lastFeedback.correctAnswer}</strong>
                      </span>
                    </>
                  )}
                </div>

                {!(selectedMode === 'survival_3' && livesLeft === 0) && (
                  <button
                    type="button"
                    onClick={advanceQuestion}
                    className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Câu tiếp theo</span>
                    <ArrowRight size={13} />
                  </button>
                )}
              </div>

              {lastFeedback.explanation && (
                <div className="text-xs leading-relaxed pt-1 border-t border-black/10 text-slate-800">
                  <strong className="font-semibold">Giải thích: </strong>
                  <MathView math={lastFeedback.explanation} />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

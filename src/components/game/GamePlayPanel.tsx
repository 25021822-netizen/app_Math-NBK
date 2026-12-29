import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GAME_SUBJECTS,
  GAME_SUBJECT_SHORT_LABELS,
  GamePlayerStats,
  GameQuestion,
  GameSubject,
  UserProfile,
  isGradeScopedGameSubject,
  normalizeGameSubject,
} from '../../types/math';
import { isAnswerEquivalent } from '../../lib/scoringEngine';
import { MathView } from '../MathView';
import { ExamImage } from '../common/ExamImage';
import { playGameSound } from './gameSound';
import { GameAudioPlayer } from './GameAudioPlayer';
import { GameTimerSettings } from './GameSettingsPanel';
import {
  getGameQuestionTypeLabel,
  isFillBlankAnswerCorrect,
  isQuestionEligibleForGrade,
  pickNextRandomQuestion,
  shuffleMatchingRightItems,
  splitFillBlankPrompt,
} from './gamePool';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Send,
  Settings,
  Trophy,
  Upload,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';

type PlayPhase = 'READY' | 'PLAYING' | 'ALL_SOLVED';

interface GamePlayPanelProps {
  currentUser: UserProfile;
  sharedPool: GameQuestion[];
  myStats: GamePlayerStats | null;
  isAdmin: boolean;
  /** Rỗng = luyện tất cả 10 môn */
  selectedSubjects: GameSubject[];
  timerSettings: GameTimerSettings;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  onResetAllSubjects: () => void;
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
  onRetryLoad?: () => void;
}

export const GamePlayPanel: React.FC<GamePlayPanelProps> = ({
  currentUser,
  sharedPool,
  myStats,
  isAdmin,
  selectedSubjects,
  timerSettings,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
  onResetAllSubjects,
  onRecordAnswer,
  onOpenLeaderboard,
  onOpenManageQuestions,
  onRetryLoad,
}) => {
  // Giữ thêm set cục bộ trong phiên để câu vừa làm đúng lập tức không lặp lại trước khi sync xong
  const [sessionSolvedIds, setSessionSolvedIds] = useState<Set<string>>(() => new Set());
  const [phase, setPhase] = useState<PlayPhase>('READY');
  const [currentQuestion, setCurrentQuestion] = useState<GameQuestion | null>(null);

  const [sessionAnswered, setSessionAnswered] = useState<number>(0);
  const [sessionCorrect, setSessionCorrect] = useState<number>(0);
  const [sessionStreak, setSessionStreak] = useState<number>(0);
  const [sessionBestStreak, setSessionBestStreak] = useState<number>(0);
  const [sessionGameCounted, setSessionGameCounted] = useState<boolean>(false);

  // State câu trả lời hiện tại
  const [shortInput, setShortInput] = useState<string>('');
  const [tfChoices, setTfChoices] = useState<Partial<Record<'a' | 'b' | 'c' | 'd', boolean>>>({});
  const [isFlashcardFlipped, setIsFlashcardFlipped] = useState<boolean>(false);
  const [matchingLinks, setMatchingLinks] = useState<Record<string, string>>({});
  const [selectedLeftId, setSelectedLeftId] = useState<string | null>(null);
  const [selectedRightId, setSelectedRightId] = useState<string | null>(null);
  const [blankInputs, setBlankInputs] = useState<string[]>([]);

  const [lastFeedback, setLastFeedback] = useState<{
    submittedAnswer: string;
    isCorrect: boolean;
  } | null>(null);

  const lastQuestionIdRef = useRef<string | null>(null);
  const feedbackRef = useRef(lastFeedback);
  feedbackRef.current = lastFeedback;

  // Đồng hồ đếm ngược tùy chọn (mặc định tắt, khi bật người chơi tự thao tác)
  const [timeLeftSec, setTimeLeftSec] = useState<number>(0);
  const [timerPaused, setTimerPaused] = useState<boolean>(false);
  const timeoutSoundPlayedRef = useRef<boolean>(false);

  const getConfiguredSeconds = useCallback(
    (q: GameQuestion | null): number => {
      if (!q) return timerSettings.mcqSeconds;
      if (q.type === 'true_false') return timerSettings.trueFalseSeconds;
      if (q.type === 'short_answer') return timerSettings.shortAnswerSeconds;
      return timerSettings.mcqSeconds;
    },
    [timerSettings.mcqSeconds, timerSettings.shortAnswerSeconds, timerSettings.trueFalseSeconds]
  );

  // Đặt lại đồng hồ mỗi khi chuyển câu mới hoặc đổi cấu hình thời gian
  useEffect(() => {
    if (phase !== 'PLAYING' || !currentQuestion || !timerSettings.enabled) return;
    setTimeLeftSec(getConfiguredSeconds(currentQuestion));
    setTimerPaused(false);
    timeoutSoundPlayedRef.current = false;
  }, [currentQuestion, getConfiguredSeconds, phase, timerSettings.enabled]);

  // Chỉ chạy khi bật đếm ngược, chưa tạm dừng và chưa chốt đáp án
  useEffect(() => {
    if (phase !== 'PLAYING' || !timerSettings.enabled || timerPaused || lastFeedback) return;
    if (timeLeftSec <= 0) return;

    const timerId = window.setInterval(() => {
      setTimeLeftSec((prev) => {
        if (prev <= 1) {
          if (!timeoutSoundPlayedRef.current) {
            timeoutSoundPlayedRef.current = true;
            playGameSound('wrong', soundEnabled);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [lastFeedback, phase, soundEnabled, timeLeftSec, timerPaused, timerSettings.enabled]);

  const formattedTimeLeft = useMemo(() => {
    const safe = Math.max(0, Math.floor(timeLeftSec));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }, [timeLeftSec]);

  const isTimerExpired = timerSettings.enabled && phase === 'PLAYING' && timeLeftSec <= 0;

  const isAllSubjectsMode = selectedSubjects.length === 0;

  const solvedIdSet = useMemo(() => {
    const merged = new Set<string>(myStats?.answeredCorrectQuestionIds || []);
    sessionSolvedIds.forEach((id) => merged.add(id));
    return merged;
  }, [myStats?.answeredCorrectQuestionIds, sessionSolvedIds]);

  const studentGrade: 10 | 11 | 12 =
    currentUser.grade === 10 || currentUser.grade === 11 ? currentUser.grade : 12;

  const gradeEligiblePool = useMemo(() => {
    if (currentUser.role !== 'student') return sharedPool;
    return sharedPool.filter((q) => isQuestionEligibleForGrade(q, studentGrade));
  }, [sharedPool, currentUser.role, studentGrade]);

  const activePool = useMemo(() => {
    if (isAllSubjectsMode) return gradeEligiblePool;
    const chosen = new Set<GameSubject>(selectedSubjects);
    return gradeEligiblePool.filter((q) => chosen.has(normalizeGameSubject(q.subject)));
  }, [gradeEligiblePool, isAllSubjectsMode, selectedSubjects]);

  const hasUnsolvedInActivePool = useMemo(
    () => activePool.some((q) => !solvedIdSet.has(q.id)),
    [activePool, solvedIdSet]
  );

  const hasUnsolvedOutsideSelection = useMemo(() => {
    if (isAllSubjectsMode) return false;
    return gradeEligiblePool.some((q) => !solvedIdSet.has(q.id));
  }, [isAllSubjectsMode, gradeEligiblePool, solvedIdSet]);

  const selectedSubjectsLabel = useMemo(() => {
    if (isAllSubjectsMode) return `Tất cả ${GAME_SUBJECTS.length} môn học`;
    return selectedSubjects.map((s) => GAME_SUBJECT_SHORT_LABELS[s] || s).join(', ');
  }, [isAllSubjectsMode, selectedSubjects]);

  const resetInputsForQuestion = useCallback(() => {
    setShortInput('');
    setTfChoices({});
    setIsFlashcardFlipped(false);
    setMatchingLinks({});
    setSelectedLeftId(null);
    setSelectedRightId(null);
    setBlankInputs([]);
    setLastFeedback(null);
    feedbackRef.current = null;
  }, []);

  const drawAndShowNextQuestion = useCallback(
    (overrideSolved?: Set<string>) => {
      const activeSolved = overrideSolved || solvedIdSet;
      const next = pickNextRandomQuestion(activePool, activeSolved, lastQuestionIdRef.current);
      if (!next) {
        setCurrentQuestion(null);
        setLastFeedback(null);
        setPhase('ALL_SOLVED');
        playGameSound('finish', soundEnabled);
        return;
      }
      lastQuestionIdRef.current = next.id;
      setCurrentQuestion(next);
      resetInputsForQuestion();
      setPhase('PLAYING');
    },
    [activePool, resetInputsForQuestion, solvedIdSet, soundEnabled]
  );

  const startSession = () => {
    if (activePool.length === 0) return;
    if (!hasUnsolvedInActivePool) {
      setPhase('ALL_SOLVED');
      return;
    }
    setSessionAnswered(0);
    setSessionCorrect(0);
    setSessionStreak(myStats?.currentStreak || 0);
    setSessionBestStreak(myStats?.bestStreak || 0);
    setSessionGameCounted(false);
    playGameSound('start', soundEnabled);
    drawAndShowNextQuestion();
  };

  const finalizeAnswer = useCallback(
    (params: {
      isCorrect: boolean;
      submittedAnswer: string;
    }) => {
      if (phase !== 'PLAYING' || !currentQuestion || feedbackRef.current) return;

      const { isCorrect, submittedAnswer } = params;
      const nextStreak = isCorrect ? sessionStreak + 1 : 0;
      const nextBestStreak = Math.max(sessionBestStreak, nextStreak, myStats?.bestStreak || 0);
      const earnedPoint = isCorrect ? 1 : 0;

      const feedbackObj = {
        submittedAnswer,
        isCorrect,
      };
      feedbackRef.current = feedbackObj;
      setLastFeedback(feedbackObj);

      setSessionAnswered((v) => v + 1);
      if (isCorrect) {
        setSessionCorrect((v) => v + 1);
        setSessionSolvedIds((prev) => {
          const next = new Set(prev);
          next.add(currentQuestion.id);
          return next;
        });
      }
      setSessionStreak(nextStreak);
      setSessionBestStreak(nextBestStreak);

      playGameSound(
        isCorrect ? (nextStreak >= 3 ? 'combo' : 'correct') : 'wrong',
        soundEnabled
      );

      const shouldCountGame = !sessionGameCounted;
      if (shouldCountGame) {
        setSessionGameCounted(true);
      }

      void onRecordAnswer({
        answeredDelta: 1,
        correctDelta: isCorrect ? 1 : 0,
        scoreDelta: earnedPoint,
        currentStreak: nextStreak,
        bestStreak: nextBestStreak,
        gamesPlayedDelta: shouldCountGame ? 1 : 0,
        questionId: currentQuestion.id,
        isCorrect,
      });
    },
    [
      currentQuestion,
      myStats?.bestStreak,
      onRecordAnswer,
      phase,
      sessionBestStreak,
      sessionGameCounted,
      sessionStreak,
      soundEnabled,
    ]
  );

  const handleSubmitMcq = useCallback(
    (optionKey: string) => {
      if (!currentQuestion || feedbackRef.current) return;
      const isMcqLike =
        currentQuestion.type === 'mcq' ||
        (currentQuestion.type === 'listening' &&
          Array.isArray(currentQuestion.options) &&
          currentQuestion.options.length >= 4);
      if (!isMcqLike) return;
      const cleaned = optionKey.trim().toUpperCase();
      const isCorrect = cleaned === currentQuestion.correctAnswer.trim().toUpperCase();
      finalizeAnswer({ isCorrect, submittedAnswer: cleaned });
    },
    [currentQuestion, finalizeAnswer]
  );

  const handleSubmitTrueFalse = useCallback(() => {
    if (!currentQuestion || currentQuestion.type !== 'true_false' || feedbackRef.current) return;
    const items = currentQuestion.tfItems || [];
    if (items.length < 4) return;
    const allPicked = items.every((it) => typeof tfChoices[it.subKey] === 'boolean');
    if (!allPicked) return;

    const allCorrect = items.every((it) => tfChoices[it.subKey] === it.isCorrect);

    const summary = items
      .map((it) => `${it.subKey}) ${tfChoices[it.subKey] ? 'Đúng' : 'Sai'}`)
      .join(' · ');

    finalizeAnswer({
      isCorrect: allCorrect,
      submittedAnswer: summary,
    });
  }, [currentQuestion, finalizeAnswer, tfChoices]);

  const handleSubmitShort = useCallback(() => {
    if (!currentQuestion || feedbackRef.current) return;
    const isShortLike =
      currentQuestion.type === 'short_answer' ||
      (currentQuestion.type === 'listening' &&
        (!Array.isArray(currentQuestion.options) || currentQuestion.options.length < 4));
    if (!isShortLike) return;
    const cleaned = shortInput.trim();
    if (!cleaned) return;
    const isCorrect = isAnswerEquivalent(cleaned, currentQuestion.correctAnswer.trim());
    finalizeAnswer({ isCorrect, submittedAnswer: cleaned });
  }, [currentQuestion, finalizeAnswer, shortInput]);

  const handleFlashcardResult = useCallback(
    (remembered: boolean) => {
      if (!currentQuestion || currentQuestion.type !== 'flashcard' || feedbackRef.current) return;
      finalizeAnswer({
        isCorrect: remembered,
        submittedAnswer: remembered ? 'Đã nhớ' : 'Chưa nhớ',
      });
    },
    [currentQuestion, finalizeAnswer]
  );

  const shuffledMatchingRight = useMemo(() => {
    if (!currentQuestion || currentQuestion.type !== 'matching') return [];
    const pairs = Array.isArray(currentQuestion.matchingPairs) ? currentQuestion.matchingPairs : [];
    return shuffleMatchingRightItems(pairs, currentQuestion.id);
  }, [currentQuestion]);

  const connectMatchingPair = useCallback(
    (leftId: string, rightId: string) => {
      if (feedbackRef.current) return;
      setMatchingLinks((prev) => {
        const next: Record<string, string> = {};
        Object.entries(prev).forEach(([lKey, rVal]) => {
          if (lKey !== leftId && rVal !== rightId) {
            next[lKey] = rVal;
          }
        });
        next[leftId] = rightId;
        return next;
      });
      setSelectedLeftId(null);
      setSelectedRightId(null);
    },
    []
  );

  const handleClickMatchingLeft = useCallback(
    (leftId: string) => {
      if (feedbackRef.current) return;
      if (selectedRightId) {
        connectMatchingPair(leftId, selectedRightId);
        return;
      }
      if (selectedLeftId === leftId) {
        setSelectedLeftId(null);
        return;
      }
      if (matchingLinks[leftId]) {
        setMatchingLinks((prev) => {
          const next = { ...prev };
          delete next[leftId];
          return next;
        });
      }
      setSelectedLeftId(leftId);
    },
    [connectMatchingPair, matchingLinks, selectedLeftId, selectedRightId]
  );

  const handleClickMatchingRight = useCallback(
    (rightId: string) => {
      if (feedbackRef.current) return;
      if (selectedLeftId) {
        connectMatchingPair(selectedLeftId, rightId);
        return;
      }
      if (selectedRightId === rightId) {
        setSelectedRightId(null);
        return;
      }
      const existingLeft = Object.keys(matchingLinks).find((k) => matchingLinks[k] === rightId);
      if (existingLeft) {
        setMatchingLinks((prev) => {
          const next = { ...prev };
          delete next[existingLeft];
          return next;
        });
      }
      setSelectedRightId(rightId);
    },
    [connectMatchingPair, matchingLinks, selectedLeftId, selectedRightId]
  );

  const handleSubmitMatching = useCallback(() => {
    if (!currentQuestion || currentQuestion.type !== 'matching' || feedbackRef.current) return;
    const pairs = currentQuestion.matchingPairs || [];
    if (pairs.length < 2) return;
    const allMatched = pairs.every((p) => Boolean(matchingLinks[p.id]));
    if (!allMatched) return;

    const allCorrect = pairs.every((p) => matchingLinks[p.id] === p.id);
    const summary = pairs
      .map((p, idx) => {
        const rightMeta = shuffledMatchingRight.find((r) => r.id === matchingLinks[p.id]);
        return `${idx + 1}→${rightMeta?.letter || '?'}`;
      })
      .join(' · ');
    finalizeAnswer({ isCorrect: allCorrect, submittedAnswer: summary });
  }, [currentQuestion, finalizeAnswer, matchingLinks, shuffledMatchingRight]);

  const handleSubmitFillBlank = useCallback(() => {
    if (!currentQuestion || currentQuestion.type !== 'fill_blank' || feedbackRef.current) return;
    const expectedList = currentQuestion.blankAnswers || [];
    const { blankCount } = splitFillBlankPrompt(currentQuestion.prompt);
    const count = Math.min(expectedList.length, blankCount);
    if (count < 1) return;
    const values = Array.from({ length: count }, (_, idx) => String(blankInputs[idx] || '').trim());
    if (values.some((v) => !v)) return;
    const allCorrect = values.every((val, idx) => isFillBlankAnswerCorrect(val, expectedList[idx]));
    finalizeAnswer({
      isCorrect: allCorrect,
      submittedAnswer: values.join(' ; '),
    });
  }, [blankInputs, currentQuestion, finalizeAnswer]);

  // Phím tắt A/B/C/D (1-4) cho trắc nghiệm/nghe trắc nghiệm, Space lật thẻ & Enter sang câu mới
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
        drawAndShowNextQuestion();
        return;
      }

      if (isTyping || lastFeedback || !currentQuestion) {
        return;
      }

      if (currentQuestion.type === 'flashcard' && e.code === 'Space') {
        e.preventDefault();
        setIsFlashcardFlipped((prev) => !prev);
        return;
      }

      const isMcqLike =
        currentQuestion.type === 'mcq' ||
        (currentQuestion.type === 'listening' &&
          Array.isArray(currentQuestion.options) &&
          currentQuestion.options.length >= 4);
      if (!isMcqLike) return;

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
        handleSubmitMcq(picked);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentQuestion, drawAndShowNextQuestion, handleSubmitMcq, lastFeedback, phase]);

  // Trạng thái 1: Sảnh luyện tập (2 cột cân đối, không lộ số lượng câu hỏi mỗi môn)
  if (phase === 'READY') {
    if (gradeEligiblePool.length === 0) {
      const hasBankQuestions = sharedPool.length > 0;
      return (
        <div className="max-w-3xl mx-auto p-8 sm:p-10 rounded-3xl border border-dashed border-slate-300 bg-white text-center space-y-4">
          <h3 className="text-lg font-extrabold text-slate-900">
            {hasBankQuestions
              ? `Chưa có câu hỏi phù hợp cho Khối ${studentGrade}`
              : 'Chưa tải được câu hỏi luyện tập'}
          </h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
            {hasBankQuestions
              ? 'Bạn có thể thử tải lại hoặc chuyển sang luyện các môn không phân theo khối.'
              : isAdmin
                ? 'Hãy bấm Tải lại để đồng bộ, hoặc đăng câu hỏi mới vào kho trò chơi.'
                : 'Học sinh không cần tài khoản quản trị để chơi. Hãy bấm Tải lại để đồng bộ câu hỏi từ hệ thống.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {onRetryLoad && (
              <button
                type="button"
                onClick={onRetryLoad}
                className="h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <RotateCcw size={14} />
                <span>Thử tải lại</span>
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={onOpenManageQuestions}
                className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Upload size={14} />
                <span>Tải câu hỏi lên ngay</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    const totalScore = myStats?.totalScore || 0;
    const totalAnswered = myStats?.totalAnswered || 0;
    const totalCorrect = myStats?.totalCorrect || 0;
    const bestStreak = myStats?.bestStreak || 0;

    return (
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Cột chính: Hero sảnh luyện tập */}
          <section className="lg:col-span-7 relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 text-white p-7 sm:p-9 flex flex-col justify-between gap-7">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-[0.06]"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
                backgroundSize: '36px 36px',
              }}
            />
            <div className="relative space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-400">
                  {timerSettings.enabled
                    ? 'Bốc ngẫu nhiên · Đếm ngược tùy chỉnh'
                    : 'Bốc ngẫu nhiên · Không giới hạn thời gian'}
                </span>
                <button
                  type="button"
                  onClick={onToggleSound}
                  title={soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
                  className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  <span className="hidden sm:inline">
                    {soundEnabled ? 'Âm thanh' : 'Tắt tiếng'}
                  </span>
                </button>
              </div>

              <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight text-balance">
                Đấu trường luyện tập đa môn
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed max-w-xl">
                Câu hỏi được chọn ngẫu nhiên từ các môn bạn yêu thích. Làm đúng cộng ngay 1 điểm
                và câu đó sẽ không xuất hiện lại.
              </p>
            </div>

            {/* Tóm tắt môn đang chọn + nút mở Cài đặt môn riêng */}
            <div className="relative pt-5 border-t border-white/10 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs text-slate-400">Môn luyện tập hiện tại</div>
                  <div className="text-sm font-bold text-white leading-snug">
                    {selectedSubjectsLabel}
                  </div>
                  {currentUser.role === 'student' && (
                    <div className="text-[11px] text-slate-400">
                      Toán, Lý, Hóa lọc theo Khối {studentGrade} · các môn còn lại dùng chung mọi khối
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  aria-label="Mở cài đặt môn và đồng hồ đếm ngược"
                  className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <Settings size={14} />
                  <span>Cài đặt</span>
                </button>
              </div>

              {activePool.length === 0 ? (
                <div className="p-4 rounded-2xl bg-white/10 space-y-3">
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                    Các môn bạn chọn hiện chưa sẵn sàng câu hỏi để luyện. Hãy chọn thêm môn khác
                    trong phần cài đặt hoặc chuyển sang luyện tất cả môn.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Settings size={14} />
                      <span>Chọn môn khác</span>
                    </button>
                    <button
                      type="button"
                      onClick={onResetAllSubjects}
                      className="h-10 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold cursor-pointer"
                    >
                      Luyện tất cả môn
                    </button>
                  </div>
                </div>
              ) : !hasUnsolvedInActivePool ? (
                <div className="p-4 rounded-2xl bg-white/10 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <Award size={20} className="text-amber-300 shrink-0" />
                    <div className="text-sm font-bold text-white">
                      Bạn đã hoàn thành toàn bộ câu hỏi trong lựa chọn hiện tại
                    </div>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {hasUnsolvedOutsideSelection
                      ? 'Hãy mở cài đặt để chọn thêm các môn khác hoặc chuyển sang luyện tất cả môn.'
                      : 'Khi giáo viên bổ sung câu hỏi mới, câu mới sẽ tự động xuất hiện.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {hasUnsolvedOutsideSelection && (
                      <button
                        type="button"
                        onClick={onResetAllSubjects}
                        className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Luyện tất cả môn
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="h-10 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Settings size={14} />
                      <span>Cài đặt môn</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={startSession}
                    className="h-12 px-7 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play size={16} />
                    <span>{totalCorrect > 0 ? 'Tiếp tục luyện tập' : 'Bắt đầu luyện tập'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenLeaderboard}
                    className="h-12 px-5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trophy size={15} />
                    <span>Bảng xếp hạng</span>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={onOpenManageQuestions}
                      className="h-12 px-5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Upload size={15} />
                      <span>Quản lý câu hỏi</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Cột phụ: Thành tích cá nhân & Quy tắc chơi */}
          <aside className="lg:col-span-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-slate-900">Thành tích của bạn</h3>
                <p className="text-xs text-slate-500">
                  Mọi điểm số được đồng bộ trực tiếp lên bảng xếp hạng toàn server.
                </p>
              </div>

              <div className="grid grid-cols-3 divide-x divide-slate-200 pt-2 tabular-nums">
                <div className="pr-3 space-y-1">
                  <div className="text-2xl font-mono font-extrabold text-blue-700">
                    {totalScore}
                  </div>
                  <div className="text-xs text-slate-500">Điểm hiện tại</div>
                </div>
                <div className="px-3 space-y-1">
                  <div className="text-2xl font-mono font-extrabold text-slate-900">
                    {totalAnswered}
                  </div>
                  <div className="text-xs text-slate-500">Lượt đã làm</div>
                </div>
                <div className="pl-3 space-y-1">
                  <div className="text-2xl font-mono font-extrabold text-amber-600">
                    {bestStreak}
                  </div>
                  <div className="text-xs text-slate-500">Chuỗi cao nhất</div>
                </div>
              </div>
            </div>

            <div className="pt-5 border-t border-slate-100 space-y-3">
              <h4 className="text-xs font-bold text-slate-900">Quy tắc luyện tập</h4>
              <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-bold text-slate-900 shrink-0">01.</span>
                  <span>Mọi dạng câu hỏi (Trắc nghiệm, Đúng/Sai, Trả lời ngắn, Nối câu, Điền từ, Thẻ ghi nhớ, Bài nghe) đều cộng +1 điểm khi đúng.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-bold text-slate-900 shrink-0">02.</span>
                  <span>Mặc định không đếm giờ (có thể bật trong nút bánh răng cài đặt để tự thao tác) và không công bố đáp án khi sai.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-bold text-slate-900 shrink-0">03.</span>
                  <span>Câu đã làm đúng sẽ được lưu lại và không hiện lại với bạn nữa.</span>
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // Trạng thái 2: Đã hoàn thành toàn bộ câu trong lựa chọn hiện tại
  if (phase === 'ALL_SOLVED') {
    return (
      <div className="max-w-2xl mx-auto py-4">
        <div className="relative overflow-hidden p-8 sm:p-10 rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 text-white text-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage:
                'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
              backgroundSize: '36px 36px',
            }}
          />
          <div className="relative space-y-6">
          <div className="w-14 h-14 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center mx-auto">
            <Trophy size={28} />
          </div>
          <div className="space-y-2">
            <h3 className="text-2xl font-extrabold tracking-tight text-balance">
              {isAllSubjectsMode
                ? 'Chinh phục toàn bộ câu hỏi!'
                : 'Hoàn thành các môn đã chọn!'}
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed max-w-md mx-auto">
              {!isAllSubjectsMode && hasUnsolvedOutsideSelection
                ? `Bạn đã làm đúng hết câu hỏi hiện có của nhóm môn ${selectedSubjectsLabel}. Hãy mở cài đặt để chọn thêm môn khác.`
                : 'Mọi điểm số đã được ghi nhận ngay trên bảng xếp hạng toàn server.'}
            </p>
          </div>
          <div className="grid grid-cols-3 divide-x divide-white/15 py-2 tabular-nums">
            <div className="px-2">
              <div className="text-2xl font-mono font-extrabold text-white">
                {sessionAnswered}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">Phiên này</div>
            </div>
            <div className="px-2">
              <div className="text-2xl font-mono font-extrabold text-emerald-400">
                +{sessionCorrect}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">Điểm cộng</div>
            </div>
            <div className="px-2">
              <div className="text-2xl font-mono font-extrabold text-amber-300">
                {sessionBestStreak}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">Chuỗi cao nhất</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {!isAllSubjectsMode && hasUnsolvedOutsideSelection && (
              <button
                type="button"
                onClick={() => {
                  onResetAllSubjects();
                  setPhase('READY');
                }}
                className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer"
              >
                Luyện tất cả môn
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              className="h-10 px-5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings size={14} />
              <span>Cài đặt môn</span>
            </button>
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="h-10 px-5 rounded-xl border border-white/25 hover:bg-white/10 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trophy size={14} />
              <span>Bảng xếp hạng</span>
            </button>
          </div>
          </div>
        </div>
      </div>
    );
  }

  // Trạng thái 3: Đang chơi (không đếm giờ, không công bố đáp án)
  const isAllTfPicked =
    currentQuestion?.type === 'true_false' &&
    Array.isArray(currentQuestion.tfItems) &&
    currentQuestion.tfItems.every((it) => typeof tfChoices[it.subKey] === 'boolean');

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* HUD gọn phía trên */}
      <div className="px-4 sm:px-6 py-3.5 rounded-2xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 tabular-nums">
        <div className="flex items-center gap-3 sm:gap-4 flex-wrap text-xs">
          {currentQuestion && (
            <span className="font-bold text-white">
              {normalizeGameSubject(currentQuestion.subject)}
            </span>
          )}
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="flex items-center gap-1.5 font-mono font-bold text-amber-300">
            <Zap size={14} />
            {myStats?.totalScore ?? sessionCorrect} điểm
          </span>
          <span className="flex items-center gap-1.5 font-mono font-bold text-emerald-400">
            <Flame size={14} />
            Chuỗi {sessionStreak}
          </span>
          {timerSettings.enabled && (
            <div className="flex items-center gap-1.5 pl-2 border-l border-white/15">
              <span
                className={`inline-flex items-center gap-1.5 font-mono font-bold ${
                  isTimerExpired
                    ? 'text-amber-300'
                    : timeLeftSec <= 15
                      ? 'text-rose-300'
                      : 'text-sky-300'
                }`}
              >
                <Clock size={14} />
                <span>{isTimerExpired ? '00:00 (Hết giờ)' : formattedTimeLeft}</span>
              </span>
              {!lastFeedback && (
                <>
                  <button
                    type="button"
                    onClick={() => setTimerPaused((p) => !p)}
                    title={timerPaused ? 'Tiếp tục đồng hồ' : 'Tạm dừng đồng hồ'}
                    aria-label={timerPaused ? 'Tiếp tục đồng hồ' : 'Tạm dừng đồng hồ'}
                    className="h-7 w-7 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    {timerPaused ? <Play size={12} /> : <Pause size={12} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTimeLeftSec(getConfiguredSeconds(currentQuestion));
                      setTimerPaused(false);
                      timeoutSoundPlayedRef.current = false;
                    }}
                    title="Đặt lại đồng hồ cho câu này"
                    aria-label="Đặt lại đồng hồ cho câu này"
                    className="h-7 w-7 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <RotateCcw size={12} />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleSound}
            className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
            title={soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
          >
            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Cài đặt môn và đồng hồ đếm ngược"
            title="Cài đặt môn và đồng hồ đếm ngược"
            className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <Settings size={14} />
          </button>
          <button
            type="button"
            onClick={() => setPhase('READY')}
            className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
          >
            Về sảnh
          </button>
        </div>
      </div>

      {/* Thẻ câu hỏi */}
      {currentQuestion && (() => {
        const totalConfiguredSec = Math.max(1, getConfiguredSeconds(currentQuestion));
        const timerPct = timerSettings.enabled
          ? Math.max(0, Math.min(100, (timeLeftSec / totalConfiguredSec) * 100))
          : 0;
        const timerBarColor =
          isTimerExpired || timerPct <= 20
            ? 'bg-rose-500'
            : timerPct <= 45
              ? 'bg-amber-500'
              : 'bg-blue-600';

        return (
        <div className="rounded-3xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
          {timerSettings.enabled && (
            <div className="h-1.5 w-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full transition-all duration-700 ease-linear ${timerBarColor}`}
                style={{ width: `${timerPct}%` }}
              />
            </div>
          )}
          <div className="p-6 sm:p-9 space-y-6">
          <div className="flex items-center justify-between gap-3 flex-wrap text-xs text-slate-500 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-slate-900">
                {getGameQuestionTypeLabel(currentQuestion.type)}
              </span>
              {isGradeScopedGameSubject(currentQuestion.subject) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Khối {currentQuestion.grade}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{currentQuestion.topic}</span>
              {currentQuestion.sourceLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{currentQuestion.sourceLabel}</span>
                </>
              )}
            </div>
            <span className="font-mono font-semibold text-emerald-700 tabular-nums">
              +1 điểm khi đúng
            </span>
          </div>

          {/* Dạng đặc biệt: Thẻ ghi nhớ (Flashcard) cho Tiếng Anh & Tiếng Trung */}
          {currentQuestion.type === 'flashcard' ? (
            <div className="space-y-5">
              <div
                className={`rounded-3xl border-2 p-7 sm:p-10 text-center transition-colors min-h-[240px] flex flex-col items-center justify-center gap-4 ${
                  isFlashcardFlipped
                    ? 'bg-emerald-50/50 border-emerald-400'
                    : 'bg-slate-50/70 border-slate-200'
                }`}
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {isFlashcardFlipped ? 'Mặt sau · Nghĩa tiếng Việt' : 'Mặt trước · Từ vựng / Cụm từ'}
                </span>

                <div
                  className={`font-extrabold text-slate-900 leading-snug ${
                    isFlashcardFlipped ? 'text-xl sm:text-2xl' : 'text-3xl sm:text-5xl'
                  }`}
                >
                  {isFlashcardFlipped ? currentQuestion.correctAnswer : currentQuestion.prompt}
                </div>

                {!isFlashcardFlipped && currentQuestion.phonetic && (
                  <div className="text-base sm:text-lg font-mono text-slate-600">
                    {currentQuestion.phonetic}
                  </div>
                )}

                {isFlashcardFlipped && (
                  <div className="space-y-2 max-w-xl">
                    <div className="text-sm text-slate-600 font-semibold">
                      {currentQuestion.prompt}
                      {currentQuestion.phonetic ? ` · ${currentQuestion.phonetic}` : ''}
                    </div>
                    {currentQuestion.explanation && (
                      <p className="text-sm text-slate-700 leading-relaxed pt-2 border-t border-emerald-200/80">
                        {currentQuestion.explanation}
                      </p>
                    )}
                  </div>
                )}

                {currentQuestion.imageUrl && (
                  <ExamImage
                    src={currentQuestion.imageUrl}
                    alt="Hình minh họa thẻ ghi nhớ"
                    className="max-h-52 rounded-2xl border border-slate-200 bg-white object-contain"
                  />
                )}

                {currentQuestion.audioUrl && (
                  <div className="w-full max-w-md pt-2">
                    <GameAudioPlayer
                      key={currentQuestion.id}
                      audioUrl={currentQuestion.audioUrl}
                      audioName={currentQuestion.audioName}
                      compact
                    />
                  </div>
                )}
              </div>

              {!lastFeedback && (
                !isFlashcardFlipped ? (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setIsFlashcardFlipped(true)}
                      className="h-12 px-8 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <RotateCcw size={15} />
                      <span>Lật thẻ xem nghĩa</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleFlashcardResult(false)}
                      className="h-12 px-6 rounded-2xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold text-sm inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <XCircle size={16} />
                      <span>Chưa nhớ (ôn lại)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFlashcardResult(true)}
                      className="h-12 px-7 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <CheckCircle2 size={16} />
                      <span>Đã nhớ (+1 điểm)</span>
                    </button>
                  </div>
                )
              )}
            </div>
          ) : (
            <>
              {/* Bài nghe đặt file nghe nổi bật phía trên nội dung câu hỏi */}
              {currentQuestion.type === 'listening' && currentQuestion.audioUrl && (
                <GameAudioPlayer
                  key={currentQuestion.id}
                  audioUrl={currentQuestion.audioUrl}
                  audioName={currentQuestion.audioName}
                />
              )}

              <div className="text-base sm:text-xl font-semibold text-slate-900 leading-relaxed">
                {currentQuestion.type === 'fill_blank' ? (() => {
                  const { parts, blankCount } = splitFillBlankPrompt(currentQuestion.prompt);
                  const expectedCount = Math.min(
                    blankCount,
                    Array.isArray(currentQuestion.blankAnswers)
                      ? currentQuestion.blankAnswers.length
                      : blankCount
                  );
                  return (
                    <div className="leading-[2.3]">
                      {parts.map((part, idx) => (
                        <React.Fragment key={idx}>
                          {part && <span>{part}</span>}
                          {idx < expectedCount && (
                            <span className="inline-flex items-center align-middle mx-1.5">
                              <input
                                type="text"
                                disabled={Boolean(lastFeedback)}
                                value={blankInputs[idx] || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setBlankInputs((prev) => {
                                    const next = [...prev];
                                    next[idx] = val;
                                    return next;
                                  });
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && idx === expectedCount - 1) {
                                    e.preventDefault();
                                    handleSubmitFillBlank();
                                  }
                                }}
                                placeholder={`(${idx + 1})`}
                                aria-label={`Ô trống ${idx + 1}`}
                                className="w-32 sm:w-40 h-9 px-3 rounded-xl border-2 border-blue-200 bg-blue-50/40 text-sm font-bold text-slate-900 text-center focus:outline-none focus:border-blue-600 focus:bg-white disabled:bg-slate-100 disabled:border-slate-200"
                              />
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  );
                })() : (
                  <MathView math={currentQuestion.prompt} />
                )}
              </div>

              {currentQuestion.type !== 'listening' && currentQuestion.audioUrl && (
                <GameAudioPlayer
                  key={currentQuestion.id}
                  audioUrl={currentQuestion.audioUrl}
                  audioName={currentQuestion.audioName}
                />
              )}

              {currentQuestion.imageUrl && (
                <ExamImage
                  src={currentQuestion.imageUrl}
                  alt="Hình minh họa câu hỏi"
                  className="max-h-72 rounded-2xl border border-slate-200 bg-white object-contain"
                />
              )}

              {/* Dạng 1: Trắc nghiệm A/B/C/D (và Bài nghe dạng trắc nghiệm) */}
              {(currentQuestion.type === 'mcq' ||
                (currentQuestion.type === 'listening' &&
                  Array.isArray(currentQuestion.options) &&
                  currentQuestion.options.length >= 4)) &&
                Array.isArray(currentQuestion.options) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {currentQuestion.options.map((opt) => {
                      const isPicked =
                        lastFeedback?.submittedAnswer.toUpperCase() === opt.key.toUpperCase();

                      let cardCls =
                        'bg-slate-50/50 border-slate-200 text-slate-800 hover:border-blue-500 hover:bg-blue-50/40';
                      let keyCls = 'bg-white border border-slate-200 text-slate-700';

                      if (lastFeedback) {
                        if (isPicked && lastFeedback.isCorrect) {
                          cardCls = 'bg-emerald-50 border-emerald-500 text-emerald-950 font-semibold';
                          keyCls = 'bg-emerald-600 text-white border border-emerald-600';
                        } else if (isPicked && !lastFeedback.isCorrect) {
                          cardCls = 'bg-rose-50 border-rose-400 text-rose-950 font-semibold';
                          keyCls = 'bg-rose-600 text-white border border-rose-600';
                        } else {
                          cardCls = 'bg-slate-50 border-slate-200 text-slate-400';
                          keyCls = 'bg-slate-100 border border-slate-200 text-slate-400';
                        }
                      }

                      return (
                        <button
                          key={opt.key}
                          type="button"
                          disabled={Boolean(lastFeedback)}
                          onClick={() => handleSubmitMcq(opt.key)}
                          className={`min-h-[64px] p-4 rounded-2xl border text-left flex items-start gap-3.5 transition-all duration-150 hover:-translate-y-0.5 disabled:hover:translate-y-0 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${cardCls}`}
                        >
                          <span
                            className={`w-8 h-8 rounded-xl font-mono font-bold text-xs flex items-center justify-center shrink-0 transition-colors ${keyCls}`}
                          >
                            {opt.key}
                          </span>
                          <div className="text-sm sm:text-[15px] flex-1 min-w-0 leading-relaxed space-y-1.5 pt-0.5">
                            {opt.text && <MathView math={opt.text} />}
                            {opt.imageUrl && (
                              <ExamImage
                                src={opt.imageUrl}
                                alt={`Đáp án ${opt.key}`}
                                className="max-h-28 rounded-xl border border-slate-200 bg-white object-contain"
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

              {/* Dạng 2: Đúng / Sai 4 ý a, b, c, d */}
              {currentQuestion.type === 'true_false' && Array.isArray(currentQuestion.tfItems) && (
                <div className="space-y-4">
                  <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 overflow-hidden">
                    {currentQuestion.tfItems.map((item) => {
                      const chosen = tfChoices[item.subKey];
                      const rowEvaluated = lastFeedback !== null;
                      return (
                        <div
                          key={item.subKey}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
                        >
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-800 font-mono font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                              {item.subKey}
                            </span>
                            <div className="text-sm sm:text-[15px] text-slate-900 leading-relaxed space-y-1.5 min-w-0">
                              {item.text && <MathView math={item.text} />}
                              {item.imageUrl && (
                                <ExamImage
                                  src={item.imageUrl}
                                  alt={`Ý ${item.subKey}`}
                                  className="max-h-28 rounded-xl border border-slate-200 bg-white object-contain"
                                />
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 pl-10 sm:pl-0">
                            <button
                              type="button"
                              disabled={rowEvaluated}
                              onClick={() =>
                                setTfChoices((prev) => ({ ...prev, [item.subKey]: true }))
                              }
                              className={`h-9 px-4 rounded-xl border text-xs font-bold transition-colors cursor-pointer disabled:cursor-default ${
                                chosen === true
                                  ? 'bg-blue-600 border-blue-600 text-white'
                                  : 'bg-white border-slate-300 text-slate-700 hover:border-blue-500'
                              }`}
                            >
                              Đúng
                            </button>
                            <button
                              type="button"
                              disabled={rowEvaluated}
                              onClick={() =>
                                setTfChoices((prev) => ({ ...prev, [item.subKey]: false }))
                              }
                              className={`h-9 px-4 rounded-xl border text-xs font-bold transition-colors cursor-pointer disabled:cursor-default ${
                                chosen === false
                                  ? 'bg-slate-900 border-slate-900 text-white'
                                  : 'bg-white border-slate-300 text-slate-700 hover:border-slate-500'
                              }`}
                            >
                              Sai
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {!lastFeedback && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-slate-500">
                        Cần chọn đủ cả 4 ý a, b, c, d và đúng hết cả 4 ý để nhận +1 điểm.
                      </span>
                      <button
                        type="button"
                        disabled={!isAllTfPicked}
                        onClick={handleSubmitTrueFalse}
                        className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer shrink-0 transition-colors"
                      >
                        <Send size={14} />
                        <span>Chốt đáp án</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Dạng 4: Nối câu (ghép cặp cột A ↔ cột B) */}
              {currentQuestion.type === 'matching' &&
                Array.isArray(currentQuestion.matchingPairs) && (() => {
                  const pairs = currentQuestion.matchingPairs;
                  const PAIR_BADGE_STYLES = [
                    'bg-blue-600 text-white border-blue-600',
                    'bg-emerald-600 text-white border-emerald-600',
                    'bg-amber-500 text-slate-950 border-amber-500',
                    'bg-sky-600 text-white border-sky-600',
                    'bg-rose-600 text-white border-rose-600',
                    'bg-teal-600 text-white border-teal-600',
                    'bg-orange-500 text-white border-orange-500',
                    'bg-slate-800 text-white border-slate-800',
                  ];
                  const PAIR_CARD_STYLES = [
                    'bg-blue-50/70 border-blue-400',
                    'bg-emerald-50/70 border-emerald-400',
                    'bg-amber-50/70 border-amber-400',
                    'bg-sky-50/70 border-sky-400',
                    'bg-rose-50/70 border-rose-400',
                    'bg-teal-50/70 border-teal-400',
                    'bg-orange-50/70 border-orange-400',
                    'bg-slate-100 border-slate-500',
                  ];
                  const allMatched = pairs.every((p) => Boolean(matchingLinks[p.id]));

                  return (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Cột A */}
                        <div className="space-y-2.5">
                          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Cột A
                          </div>
                          {pairs.map((pair, idx) => {
                            const linkedRightId = matchingLinks[pair.id];
                            const linkedRight = linkedRightId
                              ? shuffledMatchingRight.find((r) => r.id === linkedRightId)
                              : null;
                            const isSelected = selectedLeftId === pair.id;
                            const cardTone = linkedRight
                              ? PAIR_CARD_STYLES[idx % PAIR_CARD_STYLES.length]
                              : isSelected
                                ? 'bg-blue-50 border-blue-600 ring-2 ring-blue-100'
                                : 'bg-white border-slate-200 hover:border-blue-400';
                            const badgeTone = linkedRight
                              ? PAIR_BADGE_STYLES[idx % PAIR_BADGE_STYLES.length]
                              : isSelected
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-slate-100 text-slate-700 border-slate-200';
                            return (
                              <button
                                key={pair.id}
                                type="button"
                                disabled={Boolean(lastFeedback)}
                                onClick={() => handleClickMatchingLeft(pair.id)}
                                className={`w-full p-3.5 rounded-2xl border text-left flex items-center gap-3 transition-all cursor-pointer disabled:cursor-default ${cardTone}`}
                              >
                                <span
                                  className={`w-7 h-7 rounded-lg border font-mono font-bold text-xs flex items-center justify-center shrink-0 ${badgeTone}`}
                                >
                                  {idx + 1}
                                </span>
                                <span className="text-sm font-medium text-slate-900 flex-1 min-w-0 leading-snug">
                                  <MathView math={pair.left} />
                                </span>
                                {linkedRight && (
                                  <span
                                    className={`px-2 py-0.5 rounded-md font-mono font-bold text-[11px] shrink-0 ${
                                      PAIR_BADGE_STYLES[idx % PAIR_BADGE_STYLES.length]
                                    }`}
                                  >
                                    {linkedRight.letter}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* Cột B (đã xáo trộn) */}
                        <div className="space-y-2.5">
                          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Cột B
                          </div>
                          {shuffledMatchingRight.map((rightItem) => {
                            const matchedLeftIdx = pairs.findIndex(
                              (p) => matchingLinks[p.id] === rightItem.id
                            );
                            const isMatched = matchedLeftIdx >= 0;
                            const isSelected = selectedRightId === rightItem.id;
                            const cardTone = isMatched
                              ? PAIR_CARD_STYLES[matchedLeftIdx % PAIR_CARD_STYLES.length]
                              : isSelected
                                ? 'bg-blue-50 border-blue-600 ring-2 ring-blue-100'
                                : 'bg-white border-slate-200 hover:border-blue-400';
                            const badgeTone = isMatched
                              ? PAIR_BADGE_STYLES[matchedLeftIdx % PAIR_BADGE_STYLES.length]
                              : isSelected
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-slate-100 text-slate-700 border-slate-200';
                            return (
                              <button
                                key={rightItem.id}
                                type="button"
                                disabled={Boolean(lastFeedback)}
                                onClick={() => handleClickMatchingRight(rightItem.id)}
                                className={`w-full p-3.5 rounded-2xl border text-left flex items-center gap-3 transition-all cursor-pointer disabled:cursor-default ${cardTone}`}
                              >
                                <span
                                  className={`w-7 h-7 rounded-lg border font-mono font-bold text-xs flex items-center justify-center shrink-0 ${badgeTone}`}
                                >
                                  {rightItem.letter}
                                </span>
                                <span className="text-sm font-medium text-slate-900 flex-1 min-w-0 leading-snug">
                                  <MathView math={rightItem.text} />
                                </span>
                                {isMatched && (
                                  <span
                                    className={`px-2 py-0.5 rounded-md font-mono font-bold text-[11px] shrink-0 ${
                                      PAIR_BADGE_STYLES[matchedLeftIdx % PAIR_BADGE_STYLES.length]
                                    }`}
                                  >
                                    {matchedLeftIdx + 1}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {!lastFeedback && (
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="flex items-center gap-3 text-xs text-slate-500">
                            <span>Bấm 1 mục ở cột A rồi bấm mục tương ứng ở cột B để ghép cặp.</span>
                            {Object.keys(matchingLinks).length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMatchingLinks({});
                                  setSelectedLeftId(null);
                                  setSelectedRightId(null);
                                }}
                                className="text-slate-700 hover:underline font-semibold cursor-pointer whitespace-nowrap"
                              >
                                Bỏ ghép hết
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={!allMatched}
                            onClick={handleSubmitMatching}
                            className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer shrink-0 transition-colors"
                          >
                            <Send size={14} />
                            <span>Chốt đáp án</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

              {/* Dạng 5: Nút chốt cho Điền từ vào chỗ trống */}
              {currentQuestion.type === 'fill_blank' && !lastFeedback && (() => {
                const { blankCount } = splitFillBlankPrompt(currentQuestion.prompt);
                const expectedCount = Math.min(
                  blankCount,
                  Array.isArray(currentQuestion.blankAnswers)
                    ? currentQuestion.blankAnswers.length
                    : blankCount
                );
                const allFilled =
                  expectedCount > 0 &&
                  Array.from({ length: expectedCount }, (_, idx) =>
                    String(blankInputs[idx] || '').trim()
                  ).every(Boolean);
                return (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-xs text-slate-500">
                      Điền đầy đủ cả {expectedCount} ô trống để nhận +1 điểm.
                    </span>
                    <button
                      type="button"
                      disabled={!allFilled}
                      onClick={handleSubmitFillBlank}
                      className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer shrink-0 transition-colors"
                    >
                      <Send size={14} />
                      <span>Chốt đáp án</span>
                    </button>
                  </div>
                );
              })()}

              {/* Dạng 3: Trả lời ngắn (và Bài nghe dạng điền đáp án) */}
              {(currentQuestion.type === 'short_answer' ||
                (currentQuestion.type === 'listening' &&
                  (!Array.isArray(currentQuestion.options) ||
                    currentQuestion.options.length < 4))) && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmitShort();
                  }}
                  className="flex flex-col sm:flex-row gap-3"
                >
                  <input
                    type="text"
                    disabled={Boolean(lastFeedback)}
                    value={lastFeedback ? lastFeedback.submittedAnswer : shortInput}
                    onChange={(e) => setShortInput(e.target.value)}
                    placeholder={
                      currentQuestion.type === 'listening'
                        ? 'Nhập đáp án bạn nghe được...'
                        : 'Nhập đáp án ngắn (VD: 12, -3.5, 3/4)...'
                    }
                    className="flex-1 h-12 px-4 rounded-2xl border border-slate-300 bg-white font-mono font-bold text-sm text-slate-900 focus:outline-none focus:border-blue-600 disabled:bg-slate-50"
                  />
                  <button
                    type="submit"
                    disabled={Boolean(lastFeedback) || !shortInput.trim()}
                    className="h-12 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 transition-colors"
                  >
                    <Send size={14} />
                    <span>Chốt đáp án</span>
                  </button>
                </form>
              )}
            </>
          )}

          {/* Phản hồi ngay sau khi trả lời (không công bố đáp án hay lời giải cho quiz) */}
          {lastFeedback && (
            <div
              className={`p-5 rounded-2xl border ${
                lastFeedback.isCorrect
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 font-extrabold text-sm">
                    {lastFeedback.isCorrect ? (
                      <>
                        <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                        <span>
                          {currentQuestion.type === 'flashcard'
                            ? 'Đã ghi nhớ! +1 điểm'
                            : 'Chính xác! +1 điểm'}
                        </span>
                      </>
                    ) : (
                      <>
                        <XCircle size={18} className="text-rose-600 shrink-0" />
                        <span>
                          {currentQuestion.type === 'flashcard'
                            ? 'Sẽ nhắc ôn lại sau · +0 điểm'
                            : 'Chưa đúng · +0 điểm'}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-xs text-slate-700 pl-6">
                    {lastFeedback.isCorrect
                      ? currentQuestion.type === 'flashcard'
                        ? 'Thẻ này đã được ghi nhận hoàn thành và sẽ không hiện lại với bạn.'
                        : 'Câu này đã được ghi nhận hoàn thành và sẽ không hiện lại với bạn.'
                      : currentQuestion.type === 'flashcard'
                        ? 'Thẻ này sẽ xuất hiện ngẫu nhiên lại để bạn ôn tập cho đến khi nhớ.'
                        : 'Hệ thống không công bố đáp án. Câu này sẽ xuất hiện ngẫu nhiên lại để bạn thử lại sau.'}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => drawAndShowNextQuestion()}
                  className="h-10 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  <span>{currentQuestion.type === 'flashcard' ? 'Thẻ / Câu tiếp theo' : 'Câu tiếp theo'}</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}
          </div>
        </div>
        );
      })()}
    </div>
  );
};

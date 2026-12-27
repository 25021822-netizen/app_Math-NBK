import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GAME_TIME_BY_TYPE,
  GamePlayerStats,
  GameQuestion,
  UserProfile,
} from '../../types/math';
import { isAnswerEquivalent } from '../../lib/scoringEngine';
import { MathView } from '../MathView';
import { ExamImage } from '../common/ExamImage';
import { playGameSound } from './gameSound';
import {
  formatTrueFalseReadable,
  getGameQuestionTimeLimit,
  getGameQuestionTypeLabel,
  pickNextRandomQuestion,
} from './gamePool';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Flame,
  Play,
  Send,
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

const SOUND_STORAGE_KEY = 'math_liki_game_sound';

function formatCountdown(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const GamePlayPanel: React.FC<GamePlayPanelProps> = ({
  sharedPool,
  myStats,
  isTeacherOrAdmin,
  onRecordAnswer,
  onOpenLeaderboard,
  onOpenManageQuestions,
}) => {
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SOUND_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });

  // Giữ thêm set cục bộ trong phiên để câu vừa làm đúng lập tức không lặp lại trước khi sync xong
  const [sessionSolvedIds, setSessionSolvedIds] = useState<Set<string>>(() => new Set());
  const [phase, setPhase] = useState<PlayPhase>('READY');
  const [currentQuestion, setCurrentQuestion] = useState<GameQuestion | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(GAME_TIME_BY_TYPE.mcq);

  const [sessionAnswered, setSessionAnswered] = useState<number>(0);
  const [sessionCorrect, setSessionCorrect] = useState<number>(0);
  const [sessionStreak, setSessionStreak] = useState<number>(0);
  const [sessionBestStreak, setSessionBestStreak] = useState<number>(0);
  const [sessionGameCounted, setSessionGameCounted] = useState<boolean>(false);

  // State câu trả lời hiện tại
  const [shortInput, setShortInput] = useState<string>('');
  const [tfChoices, setTfChoices] = useState<Partial<Record<'a' | 'b' | 'c' | 'd', boolean>>>({});

  const [lastFeedback, setLastFeedback] = useState<{
    submittedAnswer: string;
    isCorrect: boolean;
    isTimeout: boolean;
    correctAnswerLabel: string;
    explanation?: string;
    tfResults?: Record<'a' | 'b' | 'c' | 'd', boolean>;
  } | null>(null);

  const lastQuestionIdRef = useRef<string | null>(null);
  const feedbackRef = useRef(lastFeedback);
  feedbackRef.current = lastFeedback;
  const timeoutHandledRef = useRef<boolean>(false);

  const solvedIdSet = useMemo(() => {
    const merged = new Set<string>(myStats?.answeredCorrectQuestionIds || []);
    sessionSolvedIds.forEach((id) => merged.add(id));
    return merged;
  }, [myStats?.answeredCorrectQuestionIds, sessionSolvedIds]);

  const poolIdSet = useMemo(() => new Set(sharedPool.map((q) => q.id)), [sharedPool]);

  const solvedInPoolCount = useMemo(() => {
    let count = 0;
    poolIdSet.forEach((id) => {
      if (solvedIdSet.has(id)) count += 1;
    });
    return count;
  }, [poolIdSet, solvedIdSet]);

  const remainingCount = Math.max(0, sharedPool.length - solvedInPoolCount);
  const completionPercent =
    sharedPool.length > 0 ? Math.round((solvedInPoolCount / sharedPool.length) * 100) : 0;

  const typeCounts = useMemo(() => {
    const counts = { mcq: 0, true_false: 0, short_answer: 0 };
    sharedPool.forEach((q) => {
      if (q.type === 'true_false') counts.true_false += 1;
      else if (q.type === 'short_answer') counts.short_answer += 1;
      else counts.mcq += 1;
    });
    return counts;
  }, [sharedPool]);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SOUND_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const resetInputsForQuestion = useCallback((q: GameQuestion) => {
    setShortInput('');
    setTfChoices({});
    setLastFeedback(null);
    feedbackRef.current = null;
    timeoutHandledRef.current = false;
    setTimeLeft(getGameQuestionTimeLimit(q.type));
  }, []);

  const drawAndShowNextQuestion = useCallback(
    (overrideSolved?: Set<string>) => {
      const activeSolved = overrideSolved || solvedIdSet;
      const next = pickNextRandomQuestion(sharedPool, activeSolved, lastQuestionIdRef.current);
      if (!next) {
        setCurrentQuestion(null);
        setLastFeedback(null);
        setPhase('ALL_SOLVED');
        playGameSound('finish', soundEnabled);
        return;
      }
      lastQuestionIdRef.current = next.id;
      setCurrentQuestion(next);
      resetInputsForQuestion(next);
      setPhase('PLAYING');
    },
    [resetInputsForQuestion, sharedPool, solvedIdSet, soundEnabled]
  );

  const startSession = () => {
    if (sharedPool.length === 0) return;
    if (remainingCount === 0) {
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
      isTimeout: boolean;
      submittedAnswer: string;
      tfResults?: Record<'a' | 'b' | 'c' | 'd', boolean>;
    }) => {
      if (phase !== 'PLAYING' || !currentQuestion || feedbackRef.current) return;

      const { isCorrect, isTimeout, submittedAnswer, tfResults } = params;
      const nextStreak = isCorrect ? sessionStreak + 1 : 0;
      const nextBestStreak = Math.max(sessionBestStreak, nextStreak, myStats?.bestStreak || 0);
      const earnedPoint = isCorrect ? 1 : 0;

      const correctAnswerLabel =
        currentQuestion.type === 'true_false'
          ? formatTrueFalseReadable(currentQuestion.tfItems, currentQuestion.correctAnswer)
          : currentQuestion.correctAnswer;

      const feedbackObj = {
        submittedAnswer,
        isCorrect,
        isTimeout,
        correctAnswerLabel,
        explanation: currentQuestion.explanation,
        tfResults,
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

  // Đếm ngược cố định theo dạng câu hỏi (90s / 180s / 180s)
  useEffect(() => {
    if (phase !== 'PLAYING' || !currentQuestion || lastFeedback) return;
    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          if (!timeoutHandledRef.current && !feedbackRef.current) {
            timeoutHandledRef.current = true;
            finalizeAnswer({
              isCorrect: false,
              isTimeout: true,
              submittedAnswer: 'Hết giờ',
            });
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, currentQuestion, lastFeedback, finalizeAnswer]);

  const handleSubmitMcq = useCallback(
    (optionKey: string) => {
      if (!currentQuestion || currentQuestion.type !== 'mcq' || feedbackRef.current) return;
      const cleaned = optionKey.trim().toUpperCase();
      const isCorrect = cleaned === currentQuestion.correctAnswer.trim().toUpperCase();
      finalizeAnswer({ isCorrect, isTimeout: false, submittedAnswer: cleaned });
    },
    [currentQuestion, finalizeAnswer]
  );

  const handleSubmitTrueFalse = useCallback(() => {
    if (!currentQuestion || currentQuestion.type !== 'true_false' || feedbackRef.current) return;
    const items = currentQuestion.tfItems || [];
    if (items.length < 4) return;
    const allPicked = items.every((it) => typeof tfChoices[it.subKey] === 'boolean');
    if (!allPicked) return;

    const tfResults = {} as Record<'a' | 'b' | 'c' | 'd', boolean>;
    let allCorrect = true;
    items.forEach((it) => {
      const ok = tfChoices[it.subKey] === it.isCorrect;
      tfResults[it.subKey] = ok;
      if (!ok) allCorrect = false;
    });

    const summary = items
      .map((it) => `${it.subKey}) ${tfChoices[it.subKey] ? 'Đúng' : 'Sai'}`)
      .join(' · ');

    finalizeAnswer({
      isCorrect: allCorrect,
      isTimeout: false,
      submittedAnswer: summary,
      tfResults,
    });
  }, [currentQuestion, finalizeAnswer, tfChoices]);

  const handleSubmitShort = useCallback(() => {
    if (!currentQuestion || currentQuestion.type !== 'short_answer' || feedbackRef.current) return;
    const cleaned = shortInput.trim();
    if (!cleaned) return;
    const isCorrect = isAnswerEquivalent(cleaned, currentQuestion.correctAnswer.trim());
    finalizeAnswer({ isCorrect, isTimeout: false, submittedAnswer: cleaned });
  }, [currentQuestion, finalizeAnswer, shortInput]);

  // Phím tắt A/B/C/D (1-4) cho trắc nghiệm & Enter để sang câu ngẫu nhiên tiếp theo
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
        handleSubmitMcq(picked);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentQuestion, drawAndShowNextQuestion, handleSubmitMcq, lastFeedback, phase]);

  // Trạng thái 1: Màn hình bắt đầu (duy nhất 1 chế độ cố định)
  if (phase === 'READY') {
    if (sharedPool.length === 0) {
      return (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-3">
          <h4 className="text-sm font-bold text-slate-900">
            Kho đề chung hiện chưa có câu hỏi phù hợp
          </h4>
          <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
            {isTeacherOrAdmin
              ? 'Hãy tải lên câu hỏi trò chơi hoặc xuất bản đề thi (Trắc nghiệm, Đúng/Sai, Trả lời ngắn) để học sinh bắt đầu làm bài ngay.'
              : 'Giáo viên chưa mở câu hỏi nào trong kho đề chung. Vui lòng quay lại sau.'}
          </p>
          {isTeacherOrAdmin && (
            <button
              type="button"
              onClick={onOpenManageQuestions}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload size={14} />
              <span>Tải câu hỏi lên ngay</span>
            </button>
          )}
        </div>
      );
    }

    if (remainingCount === 0) {
      return (
        <div className="max-w-2xl mx-auto py-4">
          <div className="p-7 sm:p-9 rounded-2xl bg-slate-900 text-white text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center mx-auto">
              <Award size={28} />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-2xl font-extrabold tracking-tight">
                Chinh phục toàn bộ kho đề chung
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed tabular-nums">
                Bạn đã làm đúng toàn bộ {sharedPool.length}/{sharedPool.length} câu trong kho đề chung!
                Khi giáo viên bổ sung câu hỏi hoặc đề mới, câu mới sẽ tự động xuất hiện.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onOpenLeaderboard}
                className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs inline-flex items-center gap-2 cursor-pointer"
              >
                <Trophy size={14} />
                <span>Xem bảng xếp hạng</span>
              </button>
              {isTeacherOrAdmin && (
                <button
                  type="button"
                  onClick={onOpenManageQuestions}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer"
                >
                  <Upload size={14} />
                  <span>Thêm câu hỏi mới</span>
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="p-6 sm:p-8 rounded-2xl bg-slate-900 text-white space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                Đấu Trường Câu Hỏi Ngẫu Nhiên
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl">
                Bốc ngẫu nhiên hoàn toàn từ kho đề chung không theo quy luật. Làm đúng câu nào
                cộng ngay 1 điểm bất kể dạng câu hỏi và câu đó sẽ không hiện lại nữa.
              </p>
            </div>
            <button
              type="button"
              onClick={toggleSound}
              title={soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
              className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{soundEnabled ? 'Âm thanh' : 'Tắt tiếng'}</span>
            </button>
          </div>

          {/* Thời gian cài sẵn theo dạng câu hỏi */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
            <div className="p-4 rounded-xl bg-white/10 space-y-1">
              <div className="text-xs text-slate-300">Trắc nghiệm</div>
              <div className="text-xl font-mono font-extrabold text-sky-300">
                {GAME_TIME_BY_TYPE.mcq} giây
              </div>
              <div className="text-[11px] text-slate-400">
                {typeCounts.mcq} câu · +1 điểm khi đúng
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white/10 space-y-1">
              <div className="text-xs text-slate-300">Đúng / Sai (4 ý)</div>
              <div className="text-xl font-mono font-extrabold text-amber-300">
                {GAME_TIME_BY_TYPE.true_false} giây
              </div>
              <div className="text-[11px] text-slate-400">
                {typeCounts.true_false} câu · +1 điểm khi đúng cả 4 ý
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white/10 space-y-1">
              <div className="text-xs text-slate-300">Trả lời ngắn</div>
              <div className="text-xl font-mono font-extrabold text-emerald-300">
                {GAME_TIME_BY_TYPE.short_answer} giây
              </div>
              <div className="text-[11px] text-slate-400">
                {typeCounts.short_answer} câu · +1 điểm khi đúng
              </div>
            </div>
          </div>

          {/* Tiến độ cá nhân trong kho đề chung */}
          <div className="space-y-2 tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300">
                Đã làm đúng:{' '}
                <strong className="text-white font-mono">
                  {solvedInPoolCount} / {sharedPool.length}
                </strong>{' '}
                câu ({completionPercent}%)
              </span>
              <span className="text-amber-300 font-semibold">
                Còn {remainingCount} câu chưa làm đúng
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, completionPercent))}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="text-xs text-slate-300 tabular-nums">
              Điểm hiện tại:{' '}
              <strong className="text-white font-mono">{myStats?.totalScore || 0} điểm</strong>
              {' · '}Tổng câu đã làm:{' '}
              <strong className="text-white font-mono">{myStats?.totalAnswered || 0} câu</strong>
            </div>
            <button
              type="button"
              onClick={startSession}
              className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center gap-2 shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play size={16} />
              <span>{solvedInPoolCount > 0 ? 'Tiếp tục làm bài' : 'Bắt đầu ngay'}</span>
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 text-center">
          Câu làm sai hoặc hết giờ vẫn sẽ xuất hiện ngẫu nhiên lại để bạn luyện đến khi đúng.
          {' · '}Mẹo phím tắt trắc nghiệm: A/B/C/D hoặc 1/2/3/4 · Enter để sang câu mới.
        </p>
      </div>
    );
  }

  // Trạng thái 2: Đã làm đúng toàn bộ kho đề chung
  if (phase === 'ALL_SOLVED') {
    return (
      <div className="max-w-2xl mx-auto py-4">
        <div className="p-7 sm:p-9 rounded-2xl bg-slate-900 text-white text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center mx-auto">
            <Trophy size={28} />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-2xl font-extrabold tracking-tight">
              Hoàn thành toàn bộ kho đề chung!
            </h3>
            <p className="text-sm text-slate-300 tabular-nums">
              Bạn đã làm đúng toàn bộ {sharedPool.length}/{sharedPool.length} câu hỏi.
              Mọi điểm số đã được ghi nhận ngay trên bảng xếp hạng toàn server.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3 pt-1 tabular-nums">
            <div className="p-3 rounded-xl bg-white/10">
              <div className="text-xs text-slate-300">Phiên này</div>
              <div className="text-xl font-mono font-extrabold text-white mt-0.5">
                {sessionAnswered}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/10">
              <div className="text-xs text-slate-300">Điểm cộng</div>
              <div className="text-xl font-mono font-extrabold text-emerald-400 mt-0.5">
                +{sessionCorrect}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/10">
              <div className="text-xs text-slate-300">Chuỗi cao nhất</div>
              <div className="text-xl font-mono font-extrabold text-amber-300 mt-0.5">
                {sessionBestStreak}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs inline-flex items-center gap-2 cursor-pointer"
            >
              <Trophy size={14} />
              <span>Xem bảng xếp hạng</span>
            </button>
            <button
              type="button"
              onClick={() => setPhase('READY')}
              className="px-4 py-2.5 rounded-xl border border-white/25 hover:bg-white/10 text-white font-semibold text-xs cursor-pointer"
            >
              Về tổng quan
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Trạng thái 3: Đang chơi
  const currentLimit = currentQuestion ? getGameQuestionTimeLimit(currentQuestion.type) : 90;
  const progressPct = Math.max(0, Math.min(100, (timeLeft / currentLimit) * 100));
  const isAllTfPicked =
    currentQuestion?.type === 'true_false' &&
    Array.isArray(currentQuestion.tfItems) &&
    currentQuestion.tfItems.every((it) => typeof tfChoices[it.subKey] === 'boolean');

  return (
    <div className="space-y-4">
      {/* HUD gọn phía trên */}
      <div className="p-3.5 sm:px-5 rounded-2xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 tabular-nums">
        <div className="flex items-center gap-3 sm:gap-4 flex-wrap text-xs">
          {currentQuestion && (
            <span className="font-bold text-white">
              {getGameQuestionTypeLabel(currentQuestion.type)} · {currentLimit}s
            </span>
          )}
          <span className="text-slate-500">·</span>
          <span
            className={`flex items-center gap-1.5 font-mono font-extrabold text-sm ${
              timeLeft <= 10 ? 'text-rose-400' : timeLeft <= 20 ? 'text-amber-300' : 'text-sky-300'
            }`}
          >
            <Clock size={14} />
            {formatCountdown(timeLeft)}
          </span>
          <span className="text-slate-500">·</span>
          <span className="flex items-center gap-1.5 font-mono font-bold text-amber-300">
            <Zap size={14} />
            {myStats?.totalScore ?? sessionCorrect} điểm
          </span>
          <span className="flex items-center gap-1.5 font-mono font-bold text-emerald-400">
            <Flame size={14} />
            Chuỗi {sessionStreak}
          </span>
          <span className="text-slate-300 hidden sm:inline">
            Đã chinh phục: <strong className="text-white font-mono">{solvedInPoolCount}/{sharedPool.length}</strong>
          </span>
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
            onClick={() => setPhase('READY')}
            className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Về tổng quan
          </button>
        </div>
      </div>

      {/* Thanh thời gian câu hỏi hiện tại */}
      <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
        <div
          className={`h-full transition-all duration-500 ${
            timeLeft <= 10 ? 'bg-rose-500' : timeLeft <= 20 ? 'bg-amber-500' : 'bg-blue-600'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Thẻ câu hỏi */}
      {currentQuestion && (
        <div className="p-5 sm:p-7 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-slate-500">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-slate-800">Khối {currentQuestion.grade}</span>
              <span aria-hidden="true">·</span>
              <span>{currentQuestion.subject || 'Toán Học'}</span>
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

          <div className="text-base sm:text-lg font-semibold text-slate-900 leading-relaxed">
            <MathView math={currentQuestion.prompt} />
          </div>

          {currentQuestion.imageUrl && (
            <ExamImage
              src={currentQuestion.imageUrl}
              alt="Hình minh họa câu hỏi"
              className="max-h-64 rounded-xl border border-slate-200 bg-white object-contain"
            />
          )}

          {/* Dạng 1: Trắc nghiệm A/B/C/D (90s) */}
          {currentQuestion.type === 'mcq' && Array.isArray(currentQuestion.options) && (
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
                    onClick={() => handleSubmitMcq(opt.key)}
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
          )}

          {/* Dạng 2: Đúng / Sai 4 ý a, b, c, d (180s) */}
          {currentQuestion.type === 'true_false' && Array.isArray(currentQuestion.tfItems) && (
            <div className="space-y-3">
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 overflow-hidden">
                {currentQuestion.tfItems.map((item) => {
                  const chosen = tfChoices[item.subKey];
                  const rowEvaluated = lastFeedback !== null;
                  const rowOk = rowEvaluated && lastFeedback.tfResults?.[item.subKey] === true;
                  const rowWrong = rowEvaluated && !rowOk;
                  return (
                    <div
                      key={item.subKey}
                      className={`p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        rowOk ? 'bg-emerald-50/70' : rowWrong ? 'bg-rose-50/70' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <span className="w-6 h-6 rounded-md bg-slate-100 text-slate-700 font-mono font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                          {item.subKey}
                        </span>
                        <div className="text-sm text-slate-900 leading-relaxed space-y-1.5 min-w-0">
                          {item.text && <MathView math={item.text} />}
                          {item.imageUrl && (
                            <ExamImage
                              src={item.imageUrl}
                              alt={`Ý ${item.subKey}`}
                              className="max-h-24 rounded-lg border border-slate-200 bg-white object-contain"
                            />
                          )}
                          {rowEvaluated && (
                            <div className="text-xs font-semibold text-slate-600">
                              Đáp án chuẩn:{' '}
                              <span
                                className={item.isCorrect ? 'text-emerald-700' : 'text-rose-700'}
                              >
                                {item.isCorrect ? 'Đúng' : 'Sai'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pl-9 sm:pl-0">
                        <button
                          type="button"
                          disabled={rowEvaluated}
                          onClick={() =>
                            setTfChoices((prev) => ({ ...prev, [item.subKey]: true }))
                          }
                          className={`h-9 px-3.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer disabled:cursor-default ${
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
                          className={`h-9 px-3.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer disabled:cursor-default ${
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">
                    Cần chọn đủ cả 4 ý a, b, c, d và đúng hết cả 4 ý để nhận +1 điểm.
                  </span>
                  <button
                    type="button"
                    disabled={!isAllTfPicked}
                    onClick={handleSubmitTrueFalse}
                    className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Send size={14} />
                    <span>Chốt đáp án</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Dạng 3: Trả lời ngắn (180s) */}
          {currentQuestion.type === 'short_answer' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmitShort();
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

          {/* Phản hồi ngay sau khi trả lời hoặc hết giờ */}
          {lastFeedback && (
            <div
              className={`p-4 rounded-xl border space-y-2.5 ${
                lastFeedback.isCorrect
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 font-bold text-sm">
                    {lastFeedback.isCorrect ? (
                      <>
                        <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                        <span>Chính xác! +1 điểm</span>
                      </>
                    ) : (
                      <>
                        <XCircle size={18} className="text-rose-600 shrink-0" />
                        <span>
                          {lastFeedback.isTimeout ? 'Hết thời gian! +0 điểm' : 'Chưa đúng · +0 điểm'}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-xs text-slate-700 pl-6">
                    {lastFeedback.isCorrect ? (
                      'Câu này đã được đánh dấu hoàn thành và sẽ không hiện lại với bạn.'
                    ) : (
                      <>
                        Đáp án chuẩn:{' '}
                        <strong className="font-mono text-slate-900">
                          {lastFeedback.correctAnswerLabel}
                        </strong>
                        {' · '}Câu này vẫn sẽ xuất hiện ngẫu nhiên lại để bạn luyện tiếp.
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => drawAndShowNextQuestion()}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <span>
                    {remainingCount === 0
                      ? 'Hoàn tất chinh phục kho đề'
                      : 'Câu ngẫu nhiên tiếp theo'}
                  </span>
                  <ArrowRight size={13} />
                </button>
              </div>

              {lastFeedback.explanation && (
                <div className="text-xs leading-relaxed pt-2 border-t border-black/10 text-slate-800">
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

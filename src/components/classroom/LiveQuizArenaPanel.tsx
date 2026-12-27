import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Exam,
  LiveQuizParticipant,
  LiveQuizSession,
  LiveQuizTimeByType,
  Question,
  QuestionPart2TrueFalseItem,
  UserRole,
} from '../../types/math';
import { gradePart2TrueFalse, isAnswerEquivalent } from '../../lib/scoringEngine';
import { dbFetchLiveQuizzes } from '../../services/dbSyncService';
import { MathView } from '../MathView';
import { ExamImage } from '../common/ExamImage';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Flame,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  SkipForward,
  Trash2,
  Trophy,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';

interface LiveQuizArenaPanelProps {
  classId: string;
  className: string;
  userRole: UserRole;
  currentUserId: string;
  currentUserName: string;
  examsList: Exam[];
  liveQuizzes: LiveQuizSession[];
  onSaveLiveQuiz?: (quiz: LiveQuizSession) => Promise<boolean> | void;
  onSubmitLiveQuizAnswer?: (payload: {
    quizId: string;
    studentId: string;
    studentName: string;
    questionIndex: number;
    answer: string;
    isCorrect: boolean;
    scoreDelta: number;
  }) => Promise<boolean> | void;
  onDeleteLiveQuiz?: (quizId: string) => Promise<boolean> | void;
}

interface LiveQuestionOption {
  key: string;
  text?: string;
  latex?: string;
  imageUrl?: string;
}

type TrueFalseKey = 'a' | 'b' | 'c' | 'd';
type TrueFalseSelectionMap = Partial<Record<TrueFalseKey, boolean>>;

const TF_KEYS: TrueFalseKey[] = ['a', 'b', 'c', 'd'];

function getLegacyOptions(q: Question): LiveQuestionOption[] {
  const rec = q as unknown as { options?: LiveQuestionOption[] };
  return Array.isArray(rec.options) ? rec.options : [];
}

function getTrueFalseItems(q: Question | null): QuestionPart2TrueFalseItem[] {
  if (!q || q.part !== 'part_2_true_false') return [];
  return Array.isArray(q.items) ? q.items : [];
}

function getQuestionCorrectAnswer(q: Question | null): string {
  if (!q) return '';
  if (q.part === 'part_1_mcq' || q.part === 'part_3_short_answer') {
    return String(q.correctAnswer || '').trim();
  }
  const rec = q as unknown as { correctAnswer?: string };
  return String(rec.correctAnswer || '').trim();
}

function isLiveCompatibleQuestion(q: Question): boolean {
  if (!q) return false;
  if (
    q.part === 'part_1_mcq' ||
    q.part === 'part_2_true_false' ||
    q.part === 'part_3_short_answer'
  ) {
    return true;
  }
  if (getLegacyOptions(q).length > 0) return true;
  return false;
}

const DEFAULT_TIME_BY_TYPE: LiveQuizTimeByType = {
  part_1_mcq: 30,
  part_2_true_false: 60,
  part_3_short_answer: 45,
};

const DEFAULT_AUTO_ADVANCE_DELAY_SECONDS = 3;
const AUTO_ADVANCE_DELAY_OPTIONS = [0, 2, 3, 5] as const;

function clampLiveSeconds(val: unknown, fallback = 30): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(300, Math.round(num)));
}

function clampAutoAdvanceDelay(
  val: unknown,
  fallback = DEFAULT_AUTO_ADVANCE_DELAY_SECONDS
): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(15, Math.round(num)));
}

function getLiveQuestionPart(q: Question | null): keyof LiveQuizTimeByType {
  if (q?.part === 'part_2_true_false') return 'part_2_true_false';
  if (q?.part === 'part_3_short_answer') return 'part_3_short_answer';
  return 'part_1_mcq';
}

function getLiveQuestionSeconds(quiz: LiveQuizSession | null, q: Question | null): number {
  const baseFallback = clampLiveSeconds(quiz?.secondsPerQuestion, DEFAULT_TIME_BY_TYPE.part_1_mcq);
  const part = getLiveQuestionPart(q);
  const custom = quiz?.timeByQuestionType?.[part];
  if (typeof custom === 'number' && Number.isFinite(custom) && custom > 0) {
    return clampLiveSeconds(custom, baseFallback);
  }
  if (quiz?.secondsPerQuestion && Number.isFinite(quiz.secondsPerQuestion)) {
    return baseFallback;
  }
  return DEFAULT_TIME_BY_TYPE[part];
}

function getLivePartSortRank(q: Question): number {
  if (q.part === 'part_1_mcq') return 0;
  if (q.part === 'part_2_true_false') return 1;
  if (q.part === 'part_3_short_answer') return 2;
  return 0;
}

function sortLiveQuestionsByExamOrder(questions: Question[]): Question[] {
  return questions
    .map((q, idx) => ({ q, idx }))
    .sort((a, b) => {
      const partDiff = getLivePartSortRank(a.q) - getLivePartSortRank(b.q);
      if (partDiff !== 0) return partDiff;
      const numA = Number(a.q.questionNumber);
      const numB = Number(b.q.questionNumber);
      if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
        return numA - numB;
      }
      return a.idx - b.idx;
    })
    .map((item) => item.q);
}

function isQuestionMcq(q: Question | null): boolean {
  if (!q) return false;
  if (q.part === 'part_1_mcq') return true;
  return (
    q.part !== 'part_3_short_answer' &&
    q.part !== 'part_2_true_false' &&
    getLegacyOptions(q).length > 0
  );
}

function isQuestionTrueFalse(q: Question | null): boolean {
  return Boolean(q && q.part === 'part_2_true_false');
}

function serializeTrueFalseSelection(
  selection: TrueFalseSelectionMap,
  items: QuestionPart2TrueFalseItem[]
): string {
  const keys = items.length > 0 ? items.map((it) => it.subKey) : TF_KEYS;
  return keys
    .map((k) => `${k}:${selection[k] === true ? 'Đ' : selection[k] === false ? 'S' : '?'}`)
    .join('|');
}

function parseTrueFalseSelection(raw: string | undefined): TrueFalseSelectionMap {
  const out: TrueFalseSelectionMap = {};
  if (!raw) return out;
  const trimmed = String(raw).trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      TF_KEYS.forEach((k) => {
        if (typeof parsed[k] === 'boolean') out[k] = parsed[k] as boolean;
      });
      return out;
    } catch {}
  }
  trimmed.split(/[|,;]/).forEach((segment) => {
    const m = segment.trim().match(/^([abcd])\s*[:=]\s*(.+)$/i);
    if (!m) return;
    const k = m[1].toLowerCase() as TrueFalseKey;
    const v = m[2].trim().toUpperCase();
    if (v === 'Đ' || v === 'D' || v === 'TRUE' || v === 'T' || v === '1') out[k] = true;
    else if (v === 'S' || v === 'FALSE' || v === 'F' || v === '0') out[k] = false;
  });
  return out;
}

function evaluateTrueFalseQuizAnswer(
  question: Question | null,
  rawAnswer: string | undefined
): {
  correctCount: number;
  totalItems: number;
  earnedPoints: number;
  details: Record<TrueFalseKey, boolean>;
  studentMap: TrueFalseSelectionMap;
} | null {
  if (!question || question.part !== 'part_2_true_false' || rawAnswer === undefined) return null;
  const items = getTrueFalseItems(question);
  const studentMap = parseTrueFalseSelection(rawAnswer);
  const correctTF: Record<TrueFalseKey, boolean> = {
    a: items.find((i) => i.subKey === 'a')?.isCorrect || false,
    b: items.find((i) => i.subKey === 'b')?.isCorrect || false,
    c: items.find((i) => i.subKey === 'c')?.isCorrect || false,
    d: items.find((i) => i.subKey === 'd')?.isCorrect || false,
  };
  const graded = gradePart2TrueFalse(
    {
      a: studentMap.a,
      b: studentMap.b,
      c: studentMap.c,
      d: studentMap.d,
    },
    correctTF
  );
  return {
    correctCount: graded.correctCount,
    totalItems: items.length || 4,
    earnedPoints: graded.earnedPoints,
    details: graded.details,
    studentMap,
  };
}

function evaluateLiveQuestionAnswer(
  question: Question | null,
  rawAnswer: string | undefined
): boolean | null {
  if (!question || rawAnswer === undefined) return null;
  if (question.part === 'part_2_true_false') {
    const tf = evaluateTrueFalseQuizAnswer(question, rawAnswer);
    if (!tf) return null;
    return tf.correctCount === tf.totalItems;
  }
  const cleanAns = String(rawAnswer).trim();
  const expected = getQuestionCorrectAnswer(question);
  if (!cleanAns || !expected) return null;
  if (isQuestionMcq(question)) {
    return cleanAns.toUpperCase() === expected.toUpperCase();
  }
  return isAnswerEquivalent(cleanAns, expected);
}

function formatTrueFalseSummary(raw: string | undefined): string {
  const parsed = parseTrueFalseSelection(raw);
  const parts = TF_KEYS.filter((k) => parsed[k] !== undefined).map(
    (k) => `${k}: ${parsed[k] ? 'Đ' : 'S'}`
  );
  return parts.length > 0 ? parts.join(' · ') : String(raw || '');
}

export const LiveQuizArenaPanel: React.FC<LiveQuizArenaPanelProps> = ({
  classId,
  className,
  userRole,
  currentUserId,
  currentUserName,
  examsList,
  liveQuizzes,
  onSaveLiveQuiz,
  onSubmitLiveQuizAnswer,
  onDeleteLiveQuiz,
}) => {
  const isTeacher = userRole === 'teacher' || userRole === 'admin';
  const arenaRootRef = useRef<HTMLDivElement | null>(null);

  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    return (
      typeof document !== 'undefined' &&
      Boolean(document.fullscreenElement || (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement)
    );
  });
  const [isImmersiveFullscreen, setIsImmersiveFullscreen] = useState<boolean>(false);
  const wasNativeFsRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFsChange = () => {
      const active = Boolean(
        document.fullscreenElement ||
          (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement
      );
      setIsFullscreen(active);
      if (active) {
        wasNativeFsRef.current = true;
        setIsImmersiveFullscreen(true);
      } else if (wasNativeFsRef.current) {
        wasNativeFsRef.current = false;
        setIsImmersiveFullscreen(false);
      }
    };
    const handleEscKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsImmersiveFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    document.addEventListener('keydown', handleEscKey);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
      document.removeEventListener('keydown', handleEscKey);
    };
  }, []);

  const enterFullscreen = useCallback(() => {
    setIsImmersiveFullscreen(true);
    if (typeof document === 'undefined') return;
    try {
      const currentlyFs = Boolean(
        document.fullscreenElement ||
          (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement
      );
      if (currentlyFs) return;
      const elem = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
        msRequestFullscreen?: () => Promise<void> | void;
      };
      if (elem.requestFullscreen) {
        elem.requestFullscreen().catch(() => {});
      } else if (elem.webkitRequestFullscreen) {
        elem.webkitRequestFullscreen();
      } else if (elem.msRequestFullscreen) {
        elem.msRequestFullscreen();
      }
    } catch {}
  }, []);

  const exitFullscreen = useCallback(() => {
    setIsImmersiveFullscreen(false);
    if (typeof document === 'undefined') return;
    try {
      const doc = document as Document & {
        webkitFullscreenElement?: Element;
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      if (doc.fullscreenElement && doc.exitFullscreen) {
        doc.exitFullscreen().catch(() => {});
      } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
        doc.webkitExitFullscreen();
      }
    } catch {}
  }, []);

  const classQuizzes = useMemo(() => {
    return (liveQuizzes || [])
      .filter((q) => q && q.classId === classId)
      .slice()
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [liveQuizzes, classId]);

  const activeOrLatestQuiz = useMemo(() => {
    return (
      classQuizzes.find((q) => q.status === 'in_progress') ||
      classQuizzes.find((q) => q.status === 'waiting') ||
      classQuizzes[0] ||
      null
    );
  }, [classQuizzes]);

  const [selectedQuizId, setSelectedQuizId] = useState<string>('');
  const [showCreateForm, setShowCreateForm] = useState<boolean>(false);
  const [confirmDeleteQuizId, setConfirmDeleteQuizId] = useState<string | null>(null);
  const [isSyncingRooms, setIsSyncingRooms] = useState<boolean>(false);

  // Reset phòng đang chọn khi chuyển sang lớp khác
  useEffect(() => {
    setSelectedQuizId('');
    setShowCreateForm(false);
    setConfirmDeleteQuizId(null);
    setShortAnswerInput('');
    setTrueFalseDraft({});
  }, [classId]);

  // Tự động gắn selectedQuizId khi có phòng mới hoặc phòng đang chọn bị xóa
  useEffect(() => {
    if (selectedQuizId && classQuizzes.some((q) => q.id === selectedQuizId)) {
      return;
    }
    if (activeOrLatestQuiz?.id) {
      setSelectedQuizId(activeOrLatestQuiz.id);
    } else if (selectedQuizId) {
      setSelectedQuizId('');
    }
  }, [classQuizzes, selectedQuizId, activeOrLatestQuiz]);

  const currentQuiz = useMemo(() => {
    if (selectedQuizId) {
      const found = classQuizzes.find((q) => q.id === selectedQuizId);
      if (found) return found;
    }
    return activeOrLatestQuiz;
  }, [classQuizzes, selectedQuizId, activeOrLatestQuiz]);

  // Chế độ toàn màn hình do học sinh chủ động bật bằng nút bấm / tham gia phòng thi

  // Form tạo phòng thi Live mới (Giáo viên)
  const eligibleExams = useMemo(() => {
    return (examsList || []).filter((ex) => (ex.questions || []).some(isLiveCompatibleQuestion));
  }, [examsList]);

  const [sourceExamId, setSourceExamId] = useState<string>('');
  const [quizTitle, setQuizTitle] = useState<string>('');
  const [timePart1Mcq, setTimePart1Mcq] = useState<number>(DEFAULT_TIME_BY_TYPE.part_1_mcq);
  const [timePart2TrueFalse, setTimePart2TrueFalse] = useState<number>(
    DEFAULT_TIME_BY_TYPE.part_2_true_false
  );
  const [timePart3ShortAnswer, setTimePart3ShortAnswer] = useState<number>(
    DEFAULT_TIME_BY_TYPE.part_3_short_answer
  );
  const [autoAdvanceEnabled, setAutoAdvanceEnabled] = useState<boolean>(true);
  const [autoAdvanceDelaySec, setAutoAdvanceDelaySec] = useState<number>(
    DEFAULT_AUTO_ADVANCE_DELAY_SECONDS
  );
  const [questionCountInput, setQuestionCountInput] = useState<string>('10');
  const [createError, setCreateError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [isUpdatingRoom, setIsUpdatingRoom] = useState<boolean>(false);
  const transitionLockRef = useRef<boolean>(false);
  const autoAdvancedQuestionKeyRef = useRef<string>('');
  const handleNextQuestionRef = useRef<() => Promise<void>>(async () => {});

  const selectedSourceExam = useMemo(
    () => eligibleExams.find((ex) => ex.id === sourceExamId) || null,
    [eligibleExams, sourceExamId]
  );

  const sortedCompatibleQuestions = useMemo(() => {
    if (!selectedSourceExam) return [];
    return sortLiveQuestionsByExamOrder(
      (selectedSourceExam.questions || []).filter(isLiveCompatibleQuestion)
    );
  }, [selectedSourceExam]);

  const totalCompatibleCount = sortedCompatibleQuestions.length;

  const parsedQuestionCount = useMemo(() => {
    const raw = Math.floor(Number(questionCountInput));
    if (!Number.isFinite(raw) || raw < 1) return 1;
    return raw;
  }, [questionCountInput]);

  const effectiveQuestionCount = useMemo(() => {
    if (totalCompatibleCount <= 0) return 0;
    return Math.max(1, Math.min(totalCompatibleCount, parsedQuestionCount));
  }, [totalCompatibleCount, parsedQuestionCount]);

  useEffect(() => {
    if (totalCompatibleCount <= 0) return;
    const raw = Math.floor(Number(questionCountInput));
    if (questionCountInput.trim() !== '' && Number.isFinite(raw) && raw > totalCompatibleCount) {
      setQuestionCountInput(String(totalCompatibleCount));
    }
  }, [sourceExamId, totalCompatibleCount]);

  const selectedExamPartCounts = useMemo(() => {
    const counts = { part_1_mcq: 0, part_2_true_false: 0, part_3_short_answer: 0 };
    if (effectiveQuestionCount <= 0) return counts;
    sortedCompatibleQuestions.slice(0, effectiveQuestionCount).forEach((q) => {
      counts[getLiveQuestionPart(q)] += 1;
    });
    return counts;
  }, [sortedCompatibleQuestions, effectiveQuestionCount]);

  // Trạng thái trả lời của học sinh
  const [shortAnswerInput, setShortAnswerInput] = useState<string>('');
  const [trueFalseDraft, setTrueFalseDraft] = useState<TrueFalseSelectionMap>({});
  const [localAnsweredMap, setLocalAnsweredMap] = useState<
    Record<string, { answer: string; isCorrect: boolean; scoreDelta: number }>
  >({});
  const [isSubmittingAns, setIsSubmittingAns] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (eligibleExams.length === 0) {
      setSourceExamId('');
      return;
    }
    if (!sourceExamId || !eligibleExams.some((ex) => ex.id === sourceExamId)) {
      setSourceExamId(eligibleExams[0].id);
      setQuizTitle(`Đấu trường Live: ${eligibleExams[0].title}`);
    }
  }, [eligibleExams, sourceExamId]);

  // Đồng bộ nhanh qua server khi đang trong phòng chờ hoặc đang thi đấu
  useEffect(() => {
    void dbFetchLiveQuizzes();
    const needsFastSync =
      !currentQuiz || currentQuiz.status === 'waiting' || currentQuiz.status === 'in_progress';
    const pollMs = needsFastSync ? 2500 : 10000;
    const timer = setInterval(() => {
      void dbFetchLiveQuizzes();
    }, pollMs);
    return () => clearInterval(timer);
  }, [classId, currentQuiz?.id, currentQuiz?.status]);

  const safeQuestionIndex = useMemo(() => {
    if (!currentQuiz || !Array.isArray(currentQuiz.questions) || currentQuiz.questions.length === 0) {
      return 0;
    }
    const raw = Number(currentQuiz.currentQuestionIndex);
    if (!Number.isFinite(raw)) return 0;
    return Math.max(0, Math.min(currentQuiz.questions.length - 1, Math.floor(raw)));
  }, [currentQuiz]);

  // Đếm ngược mượt mỗi 300ms khi câu hỏi đang diễn ra
  useEffect(() => {
    if (!currentQuiz || currentQuiz.status !== 'in_progress') return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 300);
    return () => clearInterval(timer);
  }, [currentQuiz?.id, currentQuiz?.status, safeQuestionIndex, currentQuiz?.questionStartedAt]);

  // Reset input khi chuyển câu
  useEffect(() => {
    setShortAnswerInput('');
    setTrueFalseDraft({});
    setIsSubmittingAns(false);
    setActionError(null);
  }, [currentQuiz?.id, safeQuestionIndex]);

  const handleManualSync = async () => {
    setIsSyncingRooms(true);
    try {
      await dbFetchLiveQuizzes();
    } finally {
      setTimeout(() => setIsSyncingRooms(false), 350);
    }
  };

  const currentQuestion: Question | null = useMemo(() => {
    if (!currentQuiz || !Array.isArray(currentQuiz.questions) || currentQuiz.questions.length === 0) {
      return null;
    }
    return currentQuiz.questions[safeQuestionIndex] || null;
  }, [currentQuiz, safeQuestionIndex]);

  const totalSec = getLiveQuestionSeconds(currentQuiz, currentQuestion);
  const remainingSeconds = useMemo(() => {
    if (!currentQuiz || currentQuiz.status !== 'in_progress') return 0;
    const startedAt = currentQuiz.questionStartedAt
      ? new Date(currentQuiz.questionStartedAt).getTime()
      : nowMs;
    const elapsed = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
    return Math.max(0, totalSec - elapsed);
  }, [currentQuiz, nowMs, totalSec]);

  const timerProgressPercent = useMemo(() => {
    if (!currentQuiz || currentQuiz.status !== 'in_progress') return 0;
    return Math.max(0, Math.min(100, Math.round((remainingSeconds / totalSec) * 100)));
  }, [currentQuiz, remainingSeconds, totalSec]);

  const isAutoAdvanceEnabled = currentQuiz ? currentQuiz.autoAdvance !== false : true;
  const currentAutoAdvanceDelaySec = clampAutoAdvanceDelay(
    currentQuiz?.autoAdvanceDelaySeconds,
    DEFAULT_AUTO_ADVANCE_DELAY_SECONDS
  );
  const isLastQuestion = currentQuiz
    ? safeQuestionIndex + 1 >= currentQuiz.questions.length
    : false;
  const currentQuestionKey = currentQuiz
    ? `${currentQuiz.id}_${safeQuestionIndex}_${currentQuiz.questionStartedAt || ''}`
    : '';

  const autoAdvanceTiming = useMemo(() => {
    if (!currentQuiz || currentQuiz.status !== 'in_progress' || !currentQuiz.questionStartedAt) {
      return { elapsedMs: 0, remainingSeconds: currentAutoAdvanceDelaySec };
    }
    const startedAt = new Date(currentQuiz.questionStartedAt).getTime();
    const elapsedMs = Number.isFinite(startedAt) ? Math.max(0, nowMs - startedAt) : 0;
    const targetMs = (totalSec + currentAutoAdvanceDelaySec) * 1000;
    const remainingMs = Math.max(0, targetMs - elapsedMs);
    return {
      elapsedMs,
      remainingSeconds: remainingMs === 0 ? 0 : Math.ceil(remainingMs / 1000),
    };
  }, [currentQuiz, nowMs, totalSec, currentAutoAdvanceDelaySec]);
  const autoAdvanceRemainingSeconds = autoAdvanceTiming.remainingSeconds;

  const leaderboard: LiveQuizParticipant[] = useMemo(() => {
    if (!currentQuiz?.participants) return [];
    const dedup = new Map<string, LiveQuizParticipant>();
    Object.values(currentQuiz.participants).forEach((p) => {
      if (!p) return;
      const norm = (p.studentId || p.studentName || '').trim().toLowerCase();
      const prev = dedup.get(norm);
      if (!prev) {
        dedup.set(norm, p);
      } else {
        dedup.set(norm, {
          ...prev,
          ...p,
          score: Math.max(prev.score || 0, p.score || 0),
          correctCount: Math.max(prev.correctCount || 0, p.correctCount || 0),
          answeredIndices: { ...(prev.answeredIndices || {}), ...(p.answeredIndices || {}) },
        });
      }
    });
    return Array.from(dedup.values()).sort((a, b) => {
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      return (b.correctCount || 0) - (a.correctCount || 0);
    });
  }, [currentQuiz?.participants]);

  const normCurrentUserId = (currentUserId || '').trim().toLowerCase();
  const safeCurrentUserKey = normCurrentUserId.replace(/[^a-z0-9_-]/g, '_');

  const myParticipantRecord = useMemo(() => {
    const participants = currentQuiz?.participants;
    if (!participants) return undefined;
    if (participants[safeCurrentUserKey]) return participants[safeCurrentUserKey];
    if (participants[currentUserId]) return participants[currentUserId];
    return Object.values(participants).find(
      (p) => (p.studentId || '').trim().toLowerCase() === normCurrentUserId
    );
  }, [currentQuiz?.participants, currentUserId, normCurrentUserId, safeCurrentUserKey]);

  const currentQKey = currentQuiz ? String(safeQuestionIndex) : '0';
  const localAttempt = currentQuiz ? localAnsweredMap[`${currentQuiz.id}_${currentQKey}`] : undefined;
  const submittedAnswerForCurrentQ =
    myParticipantRecord?.answeredIndices?.[currentQKey] ?? localAttempt?.answer;
  const evaluatedSubmittedIsCorrect = useMemo(() => {
    if (localAttempt !== undefined) return localAttempt.isCorrect;
    return evaluateLiveQuestionAnswer(currentQuestion, submittedAnswerForCurrentQ);
  }, [localAttempt, currentQuestion, submittedAnswerForCurrentQ]);

  const evaluatedTrueFalseResult = useMemo(() => {
    if (!isQuestionTrueFalse(currentQuestion) || submittedAnswerForCurrentQ === undefined) return null;
    return evaluateTrueFalseQuizAnswer(currentQuestion, submittedAnswerForCurrentQ);
  }, [currentQuestion, submittedAnswerForCurrentQ]);

  const hasJoinedLobby = Boolean(
    myParticipantRecord || localAnsweredMap[`${currentQuiz?.id}_-1`]
  );

  const answeredCurrentQuestionCount = useMemo(() => {
    return leaderboard.filter(
      (p) => p.answeredIndices && p.answeredIndices[currentQKey] !== undefined
    ).length;
  }, [leaderboard, currentQKey]);

  const handleCreateLiveQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveLiveQuiz || transitionLockRef.current) return;
    setCreateError(null);

    const exam = eligibleExams.find((ex) => ex.id === sourceExamId);
    if (!exam) {
      setCreateError('Vui lòng chọn đề thi nguồn có câu trắc nghiệm, đúng/sai hoặc trả lời ngắn.');
      return;
    }

    const sortedCompatible = sortLiveQuestionsByExamOrder(
      (exam.questions || []).filter(isLiveCompatibleQuestion)
    );
    const requestedRaw = Math.floor(Number(questionCountInput));
    if (questionCountInput.trim() === '' || !Number.isFinite(requestedRaw) || requestedRaw < 1) {
      setCreateError('Vui lòng nhập số câu hỏi được lấy hợp lệ (tối thiểu 1 câu).');
      return;
    }
    const targetCount = Math.max(1, Math.min(sortedCompatible.length, requestedRaw));
    if (targetCount !== requestedRaw) {
      setQuestionCountInput(String(targetCount));
    }

    const pickedQuestions: Question[] = sortedCompatible
      .slice(0, targetCount)
      .map((q, idx) => {
        if (
          q.part === 'part_1_mcq' ||
          q.part === 'part_2_true_false' ||
          q.part === 'part_3_short_answer'
        ) {
          return { ...q, questionNumber: idx + 1 };
        }
        return {
          ...(q as unknown as Record<string, unknown>),
          part: 'part_1_mcq',
          questionNumber: idx + 1,
        } as unknown as Question;
      });

    if (pickedQuestions.length === 0) {
      setCreateError('Đề thi được chọn không có câu hỏi trắc nghiệm, đúng/sai hoặc trả lời ngắn.');
      return;
    }

    const normalizedTimeByType: LiveQuizTimeByType = {
      part_1_mcq: clampLiveSeconds(timePart1Mcq, DEFAULT_TIME_BY_TYPE.part_1_mcq),
      part_2_true_false: clampLiveSeconds(
        timePart2TrueFalse,
        DEFAULT_TIME_BY_TYPE.part_2_true_false
      ),
      part_3_short_answer: clampLiveSeconds(
        timePart3ShortAnswer,
        DEFAULT_TIME_BY_TYPE.part_3_short_answer
      ),
    };

    transitionLockRef.current = true;
    setIsCreating(true);
    try {
      const nowIso = new Date().toISOString();
      const newQuiz: LiveQuizSession = {
        id: `lq_${Date.now()}`,
        classId,
        examId: exam.id,
        title: quizTitle.trim() || `Đấu trường: ${exam.title}`,
        teacherId: currentUserId,
        teacherName: currentUserName,
        status: 'waiting',
        currentQuestionIndex: 0,
        secondsPerQuestion: normalizedTimeByType.part_1_mcq,
        timeByQuestionType: normalizedTimeByType,
        autoAdvance: autoAdvanceEnabled,
        autoAdvanceDelaySeconds: clampAutoAdvanceDelay(autoAdvanceDelaySec),
        stateVersion: 1,
        questions: pickedQuestions,
        participants: {},
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const ok = await onSaveLiveQuiz(newQuiz);
      if (ok === false) {
        setCreateError('Không thể lưu phòng Live mới. Vui lòng kiểm tra kết nối mạng và thử lại.');
        return;
      }
      setSelectedQuizId(newQuiz.id);
      setShowCreateForm(false);
    } catch {
      setCreateError('Có lỗi xảy ra khi mở phòng Live. Vui lòng thử lại.');
    } finally {
      setIsCreating(false);
      transitionLockRef.current = false;
    }
  };

  const handleUpdateWaitingTimeByType = async (
    partKey: keyof LiveQuizTimeByType,
    seconds: number
  ) => {
    if (
      !currentQuiz ||
      currentQuiz.status !== 'waiting' ||
      !onSaveLiveQuiz ||
      transitionLockRef.current ||
      isUpdatingRoom
    ) {
      return;
    }
    const clamped = clampLiveSeconds(seconds, DEFAULT_TIME_BY_TYPE[partKey]);
    const mergedTimeByType: LiveQuizTimeByType = {
      part_1_mcq: clampLiveSeconds(
        currentQuiz.timeByQuestionType?.part_1_mcq ?? currentQuiz.secondsPerQuestion,
        DEFAULT_TIME_BY_TYPE.part_1_mcq
      ),
      part_2_true_false: clampLiveSeconds(
        currentQuiz.timeByQuestionType?.part_2_true_false ?? currentQuiz.secondsPerQuestion,
        DEFAULT_TIME_BY_TYPE.part_2_true_false
      ),
      part_3_short_answer: clampLiveSeconds(
        currentQuiz.timeByQuestionType?.part_3_short_answer ?? currentQuiz.secondsPerQuestion,
        DEFAULT_TIME_BY_TYPE.part_3_short_answer
      ),
      [partKey]: clamped,
    };

    transitionLockRef.current = true;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      await onSaveLiveQuiz({
        ...currentQuiz,
        secondsPerQuestion: mergedTimeByType.part_1_mcq,
        timeByQuestionType: mergedTimeByType,
        stateVersion: (currentQuiz.stateVersion || 1) + 1,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError('Không thể cập nhật thời gian lúc này. Vui lòng thử lại.');
    } finally {
      setIsUpdatingRoom(false);
      transitionLockRef.current = false;
    }
  };

  const handleUpdateAutoAdvance = async (enabled: boolean, delaySec?: number) => {
    if (
      !currentQuiz ||
      (currentQuiz.status !== 'waiting' && currentQuiz.status !== 'in_progress') ||
      !onSaveLiveQuiz ||
      transitionLockRef.current ||
      isUpdatingRoom
    ) {
      return;
    }
    const nextDelay = clampAutoAdvanceDelay(
      delaySec !== undefined ? delaySec : currentQuiz.autoAdvanceDelaySeconds,
      DEFAULT_AUTO_ADVANCE_DELAY_SECONDS
    );
    transitionLockRef.current = true;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      await onSaveLiveQuiz({
        ...currentQuiz,
        autoAdvance: enabled,
        autoAdvanceDelaySeconds: nextDelay,
        stateVersion: (currentQuiz.stateVersion || 1) + 1,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError('Không thể cập nhật chế độ tự chuyển câu lúc này. Vui lòng thử lại.');
    } finally {
      setIsUpdatingRoom(false);
      transitionLockRef.current = false;
    }
  };

  const handleStartQuiz = async () => {
    if (
      !currentQuiz ||
      currentQuiz.status !== 'waiting' ||
      !onSaveLiveQuiz ||
      isUpdatingRoom ||
      transitionLockRef.current
    ) {
      return;
    }
    transitionLockRef.current = true;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      const nowIso = new Date().toISOString();
      await onSaveLiveQuiz({
        ...currentQuiz,
        status: 'in_progress',
        currentQuestionIndex: 0,
        questionStartedAt: nowIso,
        stateVersion: (currentQuiz.stateVersion || 1) + 1,
        updatedAt: nowIso,
      });
    } catch {
      setActionError('Không thể bắt đầu trận đấu lúc này. Vui lòng thử lại.');
    } finally {
      setIsUpdatingRoom(false);
      transitionLockRef.current = false;
    }
  };

  const handleNextQuestion = async () => {
    if (
      !currentQuiz ||
      currentQuiz.status !== 'in_progress' ||
      !onSaveLiveQuiz ||
      isUpdatingRoom ||
      transitionLockRef.current
    ) {
      return;
    }
    transitionLockRef.current = true;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      const nextIdx = safeQuestionIndex + 1;
      const nowIso = new Date().toISOString();
      const nextVersion = (currentQuiz.stateVersion || 1) + 1;
      if (nextIdx >= currentQuiz.questions.length) {
        await onSaveLiveQuiz({
          ...currentQuiz,
          status: 'finished',
          currentQuestionIndex: Math.max(0, currentQuiz.questions.length - 1),
          stateVersion: nextVersion,
          updatedAt: nowIso,
        });
      } else {
        await onSaveLiveQuiz({
          ...currentQuiz,
          status: 'in_progress',
          currentQuestionIndex: nextIdx,
          questionStartedAt: nowIso,
          stateVersion: nextVersion,
          updatedAt: nowIso,
        });
      }
    } catch {
      setActionError('Không thể chuyển câu tiếp theo. Vui lòng thử lại.');
    } finally {
      setIsUpdatingRoom(false);
      transitionLockRef.current = false;
    }
  };

  handleNextQuestionRef.current = handleNextQuestion;

  // Giáo viên (host) tự động chuyển câu tiếp theo khi hết thời gian + khoảng nghỉ xem đáp án
  useEffect(() => {
    if (!currentQuiz || currentQuiz.status !== 'in_progress') {
      autoAdvancedQuestionKeyRef.current = '';
      return;
    }
    if (
      !isTeacher ||
      !isAutoAdvanceEnabled ||
      !currentQuiz.questionStartedAt ||
      !onSaveLiveQuiz ||
      isUpdatingRoom ||
      transitionLockRef.current
    ) {
      return;
    }
    if (remainingSeconds > 0) return;
    if (autoAdvanceTiming.elapsedMs < (totalSec + currentAutoAdvanceDelaySec) * 1000) return;
    if (!currentQuestionKey || autoAdvancedQuestionKeyRef.current === currentQuestionKey) return;

    autoAdvancedQuestionKeyRef.current = currentQuestionKey;
    void handleNextQuestionRef.current();
  }, [
    isTeacher,
    currentQuiz?.id,
    currentQuiz?.status,
    currentQuiz?.questionStartedAt,
    isAutoAdvanceEnabled,
    onSaveLiveQuiz,
    isUpdatingRoom,
    remainingSeconds,
    autoAdvanceTiming.elapsedMs,
    totalSec,
    currentAutoAdvanceDelaySec,
    currentQuestionKey,
  ]);

  const handleFinishQuiz = async () => {
    if (
      !currentQuiz ||
      currentQuiz.status !== 'in_progress' ||
      !onSaveLiveQuiz ||
      isUpdatingRoom ||
      transitionLockRef.current
    ) {
      return;
    }
    transitionLockRef.current = true;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      await onSaveLiveQuiz({
        ...currentQuiz,
        status: 'finished',
        stateVersion: (currentQuiz.stateVersion || 1) + 1,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError('Không thể kết thúc trận đấu lúc này. Vui lòng thử lại.');
    } finally {
      setIsUpdatingRoom(false);
      transitionLockRef.current = false;
    }
  };

  const handleReplayQuiz = async () => {
    if (!currentQuiz || !onSaveLiveQuiz || isUpdatingRoom || transitionLockRef.current) return;
    transitionLockRef.current = true;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      const nextId = `lq_${Date.now()}`;
      const nowIso = new Date().toISOString();
      setLocalAnsweredMap({});
      const ok = await onSaveLiveQuiz({
        ...currentQuiz,
        id: nextId,
        status: 'waiting',
        currentQuestionIndex: 0,
        questionStartedAt: undefined,
        stateVersion: 1,
        participants: {},
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      if (ok !== false) {
        setSelectedQuizId(nextId);
      }
    } catch {
      setActionError('Không thể mở lượt thi mới lúc này. Vui lòng thử lại.');
    } finally {
      setIsUpdatingRoom(false);
      transitionLockRef.current = false;
    }
  };

  const handleJoinLobby = async () => {
    if (!currentQuiz || !onSubmitLiveQuizAnswer) return;
    if (!isTeacher) enterFullscreen();
    setLocalAnsweredMap((prev) => ({
      ...prev,
      [`${currentQuiz.id}_-1`]: { answer: '__joined__', isCorrect: false, scoreDelta: 0 },
    }));
    await onSubmitLiveQuizAnswer({
      quizId: currentQuiz.id,
      studentId: currentUserId,
      studentName: currentUserName,
      questionIndex: -1,
      answer: '__joined__',
      isCorrect: false,
      scoreDelta: 0,
    });
  };

  const handleStudentSubmitAnswer = async (rawAnswer: string) => {
    if (!currentQuiz || !currentQuestion || !onSubmitLiveQuizAnswer) return;
    if (submittedAnswerForCurrentQ !== undefined || isSubmittingAns || remainingSeconds <= 0) return;

    const cleanAns = rawAnswer.trim();
    if (!cleanAns) return;

    if (!isTeacher) enterFullscreen();

    const targetQuizId = currentQuiz.id;
    const targetQuestionIndex = safeQuestionIndex;
    const targetQKey = String(targetQuestionIndex);

    let isCorrect = false;
    let scoreDelta = 0;

    if (currentQuestion.part === 'part_2_true_false') {
      const tfEval = evaluateTrueFalseQuizAnswer(currentQuestion, cleanAns);
      if (tfEval) {
        isCorrect = tfEval.correctCount === tfEval.totalItems;
        const basePoints = Math.round(tfEval.earnedPoints * 100);
        const speedBonus = Math.round(tfEval.earnedPoints * (remainingSeconds / totalSec) * 50);
        scoreDelta = basePoints + speedBonus;
      }
    } else {
      isCorrect = evaluateLiveQuestionAnswer(currentQuestion, cleanAns) === true;
      const speedBonus = isCorrect ? Math.round((remainingSeconds / totalSec) * 50) : 0;
      scoreDelta = isCorrect ? 100 + speedBonus : 0;
    }

    setIsSubmittingAns(true);
    setLocalAnsweredMap((prev) => ({
      ...prev,
      [`${targetQuizId}_${targetQKey}`]: { answer: cleanAns, isCorrect, scoreDelta },
    }));

    try {
      await onSubmitLiveQuizAnswer({
        quizId: targetQuizId,
        studentId: currentUserId,
        studentName: currentUserName,
        questionIndex: targetQuestionIndex,
        answer: cleanAns,
        isCorrect,
        scoreDelta,
      });
    } finally {
      setIsSubmittingAns(false);
    }
  };

  const handleStudentSubmitTrueFalse = async () => {
    if (!currentQuestion || currentQuestion.part !== 'part_2_true_false') return;
    const items = getTrueFalseItems(currentQuestion);
    const keysToCheck = items.length > 0 ? items.map((it) => it.subKey) : TF_KEYS;
    const allSelected = keysToCheck.every((k) => trueFalseDraft[k] !== undefined);
    if (!allSelected) return;
    const serialized = serializeTrueFalseSelection(trueFalseDraft, items);
    await handleStudentSubmitAnswer(serialized);
  };

  const isCurrentQuestionMcq = isQuestionMcq(currentQuestion);
  const isCurrentQuestionTF = isQuestionTrueFalse(currentQuestion);
  const tfItems = getTrueFalseItems(currentQuestion);
  const tfRequiredKeys = tfItems.length > 0 ? tfItems.map((it) => it.subKey) : TF_KEYS;
  const isTfDraftComplete = tfRequiredKeys.every((k) => trueFalseDraft[k] !== undefined);
  const revealAnswer = isTeacher || remainingSeconds === 0;

  const isFullViewportStage = isImmersiveFullscreen && Boolean(currentQuiz);

  return (
    <div
      ref={arenaRootRef}
      className={
        isFullViewportStage
          ? 'fixed inset-0 z-50 bg-slate-50 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-5 animate-in fade-in duration-150'
          : 'p-4 sm:p-6 space-y-5 flex-1 animate-in fade-in duration-150'
      }
    >
      <div className={isFullViewportStage ? 'max-w-6xl mx-auto space-y-5' : 'space-y-5'}>
      {/* Header */}
      <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-blue-50 via-sky-50/70 to-teal-50/60 border border-blue-200/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Zap size={20} />
          </div>
          <div className="min-w-0">
            <h3 className="font-extrabold text-base text-slate-900 truncate">
              Đấu Trường Live — {className}
            </h3>
            <p className="text-xs text-slate-600">
              Thi đấu tốc độ theo thời gian thực · Hỗ trợ Trắc nghiệm, Đúng/Sai & Trả lời ngắn
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {classQuizzes.length > 0 && (
            <select
              value={currentQuiz?.id || ''}
              onChange={(e) => {
                setSelectedQuizId(e.target.value);
                setConfirmDeleteQuizId(null);
              }}
              className="h-9 px-3 rounded-xl border border-indigo-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:border-indigo-500 max-w-[220px]"
            >
              {classQuizzes.map((qz) => (
                <option key={qz.id} value={qz.id}>
                  {qz.status === 'in_progress'
                    ? 'Đang thi: '
                    : qz.status === 'waiting'
                      ? 'Phòng chờ: '
                      : 'Đã kết thúc: '}
                  {qz.title}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={handleManualSync}
            className="h-9 px-3 rounded-xl bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Cập nhật dữ liệu phòng thi mới nhất"
          >
            <RefreshCw size={13} className={isSyncingRooms ? 'animate-spin' : ''} />
            <span>Đồng bộ</span>
          </button>
          <button
            type="button"
            onClick={isFullViewportStage || isFullscreen ? exitFullscreen : enterFullscreen}
            className={`h-9 px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              isFullViewportStage || isFullscreen
                ? 'bg-slate-800 border-slate-800 text-white hover:bg-slate-900'
                : 'bg-white border-indigo-200 hover:bg-indigo-50 text-indigo-700'
            }`}
            title={isFullViewportStage || isFullscreen ? 'Thu nhỏ màn hình' : 'Mở toàn màn hình'}
          >
            {isFullViewportStage || isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{isFullViewportStage || isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}</span>
          </button>
          {isTeacher && (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setShowCreateForm((v) => !v);
              }}
              className="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus size={14} />
              <span>{showCreateForm ? 'Đóng Tạo Phòng' : 'Tạo Phòng Live'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Nhắc học sinh bật toàn màn hình nếu đang thu nhỏ */}
      {!isTeacher && currentQuiz && !isFullViewportStage && (
        <div
          onClick={enterFullscreen}
          className="px-4 py-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs flex items-center justify-between gap-3 cursor-pointer hover:bg-indigo-100/80 transition-colors"
        >
          <div className="flex items-center gap-2 font-semibold">
            <Maximize2 size={14} className="text-indigo-600 shrink-0" />
            <span>Bấm vào đây để chuyển sang chế độ Toàn Màn Hình khi tham gia phiên Live.</span>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold text-[11px] shrink-0">
            Bật ngay
          </span>
        </div>
      )}

      {/* Danh sách các phiên Live của lớp (giúp học sinh bấm chọn từng phiên dễ dàng & bật toàn màn hình) */}
      {classQuizzes.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {classQuizzes.slice(0, 6).map((qz) => {
            const isSelected = currentQuiz?.id === qz.id;
            return (
              <button
                key={qz.id}
                type="button"
                onClick={() => {
                  setSelectedQuizId(qz.id);
                  setConfirmDeleteQuizId(null);
                }}
                className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-2xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    qz.status === 'in_progress'
                      ? 'bg-emerald-400'
                      : qz.status === 'waiting'
                        ? 'bg-amber-400'
                        : 'bg-slate-400'
                  }`}
                />
                <span className="truncate max-w-[180px]">{qz.title}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Form tạo phòng mới */}
      {isTeacher && showCreateForm && (
        <form
          onSubmit={handleCreateLiveQuiz}
          className="p-4 sm:p-5 rounded-2xl bg-indigo-50/75 border border-indigo-200 space-y-3.5 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-extrabold text-indigo-950 text-sm">Mở Phòng Đấu Trường Live Mới</h4>
            <span className="text-[11px] font-semibold text-indigo-700 tabular-nums">
              {eligibleExams.length} đề khả dụng
            </span>
          </div>

          {eligibleExams.length === 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-medium flex items-start gap-2">
              <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
              <span>
                Kho đề của bạn hiện chưa có đề nào chứa câu hỏi Trắc nghiệm, Đúng/Sai hoặc Trả lời ngắn. Hãy tạo hoặc tải đề thi ở mục Kho Đề Thi trước nhé.
              </span>
            </div>
          )}

          {createError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold">
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">Chọn đề thi nguồn</label>
              <select
                value={sourceExamId}
                disabled={eligibleExams.length === 0}
                onChange={(e) => {
                  setSourceExamId(e.target.value);
                  const found = eligibleExams.find((ex) => ex.id === e.target.value);
                  if (found) setQuizTitle(`Đấu trường Live: ${found.title}`);
                }}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-indigo-500 disabled:bg-slate-100"
              >
                {eligibleExams.length === 0 ? (
                  <option value="">-- Chưa có đề thi phù hợp --</option>
                ) : (
                  eligibleExams.map((ex) => {
                    const compatibleCount = (ex.questions || []).filter(isLiveCompatibleQuestion).length;
                    return (
                      <option key={ex.id} value={ex.id}>
                        {ex.title} ({compatibleCount} câu)
                      </option>
                    );
                  })
                )}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">Tên phiên thi đấu</label>
              <input
                type="text"
                value={quizTitle}
                onChange={(e) => setQuizTitle(e.target.value)}
                placeholder="VD: Khởi động Hàm số 12A1"
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="font-bold text-slate-700 block">
                  Số câu hỏi được lấy (theo thứ tự Phần I → Phần II → Phần III)
                </label>
                {totalCompatibleCount > 0 && (
                  <span className="text-[11px] font-semibold text-indigo-700 tabular-nums">
                    Sẽ lấy {effectiveQuestionCount} / {totalCompatibleCount} câu khả dụng
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, totalCompatibleCount)}
                    step={1}
                    value={questionCountInput}
                    disabled={totalCompatibleCount === 0}
                    onChange={(e) => {
                      const rawVal = e.target.value;
                      if (rawVal === '') {
                        setQuestionCountInput('');
                        return;
                      }
                      const digitsOnly = rawVal.replace(/[^\d]/g, '');
                      setQuestionCountInput(digitsOnly);
                    }}
                    onBlur={() => {
                      const fallback = totalCompatibleCount > 0 ? Math.min(10, totalCompatibleCount) : 1;
                      const parsed = Math.floor(Number(questionCountInput));
                      if (questionCountInput.trim() === '' || !Number.isFinite(parsed) || parsed < 1) {
                        setQuestionCountInput(String(fallback));
                        return;
                      }
                      const maxAllowed = Math.max(1, totalCompatibleCount);
                      setQuestionCountInput(String(Math.min(maxAllowed, parsed)));
                    }}
                    placeholder="VD: 15"
                    className="w-24 h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-800 focus:outline-none focus:border-indigo-500 disabled:bg-slate-100 tabular-nums"
                  />
                  <span className="text-[11px] font-semibold text-slate-500">câu</span>
                </div>

                {totalCompatibleCount > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {[5, 10, 15, 20, 25]
                      .filter((n) => n < totalCompatibleCount)
                      .map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setQuestionCountInput(String(n))}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer tabular-nums ${
                            effectiveQuestionCount === n &&
                            Number(questionCountInput) === n
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'bg-white border-slate-200 text-slate-600 hover:border-indigo-300'
                          }`}
                        >
                          {n} câu
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => setQuestionCountInput(String(totalCompatibleCount))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer tabular-nums ${
                        effectiveQuestionCount === totalCompatibleCount &&
                        Number(questionCountInput) >= totalCompatibleCount
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-white border-slate-200 text-indigo-700 hover:border-indigo-300'
                      }`}
                    >
                      Tất cả ({totalCompatibleCount})
                    </button>
                  </div>
                )}

                {selectedSourceExam && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <span className="px-2 py-1 rounded-lg bg-white border border-slate-200 tabular-nums">
                      Trắc nghiệm: {selectedExamPartCounts.part_1_mcq}
                    </span>
                    <span className="px-2 py-1 rounded-lg bg-white border border-slate-200 tabular-nums">
                      Đúng/Sai: {selectedExamPartCounts.part_2_true_false}
                    </span>
                    <span className="px-2 py-1 rounded-lg bg-white border border-slate-200 tabular-nums">
                      Trả lời ngắn: {selectedExamPartCounts.part_3_short_answer}
                    </span>
                  </div>
                )}
              </div>
              {totalCompatibleCount > 0 &&
                questionCountInput.trim() !== '' &&
                Number(questionCountInput) > totalCompatibleCount && (
                  <p className="text-[11px] font-semibold text-amber-700">
                    Đề nguồn chỉ có {totalCompatibleCount} câu khả dụng, hệ thống sẽ lấy tối đa {totalCompatibleCount} câu.
                  </p>
                )}
            </div>

            <div className="sm:col-span-2 p-3 rounded-xl bg-white border border-indigo-200/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="font-bold text-indigo-950 flex items-center gap-1.5">
                  <Clock size={13} className="text-indigo-600" />
                  <span>Tùy chỉnh thời gian theo từng loại câu hỏi (5 – 300 giây)</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setTimePart1Mcq(DEFAULT_TIME_BY_TYPE.part_1_mcq);
                    setTimePart2TrueFalse(DEFAULT_TIME_BY_TYPE.part_2_true_false);
                    setTimePart3ShortAnswer(DEFAULT_TIME_BY_TYPE.part_3_short_answer);
                    setAutoAdvanceEnabled(true);
                    setAutoAdvanceDelaySec(DEFAULT_AUTO_ADVANCE_DELAY_SECONDS);
                  }}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  Khôi phục mặc định (30s / 60s / 45s)
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-700 text-[11px]">
                    Phần I · Trắc nghiệm (4 đáp án)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={5}
                      max={300}
                      step={5}
                      value={timePart1Mcq}
                      onChange={(e) => setTimePart1Mcq(Number(e.target.value))}
                      onBlur={() =>
                        setTimePart1Mcq((v) => clampLiveSeconds(v, DEFAULT_TIME_BY_TYPE.part_1_mcq))
                      }
                      className="w-20 h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-slate-800 focus:outline-none focus:border-indigo-500 tabular-nums"
                    />
                    <span className="text-[11px] text-slate-500 font-semibold">giây</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[15, 20, 30, 45].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setTimePart1Mcq(sec)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer tabular-nums ${
                          timePart1Mcq === sec
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-indigo-300'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-700 text-[11px]">
                    Phần II · Đúng / Sai (4 mệnh đề)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={5}
                      max={300}
                      step={5}
                      value={timePart2TrueFalse}
                      onChange={(e) => setTimePart2TrueFalse(Number(e.target.value))}
                      onBlur={() =>
                        setTimePart2TrueFalse((v) =>
                          clampLiveSeconds(v, DEFAULT_TIME_BY_TYPE.part_2_true_false)
                        )
                      }
                      className="w-20 h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-slate-800 focus:outline-none focus:border-indigo-500 tabular-nums"
                    />
                    <span className="text-[11px] text-slate-500 font-semibold">giây</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[30, 45, 60, 90, 120].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setTimePart2TrueFalse(sec)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer tabular-nums ${
                          timePart2TrueFalse === sec
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-indigo-300'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-700 text-[11px]">
                    Phần III · Trả lời ngắn
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={5}
                      max={300}
                      step={5}
                      value={timePart3ShortAnswer}
                      onChange={(e) => setTimePart3ShortAnswer(Number(e.target.value))}
                      onBlur={() =>
                        setTimePart3ShortAnswer((v) =>
                          clampLiveSeconds(v, DEFAULT_TIME_BY_TYPE.part_3_short_answer)
                        )
                      }
                      className="w-20 h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-slate-800 focus:outline-none focus:border-indigo-500 tabular-nums"
                    />
                    <span className="text-[11px] text-slate-500 font-semibold">giây</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[30, 45, 60, 90].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setTimePart3ShortAnswer(sec)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer tabular-nums ${
                          timePart3ShortAnswer === sec
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-indigo-300'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoAdvanceEnabled}
                    onChange={(e) => setAutoAdvanceEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span className="font-bold text-slate-800 text-[11px]">
                    Tự động chuyển sang câu mới khi hết thời gian
                  </span>
                </label>
                {autoAdvanceEnabled && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] text-slate-500 font-semibold">Nghỉ xem đáp án:</span>
                    {AUTO_ADVANCE_DELAY_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setAutoAdvanceDelaySec(sec)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer tabular-nums ${
                          autoAdvanceDelaySec === sec
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-indigo-300'
                        }`}
                      >
                        {sec === 0 ? 'Ngay' : `${sec}s`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isCreating || eligibleExams.length === 0}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {isCreating ? 'Đang mở phòng...' : 'Mở Phòng Chờ Ngay'}
            </button>
          </div>
        </form>
      )}

      {actionError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Nội dung phòng thi đấu hiện tại */}
      {!currentQuiz ? (
        <div className="py-14 text-center space-y-3 bg-slate-50/70 rounded-2xl border border-dashed border-slate-200 px-6">
          <div className="w-12 h-12 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto">
            <Zap size={24} />
          </div>
          <h4 className="font-bold text-sm text-slate-800">
            Chưa Có Phiên Đấu Trường Live Nào
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            {isTeacher
              ? 'Bấm "Tạo Phòng Live" ở phía trên để mở phòng thi đấu trực tiếp ngay trong lớp từ các đề thi trong kho.'
              : 'Khi giáo viên mở phòng Đấu Trường Live trong lớp, phòng chờ và bảng xếp hạng trực tiếp sẽ xuất hiện tại đây.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Status Banner */}
          <div
            onClick={() => {
              if (!isTeacher && !isFullscreen) enterFullscreen();
            }}
            className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
              currentQuiz.status === 'in_progress'
                ? 'bg-emerald-50/60 border-emerald-200'
                : currentQuiz.status === 'waiting'
                  ? 'bg-amber-50/60 border-amber-200'
                  : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider flex-wrap tabular-nums">
                <span
                  className={
                    currentQuiz.status === 'in_progress'
                      ? 'text-emerald-700'
                      : currentQuiz.status === 'waiting'
                        ? 'text-amber-700'
                        : 'text-slate-600'
                  }
                >
                  {currentQuiz.status === 'in_progress'
                    ? 'Đang diễn ra trực tiếp'
                    : currentQuiz.status === 'waiting'
                      ? 'Đang mở phòng chờ'
                      : 'Trận đấu đã kết thúc'}
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-600">{currentQuiz.questions.length} câu hỏi</span>
                <span className="text-slate-300">·</span>
                <span className="text-indigo-700">{leaderboard.length} thí sinh</span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-600 normal-case font-semibold">
                  TN {clampLiveSeconds(currentQuiz.timeByQuestionType?.part_1_mcq ?? currentQuiz.secondsPerQuestion, 30)}s · Đ/S{' '}
                  {clampLiveSeconds(
                    currentQuiz.timeByQuestionType?.part_2_true_false ?? currentQuiz.secondsPerQuestion,
                    60
                  )}
                  s · TLN{' '}
                  {clampLiveSeconds(
                    currentQuiz.timeByQuestionType?.part_3_short_answer ?? currentQuiz.secondsPerQuestion,
                    45
                  )}
                  s
                </span>
                <span className="text-slate-300">·</span>
                <span
                  className={`normal-case font-semibold ${
                    isAutoAdvanceEnabled ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {isAutoAdvanceEnabled
                    ? currentAutoAdvanceDelaySec === 0
                      ? 'Tự chuyển ngay'
                      : `Tự chuyển sau ${currentAutoAdvanceDelaySec}s`
                    : 'Chuyển thủ công'}
                </span>
              </div>
              <h4 className="text-base font-extrabold text-slate-900 mt-0.5 truncate">{currentQuiz.title}</h4>
            </div>

            {isTeacher && (
              <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                {currentQuiz.status === 'waiting' && (
                  <button
                    type="button"
                    disabled={isUpdatingRoom}
                    onClick={handleStartQuiz}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  >
                    <Play size={14} />
                    <span>{isUpdatingRoom ? 'Đang mở...' : 'Bắt Đầu Ngay'}</span>
                  </button>
                )}
                {currentQuiz.status === 'in_progress' && (
                  <>
                    <button
                      type="button"
                      disabled={isUpdatingRoom}
                      onClick={() => void handleUpdateAutoAdvance(!isAutoAdvanceEnabled)}
                      className={`px-3 py-2 rounded-xl border font-bold text-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors ${
                        isAutoAdvanceEnabled
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                      }`}
                      title={
                        isAutoAdvanceEnabled
                          ? 'Bấm để tắt tự động chuyển câu (giữ câu lại để giảng bài)'
                          : 'Bấm để bật tự động chuyển câu khi hết giờ'
                      }
                    >
                      <Clock size={13} />
                      <span>
                        {isAutoAdvanceEnabled
                          ? `Tự chuyển: Bật (${currentAutoAdvanceDelaySec}s)`
                          : 'Tự chuyển: Tắt'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isUpdatingRoom}
                      onClick={handleNextQuestion}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs cursor-pointer"
                    >
                      <SkipForward size={14} />
                      <span>
                        {isLastQuestion ? 'Kết Thúc & Tổng Kết' : 'Chuyển Câu Tiếp Theo'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isUpdatingRoom}
                      onClick={handleFinishQuiz}
                      className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 font-bold text-xs cursor-pointer"
                    >
                      Dừng Sớm
                    </button>
                  </>
                )}
                {currentQuiz.status === 'finished' && (
                  <button
                    type="button"
                    disabled={isUpdatingRoom}
                    onClick={handleReplayQuiz}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw size={13} />
                    <span>Mở Lượt Thi Mới</span>
                  </button>
                )}
                {onDeleteLiveQuiz &&
                  (confirmDeleteQuizId === currentQuiz.id ? (
                    <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-xl">
                      <span className="text-[11px] font-bold text-rose-700">Xóa phòng?</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteLiveQuiz(currentQuiz.id);
                          setConfirmDeleteQuizId(null);
                        }}
                        className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] cursor-pointer"
                      >
                        Xóa
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteQuizId(null)}
                        className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-600 font-semibold text-[11px] cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteQuizId(currentQuiz.id)}
                      className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 cursor-pointer"
                      title="Xóa phòng thi này"
                    >
                      <Trash2 size={14} />
                    </button>
                  ))}
              </div>
            )}
          </div>

          {/* WAITING ROOM */}
          {currentQuiz.status === 'waiting' && (
            <div className="p-6 rounded-2xl bg-indigo-50/55 border border-indigo-200 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center mx-auto shadow-2xs">
                <Users size={24} />
              </div>
              <div className="space-y-1">
                <h5 className="font-extrabold text-base text-indigo-950">
                  Phòng Chờ Đấu Trường Đang Sẵn Sàng
                </h5>
                <p className="text-xs text-indigo-800/80 max-w-md mx-auto leading-relaxed">
                  {isTeacher
                    ? `Hiện có ${leaderboard.length} học sinh đã vào phòng chờ. Nhấn "Bắt Đầu Ngay" để phát câu hỏi số 1.`
                    : hasJoinedLobby
                      ? 'Bạn đã ghi danh thành công! Giữ nguyên màn hình này — câu hỏi sẽ tự động hiện lên khi giáo viên bắt đầu.'
                      : 'Nhấn tham gia phòng chờ để ghi danh trước khi giáo viên phát đề.'}
                </p>
              </div>
              {!isTeacher &&
                (hasJoinedLobby ? (
                  <div className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-xs">
                    <CheckCircle2 size={15} />
                    <span>Đã sẵn sàng thi đấu</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleJoinLobby}
                    className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs cursor-pointer"
                  >
                    Tham Gia Phòng Chờ Ngay
                  </button>
                ))}
              {isTeacher && (
                <div className="pt-2 max-w-2xl mx-auto">
                  <div className="p-3 rounded-xl bg-white/90 border border-indigo-200 text-left space-y-2">
                    <div className="text-[11px] font-bold text-indigo-950 flex items-center gap-1.5">
                      <Clock size={13} className="text-indigo-600" />
                      <span>Chỉnh nhanh thời gian từng loại câu hỏi trước khi bắt đầu:</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      {(
                        [
                          {
                            key: 'part_1_mcq' as const,
                            label: 'Phần I · Trắc nghiệm',
                            fallback: 30,
                          },
                          {
                            key: 'part_2_true_false' as const,
                            label: 'Phần II · Đúng/Sai',
                            fallback: 60,
                          },
                          {
                            key: 'part_3_short_answer' as const,
                            label: 'Phần III · Trả lời ngắn',
                            fallback: 45,
                          },
                        ] as const
                      ).map((cfg) => {
                        const curSec = clampLiveSeconds(
                          currentQuiz.timeByQuestionType?.[cfg.key] ?? currentQuiz.secondsPerQuestion,
                          cfg.fallback
                        );
                        return (
                          <div
                            key={cfg.key}
                            className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                          >
                            <span className="text-[11px] font-semibold text-slate-700">
                              {cfg.label}
                            </span>
                            <select
                              disabled={isUpdatingRoom}
                              value={curSec}
                              onChange={(e) =>
                                void handleUpdateWaitingTimeByType(cfg.key, Number(e.target.value))
                              }
                              className="h-7 px-2 rounded-md border border-slate-300 bg-white font-mono font-bold text-[11px] text-indigo-700 focus:outline-none focus:border-indigo-500 disabled:opacity-50"
                            >
                              {Array.from(
                                new Set([10, 15, 20, 30, 45, 60, 75, 90, 120, 150, 180, curSec])
                              )
                                .sort((a, b) => a - b)
                                .map((s) => (
                                  <option key={s} value={s}>
                                    {s}s
                                  </option>
                                ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          disabled={isUpdatingRoom}
                          checked={isAutoAdvanceEnabled}
                          onChange={(e) => void handleUpdateAutoAdvance(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50 cursor-pointer"
                        />
                        <span className="text-[11px] font-bold text-slate-800">
                          Tự động chuyển sang câu mới khi hết thời gian
                        </span>
                      </label>
                      {isAutoAdvanceEnabled && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-500">
                            Nghỉ xem đáp án:
                          </span>
                          <select
                            disabled={isUpdatingRoom}
                            value={currentAutoAdvanceDelaySec}
                            onChange={(e) =>
                              void handleUpdateAutoAdvance(true, Number(e.target.value))
                            }
                            className="h-7 px-2 rounded-md border border-slate-300 bg-white font-mono font-bold text-[11px] text-indigo-700 focus:outline-none focus:border-indigo-500 disabled:opacity-50"
                          >
                            {Array.from(
                              new Set([...AUTO_ADVANCE_DELAY_OPTIONS, currentAutoAdvanceDelaySec])
                            )
                              .sort((a, b) => a - b)
                              .map((s) => (
                                <option key={s} value={s}>
                                  {s === 0 ? 'Ngay lập tức' : `${s}s`}
                                </option>
                              ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {leaderboard.length > 0 && (
                <div className="pt-2 flex flex-wrap justify-center gap-2">
                  {leaderboard.map((p) => (
                    <span
                      key={p.studentId}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold ${
                        (p.studentId || '').trim().toLowerCase() === normCurrentUserId
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-white border-indigo-200 text-indigo-900'
                      }`}
                    >
                      {p.studentName}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* IN PROGRESS */}
          {currentQuiz.status === 'in_progress' && currentQuestion && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              {/* Active Question Area */}
              <div
                key={`${currentQuiz.id}_q_${safeQuestionIndex}`}
                className="lg:col-span-2 p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-4"
              >
                {/* Progress Strip & Timer */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-xs tabular-nums">
                        Câu {safeQuestionIndex + 1} / {currentQuiz.questions.length}
                      </span>
                      <span className="text-xs font-semibold text-slate-600">
                        {isCurrentQuestionMcq
                          ? `Trắc nghiệm 4 lựa chọn (${totalSec}s)`
                          : isCurrentQuestionTF
                            ? `Đúng / Sai — 4 mệnh đề (${totalSec}s)`
                            : `Trả lời ngắn (${totalSec}s)`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs tabular-nums">
                      <span className="text-slate-600 font-semibold">
                        Đã chốt: {answeredCurrentQuestionCount}/{leaderboard.length || 0}
                      </span>
                      <span
                        className={`px-3 py-1 rounded-lg font-mono font-extrabold flex items-center gap-1.5 ${
                          remainingSeconds === 0
                            ? 'bg-slate-200 text-slate-700'
                            : remainingSeconds <= 5
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}
                      >
                        <Clock size={13} />
                        <span>{remainingSeconds === 0 ? 'Hết giờ' : `${remainingSeconds}s`}</span>
                      </span>
                    </div>
                  </div>

                  {/* Timer Progress Bar */}
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        remainingSeconds <= 5
                          ? 'bg-rose-500'
                          : remainingSeconds <= Math.ceil(totalSec * 0.35)
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                      }`}
                      style={{ width: `${timerProgressPercent}%` }}
                    />
                  </div>

                  {remainingSeconds === 0 && isAutoAdvanceEnabled && (
                    <div className="px-3 py-2 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs font-bold flex items-center justify-between gap-2 tabular-nums">
                      <span className="flex items-center gap-1.5">
                        <SkipForward size={14} className="text-sky-600 shrink-0" />
                        <span>
                          {autoAdvanceRemainingSeconds > 0
                            ? isLastQuestion
                              ? `Hết giờ · Tự động kết thúc & tổng kết sau ${autoAdvanceRemainingSeconds}s...`
                              : `Hết giờ · Tự động chuyển sang câu ${safeQuestionIndex + 2} sau ${autoAdvanceRemainingSeconds}s...`
                            : isLastQuestion
                              ? 'Đang tổng kết bảng điểm...'
                              : `Đang chuyển sang câu ${safeQuestionIndex + 2}...`}
                        </span>
                      </span>
                      {isTeacher && autoAdvanceRemainingSeconds > 0 && (
                        <button
                          type="button"
                          disabled={isUpdatingRoom}
                          onClick={() => void handleUpdateAutoAdvance(false)}
                          className="px-2 py-0.5 rounded-lg bg-white border border-sky-300 text-sky-800 hover:bg-sky-100 text-[11px] font-bold cursor-pointer shrink-0"
                        >
                          Giữ câu này
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Prompt & Attachments */}
                <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/80 space-y-3">
                  <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                    <MathView math={currentQuestion.prompt} />
                  </div>
                  {currentQuestion.latex && <MathView math={currentQuestion.latex} block />}
                  {(currentQuestion.pdfAttachmentUrl || currentQuestion.imageAttachment) && (
                    <ExamImage
                      src={currentQuestion.pdfAttachmentUrl || currentQuestion.imageAttachment}
                      alt="Hình minh họa câu hỏi"
                      className="max-h-56 rounded-xl border border-slate-200 bg-white object-contain"
                    />
                  )}
                  {currentQuestion.optionsAttachmentUrl && (
                    <ExamImage
                      src={currentQuestion.optionsAttachmentUrl}
                      alt="Các phương án trả lời"
                      className="max-h-52 rounded-xl border border-slate-200 bg-white object-contain"
                    />
                  )}
                </div>

                {/* Options / True-False / Short Answer Input */}
                {isCurrentQuestionMcq ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {getLegacyOptions(currentQuestion).map((opt) => {
                      const isPicked =
                        String(submittedAnswerForCurrentQ || '').trim().toUpperCase() ===
                        String(opt.key).trim().toUpperCase();
                      const isCorrectOpt =
                        getQuestionCorrectAnswer(currentQuestion).toUpperCase() ===
                        String(opt.key).trim().toUpperCase();

                      let cls =
                        'border-slate-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/40 text-slate-800';
                      let badgeCls = 'bg-slate-100 border-slate-300 text-slate-700';

                      if (revealAnswer && isCorrectOpt) {
                        cls = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-bold';
                        badgeCls = 'bg-emerald-600 border-emerald-600 text-white';
                      } else if (revealAnswer && isPicked && !isCorrectOpt) {
                        cls = 'border-rose-400 bg-rose-50 text-rose-950 font-bold';
                        badgeCls = 'bg-rose-600 border-rose-600 text-white';
                      } else if (isPicked) {
                        cls =
                          'border-indigo-600 bg-indigo-50 text-indigo-950 font-bold ring-2 ring-indigo-200';
                        badgeCls = 'bg-indigo-600 border-indigo-600 text-white';
                      }

                      return (
                        <button
                          key={opt.key}
                          type="button"
                          disabled={
                            isTeacher ||
                            submittedAnswerForCurrentQ !== undefined ||
                            remainingSeconds <= 0 ||
                            isSubmittingAns
                          }
                          onClick={() => handleStudentSubmitAnswer(opt.key)}
                          className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer disabled:cursor-default ${cls}`}
                        >
                          <span
                            className={`w-6 h-6 rounded-lg border font-bold text-xs flex items-center justify-center shrink-0 ${badgeCls}`}
                          >
                            {opt.key}
                          </span>
                          <div className="text-xs flex-1 min-w-0 leading-relaxed space-y-1.5">
                            {opt.text && <MathView math={opt.text} />}
                            {opt.latex && <MathView math={opt.latex} block />}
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
                ) : isCurrentQuestionTF ? (
                  <div className="space-y-2.5">
                    {tfItems.length === 0 ? (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                        Câu hỏi Đúng/Sai này chưa có danh sách 4 ý a, b, c, d.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {tfItems.map((item) => {
                          const submittedMap =
                            submittedAnswerForCurrentQ !== undefined
                              ? parseTrueFalseSelection(submittedAnswerForCurrentQ)
                              : {};
                          const studentVal =
                            submittedAnswerForCurrentQ !== undefined
                              ? submittedMap[item.subKey]
                              : trueFalseDraft[item.subKey];
                          const correctVal = Boolean(item.isCorrect);
                          const isMatched = studentVal !== undefined && studentVal === correctVal;

                          let rowBorder = 'border-slate-200 bg-white';
                          if (revealAnswer && submittedAnswerForCurrentQ !== undefined) {
                            rowBorder = isMatched
                              ? 'border-emerald-300 bg-emerald-50/50'
                              : 'border-rose-300 bg-rose-50/50';
                          } else if (revealAnswer && isTeacher) {
                            rowBorder = 'border-slate-200 bg-slate-50/60';
                          }

                          return (
                            <div
                              key={item.id || item.subKey}
                              className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${rowBorder}`}
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <span className="w-6 h-6 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 font-bold text-xs flex items-center justify-center shrink-0 uppercase">
                                  {item.subKey}
                                </span>
                                <div className="text-xs text-slate-800 leading-relaxed flex-1 min-w-0 space-y-1.5">
                                  {item.text && <MathView math={item.text} />}
                                  {item.latex && <MathView math={item.latex} block />}
                                  {item.imageUrl && (
                                    <ExamImage
                                      src={item.imageUrl}
                                      alt={`Mệnh đề ${item.subKey}`}
                                      className="max-h-28 rounded-lg border border-slate-200 bg-white object-contain"
                                    />
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                                {isTeacher ? (
                                  <span
                                    className={`px-3 py-1 rounded-lg font-bold text-xs border ${
                                      correctVal
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                        : 'bg-rose-50 border-rose-300 text-rose-700'
                                    }`}
                                  >
                                    Đáp án: {correctVal ? 'Đúng' : 'Sai'}
                                  </span>
                                ) : (
                                  <>
                                    {([true, false] as const).map((val) => {
                                      const isPickedBtn = studentVal === val;
                                      const isCorrectChoice = revealAnswer && correctVal === val;
                                      let btnCls =
                                        'bg-white border-slate-300 text-slate-700 hover:border-indigo-400 hover:bg-indigo-50/50';
                                      if (isCorrectChoice) {
                                        btnCls =
                                          'bg-emerald-600 border-emerald-600 text-white font-bold';
                                      } else if (revealAnswer && isPickedBtn && !isCorrectChoice) {
                                        btnCls =
                                          'bg-rose-600 border-rose-600 text-white font-bold';
                                      } else if (isPickedBtn) {
                                        btnCls =
                                          val === true
                                            ? 'bg-emerald-600 border-emerald-600 text-white font-bold'
                                            : 'bg-amber-600 border-amber-600 text-white font-bold';
                                      }
                                      return (
                                        <button
                                          key={String(val)}
                                          type="button"
                                          disabled={
                                            submittedAnswerForCurrentQ !== undefined ||
                                            remainingSeconds <= 0 ||
                                            isSubmittingAns
                                          }
                                          onClick={() => {
                                            enterFullscreen();
                                            setTrueFalseDraft((prev) => ({
                                              ...prev,
                                              [item.subKey]: val,
                                            }));
                                          }}
                                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer disabled:cursor-default ${btnCls}`}
                                        >
                                          {val ? 'Đúng' : 'Sai'}
                                        </button>
                                      );
                                    })}
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        {!isTeacher && submittedAnswerForCurrentQ === undefined && remainingSeconds > 0 && (
                          <div className="flex items-center justify-between gap-3 pt-1">
                            <span className="text-[11px] text-slate-500">
                              Chọn Đúng hoặc Sai cho cả {tfRequiredKeys.length} ý rồi bấm Chốt đáp án.
                            </span>
                            <button
                              type="button"
                              disabled={!isTfDraftComplete || isSubmittingAns}
                              onClick={handleStudentSubmitTrueFalse}
                              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                            >
                              <Send size={13} />
                              <span>Chốt Đáp Án Đúng / Sai</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {isTeacher ? (
                      <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900">
                        Đáp án chuẩn:{' '}
                        <span className="font-mono text-sm">
                          {getQuestionCorrectAnswer(currentQuestion) || 'Chưa có đáp án'}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={24}
                            disabled={
                              submittedAnswerForCurrentQ !== undefined ||
                              remainingSeconds <= 0 ||
                              isSubmittingAns
                            }
                            value={submittedAnswerForCurrentQ ?? shortAnswerInput}
                            onChange={(e) => setShortAnswerInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleStudentSubmitAnswer(shortAnswerInput);
                              }
                            }}
                            placeholder="Nhập kết quả ngắn (VD: 12, -3.5, 3/4)..."
                            className="flex-1 h-10 px-3.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-sm focus:border-indigo-600 focus:outline-none disabled:bg-slate-100"
                          />
                          <button
                            type="button"
                            disabled={
                              submittedAnswerForCurrentQ !== undefined ||
                              remainingSeconds <= 0 ||
                              !shortAnswerInput.trim() ||
                              isSubmittingAns
                            }
                            onClick={() => handleStudentSubmitAnswer(shortAnswerInput)}
                            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                          >
                            <Send size={13} />
                            <span>Gửi Đáp Án</span>
                          </button>
                        </div>
                        {revealAnswer && getQuestionCorrectAnswer(currentQuestion) && (
                          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900">
                            Đáp án đúng:{' '}
                            <span className="font-mono text-sm">
                              {getQuestionCorrectAnswer(currentQuestion)}
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Student Answer Status Feedback */}
                {!isTeacher && submittedAnswerForCurrentQ !== undefined && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      isCurrentQuestionTF && evaluatedTrueFalseResult
                        ? evaluatedTrueFalseResult.correctCount === evaluatedTrueFalseResult.totalItems
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : evaluatedTrueFalseResult.correctCount > 0
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        : evaluatedSubmittedIsCorrect === true
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : evaluatedSubmittedIsCorrect === false
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : 'bg-blue-50 border-blue-200 text-blue-800'
                    }`}
                  >
                    {isCurrentQuestionTF && evaluatedTrueFalseResult ? (
                      <>
                        {evaluatedTrueFalseResult.correctCount > 0 ? (
                          <CheckCircle2 size={16} className="shrink-0" />
                        ) : (
                          <XCircle size={16} className="shrink-0" />
                        )}
                        <span>
                          Đúng {evaluatedTrueFalseResult.correctCount}/{evaluatedTrueFalseResult.totalItems} ý (
                          {formatTrueFalseSummary(submittedAnswerForCurrentQ)})
                          {localAttempt?.scoreDelta ? ` · +${localAttempt.scoreDelta} điểm` : ''}.{' '}
                          {isAutoAdvanceEnabled
                            ? remainingSeconds === 0
                              ? autoAdvanceRemainingSeconds > 0
                                ? isLastQuestion
                                  ? `Tự tổng kết sau ${autoAdvanceRemainingSeconds}s...`
                                  : `Tự chuyển câu sau ${autoAdvanceRemainingSeconds}s...`
                                : isLastQuestion
                                  ? 'Đang tổng kết...'
                                  : 'Đang chuyển câu...'
                              : isLastQuestion
                                ? 'Sẽ tự kết thúc khi hết giờ.'
                                : 'Sẽ tự chuyển câu khi hết giờ.'
                            : 'Chờ giáo viên chuyển câu...'}
                        </span>
                      </>
                    ) : evaluatedSubmittedIsCorrect === true ? (
                      <>
                        <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                        <span>
                          Chính xác!
                          {localAttempt?.scoreDelta ? ` (+${localAttempt.scoreDelta} điểm)` : ''}{' '}
                          {isAutoAdvanceEnabled
                            ? remainingSeconds === 0
                              ? autoAdvanceRemainingSeconds > 0
                                ? isLastQuestion
                                  ? `Tự tổng kết sau ${autoAdvanceRemainingSeconds}s...`
                                  : `Tự chuyển câu sau ${autoAdvanceRemainingSeconds}s...`
                                : isLastQuestion
                                  ? 'Đang tổng kết...'
                                  : 'Đang chuyển câu...'
                              : isLastQuestion
                                ? 'Sẽ tự kết thúc khi hết giờ.'
                                : 'Sẽ tự chuyển câu tiếp theo khi hết giờ.'
                            : 'Chờ giáo viên chuyển câu tiếp theo...'}
                        </span>
                      </>
                    ) : evaluatedSubmittedIsCorrect === false ? (
                      <>
                        <XCircle size={16} className="text-rose-600 shrink-0" />
                        <span>
                          Chưa chính xác (đã chọn:{' '}
                          <strong className="font-mono">{submittedAnswerForCurrentQ}</strong>).{' '}
                          {isAutoAdvanceEnabled
                            ? remainingSeconds === 0
                              ? autoAdvanceRemainingSeconds > 0
                                ? isLastQuestion
                                  ? `Tự tổng kết sau ${autoAdvanceRemainingSeconds}s...`
                                  : `Tự chuyển câu sau ${autoAdvanceRemainingSeconds}s...`
                                : isLastQuestion
                                  ? 'Đang tổng kết...'
                                  : 'Đang chuyển câu...'
                              : isLastQuestion
                                ? 'Sẽ tự kết thúc khi hết giờ.'
                                : 'Sẽ tự chuyển câu khi hết giờ.'
                            : 'Chờ giáo viên chuyển câu...'}
                        </span>
                      </>
                    ) : (
                      <span>
                        Đã ghi nhận đáp án:{' '}
                        <strong className="font-mono">{submittedAnswerForCurrentQ}</strong>.{' '}
                        {isAutoAdvanceEnabled
                          ? remainingSeconds === 0
                            ? autoAdvanceRemainingSeconds > 0
                              ? isLastQuestion
                                ? `Tự tổng kết sau ${autoAdvanceRemainingSeconds}s...`
                                : `Tự chuyển câu sau ${autoAdvanceRemainingSeconds}s...`
                              : isLastQuestion
                                ? 'Đang tổng kết...'
                                : 'Đang chuyển câu...'
                            : isLastQuestion
                              ? 'Sẽ tự kết thúc khi hết giờ.'
                              : 'Sẽ tự chuyển câu khi hết giờ.'
                          : 'Chờ câu tiếp theo...'}
                      </span>
                    )}
                  </div>
                )}

                {!isTeacher && submittedAnswerForCurrentQ === undefined && remainingSeconds === 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                    <Clock size={15} className="shrink-0" />
                    <span>
                      {isAutoAdvanceEnabled
                        ? autoAdvanceRemainingSeconds > 0
                          ? isLastQuestion
                            ? `Đã hết thời gian cho câu này. Hệ thống sẽ tự kết thúc sau ${autoAdvanceRemainingSeconds}s...`
                            : `Đã hết thời gian cho câu này. Hệ thống sẽ tự chuyển sang câu tiếp theo sau ${autoAdvanceRemainingSeconds}s...`
                          : isLastQuestion
                            ? 'Đã hết thời gian cho câu này. Đang tổng kết kết quả...'
                            : 'Đã hết thời gian cho câu này. Đang chuyển sang câu tiếp theo...'
                        : 'Đã hết thời gian cho câu này. Chờ giáo viên bấm chuyển câu tiếp theo.'}
                    </span>
                  </div>
                )}

                {revealAnswer && currentQuestion.explanation && (
                  <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-slate-700 space-y-1">
                    <div className="font-bold text-blue-900">Lời giải gợi ý:</div>
                    <div className="leading-relaxed">
                      <MathView math={currentQuestion.explanation} />
                    </div>
                  </div>
                )}
              </div>

              {/* Live Mini Leaderboard */}
              <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Flame size={15} className="text-amber-500" />
                    <span>Bảng Điểm Trực Tiếp</span>
                  </span>
                  <span className="text-[11px] font-bold text-indigo-700 tabular-nums">
                    {leaderboard.length} HS
                  </span>
                </div>
                {leaderboard.length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic py-4 text-center">
                    Chưa có học sinh nào ghi điểm...
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
                    {leaderboard.slice(0, 15).map((p, idx) => {
                      const rawStudentAnswer = p.answeredIndices?.[currentQKey];
                      const hasAnsweredCurrent =
                        rawStudentAnswer !== undefined && String(rawStudentAnswer).trim() !== '';
                      const studentAnswerIsCorrect = hasAnsweredCurrent
                        ? evaluateLiveQuestionAnswer(currentQuestion, String(rawStudentAnswer))
                        : null;
                      const isMe = (p.studentId || '').trim().toLowerCase() === normCurrentUserId;
                      return (
                        <div
                          key={p.studentId}
                          className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                            isMe
                              ? 'bg-indigo-50 border-indigo-300 font-bold'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-5 h-5 rounded-md font-bold text-[10px] flex items-center justify-center shrink-0 tabular-nums ${
                                idx === 0
                                  ? 'bg-amber-500 text-white'
                                  : idx === 1
                                    ? 'bg-slate-400 text-white'
                                    : idx === 2
                                      ? 'bg-amber-700 text-white'
                                      : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <span className="truncate font-semibold text-slate-800">
                              {p.studentName}
                            </span>
                            {studentAnswerIsCorrect === true && (
                              <span title="Chọn đúng" className="inline-flex shrink-0">
                                <CheckCircle2 size={14} className="text-emerald-600" />
                              </span>
                            )}
                            {studentAnswerIsCorrect === false && (
                              <span title="Chọn sai" className="inline-flex shrink-0">
                                <XCircle size={14} className="text-rose-600" />
                              </span>
                            )}
                          </div>
                          <span className="font-mono font-extrabold text-indigo-700 shrink-0 tabular-nums">
                            {p.score || 0}đ
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* FINISHED PODIUM */}
          {currentQuiz.status === 'finished' && (
            <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 space-y-4 shadow-2xs">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                    <Trophy size={22} />
                  </div>
                  <div>
                    <h5 className="font-extrabold text-base text-slate-900">Bảng Vàng Chung Cuộc</h5>
                    <p className="text-xs text-slate-500 tabular-nums">
                      Tổng cộng {currentQuiz.questions.length} câu hỏi · {leaderboard.length} thí sinh tham dự
                    </p>
                  </div>
                </div>
              </div>

              {leaderboard.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Không có học sinh nào nộp đáp án trong phiên này.
                </p>
              ) : (
                <div className="space-y-2">
                  {leaderboard.map((p, idx) => {
                    const isMe = (p.studentId || '').trim().toLowerCase() === normCurrentUserId;
                    return (
                      <div
                        key={p.studentId}
                        className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                          idx === 0
                            ? 'bg-amber-50/85 border-amber-300'
                            : idx === 1
                              ? 'bg-slate-50 border-slate-300'
                              : idx === 2
                                ? 'bg-orange-50/60 border-orange-200'
                                : isMe
                                  ? 'bg-indigo-50 border-indigo-200'
                                  : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-lg font-extrabold text-xs flex items-center justify-center shrink-0 tabular-nums ${
                              idx === 0
                                ? 'bg-amber-500 text-white'
                                : idx === 1
                                  ? 'bg-slate-500 text-white'
                                  : idx === 2
                                    ? 'bg-orange-600 text-white'
                                    : 'bg-slate-100 border border-slate-200 text-slate-600'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <span className="font-bold text-sm text-slate-900 block truncate">
                              {p.studentName}
                              {isMe ? ' (Bạn)' : ''}
                            </span>
                            <span className="text-[11px] text-slate-600 tabular-nums">
                              Đúng trọn {p.correctCount || 0}/{currentQuiz.questions.length} câu
                            </span>
                          </div>
                        </div>
                        <span className="font-mono font-extrabold text-base text-indigo-700 shrink-0 tabular-nums">
                          {p.score || 0} điểm
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
};

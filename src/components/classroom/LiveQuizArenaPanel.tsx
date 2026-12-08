import React, { useEffect, useMemo, useState } from 'react';
import {
  Exam,
  LiveQuizParticipant,
  LiveQuizSession,
  Question,
  UserRole,
} from '../../types/math';
import { isAnswerEquivalent } from '../../lib/scoringEngine';
import { dbFetchLiveQuizzes } from '../../services/dbSyncService';
import { MathView } from '../MathView';
import { ExamImage } from '../common/ExamImage';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Flame,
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
}

function getLegacyOptions(q: Question): LiveQuestionOption[] {
  const rec = q as unknown as { options?: LiveQuestionOption[] };
  return Array.isArray(rec.options) ? rec.options : [];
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
  if (q.part === 'part_1_mcq' || q.part === 'part_3_short_answer') return true;
  if (q.part !== 'part_2_true_false' && getLegacyOptions(q).length > 0) return true;
  return false;
}

function isQuestionMcq(q: Question | null): boolean {
  if (!q) return false;
  if (q.part === 'part_1_mcq') return true;
  return q.part !== 'part_3_short_answer' && q.part !== 'part_2_true_false' && getLegacyOptions(q).length > 0;
}

function evaluateLiveQuestionAnswer(question: Question | null, rawAnswer: string | undefined): boolean | null {
  if (!question || rawAnswer === undefined) return null;
  const cleanAns = String(rawAnswer).trim();
  const expected = getQuestionCorrectAnswer(question);
  if (!cleanAns || !expected) return null;
  if (isQuestionMcq(question)) {
    return cleanAns.toUpperCase() === expected.toUpperCase();
  }
  return isAnswerEquivalent(cleanAns, expected);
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
  }, [classId]);

  const currentQuiz = useMemo(() => {
    if (selectedQuizId) {
      const found = classQuizzes.find((q) => q.id === selectedQuizId);
      if (found) return found;
    }
    return activeOrLatestQuiz;
  }, [classQuizzes, selectedQuizId, activeOrLatestQuiz]);

  // Form tạo phòng thi Live mới (Giáo viên)
  const eligibleExams = useMemo(() => {
    return (examsList || []).filter((ex) => (ex.questions || []).some(isLiveCompatibleQuestion));
  }, [examsList]);

  const [sourceExamId, setSourceExamId] = useState<string>('');
  const [quizTitle, setQuizTitle] = useState<string>('');
  const [secondsPerQuestion, setSecondsPerQuestion] = useState<number>(30);
  const [maxQuestionCount, setMaxQuestionCount] = useState<number>(10);
  const [createError, setCreateError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [isUpdatingRoom, setIsUpdatingRoom] = useState<boolean>(false);

  // Trạng thái trả lời của học sinh
  const [shortAnswerInput, setShortAnswerInput] = useState<string>('');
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

  // Đếm ngược mượt mỗi 300ms khi câu hỏi đang diễn ra
  useEffect(() => {
    if (!currentQuiz || currentQuiz.status !== 'in_progress') return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 300);
    return () => clearInterval(timer);
  }, [currentQuiz?.id, currentQuiz?.status, currentQuiz?.currentQuestionIndex, currentQuiz?.questionStartedAt]);

  // Reset input trả lời ngắn khi chuyển câu
  useEffect(() => {
    setShortAnswerInput('');
    setActionError(null);
  }, [currentQuiz?.id, currentQuiz?.currentQuestionIndex]);

  const handleManualSync = async () => {
    setIsSyncingRooms(true);
    try {
      await dbFetchLiveQuizzes();
    } finally {
      setTimeout(() => setIsSyncingRooms(false), 350);
    }
  };

  const currentQuestion: Question | null = useMemo(() => {
    if (!currentQuiz || !Array.isArray(currentQuiz.questions)) return null;
    return currentQuiz.questions[currentQuiz.currentQuestionIndex] || null;
  }, [currentQuiz]);

  const totalSec = Math.max(10, currentQuiz?.secondsPerQuestion || 30);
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

  const leaderboard: LiveQuizParticipant[] = useMemo(() => {
    if (!currentQuiz?.participants) return [];
    // Gộp phòng trường hợp có dữ liệu cũ trùng studentId không phân biệt hoa thường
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

  const currentQKey = currentQuiz ? String(currentQuiz.currentQuestionIndex) : '0';
  const localAttempt = currentQuiz ? localAnsweredMap[`${currentQuiz.id}_${currentQKey}`] : undefined;
  const submittedAnswerForCurrentQ =
    myParticipantRecord?.answeredIndices?.[currentQKey] ?? localAttempt?.answer;
  const evaluatedSubmittedIsCorrect = useMemo(() => {
    if (localAttempt !== undefined) return localAttempt.isCorrect;
    return evaluateLiveQuestionAnswer(currentQuestion, submittedAnswerForCurrentQ);
  }, [localAttempt, currentQuestion, submittedAnswerForCurrentQ]);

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
    if (!onSaveLiveQuiz) return;
    setCreateError(null);

    const exam = eligibleExams.find((ex) => ex.id === sourceExamId);
    if (!exam) {
      setCreateError('Vui lòng chọn đề thi nguồn có câu trắc nghiệm hoặc trả lời ngắn.');
      return;
    }

    const pickedQuestions: Question[] = (exam.questions || [])
      .filter(isLiveCompatibleQuestion)
      .slice(0, Math.max(1, Math.min(25, maxQuestionCount)))
      .map((q, idx) => {
        if (q.part === 'part_1_mcq' || q.part === 'part_3_short_answer') {
          return { ...q, questionNumber: idx + 1 };
        }
        return {
          ...(q as unknown as Record<string, unknown>),
          part: 'part_1_mcq',
          questionNumber: idx + 1,
        } as unknown as Question;
      });

    if (pickedQuestions.length === 0) {
      setCreateError('Đề thi được chọn không có câu hỏi trắc nghiệm hoặc trả lời ngắn.');
      return;
    }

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
        secondsPerQuestion: Math.max(10, Math.min(120, secondsPerQuestion)),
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
    }
  };

  const handleStartQuiz = async () => {
    if (!currentQuiz || !onSaveLiveQuiz || isUpdatingRoom) return;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      await onSaveLiveQuiz({
        ...currentQuiz,
        status: 'in_progress',
        currentQuestionIndex: 0,
        questionStartedAt: new Date().toISOString(),
      });
    } catch {
      setActionError('Không thể bắt đầu trận đấu lúc này. Vui lòng thử lại.');
    } finally {
      setIsUpdatingRoom(false);
    }
  };

  const handleNextQuestion = async () => {
    if (!currentQuiz || !onSaveLiveQuiz || isUpdatingRoom) return;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      const nextIdx = currentQuiz.currentQuestionIndex + 1;
      if (nextIdx >= currentQuiz.questions.length) {
        await onSaveLiveQuiz({
          ...currentQuiz,
          status: 'finished',
        });
      } else {
        await onSaveLiveQuiz({
          ...currentQuiz,
          currentQuestionIndex: nextIdx,
          questionStartedAt: new Date().toISOString(),
        });
      }
    } catch {
      setActionError('Không thể chuyển câu tiếp theo. Vui lòng thử lại.');
    } finally {
      setIsUpdatingRoom(false);
    }
  };

  const handleFinishQuiz = async () => {
    if (!currentQuiz || !onSaveLiveQuiz || isUpdatingRoom) return;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      await onSaveLiveQuiz({
        ...currentQuiz,
        status: 'finished',
      });
    } finally {
      setIsUpdatingRoom(false);
    }
  };

  const handleReplayQuiz = async () => {
    if (!currentQuiz || !onSaveLiveQuiz || isUpdatingRoom) return;
    setIsUpdatingRoom(true);
    setActionError(null);
    try {
      setLocalAnsweredMap({});
      await onSaveLiveQuiz({
        ...currentQuiz,
        id: `lq_${Date.now()}`,
        status: 'waiting',
        currentQuestionIndex: 0,
        questionStartedAt: undefined,
        participants: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      void dbFetchLiveQuizzes();
    } finally {
      setIsUpdatingRoom(false);
    }
  };

  const handleJoinLobby = async () => {
    if (!currentQuiz || !onSubmitLiveQuizAnswer) return;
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

    const isCorrect = evaluateLiveQuestionAnswer(currentQuestion, cleanAns) === true;
    const speedBonus = isCorrect ? Math.round((remainingSeconds / totalSec) * 50) : 0;
    const scoreDelta = isCorrect ? 100 + speedBonus : 0;

    setIsSubmittingAns(true);
    setLocalAnsweredMap((prev) => ({
      ...prev,
      [`${currentQuiz.id}_${currentQKey}`]: { answer: cleanAns, isCorrect, scoreDelta },
    }));

    try {
      await onSubmitLiveQuizAnswer({
        quizId: currentQuiz.id,
        studentId: currentUserId,
        studentName: currentUserName,
        questionIndex: currentQuiz.currentQuestionIndex,
        answer: cleanAns,
        isCorrect,
        scoreDelta,
      });
    } finally {
      setIsSubmittingAns(false);
    }
  };

  const isCurrentQuestionMcq = isQuestionMcq(currentQuestion);
  const revealAnswer = isTeacher || remainingSeconds === 0;

  return (
    <div className="p-4 sm:p-6 space-y-5 flex-1 animate-in fade-in duration-150">
      {/* Header */}
      <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-indigo-50 via-violet-50/70 to-blue-50 border border-indigo-200/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Zap size={20} />
          </div>
          <div className="min-w-0">
            <h3 className="font-extrabold text-base text-slate-900 truncate">
              Đấu Trường Live — {className}
            </h3>
            <p className="text-xs text-slate-600">
              Thi đấu tốc độ theo thời gian thực · Tự động đồng bộ đáp án & bảng xếp hạng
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
                Kho đề của bạn hiện chưa có đề nào chứa câu hỏi Trắc nghiệm (Phần I) hoặc Trả lời ngắn (Phần III). Hãy tạo hoặc tải đề thi ở mục Kho Đề Thi trước nhé.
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

            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">Số câu hỏi (Phần I & III)</label>
              <select
                value={maxQuestionCount}
                onChange={(e) => setMaxQuestionCount(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-indigo-500"
              >
                {[5, 10, 15, 20, 25].map((n) => (
                  <option key={n} value={n}>
                    Tối đa {n} câu
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">Thời gian mỗi câu</label>
              <select
                value={secondsPerQuestion}
                onChange={(e) => setSecondsPerQuestion(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-indigo-500"
              >
                {[15, 20, 30, 45, 60, 90].map((s) => (
                  <option key={s} value={s}>
                    {s} giây / câu
                  </option>
                ))}
              </select>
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
              </div>
              <h4 className="text-base font-extrabold text-slate-900 mt-0.5 truncate">{currentQuiz.title}</h4>
            </div>

            {isTeacher && (
              <div className="flex flex-wrap items-center gap-2">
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
                      onClick={handleNextQuestion}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs cursor-pointer"
                    >
                      <SkipForward size={14} />
                      <span>
                        {currentQuiz.currentQuestionIndex + 1 >= currentQuiz.questions.length
                          ? 'Kết Thúc & Tổng Kết'
                          : 'Chuyển Câu Tiếp Theo'}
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
              <div className="lg:col-span-2 p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-4">
                {/* Progress Strip & Timer */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-xs tabular-nums">
                        Câu {currentQuiz.currentQuestionIndex + 1} / {currentQuiz.questions.length}
                      </span>
                      <span className="text-xs font-medium text-slate-500">
                        {isCurrentQuestionMcq ? 'Trắc nghiệm 4 lựa chọn' : 'Trả lời ngắn'}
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

                {/* Options / Answer Input */}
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
                          <div className="text-xs flex-1 min-w-0 leading-relaxed">
                            {opt.text && <MathView math={opt.text} />}
                            {opt.latex && <MathView math={opt.latex} block />}
                          </div>
                        </button>
                      );
                    })}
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
                            <span className="font-mono text-sm">{getQuestionCorrectAnswer(currentQuestion)}</span>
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
                      evaluatedSubmittedIsCorrect === true
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : evaluatedSubmittedIsCorrect === false
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-blue-50 border-blue-200 text-blue-800'
                    }`}
                  >
                    {evaluatedSubmittedIsCorrect === true ? (
                      <>
                        <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                        <span>
                          Chính xác!
                          {localAttempt?.scoreDelta ? ` (+${localAttempt.scoreDelta} điểm)` : ''} Chờ giáo viên chuyển câu tiếp theo...
                        </span>
                      </>
                    ) : evaluatedSubmittedIsCorrect === false ? (
                      <>
                        <XCircle size={16} className="text-rose-600 shrink-0" />
                        <span>
                          Chưa chính xác (đã chọn: <strong className="font-mono">{submittedAnswerForCurrentQ}</strong>). Chờ giáo viên chuyển câu...
                        </span>
                      </>
                    ) : (
                      <span>
                        Đã ghi nhận đáp án: <strong className="font-mono">{submittedAnswerForCurrentQ}</strong>. Chờ câu tiếp theo...
                      </span>
                    )}
                  </div>
                )}

                {!isTeacher && submittedAnswerForCurrentQ === undefined && remainingSeconds === 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                    <Clock size={15} className="shrink-0" />
                    <span>Đã hết thời gian cho câu này. Chờ giáo viên bấm chuyển câu tiếp theo.</span>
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
                      const hasAnsweredCurrent =
                        p.answeredIndices && p.answeredIndices[currentQKey] !== undefined;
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
                            {hasAnsweredCurrent && (
                              <span title="Đã chốt đáp án câu hiện tại" className="inline-flex shrink-0">
                                <CheckCircle2 size={12} className="text-emerald-600" />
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
                              Đúng {p.correctCount || 0}/{currentQuiz.questions.length} câu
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
  );
};

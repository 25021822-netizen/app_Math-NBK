import React, { useEffect, useMemo, useState } from 'react';
import {
  Exam,
  LiveQuizParticipant,
  LiveQuizSession,
  Question,
  UserRole,
} from '../../types/math';
import { isAnswerEquivalent } from '../../lib/scoringEngine';
import { MathView } from '../MathView';
import { ExamImage } from '../common/ExamImage';
import {
  Award,
  CheckCircle2,
  Clock,
  Flame,
  Play,
  Plus,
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
      .filter((q) => q.classId === classId)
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
  const currentQuiz = useMemo(() => {
    if (selectedQuizId) {
      const found = classQuizzes.find((q) => q.id === selectedQuizId);
      if (found) return found;
    }
    return activeOrLatestQuiz;
  }, [classQuizzes, selectedQuizId, activeOrLatestQuiz]);

  // Form tạo phòng thi Live mới (Giáo viên)
  const eligibleExams = useMemo(() => {
    return (examsList || []).filter((ex) =>
      (ex.questions || []).some((q) => q.part === 'part_1_mcq' || q.part === 'part_3_short_answer')
    );
  }, [examsList]);

  const [showCreateForm, setShowCreateForm] = useState<boolean>(false);
  const [sourceExamId, setSourceExamId] = useState<string>('');
  const [quizTitle, setQuizTitle] = useState<string>('');
  const [secondsPerQuestion, setSecondsPerQuestion] = useState<number>(30);
  const [maxQuestionCount, setMaxQuestionCount] = useState<number>(10);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState<boolean>(false);

  // Trạng thái trả lời của học sinh
  const [shortAnswerInput, setShortAnswerInput] = useState<string>('');
  const [localAnsweredMap, setLocalAnsweredMap] = useState<Record<string, { answer: string; isCorrect: boolean; scoreDelta: number }>>({});
  const [isSubmittingAns, setIsSubmittingAns] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!sourceExamId && eligibleExams.length > 0) {
      setSourceExamId(eligibleExams[0].id);
      setQuizTitle(`Đấu trường Live: ${eligibleExams[0].title}`);
    }
  }, [eligibleExams, sourceExamId]);

  useEffect(() => {
    if (!currentQuiz || currentQuiz.status !== 'in_progress') return;
    const timer = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(timer);
  }, [currentQuiz?.id, currentQuiz?.status]);

  // Reset input trả lời ngắn khi chuyển câu
  useEffect(() => {
    setShortAnswerInput('');
  }, [currentQuiz?.id, currentQuiz?.currentQuestionIndex]);

  const currentQuestion: Question | null = useMemo(() => {
    if (!currentQuiz || !Array.isArray(currentQuiz.questions)) return null;
    return currentQuiz.questions[currentQuiz.currentQuestionIndex] || null;
  }, [currentQuiz]);

  const remainingSeconds = useMemo(() => {
    if (!currentQuiz || currentQuiz.status !== 'in_progress') return 0;
    const startedAt = currentQuiz.questionStartedAt ? new Date(currentQuiz.questionStartedAt).getTime() : nowMs;
    const elapsed = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
    return Math.max(0, (currentQuiz.secondsPerQuestion || 30) - elapsed);
  }, [currentQuiz, nowMs]);

  const leaderboard: LiveQuizParticipant[] = useMemo(() => {
    if (!currentQuiz?.participants) return [];
    return Object.values(currentQuiz.participants).sort((a, b) => {
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      return (b.correctCount || 0) - (a.correctCount || 0);
    });
  }, [currentQuiz?.participants]);

  const normCurrentUserId = (currentUserId || '').trim().toLowerCase();
  const myParticipantRecord = useMemo(() => {
    const participants = currentQuiz?.participants;
    if (!participants) return undefined;
    if (participants[currentUserId]) return participants[currentUserId];
    return Object.values(participants).find(
      (p) => (p.studentId || '').trim().toLowerCase() === normCurrentUserId
    );
  }, [currentQuiz?.participants, currentUserId, normCurrentUserId]);
  const currentQKey = currentQuiz ? String(currentQuiz.currentQuestionIndex) : '0';
  const localAttempt = currentQuiz ? localAnsweredMap[`${currentQuiz.id}_${currentQKey}`] : undefined;
  const submittedAnswerForCurrentQ =
    myParticipantRecord?.answeredIndices?.[currentQKey] ?? localAttempt?.answer;
  const hasJoinedLobby = Boolean(myParticipantRecord || localAnsweredMap[`${currentQuiz?.id}_-1`]);

  const answeredCurrentQuestionCount = useMemo(() => {
    if (!currentQuiz?.participants) return 0;
    return Object.values(currentQuiz.participants).filter(
      (p) => p.answeredIndices && p.answeredIndices[currentQKey] !== undefined
    ).length;
  }, [currentQuiz?.participants, currentQKey]);

  const handleCreateLiveQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveLiveQuiz) return;
    setCreateError(null);

    const exam = eligibleExams.find((ex) => ex.id === sourceExamId);
    if (!exam) {
      setCreateError('Vui lòng chọn đề thi nguồn có câu trắc nghiệm hoặc trả lời ngắn.');
      return;
    }

    const pickedQuestions = (exam.questions || [])
      .filter((q) => q.part === 'part_1_mcq' || q.part === 'part_3_short_answer')
      .slice(0, Math.max(1, Math.min(25, maxQuestionCount)))
      .map((q, idx) => ({ ...q, questionNumber: idx + 1 }));

    if (pickedQuestions.length === 0) {
      setCreateError('Đề thi được chọn không có câu hỏi Phần I hoặc Phần III.');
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
      await onSaveLiveQuiz(newQuiz);
      setSelectedQuizId(newQuiz.id);
      setShowCreateForm(false);
    } finally {
      setIsCreating(false);
    }
  };

  const handleStartQuiz = async () => {
    if (!currentQuiz || !onSaveLiveQuiz) return;
    await onSaveLiveQuiz({
      ...currentQuiz,
      status: 'in_progress',
      currentQuestionIndex: 0,
      questionStartedAt: new Date().toISOString(),
    });
  };

  const handleNextQuestion = async () => {
    if (!currentQuiz || !onSaveLiveQuiz) return;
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
  };

  const handleFinishQuiz = async () => {
    if (!currentQuiz || !onSaveLiveQuiz) return;
    await onSaveLiveQuiz({
      ...currentQuiz,
      status: 'finished',
    });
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

    let isCorrect = false;
    if (currentQuestion.part === 'part_1_mcq') {
      isCorrect =
        cleanAns.toUpperCase() === String(currentQuestion.correctAnswer || '').trim().toUpperCase();
    } else if (currentQuestion.part === 'part_3_short_answer') {
      isCorrect = isAnswerEquivalent(cleanAns, String(currentQuestion.correctAnswer || '').trim());
    }

    const totalSec = Math.max(10, currentQuiz.secondsPerQuestion || 30);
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

  return (
    <div className="p-5 sm:p-6 space-y-5 flex-1 animate-in fade-in duration-150">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Zap size={20} />
          </div>
          <div>
            <h3 className="font-extrabold text-base text-slate-900">Đấu Trường Live — {className}</h3>
            <p className="text-xs text-slate-500">
              Thi đấu trắc nghiệm tốc độ theo thời gian thực · Thưởng điểm tốc độ & bảng xếp hạng trực tiếp
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {classQuizzes.length > 1 && (
            <select
              value={currentQuiz?.id || ''}
              onChange={(e) => setSelectedQuizId(e.target.value)}
              className="h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 focus:outline-none max-w-[200px]"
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
          {isTeacher && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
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
          className="p-4 sm:p-5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3 text-xs"
        >
          <h4 className="font-extrabold text-indigo-950 text-sm">Mở Phòng Đấu Trường Live Mới</h4>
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
                onChange={(e) => {
                  setSourceExamId(e.target.value);
                  const found = eligibleExams.find((ex) => ex.id === e.target.value);
                  if (found) setQuizTitle(`Đấu trường Live: ${found.title}`);
                }}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none"
              >
                {eligibleExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">Tên phiên thi đấu</label>
              <input
                type="text"
                value={quizTitle}
                onChange={(e) => setQuizTitle(e.target.value)}
                placeholder="VD: Khởi động Hàm số 12A1"
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">Số câu hỏi (Phần I & III)</label>
              <select
                value={maxQuestionCount}
                onChange={(e) => setMaxQuestionCount(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none"
              >
                {[5, 10, 15, 20].map((n) => (
                  <option key={n} value={n}>
                    {n} câu
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">Thời gian mỗi câu</label>
              <select
                value={secondsPerQuestion}
                onChange={(e) => setSecondsPerQuestion(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none"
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
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700"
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

      {/* Nội dung phòng thi đấu hiện tại */}
      {!currentQuiz ? (
        <div className="py-14 text-center space-y-3 bg-slate-50 rounded-3xl border border-dashed border-slate-200 px-6">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
            <Zap size={28} />
          </div>
          <h4 className="font-extrabold text-sm text-slate-800">
            Chưa Có Phiên Đấu Trường Live Nào
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {isTeacher
              ? 'Bấm "Tạo Phòng Live" để mở một trận thi đấu tốc độ trực tiếp ngay trong lớp học từ các đề thi hiện có.'
              : 'Khi giáo viên mở phòng Đấu Trường Live trong lớp, đề thi và bảng xếp hạng trực tiếp sẽ xuất hiện tại đây.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Status Banner */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider">
                <span
                  className={
                    currentQuiz.status === 'in_progress'
                      ? 'text-emerald-600'
                      : currentQuiz.status === 'waiting'
                      ? 'text-amber-600'
                      : 'text-slate-500'
                  }
                >
                  {currentQuiz.status === 'in_progress'
                    ? 'Đang diễn ra trực tiếp'
                    : currentQuiz.status === 'waiting'
                    ? 'Đang mở phòng chờ'
                    : 'Trận đấu đã kết thúc'}
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-500">{currentQuiz.questions.length} câu hỏi</span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-500">{leaderboard.length} học sinh tham gia</span>
              </div>
              <h4 className="text-base font-black text-slate-900 mt-0.5">{currentQuiz.title}</h4>
            </div>

            {isTeacher && (
              <div className="flex flex-wrap items-center gap-2">
                {currentQuiz.status === 'waiting' && (
                  <button
                    type="button"
                    onClick={handleStartQuiz}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <Play size={14} />
                    <span>Bắt Đầu Ngay</span>
                  </button>
                )}
                {currentQuiz.status === 'in_progress' && (
                  <>
                    <button
                      type="button"
                      onClick={handleNextQuestion}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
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
                      onClick={handleFinishQuiz}
                      className="px-3 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
                    >
                      Dừng Sớm
                    </button>
                  </>
                )}
                {onDeleteLiveQuiz && (
                  <button
                    type="button"
                    onClick={() => onDeleteLiveQuiz(currentQuiz.id)}
                    className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 cursor-pointer"
                    title="Xóa phòng thi này"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* WAITING ROOM */}
          {currentQuiz.status === 'waiting' && (
            <div className="p-6 rounded-3xl bg-indigo-50/60 border border-indigo-200 text-center space-y-4">
              <Users size={36} className="mx-auto text-indigo-600" />
              <div className="space-y-1">
                <h5 className="font-black text-base text-indigo-950">
                  Phòng Chờ Đấu Trường Đang Sẵn Sàng
                </h5>
                <p className="text-xs text-indigo-700 max-w-md mx-auto">
                  {isTeacher
                    ? `Đã có ${leaderboard.length} học sinh vào phòng chờ. Nhấn "Bắt Đầu Ngay" khi cả lớp đã sẵn sàng.`
                    : hasJoinedLobby
                    ? 'Bạn đã vào phòng chờ. Hãy giữ màn hình này để nhận câu hỏi ngay khi giáo viên bắt đầu!'
                    : 'Nhấn tham gia phòng chờ để ghi danh trước khi giáo viên phát đề.'}
                </p>
              </div>
              {!isTeacher && !hasJoinedLobby && (
                <button
                  type="button"
                  onClick={handleJoinLobby}
                  className="px-6 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs cursor-pointer"
                >
                  Tham Gia Phòng Chờ
                </button>
              )}
              {leaderboard.length > 0 && (
                <div className="pt-2 flex flex-wrap justify-center gap-2">
                  {leaderboard.map((p) => (
                    <span
                      key={p.studentId}
                      className="px-3 py-1 rounded-xl bg-white border border-indigo-200 text-xs font-bold text-indigo-900"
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
              <div className="lg:col-span-2 p-5 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <span className="text-xs font-extrabold text-indigo-700">
                    Câu {currentQuiz.currentQuestionIndex + 1} / {currentQuiz.questions.length}
                  </span>
                  <div className="flex items-center gap-3 text-xs font-mono font-black">
                    <span className="text-slate-500 font-sans font-semibold">
                      Đã trả lời: {answeredCurrentQuestionCount}/{leaderboard.length || 0}
                    </span>
                    <span
                      className={`px-3 py-1 rounded-xl flex items-center gap-1.5 ${
                        remainingSeconds <= 5
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-blue-50 text-blue-700'
                      }`}
                    >
                      <Clock size={14} />
                      <span>{remainingSeconds}s</span>
                    </span>
                  </div>
                </div>

                <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                  <MathView math={currentQuestion.prompt} />
                </div>
                {currentQuestion.latex && <MathView math={currentQuestion.latex} block />}
                {(currentQuestion.pdfAttachmentUrl || currentQuestion.imageAttachment) && (
                  <ExamImage
                    src={currentQuestion.pdfAttachmentUrl || currentQuestion.imageAttachment}
                    alt="Hình câu hỏi"
                    className="max-h-48 rounded-xl border border-slate-200 bg-white object-contain"
                  />
                )}
                {currentQuestion.optionsAttachmentUrl && (
                  <ExamImage
                    src={currentQuestion.optionsAttachmentUrl}
                    alt="Đáp án"
                    className="max-h-48 rounded-xl border border-slate-200 bg-white object-contain"
                  />
                )}

                {currentQuestion.part === 'part_1_mcq' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {(currentQuestion.options || []).map((opt) => {
                      const isPicked = submittedAnswerForCurrentQ === opt.key;
                      const isCorrectOpt =
                        String(currentQuestion.correctAnswer || '').trim().toUpperCase() === opt.key;
                      const reveal = isTeacher || (submittedAnswerForCurrentQ !== undefined && remainingSeconds === 0);
                      let cls = 'border-slate-200 bg-slate-50/70 hover:border-indigo-400 hover:bg-indigo-50/50';
                      if (reveal && isCorrectOpt) {
                        cls = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-bold';
                      } else if (isPicked) {
                        cls = 'border-indigo-600 bg-indigo-50 text-indigo-950 font-bold ring-2 ring-indigo-200';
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
                          className={`p-3 rounded-2xl border text-left flex items-start gap-2.5 transition-all cursor-pointer disabled:cursor-default ${cls}`}
                        >
                          <span className="w-6 h-6 rounded-lg bg-white border border-slate-300 font-black text-xs flex items-center justify-center shrink-0">
                            {opt.key}
                          </span>
                          <div className="text-xs flex-1 min-w-0">
                            {opt.text && <MathView math={opt.text} />}
                            {opt.latex && <MathView math={opt.latex} block />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2 pt-1">
                    {isTeacher ? (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900">
                        Đáp án chuẩn:{' '}
                        <span className="font-mono">
                          {currentQuestion.part === 'part_3_short_answer'
                            ? currentQuestion.correctAnswer
                            : 'Đúng / Sai'}
                        </span>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          maxLength={4}
                          disabled={submittedAnswerForCurrentQ !== undefined || remainingSeconds <= 0}
                          value={submittedAnswerForCurrentQ ?? shortAnswerInput}
                          onChange={(e) => setShortAnswerInput(e.target.value)}
                          placeholder="Nhập kết quả ngắn (tối đa 4 ký tự)..."
                          className="flex-1 h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold text-sm focus:border-indigo-600 focus:outline-none"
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
                          <span>Gửi</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!isTeacher && submittedAnswerForCurrentQ !== undefined && (
                  <div
                    className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                      localAttempt
                        ? localAttempt.isCorrect
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-blue-50 border-blue-200 text-blue-800'
                    }`}
                  >
                    {localAttempt ? (
                      localAttempt.isCorrect ? (
                        <>
                          <CheckCircle2 size={16} />
                          <span>Chính xác! +{localAttempt.scoreDelta} điểm (đã cộng tốc độ). Chờ giáo viên chuyển câu...</span>
                        </>
                      ) : (
                        <>
                          <XCircle size={16} />
                          <span>Chưa chính xác (đã chọn: {submittedAnswerForCurrentQ}). Chờ giáo viên chuyển câu...</span>
                        </>
                      )
                    ) : (
                      <span>Đã ghi nhận đáp án: {submittedAnswerForCurrentQ}. Chờ câu tiếp theo...</span>
                    )}
                  </div>
                )}
              </div>

              {/* Live Mini Leaderboard */}
              <div className="p-4 rounded-3xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Flame size={15} className="text-amber-500" />
                    <span>Bảng Điểm Trực Tiếp</span>
                  </span>
                  <span className="text-[11px] font-bold text-slate-500">{leaderboard.length} HS</span>
                </div>
                {leaderboard.length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic py-4 text-center">
                    Chưa có học sinh nào ghi điểm...
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                    {leaderboard.slice(0, 10).map((p, idx) => (
                      <div
                        key={p.studentId}
                        className={`px-3 py-2 rounded-xl border flex items-center justify-between text-xs ${
                          (p.studentId || '').trim().toLowerCase() === normCurrentUserId
                            ? 'bg-indigo-50 border-indigo-300 font-bold'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-5 h-5 rounded-md font-black text-[10px] flex items-center justify-center shrink-0 ${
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
                          <span className="truncate font-semibold text-slate-800">{p.studentName}</span>
                        </div>
                        <span className="font-mono font-black text-indigo-700 shrink-0">{p.score}đ</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* FINISHED PODIUM */}
          {currentQuiz.status === 'finished' && (
            <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-4 shadow-xs">
              <div className="flex items-center gap-2.5">
                <Trophy size={24} className="text-amber-500" />
                <div>
                  <h5 className="font-black text-base text-slate-900">Bảng Vàng Chung Cuộc</h5>
                  <p className="text-xs text-slate-500">
                    Tổng cộng {currentQuiz.questions.length} câu hỏi · {leaderboard.length} thí sinh tham dự
                  </p>
                </div>
              </div>

              {leaderboard.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">Không có học sinh nào nộp đáp án trong phiên này.</p>
              ) : (
                <div className="space-y-2">
                  {leaderboard.map((p, idx) => (
                    <div
                      key={p.studentId}
                      className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                        idx === 0
                          ? 'bg-amber-50/80 border-amber-300'
                          : (p.studentId || '').trim().toLowerCase() === normCurrentUserId
                          ? 'bg-indigo-50 border-indigo-200'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-xl font-black text-xs flex items-center justify-center shrink-0 ${
                            idx === 0
                              ? 'bg-amber-500 text-white'
                              : idx === 1
                              ? 'bg-slate-400 text-white'
                              : idx === 2
                              ? 'bg-amber-700 text-white'
                              : 'bg-white border border-slate-200 text-slate-600'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <span className="font-extrabold text-sm text-slate-900 block truncate">
                            {p.studentName}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Đúng {p.correctCount}/{currentQuiz.questions.length} câu
                          </span>
                        </div>
                      </div>
                      <span className="font-mono font-black text-base text-indigo-700 shrink-0">
                        {p.score} điểm
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

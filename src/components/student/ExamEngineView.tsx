import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Exam,
  Question,
  CheatLog,
  StudentExamSubmission,
  InteractiveEmbedConfig,
  canStudentViewExamScore,
} from '../../types/math';
import { gradeExamSubmissionAnswers, validatePart3ShortAnswerFormat, isAnswerEquivalent } from '../../lib/scoringEngine';
import { MathView } from '../MathView';
import { ExamImage } from '../common/ExamImage';
import { ConfettiCelebration } from '../common/ConfettiCelebration';
import { InteractiveEmbedButton, InteractiveEmbedModal } from '../common/InteractiveEmbedModal';
import {
  Clock,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Award,
  RotateCcw,
  Send,
  FileCheck,
  History,
  Calendar,
  Lock,
  BookOpen,
  Users,
  Paperclip,
  ZoomIn,
  X,
  Sparkles,
  Maximize,
  Minimize,
  ArrowLeft,
  Eye,
  EyeOff,
  Flag,
  LayoutGrid,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Trash2,
  PenTool,
} from 'lucide-react';

interface ExamEngineViewProps {
  onRecordCheatLog: (log: CheatLog) => void;
  examsList?: Exam[];
  activeExamId?: string;
  onSelectExamId?: (id: string) => void;
  onSubmitExam?: (submission: StudentExamSubmission) => void;
  onViewHistory?: () => void;
  onExitExam?: () => void;
  studentProfile?: { id: string; name: string; email: string };
  defaultClassId?: string;
  submissions?: StudentExamSubmission[];
  isTeacherPreview?: boolean;
}

const DUMMY_EMPTY_EXAM: Exam = {
  id: '',
  title: 'Chưa có đề thi',
  grade: 12,
  year: 2025,
  durationMinutes: 90,
  totalPoints: 10,
  status: 'draft',
  createdBy: '',
  createdAt: '',
  questions: [],
};

export const ExamEngineView: React.FC<ExamEngineViewProps> = ({
  onRecordCheatLog,
  examsList = [],
  activeExamId,
  onSelectExamId,
  onSubmitExam,
  onViewHistory,
  onExitExam,
  studentProfile,
  defaultClassId = 'cls_12a1',
  submissions = [],
  isTeacherPreview = false,
}) => {
  const currentExam = examsList.find((e) => e.id === activeExamId) || examsList[0] || DUMMY_EMPTY_EXAM;
  const [exam, setExam] = useState<Exam>(currentExam);
  const [timeLeft, setTimeLeft] = useState<number>((currentExam.durationMinutes || 90) * 60);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [infractionCount, setInfractionCount] = useState<number>(0);
  const [showWarningModal, setShowWarningModal] = useState<boolean>(false);
  const [warningMessage, setWarningMessage] = useState<string>('');
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [isDisqualified, setIsDisqualified] = useState<boolean>(false);
  const [scoreReport, setScoreReport] = useState<any | null>(null);
  // Bật / tắt xem đáp án chi tiết khi nộp bài xong
  const [showDetailedAnswers, setShowDetailedAnswers] = useState<boolean>(true);
  // Danh sách ID các câu hỏi được đánh dấu xem lại
  const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<Set<string>>(() => new Set());
  // Bộ lọc bảng câu hỏi (Tất cả / Chưa làm / Đã làm / Đánh dấu)
  const [paletteFilter, setPaletteFilter] = useState<'all' | 'unanswered' | 'answered' | 'flagged'>('all');
  // Thu gọn/mở rộng bảng câu hỏi trên màn hình nhỏ
  const [isPaletteExpandedMobile, setIsPaletteExpandedMobile] = useState<boolean>(true);
  // Highlight tạm thời câu hỏi vừa nhảy tới
  const [highlightedQuestionId, setHighlightedQuestionId] = useState<string | null>(null);
  // Chỉ số câu hỏi hiện tại khi bật chế độ "Hiện từng câu một (kiểu phòng Live)"
  const [activeQuestionIndex, setActiveQuestionIndex] = useState<number>(0);
  // Cho phép chuyển sang xem toàn bộ đề sau khi đã nộp bài (khi đề gốc ở chế độ từng câu một)
  const [reviewFullListAfterSubmit, setReviewFullListAfterSubmit] = useState<boolean>(false);
  // Hiệu ứng pháo hoa chúc mừng khi hoàn thành nộp bài thi
  const [showCelebrationConfetti, setShowCelebrationConfetti] = useState<boolean>(false);
  // Bật/tắt xem trước công thức toán khi nhập tự luận
  const [essayPreviewIds, setEssayPreviewIds] = useState<Record<string, boolean>>({});
  const handleCelebrationComplete = useCallback(() => {
    setShowCelebrationConfetti(false);
  }, []);

  // Trạng thái chế độ toàn màn hình
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    return typeof document !== 'undefined' && !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
  });

  const enterFullscreen = () => {
    try {
      const elem = document.documentElement;
      if (elem.requestFullscreen) {
        elem.requestFullscreen().catch(() => {});
      } else if ((elem as any).webkitRequestFullscreen) {
        (elem as any).webkitRequestFullscreen();
      } else if ((elem as any).msRequestFullscreen) {
        (elem as any).msRequestFullscreen();
      }
    } catch (e) {}
  };

  const exitFullscreen = () => {
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else if ((document as any).webkitFullscreenElement) {
        (document as any).webkitExitFullscreen();
      }
    } catch (e) {}
  };

  // Bộ lọc danh mục đề thi (Giao theo lớp / Kho đề tổng hợp)
  const [examFilterType, setExamFilterType] = useState<'all' | 'classroom' | 'repository'>('all');

  // Modal xem phóng to ảnh đính kèm câu hỏi
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  const [activeEmbedModal, setActiveEmbedModal] = useState<InteractiveEmbedConfig | null>(null);
  const [showExitModal, setShowExitModal] = useState<boolean>(false);
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);

  // Refs giữ trạng thái mới nhất cho timer, auto-submit và chống đếm trùng vi phạm
  const answersRef = useRef<Record<string, any>>(answers);
  const infractionCountRef = useRef<number>(infractionCount);
  const timeLeftRef = useRef<number>(timeLeft);
  const isSubmittedRef = useRef<boolean>(isSubmitted);
  const isDisqualifiedRef = useRef<boolean>(isDisqualified);
  const lastInfractionAtRef = useRef<number>(0);
  const handleSubmitExamRef = useRef<(disqualifyReason?: string) => void>(() => {});

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    timeLeftRef.current = timeLeft;
  }, [timeLeft]);

  const compressEssayImageFile = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Tệp ảnh không hợp lệ.'));
        img.onload = () => {
          const maxWidth = 1280;
          const scale = img.width > maxWidth ? maxWidth / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(String(reader.result || ''));
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const handleAttachEssayImage = async (questionId: string, file: File) => {
    if (isSubmitted || isMaxAttemptsReached || !isExamTimeActive) return;
    if (!file.type.startsWith('image/')) return;
    try {
      const compressed = await compressEssayImageFile(file);
      if (compressed) {
        setAnswers((prev) => ({ ...prev, [`${questionId}_essay_img`]: compressed }));
      }
    } catch {
      // ignore invalid image
    }
  };

  // Kiểm tra trạng thái đã làm của từng câu hỏi
  const isQuestionAnswered = (q: Question): boolean => {
    if (q.part === 'part_1_mcq') {
      return Boolean(answers[q.id]);
    }
    if (q.part === 'part_2_true_false') {
      const hasA = answers[`${q.id}_a`] !== undefined;
      const hasB = answers[`${q.id}_b`] !== undefined;
      const hasC = answers[`${q.id}_c`] !== undefined;
      const hasD = answers[`${q.id}_d`] !== undefined;
      return hasA || hasB || hasC || hasD;
    }
    if (q.part === 'part_3_short_answer') {
      return Boolean(answers[q.id] && String(answers[q.id]).trim().length > 0);
    }
    if (q.part === 'part_4_essay') {
      return Boolean(
        (answers[q.id] && String(answers[q.id]).trim().length > 0) ||
          answers[`${q.id}_essay_img`]
      );
    }
    return false;
  };

  const getPart2AnsweredSubCount = (q: Question): number => {
    if (q.part !== 'part_2_true_false') return 0;
    return (['a', 'b', 'c', 'd'] as const).filter((k) => answers[`${q.id}_${k}`] !== undefined).length;
  };

  // Thống kê tiến độ câu hỏi đã làm & đánh dấu
  const totalQuestionCount = exam.questions.length;
  const answeredQuestionCount = useMemo(() => {
    return exam.questions.filter((q) => isQuestionAnswered(q)).length;
  }, [exam.questions, answers]);
  const unansweredQuestionCount = Math.max(0, totalQuestionCount - answeredQuestionCount);
  const flaggedQuestionCount = useMemo(() => {
    return exam.questions.filter((q) => flaggedQuestionIds.has(q.id)).length;
  }, [exam.questions, flaggedQuestionIds]);

  const toggleFlagQuestion = (qId: string) => {
    if (isSubmitted || isMaxAttemptsReached || !isExamTimeActive) return;
    setFlaggedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(qId)) next.delete(qId);
      else next.add(qId);
      if (exam.id) {
        try {
          localStorage.setItem(`math_flags_${studentId}_${exam.id}`, JSON.stringify(Array.from(next)));
        } catch {}
      }
      return next;
    });
  };

  // Danh sách câu hỏi sắp xếp chuẩn theo thứ tự Phần I -> Phần II -> Phần III -> Phần IV
  const orderedQuestions = useMemo(() => {
    const part1 = exam.questions.filter((q) => q.part === 'part_1_mcq');
    const part2 = exam.questions.filter((q) => q.part === 'part_2_true_false');
    const part3 = exam.questions.filter((q) => q.part === 'part_3_short_answer');
    const part4 = exam.questions.filter((q) => q.part === 'part_4_essay');
    const others = exam.questions.filter(
      (q) =>
        q.part !== 'part_1_mcq' &&
        q.part !== 'part_2_true_false' &&
        q.part !== 'part_3_short_answer' &&
        q.part !== 'part_4_essay'
    );
    return [...part1, ...part2, ...part3, ...part4, ...others];
  }, [exam.questions]);

  const isOneByOneMode = exam.questionDisplayMode === 'one_by_one' && !(isSubmitted && reviewFullListAfterSubmit);
  const safeActiveQuestionIndex =
    orderedQuestions.length > 0 ? Math.min(Math.max(0, activeQuestionIndex), orderedQuestions.length - 1) : 0;
  const activeOneByOneQuestion = orderedQuestions[safeActiveQuestionIndex] || null;

  useEffect(() => {
    if (!isOneByOneMode || orderedQuestions.length <= 1) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showWarningModal || showSubmitModal || showExitModal || Boolean(zoomedImage) || Boolean(activeEmbedModal)) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveQuestionIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setActiveQuestionIndex((prev) => Math.min(orderedQuestions.length - 1, prev + 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOneByOneMode, orderedQuestions.length, showWarningModal, showSubmitModal, showExitModal, zoomedImage, activeEmbedModal]);

  const scrollToQuestion = (qId: string) => {
    if (isOneByOneMode) {
      const idx = orderedQuestions.findIndex((item) => item.id === qId);
      if (idx >= 0) {
        setActiveQuestionIndex(idx);
      }
    }
    setTimeout(() => {
      const el = document.getElementById(`question-card-${qId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 20);
    setHighlightedQuestionId(qId);
    setTimeout(() => {
      setHighlightedQuestionId((curr) => (curr === qId ? null : curr));
    }, 1500);
  };

  // Số lượt làm bài đã thực hiện của học sinh đối với đề thi này
  const isWrongBankPractice = Boolean(
    exam.isPracticeWrongBank || (typeof exam.id === 'string' && exam.id.startsWith('exam_wrong_practice_'))
  );
  const studentId = studentProfile?.id || 'usr_student_01';
  const normStudentId = studentId.trim().toLowerCase();
  const examSubmissions = submissions.filter(
    (s) => s.examId === exam.id && (s.studentId || '').trim().toLowerCase() === normStudentId
  );
  const currentAttemptCount = examSubmissions.length;
  const maxAttemptsAllowed = exam.maxAttempts && exam.maxAttempts > 0 ? exam.maxAttempts : 0;
  const isMaxAttemptsReached =
    !isWrongBankPractice && maxAttemptsAllowed > 0 && currentAttemptCount >= maxAttemptsAllowed;

  // Kiểm tra thời gian mở / đóng đề thi theo đồng hồ thời gian thực
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const openTimestamp = exam.openTime ? Date.parse(exam.openTime) : NaN;
  const closeTimestamp = exam.closeTime ? Date.parse(exam.closeTime) : NaN;
  const isOpenStarted = !Number.isFinite(openTimestamp) || openTimestamp <= nowMs;
  const isCloseTimePassed = Number.isFinite(closeTimestamp) ? closeTimestamp < nowMs : false;
  const isExamTimeActive = isOpenStarted && !isCloseTimePassed;
  const canViewScore = canStudentViewExamScore(exam, nowMs);

  // Cập nhật khi chọn đề thi khác HOẶC khi đề thi hiện tại được đồng bộ bản mới (ví dụ cập nhật link ảnh đám mây)
  useEffect(() => {
    if (currentExam.id !== exam.id) {
      setExam(currentExam);
      const nextDuration = (currentExam.durationMinutes || 90) * 60;
      setTimeLeft(nextDuration);
      timeLeftRef.current = nextDuration;
      setAnswers({});
      answersRef.current = {};
      setFlaggedQuestionIds(new Set());
      setPaletteFilter('all');
      setActiveQuestionIndex(0);
      setReviewFullListAfterSubmit(false);
      setIsSubmitted(false);
      isSubmittedRef.current = false;
      setIsDisqualified(false);
      isDisqualifiedRef.current = false;
      setInfractionCount(0);
      infractionCountRef.current = 0;
      lastInfractionAtRef.current = 0;
      setScoreReport(null);
    } else if (currentExam !== exam) {
      setExam(currentExam);
    }
  }, [currentExam, exam]);

  // 1. Khởi tạo & nạp bản nháp từ LocalStorage (Auto-Save Restore theo từng học sinh)
  useEffect(() => {
    if (!exam.id) return;
    try {
      const draftKey = `math_draft_${studentId}_${exam.id}`;
      const draft = localStorage.getItem(draftKey);
      if (draft && !isMaxAttemptsReached && isExamTimeActive) {
        const parsedDraft = JSON.parse(draft);
        if (parsedDraft && typeof parsedDraft === 'object' && !Array.isArray(parsedDraft)) {
          setAnswers(parsedDraft);
          answersRef.current = parsedDraft;
        }
      }
      const flagsRaw = localStorage.getItem(`math_flags_${studentId}_${exam.id}`);
      if (flagsRaw && !isMaxAttemptsReached && isExamTimeActive) {
        const parsedFlags = JSON.parse(flagsRaw);
        if (Array.isArray(parsedFlags)) {
          setFlaggedQuestionIds(new Set(parsedFlags));
        }
      }
    } catch (e) {
      // ignore
    }
  }, [exam.id, studentId, isMaxAttemptsReached, isExamTimeActive]);

  // 2. Bộ đếm ngược thời gian làm bài
  useEffect(() => {
    if (isSubmitted || isDisqualified || isMaxAttemptsReached || !isExamTimeActive) return;

    const interval = setInterval(() => {
      if (timeLeftRef.current <= 1) {
        timeLeftRef.current = 0;
        clearInterval(interval);
        setTimeLeft(0);
        handleSubmitExamRef.current('Hết giờ làm bài!');
        return;
      }
      const next = timeLeftRef.current - 1;
      timeLeftRef.current = next;
      setTimeLeft(next);
    }, 1000);

    return () => clearInterval(interval);
  }, [isSubmitted, isDisqualified, isMaxAttemptsReached, isExamTimeActive]);

  // 3. Tự động lưu bản nháp mỗi 10 giây vào LocalStorage
  useEffect(() => {
    if (!exam.id || isSubmitted || isDisqualified || isMaxAttemptsReached || !isExamTimeActive) return;

    const saveTimer = setInterval(() => {
      if (Object.keys(answersRef.current).length > 0) {
        try {
          localStorage.setItem(`math_draft_${studentId}_${exam.id}`, JSON.stringify(answersRef.current));
        } catch {}
      }
    }, 10000);

    return () => clearInterval(saveTimer);
  }, [exam.id, studentId, isSubmitted, isDisqualified, isMaxAttemptsReached, isExamTimeActive]);

  // Cấu hình kiểm soát màn hình từ đề thi (chỉ áp dụng cho học sinh thi thật, không áp dụng khi giáo viên xem hoặc luyện câu sai)
  const isScreenMonitoringEnabled =
    !isTeacherPreview && !exam.isPracticeWrongBank && exam.enableScreenMonitoring !== false;
  const maxAllowedInfractions = exam.maxInfractions && exam.maxInfractions > 0 ? exam.maxInfractions : 3;

  // 4. Cơ chế chống gian lận đa tầng: Bắt sự kiện rời màn hình / đổi tab (chỉ khi BẬT kiểm soát màn hình)
  useEffect(() => {
    if (isTeacherPreview || !isScreenMonitoringEnabled || isSubmitted || isDisqualified || isMaxAttemptsReached || !isExamTimeActive) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        registerInfraction('Chuyển tab trình duyệt hoặc ẩn cửa sổ làm bài');
      }
    };

    const handleWindowBlur = () => {
      registerInfraction('Mất tiêu điểm màn hình bài thi (Alt+Tab hoặc bấm ra ngoài)');
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [isTeacherPreview, isScreenMonitoringEnabled, isSubmitted, isDisqualified, isMaxAttemptsReached, isExamTimeActive]);

  const registerInfraction = (reason: string) => {
    if (isTeacherPreview || !isScreenMonitoringEnabled || isSubmittedRef.current || isDisqualifiedRef.current) return;

    // Chống đếm trùng khi 1 thao tác rời tab kích hoạt đồng thời visibilitychange, blur và fullscreenchange
    const now = Date.now();
    if (now - lastInfractionAtRef.current < 1000) return;
    lastInfractionAtRef.current = now;

    const nextCount = infractionCountRef.current + 1;
    infractionCountRef.current = nextCount;
    setInfractionCount(nextCount);

    const newLog: CheatLog = {
      id: `cl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      examId: exam.id,
      examTitle: exam.title,
      studentId: studentId,
      studentName: studentProfile?.name || 'Học sinh',
      timestamp: new Date().toISOString(),
      infractionNumber: Math.min(nextCount, maxAllowedInfractions),
      event: 'window_unfocus',
      reason,
      actionTaken:
        nextCount >= maxAllowedInfractions
          ? 'auto_submitted_disqualified'
          : nextCount === 1
          ? 'warning_1'
          : 'warning_2',
    };

    onRecordCheatLog(newLog);

    if (nextCount < maxAllowedInfractions) {
      setWarningMessage(
        `Cảnh báo lần ${nextCount}: Hệ thống phát hiện bạn vừa rời khỏi màn hình bài thi (${nextCount}/${maxAllowedInfractions}). Vui lòng tập trung làm bài thi!`
      );
      setShowWarningModal(true);
    } else {
      isDisqualifiedRef.current = true;
      setIsDisqualified(true);
      setShowWarningModal(false);
      handleSubmitExamRef.current(`Đình chỉ bài thi: Vi phạm quy chế thi quá ${maxAllowedInfractions} lần!`);
    }
  };

  // 5. Tự động yêu cầu vào chế độ toàn màn hình khi làm bài & dọn dẹp khi unmount (chỉ khi BẬT kiểm soát)
  useEffect(() => {
    if (isScreenMonitoringEnabled && !isSubmitted && !isDisqualified && isExamTimeActive && !isMaxAttemptsReached) {
      enterFullscreen();
    }

    return () => {
      exitFullscreen();
    };
  }, [isScreenMonitoringEnabled, exam.id, isSubmitted, isDisqualified, isExamTimeActive, isMaxAttemptsReached]);

  // 6. Theo dõi sự kiện thay đổi toàn màn hình & phát hiện học sinh thoát toàn màn hình (chống gian lận)
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFull = !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
      setIsFullscreen(isFull);
      if (isScreenMonitoringEnabled && !isFull && !isSubmittedRef.current && !isDisqualifiedRef.current && isExamTimeActive && !isMaxAttemptsReached) {
        registerInfraction('Thoát khỏi chế độ toàn màn hình khi đang làm bài thi');
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, [isScreenMonitoringEnabled, isSubmitted, isDisqualified, isExamTimeActive, isMaxAttemptsReached]);

  // 7. Chấm điểm bài thi tự động (MCQ, Đúng/Sai, Trả lời ngắn) + lưu bài Tự luận chờ GV chấm tay
  // Tổng điểm bài thi dựa hoàn toàn trên tổng điểm từng câu hỏi của bài
  const handleSubmitExam = (disqualifyReason?: string) => {
    if (isSubmittedRef.current) return;
    isSubmittedRef.current = true;

    const latestAnswers = answersRef.current;
    const latestInfractionCount = infractionCountRef.current;
    const latestTimeLeft = timeLeftRef.current;

    const graded = gradeExamSubmissionAnswers(exam, latestAnswers);

    setScoreReport({
      totalScore: graded.totalScore,
      examTotalPoints: graded.examTotalPoints,
      part1Score: graded.part1Score,
      part1Max: graded.part1Max,
      part2Score: graded.part2Score,
      part2Max: graded.part2Max,
      part3Score: graded.part3Score,
      part3Max: graded.part3Max,
      part4Score: graded.part4Score,
      part4Max: graded.part4Max,
      hasEssayQuestions: graded.hasEssayQuestions,
      ungradedEssayCount: graded.ungradedEssayCount,
      details: graded.details,
      disqualifyReason,
    });

    const timeSpent = (exam.durationMinutes || 90) * 60 - latestTimeLeft;

    if (onSubmitExam && !isWrongBankPractice) {
      const submission: StudentExamSubmission = {
        id: `sub_${Date.now()}`,
        examId: exam.id,
        examTitle: exam.title,
        studentId: studentProfile?.id || 'usr_student_01',
        studentName: studentProfile?.name || 'Học sinh',
        studentEmail: studentProfile?.email || 'student@thpt-nbk.edu.vn',
        classId: defaultClassId,
        submittedAt: new Date().toISOString(),
        score: graded.totalScore,
        partScores: {
          part1: graded.part1Score,
          part2: graded.part2Score,
          part3: graded.part3Score,
          part4: graded.part4Score,
        },
        answers: latestAnswers,
        infractionCount: latestInfractionCount,
        isDisqualified: !!disqualifyReason,
        timeSpentSeconds: timeSpent > 0 ? timeSpent : 60,
      };
      onSubmitExam(submission);
    }

    setIsSubmitted(true);
    if (!disqualifyReason) {
      setShowCelebrationConfetti(true);
    }
    localStorage.removeItem(`math_draft_${studentId}_${exam.id}`);
    localStorage.removeItem(`math_flags_${studentId}_${exam.id}`);
    exitFullscreen();
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {}
  };

  handleSubmitExamRef.current = handleSubmitExam;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const formatDateTime = (isoString?: string) => {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      return `${d.toLocaleDateString('vi-VN')} ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
    } catch {
      return isoString;
    }
  };

  // Chỉ giữ danh sách đề thi được giao cho nhóm lớp đối với học sinh (hoặc đề thi gắn trực tiếp vào bài học đang mở)
  const filteredExamsList = examsList.filter(
    (e) => e.distributionType !== 'repository' || (Boolean(activeExamId) && e.id === activeExamId)
  );
  const visibleExamsList = isTeacherPreview ? examsList : filteredExamsList;

  if (visibleExamsList.length === 0 || !exam.id) {
    return (
      <div className="w-full min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-slate-200 p-8 max-w-md w-full text-center space-y-4 shadow-sm">
          <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto">
            <BookOpen size={32} />
          </div>
          <h2 className="text-xl font-bold text-slate-800">Chưa có đề thi nào được giao</h2>
          <p className="text-sm text-slate-500 leading-relaxed">
            Thầy cô giáo chưa giao đề thi nào cho nhóm lớp của bạn. Đề thi sau khi tạo vào Kho Đề Thi sẽ được giao trực tiếp vào từng nhóm lớp.
          </p>
          {onExitExam && (
            <button
              onClick={onExitExam}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2"
            >
              <ArrowLeft size={16} /> Quay lại danh sách lớp học
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-slate-100 pb-16">
      {/* Top Countdown & Anti-Cheat Sticky Bar */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-xs">
        <div className="max-w-6xl mx-auto px-4 py-3.5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          {/* Exam Title & Details */}
          <div className="flex items-center gap-3">
            {onExitExam && (
              <button
                type="button"
                onClick={() => {
                  if (!isTeacherPreview && !isSubmitted && isExamTimeActive && !isMaxAttemptsReached) {
                    setShowExitModal(true);
                  } else {
                    exitFullscreen();
                    onExitExam();
                  }
                }}
                className="p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-slate-200 transition-colors"
                title={isTeacherPreview ? 'Quay lại' : 'Rời phòng thi'}
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <div>
              <div className="flex items-center gap-2 mb-0.5">
                <span className="text-[11px] font-black uppercase tracking-wider text-blue-600">
                  {isTeacherPreview
                    ? 'Xem Đề Thi (Giáo Viên)'
                    : exam.isPracticeWrongBank
                    ? 'Luyện Tập Câu Sai'
                    : 'Phòng Thi Trực Tuyến'}
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-xs font-semibold text-slate-500">
                  {exam.durationMinutes} phút · {exam.totalPoints} điểm · {exam.questions.length} câu hỏi
                </span>
              </div>
              <div className="flex items-center gap-2">
                {visibleExamsList.length > 1 && onSelectExamId ? (
                  <select
                    value={exam.id}
                    onChange={(e) => onSelectExamId(e.target.value)}
                    className="text-sm sm:text-base font-black text-slate-900 bg-white border border-slate-300 rounded-xl px-2.5 py-1 focus:outline-none focus:border-blue-600 shadow-2xs max-w-[280px] sm:max-w-[420px] truncate cursor-pointer"
                    title="Chọn đề thi để làm bài"
                  >
                    {visibleExamsList.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title} ({ex.durationMinutes} phút · {ex.totalPoints}đ)
                      </option>
                    ))}
                  </select>
                ) : (
                  <h1 className="text-base sm:text-lg font-black text-slate-900 leading-tight">
                    {exam.title}
                  </h1>
                )}
              </div>
            </div>
          </div>

          {/* Status Indicators & Submission Action */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Countdown Clock */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-blue-50 border border-blue-200 text-blue-700">
              <Clock size={16} />
              <span className="font-mono font-black text-base tabular-nums">{formatTimer(timeLeft)}</span>
            </div>

            {/* Anti-Cheat Infraction Indicator or Teacher Preview / Free Practice Badge */}
            {isTeacherPreview ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-bold">
                <Eye size={15} className="text-emerald-600" />
                <span>Chế độ giáo viên · Không tính gian lận</span>
              </div>
            ) : isScreenMonitoringEnabled ? (
              <div
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border text-xs font-bold ${
                  infractionCount === 0
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : infractionCount < maxAllowedInfractions - 1
                    ? 'bg-amber-50 text-amber-700 border-amber-300'
                    : 'bg-red-50 text-red-700 border-red-300 animate-pulse'
                }`}
              >
                <ShieldAlert size={15} />
                <span>Giám sát màn hình: {infractionCount}/{maxAllowedInfractions}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border border-slate-200 bg-slate-100 text-slate-600 text-xs font-bold">
                <BookOpen size={15} className="text-slate-500" />
                <span>{isWrongBankPractice ? 'Tự luyện câu sai · Không ghi điểm lớp' : 'Luyện tập tự do'}</span>
              </div>
            )}

            {/* Fullscreen Button */}
            <button
              type="button"
              onClick={isFullscreen ? exitFullscreen : enterFullscreen}
              title={isFullscreen ? 'Thu nhỏ cửa sổ' : 'Mở toàn màn hình'}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border text-xs font-bold transition-all shadow-2xs ${
                isFullscreen
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                  : 'bg-indigo-50 text-indigo-700 border-indigo-300 hover:bg-indigo-100'
              }`}
            >
              {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
              <span className="hidden sm:inline">{isFullscreen ? 'Toàn màn hình: Bật' : 'Toàn màn hình'}</span>
            </button>

            {/* Submit Button */}
            {!isSubmitted && isExamTimeActive && !isMaxAttemptsReached && (
              <button
                type="button"
                onClick={() => setShowSubmitModal(true)}
                className="px-5 py-2 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition-all"
              >
                Nộp Bài Thi
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 pt-6 space-y-6">
        {/* Banner nhắc nhở & chuyển nhanh sang Toàn Màn Hình (Chỉ khi BẬT kiểm soát màn hình) */}
        {!isFullscreen && isScreenMonitoringEnabled && !isSubmitted && isExamTimeActive && !isMaxAttemptsReached && (
          <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-xs animate-in fade-in">
            <div className="flex items-center gap-2.5">
              <Maximize size={18} className="text-indigo-600 shrink-0" />
              <div>
                <span className="font-bold block">Chế độ thi yêu cầu Toàn Màn Hình</span>
              </div>
            </div>
            <button
              type="button"
              onClick={enterFullscreen}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs whitespace-nowrap flex items-center gap-1.5 transition-colors"
            >
              <Maximize size={14} />
              <span>Bật Toàn Màn Hình Ngay</span>
            </button>
          </div>
        )}

      {/* CẢNH BÁO: ĐÃ ĐẠT GIỚI HẠN SỐ LƯỢT LÀM BÀI */}
      {isMaxAttemptsReached && !isSubmitted && (
        <div className="p-5 rounded-3xl bg-amber-50 border border-amber-200 text-amber-900 space-y-2 animate-in fade-in">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Lock size={18} className="text-amber-600" />
            <span>Đã đạt giới hạn số lượt làm bài thi!</span>
          </div>
          <p className="text-xs text-amber-800 leading-relaxed">
            Đề thi này được giáo viên cấu hình giới hạn tối đa <strong>{maxAttemptsAllowed} lượt</strong>. Bạn đã hoàn thành{' '}
            <strong>{currentAttemptCount}/{maxAttemptsAllowed} lượt</strong>. Bạn không thể làm lại đề thi này.
          </p>
          <div className="pt-2 flex gap-2">
            {onViewHistory && (
              <button
                onClick={onViewHistory}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs flex items-center gap-1.5"
              >
                <History size={14} />
                <span>Xem Kết Quả Bài Thi Đã Làm</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* CẢNH BÁO: NGOÀI THỜI GIAN MỞ / ĐÓNG ĐỀ THI */}
      {!isExamTimeActive && (
        <div className="p-5 rounded-3xl bg-slate-50 border border-slate-300 text-slate-800 space-y-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Calendar size={18} className="text-blue-600" />
            <span>
              {!isOpenStarted
                ? `Đề thi chưa mở (Mở lúc: ${formatDateTime(exam.openTime)})`
                : `Đề thi đã đóng (Hết hạn lúc: ${formatDateTime(exam.closeTime)})`}
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {!isOpenStarted
              ? 'Phòng thi trực tuyến hiện chưa mở. Vui lòng quay lại đúng khung giờ đã được giáo viên thông báo.'
              : 'Thời hạn làm bài của đề thi này đã kết thúc. Bạn chỉ có thể xem lại tài liệu và lịch sử làm bài trước đó.'}
          </p>
        </div>
      )}

      {/* Hiệu ứng pháo hoa chúc mừng khi hoàn thành bài thi */}
      <ConfettiCelebration
        active={showCelebrationConfetti}
        onComplete={handleCelebrationComplete}
      />

      {/* Score Report (When Submitted) */}
      {isSubmitted && scoreReport && (
        <div className="p-6 sm:p-8 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-6 animate-in fade-in zoom-in-95 duration-200">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <Award size={24} className="text-amber-500" />
                <h3 className="text-2xl font-black text-slate-900">Báo Cáo Kết Quả Bài Thi</h3>
              </div>
              {scoreReport.disqualifyReason ? (
                <p className="text-xs text-red-600 font-bold mt-1">{scoreReport.disqualifyReason}</p>
              ) : (
                <p className="text-xs text-emerald-600 font-bold mt-1 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-amber-500 shrink-0" />
                  <span>
                    {isWrongBankPractice
                      ? 'Hoàn thành bài tự luyện câu sai! Kết quả chỉ hiển thị cá nhân, không đưa lên bảng điểm lớp của giáo viên.'
                      : 'Chúc mừng bạn đã hoàn thành và nộp bài thi thành công!'}
                  </span>
                </p>
              )}
            </div>

            {/* Total Score Badge - Chỉ hiển thị khi giáo viên cho phép xem điểm */}
            {canViewScore ? (
              <div className="text-center bg-blue-50 border border-blue-200 px-6 py-3 rounded-2xl">
                <span className="text-xs font-bold text-blue-600 block uppercase tracking-wider">Tổng Điểm Đạt Được</span>
                <span className="text-3xl font-black text-blue-900 font-mono tabular-nums">
                  {scoreReport.totalScore} / {scoreReport.examTotalPoints} điểm
                </span>
              </div>
            ) : (
              <div className="text-center bg-amber-50 border border-amber-200 px-6 py-3 rounded-2xl">
                <span className="text-xs font-bold text-amber-700 block uppercase tracking-wider flex items-center justify-center gap-1">
                  <Lock size={13} />
                  <span>{exam.scoreVisibility === 'after_close' ? 'Chờ Công Bố Điểm' : 'Đã Ẩn Điểm Số'}</span>
                </span>
                <span className="text-sm font-extrabold text-amber-900 block mt-1">
                  {exam.scoreVisibility === 'after_close'
                    ? 'Xem điểm sau khi kết thúc đợt thi'
                    : 'Giáo viên không công khai điểm'}
                </span>
              </div>
            )}
          </div>

          {canViewScore ? (
            <>
              {/* Part Scores Breakdown */}
              <div
                className={`grid grid-cols-1 gap-3 text-center ${
                  scoreReport.hasEssayQuestions || scoreReport.part4Max > 0 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
                }`}
              >
                <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200">
                  <span className="text-xs font-bold text-blue-700 block">Phần I: Trắc Nghiệm 4 Lựa Chọn</span>
                  <span className="text-xl font-black text-blue-900 font-mono mt-0.5 block tabular-nums">
                    {scoreReport.part1Score} / {scoreReport.part1Max} điểm
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-teal-50 border border-teal-200">
                  <span className="text-xs font-bold text-teal-700 block">Phần II: Đúng / Sai 4 Ý</span>
                  <span className="text-xl font-black text-teal-900 font-mono mt-0.5 block tabular-nums">
                    {scoreReport.part2Score} / {scoreReport.part2Max} điểm
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
                  <span className="text-xs font-bold text-amber-700 block">Phần III: Trả Lời Ngắn</span>
                  <span className="text-xl font-black text-amber-900 font-mono mt-0.5 block tabular-nums">
                    {scoreReport.part3Score} / {scoreReport.part3Max} điểm
                  </span>
                </div>
                {(scoreReport.hasEssayQuestions || scoreReport.part4Max > 0) && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                    <span className="text-xs font-bold text-emerald-700 block">Phần IV: Tự Luận</span>
                    <span className="text-xl font-black text-emerald-900 font-mono mt-0.5 block tabular-nums">
                      {scoreReport.part4Score} / {scoreReport.part4Max} điểm
                    </span>
                    {scoreReport.ungradedEssayCount > 0 && (
                      <span className="text-[11px] font-semibold text-emerald-700 block mt-0.5">
                        Đang chờ GV chấm {scoreReport.ungradedEssayCount} câu
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Toggle Bật/Tắt Xem Đáp Án & Lời Giải Chi Tiết */}
              {exam.allowViewAnswersAfterSubmit !== false ? (
                <div className="flex items-center justify-between p-4 rounded-2xl bg-blue-50/70 border border-blue-200">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shrink-0">
                      <Eye size={18} />
                    </div>
                    <div>
                      <span className="text-xs font-extrabold text-blue-900 block">
                        Chế Độ Xem Đáp Án & Lời Giải Chi Tiết
                      </span>
                      <span className="text-[11px] text-blue-700">
                        {showDetailedAnswers
                          ? 'Đang bật: Hiển thị phương án đúng, tô màu kết quả và bài giải từng câu'
                          : 'Đang tắt: Đang ẩn đáp án đúng để học sinh có thể tự suy ngẫm giải lại'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowDetailedAnswers(!showDetailedAnswers)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs whitespace-nowrap ${
                      showDetailedAnswers
                        ? 'bg-blue-600 hover:bg-blue-700 text-white'
                        : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-300'
                    }`}
                  >
                    {showDetailedAnswers ? <EyeOff size={14} /> : <Eye size={14} />}
                    <span>{showDetailedAnswers ? 'Tắt Xem Đáp Án' : 'Bật Xem Đáp Án'}</span>
                  </button>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
                  <Lock size={16} className="text-amber-600 shrink-0" />
                  <span>Thầy cô đã tắt tính năng xem đáp án cho đề thi này để bảo mật phòng thi.</span>
                </div>
              )}
            </>
          ) : (
            <div className="p-4 sm:p-5 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Lock size={18} />
              </div>
              <div className="space-y-1">
                <p className="font-extrabold text-sm text-amber-950">
                  {exam.scoreVisibility === 'after_close'
                    ? 'Bài thi đã được ghi nhận — Điểm sẽ được công bố sau'
                    : 'Bài thi đã được ghi nhận — Điểm số đang được ẩn'}
                </p>
                <p className="text-amber-800 leading-relaxed">
                  {exam.scoreVisibility === 'after_close'
                    ? exam.closeTime
                      ? `Giáo viên thiết lập chỉ hiển thị điểm số và đáp án sau khi đóng đề lúc ${formatDateTime(exam.closeTime)} (hoặc khi giáo viên mở công bố điểm).`
                      : 'Giáo viên thiết lập hiển thị điểm sau khi kết thúc kỳ kiểm tra. Khi thầy cô mở điểm, bạn có thể xem lại ngay trong mục Bài đã làm.'
                    : 'Giáo viên đã chọn chế độ không công khai điểm số và đáp án cho bài thi này. Kết quả bài làm của bạn vẫn được lưu an toàn trên hệ thống.'}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            {!isMaxAttemptsReached && (
              <button
                onClick={() => {
                  const nextDurationSec = (exam.durationMinutes || 90) * 60;
                  isSubmittedRef.current = false;
                  isDisqualifiedRef.current = false;
                  infractionCountRef.current = 0;
                  lastInfractionAtRef.current = 0;
                  timeLeftRef.current = nextDurationSec;
                  answersRef.current = {};
                  setIsSubmitted(false);
                  setIsDisqualified(false);
                  setShowCelebrationConfetti(false);
                  setInfractionCount(0);
                  setTimeLeft(nextDurationSec);
                  setAnswers({});
                  setScoreReport(null);
                  setFlaggedQuestionIds(new Set());
                  setPaletteFilter('all');
                  setActiveQuestionIndex(0);
                  setReviewFullListAfterSubmit(false);
                  try {
                    localStorage.removeItem(`math_draft_${studentId}_${exam.id}`);
                    localStorage.removeItem(`math_flags_${studentId}_${exam.id}`);
                  } catch {}
                  if (isScreenMonitoringEnabled) {
                    enterFullscreen();
                  }
                }}
                className="flex-1 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
              >
                <RotateCcw size={15} />
                <span>{isWrongBankPractice ? 'Làm Lại Bài Tự Luyện' : 'Làm Lại Đề Thi Này'}</span>
              </button>
            )}
            {onViewHistory && (
              <button
                onClick={onViewHistory}
                className="flex-1 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-2 transition-colors"
              >
                <History size={15} />
                <span>Xem Tổng Hợp Bài Đã Làm</span>
              </button>
            )}
            {onExitExam && (
              <button
                onClick={() => {
                  exitFullscreen();
                  onExitExam();
                }}
                className="flex-1 py-3 rounded-2xl bg-slate-900 hover:bg-black text-white font-bold text-xs shadow-xs flex items-center justify-center gap-2 transition-colors"
              >
                <ArrowLeft size={15} />
                <span>Rời Phòng Thi & Về Lớp</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bố cục 2 cột: Danh sách / từng câu hỏi & Bảng trạng thái câu hỏi */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px] gap-6 items-start">
      <div className="space-y-6 min-w-0">
      {(() => {
        const renderQuestionCard = (q: Question) => {
          const result = scoreReport?.details[q.id];
          const isFlagged = flaggedQuestionIds.has(q.id);
          const isHighlighted = highlightedQuestionId === q.id;

          const partAccentText =
            q.part === 'part_2_true_false'
              ? 'text-teal-600'
              : q.part === 'part_3_short_answer'
              ? 'text-amber-600'
              : q.part === 'part_4_essay'
              ? 'text-emerald-600'
              : 'text-blue-600';
          const highlightBorder =
            q.part === 'part_2_true_false'
              ? 'border-teal-500 ring-2 ring-teal-300'
              : q.part === 'part_3_short_answer'
              ? 'border-amber-500 ring-2 ring-amber-300'
              : q.part === 'part_4_essay'
              ? 'border-emerald-500 ring-2 ring-emerald-300'
              : 'border-blue-500 ring-2 ring-blue-300';

          return (
            <div
              key={q.id}
              id={`question-card-${q.id}`}
              className={`bg-white p-6 rounded-3xl border space-y-4 shadow-xs scroll-mt-24 transition-all ${
                isHighlighted
                  ? highlightBorder
                  : isFlagged
                  ? 'border-amber-300 ring-1 ring-amber-200'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <span className={`text-xs font-bold ${partAccentText}`}>Câu {q.questionNumber}:</span>
                  <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                    <MathView math={q.prompt} />
                  </div>
                  {q.latex && <MathView math={q.latex} block />}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isSubmitted && isExamTimeActive && !isMaxAttemptsReached && (
                    <button
                      type="button"
                      onClick={() => toggleFlagQuestion(q.id)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border flex items-center gap-1 transition-colors cursor-pointer ${
                        isFlagged
                          ? 'bg-amber-100 text-amber-800 border-amber-300'
                          : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200'
                      }`}
                      title={isFlagged ? 'Bỏ đánh dấu câu này' : 'Đánh dấu câu này để xem lại'}
                    >
                      <Flag size={12} className={isFlagged ? 'fill-amber-500 text-amber-600' : ''} />
                      <span className="hidden sm:inline">{isFlagged ? 'Đã đánh dấu' : 'Đánh dấu'}</span>
                    </button>
                  )}
                  <span className="text-xs font-mono font-bold text-slate-400">({q.points}đ)</span>
                  {isSubmitted && canViewScore && result && (
                    q.part === 'part_2_true_false' ? (
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-teal-100 text-teal-800 tabular-nums">
                        +{result.earned}đ ({result.correctCount}/4 ý)
                      </span>
                    ) : q.part === 'part_4_essay' ? (
                      result.isGraded ? (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800 tabular-nums">
                          +{result.earned}/{q.points}đ
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-teal-50 text-teal-700 border border-teal-200">
                          Chờ GV chấm
                        </span>
                      )
                    ) : (
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums ${
                          result.isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {result.isCorrect ? `+${q.points}đ` : '0đ'}
                      </span>
                    )
                  )}
                </div>
              </div>

              {(q.pdfAttachmentUrl || q.imageAttachment) && (
                <div className="p-2 bg-slate-50 rounded-2xl border border-slate-200 inline-block max-w-full">
                  <div
                    className="relative group cursor-pointer"
                    onClick={() => setZoomedImage((q.pdfAttachmentUrl || q.imageAttachment)!)}
                  >
                    <ExamImage
                      src={q.pdfAttachmentUrl || q.imageAttachment}
                      alt="Hình vẽ đính kèm đề bài"
                      className="max-h-56 max-w-full w-auto rounded-xl object-contain bg-white"
                    />
                    <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 rounded-xl flex items-center justify-center text-white text-xs font-bold transition-opacity">
                      <ZoomIn size={16} className="mr-1" /> Phóng to hình ảnh
                    </div>
                  </div>
                </div>
              )}

              {q.pdfAttachmentName && (
                <div
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold text-xs border ${
                    q.part === 'part_3_short_answer'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-blue-50 text-blue-700 border-blue-200'
                  }`}
                >
                  <Paperclip size={13} />
                  <span>Tài liệu đính kèm: {q.pdfAttachmentName}</span>
                </div>
              )}

              {q.interactiveEmbed && (
                <div className="pt-1">
                  <InteractiveEmbedButton embed={q.interactiveEmbed} onOpen={setActiveEmbedModal} />
                </div>
              )}

              {q.optionsAttachmentUrl && (
                <div
                  className="p-2 bg-slate-50 rounded-2xl border border-slate-200 inline-block max-w-full my-2 cursor-pointer relative group"
                  onClick={() => setZoomedImage(q.optionsAttachmentUrl!)}
                >
                  <ExamImage
                    src={q.optionsAttachmentUrl}
                    alt={
                      q.part === 'part_2_true_false'
                        ? 'Bảng 4 ý đúng sai'
                        : q.part === 'part_3_short_answer'
                        ? 'Đáp án/lời giải đính kèm'
                        : 'Bảng 4 phương án lựa chọn'
                    }
                    className="max-h-56 max-w-full w-auto rounded-xl object-contain bg-white"
                  />
                  <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 rounded-xl flex items-center justify-center text-white text-xs font-bold transition-opacity">
                    <ZoomIn size={16} className="mr-1" />{' '}
                    {q.part === 'part_2_true_false'
                      ? 'Phóng to bảng ý'
                      : q.part === 'part_3_short_answer'
                      ? 'Phóng to hình ảnh'
                      : 'Phóng to bảng đáp án'}
                  </div>
                </div>
              )}

              {q.part === 'part_1_mcq' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    {q.options.map((opt) => {
                      const isSelected = answers[q.id] === opt.key;
                      const isCorrect = q.correctAnswer === opt.key;
                      const canViewAnswer =
                        isSubmitted && canViewScore && exam.allowViewAnswersAfterSubmit !== false && showDetailedAnswers;

                      let borderClass = 'border-slate-200 hover:border-slate-300';
                      if (isSelected) borderClass = 'border-blue-600 bg-blue-50/60 font-bold';

                      if (canViewAnswer) {
                        if (isCorrect) borderClass = 'border-emerald-500 bg-emerald-50 font-bold ring-2 ring-emerald-300';
                        else if (isSelected) borderClass = 'border-rose-400 bg-rose-50';
                      }

                      return (
                        <button
                          key={opt.key}
                          type="button"
                          disabled={isSubmitted || isMaxAttemptsReached || !isExamTimeActive}
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt.key }))}
                          className={`p-3.5 rounded-2xl border text-left flex items-start gap-3 transition-all ${borderClass}`}
                        >
                          <span
                            className={`w-6 h-6 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 ${
                              canViewAnswer && isCorrect
                                ? 'bg-emerald-600 text-white'
                                : isSelected
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {opt.key}
                          </span>
                          <div className="text-xs sm:text-sm text-slate-800 flex-1 min-w-0 leading-relaxed">
                            {opt.text && <MathView math={opt.text} />}
                            {opt.latex && <MathView math={opt.latex} block />}
                            {opt.imageUrl && (
                              <ExamImage
                                src={opt.imageUrl}
                                alt={`Phương án ${opt.key}`}
                                className="block max-h-28 max-w-full w-auto h-auto object-contain rounded-lg border border-slate-200 mt-1 bg-white cursor-pointer hover:opacity-90"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setZoomedImage(opt.imageUrl!);
                                }}
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {isSubmitted && canViewScore && exam.allowViewAnswersAfterSubmit !== false && showDetailedAnswers && q.explanation && (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                      <span className="font-bold text-slate-900 flex items-center gap-1.5">
                        <BookOpen size={14} className="text-blue-600" />
                        <span>Lời giải chi tiết:</span>
                      </span>
                      <div className="leading-relaxed">
                        <MathView math={q.explanation} />
                      </div>
                    </div>
                  )}
                </>
              )}

              {q.part === 'part_2_true_false' && (
                <>
                  <div className="space-y-2 pt-2">
                    {q.items.map((item) => {
                      const answerKey = `${q.id}_${item.subKey}`;
                      const currentVal = answers[answerKey];
                      const canViewAnswer =
                        isSubmitted && canViewScore && exam.allowViewAnswersAfterSubmit !== false && showDetailedAnswers;

                      return (
                        <div
                          key={item.id}
                          className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                        >
                          <div className="text-xs sm:text-sm text-slate-800 flex-1 min-w-0 leading-relaxed">
                            <span className="font-bold text-teal-700 mr-2">{item.subKey})</span>
                            {item.text && <MathView math={item.text} />}
                            {item.latex && <MathView math={item.latex} block />}
                            {item.imageUrl && (
                              <ExamImage
                                src={item.imageUrl}
                                alt={`Ý ${item.subKey}`}
                                className="block max-h-28 max-w-full w-auto h-auto object-contain rounded-lg border border-slate-200 mt-1 bg-white cursor-pointer hover:opacity-90"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setZoomedImage(item.imageUrl!);
                                }}
                              />
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {canViewAnswer && (
                              <span
                                className={`text-[11px] font-bold px-2 py-1 rounded-lg ${
                                  item.isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                Đ/A: {item.isCorrect ? 'Đúng' : 'Sai'}
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={isSubmitted || isMaxAttemptsReached || !isExamTimeActive}
                              onClick={() => setAnswers((prev) => ({ ...prev, [answerKey]: true }))}
                              className={`px-4 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                                currentVal === true
                                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              ĐÚNG
                            </button>
                            <button
                              type="button"
                              disabled={isSubmitted || isMaxAttemptsReached || !isExamTimeActive}
                              onClick={() => setAnswers((prev) => ({ ...prev, [answerKey]: false }))}
                              className={`px-4 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                                currentVal === false
                                  ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              SAI
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {isSubmitted && canViewScore && exam.allowViewAnswersAfterSubmit !== false && showDetailedAnswers && q.explanation && (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                      <span className="font-bold text-slate-900 block">Lời giải chi tiết:</span>
                      <div className="leading-relaxed">
                        <MathView math={q.explanation} />
                      </div>
                    </div>
                  )}
                </>
              )}

              {q.part === 'part_3_short_answer' && (
                <>
                  <div className="pt-2">
                    <label className="text-xs font-semibold text-slate-600 block mb-1.5">
                      Đáp án của bạn (Tối đa 4 ký tự: số, dấu âm, dấu phẩy, phân số):
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      disabled={isSubmitted || isMaxAttemptsReached || !isExamTimeActive}
                      value={answers[q.id] || ''}
                      onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      placeholder="VD: 4, -0.5, 2/3"
                      className="w-full sm:w-64 h-11 px-4 rounded-xl border border-slate-300 font-mono font-bold text-base focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  {isSubmitted && canViewScore && exam.allowViewAnswersAfterSubmit !== false && showDetailedAnswers && (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                      <span className="font-bold text-amber-700 block">
                        Đáp án chuẩn: <span className="font-mono">{q.correctAnswer}</span>
                      </span>
                      {q.explanation && (
                        <div className="leading-relaxed mt-1">
                          <MathView math={q.explanation} />
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {q.part === 'part_4_essay' && (
                <>
                  <div className="pt-2 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                        <PenTool size={14} className="text-emerald-600" />
                        <span>Trình bày bài làm tự luận (hỗ trợ LaTeX hoặc dán/tải ảnh bài viết tay):</span>
                      </label>
                      {answers[q.id] && (
                        <button
                          type="button"
                          onClick={() =>
                            setEssayPreviewIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                          }
                          className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                        >
                          {essayPreviewIds[q.id] ? 'Ẩn xem trước công thức' : 'Xem trước công thức'}
                        </button>
                      )}
                    </div>

                    <textarea
                      rows={5}
                      disabled={isSubmitted || isMaxAttemptsReached || !isExamTimeActive}
                      value={answers[q.id] || ''}
                      onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      onPaste={(e) => {
                        const file = Array.from(e.clipboardData?.files || []).find((f) =>
                          f.type.startsWith('image/')
                        );
                        if (file) {
                          e.preventDefault();
                          handleAttachEssayImage(q.id, file);
                        }
                      }}
                      placeholder="Nhập các bước lập luận, công thức toán học (VD: $\Delta = b^2 - 4ac$) hoặc dán/tải ảnh bài làm viết tay bên dưới..."
                      className="w-full p-3.5 rounded-2xl border border-slate-300 bg-white text-sm text-slate-900 leading-relaxed focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
                    />

                    {essayPreviewIds[q.id] && answers[q.id] && (
                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-800 space-y-1">
                        <span className="text-[11px] font-bold text-slate-500 block">
                          Xem trước nội dung bài làm:
                        </span>
                        <div className="leading-relaxed">
                          <MathView math={String(answers[q.id])} />
                        </div>
                      </div>
                    )}

                    {/* Tải ảnh chụp bài viết tay */}
                    <div className="flex flex-wrap items-center gap-3">
                      {!isSubmitted && isExamTimeActive && !isMaxAttemptsReached && (
                        <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs transition-colors cursor-pointer whitespace-nowrap">
                          <ImagePlus size={15} />
                          <span>
                            {answers[`${q.id}_essay_img`]
                              ? 'Đổi ảnh bài làm viết tay'
                              : 'Tải ảnh bài làm viết tay'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                handleAttachEssayImage(q.id, file);
                              }
                              e.target.value = '';
                            }}
                          />
                        </label>
                      )}

                      {answers[`${q.id}_essay_img`] && !isSubmitted && isExamTimeActive && !isMaxAttemptsReached && (
                        <button
                          type="button"
                          onClick={() =>
                            setAnswers((prev) => {
                              const next = { ...prev };
                              delete next[`${q.id}_essay_img`];
                              return next;
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                          <span>Gỡ ảnh</span>
                        </button>
                      )}
                    </div>

                    {answers[`${q.id}_essay_img`] && (
                      <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 inline-block max-w-full">
                        <div
                          className="relative group cursor-pointer"
                          onClick={() => setZoomedImage(String(answers[`${q.id}_essay_img`]))}
                        >
                          <img
                            src={String(answers[`${q.id}_essay_img`])}
                            alt="Ảnh bài làm tự luận của bạn"
                            className="max-h-64 max-w-full w-auto rounded-xl object-contain bg-white"
                          />
                          <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 rounded-xl flex items-center justify-center text-white text-xs font-bold transition-opacity">
                            <ZoomIn size={16} className="mr-1" /> Phóng to ảnh bài làm
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {isSubmitted && (
                    <div className="space-y-2.5">
                      {!result?.isGraded && (
                        <div className="p-3.5 rounded-2xl bg-teal-50 border border-teal-200 text-xs text-teal-900">
                          <strong className="block">Trạng thái: Đang chờ giáo viên chấm điểm tự luận</strong>
                          <span className="text-[11px] text-teal-700">
                            Điểm phần tự luận sẽ được cập nhật vào Lịch sử học tập và Bảng điểm sau khi giáo viên chấm xong.
                          </span>
                        </div>
                      )}

                      {canViewScore &&
                        exam.allowViewAnswersAfterSubmit !== false &&
                        showDetailedAnswers &&
                        (q.sampleAnswer || q.explanation) && (
                          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-2">
                            {q.sampleAnswer && (
                              <div>
                                <span className="font-bold text-emerald-700 block mb-0.5">
                                  Đáp án gợi ý / Hướng dẫn chấm:
                                </span>
                                <div className="leading-relaxed whitespace-pre-wrap">
                                  <MathView math={q.sampleAnswer} />
                                </div>
                              </div>
                            )}
                            {q.explanation && (
                              <div>
                                <span className="font-bold text-slate-900 block mb-0.5">Lời giải chi tiết:</span>
                                <div className="leading-relaxed">
                                  <MathView math={q.explanation} />
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        };

        if (isOneByOneMode && activeOneByOneQuestion) {
          const activePartMeta =
            activeOneByOneQuestion.part === 'part_2_true_false'
              ? { badge: 'Phần II · Đúng / Sai (4 ý)', badgeCls: 'bg-teal-600 text-white' }
              : activeOneByOneQuestion.part === 'part_3_short_answer'
              ? { badge: 'Phần III · Trả lời ngắn', badgeCls: 'bg-amber-600 text-white' }
              : activeOneByOneQuestion.part === 'part_4_essay'
              ? { badge: 'Phần IV · Tự luận', badgeCls: 'bg-emerald-600 text-white' }
              : { badge: 'Phần I · Trắc nghiệm 4 lựa chọn', badgeCls: 'bg-blue-600 text-white' };
          const stagePercent = Math.round(((safeActiveQuestionIndex + 1) / Math.max(1, orderedQuestions.length)) * 100);
          const isFirstQuestion = safeActiveQuestionIndex <= 0;
          const isLastQuestion = safeActiveQuestionIndex >= orderedQuestions.length - 1;

          return (
            <div className="space-y-4">
              {/* Thanh điều hướng câu hỏi kiểu Phòng Live */}
              <div className="bg-white rounded-3xl border border-indigo-200/80 p-4 sm:p-5 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-extrabold text-xs tabular-nums">
                      Câu {safeActiveQuestionIndex + 1} / {orderedQuestions.length}
                    </span>
                    <span className={`px-2.5 py-1 rounded-lg font-bold text-[11px] ${activePartMeta.badgeCls}`}>
                      {activePartMeta.badge}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500 tabular-nums">
                      Đã làm <strong className="text-emerald-600">{answeredQuestionCount}/{totalQuestionCount}</strong> câu
                    </span>
                    {isSubmitted && (
                      <button
                        type="button"
                        onClick={() => setReviewFullListAfterSubmit(true)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer"
                      >
                        Xem toàn bộ đề
                      </button>
                    )}
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-all duration-200"
                    style={{ width: `${stagePercent}%` }}
                  />
                </div>
              </div>

              {/* Thẻ câu hỏi hiện tại */}
              {renderQuestionCard(activeOneByOneQuestion)}

              {/* Thanh chuyển câu trước / câu tiếp kiểu Phòng Live */}
              <div className="p-4 rounded-3xl bg-white border border-slate-200 shadow-xs flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={isFirstQuestion}
                  onClick={() => setActiveQuestionIndex((prev) => Math.max(0, prev - 1))}
                  className="px-4 py-2.5 rounded-2xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ChevronLeft size={16} />
                  <span>Câu trước</span>
                </button>

                <span className="text-xs font-bold text-slate-500 tabular-nums">
                  Câu {safeActiveQuestionIndex + 1} / {orderedQuestions.length}
                </span>

                {isLastQuestion && !isSubmitted && isExamTimeActive && !isMaxAttemptsReached ? (
                  <button
                    type="button"
                    onClick={() => setShowSubmitModal(true)}
                    className="px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Send size={14} />
                    <span>Nộp Bài Thi</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isLastQuestion}
                    onClick={() => setActiveQuestionIndex((prev) => Math.min(orderedQuestions.length - 1, prev + 1))}
                    className="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>Câu tiếp theo</span>
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
            </div>
          );
        }

        return (
          <div className="space-y-8">
            {isSubmitted && exam.questionDisplayMode === 'one_by_one' && reviewFullListAfterSubmit && (
              <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-3 text-xs">
                <span className="font-bold text-indigo-900">Đang xem toàn bộ danh sách câu hỏi sau khi nộp bài.</span>
                <button
                  type="button"
                  onClick={() => setReviewFullListAfterSubmit(false)}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] shrink-0 cursor-pointer"
                >
                  Quay lại chế độ từng câu
                </button>
              </div>
            )}

            {/* PHẦN 1: TRẮC NGHIỆM 4 PHƯƠNG ÁN */}
            {exam.questions.some((q) => q.part === 'part_1_mcq') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-extrabold text-xs">Phần I</span>
                    <h3 className="font-extrabold text-base text-slate-900">
                      Câu Hỏi Trắc Nghiệm Nhiều Lựa Chọn (4 Chọn 1)
                    </h3>
                  </div>
                  <span className="text-xs text-blue-600 font-bold bg-blue-50 px-2.5 py-1 rounded-full">
                    Tổng:{' '}
                    {exam.questions
                      .filter((q) => q.part === 'part_1_mcq')
                      .reduce((sum, q) => sum + (q.points || 0), 0)
                      .toFixed(2)}
                    đ
                  </span>
                </div>

                {exam.questions
                  .filter((q) => q.part === 'part_1_mcq')
                  .map((q) => renderQuestionCard(q))}
              </div>
            )}

            {/* PHẦN 2: TRẮC NGHIỆM ĐÚNG / SAI 4 Ý */}
            {exam.questions.some((q) => q.part === 'part_2_true_false') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-teal-600 text-white font-extrabold text-xs">Phần II</span>
                    <h3 className="font-extrabold text-base text-slate-900">
                      Câu Hỏi Trắc Nghiệm Đúng / Sai (Mỗi câu gồm 4 ý độc lập)
                    </h3>
                  </div>
                  <span className="text-xs text-teal-700 font-bold bg-teal-50 px-2.5 py-1 rounded-full tabular-nums">
                    Tổng:{' '}
                    {exam.questions
                      .filter((q) => q.part === 'part_2_true_false')
                      .reduce((sum, q) => sum + (q.points || 0), 0)
                      .toFixed(2)}
                    đ
                  </span>
                </div>

                {exam.questions
                  .filter((q) => q.part === 'part_2_true_false')
                  .map((q) => renderQuestionCard(q))}
              </div>
            )}

            {/* PHẦN 3: CÂU TRẢ LỜI NGẮN (≤ 4 KÝ TỰ) */}
            {exam.questions.some((q) => q.part === 'part_3_short_answer') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-extrabold text-xs">Phần III</span>
                    <h3 className="font-extrabold text-base text-slate-900">
                      Câu Hỏi Trả Lời Ngắn (Điền kết quả tối đa 4 ký tự)
                    </h3>
                  </div>
                  <span className="text-xs text-amber-600 font-bold bg-amber-50 px-2.5 py-1 rounded-full tabular-nums">
                    Tổng:{' '}
                    {exam.questions
                      .filter((q) => q.part === 'part_3_short_answer')
                      .reduce((sum, q) => sum + (q.points || 0), 0)
                      .toFixed(2)}
                    đ
                  </span>
                </div>

                {exam.questions
                  .filter((q) => q.part === 'part_3_short_answer')
                  .map((q) => renderQuestionCard(q))}
              </div>
            )}

            {/* PHẦN 4: CÂU HỎI TỰ LUẬN */}
            {exam.questions.some((q) => q.part === 'part_4_essay') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-extrabold text-xs">Phần IV</span>
                    <h3 className="font-extrabold text-base text-slate-900">
                      Câu Hỏi Tự Luận (Trình bày lời giải chi tiết hoặc chụp ảnh bài làm)
                    </h3>
                  </div>
                  <span className="text-xs text-emerald-700 font-bold bg-emerald-50 px-2.5 py-1 rounded-full tabular-nums">
                    Tổng:{' '}
                    {exam.questions
                      .filter((q) => q.part === 'part_4_essay')
                      .reduce((sum, q) => sum + (q.points || 0), 0)
                      .toFixed(2)}
                    đ
                  </span>
                </div>

                {exam.questions
                  .filter((q) => q.part === 'part_4_essay')
                  .map((q) => renderQuestionCard(q))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Bottom Submission Action Bar */}
      {!isSubmitted && isExamTimeActive && !isMaxAttemptsReached && (
        <div className="p-6 rounded-3xl bg-white border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h4 className="font-bold text-slate-900 text-sm">Bạn đã làm xong bài kiểm tra?</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Đã trả lời <strong className="text-blue-600 font-bold">{answeredQuestionCount}/{totalQuestionCount}</strong> câu hỏi
              {flaggedQuestionCount > 0 ? (
                <> · Đang đánh dấu <strong className="text-amber-600 font-bold">{flaggedQuestionCount}</strong> câu</>
              ) : null}. Hãy kiểm tra lại trước khi nộp bài.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowSubmitModal(true)}
            className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-2 transition-all"
          >
            <Send size={15} />
            <span>Nộp Bài Thi Ngay</span>
          </button>
        </div>
      )}
      </div>

      {/* Bảng Câu Hỏi (Chưa làm / Đã làm / Đánh dấu) */}
      <aside className="order-first lg:order-last lg:sticky lg:top-24 bg-white rounded-3xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <LayoutGrid size={16} />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 leading-tight">Bảng Câu Hỏi</h3>
              <p className="text-[11px] text-slate-500 font-medium">
                Đã làm <strong className="text-emerald-600">{answeredQuestionCount}/{totalQuestionCount}</strong> câu
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsPaletteExpandedMobile((prev) => !prev)}
            className="lg:hidden px-2.5 py-1 rounded-xl border border-slate-200 text-slate-600 text-[11px] font-bold flex items-center gap-1"
          >
            <span>{isPaletteExpandedMobile ? 'Thu gọn' : 'Mở bảng'}</span>
            {isPaletteExpandedMobile ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        <div className={`${isPaletteExpandedMobile ? 'block' : 'hidden'} lg:block space-y-3.5`}>
          {/* Thanh lọc trạng thái */}
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setPaletteFilter('all')}
              className={`px-2.5 py-1.5 rounded-xl font-bold border text-left flex items-center justify-between transition-colors cursor-pointer ${
                paletteFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span>Tất cả</span>
              <span className="font-mono">{totalQuestionCount}</span>
            </button>
            <button
              type="button"
              onClick={() => setPaletteFilter('unanswered')}
              className={`px-2.5 py-1.5 rounded-xl font-bold border text-left flex items-center justify-between transition-colors cursor-pointer ${
                paletteFilter === 'unanswered'
                  ? 'bg-slate-700 text-white border-slate-700'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span>Chưa làm</span>
              <span className="font-mono">{unansweredQuestionCount}</span>
            </button>
            <button
              type="button"
              onClick={() => setPaletteFilter('answered')}
              className={`px-2.5 py-1.5 rounded-xl font-bold border text-left flex items-center justify-between transition-colors cursor-pointer ${
                paletteFilter === 'answered'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <span>Đã làm</span>
              <span className="font-mono">{answeredQuestionCount}</span>
            </button>
            <button
              type="button"
              onClick={() => setPaletteFilter('flagged')}
              className={`px-2.5 py-1.5 rounded-xl font-bold border text-left flex items-center justify-between transition-colors cursor-pointer ${
                paletteFilter === 'flagged'
                  ? 'bg-amber-500 text-white border-amber-500'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
            >
              <span className="flex items-center gap-1">
                <Flag size={11} className={paletteFilter === 'flagged' ? 'fill-white' : 'fill-amber-500 text-amber-600'} />
                <span>Đánh dấu</span>
              </span>
              <span className="font-mono">{flaggedQuestionCount}</span>
            </button>
          </div>

          {/* Chú thích màu sắc */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-semibold text-slate-500 px-0.5">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-white border border-slate-300 inline-block" />
              <span>Chưa làm</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
              <span>Đã làm</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 border border-amber-500 inline-block" />
              <span>Đánh dấu</span>
            </span>
          </div>

          {/* Lưới các câu hỏi theo từng phần */}
          <div className="space-y-3 max-h-[340px] lg:max-h-[420px] overflow-y-auto pr-1">
            {(
              [
                { part: 'part_1_mcq', label: 'Phần I · Trắc nghiệm' },
                { part: 'part_2_true_false', label: 'Phần II · Đúng / Sai' },
                { part: 'part_3_short_answer', label: 'Phần III · Trả lời ngắn' },
                { part: 'part_4_essay', label: 'Phần IV · Tự luận' },
              ] as const
            ).map(({ part, label }) => {
              const partQuestions = exam.questions.filter((q) => {
                if (q.part !== part) return false;
                const answered = isQuestionAnswered(q);
                const flagged = flaggedQuestionIds.has(q.id);
                if (paletteFilter === 'unanswered') return !answered;
                if (paletteFilter === 'answered') return answered;
                if (paletteFilter === 'flagged') return flagged;
                return true;
              });

              if (partQuestions.length === 0) return null;

              return (
                <div key={part} className="space-y-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                    {label}
                  </span>
                  <div className="grid grid-cols-5 sm:grid-cols-8 lg:grid-cols-5 gap-1.5">
                    {partQuestions.map((q) => {
                      const answered = isQuestionAnswered(q);
                      const flagged = flaggedQuestionIds.has(q.id);
                      const subCount = part === 'part_2_true_false' ? getPart2AnsweredSubCount(q) : 0;
                      const result = scoreReport?.details[q.id];
                      const isCurrentOneByOne = isOneByOneMode && activeOneByOneQuestion?.id === q.id;

                      let btnStyle = 'bg-white text-slate-700 border-slate-300 hover:border-blue-400 hover:bg-blue-50';
                      if (isSubmitted && canViewScore && result) {
                        if (part === 'part_4_essay' && !result.isGraded) {
                          btnStyle = answered
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'bg-slate-200 text-slate-600 border-slate-300';
                        } else {
                          const isFull =
                            part === 'part_2_true_false' ? result.correctCount === 4 : Boolean(result.isCorrect);
                          const isPartial =
                            part === 'part_2_true_false' && result.correctCount > 0 && result.correctCount < 4;
                          if (isFull) {
                            btnStyle = 'bg-emerald-600 text-white border-emerald-600';
                          } else if (isPartial) {
                            btnStyle = 'bg-amber-500 text-white border-amber-500';
                          } else {
                            btnStyle = 'bg-rose-500 text-white border-rose-500';
                          }
                        }
                      } else if (answered && flagged) {
                        btnStyle = 'bg-emerald-600 text-white border-amber-400 ring-2 ring-amber-300';
                      } else if (answered) {
                        btnStyle = 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700';
                      } else if (flagged) {
                        btnStyle = 'bg-amber-100 text-amber-900 border-amber-500 ring-1 ring-amber-300 hover:bg-amber-200';
                      }

                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => scrollToQuestion(q.id)}
                          title={`Câu ${q.questionNumber}${answered ? (part === 'part_2_true_false' && subCount < 4 ? ` (Đã làm ${subCount}/4 ý)` : ' (Đã làm)') : ' (Chưa làm)'}${flagged ? ' · Đã đánh dấu' : ''}`}
                          className={`relative h-9 rounded-xl border text-xs font-extrabold flex items-center justify-center transition-all cursor-pointer ${btnStyle} ${
                            isCurrentOneByOne ? 'ring-2 ring-indigo-600 ring-offset-1' : ''
                          }`}
                        >
                          <span>{q.questionNumber}</span>
                          {flagged && (
                            <span
                              className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-500 border border-white flex items-center justify-center shadow-2xs"
                              aria-label="Đã đánh dấu"
                            >
                              <Flag size={8} className="text-white fill-white" />
                            </span>
                          )}
                          {!isSubmitted && part === 'part_2_true_false' && answered && subCount < 4 && (
                            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1 rounded bg-white text-[8px] leading-tight font-black text-teal-700 border border-teal-200">
                              {subCount}/4
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {exam.questions.filter((q) => {
              const answered = isQuestionAnswered(q);
              const flagged = flaggedQuestionIds.has(q.id);
              if (paletteFilter === 'unanswered') return !answered;
              if (paletteFilter === 'answered') return answered;
              if (paletteFilter === 'flagged') return flagged;
              return true;
            }).length === 0 && (
              <div className="py-5 text-center text-xs text-slate-400 font-medium bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                Không có câu hỏi nào trong mục này
              </div>
            )}
          </div>

          {/* Nút thao tác nhanh */}
          {!isSubmitted && isExamTimeActive && !isMaxAttemptsReached && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              {unansweredQuestionCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const nextUnanswered = exam.questions.find((q) => !isQuestionAnswered(q));
                    if (nextUnanswered) scrollToQuestion(nextUnanswered.id);
                  }}
                  className="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] transition-colors cursor-pointer"
                >
                  Tới câu chưa làm tiếp theo
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSubmitModal(true)}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Send size={14} />
                <span>Nộp Bài Thi ({answeredQuestionCount}/{totalQuestionCount})</span>
              </button>
            </div>
          )}
        </div>
      </aside>
      </div>

      {/* Modal Phóng To Hình Ảnh Đính Kèm */}
      {zoomedImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-xs"
          onClick={() => setZoomedImage(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] bg-white p-3 rounded-3xl shadow-2xl animate-in zoom-in-95">
            <button
              onClick={() => setZoomedImage(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-slate-900/60 hover:bg-slate-900 text-white transition-colors"
            >
              <X size={18} />
            </button>
            <ExamImage src={zoomedImage} alt="Hình vẽ phóng to" className="max-h-[85vh] max-w-full w-auto rounded-2xl object-contain" />
          </div>
        </div>
      )}

      <InteractiveEmbedModal
        embed={activeEmbedModal}
        onClose={() => setActiveEmbedModal(null)}
      />

      {/* Anti-Cheat Warning Modal */}
      {showWarningModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 space-y-4 shadow-2xl border-2 border-red-500 animate-in fade-in zoom-in-95 duration-150">
            <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <AlertTriangle size={32} />
            </div>
            <div className="text-center space-y-1">
              <h4 className="text-lg font-black text-slate-900">CẢNH BÁO VI PHẠM QUY CHẾ</h4>
              <p className="text-xs font-bold text-red-600">
                Số lần vi phạm: {infractionCount}/{maxAllowedInfractions}
              </p>
            </div>
            <p className="text-sm text-slate-600 text-center leading-relaxed">{warningMessage}</p>
            <button
              onClick={() => setShowWarningModal(false)}
              className="w-full py-3 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-xs transition-colors"
            >
              Tôi Đã Hiểu Và Quay Lại Làm Bài
            </button>
          </div>
        </div>
      )}

      {/* Modal Xác Nhận Thoát Khỏi Phòng Thi */}
      {showExitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
              <AlertTriangle size={24} />
            </div>
            <div className="text-center space-y-1">
              <h4 className="text-base font-black text-slate-900">Rời Khỏi Phòng Thi?</h4>
              <p className="text-xs text-slate-500 leading-relaxed">
                Bạn đang trong thời gian làm bài. Bản nháp bài làm của bạn đã được tự động lưu. Bạn có chắc chắn muốn thoát về Nhóm Lớp không?
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowExitModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50"
              >
                Tiếp Tục Làm Bài
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExitModal(false);
                  exitFullscreen();
                  if (onExitExam) onExitExam();
                }}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs"
              >
                Thoát Phòng Thi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xác Nhận Nộp Bài Thi */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 space-y-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center mx-auto">
              <Send size={26} />
            </div>

            <div className="text-center space-y-1">
              <h4 className="text-lg font-black text-slate-900">
                {isWrongBankPractice ? 'Xác Nhận Chấm Bài Tự Luyện?' : 'Xác Nhận Nộp Bài Thi?'}
              </h4>
              <p className="text-xs text-slate-500">
                {isWrongBankPractice
                  ? 'Hệ thống sẽ chấm điểm tự động ngay trên màn hình để bạn tự ôn tập. Kết quả này không gửi lên bảng điểm lớp của giáo viên.'
                  : 'Hệ thống sẽ ghi nhận và chấm điểm tự động toàn bộ bài thi của bạn.'}
              </p>
            </div>

            {/* Thống kê câu hỏi đã làm & thời gian còn lại */}
            <div className="grid grid-cols-2 gap-2 text-center text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-slate-400 block text-[11px]">Đã trả lời</span>
                <span className="text-base font-black text-slate-900 font-mono">
                  {answeredQuestionCount} / {totalQuestionCount}
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-slate-400 block text-[11px]">Thời gian còn</span>
                <span className="text-base font-black text-blue-600 font-mono">
                  {formatTimer(timeLeft)}
                </span>
              </div>
            </div>

            {/* Cảnh báo nếu còn câu chưa trả lời hoặc đang đánh dấu */}
            {unansweredQuestionCount > 0 ? (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-amber-800">
                  <AlertTriangle size={15} className="shrink-0" />
                  <span>Bạn còn {unansweredQuestionCount} câu hỏi chưa làm!</span>
                </div>
                <p className="text-[11px] text-amber-700 leading-relaxed">
                  Các câu hỏi bỏ trống sẽ nhận 0 điểm.{flaggedQuestionCount > 0 ? ` Ngoài ra bạn đang đánh dấu ${flaggedQuestionCount} câu cần xem lại.` : ''} Bạn có chắc chắn muốn nộp bài bây giờ không?
                </p>
              </div>
            ) : flaggedQuestionCount > 0 ? (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                <Flag size={16} className="text-amber-600 fill-amber-500 shrink-0" />
                <div>
                  <span className="font-bold block">Bạn đang đánh dấu {flaggedQuestionCount} câu cần xem lại!</span>
                  <span className="text-amber-700 text-[11px]">Bạn đã trả lời đủ {totalQuestionCount} câu, có muốn kiểm tra lại các câu đã đánh dấu trước khi nộp không?</span>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
                <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                <div>
                  <span className="font-bold block">Đã hoàn thành toàn bộ câu hỏi!</span>
                  <span className="text-emerald-700 text-[11px]">Bạn đã trả lời đầy đủ {totalQuestionCount}/{totalQuestionCount} câu.</span>
                </div>
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="flex-1 py-3 rounded-2xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 transition-colors"
              >
                Kiểm Tra Lại
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSubmitModal(false);
                  handleSubmitExam();
                }}
                className="flex-1 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition-colors"
              >
                Xác Nhận Nộp Bài
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  </div>
);
};

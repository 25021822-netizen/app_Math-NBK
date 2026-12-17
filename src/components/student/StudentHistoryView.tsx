import React, { useState, useMemo } from 'react';
import {
  StudentExamSubmission,
  Exam,
  Question,
  Classroom,
  InteractiveEmbedConfig,
  canStudentViewExamScore,
  isPracticeWrongBankSubmission,
} from '../../types/math';
import {
  classifyScoreByScale,
  computeGradebookAnalytics,
  formatPointsNumber,
  getExamScaleInfo,
  getSubmissionScalePoints,
  isAnswerEquivalent,
} from '../../lib/scoringEngine';
import { MathView } from '../MathView';
import { ExamImage } from '../common/ExamImage';
import { InteractiveEmbedButton, InteractiveEmbedModal } from '../common/InteractiveEmbedModal';
import {
  FileCheck,
  Award,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RotateCcw,
  Eye,
  EyeOff,
  Filter,
  Search,
  BookOpen,
  TrendingUp,
  X,
  ShieldCheck,
  ChevronRight,
  Flame,
  Zap,
  Lock,
  Target,
  BarChart3,
  Sparkles,
} from 'lucide-react';

interface StudentHistoryViewProps {
  currentStudentId: string;
  submissions: StudentExamSubmission[];
  examsList: Exam[];
  classrooms: Classroom[];
  onRetakeExam: (examId: string) => void;
  onOpenExamHub: () => void;
  onStartWrongBankPractice?: (practiceExam: Exam) => void;
}

export const StudentHistoryView: React.FC<StudentHistoryViewProps> = ({
  currentStudentId,
  submissions,
  examsList,
  classrooms,
  onRetakeExam,
  onOpenExamHub,
  onStartWrongBankPractice,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [scoreFilter, setScoreFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [selectedSubmission, setSelectedSubmission] = useState<StudentExamSubmission | null>(null);
  const [showAnswersInHistory, setShowAnswersInHistory] = useState<boolean>(true);
  const [wrongPartFilter, setWrongPartFilter] = useState<
    'all' | 'part_1_mcq' | 'part_2_true_false' | 'part_3_short_answer' | 'part_4_essay'
  >('all');
  const [activeInteractiveEmbed, setActiveInteractiveEmbed] = useState<InteractiveEmbedConfig | null>(null);

  const examById = useMemo(() => {
    const map = new Map<string, Exam>();
    examsList.forEach((e) => map.set(e.id, e));
    return map;
  }, [examsList]);

  const canViewSubmissionScore = (sub: StudentExamSubmission): boolean => {
    const examObj = examById.get(sub.examId);
    return examObj ? canStudentViewExamScore(examObj) : true;
  };

  // Lọc danh sách bài đã làm của riêng học sinh hiện tại (không gồm bài tự luyện câu sai)
  const studentSubmissions = useMemo(() => {
    const normStudentId = (currentStudentId || '').trim().toLowerCase();
    return submissions.filter(
      (s) =>
        (s.studentId || '').trim().toLowerCase() === normStudentId &&
        !isPracticeWrongBankSubmission(s, examById.get(s.examId))
    );
  }, [submissions, currentStudentId, examById]);

  // Bộ lọc tìm kiếm và mức điểm (theo % thang điểm thực của đề)
  const filteredSubmissions = useMemo(() => {
    return studentSubmissions.filter((sub) => {
      const canView = canViewSubmissionScore(sub);
      if (scoreFilter !== 'all' && !canView) return false;

      if (scoreFilter !== 'all') {
        const subScale = getSubmissionScalePoints(sub, examsList);
        const rank = classifyScoreByScale(sub.score, subScale);
        if (scoreFilter === 'high' && rank.key !== 'excellent') return false;
        if (scoreFilter === 'medium' && rank.key !== 'good' && rank.key !== 'average') return false;
        if (scoreFilter === 'low' && rank.key !== 'below') return false;
      }

      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase();
        return (sub.examTitle || '').toLowerCase().includes(query);
      }
      return true;
    }).sort((a, b) => {
      const tb = Date.parse(b.submittedAt || '');
      const ta = Date.parse(a.submittedAt || '');
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
  }, [studentSubmissions, scoreFilter, searchTerm, examById, examsList]);

  // Thống kê cá nhân (tính theo thang điểm thực của từng đề)
  const stats = useMemo(() => {
    if (studentSubmissions.length === 0) {
      return {
        total: 0,
        visibleCount: 0,
        avg: 0,
        max: 0,
        totalHours: '0.0',
        highCount: 0,
        isUniformScale: true,
        scalePoints: 10,
        averagePercent: 0,
        maxSubmissionScale: 10,
      };
    }
    const visibleSubs = studentSubmissions.filter((s) => canViewSubmissionScore(s));
    const analytics = computeGradebookAnalytics(visibleSubs, examsList);
    const totalSec = studentSubmissions.reduce((a, b) => a + (Number(b.timeSpentSeconds) || 0), 0);
    const totalHours = (totalSec / 3600).toFixed(1);

    return {
      total: studentSubmissions.length,
      visibleCount: visibleSubs.length,
      avg: analytics.average,
      max: analytics.max,
      totalHours,
      highCount: analytics.excellentCount,
      isUniformScale: analytics.isUniformScale,
      scalePoints: analytics.scalePoints,
      averagePercent: analytics.averagePercent,
      maxSubmissionScale: analytics.maxSubmissionScale,
    };
  }, [studentSubmissions, examById, examsList]);

  // Đề thi của bài nộp đang xem
  const activeExam = useMemo(() => {
    if (!selectedSubmission) return null;
    return examById.get(selectedSubmission.examId) || null;
  }, [selectedSubmission, examById]);

  const canViewActiveScore = activeExam ? canStudentViewExamScore(activeExam) : true;
  const canRevealActiveAnswers = Boolean(
    activeExam && canViewActiveScore && activeExam.allowViewAnswersAfterSubmit !== false && showAnswersInHistory
  );

  // Dữ liệu biểu đồ tiến độ điểm số (%) & tỷ lệ đúng theo 3 phần (chỉ tính các bài đã công bố điểm)
  const progressData = useMemo(() => {
    const visibleChronological = studentSubmissions
      .filter((s) => canViewSubmissionScore(s))
      .slice()
      .sort((a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime());

    const recentPoints = visibleChronological.slice(-14).map((s) => {
      const examObj = examById.get(s.examId);
      const scale = getExamScaleInfo(examObj, s.score).totalPoints || 10;
      const percent = Math.max(0, Math.min(100, Math.round((s.score / scale) * 100)));
      const d = new Date(s.submittedAt);
      const dateLabel = `${d.getDate()}/${d.getMonth() + 1}`;
      return {
        id: s.id,
        title: s.examTitle,
        dateLabel,
        score: s.score,
        scale,
        percent,
      };
    });

    let p1Earned = 0;
    let p1Max = 0;
    let p2Earned = 0;
    let p2Max = 0;
    let p3Earned = 0;
    let p3Max = 0;
    let p4Earned = 0;
    let p4Max = 0;

    visibleChronological.forEach((s) => {
      const examObj = examById.get(s.examId);
      if (!examObj || !Array.isArray(examObj.questions)) return;
      const m1 = examObj.questions
        .filter((q) => q.part === 'part_1_mcq')
        .reduce((sum, q) => sum + (q.points || 0), 0);
      const m2 = examObj.questions
        .filter((q) => q.part === 'part_2_true_false')
        .reduce((sum, q) => sum + (q.points || 0), 0);
      const m3 = examObj.questions
        .filter((q) => q.part === 'part_3_short_answer')
        .reduce((sum, q) => sum + (q.points || 0), 0);
      const m4 = examObj.questions
        .filter((q) => q.part === 'part_4_essay')
        .reduce((sum, q) => sum + (q.points || 0), 0);

      if (m1 > 0) {
        p1Earned += s.partScores?.part1 || 0;
        p1Max += m1;
      }
      if (m2 > 0) {
        p2Earned += s.partScores?.part2 || 0;
        p2Max += m2;
      }
      if (m3 > 0) {
        p3Earned += s.partScores?.part3 || 0;
        p3Max += m3;
      }
      if (m4 > 0) {
        p4Earned += s.partScores?.part4 || 0;
        p4Max += m4;
      }
    });

    const pct1 = p1Max > 0 ? Math.min(100, Math.round((p1Earned / p1Max) * 100)) : null;
    const pct2 = p2Max > 0 ? Math.min(100, Math.round((p2Earned / p2Max) * 100)) : null;
    const pct3 = p3Max > 0 ? Math.min(100, Math.round((p3Earned / p3Max) * 100)) : null;
    const pct4 = p4Max > 0 ? Math.min(100, Math.round((p4Earned / p4Max) * 100)) : null;

    const delta =
      recentPoints.length >= 2
        ? recentPoints[recentPoints.length - 1].percent - recentPoints[recentPoints.length - 2].percent
        : null;

    return { points: recentPoints, pct1, pct2, pct3, pct4, delta };
  }, [studentSubmissions, examById]);

  // Kho luyện lại câu sai (lấy theo lần nộp mới nhất của từng đề để khi làm đúng lại sẽ tự xóa khỏi kho sai)
  const wrongQuestionsVault = useMemo(() => {
    const sortedDesc = studentSubmissions
      .slice()
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

    const latestByExam = new Map<string, StudentExamSubmission>();
    sortedDesc.forEach((s) => {
      if (!latestByExam.has(s.examId)) {
        latestByExam.set(s.examId, s);
      }
    });

    const collected: Array<{ key: string; examId: string; examTitle: string; question: Question }> = [];
    latestByExam.forEach((sub) => {
      const examObj = examById.get(sub.examId);
      if (!examObj || examObj.isPracticeWrongBank) return;
      if (!canStudentViewExamScore(examObj) || examObj.allowViewAnswersAfterSubmit === false) return;

      (examObj.questions || []).forEach((q) => {
        let isWrong = false;
        if (q.part === 'part_1_mcq') {
          const raw = sub.answers[q.id];
          const has = raw !== undefined && raw !== null && String(raw).trim() !== '';
          isWrong =
            !has ||
            String(raw).trim().toUpperCase() !== String(q.correctAnswer || '').trim().toUpperCase();
        } else if (q.part === 'part_2_true_false') {
          const items = Array.isArray(q.items) ? q.items : [];
          let matched = 0;
          items.forEach((it) => {
            const raw = sub.answers[`${q.id}_${it.subKey}`];
            const fmt =
              raw === true || raw === 'true' || raw === 'Đ'
                ? 'Đ'
                : raw === false || raw === 'false' || raw === 'S'
                ? 'S'
                : '';
            const expected = it.isCorrect ? 'Đ' : 'S';
            if (fmt && fmt === expected) matched += 1;
          });
          isWrong = items.length > 0 && matched < items.length;
        } else if (q.part === 'part_3_short_answer') {
          const raw = sub.answers[q.id];
          const has = raw !== undefined && raw !== null && String(raw).trim() !== '';
          isWrong = !has || !isAnswerEquivalent(String(raw).trim(), String(q.correctAnswer || '').trim());
        } else if (q.part === 'part_4_essay') {
          const gEntry = sub.essayGrades?.[q.id];
          isWrong = Boolean(gEntry && gEntry.score < (q.points || 0) - 1e-6);
        }

        if (isWrong) {
          collected.push({
            key: `${examObj.id}::${q.id}`,
            examId: examObj.id,
            examTitle: examObj.title,
            question: q,
          });
        }
      });
    });

    return collected;
  }, [studentSubmissions, examById]);

  const filteredWrongQuestions = useMemo(() => {
    if (wrongPartFilter === 'all') return wrongQuestionsVault;
    return wrongQuestionsVault.filter((item) => item.question.part === wrongPartFilter);
  }, [wrongQuestionsVault, wrongPartFilter]);

  const handleLaunchWrongPractice = () => {
    if (!onStartWrongBankPractice || filteredWrongQuestions.length === 0) return;
    const picked = filteredWrongQuestions.slice(0, 40).map((item, idx) => ({
      ...item.question,
      id: `${item.question.id}_retry_${idx + 1}`,
      questionNumber: idx + 1,
    }));
    const totalPoints = Math.round(picked.reduce((s, q) => s + (q.points || 0.25), 0) * 100) / 100;
    const practiceExam: Exam = {
      id: `exam_wrong_practice_${Date.now()}`,
      title: `Luyện Lại ${picked.length} Câu Chưa Đúng`,
      grade: 12,
      year: new Date().getFullYear(),
      durationMinutes: Math.max(15, Math.min(90, picked.length * 2)),
      totalPoints: totalPoints > 0 ? totalPoints : 10,
      status: 'approved',
      createdBy: currentStudentId,
      createdAt: new Date().toISOString(),
      distributionType: 'repository',
      scoreVisibility: 'immediate',
      allowViewAnswersAfterSubmit: true,
      enableScreenMonitoring: false,
      isPracticeWrongBank: true,
      questions: picked,
    };
    onStartWrongBankPractice(practiceExam);
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-8 space-y-8 animate-in fade-in duration-200">
      {/* Top Banner */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-blue-600 block">
            Hồ Sơ Học Tập Cá Nhân
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
            Tổng Hợp Các Bài Thi Đã Làm
          </h1>
        </div>

        <button
          onClick={onOpenExamHub}
          className="px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs flex items-center gap-2 transition-all shrink-0"
        >
          <BookOpen size={16} />
          <span>Vào Thi Đề Mới</span>
        </button>
      </div>

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-5 rounded-3xl bg-white border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="text-xs font-semibold">Đề Đã Hoàn Thành</span>
            <FileCheck size={18} className="text-blue-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">
            {stats.total}
          </div>
          <span className="text-[11px] text-slate-500 font-medium mt-1 block">
            Bài kiểm tra & khảo sát
          </span>
        </div>

        <div className="p-5 rounded-3xl bg-blue-50/70 border border-blue-200 shadow-xs">
          <div className="flex items-center justify-between text-blue-600 mb-1">
            <span className="text-xs font-bold">Điểm Trung Bình</span>
            <TrendingUp size={18} />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-blue-900 font-mono">
            {stats.visibleCount > 0 ? stats.avg.toFixed(2) : '--'}
            {stats.visibleCount > 0 && (
              <span className="text-xs font-sans font-bold text-blue-600 ml-1">
                /{formatPointsNumber(stats.scalePoints)}đ
              </span>
            )}
          </div>
          <span className="text-[11px] text-blue-700 font-semibold mt-1 block">
            {stats.visibleCount > 0
              ? stats.isUniformScale
                ? `Thang ${formatPointsNumber(stats.scalePoints)}đ · Đạt ${stats.averagePercent}%`
                : `Quy đổi thang 10 · Đạt ${stats.averagePercent}%`
              : 'Chưa có bài công bố điểm'}
          </span>
        </div>

        <div className="p-5 rounded-3xl bg-emerald-50/70 border border-emerald-200 shadow-xs">
          <div className="flex items-center justify-between text-emerald-600 mb-1">
            <span className="text-xs font-bold">Điểm Kỷ Lục</span>
            <Award size={18} />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-900 font-mono">
            {stats.visibleCount > 0 ? stats.max.toFixed(2) : '--'}
            {stats.visibleCount > 0 && (
              <span className="text-xs font-sans font-bold text-emerald-600 ml-1">
                /{formatPointsNumber(stats.maxSubmissionScale)}đ
              </span>
            )}
          </div>
          <span className="text-[11px] text-emerald-700 font-semibold mt-1 block">
            {stats.visibleCount > 0 ? `${stats.highCount} bài đạt loại Giỏi (≥80%)` : 'Chờ giáo viên mở điểm'}
          </span>
        </div>

        <div className="p-5 rounded-3xl bg-sky-50/70 border border-sky-200 shadow-xs">
          <div className="flex items-center justify-between text-sky-700 mb-1">
            <span className="text-xs font-bold">Thời Gian Luyện</span>
            <Clock size={18} />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-sky-900 font-mono tabular-nums">
            {stats.totalHours}h
          </div>
          <span className="text-[11px] text-sky-700 font-semibold mt-1 block">
            Rèn luyện nghiêm túc
          </span>
        </div>
      </div>

      {/* Biểu đồ tiến độ & Kho luyện lại câu sai */}
      {(progressData.points.length > 0 || wrongQuestionsVault.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Progress Chart + Part Mastery */}
          <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <BarChart3 size={17} />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">Biểu Đồ Tiến Độ Điểm Số</h2>
                  <p className="text-[11px] text-slate-500">
                    Theo dõi tỷ lệ % đạt được qua {progressData.points.length} bài thi đã công bố gần nhất
                  </p>
                </div>
              </div>
              {progressData.delta !== null && (
                <span
                  className={`text-xs font-extrabold ${
                    progressData.delta > 0
                      ? 'text-emerald-600'
                      : progressData.delta < 0
                      ? 'text-rose-600'
                      : 'text-slate-500'
                  }`}
                >
                  {progressData.delta > 0
                    ? `Tăng +${progressData.delta}% so với bài trước`
                    : progressData.delta < 0
                    ? `Giảm ${progressData.delta}% so với bài trước`
                    : 'Ổn định so với bài trước'}
                </span>
              )}
            </div>

            {progressData.points.length > 0 ? (
              <div className="w-full overflow-x-auto">
                {(() => {
                  const pts = progressData.points;
                  const W = 560;
                  const H = 160;
                  const padL = 34;
                  const padR = 16;
                  const padT = 14;
                  const padB = 26;
                  const innerW = W - padL - padR;
                  const innerH = H - padT - padB;
                  const coords = pts.map((p, idx) => {
                    const x = pts.length === 1 ? padL + innerW / 2 : padL + (idx / (pts.length - 1)) * innerW;
                    const y = padT + innerH - (p.percent / 100) * innerH;
                    return { ...p, x, y };
                  });
                  const polylineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
                  const areaStr =
                    coords.length > 0
                      ? `${coords[0].x.toFixed(1)},${(padT + innerH).toFixed(1)} ${polylineStr} ${coords[coords.length - 1].x.toFixed(1)},${(padT + innerH).toFixed(1)}`
                      : '';
                  return (
                    <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[360px] h-44 select-none">
                      <defs>
                        <linearGradient id="scoreTrendGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#2563eb" stopOpacity="0.22" />
                          <stop offset="100%" stopColor="#2563eb" stopOpacity="0.01" />
                        </linearGradient>
                      </defs>
                      {[0, 50, 80, 100].map((tick) => {
                        const y = padT + innerH - (tick / 100) * innerH;
                        return (
                          <g key={tick}>
                            <line
                              x1={padL}
                              y1={y}
                              x2={W - padR}
                              y2={y}
                              stroke={tick === 80 ? '#a7f3d0' : '#e2e8f0'}
                              strokeDasharray={tick === 0 ? undefined : '4 4'}
                              strokeWidth="1"
                            />
                            <text
                              x={padL - 6}
                              y={y + 3}
                              textAnchor="end"
                              fontSize="10"
                              fill="#64748b"
                              fontWeight="600"
                            >
                              {tick}%
                            </text>
                          </g>
                        );
                      })}
                      {coords.length >= 2 && <polygon points={areaStr} fill="url(#scoreTrendGrad)" />}
                      {coords.length >= 2 && (
                        <polyline
                          fill="none"
                          stroke="#2563eb"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={polylineStr}
                        />
                      )}
                      {coords.map((c, idx) => (
                        <g key={c.id}>
                          <circle
                            cx={c.x}
                            cy={c.y}
                            r="4.5"
                            fill={c.percent >= 80 ? '#10b981' : c.percent >= 50 ? '#2563eb' : '#f59e0b'}
                            stroke="#ffffff"
                            strokeWidth="2"
                          >
                            <title>{`${c.title}: ${c.score.toFixed(2)}/${formatPointsNumber(c.scale)}đ (${c.percent}%)`}</title>
                          </circle>
                          <text
                            x={c.x}
                            y={H - 6}
                            textAnchor="middle"
                            fontSize="9.5"
                            fill="#64748b"
                          >
                            {idx === 0 || idx === coords.length - 1 || coords.length <= 7 ? c.dateLabel : ''}
                          </text>
                        </g>
                      ))}
                    </svg>
                  );
                })()}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">
                Chưa có bài thi công bố điểm để vẽ biểu đồ tiến độ.
              </div>
            )}

            {/* Part Accuracy Breakdown */}
            <div className={`grid gap-3 pt-2 border-t border-slate-100 ${progressData.pct4 !== null ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
              {[
                { label: 'Phần I · Trắc nghiệm', pct: progressData.pct1, barClass: 'bg-blue-600', textClass: 'text-blue-700' },
                { label: 'Phần II · Đúng/Sai', pct: progressData.pct2, barClass: 'bg-teal-600', textClass: 'text-teal-700' },
                { label: 'Phần III · Trả lời ngắn', pct: progressData.pct3, barClass: 'bg-amber-500', textClass: 'text-amber-700' },
                ...(progressData.pct4 !== null
                  ? [{ label: 'Phần IV · Tự luận', pct: progressData.pct4, barClass: 'bg-emerald-600', textClass: 'text-emerald-700' }]
                  : []),
              ].map((item) => (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-600 truncate">{item.label}</span>
                    <span className={`font-mono font-extrabold tabular-nums ${item.textClass}`}>
                      {item.pct !== null ? `${item.pct}%` : '--'}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${item.barClass}`}
                      style={{ width: `${item.pct ?? 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Wrong-Answer Practice Vault */}
          <div className="bg-white rounded-3xl border border-rose-200/80 p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <Target size={18} />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">Kho Luyện Lại Câu Sai</h2>
                  <p className="text-[11px] text-slate-500">
                    Tự động gom câu sai hoặc bỏ trống từ các đề đã công bố
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-100 flex items-baseline justify-between">
                <span className="text-xs font-bold text-rose-900">Số câu cần ôn lại:</span>
                <span className="text-2xl font-black font-mono text-rose-600">
                  {filteredWrongQuestions.length}
                  <span className="text-xs font-sans font-semibold text-rose-500 ml-1">câu</span>
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'part_1_mcq', label: 'Phần I' },
                    { id: 'part_2_true_false', label: 'Phần II' },
                    { id: 'part_3_short_answer', label: 'Phần III' },
                    { id: 'part_4_essay', label: 'Phần IV' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setWrongPartFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                      wrongPartFilter === tab.id
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {filteredWrongQuestions.length > 0 && onStartWrongBankPractice ? (
                <button
                  type="button"
                  onClick={handleLaunchWrongPractice}
                  className="w-full py-2.5 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Sparkles size={15} />
                  <span>
                    Luyện Lại Ngay ({Math.min(40, filteredWrongQuestions.length)} câu)
                  </span>
                </button>
              ) : (
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold text-center">
                  {wrongQuestionsVault.length === 0
                    ? 'Tuyệt vời! Bạn chưa có câu sai tồn đọng nào.'
                    : 'Không có câu sai nào thuộc phần đã chọn.'}
                </div>
              )}
              <p className="text-[10px] text-slate-400 text-center">
                Làm lại đạt 100% ở bài thi gốc sẽ tự động gỡ câu khỏi kho sai.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-500">Mức điểm:</span>
          {(['all', 'high', 'medium', 'low'] as const).map((filter) => (
            <button
              key={filter}
              onClick={() => setScoreFilter(filter)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                scoreFilter === filter
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {filter === 'all'
                ? 'Tất cả'
                : filter === 'high'
                ? 'Giỏi (≥80%)'
                : filter === 'medium'
                ? 'TB - Khá (50-79%)'
                : 'Cần ôn lại (<50%)'}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search size={15} className="absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm theo tên đề thi..."
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 text-xs font-semibold focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* Submissions List */}
      {filteredSubmissions.length > 0 ? (
        <div className="space-y-4">
          {filteredSubmissions.map((sub) => {
            const cls = classrooms.find((c) => c.id === sub.classId);
            const examObj = examById.get(sub.examId);
            const canViewScore = canViewSubmissionScore(sub);
            const safeScore = Number(sub.score) || 0;
            const safeSubmittedTs = Date.parse(sub.submittedAt || '');
            const formattedSubmittedAt = Number.isFinite(safeSubmittedTs)
              ? new Date(safeSubmittedTs).toLocaleString('vi-VN')
              : 'Chưa rõ thời gian';
            const safeMinutes = Math.round((Number(sub.timeSpentSeconds) || 0) / 60);
            const part1Score = sub.partScores?.part1 ?? 0;
            const part2Score = sub.partScores?.part2 ?? 0;
            const part3Score = sub.partScores?.part3 ?? 0;
            const part4Score = sub.partScores?.part4 ?? 0;
            const essayQuestions = (examObj?.questions || []).filter((q) => q.part === 'part_4_essay');
            const hasEssay =
              essayQuestions.length > 0 ||
              part4Score > 0 ||
              Boolean(sub.essayGrades && Object.keys(sub.essayGrades).length > 0);
            const hasUngradedEssay = essayQuestions.some(
              (q) => typeof sub.essayGrades?.[q.id]?.score !== 'number'
            );
            const subScale = getExamScaleInfo(examObj, safeScore).totalPoints;
            const rankInfo = classifyScoreByScale(safeScore, subScale);

            return (
              <div
                key={sub.id}
                className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs hover:border-slate-300 transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
              >
                <div className="space-y-2 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
                      {cls?.name || 'Đề Thi Thử Tự Luyện'}
                    </span>
                    <span className="text-xs text-slate-400 flex items-center gap-1">
                      <Calendar size={13} />
                      <span>{formattedSubmittedAt}</span>
                    </span>
                    <span className="text-xs text-slate-400 flex items-center gap-1">
                      <Clock size={13} />
                      <span>{safeMinutes} phút</span>
                    </span>
                  </div>

                  <h3 className="text-base font-extrabold text-slate-900">{sub.examTitle || 'Bài thi'}</h3>

                  {/* Part scores summary */}
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                    {canViewScore ? (
                      <>
                        <span className="text-blue-700 bg-blue-50 px-2 py-0.5 rounded-lg tabular-nums">
                          P.I: <strong>{part1Score}đ</strong>
                        </span>
                        <span className="text-teal-700 bg-teal-50 px-2 py-0.5 rounded-lg tabular-nums">
                          P.II: <strong>{part2Score}đ</strong>
                        </span>
                        <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded-lg tabular-nums">
                          P.III: <strong>{part3Score}đ</strong>
                        </span>
                        {hasEssay && (
                          <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg tabular-nums font-sans font-semibold">
                            <span className="font-mono">P.IV: <strong>{part4Score}đ</strong></span>
                            {hasUngradedEssay ? ' · Chờ GV chấm' : ''}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-lg font-sans font-bold flex items-center gap-1">
                        <Lock size={12} />
                        <span>
                          {examObj?.scoreVisibility === 'after_close'
                            ? 'Điểm chi tiết sẽ công bố sau khi đóng đề'
                            : 'Giáo viên đang ẩn điểm bài thi này'}
                        </span>
                      </span>
                    )}

                    {sub.infractionCount > 0 ? (
                      <span className="text-rose-600 bg-rose-50 px-2 py-0.5 rounded-lg font-sans font-bold flex items-center gap-1">
                        <AlertTriangle size={12} />
                        <span>{sub.infractionCount} lần vi phạm</span>
                      </span>
                    ) : (
                      <span className="text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-lg font-sans font-bold flex items-center gap-1">
                        <ShieldCheck size={12} />
                        <span>Không vi phạm</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Score badge & Actions */}
                <div className="flex items-center gap-4 shrink-0 w-full md:w-auto justify-between md:justify-end pt-3 md:pt-0 border-t md:border-t-0 border-slate-100">
                  <div className="text-center md:text-right">
                    <span className="text-[10px] font-bold text-slate-400 block uppercase">Kết quả</span>
                    {canViewScore ? (
                      <div>
                        <span
                          className={`text-2xl font-black font-mono block ${
                            rankInfo.key === 'excellent'
                              ? 'text-emerald-600'
                              : rankInfo.key === 'good'
                              ? 'text-blue-600'
                              : rankInfo.key === 'average'
                              ? 'text-amber-600'
                              : 'text-rose-600'
                          }`}
                        >
                          {safeScore.toFixed(2)}
                          <span className="text-xs text-slate-400 font-sans font-normal">
                            /{formatPointsNumber(subScale)}đ
                          </span>
                        </span>
                        <span className="text-[10px] font-bold text-slate-500">
                          {rankInfo.percent}% · {rankInfo.label}
                        </span>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-extrabold mt-0.5">
                        <Lock size={12} />
                        <span>{examObj?.scoreVisibility === 'after_close' ? 'Chờ công bố' : 'Đã ẩn điểm'}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setSelectedSubmission(sub)}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition-colors"
                    >
                      <Eye size={15} />
                      <span>Xem Lại</span>
                    </button>
                    <button
                      onClick={() => {
                        try {
                          if (examObj?.enableScreenMonitoring !== false && document.documentElement.requestFullscreen) {
                            document.documentElement.requestFullscreen().catch(() => {});
                          }
                        } catch (e) {}
                        onRetakeExam(sub.examId);
                      }}
                      className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                    >
                      <RotateCcw size={15} />
                      <span>Làm Lại</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-400 space-y-3 shadow-xs">
          <BookOpen size={48} className="mx-auto text-slate-300" />
          <h3 className="font-extrabold text-slate-700 text-base">Chưa có bài thi nào được ghi nhận</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Bạn chưa hoàn thành bài tập hoặc bài kiểm tra nào. Hãy vào Nhóm lớp để làm các bài tập do thầy cô giao nhé!
          </p>
          <div className="pt-2">
            <button
              onClick={onOpenExamHub}
              className="px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs"
            >
              Vào Nhóm Lớp
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: XEM LẠI BÀI LÀM CHI TIẾT (STUDENT REVIEW ATTEMPT)                  */}
      {/* ========================================================================= */}
      {selectedSubmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 sm:p-8 space-y-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-start justify-between pb-4 border-b border-slate-100">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-600">
                  Xem Lại Lời Giải & Đáp Án Bài Thi
                </span>
                <h3 className="text-xl font-extrabold text-slate-900 mt-0.5">
                  {selectedSubmission.examTitle || 'Bài thi'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Nộp lúc:{' '}
                  {Number.isFinite(Date.parse(selectedSubmission.submittedAt || ''))
                    ? new Date(selectedSubmission.submittedAt).toLocaleString('vi-VN')
                    : 'Chưa rõ thời gian'}{' '}
                  · Thời gian: {Math.round((Number(selectedSubmission.timeSpentSeconds) || 0) / 60)} phút
                </p>
              </div>

              <div className="flex items-center gap-3">
                {activeExam && canViewActiveScore && activeExam.allowViewAnswersAfterSubmit !== false && (
                  <button
                    type="button"
                    onClick={() => setShowAnswersInHistory(!showAnswersInHistory)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border shadow-2xs ${
                      showAnswersInHistory
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                    title="Bật/Tắt hiển thị đáp án đúng để học sinh có thể tự suy ngẫm giải lại"
                  >
                    {showAnswersInHistory ? <EyeOff size={14} /> : <Eye size={14} />}
                    <span>{showAnswersInHistory ? 'Tắt Xem Đáp Án' : 'Bật Xem Đáp Án'}</span>
                  </button>
                )}

                <div className="text-right">
                  <span className="text-xs text-slate-400 font-semibold block">Điểm số:</span>
                  {canViewActiveScore ? (
                    <span className="text-2xl font-black font-mono text-blue-600">
                      {(Number(selectedSubmission.score) || 0).toFixed(2)} /{' '}
                      {formatPointsNumber(
                        getExamScaleInfo(activeExam, Number(selectedSubmission.score) || 0).totalPoints
                      )}{' '}
                      điểm
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-extrabold">
                      <Lock size={12} />
                      <span>{activeExam?.scoreVisibility === 'after_close' ? 'Chờ công bố' : 'Đã ẩn điểm'}</span>
                    </span>
                  )}
                </div>
                <button
                  onClick={() => setSelectedSubmission(null)}
                  className="p-1 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Questions Detailed List */}
            {!activeExam ? (
              <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-2 text-center">
                <AlertTriangle size={28} className="mx-auto text-amber-600" />
                <h4 className="font-extrabold text-sm">Đề thi gốc đã bị xóa hoặc gỡ khỏi hệ thống</h4>
                <p className="text-amber-800">
                  Kết quả điểm số của bạn vẫn được lưu lại (Phần I: {selectedSubmission.partScores?.part1 ?? 0}đ · Phần II: {selectedSubmission.partScores?.part2 ?? 0}đ · Phần III: {selectedSubmission.partScores?.part3 ?? 0}đ
                  {typeof selectedSubmission.partScores?.part4 === 'number' && selectedSubmission.partScores.part4 > 0
                    ? ` · Phần IV: ${selectedSubmission.partScores.part4}đ`
                    : ''}
                  ), tuy nhiên nội dung từng câu hỏi không còn khả dụng.
                </p>
              </div>
            ) : (
            <div className="space-y-4">
              {activeExam.questions.map((q) => {
                const submissionAnswers = selectedSubmission.answers || {};
                let isQuestionCorrect = false;
                let isQuestionPartial = false;
                let studentDisplayAns = '';
                let correctDisplayAns = '';

                if (q.part === 'part_1_mcq') {
                  const rawMcq = submissionAnswers[q.id];
                  const hasMcq = rawMcq !== undefined && rawMcq !== null && String(rawMcq).trim() !== '';
                  studentDisplayAns = hasMcq ? String(rawMcq).trim() : 'Chưa trả lời';
                  correctDisplayAns = q.correctAnswer;
                  isQuestionCorrect =
                    hasMcq &&
                    String(rawMcq).trim().toUpperCase() ===
                      String(q.correctAnswer || '').trim().toUpperCase();
                } else if (q.part === 'part_2_true_false') {
                  const aAns = submissionAnswers[`${q.id}_a`];
                  const bAns = submissionAnswers[`${q.id}_b`];
                  const cAns = submissionAnswers[`${q.id}_c`];
                  const dAns = submissionAnswers[`${q.id}_d`];
                  const fmtTF = (v: unknown) => {
                    if (v === undefined || v === null || v === '') return '—';
                    if (v === true || v === 'true' || v === 'Đ') return 'Đ';
                    if (v === false || v === 'false' || v === 'S') return 'S';
                    return String(v);
                  };
                  const items = Array.isArray(q.items) ? q.items : [];
                  studentDisplayAns = `a:${fmtTF(aAns)}, b:${fmtTF(bAns)}, c:${fmtTF(cAns)}, d:${fmtTF(dAns)}`;
                  correctDisplayAns = items.map((it) => `${it.subKey}:${it.isCorrect ? 'Đ' : 'S'}`).join(', ');
                  let matchedCount = 0;
                  items.forEach((it) => {
                    const fmt = fmtTF(submissionAnswers[`${q.id}_${it.subKey}`]);
                    const expected = it.isCorrect ? 'Đ' : 'S';
                    if (fmt === expected) matchedCount += 1;
                  });
                  isQuestionCorrect = items.length > 0 && matchedCount === items.length;
                  isQuestionPartial = !isQuestionCorrect && matchedCount > 0;
                } else if (q.part === 'part_3_short_answer') {
                  const rawShort = submissionAnswers[q.id];
                  const hasShort = rawShort !== undefined && rawShort !== null && String(rawShort).trim() !== '';
                  studentDisplayAns = hasShort ? String(rawShort).trim() : 'Chưa trả lời';
                  correctDisplayAns = q.correctAnswer;
                  isQuestionCorrect =
                    hasShort &&
                    isAnswerEquivalent(String(studentDisplayAns), String(correctDisplayAns));
                } else if (q.part === 'part_4_essay') {
                  const rawEssay = submissionAnswers[q.id];
                  const hasEssayText = rawEssay !== undefined && rawEssay !== null && String(rawEssay).trim() !== '';
                  studentDisplayAns = hasEssayText ? String(rawEssay).trim() : '';
                  correctDisplayAns = q.sampleAnswer || 'Chấm tự luận theo hướng dẫn';
                  const gEntry = selectedSubmission.essayGrades?.[q.id];
                  isQuestionCorrect = Boolean(gEntry && gEntry.score >= (q.points || 0) - 1e-6);
                  isQuestionPartial = Boolean(gEntry && gEntry.score > 0 && gEntry.score < (q.points || 0) - 1e-6);
                }

                const essayImgUrl =
                  q.part === 'part_4_essay' && typeof submissionAnswers[`${q.id}_essay_img`] === 'string'
                    ? String(submissionAnswers[`${q.id}_essay_img`])
                    : '';
                const essayGradeEntry = q.part === 'part_4_essay' ? selectedSubmission.essayGrades?.[q.id] : undefined;

                return (
                  <div
                    key={q.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2.5 text-xs shadow-xs"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-slate-900 text-white font-bold flex items-center justify-center text-[11px]">
                          {q.questionNumber}
                        </span>
                        <span className="font-bold text-slate-700">
                          {q.part === 'part_1_mcq'
                            ? 'Trắc nghiệm 4 lựa chọn'
                            : q.part === 'part_2_true_false'
                            ? 'Đúng/Sai 4 ý'
                            : q.part === 'part_3_short_answer'
                            ? 'Trả lời ngắn'
                            : 'Tự luận'}
                        </span>
                      </div>
                      <span className="font-semibold text-slate-500">Thang điểm: {q.points}đ</span>
                    </div>

                    <div className="font-semibold text-slate-900 leading-relaxed">
                      <MathView math={q.prompt} />
                    </div>

                    {/* Ảnh đính kèm nếu có */}
                    {(q.pdfAttachmentUrl || q.imageAttachment) && (
                      <div className="p-2 bg-slate-50 rounded-xl border border-slate-200 inline-block max-w-full">
                        <ExamImage src={q.pdfAttachmentUrl || q.imageAttachment} alt="Ảnh đề bài" className="max-h-40 max-w-full w-auto rounded-lg object-contain bg-white" />
                      </div>
                    )}

                    {/* Ảnh khối đáp án nếu có */}
                    {q.optionsAttachmentUrl && (
                      <div className="p-2 bg-slate-50 rounded-xl border border-slate-200 inline-block max-w-full">
                        <ExamImage src={q.optionsAttachmentUrl} alt="Khối đáp án" className="max-h-40 max-w-full w-auto rounded-lg object-contain bg-white" />
                      </div>
                    )}

                    {q.latex && (
                      <div className="p-2.5 bg-slate-50 rounded-xl">
                        <MathView math={q.latex} block />
                      </div>
                    )}

                    {q.interactiveEmbed && (
                      <div className="pt-0.5">
                        <InteractiveEmbedButton
                          embed={q.interactiveEmbed}
                          onOpen={setActiveInteractiveEmbed}
                        />
                      </div>
                    )}

                    {q.part === 'part_4_essay' ? (
                      <div className="space-y-2.5 pt-1">
                        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] font-bold text-slate-500 uppercase">Bài làm của bạn:</span>
                            {canViewActiveScore && (
                              essayGradeEntry ? (
                                <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 font-bold text-[11px] tabular-nums">
                                  Điểm GV chấm: {essayGradeEntry.score}/{q.points}đ
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-lg bg-teal-50 text-teal-700 border border-teal-200 font-bold text-[11px]">
                                  Chờ giáo viên chấm
                                </span>
                              )
                            )}
                          </div>
                          {studentDisplayAns ? (
                            <div className="text-xs text-slate-900 leading-relaxed whitespace-pre-wrap">
                              <MathView math={studentDisplayAns} />
                            </div>
                          ) : !essayImgUrl ? (
                            <p className="text-slate-400 italic">Chưa nhập nội dung bài làm.</p>
                          ) : null}
                          {essayImgUrl && (
                            <div className="p-2 bg-white rounded-xl border border-slate-200 inline-block max-w-full">
                              <img
                                src={essayImgUrl}
                                alt="Ảnh bài làm tự luận"
                                className="max-h-56 max-w-full w-auto rounded-lg object-contain"
                              />
                            </div>
                          )}
                        </div>

                        {canViewActiveScore && essayGradeEntry?.feedback && (
                          <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-[11px]">
                            <span className="font-bold block mb-0.5">Nhận xét của giáo viên:</span>
                            <p className="whitespace-pre-wrap">{essayGradeEntry.feedback}</p>
                          </div>
                        )}

                        {canRevealActiveAnswers && q.sampleAnswer && (
                          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-[11px] space-y-1">
                            <span className="font-bold text-blue-700 block">Đáp án gợi ý / Hướng dẫn chấm:</span>
                            <div className="leading-relaxed whitespace-pre-wrap">
                              <MathView math={q.sampleAnswer} />
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
                        <div
                          className={`p-2.5 rounded-xl border ${
                            !canRevealActiveAnswers
                              ? 'bg-slate-50 border-slate-200 text-slate-800'
                              : isQuestionCorrect
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                              : isQuestionPartial
                              ? 'bg-amber-50 border-amber-300 text-amber-900'
                              : 'bg-rose-50 border-rose-300 text-rose-900'
                          }`}
                        >
                          <span className="block text-[10px] font-sans font-bold opacity-75">Bạn đã chọn:</span>
                          <strong>{studentDisplayAns}</strong>
                        </div>
                        {canRevealActiveAnswers ? (
                          <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900">
                            <span className="block text-[10px] font-sans font-bold text-blue-700">Đáp án chính xác:</span>
                            <strong>{correctDisplayAns}</strong>
                          </div>
                        ) : (
                          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-400 italic flex items-center justify-center font-sans">
                            <span>{!canViewActiveScore ? 'Đáp án & điểm đang chờ công bố' : 'Đáp án đúng đã được ẩn'}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {canRevealActiveAnswers && q.explanation && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-[11px] space-y-1">
                        <span className="font-bold text-slate-900 block">Lời giải chi tiết:</span>
                        <div className="leading-relaxed">
                          <MathView math={q.explanation} />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            )}

            {/* Footer */}
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setSelectedSubmission(null)}
                className="flex-1 py-3 rounded-2xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Đóng
              </button>
              {activeExam && (
                <button
                  onClick={() => {
                    const examId = selectedSubmission.examId;
                    setSelectedSubmission(null);
                    onRetakeExam(examId);
                  }}
                  className="flex-1 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-1.5"
                >
                  <RotateCcw size={15} />
                  <span>Làm Lại Đề Này Ngay</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <InteractiveEmbedModal
        embed={activeInteractiveEmbed}
        onClose={() => setActiveInteractiveEmbed(null)}
      />
    </div>
  );
};

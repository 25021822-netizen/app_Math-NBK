import React, { useMemo, useState, useEffect } from 'react';
import {
  Classroom,
  ClassroomLesson,
  ClassroomRankingConfig,
  Exam,
  StudentExamSubmission,
  UserProfile,
  UserRole,
} from '../../types/math';
import { computeClassroomRanking, normalizeRankingConfigForSave } from '../../utils/classroomRanking';
import {
  Trophy,
  Medal,
  BookOpen,
  FileCheck,
  Search,
  Settings2,
  Check,
  X,
  Users,
  Sparkles,
  TrendingUp,
  Award,
  Plus,
  History,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

interface ClassroomLeaderboardPanelProps {
  classroom: Classroom;
  allUsers: UserProfile[];
  examsList: Exam[];
  classroomLessons: ClassroomLesson[];
  submissions: StudentExamSubmission[];
  currentUserId: string;
  currentUserEmail?: string;
  userRole: UserRole;
  onSaveRankingConfig?: (classId: string, config: ClassroomRankingConfig) => Promise<void> | void;
  onAdjustStudentBonusPoints?: (
    classId: string,
    student: { id: string; name: string },
    delta: number,
    note?: string
  ) => Promise<void> | void;
}

const BONUS_PRESETS = [5, 10, 20, 50, -5, -10];

export const ClassroomLeaderboardPanel: React.FC<ClassroomLeaderboardPanelProps> = ({
  classroom,
  allUsers,
  examsList,
  classroomLessons,
  submissions,
  currentUserId,
  currentUserEmail,
  userRole,
  onSaveRankingConfig,
  onAdjustStudentBonusPoints,
}) => {
  const isTeacherOrAdmin = userRole === 'teacher' || userRole === 'admin';
  const canAwardBonus = isTeacherOrAdmin && Boolean(onAdjustStudentBonusPoints);

  const summary = useMemo(
    () =>
      computeClassroomRanking(classroom, {
        allUsers,
        examsList,
        classroomLessons,
        submissions,
        isTeacherOrAdmin,
      }),
    [classroom, allUsers, examsList, classroomLessons, submissions, isTeacherOrAdmin]
  );

  const [searchStudent, setSearchStudent] = useState('');
  const [isEditingConfig, setIsEditingConfig] = useState(false);
  const [draftExamPoints, setDraftExamPoints] = useState(String(summary.config.pointsPerExam));
  const [draftExamScoreBonusMax, setDraftExamScoreBonusMax] = useState(
    String(summary.config.examScoreBonusMax)
  );
  const [draftLessonPoints, setDraftLessonPoints] = useState(String(summary.config.pointsPerLesson));
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  // Teacher manual bonus modal state
  const [bonusTarget, setBonusTarget] = useState<{
    studentId: string;
    studentName: string;
    currentBonus: number;
    currentTotal: number;
  } | null>(null);
  const [bonusDeltaInput, setBonusDeltaInput] = useState('10');
  const [bonusNoteInput, setBonusNoteInput] = useState('');
  const [isSavingBonus, setIsSavingBonus] = useState(false);
  const [bonusError, setBonusError] = useState<string | null>(null);

  // Collapsible bonus logs history
  const [showBonusLogs, setShowBonusLogs] = useState(false);

  useEffect(() => {
    setDraftExamPoints(String(summary.config.pointsPerExam));
    setDraftExamScoreBonusMax(String(summary.config.examScoreBonusMax));
    setDraftLessonPoints(String(summary.config.pointsPerLesson));
    setIsEditingConfig(false);
  }, [
    classroom.id,
    summary.config.pointsPerExam,
    summary.config.examScoreBonusMax,
    summary.config.pointsPerLesson,
  ]);

  const lowerCurId = (currentUserId || '').trim().toLowerCase();
  const lowerCurEmail = (currentUserEmail || '').trim().toLowerCase();

  const isCurrentUserEntry = (studentId: string, studentEmail: string) => {
    const sid = (studentId || '').trim().toLowerCase();
    const semail = (studentEmail || '').trim().toLowerCase();
    return Boolean(
      (lowerCurId && (sid === lowerCurId || semail === lowerCurId)) ||
        (lowerCurEmail && (sid === lowerCurEmail || semail === lowerCurEmail))
    );
  };

  const myEntry = useMemo(
    () => summary.entries.find((e) => isCurrentUserEntry(e.studentId, e.studentEmail)) || null,
    [summary.entries, lowerCurId, lowerCurEmail]
  );

  const filteredEntries = useMemo(() => {
    const q = searchStudent.trim().toLowerCase();
    if (!q) return summary.entries;
    return summary.entries.filter(
      (e) =>
        e.studentName.toLowerCase().includes(q) ||
        e.studentId.toLowerCase().includes(q) ||
        e.studentEmail.toLowerCase().includes(q)
    );
  }, [summary.entries, searchStudent]);

  const topThreeWithPoints = useMemo(
    () => summary.entries.filter((e) => e.totalPoints > 0).slice(0, 3),
    [summary.entries]
  );

  const classTotals = useMemo(() => {
    const totalStudents = summary.entries.length;
    const totalExamsDone = summary.entries.reduce((acc, e) => acc + e.examsCompletedCount, 0);
    const totalLessonsDone = summary.entries.reduce((acc, e) => acc + e.lessonsCompletedCount, 0);
    const sumPoints = summary.entries.reduce((acc, e) => acc + e.totalPoints, 0);
    const avgPoints = totalStudents > 0 ? Math.round(sumPoints / totalStudents) : 0;
    return { totalStudents, totalExamsDone, totalLessonsDone, avgPoints };
  }, [summary.entries]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveRankingConfig) return;
    const normalized = normalizeRankingConfigForSave({
      pointsPerExam: Number(draftExamPoints),
      examScoreBonusMax: Number(draftExamScoreBonusMax),
      pointsPerLesson: Number(draftLessonPoints),
    });
    setIsSavingConfig(true);
    try {
      await onSaveRankingConfig(classroom.id, normalized);
      setIsEditingConfig(false);
    } finally {
      setIsSavingConfig(false);
    }
  };

  const openBonusModal = (entry: {
    studentId: string;
    studentName: string;
    teacherBonusPoints: number;
    totalPoints: number;
  }) => {
    setBonusTarget({
      studentId: entry.studentId,
      studentName: entry.studentName,
      currentBonus: entry.teacherBonusPoints,
      currentTotal: entry.totalPoints,
    });
    setBonusDeltaInput('10');
    setBonusNoteInput('');
    setBonusError(null);
  };

  const handleSubmitBonus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bonusTarget || !onAdjustStudentBonusPoints) return;
    const parsedDelta = Math.round(Number(bonusDeltaInput));
    if (!Number.isFinite(parsedDelta) || parsedDelta === 0) {
      setBonusError('Vui lòng nhập số điểm khác 0 (vd: 10 hoặc -5).');
      return;
    }
    if (Math.abs(parsedDelta) > 10000) {
      setBonusError('Số điểm điều chỉnh mỗi lần không vượt quá 10.000.');
      return;
    }
    setIsSavingBonus(true);
    setBonusError(null);
    try {
      await onAdjustStudentBonusPoints(
        classroom.id,
        { id: bonusTarget.studentId, name: bonusTarget.studentName },
        parsedDelta,
        bonusNoteInput.trim() || undefined
      );
      setBonusTarget(null);
    } catch {
      setBonusError('Không thể lưu điểm cộng. Vui lòng thử lại.');
    } finally {
      setIsSavingBonus(false);
    }
  };

  const bonusLogs = classroom.bonusPointLogs || [];
  const parsedDraftBonus = Math.round(Number(bonusDeltaInput));

  return (
    <div className="space-y-4">
      {/* Formula & Teacher Config Bar */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-amber-50/90 via-orange-50/50 to-white border border-amber-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
              <Trophy size={15} className="text-amber-600" />
              <span>Quy tắc tính điểm tổng kết</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700 font-semibold">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-blue-700">
              <FileCheck size={12} />
              <span>1 đề (lần đầu) = +{summary.config.pointsPerExam}đ</span>
            </span>
            <span className="text-slate-400">+</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-violet-700">
              <TrendingUp size={12} />
              <span>Điểm thi cao cộng thêm tối đa +{summary.config.examScoreBonusMax}đ/đề (chỉ tính lần 1)</span>
            </span>
            <span className="text-slate-400">+</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-emerald-700">
              <BookOpen size={12} />
              <span>1 bài học đã học = +{summary.config.pointsPerLesson}đ</span>
            </span>
            <span className="text-slate-400">+</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-amber-700">
              <Award size={12} />
              <span>GV cộng điểm</span>
            </span>
          </div>
        </div>

        {isTeacherOrAdmin && onSaveRankingConfig && !isEditingConfig && (
          <button
            type="button"
            onClick={() => setIsEditingConfig(true)}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100/70 text-amber-800 border border-amber-300 font-bold text-xs flex items-center gap-1.5 transition-colors self-start sm:self-auto cursor-pointer shrink-0"
          >
            <Settings2 size={13} />
            <span>Chỉnh thang điểm</span>
          </button>
        )}
      </div>

      {/* Inline Teacher Point Weights Editor */}
      {isEditingConfig && isTeacherOrAdmin && (
        <form
          onSubmit={handleSaveConfig}
          className="p-4 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-4 sm:items-end gap-3 text-xs animate-in fade-in"
        >
          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">Điểm hoàn thành / đề</label>
            <input
              type="number"
              min={0}
              max={10000}
              value={draftExamPoints}
              onChange={(e) => setDraftExamPoints(e.target.value)}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">Thưởng tối đa (100% điểm thi)</label>
            <input
              type="number"
              min={0}
              max={10000}
              value={draftExamScoreBonusMax}
              onChange={(e) => setDraftExamScoreBonusMax(e.target.value)}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">Điểm / 1 bài học đã học</label>
            <input
              type="number"
              min={0}
              max={10000}
              value={draftLessonPoints}
              onChange={(e) => setDraftLessonPoints(e.target.value)}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={isSavingConfig}
              className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Check size={14} />
              <span>{isSavingConfig ? 'Đang lưu...' : 'Lưu'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftExamPoints(String(summary.config.pointsPerExam));
                setDraftExamScoreBonusMax(String(summary.config.examScoreBonusMax));
                setDraftLessonPoints(String(summary.config.pointsPerLesson));
                setIsEditingConfig(false);
              }}
              className="h-9 px-3 rounded-xl bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 font-bold flex items-center gap-1 cursor-pointer"
            >
              <X size={14} />
              <span>Hủy</span>
            </button>
          </div>
        </form>
      )}

      {/* Personal Highlight Card (Student) OR Class Stats Summary (Teacher) */}
      {userRole === 'student' && myEntry ? (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex flex-col items-center justify-center shrink-0">
              <span className="text-[9px] uppercase font-bold text-blue-100 leading-none">Hạng</span>
              <span className="text-lg font-black tabular-nums leading-tight">#{myEntry.rank}</span>
            </div>
            <div>
              <div className="text-xs font-bold text-blue-100">
                Thành tích của bạn trong {classroom.name}
              </div>
              <div className="text-xs sm:text-sm font-extrabold flex items-center gap-2 flex-wrap mt-0.5">
                <span>
                  {myEntry.examsCompletedCount}/{myEntry.totalAssignedExams} đề (+{myEntry.examBasePoints}đ nền · +{myEntry.examScoreBonusPoints}đ điểm thi)
                </span>
                <span className="opacity-70">·</span>
                <span>
                  {myEntry.lessonsCompletedCount}/{myEntry.totalClassLessons} bài (+{myEntry.lessonPoints}đ)
                </span>
                {myEntry.teacherBonusPoints !== 0 && (
                  <>
                    <span className="opacity-70">·</span>
                    <span className="text-amber-200">
                      GV cộng: {myEntry.teacherBonusPoints > 0 ? `+${myEntry.teacherBonusPoints}` : myEntry.teacherBonusPoints}đ
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-white/15 border border-white/25 px-3.5 py-2 rounded-xl self-start sm:self-auto shrink-0">
            <Sparkles size={16} className="text-amber-300 shrink-0" />
            <div className="text-right">
              <div className="text-[10px] text-blue-100 font-semibold leading-none">Tổng điểm</div>
              <div className="text-lg font-black tabular-nums leading-tight">{myEntry.totalPoints} đ</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] text-slate-500 font-semibold">Sĩ số nhóm lớp</div>
            <div className="text-base font-black text-slate-900 tabular-nums mt-0.5">
              {classTotals.totalStudents} HS
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200/80">
            <div className="text-[11px] text-blue-700 font-semibold">Số đề đã làm (tính lần 1)</div>
            <div className="text-base font-black text-blue-900 tabular-nums mt-0.5">
              {classTotals.totalExamsDone}
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/80">
            <div className="text-[11px] text-emerald-700 font-semibold">Lượt bài đã học</div>
            <div className="text-base font-black text-emerald-900 tabular-nums mt-0.5">
              {classTotals.totalLessonsDone}
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/80">
            <div className="text-[11px] text-amber-800 font-semibold">Điểm TB lớp</div>
            <div className="text-base font-black text-amber-900 tabular-nums mt-0.5">
              {classTotals.avgPoints} đ
            </div>
          </div>
        </div>
      )}

      {/* Top 3 Podium Cards */}
      {topThreeWithPoints.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {topThreeWithPoints.map((entry, idx) => {
            const rankStyle =
              entry.rank === 1
                ? {
                    card: 'bg-gradient-to-br from-amber-50 to-yellow-50/80 border-amber-300',
                    badge: 'bg-amber-500 text-white',
                    points: 'text-amber-700',
                  }
                : entry.rank === 2
                ? {
                    card: 'bg-gradient-to-br from-slate-50 to-slate-100/80 border-slate-300',
                    badge: 'bg-slate-500 text-white',
                    points: 'text-slate-700',
                  }
                : {
                    card: 'bg-gradient-to-br from-orange-50/90 to-amber-50/50 border-orange-200',
                    badge: 'bg-orange-500 text-white',
                    points: 'text-orange-700',
                  };

            return (
              <div
                key={`${entry.studentId}_${idx}`}
                className={`p-3.5 rounded-2xl border ${rankStyle.card} flex items-center justify-between gap-2.5 shadow-2xs`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-xl ${rankStyle.badge} font-black text-xs flex items-center justify-center shrink-0 shadow-2xs`}
                  >
                    {entry.rank === 1 ? <Trophy size={14} /> : <Medal size={14} />}
                  </span>
                  <div className="w-9 h-9 rounded-xl overflow-hidden bg-white border border-slate-200 shrink-0">
                    {entry.studentAvatar ? (
                      <img
                        src={entry.studentAvatar}
                        alt={entry.studentName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="w-full h-full flex items-center justify-center font-bold text-slate-600 text-xs">
                        {entry.studentName.charAt(0)}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 truncate">
                      Hạng #{entry.rank} · {entry.studentName}
                    </div>
                    <div className="text-[10px] text-slate-500 font-semibold truncate">
                      {entry.examsCompletedCount} đề · {entry.lessonsCompletedCount} bài học
                      {entry.averageVisibleScore10 !== null ? ` · TB ${entry.averageVisibleScore10.toFixed(1)}đ` : ''}
                    </div>
                  </div>
                </div>
                <div className={`text-sm font-black tabular-nums shrink-0 ${rankStyle.points}`}>
                  {entry.totalPoints} đ
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Search Student Bar */}
      {summary.entries.length > 4 && (
        <div className="relative">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchStudent}
            onChange={(e) => setSearchStudent(e.target.value)}
            placeholder="Tìm học sinh trong bảng xếp hạng..."
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:outline-none focus:border-blue-500"
          />
        </div>
      )}

      {/* Full Leaderboard Table */}
      {summary.entries.length === 0 ? (
        <div className="py-10 text-center text-slate-400 border border-dashed border-slate-200 rounded-2xl">
          <Users size={36} className="mx-auto text-slate-300 mb-2" />
          <p className="text-xs font-bold text-slate-600">Chưa có học sinh nào trong nhóm lớp này</p>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500 italic border border-slate-200 rounded-2xl">
          Không tìm thấy học sinh phù hợp với từ khóa "{searchStudent}".
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-3 w-14 text-center">Hạng</th>
                <th className="py-3 px-3">Học Sinh</th>
                <th className="py-3 px-3 text-center">Đề &amp; Điểm Thi</th>
                <th className="py-3 px-3 text-center">Bài Đã Học</th>
                <th className="py-3 px-3 text-center">GV Cộng</th>
                <th className="py-3 px-3 text-right">Tổng Điểm</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEntries.map((entry) => {
                const isMe = isCurrentUserEntry(entry.studentId, entry.studentEmail);
                const examPct =
                  entry.totalAssignedExams > 0
                    ? Math.min(100, Math.round((entry.examsCompletedCount / entry.totalAssignedExams) * 100))
                    : 0;
                const lessonPct =
                  entry.totalClassLessons > 0
                    ? Math.min(100, Math.round((entry.lessonsCompletedCount / entry.totalClassLessons) * 100))
                    : 0;

                return (
                  <tr
                    key={entry.studentId}
                    className={`transition-colors ${
                      isMe ? 'bg-blue-50/70 hover:bg-blue-50' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-lg font-black text-xs tabular-nums ${
                          entry.rank === 1 && entry.totalPoints > 0
                            ? 'bg-amber-100 text-amber-800 border border-amber-300'
                            : entry.rank === 2 && entry.totalPoints > 0
                            ? 'bg-slate-200 text-slate-800 border border-slate-300'
                            : entry.rank === 3 && entry.totalPoints > 0
                            ? 'bg-orange-100 text-orange-800 border border-orange-300'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        #{entry.rank}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2.5 min-w-[150px]">
                        <div className="w-8 h-8 rounded-xl bg-blue-100 overflow-hidden shrink-0 flex items-center justify-center font-bold text-blue-700">
                          {entry.studentAvatar ? (
                            <img
                              src={entry.studentAvatar}
                              alt={entry.studentName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            entry.studentName.charAt(0)
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span className="truncate max-w-[160px]">{entry.studentName}</span>
                            {isMe && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9px] font-extrabold">
                                Bạn
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono truncate">
                            {entry.studentId}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="inline-flex flex-col items-center min-w-[115px]">
                        <div className="font-bold text-blue-700 tabular-nums flex items-center gap-1">
                          <span>
                            {entry.examsCompletedCount}
                            {entry.totalAssignedExams > 0 ? `/${entry.totalAssignedExams}` : ''} đề
                          </span>
                          {entry.averageVisibleScore10 !== null && (
                            <span className="px-1.5 py-0.2 rounded bg-violet-100 text-violet-800 text-[10px] font-extrabold">
                              TB {entry.averageVisibleScore10.toFixed(1)}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-semibold text-slate-500 tabular-nums">
                          +{entry.examBasePoints}đ nền · +{entry.examScoreBonusPoints}đ điểm cao
                        </div>
                        {entry.totalAssignedExams > 0 && (
                          <div className="w-20 h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1">
                            <div
                              className="h-full bg-blue-500 rounded-full"
                              style={{ width: `${examPct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="inline-flex flex-col items-center min-w-[82px]">
                        <div className="font-bold text-emerald-700 tabular-nums">
                          {entry.lessonsCompletedCount}
                          {entry.totalClassLessons > 0 ? `/${entry.totalClassLessons}` : ''} bài
                        </div>
                        <div className="text-[10px] font-semibold text-slate-500 tabular-nums">
                          +{entry.lessonPoints} đ
                        </div>
                        {entry.totalClassLessons > 0 && (
                          <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1">
                            <div
                              className="h-full bg-emerald-500 rounded-full"
                              style={{ width: `${lessonPct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="inline-flex flex-col items-center gap-1 min-w-[80px]">
                        <span
                          className={`font-extrabold tabular-nums text-xs ${
                            entry.teacherBonusPoints > 0
                              ? 'text-amber-700'
                              : entry.teacherBonusPoints < 0
                              ? 'text-rose-600'
                              : 'text-slate-400'
                          }`}
                        >
                          {entry.teacherBonusPoints > 0
                            ? `+${entry.teacherBonusPoints} đ`
                            : entry.teacherBonusPoints < 0
                            ? `${entry.teacherBonusPoints} đ`
                            : '0 đ'}
                        </span>
                        {canAwardBonus && (
                          <button
                            type="button"
                            onClick={() => openBonusModal(entry)}
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold transition-colors cursor-pointer"
                            title={`Cộng hoặc trừ điểm thưởng cho ${entry.studentName}`}
                          >
                            <Plus size={11} />
                            <span>Cộng điểm</span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-xl font-black text-xs tabular-nums ${
                          entry.totalPoints > 0
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {entry.totalPoints} đ
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Collapsible Teacher Bonus History Logs */}
      {bonusLogs.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowBonusLogs((prev) => !prev)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-100/80 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <History size={14} className="text-amber-600" />
              <span>Lịch sử giáo viên cộng/trừ điểm ({bonusLogs.length})</span>
            </span>
            {showBonusLogs ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>

          {showBonusLogs && (
            <div className="border-t border-slate-200 bg-white divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {bonusLogs.map((log) => (
                <div
                  key={log.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 truncate">
                      {log.studentName}
                      {log.note && (
                        <span className="font-medium text-slate-500 ml-1.5">— {log.note}</span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {log.awardedBy} ·{' '}
                      {new Date(log.createdAt).toLocaleString('vi-VN', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-lg font-black text-xs tabular-nums shrink-0 ${
                      log.delta > 0
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}
                  >
                    {log.delta > 0 ? `+${log.delta}` : log.delta} đ
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Teacher Bonus Adjustment Modal */}
      {bonusTarget && canAwardBonus && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => !isSavingBonus && setBonusTarget(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                  <Award size={18} className="text-amber-600" />
                  <span>Cộng Điểm Trong Nhóm Lớp</span>
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Học sinh: <strong className="text-slate-800">{bonusTarget.studentName}</strong> · Hiện có{' '}
                  <strong className="text-amber-700 tabular-nums">{bonusTarget.currentTotal} đ</strong> (GV đã cộng:{' '}
                  <span className="font-bold tabular-nums">
                    {bonusTarget.currentBonus > 0 ? `+${bonusTarget.currentBonus}` : bonusTarget.currentBonus} đ
                  </span>
                  )
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingBonus}
                onClick={() => setBonusTarget(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitBonus} className="space-y-3.5 text-xs">
              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">Chọn nhanh mức điểm</label>
                <div className="flex flex-wrap gap-1.5">
                  {BONUS_PRESETS.map((preset) => {
                    const isSelected = String(preset) === bonusDeltaInput.trim();
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setBonusDeltaInput(String(preset));
                          setBonusError(null);
                        }}
                        className={`px-3 py-1.5 rounded-xl font-extrabold tabular-nums border transition-colors cursor-pointer ${
                          isSelected
                            ? preset > 0
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-rose-600 text-white border-rose-600'
                            : preset > 0
                            ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                        }`}
                      >
                        {preset > 0 ? `+${preset}đ` : `${preset}đ`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">
                  Số điểm cộng/trừ (nhập số âm nếu muốn trừ)
                </label>
                <input
                  type="number"
                  min={-10000}
                  max={10000}
                  value={bonusDeltaInput}
                  onChange={(e) => {
                    setBonusDeltaInput(e.target.value);
                    setBonusError(null);
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold text-sm text-slate-900 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">Lý do / Ghi chú (tuỳ chọn)</label>
                <input
                  type="text"
                  maxLength={140}
                  value={bonusNoteInput}
                  onChange={(e) => setBonusNoteInput(e.target.value)}
                  placeholder="Vd: Phát biểu tích cực, làm bài tốt, hỗ trợ bạn..."
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                />
              </div>

              {bonusError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                  {bonusError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isSavingBonus}
                  onClick={() => setBonusTarget(null)}
                  className="h-9 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingBonus || !Number.isFinite(parsedDraftBonus) || parsedDraftBonus === 0}
                  className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check size={14} />
                  <span>
                    {isSavingBonus
                      ? 'Đang lưu...'
                      : Number.isFinite(parsedDraftBonus) && parsedDraftBonus < 0
                      ? `Trừ ${Math.abs(parsedDraftBonus)}đ`
                      : `Cộng ${Number.isFinite(parsedDraftBonus) && parsedDraftBonus > 0 ? `+${parsedDraftBonus}` : ''}đ`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};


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
import { computeClassroomRanking } from '../../utils/classroomRanking';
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
}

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
}) => {
  const summary = useMemo(
    () =>
      computeClassroomRanking(classroom, {
        allUsers,
        examsList,
        classroomLessons,
        submissions,
      }),
    [classroom, allUsers, examsList, classroomLessons, submissions]
  );

  const [searchStudent, setSearchStudent] = useState('');
  const [isEditingConfig, setIsEditingConfig] = useState(false);
  const [draftExamPoints, setDraftExamPoints] = useState(String(summary.config.pointsPerExam));
  const [draftLessonPoints, setDraftLessonPoints] = useState(String(summary.config.pointsPerLesson));
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  useEffect(() => {
    setDraftExamPoints(String(summary.config.pointsPerExam));
    setDraftLessonPoints(String(summary.config.pointsPerLesson));
    setIsEditingConfig(false);
  }, [classroom.id, summary.config.pointsPerExam, summary.config.pointsPerLesson]);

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
    const examPts = Math.max(0, Math.min(10000, Math.round(Number(draftExamPoints) || 0)));
    const lessonPts = Math.max(0, Math.min(10000, Math.round(Number(draftLessonPoints) || 0)));
    setIsSavingConfig(true);
    try {
      await onSaveRankingConfig(classroom.id, {
        pointsPerExam: examPts,
        pointsPerLesson: lessonPts,
      });
      setIsEditingConfig(false);
    } finally {
      setIsSavingConfig(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Formula & Teacher Config Bar */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-amber-50/90 via-orange-50/50 to-white border border-amber-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
              <Trophy size={15} className="text-amber-600" />
              <span>Quy tắc tính điểm tổng kết</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700 font-semibold">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-blue-700">
              <FileCheck size={12} />
              <span>1 đề đã làm = {summary.config.pointsPerExam} điểm</span>
            </span>
            <span className="text-slate-400">+</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-emerald-700">
              <BookOpen size={12} />
              <span>1 bài học đã học = {summary.config.pointsPerLesson} điểm</span>
            </span>
          </div>
        </div>

        {(userRole === 'teacher' || userRole === 'admin') && onSaveRankingConfig && !isEditingConfig && (
          <button
            type="button"
            onClick={() => setIsEditingConfig(true)}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100/70 text-amber-800 border border-amber-300 font-bold text-xs flex items-center gap-1.5 transition-colors self-start sm:self-auto cursor-pointer"
          >
            <Settings2 size={13} />
            <span>Chỉnh thang điểm</span>
          </button>
        )}
      </div>

      {/* Inline Teacher Point Weights Editor */}
      {isEditingConfig && (userRole === 'teacher' || userRole === 'admin') && (
        <form
          onSubmit={handleSaveConfig}
          className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-end gap-3 text-xs animate-in fade-in"
        >
          <div className="flex-1 space-y-1">
            <label className="font-bold text-slate-700 block">Điểm / 1 đề đã làm</label>
            <input
              type="number"
              min={0}
              max={10000}
              value={draftExamPoints}
              onChange={(e) => setDraftExamPoints(e.target.value)}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex-1 space-y-1">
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
              <div className="text-sm font-extrabold flex items-center gap-2 flex-wrap mt-0.5">
                <span>
                  {myEntry.examsCompletedCount}/{myEntry.totalAssignedExams} đề ({myEntry.examPoints}đ)
                </span>
                <span className="opacity-70">·</span>
                <span>
                  {myEntry.lessonsCompletedCount}/{myEntry.totalClassLessons} bài học ({myEntry.lessonPoints}đ)
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-white/15 border border-white/25 px-3.5 py-2 rounded-xl self-start sm:self-auto">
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
            <div className="text-[11px] text-blue-700 font-semibold">Lượt đề hoàn thành</div>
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
                <th className="py-3 px-3 text-center">Đề Đã Làm</th>
                <th className="py-3 px-3 text-center">Bài Đã Học</th>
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
                      <div className="inline-flex flex-col items-center min-w-[82px]">
                        <div className="font-bold text-blue-700 tabular-nums">
                          {entry.examsCompletedCount}
                          {entry.totalAssignedExams > 0 ? `/${entry.totalAssignedExams}` : ''} đề
                        </div>
                        <div className="text-[10px] font-semibold text-slate-500 tabular-nums">
                          +{entry.examPoints} đ
                        </div>
                        {entry.totalAssignedExams > 0 && (
                          <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1">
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
    </div>
  );
};

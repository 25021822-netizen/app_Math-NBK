import React, { useMemo, useState } from 'react';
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
import { ClassroomLeaderboardPanel } from './ClassroomLeaderboardPanel';
import {
  Trophy,
  Search,
  ChevronDown,
  ChevronRight,
  Users,
  FileCheck,
  Sparkles,
  ArrowRight,
} from 'lucide-react';

interface ClassroomRankingViewProps {
  userRole: UserRole;
  currentUserId: string;
  currentUserEmail?: string;
  classrooms: Classroom[];
  allUsers: UserProfile[];
  examsList: Exam[];
  classroomLessons: ClassroomLesson[];
  submissions: StudentExamSubmission[];
  onSaveRankingConfig?: (classId: string, config: ClassroomRankingConfig) => Promise<void> | void;
  onAdjustStudentBonusPoints?: (
    classId: string,
    student: { id: string; name: string },
    delta: number,
    note?: string
  ) => Promise<void> | void;
  onNavigateToClassroom?: () => void;
}

export const ClassroomRankingView: React.FC<ClassroomRankingViewProps> = ({
  userRole,
  currentUserId,
  currentUserEmail,
  classrooms,
  allUsers,
  examsList,
  classroomLessons,
  submissions,
  onSaveRankingConfig,
  onAdjustStudentBonusPoints,
  onNavigateToClassroom,
}) => {
  const [searchClass, setSearchClass] = useState('');
  const [gradeFilter, setGradeFilter] = useState<'all' | 10 | 11 | 12>('all');
  const [expandedClassIds, setExpandedClassIds] = useState<Record<string, boolean>>({});

  const lowerCurId = (currentUserId || '').trim().toLowerCase();
  const lowerCurEmail = (currentUserEmail || '').trim().toLowerCase();

  // Lọc đúng các nhóm lớp mà người dùng tham gia / quản lý
  const relevantClassrooms = useMemo(() => {
    return classrooms.filter((cls) => {
      if (userRole === 'admin') return true;
      if (userRole === 'teacher') {
        return Boolean(lowerCurId && (cls.teacherId || '').trim().toLowerCase() === lowerCurId);
      }
      return Boolean(
        cls.studentIds &&
          cls.studentIds.some((sid) => {
            const norm = String(sid || '').trim().toLowerCase();
            return (lowerCurId && norm === lowerCurId) || (lowerCurEmail && norm === lowerCurEmail);
          })
      );
    });
  }, [classrooms, userRole, lowerCurId, lowerCurEmail]);

  const filteredClassrooms = useMemo(() => {
    const q = searchClass.trim().toLowerCase();
    return relevantClassrooms.filter((cls) => {
      if (gradeFilter !== 'all' && Number(cls.grade) !== gradeFilter) return false;
      if (!q) return true;
      return (
        cls.name.toLowerCase().includes(q) ||
        cls.code.toLowerCase().includes(q) ||
        (cls.teacherName || '').toLowerCase().includes(q)
      );
    });
  }, [relevantClassrooms, gradeFilter, searchClass]);

  const classSummaries = useMemo(() => {
    const isTeacherOrAdmin = userRole === 'teacher' || userRole === 'admin';
    return filteredClassrooms.map((cls) =>
      computeClassroomRanking(cls, {
        allUsers,
        examsList,
        classroomLessons,
        submissions,
        isTeacherOrAdmin,
      })
    );
  }, [filteredClassrooms, allUsers, examsList, classroomLessons, submissions, userRole]);

  const studentOverallSummary = useMemo(() => {
    if (userRole !== 'student') return null;
    let totalPointsSum = 0;
    let totalExamsSum = 0;
    let bestRank: number | null = null;

    classSummaries.forEach((s) => {
      const mine = s.entries.find((e) => {
        const sid = e.studentId.trim().toLowerCase();
        const semail = e.studentEmail.trim().toLowerCase();
        return (
          (lowerCurId && (sid === lowerCurId || semail === lowerCurId)) ||
          (lowerCurEmail && (sid === lowerCurEmail || semail === lowerCurEmail))
        );
      });
      if (mine) {
        totalPointsSum += mine.totalPoints;
        totalExamsSum += mine.examsCompletedCount;
        if (mine.totalPoints > 0 && (bestRank === null || mine.rank < bestRank)) {
          bestRank = mine.rank;
        }
      }
    });

    return {
      totalPointsSum,
      totalExamsSum,
      bestRank,
    };
  }, [userRole, classSummaries, lowerCurId, lowerCurEmail]);

  const toggleClassExpand = (classId: string) => {
    setExpandedClassIds((prev) => ({
      ...prev,
      [classId]: !prev[classId],
    }));
  };

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-5 space-y-3.5">
      {/* Compact Header & Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:px-5 sm:py-4 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shadow-2xs shrink-0">
              <Trophy size={18} />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
                Xếp Hạng Nhóm Lớp
              </h1>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                Tính theo đề thi (lần đầu, điểm cao cộng nhiều) và điểm giáo viên cộng.
              </p>
            </div>
          </div>

          {userRole === 'student' && studentOverallSummary && relevantClassrooms.length > 0 && (
            <div className="flex items-center gap-2 text-xs shrink-0">
              <span className="px-2.5 py-1 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 font-bold tabular-nums">
                {studentOverallSummary.totalExamsSum} đề
              </span>
              <span className="px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-extrabold tabular-nums inline-flex items-center gap-1">
                <Sparkles size={13} className="text-amber-600" />
                <span>{studentOverallSummary.totalPointsSum} đ</span>
              </span>
            </div>
          )}
        </div>

        {relevantClassrooms.length > 0 && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchClass}
                onChange={(e) => setSearchClass(e.target.value)}
                placeholder="Tìm nhóm lớp theo tên hoặc mã lớp..."
                className="w-full h-8.5 pl-8.5 pr-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-medium focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              {(['all', 10, 11, 12] as const).map((g) => (
                <button
                  key={String(g)}
                  type="button"
                  onClick={() => setGradeFilter(g)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    gradeFilter === g
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  {g === 'all' ? 'Tất cả' : `Khối ${g}`}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Classroom Group Ranking Cards */}
      {relevantClassrooms.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2.5 shadow-2xs">
          <Trophy size={36} className="mx-auto text-slate-300" />
          <h3 className="font-extrabold text-sm sm:text-base text-slate-800">
            {userRole === 'teacher'
              ? 'Bạn chưa quản lý nhóm lớp nào'
              : 'Bạn chưa tham gia nhóm lớp nào'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {userRole === 'teacher'
              ? 'Hãy tạo nhóm lớp và giao đề thi để hệ thống tự động thống kê điểm và xếp hạng học sinh.'
              : 'Hãy tham gia một nhóm lớp bằng mã lớp của giáo viên để làm đề và xem thứ hạng.'}
          </p>
          {onNavigateToClassroom && (
            <button
              type="button"
              onClick={onNavigateToClassroom}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-2xs transition-colors cursor-pointer"
            >
              <span>Đi tới Nhóm Lớp</span>
              <ArrowRight size={13} />
            </button>
          )}
        </div>
      ) : classSummaries.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-xs text-slate-500 italic">
          Không tìm thấy nhóm lớp nào phù hợp với bộ lọc hiện tại.
        </div>
      ) : (
        <div className="space-y-2.5">
          {classSummaries.map((summary) => {
            const cls = summary.classroom;
            const isExpanded = Boolean(expandedClassIds[cls.id]);

            const mine =
              userRole === 'student'
                ? summary.entries.find((e) => {
                    const sid = e.studentId.trim().toLowerCase();
                    const semail = e.studentEmail.trim().toLowerCase();
                    return (
                      (lowerCurId && (sid === lowerCurId || semail === lowerCurId)) ||
                      (lowerCurEmail && (sid === lowerCurEmail || semail === lowerCurEmail))
                    );
                  }) || null
                : null;

            const gradeBadgeClass =
              Number(cls.grade) === 10
                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                : Number(cls.grade) === 11
                ? 'bg-amber-100 text-amber-800 border-amber-200'
                : 'bg-blue-100 text-blue-800 border-blue-200';

            return (
              <div
                key={cls.id}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs transition-all"
              >
                {/* Compact Collapsible Classroom Header */}
                <div
                  onClick={() => toggleClassExpand(cls.id)}
                  className="px-3.5 py-3 sm:px-4 bg-slate-50/70 hover:bg-slate-100/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer select-none transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-slate-500 shrink-0">
                      {isExpanded ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="font-extrabold text-sm text-slate-900 truncate">
                          {cls.name}
                        </h3>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold border ${gradeBadgeClass}`}
                        >
                          Khối {cls.grade}
                        </span>
                        <span className="px-1.5 py-0.2 rounded-md bg-white border border-slate-200 font-mono text-[10px] font-bold text-slate-600">
                          {cls.code}
                        </span>
                        <span className="text-[11px] text-slate-500 font-semibold inline-flex items-center gap-1 ml-1">
                          <Users size={11} />
                          <span>{summary.entries.length} HS</span>
                        </span>
                        <span className="text-[11px] text-blue-700 font-semibold inline-flex items-center gap-1">
                          <FileCheck size={11} />
                          <span>{summary.totalAssignedExams} đề</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quick Rank / Top 1 Preview */}
                  <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                    {userRole === 'student' && mine ? (
                      <div className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-extrabold flex items-center gap-1.5 tabular-nums">
                        <span>Hạng #{mine.rank}</span>
                        <span className="opacity-70">·</span>
                        <span>{mine.totalPoints} đ</span>
                      </div>
                    ) : summary.topEntry ? (
                      <div className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold flex items-center gap-1.5">
                        <Trophy size={12} className="text-amber-600 shrink-0" />
                        <span className="truncate max-w-[130px]">Top 1: {summary.topEntry.studentName}</span>
                        <span className="font-black tabular-nums text-amber-700">
                          ({summary.topEntry.totalPoints}đ)
                        </span>
                      </div>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-500 text-[11px] font-semibold">
                        Chưa có điểm
                      </span>
                    )}
                  </div>
                </div>

                {/* Expanded Leaderboard Body */}
                {isExpanded && (
                  <div className="p-3 sm:p-4 border-t border-slate-200 animate-in fade-in duration-150">
                    <ClassroomLeaderboardPanel
                      classroom={cls}
                      allUsers={allUsers}
                      examsList={examsList}
                      classroomLessons={classroomLessons}
                      submissions={submissions}
                      currentUserId={currentUserId}
                      currentUserEmail={currentUserEmail}
                      userRole={userRole}
                      onSaveRankingConfig={onSaveRankingConfig}
                      onAdjustStudentBonusPoints={
                        onAdjustStudentBonusPoints &&
                        (userRole === 'admin' ||
                          (userRole === 'teacher' &&
                            Boolean(
                              lowerCurId &&
                                (cls.teacherId || '').trim().toLowerCase() === lowerCurId
                            )))
                          ? onAdjustStudentBonusPoints
                          : undefined
                      }
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

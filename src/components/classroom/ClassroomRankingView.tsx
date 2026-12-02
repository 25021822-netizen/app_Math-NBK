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
  BookOpen,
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
      // Student: chỉ các nhóm lớp học sinh đã tham gia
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
    let totalLessonsSum = 0;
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
        totalLessonsSum += mine.lessonsCompletedCount;
        if (mine.totalPoints > 0 && (bestRank === null || mine.rank < bestRank)) {
          bestRank = mine.rank;
        }
      }
    });

    return {
      totalPointsSum,
      totalExamsSum,
      totalLessonsSum,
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
    <div className="max-w-6xl mx-auto px-3 sm:px-6 space-y-5">
      {/* Header Banner */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shadow-xs shrink-0">
              <Trophy size={20} />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900">
                Bảng Xếp Hạng Theo Nhóm Lớp
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Tổng kết điểm dựa trên số đề thi đã làm (tính 1 lần đầu, điểm cao cộng nhiều), số bài học đã học và điểm giáo viên cộng trong từng nhóm lớp.
              </p>
            </div>
          </div>
        </div>

        {userRole === 'student' && studentOverallSummary && relevantClassrooms.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="px-3.5 py-2 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 font-bold tabular-nums">
              <span className="text-blue-600 mr-1">Đề đã làm:</span>
              {studentOverallSummary.totalExamsSum}
            </div>
            <div className="px-3.5 py-2 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold tabular-nums">
              <span className="text-emerald-600 mr-1">Bài đã học:</span>
              {studentOverallSummary.totalLessonsSum}
            </div>
            <div className="px-3.5 py-2 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 font-extrabold tabular-nums flex items-center gap-1">
              <Sparkles size={14} className="text-amber-600" />
              <span>{studentOverallSummary.totalPointsSum} điểm</span>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      {relevantClassrooms.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchClass}
              onChange={(e) => setSearchClass(e.target.value)}
              placeholder="Tìm nhóm lớp theo tên, mã lớp hoặc giáo viên..."
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-medium focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(['all', 10, 11, 12] as const).map((g) => (
              <button
                key={String(g)}
                type="button"
                onClick={() => setGradeFilter(g)}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  gradeFilter === g
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                {g === 'all' ? 'Tất cả khối' : `Khối ${g}`}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Classroom Group Ranking Cards */}
      {relevantClassrooms.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3 shadow-xs">
          <Trophy size={44} className="mx-auto text-slate-300" />
          <h3 className="font-extrabold text-base text-slate-800">
            {userRole === 'teacher'
              ? 'Bạn chưa quản lý nhóm lớp nào'
              : 'Bạn chưa tham gia nhóm lớp nào'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {userRole === 'teacher'
              ? 'Hãy tạo nhóm lớp và giao đề thi, bài học để hệ thống tự động thống kê điểm và xếp hạng học sinh theo từng lớp.'
              : 'Hãy tham gia một nhóm lớp bằng mã lớp của giáo viên để tham gia làm đề, đánh dấu bài học và xem thứ hạng của mình.'}
          </p>
          {onNavigateToClassroom && (
            <button
              type="button"
              onClick={onNavigateToClassroom}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
            >
              <span>Đi tới Nhóm Lớp</span>
              <ArrowRight size={14} />
            </button>
          )}
        </div>
      ) : classSummaries.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center text-xs text-slate-500 italic">
          Không tìm thấy nhóm lớp nào phù hợp với bộ lọc hiện tại.
        </div>
      ) : (
        <div className="space-y-4">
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
                className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs transition-all"
              >
                {/* Collapsible Classroom Header */}
                <div
                  onClick={() => toggleClassExpand(cls.id)}
                  className="p-4 sm:p-5 bg-slate-50/70 hover:bg-slate-100/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer select-none transition-colors"
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <span className="mt-0.5 sm:mt-0 text-slate-500 shrink-0">
                      {isExpanded ? <ChevronDown size={19} /> : <ChevronRight size={19} />}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-extrabold text-sm sm:text-base text-slate-900 truncate">
                          {cls.name}
                        </h3>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${gradeBadgeClass}`}>
                          Khối {cls.grade}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-mono text-[10px] font-bold text-slate-600">
                          {cls.code}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-500 font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <Users size={12} />
                          <span>{summary.entries.length} học sinh</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-blue-700">
                          <FileCheck size={12} />
                          <span>{summary.totalAssignedExams} đề thi</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <BookOpen size={12} />
                          <span>{summary.totalClassLessons} bài học</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quick Rank / Top 1 Preview */}
                  <div className="flex items-center gap-2.5 self-end sm:self-auto shrink-0">
                    {userRole === 'student' && mine ? (
                      <div className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-extrabold flex items-center gap-2 shadow-2xs tabular-nums">
                        <span>Hạng #{mine.rank}</span>
                        <span className="opacity-70">·</span>
                        <span>{mine.totalPoints} đ</span>
                      </div>
                    ) : summary.topEntry ? (
                      <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-1.5">
                        <Trophy size={13} className="text-amber-600 shrink-0" />
                        <span className="truncate max-w-[140px]">Top 1: {summary.topEntry.studentName}</span>
                        <span className="font-black tabular-nums text-amber-700">
                          ({summary.topEntry.totalPoints} đ)
                        </span>
                      </div>
                    ) : (
                      <span className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-500 text-xs font-semibold">
                        Chưa có điểm tích lũy
                      </span>
                    )}
                  </div>
                </div>

                {/* Expanded Leaderboard Body */}
                {isExpanded && (
                  <div className="p-4 sm:p-6 border-t border-slate-200 animate-in fade-in duration-150">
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

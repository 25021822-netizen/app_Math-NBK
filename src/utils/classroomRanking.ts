import {
  Classroom,
  ClassroomLesson,
  ClassroomRankingConfig,
  Exam,
  StudentExamSubmission,
  UserProfile,
} from '../types/math';
import { compareVietnamesePersonNames } from './sortUtils';

export const DEFAULT_POINTS_PER_EXAM = 50;
export const DEFAULT_POINTS_PER_LESSON = 25;

export interface StudentClassroomRankEntry {
  rank: number;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentAvatar?: string;
  examsCompletedCount: number;
  totalAssignedExams: number;
  submissionAttemptsCount: number;
  lessonsCompletedCount: number;
  totalClassLessons: number;
  examPoints: number;
  lessonPoints: number;
  totalPoints: number;
}

export interface ClassroomRankingSummary {
  classroom: Classroom;
  config: ClassroomRankingConfig;
  totalAssignedExams: number;
  totalClassLessons: number;
  entries: StudentClassroomRankEntry[];
  topEntry: StudentClassroomRankEntry | null;
}

export function getClassroomRankingConfig(cls?: Classroom | null): ClassroomRankingConfig {
  const rawExam = cls?.rankingConfig?.pointsPerExam;
  const rawLesson = cls?.rankingConfig?.pointsPerLesson;

  const pointsPerExam =
    typeof rawExam === 'number' && Number.isFinite(rawExam) && rawExam >= 0
      ? Math.min(10000, Math.round(rawExam))
      : DEFAULT_POINTS_PER_EXAM;

  const pointsPerLesson =
    typeof rawLesson === 'number' && Number.isFinite(rawLesson) && rawLesson >= 0
      ? Math.min(10000, Math.round(rawLesson))
      : DEFAULT_POINTS_PER_LESSON;

  return { pointsPerExam, pointsPerLesson };
}

export function getClassroomAssignedExamIds(cls: Classroom, examsList: Exam[]): string[] {
  const examMap = new Map<string, Exam>();
  examsList.forEach((e) => {
    if (e && e.id) examMap.set(e.id, e);
  });

  const combined = new Set<string>(cls.assignedExamIds || []);
  examsList.forEach((ex) => {
    if (ex && ex.id && ex.targetClassIds?.includes(cls.id)) {
      combined.add(ex.id);
    }
  });

  return Array.from(combined).filter((examId) => {
    const ex = examMap.get(examId);
    if (!ex || ex.distributionType === 'repository') return false;
    const isAssigned = (cls.assignedExamIds || []).includes(examId);
    const isTargeted = Boolean(ex.targetClassIds?.includes(cls.id));
    return isAssigned || isTargeted;
  });
}

export function getClassroomLessonsList(
  cls: Classroom,
  classroomLessons: ClassroomLesson[]
): ClassroomLesson[] {
  const uniqueMap = new Map<string, ClassroomLesson>();
  classroomLessons.forEach((l) => {
    if (
      l &&
      l.id &&
      (l.classId === cls.id || (cls.code && l.classId === cls.code))
    ) {
      uniqueMap.set(l.id, l);
    }
  });
  return Array.from(uniqueMap.values());
}

export function computeClassroomRanking(
  cls: Classroom,
  options: {
    allUsers: UserProfile[];
    examsList: Exam[];
    classroomLessons: ClassroomLesson[];
    submissions: StudentExamSubmission[];
  }
): ClassroomRankingSummary {
  const { allUsers, examsList, classroomLessons, submissions } = options;
  const config = getClassroomRankingConfig(cls);

  const examById = new Map<string, Exam>();
  examsList.forEach((e) => {
    if (e && e.id) examById.set(e.id, e);
  });

  const assignedExamIds = getClassroomAssignedExamIds(cls, examsList);
  const assignedExamIdSet = new Set<string>(assignedExamIds);
  const classLessons = getClassroomLessonsList(cls, classroomLessons);

  // Deduplicate enrolled student IDs while preserving profile matching (ID or email, case-insensitive)
  const seenStudentKeys = new Set<string>();
  const resolvedStudents: {
    id: string;
    name: string;
    email: string;
    avatar?: string;
    identities: Set<string>;
  }[] = [];

  (cls.studentIds || []).forEach((rawId) => {
    const trimmed = String(rawId || '').trim();
    if (!trimmed) return;
    const normRaw = trimmed.toLowerCase();

    const matchedUser = allUsers.find((u) => {
      const uid = (u.id || '').trim().toLowerCase();
      const uemail = (u.email || '').trim().toLowerCase();
      return uid === normRaw || (uemail && uemail === normRaw);
    });

    const canonicalId = matchedUser?.id || trimmed;
    const canonicalNorm = canonicalId.trim().toLowerCase();
    if (seenStudentKeys.has(canonicalNorm)) return;
    seenStudentKeys.add(canonicalNorm);

    const identities = new Set<string>([normRaw, canonicalNorm]);
    if (matchedUser?.email) {
      identities.add(matchedUser.email.trim().toLowerCase());
    }

    resolvedStudents.push({
      id: canonicalId,
      name: matchedUser?.name || `Học sinh (${trimmed})`,
      email: matchedUser?.email || `${trimmed}@thpt-nbk.edu.vn`,
      avatar:
        matchedUser?.avatar ||
        `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(canonicalId)}`,
      identities,
    });
  });

  const rawEntries: StudentClassroomRankEntry[] = resolvedStudents.map((st) => {
    // 1. Đếm số bài học trong lớp mà học sinh đã đánh dấu hoàn thành
    let lessonsCompletedCount = 0;
    classLessons.forEach((lesson) => {
      const completed = lesson.completedStudentIds || [];
      const hasDone = completed.some((cid) =>
        st.identities.has(String(cid || '').trim().toLowerCase())
      );
      if (hasDone) {
        lessonsCompletedCount += 1;
      }
    });

    // 2. Đếm số lượng đề thi (duy nhất) thuộc lớp mà học sinh đã nộp bài
    const completedExamIds = new Set<string>();
    let submissionAttemptsCount = 0;

    submissions.forEach((sub) => {
      if (!sub || !sub.examId) return;
      const subStuId = (sub.studentId || '').trim().toLowerCase();
      const subStuEmail = (sub.studentEmail || '').trim().toLowerCase();
      const isStudentMatch =
        (subStuId && st.identities.has(subStuId)) ||
        (subStuEmail && st.identities.has(subStuEmail));
      if (!isStudentMatch) return;

      const examObj = examById.get(sub.examId);
      const belongsToClass =
        assignedExamIdSet.has(sub.examId) ||
        (sub.classId === cls.id &&
          (!examObj ||
            !examObj.targetClassIds?.length ||
            examObj.targetClassIds.includes(cls.id)));

      if (!belongsToClass) return;

      submissionAttemptsCount += 1;
      completedExamIds.add(sub.examId);
    });

    const examsCompletedCount = completedExamIds.size;
    const examPoints = examsCompletedCount * config.pointsPerExam;
    const lessonPoints = lessonsCompletedCount * config.pointsPerLesson;
    const totalPoints = examPoints + lessonPoints;

    return {
      rank: 0,
      studentId: st.id,
      studentName: st.name,
      studentEmail: st.email,
      studentAvatar: st.avatar,
      examsCompletedCount,
      totalAssignedExams: assignedExamIds.length,
      submissionAttemptsCount,
      lessonsCompletedCount,
      totalClassLessons: classLessons.length,
      examPoints,
      lessonPoints,
      totalPoints,
    };
  });

  // Sắp xếp theo tổng điểm giảm dần -> số đề giảm dần -> số bài học giảm dần -> tên A-Z
  rawEntries.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.examsCompletedCount !== a.examsCompletedCount) {
      return b.examsCompletedCount - a.examsCompletedCount;
    }
    if (b.lessonsCompletedCount !== a.lessonsCompletedCount) {
      return b.lessonsCompletedCount - a.lessonsCompletedCount;
    }
    return compareVietnamesePersonNames(a.studentName, b.studentName, 'asc');
  });

  // Gán thứ hạng (đồng hạng khi bằng tổng điểm, số đề và số bài học)
  let currentRank = 1;
  const entries = rawEntries.map((entry, idx) => {
    if (idx > 0) {
      const prev = rawEntries[idx - 1];
      const isTied =
        entry.totalPoints === prev.totalPoints &&
        entry.examsCompletedCount === prev.examsCompletedCount &&
        entry.lessonsCompletedCount === prev.lessonsCompletedCount;
      if (!isTied) {
        currentRank = idx + 1;
      }
    }
    return {
      ...entry,
      rank: currentRank,
    };
  });

  return {
    classroom: cls,
    config,
    totalAssignedExams: assignedExamIds.length,
    totalClassLessons: classLessons.length,
    entries,
    topEntry: entries.length > 0 && entries[0].totalPoints > 0 ? entries[0] : null,
  };
}

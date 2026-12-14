import {
  Classroom,
  ClassroomBonusPointLog,
  ClassroomLesson,
  ClassroomRankingConfig,
  Exam,
  StudentExamSubmission,
  UserProfile,
  canStudentViewExamScore,
  isPracticeWrongBankSubmission,
} from '../types/math';
import { getSubmissionScalePoints } from '../lib/scoringEngine';
import { compareVietnamesePersonNames } from './sortUtils';

export const DEFAULT_POINTS_PER_EXAM = 50;
export const DEFAULT_EXAM_SCORE_BONUS_MAX = 50;
export const DEFAULT_POINTS_PER_LESSON = 0;

export interface ResolvedClassroomRankingConfig {
  pointsPerExam: number;
  examScoreBonusMax: number;
  pointsPerLesson: number;
}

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
  examBasePoints: number;
  examScoreBonusPoints: number;
  examPoints: number;
  lessonPoints: number;
  teacherBonusPoints: number;
  totalPoints: number;
  averageVisibleScore10: number | null;
}

export interface ClassroomRankingSummary {
  classroom: Classroom;
  config: ResolvedClassroomRankingConfig;
  totalAssignedExams: number;
  totalClassLessons: number;
  entries: StudentClassroomRankEntry[];
  topEntry: StudentClassroomRankEntry | null;
}

export function getClassroomRankingConfig(
  cls?: Classroom | null
): ResolvedClassroomRankingConfig {
  const rawExam = cls?.rankingConfig?.pointsPerExam;
  const rawBonus = cls?.rankingConfig?.examScoreBonusMax;

  const pointsPerExam =
    typeof rawExam === 'number' && Number.isFinite(rawExam) && rawExam >= 0
      ? Math.min(10000, Math.round(rawExam))
      : DEFAULT_POINTS_PER_EXAM;

  const examScoreBonusMax =
    typeof rawBonus === 'number' && Number.isFinite(rawBonus) && rawBonus >= 0
      ? Math.min(10000, Math.round(rawBonus))
      : DEFAULT_EXAM_SCORE_BONUS_MAX;

  // Không cộng điểm xếp hạng cho bài học đã đọc
  const pointsPerLesson = 0;

  return { pointsPerExam, examScoreBonusMax, pointsPerLesson };
}

export function normalizeRankingConfigForSave(
  config: ClassroomRankingConfig
): ResolvedClassroomRankingConfig {
  return {
    pointsPerExam: Math.max(0, Math.min(10000, Math.round(Number(config.pointsPerExam) || 0))),
    examScoreBonusMax: Math.max(
      0,
      Math.min(
        10000,
        Math.round(
          config.examScoreBonusMax !== undefined
            ? Number(config.examScoreBonusMax) || 0
            : DEFAULT_EXAM_SCORE_BONUS_MAX
        )
      )
    ),
    pointsPerLesson: 0,
  };
}

export function getClassroomAssignedExamIds(
  cls: Classroom,
  examsList: Exam[],
  classroomLessons: ClassroomLesson[] = []
): string[] {
  const examMap = new Map<string, Exam>();
  examsList.forEach((e) => {
    if (e && e.id) examMap.set(e.id, e);
  });

  const lessonAttachedSet = new Set<string>();
  const classLessons = getClassroomLessonsList(cls, classroomLessons);
  classLessons.forEach((lesson) => {
    if (Array.isArray(lesson.attachedExamIds)) {
      lesson.attachedExamIds.forEach((eid) => {
        const cleanEid = String(eid || '').trim();
        if (cleanEid) lessonAttachedSet.add(cleanEid);
      });
    }
  });

  const combined = new Set<string>(cls.assignedExamIds || []);
  examsList.forEach((ex) => {
    if (ex && ex.id && ex.targetClassIds?.includes(cls.id)) {
      combined.add(ex.id);
    }
  });
  lessonAttachedSet.forEach((eid) => combined.add(eid));

  return Array.from(combined).filter((examId) => {
    if (lessonAttachedSet.has(examId)) {
      return examMap.has(examId);
    }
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

function getSubmissionTimestampMs(submittedAt?: string): number {
  if (!submittedAt) return Number.MAX_SAFE_INTEGER;
  const parsed = new Date(submittedAt).getTime();
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

export function resolveStudentTeacherBonusPoints(
  cls: Classroom,
  identities: Set<string>
): number {
  const bonusMap = cls.bonusPointsByStudent;
  if (!bonusMap || typeof bonusMap !== 'object') return 0;

  let total = 0;
  for (const [key, val] of Object.entries(bonusMap)) {
    if (identities.has(key.trim().toLowerCase())) {
      const num = Number(val);
      if (Number.isFinite(num)) {
        total += Math.round(num);
      }
    }
  }
  return total;
}

export function applyStudentBonusPointDelta(
  cls: Classroom,
  params: {
    studentId: string;
    studentName: string;
    delta: number;
    note?: string;
    awardedBy: string;
    allUsers?: UserProfile[];
  }
): Classroom {
  const roundedDelta = Math.round(Number(params.delta));
  if (!Number.isFinite(roundedDelta) || roundedDelta === 0) return cls;

  const canonicalKey = params.studentId.trim().toLowerCase();
  if (!canonicalKey) return cls;

  const matchedUser = params.allUsers?.find(
    (u) =>
      (u.id || '').trim().toLowerCase() === canonicalKey ||
      (u.email || '').trim().toLowerCase() === canonicalKey
  );
  const aliasKeys = new Set<string>([canonicalKey]);
  if (matchedUser?.id) aliasKeys.add(matchedUser.id.trim().toLowerCase());
  if (matchedUser?.email) aliasKeys.add(matchedUser.email.trim().toLowerCase());

  const existingMap: Record<string, number> = { ...(cls.bonusPointsByStudent || {}) };
  let currentPoints = 0;
  for (const [k, v] of Object.entries(existingMap)) {
    if (aliasKeys.has(k.trim().toLowerCase())) {
      const num = Number(v);
      if (Number.isFinite(num)) {
        currentPoints += Math.round(num);
      }
      delete existingMap[k];
    }
  }

  const nextPoints = currentPoints + roundedDelta;
  if (nextPoints !== 0) {
    existingMap[canonicalKey] = nextPoints;
  }

  const trimmedNote = params.note?.trim().slice(0, 140);
  const newLog: ClassroomBonusPointLog = {
    id: `bonus_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    studentId: params.studentId,
    studentName: params.studentName,
    delta: roundedDelta,
    ...(trimmedNote ? { note: trimmedNote } : {}),
    awardedBy: params.awardedBy || 'Giáo viên',
    createdAt: new Date().toISOString(),
  };

  const nextLogs = [newLog, ...(cls.bonusPointLogs || [])].slice(0, 150);

  return {
    ...cls,
    bonusPointsByStudent: existingMap,
    bonusPointLogs: nextLogs,
    rankingUpdatedAt: new Date().toISOString(),
  };
}

export function computeClassroomRanking(
  cls: Classroom,
  options: {
    allUsers: UserProfile[];
    examsList: Exam[];
    classroomLessons: ClassroomLesson[];
    submissions: StudentExamSubmission[];
    isTeacherOrAdmin?: boolean;
  }
): ClassroomRankingSummary {
  const { allUsers, examsList, classroomLessons, submissions, isTeacherOrAdmin = false } = options;
  const config = getClassroomRankingConfig(cls);

  const examById = new Map<string, Exam>();
  examsList.forEach((e) => {
    if (e && e.id) examById.set(e.id, e);
  });

  const classLessons = getClassroomLessonsList(cls, classroomLessons);
  const assignedExamIds = getClassroomAssignedExamIds(cls, examsList, classLessons);
  const assignedExamIdSet = new Set<string>(assignedExamIds);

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

    // 2. Mỗi đề thi CHỈ ĐƯỢC CỘNG ĐIỂM 1 LẦN DUY NHẤT (lấy theo lần nộp đầu tiên của đề đó)
    const firstAttemptByExamId = new Map<
      string,
      { submittedAtMs: number; ratio: number; canViewScore: boolean }
    >();
    let submissionAttemptsCount = 0;

    submissions.forEach((sub) => {
      if (!sub || !sub.examId) return;
      const examObj = examById.get(sub.examId);
      if (isPracticeWrongBankSubmission(sub, examObj)) return;
      const subStuId = (sub.studentId || '').trim().toLowerCase();
      const subStuEmail = (sub.studentEmail || '').trim().toLowerCase();
      const isStudentMatch =
        (subStuId && st.identities.has(subStuId)) ||
        (subStuEmail && st.identities.has(subStuEmail));
      if (!isStudentMatch) return;

      const subClassId = String(sub.classId || '').trim();
      const matchesClassKey =
        subClassId === cls.id || Boolean(cls.code && subClassId === cls.code);
      const belongsToClass =
        assignedExamIdSet.has(sub.examId) ||
        (matchesClassKey &&
          (!examObj ||
            !examObj.targetClassIds?.length ||
            examObj.targetClassIds.includes(cls.id)));

      if (!belongsToClass) return;

      submissionAttemptsCount += 1;

      const scale = getSubmissionScalePoints(sub, examsList);
      const rawScore = Number.isFinite(Number(sub.score)) ? Number(sub.score) : 0;
      const ratio = scale > 0 ? Math.max(0, Math.min(1, rawScore / scale)) : 0;
      const subTimeMs = getSubmissionTimestampMs(sub.submittedAt);
      const canViewScore = isTeacherOrAdmin || !examObj || canStudentViewExamScore(examObj);

      const prevFirst = firstAttemptByExamId.get(sub.examId);
      if (!prevFirst || subTimeMs < prevFirst.submittedAtMs) {
        firstAttemptByExamId.set(sub.examId, {
          submittedAtMs: subTimeMs,
          ratio,
          canViewScore,
        });
      }
    });

    const examsCompletedCount = firstAttemptByExamId.size;
    const examBasePoints = examsCompletedCount * config.pointsPerExam;

    let examScoreBonusPoints = 0;
    let visibleScoreSum = 0;
    let visibleScoreCount = 0;

    firstAttemptByExamId.forEach((attempt) => {
      examScoreBonusPoints += Math.round(attempt.ratio * config.examScoreBonusMax);
      if (attempt.canViewScore) {
        visibleScoreSum += attempt.ratio;
        visibleScoreCount += 1;
      }
    });

    const examPoints = examBasePoints + examScoreBonusPoints;
    const lessonPoints = 0;
    const teacherBonusPoints = resolveStudentTeacherBonusPoints(cls, st.identities);
    const totalPoints = examPoints + teacherBonusPoints;

    const averageVisibleScore10 =
      visibleScoreCount > 0 ? Number(((visibleScoreSum / visibleScoreCount) * 10).toFixed(2)) : null;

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
      examBasePoints,
      examScoreBonusPoints,
      examPoints,
      lessonPoints,
      teacherBonusPoints,
      totalPoints,
      averageVisibleScore10,
    };
  });

  // Sắp xếp theo tổng điểm giảm dần -> điểm thưởng bài thi -> số đề -> điểm GV cộng -> tên A-Z
  rawEntries.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.examScoreBonusPoints !== a.examScoreBonusPoints) {
      return b.examScoreBonusPoints - a.examScoreBonusPoints;
    }
    if (b.examsCompletedCount !== a.examsCompletedCount) {
      return b.examsCompletedCount - a.examsCompletedCount;
    }
    if (b.teacherBonusPoints !== a.teacherBonusPoints) {
      return b.teacherBonusPoints - a.teacherBonusPoints;
    }
    return compareVietnamesePersonNames(a.studentName, b.studentName, 'asc');
  });

  // Gán thứ hạng
  let currentRank = 1;
  const entries = rawEntries.map((entry, idx) => {
    if (idx > 0) {
      const prev = rawEntries[idx - 1];
      const isTied =
        entry.totalPoints === prev.totalPoints &&
        entry.examScoreBonusPoints === prev.examScoreBonusPoints &&
        entry.examsCompletedCount === prev.examsCompletedCount &&
        entry.teacherBonusPoints === prev.teacherBonusPoints;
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

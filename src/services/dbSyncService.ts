import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  limit,
  arrayUnion,
  writeBatch,
  deleteField,
  runTransaction,
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import type { PushNotificationItem } from '../utils/notificationService';
import {
  UserProfile,
  Classroom,
  StudentExamSubmission,
  CheatLog,
  ClassroomLesson,
  ClassroomChatMessage,
  Exam,
  AutoApprovalSettings,
  AdminBroadcastMessage,
  QuestionBankItem,
  LiveQuizSession,
  GameQuestion,
  GamePlayerStats,
  DatabaseHealthReport,
  PasswordResetRequest,
  resolveBroadcastCategory,
  sortAdminBroadcasts,
  compareExamsByTitle,
  isPracticeWrongBankSubmission,
  normalizeGameSubject,
} from '../types/math';
import {
  persistExamImagesEverywhere,
  examNeedsImageCloudSync,
  deleteExamImagesFromFirestore,
  pickPreferredImageUrl,
} from './examImageService';
import { attachFsPdfParam, backupPdfBlobToFirestore } from './pdfCloudCacheService';

// Theo dõi các đề thi đã bị xóa và đề thi vừa lưu cục bộ để chống sync ngược / tái sinh sau khi xóa
const DELETED_EXAMS_STORAGE_KEY = 'math_liki_deleted_exam_ids';
const RECENT_SAVED_EXAMS_STORAGE_KEY = 'math_liki_recent_saved_exam_ids';
const deletedExamIdsSet: Set<string> = (() => {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(DELETED_EXAMS_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.filter((id) => typeof id === 'string'));
    }
  } catch {}
  return new Set<string>();
})();
const recentlySavedExamIds: Map<string, number> = (() => {
  const map = new Map<string, number>();
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(RECENT_SAVED_EXAMS_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      const now = Date.now();
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([k, v]) => {
          if (typeof v === 'number' && now - v < 30000) {
            map.set(k, v);
          }
        });
      }
    }
  } catch {}
  return map;
})();
const backfilledExamIds = new Set<string>();
const migratedImageExamIds = new Set<string>();
const DELETED_CLASSES_STORAGE_KEY = 'math_liki_deleted_class_ids';
const deletedClassIdsSet: Set<string> = (() => {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(DELETED_CLASSES_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.filter((id) => typeof id === 'string'));
    }
  } catch {}
  return new Set<string>();
})();
function persistDeletedClassIds() {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(DELETED_CLASSES_STORAGE_KEY, JSON.stringify(Array.from(deletedClassIdsSet).slice(-500)));
    }
  } catch {}
}
const DELETED_LESSONS_STORAGE_KEY = 'math_liki_deleted_lesson_ids';
const deletedLessonIdsSet: Set<string> = (() => {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(DELETED_LESSONS_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.filter((id) => typeof id === 'string'));
    }
  } catch {}
  return new Set<string>();
})();
const DELETED_LIVE_QUIZZES_STORAGE_KEY = 'math_liki_deleted_live_quiz_ids';
const deletedLiveQuizIdsSet: Set<string> = (() => {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(DELETED_LIVE_QUIZZES_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.filter((id) => typeof id === 'string'));
    }
  } catch {}
  return new Set<string>();
})();
function persistDeletedLiveQuizIds() {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(DELETED_LIVE_QUIZZES_STORAGE_KEY, JSON.stringify(Array.from(deletedLiveQuizIdsSet).slice(-300)));
    }
  } catch {}
}
function persistDeletedLessonIds() {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(DELETED_LESSONS_STORAGE_KEY, JSON.stringify(Array.from(deletedLessonIdsSet).slice(-500)));
    }
  } catch {}
}
const deletedMessageIdsSet = new Set<string>();
const DELETED_SUBMISSIONS_STORAGE_KEY = 'math_liki_deleted_submission_ids';
const deletedSubmissionIdsSet: Set<string> = (() => {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(DELETED_SUBMISSIONS_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.filter((id) => typeof id === 'string'));
    }
  } catch {}
  return new Set<string>();
})();
function persistDeletedSubmissionIds() {
  try {
    if (typeof window !== 'undefined') {
      const arr = Array.from(deletedSubmissionIdsSet).slice(-1000);
      localStorage.setItem(DELETED_SUBMISSIONS_STORAGE_KEY, JSON.stringify(arr));
    }
  } catch {}
}
const DELETED_CHEAT_LOGS_STORAGE_KEY = 'math_liki_deleted_cheat_log_ids';
const deletedCheatLogIdsSet: Set<string> = (() => {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(DELETED_CHEAT_LOGS_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.filter((id) => typeof id === 'string'));
    }
  } catch {}
  return new Set<string>();
})();
function persistDeletedCheatLogIds() {
  try {
    if (typeof window !== 'undefined') {
      const arr = Array.from(deletedCheatLogIdsSet).slice(-1000);
      localStorage.setItem(DELETED_CHEAT_LOGS_STORAGE_KEY, JSON.stringify(arr));
    }
  } catch {}
}
const DELETED_BROADCASTS_STORAGE_KEY = 'math_liki_deleted_broadcast_ids';
const ADMIN_BROADCASTS_CACHE_KEY = 'math_liki_admin_broadcasts';
const deletedBroadcastIdsSet: Set<string> = (() => {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(DELETED_BROADCASTS_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.filter((id) => typeof id === 'string'));
    }
  } catch {}
  return new Set<string>();
})();
function persistDeletedBroadcastIds() {
  try {
    if (typeof window !== 'undefined') {
      const arr = Array.from(deletedBroadcastIdsSet).slice(-500);
      localStorage.setItem(DELETED_BROADCASTS_STORAGE_KEY, JSON.stringify(arr));
    }
  } catch {}
}
export function getLocallyDismissedBroadcastIds(userId: string): string[] {
  const norm = (userId || '').trim().toLowerCase();
  if (!norm || typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`math_liki_dismissed_broadcasts_${norm}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === 'string');
    }
  } catch {}
  return [];
}
export function markBroadcastDismissedLocally(userId: string, broadcastId: string) {
  const norm = (userId || '').trim().toLowerCase();
  if (!norm || !broadcastId || typeof window === 'undefined') return;
  try {
    const current = new Set(getLocallyDismissedBroadcastIds(norm));
    current.add(broadcastId);
    localStorage.setItem(`math_liki_dismissed_broadcasts_${norm}`, JSON.stringify(Array.from(current).slice(-500)));
  } catch {}
}
let lastClassroomSaveAt = 0;
let lastLiveQuizSaveAt = 0;
const recentlySavedLiveQuizAt = new Map<string, number>();
let activeAccumulatorRef: DatabaseState | null = null;
let activeDispatchRef: (() => void) | null = null;

function persistDeletedExamIds() {
  try {
    if (typeof window !== 'undefined') {
      const arr = Array.from(deletedExamIdsSet).slice(-500);
      localStorage.setItem(DELETED_EXAMS_STORAGE_KEY, JSON.stringify(arr));
    }
  } catch {}
}

function persistRecentlySavedExamIds() {
  try {
    if (typeof window !== 'undefined') {
      const now = Date.now();
      const obj: Record<string, number> = {};
      recentlySavedExamIds.forEach((ts, id) => {
        if (now - ts < 30000) {
          obj[id] = ts;
        } else {
          recentlySavedExamIds.delete(id);
        }
      });
      localStorage.setItem(RECENT_SAVED_EXAMS_STORAGE_KEY, JSON.stringify(obj));
    }
  } catch {}
}

export function markExamRecentlySaved(examId: string) {
  if (!examId) return;
  recentlySavedExamIds.set(examId, Date.now());
  persistRecentlySavedExamIds();
}

export function clearExamDeletedLocally(examId: string) {
  if (!examId) return;
  if (deletedExamIdsSet.delete(examId)) {
    persistDeletedExamIds();
  }
}

export function markExamDeletedLocally(examId: string) {
  if (!examId) return;
  deletedExamIdsSet.add(examId);
  recentlySavedExamIds.delete(examId);
  persistDeletedExamIds();
  persistRecentlySavedExamIds();
}

export function isExamDeletedLocally(examId: string): boolean {
  return deletedExamIdsSet.has(examId);
}

export function isExamRecentlySaved(examId: string): boolean {
  const savedAt = recentlySavedExamIds.get(examId);
  return Boolean(savedAt && Date.now() - savedAt < 30000);
}

const REMOVED_CLASS_EXAMS_KEY = 'math_liki_removed_class_exams';
const ASSIGNED_CLASS_EXAMS_KEY = 'math_liki_assigned_class_exams';
const recentlyRemovedClassExamPairs: Map<string, number> = (() => {
  const map = new Map<string, number>();
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(REMOVED_CLASS_EXAMS_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      const now = Date.now();
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([k, v]) => {
          if (typeof v === 'number' && now - v < 60000) map.set(k, v);
        });
      }
    }
  } catch {}
  return map;
})();
const recentlyAssignedClassExamPairs: Map<string, number> = (() => {
  const map = new Map<string, number>();
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(ASSIGNED_CLASS_EXAMS_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      const now = Date.now();
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([k, v]) => {
          if (typeof v === 'number' && now - v < 30000) map.set(k, v);
        });
      }
    }
  } catch {}
  return map;
})();

function persistPairMap(map: Map<string, number>, storageKey: string, ttlMs: number) {
  try {
    if (typeof window === 'undefined') return;
    const now = Date.now();
    const obj: Record<string, number> = {};
    map.forEach((ts, k) => {
      if (now - ts < ttlMs) obj[k] = ts;
      else map.delete(k);
    });
    localStorage.setItem(storageKey, JSON.stringify(obj));
  } catch {}
}

export function markClassExamRemoved(classId: string, examId: string) {
  if (!classId || !examId) return;
  const key = `${classId}::${examId}`;
  recentlyRemovedClassExamPairs.set(key, Date.now());
  recentlyAssignedClassExamPairs.delete(key);
  persistPairMap(recentlyRemovedClassExamPairs, REMOVED_CLASS_EXAMS_KEY, 60000);
  persistPairMap(recentlyAssignedClassExamPairs, ASSIGNED_CLASS_EXAMS_KEY, 30000);
}

export function markClassExamAssigned(classId: string, examId: string) {
  if (!classId || !examId) return;
  const key = `${classId}::${examId}`;
  recentlyAssignedClassExamPairs.set(key, Date.now());
  recentlyRemovedClassExamPairs.delete(key);
  persistPairMap(recentlyRemovedClassExamPairs, REMOVED_CLASS_EXAMS_KEY, 60000);
  persistPairMap(recentlyAssignedClassExamPairs, ASSIGNED_CLASS_EXAMS_KEY, 30000);
}

export function isClassExamRecentlyRemoved(classId: string, examId: string): boolean {
  const ts = recentlyRemovedClassExamPairs.get(`${classId}::${examId}`);
  return Boolean(ts && Date.now() - ts < 60000);
}

export function isClassExamRecentlyAssigned(classId: string, examId: string): boolean {
  const ts = recentlyAssignedClassExamPairs.get(`${classId}::${examId}`);
  return Boolean(ts && Date.now() - ts < 30000);
}

function sanitizeClassroomLinksWithExams(
  classes: Classroom[],
  exams: Exam[]
): { classrooms: Classroom[]; exams: Exam[] } {
  const activeClassIdSet = new Set(
    classes.filter((cls) => cls && cls.id && !deletedClassIdsSet.has(cls.id)).map((cls) => cls.id)
  );
  const examMap = new Map<string, Exam>();
  const cleanedExams = exams
    .filter((ex) => ex && ex.id && ex.id !== 'exam_bgd_2025_01' && !deletedExamIdsSet.has(ex.id))
    .map((ex) => {
      let nextEx = ex;
      if (Array.isArray(ex.targetClassIds)) {
        const filteredTargets = ex.targetClassIds.filter(
          (cid) =>
            typeof cid === 'string' &&
            cid &&
            !deletedClassIdsSet.has(cid) &&
            !isClassExamRecentlyRemoved(cid, ex.id)
        );
        if (filteredTargets.length !== ex.targetClassIds.length) {
          nextEx = {
            ...ex,
            targetClassIds: filteredTargets,
            distributionType: filteredTargets.length > 0 ? 'classroom' : 'repository',
          };
        }
      }
      examMap.set(nextEx.id, nextEx);
      return nextEx;
    });

  const cleanedClassrooms = classes
    .filter((cls) => cls && cls.id && !deletedClassIdsSet.has(cls.id))
    .map((cls) => {
      const rawAssigned = Array.isArray(cls.assignedExamIds) ? cls.assignedExamIds : [];
      const filteredAssigned = Array.from(new Set(rawAssigned)).filter((eid) => {
        if (!eid || deletedExamIdsSet.has(eid) || isClassExamRecentlyRemoved(cls.id, eid)) return false;
        const ex = examMap.get(eid);
        if (!ex) return true;
        if (ex.distributionType === 'repository') return false;
        if (
          Array.isArray(ex.targetClassIds) &&
          ex.targetClassIds.length > 0 &&
          !ex.targetClassIds.includes(cls.id) &&
          !isClassExamRecentlyAssigned(cls.id, eid)
        ) {
          return false;
        }
        return true;
      });
      return {
        ...cls,
        assignedExamIds: filteredAssigned,
      };
    });

  void activeClassIdSet;
  return { classrooms: cleanedClassrooms, exams: cleanedExams };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const ENABLE_CLIENT_FIRESTORE_LISTENERS = false;
const FIRESTORE_QUOTA_COOLDOWN_KEY = 'math_liki_fs_quota_until';
const FIRESTORE_QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
let firestoreQuotaExhaustedUntil = 0;
let lastQuotaWarnAt = 0;

function readQuotaCooldownFromStorage(): number {
  if (firestoreQuotaExhaustedUntil > Date.now()) return firestoreQuotaExhaustedUntil;
  try {
    const raw = typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(FIRESTORE_QUOTA_COOLDOWN_KEY)
      : null;
    const parsed = raw ? Number(raw) : 0;
    if (Number.isFinite(parsed) && parsed > Date.now()) {
      firestoreQuotaExhaustedUntil = parsed;
      return parsed;
    }
  } catch {}
  return 0;
}

export function isFirestoreQuotaError(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
  const msg = String((error as { message?: unknown } | null)?.message || error || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily read units')
  );
}

export function isFirestoreQuotaCoolingDown(): boolean {
  return readQuotaCooldownFromStorage() > Date.now();
}

export function markFirestoreQuotaExhausted(source?: string): void {
  const until = Date.now() + FIRESTORE_QUOTA_COOLDOWN_MS;
  firestoreQuotaExhaustedUntil = until;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(FIRESTORE_QUOTA_COOLDOWN_KEY, String(until));
    }
  } catch {}
  if (Date.now() - lastQuotaWarnAt > 30_000) {
    lastQuotaWarnAt = Date.now();
    console.warn(
      `[Firestore Quota] Đã chạm giới hạn lượt đọc miễn phí trong ngày${source ? ` (${source})` : ''}. Ứng dụng tự động chuyển sang đồng bộ qua máy chủ cục bộ (/api/db/*) trong 15 phút.`
    );
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  if (isFirestoreQuotaError(error)) {
    markFirestoreQuotaExhausted(path || operationType);
    throw new Error('Firestore daily read quota exceeded; falling back to server sync.');
  }
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || [],
    },
    operationType,
    path,
  };
  console.error('[Firestore Error Details]', JSON.stringify(errInfo, null, 2));
  throw new Error(JSON.stringify(errInfo));
}

export interface DatabaseState {
  version: number;
  lastUpdated: string;
  users: UserProfile[];
  classrooms: Classroom[];
  submissions: StudentExamSubmission[];
  cheatLogs: CheatLog[];
  classroomLessons: ClassroomLesson[];
  classroomMessages: Record<string, ClassroomChatMessage[]>;
  exams: Exam[];
  questionBank?: QuestionBankItem[];
  liveQuizzes?: LiveQuizSession[];
  gameQuestions?: GameQuestion[];
  gameLeaderboard?: Record<string, GamePlayerStats>;
  deletedExamIds?: string[];
  deletedSubmissionIds?: string[];
  deletedCheatLogIds?: string[];
  adminBroadcasts?: AdminBroadcastMessage[];
  deletedBroadcastIds?: string[];
}

export const DEFAULT_ADMIN_PROFILE: UserProfile = {
  id: '25021822',
  name: 'Ban Quản Trị Hệ Thống',
  email: 'daon36124@gmail.com',
  role: 'admin',
  tier: 'premium',
  xp: 15000,
  streakDays: 1,
  lastActiveDate: new Date().toISOString().split('T')[0],
  dailyScanCount: 0,
  maxDailyScans: 9999,
  grade: 12,
  avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Admin25021822',
  schoolName: 'Toán Học LIKI',
  phone: '024 3858 1234',
  bio: 'Quản trị viên toàn quyền hệ thống Toán Học LIKI.',
  hasPassword: true,
  status: 'active',
};

// Đảm bảo luôn có tài khoản Admin trên Firestore khi khởi động (không lưu plaintext password)
let adminSeeded = false;
async function ensureAdminSeeded() {
  if (!ENABLE_CLIENT_FIRESTORE_LISTENERS || adminSeeded || isFirestoreQuotaCoolingDown()) return;
  adminSeeded = true;
  try {
    try {
      const oldRef = doc(db, 'users', 'usr_admin_01');
      const oldSnap = await getDoc(oldRef);
      if (oldSnap.exists()) {
        await deleteDoc(oldRef);
      }
    } catch (e) {
      if (isFirestoreQuotaError(e)) {
        markFirestoreQuotaExhausted('ensureAdminSeeded');
        return;
      }
    }

    const adminRef = doc(db, 'users', DEFAULT_ADMIN_PROFILE.id);
    const snap = await getDoc(adminRef);
    if (!snap.exists()) {
      await setDoc(adminRef, DEFAULT_ADMIN_PROFILE);
    } else {
      const data = snap.data() || {};
      if ('password' in data) {
        const { password: _drop, ...cleaned } = data;
        await setDoc(adminRef, { ...cleaned, ...DEFAULT_ADMIN_PROFILE });
      }
    }
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markFirestoreQuotaExhausted('ensureAdminSeeded');
      return;
    }
    console.warn('Lỗi kiểm tra admin Firestore:', err);
  }
}

/**
 * Lấy trạng thái cơ sở dữ liệu (tương thích ngược)
 */
export async function fetchDbState(): Promise<DatabaseState | null> {
  try {
    const res = await fetch('/api/db/state');
    if (res.ok) {
      const json = await res.json();
      return json.data || null;
    }
  } catch {}
  return null;
}

/**
 * Lấy cấu hình Admin Settings (Duyệt tự động, v.v.)
 */
export async function dbFetchAdminSettings(): Promise<AutoApprovalSettings> {
  const defaultSettings: AutoApprovalSettings = {
    enabled: true,
    autoApproveStudents: true,
    autoApproveTeachers: true,
    defaultTier: 'free',
    notifyAdminOnAutoApproval: true,
  };

  try {
    const res = await fetch('/api/db/admin/settings');
    if (res.ok) {
      const data = await res.json();
      if (data?.settings?.autoApproval) {
        localStorage.setItem('math_liki_auto_approval_settings', JSON.stringify(data.settings.autoApproval));
        return data.settings.autoApproval;
      }
    }
  } catch (err) {
    console.warn('Lỗi lấy cấu hình admin từ server, sử dụng bộ nhớ cục bộ:', err);
  }

  try {
    const local = localStorage.getItem('math_liki_auto_approval_settings');
    if (local) {
      return JSON.parse(local);
    }
  } catch {}

  return defaultSettings;
}

/**
 * Lưu cấu hình Admin Settings (Duyệt tự động)
 */
export async function dbSaveAdminSettings(settings: AutoApprovalSettings): Promise<boolean> {
  try {
    localStorage.setItem('math_liki_auto_approval_settings', JSON.stringify(settings));

    const res = await fetch('/api/db/admin/settings', {
      method: 'POST',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ autoApproval: settings }),
    });

    try {
      const ref = doc(db, 'system_settings', 'admin_config');
      await setDoc(ref, { autoApproval: settings, updatedAt: new Date().toISOString() }, { merge: true });
    } catch {}

    return res.ok;
  } catch (err) {
    console.error('Lỗi lưu cấu hình admin settings:', err);
    return false;
  }
}

async function lookupFirestoreUserDirect(identifier: string, fallbackId?: string): Promise<any | null> {
  const rawIden = (identifier || '').trim();
  const iden = rawIden.toLowerCase();
  if (!iden) return null;

  const lookup = async (): Promise<any | null> => {
    const candidateDocIds = Array.from(new Set([fallbackId, rawIden, iden].filter((v): v is string => Boolean(v && v.trim()))));
    for (const docId of candidateDocIds) {
      try {
        const snap = await getDoc(doc(db, 'users', docId));
        if (snap.exists()) {
          const d = snap.data();
          if (d) return { ...d, id: d.id || snap.id };
        }
      } catch {}
    }

    try {
      const byEmail = await getDocs(query(collection(db, 'users'), where('email', '==', iden)));
      if (!byEmail.empty) {
        const d = byEmail.docs[0];
        return { ...d.data(), id: d.data()?.id || d.id };
      }
    } catch {}

    try {
      const byId = await getDocs(query(collection(db, 'users'), where('id', '==', iden)));
      if (!byId.empty) {
        const d = byId.docs[0];
        return { ...d.data(), id: d.data()?.id || d.id };
      }
    } catch {}

    try {
      const allSnap = await getDocs(collection(db, 'users'));
      for (const d of allSnap.docs) {
        const u = d.data();
        if (!u) continue;
        const uEmail = String(u.email || '').trim().toLowerCase();
        const uId = String(u.id || d.id || '').trim().toLowerCase();
        if (uEmail === iden || uId === iden) {
          return { ...u, id: u.id || d.id };
        }
      }
    } catch {}

    return null;
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    lookup(),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 5000);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// Token phiên xác thực giữ hoàn toàn trong bộ nhớ JS (tuyệt đối không lưu localStorage/sessionStorage)
let inMemoryServerAuthToken: string | null = null;

export function getServerAuthToken(): string | null {
  return inMemoryServerAuthToken;
}

export function clearServerAuthToken(): void {
  inMemoryServerAuthToken = null;
  fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
}

export function buildServerAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    ...(extra || {}),
    ...(inMemoryServerAuthToken ? { Authorization: `Bearer ${inMemoryServerAuthToken}` } : {}),
  };
}

/**
 * Xác thực đăng nhập an toàn qua Server (/api/auth/login với scrypt)
 */
export async function dbLoginWithCredentials(
  identifier: string,
  password: string,
  fallbackUser?: UserProfile
): Promise<{ success: boolean; user?: UserProfile; error?: string }> {
  let serverError: string | undefined;
  let serverReason: string | undefined;
  let httpStatus = 0;
  let wasTimeout = false;
  let isNonJsonResponse = false;
  let shouldTryFirestoreFallback = false;

  const slimFallback = fallbackUser
    ? {
        id: fallbackUser.id,
        email: fallbackUser.email,
        name: fallbackUser.name,
        role: fallbackUser.role,
        status: fallbackUser.status,
        tier: fallbackUser.tier,
      }
    : undefined;

  const attemptLoginFetch = async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password, fallbackUser: slimFallback }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      const contentType = res.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');
      const data = isJson ? await res.json().catch(() => ({})) : {};
      return { res, data, isJson };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const { res, data, isJson } = await attemptLoginFetch();
      httpStatus = res.status;
      isNonJsonResponse = !isJson;

      if (res.ok && data?.success && data?.user) {
        if (typeof data.authToken === 'string' && data.authToken.trim()) {
          inMemoryServerAuthToken = data.authToken.trim();
        }
        return { success: true, user: data.user as UserProfile };
      }

      serverError = typeof data?.error === 'string' ? data.error : undefined;
      serverReason = typeof data?.reason === 'string' ? data.reason : undefined;

      if (
        serverReason === 'WRONG_PASSWORD' ||
        serverReason === 'GOOGLE_ONLY_ACCOUNT' ||
        serverReason === 'PENDING_APPROVAL' ||
        serverReason === 'REJECTED' ||
        res.status === 400
      ) {
        return { success: false, error: serverError || 'Đăng nhập không thành công!' };
      }

      const isTransientGateway = res.status === 502 || res.status === 503 || res.status === 504;
      if (isTransientGateway && attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }

      if (
        res.status >= 500 ||
        res.status === 404 ||
        !isJson ||
        serverReason === 'USER_NOT_FOUND' ||
        serverReason === 'NO_CREDENTIALS' ||
        !data?.error
      ) {
        shouldTryFirestoreFallback = true;
      }
      break;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        wasTimeout = true;
        shouldTryFirestoreFallback = true;
        break;
      }
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (!isOffline && attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      shouldTryFirestoreFallback = true;
      break;
    }
  }

  let fsUserExistsWithoutPlaintext = false;
  if (shouldTryFirestoreFallback) {
    try {
      const fsUser = await lookupFirestoreUserDirect(identifier, fallbackUser?.id);
      if (!fsUser && !wasTimeout && !isNonJsonResponse && (serverReason === 'USER_NOT_FOUND' || httpStatus === 404)) {
        return {
          success: false,
          error: serverError || 'Không tìm thấy tài khoản với Email hoặc ID này trên hệ thống!',
        };
      }
      if (fsUser) {
        if (fsUser.status === 'pending_approval') {
          return {
            success: false,
            error: 'Tài khoản của bạn đang chờ Admin phê duyệt! Vui lòng liên hệ Ban Quản Trị hoặc đợi duyệt trước khi đăng nhập.',
          };
        }
        if (fsUser.status === 'rejected') {
          return {
            success: false,
            error: `Tài khoản đã bị từ chối phê duyệt.${fsUser.rejectionReason ? ` Lý do: ${fsUser.rejectionReason}` : ''}`,
          };
        }

        const rawPass = typeof password === 'string' ? password : '';
        const pass = rawPass.trim();
        if (typeof fsUser.password === 'string' && fsUser.password.length > 0) {
          const stored = fsUser.password;
          const matched =
            pass === stored ||
            pass === stored.trim() ||
            (rawPass !== pass && rawPass === stored);
          if (!matched) {
            return { success: false, error: 'Mật khẩu không chính xác! Vui lòng kiểm tra lại.' };
          }
          const { password: _pw, passwordHash: _hash, ...safeRest } = fsUser;
          const safeUser: UserProfile = { ...(safeRest as UserProfile), hasPassword: true };
          dbUpdateUser({ ...safeUser, password: pass }).catch(() => {});
          return { success: true, user: safeUser };
        }
        fsUserExistsWithoutPlaintext = true;
      }
    } catch {}
  }

  if (serverError) {
    return { success: false, error: serverError };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      success: false,
      error: 'Thiết bị đang mất kết nối Internet. Vui lòng kiểm tra Wi-Fi/4G và thử lại!',
    };
  }
  if (wasTimeout) {
    return {
      success: false,
      error: 'Máy chủ xác thực phản hồi quá lâu (timeout). Vui lòng tải lại trang (F5) rồi đăng nhập lại!',
    };
  }
  if (httpStatus >= 500 || isNonJsonResponse) {
    return {
      success: false,
      error: `Máy chủ xác thực tạm thời gián đoạn${httpStatus ? ` (HTTP ${httpStatus})` : ''}. Nếu bạn vừa cập nhật cấu hình/Secrets hoặc server vừa khởi động lại, hãy đợi vài giây rồi tải lại trang (F5) và thử lại!`,
    };
  }
  if (fsUserExistsWithoutPlaintext) {
    return {
      success: false,
      error: 'Không kết nối được tới máy chủ xác thực (/api/auth/login) để kiểm tra mật khẩu bảo mật. Vui lòng tải lại trang (F5) và thử lại!',
    };
  }

  return {
    success: false,
    error: 'Không thể kết nối máy chủ xác thực. Vui lòng kiểm tra mạng hoặc tải lại trang (F5) rồi thử lại!',
  };
}

export interface GoogleAuthServerResponse {
  success: boolean;
  mode?: 'login' | 'needs_profile' | 'registered_active' | 'registered_pending';
  user?: UserProfile;
  isAutoApproved?: boolean;
  googleProfile?: {
    uid: string;
    email: string;
    name: string;
    avatar: string;
  };
  reason?: string;
  error?: string;
}

/**
 * Đăng nhập hoặc đăng ký tài khoản bằng Google Firebase ID Token (xác thực RS256 phía Server)
 */
export async function dbAuthenticateWithGoogle(params: {
  idToken: string;
  completeRegistration?: boolean;
  role?: 'student' | 'teacher';
  grade?: 10 | 11 | 12;
  subject?: string;
  schoolName?: string;
  name?: string;
  customId?: string;
}): Promise<GoogleAuthServerResponse> {
  try {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        reason: data?.reason,
        error: data?.error || 'Không thể xác thực tài khoản Google trên hệ thống!',
      };
    }

    if (typeof data.authToken === 'string' && data.authToken.trim()) {
      inMemoryServerAuthToken = data.authToken.trim();
    }

    if (
      data.user &&
      (data.mode === 'registered_active' || data.mode === 'registered_pending')
    ) {
      try {
        await setDoc(doc(db, 'users', data.user.id), cleanForFirestore(data.user), {
          merge: true,
        });
      } catch (fsErr) {
        console.warn('Cảnh báo đồng bộ tài khoản Google lên Firestore:', fsErr);
      }
    }

    return {
      success: true,
      mode: data.mode,
      user: data.user as UserProfile | undefined,
      isAutoApproved: Boolean(data.isAutoApproved),
      googleProfile: data.googleProfile,
    };
  } catch {
    return {
      success: false,
      error: 'Không thể kết nối tới máy chủ xác thực Google. Vui lòng kiểm tra mạng và thử lại!',
    };
  }
}

/**
 * Gửi yêu cầu khôi phục mật khẩu (Học sinh / Giáo viên)
 */
export async function dbRequestPasswordReset(
  identifier: string,
  verificationNote?: string
): Promise<{
  success: boolean;
  request?: PasswordResetRequest;
  reused?: boolean;
  reason?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/auth/forgot-password/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, verificationNote }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        reason: data?.reason,
        error: data?.error || 'Không thể gửi yêu cầu khôi phục mật khẩu!',
      };
    }
    return {
      success: true,
      request: data.request as PasswordResetRequest,
      reused: Boolean(data.reused),
    };
  } catch {
    return {
      success: false,
      error: 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại!',
    };
  }
}

/**
 * Kiểm tra trạng thái yêu cầu khôi phục mật khẩu hiện tại
 */
export async function dbFetchPasswordResetStatus(
  identifier: string
): Promise<{ success: boolean; request?: PasswordResetRequest; error?: string }> {
  try {
    const res = await fetch(
      `/api/auth/forgot-password/status?identifier=${encodeURIComponent(identifier.trim())}`,
      { headers: { 'Cache-Control': 'no-cache' } }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { success: false, error: data?.error };
    }
    return { success: true, request: data.request as PasswordResetRequest };
  } catch {
    return { success: false, error: 'Lỗi kiểm tra trạng thái khôi phục mật khẩu.' };
  }
}

/**
 * Xác nhận mã OTP 6 chữ số từ Admin và đặt lại mật khẩu mới
 */
export async function dbConfirmPasswordReset(
  identifier: string,
  otp: string,
  newPassword: string
): Promise<{ success: boolean; identifier?: string; userName?: string; error?: string }> {
  try {
    const res = await fetch('/api/auth/forgot-password/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, otp, newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || 'Không thể xác nhận đặt lại mật khẩu!',
      };
    }
    return {
      success: true,
      identifier: data.identifier,
      userName: data.userName,
    };
  } catch {
    return {
      success: false,
      error: 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại!',
    };
  }
}

/**
 * Admin: Lấy danh sách yêu cầu khôi phục mật khẩu
 */
export async function dbAdminFetchPasswordResetRequests(): Promise<{
  success: boolean;
  requests: PasswordResetRequest[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/auth/forgot-password/admin/list', {
      headers: buildServerAuthHeaders({ 'Cache-Control': 'no-cache' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        requests: [],
        error: data?.error || 'Không thể tải danh sách yêu cầu khôi phục mật khẩu.',
      };
    }
    return {
      success: true,
      requests: Array.isArray(data.requests) ? (data.requests as PasswordResetRequest[]) : [],
    };
  } catch {
    return { success: false, requests: [], error: 'Lỗi kết nối máy chủ.' };
  }
}

/**
 * Admin: Cấp mã xác nhận OTP 6 chữ số (hiệu lực 15 phút)
 */
export async function dbAdminIssuePasswordResetOtp(requestId: string): Promise<{
  success: boolean;
  otp?: string;
  request?: PasswordResetRequest;
  error?: string;
}> {
  try {
    const res = await fetch('/api/auth/forgot-password/admin/issue-otp', {
      method: 'POST',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ requestId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { success: false, error: data?.error || 'Không thể cấp mã xác nhận OTP!' };
    }
    return {
      success: true,
      otp: data.otp,
      request: data.request as PasswordResetRequest,
    };
  } catch {
    return { success: false, error: 'Lỗi kết nối máy chủ.' };
  }
}

/**
 * Admin: Đặt lại mật khẩu mới trực tiếp cho người dùng yêu cầu khôi phục
 */
export async function dbAdminResetPasswordForRequest(
  requestId: string,
  newPassword: string
): Promise<{ success: boolean; request?: PasswordResetRequest; error?: string }> {
  try {
    const res = await fetch('/api/auth/forgot-password/admin/reset-password', {
      method: 'POST',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ requestId, newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { success: false, error: data?.error || 'Không thể đặt lại mật khẩu mới!' };
    }
    return { success: true, request: data.request as PasswordResetRequest };
  } catch {
    return { success: false, error: 'Lỗi kết nối máy chủ.' };
  }
}

/**
 * Admin: Từ chối yêu cầu khôi phục mật khẩu
 */
export async function dbAdminRejectPasswordResetRequest(
  requestId: string,
  reason?: string
): Promise<{ success: boolean; request?: PasswordResetRequest; error?: string }> {
  try {
    const res = await fetch('/api/auth/forgot-password/admin/reject', {
      method: 'POST',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ requestId, reason }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { success: false, error: data?.error || 'Không thể từ chối yêu cầu!' };
    }
    return { success: true, request: data.request as PasswordResetRequest };
  } catch {
    return { success: false, error: 'Lỗi kết nối máy chủ.' };
  }
}

/**
 * Admin: Xóa yêu cầu khôi phục mật khẩu đã xử lý
 */
export async function dbAdminDeletePasswordResetRequest(requestId: string): Promise<boolean> {
  try {
    const res = await fetch(
      `/api/auth/forgot-password/admin/${encodeURIComponent(requestId)}`,
      {
        method: 'DELETE',
        headers: buildServerAuthHeaders(),
      }
    );
    const data = await res.json().catch(() => ({}));
    return Boolean(res.ok && data?.success);
  } catch {
    return false;
  }
}

/**
 * Lấy báo cáo dung lượng & sức khỏe CSDL
 */
export async function dbFetchHealthStats(): Promise<DatabaseHealthReport | null> {
  try {
    const res = await fetch('/api/db/health', { headers: { 'Cache-Control': 'no-cache' } });
    if (res.ok) {
      const json = await res.json();
      if (json.success && json.health) return json.health as DatabaseHealthReport;
    }
  } catch {}
  return null;
}

/**
 * Chạy tác vụ dọn dẹp / tối ưu CSDL từ Admin
 */
export async function dbRunAdminCleanup(
  action: 'purge_old_cheat_logs' | 'purge_finished_live_quizzes' | 'dedupe_submissions' | 'trim_tombstones',
  days = 30
): Promise<{ success: boolean; removedCount: number; health?: DatabaseHealthReport }> {
  try {
    const res = await fetch('/api/db/cleanup', {
      method: 'POST',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ action, days }),
    });
    const json = await res.json();
    if (res.ok && json.success) {
      return { success: true, removedCount: json.removedCount || 0, health: json.health };
    }
  } catch {}
  return { success: false, removedCount: 0 };
}

/**
 * Gửi yêu cầu đăng ký tài khoản mới (Server băm scrypt trước rồi đồng bộ Firestore)
 */
export async function dbRegisterUser(
  newUser: UserProfile
): Promise<{ success: boolean; error?: string; user?: UserProfile; isAutoApproved?: boolean }> {
  try {
    // 1. Gửi tới Server API để băm mật khẩu an toàn bằng scrypt và kiểm tra trùng
    const serverRes = await fetch('/api/db/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: newUser }),
    });
    const serverData = await serverRes.json().catch(() => ({}));
    if (!serverRes.ok || !serverData.success) {
      return {
        success: false,
        error: serverData.error || 'Không thể đăng ký tài khoản!',
      };
    }

    const sanitizedUser = serverData.user as UserProfile;
    const cloudRecord = cleanForFirestore({
      ...sanitizedUser,
      ...(serverData.passwordHash ? { passwordHash: serverData.passwordHash } : {}),
    });

    // 2. Đồng bộ lên Firestore (tuyệt đối không lưu plaintext password)
    try {
      await setDoc(doc(db, 'users', sanitizedUser.id), cloudRecord, { merge: true });
    } catch (fsErr) {
      console.warn('Cảnh báo lưu đăng ký lên Firestore:', fsErr);
    }

    return {
      success: true,
      user: sanitizedUser,
      isAutoApproved: Boolean(serverData.isAutoApproved),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Lỗi kết nối máy chủ đăng ký.' };
  }
}

/**
 * Admin phê duyệt kích hoạt tài khoản trên Firestore
 */
export async function dbApproveUser(userId: string): Promise<boolean> {
  try {
    const ref = doc(db, 'users', userId);
    await updateDoc(ref, {
      status: 'active',
      rejectionReason: '',
      approvedAt: new Date().toISOString(),
    });

    fetch('/api/db/user/approve', {
      method: 'POST',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ userId }),
    }).catch(() => {});

    return true;
  } catch {
    return false;
  }
}

/**
 * Admin phê duyệt tự động toàn bộ người dùng đang ở trạng thái pending_approval
 */
export async function dbApproveAllUsers(
  targetRole: 'all' | 'student' | 'teacher' = 'all',
  tier: 'free' | 'premium' = 'free'
): Promise<{ success: boolean; approvedCount: number }> {
  try {
    const res = await fetch('/api/db/user/approve-all', {
      method: 'POST',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ targetRole, tier }),
    });

    if (res.ok) {
      const data = await res.json();
      
      // Đồng bộ sang Firestore cho các user được approve
      if (data.approvedIds && Array.isArray(data.approvedIds)) {
        for (const uid of data.approvedIds) {
          try {
            const uRef = doc(db, 'users', uid);
            await updateDoc(uRef, {
              status: 'active',
              rejectionReason: '',
              approvedAt: new Date().toISOString(),
              tier,
            });
          } catch {}
        }
      }

      return { success: true, approvedCount: data.approvedCount || 0 };
    }
  } catch (err) {
    console.error('Lỗi phê duyệt hàng loạt trên server:', err);
  }

  // Fallback qua Firestore query nếu server offline
  try {
    const q = query(collection(db, 'users'), where('status', '==', 'pending_approval'));
    const snap = await getDocs(q);
    let count = 0;
    for (const d of snap.docs) {
      const u = d.data();
      if (targetRole === 'all' || u.role === targetRole) {
        await updateDoc(d.ref, {
          status: 'active',
          rejectionReason: '',
          approvedAt: new Date().toISOString(),
          tier,
        });
        count++;
      }
    }
    return { success: true, approvedCount: count };
  } catch (err: any) {
    return { success: false, approvedCount: 0 };
  }
}

/**
 * Admin từ chối yêu cầu đăng ký
 */
export async function dbRejectUser(userId: string, reason?: string): Promise<boolean> {
  try {
    const ref = doc(db, 'users', userId);
    await updateDoc(ref, {
      status: 'rejected',
      rejectionReason: reason || 'Thông tin tài khoản không hợp lệ',
    });

    fetch('/api/db/user/reject', {
      method: 'POST',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ userId, reason }),
    }).catch(() => {});

    return true;
  } catch {
    return false;
  }
}

/**
 * Admin xóa tài khoản
 */
export async function dbDeleteUser(userId: string): Promise<boolean> {
  try {
    await deleteDoc(doc(db, 'users', userId));

    fetch('/api/db/user/delete', {
      method: 'POST',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ userId }),
    }).catch(() => {});

    return true;
  } catch {
    return false;
  }
}

/**
 * Cập nhật thông tin hồ sơ (server băm mật khẩu mới trước khi đồng bộ Firestore)
 */
export async function dbUpdateUser(user: UserProfile): Promise<boolean> {
  try {
    let cloudUser: Record<string, any> = { ...user };
    delete cloudUser.password;
    let shouldDeleteLegacyPassword = false;

    try {
      const serverRes = await fetch('/api/db/user/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user }),
      });
      if (serverRes.ok) {
        const json = await serverRes.json();
        if (json?.user) {
          cloudUser = {
            ...json.user,
            ...(json.passwordHash ? { passwordHash: json.passwordHash } : {}),
          };
          if (json.passwordHash) {
            shouldDeleteLegacyPassword = true;
          }
        }
      }
    } catch {}

    const payload = cleanForFirestore(cloudUser);
    if (shouldDeleteLegacyPassword && payload && typeof payload === 'object') {
      payload.password = deleteField();
    }
    await setDoc(doc(db, 'users', user.id), payload, { merge: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Đồng bộ danh sách lớp học
 */
function preserveNewerClassroomRankingFields(
  localCls: Classroom | undefined,
  remoteCls: Classroom
): Classroom {
  if (!localCls) return remoteCls;
  const localRankMs = localCls.rankingUpdatedAt ? new Date(localCls.rankingUpdatedAt).getTime() : 0;
  const remoteRankMs = remoteCls.rankingUpdatedAt ? new Date(remoteCls.rankingUpdatedAt).getTime() : 0;
  if (localRankMs > remoteRankMs) {
    return {
      ...remoteCls,
      bonusPointsByStudent: localCls.bonusPointsByStudent,
      bonusPointLogs: localCls.bonusPointLogs,
      rankingConfig: localCls.rankingConfig ?? remoteCls.rankingConfig,
      rankingUpdatedAt: localCls.rankingUpdatedAt,
    };
  }
  return remoteCls;
}

export async function dbSaveClassrooms(classrooms: Classroom[]): Promise<boolean> {
  const cleanClasses = cleanForFirestore(classrooms);
  if (!Array.isArray(cleanClasses)) return false;

  let deletedSetChanged = false;
  cleanClasses.forEach((c: Classroom) => {
    if (c?.id && deletedClassIdsSet.delete(c.id)) {
      deletedSetChanged = true;
    }
  });
  if (deletedSetChanged) persistDeletedClassIds();

  lastClassroomSaveAt = Date.now();
  if (activeAccumulatorRef) {
    const classMap = new Map<string, Classroom>();
    (activeAccumulatorRef.classrooms || []).forEach((c) => {
      if (c && c.id && !deletedClassIdsSet.has(c.id)) classMap.set(c.id, c);
    });
    cleanClasses.forEach((c: Classroom) => {
      if (c && c.id) classMap.set(c.id, c);
    });
    activeAccumulatorRef.classrooms = Array.from(classMap.values());
  }

  // 1. Lưu ngay vào localStorage để không bị mất khi F5 / làm mới trang
  try {
    localStorage.setItem(
      'math_liki_classrooms',
      JSON.stringify(activeAccumulatorRef ? activeAccumulatorRef.classrooms : cleanClasses)
    );
  } catch {}

  // 2. Đồng thời lưu lên Server Express API (/api/db/classrooms)
  const serverPromise = fetch('/api/db/classrooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classrooms: cleanClasses }),
  }).catch((err) => {
    console.warn('Lỗi dbSaveClassrooms Server API:', err);
    return null;
  });

  // 3. Đồng thời lưu song song lên Firestore Real-time Database (không dùng merge:true để xóa sạch các key bonus cũ đã về 0)
  const firestorePromise = Promise.allSettled(
    cleanClasses.map((c) => setDoc(doc(db, 'classrooms', c.id), c))
  ).catch((err) => {
    console.warn('Lỗi dbSaveClassrooms Firestore:', err);
  });

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Cộng / trừ điểm thưởng xếp hạng học sinh nguyên tử (Transaction Firestore + Server API)
 */
export async function dbUpdateClassroomBonusPoint(params: {
  classId: string;
  studentId: string;
  studentName: string;
  delta: number;
  note?: string;
  awardedBy: string;
  aliasKeys?: string[];
  fallbackClassroom?: Classroom;
}): Promise<Classroom | null> {
  const roundedDelta = Math.round(Number(params.delta));
  if (!params.classId || !params.studentId?.trim() || !Number.isFinite(roundedDelta) || roundedDelta === 0) {
    return null;
  }

  const canonicalKey = params.studentId.trim().toLowerCase();
  const aliasSet = new Set<string>([canonicalKey]);
  (params.aliasKeys || []).forEach((k) => {
    const clean = String(k || '').trim().toLowerCase();
    if (clean) aliasSet.add(clean);
  });

  lastClassroomSaveAt = Date.now();
  const nowIso = new Date().toISOString();
  const trimmedNote = params.note?.trim().slice(0, 140);
  const newLog = cleanForFirestore({
    id: `bonus_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    studentId: params.studentId.trim(),
    studentName: params.studentName,
    delta: roundedDelta,
    ...(trimmedNote ? { note: trimmedNote } : {}),
    awardedBy: params.awardedBy || 'Giáo viên',
    createdAt: nowIso,
  });

  const applyBonusOnClassroom = (cls: Classroom): Classroom => {
    const existingMap: Record<string, number> = { ...(cls.bonusPointsByStudent || {}) };
    let currentPoints = 0;
    for (const [k, v] of Object.entries(existingMap)) {
      if (aliasSet.has(String(k || '').trim().toLowerCase())) {
        const num = Number(v);
        if (Number.isFinite(num)) currentPoints += Math.round(num);
        delete existingMap[k];
      }
    }
    const nextPoints = currentPoints + roundedDelta;
    if (nextPoints !== 0) {
      existingMap[canonicalKey] = nextPoints;
    }
    const nextLogs = [newLog, ...(Array.isArray(cls.bonusPointLogs) ? cls.bonusPointLogs : [])].slice(0, 150);
    return {
      ...cls,
      bonusPointsByStudent: existingMap,
      bonusPointLogs: nextLogs,
      rankingUpdatedAt: nowIso,
    };
  };

  let optimisticResult: Classroom | null = params.fallbackClassroom || null;
  if (activeAccumulatorRef) {
    const existing = activeAccumulatorRef.classrooms.find((c) => c.id === params.classId);
    const target = existing || params.fallbackClassroom;
    if (target) {
      optimisticResult = applyBonusOnClassroom(target);
      activeAccumulatorRef.classrooms = existing
        ? activeAccumulatorRef.classrooms.map((c) => (c.id === params.classId ? optimisticResult! : c))
        : [optimisticResult, ...activeAccumulatorRef.classrooms];
      try {
        localStorage.setItem('math_liki_classrooms', JSON.stringify(activeAccumulatorRef.classrooms));
      } catch {}
    }
  }

  let serverOk = false;
  let serverClassroom: Classroom | null = null;
  const serverPromise = fetch('/api/db/classroom/bonus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      classId: params.classId,
      studentId: params.studentId.trim(),
      studentName: params.studentName,
      delta: roundedDelta,
      note: trimmedNote,
      awardedBy: params.awardedBy || 'Giáo viên',
      aliasKeys: Array.from(aliasSet),
    }),
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = await res.json();
      if (json?.success && json.classroom) {
        serverOk = true;
        serverClassroom = json.classroom as Classroom;
      }
      return json;
    })
    .catch(() => null);

  let firestoreOk = false;
  let firestoreClassroom: Classroom | null = null;
  const firestorePromise = runTransaction(db, async (tx) => {
    const ref = doc(db, 'classrooms', params.classId);
    const snap = await tx.get(ref);
    const baseCls = snap.exists()
      ? (snap.data() as Classroom)
      : params.fallbackClassroom || optimisticResult;
    if (!baseCls) return;
    const nextCls = applyBonusOnClassroom(baseCls);
    const cleanBonusMap = cleanForFirestore(nextCls.bonusPointsByStudent || {});
    const cleanLogs = cleanForFirestore(nextCls.bonusPointLogs || []);
    if (snap.exists()) {
      tx.update(ref, {
        bonusPointsByStudent: cleanBonusMap,
        bonusPointLogs: cleanLogs,
        rankingUpdatedAt: nowIso,
      });
    } else {
      tx.set(ref, cleanForFirestore(nextCls));
    }
    firestoreClassroom = nextCls;
    firestoreOk = true;
  }).catch((err) => {
    console.warn('Lỗi dbUpdateClassroomBonusPoint Firestore transaction:', err);
    return null;
  });

  await Promise.allSettled([serverPromise, firestorePromise]);
  if (!serverOk && !firestoreOk) return null;

  const finalClassroom = firestoreClassroom || serverClassroom || optimisticResult;
  if (finalClassroom && activeAccumulatorRef) {
    lastClassroomSaveAt = Date.now();
    activeAccumulatorRef.classrooms = activeAccumulatorRef.classrooms.map((c) =>
      c.id === params.classId ? finalClassroom : c
    );
    try {
      localStorage.setItem('math_liki_classrooms', JSON.stringify(activeAccumulatorRef.classrooms));
    } catch {}
    activeDispatchRef?.();
  }
  return finalClassroom;
}

/**
 * Lưu cấu hình thang điểm xếp hạng lớp học nguyên tử
 */
export async function dbSaveClassroomRankingConfig(
  classId: string,
  rankingConfig: Classroom['rankingConfig'],
  fallbackClassroom?: Classroom
): Promise<boolean> {
  if (!classId || !rankingConfig) return false;
  lastClassroomSaveAt = Date.now();
  const nowIso = new Date().toISOString();
  const cleanConfig = cleanForFirestore(rankingConfig);

  if (activeAccumulatorRef) {
    activeAccumulatorRef.classrooms = activeAccumulatorRef.classrooms.map((c) =>
      c.id === classId ? { ...c, rankingConfig: cleanConfig, rankingUpdatedAt: nowIso } : c
    );
    try {
      localStorage.setItem('math_liki_classrooms', JSON.stringify(activeAccumulatorRef.classrooms));
    } catch {}
  }

  let serverOk = false;
  const serverPromise = fetch('/api/db/classroom/ranking-config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classId, rankingConfig: cleanConfig }),
  })
    .then(async (res) => {
      if (res.ok) serverOk = true;
      return res;
    })
    .catch(() => null);

  let firestoreOk = false;
  const ref = doc(db, 'classrooms', classId);
  const firestorePromise = updateDoc(ref, {
    rankingConfig: cleanConfig,
    rankingUpdatedAt: nowIso,
  })
    .then(() => {
      firestoreOk = true;
    })
    .catch(async () => {
      if (fallbackClassroom) {
        await setDoc(
          ref,
          cleanForFirestore({ ...fallbackClassroom, rankingConfig: cleanConfig, rankingUpdatedAt: nowIso })
        )
          .then(() => {
            firestoreOk = true;
          })
          .catch(() => null);
      }
    });

  await Promise.allSettled([serverPromise, firestorePromise]);
  return serverOk || firestoreOk;
}

/**
 * Gỡ 1 đề thi khỏi 1 nhóm lớp nguyên tử trên Server & Firestore (chống sync ngược trở lại lớp)
 */
export async function dbRemoveExamFromClassroom(
  classId: string,
  examId: string,
  updatedClassroom: Classroom | null,
  updatedExam: Exam | null
): Promise<boolean> {
  if (!classId || !examId) return false;

  markClassExamRemoved(classId, examId);
  markExamRecentlySaved(examId);
  lastClassroomSaveAt = Date.now();

  if (activeAccumulatorRef) {
    if (updatedClassroom) {
      activeAccumulatorRef.classrooms = activeAccumulatorRef.classrooms.map((c) =>
        c.id === classId ? updatedClassroom : c
      );
    }
    if (updatedExam) {
      activeAccumulatorRef.exams = activeAccumulatorRef.exams.map((e) =>
        e.id === examId ? updatedExam : e
      );
      writeExamsCacheSafe(activeAccumulatorRef.exams);
    }
    try {
      localStorage.setItem('math_liki_classrooms', JSON.stringify(activeAccumulatorRef.classrooms));
    } catch {}
  }

  const serverPromise = fetch('/api/db/classroom/remove-exam', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classId, examId }),
  }).catch((err) => {
    console.warn('Lỗi dbRemoveExamFromClassroom Server API:', err);
    return null;
  });

  const firestoreTasks: Promise<unknown>[] = [];
  if (updatedClassroom) {
    firestoreTasks.push(
      setDoc(doc(db, 'classrooms', classId), cleanForFirestore(updatedClassroom), { merge: true }).catch((err) =>
        console.warn('Lỗi cập nhật classroom khi gỡ đề Firestore:', err)
      )
    );
  }
  if (updatedExam && !deletedExamIdsSet.has(examId)) {
    const cleanExam = ensureFirestoreDocSizeSafe(sanitizeExamForFirestore(updatedExam));
    firestoreTasks.push(
      setDoc(doc(db, 'exams', examId), cleanExam, { merge: true }).catch((err) =>
        console.warn('Lỗi cập nhật exam targetClassIds khi gỡ đề Firestore:', err)
      )
    );
  }

  await Promise.allSettled([serverPromise, ...firestoreTasks]);
  return true;
}

/**
 * Giao / cập nhật phân phối 1 đề thi cho các nhóm lớp nguyên tử trên Server & Firestore
 */
export async function dbAssignExamAtomic(
  updatedExam: Exam,
  updatedClassrooms: Classroom[],
  previousTargetClassIds: string[],
  ownedClassIds?: string[]
): Promise<boolean> {
  if (!updatedExam || !updatedExam.id || deletedExamIdsSet.has(updatedExam.id)) return false;

  const nextTargetSet = new Set(updatedExam.targetClassIds || []);
  previousTargetClassIds.forEach((cid) => {
    if (!nextTargetSet.has(cid)) markClassExamRemoved(cid, updatedExam.id);
  });
  nextTargetSet.forEach((cid) => markClassExamAssigned(cid, updatedExam.id));

  markExamRecentlySaved(updatedExam.id);
  lastClassroomSaveAt = Date.now();

  const cleanExam = sanitizeExamForFirestore(updatedExam);
  const cleanClasses = cleanForFirestore(updatedClassrooms) as Classroom[];

  if (activeAccumulatorRef) {
    activeAccumulatorRef.exams = activeAccumulatorRef.exams.map((e) =>
      e.id === cleanExam.id ? cleanExam : e
    );
    activeAccumulatorRef.classrooms = cleanClasses;
    writeExamsCacheSafe(activeAccumulatorRef.exams);
    try {
      localStorage.setItem('math_liki_classrooms', JSON.stringify(cleanClasses));
    } catch {}
  }

  const changedIds = new Set([...previousTargetClassIds, ...Array.from(nextTargetSet)]);
  const changedClasses = cleanClasses.filter((c) => changedIds.has(c.id));

  const serverPromise = fetch('/api/db/exam/assign-classes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      exam: cleanExam,
      targetClassIds: cleanExam.targetClassIds || [],
      ownedClassIds,
    }),
  }).catch((err) => {
    console.warn('Lỗi dbAssignExamAtomic Server API:', err);
    return null;
  });

  const firestoreExam = ensureFirestoreDocSizeSafe(cleanExam);
  const firestoreTasks: Promise<unknown>[] = [
    setDoc(doc(db, 'exams', cleanExam.id), firestoreExam, { merge: true }).catch((err) =>
      console.warn('Lỗi dbAssignExamAtomic exam Firestore:', err)
    ),
    ...changedClasses.map((c) =>
      setDoc(doc(db, 'classrooms', c.id), c, { merge: true }).catch((err) =>
        console.warn('Lỗi dbAssignExamAtomic classroom Firestore:', err)
      )
    ),
  ];

  await Promise.allSettled([serverPromise, ...firestoreTasks]);
  return true;
}

/**
 * Giải tán / Xóa nhóm lớp và TOÀN BỘ dữ liệu liên quan (Bài học, Tin nhắn, Danh sách giao đề)
 */
export async function dbDisbandClassroom(classId: string): Promise<boolean> {
  if (!classId) return false;

  deletedClassIdsSet.add(classId);
  persistDeletedClassIds();
  lastClassroomSaveAt = Date.now();

  if (activeAccumulatorRef) {
    activeAccumulatorRef.classrooms = (activeAccumulatorRef.classrooms || []).filter((c) => c.id !== classId);
    activeAccumulatorRef.classroomLessons = (activeAccumulatorRef.classroomLessons || []).filter(
      (l) => l.classId !== classId
    );
    activeAccumulatorRef.liveQuizzes = (activeAccumulatorRef.liveQuizzes || []).filter(
      (q) => q.classId !== classId
    );
    if (activeAccumulatorRef.classroomMessages && activeAccumulatorRef.classroomMessages[classId]) {
      delete activeAccumulatorRef.classroomMessages[classId];
    }
    activeAccumulatorRef.exams = (activeAccumulatorRef.exams || []).map((ex) => {
      if (!ex || !Array.isArray(ex.targetClassIds) || !ex.targetClassIds.includes(classId)) return ex;
      const nextTargets = ex.targetClassIds.filter((cid) => cid !== classId);
      return {
        ...ex,
        targetClassIds: nextTargets,
        distributionType: nextTargets.length > 0 ? 'classroom' : 'repository',
      };
    });
    writeExamsCacheSafe(activeAccumulatorRef.exams);
    activeDispatchRef?.();
  }

  // 0. Xóa ngay khỏi localStorage cache
  try {
    const s = localStorage.getItem('math_liki_classrooms');
    if (s) {
      const arr = JSON.parse(s);
      localStorage.setItem('math_liki_classrooms', JSON.stringify(arr.filter((c: any) => c.id !== classId)));
    }
  } catch {}

  // 1. Gửi lệnh xóa tới Server API để dọn dẹp file data/database.json
  const serverPromise = fetch('/api/db/classroom/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classId }),
  }).catch((err) => {
    console.warn('Lỗi dbDisbandClassroom Server API:', err);
    return null;
  });

  // 2. Xóa triệt để trên Firestore Real-Time Database & ghi tombstone meta/deleted_classrooms
  const firestorePromise = (async () => {
    try {
      await setDoc(
        doc(db, 'meta', 'deleted_classrooms'),
        { ids: arrayUnion(classId), updatedAt: new Date().toISOString() },
        { merge: true }
      ).catch(() => null);

      // 2a. Xóa document nhóm lớp
      await deleteDoc(doc(db, 'classrooms', classId)).catch((e) => console.warn('Lỗi xóa classroom doc:', e));

      // 2b. Xóa toàn bộ bài học thuộc lớp này
      try {
        const lessonsQuery = query(collection(db, 'lessons'), where('classId', '==', classId));
        const lessonsSnap = await getDocs(lessonsQuery);
        const lessonDeletes = lessonsSnap.docs.map((d) => deleteDoc(d.ref));
        await Promise.allSettled(lessonDeletes);
      } catch (lesErr) {
        console.warn('Lỗi xóa lessons liên quan:', lesErr);
      }

      // 2c. Xóa toàn bộ tin nhắn chat thuộc lớp này
      try {
        const msgsQuery = query(collection(db, 'messages'), where('classId', '==', classId));
        const msgsSnap = await getDocs(msgsQuery);
        const msgDeletes = msgsSnap.docs.map((d) => deleteDoc(d.ref));
        await Promise.allSettled(msgDeletes);
      } catch (msgErr) {
        console.warn('Lỗi xóa messages liên quan:', msgErr);
      }
    } catch (err) {
      console.warn('Lỗi dbDisbandClassroom Firestore:', err);
    }
  })();

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Lưu kết quả bài làm thi của học sinh
 */
export async function dbSaveSubmission(submission: StudentExamSubmission): Promise<boolean> {
  if (isPracticeWrongBankSubmission(submission)) {
    return true;
  }
  if (submission.id && deletedSubmissionIdsSet.delete(submission.id)) {
    persistDeletedSubmissionIds();
  }
  const cleanSub = cleanForFirestore(submission);
  try {
    await setDoc(doc(db, 'submissions', submission.id), cleanSub, { merge: true });

    fetch('/api/db/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ submission: cleanSub }),
    }).catch(() => {});

    return true;
  } catch (err) {
    console.warn('Lỗi dbSaveSubmission Firestore:', err);
    return false;
  }
}

/**
 * Lưu / cập nhật hàng loạt bài làm của học sinh (ví dụ sau khi chấm lại điểm do sửa đáp án đề thi)
 */
export async function dbSaveSubmissionsBatch(submissions: StudentExamSubmission[]): Promise<boolean> {
  const validSubs = submissions.filter(
    (s) => s && typeof s.id === 'string' && s.id.trim() && !isPracticeWrongBankSubmission(s)
  );
  if (validSubs.length === 0) return true;

  let deletedUpdated = false;
  validSubs.forEach((s) => {
    if (deletedSubmissionIdsSet.delete(s.id)) {
      deletedUpdated = true;
    }
  });
  if (deletedUpdated) {
    persistDeletedSubmissionIds();
  }

  const cleanedSubs = validSubs.map((s) => cleanForFirestore(s));
  const subMap = new Map<string, StudentExamSubmission>();
  cleanedSubs.forEach((s) => subMap.set(s.id, s));

  if (activeAccumulatorRef) {
    activeAccumulatorRef.submissions = activeAccumulatorRef.submissions.map((s) => subMap.get(s.id) || s);
    activeDispatchRef?.();
  }

  const serverPromise = fetch('/api/db/submissions/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ submissions: cleanedSubs }),
  }).catch((err) => {
    console.warn('Lỗi dbSaveSubmissionsBatch Server API:', err);
    return null;
  });

  const firestorePromise = (async () => {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < cleanedSubs.length; i += CHUNK_SIZE) {
      const chunk = cleanedSubs.slice(i, i + CHUNK_SIZE);
      try {
        const batch = writeBatch(db);
        chunk.forEach((sub) => {
          batch.set(doc(db, 'submissions', sub.id), sub, { merge: true });
        });
        await batch.commit();
      } catch (err) {
        console.warn('Lỗi writeBatch dbSaveSubmissionsBatch Firestore, chuyển sang ghi từng tài liệu:', err);
        await Promise.allSettled(
          chunk.map((sub) =>
            setDoc(doc(db, 'submissions', sub.id), sub, { merge: true }).catch((docErr) => {
              console.warn(`Lỗi cập nhật submission ${sub.id} trên Firestore:`, docErr);
            })
          )
        );
      }
    }
  })();

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Giáo viên xóa 1 bài thi đã nộp của học sinh khỏi Firestore & Server
 */
export async function dbDeleteSubmission(submissionId: string): Promise<boolean> {
  if (!submissionId) return false;
  return dbDeleteSubmissionsBatch([submissionId]);
}

/**
 * Giáo viên xóa 1 hoặc nhiều bài thi đã nộp của học sinh khỏi Firestore & Server
 */
export async function dbDeleteSubmissionsBatch(submissionIds: string[]): Promise<boolean> {
  const uniqueIds = Array.from(new Set(submissionIds.filter((id) => typeof id === 'string' && id.trim())));
  if (uniqueIds.length === 0) return false;

  const idSet = new Set(uniqueIds);
  uniqueIds.forEach((id) => deletedSubmissionIdsSet.add(id));
  persistDeletedSubmissionIds();

  if (activeAccumulatorRef) {
    activeAccumulatorRef.submissions = activeAccumulatorRef.submissions.filter((s) => !idSet.has(s.id));
    activeDispatchRef?.();
  }

  const serverPromise = fetch('/api/db/submissions/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ submissionIds: uniqueIds }),
  }).catch((err) => {
    console.warn('Lỗi dbDeleteSubmissionsBatch Server API:', err);
    return null;
  });

  const firestorePromise = Promise.allSettled(
    uniqueIds.map((id) =>
      deleteDoc(doc(db, 'submissions', id)).catch((err) => {
        if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.DELETE, `submissions/${id}`);
        }
        console.warn(`Lỗi xóa submission ${id} trên Firestore:`, err);
      })
    )
  );

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Lưu nhật ký vi phạm quy chế thi
 */
export async function dbSaveCheatLog(log: CheatLog): Promise<boolean> {
  if (log.id && deletedCheatLogIdsSet.delete(log.id)) {
    persistDeletedCheatLogIds();
  }
  const cleanLog = cleanForFirestore(log);
  try {
    await setDoc(doc(db, 'cheatLogs', log.id), cleanLog, { merge: true });

    fetch('/api/db/cheat-logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ log: cleanLog }),
    }).catch(() => {});

    return true;
  } catch {
    return false;
  }
}

/**
 * Admin xóa 1 nhật ký vi phạm quy chế thi khỏi Firestore & Server
 */
export async function dbDeleteCheatLog(logId: string): Promise<boolean> {
  if (!logId) return false;
  return dbDeleteCheatLogsBatch([logId]);
}

/**
 * Admin xóa nhiều nhật ký vi phạm quy chế thi khỏi Firestore & Server
 */
export async function dbDeleteCheatLogsBatch(logIds: string[]): Promise<boolean> {
  const uniqueIds = Array.from(new Set(logIds.filter((id) => typeof id === 'string' && id.trim())));
  if (uniqueIds.length === 0) return false;

  const idSet = new Set(uniqueIds);
  uniqueIds.forEach((id) => deletedCheatLogIdsSet.add(id));
  persistDeletedCheatLogIds();

  if (activeAccumulatorRef) {
    activeAccumulatorRef.cheatLogs = activeAccumulatorRef.cheatLogs.filter((c) => !idSet.has(c.id));
    activeDispatchRef?.();
  }

  const serverPromise = fetch('/api/db/cheat-logs/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ logIds: uniqueIds }),
  }).catch((err) => {
    console.warn('Lỗi dbDeleteCheatLogsBatch Server API:', err);
    return null;
  });

  const firestorePromise = Promise.allSettled(
    uniqueIds.map((id) =>
      deleteDoc(doc(db, 'cheatLogs', id)).catch((err) => {
        if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.DELETE, `cheatLogs/${id}`);
        }
        console.warn(`Lỗi xóa cheatLog ${id} trên Firestore:`, err);
      })
    )
  );

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Admin xóa toàn bộ nhật ký vi phạm quy chế thi khỏi Firestore & Server
 */
export async function dbClearAllCheatLogs(): Promise<boolean> {
  if (activeAccumulatorRef) {
    activeAccumulatorRef.cheatLogs.forEach((c) => {
      if (c?.id) deletedCheatLogIdsSet.add(c.id);
    });
    activeAccumulatorRef.cheatLogs = [];
    persistDeletedCheatLogIds();
    activeDispatchRef?.();
  }

  const serverPromise = fetch('/api/db/cheat-logs/clear', {
    method: 'POST',
    headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
  }).catch((err) => {
    console.warn('Lỗi dbClearAllCheatLogs Server API:', err);
    return null;
  });

  const firestorePromise = (async () => {
    try {
      const snap = await getDocs(collection(db, 'cheatLogs'));
      snap.docs.forEach((d) => {
        deletedCheatLogIdsSet.add(d.id);
      });
      persistDeletedCheatLogIds();
      await Promise.allSettled(snap.docs.map((d) => deleteDoc(d.ref)));
    } catch (err) {
      if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
        handleFirestoreError(err, OperationType.DELETE, 'cheatLogs');
      }
      console.warn('Lỗi dbClearAllCheatLogs Firestore:', err);
    }
  })();

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Làm sạch hoàn toàn dữ liệu trước khi gửi lên Firestore:
 * 1. Loại bỏ triệt để các trường có giá trị undefined (Firestore báo lỗi nếu có undefined)
 * 2. Cắt giảm file base64 quá lớn (> 300KB) để bảo đảm document không vượt 1MB Firestore limit
 */
export function cleanForFirestore<T>(data: T): any {
  if (data === null || data === undefined) return null;
  return JSON.parse(JSON.stringify(data));
}

function sanitizeLessonForFirestore(lesson: ClassroomLesson): any {
  const cleaned = cleanForFirestore(lesson);
  // Tuyệt đối không lưu chuỗi base64 fileData nặng vào Firestore document
  if (cleaned.pdfAttachment) {
    cleaned.pdfAttachment.fileData = '';
  }
  if (cleaned.practicePdfAttachment) {
    cleaned.practicePdfAttachment.fileData = '';
  }
  if (cleaned.attachments && Array.isArray(cleaned.attachments)) {
    cleaned.attachments = cleaned.attachments.map((att: any) => {
      if (att.url && (att.url.startsWith('data:') || att.url.length > 2000)) {
        return {
          ...att,
          url:
            (att.name === cleaned.pdfAttachment?.fileName && cleaned.pdfAttachment?.fileUrl) ||
            (att.name === cleaned.practicePdfAttachment?.fileName && cleaned.practicePdfAttachment?.fileUrl) ||
            '',
        };
      }
      return att;
    });
  }
  if (typeof cleaned.sortOrder === 'number' && Number.isFinite(cleaned.sortOrder)) {
    cleaned.sortOrder = cleaned.sortOrder;
  } else {
    delete cleaned.sortOrder;
  }
  if (Array.isArray(cleaned.attachedExamIds)) {
    cleaned.attachedExamIds = Array.from(
      new Set(
        cleaned.attachedExamIds
          .map((id: any) => String(id || '').trim())
          .filter(Boolean)
      )
    );
  }
  return cleanForFirestore(cleaned);
}

/**
 * Tải file PDF lên máy chủ để lưu trữ vĩnh viễn dạng file nhị phân chuẩn và nhận link fileUrl
 */
export async function dbUploadPdfFile(
  fileName: string,
  fileData: string
): Promise<{ success: boolean; fileUrl?: string; fileName?: string; fileSize?: string; error?: string }> {
  try {
    const res = await fetch('/api/upload/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName, fileData }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.success && data?.fileUrl) {
        return data;
      }
      return { success: false, error: data?.error || 'Máy chủ không trả về liên kết tệp hợp lệ.' };
    }
    if (res.status === 413) {
      return {
        success: false,
        error: 'Dung lượng tệp PDF vượt giới hạn tải lên của máy chủ (HTTP 413). Hãy giảm số trang hoặc chuyển sang Google Drive.',
      };
    }
    const rawText = await res.text().catch(() => '');
    try {
      const errData = JSON.parse(rawText);
      return { success: false, error: errData?.error || `Máy chủ từ chối tệp (HTTP ${res.status})` };
    } catch {
      return {
        success: false,
        error: rawText.trim().slice(0, 180) || `Máy chủ không thể lưu file (HTTP ${res.status})`,
      };
    }
  } catch (err: any) {
    console.warn('Lỗi khi tải file lên máy chủ:', err);
    return { success: false, error: err?.message || 'Lỗi kết nối khi tải tệp lên máy chủ.' };
  }
}

export async function dbUploadPdfBlob(
  fileName: string,
  pdfBlob: Blob
): Promise<{ success: boolean; fileUrl?: string; fileName?: string; fileSize?: string; error?: string }> {
  let binaryError = '';
  try {
    const safeBlob =
      pdfBlob.type === 'application/pdf'
        ? pdfBlob
        : new Blob([pdfBlob], { type: 'application/pdf' });
    const res = await fetch('/api/upload/file-binary', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/pdf',
        'X-File-Name': encodeURIComponent(fileName || 'tai_lieu.pdf'),
      },
      body: safeBlob,
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.success && data?.fileUrl) {
        const fsPdfId = await backupPdfBlobToFirestore(safeBlob, fileName);
        return fsPdfId
          ? { ...data, fileUrl: attachFsPdfParam(data.fileUrl, fsPdfId) }
          : data;
      }
      binaryError = data?.error || 'Máy chủ không trả về liên kết PDF hợp lệ.';
    } else if (res.status === 413) {
      const sizeMb = (pdfBlob.size / (1024 * 1024)).toFixed(2);
      return {
        success: false,
        error: `Tệp PDF (${sizeMb} MB) vượt giới hạn tải lên của máy chủ web (HTTP 413). Vui lòng chọn lưu qua Google Drive hoặc bớt trang ghi chú.`,
      };
    } else {
      const rawText = await res.text().catch(() => '');
      try {
        const parsed = JSON.parse(rawText);
        binaryError = parsed?.error || `HTTP ${res.status}`;
      } catch {
        binaryError = `HTTP ${res.status}${rawText ? `: ${rawText.trim().slice(0, 120)}` : ''}`;
      }
    }
  } catch (err: any) {
    binaryError = err?.message || 'Lỗi kết nối khi tải nhị phân.';
    console.warn('Lỗi upload nhị phân, thử lại bằng JSON base64:', err);
  }

  // Only retry base64 fallback for modest PDFs (base64 expands payload by ~33%)
  if (pdfBlob.size > 3.2 * 1024 * 1024) {
    return {
      success: false,
      error: binaryError || 'Không thể tải tệp PDF lớn lên máy chủ web. Vui lòng thử lưu qua Google Drive.',
    };
  }

  try {
    const safeBlob =
      pdfBlob.type === 'application/pdf'
        ? pdfBlob
        : new Blob([pdfBlob], { type: 'application/pdf' });
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Không thể đọc dữ liệu PDF.'));
      };
      reader.onerror = () => reject(new Error('Lỗi đọc dữ liệu PDF.'));
      reader.readAsDataURL(safeBlob);
    });
    const fallbackRes = await dbUploadPdfFile(fileName, dataUrl);
    if (fallbackRes.success && fallbackRes.fileUrl) {
      const fsPdfId = await backupPdfBlobToFirestore(safeBlob, fileName);
      return fsPdfId
        ? { ...fallbackRes, fileUrl: attachFsPdfParam(fallbackRes.fileUrl, fsPdfId) }
        : fallbackRes;
    }
    if (!fallbackRes.success && binaryError && !fallbackRes.error) {
      return { ...fallbackRes, error: binaryError };
    }
    return fallbackRes;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || binaryError || 'Không thể tải tệp PDF lên máy chủ.',
    };
  }
}

/**
 * Lưu 1 bài học chuyên đề lớp học (Thêm mới hoặc Cập nhật) - Đồng bộ Real-Time cả Firestore và Server
 */
export async function dbSaveLesson(lesson: ClassroomLesson): Promise<boolean> {
  console.log('[dbSaveLesson] Bắt đầu đồng bộ bài học:', {
    id: lesson.id,
    title: lesson.title,
    chapter: lesson.chapter,
    classId: lesson.classId,
    timestamp: new Date().toISOString(),
  });

  const lessonToSave = { ...lesson };

  // 1. Đảm bảo file PDF bài học được lưu vào server và có link fileUrl chuẩn
  if (lessonToSave.pdfAttachment?.fileData && !lessonToSave.pdfAttachment.fileUrl) {
    try {
      console.log(`[dbSaveLesson] Đang tải PDF bài học lên máy chủ: "${lessonToSave.pdfAttachment.fileName}"...`);
      const uploadRes = await dbUploadPdfFile(lessonToSave.pdfAttachment.fileName, lessonToSave.pdfAttachment.fileData);
      if (uploadRes.success && uploadRes.fileUrl) {
        console.log(`[dbSaveLesson] Upload PDF bài học thành công: ${uploadRes.fileUrl}`);
        lessonToSave.pdfAttachment = {
          ...lessonToSave.pdfAttachment,
          fileUrl: uploadRes.fileUrl,
          fileSize: uploadRes.fileSize || lessonToSave.pdfAttachment.fileSize,
          fileData: '',
        };
      } else {
        console.warn(`[dbSaveLesson] Cảnh báo upload PDF bài học:`, uploadRes.error);
      }
    } catch (err) {
      console.error('[dbSaveLesson] Lỗi ngoại lệ khi upload PDF bài học:', err);
    }
  } else if (lessonToSave.pdfAttachment) {
    lessonToSave.pdfAttachment = {
      ...lessonToSave.pdfAttachment,
      fileData: '',
    };
  }

  // 2. Đảm bảo file PDF luyện tập được lưu vào server và có link fileUrl chuẩn
  if (lessonToSave.practicePdfAttachment?.fileData && !lessonToSave.practicePdfAttachment.fileUrl) {
    try {
      console.log(`[dbSaveLesson] Đang tải PDF luyện tập lên máy chủ: "${lessonToSave.practicePdfAttachment.fileName}"...`);
      const uploadRes = await dbUploadPdfFile(lessonToSave.practicePdfAttachment.fileName, lessonToSave.practicePdfAttachment.fileData);
      if (uploadRes.success && uploadRes.fileUrl) {
        console.log(`[dbSaveLesson] Upload PDF luyện tập thành công: ${uploadRes.fileUrl}`);
        lessonToSave.practicePdfAttachment = {
          ...lessonToSave.practicePdfAttachment,
          fileUrl: uploadRes.fileUrl,
          fileSize: uploadRes.fileSize || lessonToSave.practicePdfAttachment.fileSize,
          fileData: '',
        };
      } else {
        console.warn(`[dbSaveLesson] Cảnh báo upload PDF luyện tập:`, uploadRes.error);
      }
    } catch (err) {
      console.error('[dbSaveLesson] Lỗi ngoại lệ khi upload PDF luyện tập:', err);
    }
  } else if (lessonToSave.practicePdfAttachment) {
    lessonToSave.practicePdfAttachment = {
      ...lessonToSave.practicePdfAttachment,
      fileData: '',
    };
  }

  // 3. Chuẩn hóa attachments url (loại bỏ chuỗi base64 nặng để tránh nghẽn payload)
  if (lessonToSave.attachments && Array.isArray(lessonToSave.attachments)) {
    lessonToSave.attachments = lessonToSave.attachments.map((att) => {
      if (att.name === lessonToSave.pdfAttachment?.fileName && lessonToSave.pdfAttachment?.fileUrl) {
        return { ...att, url: lessonToSave.pdfAttachment.fileUrl };
      }
      if (att.name === lessonToSave.practicePdfAttachment?.fileName && lessonToSave.practicePdfAttachment?.fileUrl) {
        return { ...att, url: lessonToSave.practicePdfAttachment.fileUrl };
      }
      if (att.url && att.url.startsWith('data:')) {
        return { ...att, url: '' };
      }
      return att;
    });
  }

  const cleanLesson = cleanForFirestore(lessonToSave);
  if (cleanLesson?.id && deletedLessonIdsSet.delete(cleanLesson.id)) {
    persistDeletedLessonIds();
  }
  if (!cleanLesson || !cleanLesson.id) {
    const missingIdError = new Error('Dữ liệu bài học không hợp lệ hoặc thiếu mã định danh (id).');
    console.error('[dbSaveLesson] Thất bại kiểm tra định danh bài học:', cleanLesson);
    throw missingIdError;
  }

  if (activeAccumulatorRef) {
    const existingList = activeAccumulatorRef.classroomLessons || [];
    const idx = existingList.findIndex((l) => l && l.id === cleanLesson.id);
    if (idx >= 0) {
      const copy = [...existingList];
      copy[idx] = cleanLesson as ClassroomLesson;
      activeAccumulatorRef.classroomLessons = copy;
    } else {
      activeAccumulatorRef.classroomLessons = [cleanLesson as ClassroomLesson, ...existingList];
    }
  }

  // 4. Lưu lên Server API để lưu trữ bền vững
  const saveToServer = async () => {
    try {
      const serverRes = await fetch('/api/db/lesson/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lesson: cleanLesson }),
      });
      if (!serverRes.ok) {
        const text = await serverRes.text().catch(() => '');
        throw new Error(`Server API HTTP ${serverRes.status}: ${text || serverRes.statusText}`);
      }
      const data = await serverRes.json().catch(() => ({}));
      console.log(`[dbSaveLesson] Lưu Server API thành công:`, data);
      return { success: true };
    } catch (err: any) {
      console.error('[dbSaveLesson] Lỗi khi lưu Server API /api/db/lesson/save:', err);
      return { success: false, error: err?.message || String(err) };
    }
  };

  // 5. Lưu lên Firestore Real-Time để push tức thời tới mọi thiết bị khác
  const firestorePath = `lessons/${cleanLesson.id}`;
  const saveToFirestore = async () => {
    try {
      const firestorePayload = sanitizeLessonForFirestore(lessonToSave);
      console.log(`[dbSaveLesson] Đang ghi Firestore document "${firestorePath}"...`);
      await setDoc(doc(db, 'lessons', cleanLesson.id), firestorePayload, { merge: true });
      console.log(`[dbSaveLesson] Ghi Firestore document "${firestorePath}" THÀNH CÔNG!`);
      return { success: true };
    } catch (err: any) {
      console.error(`[dbSaveLesson] THẤT BẠI khi ghi Firestore document "${firestorePath}":`, err);
      handleFirestoreError(err, OperationType.WRITE, firestorePath);
    }
  };

  const [serverResult, firestoreResult] = await Promise.allSettled([
    saveToServer(),
    saveToFirestore(),
  ]);

  // Nếu Firestore ném lỗi, bắt buộc ném ra để UI hiển thị thông báo lỗi
  if (firestoreResult.status === 'rejected') {
    throw firestoreResult.reason;
  }

  if (serverResult.status === 'fulfilled' && !serverResult.value.success) {
    console.warn('[dbSaveLesson] Cảnh báo Server API lưu thất bại:', serverResult.value.error);
  }

  return true;
}

/**
 * Xóa 1 bài học chuyên đề khỏi Firestore & Server
 */
export async function dbDeleteLesson(lessonId: string): Promise<boolean> {
  if (lessonId) {
    deletedLessonIdsSet.add(lessonId);
    persistDeletedLessonIds();
    if (activeAccumulatorRef) {
      activeAccumulatorRef.classroomLessons = activeAccumulatorRef.classroomLessons.filter((l) => l.id !== lessonId);
      activeDispatchRef?.();
    }
  }
  const serverPromise = fetch('/api/db/lesson/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lessonId }),
  }).catch(() => null);

  const firestorePromise = Promise.allSettled([
    setDoc(
      doc(db, 'meta', 'deleted_lessons'),
      { ids: arrayUnion(lessonId), updatedAt: new Date().toISOString() },
      { merge: true }
    ),
    deleteDoc(doc(db, 'lessons', lessonId)),
  ]).catch((err) => {
    console.warn('Lỗi dbDeleteLesson Firestore:', err);
  });

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Lưu danh sách bài học chuyên đề lớp học đồng bộ Real-Time
 */
export async function dbSaveLessons(lessons: ClassroomLesson[]): Promise<boolean> {
  const sanitizedList = lessons.map((les) => sanitizeLessonForFirestore(les));
  const cleanLessons = cleanForFirestore(sanitizedList);
  if (!Array.isArray(cleanLessons) || cleanLessons.length === 0) return false;

  if (activeAccumulatorRef) {
    const lessonMap = new Map<string, ClassroomLesson>();
    (activeAccumulatorRef.classroomLessons || []).forEach((l) => {
      if (l && l.id && !deletedLessonIdsSet.has(l.id)) {
        lessonMap.set(l.id, l);
      }
    });
    cleanLessons.forEach((l: ClassroomLesson) => {
      if (l && l.id) {
        lessonMap.set(l.id, l);
      }
    });
    activeAccumulatorRef.classroomLessons = Array.from(lessonMap.values());
  }

  const serverPromise = fetch('/api/db/lessons', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lessons: cleanLessons }),
  }).catch(() => null);

  const firestorePromise = (async () => {
    try {
      const BATCH_LIMIT = 400;
      for (let i = 0; i < cleanLessons.length; i += BATCH_LIMIT) {
        const chunk = cleanLessons.slice(i, i + BATCH_LIMIT);
        const batch = writeBatch(db);
        for (const les of chunk) {
          if (les?.id) {
            batch.set(doc(db, 'lessons', les.id), les, { merge: true });
          }
        }
        await batch.commit();
      }
    } catch (err) {
      console.warn('Lỗi dbSaveLessons Firestore:', err);
    }
  })();

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Tải danh sách bài học từ Server (On-demand)
 */
export async function dbFetchLessons(): Promise<ClassroomLesson[]> {
  try {
    const res = await fetch('/api/db/state', { headers: { 'Cache-Control': 'no-cache' } });
    if (res.ok) {
      const json = await res.json();
      if (json.success && json.data?.classroomLessons) {
        return json.data.classroomLessons;
      }
    }
  } catch {}
  return [];
}

/**
 * Chuẩn hóa và làm sạch cấu trúc đề thi trước khi lưu lên Firestore
 */
function sanitizeExamForFirestore(exam: Exam): any {
  const normalizedTargets =
    exam.distributionType === 'repository'
      ? []
      : Array.isArray(exam.targetClassIds)
      ? Array.from(new Set(exam.targetClassIds.filter((cid) => typeof cid === 'string' && cid.trim())))
      : [];
  const normalizedDistributionType: 'classroom' | 'repository' =
    normalizedTargets.length > 0 && exam.distributionType !== 'repository' ? 'classroom' : 'repository';

  const sanitized = {
    ...exam,
    targetClassIds: normalizedTargets,
    distributionType: normalizedDistributionType,
    questions: (exam.questions || []).map((q, idx) => {
      const cleanQ: any = {
        id: q.id || `q_${idx + 1}_${Date.now()}`,
        part: q.part,
        questionNumber: q.questionNumber || idx + 1,
        prompt: q.prompt || '',
        points: typeof q.points === 'number' ? q.points : q.part === 'part_2_true_false' ? 1.0 : q.part === 'part_3_short_answer' ? 0.5 : q.part === 'part_4_essay' ? 2.0 : 0.25,
      };

      if (q.latex) cleanQ.latex = q.latex;
      if (q.explanation) cleanQ.explanation = q.explanation;
      if (q.pdfAttachmentName) cleanQ.pdfAttachmentName = q.pdfAttachmentName;
      if (q.topic) cleanQ.topic = q.topic;
      if (q.difficulty) cleanQ.difficulty = q.difficulty;
      if (q.grade) cleanQ.grade = q.grade;
      if (q.interactiveEmbed) cleanQ.interactiveEmbed = q.interactiveEmbed;

      // Bảo toàn ảnh cắt đề bài (hỗ trợ cả pdfAttachmentUrl và imageAttachment)
      const promptImg = q.pdfAttachmentUrl || q.imageAttachment;
      if (promptImg) {
        cleanQ.pdfAttachmentUrl = promptImg;
        cleanQ.imageAttachment = promptImg;
      }

      // Bảo toàn khối ảnh cắt đáp án (A-B-C-D hoặc a-b-c-d liền nhau)
      if (q.optionsAttachmentUrl) {
        cleanQ.optionsAttachmentUrl = q.optionsAttachmentUrl;
      }

      if (q.part === 'part_1_mcq') {
        cleanQ.options = (q.options || []).map((opt) => ({
          key: opt.key,
          text: opt.text || '',
          imageUrl: opt.imageUrl || undefined,
          latex: opt.latex || undefined,
        }));
        cleanQ.correctAnswer = q.correctAnswer || 'A';
      } else if (q.part === 'part_2_true_false') {
        cleanQ.items = (q.items || []).map((item) => ({
          id: item.id || `tf_${item.subKey}_${Date.now()}`,
          subKey: item.subKey,
          text: item.text || '',
          isCorrect: Boolean(item.isCorrect),
          imageUrl: item.imageUrl || undefined,
          latex: item.latex || undefined,
        }));
      } else if (q.part === 'part_3_short_answer') {
        cleanQ.correctAnswer = String(q.correctAnswer || '').trim().slice(0, 4);
      } else if (q.part === 'part_4_essay') {
        if (typeof q.sampleAnswer === 'string' && q.sampleAnswer.trim()) {
          cleanQ.sampleAnswer = q.sampleAnswer;
        }
      }

      return cleanQ;
    }),
  };

  return cleanForFirestore(sanitized);
}

/**
 * Chuẩn hóa bản ghi đề thi đã xuất bản để lưu vào mục riêng 'published_exams' trên Firebase
 */
function sanitizePublishedExamForFirestore(exam: any): any {
  const nowIso = new Date().toISOString();
  return cleanForFirestore({
    ...exam,
    examId: exam.id,
    questionsCount: Array.isArray(exam.questions) ? exam.questions.length : 0,
    status: 'published',
    publishedAt: exam.publishedAt || exam.createdAt || nowIso,
    updatedAt: nowIso,
  });
}

/**
 * Bảo vệ giới hạn 1MB của tài liệu Firestore: nếu còn chuỗi base64 quá lớn chưa convert được sang URL,
 * chỉ rút gọn trên bản ghi gửi lên Firestore (bản trên Server và localStorage vẫn giữ nguyên).
 */
function ensureFirestoreDocSizeSafe(examObj: any): any {
  try {
    const raw = JSON.stringify(examObj);
    if (raw.length <= 850_000) return examObj;

    const slimmed = {
      ...examObj,
      questions: Array.isArray(examObj.questions)
        ? examObj.questions.map((q: any) => {
            const copy = { ...q };
            if (typeof copy.pdfAttachmentUrl === 'string' && copy.pdfAttachmentUrl.startsWith('data:') && copy.pdfAttachmentUrl.length > 15_000) {
              delete copy.pdfAttachmentUrl;
            }
            if (typeof copy.imageAttachment === 'string' && copy.imageAttachment.startsWith('data:') && copy.imageAttachment.length > 15_000) {
              delete copy.imageAttachment;
            }
            if (typeof copy.optionsAttachmentUrl === 'string' && copy.optionsAttachmentUrl.startsWith('data:') && copy.optionsAttachmentUrl.length > 15_000) {
              delete copy.optionsAttachmentUrl;
            }
            if (Array.isArray(copy.options)) {
              copy.options = copy.options.map((opt: any) =>
                typeof opt?.imageUrl === 'string' && opt.imageUrl.startsWith('data:') && opt.imageUrl.length > 15_000
                  ? { ...opt, imageUrl: '' }
                  : opt
              );
            }
            if (Array.isArray(copy.items)) {
              copy.items = copy.items.map((item: any) =>
                typeof item?.imageUrl === 'string' && item.imageUrl.startsWith('data:') && item.imageUrl.length > 15_000
                  ? { ...item, imageUrl: '' }
                  : item
              );
            }
            return copy;
          })
        : [],
    };
    return cleanForFirestore(slimmed);
  } catch {
    return examObj;
  }
}

function examHasInlineImages(exam: Exam): boolean {
  if (!exam || !Array.isArray(exam.questions)) return false;
  return exam.questions.some((q: any) => {
    if (typeof q.pdfAttachmentUrl === 'string' && q.pdfAttachmentUrl.startsWith('data:image/')) return true;
    if (typeof q.imageAttachment === 'string' && q.imageAttachment.startsWith('data:image/')) return true;
    if (typeof q.optionsAttachmentUrl === 'string' && q.optionsAttachmentUrl.startsWith('data:image/')) return true;
    if (Array.isArray(q.options) && q.options.some((o: any) => typeof o?.imageUrl === 'string' && o.imageUrl.startsWith('data:image/'))) return true;
    if (Array.isArray(q.items) && q.items.some((i: any) => typeof i?.imageUrl === 'string' && i.imageUrl.startsWith('data:image/'))) return true;
    return false;
  });
}

function stripHeavyImagesForLocalStorage(exams: Exam[]): Exam[] {
  return exams.map((ex) => {
    if (!ex || !Array.isArray(ex.questions)) return ex;
    return {
      ...ex,
      questions: ex.questions.map((q: any) => {
        const copy = { ...q };
        if (typeof copy.pdfAttachmentUrl === 'string' && copy.pdfAttachmentUrl.startsWith('data:') && copy.pdfAttachmentUrl.length > 8_000) {
          delete copy.pdfAttachmentUrl;
        }
        if (typeof copy.imageAttachment === 'string' && copy.imageAttachment.startsWith('data:') && copy.imageAttachment.length > 8_000) {
          delete copy.imageAttachment;
        }
        if (typeof copy.optionsAttachmentUrl === 'string' && copy.optionsAttachmentUrl.startsWith('data:') && copy.optionsAttachmentUrl.length > 8_000) {
          delete copy.optionsAttachmentUrl;
        }
        if (Array.isArray(copy.options)) {
          copy.options = copy.options.map((opt: any) =>
            typeof opt?.imageUrl === 'string' && opt.imageUrl.startsWith('data:') && opt.imageUrl.length > 8_000
              ? { ...opt, imageUrl: '' }
              : opt
          );
        }
        if (Array.isArray(copy.items)) {
          copy.items = copy.items.map((it: any) =>
            typeof it?.imageUrl === 'string' && it.imageUrl.startsWith('data:') && it.imageUrl.length > 8_000
              ? { ...it, imageUrl: '' }
              : it
          );
        }
        return copy;
      }),
    };
  });
}

function writeExamsCacheSafe(exams: Exam[]) {
  try {
    if (typeof window === 'undefined') return;
    localStorage.setItem('math_liki_exams', JSON.stringify(stripHeavyImagesForLocalStorage(exams)));
  } catch {}
}

function saveExamToLocalStorageImmediate(exam: Exam) {
  try {
    if (typeof window === 'undefined') return;
    const raw = localStorage.getItem('math_liki_exams');
    const existingList: Exam[] = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(existingList) ? existingList : [];
    const nextList = [exam, ...safeList.filter((e) => e && e.id && e.id !== exam.id && !deletedExamIdsSet.has(e.id))];
    writeExamsCacheSafe(nextList);
  } catch {}
}

/**
 * Chuyển đổi toàn bộ ảnh cắt (base64 hoặc /api/files/...) sang lưu trữ đồng bộ trên cả Cloud Firestore (exam_images)
 * lẫn Máy chủ (/api/files/...) để mọi thiết bị (máy tính & điện thoại) đều hiển thị được ảnh.
 */
async function persistExamSnippets(exam: Exam): Promise<Exam> {
  if (!exam || !Array.isArray(exam.questions)) return exam;
  try {
    const res = await persistExamImagesEverywhere(exam);
    return res.exam;
  } catch (err) {
    console.warn('Lỗi khi tối ưu hóa ảnh cắt đề thi:', err);
    return exam;
  }
}

/**
 * Lưu 1 đề thi mới hoặc cập nhật đề thi (Đồng bộ Real-Time cả Firestore và Server)
 * Bảo đảm không bị mất đề khi F5 ngay lập tức sau khi tạo/xuất bản
 */
export async function dbSaveExam(exam: Exam): Promise<boolean> {
  if (!exam || !exam.id) return false;
  if (deletedExamIdsSet.has(exam.id)) return false;

  // 0. Ghi nhận ngay tức thì vào bộ nhớ + localStorage trước mọi tác vụ bất đồng bộ
  markExamRecentlySaved(exam.id);
  backfilledExamIds.add(exam.id);

  const initialClean = sanitizeExamForFirestore(exam);
  if (activeAccumulatorRef) {
    activeAccumulatorRef.exams = [
      initialClean,
      ...activeAccumulatorRef.exams.filter((e) => e.id !== initialClean.id && !deletedExamIdsSet.has(e.id)),
    ];
  }
  saveExamToLocalStorageImmediate(initialClean);

  // 1. Chuyển đổi và lưu trữ vĩnh viễn toàn bộ ảnh cắt đề thi lên Cloud Firestore (exam_images) & /api/files/...
  const hasInline = examHasInlineImages(exam);
  const needsImgSync = hasInline || examNeedsImageCloudSync(exam);
  const persistedExam = needsImgSync ? await persistExamSnippets(exam) : exam;

  // Nếu người dùng vừa bấm Xóa đề trong lúc ảnh đang tải lên -> HỦY lưu ngay, tuyệt đối không hồi sinh đề
  if (deletedExamIdsSet.has(exam.id)) return false;

  const cleanExam = sanitizeExamForFirestore(persistedExam);
  if (!cleanExam || !cleanExam.id) return false;

  markExamRecentlySaved(cleanExam.id);
  if (activeAccumulatorRef) {
    activeAccumulatorRef.exams = [
      cleanExam,
      ...activeAccumulatorRef.exams.filter((e) => e.id !== cleanExam.id && !deletedExamIdsSet.has(e.id)),
    ];
  }

  // 2. Cập nhật lại localStorage và UI state ngay bằng bản nhẹ đã gắn liên kết ảnh đám mây (?fsImg= / fsimg://)
  saveExamToLocalStorageImmediate(cleanExam);
  if (activeDispatchRef) {
    activeDispatchRef();
  }

  // 3. Lưu bản chính thức lên Server API (/api/db/exam/save)
  const serverPromise = fetch('/api/db/exam/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exam: cleanExam }),
  })
    .then((r) => {
      if (!r.ok) {
        console.warn('Server API /api/db/exam/save trả về mã lỗi:', r.status);
      }
      return r;
    })
    .catch((err) => {
      console.warn('Lỗi dbSaveExam Server API:', err);
      return null;
    });

  // 4. Đồng bộ lên Firestore Real-time Database (chỉ ghi 1 collection 'exams' để tránh nhân đôi dung lượng & lượt ghi)
  const firestoreExam = ensureFirestoreDocSizeSafe(cleanExam);
  let firestoreSaved = false;
  const firestorePromise = (async () => {
    try {
      if (deletedExamIdsSet.has(cleanExam.id)) return;
      await setDoc(doc(db, 'exams', cleanExam.id), firestoreExam, { merge: true });
      firestoreSaved = true;
    } catch (err) {
      console.error('Lỗi dbSaveExam Firestore:', err);
    }
  })();

  await Promise.allSettled([serverPromise, firestorePromise]);
  return firestoreSaved;
}

/**
 * Lưu riêng 1 đề thi vào mục 'published_exams' trên Firebase Firestore
 */
export async function dbSavePublishedExam(exam: Exam): Promise<boolean> {
  if (!exam || !exam.id || deletedExamIdsSet.has(exam.id)) return false;
  const persistedExam = await persistExamSnippets(exam);
  if (deletedExamIdsSet.has(exam.id)) return false;
  const cleanExam = sanitizeExamForFirestore(persistedExam);
  if (!cleanExam || !cleanExam.id) return false;
  const firestoreExam = ensureFirestoreDocSizeSafe(cleanExam);
  const publishedPayload = ensureFirestoreDocSizeSafe(sanitizePublishedExamForFirestore(firestoreExam));

  try {
    await setDoc(doc(db, 'published_exams', cleanExam.id), publishedPayload, { merge: true });
    return true;
  } catch (err) {
    console.warn('Lỗi dbSavePublishedExam Firestore:', err);
    return false;
  }
}

/**
 * Tải danh sách các đề đã được xuất bản từ mục 'published_exams' trên Firebase Firestore
 */
export async function dbFetchPublishedExams(): Promise<Exam[]> {
  try {
    const [delMetaSnap, snap] = await Promise.all([
      getDoc(doc(db, 'meta', 'deleted_exams')).catch(() => null),
      getDocs(collection(db, 'published_exams')),
    ]);
    if (delMetaSnap && delMetaSnap.exists()) {
      const ids = Array.isArray(delMetaSnap.data()?.ids) ? delMetaSnap.data()?.ids : [];
      let updatedDel = false;
      ids.forEach((id: unknown) => {
        if (typeof id === 'string' && id && !deletedExamIdsSet.has(id)) {
          deletedExamIdsSet.add(id);
          updatedDel = true;
        }
      });
      if (updatedDel) persistDeletedExamIds();
    }
    const list: Exam[] = [];
    snap.forEach((d) => {
      const data = d.data() as Exam;
      if (data && data.id && data.id !== 'exam_bgd_2025_01' && !deletedExamIdsSet.has(data.id)) {
        list.push(data);
      }
    });
    return list;
  } catch (err) {
    console.warn('Lỗi dbFetchPublishedExams Firestore:', err);
    return [];
  }
}

/**
 * Đảm bảo toàn bộ đề thi đã xuất bản trước đây cũng được đồng bộ vào mục 'published_exams' trên Firebase
 */
export async function dbSyncExistingExamsToPublished(): Promise<void> {
  try {
    const [examDocs, publishedDocs] = await Promise.all([
      getDocs(collection(db, 'exams')),
      getDocs(collection(db, 'published_exams')),
    ]);
    const existingPublishedMap = new Map<string, Exam>();
    publishedDocs.forEach((d) => {
      existingPublishedMap.set(d.id, d.data() as Exam);
    });

    const pendingWrites: Promise<void>[] = [];
    examDocs.forEach((d) => {
      const examData = d.data() as Exam;
      if (
        examData &&
        examData.id &&
        examData.id !== 'exam_bgd_2025_01' &&
        !deletedExamIdsSet.has(examData.id)
      ) {
        const existingPub = existingPublishedMap.get(examData.id);
        const shouldSync =
          !existingPub ||
          (!examNeedsImageCloudSync(examData) && examNeedsImageCloudSync(existingPub));
        if (shouldSync) {
          const merged = existingPub ? smartMergeExamPair(existingPub, examData) : examData;
          const cleanExam = ensureFirestoreDocSizeSafe(sanitizeExamForFirestore(merged));
          const publishedPayload = ensureFirestoreDocSizeSafe(sanitizePublishedExamForFirestore(cleanExam));
          pendingWrites.push(
            setDoc(doc(db, 'published_exams', examData.id), publishedPayload, { merge: true })
          );
        }
      }
    });

    if (pendingWrites.length > 0) {
      await Promise.allSettled(pendingWrites);
    }
  } catch (err) {
    console.warn('Lỗi đồng bộ đề đã xuất bản lên published_exams:', err);
  }
}

/**
 * Xóa 1 đề thi và TOÀN BỘ dữ liệu liên quan khỏi Firestore & Server
 * - Xóa bản ghi đề thi (exams)
 * - Xóa toàn bộ kết quả nộp bài thi (submissions) của học sinh
 * - Xóa toàn bộ nhật ký vi phạm (cheatLogs) liên quan
 * - Gỡ mã đề thi khỏi danh sách giao của tất cả các nhóm lớp
 */
export async function dbDeleteExam(examId: string): Promise<boolean> {
  if (!examId) return false;

  // Đánh dấu đã xóa để không bao giờ bị đồng bộ ngược lại từ cache cũ
  markExamDeletedLocally(examId);

  if (activeAccumulatorRef) {
    activeAccumulatorRef.exams = activeAccumulatorRef.exams.filter((e) => e.id !== examId);
    activeAccumulatorRef.submissions = activeAccumulatorRef.submissions.filter((s) => s.examId !== examId);
    activeAccumulatorRef.cheatLogs = activeAccumulatorRef.cheatLogs.filter((c) => c.examId !== examId);
    activeAccumulatorRef.classrooms = activeAccumulatorRef.classrooms.map((cls) => ({
      ...cls,
      assignedExamIds: (cls.assignedExamIds || []).filter((id) => id !== examId),
    }));
  }

  // 0. Xóa ngay khỏi localStorage (cả danh sách đề và assignedExamIds trong classrooms)
  try {
    const raw = localStorage.getItem('math_liki_exams');
    if (raw) {
      const existingList: Exam[] = JSON.parse(raw);
      const nextList = existingList.filter((e) => e.id !== examId);
      writeExamsCacheSafe(nextList);
    }
    const rawClasses = localStorage.getItem('math_liki_classrooms');
    if (rawClasses) {
      const existingClasses: Classroom[] = JSON.parse(rawClasses);
      const nextClasses = existingClasses.map((cls) => ({
        ...cls,
        assignedExamIds: (cls.assignedExamIds || []).filter((id) => id !== examId),
      }));
      localStorage.setItem('math_liki_classrooms', JSON.stringify(nextClasses));
    }
  } catch {}

  // 1. Gửi yêu cầu xóa tới Server API để dọn dẹp file data/database.json
  const serverPromise = fetch('/api/db/exam/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ examId }),
  }).catch((err) => {
    console.warn('Lỗi dbDeleteExam Server API:', err);
    return null;
  });

  // 2. Xóa triệt để trên Firestore Real-Time Database
  const firestorePromise = (async () => {
    try {
      // 2a. Xóa document đề thi ở cả 'exams', 'published_exams' và ảnh 'exam_images', đồng thời ghi nhận tombstone ở 'meta/deleted_exams'
      await Promise.allSettled([
        deleteDoc(doc(db, 'exams', examId)).catch((e) => console.warn('Lỗi xóa exam doc:', e)),
        deleteDoc(doc(db, 'published_exams', examId)).catch((e) => console.warn('Lỗi xóa published_exam doc:', e)),
        deleteExamImagesFromFirestore(examId).catch(() => {}),
        setDoc(
          doc(db, 'meta', 'deleted_exams'),
          { ids: arrayUnion(examId), updatedAt: new Date().toISOString() },
          { merge: true }
        ).catch(() => {}),
      ]);

      // 2b. Xóa toàn bộ bài nộp (submissions) của đề thi này
      try {
        const subsQuery = query(collection(db, 'submissions'), where('examId', '==', examId));
        const subsSnap = await getDocs(subsQuery);
        const subDeletes = subsSnap.docs.map((d) => deleteDoc(d.ref));
        await Promise.allSettled(subDeletes);
      } catch (subErr) {
        console.warn('Lỗi xóa submissions liên quan:', subErr);
      }

      // 2c. Xóa toàn bộ cheatLogs của đề thi này
      try {
        const cheatQuery = query(collection(db, 'cheatLogs'), where('examId', '==', examId));
        const cheatSnap = await getDocs(cheatQuery);
        const cheatDeletes = cheatSnap.docs.map((d) => deleteDoc(d.ref));
        await Promise.allSettled(cheatDeletes);
      } catch (cheatErr) {
        console.warn('Lỗi xóa cheatLogs liên quan:', cheatErr);
      }

      // 2d. Gỡ mã đề thi khỏi danh sách assignedExamIds của các nhóm lớp trên Firestore
      try {
        const classSnap = await getDocs(collection(db, 'classrooms'));
        const classUpdates = classSnap.docs
          .filter((d) => {
            const data = d.data();
            return Array.isArray(data.assignedExamIds) && data.assignedExamIds.includes(examId);
          })
          .map((d) => {
            const data = d.data();
            const nextAssigned = (data.assignedExamIds || []).filter((id: string) => id !== examId);
            return updateDoc(d.ref, { assignedExamIds: nextAssigned });
          });
        await Promise.allSettled(classUpdates);
      } catch (clsErr) {
        console.warn('Lỗi gỡ đề thi khỏi classrooms:', clsErr);
      }
    } catch (err) {
      console.warn('Lỗi dbDeleteExam Firestore tổng quát:', err);
    }
  })();

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Lưu danh sách đề thi đồng bộ lên Firestore & Server
 */
export async function dbSaveExams(exams: Exam[]): Promise<boolean> {
  if (!Array.isArray(exams)) return false;

  const filteredInput = exams.filter((e) => e && e.id && !deletedExamIdsSet.has(e.id));
  const persisted = await Promise.all(filteredInput.map(persistExamSnippets));
  const cleanExams = persisted.map(sanitizeExamForFirestore);
  cleanExams.forEach((ex) => {
    if (ex && ex.id) {
      markExamRecentlySaved(ex.id);
    }
  });

  if (activeAccumulatorRef) {
    activeAccumulatorRef.exams = cleanExams;
  }

  writeExamsCacheSafe(cleanExams);

  const serverPromise = fetch('/api/db/exams', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exams: cleanExams }),
  }).catch(() => null);

  const firestorePromise = (async () => {
    try {
      for (const ex of cleanExams) {
        if (ex && ex.id) {
          const firestoreExam = ensureFirestoreDocSizeSafe(ex);
          await setDoc(doc(db, 'exams', ex.id), firestoreExam, { merge: true });
        }
      }
    } catch (err) {
      console.warn('Lỗi dbSaveExams Firestore:', err);
    }
  })();

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Xóa SẠCH toàn bộ dữ liệu tất cả đề thi cũ trên toàn bộ hệ thống
 * - Xóa tất cả tài liệu trong Firestore collection 'exams'
 * - Xóa tất cả bài nộp trong Firestore collection 'submissions'
 * - Xóa tất cả nhật ký gian lận trong Firestore collection 'cheatLogs'
 * - Xóa assignedExamIds trong tất cả classrooms trên Firestore
 * - Gửi yêu cầu dọn dẹp file data/database.json qua /api/db/exams/purge-all
 * - Xóa toàn bộ bản nháp đề thi cũ trong localStorage
 */
export async function dbPurgeAllOldExams(): Promise<boolean> {
  if (activeAccumulatorRef) {
    activeAccumulatorRef.exams.forEach((e) => {
      if (e?.id) markExamDeletedLocally(e.id);
    });
    activeAccumulatorRef.exams = [];
  }
  try {
    localStorage.setItem('math_liki_exams', '[]');
  } catch {}

  // 1. Dọn dẹp máy chủ file data/database.json
  const serverPromise = fetch('/api/db/exams/purge-all', {
    method: 'POST',
    headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
  }).catch((err) => {
    console.warn('Lỗi dbPurgeAllOldExams Server API:', err);
    return null;
  });

  // 2. Dọn dẹp Firestore Real-time Database
  const firestorePromise = (async () => {
    try {
      // 2a. Xóa tất cả documents trong collection exams và published_exams
      const [examDocs, publishedExamDocs] = await Promise.all([
        getDocs(collection(db, 'exams')),
        getDocs(collection(db, 'published_exams')),
      ]);
      const purgedIds: string[] = [];
      examDocs.docs.forEach((d) => {
        purgedIds.push(d.id);
        markExamDeletedLocally(d.id);
      });
      publishedExamDocs.docs.forEach((d) => {
        purgedIds.push(d.id);
        markExamDeletedLocally(d.id);
      });

      await Promise.allSettled([
        ...examDocs.docs.map((d) => deleteDoc(d.ref)),
        ...publishedExamDocs.docs.map((d) => deleteDoc(d.ref)),
      ]);

      // Xóa cụ thể ID đề mẫu cũ nếu còn sót
      await Promise.allSettled([
        deleteDoc(doc(db, 'exams', 'exam_bgd_2025_01')),
        deleteDoc(doc(db, 'published_exams', 'exam_bgd_2025_01')),
      ]);

      if (purgedIds.length > 0) {
        await setDoc(
          doc(db, 'meta', 'deleted_exams'),
          { ids: arrayUnion(...purgedIds.slice(-200)), updatedAt: new Date().toISOString() },
          { merge: true }
        ).catch(() => {});
      }

      // 2b. Xóa tất cả submissions
      const subDocs = await getDocs(collection(db, 'submissions'));
      await Promise.allSettled(subDocs.docs.map((d) => deleteDoc(d.ref)));

      // 2c. Xóa tất cả cheatLogs
      const cheatDocs = await getDocs(collection(db, 'cheatLogs'));
      await Promise.allSettled(cheatDocs.docs.map((d) => deleteDoc(d.ref)));

      // 2d. Xóa assignedExamIds trong tất cả classrooms
      const classDocs = await getDocs(collection(db, 'classrooms'));
      const updatePromises = classDocs.docs.map((d) => {
        const cdata = d.data();
        if (cdata.assignedExamIds && cdata.assignedExamIds.length > 0) {
          return updateDoc(d.ref, { assignedExamIds: [] });
        }
        return Promise.resolve();
      });
      await Promise.allSettled(updatePromises);
    } catch (err) {
      console.warn('Lỗi dbPurgeAllOldExams Firestore:', err);
    }
  })();

  // 3. Dọn dẹp cache / draft localStorage
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('math_draft_') || key.includes('exam_bgd'))) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    }
  } catch {}

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

export async function ensureOldExamsPurged() {
  // Không tự động xóa đề nữa để giữ nguyên đề thi giáo viên đã đăng và giao vào nhóm lớp
  return;
}

/**
 * Lưu tin nhắn chat trong nhóm lớp (Đồng bộ tức thời Real-time cả Firestore và Server)
 */
export async function dbSaveMessage(classId: string, message: ClassroomChatMessage): Promise<boolean> {
  if (message?.id) {
    deletedMessageIdsSet.delete(message.id);
  }
  const payload = cleanForFirestore({
    ...message,
    classId,
    content: message.content || '',
    senderAvatar: message.senderAvatar || '',
    imageUrl: message.imageUrl || '',
    mentions: Array.isArray(message.mentions) ? message.mentions : [],
    reactions: Array.isArray(message.reactions) ? message.reactions : [],
    timestamp: message.timestamp || new Date().toISOString(),
  });

  // 1. Lưu lên Firestore Real-time để đẩy ngay lập tức cho các máy khác đang mở app
  const firestorePromise = setDoc(doc(db, 'messages', message.id), payload, { merge: true })
    .catch((err) => {
      console.warn('Lỗi dbSaveMessage Firestore:', err);
      return null;
    });

  // 2. Đồng thời lưu vào Server Express API (data/database.json) để dự phòng mọi thiết bị
  const serverPromise = fetch('/api/db/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classId, message: payload }),
  }).catch((err) => {
    console.warn('Lỗi dbSaveMessage Server API:', err);
    return null;
  });

  await Promise.allSettled([firestorePromise, serverPromise]);
  return true;
}

/**
 * Thả / Hủy tương tác biểu cảm Emoji trên tin nhắn chat (Đồng bộ Real-time mọi máy)
 */
export async function dbToggleMessageReaction(
  classId: string,
  messageId: string,
  emoji: string,
  userId: string
): Promise<boolean> {
  // 1. Cập nhật Server API ngay lập tức
  const serverPromise = fetch('/api/db/message/reaction', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classId, messageId, emoji, userId }),
  }).catch(() => null);

  // 2. Cập nhật Firestore Real-time
  const firestorePromise = (async () => {
    try {
      const msgRef = doc(db, 'messages', messageId);
      const snap = await getDoc(msgRef);
      if (!snap.exists()) return;
      const msgData = snap.data() as ClassroomChatMessage;
      const reactions = msgData.reactions || [];
      const existing = reactions.find((r) => r.emoji === emoji);
      let nextReactions;
      if (existing) {
        if (existing.userIds.includes(userId)) {
          const nextUsers = existing.userIds.filter((uid) => uid !== userId);
          if (nextUsers.length === 0) {
            nextReactions = reactions.filter((r) => r.emoji !== emoji);
          } else {
            nextReactions = reactions.map((r) =>
              r.emoji === emoji ? { ...r, count: nextUsers.length, userIds: nextUsers } : r
            );
          }
        } else {
          nextReactions = reactions.map((r) =>
            r.emoji === emoji ? { ...r, count: r.count + 1, userIds: [...r.userIds, userId] } : r
          );
        }
      } else {
        nextReactions = [...reactions, { emoji, count: 1, userIds: [userId] }];
      }
      await updateDoc(msgRef, { reactions: cleanForFirestore(nextReactions) });
    } catch (err) {
      console.warn('Lỗi dbToggleMessageReaction Firestore:', err);
    }
  })();

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Xóa tin nhắn chat khỏi Firestore & Server API
 */
export async function dbDeleteMessage(classId: string, messageId: string): Promise<boolean> {
  if (messageId) {
    deletedMessageIdsSet.add(messageId);
    if (activeAccumulatorRef && activeAccumulatorRef.classroomMessages?.[classId]) {
      activeAccumulatorRef.classroomMessages = {
        ...activeAccumulatorRef.classroomMessages,
        [classId]: activeAccumulatorRef.classroomMessages[classId].filter((m) => m.id !== messageId),
      };
    }
  }
  const firestorePromise = deleteDoc(doc(db, 'messages', messageId)).catch(() => null);
  const serverPromise = fetch('/api/db/message/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classId, messageId }),
  }).catch(() => null);

  await Promise.allSettled([firestorePromise, serverPromise]);
  return true;
}

/**
 * Tải danh sách tin nhắn của 1 lớp học từ Server / Firestore (On-demand)
 */
export async function dbFetchClassMessages(classId: string): Promise<ClassroomChatMessage[]> {
  const resultMessages = new Map<string, ClassroomChatMessage>();

  // 1. Truy vấn từ Firestore theo classId
  try {
    const q = query(collection(db, 'messages'), where('classId', '==', classId));
    const snap = await getDocs(q);
    snap.forEach((d) => {
      const msg = d.data() as ClassroomChatMessage;
      if (msg && msg.id) {
        resultMessages.set(msg.id, msg);
      }
    });
  } catch (err) {
    console.warn('[dbFetchClassMessages] Lỗi truy vấn Firestore:', err);
  }

  // 2. Truy vấn từ Server API
  try {
    const res = await fetch(`/api/db/messages?classId=${encodeURIComponent(classId)}`, {
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (res.ok) {
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        json.data.forEach((m: ClassroomChatMessage) => {
          if (m && m.id) {
            resultMessages.set(m.id, m);
          }
        });
      }
    }
  } catch {}

  return Array.from(resultMessages.values()).sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
}

let connectionTested = false;
async function testConnection() {
  if (!ENABLE_CLIENT_FIRESTORE_LISTENERS || connectionTested || isFirestoreQuotaCoolingDown()) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExhausted('testConnection');
      return;
    }
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

function mergeAdminBroadcastLists(
  existingList: AdminBroadcastMessage[],
  incomingList: AdminBroadcastMessage[]
): AdminBroadcastMessage[] {
  const map = new Map<string, AdminBroadcastMessage>();
  existingList.forEach((b) => {
    if (b && b.id && !deletedBroadcastIdsSet.has(b.id)) {
      const category = resolveBroadcastCategory(b);
      map.set(b.id, {
        ...b,
        category,
        priority: category === 'urgent' || b.priority === 'important' ? 'important' : 'normal',
        targetAudience:
          b.targetAudience === 'teacher' || b.targetAudience === 'student' ? b.targetAudience : 'all',
        isPinned: Boolean(b.isPinned),
        pinnedAt: b.isPinned ? b.pinnedAt || b.createdAt : undefined,
        deletedByUserIds: Array.isArray(b.deletedByUserIds) ? b.deletedByUserIds : [],
      });
    }
  });
  incomingList.forEach((b) => {
    if (!b || !b.id || deletedBroadcastIdsSet.has(b.id)) return;
    const prev = map.get(b.id);
    const mergedDeletedSet = new Set<string>([
      ...(prev?.deletedByUserIds || []).map((id) => String(id).trim().toLowerCase()).filter(Boolean),
      ...(Array.isArray(b.deletedByUserIds) ? b.deletedByUserIds : []).map((id) => String(id).trim().toLowerCase()).filter(Boolean),
    ]);
    const resolvedTarget =
      b.targetAudience === 'teacher' || b.targetAudience === 'student'
        ? b.targetAudience
        : prev?.targetAudience === 'teacher' || prev?.targetAudience === 'student'
        ? prev.targetAudience
        : 'all';
    const resolvedCategory = resolveBroadcastCategory(b.category ? b : prev || b);
    const resolvedPinned = typeof b.isPinned === 'boolean' ? b.isPinned : Boolean(prev?.isPinned);
    const resolvedPinnedAt = resolvedPinned ? b.pinnedAt || prev?.pinnedAt || b.createdAt : undefined;
    map.set(b.id, {
      ...prev,
      ...b,
      category: resolvedCategory,
      priority: resolvedCategory === 'urgent' || b.priority === 'important' ? 'important' : 'normal',
      targetAudience: resolvedTarget,
      isPinned: resolvedPinned,
      pinnedAt: resolvedPinnedAt,
      deletedByUserIds: Array.from(mergedDeletedSet),
    });
  });
  return sortAdminBroadcasts(Array.from(map.values()));
}

/**
 * Admin gửi thông báo tin nhắn đến các tài khoản trên hệ thống
 */
export async function dbSendAdminBroadcast(broadcast: AdminBroadcastMessage): Promise<boolean> {
  const category = resolveBroadcastCategory(broadcast);
  const isPinned = Boolean(broadcast.isPinned);
  const createdAt = broadcast.createdAt || new Date().toISOString();
  const payload = cleanForFirestore({
    ...broadcast,
    category,
    priority: category === 'urgent' || broadcast.priority === 'important' ? 'important' : 'normal',
    targetAudience:
      broadcast.targetAudience === 'teacher' || broadcast.targetAudience === 'student'
        ? broadcast.targetAudience
        : 'all',
    isPinned,
    pinnedAt: isPinned ? broadcast.pinnedAt || createdAt : undefined,
    deletedByUserIds: Array.isArray(broadcast.deletedByUserIds) ? broadcast.deletedByUserIds : [],
    createdAt,
  });

  if (deletedBroadcastIdsSet.delete(broadcast.id)) {
    persistDeletedBroadcastIds();
  }

  if (activeAccumulatorRef) {
    activeAccumulatorRef.adminBroadcasts = mergeAdminBroadcastLists(
      activeAccumulatorRef.adminBroadcasts || [],
      [payload]
    );
    try {
      localStorage.setItem(ADMIN_BROADCASTS_CACHE_KEY, JSON.stringify(activeAccumulatorRef.adminBroadcasts));
    } catch {}
    activeDispatchRef?.();
  }

  const firestorePromise = setDoc(doc(db, 'admin_broadcasts', broadcast.id), payload, { merge: true }).catch((err) => {
    try {
      handleFirestoreError(err, OperationType.WRITE, `admin_broadcasts/${broadcast.id}`);
    } catch (wrapped) {
      console.warn('Lỗi dbSendAdminBroadcast Firestore:', wrapped);
    }
    return null;
  });

  const serverPromise = fetch('/api/db/broadcasts/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ broadcast: payload }),
  }).catch((err) => {
    console.warn('Lỗi dbSendAdminBroadcast Server API:', err);
    return null;
  });

  await Promise.allSettled([firestorePromise, serverPromise]);
  return true;
}

/**
 * Admin ghim / bỏ ghim thông báo chung (Tin ghim luôn lên đầu và người dùng không thể tự xóa)
 */
export async function dbTogglePinAdminBroadcast(broadcastId: string, isPinned: boolean): Promise<boolean> {
  if (!broadcastId) return false;
  const pinnedAt = isPinned ? new Date().toISOString() : '';

  if (activeAccumulatorRef && Array.isArray(activeAccumulatorRef.adminBroadcasts)) {
    const updated = activeAccumulatorRef.adminBroadcasts.map((b) =>
      b.id === broadcastId
        ? {
            ...b,
            isPinned,
            pinnedAt: isPinned ? pinnedAt : undefined,
          }
        : b
    );
    activeAccumulatorRef.adminBroadcasts = sortAdminBroadcasts(updated);
    try {
      localStorage.setItem(ADMIN_BROADCASTS_CACHE_KEY, JSON.stringify(activeAccumulatorRef.adminBroadcasts));
    } catch {}
    activeDispatchRef?.();
  }

  const firestorePromise = (async () => {
    const ref = doc(db, 'admin_broadcasts', broadcastId);
    const patch = { isPinned, pinnedAt };
    try {
      await updateDoc(ref, patch);
    } catch {
      try {
        await setDoc(ref, patch, { merge: true });
      } catch (innerErr) {
        try {
          handleFirestoreError(innerErr, OperationType.UPDATE, `admin_broadcasts/${broadcastId}`);
        } catch (wrapped) {
          console.warn('Lỗi dbTogglePinAdminBroadcast Firestore:', wrapped);
        }
      }
    }
  })();

  const serverPromise = fetch('/api/db/broadcasts/pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ broadcastId, isPinned }),
  }).catch((err) => {
    console.warn('Lỗi dbTogglePinAdminBroadcast Server API:', err);
    return null;
  });

  await Promise.allSettled([firestorePromise, serverPromise]);
  return true;
}

/**
 * Người dùng xóa vĩnh viễn thông báo khỏi tài khoản của riêng mình (không áp dụng cho tin đã ghim)
 */
export async function dbDismissBroadcastForUser(broadcastId: string, userId: string): Promise<boolean> {
  const normUserId = (userId || '').trim().toLowerCase();
  if (!broadcastId || !normUserId) return false;

  const currentTarget = activeAccumulatorRef?.adminBroadcasts?.find((b) => b.id === broadcastId);
  if (currentTarget?.isPinned) {
    return false;
  }

  markBroadcastDismissedLocally(normUserId, broadcastId);

  if (activeAccumulatorRef && Array.isArray(activeAccumulatorRef.adminBroadcasts)) {
    activeAccumulatorRef.adminBroadcasts = activeAccumulatorRef.adminBroadcasts.map((b) => {
      if (b.id === broadcastId) {
        const nextSet = new Set(
          (b.deletedByUserIds || []).map((id) => String(id).trim().toLowerCase()).filter(Boolean)
        );
        nextSet.add(normUserId);
        return { ...b, deletedByUserIds: Array.from(nextSet) };
      }
      return b;
    });
    try {
      localStorage.setItem(ADMIN_BROADCASTS_CACHE_KEY, JSON.stringify(activeAccumulatorRef.adminBroadcasts));
    } catch {}
    activeDispatchRef?.();
  }

  const firestorePromise = (async () => {
    const ref = doc(db, 'admin_broadcasts', broadcastId);
    try {
      await updateDoc(ref, {
        deletedByUserIds: arrayUnion(normUserId),
      });
    } catch (err) {
      try {
        await setDoc(ref, { deletedByUserIds: arrayUnion(normUserId) }, { merge: true });
      } catch (innerErr) {
        try {
          handleFirestoreError(innerErr, OperationType.UPDATE, `admin_broadcasts/${broadcastId}`);
        } catch (wrapped) {
          console.warn('Lỗi dbDismissBroadcastForUser Firestore:', wrapped);
        }
      }
    }
  })();

  const serverPromise = fetch('/api/db/broadcasts/dismiss', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ broadcastId, userId: normUserId }),
  }).catch((err) => {
    console.warn('Lỗi dbDismissBroadcastForUser Server API:', err);
    return null;
  });

  await Promise.allSettled([firestorePromise, serverPromise]);
  return true;
}

/**
 * Admin thu hồi / xóa vĩnh viễn một thông báo khỏi toàn hệ thống
 */
export async function dbDeleteAdminBroadcastGlobally(broadcastId: string): Promise<boolean> {
  if (!broadcastId) return false;
  deletedBroadcastIdsSet.add(broadcastId);
  persistDeletedBroadcastIds();

  if (activeAccumulatorRef && Array.isArray(activeAccumulatorRef.adminBroadcasts)) {
    activeAccumulatorRef.adminBroadcasts = activeAccumulatorRef.adminBroadcasts.filter((b) => b.id !== broadcastId);
    try {
      localStorage.setItem(ADMIN_BROADCASTS_CACHE_KEY, JSON.stringify(activeAccumulatorRef.adminBroadcasts));
    } catch {}
    activeDispatchRef?.();
  }

  const firestorePromise = deleteDoc(doc(db, 'admin_broadcasts', broadcastId)).catch((err) => {
    try {
      handleFirestoreError(err, OperationType.DELETE, `admin_broadcasts/${broadcastId}`);
    } catch (wrapped) {
      console.warn('Lỗi dbDeleteAdminBroadcastGlobally Firestore:', wrapped);
    }
    return null;
  });

  const serverPromise = fetch('/api/db/broadcasts/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ broadcastId }),
  }).catch((err) => {
    console.warn('Lỗi dbDeleteAdminBroadcastGlobally Server API:', err);
    return null;
  });

  await Promise.allSettled([firestorePromise, serverPromise]);
  return true;
}

// =========================================================================
// THÔNG BÁO CÁ NHÂN ĐỘC LẬP THEO TỪNG TÀI KHOẢN (PER-USER NOTIFICATIONS)
// =========================================================================
const USER_NOTIF_CACHE_PREFIX = 'math_nbk_notifications_';
const USER_NOTIF_DELETED_PREFIX = 'math_nbk_deleted_notifs_';
const MAX_USER_NOTIFICATIONS = 60;

function normalizeNotifOwnerId(userId: string): string {
  return (userId || '').trim().toLowerCase();
}

function buildUserNotifDocId(userId: string, notifId: string): string {
  const safeUser = normalizeNotifOwnerId(userId).replace(/[^a-z0-9_-]/g, '_') || 'user';
  const safeNotif = String(notifId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safeUser}__${safeNotif}`.slice(0, 128);
}

function sortAndTrimUserNotifications(list: PushNotificationItem[]): PushNotificationItem[] {
  const map = new Map<string, PushNotificationItem>();
  list.forEach((item) => {
    if (!item || !item.id) return;
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
    } else {
      map.set(item.id, {
        ...prev,
        ...item,
        isRead: Boolean(prev.isRead || item.isRead),
      });
    }
  });
  return Array.from(map.values())
    .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
    .slice(0, MAX_USER_NOTIFICATIONS);
}

export function getDeletedUserNotificationIds(userId: string): Set<string> {
  const uid = normalizeNotifOwnerId(userId);
  if (!uid || typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(`${USER_NOTIF_DELETED_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((id): id is string => typeof id === 'string'));
    }
  } catch {}
  return new Set();
}

export function markUserNotificationsDeletedLocally(userId: string, notifIds: string[]): void {
  const uid = normalizeNotifOwnerId(userId);
  if (!uid || !Array.isArray(notifIds) || notifIds.length === 0 || typeof window === 'undefined') return;
  try {
    const current = getDeletedUserNotificationIds(uid);
    notifIds.forEach((id) => {
      if (id) current.add(id);
    });
    localStorage.setItem(`${USER_NOTIF_DELETED_PREFIX}${uid}`, JSON.stringify(Array.from(current).slice(-400)));
  } catch {}
}

export function getLocalUserNotifications(userId: string): PushNotificationItem[] {
  const uid = normalizeNotifOwnerId(userId);
  if (!uid || typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${USER_NOTIF_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const deleted = getDeletedUserNotificationIds(uid);
    return sortAndTrimUserNotifications(
      parsed.filter(
        (n): n is PushNotificationItem =>
          Boolean(n && n.id && !deleted.has(n.id) && (!n.userId || normalizeNotifOwnerId(n.userId) === uid))
      )
    );
  } catch {
    return [];
  }
}

export function saveLocalUserNotifications(userId: string, items: PushNotificationItem[]): void {
  const uid = normalizeNotifOwnerId(userId);
  if (!uid || typeof window === 'undefined') return;
  try {
    const deleted = getDeletedUserNotificationIds(uid);
    const clean = sortAndTrimUserNotifications(
      items
        .filter((n) => n && n.id && !deleted.has(n.id) && (!n.userId || normalizeNotifOwnerId(n.userId) === uid))
        .map((n) => ({ ...n, userId: uid }))
    );
    localStorage.setItem(`${USER_NOTIF_CACHE_PREFIX}${uid}`, JSON.stringify(clean));
  } catch {}
}

export function subscribeUserNotifications(
  userId: string,
  onUpdate: (items: PushNotificationItem[]) => void
): () => void {
  const uid = normalizeNotifOwnerId(userId);
  if (!uid) {
    onUpdate([]);
    return () => {};
  }

  let disposed = false;
  let firestoreItems: PushNotificationItem[] = [];
  let serverItems: PushNotificationItem[] = [];

  const emitMerged = () => {
    if (disposed) return;
    const deleted = getDeletedUserNotificationIds(uid);
    const localItems = getLocalUserNotifications(uid);
    const combined = sortAndTrimUserNotifications(
      [...localItems, ...firestoreItems, ...serverItems].filter(
        (n) => n && n.id && !deleted.has(n.id) && (!n.userId || normalizeNotifOwnerId(n.userId) === uid)
      )
    ).map((n) => ({ ...n, userId: uid }));
    saveLocalUserNotifications(uid, combined);
    onUpdate(combined);
  };

  // Nạp từ Server API làm lớp dự phòng đa thiết bị (0 lượt đọc Firestore)
  const pollServerNotifications = () => {
    if (disposed) return;
    fetch(`/api/db/notifications?userId=${encodeURIComponent(uid)}`, {
      headers: { 'Cache-Control': 'no-cache' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (disposed || !json?.success) return;
        if (Array.isArray(json.deletedIds) && json.deletedIds.length > 0) {
          markUserNotificationsDeletedLocally(uid, json.deletedIds);
        }
        if (Array.isArray(json.data)) {
          serverItems = json.data;
          emitMerged();
        }
      })
      .catch(() => {});
  };
  pollServerNotifications();

  if (!ENABLE_CLIENT_FIRESTORE_LISTENERS || isFirestoreQuotaCoolingDown()) {
    const notifTimer = window.setInterval(pollServerNotifications, 30_000);
    return () => {
      disposed = true;
      window.clearInterval(notifTimer);
    };
  }

  const q = query(
    collection(db, 'user_notifications'),
    where('userId', '==', uid),
    limit(MAX_USER_NOTIFICATIONS)
  );

  let unsub: (() => void) | null = null;
  unsub = onSnapshot(
    q,
    (snapshot) => {
      const next: PushNotificationItem[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data() as PushNotificationItem;
        if (raw && raw.id && normalizeNotifOwnerId(raw.userId || '') === uid) {
          next.push(raw);
        }
      });
      firestoreItems = next;
      emitMerged();
    },
    (err) => {
      if (isFirestoreQuotaError(err)) {
        markFirestoreQuotaExhausted('user_notifications');
        unsub?.();
        unsub = null;
        return;
      }
      try {
        handleFirestoreError(err, OperationType.LIST, 'user_notifications');
      } catch (wrapped) {
        console.warn('Lỗi Firestore user_notifications onSnapshot:', wrapped);
      }
    }
  );

  return () => {
    disposed = true;
    unsub?.();
  };
}

export async function dbSaveUserNotification(
  userId: string,
  notif: PushNotificationItem
): Promise<boolean> {
  const uid = normalizeNotifOwnerId(userId || notif.userId || '');
  if (!uid || !notif?.id) return false;

  const deleted = getDeletedUserNotificationIds(uid);
  if (deleted.has(notif.id)) return true;

  const docId = buildUserNotifDocId(uid, notif.id);
  const payload = cleanForFirestore({
    id: String(notif.id).slice(0, 128),
    userId: uid.slice(0, 128),
    title: String(notif.title || '').slice(0, 300),
    message: String(notif.message || '').slice(0, 1500),
    type: notif.type || 'system',
    timestamp: notif.timestamp || new Date().toISOString(),
    isRead: Boolean(notif.isRead),
    targetTab: notif.targetTab,
    targetClassId: notif.targetClassId,
    lessonId: notif.lessonId,
    examId: notif.examId,
    actionLabel: notif.actionLabel,
    score: typeof notif.score === 'number' && Number.isFinite(notif.score) ? notif.score : undefined,
  });

  const firestorePromise = setDoc(doc(db, 'user_notifications', docId), payload, { merge: true }).catch((err) => {
    try {
      handleFirestoreError(err, OperationType.WRITE, `user_notifications/${docId}`);
    } catch (wrapped) {
      console.warn('Lỗi dbSaveUserNotification Firestore:', wrapped);
    }
    return null;
  });

  const serverPromise = fetch('/api/db/notifications/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: uid, notification: payload }),
  }).catch(() => null);

  await Promise.allSettled([firestorePromise, serverPromise]);
  return true;
}

export async function dbMarkUserNotificationsRead(
  userId: string,
  notifIds: string[] | 'all',
  currentList: PushNotificationItem[] = []
): Promise<boolean> {
  const uid = normalizeNotifOwnerId(userId);
  if (!uid) return false;

  const targetIds =
    notifIds === 'all'
      ? currentList.filter((n) => n && n.id && !n.isRead).map((n) => n.id)
      : Array.from(new Set(notifIds.filter(Boolean)));

  if (targetIds.length === 0) return true;

  const firestorePromise = (async () => {
    try {
      const batch = writeBatch(db);
      targetIds.forEach((nid) => {
        const docId = buildUserNotifDocId(uid, nid);
        const existing = currentList.find((n) => n.id === nid);
        if (existing) {
          batch.set(
            doc(db, 'user_notifications', docId),
            cleanForFirestore({
              id: String(existing.id).slice(0, 128),
              userId: uid.slice(0, 128),
              title: String(existing.title || '').slice(0, 300),
              message: String(existing.message || '').slice(0, 1500),
              type: existing.type || 'system',
              timestamp: existing.timestamp || new Date().toISOString(),
              isRead: true,
              targetTab: existing.targetTab,
              targetClassId: existing.targetClassId,
              lessonId: existing.lessonId,
              examId: existing.examId,
              actionLabel: existing.actionLabel,
              score: typeof existing.score === 'number' && Number.isFinite(existing.score) ? existing.score : undefined,
            }),
            { merge: true }
          );
        } else {
          batch.update(doc(db, 'user_notifications', docId), { isRead: true });
        }
      });
      await batch.commit();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `user_notifications/${uid}`);
      } catch (wrapped) {
        console.warn('Lỗi dbMarkUserNotificationsRead Firestore:', wrapped);
      }
    }
  })();

  const serverPromise = fetch('/api/db/notifications/mark-read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: uid, notificationIds: notifIds }),
  }).catch(() => null);

  await Promise.allSettled([firestorePromise, serverPromise]);
  return true;
}

export async function dbDeleteUserNotifications(
  userId: string,
  notifIds: string[] | 'all',
  currentList: PushNotificationItem[] = []
): Promise<boolean> {
  const uid = normalizeNotifOwnerId(userId);
  if (!uid) return false;

  const targetIds =
    notifIds === 'all'
      ? currentList.map((n) => n.id).filter(Boolean)
      : Array.from(new Set(notifIds.filter(Boolean)));

  markUserNotificationsDeletedLocally(uid, targetIds);

  const remaining =
    notifIds === 'all' ? [] : currentList.filter((n) => n && !targetIds.includes(n.id));
  saveLocalUserNotifications(uid, remaining);

  const firestorePromise = (async () => {
    try {
      const idsToDelete = new Set<string>(targetIds);
      if (notifIds === 'all') {
        const snap = await getDocs(
          query(collection(db, 'user_notifications'), where('userId', '==', uid), limit(MAX_USER_NOTIFICATIONS))
        );
        snap.forEach((d) => {
          const raw = d.data() as PushNotificationItem;
          if (raw?.id) idsToDelete.add(raw.id);
        });
      }
      if (idsToDelete.size === 0) return;
      const batch = writeBatch(db);
      Array.from(idsToDelete).forEach((nid) => {
        const docId = buildUserNotifDocId(uid, nid);
        batch.delete(doc(db, 'user_notifications', docId));
      });
      await batch.commit();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `user_notifications/${uid}`);
      } catch (wrapped) {
        console.warn('Lỗi dbDeleteUserNotifications Firestore:', wrapped);
      }
    }
  })();

  const serverPromise = fetch('/api/db/notifications/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: uid, notificationIds: notifIds }),
  }).catch(() => null);

  await Promise.allSettled([firestorePromise, serverPromise]);
  return true;
}

function smartMergeExamPair(localExam: Exam, remoteExam: Exam): Exam {
  if (!localExam) return remoteExam;
  if (!remoteExam) return localExam;

  const preferLocalMeta = isExamRecentlySaved(localExam.id);
  const baseQuestions = Array.isArray(remoteExam.questions) && remoteExam.questions.length > 0
    ? remoteExam.questions
    : localExam.questions || [];
  const otherQuestions = Array.isArray(localExam.questions) ? localExam.questions : [];

  const mergedQuestions = baseQuestions.map((rq) => {
    const lq = otherQuestions.find((q) => q.id === rq.id || q.questionNumber === rq.questionNumber);
    if (!lq) return rq;
    const primary = preferLocalMeta ? lq : rq;
    const secondary = preferLocalMeta ? rq : lq;
    return {
      ...secondary,
      ...primary,
      pdfAttachmentUrl: pickPreferredImageUrl(primary.pdfAttachmentUrl, secondary.pdfAttachmentUrl),
      imageAttachment:
        pickPreferredImageUrl(primary.imageAttachment, secondary.imageAttachment) ||
        pickPreferredImageUrl(primary.pdfAttachmentUrl, secondary.pdfAttachmentUrl),
      optionsAttachmentUrl: pickPreferredImageUrl(primary.optionsAttachmentUrl, secondary.optionsAttachmentUrl),
      options:
        primary.part === 'part_1_mcq' && Array.isArray((primary as any).options)
          ? (primary as any).options.map((popt: any) => {
              const sopt =
                secondary.part === 'part_1_mcq' && Array.isArray((secondary as any).options)
                  ? (secondary as any).options.find((o: any) => o.key === popt.key)
                  : null;
              return {
                ...popt,
                imageUrl: pickPreferredImageUrl(popt.imageUrl, sopt?.imageUrl),
              };
            })
          : (primary as any).options,
      items:
        primary.part === 'part_2_true_false' && Array.isArray((primary as any).items)
          ? (primary as any).items.map((pitem: any) => {
              const sitem =
                secondary.part === 'part_2_true_false' && Array.isArray((secondary as any).items)
                  ? (secondary as any).items.find((i: any) => i.subKey === pitem.subKey)
                  : null;
              return {
                ...pitem,
                imageUrl: pickPreferredImageUrl(pitem.imageUrl, sitem?.imageUrl),
              };
            })
          : (primary as any).items,
    };
  });

  return preferLocalMeta
    ? {
        ...remoteExam,
        ...localExam,
        questions: mergedQuestions,
      }
    : {
        ...localExam,
        ...remoteExam,
        questions: mergedQuestions,
      };
}

function mergeNonDeletedExams(existingExams: Exam[], incomingExams: Exam[]): Exam[] {
  const examMap = new Map<string, Exam>();

  existingExams.forEach((ex) => {
    if (ex && ex.id && ex.id !== 'exam_bgd_2025_01' && !deletedExamIdsSet.has(ex.id)) {
      examMap.set(ex.id, ex);
    }
  });

  incomingExams.forEach((remoteExam) => {
    if (!remoteExam || !remoteExam.id || remoteExam.id === 'exam_bgd_2025_01' || deletedExamIdsSet.has(remoteExam.id)) {
      return;
    }
    const localExam = examMap.get(remoteExam.id);
    if (localExam) {
      examMap.set(remoteExam.id, smartMergeExamPair(localExam, remoteExam));
    } else {
      examMap.set(remoteExam.id, remoteExam);
    }
  });

  return Array.from(examMap.values()).sort(compareExamsByTitle);
}

/**
 * Lưu / thêm mới danh sách câu hỏi vào Ngân hàng câu hỏi
 */
export async function dbSaveQuestionBankItems(items: QuestionBankItem[]): Promise<boolean> {
  const valid = items.filter((it) => it && it.id).map((it) => cleanForFirestore(it));
  if (valid.length === 0) return true;

  if (activeAccumulatorRef) {
    const map = new Map<string, QuestionBankItem>();
    (activeAccumulatorRef.questionBank || []).forEach((it) => map.set(it.id, it));
    valid.forEach((it) => map.set(it.id, it));
    activeAccumulatorRef.questionBank = Array.from(map.values());
    activeDispatchRef?.();
  }

  const serverPromise = fetch('/api/db/question-bank/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: valid }),
  }).catch(() => null);

  const firestorePromise = Promise.allSettled(
    valid.map((it) => setDoc(doc(db, 'question_bank', it.id), it, { merge: true }))
  );

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

export async function dbDeleteQuestionBankItem(itemId: string): Promise<boolean> {
  if (!itemId) return false;
  if (activeAccumulatorRef) {
    activeAccumulatorRef.questionBank = (activeAccumulatorRef.questionBank || []).filter((it) => it.id !== itemId);
    activeDispatchRef?.();
  }
  const serverPromise = fetch('/api/db/question-bank/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ itemId }),
  }).catch(() => null);
  const firestorePromise = deleteDoc(doc(db, 'question_bank', itemId)).catch(() => null);
  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

export async function dbClearQuestionBank(knownItemIds: string[] = []): Promise<boolean> {
  if (activeAccumulatorRef) {
    activeAccumulatorRef.questionBank = [];
    activeDispatchRef?.();
  }

  const serverPromise = fetch('/api/db/question-bank/clear', {
    method: 'POST',
    headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
  }).catch(() => null);

  const firestorePromise = (async () => {
    try {
      const idSet = new Set<string>(knownItemIds.filter(Boolean));
      const snap = await getDocs(collection(db, 'question_bank')).catch(() => null);
      if (snap) {
        snap.forEach((d) => {
          if (d.id) idSet.add(d.id);
        });
      }
      const allIds = Array.from(idSet);
      for (let i = 0; i < allIds.length; i += 450) {
        const chunk = allIds.slice(i, i + 450);
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(doc(db, 'question_bank', id)));
        await batch.commit().catch(async () => {
          await Promise.allSettled(chunk.map((id) => deleteDoc(doc(db, 'question_bank', id))));
        });
      }
    } catch (err) {
      console.warn('Lỗi xóa toàn bộ question_bank Firestore:', err);
    }
  })();

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

/**
 * Trò chơi luyện tập & Bảng xếp hạng toàn server theo khối lớp
 */
const DELETED_GAME_QUESTION_IDS = new Set<string>();

export function safeGamePlayerKey(studentId: string): string {
  const cleaned = String(studentId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
  return cleaned || `student_${Date.now()}`;
}

function normalizeGameGrade(val: unknown): 10 | 11 | 12 {
  const num = Number(val);
  if (num === 10) return 10;
  if (num === 11) return 11;
  return 12;
}

function sanitizeSafeAudioUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim().slice(0, 2000);
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/files/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    return '';
  }
  return '';
}

const ALLOWED_GAME_AUDIO_EXTS = ['.mp3', '.m4a', '.wav', '.ogg'];
const MAX_GAME_AUDIO_BYTES = 15 * 1024 * 1024;
const ALLOWED_GAME_IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
const MAX_GAME_IMAGE_BYTES = 10 * 1024 * 1024;

function sanitizeSafeImageUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim().slice(0, 2000);
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/files/') || trimmed.startsWith('/assets/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    return '';
  }
  return '';
}

/**
 * Tải file ảnh minh họa (PNG/JPG/JPEG/WEBP/GIF) dạng nhị phân lên máy chủ,
 * trả về đường dẫn ngắn `/api/files/...` để lưu vào câu hỏi (0 lượt đọc Firestore).
 */
export async function dbUploadImageFile(file: File): Promise<{
  success: boolean;
  fileUrl?: string;
  fileName?: string;
  fileSize?: string;
  error?: string;
}> {
  if (!file) {
    return { success: false, error: 'Vui lòng chọn file ảnh.' };
  }
  const lowerName = (file.name || '').toLowerCase();
  const hasValidExt = ALLOWED_GAME_IMAGE_EXTS.some((ext) => lowerName.endsWith(ext));
  if (!hasValidExt) {
    return {
      success: false,
      error: 'Chỉ hỗ trợ ảnh định dạng .png, .jpg, .jpeg, .webp hoặc .gif.',
    };
  }
  if (file.size === 0) {
    return { success: false, error: 'File ảnh rỗng.' };
  }
  if (file.size > MAX_GAME_IMAGE_BYTES) {
    return {
      success: false,
      error: 'Ảnh vượt quá giới hạn tối đa 10 MB. Hãy nén nhẹ trước khi tải lên.',
    };
  }
  try {
    const contentType =
      file.type && file.type.startsWith('image/')
        ? file.type
        : lowerName.endsWith('.png')
          ? 'image/png'
          : lowerName.endsWith('.webp')
            ? 'image/webp'
            : lowerName.endsWith('.gif')
              ? 'image/gif'
              : 'image/jpeg';
    const res = await fetch('/api/upload/file-binary', {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        'x-file-name': encodeURIComponent(file.name),
      },
      body: file,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success || !json?.fileUrl) {
      return {
        success: false,
        error: json?.error || `Không thể tải ảnh (mã ${res.status}).`,
      };
    }
    return {
      success: true,
      fileUrl: String(json.fileUrl),
      fileName: String(json.fileName || file.name),
      fileSize: json.fileSize ? String(json.fileSize) : undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Lỗi kết nối khi tải ảnh lên máy chủ.',
    };
  }
}

/**
 * Tải file nghe (MP3/M4A/WAV/OGG) trực tiếp dạng nhị phân (không mã hóa base64 +33% RAM),
 * trả về đường dẫn ngắn `/api/files/...` để lưu vào câu hỏi (0 lượt đọc Firestore).
 */
export async function dbUploadAudioFile(file: File): Promise<{
  success: boolean;
  fileUrl?: string;
  fileName?: string;
  fileSize?: string;
  error?: string;
}> {
  if (!file) {
    return { success: false, error: 'Vui lòng chọn file âm thanh.' };
  }
  const lowerName = (file.name || '').toLowerCase();
  const hasValidExt = ALLOWED_GAME_AUDIO_EXTS.some((ext) => lowerName.endsWith(ext));
  if (!hasValidExt) {
    return {
      success: false,
      error: 'Chỉ hỗ trợ file nghe định dạng .mp3, .m4a, .wav hoặc .ogg.',
    };
  }
  if (file.size === 0) {
    return { success: false, error: 'File âm thanh rỗng.' };
  }
  if (file.size > MAX_GAME_AUDIO_BYTES) {
    return {
      success: false,
      error: 'File nghe vượt quá giới hạn tối đa 15 MB. Hãy nén nhẹ trước khi tải lên.',
    };
  }
  try {
    const contentType =
      file.type && file.type.startsWith('audio/')
        ? file.type
        : lowerName.endsWith('.wav')
          ? 'audio/wav'
          : lowerName.endsWith('.ogg')
            ? 'audio/ogg'
            : lowerName.endsWith('.m4a')
              ? 'audio/mp4'
              : 'audio/mpeg';
    const res = await fetch('/api/upload/file-binary', {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        'x-file-name': encodeURIComponent(file.name),
      },
      body: file,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success || !json?.fileUrl) {
      return {
        success: false,
        error: json?.error || `Không thể tải file nghe (mã ${res.status}).`,
      };
    }
    return {
      success: true,
      fileUrl: String(json.fileUrl),
      fileName: String(json.fileName || file.name),
      fileSize: json.fileSize ? String(json.fileSize) : undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Lỗi mạng khi tải file nghe lên máy chủ.',
    };
  }
}

let lastGameSaveError = '';
let lastGameFetchAtMs = 0;
let lastGameVersion = -1;
let lastGameLeaderboardVersion = -1;
const GAME_FETCH_CACHE_MS = 60_000;
const GAME_LB_FIRESTORE_FLUSH_MS = 5_000;

const pendingGameLbFlush = new Map<string, GamePlayerStats>();
let gameLbFlushTimer: ReturnType<typeof setTimeout> | null = null;
let gameLbUnloadBound = false;

function flushPendingGameLeaderboardToFirestore(): void {
  if (gameLbFlushTimer) {
    clearTimeout(gameLbFlushTimer);
    gameLbFlushTimer = null;
  }
  if (pendingGameLbFlush.size === 0 || isFirestoreQuotaCoolingDown()) {
    if (isFirestoreQuotaCoolingDown()) pendingGameLbFlush.clear();
    return;
  }
  const entries = Array.from(pendingGameLbFlush.entries());
  pendingGameLbFlush.clear();
  const CHUNK_SIZE = 400;
  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = entries.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach(([key, rec]) => {
      batch.set(doc(db, 'game_leaderboard', key), cleanForFirestore(rec), { merge: true });
    });
    void batch.commit().catch((err) => {
      if (isFirestoreQuotaError(err)) {
        markFirestoreQuotaExhausted('game_leaderboard_batch_save');
      } else {
        console.warn('Firestore game_leaderboard batch warning:', err?.message || err);
      }
    });
  }
}

function scheduleGameLeaderboardFirestoreWrite(key: string, record: GamePlayerStats, immediate = false): void {
  if (isFirestoreQuotaCoolingDown()) return;
  pendingGameLbFlush.set(key, record);
  if (!gameLbUnloadBound && typeof window !== 'undefined') {
    gameLbUnloadBound = true;
    window.addEventListener('pagehide', () => flushPendingGameLeaderboardToFirestore());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushPendingGameLeaderboardToFirestore();
    });
  }
  if (immediate) {
    flushPendingGameLeaderboardToFirestore();
    return;
  }
  if (!gameLbFlushTimer) {
    gameLbFlushTimer = setTimeout(() => {
      flushPendingGameLeaderboardToFirestore();
    }, GAME_LB_FIRESTORE_FLUSH_MS);
  }
}

export function getLastGameSaveError(): string {
  return lastGameSaveError;
}

export async function dbSaveGameQuestions(
  items: GameQuestion[],
  requesterId?: string
): Promise<boolean> {
  lastGameSaveError = '';
  const uid = String(requesterId || '').trim();
  if (!uid) {
    lastGameSaveError = 'Thiếu thông tin người thực hiện. Vui lòng đăng nhập lại.';
    return false;
  }
  const nowIso = new Date().toISOString();
  const allowedTypes = [
    'mcq',
    'true_false',
    'short_answer',
    'flashcard',
    'listening',
    'matching',
    'fill_blank',
  ];
  const valid = items
    .filter((it) => it && it.id && it.prompt?.trim() && it.correctAnswer?.trim())
    .map((it) => {
      DELETED_GAME_QUESTION_IDS.delete(it.id);
      const normalizedType = allowedTypes.includes(it.type) ? it.type : 'mcq';
      const safeAudioUrl = sanitizeSafeAudioUrl(it.audioUrl);
      const safeAudioName =
        safeAudioUrl && typeof it.audioName === 'string'
          ? it.audioName.trim().slice(0, 240)
          : '';
      const hasMcqOptions =
        (normalizedType === 'mcq' || normalizedType === 'listening') &&
        Array.isArray(it.options) &&
        it.options.length >= 4;
      const sanitizedPhonetic =
        normalizedType === 'flashcard' && typeof it.phonetic === 'string'
          ? it.phonetic.trim().slice(0, 200)
          : '';
      const sanitizedMatchingPairs =
        normalizedType === 'matching' && Array.isArray(it.matchingPairs)
          ? it.matchingPairs
              .slice(0, 8)
              .map((p, idx) => ({
                id: String(p?.id || `p_${idx + 1}`).trim().slice(0, 64),
                left: String(p?.left || '').trim().slice(0, 500),
                right: String(p?.right || '').trim().slice(0, 500),
              }))
              .filter((p) => p.left && p.right)
          : undefined;
      const sanitizedBlankAnswers =
        normalizedType === 'fill_blank' && Array.isArray(it.blankAnswers)
          ? it.blankAnswers
              .slice(0, 12)
              .map((a) => String(a || '').trim().slice(0, 240))
              .filter(Boolean)
          : undefined;
      const base: Record<string, unknown> = {
        ...it,
        id: String(it.id).trim().slice(0, 128),
        grade: normalizeGameGrade(it.grade),
        subject: normalizeGameSubject(it.subject),
        topic: String(it.topic || 'Tổng hợp').trim().slice(0, 160),
        difficulty: ['nb', 'th', 'vd', 'vdc'].includes(it.difficulty) ? it.difficulty : 'th',
        type: normalizedType,
        prompt: String(it.prompt).trim().slice(0, 4000),
        ...(hasMcqOptions && it.options
          ? {
              options: it.options.slice(0, 4).map((o, idx) => ({
                key: (['A', 'B', 'C', 'D'].includes(String(o?.key || '').toUpperCase())
                  ? String(o.key).toUpperCase()
                  : ['A', 'B', 'C', 'D'][idx]) as 'A' | 'B' | 'C' | 'D',
                text: String(o?.text || '').trim().slice(0, 1200),
                ...(o?.imageUrl ? { imageUrl: String(o.imageUrl).trim().slice(0, 2000) } : {}),
              })),
            }
          : {}),
        ...(normalizedType === 'true_false' && Array.isArray(it.tfItems)
          ? {
              tfItems: it.tfItems.slice(0, 4).map((item, idx) => ({
                subKey: (['a', 'b', 'c', 'd'].includes(item.subKey)
                  ? item.subKey
                  : ['a', 'b', 'c', 'd'][idx]) as 'a' | 'b' | 'c' | 'd',
                text: String(item.text || '').trim().slice(0, 1200),
                isCorrect: Boolean(item.isCorrect),
                ...(item.imageUrl ? { imageUrl: String(item.imageUrl).trim().slice(0, 2000) } : {}),
              })),
            }
          : {}),
        correctAnswer:
          normalizedType === 'mcq' || (normalizedType === 'listening' && hasMcqOptions)
            ? String(it.correctAnswer).trim().toUpperCase().slice(0, 1000)
            : String(it.correctAnswer).trim().slice(0, 1000),
        explanation: typeof it.explanation === 'string' ? it.explanation.trim().slice(0, 4000) : '',
        createdById: String(it.createdById || uid).trim().slice(0, 128),
        createdByName: String(it.createdByName || 'Quản trị viên').trim().slice(0, 160),
        createdAt: it.createdAt || nowIso,
        updatedAt: nowIso,
        totalAttempts: Math.max(0, Number(it.totalAttempts) || 0),
        totalCorrect: Math.max(0, Number(it.totalCorrect) || 0),
      };
      if (!hasMcqOptions) {
        delete base.options;
      }
      if (sanitizedMatchingPairs && sanitizedMatchingPairs.length >= 2) {
        base.matchingPairs = sanitizedMatchingPairs;
      } else {
        delete base.matchingPairs;
      }
      if (sanitizedBlankAnswers && sanitizedBlankAnswers.length >= 1) {
        base.blankAnswers = sanitizedBlankAnswers;
      } else {
        delete base.blankAnswers;
      }
      if (sanitizedPhonetic) {
        base.phonetic = sanitizedPhonetic;
      } else {
        delete base.phonetic;
      }
      const safeImageUrl = sanitizeSafeImageUrl(it.imageUrl);
      if (safeImageUrl) {
        base.imageUrl = safeImageUrl;
      } else {
        delete base.imageUrl;
      }
      if (safeAudioUrl) {
        base.audioUrl = safeAudioUrl;
        if (safeAudioName) base.audioName = safeAudioName;
      } else {
        delete base.audioUrl;
        delete base.audioName;
      }
      return cleanForFirestore(base) as GameQuestion;
    });
  if (valid.length === 0) return false;

  const serverRes = await fetch('/api/db/game/questions/save', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ items: valid, requesterId: uid }),
  }).catch(() => null);

  if (!serverRes || !serverRes.ok) {
    const errJson = serverRes ? await serverRes.json().catch(() => null) : null;
    if (serverRes?.status === 401) {
      lastGameSaveError =
        errJson?.error ||
        'Phiên quản trị trên máy chủ đã hết hạn. Vui lòng đăng xuất rồi đăng nhập lại tài khoản Admin để đăng câu hỏi.';
    } else if (serverRes?.status === 403) {
      lastGameSaveError =
        errJson?.error || 'Chỉ tài khoản Quản trị viên (Admin) mới có quyền đăng câu hỏi trò chơi.';
    } else if (errJson?.error) {
      lastGameSaveError = String(errJson.error);
    } else if (!serverRes) {
      lastGameSaveError = 'Không kết nối được tới máy chủ. Vui lòng thử lại.';
    } else {
      lastGameSaveError = 'Không thể lưu câu hỏi. Kiểm tra quyền Admin hoặc đăng nhập lại.';
    }
    return false;
  }

  const saveJson = await serverRes.json().catch(() => null);
  if (saveJson && typeof saveJson.gameVersion === 'number') {
    lastGameVersion = saveJson.gameVersion;
  }

  if (activeAccumulatorRef) {
    const map = new Map<string, GameQuestion>();
    (activeAccumulatorRef.gameQuestions || []).forEach((it) => {
      if (it && it.id) map.set(it.id, it);
    });
    valid.forEach((it) => map.set(it.id, it));
    activeAccumulatorRef.gameQuestions = Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    cachedGameQuestionsBackup = activeAccumulatorRef.gameQuestions;
    activeDispatchRef?.();
  }

  if (!isFirestoreQuotaCoolingDown()) {
    const CHUNK_SIZE = 450;
    for (let i = 0; i < valid.length; i += CHUNK_SIZE) {
      const chunk = valid.slice(i, i + CHUNK_SIZE);
      try {
        const batch = writeBatch(db);
        chunk.forEach((it) => {
          batch.set(doc(db, 'game_questions', it.id), it, { merge: true });
        });
        await batch.commit();
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          markFirestoreQuotaExhausted('game_questions_save');
          break;
        }
        console.warn('Firestore game_questions batch save warning:', err);
      }
    }
  }
  return true;
}

export async function dbDeleteGameQuestion(
  questionId: string,
  requesterId?: string
): Promise<boolean> {
  const uid = String(requesterId || '').trim();
  if (!questionId || !uid) return false;
  const serverRes = await fetch('/api/db/game/questions/delete', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ questionId, requesterId: uid }),
  }).catch(() => null);
  if (!serverRes || !serverRes.ok) {
    return false;
  }
  const delJson = await serverRes.json().catch(() => null);
  if (delJson && typeof delJson.gameVersion === 'number') {
    lastGameVersion = delJson.gameVersion;
  }
  DELETED_GAME_QUESTION_IDS.add(questionId);
  if (activeAccumulatorRef) {
    activeAccumulatorRef.gameQuestions = (activeAccumulatorRef.gameQuestions || []).filter(
      (it) => it.id !== questionId
    );
    cachedGameQuestionsBackup = activeAccumulatorRef.gameQuestions;
    activeDispatchRef?.();
  }
  if (!isFirestoreQuotaCoolingDown()) {
    await deleteDoc(doc(db, 'game_questions', questionId)).catch((err) => {
      if (isFirestoreQuotaError(err)) markFirestoreQuotaExhausted('game_questions_delete');
      return null;
    });
  }
  return true;
}

/**
 * Xóa nhanh toàn bộ câu hỏi trong kho trò chơi:
 * - Xóa trên máy chủ + tự động dọn sạch file nghe MP3 mồ côi trên ổ đĩa.
 * - Xóa theo lô (writeBatch 450 docs/lần) trên Firestore (0 lượt đọc Firestore).
 */
export async function dbClearAllGameQuestions(
  requesterId: string
): Promise<{ success: boolean; deletedCount: number; error?: string }> {
  const uid = String(requesterId || '').trim();
  if (!uid) {
    return { success: false, deletedCount: 0, error: 'Thiếu thông tin người thực hiện.' };
  }
  const knownIds = (activeAccumulatorRef?.gameQuestions || [])
    .map((q) => String(q?.id || ''))
    .filter(Boolean);

  try {
    const serverRes = await fetch('/api/db/game/questions/clear', {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ requesterId: uid }),
    });
    const json = await serverRes.json().catch(() => null);
    if (!serverRes.ok || !json?.success) {
      return {
        success: false,
        deletedCount: 0,
        error: json?.error || 'Không thể xóa toàn bộ câu hỏi trên máy chủ.',
      };
    }

    const serverDeletedIds: string[] = Array.isArray(json.deletedIds)
      ? json.deletedIds.map((id: unknown) => String(id || '')).filter(Boolean)
      : [];
    const allIdsToDelete = Array.from(new Set([...knownIds, ...serverDeletedIds]));
    allIdsToDelete.forEach((id) => DELETED_GAME_QUESTION_IDS.add(id));

    cachedGameQuestionsBackup = [];
    if (activeAccumulatorRef) {
      activeAccumulatorRef.gameQuestions = [];
      activeDispatchRef?.();
    }

    if (!isFirestoreQuotaCoolingDown() && allIdsToDelete.length > 0) {
      const CHUNK_SIZE = 450;
      for (let i = 0; i < allIdsToDelete.length; i += CHUNK_SIZE) {
        const chunk = allIdsToDelete.slice(i, i + CHUNK_SIZE);
        try {
          const batch = writeBatch(db);
          chunk.forEach((id) => batch.delete(doc(db, 'game_questions', id)));
          await batch.commit();
        } catch (err) {
          if (isFirestoreQuotaError(err)) {
            markFirestoreQuotaExhausted('game_questions_clear');
            break;
          }
        }
      }
    }

    if (typeof json.gameVersion === 'number') {
      lastGameVersion = json.gameVersion;
    }
    lastGameFetchAtMs = Date.now();
    return {
      success: true,
      deletedCount: Number(json.deletedCount ?? allIdsToDelete.length) || 0,
    };
  } catch (err: any) {
    return {
      success: false,
      deletedCount: 0,
      error: err?.message || 'Lỗi mạng khi xóa toàn bộ câu hỏi.',
    };
  }
}

export interface RecordGameStatsPayload {
  studentId: string;
  studentName: string;
  grade: 10 | 11 | 12;
  avatar?: string;
  schoolName?: string;
  answeredDelta: number;
  correctDelta: number;
  scoreDelta: number;
  currentStreak: number;
  bestStreak: number;
  gamesPlayedDelta?: number;
  questionId?: string;
  isCorrect?: boolean;
}

export async function dbRecordGameStats(
  payload: RecordGameStatsPayload
): Promise<GamePlayerStats | null> {
  const sid = String(payload.studentId || '').trim().slice(0, 128);
  if (!sid) return null;
  const key = safeGamePlayerKey(sid);
  const nowIso = new Date().toISOString();

  // Cập nhật lạc quan (optimistic) ngay trong RAM để UI phản hồi tức thì
  let optimisticRecord: GamePlayerStats | null = null;
  if (activeAccumulatorRef) {
    const map = { ...(activeAccumulatorRef.gameLeaderboard || {}) };
    const prev = map[key];
    const nextSolved = Array.isArray(prev?.answeredCorrectQuestionIds)
      ? [...prev.answeredCorrectQuestionIds]
      : [];
    if (payload.isCorrect && payload.questionId && !nextSolved.includes(payload.questionId)) {
      nextSolved.push(payload.questionId);
    }
    const nextRec: GamePlayerStats = {
      studentId: sid,
      studentName: String(payload.studentName || prev?.studentName || 'Học sinh').trim().slice(0, 160),
      grade: normalizeGameGrade(payload.grade ?? prev?.grade),
      avatar: payload.avatar || prev?.avatar,
      schoolName: payload.schoolName || prev?.schoolName,
      totalAnswered: (Number(prev?.totalAnswered) || 0) + Math.max(0, Math.floor(payload.answeredDelta || 0)),
      totalCorrect: (Number(prev?.totalCorrect) || 0) + Math.max(0, Math.floor(payload.correctDelta || 0)),
      totalScore: (Number(prev?.totalScore) || 0) + Math.max(0, Math.floor(payload.scoreDelta || 0)),
      currentStreak: Math.max(0, Math.floor(payload.currentStreak || 0)),
      bestStreak: Math.max(Number(prev?.bestStreak) || 0, Math.floor(payload.bestStreak || 0)),
      gamesPlayed: (Number(prev?.gamesPlayed) || 0) + Math.max(0, Math.floor(payload.gamesPlayedDelta || 0)),
      lastPlayedAt: nowIso,
      updatedAt: nowIso,
      answeredCorrectQuestionIds: nextSolved.slice(-5000),
    };
    map[key] = nextRec;
    activeAccumulatorRef.gameLeaderboard = map;

    if (payload.questionId && payload.answeredDelta > 0 && Array.isArray(activeAccumulatorRef.gameQuestions)) {
      activeAccumulatorRef.gameQuestions = activeAccumulatorRef.gameQuestions.map((q) =>
        q.id === payload.questionId
          ? {
              ...q,
              totalAttempts: (Number(q.totalAttempts) || 0) + payload.answeredDelta,
              totalCorrect: (Number(q.totalCorrect) || 0) + payload.correctDelta,
            }
          : q
      );
    }
    optimisticRecord = nextRec;
    activeDispatchRef?.();
  }

  let serverStats: GamePlayerStats | null = null;
  const serverPromise = fetch('/api/db/game/stats/record', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = await res.json();
      if (typeof json?.leaderboardVersion === 'number') {
        lastGameLeaderboardVersion = json.leaderboardVersion;
      }
      if (json?.success && json?.stats) {
        serverStats = json.stats as GamePlayerStats;
      }
      return serverStats;
    })
    .catch(() => null);

  await serverPromise;

  const finalRecord = serverStats || optimisticRecord;
  if (serverStats && activeAccumulatorRef) {
    activeAccumulatorRef.gameLeaderboard = {
      ...(activeAccumulatorRef.gameLeaderboard || {}),
      [key]: serverStats,
    };
    activeDispatchRef?.();
  }

  // Ghi bảng xếp hạng sang Firestore dạng gộp (0 lượt đọc) theo chu kỳ 5s, hoặc ghi ngay khi kết thúc ván
  if (finalRecord) {
    const flushNow = Boolean(payload.gamesPlayedDelta && payload.gamesPlayedDelta > 0);
    scheduleGameLeaderboardFirestoreWrite(key, finalRecord, flushNow);
  }
  return finalRecord;
}

let cachedGameQuestionsBackup: GameQuestion[] = [];
let inFlightGameFetch: Promise<{
  gameQuestions: GameQuestion[];
  gameLeaderboard: Record<string, GamePlayerStats>;
  hydrating?: boolean;
  error?: string;
}> | null = null;

export function getCachedGameQuestions(): GameQuestion[] {
  if (activeAccumulatorRef && Array.isArray(activeAccumulatorRef.gameQuestions) && activeAccumulatorRef.gameQuestions.length > 0) {
    return activeAccumulatorRef.gameQuestions;
  }
  return cachedGameQuestionsBackup;
}

async function fetchGameQuestionsFromFirestoreChunks(): Promise<{
  questions: GameQuestion[];
  explicitlyEmpty: boolean;
}> {
  if (isFirestoreQuotaCoolingDown()) {
    return { questions: [], explicitlyEmpty: false };
  }
  try {
    const manifestSnap = await getDoc(doc(db, 'meta', 'game_questions_manifest')).catch(() => null);
    if (manifestSnap && manifestSnap.exists()) {
      const m = manifestSnap.data();
      const totalChunks = Math.max(0, Number(m?.totalChunks) || 0);
      const totalQuestions = Math.max(0, Number(m?.totalQuestions) || 0);
      if (totalChunks === 0 && totalQuestions === 0) {
        return { questions: [], explicitlyEmpty: true };
      }
    }

    const chunkSnap = await getDocs(collection(db, 'game_question_chunks'));
    if (chunkSnap.empty) {
      return { questions: [], explicitlyEmpty: false };
    }

    const parsedChunks: Array<{ index: number; items: GameQuestion[] }> = [];
    chunkSnap.forEach((d) => {
      const raw = d.data();
      if (!raw || typeof raw.payloadJson !== 'string') return;
      try {
        const arr = JSON.parse(raw.payloadJson);
        if (Array.isArray(arr)) {
          parsedChunks.push({ index: Number(raw.index) || 0, items: arr as GameQuestion[] });
        }
      } catch {
        // Skip malformed chunk safely
      }
    });
    parsedChunks.sort((a, b) => a.index - b.index);

    const map = new Map<string, GameQuestion>();
    parsedChunks.forEach((chunk) => {
      chunk.items.forEach((q) => {
        if (q && q.id && !DELETED_GAME_QUESTION_IDS.has(q.id)) {
          map.set(q.id, q);
        }
      });
    });

    const list = Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    return { questions: list, explicitlyEmpty: false };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markFirestoreQuotaExhausted('game_question_chunks_read');
    }
    return { questions: [], explicitlyEmpty: false };
  }
}

export async function dbFetchGameState(force = false): Promise<{
  gameQuestions: GameQuestion[];
  gameLeaderboard: Record<string, GamePlayerStats>;
  hydrating?: boolean;
  error?: string;
}> {
  const now = Date.now();
  const cachedQuestions = getCachedGameQuestions();
  const hasCachedQuestions = cachedQuestions.length > 0;
  if (
    !force &&
    lastGameFetchAtMs > 0 &&
    now - lastGameFetchAtMs < GAME_FETCH_CACHE_MS &&
    hasCachedQuestions
  ) {
    return {
      gameQuestions: cachedQuestions,
      gameLeaderboard: activeAccumulatorRef?.gameLeaderboard || {},
      hydrating: false,
    };
  }

  if (inFlightGameFetch && !force) {
    return inFlightGameFetch;
  }

  const run = async (): Promise<{
    gameQuestions: GameQuestion[];
    gameLeaderboard: Record<string, GamePlayerStats>;
    hydrating?: boolean;
    error?: string;
  }> => {
    const applyLoadedState = (
      questions: GameQuestion[],
      leaderboard: Record<string, GamePlayerStats>,
      updateQuestions: boolean,
      updateLb: boolean
    ) => {
      if (updateQuestions && questions.length > 0) {
        cachedGameQuestionsBackup = questions;
      } else if (updateQuestions && questions.length === 0) {
        cachedGameQuestionsBackup = [];
      }
      if (activeAccumulatorRef) {
        if (updateQuestions) {
          activeAccumulatorRef.gameQuestions = questions;
        }
        if (updateLb) {
          activeAccumulatorRef.gameLeaderboard = leaderboard;
        }
        if (updateQuestions || updateLb) {
          activeDispatchRef?.();
        }
      }
    };

    let serverErrorMsg = '';
    try {
      const params = new URLSearchParams();
      if (!force && hasCachedQuestions && lastGameVersion >= 0) {
        params.set('sinceVersion', String(lastGameVersion));
      }
      if (!force && lastGameLeaderboardVersion >= 0) {
        params.set('sinceLbVersion', String(lastGameLeaderboardVersion));
      }
      const qs = params.toString();
      const res = await fetch(qs ? `/api/db/game/state?${qs}` : '/api/db/game/state', {
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        const hydrating = Boolean(json?.hydrating);
        if (typeof json?.gameVersion === 'number') {
          lastGameVersion = json.gameVersion;
        }
        if (typeof json?.leaderboardVersion === 'number') {
          lastGameLeaderboardVersion = json.leaderboardVersion;
        }
        if (json?.success && json?.unchanged) {
          if (hasCachedQuestions && !hydrating) {
            lastGameFetchAtMs = Date.now();
          }
          return {
            gameQuestions: getCachedGameQuestions(),
            gameLeaderboard: activeAccumulatorRef?.gameLeaderboard || {},
            hydrating,
          };
        }
        if (json?.success && json?.data) {
          const hasIncomingQuestions = Array.isArray(json.data.gameQuestions);
          const questions = hasIncomingQuestions
            ? (json.data.gameQuestions as GameQuestion[]).filter(
                (q) => q && q.id && !DELETED_GAME_QUESTION_IDS.has(q.id)
              )
            : getCachedGameQuestions();
          const hasIncomingLb =
            json.data.gameLeaderboard && typeof json.data.gameLeaderboard === 'object';
          const leaderboard = hasIncomingLb
            ? (json.data.gameLeaderboard as Record<string, GamePlayerStats>)
            : activeAccumulatorRef?.gameLeaderboard || {};

          if (questions.length > 0) {
            if (!hydrating) {
              lastGameFetchAtMs = Date.now();
            } else {
              lastGameFetchAtMs = 0;
            }
            applyLoadedState(questions, leaderboard, hasIncomingQuestions, hasIncomingLb);
            return { gameQuestions: questions, gameLeaderboard: leaderboard, hydrating };
          }

          // Máy chủ trả rỗng -> thử đọc trực tiếp 5 gói nén từ Firestore (chỉ vài lượt đọc, bỏ qua hoàn toàn lỗi cold-start!)
          const chunkFallback = await fetchGameQuestionsFromFirestoreChunks();
          if (chunkFallback.questions.length > 0) {
            lastGameFetchAtMs = Date.now();
            applyLoadedState(chunkFallback.questions, leaderboard, true, hasIncomingLb);
            return {
              gameQuestions: chunkFallback.questions,
              gameLeaderboard: leaderboard,
              hydrating: false,
            };
          }
          lastGameFetchAtMs = chunkFallback.explicitlyEmpty ? Date.now() : 0;
          applyLoadedState([], leaderboard, hasIncomingQuestions, hasIncomingLb);
          return {
            gameQuestions: [],
            gameLeaderboard: leaderboard,
            hydrating: !chunkFallback.explicitlyEmpty && hydrating,
          };
        }
      }
      serverErrorMsg = `Máy chủ phản hồi mã lỗi ${res.status}.`;
    } catch {
      serverErrorMsg = 'Không kết nối được tới máy chủ.';
    }

    // Máy chủ lỗi hoặc mất kết nối -> tự động đọc dự phòng trực tiếp từ gói nén Firestore!
    const fallback = await fetchGameQuestionsFromFirestoreChunks();
    if (fallback.questions.length > 0) {
      lastGameFetchAtMs = Date.now();
      applyLoadedState(
        fallback.questions,
        activeAccumulatorRef?.gameLeaderboard || {},
        true,
        false
      );
      return {
        gameQuestions: fallback.questions,
        gameLeaderboard: activeAccumulatorRef?.gameLeaderboard || {},
        hydrating: false,
      };
    }

    const existing = getCachedGameQuestions();
    return {
      gameQuestions: existing,
      gameLeaderboard: activeAccumulatorRef?.gameLeaderboard || {},
      hydrating: false,
      error: existing.length > 0 ? undefined : `${serverErrorMsg} Vui lòng bấm Thử tải lại.`,
    };
  };

  const promise = run().finally(() => {
    if (inFlightGameFetch === promise) {
      inFlightGameFetch = null;
    }
  });
  inFlightGameFetch = promise;
  return promise;
}

/**
 * Đấu trường Live Quiz trong nhóm lớp
 */
function safeLiveParticipantKey(studentId: string): string {
  const cleaned = String(studentId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
  return cleaned || `student_${Date.now()}`;
}

function mergeLiveQuizParticipants(
  a?: Record<string, LiveQuizSession['participants'][string]>,
  b?: Record<string, LiveQuizSession['participants'][string]>
): Record<string, LiveQuizSession['participants'][string]> {
  const merged: Record<string, LiveQuizSession['participants'][string]> = {};
  const ingest = (map?: Record<string, LiveQuizSession['participants'][string]>) => {
    if (!map || typeof map !== 'object') return;
    Object.entries(map).forEach(([rawKey, participant]) => {
      if (!participant || typeof participant !== 'object') return;
      const studentId = String(participant.studentId || rawKey || '').trim();
      const safeKey = safeLiveParticipantKey(studentId);
      const prev = merged[safeKey];
      if (!prev) {
        merged[safeKey] = {
          ...participant,
          studentId: studentId || safeKey,
          score: Number(participant.score) || 0,
          correctCount: Number(participant.correctCount) || 0,
          answeredIndices: { ...(participant.answeredIndices || {}) },
        };
      } else {
        merged[safeKey] = {
          ...prev,
          ...participant,
          studentId: studentId || prev.studentId,
          studentName: participant.studentName || prev.studentName,
          score: Math.max(Number(prev.score) || 0, Number(participant.score) || 0),
          correctCount: Math.max(Number(prev.correctCount) || 0, Number(participant.correctCount) || 0),
          answeredIndices: {
            ...(prev.answeredIndices || {}),
            ...(participant.answeredIndices || {}),
          },
          lastAnsweredAt:
            participant.lastAnsweredAt && prev.lastAnsweredAt
              ? new Date(participant.lastAnsweredAt).getTime() >= new Date(prev.lastAnsweredAt).getTime()
                ? participant.lastAnsweredAt
                : prev.lastAnsweredAt
              : participant.lastAnsweredAt || prev.lastAnsweredAt,
        };
      }
    });
  };
  ingest(a);
  ingest(b);
  return merged;
}

function liveQuizStatusRank(status?: string): number {
  if (status === 'finished') return 2;
  if (status === 'in_progress') return 1;
  return 0;
}

function pickMoreProgressedLiveQuizSession(
  existing: LiveQuizSession | undefined,
  incoming: LiveQuizSession
): LiveQuizSession {
  if (!existing) {
    return {
      ...incoming,
      participants: mergeLiveQuizParticipants(incoming.participants, undefined),
    };
  }
  const mergedParticipants = mergeLiveQuizParticipants(existing.participants, incoming.participants);
  const exVer = Number(existing.stateVersion) || 0;
  const inVer = Number(incoming.stateVersion) || 0;
  let winner = incoming;
  if (exVer !== inVer) {
    winner = exVer > inVer ? existing : incoming;
  } else {
    const exStatus = liveQuizStatusRank(existing.status);
    const inStatus = liveQuizStatusRank(incoming.status);
    if (exStatus !== inStatus) {
      winner = exStatus > inStatus ? existing : incoming;
    } else if (existing.status === 'in_progress' && incoming.status === 'in_progress') {
      const exIdx = Number(existing.currentQuestionIndex) || 0;
      const inIdx = Number(incoming.currentQuestionIndex) || 0;
      if (exIdx !== inIdx) {
        winner = exIdx > inIdx ? existing : incoming;
      } else {
        const exStart = new Date(existing.questionStartedAt || existing.updatedAt || 0).getTime();
        const inStart = new Date(incoming.questionStartedAt || incoming.updatedAt || 0).getTime();
        winner = inStart >= exStart ? incoming : existing;
      }
    } else {
      const exUpd = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
      const inUpd = new Date(incoming.updatedAt || incoming.createdAt || 0).getTime();
      winner = inUpd >= exUpd ? incoming : existing;
    }
  }
  return {
    ...winner,
    participants: mergedParticipants,
  };
}

export async function dbSaveLiveQuiz(quiz: LiveQuizSession): Promise<boolean> {
  if (!quiz || !quiz.id) return false;
  deletedLiveQuizIdsSet.delete(quiz.id);
  persistDeletedLiveQuizIds();
  lastLiveQuizSaveAt = Date.now();
  recentlySavedLiveQuizAt.set(quiz.id, Date.now());

  // Nếu đề gốc có ảnh base64 inline -> chuyển sang fsimg:// trước khi lưu phòng Live để tránh vượt giới hạn 1 MiB của Firestore
  let preparedQuestions = Array.isArray(quiz.questions) ? quiz.questions : [];
  const hasInlineImage = preparedQuestions.some(
    (q) =>
      (q.imageAttachment && q.imageAttachment.startsWith('data:image/')) ||
      (q.pdfAttachmentUrl && q.pdfAttachmentUrl.startsWith('data:image/')) ||
      (q.optionsAttachmentUrl && q.optionsAttachmentUrl.startsWith('data:image/')) ||
      (q.part === 'part_1_mcq' && Array.isArray(q.options) && q.options.some((o) => o.imageUrl?.startsWith('data:image/'))) ||
      (q.part === 'part_2_true_false' && Array.isArray(q.items) && q.items.some((it) => it.imageUrl?.startsWith('data:image/')))
  );
  if (hasInlineImage) {
    try {
      const migrated = await persistExamImagesEverywhere({
        id: quiz.id,
        title: quiz.title,
        grade: 12,
        year: new Date().getFullYear(),
        durationMinutes: 15,
        totalPoints: 10,
        status: 'approved',
        createdBy: quiz.teacherName || quiz.teacherId,
        teacherId: quiz.teacherId,
        questions: preparedQuestions,
        createdAt: quiz.createdAt,
      });
      if (Array.isArray(migrated?.exam?.questions)) {
        preparedQuestions = migrated.exam.questions;
      }
    } catch {}
  }

  const normalizedParticipants = mergeLiveQuizParticipants(quiz.participants, undefined);
  const cleaned = cleanForFirestore({
    ...quiz,
    stateVersion: Number(quiz.stateVersion) || 1,
    questions: preparedQuestions,
    participants: normalizedParticipants,
    updatedAt: new Date().toISOString(),
  }) as LiveQuizSession;

  if (activeAccumulatorRef) {
    const list = activeAccumulatorRef.liveQuizzes || [];
    const existing = list.find((q) => q.id === cleaned.id);
    const optimisticQuiz = pickMoreProgressedLiveQuizSession(existing, cleaned);
    activeAccumulatorRef.liveQuizzes = existing
      ? list.map((q) => (q.id === cleaned.id ? optimisticQuiz : q))
      : [optimisticQuiz, ...list];
    activeDispatchRef?.();
  }

  const serverPromise = fetch('/api/db/live-quizzes/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quiz: cleaned }),
  }).catch(() => null);

  const firestorePromise = runTransaction(db, async (tx) => {
    const ref = doc(db, 'live_quizzes', cleaned.id);
    const snap = await tx.get(ref);
    if (snap.exists()) {
      const existing = snap.data() as LiveQuizSession;
      const mergedSession = pickMoreProgressedLiveQuizSession(existing, cleaned);
      tx.set(ref, cleanForFirestore(mergedSession));
    } else {
      tx.set(ref, cleaned);
    }
  }).catch(async () => {
    await setDoc(doc(db, 'live_quizzes', cleaned.id), cleaned, { merge: true }).catch(() => null);
  });

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

export async function dbSubmitLiveQuizAnswer(payload: {
  quizId: string;
  studentId: string;
  studentName: string;
  questionIndex: number;
  answer: string;
  isCorrect: boolean;
  scoreDelta: number;
}): Promise<boolean> {
  if (!payload.quizId || !payload.studentId) return false;
  const safeKey = safeLiveParticipantKey(payload.studentId);
  const normId = payload.studentId.trim().toLowerCase();
  const qKey = String(payload.questionIndex);

  // Optimistic local state update so UI reflects immediately
  if (activeAccumulatorRef && Array.isArray(activeAccumulatorRef.liveQuizzes)) {
    activeAccumulatorRef.liveQuizzes = activeAccumulatorRef.liveQuizzes.map((qz) => {
      if (qz.id !== payload.quizId) return qz;
      const nextParticipants = mergeLiveQuizParticipants(qz.participants, undefined);
      const prev = nextParticipants[safeKey] || {
        studentId: payload.studentId,
        studentName: payload.studentName || payload.studentId,
        score: 0,
        correctCount: 0,
        answeredIndices: {},
      };
      if (prev.answeredIndices?.[qKey] !== undefined) return qz;
      nextParticipants[safeKey] = {
        ...prev,
        studentId: payload.studentId,
        studentName: payload.studentName || prev.studentName,
        score: (Number(prev.score) || 0) + (Number(payload.scoreDelta) || 0),
        correctCount: (Number(prev.correctCount) || 0) + (payload.isCorrect ? 1 : 0),
        answeredIndices: { ...(prev.answeredIndices || {}), [qKey]: String(payload.answer ?? '') },
        lastAnsweredAt: new Date().toISOString(),
      };
      return { ...qz, participants: nextParticipants };
    });
    activeDispatchRef?.();
  }

  const serverPromise = fetch('/api/db/live-quizzes/answer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => null);

  const firestorePromise = runTransaction(db, async (tx) => {
    const ref = doc(db, 'live_quizzes', payload.quizId);
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const quiz = snap.data() as LiveQuizSession;
    const nextParticipants = mergeLiveQuizParticipants(quiz.participants, undefined);
    const matchedEntry =
      nextParticipants[safeKey] ||
      Object.values(nextParticipants).find((p) => (p.studentId || '').trim().toLowerCase() === normId);
    const prev = matchedEntry || {
      studentId: payload.studentId,
      studentName: payload.studentName,
      score: 0,
      correctCount: 0,
      answeredIndices: {},
    };
    if (prev.answeredIndices && prev.answeredIndices[qKey] !== undefined) return;
    nextParticipants[safeKey] = cleanForFirestore({
      ...prev,
      studentId: payload.studentId,
      studentName: payload.studentName || prev.studentName,
      score: (Number(prev.score) || 0) + (Number(payload.scoreDelta) || 0),
      correctCount: (Number(prev.correctCount) || 0) + (payload.isCorrect ? 1 : 0),
      answeredIndices: { ...(prev.answeredIndices || {}), [qKey]: String(payload.answer ?? '') },
      lastAnsweredAt: new Date().toISOString(),
    });
    tx.update(ref, {
      participants: cleanForFirestore(nextParticipants),
    });
  }).catch(() => null);

  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

export async function dbDeleteLiveQuiz(quizId: string): Promise<boolean> {
  if (!quizId) return false;
  deletedLiveQuizIdsSet.add(quizId);
  recentlySavedLiveQuizAt.delete(quizId);
  persistDeletedLiveQuizIds();
  if (activeAccumulatorRef) {
    activeAccumulatorRef.liveQuizzes = (activeAccumulatorRef.liveQuizzes || []).filter((q) => q.id !== quizId);
    activeDispatchRef?.();
  }
  const serverPromise = fetch('/api/db/live-quizzes/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quizId }),
  }).catch(() => null);
  const firestorePromise = deleteDoc(doc(db, 'live_quizzes', quizId)).catch(() => null);
  await Promise.allSettled([serverPromise, firestorePromise]);
  return true;
}

export async function dbFetchLiveQuizzes(): Promise<LiveQuizSession[]> {
  try {
    const res = await fetch('/api/db/live-quizzes');
    if (!res.ok) return activeAccumulatorRef?.liveQuizzes || [];
    const json = await res.json();
    if (!json?.success || !Array.isArray(json.data)) return activeAccumulatorRef?.liveQuizzes || [];

    const remoteList = (json.data as LiveQuizSession[]).filter(
      (q) => q && q.id && !deletedLiveQuizIdsSet.has(q.id) && (!q.classId || !deletedClassIdsSet.has(q.classId))
    );
    if (activeAccumulatorRef) {
      const lqMap = new Map<string, LiveQuizSession>();
      (activeAccumulatorRef.liveQuizzes || []).forEach((q) => {
        if (q && q.id && !deletedLiveQuizIdsSet.has(q.id) && (!q.classId || !deletedClassIdsSet.has(q.classId))) {
          lqMap.set(q.id, q);
        }
      });
      remoteList.forEach((q) => {
        const existing = lqMap.get(q.id);
        lqMap.set(q.id, pickMoreProgressedLiveQuizSession(existing, q));
      });
      const merged = Array.from(lqMap.values())
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
        .slice(0, 40);
      if (JSON.stringify(merged) !== JSON.stringify(activeAccumulatorRef.liveQuizzes || [])) {
        activeAccumulatorRef.liveQuizzes = merged;
        activeDispatchRef?.();
      }
      return merged;
    }
    return remoteList;
  } catch {
    return activeAccumulatorRef?.liveQuizzes || [];
  }
}

/**
 * Thiết lập cơ chế tự động đồng bộ Real-Time qua Firestore onSnapshot
 * Kết hợp kiểm tra version nhẹ mỗi 15s (chỉ tải full state khi có thay đổi).
 */
export function startDbPolling(
  onRemoteUpdate: (state: DatabaseState) => void,
  intervalMs = 15000
): () => void {
  testConnection();
  ensureAdminSeeded();

  // Khởi tạo ngay từ localStorage cache để màn hình không bị chớp hay mất đề thi khi F5
  let initialCachedClassrooms: Classroom[] = [];
  let initialCachedExams: Exam[] = [];
  let initialCachedBroadcasts: AdminBroadcastMessage[] = [];
  try {
    const sC = localStorage.getItem('math_liki_classrooms');
    if (sC) initialCachedClassrooms = JSON.parse(sC);
    const sE = localStorage.getItem('math_liki_exams');
    if (sE) initialCachedExams = JSON.parse(sE);
    const sB = localStorage.getItem(ADMIN_BROADCASTS_CACHE_KEY);
    if (sB) initialCachedBroadcasts = JSON.parse(sB);
  } catch {}

  const stateAccumulator: DatabaseState = {
    version: 1,
    lastUpdated: new Date().toISOString(),
    users: [DEFAULT_ADMIN_PROFILE],
    classrooms: initialCachedClassrooms
      .filter((c) => c && c.id && !deletedClassIdsSet.has(c.id))
      .map((c) => ({
        ...c,
        assignedExamIds: (c.assignedExamIds || []).filter((eid) => !deletedExamIdsSet.has(eid)),
      })),
    submissions: [],
    cheatLogs: [],
    classroomLessons: [],
    classroomMessages: {},
    exams: initialCachedExams.filter((e) => e && e.id && e.id !== 'exam_bgd_2025_01' && !deletedExamIdsSet.has(e.id)),
    questionBank: [],
    liveQuizzes: [],
    gameQuestions: [],
    gameLeaderboard: {},
    deletedExamIds: Array.from(deletedExamIdsSet),
    deletedCheatLogIds: Array.from(deletedCheatLogIdsSet),
    adminBroadcasts: initialCachedBroadcasts.filter((b) => b && b.id && !deletedBroadcastIdsSet.has(b.id)),
    deletedBroadcastIds: Array.from(deletedBroadcastIdsSet),
  };

  const dispatchUpdate = () => {
    stateAccumulator.version += 1;
    stateAccumulator.lastUpdated = new Date().toISOString();
    stateAccumulator.deletedExamIds = Array.from(deletedExamIdsSet);
    stateAccumulator.deletedCheatLogIds = Array.from(deletedCheatLogIdsSet);
    stateAccumulator.deletedBroadcastIds = Array.from(deletedBroadcastIdsSet);
    onRemoteUpdate({ ...stateAccumulator });
  };

  activeAccumulatorRef = stateAccumulator;
  activeDispatchRef = dispatchUpdate;

  const firestoreUnsubs: Array<() => void> = [];
  let listenersDetached = false;
  const detachAllFirestoreListeners = () => {
    if (listenersDetached) return;
    listenersDetached = true;
    while (firestoreUnsubs.length > 0) {
      const fn = firestoreUnsubs.pop();
      try {
        fn?.();
      } catch {}
    }
  };
  const registerUnsub = (fn: () => void) => {
    if (listenersDetached) {
      try {
        fn();
      } catch {}
      return fn;
    }
    firestoreUnsubs.push(fn);
    return fn;
  };
  const handleListenerError = (label: string, err: unknown) => {
    if (isFirestoreQuotaError(err)) {
      markFirestoreQuotaExhausted(label);
      detachAllFirestoreListeners();
      return;
    }
    console.warn(`Lỗi Firestore ${label} onSnapshot:`, err);
  };
  const quotaBlockedOnStart = !ENABLE_CLIENT_FIRESTORE_LISTENERS || isFirestoreQuotaCoolingDown();
  const noopUnsub = () => {};

  // 1. Lắng nghe thay đổi User trên Firestore Real-time (ẩn mật khẩu plaintext)
  let hasFirestoreUsersSnapshot = false;
  const unsubUsers = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(collection(db, 'users'), (snapshot) => {
    hasFirestoreUsersSnapshot = true;
    const usersList: UserProfile[] = [];
    snapshot.forEach((d) => {
      const raw = d.data() as UserProfile;
      if (raw) {
        const { password: _drop, passwordHash: _hash, ...safe } = raw as any;
        usersList.push({ ...safe, hasPassword: Boolean(raw.hasPassword || _hash || _drop) });
      }
    });

    const filteredUsers = usersList.filter((u) => u.id !== 'usr_admin_01');
    if (!filteredUsers.some((u) => u.id === DEFAULT_ADMIN_PROFILE.id)) {
      filteredUsers.unshift(DEFAULT_ADMIN_PROFILE);
    }

    stateAccumulator.users = filteredUsers;
    dispatchUpdate();
  }, (err) => {
    handleListenerError('users', err);
  }));

  // 2. Lắng nghe thay đổi Lớp học trên Firestore Real-time
  let hasFirestoreExamsServerSnapshot = false;
  let firestoreExamIdSet = new Set<string>();
  let hasFirestoreClassroomsServerSnapshot = false;
  let firestoreClassroomIdSet = new Set<string>();
  let hasServerSyncCompleted = false;
  let lastServerExamIdSet = new Set<string>();

  const unsubDeletedClassroomsMeta = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(doc(db, 'meta', 'deleted_classrooms'), (docSnap) => {
    if (!docSnap.exists()) return;
    const ids = Array.isArray(docSnap.data()?.ids) ? docSnap.data()?.ids : [];
    let added = false;
    ids.forEach((id: unknown) => {
      if (typeof id === 'string' && id && !deletedClassIdsSet.has(id)) {
        deletedClassIdsSet.add(id);
        added = true;
      }
    });
    if (added) {
      persistDeletedClassIds();
      stateAccumulator.classrooms = stateAccumulator.classrooms.filter((c) => !deletedClassIdsSet.has(c.id));
      stateAccumulator.classroomLessons = stateAccumulator.classroomLessons.filter(
        (l) => !l.classId || !deletedClassIdsSet.has(l.classId)
      );
      try {
        localStorage.setItem('math_liki_classrooms', JSON.stringify(stateAccumulator.classrooms));
      } catch {}
      dispatchUpdate();
    }
  }, (err) => {
    handleListenerError('meta/deleted_classrooms', err);
  }));

  const unsubDeletedLessonsMeta = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(doc(db, 'meta', 'deleted_lessons'), (docSnap) => {
    if (!docSnap.exists()) return;
    const ids = Array.isArray(docSnap.data()?.ids) ? docSnap.data()?.ids : [];
    let added = false;
    ids.forEach((id: unknown) => {
      if (typeof id === 'string' && id && !deletedLessonIdsSet.has(id)) {
        deletedLessonIdsSet.add(id);
        added = true;
      }
    });
    if (added) {
      persistDeletedLessonIds();
      stateAccumulator.classroomLessons = stateAccumulator.classroomLessons.filter(
        (l) => !deletedLessonIdsSet.has(l.id)
      );
      dispatchUpdate();
    }
  }, (err) => {
    handleListenerError('meta/deleted_lessons', err);
  }));

  const unsubClassrooms = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(collection(db, 'classrooms'), (snapshot) => {
    // Bỏ qua snapshot cũ từ server khi máy vừa thực hiện lưu lớp học (< 6s)
    if (snapshot.metadata.hasPendingWrites === false && Date.now() - lastClassroomSaveAt < 6000) {
      return;
    }

    const list: Classroom[] = [];
    const nextFirestoreClassIds = new Set<string>();
    snapshot.forEach((d) => {
      const c = d.data() as Classroom;
      if (c && c.id && !deletedClassIdsSet.has(c.id)) {
        list.push(c);
        nextFirestoreClassIds.add(c.id);
      }
    });

    if (!snapshot.metadata.fromCache) {
      hasFirestoreClassroomsServerSnapshot = true;
      firestoreClassroomIdSet = nextFirestoreClassIds;
    }

    const removedClassIds = new Set<string>();
    let addedDeletion = false;
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        removedClassIds.add(change.doc.id);
        if (!snapshot.metadata.fromCache && Date.now() - lastClassroomSaveAt >= 6000) {
          if (!deletedClassIdsSet.has(change.doc.id)) {
            deletedClassIdsSet.add(change.doc.id);
            addedDeletion = true;
          }
        }
      }
    });
    if (addedDeletion) persistDeletedClassIds();

    if (list.length > 0 || removedClassIds.size > 0 || !snapshot.metadata.fromCache) {
      const classMap = new Map<string, Classroom>();
      stateAccumulator.classrooms.forEach((c) => {
        if (
          c &&
          c.id &&
          !removedClassIds.has(c.id) &&
          !deletedClassIdsSet.has(c.id) &&
          (!hasFirestoreClassroomsServerSnapshot || nextFirestoreClassIds.has(c.id) || Date.now() - lastClassroomSaveAt < 6000)
        ) {
          classMap.set(c.id, c);
        }
      });
      list.forEach((c) => {
        const existing = classMap.get(c.id);
        // Nếu cặp (classId, examId) vừa được gỡ hoặc giao cục bộ thì giữ nguyên trạng thái mới nhất
        const cleanedRemoteAssigned = (c.assignedExamIds || []).filter(
          (eid) => !deletedExamIdsSet.has(eid) && !isClassExamRecentlyRemoved(c.id, eid)
        );
        const keptLocalAssigned = (existing?.assignedExamIds || []).filter(
          (eid) => isClassExamRecentlyAssigned(c.id, eid) && !deletedExamIdsSet.has(eid)
        );
        const withRankingPreserved = preserveNewerClassroomRankingFields(existing, {
          ...c,
          assignedExamIds: Array.from(new Set([...cleanedRemoteAssigned, ...keptLocalAssigned])),
        });
        classMap.set(c.id, withRankingPreserved);
      });
      const sanitized = sanitizeClassroomLinksWithExams(
        Array.from(classMap.values()),
        stateAccumulator.exams
      );
      if (JSON.stringify(sanitized.classrooms) !== JSON.stringify(stateAccumulator.classrooms)) {
        stateAccumulator.classrooms = sanitized.classrooms;
        try {
          localStorage.setItem('math_liki_classrooms', JSON.stringify(stateAccumulator.classrooms));
        } catch {}
        dispatchUpdate();
      }
    }
  }, (err) => {
    handleListenerError('classrooms', err);
  }));

  // 3. Lắng nghe Bài nộp thi trên Firestore Real-time (giới hạn 500 để bảo vệ quota đọc)
  const unsubSubmissions = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(query(collection(db, 'submissions'), limit(500)), (snapshot) => {
    let removedUpdated = false;
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        if (!deletedSubmissionIdsSet.has(change.doc.id)) {
          deletedSubmissionIdsSet.add(change.doc.id);
          removedUpdated = true;
        }
      }
    });
    if (removedUpdated) {
      persistDeletedSubmissionIds();
    }

    const list: StudentExamSubmission[] = [];
    snapshot.forEach((d) => {
      const sub = d.data() as StudentExamSubmission;
      if (
        sub &&
        sub.id &&
        !deletedSubmissionIdsSet.has(sub.id) &&
        !deletedExamIdsSet.has(sub.examId) &&
        !isPracticeWrongBankSubmission(sub)
      ) {
        list.push(sub);
      }
    });
    list.sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());
    stateAccumulator.submissions = list;
    dispatchUpdate();
  }, (err) => {
    handleListenerError('submissions', err);
  }));

  // 4. Lắng nghe Nhật ký gian lận thi trên Firestore Real-time (giới hạn 200 để bảo vệ quota đọc)
  const unsubCheatLogs = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(query(collection(db, 'cheatLogs'), limit(200)), (snapshot) => {
    let removedUpdated = false;
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        if (!deletedCheatLogIdsSet.has(change.doc.id)) {
          deletedCheatLogIdsSet.add(change.doc.id);
          removedUpdated = true;
        }
      }
    });
    if (removedUpdated) {
      persistDeletedCheatLogIds();
    }

    const list: CheatLog[] = [];
    snapshot.forEach((d) => {
      const log = d.data() as CheatLog;
      if (log && log.id && !deletedCheatLogIdsSet.has(log.id) && !deletedExamIdsSet.has(log.examId)) {
        list.push(log);
      }
    });
    list.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
    stateAccumulator.cheatLogs = list;
    dispatchUpdate();
  }, (err) => {
    handleListenerError('cheatLogs', err);
  }));

  // 5. Lắng nghe Bài học đăng bởi giáo viên trên Firestore Real-time (Đồng bộ ngay tới học sinh)
  const unsubLessons = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(collection(db, 'lessons'), (snapshot) => {
    let addedLessonDel = false;
    const removedLessonIds = new Set<string>();
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        removedLessonIds.add(change.doc.id);
        if (!snapshot.metadata.fromCache && !deletedLessonIdsSet.has(change.doc.id)) {
          deletedLessonIdsSet.add(change.doc.id);
          addedLessonDel = true;
        }
      }
    });
    if (addedLessonDel) persistDeletedLessonIds();

    const list: ClassroomLesson[] = [];
    snapshot.forEach((d) => {
      const l = d.data() as ClassroomLesson;
      if (l && l.id && !deletedLessonIdsSet.has(l.id) && (!l.classId || !deletedClassIdsSet.has(l.classId))) {
        list.push(l);
      }
    });

    const lessonMap = new Map<string, ClassroomLesson>();
    stateAccumulator.classroomLessons.forEach((l) => {
      if (
        l &&
        l.id &&
        !removedLessonIds.has(l.id) &&
        !deletedLessonIdsSet.has(l.id) &&
        (!l.classId || !deletedClassIdsSet.has(l.classId))
      ) {
        lessonMap.set(l.id, l);
      }
    });
    list.forEach((l) => lessonMap.set(l.id, l));
    const mergedLessons = Array.from(lessonMap.values());
    if (JSON.stringify(mergedLessons) !== JSON.stringify(stateAccumulator.classroomLessons)) {
      stateAccumulator.classroomLessons = mergedLessons;
      dispatchUpdate();
    }
  }, (err) => {
    handleListenerError('lessons', err);
  }));

  // 5a. Lắng nghe danh sách đề thi đã xóa trên Firestore Real-time (meta/deleted_exams)
  const unsubDeletedExamsMeta = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(doc(db, 'meta', 'deleted_exams'), (docSnap) => {
    if (!docSnap.exists()) return;
    const data = docSnap.data();
    const ids = Array.isArray(data?.ids) ? data.ids : [];
    let addedNewDeletion = false;
    ids.forEach((id: unknown) => {
      if (typeof id === 'string' && id && !isExamRecentlySaved(id) && !deletedExamIdsSet.has(id)) {
        deletedExamIdsSet.add(id);
        addedNewDeletion = true;
      }
    });
    if (addedNewDeletion) {
      persistDeletedExamIds();
      stateAccumulator.exams = stateAccumulator.exams.filter((e) => e && e.id && !deletedExamIdsSet.has(e.id));
      stateAccumulator.submissions = stateAccumulator.submissions.filter((s) => !deletedExamIdsSet.has(s.examId));
      stateAccumulator.cheatLogs = stateAccumulator.cheatLogs.filter((c) => !deletedExamIdsSet.has(c.examId));
      stateAccumulator.classrooms = stateAccumulator.classrooms.map((cls) => ({
        ...cls,
        assignedExamIds: (cls.assignedExamIds || []).filter((eid) => !deletedExamIdsSet.has(eid)),
      }));
      writeExamsCacheSafe(stateAccumulator.exams);
      try {
        localStorage.setItem('math_liki_classrooms', JSON.stringify(stateAccumulator.classrooms));
      } catch {}
      dispatchUpdate();
    }
  }, (err) => {
    handleListenerError('meta/deleted_exams', err);
  }));

  const scheduleExamImageCloudMigration = (examsToCheck: Exam[]) => {
    examsToCheck.forEach((ex) => {
      if (!ex || !ex.id || deletedExamIdsSet.has(ex.id)) return;
      if (examNeedsImageCloudSync(ex) && !migratedImageExamIds.has(ex.id)) {
        migratedImageExamIds.add(ex.id);
        persistExamImagesEverywhere(ex)
          .then((res) => {
            if (res.changed && !deletedExamIdsSet.has(ex.id)) {
              return dbSaveExam(res.exam);
            }
          })
          .catch(() => {});
      }
    });
  };

  // Kiểm tra đồng bộ ảnh ngay khi nạp cache localStorage lúc khởi động
  if (stateAccumulator.exams.length > 0) {
    scheduleExamImageCloudMigration(stateAccumulator.exams);
  }

  // 5b. Lắng nghe Đề thi trên Firestore Real-time (chống hồi sinh đề đã xóa và giữ sạch liên kết lớp học)
  const unsubExams = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(collection(db, 'exams'), (snapshot) => {
    let removedAnyExam = false;
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed' && !isExamRecentlySaved(change.doc.id)) {
        deletedExamIdsSet.add(change.doc.id);
        recentlySavedExamIds.delete(change.doc.id);
        removedAnyExam = true;
      }
    });
    if (removedAnyExam) {
      persistDeletedExamIds();
    }

    const list: Exam[] = [];
    const nextFirestoreIds = new Set<string>();
    snapshot.forEach((d) => {
      const data = d.data() as Exam;
      if (data && data.id && data.id !== 'exam_bgd_2025_01' && !deletedExamIdsSet.has(data.id)) {
        list.push(data);
        nextFirestoreIds.add(data.id);
      }
    });

    if (!snapshot.metadata.fromCache) {
      hasFirestoreExamsServerSnapshot = true;
      firestoreExamIdSet = nextFirestoreIds;
    }

    let merged = mergeNonDeletedExams(stateAccumulator.exams, list);
    // Nếu cả Firestore Server và Express Server đều đã phản hồi và xác nhận đề không tồn tại ở cả 2 nơi -> xóa khỏi cache
    if (hasFirestoreExamsServerSnapshot && hasServerSyncCompleted) {
      merged = merged.filter((ex) => {
        if (nextFirestoreIds.has(ex.id) || lastServerExamIdSet.has(ex.id) || isExamRecentlySaved(ex.id)) {
          return true;
        }
        deletedExamIdsSet.add(ex.id);
        return false;
      });
      persistDeletedExamIds();
    }

    const sanitized = sanitizeClassroomLinksWithExams(stateAccumulator.classrooms, merged);
    stateAccumulator.exams = sanitized.exams;
    stateAccumulator.classrooms = sanitized.classrooms;

    if (deletedExamIdsSet.size > 0) {
      stateAccumulator.submissions = stateAccumulator.submissions.filter((s) => !deletedExamIdsSet.has(s.examId));
      stateAccumulator.cheatLogs = stateAccumulator.cheatLogs.filter((c) => !deletedExamIdsSet.has(c.examId));
    }

    writeExamsCacheSafe(stateAccumulator.exams);
    try {
      localStorage.setItem('math_liki_classrooms', JSON.stringify(stateAccumulator.classrooms));
    } catch {}
    dispatchUpdate();
    scheduleExamImageCloudMigration(stateAccumulator.exams);
  }, (err) => {
    handleListenerError('exams', err);
  }));

  // 5c. Đọc dự phòng 1 lần từ published_exams cũ CHỈ khi cả Firestore exams & Server chưa có đề (tiết kiệm quota đọc Firestore lúc khởi động)
  const legacyPublishedTimer = setTimeout(() => {
    if (
      !ENABLE_CLIENT_FIRESTORE_LISTENERS ||
      isFirestoreQuotaCoolingDown() ||
      stateAccumulator.exams.length > 0 ||
      firestoreExamIdSet.size > 0 ||
      lastServerExamIdSet.size > 0
    ) {
      return;
    }
    dbFetchPublishedExams()
      .then((legacyPublished) => {
        if (legacyPublished.length === 0) return;
        if (hasFirestoreExamsServerSnapshot || hasServerSyncCompleted) {
          const liveIds = new Set([...firestoreExamIdSet, ...lastServerExamIdSet]);
          const allowedLegacy = legacyPublished.filter(
            (ex) => !deletedExamIdsSet.has(ex.id) && (liveIds.size === 0 || liveIds.has(ex.id))
          );
          if (allowedLegacy.length === 0) return;
          const merged = mergeNonDeletedExams(stateAccumulator.exams, allowedLegacy);
          if (merged.length !== stateAccumulator.exams.length) {
            stateAccumulator.exams = merged;
            writeExamsCacheSafe(stateAccumulator.exams);
            dispatchUpdate();
          }
          return;
        }
        const merged = mergeNonDeletedExams(stateAccumulator.exams, legacyPublished);
        if (merged.length !== stateAccumulator.exams.length) {
          stateAccumulator.exams = merged;
          writeExamsCacheSafe(stateAccumulator.exams);
          dispatchUpdate();
        }
      })
      .catch((err) => {
        console.warn('Lỗi đọc dự phòng published_exams:', err);
      });
  }, 2500);

  // 5d. Lắng nghe Ngân hàng câu hỏi & Đấu trường Live Quiz trên Firestore (có giới hạn để bảo vệ quota đọc)
  const unsubQuestionBank = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(query(collection(db, 'question_bank'), limit(300)), (snapshot) => {
    const items: QuestionBankItem[] = [];
    snapshot.forEach((d) => {
      const it = d.data() as QuestionBankItem;
      if (it && it.id) items.push(it);
    });
    stateAccumulator.questionBank = items;
    dispatchUpdate();
  }, (err) => {
    handleListenerError('question_bank', err);
  }));

  const unsubGameQuestions = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(
    query(collection(db, 'game_questions'), limit(300)),
    (snapshot) => {
      const map = new Map<string, GameQuestion>();
      (stateAccumulator.gameQuestions || []).forEach((q) => {
        if (q && q.id && !DELETED_GAME_QUESTION_IDS.has(q.id)) map.set(q.id, q);
      });
      snapshot.forEach((d) => {
        const q = d.data() as GameQuestion;
        if (q && q.id && !DELETED_GAME_QUESTION_IDS.has(q.id)) {
          map.set(q.id, q);
        }
      });
      const nextList = Array.from(map.values()).sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      if (JSON.stringify(nextList) !== JSON.stringify(stateAccumulator.gameQuestions || [])) {
        stateAccumulator.gameQuestions = nextList;
        dispatchUpdate();
      }
    },
    (err) => {
      handleListenerError('game_questions', err);
    }
  ));

  const unsubGameLeaderboard = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(
    query(collection(db, 'game_leaderboard'), limit(500)),
    (snapshot) => {
      const nextMap: Record<string, GamePlayerStats> = {
        ...(stateAccumulator.gameLeaderboard || {}),
      };
      let changed = false;
      snapshot.forEach((d) => {
        const raw = d.data() as GamePlayerStats;
        const sid = String(raw?.studentId || d.id || '').trim();
        if (!raw || !sid) return;
        const key = safeGamePlayerKey(sid);
        const prev = nextMap[key];
        const prevSolved = Array.isArray(prev?.answeredCorrectQuestionIds)
          ? prev.answeredCorrectQuestionIds.filter((x): x is string => typeof x === 'string')
          : [];
        const rawSolved = Array.isArray(raw.answeredCorrectQuestionIds)
          ? raw.answeredCorrectQuestionIds.filter((x): x is string => typeof x === 'string')
          : [];
        const mergedSolved = Array.from(new Set<string>([...prevSolved, ...rawSolved])).slice(-5000);
        const merged: GamePlayerStats = {
          ...prev,
          ...raw,
          studentId: raw.studentId || prev?.studentId || sid,
          totalAnswered: Math.max(Number(prev?.totalAnswered) || 0, Number(raw.totalAnswered) || 0),
          totalCorrect: Math.max(Number(prev?.totalCorrect) || 0, Number(raw.totalCorrect) || 0),
          totalScore: Math.max(Number(prev?.totalScore) || 0, Number(raw.totalScore) || 0),
          bestStreak: Math.max(Number(prev?.bestStreak) || 0, Number(raw.bestStreak) || 0),
          gamesPlayed: Math.max(Number(prev?.gamesPlayed) || 0, Number(raw.gamesPlayed) || 0),
          answeredCorrectQuestionIds: mergedSolved,
        };
        if (!prev || JSON.stringify(merged) !== JSON.stringify(prev)) {
          nextMap[key] = merged;
          changed = true;
        }
      });
      if (changed) {
        stateAccumulator.gameLeaderboard = nextMap;
        dispatchUpdate();
      }
    },
    (err) => {
      handleListenerError('game_leaderboard', err);
    }
  ));

  const unsubLiveQuizzes = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(query(collection(db, 'live_quizzes'), limit(40)), (snapshot) => {
    if (snapshot.metadata.fromCache && Date.now() - lastLiveQuizSaveAt < 5000) {
      return;
    }
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        const savedTs = recentlySavedLiveQuizAt.get(change.doc.id) || 0;
        if (Date.now() - savedTs > 10000) {
          deletedLiveQuizIdsSet.add(change.doc.id);
        }
      }
    });
    persistDeletedLiveQuizIds();

    const lqMap = new Map<string, LiveQuizSession>();
    const now = Date.now();
    (stateAccumulator.liveQuizzes || []).forEach((q) => {
      if (!q || !q.id || deletedLiveQuizIdsSet.has(q.id) || (q.classId && deletedClassIdsSet.has(q.classId))) return;
      const savedTs = recentlySavedLiveQuizAt.get(q.id) || 0;
      if (now - savedTs < 10000) {
        lqMap.set(q.id, q);
      }
    });

    snapshot.forEach((d) => {
      const q = d.data() as LiveQuizSession;
      if (q && q.id && !deletedLiveQuizIdsSet.has(q.id) && (!q.classId || !deletedClassIdsSet.has(q.classId))) {
        const existing = (stateAccumulator.liveQuizzes || []).find((it) => it.id === q.id);
        lqMap.set(q.id, pickMoreProgressedLiveQuizSession(existing, q));
      }
    });
    const list = Array.from(lqMap.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    if (JSON.stringify(list) !== JSON.stringify(stateAccumulator.liveQuizzes || [])) {
      stateAccumulator.liveQuizzes = list;
      dispatchUpdate();
    }
  }, (err) => {
    handleListenerError('live_quizzes', err);
  }));

  // 6. Lắng nghe Tin nhắn chat nhóm lớp trên Firestore Real-time (giới hạn 300 để bảo vệ quota đọc)
  const unsubMessages = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(query(collection(db, 'messages'), limit(300)), (snapshot) => {
    // Nếu có tài liệu bị xóa trên Firestore thì đánh dấu để không tái xuất hiện
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        deletedMessageIdsSet.add(change.doc.id);
      }
    });

    const map: Record<string, Map<string, ClassroomChatMessage>> = {};

    // Giữ lại các tin nhắn hiện có từ stateAccumulator (loại trừ tin đã xóa)
    for (const [cId, msgs] of Object.entries(stateAccumulator.classroomMessages || {})) {
      if (!map[cId]) map[cId] = new Map();
      msgs.forEach((m) => {
        if (m && m.id && !deletedMessageIdsSet.has(m.id)) {
          map[cId].set(m.id, m);
        }
      });
    }

    // Nạp tin nhắn từ snapshot Firestore
    snapshot.forEach((d) => {
      const data = d.data() as ClassroomChatMessage & { classId?: string };
      if (!data || !data.id || deletedMessageIdsSet.has(data.id)) return;
      const cId = data.classId || 'cls_12a1';
      if (!map[cId]) {
        map[cId] = new Map();
      }
      map[cId].set(data.id, data);
    });

    const nextMessages: Record<string, ClassroomChatMessage[]> = {};
    for (const cId in map) {
      nextMessages[cId] = Array.from(map[cId].values()).sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
    }
    stateAccumulator.classroomMessages = nextMessages;
    dispatchUpdate();
  }, (err) => {
    handleListenerError('messages', err);
  }));

  // 6b. Lắng nghe Thông báo chung của Admin trên Firestore Real-time (giới hạn 50 để bảo vệ quota đọc)
  const unsubBroadcasts = quotaBlockedOnStart
    ? noopUnsub
    : registerUnsub(onSnapshot(query(collection(db, 'admin_broadcasts'), limit(50)), (snapshot) => {
    let removedUpdated = false;
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed' && !deletedBroadcastIdsSet.has(change.doc.id)) {
        deletedBroadcastIdsSet.add(change.doc.id);
        removedUpdated = true;
      }
    });
    if (removedUpdated) {
      persistDeletedBroadcastIds();
    }

    const incoming: AdminBroadcastMessage[] = [];
    snapshot.forEach((d) => {
      const item = d.data() as AdminBroadcastMessage;
      if (item && item.id && !deletedBroadcastIdsSet.has(item.id)) {
        incoming.push(item);
      }
    });

    const filteredExisting = (stateAccumulator.adminBroadcasts || []).filter((b) => !deletedBroadcastIdsSet.has(b.id));
    stateAccumulator.adminBroadcasts = mergeAdminBroadcastLists(filteredExisting, incoming);
    try {
      localStorage.setItem(ADMIN_BROADCASTS_CACHE_KEY, JSON.stringify(stateAccumulator.adminBroadcasts));
    } catch {}
    dispatchUpdate();
  }, (err) => {
    handleListenerError('admin_broadcasts', err);
  }));

  // 7. Polling dự phòng thông minh: kiểm tra /api/db/version trước, chỉ tải full /api/db/state khi version thay đổi
  let lastSyncedServerVersion = -1;
  const fallbackPoll = async (forceFull = false) => {
    try {
      if (!forceFull && lastSyncedServerVersion >= 0) {
        const vRes = await fetch('/api/db/version', { headers: { 'Cache-Control': 'no-cache' } });
        if (vRes.ok) {
          const vJson = await vRes.json();
          if (vJson?.success && typeof vJson.version === 'number' && vJson.version === lastSyncedServerVersion) {
            return;
          }
        }
      }
      const res = await fetch('/api/db/state', {
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (res.ok) {
        const json = await res.json();
        const nextServerVersion = typeof json.version === 'number' ? json.version : null;
        if (json.success && json.data) {
          let hasChanges = false;

          // Đồng bộ danh sách đề đã bị xóa từ Server (trừ đề vừa mới tạo/lưu lại)
          if (Array.isArray(json.data.deletedExamIds)) {
            let deletedUpdated = false;
            json.data.deletedExamIds.forEach((delId: unknown) => {
              if (typeof delId === 'string' && delId && !isExamRecentlySaved(delId) && !deletedExamIdsSet.has(delId)) {
                deletedExamIdsSet.add(delId);
                deletedUpdated = true;
              }
            });
            if (deletedUpdated) {
              persistDeletedExamIds();
              stateAccumulator.exams = stateAccumulator.exams.filter((e) => e && e.id && !deletedExamIdsSet.has(e.id));
              stateAccumulator.submissions = stateAccumulator.submissions.filter((s) => !deletedExamIdsSet.has(s.examId));
              stateAccumulator.cheatLogs = stateAccumulator.cheatLogs.filter((c) => !deletedExamIdsSet.has(c.examId));
              stateAccumulator.classrooms = stateAccumulator.classrooms.map((cls) => ({
                ...cls,
                assignedExamIds: (cls.assignedExamIds || []).filter((eid) => !deletedExamIdsSet.has(eid)),
              }));
              writeExamsCacheSafe(stateAccumulator.exams);
              hasChanges = true;
            }
          }

          // Đồng bộ danh sách bài nộp đã bị xóa từ Server
          if (Array.isArray(json.data.deletedSubmissionIds)) {
            let deletedSubUpdated = false;
            json.data.deletedSubmissionIds.forEach((delId: unknown) => {
              if (typeof delId === 'string' && delId && !deletedSubmissionIdsSet.has(delId)) {
                deletedSubmissionIdsSet.add(delId);
                deletedSubUpdated = true;
              }
            });
            if (deletedSubUpdated) {
              persistDeletedSubmissionIds();
              const filteredSubs = stateAccumulator.submissions.filter((s) => !deletedSubmissionIdsSet.has(s.id));
              if (filteredSubs.length !== stateAccumulator.submissions.length) {
                stateAccumulator.submissions = filteredSubs;
              }
              hasChanges = true;
            }
          }

          // Đồng bộ danh sách nhật ký thi đã bị xóa từ Server
          if (Array.isArray(json.data.deletedCheatLogIds)) {
            let deletedCheatUpdated = false;
            json.data.deletedCheatLogIds.forEach((delId: unknown) => {
              if (typeof delId === 'string' && delId && !deletedCheatLogIdsSet.has(delId)) {
                deletedCheatLogIdsSet.add(delId);
                deletedCheatUpdated = true;
              }
            });
            if (deletedCheatUpdated) {
              persistDeletedCheatLogIds();
              const filteredLogs = stateAccumulator.cheatLogs.filter((c) => !deletedCheatLogIdsSet.has(c.id));
              if (filteredLogs.length !== stateAccumulator.cheatLogs.length) {
                stateAccumulator.cheatLogs = filteredLogs;
              }
              hasChanges = true;
            }
          }

          // Đồng bộ Bài nộp thi (submissions) từ Server DB (đảm bảo dữ liệu đầy đủ khi tắt Firestore listener để tiết kiệm lượt đọc)
          if (Array.isArray(json.data.submissions)) {
            const subMap = new Map<string, StudentExamSubmission>();
            (stateAccumulator.submissions || []).forEach((s) => {
              if (
                s &&
                s.id &&
                !deletedSubmissionIdsSet.has(s.id) &&
                !deletedExamIdsSet.has(s.examId) &&
                !isPracticeWrongBankSubmission(s)
              ) {
                subMap.set(s.id, s);
              }
            });
            (json.data.submissions as StudentExamSubmission[]).forEach((s) => {
              if (
                s &&
                s.id &&
                !deletedSubmissionIdsSet.has(s.id) &&
                !deletedExamIdsSet.has(s.examId) &&
                !isPracticeWrongBankSubmission(s)
              ) {
                subMap.set(s.id, s);
              }
            });
            const mergedSubs = Array.from(subMap.values()).sort(
              (a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime()
            );
            if (
              mergedSubs.length !== stateAccumulator.submissions.length ||
              JSON.stringify(mergedSubs) !== JSON.stringify(stateAccumulator.submissions)
            ) {
              stateAccumulator.submissions = mergedSubs;
              hasChanges = true;
            }
          }

          // Đồng bộ Nhật ký giám sát thi (cheatLogs) từ Server DB
          if (Array.isArray(json.data.cheatLogs)) {
            const logMap = new Map<string, CheatLog>();
            (stateAccumulator.cheatLogs || []).forEach((l) => {
              if (l && l.id && !deletedCheatLogIdsSet.has(l.id) && !deletedExamIdsSet.has(l.examId)) {
                logMap.set(l.id, l);
              }
            });
            (json.data.cheatLogs as CheatLog[]).forEach((l) => {
              if (l && l.id && !deletedCheatLogIdsSet.has(l.id) && !deletedExamIdsSet.has(l.examId)) {
                logMap.set(l.id, l);
              }
            });
            const mergedLogs = Array.from(logMap.values()).sort(
              (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
            );
            if (
              mergedLogs.length !== stateAccumulator.cheatLogs.length ||
              JSON.stringify(mergedLogs) !== JSON.stringify(stateAccumulator.cheatLogs)
            ) {
              stateAccumulator.cheatLogs = mergedLogs;
              hasChanges = true;
            }
          }

          // Đồng bộ Users (hợp nhất an toàn, không bao giờ xóa danh sách tài khoản đã tải từ Firestore)
          if (json.data.users && Array.isArray(json.data.users) && json.data.users.length > 0) {
            const userMap = new Map<string, UserProfile>();
            (stateAccumulator.users || []).forEach((u) => {
              if (u && u.id) userMap.set(u.id, u);
            });
            (json.data.users as UserProfile[]).forEach((su) => {
              if (!su || !su.id || su.id === 'usr_admin_01') return;
              const existing = userMap.get(su.id);
              if (existing) {
                userMap.set(su.id, {
                  ...existing,
                  ...su,
                  hasPassword: Boolean(existing.hasPassword || su.hasPassword),
                });
              } else if (!hasFirestoreUsersSnapshot) {
                userMap.set(su.id, su);
              }
            });
            const mergedUsers = Array.from(userMap.values());
            if (JSON.stringify(mergedUsers) !== JSON.stringify(stateAccumulator.users)) {
              stateAccumulator.users = mergedUsers;
              hasChanges = true;
            }
          }
          if (Array.isArray(json.data.deletedClassIds)) {
            let deletedClassUpdated = false;
            json.data.deletedClassIds.forEach((delId: unknown) => {
              if (typeof delId === 'string' && delId && !deletedClassIdsSet.has(delId)) {
                deletedClassIdsSet.add(delId);
                deletedClassUpdated = true;
              }
            });
            if (deletedClassUpdated) {
              persistDeletedClassIds();
              stateAccumulator.classrooms = stateAccumulator.classrooms.filter((c) => !deletedClassIdsSet.has(c.id));
              stateAccumulator.classroomLessons = stateAccumulator.classroomLessons.filter(
                (l) => !l.classId || !deletedClassIdsSet.has(l.classId)
              );
              try {
                localStorage.setItem('math_liki_classrooms', JSON.stringify(stateAccumulator.classrooms));
              } catch {}
              hasChanges = true;
            }
          }

          if (Array.isArray(json.data.deletedLessonIds)) {
            let deletedLessonUpdated = false;
            json.data.deletedLessonIds.forEach((delId: unknown) => {
              if (typeof delId === 'string' && delId && !deletedLessonIdsSet.has(delId)) {
                deletedLessonIdsSet.add(delId);
                deletedLessonUpdated = true;
              }
            });
            if (deletedLessonUpdated) {
              persistDeletedLessonIds();
              stateAccumulator.classroomLessons = stateAccumulator.classroomLessons.filter(
                (l) => !deletedLessonIdsSet.has(l.id)
              );
              hasChanges = true;
            }
          }

          // Đồng bộ Lớp học (hợp nhất an toàn theo ID, tuyệt đối không ghi đè mất lớp đã nạp từ Firestore)
          if (json.data.classrooms && Array.isArray(json.data.classrooms) && Date.now() - lastClassroomSaveAt > 6000) {
            const serverClasses = (json.data.classrooms as Classroom[]).filter(
              (c) => c && c.id && !deletedClassIdsSet.has(c.id)
            );
            const serverClassIds = new Set(serverClasses.map((c) => c.id));
            const classMap = new Map<string, Classroom>();
            stateAccumulator.classrooms.forEach((c) => {
              if (c && c.id && !deletedClassIdsSet.has(c.id)) {
                if (!hasFirestoreClassroomsServerSnapshot || firestoreClassroomIdSet.has(c.id) || serverClassIds.has(c.id)) {
                  classMap.set(c.id, c);
                }
              }
            });
            serverClasses.forEach((sc) => {
              const existing = classMap.get(sc.id);
              if (existing) {
                const cleanedServerAssigned = (sc.assignedExamIds || []).filter(
                  (eid) => !deletedExamIdsSet.has(eid) && !isClassExamRecentlyRemoved(sc.id, eid)
                );
                const keptLocalAssigned = (existing.assignedExamIds || []).filter(
                  (eid) => isClassExamRecentlyAssigned(sc.id, eid) && !deletedExamIdsSet.has(eid)
                );
                classMap.set(
                  sc.id,
                  preserveNewerClassroomRankingFields(existing, {
                    ...existing,
                    ...sc,
                    assignedExamIds: Array.from(new Set([...cleanedServerAssigned, ...keptLocalAssigned])),
                  })
                );
              } else {
                classMap.set(sc.id, sc);
              }
            });

            const sanitizedCls = sanitizeClassroomLinksWithExams(
              Array.from(classMap.values()),
              stateAccumulator.exams
            );
            const mergedClasses = sanitizedCls.classrooms;
            if (JSON.stringify(mergedClasses) !== JSON.stringify(stateAccumulator.classrooms)) {
              stateAccumulator.classrooms = mergedClasses;
              try {
                localStorage.setItem('math_liki_classrooms', JSON.stringify(mergedClasses));
              } catch {}
              hasChanges = true;
            }
          }
          // Đồng bộ Bài học chuyên đề (hợp nhất thông minh & tôn trọng bài đã xóa)
          if (json.data.classroomLessons && Array.isArray(json.data.classroomLessons)) {
            const lessonMap = new Map<string, ClassroomLesson>();
            stateAccumulator.classroomLessons.forEach((l) => {
              if (l && l.id && !deletedLessonIdsSet.has(l.id) && (!l.classId || !deletedClassIdsSet.has(l.classId))) {
                lessonMap.set(l.id, l);
              }
            });
            json.data.classroomLessons.forEach((l: ClassroomLesson) => {
              if (l && l.id && !deletedLessonIdsSet.has(l.id) && (!l.classId || !deletedClassIdsSet.has(l.classId))) {
                lessonMap.set(l.id, l);
              }
            });
            const merged = Array.from(lessonMap.values());
            if (JSON.stringify(merged) !== JSON.stringify(stateAccumulator.classroomLessons)) {
              stateAccumulator.classroomLessons = merged;
              hasChanges = true;
            }
          }
          // Đồng bộ Đề thi (TUYỆT ĐỐI KHÔNG tự động hồi sinh đề đã xóa lên Server)
          if (json.data.exams && Array.isArray(json.data.exams)) {
            const serverExams = (json.data.exams as Exam[]).filter(
              (ex) => ex && ex.id && ex.id !== 'exam_bgd_2025_01' && !deletedExamIdsSet.has(ex.id)
            );
            const serverExamIds = new Set(serverExams.map((e) => e.id));
            hasServerSyncCompleted = true;
            lastServerExamIdSet = serverExamIds;

            let mergedExams = mergeNonDeletedExams(stateAccumulator.exams, serverExams);
            if (hasFirestoreExamsServerSnapshot) {
              let removedGhost = false;
              mergedExams = mergedExams.filter((ex) => {
                if (firestoreExamIdSet.has(ex.id) || serverExamIds.has(ex.id) || isExamRecentlySaved(ex.id)) {
                  return true;
                }
                deletedExamIdsSet.add(ex.id);
                removedGhost = true;
                return false;
              });
              if (removedGhost) persistDeletedExamIds();
            }

            const sanitizedAfterExamSync = sanitizeClassroomLinksWithExams(
              stateAccumulator.classrooms,
              mergedExams
            );
            mergedExams = sanitizedAfterExamSync.exams;

            if (
              mergedExams.length !== stateAccumulator.exams.length ||
              JSON.stringify(mergedExams) !== JSON.stringify(stateAccumulator.exams) ||
              JSON.stringify(sanitizedAfterExamSync.classrooms) !== JSON.stringify(stateAccumulator.classrooms)
            ) {
              stateAccumulator.exams = mergedExams;
              stateAccumulator.classrooms = sanitizedAfterExamSync.classrooms;
              writeExamsCacheSafe(mergedExams);
              try {
                localStorage.setItem('math_liki_classrooms', JSON.stringify(stateAccumulator.classrooms));
              } catch {}
              hasChanges = true;
            }

            // Chỉ đồng bộ ảnh còn thiếu lên Cloud cho đề hiện đang tồn tại trên Server (không re-save đề đã xóa)
            mergedExams.forEach((ex) => {
              if (!ex || !ex.id || deletedExamIdsSet.has(ex.id)) return;
              if (serverExamIds.has(ex.id) && examNeedsImageCloudSync(ex) && !migratedImageExamIds.has(ex.id)) {
                migratedImageExamIds.add(ex.id);
                persistExamImagesEverywhere(ex)
                  .then((res) => {
                    if (res.changed && !deletedExamIdsSet.has(ex.id)) {
                      return dbSaveExam(res.exam);
                    }
                  })
                  .catch(() => {});
              }
            });
          }
          // Đồng bộ Tin nhắn chat lớp học (hỗ trợ cả trường hợp xóa hết tin nhắn cuối cùng)
          if (json.data.classroomMessages && typeof json.data.classroomMessages === 'object') {
            const serverMsgs = json.data.classroomMessages as Record<string, ClassroomChatMessage[]>;
            const allClassKeys = new Set([
              ...Object.keys(serverMsgs),
              ...Object.keys(stateAccumulator.classroomMessages || {}),
            ]);
            for (const cId of allClassKeys) {
              const currentList = (stateAccumulator.classroomMessages[cId] || []).filter(
                (m) => m && m.id && !deletedMessageIdsSet.has(m.id)
              );
              const sList = (serverMsgs[cId] || []).filter(
                (m) => m && m.id && !deletedMessageIdsSet.has(m.id)
              );
              const sIds = new Set(sList.map((m) => m.id));
              const msgMap = new Map<string, ClassroomChatMessage>();
              const now = Date.now();
              // Chỉ giữ tin nhắn local nếu chưa có trên server nhưng mới gửi trong 5s gần nhất
              currentList.forEach((m) => {
                if (sIds.has(m.id) || now - new Date(m.timestamp).getTime() < 5000) {
                  msgMap.set(m.id, m);
                }
              });
              sList.forEach((m) => msgMap.set(m.id, m));
              const nextSorted = Array.from(msgMap.values()).sort(
                (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
              );
              if (JSON.stringify(nextSorted) !== JSON.stringify(stateAccumulator.classroomMessages[cId] || [])) {
                stateAccumulator.classroomMessages[cId] = nextSorted;
                hasChanges = true;
              }
            }
          }
          if (Array.isArray(json.data.deletedBroadcastIds)) {
            let delBUpdated = false;
            json.data.deletedBroadcastIds.forEach((delId: unknown) => {
              if (typeof delId === 'string' && delId && !deletedBroadcastIdsSet.has(delId)) {
                deletedBroadcastIdsSet.add(delId);
                delBUpdated = true;
              }
            });
            if (delBUpdated) {
              persistDeletedBroadcastIds();
              stateAccumulator.adminBroadcasts = (stateAccumulator.adminBroadcasts || []).filter(
                (b) => !deletedBroadcastIdsSet.has(b.id)
              );
              hasChanges = true;
            }
          }
          if (Array.isArray(json.data.adminBroadcasts)) {
            const mergedBroadcasts = mergeAdminBroadcastLists(
              stateAccumulator.adminBroadcasts || [],
              json.data.adminBroadcasts as AdminBroadcastMessage[]
            );
            if (JSON.stringify(mergedBroadcasts) !== JSON.stringify(stateAccumulator.adminBroadcasts || [])) {
              stateAccumulator.adminBroadcasts = mergedBroadcasts;
              try {
                localStorage.setItem(ADMIN_BROADCASTS_CACHE_KEY, JSON.stringify(mergedBroadcasts));
              } catch {}
              hasChanges = true;
            }
          }
          if (Array.isArray(json.data.questionBank)) {
            const qbMap = new Map<string, QuestionBankItem>();
            (stateAccumulator.questionBank || []).forEach((it) => qbMap.set(it.id, it));
            (json.data.questionBank as QuestionBankItem[]).forEach((it) => {
              if (it && it.id) qbMap.set(it.id, it);
            });
            const mergedQb = Array.from(qbMap.values());
            if (JSON.stringify(mergedQb) !== JSON.stringify(stateAccumulator.questionBank || [])) {
              stateAccumulator.questionBank = mergedQb;
              hasChanges = true;
            }
          }
          if (Array.isArray(json.data.liveQuizzes)) {
            const lqMap = new Map<string, LiveQuizSession>();
            (stateAccumulator.liveQuizzes || []).forEach((q) => {
              if (q && q.id && !deletedLiveQuizIdsSet.has(q.id) && (!q.classId || !deletedClassIdsSet.has(q.classId))) {
                lqMap.set(q.id, q);
              }
            });
            (json.data.liveQuizzes as LiveQuizSession[]).forEach((q) => {
              if (q && q.id && !deletedLiveQuizIdsSet.has(q.id) && (!q.classId || !deletedClassIdsSet.has(q.classId))) {
                const existing = lqMap.get(q.id);
                lqMap.set(q.id, pickMoreProgressedLiveQuizSession(existing, q));
              }
            });
            const mergedQuizzes = Array.from(lqMap.values())
              .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
              .slice(0, 40);
            if (JSON.stringify(mergedQuizzes) !== JSON.stringify(stateAccumulator.liveQuizzes || [])) {
              stateAccumulator.liveQuizzes = mergedQuizzes;
              hasChanges = true;
            }
          }
          if (Array.isArray(json.data.deletedGameQuestionIds)) {
            let deletedGqChanged = false;
            json.data.deletedGameQuestionIds.forEach((delId: unknown) => {
              if (typeof delId === 'string' && delId && !DELETED_GAME_QUESTION_IDS.has(delId)) {
                DELETED_GAME_QUESTION_IDS.add(delId);
                deletedGqChanged = true;
              }
            });
            if (deletedGqChanged) {
              const filteredGq = (stateAccumulator.gameQuestions || []).filter(
                (it) => it && it.id && !DELETED_GAME_QUESTION_IDS.has(it.id)
              );
              if (filteredGq.length !== (stateAccumulator.gameQuestions || []).length) {
                stateAccumulator.gameQuestions = filteredGq;
              }
              hasChanges = true;
            }
          }
          if (Array.isArray(json.data.gameQuestions)) {
            const gqMap = new Map<string, GameQuestion>();
            (stateAccumulator.gameQuestions || []).forEach((it) => {
              if (it && it.id && !DELETED_GAME_QUESTION_IDS.has(it.id)) gqMap.set(it.id, it);
            });
            (json.data.gameQuestions as GameQuestion[]).forEach((it) => {
              if (it && it.id && !DELETED_GAME_QUESTION_IDS.has(it.id)) gqMap.set(it.id, it);
            });
            const mergedGq = Array.from(gqMap.values()).sort(
              (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
            );
            if (JSON.stringify(mergedGq) !== JSON.stringify(stateAccumulator.gameQuestions || [])) {
              stateAccumulator.gameQuestions = mergedGq;
              hasChanges = true;
            }
          }
          if (json.data.gameLeaderboard && typeof json.data.gameLeaderboard === 'object') {
            const lbMap: Record<string, GamePlayerStats> = {
              ...(stateAccumulator.gameLeaderboard || {}),
            };
            let lbChanged = false;
            Object.entries(json.data.gameLeaderboard as Record<string, GamePlayerStats>).forEach(
              ([k, raw]) => {
                if (!raw || !raw.studentId) return;
                const key = safeGamePlayerKey(raw.studentId || k);
                const prev = lbMap[key];
                const prevSolved = Array.isArray(prev?.answeredCorrectQuestionIds)
                  ? prev.answeredCorrectQuestionIds.filter((x): x is string => typeof x === 'string')
                  : [];
                const rawSolved = Array.isArray(raw.answeredCorrectQuestionIds)
                  ? raw.answeredCorrectQuestionIds.filter((x): x is string => typeof x === 'string')
                  : [];
                const mergedSolved = Array.from(new Set<string>([...prevSolved, ...rawSolved])).slice(-5000);
                const merged: GamePlayerStats = {
                  ...prev,
                  ...raw,
                  totalAnswered: Math.max(Number(prev?.totalAnswered) || 0, Number(raw.totalAnswered) || 0),
                  totalCorrect: Math.max(Number(prev?.totalCorrect) || 0, Number(raw.totalCorrect) || 0),
                  totalScore: Math.max(Number(prev?.totalScore) || 0, Number(raw.totalScore) || 0),
                  bestStreak: Math.max(Number(prev?.bestStreak) || 0, Number(raw.bestStreak) || 0),
                  gamesPlayed: Math.max(Number(prev?.gamesPlayed) || 0, Number(raw.gamesPlayed) || 0),
                  answeredCorrectQuestionIds: mergedSolved,
                };
                if (!prev || JSON.stringify(merged) !== JSON.stringify(prev)) {
                  lbMap[key] = merged;
                  lbChanged = true;
                }
              }
            );
            if (lbChanged) {
              stateAccumulator.gameLeaderboard = lbMap;
              hasChanges = true;
            }
          }
          if (hasChanges) {
            dispatchUpdate();
          }
          if (nextServerVersion !== null) {
            lastSyncedServerVersion = nextServerVersion;
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && !/failed to fetch|networkerror|aborted/i.test(err.message)) {
        console.warn('[dbSync] Lỗi đồng bộ fallbackPoll:', err.message);
      }
    }
  };

  // Kích hoạt nạp ngay lập tức khi mở trang / F5 để không bị trễ
  fallbackPoll(true);

  const pollMs = !ENABLE_CLIENT_FIRESTORE_LISTENERS ? 5000 : Math.max(8000, intervalMs);
  const timer = setInterval(() => fallbackPoll(false), pollMs);

  return () => {
    detachAllFirestoreListeners();
    unsubUsers();
    unsubDeletedClassroomsMeta();
    unsubDeletedLessonsMeta();
    unsubClassrooms();
    unsubSubmissions();
    unsubCheatLogs();
    unsubLessons();
    unsubDeletedExamsMeta();
    unsubExams();
    unsubQuestionBank();
    unsubGameQuestions();
    unsubGameLeaderboard();
    unsubLiveQuizzes();
    unsubMessages();
    unsubBroadcasts();
    clearTimeout(legacyPublishedTimer);
    clearInterval(timer);
  };
}

/**
 * Math&NBK - Ứng Dụng Học Toán THPT Thông Minh
 * Bản Quyền: Math&NBK Education Platform
 */

import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import {
  UserProfile,
  UserRole,
  CheatLog,
  Exam,
  Classroom,
  ClassroomRankingConfig,
  StudentExamSubmission,
  ClassroomLesson,
  ClassroomChatMessage,
  AutoApprovalSettings,
  ScoreVisibilityMode,
  ExamQuestionDisplayMode,
  AdminBroadcastMessage,
  BroadcastTargetAudience,
  BroadcastCategory,
  QuestionBankItem,
  LiveQuizSession,
  GameQuestion,
  GamePlayerStats,
  sortAdminBroadcasts,
  sortExamsByTitle,
  isBroadcastVisibleToRole,
  getBroadcastAudienceLabel,
  canStudentViewExamScore,
  canAccessSubjectTab,
  getTeacherSubjectTab,
  isPracticeWrongBankSubmission,
} from './types/math';
import {
  classifyScoreByScale,
  formatPointsNumber,
  getExamScaleInfo,
  regradeSubmissionForExam,
} from './lib/scoringEngine';
import { applyStudentBonusPointDelta } from './utils/classroomRanking';
import { pickPreferredImageUrl } from './services/examImageService';
import {
  fetchDbState,
  startDbPolling,
  dbApproveUser,
  dbApproveAllUsers,
  dbFetchAdminSettings,
  dbSaveAdminSettings,
  dbRejectUser,
  dbDeleteUser,
  dbUpdateUser,
  dbSaveClassrooms,
  dbUpdateClassroomBonusPoint,
  dbSaveClassroomRankingConfig,
  dbSaveSubmission,
  dbSaveSubmissionsBatch,
  dbDeleteSubmission,
  dbDeleteSubmissionsBatch,
  dbSaveCheatLog,
  dbDeleteCheatLog,
  dbClearAllCheatLogs,
  dbSaveLessons,
  dbSaveLesson,
  dbDeleteLesson,
  dbSaveExam,
  dbDeleteExam,
  dbSaveExams,
  dbRemoveExamFromClassroom,
  dbAssignExamAtomic,
  dbSaveMessage,
  dbDeleteMessage,
  dbToggleMessageReaction,
  dbDisbandClassroom,
  dbSendAdminBroadcast,
  dbTogglePinAdminBroadcast,
  dbDismissBroadcastForUser,
  dbDeleteAdminBroadcastGlobally,
  dbSaveQuestionBankItems,
  dbDeleteQuestionBankItem,
  dbClearQuestionBank,
  dbSaveLiveQuiz,
  dbSubmitLiveQuizAnswer,
  dbDeleteLiveQuiz,
  getLocallyDismissedBroadcastIds,
  markBroadcastDismissedLocally,
  isExamDeletedLocally,
  isExamRecentlySaved,
  clearExamDeletedLocally,
  markExamDeletedLocally,
  markExamRecentlySaved,
  markClassExamRemoved,
  markClassExamAssigned,
  isClassExamRecentlyRemoved,
  isClassExamRecentlyAssigned,
  getLocalUserNotifications,
  saveLocalUserNotifications,
  getDeletedUserNotificationIds,
  markUserNotificationsDeletedLocally,
  subscribeUserNotifications,
  dbSaveUserNotification,
  dbMarkUserNotificationsRead,
  dbDeleteUserNotifications,
  clearServerAuthToken,
} from './services/dbSyncService';
import { signOutFirebaseAuth } from './lib/firebase';
import { Navbar } from './components/Navbar';
import { LikiAiAssistantWidget } from './components/common/LikiAiAssistantWidget';
const ExamEngineView = lazy(() =>
  import('./components/student/ExamEngineView').then((m) => ({ default: m.ExamEngineView }))
);
const StudentHistoryView = lazy(() =>
  import('./components/student/StudentHistoryView').then((m) => ({ default: m.StudentHistoryView }))
);
const UserProfileView = lazy(() =>
  import('./components/student/UserProfileView').then((m) => ({ default: m.UserProfileView }))
);
const ClassroomManagerView = lazy(() =>
  import('./components/classroom/ClassroomManagerView').then((m) => ({ default: m.ClassroomManagerView }))
);
const ClassroomRankingView = lazy(() =>
  import('./components/classroom/ClassroomRankingView').then((m) => ({ default: m.ClassroomRankingView }))
);
const TeacherPortalView = lazy(() =>
  import('./components/teacher/TeacherPortalView').then((m) => ({ default: m.TeacherPortalView }))
);
const TeacherGradebookView = lazy(() =>
  import('./components/teacher/TeacherGradebookView').then((m) => ({ default: m.TeacherGradebookView }))
);
const GeometryCanvasView = lazy(() =>
  import('./components/geometry/GeometryCanvasView').then((m) => ({ default: m.GeometryCanvasView }))
);
const PhysicsSimulationLabView = lazy(() =>
  import('./components/physics/PhysicsSimulationLabView').then((m) => ({ default: m.PhysicsSimulationLabView }))
);
const ChemistryExperimentLabView = lazy(() =>
  import('./components/chemistry/ChemistryExperimentLabView').then((m) => ({ default: m.ChemistryExperimentLabView }))
);
import { InkNotesView } from './components/notes/InkNotesView';
const AdminDashboardView = lazy(() =>
  import('./components/admin/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const AdminBroadcastView = lazy(() =>
  import('./components/admin/AdminBroadcastView').then((m) => ({ default: m.AdminBroadcastView }))
);
const AuthLoginView = lazy(() =>
  import('./components/auth/AuthLoginView').then((m) => ({ default: m.AuthLoginView }))
);
const GameArenaView = lazy(() =>
  import('./components/game/GameArenaView').then((m) => ({ default: m.GameArenaView }))
);
import {
  triggerPushNotification,
  requestNotificationPermission,
  setNotificationActiveUser,
  PushNotificationItem,
} from './utils/notificationService';
import {
  BookOpen,
  Camera,
  MessageSquare,
  Award,
  Users,
  FileCheck,
  BarChart3,
  FileText,
  Compass,
  User,
  Bell,
  X,
  ShieldAlert,
  LogOut,
  AlertTriangle,
  CheckCircle2,
  Atom,
  FlaskConical,
} from 'lucide-react';

const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SESSION_LOGIN_AT_KEY = 'math_nbk_session_login_at';

const INITIAL_USER_PROFILE: UserProfile = {
  id: '',
  name: '',
  email: '',
  role: 'student',
  tier: 'free',
  xp: 0,
  streakDays: 0,
  lastActiveDate: '',
  dailyScanCount: 0,
  maxDailyScans: 5,
  grade: 12,
  status: 'active',
};

function sanitizeUserForClient(user: UserProfile): UserProfile {
  if (!user || typeof user !== 'object') return user;
  const { password: _pw, passwordHash: _hash, ...rest } = user as any;
  return {
    ...rest,
    hasPassword: Boolean(user.hasPassword || _pw || _hash),
  };
}

function writeExamsCacheSafe(exams: Exam[]) {
  try {
    const slim = (exams || []).map((ex) => {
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
    localStorage.setItem('math_liki_exams', JSON.stringify(slim));
  } catch {}
}

function clearStoredAuthSession() {
  try {
    localStorage.removeItem('math_nbk_auth_user');
    localStorage.removeItem(SESSION_LOGIN_AT_KEY);
    sessionStorage.removeItem('math_nbk_auth_session');
    sessionStorage.removeItem('math_nbk_admin_session');
    sessionStorage.removeItem(SESSION_LOGIN_AT_KEY);
  } catch {}
}

function getRestoredAuthSession(): {
  isAuth: boolean;
  user: UserProfile;
  remembered: boolean;
  loginAt: number | null;
  expiredNotice: string | null;
} {
  try {
    const localSaved = localStorage.getItem('math_nbk_auth_user');
    const sessionSaved = sessionStorage.getItem('math_nbk_auth_session');
    const raw = localSaved || sessionSaved;
    if (!raw) {
      return { isAuth: false, user: INITIAL_USER_PROFILE, remembered: true, loginAt: null, expiredNotice: null };
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.id || parsed.role === 'admin') {
      clearStoredAuthSession();
      return { isAuth: false, user: INITIAL_USER_PROFILE, remembered: true, loginAt: null, expiredNotice: null };
    }

    const rawLoginAt = localSaved
      ? localStorage.getItem(SESSION_LOGIN_AT_KEY)
      : sessionStorage.getItem(SESSION_LOGIN_AT_KEY);
    const loginAt = rawLoginAt ? Number(rawLoginAt) : Number(parsed._sessionLoginAt);

    if (!Number.isFinite(loginAt) || loginAt <= 0 || Date.now() - loginAt >= SESSION_MAX_AGE_MS) {
      const wasExpired = Number.isFinite(loginAt) && loginAt > 0 && Date.now() - loginAt >= SESSION_MAX_AGE_MS;
      clearStoredAuthSession();
      return {
        isAuth: false,
        user: INITIAL_USER_PROFILE,
        remembered: true,
        loginAt: null,
        expiredNotice: wasExpired
          ? 'Phiên đăng nhập đã hết hạn sau 24 giờ. Vui lòng đăng nhập lại để tiếp tục!'
          : null,
      };
    }

    return {
      isAuth: true,
      user: sanitizeUserForClient(parsed as UserProfile),
      remembered: Boolean(localSaved),
      loginAt,
      expiredNotice: null,
    };
  } catch {
    clearStoredAuthSession();
    return { isAuth: false, user: INITIAL_USER_PROFILE, remembered: true, loginAt: null, expiredNotice: null };
  }
}

interface TabErrorBoundaryState {
  hasError: boolean;
  errorMsg: string;
}

class TabErrorBoundary extends React.Component<
  { resetKey: string; children: React.ReactNode },
  TabErrorBoundaryState
> {
  state: TabErrorBoundaryState = { hasError: false, errorMsg: '' };

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return { hasError: true, errorMsg: error?.message || 'Lỗi hiển thị giao diện' };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMsg: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto my-12 bg-white border border-rose-200 rounded-2xl p-6 text-center shadow-sm space-y-3">
          <h3 className="text-base font-bold text-slate-900">Không thể tải mục này</h3>
          <p className="text-xs text-slate-600">{this.state.errorMsg}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMsg: '' })}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            Thử tải lại
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [initialSession] = useState(() => getRestoredAuthSession());
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(initialSession.isAuth);
  const [sessionLoginAt, setSessionLoginAt] = useState<number | null>(initialSession.loginAt);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(initialSession.expiredNotice);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState<boolean>(false);
  const [currentTab, setCurrentTab] = useState<string>(
    initialSession.isAuth && initialSession.user.role === 'admin' ? 'admin_dashboard' : 'classroom'
  );
  const [classroomResetNonce, setClassroomResetNonce] = useState<number>(0);
  const [userRole, setUserRole] = useState<UserRole>(
    initialSession.isAuth ? initialSession.user.role : 'student'
  );
  const [userProfile, setUserProfile] = useState<UserProfile>(initialSession.user);
  const rememberSessionRef = useRef<boolean>(initialSession.remembered);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [cheatLogs, setCheatLogs] = useState<CheatLog[]>([]);
  const [examsList, setExamsList] = useState<Exam[]>(() => {
    try {
      const s = localStorage.getItem('math_liki_exams');
      const parsed: Exam[] = s ? JSON.parse(s) : [];
      return Array.isArray(parsed)
        ? sortExamsByTitle(parsed.filter((e) => e && e.id && e.id !== 'exam_bgd_2025_01' && !isExamDeletedLocally(e.id)))
        : [];
    } catch {
      return [];
    }
  });
  const [activeExamId, setActiveExamId] = useState<string>('');
  const [activeExamClassId, setActiveExamClassId] = useState<string>('');
  const [pendingExamForNotes, setPendingExamForNotes] = useState<{
    exam: Exam;
    nonce: number;
  } | null>(null);

  // Nhóm lớp, Bài học & Kết quả bài nộp của học sinh (Đồng bộ qua máy chủ và localStorage)
  const [classrooms, setClassrooms] = useState<Classroom[]>(() => {
    try {
      const s = localStorage.getItem('math_liki_classrooms');
      const parsed: Classroom[] = s ? JSON.parse(s) : [];
      return Array.isArray(parsed)
        ? parsed.map((c) => ({
            ...c,
            assignedExamIds: (c.assignedExamIds || []).filter((eid) => !isExamDeletedLocally(eid)),
          }))
        : [];
    } catch {
      return [];
    }
  });
  const [submissions, setSubmissions] = useState<StudentExamSubmission[]>([]);
  const [classroomLessons, setClassroomLessons] = useState<ClassroomLesson[]>([]);
  const [classroomMessages, setClassroomMessages] = useState<Record<string, ClassroomChatMessage[]>>({});
  const [adminBroadcasts, setAdminBroadcasts] = useState<AdminBroadcastMessage[]>(() => {
    try {
      const s = localStorage.getItem('math_liki_admin_broadcasts');
      const parsed = s ? JSON.parse(s) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [broadcastDismissTick, setBroadcastDismissTick] = useState<number>(0);
  const [questionBank, setQuestionBank] = useState<QuestionBankItem[]>([]);
  const [liveQuizzes, setLiveQuizzes] = useState<LiveQuizSession[]>([]);
  const [gameQuestions, setGameQuestions] = useState<GameQuestion[]>([]);
  const [gameLeaderboard, setGameLeaderboard] = useState<Record<string, GamePlayerStats>>({});
  const [practiceOverrideExam, setPracticeOverrideExam] = useState<Exam | null>(null);

  // Cấu hình Duyệt Tự Động của Admin (Auto-Approval Settings)
  const [autoApprovalSettings, setAutoApprovalSettings] = useState<AutoApprovalSettings>({
    enabled: true,
    autoApproveStudents: true,
    autoApproveTeachers: true,
    defaultTier: 'free',
  });

  // Tải cấu hình duyệt tự động từ Server DB hoặc Cache
  useEffect(() => {
    dbFetchAdminSettings().then((settings) => {
      if (settings) {
        setAutoApprovalSettings(settings);
      }
    }).catch(console.error);
  }, []);

  // Quản lý thông báo đẩy độc lập theo từng tài khoản (Per-user Notifications)
  const [notifications, setNotifications] = useState<PushNotificationItem[]>(() => {
    if (initialSession.isAuth && initialSession.user.id) {
      setNotificationActiveUser(initialSession.user.id);
      return getLocalUserNotifications(initialSession.user.id);
    }
    setNotificationActiveUser(null);
    return [];
  });
  const notificationsRef = useRef(notifications);
  useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);
  const [floatingToasts, setFloatingToasts] = useState<PushNotificationItem[]>([]);
  const [showLikiAssistant, setShowLikiAssistant] = useState<boolean>(false);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const [externalClassJump, setExternalClassJump] = useState<{
    classId: string;
    tab?: 'curriculum' | 'chat';
    lessonId?: string;
    nonce: number;
  } | null>(null);
  const deletedExamIdsRef = useRef<Set<string>>(new Set());

  // Theo dõi thời điểm đọc tin nhắn của từng nhóm lớp độc lập theo từng tài khoản
  const [lastReadChatMap, setLastReadChatMap] = useState<Record<string, number>>(() => {
    if (!initialSession.isAuth || !initialSession.user.id) return {};
    try {
      const uid = initialSession.user.id.trim().toLowerCase();
      const raw = localStorage.getItem(`math_nbk_last_read_chat_${uid}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  // Khi chuyển tài khoản hoặc đăng xuất: nạp đúng hộp thông báo & trạng thái đọc tin nhắn của riêng người đó
  useEffect(() => {
    const activeUid =
      isAuthenticated && userProfile.id ? userProfile.id.trim().toLowerCase() : null;
    setNotificationActiveUser(activeUid);
    toastTimersRef.current.forEach((timer) => clearTimeout(timer));
    toastTimersRef.current.clear();
    setFloatingToasts([]);

    if (!activeUid) {
      setNotifications([]);
      setLastReadChatMap({});
      return;
    }

    try {
      const rawChat = localStorage.getItem(`math_nbk_last_read_chat_${activeUid}`);
      setLastReadChatMap(rawChat ? JSON.parse(rawChat) : {});
    } catch {
      setLastReadChatMap({});
    }

    const cached = getLocalUserNotifications(activeUid);
    const welcomeFlagKey = `math_nbk_welcome_shown_${activeUid}`;
    let hasShownWelcome = false;
    try {
      hasShownWelcome = Boolean(localStorage.getItem(welcomeFlagKey));
    } catch {}

    if (cached.length === 0 && !hasShownWelcome) {
      const welcomeItem: PushNotificationItem = {
        id: `notif_welcome_${activeUid}`,
        userId: activeUid,
        title: 'Chào mừng bạn đến với Toán Học LIKI',
        message: 'Nền tảng học tập và luyện thi Toán THPT trực tuyến.',
        type: 'system',
        timestamp: new Date().toISOString(),
        isRead: false,
        targetTab: userProfile.role === 'admin' ? 'admin_dashboard' : 'classroom',
      };
      try {
        localStorage.setItem(welcomeFlagKey, '1');
      } catch {}
      saveLocalUserNotifications(activeUid, [welcomeItem]);
      setNotifications([welcomeItem]);
      dbSaveUserNotification(activeUid, welcomeItem).catch(() => {});
    } else {
      setNotifications(cached);
    }

    const unsubscribeNotifs = subscribeUserNotifications(activeUid, (syncedItems) => {
      setNotifications(syncedItems);
    });
    return () => {
      unsubscribeNotifs();
    };
  }, [isAuthenticated, userProfile.id, userProfile.role]);

  // Khi người dùng đang ở tab classroom, tự động đánh dấu đã đọc tất cả tin nhắn lớp của riêng mình
  useEffect(() => {
    if (currentTab === 'classroom' && isAuthenticated && userProfile.id) {
      const activeUid = userProfile.id.trim().toLowerCase();
      const now = Date.now();
      setLastReadChatMap((prev) => {
        const next = { ...prev };
        classrooms.forEach((c) => {
          next[c.id] = now;
          if (c.code) next[c.code] = now;
        });
        try {
          localStorage.setItem(`math_nbk_last_read_chat_${activeUid}`, JSON.stringify(next));
        } catch {}
        return next;
      });
    }
  }, [currentTab, classrooms, isAuthenticated, userProfile.id]);

  // Kiểm tra thời hạn phiên đăng nhập 24 giờ liên tục (tự động đăng xuất khi đủ 24h, kể cả khi mở tab/ngủ máy)
  useEffect(() => {
    if (!isAuthenticated) return;

    const expireSessionNow = () => {
      clearStoredAuthSession();
      setShowLogoutConfirm(false);
      setIsAuthenticated(false);
      setUserProfile(INITIAL_USER_PROFILE);
      setUserRole('student');
      setCurrentTab('classroom');
      setSessionLoginAt(null);
      setSessionExpiredNotice('Phiên đăng nhập đã hết hạn sau 24 giờ. Vui lòng đăng nhập lại để tiếp tục!');
    };

    if (!sessionLoginAt || !Number.isFinite(sessionLoginAt)) {
      expireSessionNow();
      return;
    }

    const checkRemaining = () => {
      const elapsed = Date.now() - sessionLoginAt;
      if (elapsed >= SESSION_MAX_AGE_MS) {
        expireSessionNow();
        return true;
      }
      return false;
    };

    if (checkRemaining()) return;

    const remainingMs = Math.max(0, sessionLoginAt + SESSION_MAX_AGE_MS - Date.now());
    const exactTimer = setTimeout(expireSessionNow, remainingMs);
    const interval = setInterval(checkRemaining, 30000);
    const handleVisibilityOrFocus = () => {
      checkRemaining();
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      clearTimeout(exactTimer);
      clearInterval(interval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [isAuthenticated, sessionLoginAt]);

  // Danh sách thông báo Admin hiển thị ở Nhóm Lớp (tin ghim luôn ở trên cùng và không bị xóa bởi người dùng)
  const visibleBroadcastsForUser = useMemo(() => {
    const normId = (userProfile.id || '').trim().toLowerCase();
    const normEmail = (userProfile.email || '').trim().toLowerCase();
    const localDismissedSet = new Set(
      getLocallyDismissedBroadcastIds(userProfile.id).map((id) => id.trim())
    );
    const filtered = (adminBroadcasts || []).filter((b) => {
      if (!b || !b.id) return false;
      if (!isBroadcastVisibleToRole(b, userProfile.role)) return false;
      if (b.isPinned) return true;
      if (localDismissedSet.has(b.id)) return false;
      const deletedIds = Array.isArray(b.deletedByUserIds) ? b.deletedByUserIds : [];
      const isDeletedByMe = deletedIds.some((uid) => {
        const lowerUid = String(uid || '').trim().toLowerCase();
        return (normId && lowerUid === normId) || (normEmail && lowerUid === normEmail);
      });
      return !isDeletedByMe;
    });
    return sortAdminBroadcasts(filtered);
  }, [adminBroadcasts, userProfile.id, userProfile.email, userProfile.role, broadcastDismissTick]);

  // Kiểm tra quyền nhìn thấy / là thành viên hợp lệ của nhóm lớp
  // - Giáo viên: CHỈ được nhìn thấy và vào các lớp do chính mình tạo (kể cả lớp công khai của giáo viên khác)
  // - Học sinh: thấy các lớp công khai để nhập mã tham gia, và các lớp cá nhân mà mình đã là thành viên
  // - Admin: thấy toàn bộ
  const canUserSeeClassroom = (cls: Classroom | undefined | null, user: UserProfile): boolean => {
    if (!cls) return false;
    const lowerId = (user.id || '').toLowerCase().trim();
    const isOwnerTeacher = Boolean(lowerId && (cls.teacherId || '').toLowerCase().trim() === lowerId);

    if (user.role === 'teacher') {
      return isOwnerTeacher;
    }

    if (user.role === 'admin') {
      return true;
    }

    if (cls.visibility !== 'private') return true;
    const lowerEmail = (user.email || '').toLowerCase().trim();
    const isEnrolledStudent = Boolean(
      cls.studentIds &&
      cls.studentIds.some((sId) => {
        const lowerS = (sId || '').toLowerCase().trim();
        return (lowerId && lowerS === lowerId) || (lowerEmail && lowerS === lowerEmail);
      })
    );
    return isEnrolledStudent;
  };

  const visibleClassrooms = useMemo(
    () => classrooms.filter((c) => canUserSeeClassroom(c, userProfile)),
    [classrooms, userProfile]
  );

  const teacherOwnedClassIdSet = useMemo(() => {
    const ids = new Set<string>();
    if (userProfile.role !== 'teacher') return ids;
    const lowerId = (userProfile.id || '').toLowerCase().trim();
    classrooms.forEach((c) => {
      if (lowerId && (c.teacherId || '').toLowerCase().trim() === lowerId) {
        ids.add(c.id);
      }
    });
    return ids;
  }, [classrooms, userProfile.id, userProfile.role]);

  // Kiểm tra quyền giáo viên đối với từng đề thi (chỉ thấy đề do chính mình tạo hoặc thuộc lớp của mình, tuyệt đối không thấy kho đề chung/đề của giáo viên khác)
  const canTeacherAccessExam = (exam: Exam, user: UserProfile, allClasses: Classroom[]): boolean => {
    if (!exam || !exam.id) return false;
    if (user.role !== 'teacher') return true;

    const lowerUserId = (user.id || '').toLowerCase().trim();
    const lowerUserEmail = (user.email || '').toLowerCase().trim();
    const lowerUserName = (user.name || '').toLowerCase().trim();

    const ownerId = (exam.teacherId || exam.createdById || '').toLowerCase().trim();
    const ownerEmail = (exam.createdByEmail || '').toLowerCase().trim();

    if (ownerId) {
      return Boolean(lowerUserId && ownerId === lowerUserId);
    }
    if (ownerEmail) {
      return Boolean(lowerUserEmail && ownerEmail === lowerUserEmail);
    }

    // Dữ liệu đề thi cũ chưa có teacherId/createdById: kiểm tra theo lớp của giáo viên hoặc tên người tạo cụ thể
    const ownedClassIds = new Set(
      allClasses
        .filter((c) => lowerUserId && (c.teacherId || '').toLowerCase().trim() === lowerUserId)
        .map((c) => c.id)
    );
    const assignedClassIds = new Set<string>(exam.targetClassIds || []);
    allClasses.forEach((c) => {
      if (c.assignedExamIds && c.assignedExamIds.includes(exam.id)) {
        assignedClassIds.add(c.id);
      }
    });

    if (assignedClassIds.size > 0) {
      return Array.from(assignedClassIds).some((cid) => ownedClassIds.has(cid));
    }

    const creatorName = (exam.createdBy || '').toLowerCase().trim();
    const genericNames = new Set(['giáo viên', 'admin', 'máy quét ocr liki', 'tổ bộ môn']);
    if (creatorName && !genericNames.has(creatorName) && lowerUserName && creatorName === lowerUserName) {
      return true;
    }

    return false;
  };

  const visibleTeacherExams = useMemo(() => {
    if (userProfile.role !== 'teacher') return examsList;
    return examsList.filter((ex) => canTeacherAccessExam(ex, userProfile, classrooms));
  }, [examsList, userProfile, classrooms]);

  const visibleTeacherExamIdSet = useMemo(
    () => new Set(visibleTeacherExams.map((e) => e.id)),
    [visibleTeacherExams]
  );

  // Học sinh được truy cập đề thi đã giao cho các nhóm lớp mà mình tham gia hoặc được gắn trực tiếp vào bài học của lớp
  const visibleStudentExams = useMemo(() => {
    if (userProfile.role !== 'student') return examsList;
    const lowerId = (userProfile.id || '').toLowerCase().trim();
    const lowerEmail = (userProfile.email || '').toLowerCase().trim();
    const joinedClasses = classrooms.filter((cls) =>
      Boolean(
        cls.studentIds &&
          cls.studentIds.some((sid) => {
            const ls = (sid || '').toLowerCase().trim();
            return (lowerId && ls === lowerId) || (lowerEmail && ls === lowerEmail);
          })
      )
    );
    const joinedClassKeys = new Set<string>();
    joinedClasses.forEach((cls) => {
      if (cls.id) joinedClassKeys.add(cls.id);
      if (cls.code) joinedClassKeys.add(cls.code);
    });
    const lessonAttachedExamIdSet = new Set<string>();
    classroomLessons.forEach((lesson) => {
      if (lesson && joinedClassKeys.has(lesson.classId) && Array.isArray(lesson.attachedExamIds)) {
        lesson.attachedExamIds.forEach((eid) => {
          if (eid) lessonAttachedExamIdSet.add(eid);
        });
      }
    });

    return examsList.filter((ex) => {
      if (!ex || !ex.id || isExamDeletedLocally(ex.id)) return false;
      if (lessonAttachedExamIdSet.has(ex.id)) return true;
      if (ex.distributionType === 'repository') return false;
      return joinedClasses.some((cls) => {
        if (isClassExamRecentlyRemoved(cls.id, ex.id)) return false;
        const inTarget = Array.isArray(ex.targetClassIds) && ex.targetClassIds.includes(cls.id);
        const inClass = Boolean(cls.assignedExamIds && cls.assignedExamIds.includes(ex.id));
        if (inTarget) return true;
        if (inClass) {
          if (Array.isArray(ex.targetClassIds) && !isClassExamRecentlyAssigned(cls.id, ex.id)) {
            return false;
          }
          return true;
        }
        return false;
      });
    });
  }, [examsList, classrooms, classroomLessons, userProfile.id, userProfile.email, userProfile.role]);

  const visibleTeacherSubmissions = useMemo(() => {
    const examById = new Map<string, Exam>();
    examsList.forEach((ex) => {
      if (ex && ex.id) examById.set(ex.id, ex);
    });
    const nonPracticeSubs = submissions.filter(
      (sub) => !isPracticeWrongBankSubmission(sub, examById.get(sub.examId))
    );
    if (userProfile.role !== 'teacher') return nonPracticeSubs;
    return nonPracticeSubs.filter(
      (sub) =>
        (sub.classId && teacherOwnedClassIdSet.has(sub.classId)) ||
        (sub.examId && visibleTeacherExamIdSet.has(sub.examId))
    );
  }, [submissions, examsList, userProfile.role, teacherOwnedClassIdSet, visibleTeacherExamIdSet]);

  // Tính toán số lượng tin nhắn chưa đọc trong các nhóm lớp mà người dùng tham gia
  const unreadClassroomMessagesCount = useMemo(() => {
    if (currentTab === 'classroom' || !isAuthenticated) return 0;
    let count = 0;
    const myClassIds = new Set<string>();

    const lowerUserId = (userProfile.id || '').toLowerCase().trim();
    const lowerEmail = (userProfile.email || '').toLowerCase().trim();

    classrooms.forEach((c) => {
      const isOwnerTeacher = Boolean(lowerUserId && (c.teacherId || '').toLowerCase().trim() === lowerUserId);
      const isEnrolledStudent = Boolean(
        c.studentIds &&
        c.studentIds.some((sId) => {
          const lowerS = (sId || '').toLowerCase().trim();
          return (lowerUserId && lowerS === lowerUserId) || (lowerEmail && lowerS === lowerEmail);
        })
      );
      const isMember =
        userProfile.role === 'teacher'
          ? isOwnerTeacher
          : userProfile.role === 'admin'
          ? true
          : isEnrolledStudent;

      if (isMember) {
        myClassIds.add(c.id);
        if (c.code) myClassIds.add(c.code);
      }
    });

    for (const [classId, msgs] of Object.entries(classroomMessages)) {
      if (!myClassIds.has(classId)) continue;
      const lastRead = lastReadChatMap[classId] || 0;
      if (Array.isArray(msgs)) {
        for (const m of msgs) {
          if (m && (m.senderId || '').trim().toLowerCase() !== (userProfile.id || '').trim().toLowerCase()) {
            const msgTime = new Date(m.timestamp).getTime();
            if (msgTime > lastRead) {
              count++;
            }
          }
        }
      }
    }
    return count;
  }, [currentTab, classrooms, classroomMessages, userProfile, lastReadChatMap, isAuthenticated]);

  // Tham chiếu trạng thái mới nhất cho bộ xử lý Real-Time Polling
  const userProfileRef = useRef(userProfile);
  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);

  const isAuthenticatedRef = useRef(isAuthenticated);
  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  const classroomsRef = useRef(classrooms);
  useEffect(() => {
    classroomsRef.current = classrooms;
  }, [classrooms]);

  const examsListRef = useRef(examsList);
  useEffect(() => {
    examsListRef.current = examsList;
  }, [examsList]);

  const submissionsRef = useRef(submissions);
  useEffect(() => {
    submissionsRef.current = submissions;
  }, [submissions]);

  const dismissFloatingToast = (toastId: string) => {
    const existingTimer = toastTimersRef.current.get(toastId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      toastTimersRef.current.delete(toastId);
    }
    setFloatingToasts((prev) => prev.filter((t) => t.id !== toastId));
  };

  // Lắng nghe sự kiện thông báo đẩy trong hệ thống (chỉ nhận thông báo thuộc đúng tài khoản đang đăng nhập)
  useEffect(() => {
    const handler = (e: Event) => {
      const customEvent = e as CustomEvent<PushNotificationItem>;
      const detail = customEvent.detail;
      if (!detail || !detail.id) return;

      const curUser = userProfileRef.current;
      if (!isAuthenticatedRef.current || !curUser?.id) return;
      const activeUid = curUser.id.trim().toLowerCase();
      const detailUid = (detail.userId || '').trim().toLowerCase();
      if (detailUid && detailUid !== activeUid) return;

      if (getDeletedUserNotificationIds(activeUid).has(detail.id)) return;

      const stamped: PushNotificationItem = {
        ...detail,
        userId: activeUid,
      };

      setNotifications((prev) => {
        const next = [stamped, ...prev.filter((n) => n.id !== stamped.id)].slice(0, 60);
        saveLocalUserNotifications(activeUid, next);
        return next;
      });
      dbSaveUserNotification(activeUid, stamped).catch(() => {});

      if (!stamped.isMuted) {
        setFloatingToasts((prev) => [stamped, ...prev.filter((t) => t.id !== stamped.id)].slice(0, 3));
        const existingTimer = toastTimersRef.current.get(stamped.id);
        if (existingTimer) clearTimeout(existingTimer);
        const duration =
          stamped.type === 'lesson_published' || stamped.type === 'exam_published' ? 12000 : 7000;
        const timer = setTimeout(() => {
          toastTimersRef.current.delete(stamped.id);
          setFloatingToasts((curr) => curr.filter((t) => t.id !== stamped.id));
        }, duration);
        toastTimersRef.current.set(stamped.id, timer);
      }
    };
    window.addEventListener('math_nbk_push_notification', handler);
    return () => {
      window.removeEventListener('math_nbk_push_notification', handler);
      toastTimersRef.current.forEach((timer) => clearTimeout(timer));
      toastTimersRef.current.clear();
    };
  }, []);

  // Tự động đồng bộ Real-Time cơ sở dữ liệu trên máy chủ (Sync đa thiết bị / khác máy)
  useEffect(() => {
    const RECENT_WINDOW_MS = 3 * 60 * 1000;

    let lastPollingUserKey = '';
    let knownPendingIds = new Set<string>();
    let hasLoadedUsersOnce = false;
    let knownLessonIds = new Set<string>();
    let hasLoadedLessonsOnce = false;
    let knownClassExamPairs = new Set<string>();
    let hasLoadedAssignmentsOnce = false;
    let latestRemoteClasses: Classroom[] = classroomsRef.current;
    let latestRemoteExams: Exam[] = examsListRef.current;
    let knownChatMessageIds = new Set<string>();
    let isInitialMessageLoad = true;
    let knownBroadcastIds = new Set<string>();
    let hasLoadedBroadcastsOnce = false;

    const readSeenPosts = (uid: string): { lessons: Set<string>; exams: Set<string>; broadcasts: Set<string> } => {
      try {
        const raw = localStorage.getItem(`math_nbk_seen_posts_${uid}`);
        if (!raw) return { lessons: new Set(), exams: new Set(), broadcasts: new Set() };
        const parsed = JSON.parse(raw);
        return {
          lessons: new Set(Array.isArray(parsed?.lessons) ? parsed.lessons : []),
          exams: new Set(Array.isArray(parsed?.exams) ? parsed.exams : []),
          broadcasts: new Set(Array.isArray(parsed?.broadcasts) ? parsed.broadcasts : []),
        };
      } catch {
        return { lessons: new Set(), exams: new Set(), broadcasts: new Set() };
      }
    };

    const markPostSeen = (uid: string, kind: 'lessons' | 'exams' | 'broadcasts', postId: string) => {
      if (!uid || !postId) return;
      try {
        const current = readSeenPosts(uid);
        current[kind].add(postId);
        const trimArr = (s: Set<string>) => Array.from(s).slice(-250);
        localStorage.setItem(
          `math_nbk_seen_posts_${uid}`,
          JSON.stringify({
            lessons: trimArr(current.lessons),
            exams: trimArr(current.exams),
            broadcasts: trimArr(current.broadcasts),
          })
        );
      } catch {}
    };

    const isStudentMember = (cls: Classroom | undefined | null, user: UserProfile): boolean => {
      if (!cls || user.role !== 'student') return false;
      const lowerId = (user.id || '').toLowerCase().trim();
      const lowerEmail = (user.email || '').toLowerCase().trim();
      return Boolean(
        cls.studentIds &&
          cls.studentIds.some((sid) => {
            const ls = (sid || '').toLowerCase().trim();
            return (lowerId && ls === lowerId) || (lowerEmail && ls === lowerEmail);
          })
      );
    };

    const evaluateStudentExamNotifications = (classes: Classroom[], exams: Exam[]) => {
      const curUser = userProfileRef.current;
      const isLoggedInStudent = Boolean(isAuthenticatedRef.current && curUser?.id && curUser.role === 'student');

      const currentPairs: Array<{ pairKey: string; cls: Classroom; exam: Exam }> = [];
      const seenPairsInLoop = new Set<string>();

      classes.forEach((cls) => {
        const assignedSet = new Set<string>(
          (cls.assignedExamIds || []).filter(
            (eid) => !isExamDeletedLocally(eid) && !isClassExamRecentlyRemoved(cls.id, eid)
          )
        );
        exams.forEach((ex) => {
          if (
            ex &&
            ex.id &&
            !isExamDeletedLocally(ex.id) &&
            !isClassExamRecentlyRemoved(cls.id, ex.id) &&
            ex.targetClassIds?.includes(cls.id) &&
            ex.distributionType !== 'repository'
          ) {
            assignedSet.add(ex.id);
          }
        });
        assignedSet.forEach((examId) => {
          const examObj = exams.find((e) => e.id === examId);
          if (!examObj || examObj.distributionType === 'repository' || isExamDeletedLocally(examId)) return;
          if (
            Array.isArray(examObj.targetClassIds) &&
            !examObj.targetClassIds.includes(cls.id) &&
            !isClassExamRecentlyAssigned(cls.id, examId)
          ) {
            return;
          }
          const pairKey = `${cls.id}::${examId}`;
          if (seenPairsInLoop.has(pairKey)) return;
          seenPairsInLoop.add(pairKey);
          currentPairs.push({ pairKey, cls, exam: examObj });
        });
      });

      if (!hasLoadedAssignmentsOnce) {
        if (classes.length > 0 || exams.length > 0) {
          if (isLoggedInStudent) {
            const seen = readSeenPosts(curUser.id);
            const nowMs = Date.now();
            currentPairs.forEach(({ pairKey, cls, exam }) => {
              knownClassExamPairs.add(pairKey);
              if (!isStudentMember(cls, curUser) || isExamRecentlySaved(exam.id) || seen.exams.has(exam.id)) {
                return;
              }
              const createdMs = exam.createdAt ? new Date(exam.createdAt).getTime() : 0;
              const isBrandNew = Number.isFinite(createdMs) && createdMs > 0 && nowMs - createdMs <= RECENT_WINDOW_MS;
              if (isBrandNew) {
                markPostSeen(curUser.id, 'exams', exam.id);
                triggerPushNotification(`Đề thi mới: ${exam.title}`, {
                  message: `Giáo viên vừa giao đề thi "${exam.title}" cho lớp ${cls.name} (${exam.durationMinutes} phút · ${exam.questions.length} câu). Nhấn để làm bài ngay!`,
                  type: 'exam_published',
                  targetTab: 'exam',
                  targetClassId: cls.id,
                  examId: exam.id,
                  actionLabel: 'Làm bài ngay',
                });
              } else {
                markPostSeen(curUser.id, 'exams', exam.id);
              }
            });
          } else {
            currentPairs.forEach(({ pairKey }) => knownClassExamPairs.add(pairKey));
          }
          hasLoadedAssignmentsOnce = true;
        }
        return;
      }

      const freshPairs = currentPairs.filter(({ pairKey }) => !knownClassExamPairs.has(pairKey));
      if (freshPairs.length > 0 && isLoggedInStudent) {
        const seen = readSeenPosts(curUser.id);
        freshPairs.forEach(({ pairKey, cls, exam }) => {
          knownClassExamPairs.add(pairKey);
          if (!isStudentMember(cls, curUser) || isExamRecentlySaved(exam.id) || seen.exams.has(exam.id)) {
            return;
          }
          seen.exams.add(exam.id);
          markPostSeen(curUser.id, 'exams', exam.id);
          triggerPushNotification(`Đề thi mới: ${exam.title}`, {
            message: `Giáo viên vừa giao đề thi "${exam.title}" cho lớp ${cls.name} (${exam.durationMinutes} phút · ${exam.questions.length} câu). Nhấn để làm bài ngay!`,
            type: 'exam_published',
            targetTab: 'exam',
            targetClassId: cls.id,
            examId: exam.id,
            actionLabel: 'Làm bài ngay',
          });
        });
      }
      currentPairs.forEach(({ pairKey }) => knownClassExamPairs.add(pairKey));
    };

    const unsubscribe = startDbPolling((remoteData) => {
      const pollingUser = userProfileRef.current;
      const currentPollingUserKey =
        isAuthenticatedRef.current && pollingUser?.id
          ? `${pollingUser.role}:${pollingUser.id.trim().toLowerCase()}`
          : '';
      if (currentPollingUserKey !== lastPollingUserKey) {
        lastPollingUserKey = currentPollingUserKey;
        knownPendingIds = new Set<string>();
        hasLoadedUsersOnce = false;
        knownLessonIds = new Set<string>();
        hasLoadedLessonsOnce = false;
        knownClassExamPairs = new Set<string>();
        hasLoadedAssignmentsOnce = false;
        knownChatMessageIds = new Set<string>();
        isInitialMessageLoad = true;
        knownBroadcastIds = new Set<string>();
        hasLoadedBroadcastsOnce = false;
      }

      if (remoteData.users && Array.isArray(remoteData.users)) {
        const freshPending = remoteData.users.filter((u) => u.status === 'pending_approval');
        const curUser = userProfileRef.current;
        if (hasLoadedUsersOnce && isAuthenticatedRef.current && curUser?.role === 'admin' && curUser?.id) {
          const newArrivals = freshPending.filter((u) => !knownPendingIds.has(u.id));
          if (newArrivals.length > 0) {
            newArrivals.forEach((u) => {
              triggerPushNotification('Yêu Cầu Cấp Tài Khoản Mới', {
                userId: curUser.id,
                message: `Người dùng ${u.name} (${u.role === 'teacher' ? 'Giáo viên' : 'Học sinh'} - ID: ${u.id}) vừa gửi yêu cầu đăng ký. Vui lòng vào duyệt.`,
                type: 'system',
                targetTab: 'admin_dashboard',
              });
            });
          }
        }
        knownPendingIds = new Set(freshPending.map((u) => u.id));
        hasLoadedUsersOnce = true;

        setAllUsers(remoteData.users.map(sanitizeUserForClient));

        // Đồng bộ trạng thái tài khoản đang đăng nhập (CHỈ KHI ĐANG ĐĂNG NHẬP VÀ CÓ ID HỢP LỆ)
        const curr = userProfileRef.current;
        if (curr && curr.id) {
          const fresh = remoteData.users.find((u) => u.id === curr.id);
          if (fresh) {
            if (fresh.status === 'rejected') {
              clearStoredAuthSession();
              setSessionLoginAt(null);
              setIsAuthenticated(false);
              setUserProfile(INITIAL_USER_PROFILE);
              setUserRole('student');
            } else {
              const mergedUser = sanitizeUserForClient({ ...curr, ...fresh });
              if (JSON.stringify(mergedUser) !== JSON.stringify(curr)) {
                setUserProfile(mergedUser);
                // Tuyệt đối không tự động ghi đè admin vào localStorage để tránh auto-login khi mở lại trang
                if (fresh.role !== 'admin') {
                  try {
                    if (rememberSessionRef.current) {
                      localStorage.setItem('math_nbk_auth_user', JSON.stringify(mergedUser));
                    } else {
                      sessionStorage.setItem('math_nbk_auth_session', JSON.stringify(mergedUser));
                    }
                  } catch {}
                }
              }
            }
          }
        }
      }

      if (remoteData.classrooms && Array.isArray(remoteData.classrooms)) {
        const sanitizedClasses = remoteData.classrooms.map((c) => ({
          ...c,
          assignedExamIds: (c.assignedExamIds || []).filter((eid) => {
            if (deletedExamIdsRef.current.has(eid) || isExamDeletedLocally(eid) || isClassExamRecentlyRemoved(c.id, eid)) {
              return false;
            }
            const knownEx = latestRemoteExams.find((ex) => ex.id === eid);
            if (knownEx) {
              if (knownEx.distributionType === 'repository') return false;
              if (
                Array.isArray(knownEx.targetClassIds) &&
                !knownEx.targetClassIds.includes(c.id) &&
                !isClassExamRecentlyAssigned(c.id, eid)
              ) {
                return false;
              }
            }
            return true;
          }),
        }));
        latestRemoteClasses = sanitizedClasses;
        setClassrooms(sanitizedClasses);
        evaluateStudentExamNotifications(latestRemoteClasses, latestRemoteExams);
      }

      if (remoteData.submissions && Array.isArray(remoteData.submissions)) {
        setSubmissions(remoteData.submissions.filter((sub) => !isPracticeWrongBankSubmission(sub)));
      }

      if (remoteData.cheatLogs && Array.isArray(remoteData.cheatLogs)) {
        setCheatLogs(remoteData.cheatLogs);
      }

      // Đồng bộ Bài học chuyên đề tức thời giữa các máy (Giáo viên đăng bài -> Học sinh nhận thông báo nổi)
      if (remoteData.classroomLessons && Array.isArray(remoteData.classroomLessons)) {
        const lessonMap = new Map<string, ClassroomLesson>();
        remoteData.classroomLessons.forEach((l) => lessonMap.set(l.id, l));
        const mergedLessons = Array.from(lessonMap.values());

        const remoteNonSampleLessons = remoteData.classroomLessons.filter(
          (l) => Boolean(l && l.id)
        );
        const curUser = userProfileRef.current;
        const isLoggedInStudent = Boolean(isAuthenticatedRef.current && curUser?.id && curUser.role === 'student');
        const activeClasses = latestRemoteClasses.length > 0 ? latestRemoteClasses : classroomsRef.current;

        if (!hasLoadedLessonsOnce) {
          if (isLoggedInStudent) {
            const seen = readSeenPosts(curUser.id);
            const nowMs = Date.now();
            remoteNonSampleLessons.forEach((l) => {
              knownLessonIds.add(l.id);
              const matchedClass = activeClasses.find((c) => c.id === l.classId);
              if (!matchedClass || !isStudentMember(matchedClass, curUser) || seen.lessons.has(l.id)) {
                return;
              }
              const pubMs = l.publishedAt ? new Date(l.publishedAt).getTime() : 0;
              const isBrandNew = Number.isFinite(pubMs) && pubMs > 0 && nowMs - pubMs <= RECENT_WINDOW_MS;
              markPostSeen(curUser.id, 'lessons', l.id);
              if (isBrandNew) {
                triggerPushNotification(`Bài học mới: ${l.title}`, {
                  message: `Thầy cô vừa đăng tải bài học "${l.title}" (${l.chapter}) trong lớp ${matchedClass.name}. Nhấn để mở xem ngay!`,
                  type: 'lesson_published',
                  targetTab: 'classroom',
                  targetClassId: matchedClass.id,
                  lessonId: l.id,
                  actionLabel: 'Xem bài học',
                });
              }
            });
          } else {
            remoteNonSampleLessons.forEach((l) => knownLessonIds.add(l.id));
          }
          hasLoadedLessonsOnce = true;
        } else {
          const freshLessonArrivals = remoteNonSampleLessons.filter((l) => !knownLessonIds.has(l.id));
          if (freshLessonArrivals.length > 0 && isLoggedInStudent) {
            const seen = readSeenPosts(curUser.id);
            freshLessonArrivals.forEach((l) => {
              const matchedClass = activeClasses.find((c) => c.id === l.classId);
              if (!matchedClass || !isStudentMember(matchedClass, curUser) || seen.lessons.has(l.id)) {
                return;
              }
              markPostSeen(curUser.id, 'lessons', l.id);
              triggerPushNotification(`Bài học mới: ${l.title}`, {
                message: `Thầy cô vừa đăng tải bài học "${l.title}" (${l.chapter}) trong lớp ${matchedClass.name}. Nhấn để mở xem ngay!`,
                type: 'lesson_published',
                targetTab: 'classroom',
                targetClassId: matchedClass.id,
                lessonId: l.id,
                actionLabel: 'Xem bài học',
              });
            });
          }
          remoteNonSampleLessons.forEach((l) => knownLessonIds.add(l.id));
        }
        setClassroomLessons(mergedLessons);
      }

      // Cập nhật danh sách mã đề đã bị xóa từ Server / Firestore
      if (Array.isArray(remoteData.deletedExamIds)) {
        remoteData.deletedExamIds.forEach((delId) => {
          if (delId && !isExamRecentlySaved(delId)) {
            deletedExamIdsRef.current.add(delId);
          }
        });
      }

      // Đồng bộ Đề thi tức thời giữa các máy (Giáo viên đăng đề -> Học sinh nhận thông báo nổi & vào làm ngay)
      if (remoteData.exams && Array.isArray(remoteData.exams)) {
        const validExams = remoteData.exams.filter(
          (ex) =>
            ex &&
            ex.id &&
            ex.id !== 'exam_bgd_2025_01' &&
            !deletedExamIdsRef.current.has(ex.id) &&
            !isExamDeletedLocally(ex.id)
        );

        latestRemoteExams = validExams;
        evaluateStudentExamNotifications(latestRemoteClasses, latestRemoteExams);
        setExamsList((prevExams) => {
          const prevMap = new Map<string, Exam>();
          prevExams.forEach((e) => {
            if (e && e.id && !deletedExamIdsRef.current.has(e.id) && !isExamDeletedLocally(e.id)) {
              prevMap.set(e.id, e);
            }
          });

          const merged = validExams.map((remoteEx) => {
            const localEx = prevMap.get(remoteEx.id);
            if (!localEx || !Array.isArray(localEx.questions)) return remoteEx;
            const preferLocal = isExamRecentlySaved(remoteEx.id);
            // Bảo tồn ảnh đã cắt nếu bản ghi remote chưa kịp có
            const mergedQuestions = (remoteEx.questions || []).map((rq) => {
              const lq = localEx.questions.find((q) => q.id === rq.id || q.questionNumber === rq.questionNumber);
              if (!lq) return rq;
              const primary = preferLocal ? lq : rq;
              const secondary = preferLocal ? rq : lq;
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
            return preferLocal
              ? {
                  ...remoteEx,
                  ...localEx,
                  questions: mergedQuestions,
                }
              : {
                  ...localEx,
                  ...remoteEx,
                  questions: mergedQuestions,
                };
          });

          // Chỉ giữ lại đề vừa mới lưu cục bộ trong vòng 30s chưa kịp đồng bộ xong, không giữ đề đã bị xóa trên máy khác
          prevExams.forEach((localEx) => {
            if (
              localEx &&
              localEx.id &&
              localEx.id !== 'exam_bgd_2025_01' &&
              isExamRecentlySaved(localEx.id) &&
              !deletedExamIdsRef.current.has(localEx.id) &&
              !isExamDeletedLocally(localEx.id) &&
              !merged.some((m) => m.id === localEx.id)
            ) {
              merged.push(localEx);
            }
          });

          const finalExams = sortExamsByTitle(
            merged.filter((e) => e && e.id && !deletedExamIdsRef.current.has(e.id) && !isExamDeletedLocally(e.id))
          );

          writeExamsCacheSafe(finalExams);
          return finalExams;
        });
      }

      // Đồng bộ Tin nhắn chat tức thời & Bắn thông báo khi được nhắc tên (@mention) hoặc giáo viên đăng tin
      if (remoteData.classroomMessages) {
        const curUser = userProfileRef.current;
        const currentClasses = classroomsRef.current;

        // Trích xuất toàn bộ tin nhắn thành một danh sách phẳng
        const allRemoteMsgs: ClassroomChatMessage[] = [];
        if (Array.isArray(remoteData.classroomMessages)) {
          allRemoteMsgs.push(...remoteData.classroomMessages);
        } else if (typeof remoteData.classroomMessages === 'object') {
          Object.values(remoteData.classroomMessages).forEach((list) => {
            if (Array.isArray(list)) allRemoteMsgs.push(...list);
          });
        }

        if (isInitialMessageLoad) {
          allRemoteMsgs.forEach((m) => knownChatMessageIds.add(m.id));
          isInitialMessageLoad = false;
        } else {
          const freshMessages = allRemoteMsgs.filter((m) => !knownChatMessageIds.has(m.id));
          freshMessages.forEach((m) => {
            knownChatMessageIds.add(m.id);
            if (curUser && curUser.id && m.senderId !== curUser.id) {
              const matchedClass = currentClasses.find((c) => c.id === m.classId);
              const className = matchedClass ? matchedClass.name : 'Nhóm lớp';

              // Kiểm tra xem người dùng có phải thành viên của nhóm lớp này không
              const lowerCurId = (curUser.id || '').toLowerCase().trim();
              const lowerCurEmail = (curUser.email || '').toLowerCase().trim();
              const isMember = matchedClass
                ? (matchedClass.teacherId || '').toLowerCase().trim() === lowerCurId ||
                  (matchedClass.studentIds || []).some((sid) => {
                    const ls = (sid || '').toLowerCase().trim();
                    return ls === lowerCurId || (lowerCurEmail && ls === lowerCurEmail);
                  })
                : false;

              if (isMember) {
                // Kiểm tra xem có được nhắc tên (@mention hoặc @Cả Lớp / @all / @everyone)
                const mentionsUser = m.mentions && m.mentions.some(
                  (mention) => mention.userId === curUser.id || mention.userId === 'all'
                );
                const contentText = typeof m.content === 'string' ? m.content : '';
                const textMentionsUser =
                  (curUser.name && contentText.toLowerCase().includes(`@${curUser.name.toLowerCase()}`)) ||
                  contentText.includes('@Cả Lớp') ||
                  contentText.toLowerCase().includes('@all') ||
                  contentText.toLowerCase().includes('@everyone');

                if (mentionsUser || textMentionsUser) {
                  triggerPushNotification(`${m.senderName} đã nhắc đến bạn trong ${className}`, {
                    userId: curUser.id,
                    message: `"${contentText.slice(0, 120)}${contentText.length > 120 ? '...' : ''}"`,
                    type: 'chat_message',
                    targetTab: 'classroom',
                    targetClassId: m.classId,
                  });
                } else if (m.senderRole === 'teacher' && curUser.role === 'student') {
                  // Thông báo tin nhắn quan trọng từ giáo viên tới học sinh trong lớp
                  triggerPushNotification(`Giáo viên ${m.senderName} gửi tin nhắn trong ${className}`, {
                    userId: curUser.id,
                    message: `"${m.content.slice(0, 120)}${m.content.length > 120 ? '...' : ''}"`,
                    type: 'chat_message',
                    targetTab: 'classroom',
                    targetClassId: m.classId,
                  });
                }
              }
            }
          });
        }

        setClassroomMessages(remoteData.classroomMessages);
      }

      // Đồng bộ Thông báo tin nhắn chung từ Admin (Hiển thị tại Nhóm Lớp & thông báo đẩy tới mọi tài khoản)
      if (Array.isArray(remoteData.adminBroadcasts)) {
        const curUser = userProfileRef.current;
        const isLoggedInNonAdmin = Boolean(isAuthenticatedRef.current && curUser?.id && curUser.role !== 'admin');
        const normCurId = (curUser?.id || '').trim().toLowerCase();
        const normCurEmail = (curUser?.email || '').trim().toLowerCase();
        const localDismissed = curUser?.id ? new Set(getLocallyDismissedBroadcastIds(curUser.id)) : new Set<string>();

        const isDismissedForCurrentUser = (b: AdminBroadcastMessage) => {
          if (b.isPinned) return false;
          if (localDismissed.has(b.id)) return true;
          const delArr = Array.isArray(b.deletedByUserIds) ? b.deletedByUserIds : [];
          return delArr.some((uid) => {
            const lu = String(uid || '').trim().toLowerCase();
            return (normCurId && lu === normCurId) || (normCurEmail && lu === normCurEmail);
          });
        };

        if (!hasLoadedBroadcastsOnce) {
          if (isLoggedInNonAdmin) {
            const seen = readSeenPosts(curUser.id);
            const nowMs = Date.now();
            remoteData.adminBroadcasts.forEach((b) => {
              knownBroadcastIds.add(b.id);
              if (!isBroadcastVisibleToRole(b, curUser.role)) return;
              if (isDismissedForCurrentUser(b) || seen.broadcasts.has(b.id)) return;
              markPostSeen(curUser.id, 'broadcasts', b.id);
              const createdMs = b.createdAt ? new Date(b.createdAt).getTime() : 0;
              if (Number.isFinite(createdMs) && createdMs > 0 && nowMs - createdMs <= RECENT_WINDOW_MS) {
                triggerPushNotification(`Thông báo từ Admin: ${b.title}`, {
                  message: b.content.slice(0, 140) + (b.content.length > 140 ? '...' : ''),
                  type: 'system',
                  targetTab: 'classroom',
                  actionLabel: 'Xem ở Nhóm Lớp',
                });
              }
            });
          } else {
            remoteData.adminBroadcasts.forEach((b) => knownBroadcastIds.add(b.id));
          }
          hasLoadedBroadcastsOnce = true;
        } else {
          const freshBroadcasts = remoteData.adminBroadcasts.filter((b) => !knownBroadcastIds.has(b.id));
          if (freshBroadcasts.length > 0 && isLoggedInNonAdmin) {
            const seen = readSeenPosts(curUser.id);
            freshBroadcasts.forEach((b) => {
              knownBroadcastIds.add(b.id);
              if (!isBroadcastVisibleToRole(b, curUser.role)) return;
              if (isDismissedForCurrentUser(b) || seen.broadcasts.has(b.id)) return;
              markPostSeen(curUser.id, 'broadcasts', b.id);
              triggerPushNotification(`Thông báo từ Admin: ${b.title}`, {
                message: b.content.slice(0, 140) + (b.content.length > 140 ? '...' : ''),
                type: 'system',
                targetTab: 'classroom',
                actionLabel: 'Xem ở Nhóm Lớp',
              });
            });
          }
          remoteData.adminBroadcasts.forEach((b) => knownBroadcastIds.add(b.id));
        }

        setAdminBroadcasts(remoteData.adminBroadcasts);
      }

      if (Array.isArray(remoteData.questionBank)) {
        setQuestionBank(remoteData.questionBank);
      }

      if (Array.isArray(remoteData.liveQuizzes)) {
        setLiveQuizzes(remoteData.liveQuizzes);
      }

      if (Array.isArray(remoteData.gameQuestions)) {
        setGameQuestions(remoteData.gameQuestions);
      }

      if (remoteData.gameLeaderboard && typeof remoteData.gameLeaderboard === 'object') {
        setGameLeaderboard(remoteData.gameLeaderboard);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Phân quyền bảo mật tuyệt đối: Tự động điều hướng nếu tab không thuộc vai trò đang đăng nhập
  useEffect(() => {
    if (!isAuthenticated) return;
    if (userRole === 'admin') {
      if (
        currentTab !== 'admin_dashboard' &&
        currentTab !== 'admin_broadcasts' &&
        currentTab !== 'game_arena' &&
        currentTab !== 'notes' &&
        currentTab !== 'profile'
      ) {
        setCurrentTab('admin_dashboard');
      }
    } else if (userRole === 'teacher') {
      const baseTeacherTabs = ['classroom', 'teacher_gradebook', 'ranking', 'game_arena', 'teacher_portal', 'exam_repository', 'notes', 'profile', 'exam'];
      const isAllowedBase = baseTeacherTabs.includes(currentTab);
      const isAllowedSubject =
        ['geometry', 'physics_sim', 'chemistry_lab'].includes(currentTab) &&
        canAccessSubjectTab(currentTab, userRole, userProfile.subject);
      if (!isAllowedBase && !isAllowedSubject) {
        setCurrentTab('classroom');
      }
    } else if (userRole === 'student') {
      const allowedStudentTabs = ['classroom', 'game_arena', 'student_history', 'geometry', 'physics_sim', 'chemistry_lab', 'notes', 'profile', 'exam'];
      if (!allowedStudentTabs.includes(currentTab)) {
        setCurrentTab('classroom');
      }
    }
  }, [userRole, userProfile.subject, currentTab, isAuthenticated]);

  // Đăng nhập thành công (Đặt mốc thời gian phiên 24 giờ)
  const handleLoginSuccess = (user: UserProfile, rememberMe = true) => {
    const loginAt = Date.now();
    const safeUser = sanitizeUserForClient(user);
    setUserProfile(safeUser);
    setUserRole(safeUser.role);
    setSessionLoginAt(loginAt);
    setSessionExpiredNotice(null);
    setIsAuthenticated(true);
    if (safeUser.role === 'admin') {
      // BẢO MẬT: KHÔNG LƯU TÀI KHOẢN ADMIN VÀO LOCALSTORAGE
      try {
        localStorage.removeItem('math_nbk_auth_user');
        localStorage.removeItem(SESSION_LOGIN_AT_KEY);
        sessionStorage.removeItem('math_nbk_auth_session');
        sessionStorage.setItem('math_nbk_admin_session', 'true');
        sessionStorage.setItem(SESSION_LOGIN_AT_KEY, String(loginAt));
      } catch {}
      setCurrentTab('admin_dashboard');
    } else {
      rememberSessionRef.current = rememberMe;
      try {
        if (rememberMe) {
          localStorage.setItem('math_nbk_auth_user', JSON.stringify(safeUser));
          localStorage.setItem(SESSION_LOGIN_AT_KEY, String(loginAt));
          sessionStorage.removeItem('math_nbk_auth_session');
          sessionStorage.removeItem(SESSION_LOGIN_AT_KEY);
        } else {
          sessionStorage.setItem('math_nbk_auth_session', JSON.stringify(safeUser));
          sessionStorage.setItem(SESSION_LOGIN_AT_KEY, String(loginAt));
          localStorage.removeItem('math_nbk_auth_user');
          localStorage.removeItem(SESSION_LOGIN_AT_KEY);
        }
      } catch {}
      setCurrentTab('classroom');
    }
  };

  // Yêu cầu đăng xuất (Hiện modal xác nhận)
  const handleLogout = () => {
    setShowLogoutConfirm(true);
  };

  // Xác nhận đăng xuất
  const handleConfirmLogout = () => {
    setShowLogoutConfirm(false);
    setShowLikiAssistant(false);
    setIsAuthenticated(false);
    setSessionLoginAt(null);
    setSessionExpiredNotice(null);
    setUserProfile(INITIAL_USER_PROFILE);
    setUserRole('student');
    setCurrentTab('classroom');
    clearStoredAuthSession();
    clearServerAuthToken();
    void signOutFirebaseAuth();
  };

  // Admin gửi thông báo tin nhắn đến tất cả mọi người, chỉ giáo viên hoặc chỉ học sinh (hiển thị trong Nhóm Lớp)
  const handleSendAdminBroadcast = async (payload: {
    title: string;
    content: string;
    priority: 'normal' | 'important';
    category: BroadcastCategory;
    targetAudience: BroadcastTargetAudience;
    isPinned: boolean;
  }) => {
    const nowIso = new Date().toISOString();
    const newBroadcast: AdminBroadcastMessage = {
      id: `bc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: payload.title,
      content: payload.content,
      priority: payload.category === 'urgent' || payload.priority === 'important' ? 'important' : 'normal',
      category: payload.category || 'general',
      targetAudience: payload.targetAudience || 'all',
      isPinned: Boolean(payload.isPinned),
      pinnedAt: payload.isPinned ? nowIso : undefined,
      senderId: userProfile.id,
      senderName: userProfile.name || 'Ban Quản Trị Hệ Thống',
      createdAt: nowIso,
      deletedByUserIds: [],
    };
    setAdminBroadcasts((prev) => sortAdminBroadcasts([newBroadcast, ...prev]));
    await dbSendAdminBroadcast(newBroadcast);
    triggerPushNotification('Đã phát thông báo hệ thống', {
      message: `"${newBroadcast.title}" đã được gửi tới nhóm ${getBroadcastAudienceLabel(newBroadcast.targetAudience)} và hiển thị tại Nhóm Lớp.`,
      type: 'system',
      targetTab: 'admin_broadcasts',
    });
  };

  // Admin ghim hoặc bỏ ghim thông báo chung
  const handleTogglePinBroadcast = async (broadcastId: string, isPinned: boolean) => {
    if (!broadcastId) return;
    const pinnedAt = isPinned ? new Date().toISOString() : undefined;
    setAdminBroadcasts((prev) =>
      sortAdminBroadcasts(
        prev.map((b) => (b.id === broadcastId ? { ...b, isPinned, pinnedAt } : b))
      )
    );
    await dbTogglePinAdminBroadcast(broadcastId, isPinned);
  };

  // Người dùng tự xóa hẳn thông báo khỏi tài khoản của riêng mình (bị chặn nếu tin nhắn đang được ghim)
  const handleDismissBroadcastForUser = async (broadcastId: string) => {
    const normId = (userProfile.id || '').trim().toLowerCase();
    if (!broadcastId || !normId) return;
    const target = adminBroadcasts.find((b) => b.id === broadcastId);
    if (target?.isPinned) return;
    markBroadcastDismissedLocally(normId, broadcastId);
    setBroadcastDismissTick((t) => t + 1);
    setAdminBroadcasts((prev) =>
      prev.map((b) => {
        if (b.id === broadcastId) {
          const next = new Set((b.deletedByUserIds || []).map((id) => String(id).trim().toLowerCase()));
          next.add(normId);
          return { ...b, deletedByUserIds: Array.from(next) };
        }
        return b;
      })
    );
    await dbDismissBroadcastForUser(broadcastId, normId);
  };

  // Admin thu hồi/xóa vĩnh viễn một thông báo khỏi toàn hệ thống
  const handleDeleteAdminBroadcastGlobally = async (broadcastId: string) => {
    if (!broadcastId) return;
    setAdminBroadcasts((prev) => prev.filter((b) => b.id !== broadcastId));
    await dbDeleteAdminBroadcastGlobally(broadcastId);
  };

  // Admin phê duyệt kích hoạt tài khoản (Đồng bộ ngay lên Server DB)
  const handleApproveUser = (userId: string) => {
    setAllUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, status: 'active' } : u))
    );
    dbApproveUser(userId).catch(console.error);

    const approvedUser = allUsers.find((u) => u.id === userId);
    triggerPushNotification('Phê duyệt tài khoản thành công', {
      message: `Tài khoản của ${approvedUser ? approvedUser.name : userId} đã được kích hoạt thành công!`,
      type: 'system',
      targetTab: 'admin_dashboard',
    });
  };

  // Admin lưu cấu hình duyệt tự động (Auto-Approval Settings)
  const handleUpdateAutoApprovalSettings = (newSettings: AutoApprovalSettings) => {
    setAutoApprovalSettings(newSettings);
    dbSaveAdminSettings(newSettings).catch(console.error);
    triggerPushNotification('Cấu hình duyệt tự động', {
      message: `Đã ${newSettings.enabled ? 'BẬT' : 'TẮT'} chế độ tự động phê duyệt tài khoản mới!`,
      type: 'system',
      targetTab: 'admin_dashboard',
    });
  };

  // Admin phê duyệt tự động toàn bộ người dùng đang ở trạng thái pending_approval
  const handleApproveAllUsers = async (
    targetRole: 'all' | 'student' | 'teacher' = 'all'
  ) => {
    setAllUsers((prev) =>
      prev.map((u) => {
        if (u.status === 'pending_approval') {
          if (targetRole === 'all' || u.role === targetRole) {
            return {
              ...u,
              status: 'active',
              rejectionReason: undefined,
              approvedAt: new Date().toISOString(),
            };
          }
        }
        return u;
      })
    );

    const res = await dbApproveAllUsers(targetRole, 'free');
    triggerPushNotification('Phê duyệt tự động hoàn tất', {
      message: `Đã tự động phê duyệt và kích hoạt thành công ${res.approvedCount} tài khoản!`,
      type: 'system',
      targetTab: 'admin_dashboard',
    });
  };

  // Admin từ chối yêu cầu đăng ký (Đồng bộ ngay lên Server DB)
  const handleRejectUser = (userId: string, reason?: string) => {
    setAllUsers((prev) =>
      prev.map((u) =>
        u.id === userId ? { ...u, status: 'rejected', rejectionReason: reason || 'Thông tin không hợp lệ' } : u
      )
    );
    dbRejectUser(userId, reason).catch(console.error);
  };

  // Cập nhật thông tin hồ sơ (ảnh đại diện, mật khẩu, thông tin cá nhân) đồng bộ vào allUsers và Server DB
  const handleUpdateProfile = (updated: UserProfile) => {
    const safe = sanitizeUserForClient(updated);
    setUserProfile(safe);
    setAllUsers((prev) => prev.map((u) => (u.id === safe.id ? { ...u, ...safe } : u)));
    if (safe.role !== 'admin') {
      try {
        if (rememberSessionRef.current) {
          localStorage.setItem('math_nbk_auth_user', JSON.stringify(safe));
        } else {
          sessionStorage.setItem('math_nbk_auth_session', JSON.stringify(safe));
        }
      } catch {}
    }
    dbUpdateUser(updated).catch(console.error);
  };

  // Admin cấp mới tài khoản
  const handleCreateUser = (newUser: UserProfile) => {
    const safe = sanitizeUserForClient(newUser);
    setAllUsers((prev) => [safe, ...prev]);
    dbUpdateUser(newUser).catch(console.error);
  };

  // Admin cập nhật tài khoản / đổi mật khẩu người dùng
  const handleUpdateUser = (updatedUser: UserProfile) => {
    const safe = sanitizeUserForClient(updatedUser);
    setAllUsers((prev) => prev.map((u) => (u.id === safe.id ? { ...u, ...safe } : u)));
    dbUpdateUser(updatedUser).catch(console.error);
    if (userProfile.id === safe.id) {
      setUserProfile(safe);
      if (safe.role !== 'admin') {
        try {
          if (rememberSessionRef.current) {
            localStorage.setItem('math_nbk_auth_user', JSON.stringify(safe));
          } else {
            sessionStorage.setItem('math_nbk_auth_session', JSON.stringify(safe));
          }
        } catch {}
      }
    }
  };

  // Admin xóa tài khoản người dùng
  const handleDeleteUser = (userId: string) => {
    setAllUsers((prev) => prev.filter((u) => u.id !== userId));
    dbDeleteUser(userId).catch(console.error);
  };

  // Cập nhật lớp học đồng bộ lên Server
  const handleUpdateClassrooms = (updated: Classroom[]) => {
    classroomsRef.current = updated;
    setClassrooms(updated);
    dbSaveClassrooms(updated).catch(console.error);
  };

  const handleSaveClassroomRankingConfig = async (classId: string, config: ClassroomRankingConfig) => {
    const nowIso = new Date().toISOString();
    let targetClass: Classroom | undefined;
    setClassrooms((prev) =>
      prev.map((c) => {
        if (c.id !== classId) return c;
        targetClass = { ...c, rankingConfig: config, rankingUpdatedAt: nowIso };
        return targetClass;
      })
    );
    const ok = await dbSaveClassroomRankingConfig(classId, config, targetClass);
    if (!ok) {
      throw new Error('Không thể lưu cấu hình thang điểm lên máy chủ.');
    }
  };

  const handleAdjustStudentBonusPoints = async (
    classId: string,
    student: { id: string; name: string },
    delta: number,
    note?: string
  ) => {
    if (userProfile.role !== 'teacher' && userProfile.role !== 'admin') return;
    if (userProfile.role === 'teacher' && !teacherOwnedClassIdSet.has(classId)) return;

    const canonicalKey = student.id.trim().toLowerCase();
    const matchedUser = allUsers.find(
      (u) =>
        (u.id || '').trim().toLowerCase() === canonicalKey ||
        (u.email || '').trim().toLowerCase() === canonicalKey
    );
    const aliasKeys = [canonicalKey];
    if (matchedUser?.id) aliasKeys.push(matchedUser.id.trim().toLowerCase());
    if (matchedUser?.email) aliasKeys.push(matchedUser.email.trim().toLowerCase());

    let fallbackClassroom: Classroom | undefined;
    setClassrooms((prev) =>
      prev.map((c) => {
        if (c.id !== classId) return c;
        const nextCls = applyStudentBonusPointDelta(c, {
          studentId: student.id,
          studentName: student.name,
          delta,
          note,
          awardedBy: userProfile.name || 'Giáo viên',
          allUsers,
        });
        fallbackClassroom = nextCls;
        return nextCls;
      })
    );

    const savedCls = await dbUpdateClassroomBonusPoint({
      classId,
      studentId: student.id,
      studentName: student.name,
      delta,
      note,
      awardedBy: userProfile.name || 'Giáo viên',
      aliasKeys: Array.from(new Set(aliasKeys)),
      fallbackClassroom,
    });
    if (!savedCls) {
      throw new Error('Không thể lưu điểm cộng lên máy chủ.');
    }
    setClassrooms((prev) => prev.map((c) => (c.id === classId ? savedCls : c)));
  };

  // Cập nhật bài học đồng bộ lên Server & Firestore
  const handleUpdateLessons = (updated: ClassroomLesson[]) => {
    setClassroomLessons(updated);
    dbSaveLessons(updated).catch(console.error);
  };

  // Cập nhật thứ tự bài học (chỉ gửi các bài học bị thay đổi sortOrder lên Server & Firestore)
  const handleReorderLessons = async (changedLessons: ClassroomLesson[]) => {
    if (!Array.isArray(changedLessons) || changedLessons.length === 0) return;
    const changedMap = new Map(changedLessons.map((l) => [l.id, l]));
    setClassroomLessons((prev) => prev.map((l) => changedMap.get(l.id) || l));
    await dbSaveLessons(changedLessons).catch(console.error);
  };

  // Lưu 1 bài học (Thêm mới hoặc Sửa) đồng bộ ngay lên Firestore
  const handleSaveLesson = async (lesson: ClassroomLesson) => {
    let previousSnapshot: ClassroomLesson[] = [];
    // Cập nhật giao diện tức thời (Optimistic UI update)
    setClassroomLessons((prev) => {
      previousSnapshot = prev;
      const idx = prev.findIndex((l) => l.id === lesson.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = lesson;
        return copy;
      }
      return [lesson, ...prev];
    });

    console.log('[handleSaveLesson] Bắt đầu đồng bộ bài học lên Firestore & Server:', {
      lessonId: lesson.id,
      title: lesson.title,
      classId: lesson.classId,
      chapter: lesson.chapter,
      hasPdf: !!lesson.pdfAttachment,
      hasPracticePdf: !!lesson.practicePdfAttachment,
      timestamp: new Date().toISOString(),
    });

    try {
      const success = await dbSaveLesson(lesson);
      if (!success) {
        throw new Error('Hệ thống cơ sở dữ liệu không phản hồi trạng thái thành công.');
      }
      console.log('[handleSaveLesson] Đồng bộ bài học lên Firestore & Server THÀNH CÔNG:', lesson.id);
      const latestClassrooms = classroomsRef.current;
      const targetClass = latestClassrooms.find((c) => c.id === lesson.classId);
      if (
        targetClass &&
        Array.isArray(targetClass.chapterOrder) &&
        lesson.chapter?.trim() &&
        !targetClass.chapterOrder.includes(lesson.chapter.trim())
      ) {
        const updatedClasses = latestClassrooms.map((c) =>
          c.id === targetClass.id
            ? { ...c, chapterOrder: [...(c.chapterOrder || []), lesson.chapter.trim()] }
            : c
        );
        handleUpdateClassrooms(updatedClasses);
      }
      const className = targetClass ? targetClass.name : 'Nhóm lớp';
      triggerPushNotification(`Đã đăng bài học: ${lesson.title}`, {
        message: `Đã xuất bản bài học "${lesson.title}" (${lesson.chapter}) trong ${className}.`,
        type: 'lesson_published',
        targetTab: 'classroom',
        targetClassId: lesson.classId,
        lessonId: lesson.id,
        actionLabel: 'Xem bài học',
      });
    } catch (error: any) {
      setClassroomLessons(previousSnapshot);
      console.error('[handleSaveLesson] LỖI ĐỒNG BỘ BÀI HỌC LÊN FIRESTORE HOẶC SERVER:', {
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        errorMessage: error instanceof Error ? error.message : String(error),
        errorStack: error?.stack,
        fullError: error,
      });

      // Trích xuất thông điệp lỗi rõ ràng, chi tiết để hiển thị trên Toast
      let userFriendlyMessage = 'Không thể đồng bộ bài học lên cơ sở dữ liệu Firestore.';
      const rawMsg = error instanceof Error ? error.message : String(error);

      try {
        // Kiểm tra cấu trúc FirestoreErrorInfo JSON chuẩn
        const parsed = JSON.parse(rawMsg);
        if (parsed && (parsed.error || parsed.operationType)) {
          userFriendlyMessage = `Lỗi Firestore [${parsed.operationType} ${parsed.path || ''}]: ${parsed.error}`;
        }
      } catch {
        if (rawMsg.includes('permission-denied') || rawMsg.includes('Missing or insufficient permissions')) {
          userFriendlyMessage = 'Lỗi bảo mật Firestore: Thiếu quyền ghi dữ liệu bài học (Permission Denied).';
        } else if (rawMsg.includes('quota') || rawMsg.includes('RESOURCE_EXHAUSTED')) {
          userFriendlyMessage = 'Lỗi hạn ngạch Firestore: Đã vượt quá giới hạn truy cập hôm nay (Quota Exceeded).';
        } else if (rawMsg.includes('413') || rawMsg.includes('Payload Too Large')) {
          userFriendlyMessage = 'Lỗi dung lượng: File đính kèm quá lớn vượt giới hạn cho phép.';
        } else if (rawMsg.includes('the client is offline')) {
          userFriendlyMessage = 'Lỗi mạng: Không thể kết nối với Firestore (Thiết bị đang offline).';
        } else {
          userFriendlyMessage = `Chi tiết lỗi: ${rawMsg}`;
        }
      }

      // Hiển thị Toast thông báo lỗi trực tiếp trên giao diện
      triggerPushNotification('Lỗi Đồng Bộ Bài Học!', {
        message: userFriendlyMessage,
        type: 'error',
        targetTab: 'classroom',
      });

      // Ném lại lỗi để form modal (ClassroomManagerView) bắt và hiển thị thông báo lỗi tại chỗ
      throw error;
    }
  };

  // Xóa 1 bài học và dữ liệu liên quan đồng bộ ngay trên Firestore & Server
  const handleDeleteLesson = async (lessonId: string) => {
    const target = classroomLessons.find((l) => l.id === lessonId);
    const title = target?.title || 'Bài học';

    setClassroomLessons((prev) => prev.filter((l) => l.id !== lessonId));
    try {
      await dbDeleteLesson(lessonId);
      triggerPushNotification('Đã Xóa Bài Học!', {
        message: `Đã xóa bài học "${title}" và các file tài liệu đính kèm thành công.`,
        type: 'system',
        targetTab: 'classroom',
      });
    } catch (err) {
      console.error('Lỗi khi xóa bài học:', err);
    }
  };

  // Xóa 1 đề thi và TOÀN BỘ dữ liệu liên quan (Bài nộp, Bảng điểm, Nhật ký vi phạm, Giao đề lớp)
  const handleDeleteExam = async (examId: string) => {
    deletedExamIdsRef.current.add(examId);
    markExamDeletedLocally(examId);
    const currentExams = examsListRef.current;
    const target = currentExams.find((e) => e.id === examId);
    const title = target?.title || 'Đề thi';

    // 1. Cập nhật state danh sách đề thi & localStorage (đã lược bỏ ảnh nặng)
    const nextExams = currentExams.filter((e) => e.id !== examId);
    examsListRef.current = nextExams;
    setExamsList(nextExams);
    writeExamsCacheSafe(nextExams);

    // 2. Xóa toàn bộ bài làm / bài nộp của đề thi này trong state
    submissionsRef.current = submissionsRef.current.filter((s) => s.examId !== examId);
    setSubmissions((prev) => prev.filter((s) => s.examId !== examId));

    // 3. Xóa toàn bộ nhật ký vi phạm cheatLogs của đề thi này trong state
    setCheatLogs((prev) => prev.filter((c) => c.examId !== examId));

    // 4. Gỡ đề thi khỏi toàn bộ các nhóm lớp trong state & đồng bộ ngay lên Firestore/Server
    const nextClassrooms = classroomsRef.current.map((cls) => ({
      ...cls,
      assignedExamIds: (cls.assignedExamIds || []).filter((id) => id !== examId),
    }));
    classroomsRef.current = nextClassrooms;
    setClassrooms(nextClassrooms);
    try {
      localStorage.setItem('math_liki_classrooms', JSON.stringify(nextClassrooms));
    } catch {}

    // 5. Nếu đang kích hoạt đề thi này, chuyển sang đề khác
    if (activeExamId === examId) {
      setActiveExamId(nextExams[0]?.id || '');
    }

    // 6. Xóa triệt để trên Firestore Database & Server API (đã tự động gỡ khỏi mọi classrooms trên cả Server & Firestore)
    try {
      await dbDeleteExam(examId);
      triggerPushNotification('Đã Xóa Đề Thi!', {
        message: `Đã xóa đề thi "${title}" cùng toàn bộ bài nộp và dữ liệu liên quan thành công.`,
        type: 'exam_published',
      });
    } catch (err) {
      console.error('Lỗi khi xóa đề thi:', err);
    }
  };

  // Quản trị viên / Giáo viên giải tán nhóm lớp và toàn bộ dữ liệu liên quan
  const handleDisbandClassroom = async (classId: string) => {
    const targetClass = classrooms.find((c) => c.id === classId);
    const className = targetClass?.name || 'Nhóm lớp';

    // 1. Cập nhật state & ref local ngay lập tức
    setClassrooms((prev) => {
      const next = prev.filter((c) => c.id !== classId);
      classroomsRef.current = next;
      try {
        localStorage.setItem('math_liki_classrooms', JSON.stringify(next));
      } catch {}
      return next;
    });
    setClassroomLessons((prev) => prev.filter((l) => l.classId !== classId));
    setClassroomMessages((prev) => {
      const next = { ...prev };
      delete next[classId];
      return next;
    });

    // 2. Gỡ mã lớp khỏi targetClassIds của các đề thi
    setExamsList((prev) => {
      const next = prev.map((ex) => {
        if (ex.targetClassIds && ex.targetClassIds.includes(classId)) {
          const nextTargets = ex.targetClassIds.filter((cid) => cid !== classId);
          return {
            ...ex,
            targetClassIds: nextTargets,
            distributionType: nextTargets.length > 0 ? ('classroom' as const) : ('repository' as const),
          };
        }
        return ex;
      });
      examsListRef.current = next;
      writeExamsCacheSafe(next);
      return next;
    });

    // 3. Đồng bộ xóa vĩnh viễn trên Firestore Database & Server API
    try {
      await dbDisbandClassroom(classId);
      triggerPushNotification('Giải Tán Nhóm Lớp Thành Công', {
        message: `Đã giải tán thành công nhóm lớp "${className}" cùng toàn bộ bài học và tin nhắn liên quan.`,
        type: 'system',
        targetTab: 'classroom',
      });
    } catch (err) {
      console.error('Lỗi khi giải tán nhóm lớp:', err);
    }
  };

  // Phân phối / Giao đề thi từ kho đề cho các nhóm lớp học (nguyên tử trên cả Exam & Classrooms)
  const handleAssignExamToClasses = async (
    examId: string,
    targetClassIds: string[],
    distributionType: 'classroom' | 'repository' | 'both',
    maxAttempts?: number,
    openTime?: string,
    closeTime?: string,
    enableScreenMonitoring?: boolean,
    maxInfractions?: number,
    scoreVisibility?: ScoreVisibilityMode,
    questionDisplayMode?: ExamQuestionDisplayMode
  ) => {
    const targetExam = examsListRef.current.find((e) => e.id === examId);
    if (!targetExam || isExamDeletedLocally(examId)) return;

    const allowedTargetClassIds = Array.from(
      new Set(
        userRole === 'teacher'
          ? targetClassIds.filter((cid) => teacherOwnedClassIdSet.has(cid))
          : targetClassIds
      )
    );

    const previousTargetClassIds = Array.from(
      new Set([
        ...(targetExam.targetClassIds || []),
        ...classroomsRef.current.filter((c) => (c.assignedExamIds || []).includes(examId)).map((c) => c.id),
      ])
    ).filter((cid) => userRole !== 'teacher' || teacherOwnedClassIdSet.has(cid));

    // Đề từ kho chỉ được giao cho các nhóm lớp (nếu chưa có lớp nào thì giữ ở trạng thái kho chưa giao)
    const enforcedDistributionType: 'classroom' | 'repository' =
      allowedTargetClassIds.length > 0 ? 'classroom' : 'repository';

    const updatedExam: Exam = {
      ...targetExam,
      teacherId: targetExam.teacherId || targetExam.createdById || (userRole === 'teacher' ? userProfile.id : undefined),
      createdById: targetExam.createdById || targetExam.teacherId || (userRole === 'teacher' ? userProfile.id : undefined),
      createdByEmail: targetExam.createdByEmail || (userRole === 'teacher' ? userProfile.email : undefined),
      targetClassIds: allowedTargetClassIds,
      distributionType: enforcedDistributionType,
      maxAttempts: maxAttempts ?? targetExam.maxAttempts,
      openTime: openTime ?? targetExam.openTime,
      closeTime: closeTime ?? targetExam.closeTime,
      enableScreenMonitoring: enableScreenMonitoring !== undefined ? enableScreenMonitoring : targetExam.enableScreenMonitoring,
      maxInfractions: maxInfractions ?? targetExam.maxInfractions,
      scoreVisibility: scoreVisibility ?? targetExam.scoreVisibility,
      questionDisplayMode: questionDisplayMode ?? targetExam.questionDisplayMode ?? 'all',
    };

    const nextTargetSet = new Set(allowedTargetClassIds);
    previousTargetClassIds.forEach((cid) => {
      if (!nextTargetSet.has(cid)) markClassExamRemoved(cid, examId);
    });
    allowedTargetClassIds.forEach((cid) => markClassExamAssigned(cid, examId));
    markExamRecentlySaved(examId);

    setExamsList((prev) => {
      const next = prev.map((e) => (e.id === examId ? updatedExam : e));
      examsListRef.current = next;
      writeExamsCacheSafe(next);
      return next;
    });

    // Đồng bộ assignedExamIds vào từng nhóm lớp (giáo viên chỉ được sửa lớp thuộc quyền sở hữu)
    const updatedClassrooms = classroomsRef.current.map((cls) => {
      if (userRole === 'teacher' && !teacherOwnedClassIdSet.has(cls.id)) {
        return cls;
      }
      const shouldHaveExam = nextTargetSet.has(cls.id);
      const currentIds = cls.assignedExamIds || [];
      if (shouldHaveExam && !currentIds.includes(examId)) {
        return { ...cls, assignedExamIds: [...currentIds, examId] };
      } else if (!shouldHaveExam && currentIds.includes(examId)) {
        return { ...cls, assignedExamIds: currentIds.filter((id) => id !== examId) };
      }
      return cls;
    });

    classroomsRef.current = updatedClassrooms;
    setClassrooms(updatedClassrooms);
    try {
      localStorage.setItem('math_liki_classrooms', JSON.stringify(updatedClassrooms));
    } catch {}

    try {
      await dbAssignExamAtomic(
        updatedExam,
        updatedClassrooms,
        previousTargetClassIds,
        userRole === 'teacher' ? Array.from(teacherOwnedClassIdSet) : undefined
      );
      triggerPushNotification('Đã Phân Phối Đề Thi!', {
        message: `Đã giao đề thi "${updatedExam.title}" cho ${allowedTargetClassIds.length} nhóm lớp thành công!`,
        type: 'exam_published',
      });
    } catch (err) {
      console.error('Lỗi khi phân phối đề thi:', err);
    }
  };

  // Gỡ 1 đề thi khỏi 1 nhóm lớp nguyên tử (dùng trong ClassroomManagerView để cập nhật đồng thời cả Class và Exam)
  const handleRemoveExamFromClass = async (classId: string, examId: string) => {
    if (!classId || !examId) return;
    markClassExamRemoved(classId, examId);
    markExamRecentlySaved(examId);

    let updatedClassObj: Classroom | null = null;
    const nextClassrooms = classroomsRef.current.map((cls) => {
      if (cls.id !== classId) return cls;
      updatedClassObj = {
        ...cls,
        assignedExamIds: (cls.assignedExamIds || []).filter((id) => id !== examId),
      };
      return updatedClassObj;
    });
    classroomsRef.current = nextClassrooms;
    setClassrooms(nextClassrooms);
    try {
      localStorage.setItem('math_liki_classrooms', JSON.stringify(nextClassrooms));
    } catch {}

    const targetExam = examsListRef.current.find((e) => e.id === examId);
    let updatedExamObj: Exam | null = null;
    if (targetExam) {
      const nextTargets = (targetExam.targetClassIds || []).filter((cid) => cid !== classId);
      updatedExamObj = {
        ...targetExam,
        targetClassIds: nextTargets,
        distributionType: nextTargets.length === 0 ? 'repository' : 'classroom',
      };
      const nextExams = examsListRef.current.map((ex) => (ex.id === examId ? updatedExamObj! : ex));
      examsListRef.current = nextExams;
      setExamsList(nextExams);
      writeExamsCacheSafe(nextExams);
    }

    await dbRemoveExamFromClassroom(classId, examId, updatedClassObj, updatedExamObj);
  };

  // Giao 1 đề thi vào 1 nhóm lớp nguyên tử từ màn hình nhóm lớp
  const handleAssignSingleExamToClass = async (
    classId: string,
    examId: string,
    questionDisplayMode?: ExamQuestionDisplayMode
  ) => {
    if (!classId || !examId || isExamDeletedLocally(examId)) return;
    const targetExam = examsListRef.current.find((e) => e.id === examId);
    if (!targetExam) return;

    const prevTargets = Array.isArray(targetExam.targetClassIds) ? [...targetExam.targetClassIds] : [];
    const nextTargets = Array.from(new Set([...prevTargets, classId]));
    const updatedExam: Exam = {
      ...targetExam,
      targetClassIds: nextTargets,
      distributionType: 'classroom',
      questionDisplayMode: questionDisplayMode ?? targetExam.questionDisplayMode ?? 'all',
    };

    markClassExamAssigned(classId, examId);
    markExamRecentlySaved(examId);

    const nextExams = examsListRef.current.map((ex) => (ex.id === examId ? updatedExam : ex));
    examsListRef.current = nextExams;
    setExamsList(nextExams);
    writeExamsCacheSafe(nextExams);

    const nextClassrooms = classroomsRef.current.map((cls) => {
      if (cls.id !== classId) return cls;
      const currentAssigned = cls.assignedExamIds || [];
      if (currentAssigned.includes(examId)) return cls;
      return { ...cls, assignedExamIds: [...currentAssigned, examId] };
    });
    classroomsRef.current = nextClassrooms;
    setClassrooms(nextClassrooms);
    try {
      localStorage.setItem('math_liki_classrooms', JSON.stringify(nextClassrooms));
    } catch {}

    await dbAssignExamAtomic(updatedExam, nextClassrooms, prevTargets, [classId]);
  };

  // Xóa tin nhắn nhóm lớp
  const handleDeleteChatMessage = (messageId: string, classId: string) => {
    setClassroomMessages((prev) => ({
      ...prev,
      [classId]: (prev[classId] || []).filter((m) => m.id !== messageId),
    }));
    dbDeleteMessage(classId, messageId).catch(console.error);
  };

  // Gửi tin nhắn chat nhóm lớp đồng bộ tức thời qua Firestore & Server
  const handleSendChatMessage = (message: ClassroomChatMessage) => {
    setClassroomMessages((prev) => {
      const existing = prev[message.classId] || [];
      const msgMap = new Map<string, ClassroomChatMessage>();
      existing.forEach((m) => msgMap.set(m.id, m));
      msgMap.set(message.id, message);
      return {
        ...prev,
        [message.classId]: Array.from(msgMap.values()).sort(
          (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
        ),
      };
    });
    dbSaveMessage(message.classId, message).catch(console.error);
  };

  // Thả / Hủy tương tác biểu cảm Emoji trên tin nhắn chat đồng bộ tức thời
  const handleToggleReaction = (messageId: string, emoji: string, classId: string) => {
    setClassroomMessages((prev) => {
      const existing = prev[classId] || [];
      const updated = existing.map((msg) => {
        if (msg.id === messageId) {
          const reactions = msg.reactions || [];
          const found = reactions.find((r) => r.emoji === emoji);
          let nextReactions;
          if (found) {
            if (found.userIds.includes(userProfile.id)) {
              const nextUsers = found.userIds.filter((uid) => uid !== userProfile.id);
              if (nextUsers.length === 0) {
                nextReactions = reactions.filter((r) => r.emoji !== emoji);
              } else {
                nextReactions = reactions.map((r) =>
                  r.emoji === emoji ? { ...r, count: nextUsers.length, userIds: nextUsers } : r
                );
              }
            } else {
              nextReactions = reactions.map((r) =>
                r.emoji === emoji ? { ...r, count: r.count + 1, userIds: [...r.userIds, userProfile.id] } : r
              );
            }
          } else {
            nextReactions = [...reactions, { emoji, count: 1, userIds: [userProfile.id] }];
          }
          return { ...msg, reactions: nextReactions };
        }
        return msg;
      });
      return { ...prev, [classId]: updated };
    });
    dbToggleMessageReaction(classId, messageId, emoji, userProfile.id).catch(console.error);
  };

  const handleRecordCheatLog = (log: CheatLog) => {
    if (userProfileRef.current.role !== 'student') return;
    setCheatLogs((prev) => [log, ...prev]);
    dbSaveCheatLog(log).catch(console.error);
  };

  const handleDeleteCheatLog = async (logId: string) => {
    if (!logId) return;
    setCheatLogs((prev) => prev.filter((c) => c.id !== logId));
    await dbDeleteCheatLog(logId);
  };

  const handleClearAllCheatLogs = async () => {
    setCheatLogs([]);
    await dbClearAllCheatLogs();
  };

  // Giáo viên tạo đề mới: LUÔN chỉ được tải lên Kho Đề Thi (nếu cập nhật đề cũ đã có sẵn thì giữ nguyên lớp đã giao)
  const handlePublishExam = async (newExam: Exam): Promise<boolean> => {
    deletedExamIdsRef.current.delete(newExam.id);
    clearExamDeletedLocally(newExam.id);
    markExamRecentlySaved(newExam.id);

    const existingExam = examsListRef.current.find((e) => e.id === newExam.id);
    const isNewCreation = !existingExam;

    const rawExistingTargets =
      !isNewCreation && existingExam.targetClassIds && existingExam.targetClassIds.length > 0 && existingExam.distributionType !== 'repository'
        ? existingExam.targetClassIds
        : [];
    const targetClassIds =
      isNewCreation
        ? []
        : userRole === 'teacher'
        ? rawExistingTargets.filter((cid) => teacherOwnedClassIdSet.has(cid))
        : rawExistingTargets;

    const effectiveDistributionType: 'classroom' | 'repository' =
      targetClassIds.length > 0 ? 'classroom' : 'repository';

    const examWithTargets: Exam = {
      ...newExam,
      teacherId: newExam.teacherId || newExam.createdById || userProfile.id,
      createdById: newExam.createdById || newExam.teacherId || userProfile.id,
      createdByEmail: newExam.createdByEmail || userProfile.email || undefined,
      distributionType: effectiveDistributionType,
      targetClassIds,
    };

    // Lưu ngay lập tức vào React state + localStorage và tự động sắp xếp lần lượt theo tên đề
    setExamsList((prev) => {
      const filtered = prev.filter((e) => e.id !== examWithTargets.id);
      const next = sortExamsByTitle([examWithTargets, ...filtered]);
      writeExamsCacheSafe(next);
      return next;
    });
    setActiveExamId(examWithTargets.id);

    // Nếu cập nhật lại đề thi đã có từ trước (trùng ID), tự động chấm lại điểm các bài làm đã nộp
    const regradedOnRepublish = regradeAndSyncSubmissionsForExam(examWithTargets);

    // Chờ đồng bộ toàn bộ ảnh cắt & đề thi lên Firestore để mọi thiết bị đều xem được ngay
    let savedOk = false;
    try {
      savedOk = await dbSaveExam(examWithTargets);
    } catch (err) {
      console.error('Lỗi khi lưu đề thi lên DB:', err);
    }

    const notifMsg = isNewCreation
      ? `Đã lưu thành công đề thi "${newExam.title}" vào Kho Đề Thi (${newExam.durationMinutes} phút - ${newExam.questions.length} câu). Vào Kho Đề Thi để giao cho các nhóm lớp.`
      : `Đã cập nhật đề thi "${newExam.title}" (${newExam.durationMinutes} phút - ${newExam.questions.length} câu).${regradedOnRepublish > 0 ? ` Đã chấm lại điểm cho ${regradedOnRepublish} bài làm trước đó.` : ''}`;

    triggerPushNotification(isNewCreation ? `Đã lưu vào Kho Đề: ${newExam.title}` : `Cập nhật đề thi: ${newExam.title}`, {
      message: notifMsg,
      type: 'exam_published',
      targetTab: 'exam_repository',
      examId: newExam.id,
    });

    return savedOk;
  };

  // Tự động chấm lại điểm cho toàn bộ bài đã nộp của đề thi vừa được chỉnh sửa đáp án / thang điểm
  const regradeAndSyncSubmissionsForExam = (updatedExam: Exam): number => {
    const currentSubs = submissionsRef.current;
    if (!currentSubs || currentSubs.length === 0) return 0;

    const regradedSubs: StudentExamSubmission[] = [];
    const nextSubs = currentSubs.map((sub) => {
      const res = regradeSubmissionForExam(sub, updatedExam);
      if (res.changed) {
        regradedSubs.push(res.updated);
        return res.updated;
      }
      return sub;
    });

    if (regradedSubs.length > 0) {
      submissionsRef.current = nextSubs;
      setSubmissions(nextSubs);
      dbSaveSubmissionsBatch(regradedSubs).catch(console.error);
    }

    return regradedSubs.length;
  };

  // Cập nhật danh sách đề thi (Đồng bộ lên Firestore & Server DB)
  const handleUpdateExamsList = (updated: Exam[]) => {
    const sorted = sortExamsByTitle(updated);
    setExamsList(sorted);
    writeExamsCacheSafe(sorted);
    dbSaveExams(sorted).catch(console.error);
  };

  // Cập nhật 1 đề thi cụ thể (ví dụ khi sửa đề/đáp án hoặc gỡ/giao lớp) và tự động chấm lại điểm bài nộp cũ
  const handleSaveSingleExam = (updatedExam: Exam): number => {
    markExamRecentlySaved(updatedExam.id);
    setExamsList((prev) => {
      const next = sortExamsByTitle(prev.map((e) => (e.id === updatedExam.id ? updatedExam : e)));
      writeExamsCacheSafe(next);
      return next;
    });
    const regradedCount = regradeAndSyncSubmissionsForExam(updatedExam);
    dbSaveExam(updatedExam).catch(console.error);
    return regradedCount;
  };

  // Xử lý nộp bài thi của học sinh: tự động ghi nhận vào submissions & cộng XP (chỉ cộng 1 lần duy nhất cho lần làm đầu tiên mỗi đề) & phát thông báo kết quả & sync DB
  const handleAddSubmission = (submission: StudentExamSubmission) => {
    const matchedExam = examsListRef.current.find((e) => e.id === submission.examId);
    if (isPracticeWrongBankSubmission(submission, matchedExam)) {
      return;
    }
    const normStudentId = (submission.studentId || '').trim().toLowerCase();
    const normStudentEmail = (submission.studentEmail || '').trim().toLowerCase();
    const isFirstAttemptForExam = !submissionsRef.current.some((s) => {
      if (s.examId !== submission.examId) return false;
      const sid = (s.studentId || '').trim().toLowerCase();
      const semail = (s.studentEmail || '').trim().toLowerCase();
      return (
        (normStudentId && (sid === normStudentId || semail === normStudentId)) ||
        (normStudentEmail && (sid === normStudentEmail || semail === normStudentEmail))
      );
    });

    submissionsRef.current = [submission, ...submissionsRef.current];
    setSubmissions((prev) => [submission, ...prev]);
    dbSaveSubmission(submission).catch(console.error);

    if (isFirstAttemptForExam) {
      const currUser = userProfileRef.current;
      const updatedUser: UserProfile = {
        ...currUser,
        xp: currUser.xp + Math.round(submission.score * 15),
        streakDays: currUser.streakDays + 1,
      };
      setUserProfile(updatedUser);
      setAllUsers((all) => all.map((u) => (u.id === updatedUser.id ? { ...u, ...updatedUser } : u)));
      if (updatedUser.role !== 'admin') {
        try {
          if (rememberSessionRef.current) {
            localStorage.setItem('math_nbk_auth_user', JSON.stringify(updatedUser));
          } else {
            sessionStorage.setItem('math_nbk_auth_session', JSON.stringify(updatedUser));
          }
        } catch {}
      }
      dbUpdateUser(updatedUser).catch(console.error);
    }

    // Kích hoạt thông báo đẩy điểm thi hoặc xác nhận đã nộp bài (tôn trọng scoreVisibility của giáo viên)
    const targetExam = examsListRef.current.find((e) => e.id === submission.examId);
    const canViewScore = targetExam ? canStudentViewExamScore(targetExam) : true;
    const answersCount = Object.keys(submission.answers || {}).filter((k) => !k.endsWith('_essay_img')).length;
    const hasEssay = Boolean(targetExam?.questions?.some((q) => q.part === 'part_4_essay'));
    const essayPendingNote = hasEssay ? ' (Phần tự luận đang chờ GV chấm tay)' : '';
    const repeatNote = !isFirstAttemptForExam ? ' (Lần làm lại: điểm xếp hạng chỉ tính ở lần làm đầu tiên)' : '';

    if (canViewScore) {
      const examScale = getExamScaleInfo(targetExam, submission.score);
      const rankInfo = classifyScoreByScale(submission.score, examScale.totalPoints);
      const formattedScore = submission.score.toFixed(2);
      triggerPushNotification(`Kết quả chấm bài: ${submission.examTitle}`, {
        message: `Điểm số của bạn: ${formattedScore}/${formatPointsNumber(examScale.totalPoints)} (${rankInfo.percent}% · ${answersCount} mục đã làm). ${
          hasEssay
            ? 'Đã lưu học bạ. Giáo viên sẽ chấm và cập nhật điểm phần tự luận.'
            : rankInfo.key === 'excellent'
            ? 'Thành tích xuất sắc! 🎉'
            : 'Đã lưu học bạ. Nhấn để xem chi tiết lời giải.'
        }${repeatNote}`,
        type: 'exam_graded',
        targetTab: 'student_history',
        examId: submission.examId,
        score: submission.score,
      });
    } else {
      triggerPushNotification(`Đã nộp bài: ${submission.examTitle}`, {
        message: `Bài làm của bạn (${answersCount} mục đã làm) đã được ghi nhận an toàn. ${
          targetExam?.scoreVisibility === 'after_close'
            ? 'Điểm sẽ được công bố sau khi kết thúc đợt thi.'
            : 'Giáo viên đang ẩn điểm cho đề thi này.'
        }${essayPendingNote}${repeatNote}`,
        type: 'exam_graded',
        targetTab: 'student_history',
        examId: submission.examId,
      });
    }
  };

  // Cập nhật bài nộp (chấm điểm tự luận thủ công của giáo viên)
  const handleUpdateSubmission = async (updatedSubmission: StudentExamSubmission) => {
    if (!updatedSubmission || !updatedSubmission.id) return;
    submissionsRef.current = submissionsRef.current.map((s) =>
      s.id === updatedSubmission.id ? updatedSubmission : s
    );
    setSubmissions((prev) =>
      prev.map((s) => (s.id === updatedSubmission.id ? updatedSubmission : s))
    );
    await dbSaveSubmission(updatedSubmission);
  };

  // Giáo viên xóa 1 hoặc nhiều bài nộp của học sinh trong Tổng Hợp Điểm Thi
  const handleDeleteSubmission = async (submissionId: string) => {
    if (!submissionId) return;
    setSubmissions((prev) => prev.filter((s) => s.id !== submissionId));
    await dbDeleteSubmission(submissionId);
  };

  const handleDeleteMultipleSubmissions = async (submissionIds: string[]) => {
    if (!submissionIds || submissionIds.length === 0) return;
    const idSet = new Set(submissionIds);
    setSubmissions((prev) => prev.filter((s) => !idSet.has(s.id)));
    await dbDeleteSubmissionsBatch(submissionIds);
  };

  const handleSaveQuestionBankItems = async (items: QuestionBankItem[]): Promise<boolean> => {
    if (!items || items.length === 0) return false;
    setQuestionBank((prev) => {
      const map = new Map<string, QuestionBankItem>();
      prev.forEach((it) => map.set(it.id, it));
      items.forEach((it) => map.set(it.id, it));
      return Array.from(map.values());
    });
    return await dbSaveQuestionBankItems(items);
  };

  const handleDeleteQuestionBankItem = async (itemId: string): Promise<boolean> => {
    if (!itemId) return false;
    setQuestionBank((prev) => prev.filter((it) => it.id !== itemId));
    return await dbDeleteQuestionBankItem(itemId);
  };

  const handleClearQuestionBank = async (): Promise<boolean> => {
    const currentIds = questionBank.map((it) => it.id);
    setQuestionBank([]);
    return await dbClearQuestionBank(currentIds);
  };

  const handleSaveLiveQuiz = async (quiz: LiveQuizSession): Promise<boolean> => {
    const statusRank = (s?: string) => (s === 'finished' ? 2 : s === 'in_progress' ? 1 : 0);
    setLiveQuizzes((prev) => {
      const exists = prev.some((q) => q.id === quiz.id);
      if (!exists) return [quiz, ...prev];
      return prev.map((q) => {
        if (q.id !== quiz.id) return q;
        const mergedParticipants = { ...(q.participants || {}) };
        Object.entries(quiz.participants || {}).forEach(([k, p]) => {
          if (!p) return;
          const prevP = mergedParticipants[k];
          mergedParticipants[k] = prevP
            ? {
                ...prevP,
                ...p,
                score: Math.max(Number(prevP.score) || 0, Number(p.score) || 0),
                correctCount: Math.max(Number(prevP.correctCount) || 0, Number(p.correctCount) || 0),
                answeredIndices: { ...(prevP.answeredIndices || {}), ...(p.answeredIndices || {}) },
              }
            : p;
        });
        const qVer = Number(q.stateVersion) || 0;
        const inVer = Number(quiz.stateVersion) || 0;
        let winner = quiz;
        if (qVer !== inVer) {
          winner = qVer > inVer ? q : quiz;
        } else if (statusRank(q.status) !== statusRank(quiz.status)) {
          winner = statusRank(q.status) > statusRank(quiz.status) ? q : quiz;
        } else if (
          q.status === 'in_progress' &&
          quiz.status === 'in_progress' &&
          (q.currentQuestionIndex || 0) > (quiz.currentQuestionIndex || 0)
        ) {
          winner = q;
        }
        return { ...winner, participants: mergedParticipants };
      });
    });
    return dbSaveLiveQuiz(quiz);
  };

  const handleSubmitLiveQuizAnswer = async (payload: {
    quizId: string;
    studentId: string;
    studentName: string;
    questionIndex: number;
    answer: string;
    isCorrect: boolean;
    scoreDelta: number;
  }): Promise<boolean> => {
    setLiveQuizzes((prev) =>
      prev.map((q) => {
        if (q.id !== payload.quizId) return q;
        const qKey = String(payload.questionIndex);
        const normSid = payload.studentId.trim().toLowerCase();
        const safeKey = normSid.replace(/[^a-z0-9_-]/g, '_') || 'student';
        const existingParticipants = q.participants || {};
        const matchedKey =
          existingParticipants[safeKey] !== undefined
            ? safeKey
            : Object.keys(existingParticipants).find(
                (k) =>
                  k.trim().toLowerCase() === normSid ||
                  (existingParticipants[k]?.studentId || '').trim().toLowerCase() === normSid
              ) || safeKey;
        const prevP = existingParticipants[matchedKey] || {
          studentId: payload.studentId,
          studentName: payload.studentName,
          score: 0,
          correctCount: 0,
          answeredIndices: {},
        };
        if (prevP.answeredIndices && prevP.answeredIndices[qKey] !== undefined) return q;
        return {
          ...q,
          participants: {
            ...existingParticipants,
            [matchedKey]: {
              ...prevP,
              studentId: payload.studentId,
              studentName: payload.studentName || prevP.studentName,
              score: (prevP.score || 0) + (payload.scoreDelta || 0),
              correctCount: (prevP.correctCount || 0) + (payload.isCorrect ? 1 : 0),
              answeredIndices: { ...(prevP.answeredIndices || {}), [qKey]: payload.answer },
              lastAnsweredAt: new Date().toISOString(),
            },
          },
        };
      })
    );
    return dbSubmitLiveQuizAnswer(payload);
  };

  const handleDeleteLiveQuiz = async (quizId: string): Promise<boolean> => {
    setLiveQuizzes((prev) => prev.filter((q) => q.id !== quizId));
    return dbDeleteLiveQuiz(quizId);
  };

  // Nội dung màn hình theo tab hiện tại và vai trò người dùng
  const renderCurrentView = () => {
    // 1. Hồ Sơ Người Dùng (Học sinh, Giáo viên, Quản trị)
    if (currentTab === 'profile') {
      return (
        <UserProfileView
          userProfile={userProfile}
          onUpdateProfile={handleUpdateProfile}
          classrooms={visibleClassrooms}
          submissions={submissions}
          examsList={examsList}
          onNavigateToClassroom={() => setCurrentTab('classroom')}
          onLogout={handleLogout}
        />
      );
    }

    // 1b. Trò Chơi Luyện Tập & Bảng Xếp Hạng Toàn Server (Tất cả vai trò)
    if (currentTab === 'game_arena') {
      return (
        <GameArenaView
          currentUser={userProfile}
          allUsers={allUsers}
          examsList={userRole === 'teacher' ? visibleTeacherExams : examsList}
          questionBank={questionBank}
          gameQuestions={gameQuestions}
          gameLeaderboard={gameLeaderboard}
        />
      );
    }

    // 2. Vẽ Hình 2D & 3D (Học sinh hoặc Giáo viên Toán)
    if (currentTab === 'geometry' && canAccessSubjectTab('geometry', userRole, userProfile.subject)) {
      return <GeometryCanvasView currentUserId={userProfile.id} />;
    }

    // 2b. Mô Phỏng Vật Lý & Thí Nghiệm Hóa Học (Học sinh hoặc Giáo viên đúng bộ môn)
    if (currentTab === 'physics_sim' && canAccessSubjectTab('physics_sim', userRole, userProfile.subject)) {
      return <PhysicsSimulationLabView />;
    }
    if (currentTab === 'chemistry_lab' && canAccessSubjectTab('chemistry_lab', userRole, userProfile.subject)) {
      return <ChemistryExperimentLabView />;
    }

    // 2c. Ghi Chú Bảng Vẽ (Scrble Ink style)
    if (currentTab === 'notes') {
      return (
        <InkNotesView
          currentUserId={userProfile.id}
          currentUserName={userProfile.name}
          pendingExamImport={pendingExamForNotes}
          onConsumePendingExamImport={() => setPendingExamForNotes(null)}
          userRole={userRole}
          classrooms={visibleClassrooms}
          exams={userRole === 'teacher' ? visibleTeacherExams : examsList}
          lessons={classroomLessons}
          onSaveLesson={handleSaveLesson}
          onOpenSavedLesson={(classId, lessonId) => {
            setExternalClassJump({
              classId,
              tab: 'curriculum',
              lessonId,
              nonce: Date.now(),
            });
            setCurrentTab('classroom');
          }}
        />
      );
    }

    // 3. Quản trị viên (Super Admin)
    if (userRole === 'admin') {
      if (currentTab === 'admin_broadcasts') {
        const activeNonAdminUsers = allUsers.filter((u) => u.role !== 'admin' && u.status === 'active');
        const teacherCount = activeNonAdminUsers.filter((u) => u.role === 'teacher').length;
        const studentCount = activeNonAdminUsers.filter((u) => u.role === 'student').length;
        return (
          <AdminBroadcastView
            adminBroadcasts={adminBroadcasts}
            totalRecipientsCount={activeNonAdminUsers.length}
            teacherRecipientsCount={teacherCount}
            studentRecipientsCount={studentCount}
            onSendBroadcast={handleSendAdminBroadcast}
            onTogglePinBroadcast={handleTogglePinBroadcast}
            onDeleteBroadcastGlobally={handleDeleteAdminBroadcastGlobally}
          />
        );
      }

      return (
        <AdminDashboardView
          cheatLogs={cheatLogs}
          users={allUsers}
          onCreateUser={handleCreateUser}
          onUpdateUser={handleUpdateUser}
          onDeleteUser={handleDeleteUser}
          onApproveUser={handleApproveUser}
          onRejectUser={handleRejectUser}
          autoApprovalSettings={autoApprovalSettings}
          onUpdateAutoApprovalSettings={handleUpdateAutoApprovalSettings}
          onApproveAllUsers={handleApproveAllUsers}
          onDeleteCheatLog={handleDeleteCheatLog}
          onClearCheatLogs={handleClearAllCheatLogs}
        />
      );
    }

    // 4. Giáo viên
    if (userRole === 'teacher') {
      if (currentTab === 'classroom') {
        return (
          <ClassroomManagerView
            userRole={userRole}
            currentUserId={userProfile.id}
            currentUserName={userProfile.name}
            currentUserAvatar={userProfile.avatar}
            currentUserEmail={userProfile.email}
            classrooms={classrooms}
            onUpdateClassrooms={handleUpdateClassrooms}
            examsList={visibleTeacherExams}
            onSaveExam={handleSaveSingleExam}
            onRemoveExamFromClass={handleRemoveExamFromClass}
            onAssignExamToClass={handleAssignSingleExamToClass}
            onSelectExamToTake={(examId, classId) => {
              setActiveExamId(examId);
              setActiveExamClassId(classId || '');
              setCurrentTab('exam');
            }}
            onViewClassGradebook={() => {
              setCurrentTab('teacher_gradebook');
            }}
            allUsers={allUsers}
            submissions={submissions}
            classroomMessages={classroomMessages}
            onSendChatMessage={handleSendChatMessage}
            onDeleteChatMessage={handleDeleteChatMessage}
            onToggleReaction={handleToggleReaction}
            classroomLessons={classroomLessons}
            onUpdateLessons={handleUpdateLessons}
            onReorderLessons={handleReorderLessons}
            onSaveLesson={handleSaveLesson}
            onDeleteLesson={handleDeleteLesson}
            onDisbandClassroom={handleDisbandClassroom}
            externalClassJump={externalClassJump}
            resetGridNonce={classroomResetNonce}
            adminBroadcasts={visibleBroadcastsForUser}
            onDismissBroadcast={handleDismissBroadcastForUser}
            liveQuizzes={liveQuizzes}
            onSaveLiveQuiz={handleSaveLiveQuiz}
            onSubmitLiveQuizAnswer={handleSubmitLiveQuizAnswer}
            onDeleteLiveQuiz={handleDeleteLiveQuiz}
            onSaveRankingConfig={handleSaveClassroomRankingConfig}
            onAdjustStudentBonusPoints={handleAdjustStudentBonusPoints}
          />
        );
      }

      if (currentTab === 'ranking') {
        return (
          <ClassroomRankingView
            userRole={userRole}
            currentUserId={userProfile.id}
            currentUserEmail={userProfile.email}
            classrooms={visibleClassrooms}
            allUsers={allUsers}
            examsList={visibleTeacherExams}
            classroomLessons={classroomLessons}
            submissions={submissions}
            onSaveRankingConfig={handleSaveClassroomRankingConfig}
            onAdjustStudentBonusPoints={handleAdjustStudentBonusPoints}
            onNavigateToClassroom={() => setCurrentTab('classroom')}
          />
        );
      }

      if (currentTab === 'teacher_gradebook') {
        return (
          <TeacherGradebookView
            classrooms={visibleClassrooms}
            submissions={visibleTeacherSubmissions}
            examsList={visibleTeacherExams}
            userRole={userProfile.role}
            teacherName={userProfile.name}
            onSelectClassroom={() => {
              setCurrentTab('classroom');
            }}
            onPreviewExam={(examId) => {
              setActiveExamId(examId);
              setCurrentTab('exam');
            }}
            onDeleteExam={handleDeleteExam}
            onDeleteSubmission={handleDeleteSubmission}
            onDeleteMultipleSubmissions={handleDeleteMultipleSubmissions}
            onUpdateSubmission={handleUpdateSubmission}
          />
        );
      }

      if (currentTab === 'exam') {
        return (
          <ExamEngineView
            onRecordCheatLog={handleRecordCheatLog}
            examsList={visibleTeacherExams}
            activeExamId={activeExamId}
            onSelectExamId={setActiveExamId}
            submissions={visibleTeacherSubmissions}
            onExitExam={() => setCurrentTab('classroom')}
            isTeacherPreview={true}
          />
        );
      }

      if (currentTab === 'exam_repository') {
        return (
          <TeacherPortalView
            initialMode="manage_exams"
            classrooms={visibleClassrooms}
            onPublishExam={handlePublishExam}
            currentUserName={userProfile.name}
            currentUserId={userProfile.id}
            currentUserEmail={userProfile.email}
            examsList={visibleTeacherExams}
            onDeleteExam={handleDeleteExam}
            onAssignExamToClasses={handleAssignExamToClasses}
            onSaveSingleExam={handleSaveSingleExam}
            onPreviewExam={(exam) => {
              setActiveExamId(exam.id);
              setCurrentTab('exam');
            }}
            onReviewExamInNotes={(exam) => {
              setPendingExamForNotes({ exam, nonce: Date.now() });
              setCurrentTab('notes');
            }}
            questionBankItems={questionBank}
            onSaveQuestionBankItems={handleSaveQuestionBankItems}
            onDeleteQuestionBankItem={handleDeleteQuestionBankItem}
            onClearQuestionBank={handleClearQuestionBank}
          />
        );
      }

      // Default for teacher: Teacher Portal (Tạo đề thi thủ công & Tải PDF & Quản lý đề)
      return (
        <TeacherPortalView
          initialMode="manual"
          classrooms={visibleClassrooms}
          onPublishExam={handlePublishExam}
          currentUserName={userProfile.name}
          currentUserId={userProfile.id}
          currentUserEmail={userProfile.email}
          examsList={visibleTeacherExams}
          onDeleteExam={handleDeleteExam}
          onAssignExamToClasses={handleAssignExamToClasses}
          onSaveSingleExam={handleSaveSingleExam}
          onPreviewExam={(exam) => {
            setActiveExamId(exam.id);
            setCurrentTab('exam');
          }}
          onReviewExamInNotes={(exam) => {
            setPendingExamForNotes({ exam, nonce: Date.now() });
            setCurrentTab('notes');
          }}
          questionBankItems={questionBank}
          onSaveQuestionBankItems={handleSaveQuestionBankItems}
          onDeleteQuestionBankItem={handleDeleteQuestionBankItem}
          onClearQuestionBank={handleClearQuestionBank}
        />
      );
    }

    // 5. Học sinh
    switch (currentTab) {
      case 'classroom':
        return (
          <ClassroomManagerView
            userRole={userRole}
            currentUserId={userProfile.id}
            currentUserName={userProfile.name}
            currentUserAvatar={userProfile.avatar}
            currentUserEmail={userProfile.email}
            classrooms={classrooms}
            onUpdateClassrooms={handleUpdateClassrooms}
            examsList={examsList}
            onUpdateExamsList={handleUpdateExamsList}
            onRemoveExamFromClass={handleRemoveExamFromClass}
            onAssignExamToClass={handleAssignSingleExamToClass}
            onSelectExamToTake={(examId, classId) => {
              setPracticeOverrideExam(null);
              setActiveExamId(examId);
              setActiveExamClassId(classId || '');
              setCurrentTab('exam');
            }}
            allUsers={allUsers}
            submissions={submissions}
            classroomMessages={classroomMessages}
            onSendChatMessage={handleSendChatMessage}
            onDeleteChatMessage={handleDeleteChatMessage}
            onToggleReaction={handleToggleReaction}
            classroomLessons={classroomLessons}
            onUpdateLessons={handleUpdateLessons}
            onReorderLessons={handleReorderLessons}
            onSaveLesson={handleSaveLesson}
            onDeleteLesson={handleDeleteLesson}
            onDisbandClassroom={handleDisbandClassroom}
            externalClassJump={externalClassJump}
            resetGridNonce={classroomResetNonce}
            adminBroadcasts={visibleBroadcastsForUser}
            onDismissBroadcast={handleDismissBroadcastForUser}
            liveQuizzes={liveQuizzes}
            onSaveLiveQuiz={handleSaveLiveQuiz}
            onSubmitLiveQuizAnswer={handleSubmitLiveQuizAnswer}
            onDeleteLiveQuiz={handleDeleteLiveQuiz}
          />
        );
      case 'student_history':
        return (
          <StudentHistoryView
            currentStudentId={userProfile.id}
            submissions={submissions}
            examsList={examsList}
            classrooms={classrooms}
            onRetakeExam={(examId) => {
              setPracticeOverrideExam(null);
              setActiveExamId(examId);
              setCurrentTab('exam');
            }}
            onOpenExamHub={() => setCurrentTab('classroom')}
            onStartWrongBankPractice={(practiceExam) => {
              setPracticeOverrideExam(practiceExam);
              setActiveExamId(practiceExam.id);
              setCurrentTab('exam');
            }}
          />
        );
      case 'exam':
        return (
          <ExamEngineView
            onRecordCheatLog={handleRecordCheatLog}
            examsList={
              practiceOverrideExam
                ? [practiceOverrideExam, ...visibleStudentExams]
                : visibleStudentExams
            }
            activeExamId={activeExamId}
            onSelectExamId={setActiveExamId}
            onSubmitExam={handleAddSubmission}
            onViewHistory={() => {
              setPracticeOverrideExam(null);
              setCurrentTab('student_history');
            }}
            onExitExam={() => {
              setPracticeOverrideExam(null);
              setCurrentTab('classroom');
            }}
            studentProfile={{ id: userProfile.id, name: userProfile.name, email: userProfile.email }}
            defaultClassId={
              activeExamClassId ||
              visibleClassrooms.find((c) => c.studentIds?.includes(userProfile.id))?.id ||
              visibleClassrooms[0]?.id ||
              'general'
            }
            submissions={submissions}
          />
        );
      default:
        return (
          <ClassroomManagerView
            userRole={userRole}
            currentUserId={userProfile.id}
            currentUserName={userProfile.name}
            currentUserAvatar={userProfile.avatar}
            currentUserEmail={userProfile.email}
            classrooms={classrooms}
            onUpdateClassrooms={handleUpdateClassrooms}
            examsList={examsList}
            onUpdateExamsList={handleUpdateExamsList}
            onRemoveExamFromClass={handleRemoveExamFromClass}
            onAssignExamToClass={handleAssignSingleExamToClass}
            onSelectExamToTake={(examId, classId) => {
              setPracticeOverrideExam(null);
              setActiveExamId(examId);
              setActiveExamClassId(classId || '');
              setCurrentTab('exam');
            }}
            allUsers={allUsers}
            submissions={submissions}
            classroomMessages={classroomMessages}
            onSendChatMessage={handleSendChatMessage}
            onDeleteChatMessage={handleDeleteChatMessage}
            onToggleReaction={handleToggleReaction}
            classroomLessons={classroomLessons}
            onUpdateLessons={handleUpdateLessons}
            onReorderLessons={handleReorderLessons}
            onSaveLesson={handleSaveLesson}
            onDeleteLesson={handleDeleteLesson}
            onDisbandClassroom={handleDisbandClassroom}
            externalClassJump={externalClassJump}
            resetGridNonce={classroomResetNonce}
            adminBroadcasts={visibleBroadcastsForUser}
            onDismissBroadcast={handleDismissBroadcastForUser}
            liveQuizzes={liveQuizzes}
            onSaveLiveQuiz={handleSaveLiveQuiz}
            onSubmitLiveQuizAnswer={handleSubmitLiveQuizAnswer}
            onDeleteLiveQuiz={handleDeleteLiveQuiz}
          />
        );
    }
  };

  // Nếu chưa đăng nhập, hiển thị Giao diện Đăng nhập / Đăng ký
  if (!isAuthenticated) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
            <div className="bg-white border border-slate-200 rounded-2xl px-6 py-4 text-sm font-semibold text-slate-600 shadow-xs">
              Đang tải giao diện đăng nhập...
            </div>
          </div>
        }
      >
        <AuthLoginView
          allUsers={allUsers}
          onLoginSuccess={handleLoginSuccess}
          onRegisterUser={(user) => {
            const safe = sanitizeUserForClient(user);
            setAllUsers((prev) => (prev.some((u) => u.id === safe.id) ? prev : [safe, ...prev]));
          }}
          autoApprovalSettings={autoApprovalSettings}
          sessionExpiredNotice={sessionExpiredNotice}
          onDismissSessionNotice={() => setSessionExpiredNotice(null)}
        />
      </Suspense>
    );
  }

  const isExamMode = currentTab === 'exam';

  const handleMarkNotificationRead = (notifId: string) => {
    const activeUid = isAuthenticated && userProfile.id ? userProfile.id.trim().toLowerCase() : '';
    if (!activeUid || !notifId) return;
    const currentList = notificationsRef.current;
    const next = currentList.map((n) => (n.id === notifId ? { ...n, isRead: true } : n));
    setNotifications(next);
    saveLocalUserNotifications(activeUid, next);
    dbMarkUserNotificationsRead(activeUid, [notifId], next).catch(() => {});
  };

  const handleMarkAllNotificationsRead = () => {
    const activeUid = isAuthenticated && userProfile.id ? userProfile.id.trim().toLowerCase() : '';
    if (!activeUid) return;
    const currentList = notificationsRef.current;
    const next = currentList.map((n) => ({ ...n, isRead: true }));
    setNotifications(next);
    saveLocalUserNotifications(activeUid, next);
    dbMarkUserNotificationsRead(activeUid, 'all', next).catch(() => {});
  };

  const handleDeleteNotification = (notifId: string) => {
    const activeUid = isAuthenticated && userProfile.id ? userProfile.id.trim().toLowerCase() : '';
    if (!activeUid || !notifId) return;
    const currentList = notificationsRef.current;
    markUserNotificationsDeletedLocally(activeUid, [notifId]);
    const next = currentList.filter((n) => n.id !== notifId);
    setNotifications(next);
    saveLocalUserNotifications(activeUid, next);
    dismissFloatingToast(notifId);
    dbDeleteUserNotifications(activeUid, [notifId], currentList).catch(() => {});
  };

  const handleClearNotifications = () => {
    const activeUid = isAuthenticated && userProfile.id ? userProfile.id.trim().toLowerCase() : '';
    const currentList = notificationsRef.current;
    setNotifications([]);
    setFloatingToasts([]);
    if (!activeUid) return;
    dbDeleteUserNotifications(activeUid, 'all', currentList).catch(() => {});
  };

  const handleOpenNotificationTarget = (notif: PushNotificationItem) => {
    handleMarkNotificationRead(notif.id);
    if (notif.type === 'lesson_published' && notif.targetClassId) {
      setExternalClassJump({
        classId: notif.targetClassId,
        tab: 'curriculum',
        lessonId: notif.lessonId,
        nonce: Date.now(),
      });
      setCurrentTab('classroom');
    } else if (notif.type === 'exam_published' && notif.examId) {
      setActiveExamId(notif.examId);
      setCurrentTab(notif.targetTab || 'exam');
    } else {
      if (notif.targetClassId) {
        setExternalClassJump({
          classId: notif.targetClassId,
          tab: notif.type === 'chat_message' ? 'chat' : 'curriculum',
          lessonId: notif.lessonId,
          nonce: Date.now(),
        });
      }
      if (notif.targetTab) {
        setCurrentTab(notif.targetTab);
      }
      if (notif.examId) {
        setActiveExamId(notif.examId);
      }
    }
    dismissFloatingToast(notif.id);
  };

  return (
    <div
      className={`min-h-screen bg-slate-100 flex font-sans text-slate-900 ${
        isExamMode ? 'flex-col' : 'flex-col lg:flex-row'
      }`}
    >
      {/* Navigation (Desktop: Left Sidebar; Mobile/Tablet: Top Bar + Left Drawer; Hidden in Exam Mode) */}
      {!isExamMode && (
        <Navbar
          currentTab={currentTab}
          onSelectTab={(tab) => {
            if (tab === 'classroom') {
              setClassroomResetNonce((n) => n + 1);
            }
            setCurrentTab(tab);
          }}
          userRole={userRole}
          userId={userProfile.id}
          xp={userProfile.xp}
          userName={userProfile.name}
          userAvatar={userProfile.avatar}
          userSubject={userProfile.subject}
          onLogout={handleLogout}
          notifications={notifications}
          onNotificationClick={handleOpenNotificationTarget}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onDeleteNotification={handleDeleteNotification}
          onClearNotifications={handleClearNotifications}
          onRequestPushPermission={requestNotificationPermission}
          unreadClassroomMessagesCount={unreadClassroomMessagesCount}
          adminBroadcastsCount={adminBroadcasts.length}
          onOpenLikiAssistant={() => setShowLikiAssistant(true)}
        />
      )}

      {/* Content Column (Right side of sidebar on desktop, full-width below top bar on mobile) */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Main Content Area (Hoàn toàn tự nhiên, co giãn responsive mượt mà trên mọi thiết bị: PC, iPad, Điện thoại) */}
        <main
          className={`flex-1 flex justify-center ${
            isExamMode
              ? 'w-full p-0'
              : currentTab === 'notes'
              ? 'py-2 sm:py-3 px-2 sm:px-4'
              : 'py-3 sm:py-8 px-2 sm:px-4 pb-6 sm:pb-8'
          }`}
        >
          <div className="w-full">
            <TabErrorBoundary resetKey={currentTab}>
              <Suspense
                fallback={
                  <div className="max-w-5xl mx-auto px-4 py-12 flex justify-center">
                    <div className="bg-white border border-slate-200 rounded-2xl px-6 py-4 text-sm font-semibold text-slate-600 shadow-xs">
                      Đang tải phân hệ học tập...
                    </div>
                  </div>
                }
              >
                {renderCurrentView()}
              </Suspense>
            </TabErrorBoundary>
          </div>
        </main>

        {/* Footer */}
        {currentTab !== 'exam' && (
          <footer className="bg-white border-t border-slate-200 py-5 px-4 text-center text-xs text-slate-500">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
              <p>© 2026 Toán Học LIKI</p>
              <span className="text-slate-400">Học, Thi &amp; Thí Nghiệm Toán · Lý · Hóa THPT</span>
            </div>
          </footer>
        )}
      </div>

      {/* Floating Push Notification Toast Stack (Top-anchored, mobile-safe) */}
      {floatingToasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-3 left-3 right-3 sm:left-auto sm:top-5 sm:right-5 sm:w-[400px] z-[90] flex flex-col gap-2.5 pointer-events-none"
        >
          {floatingToasts.map((toast) => {
            const handleToastAction = () => {
              handleOpenNotificationTarget(toast);
            };

            const isLesson = toast.type === 'lesson_published';
            const isExam = toast.type === 'exam_published';
            const isError = toast.type === 'error';
            const isChat = toast.type === 'chat_message';
            const isGraded = toast.type === 'exam_graded';

            return (
              <div
                key={toast.id}
                role="alert"
                onClick={handleToastAction}
                className={`pointer-events-auto w-full text-white p-3.5 sm:p-4 rounded-2xl shadow-2xl backdrop-blur-md cursor-pointer animate-in slide-in-from-top-4 fade-in duration-300 hover:scale-[1.01] transition-transform flex items-start gap-3 ${
                  isError
                    ? 'bg-slate-950/95 border border-rose-500/70 ring-1 ring-rose-500/30'
                    : isLesson
                    ? 'bg-slate-900/95 border border-emerald-400/60 ring-1 ring-emerald-400/30'
                    : isExam
                    ? 'bg-slate-900/95 border border-blue-400/60 ring-1 ring-blue-400/30'
                    : isChat
                    ? 'bg-slate-900/95 border border-cyan-500/50 ring-1 ring-cyan-500/20'
                    : 'bg-slate-900/95 border border-blue-500/30'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
                    isError
                      ? 'bg-gradient-to-br from-rose-600 to-red-700 text-white'
                      : isLesson
                      ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white'
                      : isExam
                      ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white'
                      : isChat
                      ? 'bg-gradient-to-br from-cyan-600 to-blue-700 text-white'
                      : 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white'
                  }`}
                >
                  {isError ? (
                    <AlertTriangle size={20} className="text-white animate-pulse" />
                  ) : isLesson ? (
                    <BookOpen size={20} className="text-white" />
                  ) : isExam ? (
                    <Award size={20} className="text-amber-200" />
                  ) : isChat ? (
                    <MessageSquare size={20} className="text-cyan-200" />
                  ) : isGraded ? (
                    <FileCheck size={20} className="text-emerald-300" />
                  ) : (
                    <Bell size={20} className="text-amber-300" />
                  )}
                </div>

                <div className="flex-1 min-w-0 pr-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-black uppercase tracking-wider truncate ${
                        isError
                          ? 'text-rose-400'
                          : isLesson
                          ? 'text-emerald-400'
                          : isExam
                          ? 'text-sky-400'
                          : isChat
                          ? 'text-cyan-400'
                          : 'text-blue-400'
                      }`}
                    >
                      {isError
                        ? 'Cảnh báo lỗi'
                        : isLesson
                        ? 'Bài học mới từ giáo viên'
                        : isExam
                        ? 'Đề thi mới từ giáo viên'
                        : isChat
                        ? 'Tin nhắn & Nhắc tên'
                        : isGraded
                        ? 'Kết quả bài thi'
                        : 'Thông báo mới'}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0">Vừa xong</span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-white truncate mt-0.5">{toast.title}</h4>
                  <p
                    className={`text-[11px] line-clamp-2 mt-0.5 leading-snug ${
                      isError ? 'text-rose-100 font-medium' : 'text-slate-300'
                    }`}
                  >
                    {toast.message}
                  </p>
                  {(toast.actionLabel || isLesson || isExam) && (
                    <div className="mt-2 flex items-center gap-2">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                          isLesson
                            ? 'bg-emerald-500 text-white'
                            : isExam
                            ? 'bg-blue-600 text-white'
                            : 'bg-white/15 text-white'
                        }`}
                      >
                        {toast.actionLabel || (isLesson ? 'Xem bài học' : 'Làm bài ngay')}
                      </span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    dismissFloatingToast(toast.id);
                  }}
                  aria-label="Đóng thông báo"
                  className="text-slate-400 hover:text-white transition-colors p-1 shrink-0"
                >
                  <X size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Xác Nhận Đăng Xuất */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-100">
                <LogOut size={22} />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Xác Nhận Đăng Xuất</h3>
                <p className="text-xs text-slate-500">Hệ thống học toán LIKI</p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-2">
              <p>
                Bạn có chắc chắn muốn đăng xuất khỏi tài khoản{' '}
                <strong className="text-slate-900 font-bold">{userProfile.name}</strong> (
                <span className="font-semibold text-blue-600">
                  {userRole === 'admin' ? 'Quản Trị Viên' : userRole === 'teacher' ? 'Giáo Viên' : 'Học Sinh'}
                </span>
                ) không?
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer"
              >
                Hủy Bỏ / Ở Lại
              </button>
              <button
                type="button"
                onClick={handleConfirmLogout}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut size={15} />
                <span>Xác Nhận Đăng Xuất</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Trợ Lý AI LIKI (Tự động ẩn khi học sinh đang làm bài thi để đảm bảo công bằng) */}
      {!isExamMode && (
        <LikiAiAssistantWidget
          isOpen={showLikiAssistant}
          onOpenChange={setShowLikiAssistant}
          userId={userProfile.id}
          userName={userProfile.name}
          userRole={userRole}
        />
      )}
    </div>
  );
}

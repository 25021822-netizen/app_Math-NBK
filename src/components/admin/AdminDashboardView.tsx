import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  UserProfile,
  CheatLog,
  AutoApprovalSettings,
  TeachingSubject,
  TEACHING_SUBJECTS,
  DatabaseHealthReport,
  PasswordResetRequest,
} from '../../types/math';
import {
  dbFetchHealthStats,
  dbRunAdminCleanup,
  dbAdminFetchPasswordResetRequests,
  dbAdminIssuePasswordResetOtp,
  dbAdminResetPasswordForRequest,
  dbAdminRejectPasswordResetRequest,
  dbAdminDeletePasswordResetRequest,
} from '../../services/dbSyncService';
import {
  Users,
  ShieldAlert,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Zap,
  Search,
  UserPlus,
  X,
  ShieldCheck,
  GraduationCap,
  Eye,
  EyeOff,
  Key,
  KeyRound,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  ToggleLeft,
  ToggleRight,
  UserCheck,
  HardDrive,
  Database,
  Server,
} from 'lucide-react';
import {
  compareVietnamesePersonNames,
  loadPersistedSortMode,
  savePersistedSortMode,
  SORT_STORAGE_KEYS,
  type NameSortMode,
} from '../../utils/sortUtils';
import { CompactSortButton } from '../common/CompactSortButton';

interface AdminDashboardViewProps {
  cheatLogs: CheatLog[];
  users?: UserProfile[];
  onCreateUser?: (newUser: UserProfile) => void;
  onUpdateUser?: (updatedUser: UserProfile) => void;
  onDeleteUser?: (userId: string) => void;
  onApproveUser?: (userId: string) => void;
  onRejectUser?: (userId: string, reason?: string) => void;
  autoApprovalSettings?: AutoApprovalSettings;
  onUpdateAutoApprovalSettings?: (settings: AutoApprovalSettings) => void;
  onApproveAllUsers?: (targetRole?: 'all' | 'student' | 'teacher') => void;
  onDeleteCheatLog?: (logId: string) => void | Promise<void>;
  onClearCheatLogs?: () => void | Promise<void>;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  cheatLogs,
  users: propUsers,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onApproveUser,
  onRejectUser,
  autoApprovalSettings: propAutoApprovalSettings,
  onUpdateAutoApprovalSettings,
  onApproveAllUsers,
  onDeleteCheatLog,
  onClearCheatLogs,
}) => {
  const [activeTab, setActiveTab] = useState<
    'users' | 'pending_requests' | 'password_resets' | 'cheat_logs' | 'db_health'
  >('users');
  const [approvalMessage, setApprovalMessage] = useState<string | null>(null);
  const [isBulkApproving, setIsBulkApproving] = useState(false);
  const [confirmClearAllLogs, setConfirmClearAllLogs] = useState(false);
  const [isClearingLogs, setIsClearingLogs] = useState(false);

  // Password reset requests queue state (Admin)
  const [passwordResetRequests, setPasswordResetRequests] = useState<PasswordResetRequest[]>([]);
  const [isLoadingResetRequests, setIsLoadingResetRequests] = useState(false);
  const [resetRequestsError, setResetRequestsError] = useState<string | null>(null);
  const [issuedOtpMap, setIssuedOtpMap] = useState<Record<string, string>>({});
  const [copiedResetId, setCopiedResetId] = useState<string | null>(null);
  const [busyResetReqId, setBusyResetReqId] = useState<string | null>(null);
  const [directResetTarget, setDirectResetTarget] = useState<PasswordResetRequest | null>(null);
  const [directResetNewPass, setDirectResetNewPass] = useState<string>('');
  const [showDirectResetPass, setShowDirectResetPass] = useState<boolean>(false);
  const [directResetError, setDirectResetError] = useState<string | null>(null);
  const [rejectResetTarget, setRejectResetTarget] = useState<PasswordResetRequest | null>(null);
  const [rejectResetReason, setRejectResetReason] = useState<string>('');

  // DB Health & Maintenance state
  const [dbHealth, setDbHealth] = useState<DatabaseHealthReport | null>(null);
  const [isLoadingHealth, setIsLoadingHealth] = useState(false);
  const [runningCleanupAction, setRunningCleanupAction] = useState<string | null>(null);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);

  const loadPasswordResetRequests = useCallback(async (silent = false) => {
    if (!silent) setIsLoadingResetRequests(true);
    try {
      const res = await dbAdminFetchPasswordResetRequests();
      if (res.success) {
        setPasswordResetRequests(res.requests);
        setResetRequestsError(null);
      } else if (res.error) {
        setResetRequestsError(res.error);
      }
    } finally {
      if (!silent) setIsLoadingResetRequests(false);
    }
  }, []);

  useEffect(() => {
    void loadPasswordResetRequests(false);
    const timer = setInterval(() => {
      void loadPasswordResetRequests(true);
    }, 10000);
    return () => clearInterval(timer);
  }, [loadPasswordResetRequests]);

  useEffect(() => {
    if (activeTab === 'password_resets') {
      void loadPasswordResetRequests(false);
    }
  }, [activeTab, loadPasswordResetRequests]);

  const loadDbHealth = useCallback(async () => {
    setIsLoadingHealth(true);
    try {
      const report = await dbFetchHealthStats();
      if (report) setDbHealth(report);
    } finally {
      setIsLoadingHealth(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'db_health') {
      loadDbHealth();
    }
  }, [activeTab, loadDbHealth]);

  const handleRunCleanup = async (
    action: 'purge_old_cheat_logs' | 'purge_finished_live_quizzes' | 'dedupe_submissions' | 'trim_tombstones',
    label: string
  ) => {
    setRunningCleanupAction(action);
    setCleanupNotice(null);
    try {
      const res = await dbRunAdminCleanup(action, 30);
      if (res.health) setDbHealth(res.health);
      setCleanupNotice(
        res.success
          ? `${label}: đã tối ưu ${res.removedCount} mục dữ liệu.`
          : `Không thể thực hiện ${label}. Vui lòng kiểm tra kết nối máy chủ.`
      );
      setTimeout(() => setCleanupNotice(null), 4500);
    } finally {
      setRunningCleanupAction(null);
    }
  };

  // Auto-Approval Configuration State
  const [autoApproval, setAutoApproval] = useState<AutoApprovalSettings>(
    propAutoApprovalSettings || {
      enabled: true,
      autoApproveStudents: true,
      autoApproveTeachers: true,
      defaultTier: 'free',
    }
  );

  useEffect(() => {
    if (propAutoApprovalSettings) {
      setAutoApproval(propAutoApprovalSettings);
    }
  }, [propAutoApprovalSettings]);

  const handleToggleAutoApproval = (key: keyof AutoApprovalSettings, value?: any) => {
    const updated: AutoApprovalSettings = {
      ...autoApproval,
      [key]: value !== undefined ? value : !autoApproval[key],
    };
    setAutoApproval(updated);
    if (onUpdateAutoApprovalSettings) {
      onUpdateAutoApprovalSettings(updated);
    }
    setApprovalMessage(
      key === 'enabled'
        ? `Đã ${updated.enabled ? 'BẬT' : 'TẮT'} chế độ Duyệt Tự Động của Admin!`
        : 'Đã cập nhật cấu hình duyệt tự động!'
    );
    setTimeout(() => setApprovalMessage(null), 3500);
  };

  // Internal user state if not provided via props (Duy nhất 1 tài khoản Admin có sẵn)
  const [internalUsers, setInternalUsers] = useState<UserProfile[]>([]);

  const usersList = propUsers || internalUsers;
  const pendingUsers = usersList.filter((u) => u.status === 'pending_approval');
  const pendingCount = pendingUsers.length;

  const handleApprove = (userId: string) => {
    if (onApproveUser) {
      onApproveUser(userId);
    } else {
      setInternalUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, status: 'active' } : u))
      );
    }
    const target = usersList.find((u) => u.id === userId);
    setApprovalMessage(`Đã phê duyệt và kích hoạt tài khoản "${target ? target.name : userId}" thành công!`);
    setTimeout(() => setApprovalMessage(null), 3500);
  };

  const handleReject = (userId: string) => {
    if (onRejectUser) {
      onRejectUser(userId);
    } else {
      setInternalUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, status: 'rejected' } : u))
      );
    }
    const target = usersList.find((u) => u.id === userId);
    setApprovalMessage(`Đã từ chối yêu cầu đăng ký của "${target ? target.name : userId}".`);
    setTimeout(() => setApprovalMessage(null), 3500);
  };

  const handleBulkApprove = async () => {
    if (pendingCount === 0) return;
    setIsBulkApproving(true);
    try {
      if (onApproveAllUsers) {
        await onApproveAllUsers('all');
      } else {
        setInternalUsers((prev) =>
          prev.map((u) =>
            u.status === 'pending_approval'
              ? { ...u, status: 'active' }
              : u
          )
        );
      }
      setApprovalMessage(`Đã tự động phê duyệt và kích hoạt thành công tất cả ${pendingCount} tài khoản!`);
      setTimeout(() => setApprovalMessage(null), 4000);
    } catch (err) {
      console.error(err);
    } finally {
      setIsBulkApproving(false);
    }
  };

  // Search & Filter state in User Management
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'teacher' | 'student'>('all');
  const [userSearchTerm, setUserSearchTerm] = useState('');
  const [userSortMode, setUserSortMode] = useState<NameSortMode>(() =>
    loadPersistedSortMode(SORT_STORAGE_KEYS.ADMIN_USERS)
  );

  const handleChangeUserSortMode = (nextMode: NameSortMode) => {
    setUserSortMode(nextMode);
    savePersistedSortMode(SORT_STORAGE_KEYS.ADMIN_USERS, nextMode);
  };

  // State cấp tài khoản mới & mật khẩu (chỉ Admin mới có quyền)
  const [showCreateUserModal, setShowCreateUserModal] = useState<boolean>(false);
  const [newUserId, setNewUserId] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<'teacher' | 'student'>('student');
  const [newUserGrade, setNewUserGrade] = useState<10 | 11 | 12>(12);
  const [newUserSubject, setNewUserSubject] = useState<TeachingSubject>('Toán Học');
  const [newUserPassword, setNewUserPassword] = useState('MatKhau@123');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [createUserError, setCreateUserError] = useState<string | null>(null);
  const [createUserSuccess, setCreateUserSuccess] = useState<string | null>(null);

  // Quản lý đổi mật khẩu an toàn trong bảng tài khoản (chỉ thiết lập mật khẩu mới, không đọc lại mật khẩu cũ)
  const [editingPasswordUser, setEditingPasswordUser] = useState<UserProfile | null>(null);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [showEditNewPassword, setShowEditNewPassword] = useState(false);
  const [editPasswordError, setEditPasswordError] = useState<string | null>(null);
  const [editPasswordSuccess, setEditPasswordSuccess] = useState<string | null>(null);

  // Xóa tài khoản người dùng (Admin quyền cao nhất)
  const [userToDelete, setUserToDelete] = useState<UserProfile | null>(null);
  const [deleteUserSuccess, setDeleteUserSuccess] = useState<string | null>(null);

  const handleConfirmDeleteUser = () => {
    if (!userToDelete) return;
    const deletedName = userToDelete.name;
    const deletedId = userToDelete.id;

    if (onDeleteUser) {
      onDeleteUser(deletedId);
    } else {
      setInternalUsers((prev) => prev.filter((u) => u.id !== deletedId));
    }

    setDeleteUserSuccess(`Đã xóa tài khoản "${deletedName}" (${deletedId}) thành công!`);
    setUserToDelete(null);
    setTimeout(() => setDeleteUserSuccess(null), 3500);
  };

  // Sinh mật khẩu ngẫu nhiên tối thiểu 8 ký tự bất kỳ
  const generateRandomPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*';
    let res = '';
    for (let i = 0; i < 10; i++) {
      res += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return res;
  };

  const handleOpenEditPassword = (u: UserProfile) => {
    setEditingPasswordUser(u);
    setEditNewPassword(generateRandomPassword());
    setShowEditNewPassword(false);
    setEditPasswordError(null);
    setEditPasswordSuccess(null);
  };

  const pendingPasswordResetCount = useMemo(
    () =>
      passwordResetRequests.filter(
        (r) => r.status === 'pending' || r.status === 'otp_issued'
      ).length,
    [passwordResetRequests]
  );

  const handleIssueOtpForRequest = async (reqItem: PasswordResetRequest) => {
    setBusyResetReqId(reqItem.id);
    setResetRequestsError(null);
    try {
      const res = await dbAdminIssuePasswordResetOtp(reqItem.id);
      if (!res.success || !res.otp) {
        setResetRequestsError(res.error || 'Không thể cấp mã OTP!');
        return;
      }
      setIssuedOtpMap((prev) => ({ ...prev, [reqItem.id]: res.otp! }));
      if (res.request) {
        setPasswordResetRequests((prev) =>
          prev.map((item) => (item.id === reqItem.id ? res.request! : item))
        );
      }
      setApprovalMessage(
        `Đã cấp mã OTP 6 số cho "${reqItem.userName}" (Mã: ${res.otp} · hiệu lực 15 phút).`
      );
      setTimeout(() => setApprovalMessage(null), 5000);
    } finally {
      setBusyResetReqId(null);
    }
  };

  const handleCopyOtpCode = async (reqId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedResetId(reqId);
      setTimeout(() => {
        setCopiedResetId((cur) => (cur === reqId ? null : cur));
      }, 2000);
    } catch {}
  };

  const handleOpenDirectResetModal = (reqItem: PasswordResetRequest) => {
    setDirectResetTarget(reqItem);
    setDirectResetNewPass(generateRandomPassword());
    setShowDirectResetPass(true);
    setDirectResetError(null);
  };

  const handleSubmitDirectReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directResetTarget) return;
    setDirectResetError(null);
    const trimmed = directResetNewPass.trim();
    if (trimmed.length < 8) {
      setDirectResetError('Mật khẩu mới phải có tối thiểu 8 ký tự!');
      return;
    }
    setBusyResetReqId(directResetTarget.id);
    try {
      const res = await dbAdminResetPasswordForRequest(directResetTarget.id, trimmed);
      if (!res.success) {
        setDirectResetError(res.error || 'Không thể đặt lại mật khẩu!');
        return;
      }
      if (res.request) {
        setPasswordResetRequests((prev) =>
          prev.map((item) => (item.id === directResetTarget.id ? res.request! : item))
        );
      }
      setIssuedOtpMap((prev) => {
        const next = { ...prev };
        delete next[directResetTarget.id];
        return next;
      });
      setApprovalMessage(
        `Đã đặt lại mật khẩu mới cho "${directResetTarget.userName}" (${directResetTarget.userId}) thành công!`
      );
      setDirectResetTarget(null);
      setTimeout(() => setApprovalMessage(null), 4500);
    } finally {
      setBusyResetReqId(null);
    }
  };

  const handleConfirmRejectReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectResetTarget) return;
    setBusyResetReqId(rejectResetTarget.id);
    try {
      const res = await dbAdminRejectPasswordResetRequest(
        rejectResetTarget.id,
        rejectResetReason.trim()
      );
      if (!res.success) {
        setResetRequestsError(res.error || 'Không thể từ chối yêu cầu!');
        return;
      }
      if (res.request) {
        setPasswordResetRequests((prev) =>
          prev.map((item) => (item.id === rejectResetTarget.id ? res.request! : item))
        );
      }
      setRejectResetTarget(null);
      setRejectResetReason('');
    } finally {
      setBusyResetReqId(null);
    }
  };

  const handleDeleteResetRequest = async (reqId: string) => {
    setBusyResetReqId(reqId);
    try {
      const ok = await dbAdminDeletePasswordResetRequest(reqId);
      if (ok) {
        setPasswordResetRequests((prev) => prev.filter((r) => r.id !== reqId));
      }
    } finally {
      setBusyResetReqId(null);
    }
  };

  const handleSaveEditPassword = (e: React.FormEvent) => {
    e.preventDefault();
    setEditPasswordError(null);
    if (!editNewPassword || editNewPassword.trim().length < 8) {
      setEditPasswordError('Mật khẩu tối thiểu 8 ký tự bất kỳ!');
      return;
    }
    if (!editingPasswordUser) return;
    const updated = {
      ...editingPasswordUser,
      password: editNewPassword.trim(),
    };
    if (onUpdateUser) {
      onUpdateUser(updated);
    } else {
      setInternalUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    }
    setEditPasswordSuccess(`Đã cập nhật mật khẩu cho "${editingPasswordUser.name}" thành công!`);
    setTimeout(() => {
      setEditingPasswordUser(null);
      setEditPasswordSuccess(null);
    }, 1800);
  };

  // Lọc duy nhất theo id để tránh lỗi duplicate key cl_101, cl_102, cl_103
  const allLogs = useMemo(() => {
    const map = new Map<string, CheatLog>();
    (cheatLogs || []).forEach((log) => {
      if (log && log.id) {
        map.set(log.id, log);
      }
    });
    return Array.from(map.values());
  }, [cheatLogs]);

  // Tự động sinh ID nội bộ duy nhất theo vai trò
  const generateRecommendedId = (role: 'teacher' | 'student') => {
    const prefix = role === 'teacher' ? 'usr_teacher' : 'usr_student';
    return `${prefix}_${Date.now().toString().slice(-4)}_${Math.random().toString(36).slice(2, 6)}`;
  };

  const handleOpenCreateModal = () => {
    setNewUserId(generateRecommendedId('student'));
    setNewUserName('');
    setNewUserEmail('');
    setNewUserRole('student');
    setNewUserGrade(12);
    setNewUserPassword(generateRandomPassword());
    setShowCreatePassword(false);
    setCreateUserError(null);
    setCreateUserSuccess(null);
    setShowCreateUserModal(true);
  };

  // Submit tạo tài khoản mới (Admin Only)
  const handleCreateUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateUserError(null);

    const trimmedId = newUserId.trim().toLowerCase();
    if (!trimmedId) {
      setCreateUserError('Vui lòng nhập Mã ID cho tài khoản mới!');
      return;
    }
    if (/\s/.test(trimmedId)) {
      setCreateUserError('Mã ID không được chứa khoảng trắng!');
      return;
    }
    if (usersList.some((u) => (u.id || '').trim().toLowerCase() === trimmedId)) {
      setCreateUserError('Mã ID này đã tồn tại trên hệ thống! Vui lòng nhập ID khác.');
      return;
    }

    if (!newUserName.trim()) {
      setCreateUserError('Vui lòng nhập họ và tên!');
      return;
    }

    if (!newUserPassword || newUserPassword.trim().length < 8) {
      setCreateUserError('Mật khẩu bắt buộc có tối thiểu 8 ký tự bất kỳ!');
      return;
    }

    const normalizedSlug =
      newUserName
        .trim()
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '') || 'user';
    const finalEmail =
      newUserEmail.trim() ||
      `${normalizedSlug}.${Math.floor(100 + Math.random() * 900)}@liki.edu.vn`;

    const newUser: UserProfile = {
      id: trimmedId,
      name: newUserName.trim(),
      email: finalEmail,
      role: newUserRole,
      tier: 'free',
      xp: newUserRole === 'teacher' ? 5000 : 500,
      streakDays: 1,
      lastActiveDate: new Date().toISOString().split('T')[0],
      dailyScanCount: 0,
      maxDailyScans: 9999,
      grade: newUserGrade,
      subject: newUserRole === 'teacher' ? newUserSubject : 'Toán - Lý - Hóa THPT',
      avatar: `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(newUserName.trim())}`,
      password: newUserPassword.trim(),
      status: 'active',
    };

    if (onCreateUser) {
      onCreateUser(newUser);
    } else {
      setInternalUsers((prev) => [newUser, ...prev]);
    }

    setCreateUserSuccess(
      `Đã tạo thành công tài khoản cho ${newUserRole === 'teacher' ? 'Giáo viên' : 'Học sinh'} "${newUser.name}" (${newUser.email}, Mật khẩu: ${newUser.password})`
    );

    setTimeout(() => {
      setShowCreateUserModal(false);
      setCreateUserSuccess(null);
    }, 2000);
  };

  // Lọc và sắp xếp danh sách người dùng hiển thị
  const filteredUsers = useMemo(() => {
    const filtered = usersList.filter((u) => {
      const matchesRole = userRoleFilter === 'all' || u.role === userRoleFilter;
      const q = userSearchTerm.trim().toLowerCase();
      const matchesSearch =
        !q ||
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.id || '').toLowerCase().includes(q);
      return matchesRole && matchesSearch;
    });
    if (userSortMode === 'default') return filtered;
    const order = userSortMode === 'name_asc' ? 'asc' : 'desc';
    return [...filtered].sort((a, b) => compareVietnamesePersonNames(a.name, b.name, order));
  }, [usersList, userRoleFilter, userSearchTerm, userSortMode]);

  const teacherCount = useMemo(() => usersList.filter((u) => u.role === 'teacher').length, [usersList]);
  const studentCount = useMemo(() => usersList.filter((u) => u.role === 'student').length, [usersList]);

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-8 space-y-6">
      {/* Top Header */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-rose-600 flex items-center gap-1.5">
              <ShieldCheck size={16} />
              <span>Trung Tâm Quản Trị Hệ Thống</span>
            </span>
            <h1 className="text-2xl font-extrabold text-slate-900 mt-1">Quản Trị Toán Học LIKI</h1>
            <p className="text-slate-500 text-xs sm:text-sm mt-0.5">
              Quản lý tài khoản Giáo viên, Học sinh, duyệt đăng ký và theo dõi nhật ký thi.
            </p>
          </div>

          {/* Tab switchers */}
          <div className="flex flex-wrap bg-slate-100 p-1 rounded-2xl border border-slate-200 text-xs font-bold gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`px-3.5 py-2 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'users' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users size={14} />
              <span className="tabular-nums">Tài Khoản ({usersList.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pending_requests')}
              className={`px-3.5 py-2 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'pending_requests' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock size={14} className={pendingCount > 0 ? 'text-amber-600' : ''} />
              <span>Chờ Duyệt</span>
              {pendingCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white font-mono tabular-nums text-[10px] font-bold">
                  {pendingCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('password_resets')}
              className={`px-3.5 py-2 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'password_resets' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound size={14} className={pendingPasswordResetCount > 0 ? 'text-indigo-600' : ''} />
              <span>Khôi Phục MK</span>
              {pendingPasswordResetCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-indigo-600 text-white font-mono tabular-nums text-[10px] font-bold">
                  {pendingPasswordResetCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cheat_logs')}
              className={`px-3.5 py-2 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'cheat_logs' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldAlert size={14} />
              <span className="tabular-nums">Nhật Ký Thi ({allLogs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('db_health')}
              className={`px-3.5 py-2 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'db_health' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <HardDrive size={14} />
              <span>Dung Lượng &amp; Bảo Trì DB</span>
            </button>
          </div>
        </div>

        {/* Summary Metrics Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-100 text-xs">
          <div className="px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80">
            <span className="text-[11px] text-slate-500 font-semibold block">Tổng tài khoản</span>
            <span className="text-lg font-black text-slate-900 font-mono tabular-nums">{usersList.length}</span>
          </div>
          <div className="px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80">
            <span className="text-[11px] text-slate-500 font-semibold block">Giáo viên / Học sinh</span>
            <span className="text-lg font-black text-slate-900 font-mono tabular-nums">
              {teacherCount} <span className="text-slate-400 font-normal text-sm">/</span> {studentCount}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80">
            <span className="text-[11px] text-slate-500 font-semibold block">Chờ phê duyệt</span>
            <span className={`text-lg font-black font-mono tabular-nums ${pendingCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {pendingCount}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80">
            <span className="text-[11px] text-slate-500 font-semibold block">Cảnh báo phòng thi</span>
            <span className={`text-lg font-black font-mono tabular-nums ${allLogs.length > 0 ? 'text-rose-600' : 'text-slate-700'}`}>
              {allLogs.length}
            </span>
          </div>
        </div>
      </div>

      {/* Thông báo thao tác phê duyệt */}
      {approvalMessage && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
          <span>{approvalMessage}</span>
        </div>
      )}

      {/* TAB 1: USER MANAGEMENT (CHỈ ADMIN MỚI CÓ QUYỀN TẠO TÀI KHOẢN) */}
      {activeTab === 'users' && (
        <div className="space-y-6">
          {/* Callout thông báo yêu cầu chờ duyệt nếu có */}
          {pendingCount > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold font-mono tabular-nums text-sm shrink-0">
                  {pendingCount}
                </div>
                <div>
                  <h5 className="font-extrabold text-xs text-amber-950">
                    Có {pendingCount} yêu cầu đăng ký tài khoản mới đang chờ duyệt
                  </h5>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Học sinh hoặc giáo viên vừa đăng ký và cần Quản trị viên đối chiếu phê duyệt để kích hoạt.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleBulkApprove}
                  disabled={isBulkApproving}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors shrink-0 shadow-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Zap size={14} />
                  <span>{isBulkApproving ? 'Đang duyệt...' : `Phê Duyệt Tất Cả (${pendingCount})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('pending_requests')}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors shrink-0 shadow-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Clock size={14} />
                  <span>Xem Chi Tiết</span>
                </button>
              </div>
            </div>
          )}

          {pendingPasswordResetCount > 0 && (
            <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold font-mono tabular-nums text-sm shrink-0">
                  {pendingPasswordResetCount}
                </div>
                <div>
                  <h5 className="font-extrabold text-xs text-indigo-950">
                    Có {pendingPasswordResetCount} yêu cầu khôi phục mật khẩu đang chờ xử lý
                  </h5>
                  <p className="text-[11px] text-indigo-800 mt-0.5">
                    Giáo viên hoặc học sinh vừa quên mật khẩu và cần Admin cấp mã OTP 6 chữ số hoặc đặt lại mật khẩu mới.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('password_resets')}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition-colors shrink-0 shadow-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <KeyRound size={14} />
                <span>Xử Lý Khôi Phục MK</span>
              </button>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center shrink-0">
                <Users size={18} />
              </div>
              <div>
                <h4 className="font-extrabold text-sm text-slate-900">Danh Sách Tài Khoản Hệ Thống</h4>
                <p className="text-[11px] text-slate-500">Quản lý và cấp tài khoản Giáo viên, Học sinh</p>
              </div>
            </div>

            <button
              onClick={handleOpenCreateModal}
              className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs whitespace-nowrap transition-colors cursor-pointer"
            >
              <UserPlus size={16} />
              <span>Cấp Tài Khoản Mới</span>
            </button>
          </div>

          {deleteUserSuccess && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 size={16} />
              <span>{deleteUserSuccess}</span>
            </div>
          )}

          {/* User Table Card */}
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
            {/* Filter and search bar */}
            <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-semibold">
                <button
                  onClick={() => setUserRoleFilter('all')}
                  className={`px-3 py-1 rounded-lg transition-all ${
                    userRoleFilter === 'all' ? 'bg-white text-slate-900 font-bold shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Tất cả ({usersList.length})
                </button>
                <button
                  onClick={() => setUserRoleFilter('teacher')}
                  className={`px-3 py-1 rounded-lg transition-all ${
                    userRoleFilter === 'teacher' ? 'bg-white text-purple-700 font-bold shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Giáo viên ({usersList.filter((u) => u.role === 'teacher').length})
                </button>
                <button
                  onClick={() => setUserRoleFilter('student')}
                  className={`px-3 py-1 rounded-lg transition-all ${
                    userRoleFilter === 'student' ? 'bg-white text-blue-700 font-bold shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Học sinh ({usersList.filter((u) => u.role === 'student').length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <CompactSortButton
                  mode={userSortMode}
                  onChange={handleChangeUserSortMode}
                  titlePrefix="Sắp xếp tài khoản theo tên"
                  className="h-9"
                />

                <div className="relative">
                  <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={userSearchTerm}
                    onChange={(e) => setUserSearchTerm(e.target.value)}
                    placeholder="Tìm theo tên, email, ID..."
                    className="h-9 pl-8 pr-3 rounded-xl border border-slate-300 text-xs focus:border-blue-600 focus:outline-none w-full sm:w-56"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase font-bold tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-3">Họ Tên & Email</th>
                    <th className="px-6 py-3">Mã ID Hệ Thống</th>
                    <th className="px-6 py-3">Vai Trò / Khối</th>
                    <th className="px-6 py-3">Bảo Mật Mật Khẩu</th>
                    <th className="px-6 py-3">Trạng Thái</th>
                    <th className="px-6 py-3 text-right">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-10 text-center text-xs text-slate-500">
                        <div className="space-y-2">
                          <p className="font-semibold text-slate-700">
                            {usersList.length === 0
                              ? 'Chưa có tài khoản nào trên hệ thống.'
                              : 'Không tìm thấy tài khoản phù hợp với từ khóa hoặc bộ lọc hiện tại.'}
                          </p>
                          {(userSearchTerm.trim() || userRoleFilter !== 'all') && (
                            <button
                              type="button"
                              onClick={() => {
                                setUserSearchTerm('');
                                setUserRoleFilter('all');
                              }}
                              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                            >
                              Xóa bộ lọc
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-6 py-3.5">
                          <div className="font-bold text-slate-900">{u.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{u.email}</div>
                        </td>
                        <td className="px-6 py-3.5 font-mono font-bold text-blue-700">
                          {u.id}
                        </td>
                        <td className="px-6 py-3.5">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span
                              className={`font-bold ${
                                u.role === 'teacher'
                                  ? 'text-purple-700'
                                  : u.role === 'admin'
                                  ? 'text-rose-700'
                                  : 'text-blue-700'
                              }`}
                            >
                              {u.role === 'teacher' ? 'Giáo viên' : u.role === 'admin' ? 'Quản trị' : 'Học sinh'}
                            </span>
                            {u.role === 'student' && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">·</span>
                                <span className="text-[11px] font-semibold text-slate-500">Khối {u.grade}</span>
                              </>
                            )}
                            {u.role === 'teacher' && u.subject && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">·</span>
                                <span className="text-[11px] font-semibold text-slate-600">{u.subject}</span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-3.5">
                          <div className="flex items-center gap-2 text-xs">
                            <span className={`font-semibold ${u.hasPassword !== false ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {u.hasPassword !== false ? 'Đã mã hóa (scrypt)' : 'Chưa đặt mật khẩu'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleOpenEditPassword(u)}
                              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-purple-50 text-slate-700 hover:text-purple-700 font-bold text-[11px] inline-flex items-center gap-1 transition-colors cursor-pointer"
                              title="Cấp mật khẩu mới cho người dùng này"
                            >
                              <Key size={12} />
                              <span>Đặt lại</span>
                            </button>
                          </div>
                        </td>
                        <td className="px-6 py-3.5">
                          {u.status === 'pending_approval' ? (
                            <div className="flex flex-col gap-1.5 items-start">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700">
                                <Clock size={12} className="text-amber-600" />
                                <span>Chờ duyệt</span>
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleApprove(u.id)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] transition-colors cursor-pointer"
                                  title="Phê duyệt kích hoạt tài khoản"
                                >
                                  Duyệt
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReject(u.id)}
                                  className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-[10px] transition-colors cursor-pointer"
                                  title="Từ chối yêu cầu đăng ký"
                                >
                                  Từ chối
                                </button>
                              </div>
                            </div>
                          ) : u.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700">
                              <X size={12} className="text-rose-600" />
                              <span>Đã từ chối</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                              <CheckCircle2 size={12} className="text-emerald-600" />
                              <span>Hoạt động</span>
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {u.role !== 'admin' ? (
                              <button
                                type="button"
                                onClick={() => setUserToDelete(u)}
                                className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold transition-colors flex items-center gap-1 text-[11px] cursor-pointer"
                                title={`Xóa vĩnh viễn tài khoản ${u.name} (${u.id})`}
                              >
                                <Trash2 size={13} />
                                <span>Xóa</span>
                              </button>
                            ) : (
                              <span
                                className="px-2.5 py-1 rounded-lg text-slate-400 bg-slate-50 border border-slate-200 text-[10px] font-semibold cursor-not-allowed inline-flex items-center gap-1"
                                title="Tài khoản Quản Trị Viên hệ thống không thể xóa"
                              >
                                <ShieldCheck size={12} className="text-rose-500" />
                                <span>Cố định</span>
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: YÊU CẦU ĐĂNG KÝ TÀI KHOẢN CHỜ ADMIN PHÊ DUYỆT */}
      {activeTab === 'pending_requests' && (
        <div className="space-y-6">
          {/* Bảng điều khiển chế độ duyệt tự động của Admin */}
          <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 text-white shadow-sm space-y-5">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold uppercase tracking-wider text-cyan-400 inline-flex items-center gap-1.5">
                    <Zap size={13} />
                    <span>Duyệt Tự Động Tài Khoản</span>
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className={`font-bold ${autoApproval.enabled ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {autoApproval.enabled ? 'Đang BẬT' : 'Đang TẮT'}
                  </span>
                </div>

                <h3 className="text-lg font-black text-white">
                  Cấu Hình Tự Động Phê Duyệt Tài Khoản
                </h3>
                <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                  Khi bật, tài khoản đăng ký mới thuộc vai trò được chọn sẽ tự động kích hoạt ngay mà không cần chờ duyệt thủ công.
                </p>
              </div>

              {/* Master Switch Button */}
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleAutoApproval('enabled')}
                  className={`px-4 py-2.5 rounded-2xl font-bold text-xs transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                    autoApproval.enabled
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
                  }`}
                >
                  {autoApproval.enabled ? <ToggleRight size={20} className="text-white" /> : <ToggleLeft size={20} className="text-slate-400" />}
                  <span>{autoApproval.enabled ? 'Đang BẬT' : 'Đang TẮT'}</span>
                </button>
              </div>
            </div>

            {/* Granular Options & Toggles */}
            <div className="pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex items-center gap-2.5 p-3.5 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 transition-colors cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoApproval.autoApproveStudents}
                  onChange={(e) => handleToggleAutoApproval('autoApproveStudents', e.target.checked)}
                  className="w-4 h-4 rounded-md accent-cyan-500 text-cyan-600 focus:ring-0 cursor-pointer"
                />
                <div>
                  <span className="font-bold text-white block">Tự duyệt Học sinh</span>
                  <span className="text-[11px] text-slate-400 block">Kích hoạt ngay khi Học sinh đăng ký</span>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3.5 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 transition-colors cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoApproval.autoApproveTeachers}
                  onChange={(e) => handleToggleAutoApproval('autoApproveTeachers', e.target.checked)}
                  className="w-4 h-4 rounded-md accent-cyan-500 text-cyan-600 focus:ring-0 cursor-pointer"
                />
                <div>
                  <span className="font-bold text-white block">Tự duyệt Giáo viên</span>
                  <span className="text-[11px] text-slate-400 block">Kích hoạt ngay khi Giáo viên đăng ký</span>
                </div>
              </label>
            </div>

            {/* Quick Bulk Approval Action Banner */}
            <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-white/10">
              <div className="text-xs text-slate-300 flex items-center gap-2">
                <UserCheck size={16} className="text-cyan-400 shrink-0" />
                <span>
                  Hàng đợi: <strong className="text-amber-300 font-mono tabular-nums font-bold text-sm">{pendingCount}</strong> tài khoản đang chờ phê duyệt.
                </span>
              </div>

              <button
                type="button"
                onClick={handleBulkApprove}
                disabled={pendingCount === 0 || isBulkApproving}
                className={`px-5 py-2.5 rounded-2xl font-bold text-xs transition-colors flex items-center justify-center gap-2 whitespace-nowrap ${
                  pendingCount === 0
                    ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                }`}
              >
                <Zap size={15} />
                <span>
                  {isBulkApproving
                    ? 'Đang Kích Hoạt...'
                    : `Phê Duyệt Tất Cả (${pendingCount})`}
                </span>
              </button>
            </div>
          </div>

          {/* Tiêu đề danh sách yêu cầu chờ duyệt */}
          <div className="p-5 rounded-3xl bg-white border border-slate-200 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-amber-600 flex items-center gap-1.5">
                <Clock size={16} />
                <span>Danh Sách Chờ Phê Duyệt Thủ Công ({pendingUsers.length})</span>
              </span>
              <h3 className="text-xl font-black text-slate-900 mt-1">
                Yêu Cầu Tài Khoản Mới Đang Chờ Duyệt
              </h3>
            </div>

            <div className="px-4 py-2 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 font-mono text-xs font-bold shrink-0">
              Chờ xử lý: {pendingUsers.length} tài khoản
            </div>
          </div>

          {pendingUsers.length === 0 ? (
            <div className="p-12 text-center rounded-3xl bg-white border border-slate-200 shadow-xs space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 size={30} />
              </div>
              <h4 className="font-extrabold text-base text-slate-900">
                Không Có Yêu Cầu Nào Đang Chờ Duyệt
              </h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Tất cả yêu cầu đăng ký tài khoản từ giáo viên và học sinh đã được phê duyệt hoặc xử lý đầy đủ.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pendingUsers.map((u) => (
                <div
                  key={u.id}
                  className="bg-white p-5 rounded-3xl border border-amber-200 shadow-xs space-y-4 hover:border-amber-300 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 overflow-hidden shrink-0 border border-slate-200">
                        <img
                          src={u.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${u.name}`}
                          alt={u.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div>
                        <h4 className="font-extrabold text-sm text-slate-900">{u.name}</h4>
                        <p className="text-[11px] font-mono text-slate-500">{u.email}</p>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          ID Đề xuất: <code className="font-mono text-slate-700 font-bold">{u.id}</code>
                        </span>
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${
                        u.role === 'teacher'
                          ? 'bg-purple-100 text-purple-700'
                          : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      {u.role === 'teacher' ? 'Giáo viên' : `Học sinh Lớp ${u.grade}`}
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-xs space-y-1.5">
                    {u.role === 'teacher' && (
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">Môn giảng dạy:</span>
                        <span className="font-bold text-purple-700">{u.subject || 'Toán Học'}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">Trường THPT:</span>
                      <span className="font-semibold text-slate-800">{u.schoolName || 'Chưa cập nhật'}</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">Thời gian gửi yêu cầu:</span>
                      <span className="font-mono text-slate-700">
                        {u.requestedAt
                          ? new Date(u.requestedAt).toLocaleString('vi-VN', {
                              hour: '2-digit',
                              minute: '2-digit',
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                            })
                          : 'Vừa xong'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => handleReject(u.id)}
                      className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <X size={14} />
                      <span>Từ Chối</span>
                    </button>
                    <button
                      onClick={() => handleApprove(u.id)}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 size={14} />
                      <span>Phê Duyệt Kích Hoạt</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: YÊU CẦU KHÔI PHỤC MẬT KHẨU */}
      {activeTab === 'password_resets' && (
        <div className="space-y-5">
          <div className="p-5 rounded-3xl bg-white border border-slate-200 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 flex items-center gap-1.5">
                <KeyRound size={15} />
                <span>Hàng Đợi Khôi Phục Mật Khẩu ({passwordResetRequests.length})</span>
              </span>
              <h3 className="text-xl font-black text-slate-900 mt-1">
                Cấp Mã OTP Hoặc Đặt Lại Mật Khẩu Người Dùng
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Admin có thể cấp mã OTP 6 chữ số (hiệu lực 15 phút) để người dùng tự đặt mật khẩu mới hoặc đặt lại trực tiếp tại đây.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void loadPasswordResetRequests(false)}
              disabled={isLoadingResetRequests}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw size={14} className={isLoadingResetRequests ? 'animate-spin' : ''} />
              <span>Làm Mới</span>
            </button>
          </div>

          {resetRequestsError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
              <AlertTriangle size={16} className="text-rose-600 shrink-0" />
              <span>{resetRequestsError}</span>
            </div>
          )}

          {passwordResetRequests.length === 0 ? (
            <div className="p-12 text-center rounded-3xl bg-white border border-slate-200 shadow-xs space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <KeyRound size={28} />
              </div>
              <h4 className="font-extrabold text-base text-slate-900">
                Chưa Có Yêu Cầu Khôi Phục Mật Khẩu Nào
              </h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Khi học sinh hoặc giáo viên gửi yêu cầu ở mục Quên mật khẩu tại trang Đăng nhập, yêu cầu sẽ hiển thị tại đây.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {passwordResetRequests.map((reqItem) => {
                const issuedOtp = issuedOtpMap[reqItem.id];
                const isBusy = busyResetReqId === reqItem.id;
                const isResolved =
                  reqItem.status === 'completed' ||
                  reqItem.status === 'completed_by_admin' ||
                  reqItem.status === 'rejected';

                return (
                  <div
                    key={reqItem.id}
                    className={`bg-white p-5 rounded-3xl border shadow-xs space-y-3.5 ${
                      reqItem.status === 'pending'
                        ? 'border-amber-200'
                        : reqItem.status === 'otp_issued'
                        ? 'border-indigo-200'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-extrabold text-sm text-slate-900">{reqItem.userName}</h4>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                            {reqItem.requestCode}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                          ID: {reqItem.userId} · {reqItem.userEmail || reqItem.maskedEmail}
                        </p>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0 ${
                          reqItem.status === 'pending'
                            ? 'bg-amber-100 text-amber-800'
                            : reqItem.status === 'otp_issued'
                            ? 'bg-indigo-100 text-indigo-800'
                            : reqItem.status === 'completed' || reqItem.status === 'completed_by_admin'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {reqItem.status === 'pending'
                          ? 'Chờ xử lý'
                          : reqItem.status === 'otp_issued'
                          ? 'Đã cấp OTP'
                          : reqItem.status === 'completed'
                          ? 'Đã đổi MK (OTP)'
                          : reqItem.status === 'completed_by_admin'
                          ? 'Admin đã đặt MK'
                          : reqItem.status === 'locked'
                          ? 'Khóa OTP'
                          : 'Đã từ chối'}
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-[11px] space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Vai trò:</span>
                        <span className="font-bold text-slate-800">
                          {reqItem.userRole === 'teacher'
                            ? 'Giáo viên'
                            : `Học sinh Lớp ${reqItem.userGrade || 12}`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Gửi lúc:</span>
                        <span className="font-mono text-slate-700">
                          {new Date(reqItem.requestedAt).toLocaleString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                          })}
                        </span>
                      </div>
                      {reqItem.otpExpiresAt && reqItem.status === 'otp_issued' && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">OTP hết hạn:</span>
                          <span className="font-mono font-bold text-indigo-700">
                            {new Date(reqItem.otpExpiresAt).toLocaleTimeString('vi-VN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      )}
                      {reqItem.verificationNote && (
                        <div className="pt-1 border-t border-slate-200/70 text-slate-700">
                          <span className="font-bold text-slate-500">Ghi chú: </span>
                          {reqItem.verificationNote}
                        </div>
                      )}
                      {reqItem.rejectedReason && reqItem.status === 'rejected' && (
                        <div className="pt-1 border-t border-rose-200 text-rose-700">
                          <span className="font-bold">Lý do từ chối: </span>
                          {reqItem.rejectedReason}
                        </div>
                      )}
                    </div>

                    {issuedOtp && reqItem.status === 'otp_issued' && (
                      <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                            Mã OTP 6 số (gửi cho người dùng)
                          </span>
                          <span className="text-xl font-mono font-black tracking-[0.25em] text-emerald-900">
                            {issuedOtp}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyOtpCode(reqItem.id, issuedOtp)}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          {copiedResetId === reqItem.id ? <Check size={14} /> : <Copy size={14} />}
                          <span>{copiedResetId === reqItem.id ? 'Đã chép' : 'Sao chép'}</span>
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!isResolved ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleIssueOtpForRequest(reqItem)}
                            className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <KeyRound size={13} />
                            <span>{reqItem.status === 'otp_issued' ? 'Cấp Lại OTP' : 'Cấp Mã OTP'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleOpenDirectResetModal(reqItem)}
                            className="flex-1 py-2 px-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Key size={13} />
                            <span>Đặt Mật Khẩu Mới</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectResetTarget(reqItem);
                              setRejectResetReason('');
                            }}
                            className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 font-bold text-xs cursor-pointer"
                          >
                            Từ chối
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteResetRequest(reqItem.id)}
                          className="ml-auto py-1.5 px-3 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 size={13} />
                          <span>Xóa khỏi hàng đợi</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CHEAT LOGS */}
      {activeTab === 'cheat_logs' && (
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs space-y-4 p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h3 className="font-extrabold text-base text-slate-900">
                Nhật Ký Giám Sát Chống Gian Lận Trực Tuyến
              </h3>
              <p className="text-xs text-slate-500">
                Ghi nhận các sự kiện chuyển ứng dụng, rời màn hình toàn phần trong lúc làm bài thi
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <span className="text-xs font-bold tabular-nums text-rose-700">
                {allLogs.length} vi phạm được ghi nhận
              </span>
              {allLogs.length > 0 && onClearCheatLogs && (
                confirmClearAllLogs ? (
                  <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-xl">
                    <span className="text-[11px] font-bold text-rose-700">Xóa toàn bộ?</span>
                    <button
                      type="button"
                      disabled={isClearingLogs}
                      onClick={async () => {
                        setIsClearingLogs(true);
                        try {
                          await onClearCheatLogs();
                          setConfirmClearAllLogs(false);
                          setApprovalMessage('Đã xóa toàn bộ nhật ký thi thành công!');
                          setTimeout(() => setApprovalMessage(null), 3500);
                        } finally {
                          setIsClearingLogs(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] transition-colors cursor-pointer"
                    >
                      {isClearingLogs ? 'Đang xóa...' : 'Xác nhận'}
                    </button>
                    <button
                      type="button"
                      disabled={isClearingLogs}
                      onClick={() => setConfirmClearAllLogs(false)}
                      className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 font-bold text-[11px] transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAllLogs(true)}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Trash2 size={13} />
                    <span>Xóa tất cả</span>
                  </button>
                )
              )}
            </div>
          </div>

          {allLogs.length === 0 ? (
            <div className="p-10 rounded-2xl bg-slate-50 border border-dashed border-slate-200 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 size={24} />
              </div>
              <h4 className="font-extrabold text-sm text-slate-900">Chưa Có Cảnh Báo Vi Phạm Nào</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Khi thí sinh thoát chế độ toàn màn hình hoặc chuyển sang tab khác trong phòng thi có bật giám sát, nhật ký sẽ tự động hiển thị tại đây.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {allLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{log.studentName}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-500 font-mono tabular-nums">
                        {new Date(log.timestamp).toLocaleTimeString('vi-VN')}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span
                        className={`font-bold tabular-nums ${
                          log.infractionNumber >= 3
                            ? 'text-rose-700'
                            : log.infractionNumber === 2
                            ? 'text-amber-700'
                            : 'text-slate-700'
                        }`}
                      >
                        Lần {log.infractionNumber}
                      </span>
                    </div>
                    <p className="text-slate-600">{log.reason}</p>
                    <p className="text-[11px] text-slate-400">Đề thi: {log.examTitle}</p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                    <span
                      className={`font-bold ${
                        log.actionTaken === 'auto_submitted_disqualified'
                          ? 'text-rose-600'
                          : 'text-amber-600'
                      }`}
                    >
                      {log.actionTaken === 'auto_submitted_disqualified'
                        ? 'Tự động nộp bài & Đình chỉ'
                        : `Cảnh báo vi phạm lần ${log.infractionNumber}`}
                    </span>
                    {onDeleteCheatLog && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteCheatLog(log.id);
                          setApprovalMessage(`Đã xóa nhật ký thi của "${log.studentName}".`);
                          setTimeout(() => setApprovalMessage(null), 3000);
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-500 hover:text-rose-600 font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                        title="Xóa nhật ký thi này"
                      >
                        <Trash2 size={13} />
                        <span>Xóa</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: DUNG LƯỢNG & BẢO TRÌ CSDL */}
      {activeTab === 'db_health' && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Database size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">
                    Theo Dõi Dung Lượng &amp; Tối Ưu Cơ Sở Dữ Liệu
                  </h3>
                  <p className="text-xs text-slate-500">
                    Ước lượng mức sử dụng máy chủ, tệp đính kèm và công cụ dọn dẹp dữ liệu thừa
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={loadDbHealth}
                disabled={isLoadingHealth}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-auto"
              >
                <RefreshCw size={14} className={isLoadingHealth ? 'animate-spin' : ''} />
                <span>{isLoadingHealth ? 'Đang đo...' : 'Làm mới số liệu'}</span>
              </button>
            </div>

            {cleanupNotice && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 size={16} />
                <span>{cleanupNotice}</span>
              </div>
            )}

            {!dbHealth ? (
              <div className="py-10 text-center text-xs text-slate-500">
                {isLoadingHealth ? 'Đang thu thập thông số cơ sở dữ liệu...' : 'Chưa tải được thống kê dung lượng từ máy chủ.'}
              </div>
            ) : (
              <>
                {(() => {
                  const quotaHintMB = 1024;
                  const totalUsedMB = dbHealth.estimatedFirestoreMB || 0;
                  const pct = Math.min(100, Math.round((totalUsedMB / quotaHintMB) * 100));
                  const dbMB = (dbHealth.dbFileBytes / (1024 * 1024)).toFixed(2);
                  const uploadMB = (dbHealth.uploadsBytes / (1024 * 1024)).toFixed(2);
                  const recommendations: string[] = [];
                  if (dbHealth.inlineBase64ImagesCount > 0) {
                    recommendations.push(`Phát hiện ${dbHealth.inlineBase64ImagesCount} ảnh nhúng dạng Base64 trong đề thi. Các đề mới sẽ tự động nén nhẹ và tải lên kho tệp.`);
                  }
                  if (dbHealth.counts.cheatLogs > 200) {
                    recommendations.push(`Có ${dbHealth.counts.cheatLogs} nhật ký giám sát thi — nên dọn nhật ký cũ (> 30 ngày) để giữ DB gọn nhẹ.`);
                  }
                  if (dbHealth.counts.liveQuizzes > 10) {
                    recommendations.push(`Có ${dbHealth.counts.liveQuizzes} phiên Đấu Trường Live đã lưu — có thể xóa các phiên đã kết thúc.`);
                  }
                  return (
                    <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 font-bold text-slate-800">
                          <Server size={15} className="text-blue-600" />
                          <span>
                            Đã dùng <strong className="font-mono text-blue-700">{totalUsedMB.toFixed(2)} MB</strong> / {quotaHintMB} MB ngưỡng an toàn Firestore Free
                          </span>
                        </div>
                        <span className="font-mono font-bold text-slate-600 tabular-nums">
                          JSON DB: {dbMB} MB · Tệp tải lên: {uploadMB} MB ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-3 rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            pct > 80 ? 'bg-rose-600' : pct > 55 ? 'bg-amber-500' : 'bg-blue-600'
                          }`}
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                      {recommendations.length > 0 && (
                        <ul className="text-[11px] text-slate-600 space-y-1 pt-1">
                          {recommendations.map((rec, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <span className="text-blue-600 font-bold">•</span>
                              <span>{rec}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })()}

                {/* Breakdown counts */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <span className="text-[11px] text-slate-500 block">Đề thi &amp; Ảnh</span>
                    <span className="text-lg font-black text-slate-900 font-mono tabular-nums">
                      {dbHealth.counts.exams}
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      {dbHealth.inlineBase64ImagesCount} ảnh Base64
                    </span>
                  </div>
                  <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <span className="text-[11px] text-slate-500 block">Bài nộp học sinh</span>
                    <span className="text-lg font-black text-slate-900 font-mono tabular-nums">
                      {dbHealth.counts.submissions}
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      {dbHealth.counts.classrooms} nhóm lớp
                    </span>
                  </div>
                  <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <span className="text-[11px] text-slate-500 block">Ngân hàng &amp; Live Quiz</span>
                    <span className="text-lg font-black text-slate-900 font-mono tabular-nums">
                      {dbHealth.counts.questionBank} / {dbHealth.counts.liveQuizzes}
                    </span>
                    <span className="text-[10px] text-slate-400 block">Câu hỏi / Phiên live</span>
                  </div>
                  <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <span className="text-[11px] text-slate-500 block">Nhật ký &amp; Tin nhắn</span>
                    <span className="text-lg font-black text-slate-900 font-mono tabular-nums">
                      {dbHealth.counts.cheatLogs} / {dbHealth.counts.messagesTotal}
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      {dbHealth.uploadsCount} tệp · {dbHealth.counts.users} tài khoản
                    </span>
                  </div>
                </div>

                {/* Cleanup actions */}
                <div className="pt-2 border-t border-slate-100 space-y-3">
                  <h4 className="font-extrabold text-xs uppercase tracking-wider text-slate-500">
                    Công Cụ Dọn Dẹp &amp; Tối Ưu Nhanh
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <button
                      type="button"
                      disabled={runningCleanupAction !== null}
                      onClick={() => handleRunCleanup('purge_old_cheat_logs', 'Dọn nhật ký thi > 30 ngày')}
                      className="p-3.5 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div>
                        <span className="font-bold text-slate-900 block">Xóa nhật ký thi cũ (&gt; 30 ngày)</span>
                        <span className="text-[11px] text-slate-500">Giữ lại log vi phạm gần đây</span>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold text-[11px] shrink-0">
                        {runningCleanupAction === 'purge_old_cheat_logs' ? 'Đang chạy...' : 'Chạy'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={runningCleanupAction !== null}
                      onClick={() => handleRunCleanup('purge_finished_live_quizzes', 'Dọn phiên Live Quiz đã kết thúc')}
                      className="p-3.5 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div>
                        <span className="font-bold text-slate-900 block">Dọn phiên Đấu Trường Live đã kết thúc</span>
                        <span className="text-[11px] text-slate-500">Chỉ giữ phiên đang mở hoặc gần nhất</span>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold text-[11px] shrink-0">
                        {runningCleanupAction === 'purge_finished_live_quizzes' ? 'Đang chạy...' : 'Chạy'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={runningCleanupAction !== null}
                      onClick={() => handleRunCleanup('dedupe_submissions', 'Loại bỏ bài nộp trùng lặp')}
                      className="p-3.5 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div>
                        <span className="font-bold text-slate-900 block">Gộp bài nộp bị trùng ID</span>
                        <span className="text-[11px] text-slate-500">Bảo đảm toàn vẹn bảng điểm</span>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold text-[11px] shrink-0">
                        {runningCleanupAction === 'dedupe_submissions' ? 'Đang chạy...' : 'Chạy'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={runningCleanupAction !== null}
                      onClick={() => handleRunCleanup('trim_tombstones', 'Thu gọn danh sách ID đã xóa')}
                      className="p-3.5 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div>
                        <span className="font-bold text-slate-900 block">Thu gọn lịch sử xóa đề thi</span>
                        <span className="text-[11px] text-slate-500">Giảm kích thước gói đồng bộ JSON</span>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold text-[11px] shrink-0">
                        {runningCleanupAction === 'trim_tombstones' ? 'Đang chạy...' : 'Chạy'}
                      </span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CẤP TÀI KHOẢN MỚI CHO GIÁO VIÊN / HỌC SINH (CHỈ ADMIN MỚI CÓ QUYỀN) */}
      {/* ========================================================================= */}
      {showCreateUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 space-y-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <ShieldCheck size={22} />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">
                    Cấp Tài Khoản Mới (Quyền Quản Trị)
                  </h3>
                  <p className="text-xs text-rose-600 font-semibold">
                    Chỉ Admin mới có thẩm quyền khởi tạo tài khoản GV / HS
                  </p>
                </div>
              </div>
              <button onClick={() => setShowCreateUserModal(false)} className="text-slate-400 hover:text-slate-600">
                <X size={20} />
              </button>
            </div>

            {createUserError && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle size={16} />
                <span>{createUserError}</span>
              </div>
            )}

            {createUserSuccess && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 size={16} />
                <span>{createUserSuccess}</span>
              </div>
            )}

            <form onSubmit={handleCreateUserSubmit} className="space-y-4 text-xs">
              {/* Chọn vai trò: Giáo viên hoặc Học sinh */}
              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">Chọn vai trò tài khoản:</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewUserRole('teacher');
                      setNewUserId(generateRecommendedId('teacher'));
                    }}
                    className={`py-2.5 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                      newUserRole === 'teacher'
                        ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <GraduationCap size={16} />
                    <span>Giáo Viên</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setNewUserRole('student');
                      setNewUserId(generateRecommendedId('student'));
                    }}
                    className={`py-2.5 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                      newUserRole === 'student'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Users size={16} />
                    <span>Học Sinh THPT</span>
                  </button>
                </div>
              </div>

              {/* Mã ID tài khoản */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700">Mã ID Tài Khoản *</label>
                  <button
                    type="button"
                    onClick={() => setNewUserId(generateRecommendedId(newUserRole))}
                    className="text-[11px] text-blue-600 hover:underline font-semibold flex items-center gap-1"
                  >
                    <RefreshCw size={11} />
                    <span>Tạo ngẫu nhiên</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={newUserId}
                  onChange={(e) => setNewUserId(e.target.value)}
                  placeholder={newUserRole === 'teacher' ? 'VD: gv_bach01' : 'VD: hs_huy12a1'}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-xs font-bold text-blue-700 focus:border-blue-600 focus:outline-none"
                  required
                />
              </div>

              {/* Họ và tên */}
              <div className="space-y-1">
                <label className="font-bold text-slate-700">Họ và tên người dùng *</label>
                <input
                  type="text"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder={newUserRole === 'teacher' ? 'VD: ThS. Hoàng Văn Bách' : 'VD: Đặng Quốc Huy'}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:border-blue-600 focus:outline-none"
                  required
                />
              </div>

              {/* Email */}
              <div className="space-y-1">
                <label className="font-bold text-slate-700">Email trường học (Tùy chọn)</label>
                <input
                  type="email"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="Tự động sinh theo tên nếu để trống"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>

              {/* Mật khẩu khởi tạo tài khoản (Tối thiểu 8 ký tự bất kỳ) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700 flex items-center gap-1.5">
                    <Key size={13} className="text-rose-600" />
                    <span>Mật khẩu ban đầu * (Tối thiểu 8 ký tự bất kỳ)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewUserPassword(generateRandomPassword())}
                    className="text-[11px] text-blue-600 hover:underline font-semibold flex items-center gap-1"
                  >
                    <RefreshCw size={11} />
                    <span>Tạo ngẫu nhiên</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showCreatePassword ? 'text' : 'password'}
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    placeholder="Nhập mật khẩu (tối thiểu 8 ký tự bất kỳ)..."
                    className="w-full h-10 px-3 pr-10 rounded-xl border border-slate-300 font-mono text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePassword((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5"
                    title={showCreatePassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  >
                    {showCreatePassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <div className="flex items-center justify-between text-[10px]">
                  {newUserPassword.length < 8 ? (
                    <span className="text-rose-600 font-bold">
                      ⚠️ Hiện có {newUserPassword.length}/8 ký tự (chưa đủ 8 ký tự)
                    </span>
                  ) : (
                    <span className="text-emerald-600 font-bold">
                      ✓ Đạt yêu cầu bảo mật ({newUserPassword.length} ký tự)
                    </span>
                  )}
                  <span className="text-slate-400">Chấp nhận mọi loại ký tự</span>
                </div>
              </div>

              {/* Khối lớp (HS) hoặc Môn giảng dạy (GV) */}
              {newUserRole === 'student' ? (
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Khối Lớp Đang Học *</label>
                  <select
                    value={newUserGrade}
                    onChange={(e) => setNewUserGrade(Number(e.target.value) as any)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs bg-white focus:border-blue-600 focus:outline-none"
                  >
                    <option value={12}>Lớp 12</option>
                    <option value={11}>Lớp 11</option>
                    <option value={10}>Lớp 10</option>
                  </select>
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Môn Giảng Dạy *</label>
                  <select
                    value={newUserSubject}
                    onChange={(e) => setNewUserSubject(e.target.value as TeachingSubject)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs bg-white focus:border-blue-600 focus:outline-none"
                  >
                    {TEACHING_SUBJECTS.map((subj) => (
                      <option key={subj} value={subj}>
                        {subj}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-500 pt-0.5">
                    Giáo viên chỉ nhìn thấy và sử dụng phân hệ / thí nghiệm của môn giảng dạy này.
                  </p>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateUserModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs"
                >
                  Xác Nhận Cấp Tài Khoản
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ĐỔI MẬT KHẨU TÀI KHOẢN (ADMIN QUẢN TRỊ VIÊN CẬP NHẬT TRỰC TIẾP) */}
      {/* ========================================================================= */}
      {editingPasswordUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center">
                  <Key size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    Đổi Mật Khẩu Người Dùng
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Cập nhật mật khẩu cho {editingPasswordUser.name} ({editingPasswordUser.id})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingPasswordUser(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={18} />
              </button>
            </div>

            {editPasswordError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle size={15} />
                <span>{editPasswordError}</span>
              </div>
            )}

            {editPasswordSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 size={15} />
                <span>{editPasswordSuccess}</span>
              </div>
            )}

            <form onSubmit={handleSaveEditPassword} className="space-y-4 text-xs">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700">Mật khẩu mới * (Tối thiểu 8 ký tự bất kỳ)</label>
                  <button
                    type="button"
                    onClick={() => setEditNewPassword(generateRandomPassword())}
                    className="text-[11px] text-blue-600 hover:underline font-semibold flex items-center gap-1"
                  >
                    <RefreshCw size={11} />
                    <span>Tạo ngẫu nhiên</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showEditNewPassword ? 'text' : 'password'}
                    value={editNewPassword}
                    onChange={(e) => setEditNewPassword(e.target.value)}
                    placeholder="Nhập mật khẩu mới..."
                    className="w-full h-10 px-3 pr-10 rounded-xl border border-slate-300 font-mono text-xs font-bold text-slate-900 focus:border-purple-600 focus:outline-none"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditNewPassword((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5"
                  >
                    {showEditNewPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <p className="text-[10px]">
                  {editNewPassword.length < 8 ? (
                    <span className="text-rose-600 font-bold">⚠️ Tối thiểu 8 ký tự ({editNewPassword.length}/8)</span>
                  ) : (
                    <span className="text-emerald-600 font-bold">✓ Hợp lệ ({editNewPassword.length} ký tự)</span>
                  )}
                </p>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingPasswordUser(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-xs"
                >
                  Lưu Mật Khẩu
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: XÁC NHẬN XÓA TÀI KHOẢN NGƯỜI DÙNG (ADMIN QUẢN TRỊ VIÊN) */}
      {/* ========================================================================= */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-rose-100 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 size={22} />
              </div>
              <div className="flex-1">
                <h3 className="font-extrabold text-base text-slate-900">
                  Xác Nhận Xóa Tài Khoản?
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Hành động này sẽ xóa vĩnh viễn tài khoản của{' '}
                  <strong className="text-slate-800">{userToDelete.name}</strong> (Mã:{' '}
                  <code className="text-rose-600 font-bold">{userToDelete.id}</code>, Vai trò:{' '}
                  <span className="font-semibold">
                    {userToDelete.role === 'teacher' ? 'Giáo viên' : userToDelete.role === 'student' ? 'Học sinh' : 'Quản trị viên'}
                  </span>
                  ). Dữ liệu cá nhân và quyền truy cập của tài khoản này sẽ bị thu hồi hoàn toàn.
                </p>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Hủy Bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteUser}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md transition-colors flex items-center justify-center gap-1.5"
              >
                <Trash2 size={14} />
                <span>Xác Nhận Xóa</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ========================================================================= */}
      {/* MODAL: ADMIN ĐẶT LẠI MẬT KHẨU TRỰC TIẾP CHO YÊU CẦU KHÔI PHỤC */}
      {/* ========================================================================= */}
      {directResetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center">
                  <Key size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    Đặt Lại Mật Khẩu Trực Tiếp
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {directResetTarget.userName} ({directResetTarget.userId}) · {directResetTarget.requestCode}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDirectResetTarget(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {directResetError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle size={15} />
                <span>{directResetError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitDirectReset} className="space-y-4 text-xs">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700">Mật khẩu mới * (≥ 8 ký tự)</label>
                  <button
                    type="button"
                    onClick={() => setDirectResetNewPass(generateRandomPassword())}
                    className="text-[11px] text-blue-600 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw size={11} />
                    <span>Tạo ngẫu nhiên</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showDirectResetPass ? 'text' : 'password'}
                    value={directResetNewPass}
                    onChange={(e) => setDirectResetNewPass(e.target.value)}
                    placeholder="Nhập mật khẩu mới..."
                    className="w-full h-10 px-3 pr-10 rounded-xl border border-slate-300 font-mono text-xs font-bold text-slate-900 focus:border-purple-600 focus:outline-none"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowDirectResetPass((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                  >
                    {showDirectResetPass ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">
                  Hãy sao chép hoặc gửi mật khẩu này cho người dùng để đăng nhập ngay sau khi lưu.
                </p>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDirectResetTarget(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busyResetReqId === directResetTarget.id}
                  className="flex-1 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs cursor-pointer"
                >
                  Lưu &amp; Hoàn Tất
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADMIN TỪ CHỐI YÊU CẦU KHÔI PHỤC MẬT KHẨU */}
      {/* ========================================================================= */}
      {rejectResetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-rose-100 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-sm text-slate-900">
                Từ Chối Yêu Cầu Khôi Phục ({rejectResetTarget.requestCode})
              </h3>
              <button
                type="button"
                onClick={() => setRejectResetTarget(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleConfirmRejectReset} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">Lý do từ chối (tùy chọn)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={rejectResetReason}
                  onChange={(e) => setRejectResetReason(e.target.value)}
                  placeholder="VD: Không xác nhận được đúng chủ tài khoản..."
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs text-slate-900 focus:border-rose-500 focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRejectResetTarget(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busyResetReqId === rejectResetTarget.id}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs cursor-pointer"
                >
                  Xác Nhận Từ Chối
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

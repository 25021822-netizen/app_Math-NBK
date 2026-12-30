import React, { useState, useEffect, useRef } from 'react';
import { UserRole, canAccessSubjectTab, resolveTeacherSubject } from '../types/math';
import {
  PushNotificationItem,
  isNotificationsEnabled,
  setNotificationsEnabled,
  isNotificationSoundEnabled,
  setNotificationSoundEnabled,
  playNotificationChime,
} from '../utils/notificationService';
import {
  BookOpen,
  Users,
  Compass,
  User,
  Bell,
  BellOff,
  BellRing,
  Volume2,
  VolumeX,
  LogOut,
  CheckCircle2,
  FileCheck,
  ShieldAlert,
  GraduationCap,
  X,
  BarChart3,
  FileText,
  ChevronRight,
  Layers,
  Atom,
  FlaskConical,
  HelpCircle,
  Megaphone,
  NotebookPen,
  Trophy,
  Bot,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Gamepad2,
  Mic2,
} from 'lucide-react';
import { UserGuideModal } from './common/UserGuideModal';

interface NavbarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  userRole: UserRole;
  userId?: string;
  xp?: number;
  userName?: string;
  userAvatar?: string;
  onLogout?: () => void;
  notifications?: PushNotificationItem[];
  onNotificationClick?: (notif: PushNotificationItem) => void;
  onMarkAllNotificationsRead?: () => void;
  onDeleteNotification?: (notifId: string) => void;
  onClearNotifications?: () => void;
  onRequestPushPermission?: () => void;
  unreadClassroomMessagesCount?: number;
  adminBroadcastsCount?: number;
  userSubject?: string;
  onOpenLikiAssistant?: () => void;
}

interface NavItemConfig {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  activeClass: string;
  iconBgClass: string;
  badge?: number;
  badgeClass?: string;
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'math_nbk_sidebar_collapsed';

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onSelectTab,
  userRole,
  userId,
  xp = 0,
  userName = 'Người Dùng',
  userAvatar,
  onLogout,
  notifications = [],
  onNotificationClick,
  onMarkAllNotificationsRead,
  onDeleteNotification,
  onClearNotifications,
  onRequestPushPermission,
  unreadClassroomMessagesCount = 0,
  adminBroadcastsCount = 0,
  userSubject,
  onOpenLikiAssistant,
}) => {
  const teacherSubject = resolveTeacherSubject(userRole, userSubject);
  const [showNotifDropdown, setShowNotifDropdown] = useState<boolean>(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState<boolean>(false);
  const [showGuideModal, setShowGuideModal] = useState<boolean>(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [notificationsEnabled, setNotificationsEnabledState] = useState<boolean>(() =>
    isNotificationsEnabled(userId)
  );
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() =>
    isNotificationSoundEnabled(userId)
  );

  const notifPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNotificationsEnabledState(isNotificationsEnabled(userId));
    setSoundEnabledState(isNotificationSoundEnabled(userId));
  }, [userId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMobileDrawer(false);
        setShowNotifDropdown(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleToggle = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (typeof detail?.enabled === 'boolean') {
        setNotificationsEnabledState(detail.enabled);
      }
    };
    const handleSoundToggle = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (typeof detail?.enabled === 'boolean') {
        setSoundEnabledState(detail.enabled);
      }
    };
    const handleUserChanged = () => {
      setNotificationsEnabledState(isNotificationsEnabled(userId));
      setSoundEnabledState(isNotificationSoundEnabled(userId));
      setShowNotifDropdown(false);
    };
    window.addEventListener('math_nbk_notifications_toggle', handleToggle);
    window.addEventListener('math_nbk_sound_toggle', handleSoundToggle);
    window.addEventListener('math_nbk_notification_user_changed', handleUserChanged);
    return () => {
      window.removeEventListener('math_nbk_notifications_toggle', handleToggle);
      window.removeEventListener('math_nbk_sound_toggle', handleSoundToggle);
      window.removeEventListener('math_nbk_notification_user_changed', handleUserChanged);
    };
  }, [userId]);

  useEffect(() => {
    if (!showNotifDropdown) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifPanelRef.current && notifPanelRef.current.contains(target)) return;
      if ((target as Element)?.closest?.('[data-notif-trigger="true"]')) return;
      setShowNotifDropdown(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showNotifDropdown]);

  const toggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleToggleNotifications = () => {
    const next = !notificationsEnabled;
    setNotificationsEnabledState(next);
    setNotificationsEnabled(next, userId);
    if (next) {
      playNotificationChime('general', userId);
    }
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabledState(next);
    setNotificationSoundEnabled(next, userId);
    if (next) {
      playNotificationChime('general', userId);
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleNavSelect = (tab: string) => {
    onSelectTab(tab);
    setShowMobileDrawer(false);
    setShowNotifDropdown(false);
  };

  const roleShortLabel =
    userRole === 'student'
      ? 'Học Sinh'
      : userRole === 'teacher'
      ? `GV ${teacherSubject || 'Toán Học'}`
      : 'Quản Trị Viên';

  const roleBadgeClass =
    userRole === 'admin'
      ? 'bg-rose-50 border-rose-200 text-rose-700'
      : userRole === 'teacher'
      ? 'bg-sky-50 border-sky-200 text-sky-700'
      : 'bg-emerald-50 border-emerald-200 text-emerald-700';

  const navItems: NavItemConfig[] = (() => {
    if (userRole === 'student') {
      return [
        {
          id: 'classroom',
          label: 'Nhóm Lớp Trực Tuyến',
          shortLabel: 'Nhóm Lớp',
          description: 'Trao đổi bài tập, lớp học & bài giảng',
          icon: Users,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-blue-100 text-blue-600',
          badge: unreadClassroomMessagesCount,
          badgeClass: 'bg-rose-500 text-white',
        },
        {
          id: 'game_arena',
          label: 'Trò Chơi & Đua Top',
          shortLabel: 'Trò Chơi',
          description: 'Luyện nhanh & xếp hạng toàn server',
          icon: Gamepad2,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-amber-100 text-amber-600',
        },
        {
          id: 'karaoke_room',
          label: 'Phòng Hát 3D',
          shortLabel: 'Karaoke 3D',
          description: 'Sân khấu chung & nhân vật 3D',
          icon: Mic2,
          activeClass: 'bg-sky-600 text-white shadow-sm shadow-sky-600/20',
          iconBgClass: 'bg-rose-100 text-rose-600',
        },
        {
          id: 'student_history',
          label: 'Bài Đã Làm',
          shortLabel: 'Bài Đã Làm',
          description: 'Xem kết quả, bài nộp & làm lại đề',
          icon: FileCheck,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-emerald-100 text-emerald-600',
        },
        {
          id: 'geometry',
          label: 'Phòng Vẽ Hình 2D / 3D',
          shortLabel: 'Vẽ Hình 2D/3D',
          description: 'Hình học không gian, trục Oxyz',
          icon: Compass,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-cyan-100 text-cyan-600',
        },
        {
          id: 'physics_sim',
          label: 'Vật Lý',
          shortLabel: 'Vật Lý',
          description: 'Dao động, sóng & mạch điện RLC',
          icon: Atom,
          activeClass: 'bg-sky-600 text-white shadow-sm shadow-sky-600/20',
          iconBgClass: 'bg-sky-100 text-sky-600',
        },
        {
          id: 'chemistry_lab',
          label: 'Hóa Học',
          shortLabel: 'Hóa Học',
          description: 'Chuẩn độ pH, phản ứng & cân bằng',
          icon: FlaskConical,
          activeClass: 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20',
          iconBgClass: 'bg-emerald-100 text-emerald-600',
        },
        {
          id: 'notes',
          label: 'Bảng Vẽ & Ghi Chú',
          shortLabel: 'Ghi Chú',
          description: 'Viết tay nhiều trang & xuất PDF',
          icon: NotebookPen,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-blue-100 text-blue-600',
        },
        {
          id: 'profile',
          label: 'Hồ Sơ Học Sinh',
          shortLabel: 'Hồ Sơ',
          description: 'Thông tin cá nhân & đổi mật khẩu',
          icon: User,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-sky-100 text-sky-600',
        },
      ];
    }

    if (userRole === 'teacher') {
      const items: NavItemConfig[] = [
        {
          id: 'classroom',
          label: 'Quản Lý Nhóm Lớp',
          shortLabel: 'Nhóm Lớp',
          description: 'Học sinh, bài giảng & trao đổi lớp',
          icon: Users,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-blue-100 text-blue-600',
          badge: unreadClassroomMessagesCount,
          badgeClass: 'bg-rose-500 text-white',
        },
        {
          id: 'teacher_gradebook',
          label: 'Tổng Hợp Điểm Thi',
          shortLabel: 'Bảng Điểm',
          description: 'Bảng điểm, xếp loại & phổ điểm',
          icon: BarChart3,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-emerald-100 text-emerald-600',
        },
        {
          id: 'ranking',
          label: 'Bảng Xếp Hạng',
          shortLabel: 'Xếp Hạng',
          description: 'Tổng kết điểm theo nhóm lớp',
          icon: Trophy,
          activeClass: 'bg-amber-500 text-white shadow-sm shadow-amber-500/20',
          iconBgClass: 'bg-amber-100 text-amber-600',
        },
        {
          id: 'game_arena',
          label: 'Trò Chơi & Đua Top',
          shortLabel: 'Trò Chơi',
          description: 'Tải câu hỏi & BXH toàn server',
          icon: Gamepad2,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-amber-100 text-amber-600',
        },
        {
          id: 'karaoke_room',
          label: 'Phòng Hát 3D',
          shortLabel: 'Karaoke 3D',
          description: 'Sân khấu chung & nhân vật 3D',
          icon: Mic2,
          activeClass: 'bg-sky-600 text-white shadow-sm shadow-sky-600/20',
          iconBgClass: 'bg-rose-100 text-rose-600',
        },
        {
          id: 'exam_repository',
          label: 'Kho Đề Thi & Giao Đề',
          shortLabel: 'Kho Đề Thi',
          description: 'Danh sách đề & giao cho lớp',
          icon: Layers,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-amber-100 text-amber-600',
        },
        {
          id: 'teacher_portal',
          label: 'Tạo Đề Thi & PDF',
          shortLabel: 'Tạo Đề Thi',
          description: 'Tạo đề 4 phần chuẩn Bộ GD&ĐT',
          icon: FileText,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-blue-100 text-blue-600',
        },
      ];

      if (canAccessSubjectTab('geometry', userRole, userSubject)) {
        items.push({
          id: 'geometry',
          label: 'Vẽ Hình 2D / 3D',
          shortLabel: 'Vẽ Hình 2D/3D',
          description: 'Hình học không gian, trục Oxyz',
          icon: Compass,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-cyan-100 text-cyan-600',
        });
      }

      if (canAccessSubjectTab('physics_sim', userRole, userSubject)) {
        items.push({
          id: 'physics_sim',
          label: 'Vật Lý',
          shortLabel: 'Vật Lý',
          description: 'Dao động, sóng & mạch điện RLC',
          icon: Atom,
          activeClass: 'bg-sky-600 text-white shadow-sm shadow-sky-600/20',
          iconBgClass: 'bg-sky-100 text-sky-600',
        });
      }

      if (canAccessSubjectTab('chemistry_lab', userRole, userSubject)) {
        items.push({
          id: 'chemistry_lab',
          label: 'Hóa Học',
          shortLabel: 'Hóa Học',
          description: 'Chuẩn độ pH, phản ứng & cân bằng',
          icon: FlaskConical,
          activeClass: 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20',
          iconBgClass: 'bg-emerald-100 text-emerald-600',
        });
      }

      items.push(
        {
          id: 'notes',
          label: 'Bảng Vẽ & Ghi Chú',
          shortLabel: 'Ghi Chú',
          description: 'Bảng viết tay, laser & xuất PDF',
          icon: NotebookPen,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-blue-100 text-blue-600',
        },
        {
          id: 'profile',
          label: 'Hồ Sơ Giáo Viên',
          shortLabel: 'Hồ Sơ',
          description: 'Thông tin giáo viên & đổi mật khẩu',
          icon: User,
          activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
          iconBgClass: 'bg-sky-100 text-sky-600',
        }
      );

      return items;
    }

    return [
      {
        id: 'admin_dashboard',
        label: 'Trung Tâm Quản Trị',
        shortLabel: 'Quản Trị',
        description: 'Tài khoản, duyệt đăng ký & nhật ký',
        icon: ShieldAlert,
        activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
        iconBgClass: 'bg-rose-100 text-rose-600',
      },
      {
        id: 'admin_broadcasts',
        label: 'Thông Báo Chung',
        shortLabel: 'Thông Báo',
        description: 'Gửi thông báo tới toàn hệ thống',
        icon: Megaphone,
        activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
        iconBgClass: 'bg-blue-100 text-blue-600',
        badge: adminBroadcastsCount,
        badgeClass: 'bg-blue-100 text-blue-700',
      },
      {
        id: 'game_arena',
        label: 'Trò Chơi & Đua Top',
        shortLabel: 'Trò Chơi',
        description: 'Câu hỏi trò chơi & BXH toàn server',
        icon: Gamepad2,
        activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
        iconBgClass: 'bg-amber-100 text-amber-600',
      },
      {
        id: 'karaoke_room',
        label: 'Phòng Hát 3D',
        shortLabel: 'Karaoke 3D',
        description: 'Sân khấu chung & nhân vật 3D',
        icon: Mic2,
        activeClass: 'bg-sky-600 text-white shadow-sm shadow-sky-600/20',
        iconBgClass: 'bg-rose-100 text-rose-600',
      },
      {
        id: 'notes',
        label: 'Bảng Vẽ & Ghi Chú',
        shortLabel: 'Ghi Chú',
        description: 'Viết tay nhiều trang & xuất PDF',
        icon: NotebookPen,
        activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
        iconBgClass: 'bg-blue-100 text-blue-600',
      },
      {
        id: 'profile',
        label: 'Hồ Sơ Quản Trị Viên',
        shortLabel: 'Hồ Sơ',
        description: 'Bảo mật Admin & đổi mật khẩu',
        icon: User,
        activeClass: 'bg-blue-600 text-white shadow-sm shadow-blue-600/20',
        iconBgClass: 'bg-sky-100 text-sky-600',
      },
    ];
  })();

  const activeTabLabel =
    navItems.find((item) => item.id === currentTab)?.shortLabel || 'Không Gian Làm Việc';

  const renderRoleIcon = (size = 13) => {
    if (userRole === 'admin') return <ShieldAlert size={size} className="text-rose-600 shrink-0" />;
    if (userRole === 'teacher') return <GraduationCap size={size} className="text-sky-600 shrink-0" />;
    return <BookOpen size={size} className="text-emerald-600 shrink-0" />;
  };

  const renderNotificationPanel = () => {
    if (!showNotifDropdown) return null;
    return (
      <div
        ref={notifPanelRef}
        className={`fixed inset-x-3 top-[4.25rem] sm:inset-auto sm:top-[4.25rem] sm:right-4 sm:w-96 lg:right-auto lg:top-auto lg:bottom-4 ${
          isSidebarCollapsed ? 'lg:left-[84px]' : 'lg:left-[276px]'
        } bg-white rounded-3xl border border-slate-200 shadow-2xl p-4 z-[70] animate-in fade-in space-y-3.5`}
      >
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                notificationsEnabled ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-400'
              }`}
            >
              {notificationsEnabled ? <BellRing size={15} /> : <BellOff size={15} />}
            </div>
            <span className="font-extrabold text-xs text-slate-900">
              Thông Báo Cá Nhân ({notifications.length})
            </span>
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && onMarkAllNotificationsRead && (
              <button
                type="button"
                onClick={onMarkAllNotificationsRead}
                className="text-[10px] text-blue-600 hover:text-blue-700 font-bold transition-colors cursor-pointer"
              >
                Đọc tất cả
              </button>
            )}
            {notifications.length > 0 && onClearNotifications && (
              <button
                type="button"
                onClick={onClearNotifications}
                className="text-[10px] text-slate-400 hover:text-rose-600 font-bold transition-colors cursor-pointer"
              >
                Xóa tất cả
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowNotifDropdown(false)}
              aria-label="Đóng thông báo"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Toggle ON/OFF thông báo */}
        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  notificationsEnabled ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-200 text-slate-500'
                }`}
              >
                {notificationsEnabled ? <Bell size={16} /> : <BellOff size={16} />}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-xs text-slate-900">Nhận Thông Báo</span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider ${
                      notificationsEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {notificationsEnabled ? 'ON' : 'OFF'}
                  </span>
                </div>
                <span className="text-[10px] text-slate-500 block truncate">
                  {notificationsEnabled
                    ? userRole === 'admin'
                      ? 'Nhận thông báo đăng ký mới & hoạt động hệ thống'
                      : 'Báo khi đăng bài, đăng đề & nhắc tên trong chat'
                    : 'Đang tạm dừng nhận thông báo'}
                </span>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={notificationsEnabled}
              onClick={handleToggleNotifications}
              title={notificationsEnabled ? 'Gạt để TẮT thông báo' : 'Gạt để BẬT thông báo'}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none shadow-inner ${
                notificationsEnabled ? 'bg-blue-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                  notificationsEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {notificationsEnabled && (
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/70 text-xs">
              <div className="flex items-center gap-2 text-slate-600">
                {soundEnabled ? (
                  <Volume2 size={14} className="text-blue-600" />
                ) : (
                  <VolumeX size={14} className="text-slate-400" />
                )}
                <span className="text-[11px] font-semibold">Âm thanh chuông báo:</span>
              </div>
              <button
                type="button"
                onClick={handleToggleSound}
                className={`px-2 py-0.5 rounded-lg font-bold text-[10px] transition-colors cursor-pointer ${
                  soundEnabled
                    ? 'bg-blue-100 text-blue-700 hover:bg-blue-200'
                    : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                }`}
              >
                {soundEnabled ? 'Chuông: BẬT' : 'Chuông: TẮT'}
              </button>
            </div>
          )}
        </div>

        {notificationsEnabled && onRequestPushPermission && (
          <div className="p-2.5 rounded-2xl bg-blue-50/70 border border-blue-200 flex items-center justify-between gap-2 text-xs">
            <span className="text-[11px] font-semibold text-blue-900">
              Nhận báo đẩy trình duyệt ngoài màn hình?
            </span>
            <button
              type="button"
              onClick={onRequestPushPermission}
              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] shrink-0 shadow-xs cursor-pointer"
            >
              Cấp quyền
            </button>
          </div>
        )}

        <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-6 italic">
              Hiện chưa có thông báo mới nào.
            </p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                onClick={() => {
                  if (onNotificationClick) {
                    onNotificationClick(n);
                  } else if (n.targetTab) {
                    onSelectTab(n.targetTab);
                  }
                  setShowNotifDropdown(false);
                }}
                className={`group p-3 rounded-2xl border transition-all cursor-pointer ${
                  n.isRead ? 'opacity-75' : 'ring-1 ring-blue-500/15'
                } ${
                  n.type === 'exam_published'
                    ? 'bg-amber-50/60 border-amber-200 hover:bg-amber-50'
                    : n.type === 'exam_graded'
                    ? 'bg-emerald-50/60 border-emerald-200 hover:bg-emerald-50'
                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h5 className="font-bold text-xs text-slate-900 flex items-center gap-1.5 min-w-0">
                    {!n.isRead && (
                      <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" aria-label="Chưa đọc" />
                    )}
                    {n.type === 'exam_published' && <FileCheck size={14} className="text-amber-600 shrink-0" />}
                    {n.type === 'exam_graded' && <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />}
                    <span className="truncate">{n.title}</span>
                  </h5>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[9px] text-slate-400 font-mono">
                      {new Date(n.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {onDeleteNotification && (
                      <button
                        type="button"
                        title="Xóa thông báo này"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteNotification(n.id);
                        }}
                        className="p-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">{n.message}</p>
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* ========================================================= */}
      {/* 1. DESKTOP LEFT SIDEBAR (ALL FEATURES ON LEFT)            */}
      {/* ========================================================= */}
      <aside
        aria-label="Thanh điều hướng chính"
        className={`hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen shrink-0 bg-white border-r border-slate-200 z-40 transition-[width] duration-200 select-none ${
          isSidebarCollapsed ? 'w-[72px]' : 'w-[264px]'
        }`}
      >
        {/* Brand Header + Collapse Toggle */}
        <div
          className={`border-b border-slate-100 shrink-0 ${
            isSidebarCollapsed
              ? 'px-2 py-3 flex flex-col items-center gap-2'
              : 'px-3.5 py-3.5 flex items-center justify-between gap-2'
          }`}
        >
          <button
            type="button"
            onClick={() => handleNavSelect(userRole === 'admin' ? 'admin_dashboard' : 'classroom')}
            title="Toán Học LIKI"
            className="flex items-center gap-2.5 group text-left cursor-pointer min-w-0"
          >
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-xs group-hover:scale-105 transition-transform shrink-0">
              <BookOpen size={19} className="stroke-[2.5]" />
            </div>
            {!isSidebarCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="text-base font-extrabold tracking-tight text-slate-900 leading-none truncate">
                  Toán Học <span className="text-blue-600">LIKI</span>
                </span>
                <span className="text-[9.5px] text-slate-400 font-medium tracking-wide mt-0.5 truncate">
                  Toán · Lý · Hóa THPT
                </span>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={toggleSidebarCollapse}
            title={isSidebarCollapsed ? 'Mở rộng thanh chức năng' : 'Thu gọn thanh chức năng'}
            aria-label={isSidebarCollapsed ? 'Mở rộng thanh chức năng' : 'Thu gọn thanh chức năng'}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            {isSidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        {/* User Profile Card */}
        <div className={`border-b border-slate-100 shrink-0 ${isSidebarCollapsed ? 'p-2' : 'p-3'}`}>
          <button
            type="button"
            onClick={() => handleNavSelect('profile')}
            title={`${userName} · ${roleShortLabel}`}
            className={`w-full rounded-2xl border transition-colors cursor-pointer ${
              currentTab === 'profile'
                ? 'bg-blue-50 border-blue-200'
                : 'bg-slate-50/80 hover:bg-slate-100/90 border-slate-200/80'
            } ${
              isSidebarCollapsed
                ? 'p-1.5 flex items-center justify-center'
                : 'p-2.5 flex items-center gap-2.5 text-left'
            }`}
          >
            <div className="w-9 h-9 rounded-xl overflow-hidden bg-blue-100 border border-white shadow-2xs shrink-0 flex items-center justify-center">
              {userAvatar ? (
                <img src={userAvatar} alt={userName} className="w-full h-full object-cover" />
              ) : (
                <User size={18} className="text-blue-600" />
              )}
            </div>
            {!isSidebarCollapsed && (
              <div className="flex-1 min-w-0">
                <div className="text-xs font-extrabold text-slate-900 truncate leading-tight">
                  {userName}
                </div>
                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold leading-none ${roleBadgeClass}`}
                  >
                    {renderRoleIcon(10)}
                    <span>{roleShortLabel}</span>
                  </span>
                  {userRole === 'student' && (
                    <span className="text-[9.5px] font-mono tabular-nums font-bold text-slate-600 bg-white px-1.5 py-0.5 rounded-md border border-slate-200 leading-none">
                      {xp} XP
                    </span>
                  )}
                </div>
              </div>
            )}
          </button>
        </div>

        {/* Scrollable Primary Navigation Items */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
          {!isSidebarCollapsed && (
            <div className="px-2 pb-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">
              Chức Năng Hệ Thống
            </div>
          )}

          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            const hasBadge = typeof item.badge === 'number' && item.badge > 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavSelect(item.id)}
                title={isSidebarCollapsed ? item.label : undefined}
                className={`relative w-full rounded-xl transition-all flex items-center cursor-pointer ${
                  isSidebarCollapsed
                    ? 'h-10 justify-center px-0'
                    : 'px-2.5 py-2 gap-2.5 text-left'
                } ${
                  isActive
                    ? `${item.activeClass} font-bold`
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <div
                  className={`relative w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                    isActive ? 'bg-white/20 text-white' : item.iconBgClass
                  }`}
                >
                  <Icon size={16} />
                  {hasBadge && isSidebarCollapsed && (
                    <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                      {item.badge! > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </div>

                {!isSidebarCollapsed && (
                  <>
                    <span className="flex-1 text-xs font-bold truncate">{item.label}</span>
                    {hasBadge && (
                      <span
                        className={`min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-mono tabular-nums font-bold flex items-center justify-center shrink-0 ${
                          isActive
                            ? 'bg-white/25 text-white'
                            : item.badgeClass || 'bg-rose-500 text-white'
                        }`}
                      >
                        {item.badge! > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Utilities (Notifications, LIKI AI, Guide, Logout) */}
        <div className="border-t border-slate-100 p-2.5 space-y-1.5 bg-slate-50/70 shrink-0">
          {/* Thông báo cá nhân */}
          <button
            type="button"
            data-notif-trigger="true"
            onClick={() => setShowNotifDropdown((prev) => !prev)}
            title={
              notificationsEnabled
                ? 'Thông báo hệ thống (Đang BẬT)'
                : 'Thông báo đang TẮT (Bấm để mở cài đặt)'
            }
            className={`relative w-full rounded-xl border text-xs font-bold flex items-center transition-colors cursor-pointer ${
              isSidebarCollapsed ? 'h-9 justify-center px-0' : 'h-9 px-2.5 justify-between gap-2'
            } ${
              showNotifDropdown
                ? 'bg-blue-600 text-white border-blue-600'
                : !notificationsEnabled
                ? 'bg-white text-slate-400 border-slate-200 hover:text-slate-600'
                : unreadCount > 0
                ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              {notificationsEnabled ? <Bell size={15} className="shrink-0" /> : <BellOff size={15} className="shrink-0" />}
              {!isSidebarCollapsed && <span className="truncate">Thông Báo</span>}
            </span>
            {notificationsEnabled && unreadCount > 0 && (
              <span
                className={`${
                  isSidebarCollapsed ? 'absolute -top-1 -right-1 min-w-[16px] h-[16px]' : 'min-w-[20px] h-5'
                } px-1 rounded-full bg-rose-600 text-white font-mono tabular-nums font-bold text-[10px] flex items-center justify-center`}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {/* Trợ lý AI LIKI */}
          {onOpenLikiAssistant && (
            <button
              type="button"
              onClick={onOpenLikiAssistant}
              title="Mở Trợ Lý LIKI"
              className={`w-full h-9 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-2xs ${
                isSidebarCollapsed ? 'px-0' : 'px-2.5'
              }`}
            >
              <Bot size={15} className="text-cyan-300 shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Trợ Lý LIKI</span>}
            </button>
          )}

          {/* Hướng dẫn sử dụng */}
          <button
            type="button"
            onClick={() => setShowGuideModal(true)}
            title="Giới thiệu & Hướng dẫn sử dụng"
            className={`w-full h-9 rounded-xl bg-white hover:bg-blue-50 text-blue-700 border border-blue-200/80 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              isSidebarCollapsed ? 'px-0' : 'px-2.5'
            }`}
          >
            <HelpCircle size={15} className="shrink-0" />
            {!isSidebarCollapsed && <span className="truncate">Hướng Dẫn Sử Dụng</span>}
          </button>

          {/* Đăng xuất */}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              title="Đăng xuất tài khoản"
              className={`w-full h-9 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/80 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                isSidebarCollapsed ? 'px-0' : 'px-2.5'
              }`}
            >
              <LogOut size={15} className="shrink-0" />
              {!isSidebarCollapsed && <span className="truncate">Đăng Xuất</span>}
            </button>
          )}
        </div>
      </aside>

      {/* ========================================================= */}
      {/* 2. MOBILE / TABLET TOP BAR (HIDDEN ON DESKTOP lg+)        */}
      {/* ========================================================= */}
      <header className="lg:hidden sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200 shrink-0">
        <div className="px-3 sm:px-5 min-h-14 py-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setShowNotifDropdown(false);
                setShowMobileDrawer(true);
              }}
              aria-label="Mở danh sách chức năng"
              className="relative w-9 h-9 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu size={18} />
              {unreadClassroomMessagesCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                  {unreadClassroomMessagesCount > 99 ? '99+' : unreadClassroomMessagesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNavSelect(userRole === 'admin' ? 'admin_dashboard' : 'classroom')}
              className="flex items-center gap-2 text-left cursor-pointer min-w-0"
            >
              <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-xs shrink-0">
                <BookOpen size={17} className="stroke-[2.5]" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-base font-extrabold tracking-tight text-slate-900 leading-none truncate">
                  Toán Học <span className="text-blue-600">LIKI</span>
                </span>
                <span className="text-[10px] text-slate-500 font-semibold truncate mt-0.5">
                  {activeTabLabel}
                </span>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              title="Hướng dẫn sử dụng"
              className="w-9 h-9 rounded-xl bg-slate-50 hover:bg-slate-100 text-blue-600 border border-slate-200 flex items-center justify-center cursor-pointer"
            >
              <HelpCircle size={17} />
            </button>

            <button
              type="button"
              data-notif-trigger="true"
              onClick={() => setShowNotifDropdown((prev) => !prev)}
              title={notificationsEnabled ? 'Thông báo hệ thống' : 'Thông báo đang TẮT'}
              className={`relative w-9 h-9 flex items-center justify-center rounded-xl border transition-all cursor-pointer ${
                !notificationsEnabled
                  ? 'text-slate-400 bg-slate-50 border-slate-200'
                  : unreadCount > 0
                  ? 'text-blue-600 bg-blue-50/80 border-blue-200'
                  : 'text-slate-600 bg-slate-50 border-slate-200'
              }`}
            >
              {notificationsEnabled ? <Bell size={17} /> : <BellOff size={17} />}
              {notificationsEnabled && unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white font-mono tabular-nums font-bold text-[10px] flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNavSelect('profile')}
              title="Xem hồ sơ cá nhân"
              className="w-9 h-9 rounded-xl overflow-hidden bg-blue-100 border border-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
            >
              {userAvatar ? (
                <img src={userAvatar} alt={userName} className="w-full h-full object-cover" />
              ) : (
                <User size={16} className="text-blue-600" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* ========================================================= */}
      {/* 3. MOBILE / TABLET LEFT SLIDE-OVER DRAWER                 */}
      {/* ========================================================= */}
      {showMobileDrawer && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex justify-start animate-in fade-in duration-150"
          onClick={() => setShowMobileDrawer(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Danh sách chức năng học tập"
        >
          <aside
            className="w-full max-w-xs h-full bg-white shadow-2xl border-r border-slate-200 flex flex-col animate-in slide-in-from-left duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                  <BookOpen size={17} className="stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 leading-tight">
                    Toán Học <span className="text-blue-600">LIKI</span>
                  </h3>
                  <p className="text-[10.5px] text-slate-500 font-medium">Toán · Vật Lý · Hóa Học THPT</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMobileDrawer(false)}
                aria-label="Đóng danh sách chức năng"
                className="p-2 rounded-xl bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-900 border border-slate-200 transition-colors cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
              {/* User Identity Card */}
              <div className="p-3 rounded-2xl bg-gradient-to-r from-blue-50 to-sky-50 border border-blue-100 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl overflow-hidden bg-white border border-blue-200 shrink-0 shadow-xs flex items-center justify-center">
                    {userAvatar ? (
                      <img src={userAvatar} alt={userName} className="w-full h-full object-cover" />
                    ) : (
                      <User size={20} className="text-blue-600" />
                    )}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-extrabold text-xs text-slate-900 leading-tight truncate">
                      {userName}
                    </span>
                    <span className="text-[10.5px] text-blue-700 font-semibold mt-0.5 truncate">
                      {roleShortLabel}
                    </span>
                  </div>
                </div>
                {userRole === 'student' && (
                  <span className="text-[10px] text-slate-600 font-mono tabular-nums font-bold bg-white/80 px-2 py-0.5 rounded-lg border border-blue-100 shrink-0">
                    {xp} XP
                  </span>
                )}
              </div>

              <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-1">
                Tất Cả Chức Năng Hệ Thống
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentTab === item.id;
                  const hasBadge = typeof item.badge === 'number' && item.badge > 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavSelect(item.id)}
                      className={`w-full p-2.5 rounded-2xl flex items-center justify-between text-left transition-all cursor-pointer ${
                        isActive
                          ? `${item.activeClass} font-bold`
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`relative w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isActive ? 'bg-white/20 text-white' : item.iconBgClass
                          }`}
                        >
                          <Icon size={17} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold flex items-center gap-1.5">
                            <span className="truncate">{item.label}</span>
                            {hasBadge && (
                              <span
                                className={`text-[9px] px-1.5 py-0.5 rounded-full font-mono font-bold ${
                                  isActive
                                    ? 'bg-white/25 text-white'
                                    : item.badgeClass || 'bg-rose-500 text-white'
                                }`}
                              >
                                {item.badge! > 99 ? '99+' : item.badge}
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-[10px] truncate ${
                              isActive ? 'text-white/85' : 'text-slate-400'
                            }`}
                          >
                            {item.description}
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={15} className="opacity-60 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="px-4 py-3.5 border-t border-slate-100 bg-slate-50/70 space-y-2 shrink-0">
              {onOpenLikiAssistant && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileDrawer(false);
                    onOpenLikiAssistant();
                  }}
                  className="w-full py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Bot size={15} className="text-cyan-300" />
                  <span>Mở Trợ Lý LIKI</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowMobileDrawer(false);
                  setShowGuideModal(true);
                }}
                className="w-full py-2.5 rounded-2xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-extrabold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <HelpCircle size={15} />
                <span>Hướng Dẫn Sử Dụng</span>
              </button>

              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileDrawer(false);
                    onLogout();
                  }}
                  className="w-full py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 font-extrabold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <LogOut size={15} />
                  <span>Đăng Xuất Tài Khoản</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Shared Notification Dropdown Panel */}
      {renderNotificationPanel()}

      <UserGuideModal
        isOpen={showGuideModal}
        onClose={() => setShowGuideModal(false)}
        defaultRole={userRole}
      />
    </>
  );
};

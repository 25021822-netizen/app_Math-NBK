import React, { useState, useEffect } from 'react';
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
  LayoutGrid,
  Bot,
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
  const [showToolDrawer, setShowToolDrawer] = useState<boolean>(false);
  const [showGuideModal, setShowGuideModal] = useState<boolean>(false);
  const [notificationsEnabled, setNotificationsEnabledState] = useState<boolean>(() => isNotificationsEnabled(userId));
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => isNotificationSoundEnabled(userId));

  useEffect(() => {
    setNotificationsEnabledState(isNotificationsEnabled(userId));
    setSoundEnabledState(isNotificationSoundEnabled(userId));
  }, [userId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowToolDrawer(false);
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

  const handleDrawerTabSelect = (tab: string) => {
    onSelectTab(tab);
    setShowToolDrawer(false);
  };

  const activeTabLabelMap: Record<string, string> = {
    classroom: userRole === 'teacher' ? 'Quản Lý Nhóm Lớp' : 'Nhóm Lớp',
    student_history: 'Bài Đã Làm',
    geometry: 'Vẽ Hình 2D/3D',
    physics_sim: 'Vật Lý',
    chemistry_lab: 'Hóa Học',
    notes: 'Bảng Vẽ & Ghi Chú',
    profile: 'Hồ Sơ Cá Nhân',
    teacher_gradebook: 'Tổng Hợp Điểm Thi',
    ranking: 'Bảng Xếp Hạng',
    exam_repository: 'Kho Đề Thi',
    teacher_portal: 'Tạo Đề Thi & Tải PDF',
    admin_dashboard: 'Trung Tâm Quản Trị',
    admin_broadcasts: 'Thông Báo Chung',
  };
  const activeTabLabel = activeTabLabelMap[currentTab] || 'Không Gian Làm Việc';

  return (
    <>
      {/* ========================================================= */}
      {/* 1. TOP HEADER BAR (DESKTOP & MOBILE)                      */}
      {/* ========================================================= */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 min-h-16 py-1.5 flex items-center justify-between gap-2 sm:gap-4">
          {/* Zone 1: Brand Wordmark + Active Section Label */}
          <div className="flex items-center gap-3 sm:gap-4 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (userRole === 'admin') handleDrawerTabSelect('admin_dashboard');
                else handleDrawerTabSelect('classroom');
              }}
              className="flex items-center gap-2 sm:gap-2.5 group text-left cursor-pointer shrink-0"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-xs group-hover:scale-105 transition-transform">
                <BookOpen size={20} className="stroke-[2.5]" />
              </div>
              <div className="flex flex-col">
                <span className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 leading-none">
                  Toán Học <span className="text-blue-600">LIKI</span>
                </span>
                <span className="text-[9px] sm:text-[10px] text-slate-400 font-medium tracking-wide">
                  Toán · Vật Lý · Hóa Học THPT
                </span>
              </div>
            </button>

            <div className="hidden md:flex items-center gap-2 pl-4 border-l border-slate-200 min-w-0">
              <span className="text-[11px] font-semibold text-slate-400 whitespace-nowrap">Đang mở:</span>
              <span className="text-xs font-extrabold text-slate-800 truncate max-w-[200px]">
                {activeTabLabel}
              </span>
            </div>
          </div>

          {/* Zone 3: Utilities & Right-Aligned Tool Drawer Trigger */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* User Guide Button */}
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              title="Giới thiệu & Hướng dẫn sử dụng web"
              className="h-9 px-2.5 sm:px-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <HelpCircle size={15} className="text-blue-600 shrink-0" />
              <span className="hidden lg:inline">Hướng Dẫn</span>
            </button>

            {/* Push Notification Bell Icon with Badge & Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifDropdown(!showNotifDropdown)}
                title={
                  notificationsEnabled
                    ? 'Thông báo hệ thống (Đang BẬT)'
                    : 'Thông báo đang TẮT (Bấm để mở cài đặt)'
                }
                className={`relative w-9 h-9 flex items-center justify-center rounded-xl border transition-all shrink-0 cursor-pointer ${
                  !notificationsEnabled
                    ? 'text-slate-400 bg-slate-50 border-slate-200 hover:text-slate-600'
                    : unreadCount > 0
                    ? 'text-blue-600 bg-blue-50/80 border-blue-200 hover:bg-blue-100 shadow-2xs'
                    : 'text-slate-600 hover:text-blue-600 hover:bg-blue-50 border-slate-200 bg-slate-50'
                }`}
              >
                {notificationsEnabled ? (
                  <Bell size={18} />
                ) : (
                  <BellOff size={18} />
                )}
                {notificationsEnabled && unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white font-mono tabular-nums font-bold text-[10px] flex items-center justify-center shadow-xs">
                    {unreadCount}
                  </span>
                )}
              </button>

              {/* Notification Dropdown Panel */}
              {showNotifDropdown && (
                <div className="fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 bg-white rounded-3xl border border-slate-200 shadow-2xl p-4 z-50 animate-in fade-in space-y-3.5">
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
                    <div className="flex items-center gap-2.5">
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
                    </div>
                  </div>

                  {/* CẦN GẠT ON / OFF THÔNG BÁO (THEO YÊU CẦU NGƯỜI DÙNG) */}
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                    {/* Cần gạt chính: Bật / Tắt tất cả thông báo */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            notificationsEnabled
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {notificationsEnabled ? <Bell size={16} /> : <BellOff size={16} />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-extrabold text-xs text-slate-900">Nhận Thông Báo</span>
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider ${
                                notificationsEnabled
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-600'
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

                      {/* Cần gạt Toggle Switch ON / OFF */}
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

                    {/* Cần gạt phụ: Bật / Tắt Âm thanh chuông báo */}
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

                  {/* Browser Push Permission Request Button (nếu đang BẬT) */}
                  {notificationsEnabled && onRequestPushPermission && (
                    <div className="p-2.5 rounded-2xl bg-blue-50/70 border border-blue-200 flex items-center justify-between gap-2 text-xs">
                      <span className="text-[11px] font-semibold text-blue-900">
                        Nhận báo đẩy trình duyệt ngoài màn hình?
                      </span>
                      <button
                        onClick={() => {
                          onRequestPushPermission();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] shrink-0 shadow-xs cursor-pointer"
                      >
                        Cấp quyền
                      </button>
                    </div>
                  )}

                  {/* Notifications List */}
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
              )}
            </div>

            {/* User Account Avatar & Profile Pill */}
            <button
              onClick={() => onSelectTab('profile')}
              title="Xem hồ sơ cá nhân"
              className="h-9 flex items-center gap-2 pl-1.5 pr-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 transition-colors shrink-0 cursor-pointer"
            >
              <div className="w-6 h-6 rounded-lg overflow-hidden bg-blue-100 shrink-0">
                {userAvatar ? (
                  <img src={userAvatar} alt={userName} className="w-full h-full object-cover" />
                ) : (
                  <User size={14} className="text-blue-600 m-auto mt-1" />
                )}
              </div>
              <div className="hidden lg:flex flex-col text-left">
                <span className="text-xs font-bold text-slate-800 leading-none truncate max-w-[110px]">
                  {userName}
                </span>
                <span className="text-[9px] text-slate-400 font-semibold uppercase">
                  {userRole === 'student'
                    ? 'Học sinh'
                    : userRole === 'teacher'
                    ? `GV ${teacherSubject || 'Toán Học'}`
                    : 'Quản trị'}
                </span>
              </div>
            </button>

            {/* Isolated Role Indicator Badge */}
            <div
              className={`hidden sm:flex h-9 items-center gap-1.5 px-2.5 rounded-xl border text-xs font-bold shadow-2xs select-none shrink-0 ${
                userRole === 'admin'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : userRole === 'teacher'
                  ? 'bg-sky-50 border-sky-200 text-sky-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              }`}
            >
              {userRole === 'admin' ? (
                <ShieldAlert size={14} className="text-rose-600 shrink-0" />
              ) : userRole === 'teacher' ? (
                <GraduationCap size={14} className="text-sky-600 shrink-0" />
              ) : (
                <BookOpen size={14} className="text-emerald-600 shrink-0" />
              )}
              <span className="whitespace-nowrap hidden md:inline">
                {userRole === 'admin'
                  ? 'Quản Trị Viên'
                  : userRole === 'teacher'
                  ? `GV ${teacherSubject || 'Toán Học'}`
                  : 'Học Sinh'}
              </span>
            </div>

            {/* Right-Aligned Tool Drawer Trigger */}
            <button
              type="button"
              onClick={() => {
                setShowNotifDropdown(false);
                setShowToolDrawer((prev) => !prev);
              }}
              aria-expanded={showToolDrawer}
              aria-label="Mở tổ hợp công cụ"
              title="Mở tổ hợp công cụ & phân hệ"
              className={`relative h-9 px-2.5 sm:px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 active:scale-[0.98] cursor-pointer ${
                showToolDrawer
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-600/20'
                  : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-200 hover:border-slate-300 shadow-2xs'
              }`}
            >
              {showToolDrawer ? (
                <X size={15} className="shrink-0" />
              ) : (
                <LayoutGrid size={15} className="text-blue-600 shrink-0" />
              )}
              <span>Công cụ</span>
              {unreadClassroomMessagesCount > 0 && (
                <span
                  className={`inline-flex items-center justify-center min-w-[17px] h-[17px] px-1 text-[10px] font-mono font-bold leading-none rounded-full tabular-nums ${
                    showToolDrawer ? 'bg-white text-blue-600' : 'bg-rose-500 text-white'
                  }`}
                >
                  {unreadClassroomMessagesCount > 99 ? '99+' : unreadClassroomMessagesCount}
                </span>
              )}
            </button>

            {/* Right utilities end */}
          </div>
        </div>
      </header>

      {/* ========================================================= */}
      {/* COLLAPSIBLE HIDDEN TOOL COMBO DRAWER (DESKTOP & MOBILE)    */}
      {/* ========================================================= */}
      {showToolDrawer && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex justify-end animate-in fade-in duration-150"
          onClick={() => setShowToolDrawer(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Tổ hợp công cụ học tập"
        >
          <aside
            className="w-full max-w-md h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col animate-in slide-in-from-right duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                  <LayoutGrid size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 leading-tight">Tổ Hợp Công Cụ</h3>
                  <p className="text-[11px] text-slate-500 font-medium">Chọn nhanh phân hệ học tập &amp; thực hành</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowToolDrawer(false)}
                aria-label="Đóng tổ hợp công cụ"
                className="p-2 rounded-xl bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-900 border border-slate-200 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* User Identity Card */}
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-blue-50 to-sky-50 border border-blue-100 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl overflow-hidden bg-white border border-blue-200 shrink-0 shadow-xs">
                    {userAvatar ? (
                      <img src={userAvatar} alt={userName} className="w-full h-full object-cover" />
                    ) : (
                      <User size={22} className="text-blue-600 m-auto mt-2.5" />
                    )}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-extrabold text-sm text-slate-900 leading-tight truncate">
                      {userName}
                    </span>
                    <span className="text-[11px] text-blue-700 font-semibold mt-0.5 truncate">
                      {userRole === 'student'
                        ? 'Học Sinh THPT'
                        : userRole === 'teacher'
                        ? `Giáo Viên ${teacherSubject || 'Toán Học'} THPT`
                        : 'Quản Trị Viên'}
                    </span>
                  </div>
                </div>

                {userRole === 'student' && (
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-[10px] text-slate-600 font-mono tabular-nums font-bold bg-white/80 px-2 py-0.5 rounded-lg border border-blue-100">
                      {xp} XP
                    </span>
                  </div>
                )}
              </div>

              {/* Title Section */}
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-400 px-1">
                Tất Cả Chức Năng Hệ Thống
              </div>

              {/* Navigation Links inside Hidden Combo Drawer */}
              <div className="grid grid-cols-1 gap-2">
                {userRole === 'student' && (
                  <>
                    <button
                      onClick={() => handleDrawerTabSelect('classroom')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all cursor-pointer ${
                        currentTab === 'classroom'
                          ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-500/20'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`relative w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'classroom' ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-600'
                        }`}>
                          <Users size={18} />
                          {unreadClassroomMessagesCount > 0 && (
                            <span className="absolute -top-1 -right-1 bg-rose-500 text-white text-[9px] font-black px-1 rounded-full min-w-[15px] h-4 flex items-center justify-center shadow-xs">
                              {unreadClassroomMessagesCount > 99 ? '99+' : unreadClassroomMessagesCount}
                            </span>
                          )}
                        </div>
                        <div>
                          <div className="text-xs font-extrabold flex items-center gap-2">
                            <span>Nhóm Lớp Trực Tuyến</span>
                            {unreadClassroomMessagesCount > 0 && (
                              <span className="bg-rose-500 text-white text-[9px] px-1.5 py-0.2 rounded-full font-bold">
                                {unreadClassroomMessagesCount} mới
                              </span>
                            )}
                          </div>
                          <div className={`text-[10px] ${currentTab === 'classroom' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Trao đổi bài tập, lớp học trực tuyến & bài giảng
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('student_history')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'student_history'
                          ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-500/20'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'student_history' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-600'
                        }`}>
                          <FileCheck size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Bài Đã Làm & Lịch Sử Thi</div>
                          <div className={`text-[10px] ${currentTab === 'student_history' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Xem lại kết quả, bài nộp, làm lại đề thi
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('geometry')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'geometry'
                          ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-500/20'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'geometry' ? 'bg-white/20 text-white' : 'bg-cyan-100 text-cyan-600'
                        }`}>
                          <Compass size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Phòng Vẽ Hình 2D / 3D</div>
                          <div className={`text-[10px] ${currentTab === 'geometry' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Vẽ hình học không gian, trục tọa độ Oxyz &amp; xuất ảnh
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('physics_sim')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'physics_sim'
                          ? 'bg-sky-600 text-white font-bold shadow-md shadow-sky-500/20'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'physics_sim' ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-600'
                        }`}>
                          <Atom size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Vật Lý</div>
                          <div className={`text-[10px] ${currentTab === 'physics_sim' ? 'text-sky-100' : 'text-slate-400'}`}>
                            Dao động, ném xiên, giao thoa sóng &amp; mạch điện RLC
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('chemistry_lab')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'chemistry_lab'
                          ? 'bg-emerald-600 text-white font-bold shadow-md shadow-emerald-500/20'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'chemistry_lab' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-600'
                        }`}>
                          <FlaskConical size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Hóa Học</div>
                          <div className={`text-[10px] ${currentTab === 'chemistry_lab' ? 'text-emerald-100' : 'text-slate-400'}`}>
                            Chuẩn độ pH, kim loại + acid, kết tủa &amp; cân bằng hóa học
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('notes')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'notes'
                          ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-500/20'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'notes' ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-600'
                        }`}>
                          <NotebookPen size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Bảng Vẽ &amp; Ghi Chú</div>
                          <div className={`text-[10px] ${currentTab === 'notes' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Viết tay nhiều trang, bút dạ quang, tẩy nét &amp; xuất PDF
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('profile')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'profile'
                          ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-500/20'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'profile' ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-600'
                        }`}>
                          <User size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Hồ Sơ Học Sinh</div>
                          <div className={`text-[10px] ${currentTab === 'profile' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Thông tin cá nhân, trường học & đổi mật khẩu
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>
                  </>
                )}

                {userRole === 'teacher' && (
                  <>
                    <button
                      onClick={() => handleDrawerTabSelect('classroom')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'classroom'
                          ? 'bg-blue-600 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center">
                          <Users size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Quản Lý Nhóm Lớp</div>
                          <div className="text-[10px] text-slate-400">Danh sách học sinh, bài giảng, nhóm lớp</div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('teacher_gradebook')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'teacher_gradebook'
                          ? 'bg-blue-600 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center">
                          <BarChart3 size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Tổng Hợp Điểm Thi</div>
                          <div className="text-[10px] text-slate-400">Bảng điểm thi, xếp loại & phân tích phổ điểm</div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('ranking')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'ranking'
                          ? 'bg-amber-500 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'ranking' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-600'
                        }`}>
                          <Trophy size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Bảng Xếp Hạng Nhóm Lớp</div>
                          <div className={`text-[10px] ${currentTab === 'ranking' ? 'text-amber-50' : 'text-slate-400'}`}>
                            Tổng kết điểm số đề &amp; bài học theo từng nhóm lớp
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('exam_repository')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'exam_repository'
                          ? 'bg-blue-600 text-white font-bold shadow-md shadow-blue-500/20'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center">
                          <Layers size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Kho Đề Thi & Giao Đề</div>
                          <div className="text-[10px] text-slate-400">Danh sách đề đã tạo & giao cho các nhóm lớp</div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('teacher_portal')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'teacher_portal'
                          ? 'bg-blue-600 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center">
                          <FileText size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Tạo Đề Thi & Tải PDF / Word</div>
                          <div className="text-[10px] text-slate-400">Tạo đề thi 4 phần chuẩn Bộ GD&ĐT</div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    {canAccessSubjectTab('geometry', userRole, userSubject) && (
                      <button
                        onClick={() => handleDrawerTabSelect('geometry')}
                        className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                          currentTab === 'geometry'
                            ? 'bg-blue-600 text-white font-bold shadow-md'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-cyan-100 text-cyan-600 flex items-center justify-center">
                            <Compass size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-extrabold">Vẽ Hình 2D / 3D</div>
                            <div className="text-[10px] text-slate-400">Vẽ hình học không gian, trục Oxyz</div>
                          </div>
                        </div>
                        <ChevronRight size={16} className="opacity-60" />
                      </button>
                    )}

                    {canAccessSubjectTab('physics_sim', userRole, userSubject) && (
                      <button
                        onClick={() => handleDrawerTabSelect('physics_sim')}
                        className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                          currentTab === 'physics_sim'
                            ? 'bg-sky-600 text-white font-bold shadow-md'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center">
                            <Atom size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-extrabold">Vật Lý</div>
                            <div className="text-[10px] text-slate-400">Dao động, ném xiên, giao thoa &amp; mạch RLC</div>
                          </div>
                        </div>
                        <ChevronRight size={16} className="opacity-60" />
                      </button>
                    )}

                    {canAccessSubjectTab('chemistry_lab', userRole, userSubject) && (
                      <button
                        onClick={() => handleDrawerTabSelect('chemistry_lab')}
                        className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                          currentTab === 'chemistry_lab'
                            ? 'bg-emerald-600 text-white font-bold shadow-md'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center">
                            <FlaskConical size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-extrabold">Hóa Học</div>
                            <div className="text-[10px] text-slate-400">Chuẩn độ pH, kim loại + acid, kết tủa &amp; cân bằng</div>
                          </div>
                        </div>
                      <ChevronRight size={16} className="opacity-60" />
                      </button>
                    )}

                    <button
                      onClick={() => handleDrawerTabSelect('notes')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'notes'
                          ? 'bg-blue-600 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'notes' ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-600'
                        }`}>
                          <NotebookPen size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Bảng Vẽ &amp; Ghi Chú</div>
                          <div className={`text-[10px] ${currentTab === 'notes' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Bảng viết tay giảng bài, đèn laser, chèn ảnh &amp; xuất PDF
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('profile')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'profile'
                          ? 'bg-blue-600 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center">
                          <User size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Hồ Sơ Giáo Viên</div>
                          <div className="text-[10px] text-slate-400">Thông tin giáo viên & đổi mật khẩu</div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>
                  </>
                )}

                {userRole === 'admin' && (
                  <>
                    <button
                      onClick={() => handleDrawerTabSelect('admin_dashboard')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'admin_dashboard'
                          ? 'bg-blue-600 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'admin_dashboard' ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-600'
                        }`}>
                          <ShieldAlert size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Trung Tâm Quản Trị Hệ Thống</div>
                          <div className={`text-[10px] ${currentTab === 'admin_dashboard' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Quản lý tài khoản, duyệt đăng ký &amp; nhật ký thi
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('admin_broadcasts')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'admin_broadcasts'
                          ? 'bg-blue-600 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'admin_broadcasts' ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-600'
                        }`}>
                          <Megaphone size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold flex items-center gap-2">
                            <span>Thông Báo Chung</span>
                            {adminBroadcastsCount > 0 && (
                              <span className={`font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded-full ${
                                currentTab === 'admin_broadcasts' ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-700'
                              }`}>
                                {adminBroadcastsCount}
                              </span>
                            )}
                          </div>
                          <div className={`text-[10px] ${currentTab === 'admin_broadcasts' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Gửi thông báo tới mọi người, giáo viên hoặc học sinh
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('notes')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'notes'
                          ? 'bg-blue-600 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'notes' ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-600'
                        }`}>
                          <NotebookPen size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Bảng Vẽ &amp; Ghi Chú</div>
                          <div className={`text-[10px] ${currentTab === 'notes' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Viết tay nhiều trang, bút dạ quang, xuất hình ảnh &amp; PDF
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>

                    <button
                      onClick={() => handleDrawerTabSelect('profile')}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between text-left transition-all ${
                        currentTab === 'profile'
                          ? 'bg-blue-600 text-white font-bold shadow-md'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          currentTab === 'profile' ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-600'
                        }`}>
                          <User size={18} />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold">Hồ Sơ Quản Trị Viên</div>
                          <div className={`text-[10px] ${currentTab === 'profile' ? 'text-blue-100' : 'text-slate-400'}`}>
                            Thông tin bảo mật Admin & đổi mật khẩu
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} className="opacity-60" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Sticky Drawer Footer: LIKI AI, Guide & Logout */}
            <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/70 space-y-2 shrink-0">
              {onOpenLikiAssistant && (
                <button
                  type="button"
                  onClick={() => {
                    setShowToolDrawer(false);
                    onOpenLikiAssistant();
                  }}
                  className="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white border border-slate-800 font-extrabold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
                >
                  <Bot size={16} className="text-cyan-300" />
                  <span>Mở Trợ Lý LIKI</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowToolDrawer(false);
                  setShowGuideModal(true);
                }}
                className="w-full py-3 rounded-2xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-extrabold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <HelpCircle size={16} />
                <span>Giới Thiệu &amp; Hướng Dẫn Sử Dụng</span>
              </button>

              {onLogout && (
                <button
                  onClick={() => {
                    setShowToolDrawer(false);
                    onLogout();
                  }}
                  className="w-full py-3 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 font-extrabold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <LogOut size={16} />
                  <span>Đăng Xuất Tài Khoản</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      <UserGuideModal
        isOpen={showGuideModal}
        onClose={() => setShowGuideModal(false)}
        defaultRole={userRole}
      />
    </>
  );
};

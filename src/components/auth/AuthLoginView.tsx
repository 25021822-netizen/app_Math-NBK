import React, { useState } from 'react';
import { UserProfile, AutoApprovalSettings, TeachingSubject, TEACHING_SUBJECTS } from '../../types/math';
import { dbRegisterUser, dbLoginWithCredentials } from '../../services/dbSyncService';
import { UserGuideModal } from '../common/UserGuideModal';
import {
  BookOpen,
  Lock,
  Mail,
  User,
  GraduationCap,
  ShieldCheck,
  Eye,
  EyeOff,
  Sparkles,
  ArrowRight,
  School,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  X,
  Compass,
  FileCheck,
  MessageSquare,
  Zap,
  Hash,
} from 'lucide-react';

interface AuthLoginViewProps {
  allUsers: UserProfile[];
  onLoginSuccess: (user: UserProfile, rememberMe?: boolean) => void;
  onRegisterUser: (newUser: UserProfile) => void;
  autoApprovalSettings?: AutoApprovalSettings;
  sessionExpiredNotice?: string | null;
  onDismissSessionNotice?: () => void;
}

export const AuthLoginView: React.FC<AuthLoginViewProps> = ({
  allUsers,
  onLoginSuccess,
  onRegisterUser,
  autoApprovalSettings,
  sessionExpiredNotice,
  onDismissSessionNotice,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');

  // Login form state (Không điền sẵn - người dùng tự nhập)
  const [loginIdentifier, setLoginIdentifier] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [rememberMe, setRememberMe] = useState<boolean>(true);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // Register form state
  const [regRole, setRegRole] = useState<'student' | 'teacher'>('student');
  const [regCustomId, setRegCustomId] = useState<string>('');
  const [regName, setRegName] = useState<string>('');
  const [regEmail, setRegEmail] = useState<string>('');
  const [regGrade, setRegGrade] = useState<10 | 11 | 12>(12);
  const [regSubject, setRegSubject] = useState<TeachingSubject>('Toán Học');
  const [regSchool, setRegSchool] = useState<string>('Toán Học LIKI');
  const [regPassword, setRegPassword] = useState<string>('');
  const [regConfirmPassword, setRegConfirmPassword] = useState<string>('');
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<boolean>(false);
  const [isRegistering, setIsRegistering] = useState<boolean>(false);
  const [pendingModalUser, setPendingModalUser] = useState<UserProfile | null>(null);
  const [regPendingNotice, setRegPendingNotice] = useState<string | null>(null);

  // Forgot password modal state
  const [showForgotModal, setShowForgotModal] = useState<boolean>(false);
  const [forgotEmail, setForgotEmail] = useState<string>('');
  const [forgotSubmitted, setForgotSubmitted] = useState<boolean>(false);
  const [showGuideModal, setShowGuideModal] = useState<boolean>(false);

  // Handle Login (Xác thực mật khẩu an toàn qua Server scrypt)
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    const iden = loginIdentifier.trim().toLowerCase();
    const pass = loginPassword;

    if (!iden || !pass.trim()) {
      setLoginError('Vui lòng nhập đầy đủ Email/ID và Mật khẩu!');
      return;
    }

    setIsLoading(true);
    try {
      const matchedUser = allUsers.find(
        (u) =>
          (u.email || '').trim().toLowerCase() === iden ||
          (u.id || '').trim().toLowerCase() === iden
      );

      const res = await dbLoginWithCredentials(iden, pass, matchedUser);
      if (!res.success || !res.user) {
        setLoginError(res.error || 'Email/ID hoặc mật khẩu không chính xác!');
        return;
      }

      if (res.user.status === 'pending_approval') {
        setLoginError('Tài khoản của bạn đang chờ Admin phê duyệt! Vui lòng liên hệ Ban Quản Trị hoặc đợi duyệt trước khi đăng nhập.');
        return;
      }
      if (res.user.status === 'rejected') {
        setLoginError(`Tài khoản đã bị từ chối phê duyệt.${res.user.rejectionReason ? ` Lý do: ${res.user.rejectionReason}` : ''}`);
        return;
      }

      onLoginSuccess(res.user, rememberMe);
    } catch (err: any) {
      setLoginError(err?.message || 'Đã xảy ra lỗi khi đăng nhập. Vui lòng thử lại!');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle Register (Gửi yêu cầu tới Admin, TUYỆT ĐỐI KHÔNG CÓ QUYỀN TẠO ADMIN)
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);

    const trimmedRegId = regCustomId.trim().toLowerCase();
    const trimmedRegEmail = regEmail.trim().toLowerCase();

    if (!trimmedRegId) {
      setRegError('Vui lòng nhập Mã ID tài khoản!');
      return;
    }
    if (/\s/.test(trimmedRegId)) {
      setRegError('Mã ID tài khoản không được chứa khoảng trắng!');
      return;
    }
    if (allUsers.some((u) => (u.id || '').trim().toLowerCase() === trimmedRegId)) {
      setRegError('Mã ID này đã tồn tại trên hệ thống! Vui lòng chọn ID khác.');
      return;
    }
    if (!regName.trim()) {
      setRegError('Vui lòng nhập họ và tên của bạn!');
      return;
    }
    if (!trimmedRegEmail || !trimmedRegEmail.includes('@')) {
      setRegError('Vui lòng nhập địa chỉ email hợp lệ!');
      return;
    }
    if (allUsers.some((u) => (u.email || '').trim().toLowerCase() === trimmedRegEmail)) {
      setRegError('Email này đã được sử dụng. Vui lòng đăng nhập hoặc dùng email khác!');
      return;
    }
    if (regPassword.length < 8) {
      setRegError('Mật khẩu bảo mật phải có tối thiểu 8 ký tự!');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setRegError('Mật khẩu xác nhận không khớp!');
      return;
    }

    const finalId = trimmedRegId;

    // Kiểm tra cấu hình Duyệt Tự Động của Admin
    const isAutoApproved = Boolean(
      autoApprovalSettings?.enabled &&
      ((regRole === 'student' && autoApprovalSettings.autoApproveStudents) ||
       (regRole === 'teacher' && autoApprovalSettings.autoApproveTeachers))
    );

    const initialStatus = isAutoApproved ? 'active' : 'pending_approval';

    const newApplicant: UserProfile = {
      id: finalId,
      name: regName.trim(),
      email: trimmedRegEmail,
      role: regRole, // 'student' or 'teacher' (TUYỆT ĐỐI KHÔNG CHO PHÉP TẠO ADMIN)
      tier: 'free',
      xp: 100,
      streakDays: 1,
      lastActiveDate: new Date().toISOString().split('T')[0],
      dailyScanCount: 0,
      maxDailyScans: 9999,
      grade: regGrade,
      avatar: `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(regName.trim())}`,
      schoolName: regSchool.trim() || 'Toán Học LIKI',
      bio: `${regRole === 'teacher' ? `Giáo viên bộ môn ${regSubject} THPT` : `Học sinh lớp ${regGrade} THPT`}, tài khoản đăng ký mới trên nền tảng Toán Học LIKI.`,
      subject: regRole === 'teacher' ? regSubject : 'Toán - Lý - Hóa THPT',
      password: regPassword,
      status: initialStatus,
      requestedAt: new Date().toISOString(),
      ...(isAutoApproved ? { approvedAt: new Date().toISOString() } : {}),
    };

    setIsRegistering(true);
    try {
      // 1. Đồng bộ trực tiếp lên Server Database trước để kiểm tra trùng ID/Email trên server
      const res = await dbRegisterUser(newApplicant);
      if (!res.success && res.error) {
        setRegError(res.error);
        return;
      }

      const { password: _droppedPassword, ...safeFallback } = newApplicant;
      const registeredUser: UserProfile = res.user || {
        ...safeFallback,
        hasPassword: true,
      };

      // 2. Cập nhật vào state React ứng dụng sau khi hợp lệ (tuyệt đối không lưu plaintext password)
      onRegisterUser(registeredUser);

      // 3. Kích hoạt thông báo đẩy tới Admin
      try {
        const event = new CustomEvent('math_nbk_push_notification', {
          detail: {
            id: `notif_${Date.now()}`,
            title: isAutoApproved ? 'Tài Khoản Mới Đã Tự Động Kích Hoạt' : 'Yêu Cầu Cấp Tài Khoản Mới',
            message: isAutoApproved
              ? `Tài khoản ${registeredUser.name} (${regRole === 'teacher' ? 'Giáo viên' : 'Học sinh'} - ${registeredUser.email}) đã được hệ thống tự động phê duyệt và kích hoạt thành công.`
              : `Người dùng ${registeredUser.name} (${regRole === 'teacher' ? 'Giáo viên' : 'Học sinh'} - ${registeredUser.email}) vừa gửi yêu cầu đăng ký. Vui lòng vào Trung tâm quản trị để duyệt.`,
            type: 'system',
            timestamp: new Date().toISOString(),
            isRead: false,
            targetTab: 'admin_dashboard',
          },
        });
        window.dispatchEvent(event);
      } catch {
        // ignore
      }

      setPendingModalUser(registeredUser);
      setRegCustomId('');
      setRegName('');
      setRegEmail('');
      setRegPassword('');
      setRegConfirmPassword('');
    } catch (err) {
      console.error('Lỗi sync đăng ký:', err);
      setRegError('Không thể gửi yêu cầu đăng ký lúc này. Vui lòng kiểm tra kết nối mạng!');
    } finally {
      setIsRegistering(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-slate-100 flex flex-col justify-between selection:bg-blue-600 selection:text-white relative overflow-hidden font-sans">
      {/* Decorative ambient background glows */}
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-blue-600/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 right-1/4 w-[500px] h-[500px] bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />

      {/* Top Header Bar */}
      <header className="relative z-10 max-w-7xl w-full mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-400 flex items-center justify-center text-white shadow-lg shadow-blue-500/30">
            <BookOpen size={24} className="stroke-[2.5]" />
          </div>
          <div className="flex flex-col">
            <span className="text-2xl font-black tracking-tight text-white leading-none">
              Toán Học <span className="text-cyan-400">LIKI</span>
            </span>
            <span className="text-[11px] text-blue-200 font-semibold tracking-wide">
              Hệ Thống Học, Thi & Thí Nghiệm Toán · Lý · Hóa THPT
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
        >
          <HelpCircle size={16} className="text-cyan-300" />
          <span>Hướng Dẫn Sử Dụng</span>
        </button>
      </header>

      {/* Main Center Content */}
      <main className="relative z-10 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 flex-1 flex items-center justify-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Column: Platform Highlights & Introduction */}
          <div className="lg:col-span-6 space-y-6 text-center lg:text-left">

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-tight">
              Học tập, luyện thi &amp; thực hành{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-blue-400 to-indigo-300">
                Toán · Lý · Hóa THPT
              </span>
            </h1>

            {/* Feature Cards Grid */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xs text-left space-y-1">
                <div className="w-8 h-8 rounded-xl bg-blue-500/20 text-cyan-400 flex items-center justify-center">
                  <FileCheck size={16} />
                </div>
                <h4 className="font-extrabold text-xs text-white">Đề Thi Chuẩn BGD</h4>
                <p className="text-[11px] text-slate-400">Chấm điểm 3 phần tự động, thống kê điểm và câu hỏi.</p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xs text-left space-y-1">
                <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center">
                  <Compass size={16} />
                </div>
                <h4 className="font-extrabold text-xs text-white">Hình Học 3D &amp; Oxyz</h4>
                <p className="text-[11px] text-slate-400">Dựng hình không gian 2D/3D, đồ thị hàm số trực quan.</p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xs text-left space-y-1">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
                  <Sparkles size={16} />
                </div>
                <h4 className="font-extrabold text-xs text-white">Thí Nghiệm Lý · Hóa 3D</h4>
                <p className="text-[11px] text-slate-400">Mô phỏng Vật Lý, Hóa Học &amp; phản ứng phân tử 3D.</p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xs text-left space-y-1">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center">
                  <MessageSquare size={16} />
                </div>
                <h4 className="font-extrabold text-xs text-white">Nhóm Lớp Trực Tuyến</h4>
                <p className="text-[11px] text-slate-400">Chat trao đổi bài tập, tag tên, thông báo đẩy bài mới.</p>
              </div>
            </div>
          </div>

          {/* Right Column: Authentication Card */}
          <div className="lg:col-span-6 w-full max-w-md mx-auto">
            <div className="bg-white/10 backdrop-blur-xl border border-white/20 rounded-3xl p-6 sm:p-8 shadow-2xl relative">
              {/* Tab Selector: Đăng Nhập / Đăng Ký */}
              <div className="flex bg-black/30 p-1 rounded-2xl border border-white/10 mb-6 font-bold text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setLoginError(null);
                  }}
                  className={`flex-1 py-2.5 rounded-xl transition-all ${
                    authMode === 'login'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Đăng Nhập
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setRegError(null);
                  }}
                  className={`flex-1 py-2.5 rounded-xl transition-all ${
                    authMode === 'register'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Đăng Ký Tài Khoản
                </button>
              </div>

              {/* MODE 1: FORM ĐĂNG NHẬP */}
              {authMode === 'login' && (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <h3 className="text-xl font-black text-white">Chào mừng trở lại!</h3>
                  </div>

                  {sessionExpiredNotice && (
                    <div className="p-3 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-start justify-between gap-2 animate-in fade-in">
                      <div className="flex items-start gap-2">
                        <AlertCircle size={16} className="shrink-0 text-amber-400 mt-0.5" />
                        <span>{sessionExpiredNotice}</span>
                      </div>
                      {onDismissSessionNotice && (
                        <button
                          type="button"
                          onClick={onDismissSessionNotice}
                          className="text-amber-300 hover:text-white shrink-0"
                          aria-label="Đóng thông báo"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  )}

                  {regPendingNotice && (
                    <div className="p-3 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-start gap-2 animate-in fade-in">
                      <AlertCircle size={16} className="shrink-0 text-amber-400 mt-0.5" />
                      <span>{regPendingNotice}</span>
                    </div>
                  )}

                  {loginError && (
                    <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
                      <AlertCircle size={16} className="shrink-0 text-rose-400" />
                      <span>{loginError}</span>
                    </div>
                  )}

                  {/* Input Email / ID */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-300 block">
                      Email hoặc Mã ID tài khoản
                    </label>
                    <div className="relative">
                      <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder="VD: hs_nbk hoặc email@thpt-nbk.edu.vn"
                        className="w-full h-11 pl-10 pr-3 rounded-2xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none transition-colors"
                      />
                    </div>
                  </div>

                  {/* Input Password */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-300">Mật khẩu</label>
                      <button
                        type="button"
                        onClick={() => setShowForgotModal(true)}
                        className="text-[11px] text-cyan-400 hover:underline font-semibold"
                      >
                        Quên mật khẩu?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Nhập mật khẩu của bạn..."
                        className="w-full h-11 pl-10 pr-10 rounded-2xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  {/* Remember Me */}
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="rememberMe"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-white/20 bg-black/40 text-blue-600 focus:ring-blue-500 w-4 h-4"
                    />
                    <label htmlFor="rememberMe" className="text-xs text-slate-300 font-medium cursor-pointer">
                      Ghi nhớ phiên đăng nhập trên thiết bị này
                    </label>
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-12 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-extrabold text-sm shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? (
                      <span className="flex items-center gap-2">
                        <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Đang xác thực...</span>
                      </span>
                    ) : (
                      <>
                        <span>Đăng Nhập Vào Hệ Thống</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* MODE 2: FORM ĐĂNG KÝ (GỬI YÊU CẦU ĐẾN ADMIN - TUYỆT ĐỐI KHÔNG CÓ ADMIN) */}
              {authMode === 'register' && (
                <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                  <div>
                    <h3 className="text-xl font-black text-white">Đăng ký tài khoản mới</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Yêu cầu tài khoản sẽ được gửi trực tiếp đến Ban Quản Trị để phê duyệt.
                    </p>
                  </div>

                  {/* Lựa chọn vai trò: Học sinh hoặc Giáo viên */}
                  <div className="space-y-1.5 p-3 rounded-2xl bg-white/5 border border-white/10">
                    <label className="text-[11px] font-bold text-slate-300 block">Vai trò đăng ký *</label>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setRegRole('student')}
                        className={`h-10 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                          regRole === 'student'
                            ? 'bg-blue-600/30 border-cyan-400 text-cyan-200 shadow-xs'
                            : 'bg-black/30 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        <BookOpen size={14} className={regRole === 'student' ? 'text-cyan-400' : ''} />
                        <span>Học Sinh</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setRegRole('teacher')}
                        className={`h-10 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                          regRole === 'teacher'
                            ? 'bg-purple-600/30 border-purple-400 text-purple-200 shadow-xs'
                            : 'bg-black/30 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        <GraduationCap size={14} className={regRole === 'teacher' ? 'text-purple-400' : ''} />
                        <span>Giáo Viên</span>
                      </button>
                    </div>
                  </div>

                  {regError && (
                    <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-2">
                      <AlertCircle size={15} className="shrink-0 text-rose-400" />
                      <span>{regError}</span>
                    </div>
                  )}

                  {/* Mã ID tài khoản */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-slate-300">
                        Mã ID tài khoản *
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const prefix = regRole === 'teacher' ? 'gv' : 'hs';
                          setRegCustomId(`${prefix}_${Math.random().toString(36).slice(2, 8)}`);
                        }}
                        className="text-[10px] text-cyan-400 hover:underline font-semibold cursor-pointer"
                      >
                        Tạo mã nhanh
                      </button>
                    </div>
                    <div className="relative">
                      <Hash size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={regCustomId}
                        onChange={(e) => setRegCustomId(e.target.value)}
                        placeholder={regRole === 'teacher' ? 'VD: gv_nam01' : 'VD: hs_my2026'}
                        className="w-full h-10 pl-10 pr-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs font-mono focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Họ tên */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300">
                      Họ và tên {regRole === 'teacher' ? 'giáo viên' : 'học sinh'} *
                    </label>
                    <div className="relative">
                      <User size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder={regRole === 'teacher' ? 'VD: ThS. Hoàng Văn Nam' : 'VD: Trần Thảo My'}
                        className="w-full h-10 pl-10 pr-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Email & Bộ môn (GV) hoặc Khối lớp (HS) */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className={`${regRole === 'teacher' ? 'sm:col-span-12' : 'sm:col-span-8'} space-y-1`}>
                      <label className="text-[11px] font-bold text-slate-300">
                        Email {regRole === 'teacher' ? 'giáo viên' : 'học sinh'} *
                      </label>
                      <input
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="email@thpt-nbk.edu.vn"
                        className="w-full h-10 px-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                      />
                    </div>

                    {regRole === 'student' && (
                      <div className="sm:col-span-4 space-y-1">
                        <label className="text-[11px] font-bold text-slate-300">Khối lớp</label>
                        <select
                          value={regGrade}
                          onChange={(e) => setRegGrade(Number(e.target.value) as 10 | 11 | 12)}
                          className="w-full h-10 px-2 rounded-xl bg-slate-900 border border-white/20 text-white text-xs font-bold focus:border-cyan-400 focus:outline-none"
                        >
                          <option value={12}>Khối 12</option>
                          <option value={11}>Khối 11</option>
                          <option value={10}>Khối 10</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Chọn 1 trong 3 môn dạy cho Giáo viên: Toán Học, Vật Lý, Hóa Học */}
                  {regRole === 'teacher' && (
                    <div className="space-y-1.5 p-3 rounded-2xl bg-white/5 border border-white/10">
                      <label className="text-[11px] font-bold text-slate-300 block">
                        Môn giảng dạy * (Chọn 1 trong 3 môn)
                      </label>
                      <div className="grid grid-cols-3 gap-2 pt-0.5">
                        {TEACHING_SUBJECTS.map((subj) => {
                          const isSelected = regSubject === subj;
                          return (
                            <button
                              key={subj}
                              type="button"
                              onClick={() => setRegSubject(subj)}
                              className={`h-9 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                isSelected
                                  ? subj === 'Toán Học'
                                    ? 'bg-blue-600/35 border-cyan-400 text-cyan-200'
                                    : subj === 'Vật Lý'
                                    ? 'bg-sky-600/35 border-sky-400 text-sky-200'
                                    : 'bg-emerald-600/35 border-emerald-400 text-emerald-200'
                                  : 'bg-black/30 border-white/10 text-slate-400 hover:text-white'
                              }`}
                            >
                              {subj}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[10px] text-cyan-200/80 pt-0.5 leading-snug">
                        Tài khoản giáo viên chỉ hiển thị và sử dụng phân hệ thí nghiệm / công cụ của môn đã chọn.
                      </p>
                    </div>
                  )}

                  {/* Trường học */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300">Trường THPT</label>
                    <div className="relative">
                      <School size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={regSchool}
                        onChange={(e) => setRegSchool(e.target.value)}
                        placeholder="Tên trường THPT..."
                        className="w-full h-10 pl-10 pr-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Mật khẩu & Xác nhận (Tối thiểu 8 ký tự) */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-300">Mật khẩu (≥ 8 ký tự) *</label>
                      <input
                        type="password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Tối thiểu 8 ký tự"
                        className="w-full h-10 px-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-300">Nhập lại MK *</label>
                      <input
                        type="password"
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        placeholder="Nhập lại mật khẩu..."
                        className="w-full h-10 px-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isRegistering}
                    className="w-full h-11 mt-2 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:opacity-50 text-white font-extrabold text-xs shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <ShieldCheck size={16} />
                    <span>{isRegistering ? 'Đang gửi yêu cầu...' : 'Gửi Yêu Cầu Đăng Ký Đến Admin'}</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* MODAL: QUÊN MẬT KHẨU */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-slate-900 border border-white/20 max-w-md w-full rounded-3xl p-6 space-y-4 shadow-2xl relative text-slate-100">
            <button
              onClick={() => {
                setShowForgotModal(false);
                setForgotSubmitted(false);
              }}
              className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10"
            >
              <X size={18} />
            </button>

            <div className="w-12 h-12 rounded-2xl bg-blue-500/20 text-cyan-400 flex items-center justify-center">
              <HelpCircle size={24} />
            </div>

            <div>
              <h3 className="text-lg font-black text-white">Khôi Phục Mật Khẩu</h3>
              <p className="text-xs text-slate-400 mt-1">
                Hệ thống xác thực mật khẩu trực tiếp trên máy chủ và không gửi email đặt lại mật khẩu tự động.
              </p>
            </div>

            {forgotSubmitted ? (
              <div className="p-4 rounded-2xl bg-blue-500/15 border border-blue-500/40 text-blue-100 text-xs space-y-2">
                <div className="font-extrabold flex items-center gap-1.5 text-cyan-300">
                  <CheckCircle2 size={16} />
                  <span>Hướng dẫn đặt lại cho "{forgotEmail}"</span>
                </div>
                <p className="text-[11px] text-slate-200 leading-relaxed">
                  <strong>• Học sinh / Giáo viên:</strong> Liên hệ Quản trị viên (Admin) hoặc Giáo viên phụ trách để cấp lại mật khẩu mới trực tiếp trong mục <em>Quản lý tài khoản → Đặt lại</em>.
                </p>
                <p className="text-[11px] text-slate-200 leading-relaxed">
                  <strong>• Quản trị viên (Admin):</strong> Đăng nhập bằng Mã ID <code className="font-mono text-cyan-300">25021822</code> hoặc Email <code className="font-mono text-cyan-300">daon36124@gmail.com</code>, hoặc cập nhật biến <code className="font-mono text-cyan-300">ADMIN_INITIAL_PASSWORD</code> trong phần cấu hình <strong>Secrets</strong> trên máy chủ rồi khởi động lại ứng dụng.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotModal(false);
                    setForgotSubmitted(false);
                  }}
                  className="w-full mt-2 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer"
                >
                  Đóng & Quay lại Đăng Nhập
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (forgotEmail.trim()) {
                    setForgotSubmitted(true);
                  }
                }}
                className="space-y-3"
              >
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Email hoặc ID tài khoản</label>
                  <input
                    type="text"
                    required
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="VD: hs_nbk hoặc 25021822"
                    className="w-full h-11 px-3 rounded-2xl bg-black/40 border border-white/20 text-white text-xs focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="flex-1 py-2.5 rounded-xl border border-white/20 text-slate-300 font-bold text-xs hover:bg-white/5 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md cursor-pointer"
                  >
                    Xem Hướng Dẫn
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL: THÔNG BÁO KẾT QUẢ ĐĂNG KÝ (DUYỆT TỰ ĐỘNG HOẶC CHỜ DUYỆT) */}
      {pendingModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
          <div className="bg-slate-900 border border-cyan-500/40 max-w-md w-full rounded-3xl p-6 space-y-4 shadow-2xl relative text-slate-100 animate-in zoom-in-95">
            {pendingModalUser.status === 'active' ? (
              <>
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
                  <CheckCircle2 size={32} />
                </div>

                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                    <Zap size={12} className="fill-current" />
                    <span>Duyệt Tự Động Thành Công</span>
                  </span>
                  <h3 className="text-xl font-black text-white mt-1">Tài Khoản Đã Kích Hoạt!</h3>
                  <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                    Chúc mừng <strong className="text-white">{pendingModalUser.name}</strong>! Hệ thống Duyệt Tự Động của Admin đã kích hoạt ngay lập tức tài khoản ({pendingModalUser.role === 'teacher' ? 'Giáo viên THPT' : 'Học sinh THPT'}) của bạn.
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Mã ID tài khoản:</span>
                    <span className="font-mono font-bold text-white">{pendingModalUser.id}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Email đăng nhập:</span>
                    <span className="font-mono font-bold text-cyan-300">{pendingModalUser.email}</span>
                  </div>
                  {pendingModalUser.role === 'teacher' && pendingModalUser.subject && (
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Môn giảng dạy:</span>
                      <span className="font-bold text-emerald-300">{pendingModalUser.subject}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onLoginSuccess(pendingModalUser, rememberMe);
                      setPendingModalUser(null);
                    }}
                    className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-white font-extrabold text-xs shadow-lg shadow-emerald-500/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Zap size={16} className="fill-current" />
                    <span>Vào Học / Giảng Dạy Ngay</span>
                    <ArrowRight size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const userEmail = pendingModalUser.email;
                      setPendingModalUser(null);
                      setAuthMode('login');
                      setLoginIdentifier(userEmail);
                      setLoginPassword('');
                    }}
                    className="w-full py-2.5 rounded-2xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-xs transition-colors"
                  >
                    Quay Lại Màn Hình Đăng Nhập
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="w-14 h-14 rounded-2xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center border border-cyan-500/30">
                  <ShieldCheck size={32} />
                </div>

                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-cyan-400">
                    Gửi yêu cầu đăng ký thành công
                  </span>
                  <h3 className="text-xl font-black text-white mt-1">Đã Chuyển Đến Ban Quản Trị</h3>
                  <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                    Yêu cầu cấp tài khoản cho <strong className="text-white">{pendingModalUser.name}</strong> (
                    {pendingModalUser.role === 'teacher' ? 'Giáo viên THPT' : 'Học sinh THPT'}) với email{' '}
                    <span className="font-mono text-cyan-300">{pendingModalUser.email}</span> đã được ghi nhận trên hệ thống.
                  </p>
                </div>

                <p className="text-[11px] text-slate-300">
                  Quản Trị Viên sẽ đối chiếu thông tin và phê duyệt tài khoản. Bạn sẽ có thể đăng nhập ngay sau khi được duyệt.
                </p>

                <button
                  type="button"
                  onClick={() => {
                    const userEmail = pendingModalUser.email;
                    setPendingModalUser(null);
                    setAuthMode('login');
                    setLoginIdentifier(userEmail);
                    setLoginPassword('');
                    setRegPendingNotice(
                      `Yêu cầu tạo tài khoản cho "${userEmail}" đang chờ Admin duyệt. Bạn sẽ đăng nhập được ngay sau khi Ban Quản Trị phê duyệt.`
                    );
                  }}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white font-extrabold text-xs shadow-lg shadow-cyan-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Tôi Đã Hiểu - Quay Lại Đăng Nhập</span>
                  <ArrowRight size={16} />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="relative z-10 max-w-7xl w-full mx-auto px-6 py-4 border-t border-white/10 text-center text-xs text-slate-400 flex flex-col sm:flex-row items-center justify-between gap-2">
        <p>© 2026 Math&NBK Education Platform. Chuẩn chương trình giáo dục phổ thông mới.</p>
        <p className="text-slate-400">Hỗ trợ: cskh@thpt-nbk.edu.vn · Hotline: 024 3858 1234</p>
      </footer>

      <UserGuideModal
        isOpen={showGuideModal}
        onClose={() => setShowGuideModal(false)}
      />
    </div>
  );
};

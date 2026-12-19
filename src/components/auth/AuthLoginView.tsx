import React, { useEffect, useState } from 'react';
import {
  UserProfile,
  AutoApprovalSettings,
  TeachingSubject,
  TEACHING_SUBJECTS,
  PasswordResetRequest,
} from '../../types/math';
import {
  dbRegisterUser,
  dbLoginWithCredentials,
  dbAuthenticateWithGoogle,
  dbRequestPasswordReset,
  dbFetchPasswordResetStatus,
  dbConfirmPasswordReset,
} from '../../services/dbSyncService';
import {
  signInWithGooglePopup,
  startGoogleRedirectSignIn,
  consumeGoogleRedirectResult,
  mapFirebaseGoogleAuthError,
  isFirebasePopupBlockedError,
  isFirebaseUnauthorizedDomainError,
  isRunningInIframe,
  resolvedFirebaseProjectId,
  firebaseAuthorizedDomainsConsoleUrl,
  type GooglePopupAuthResult,
} from '../../lib/firebase';
import { UserGuideModal } from '../common/UserGuideModal';
import { AuthHeroVisualModel } from './AuthHeroVisualModel';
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
  KeyRound,
  RefreshCw,
  Clock,
  ArrowLeft,
  Copy,
  Check,
  ExternalLink,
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
  const [forgotStep, setForgotStep] = useState<'request' | 'verify' | 'admin_notice' | 'success'>('request');
  const [forgotIdentifier, setForgotIdentifier] = useState<string>('');
  const [forgotNote, setForgotNote] = useState<string>('');
  const [forgotActiveRequest, setForgotActiveRequest] = useState<PasswordResetRequest | null>(null);
  const [forgotOtp, setForgotOtp] = useState<string>('');
  const [forgotNewPassword, setForgotNewPassword] = useState<string>('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState<string>('');
  const [showForgotNewPassword, setShowForgotNewPassword] = useState<boolean>(false);
  const [forgotLoading, setForgotLoading] = useState<boolean>(false);
  const [forgotConfirmLoading, setForgotConfirmLoading] = useState<boolean>(false);
  const [forgotCheckingStatus, setForgotCheckingStatus] = useState<boolean>(false);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotSuccessIdentifier, setForgotSuccessIdentifier] = useState<string>('');
  const [showGuideModal, setShowGuideModal] = useState<boolean>(false);

  // Google Sign-Up / Sign-In state
  const [isGoogleLoading, setIsGoogleLoading] = useState<boolean>(false);
  const [unauthorizedDomainHost, setUnauthorizedDomainHost] = useState<string | null>(null);
  const [popupBlockedHelp, setPopupBlockedHelp] = useState<boolean>(false);
  const [copiedDomain, setCopiedDomain] = useState<boolean>(false);
  const [googlePendingData, setGooglePendingData] = useState<{
    idToken: string;
    email: string;
    name: string;
    avatar: string;
  } | null>(null);
  const [googleRegRole, setGoogleRegRole] = useState<'student' | 'teacher'>('student');
  const [googleRegCustomId, setGoogleRegCustomId] = useState<string>('');
  const [googleRegName, setGoogleRegName] = useState<string>('');
  const [googleRegGrade, setGoogleRegGrade] = useState<10 | 11 | 12>(12);
  const [googleRegSubject, setGoogleRegSubject] = useState<TeachingSubject>('Toán Học');
  const [googleRegSchool, setGoogleRegSchool] = useState<string>('Toán Học LIKI');
  const [googleRegError, setGoogleRegError] = useState<string | null>(null);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState<boolean>(false);

  const handleCopyUnauthorizedHost = async () => {
    if (!unauthorizedDomainHost || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(unauthorizedDomainHost);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2000);
    } catch {}
  };

  const resetForgotModalState = (prefillIden = '') => {
    setForgotStep('request');
    setForgotIdentifier(prefillIden);
    setForgotNote('');
    setForgotActiveRequest(null);
    setForgotOtp('');
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setShowForgotNewPassword(false);
    setForgotLoading(false);
    setForgotConfirmLoading(false);
    setForgotCheckingStatus(false);
    setForgotError(null);
    setForgotSuccessIdentifier('');
  };

  const handleOpenForgotModal = () => {
    resetForgotModalState(loginIdentifier.trim());
    setShowForgotModal(true);
  };

  const handleRefreshForgotStatus = async (silent = false) => {
    const iden = forgotIdentifier.trim();
    if (!iden) return;
    if (!silent) setForgotCheckingStatus(true);
    try {
      const res = await dbFetchPasswordResetStatus(iden);
      if (res.success && res.request) {
        setForgotActiveRequest(res.request);
      }
    } finally {
      if (!silent) setForgotCheckingStatus(false);
    }
  };

  useEffect(() => {
    if (!showForgotModal || forgotStep !== 'verify') return;
    const iden = forgotIdentifier.trim();
    if (!iden) return;
    const status = forgotActiveRequest?.status;
    if (status && status !== 'pending' && status !== 'otp_issued') return;
    const timer = setInterval(() => {
      void handleRefreshForgotStatus(true);
    }, 4000);
    return () => clearInterval(timer);
  }, [showForgotModal, forgotStep, forgotIdentifier, forgotActiveRequest?.status]);

  const handleForgotRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    const iden = forgotIdentifier.trim();
    if (!iden) {
      setForgotError('Vui lòng nhập Email hoặc Mã ID tài khoản của bạn!');
      return;
    }
    setForgotLoading(true);
    try {
      const res = await dbRequestPasswordReset(iden, forgotNote.trim());
      if (!res.success) {
        if (res.reason === 'ADMIN_PROTECTED') {
          setForgotStep('admin_notice');
          return;
        }
        setForgotError(res.error || 'Không thể gửi yêu cầu khôi phục mật khẩu!');
        return;
      }
      if (res.request) {
        setForgotActiveRequest(res.request);
      }
      setForgotStep('verify');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleForgotConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    const iden = forgotIdentifier.trim();
    const cleanOtp = forgotOtp.trim().replace(/\s+/g, '');
    const cleanPass = forgotNewPassword.trim();
    const cleanConfirm = forgotConfirmPassword.trim();

    if (!iden) {
      setForgotError('Vui lòng nhập Email hoặc Mã ID tài khoản!');
      return;
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      setForgotError('Mã xác nhận OTP phải gồm đúng 6 chữ số do Admin cấp!');
      return;
    }
    if (cleanPass.length < 8) {
      setForgotError('Mật khẩu mới phải có tối thiểu 8 ký tự!');
      return;
    }
    if (cleanPass !== cleanConfirm) {
      setForgotError('Mật khẩu xác nhận không khớp!');
      return;
    }

    setForgotConfirmLoading(true);
    try {
      const res = await dbConfirmPasswordReset(iden, cleanOtp, cleanPass);
      if (!res.success) {
        setForgotError(res.error || 'Không thể đặt lại mật khẩu!');
        await handleRefreshForgotStatus(true);
        return;
      }
      setForgotSuccessIdentifier(res.identifier || iden);
      setForgotStep('success');
    } finally {
      setForgotConfirmLoading(false);
    }
  };

  // Handle Login (Xác thực mật khẩu an toàn qua Server scrypt)
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setRegPendingNotice(null);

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

      // Không phát sự kiện thông báo cục bộ khi chưa đăng nhập để tránh rò rỉ thông báo Admin sang phiên người dùng mới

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

  const buildSuggestedGoogleId = (email: string, role: 'student' | 'teacher') => {
    const prefix = role === 'teacher' ? 'gv' : 'hs';
    const localSlug = (email.split('@')[0] || 'user')
      .replace(/[^a-z0-9_.-]/gi, '')
      .slice(0, 12)
      .toLowerCase();
    return `${prefix}_${localSlug || 'user'}_${Math.random().toString(36).slice(2, 6)}`;
  };

  const processGoogleAuthResult = async (
    googleRes: GooglePopupAuthResult,
    source: 'login' | 'register'
  ) => {
    if (!googleRes.idToken || !googleRes.email) {
      const msg = 'Không lấy được thông tin Email từ tài khoản Google. Vui lòng thử lại!';
      if (source === 'login') setLoginError(msg);
      else setRegError(msg);
      return;
    }

    const authRes = await dbAuthenticateWithGoogle({
      idToken: googleRes.idToken,
      completeRegistration: false,
    });

    if (!authRes.success) {
      const msg = authRes.error || 'Không thể xác thực tài khoản Google!';
      if (source === 'login') setLoginError(msg);
      else setRegError(msg);
      return;
    }

    if (authRes.mode === 'login' && authRes.user) {
      onLoginSuccess(authRes.user, rememberMe);
      return;
    }

    if (authRes.mode === 'needs_profile' && authRes.googleProfile) {
      const initialRole = source === 'register' ? regRole : 'student';
      const emailVal = authRes.googleProfile.email || googleRes.email;
      const nameVal = authRes.googleProfile.name || googleRes.name || emailVal.split('@')[0];
      setGooglePendingData({
        idToken: googleRes.idToken,
        email: emailVal,
        name: nameVal,
        avatar: authRes.googleProfile.avatar || googleRes.avatar || '',
      });
      setGoogleRegRole(initialRole);
      setGoogleRegCustomId(buildSuggestedGoogleId(emailVal, initialRole));
      setGoogleRegName(nameVal);
      setGoogleRegGrade(source === 'register' ? regGrade : 12);
      setGoogleRegSubject(source === 'register' ? regSubject : 'Toán Học');
      setGoogleRegSchool(source === 'register' && regSchool.trim() ? regSchool.trim() : 'Toán Học LIKI');
      setGoogleRegError(null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const redirectOutcome = await consumeGoogleRedirectResult();
        if (cancelled || !redirectOutcome) return;
        setAuthMode(redirectOutcome.source);
        setIsGoogleLoading(true);
        setLoginError(null);
        setRegError(null);
        setPopupBlockedHelp(false);
        await processGoogleAuthResult(redirectOutcome.result, redirectOutcome.source);
      } catch (err: any) {
        if (cancelled) return;
        if (isFirebaseUnauthorizedDomainError(err)) {
          const host = typeof window !== 'undefined' ? window.location.hostname : '';
          setUnauthorizedDomainHost(host || 'domain-hien-tai');
        }
        if (isFirebasePopupBlockedError(err)) {
          setPopupBlockedHelp(true);
        }
        setLoginError(mapFirebaseGoogleAuthError(err));
      } finally {
        if (!cancelled) {
          setIsGoogleLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGoogleAuthClick = async (source: 'login' | 'register') => {
    // Gọi popup NGAY đầu click handler để trình duyệt giữ nguyên ngữ cảnh thao tác người dùng
    const popupPromise = signInWithGooglePopup();

    setLoginError(null);
    setRegError(null);
    setRegPendingNotice(null);
    setUnauthorizedDomainHost(null);
    setPopupBlockedHelp(false);
    setCopiedDomain(false);
    setIsGoogleLoading(true);

    try {
      const popupRes = await popupPromise;
      await processGoogleAuthResult(popupRes, source);
    } catch (err: any) {
      if (isFirebasePopupBlockedError(err)) {
        if (!isRunningInIframe()) {
          // Ngoài iframe (tab trình duyệt thường / di động): tự động chuyển sang đăng nhập redirect
          try {
            await startGoogleRedirectSignIn(source);
            return;
          } catch (redirectErr: any) {
            setPopupBlockedHelp(true);
            const fallbackMsg = mapFirebaseGoogleAuthError(redirectErr);
            if (source === 'login') setLoginError(fallbackMsg);
            else setRegError(fallbackMsg);
            return;
          }
        }
        // Trong iframe xem trước: Google chặn render trang đăng nhập bên trong iframe nên hướng dẫn mở tab mới
        setPopupBlockedHelp(true);
      }
      if (isFirebaseUnauthorizedDomainError(err)) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setUnauthorizedDomainHost(host || 'domain-hien-tai');
      }
      const friendlyMsg = mapFirebaseGoogleAuthError(err);
      if (source === 'login') setLoginError(friendlyMsg);
      else setRegError(friendlyMsg);
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleFallbackRedirectClick = async (source: 'login' | 'register') => {
    setLoginError(null);
    setRegError(null);
    setPopupBlockedHelp(false);
    setIsGoogleLoading(true);
    try {
      await startGoogleRedirectSignIn(source);
    } catch (err: any) {
      setIsGoogleLoading(false);
      setPopupBlockedHelp(true);
      const friendlyMsg = mapFirebaseGoogleAuthError(err);
      if (source === 'login') setLoginError(friendlyMsg);
      else setRegError(friendlyMsg);
    }
  };

  const handleGoogleCompleteRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googlePendingData) return;
    setGoogleRegError(null);

    const trimmedId = googleRegCustomId.trim().toLowerCase();
    if (!trimmedId) {
      setGoogleRegError('Vui lòng nhập Mã ID tài khoản!');
      return;
    }
    if (/\s/.test(trimmedId) || !/^[a-z0-9_.-]{3,40}$/.test(trimmedId)) {
      setGoogleRegError('Mã ID chỉ gồm 3–40 ký tự chữ thường, số, dấu (_), (.) hoặc (-), không chứa khoảng trắng!');
      return;
    }
    if (allUsers.some((u) => (u.id || '').trim().toLowerCase() === trimmedId)) {
      setGoogleRegError('Mã ID này đã tồn tại trên hệ thống! Vui lòng chọn ID khác.');
      return;
    }
    if (!googleRegName.trim()) {
      setGoogleRegError('Vui lòng nhập họ và tên của bạn!');
      return;
    }

    setIsGoogleSubmitting(true);
    try {
      const res = await dbAuthenticateWithGoogle({
        idToken: googlePendingData.idToken,
        completeRegistration: true,
        role: googleRegRole,
        grade: googleRegGrade,
        subject: googleRegRole === 'teacher' ? googleRegSubject : undefined,
        schoolName: googleRegSchool.trim() || 'Toán Học LIKI',
        name: googleRegName.trim(),
        customId: trimmedId,
      });

      if (!res.success || !res.user) {
        setGoogleRegError(res.error || 'Không thể hoàn tất đăng ký bằng Google!');
        return;
      }

      onRegisterUser(res.user);
      setGooglePendingData(null);
      setPendingModalUser(res.user);
    } catch {
      setGoogleRegError('Không thể kết nối máy chủ lúc này. Vui lòng thử lại!');
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-slate-100 flex flex-col justify-between selection:bg-blue-600 selection:text-white relative overflow-hidden font-sans">
      {/* Decorative animated STEM visual backdrop (Geometry 3D, Waves & Atomic Orbits) */}
      <AuthHeroVisualModel />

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
                    setUnauthorizedDomainHost(null);
                    setPopupBlockedHelp(false);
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
                    setRegPendingNotice(null);
                    setUnauthorizedDomainHost(null);
                    setPopupBlockedHelp(false);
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
                    <div className="p-3.5 rounded-2xl bg-rose-950/75 border border-rose-400/50 text-rose-100 text-xs font-semibold space-y-2.5 animate-in fade-in">
                      <div className="flex items-start gap-2">
                        <AlertCircle size={16} className="shrink-0 text-rose-400 mt-0.5" />
                        <span className="leading-relaxed">{loginError}</span>
                      </div>
                      {unauthorizedDomainHost && (
                        <div className="pt-2 border-t border-rose-400/25 space-y-2 text-[11px] font-medium text-slate-200">
                          <p className="text-amber-200 font-bold">Cách khắc phục (dành cho Quản trị viên triển khai):</p>
                          <ol className="list-decimal pl-4 space-y-1 text-slate-200 leading-relaxed">
                            <li>
                              Mở <strong>Firebase Console</strong> → Project{' '}
                              <code className="px-1.5 py-0.5 rounded bg-black/40 text-cyan-300 font-mono">
                                {resolvedFirebaseProjectId || 'Firebase'}
                              </code>
                            </li>
                            <li>
                              Vào <strong>Authentication → Settings → Authorized domains</strong> → nhấn{' '}
                              <strong>Add domain</strong>
                            </li>
                            <li>Dán tên miền này và lưu lại:</li>
                          </ol>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 px-2.5 py-1.5 rounded-xl bg-black/50 border border-white/15 font-mono text-cyan-300 truncate">
                              {unauthorizedDomainHost}
                            </code>
                            <button
                              type="button"
                              onClick={handleCopyUnauthorizedHost}
                              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              {copiedDomain ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                              <span>{copiedDomain ? 'Đã chép' : 'Sao chép'}</span>
                            </button>
                          </div>
                          <a
                            href={firebaseAuthorizedDomainsConsoleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 hover:underline font-bold"
                          >
                            <span>Mở Firebase Authorized Domains</span>
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      )}
                      {popupBlockedHelp && (
                        <div className="pt-2 border-t border-rose-400/25 space-y-2 text-[11px] font-medium text-slate-200">
                          <div className="flex flex-wrap items-center gap-2">
                            {typeof window !== 'undefined' && (
                              <a
                                href={window.location.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-bold transition-colors"
                              >
                                <ExternalLink size={12} />
                                <span>Mở tab mới để đăng nhập</span>
                              </a>
                            )}
                            {!isRunningInIframe() && (
                              <button
                                type="button"
                                onClick={() => handleFallbackRedirectClick('login')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold transition-colors cursor-pointer"
                              >
                                <ArrowRight size={12} />
                                <span>Đăng nhập chuyển hướng</span>
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            Hoặc nhấn biểu tượng <strong>chặn popup</strong> trên thanh địa chỉ trình duyệt → chọn <strong>Luôn cho phép</strong> rồi thử lại.
                          </p>
                        </div>
                      )}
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
                        onClick={handleOpenForgotModal}
                        className="text-[11px] text-cyan-400 hover:underline font-semibold cursor-pointer"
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
                    disabled={isLoading || isGoogleLoading}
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

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-white/15" />
                    <span className="mx-3 shrink-0 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Hoặc
                    </span>
                    <div className="flex-grow border-t border-white/15" />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleGoogleAuthClick('login')}
                    disabled={isLoading || isGoogleLoading}
                    className="w-full h-11 rounded-2xl bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs shadow-md flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {isGoogleLoading ? (
                      <span className="w-4 h-4 border-2 border-slate-300 border-t-blue-600 rounded-full animate-spin" />
                    ) : (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.13H1.04v3.14C3.05 21.18 7.21 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.03 14.04c-.25-.74-.39-1.53-.39-2.34s.14-1.6.39-2.34V6.22H1.04C.38 7.53 0 9.01 0 11.7s.38 4.17 1.04 5.48l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.5-3.5C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.82 1.04 6.22l3.99 3.14c.98-2.94 3.73-5.13 6.97-5.13Z"
                        />
                      </svg>
                    )}
                    <span>{isGoogleLoading ? 'Đang kết nối Google...' : 'Đăng nhập bằng Google'}</span>
                  </button>
                </form>
              )}

              {/* MODE 2: FORM ĐĂNG KÝ (GỬI YÊU CẦU ĐẾN ADMIN - TUYỆT ĐỐI KHÔNG CÓ ADMIN) */}
              {authMode === 'register' && (
                <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                  <div>
                    <h3 className="text-xl font-black text-white">Đăng ký tài khoản mới</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Đăng ký nhanh bằng Google hoặc điền biểu mẫu gửi tới Ban Quản Trị.
                    </p>
                  </div>

                  {/* Nút Đăng ký nhanh bằng Google */}
                  <button
                    type="button"
                    onClick={() => handleGoogleAuthClick('register')}
                    disabled={isRegistering || isGoogleLoading}
                    className="w-full h-11 rounded-2xl bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs shadow-md flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {isGoogleLoading ? (
                      <span className="w-4 h-4 border-2 border-slate-300 border-t-blue-600 rounded-full animate-spin" />
                    ) : (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.13H1.04v3.14C3.05 21.18 7.21 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.03 14.04c-.25-.74-.39-1.53-.39-2.34s.14-1.6.39-2.34V6.22H1.04C.38 7.53 0 9.01 0 11.7s.38 4.17 1.04 5.48l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.5-3.5C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.82 1.04 6.22l3.99 3.14c.98-2.94 3.73-5.13 6.97-5.13Z"
                        />
                      </svg>
                    )}
                    <span>{isGoogleLoading ? 'Đang kết nối Google...' : 'Đăng ký bằng Google'}</span>
                  </button>

                  <div className="relative flex items-center">
                    <div className="flex-grow border-t border-white/15" />
                    <span className="mx-3 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Hoặc điền biểu mẫu
                    </span>
                    <div className="flex-grow border-t border-white/15" />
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
                            ? 'bg-sky-600/30 border-sky-400 text-sky-200 shadow-xs'
                            : 'bg-black/30 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        <GraduationCap size={14} className={regRole === 'teacher' ? 'text-sky-400' : ''} />
                        <span>Giáo Viên</span>
                      </button>
                    </div>
                  </div>

                  {regError && (
                    <div className="p-3.5 rounded-2xl bg-rose-950/75 border border-rose-400/50 text-rose-100 text-xs font-semibold space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle size={15} className="shrink-0 text-rose-400 mt-0.5" />
                        <span className="leading-relaxed">{regError}</span>
                      </div>
                      {unauthorizedDomainHost && (
                        <div className="pt-2 border-t border-rose-400/25 space-y-2 text-[11px] font-medium text-slate-200">
                          <p className="text-amber-200 font-bold">Cách khắc phục (dành cho Quản trị viên triển khai):</p>
                          <ol className="list-decimal pl-4 space-y-1 text-slate-200 leading-relaxed">
                            <li>
                              Mở <strong>Firebase Console</strong> → Project{' '}
                              <code className="px-1.5 py-0.5 rounded bg-black/40 text-cyan-300 font-mono">
                                {resolvedFirebaseProjectId || 'Firebase'}
                              </code>
                            </li>
                            <li>
                              Vào <strong>Authentication → Settings → Authorized domains</strong> → nhấn{' '}
                              <strong>Add domain</strong>
                            </li>
                            <li>Dán tên miền này và lưu lại:</li>
                          </ol>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 px-2.5 py-1.5 rounded-xl bg-black/50 border border-white/15 font-mono text-cyan-300 truncate">
                              {unauthorizedDomainHost}
                            </code>
                            <button
                              type="button"
                              onClick={handleCopyUnauthorizedHost}
                              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              {copiedDomain ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                              <span>{copiedDomain ? 'Đã chép' : 'Sao chép'}</span>
                            </button>
                          </div>
                          <a
                            href={firebaseAuthorizedDomainsConsoleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 hover:underline font-bold"
                          >
                            <span>Mở Firebase Authorized Domains</span>
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      )}
                      {popupBlockedHelp && (
                        <div className="pt-2 border-t border-rose-400/25 space-y-2 text-[11px] font-medium text-slate-200">
                          <div className="flex flex-wrap items-center gap-2">
                            {typeof window !== 'undefined' && (
                              <a
                                href={window.location.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-bold transition-colors"
                              >
                                <ExternalLink size={12} />
                                <span>Mở tab mới để đăng ký</span>
                              </a>
                            )}
                            {!isRunningInIframe() && (
                              <button
                                type="button"
                                onClick={() => handleFallbackRedirectClick('register')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold transition-colors cursor-pointer"
                              >
                                <ArrowRight size={12} />
                                <span>Đăng ký chuyển hướng</span>
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            Hoặc nhấn biểu tượng <strong>chặn popup</strong> trên thanh địa chỉ trình duyệt → chọn <strong>Luôn cho phép</strong> rồi thử lại.
                          </p>
                        </div>
                      )}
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

      {/* MODAL: QUÊN MẬT KHẨU (GỬI YÊU CẦU + XÁC NHẬN OTP + ĐẶT LẠI MẬT KHẨU) */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-slate-900 border border-white/20 max-w-md w-full rounded-3xl p-6 space-y-4 shadow-2xl relative text-slate-100 max-h-[92vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                setShowForgotModal(false);
                resetForgotModalState();
              }}
              aria-label="Đóng hộp thoại khôi phục mật khẩu"
              className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-blue-500/20 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0">
                <KeyRound size={22} />
              </div>
              <div>
                <h3 className="text-lg font-black text-white leading-tight">Khôi Phục Mật Khẩu</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Xác thực tài khoản qua Quản trị viên và mã OTP 6 chữ số
                </p>
              </div>
            </div>

            {forgotError && (
              <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 text-rose-400 mt-0.5" />
                <span>{forgotError}</span>
              </div>
            )}

            {/* BƯỚC 1: NHẬP EMAIL/ID VÀ GỬI YÊU CẦU */}
            {forgotStep === 'request' && (
              <form onSubmit={handleForgotRequestSubmit} className="space-y-3.5">
                <p className="text-xs text-slate-300 leading-relaxed">
                  Nhập <strong>Email</strong> hoặc <strong>Mã ID</strong> tài khoản của bạn để gửi yêu cầu đặt lại mật khẩu tới Quản trị viên.
                </p>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300 block">
                    Email hoặc Mã ID tài khoản *
                  </label>
                  <div className="relative">
                    <Mail size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      required
                      value={forgotIdentifier}
                      onChange={(e) => {
                        setForgotIdentifier(e.target.value);
                        if (forgotError) setForgotError(null);
                      }}
                      placeholder="VD: hs_nbk hoặc email@thpt-nbk.edu.vn"
                      className="w-full h-11 pl-10 pr-3 rounded-2xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300 block">
                    Ghi chú xác minh cho Quản trị viên (tùy chọn)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={forgotNote}
                    onChange={(e) => setForgotNote(e.target.value)}
                    placeholder="VD: Em là Thảo My lớp 12A1, cần đổi mật khẩu gấp"
                    className="w-full h-10 px-3 rounded-2xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotModal(false);
                      resetForgotModalState();
                    }}
                    className="flex-1 py-2.5 rounded-xl border border-white/20 text-slate-300 font-bold text-xs hover:bg-white/5 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={forgotLoading}
                    className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:opacity-50 text-white font-extrabold text-xs shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {forgotLoading ? (
                      <>
                        <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Đang gửi...</span>
                      </>
                    ) : (
                      <>
                        <span>Gửi Yêu Cầu</span>
                        <ArrowRight size={14} />
                      </>
                    )}
                  </button>
                </div>

                <div className="pt-2 border-t border-white/10 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setForgotError(null);
                      setForgotStep('verify');
                      if (forgotIdentifier.trim()) {
                        void handleRefreshForgotStatus(true);
                      }
                    }}
                    className="text-[11px] font-bold text-cyan-400 hover:text-cyan-300 hover:underline cursor-pointer"
                  >
                    Tôi đã nhận được mã xác nhận (OTP 6 chữ số) →
                  </button>
                </div>
              </form>
            )}

            {/* THÔNG BÁO BẢO MẬT RIÊNG CHO TÀI KHOẢN ADMIN */}
            {forgotStep === 'admin_notice' && (
              <div className="space-y-3">
                <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-100 text-xs space-y-2 leading-relaxed">
                  <div className="font-extrabold flex items-center gap-1.5 text-amber-300">
                    <ShieldCheck size={16} />
                    <span>Tài khoản Quản trị viên được bảo vệ trên máy chủ</span>
                  </div>
                  <p className="text-[11px] text-slate-200">
                    Để đảm bảo an toàn hệ thống, mật khẩu Quản trị viên không đặt lại qua biểu mẫu công khai.
                  </p>
                  <p className="text-[11px] text-slate-300">
                    Vui lòng cập nhật biến môi trường <code className="px-1.5 py-0.5 rounded bg-black/40 text-cyan-300 font-mono">ADMIN_INITIAL_PASSWORD</code> trong mục <strong>Settings → Secrets</strong> rồi khởi động lại máy chủ.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setForgotError(null);
                    setForgotStep('request');
                  }}
                  className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft size={14} />
                  <span>Quay lại</span>
                </button>
              </div>
            )}

            {/* BƯỚC 2: THEO DÕI TRẠNG THÁI + NHẬP MÃ OTP 6 SỐ & MẬT KHẨU MỚI */}
            {forgotStep === 'verify' && (
              <div className="space-y-3.5">
                {forgotActiveRequest && (
                  <div
                    className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
                      forgotActiveRequest.status === 'otp_issued'
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-100'
                        : forgotActiveRequest.status === 'completed_by_admin'
                        ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-100'
                        : forgotActiveRequest.status === 'rejected' || forgotActiveRequest.status === 'locked'
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-100'
                        : 'bg-blue-500/15 border-blue-500/40 text-blue-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold flex items-center gap-1.5">
                        <Clock size={14} />
                        <span>
                          Mã theo dõi:{' '}
                          <code className="font-mono text-cyan-300">{forgotActiveRequest.requestCode}</code>
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRefreshForgotStatus(false)}
                        disabled={forgotCheckingStatus}
                        className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw size={11} className={forgotCheckingStatus ? 'animate-spin' : ''} />
                        <span>Làm mới</span>
                      </button>
                    </div>

                    <div className="text-[11px] text-slate-300 flex items-center justify-between gap-2 flex-wrap">
                      <span>
                        Tài khoản: <strong className="text-white">{forgotActiveRequest.userName}</strong>
                      </span>
                      {forgotActiveRequest.maskedEmail && (
                        <span className="font-mono text-slate-400">{forgotActiveRequest.maskedEmail}</span>
                      )}
                    </div>

                    {forgotActiveRequest.status === 'pending' && (
                      <p className="text-[11px] text-blue-200 leading-relaxed">
                        Yêu cầu đã được gửi tới Quản trị viên. Khi Admin cấp mã OTP 6 chữ số (hoặc đặt mật khẩu mới), hãy nhập vào biểu mẫu bên dưới.
                      </p>
                    )}

                    {forgotActiveRequest.status === 'otp_issued' && (
                      <p className="text-[11px] text-emerald-200 leading-relaxed font-semibold">
                        Admin đã cấp mã xác nhận OTP!
                        {forgotActiveRequest.otpExpiresAt &&
                          ` Hiệu lực đến ${new Date(forgotActiveRequest.otpExpiresAt).toLocaleTimeString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}.`}{' '}
                        Vui lòng nhập mã 6 chữ số và đặt mật khẩu mới bên dưới.
                      </p>
                    )}

                    {forgotActiveRequest.status === 'completed_by_admin' && (
                      <p className="text-[11px] text-cyan-200 leading-relaxed font-semibold">
                        Quản trị viên đã đặt lại mật khẩu mới trực tiếp cho tài khoản của bạn! Hãy nhận mật khẩu từ Quản trị viên và đăng nhập lại.
                      </p>
                    )}

                    {forgotActiveRequest.status === 'rejected' && (
                      <p className="text-[11px] text-rose-200 leading-relaxed">
                        Yêu cầu đã bị từ chối
                        {forgotActiveRequest.rejectedReason ? `: ${forgotActiveRequest.rejectedReason}` : '.'}
                      </p>
                    )}

                    {forgotActiveRequest.status === 'locked' && (
                      <p className="text-[11px] text-rose-200 leading-relaxed">
                        Mã OTP cũ đã bị khóa do nhập sai quá 5 lần. Vui lòng quay lại để gửi yêu cầu mới.
                      </p>
                    )}
                  </div>
                )}

                {forgotActiveRequest?.status === 'completed_by_admin' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setLoginIdentifier(forgotIdentifier.trim());
                      setLoginPassword('');
                      setAuthMode('login');
                      setShowForgotModal(false);
                      resetForgotModalState();
                    }}
                    className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-white font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Quay Lại Đăng Nhập Ngay</span>
                    <ArrowRight size={15} />
                  </button>
                ) : (
                  <form onSubmit={handleForgotConfirmSubmit} className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-300 block">
                        Email hoặc Mã ID tài khoản *
                      </label>
                      <input
                        type="text"
                        required
                        value={forgotIdentifier}
                        onChange={(e) => setForgotIdentifier(e.target.value)}
                        placeholder="VD: hs_nbk hoặc email@thpt-nbk.edu.vn"
                        className="w-full h-10 px-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-300 block">
                        Mã xác nhận OTP (6 chữ số từ Admin) *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={forgotOtp}
                        onChange={(e) => setForgotOtp(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                        placeholder="Nhập 6 chữ số (VD: 482915)"
                        className="w-full h-11 px-3 rounded-xl bg-black/40 border border-cyan-500/40 text-cyan-300 placeholder-slate-500 text-base font-mono font-black tracking-[0.35em] text-center focus:border-cyan-400 focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-300 block">
                          Mật khẩu mới (≥ 8 ký tự) *
                        </label>
                        <div className="relative">
                          <input
                            type={showForgotNewPassword ? 'text' : 'password'}
                            required
                            value={forgotNewPassword}
                            onChange={(e) => setForgotNewPassword(e.target.value)}
                            placeholder="Tối thiểu 8 ký tự"
                            className="w-full h-10 pl-3 pr-9 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowForgotNewPassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                          >
                            {showForgotNewPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-300 block">
                          Nhập lại mật khẩu *
                        </label>
                        <input
                          type={showForgotNewPassword ? 'text' : 'password'}
                          required
                          value={forgotConfirmPassword}
                          onChange={(e) => setForgotConfirmPassword(e.target.value)}
                          placeholder="Nhập lại mật khẩu..."
                          className="w-full h-10 px-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={forgotConfirmLoading}
                      className="w-full h-11 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:opacity-50 text-white font-extrabold text-xs shadow-lg flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {forgotConfirmLoading ? (
                        <>
                          <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          <span>Đang cập nhật mật khẩu...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={15} />
                          <span>Xác Nhận Đặt Lại Mật Khẩu</span>
                        </>
                      )}
                    </button>
                  </form>
                )}

                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setForgotError(null);
                      setForgotStep('request');
                    }}
                    className="text-[11px] font-semibold text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft size={12} />
                    <span>Gửi lại yêu cầu mới / Kiểm tra tài khoản khác</span>
                  </button>
                </div>
              </div>
            )}

            {/* BƯỚC 3: ĐẶT LẠI MẬT KHẨU THÀNH CÔNG */}
            {forgotStep === 'success' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-100 text-xs space-y-2">
                  <div className="font-extrabold flex items-center gap-2 text-emerald-300 text-sm">
                    <CheckCircle2 size={18} />
                    <span>Đặt lại mật khẩu thành công!</span>
                  </div>
                  <p className="text-[11px] text-slate-200 leading-relaxed">
                    Mật khẩu mới cho tài khoản{' '}
                    <strong className="font-mono text-cyan-300">{forgotSuccessIdentifier}</strong> đã được mã hóa an toàn và lưu trên hệ thống. Bạn có thể đăng nhập ngay bây giờ.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const targetIden = forgotSuccessIdentifier || forgotIdentifier.trim();
                    setAuthMode('login');
                    setLoginIdentifier(targetIden);
                    setLoginPassword('');
                    setLoginError(null);
                    setShowForgotModal(false);
                    resetForgotModalState();
                  }}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-white font-extrabold text-xs shadow-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Đăng Nhập Với Mật Khẩu Mới</span>
                  <ArrowRight size={15} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: HOÀN TẤT THÔNG TIN ĐĂNG KÝ BẰNG GOOGLE */}
      {googlePendingData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
          <div className="bg-slate-900 border border-cyan-500/40 max-w-md w-full rounded-3xl p-6 space-y-4 shadow-2xl relative text-slate-100 max-h-[92vh] overflow-y-auto animate-in zoom-in-95">
            <button
              type="button"
              onClick={() => {
                setGooglePendingData(null);
                setGoogleRegError(null);
              }}
              aria-label="Đóng hộp thoại đăng ký Google"
              className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-3 pr-6">
              {googlePendingData.avatar ? (
                <img
                  src={googlePendingData.avatar}
                  alt={googlePendingData.name}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-2xl object-cover border border-cyan-400/50 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-blue-500/20 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0">
                  <User size={22} />
                </div>
              )}
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-emerald-400">
                  <CheckCircle2 size={12} />
                  <span>Đã xác thực Google</span>
                </span>
                <h3 className="text-lg font-black text-white leading-tight">Hoàn Tất Hồ Sơ Đăng Ký</h3>
                <p className="text-xs text-cyan-300 font-mono truncate">{googlePendingData.email}</p>
              </div>
            </div>

            {googleRegError && (
              <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 text-rose-400 mt-0.5" />
                <span>{googleRegError}</span>
              </div>
            )}

            <form onSubmit={handleGoogleCompleteRegisterSubmit} className="space-y-3.5">
              {/* Vai trò đăng ký */}
              <div className="space-y-1.5 p-3 rounded-2xl bg-white/5 border border-white/10">
                <label className="text-[11px] font-bold text-slate-300 block">Vai trò đăng ký *</label>
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGoogleRegRole('student');
                      if (googleRegCustomId.startsWith('gv_')) {
                        setGoogleRegCustomId(`hs_${googleRegCustomId.slice(3)}`);
                      }
                    }}
                    className={`h-10 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      googleRegRole === 'student'
                        ? 'bg-blue-600/30 border-cyan-400 text-cyan-200'
                        : 'bg-black/30 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    <BookOpen size={14} className={googleRegRole === 'student' ? 'text-cyan-400' : ''} />
                    <span>Học Sinh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGoogleRegRole('teacher');
                      if (googleRegCustomId.startsWith('hs_')) {
                        setGoogleRegCustomId(`gv_${googleRegCustomId.slice(3)}`);
                      }
                    }}
                    className={`h-10 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      googleRegRole === 'teacher'
                        ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                        : 'bg-black/30 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    <GraduationCap size={14} className={googleRegRole === 'teacher' ? 'text-sky-400' : ''} />
                    <span>Giáo Viên</span>
                  </button>
                </div>
              </div>

              {/* Mã ID tài khoản */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-300">Mã ID tài khoản *</label>
                  <button
                    type="button"
                    onClick={() =>
                      setGoogleRegCustomId(buildSuggestedGoogleId(googlePendingData.email, googleRegRole))
                    }
                    className="text-[10px] text-cyan-400 hover:underline font-semibold cursor-pointer"
                  >
                    Tạo mã khác
                  </button>
                </div>
                <div className="relative">
                  <Hash size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={googleRegCustomId}
                    onChange={(e) => setGoogleRegCustomId(e.target.value)}
                    placeholder="VD: hs_my2026"
                    className="w-full h-10 pl-10 pr-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs font-mono focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Họ và tên */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-300">
                  Họ và tên {googleRegRole === 'teacher' ? 'giáo viên' : 'học sinh'} *
                </label>
                <div className="relative">
                  <User size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={googleRegName}
                    onChange={(e) => setGoogleRegName(e.target.value)}
                    placeholder="Nhập họ và tên hiển thị..."
                    className="w-full h-10 pl-10 pr-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Khối lớp (Học sinh) hoặc Môn dạy (Giáo viên) */}
              {googleRegRole === 'student' ? (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-5 space-y-1">
                    <label className="text-[11px] font-bold text-slate-300">Khối lớp</label>
                    <select
                      value={googleRegGrade}
                      onChange={(e) => setGoogleRegGrade(Number(e.target.value) as 10 | 11 | 12)}
                      className="w-full h-10 px-2.5 rounded-xl bg-slate-950 border border-white/20 text-white text-xs font-bold focus:border-cyan-400 focus:outline-none"
                    >
                      <option value={12}>Khối 12</option>
                      <option value={11}>Khối 11</option>
                      <option value={10}>Khối 10</option>
                    </select>
                  </div>
                  <div className="sm:col-span-7 space-y-1">
                    <label className="text-[11px] font-bold text-slate-300">Trường THPT</label>
                    <div className="relative">
                      <School size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={googleRegSchool}
                        onChange={(e) => setGoogleRegSchool(e.target.value)}
                        placeholder="Tên trường THPT..."
                        className="w-full h-10 pl-9 pr-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5 p-3 rounded-2xl bg-white/5 border border-white/10">
                    <label className="text-[11px] font-bold text-slate-300 block">
                      Môn giảng dạy * (Chọn 1 trong 3 môn)
                    </label>
                    <div className="grid grid-cols-3 gap-2 pt-0.5">
                      {TEACHING_SUBJECTS.map((subj) => {
                        const isSelected = googleRegSubject === subj;
                        return (
                          <button
                            key={subj}
                            type="button"
                            onClick={() => setGoogleRegSubject(subj)}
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
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300">Trường THPT</label>
                    <div className="relative">
                      <School size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={googleRegSchool}
                        onChange={(e) => setGoogleRegSchool(e.target.value)}
                        placeholder="Tên trường THPT..."
                        className="w-full h-10 pl-10 pr-3 rounded-xl bg-black/40 border border-white/20 text-white placeholder-slate-500 text-xs focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={isGoogleSubmitting}
                className="w-full h-11 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:opacity-50 text-white font-extrabold text-xs shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {isGoogleSubmitting ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Đang tạo tài khoản...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck size={16} />
                    <span>Hoàn Tất Đăng Ký Tài Khoản</span>
                  </>
                )}
              </button>
            </form>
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

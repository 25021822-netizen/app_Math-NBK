export type UserRole = 'student' | 'teacher' | 'admin';
export type AccountTier = 'free' | 'premium';

export type TeachingSubject = 'Toán Học' | 'Vật Lý' | 'Hóa Học';
export const TEACHING_SUBJECTS: TeachingSubject[] = ['Toán Học', 'Vật Lý', 'Hóa Học'];

export type GameSubject =
  | 'Toán Học'
  | 'Vật Lý'
  | 'Hóa Học'
  | 'Ngữ Văn'
  | 'Tiếng Anh'
  | 'Tiếng Trung'
  | 'Lịch Sử'
  | 'Địa Lý'
  | 'Sinh Học'
  | 'Pháp Luật';

export const GAME_SUBJECTS: GameSubject[] = [
  'Toán Học',
  'Vật Lý',
  'Hóa Học',
  'Ngữ Văn',
  'Tiếng Anh',
  'Tiếng Trung',
  'Lịch Sử',
  'Địa Lý',
  'Sinh Học',
  'Pháp Luật',
];

export const GAME_SUBJECT_SHORT_LABELS: Record<GameSubject, string> = {
  'Toán Học': 'Toán',
  'Vật Lý': 'Lý',
  'Hóa Học': 'Hóa',
  'Ngữ Văn': 'Văn',
  'Tiếng Anh': 'Anh',
  'Tiếng Trung': 'Trung',
  'Lịch Sử': 'Sử',
  'Địa Lý': 'Địa',
  'Sinh Học': 'Sinh',
  'Pháp Luật': 'Pháp Luật',
};

export function isLanguageGameSubject(subject?: GameSubject | string): boolean {
  const s = normalizeGameSubject(subject);
  return s === 'Tiếng Anh' || s === 'Tiếng Trung';
}

export const GRADE_SCOPED_GAME_SUBJECTS: GameSubject[] = [
  'Toán Học',
  'Vật Lý',
  'Hóa Học',
];

export function isGradeScopedGameSubject(subject?: GameSubject | string): boolean {
  const s = normalizeGameSubject(subject);
  return s === 'Toán Học' || s === 'Vật Lý' || s === 'Hóa Học';
}

export function normalizeGameSubject(raw?: unknown): GameSubject {
  const s = String(raw ?? '').trim();
  if ((GAME_SUBJECTS as string[]).includes(s)) return s as GameSubject;
  const lower = s.toLowerCase();
  if (lower.includes('vật lý') || lower.includes('vat ly') || lower === 'lý' || lower === 'ly') return 'Vật Lý';
  if (lower.includes('hóa') || lower.includes('hoa')) return 'Hóa Học';
  if (lower.includes('văn') || lower.includes('van')) return 'Ngữ Văn';
  if (lower.includes('anh') || lower.includes('english')) return 'Tiếng Anh';
  if (
    lower.includes('tiếng trung') ||
    lower.includes('tieng trung') ||
    lower.includes('trung') ||
    lower.includes('chinese') ||
    lower.includes('mandarin') ||
    lower.includes('hán ngữ') ||
    lower.includes('han ngu') ||
    lower.includes('hsk') ||
    lower.includes('中文')
  ) {
    return 'Tiếng Trung';
  }
  if (lower.includes('sử') || lower.includes('su') || lower.includes('history')) return 'Lịch Sử';
  if (lower.includes('địa') || lower.includes('dia')) return 'Địa Lý';
  if (lower.includes('sinh') || lower.includes('bio')) return 'Sinh Học';
  if (lower.includes('pháp luật') || lower.includes('phap luat') || lower.includes('gdkt') || lower.includes('gdcd')) return 'Pháp Luật';
  return 'Toán Học';
}

export function resolveTeacherSubject(role: UserRole, subject?: string): TeachingSubject | null {
  if (role !== 'teacher') return null;
  const normalized = (subject || '').trim().toLowerCase();
  if (normalized.includes('hóa') || normalized.includes('hoa')) return 'Hóa Học';
  if (normalized.includes('lý') || normalized.includes('ly')) return 'Vật Lý';
  return 'Toán Học';
}

export function getTeacherSubjectTab(subject?: string): 'geometry' | 'physics_sim' | 'chemistry_lab' {
  const resolved = resolveTeacherSubject('teacher', subject);
  if (resolved === 'Hóa Học') return 'chemistry_lab';
  if (resolved === 'Vật Lý') return 'physics_sim';
  return 'geometry';
}

export function canAccessSubjectTab(tab: string, role: UserRole, subject?: string): boolean {
  if (role !== 'teacher') return true;
  const teacherSubject = resolveTeacherSubject(role, subject);
  if (tab === 'geometry') {
    return teacherSubject === 'Toán Học';
  }
  if (tab === 'physics_sim') {
    return teacherSubject === 'Vật Lý';
  }
  if (tab === 'chemistry_lab') {
    return teacherSubject === 'Hóa Học';
  }
  return true;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  tier: AccountTier;
  xp: number;
  streakDays: number;
  lastActiveDate: string;
  dailyScanCount: number;
  maxDailyScans: number;
  grade: 10 | 11 | 12;
  avatar?: string;
  schoolName?: string;
  phone?: string;
  bio?: string;
  password?: string; // Chỉ dùng truyền tải khi tạo mới/đổi mật khẩu, không lưu plaintext
  passwordHash?: string; // Hàm băm scrypt có salt bảo mật
  hasPassword?: boolean; // Cờ cho biết tài khoản đã đặt mật khẩu
  status?: 'active' | 'pending_approval' | 'rejected'; // Trạng thái tài khoản (phê duyệt bởi admin)
  requestedAt?: string; // Thời gian gửi yêu cầu đăng ký
  rejectionReason?: string; // Lý do từ chối nếu có
  subject?: string; // Tổ chuyên môn hoặc bộ môn giảng dạy (Toán Học | Vật Lý | Hóa Học)
  authProvider?: 'local' | 'google' | 'local+google'; // Phương thức xác thực tài khoản
  googleUid?: string; // Firebase Auth UID liên kết Google
}

export interface AutoApprovalSettings {
  enabled: boolean;
  autoApproveStudents: boolean;
  autoApproveTeachers: boolean;
  defaultTier: AccountTier;
  notifyAdminOnAutoApproval?: boolean;
}

export type PasswordResetRequestStatus =
  | 'pending'
  | 'otp_issued'
  | 'completed'
  | 'completed_by_admin'
  | 'rejected'
  | 'locked';

export interface PasswordResetRequest {
  id: string;
  requestCode: string;
  userId: string;
  userName: string;
  userEmail: string;
  maskedEmail?: string;
  userRole: 'student' | 'teacher';
  userGrade?: number;
  verificationNote?: string;
  status: PasswordResetRequestStatus;
  requestedAt: string;
  otpIssuedAt?: string;
  otpExpiresAt?: string;
  completedAt?: string;
  rejectedReason?: string;
  attempts?: number;
}

export type MathTopic = 
  | 'algebra' 
  | 'geometry_plane' 
  | 'geometry_spatial' 
  | 'trigonometry' 
  | 'calculus' 
  | 'arithmetic_probability';

export interface SkillNode {
  id: string;
  grade: 10 | 11 | 12;
  topic: MathTopic;
  title: string;
  description: string;
  level: number;
  totalSteps: number;
  completedSteps: number;
  isLocked: boolean;
  xpReward: number;
  prerequisiteId?: string;
  coordinates: { x: number; y: number };
}

export type ExamPartType = 
  | 'part_1_mcq' 
  | 'part_2_true_false' 
  | 'part_3_short_answer'
  | 'part_4_essay';

export type QuestionDifficulty = 'nb' | 'th' | 'vd' | 'vdc';

export interface InteractiveEmbedConfig {
  kind: 'geometry3d' | 'physics' | 'chemistry';
  moduleId: string;
  label?: string;
}

export interface QuestionPart1MCQ {
  id: string;
  part: 'part_1_mcq';
  questionNumber: number;
  prompt: string;
  latex?: string;
  options: {
    key: 'A' | 'B' | 'C' | 'D';
    text: string;
    latex?: string;
    imageUrl?: string; // Ảnh cắt riêng của phương án A, B, C, D
  }[];
  correctAnswer: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  points: number;
  imageAttachment?: string; // Dán/cắt file ảnh minh họa hoặc đề bài
  pdfAttachmentName?: string; // Tên file tài liệu / hình vẽ đính kèm
  pdfAttachmentUrl?: string;
  optionsAttachmentUrl?: string; // Ảnh cắt khối 4 đáp án A, B, C, D
  topic?: string;
  difficulty?: QuestionDifficulty;
  grade?: 10 | 11 | 12;
  interactiveEmbed?: InteractiveEmbedConfig;
}

export interface QuestionPart2TrueFalseItem {
  id: string;
  subKey: 'a' | 'b' | 'c' | 'd';
  text: string;
  latex?: string;
  isCorrect: boolean; // Giá trị chân lý đúng của mệnh đề
  imageUrl?: string; // Ảnh cắt riêng của từng mệnh đề a, b, c, d
}

export interface QuestionPart2TrueFalse {
  id: string;
  part: 'part_2_true_false';
  questionNumber: number;
  prompt: string;
  latex?: string;
  items: QuestionPart2TrueFalseItem[]; // 4 ý độc lập a, b, c, d
  explanation: string;
  points: number; // Tối đa 1.0 điểm theo quy tắc lũy tiến 0.1 -> 0.25 -> 0.5 -> 1.0
  imageAttachment?: string;
  pdfAttachmentName?: string;
  pdfAttachmentUrl?: string;
  optionsAttachmentUrl?: string; // Ảnh cắt khối 4 ý a, b, c, d
  topic?: string;
  difficulty?: QuestionDifficulty;
  grade?: 10 | 11 | 12;
  interactiveEmbed?: InteractiveEmbedConfig;
}

export interface QuestionPart3ShortAnswer {
  id: string;
  part: 'part_3_short_answer';
  questionNumber: number;
  prompt: string;
  latex?: string;
  correctAnswer: string; // Tối đa 4 ký tự/chữ số, hỗ trợ -, ,, /
  explanation: string;
  points: number;
  imageAttachment?: string;
  pdfAttachmentName?: string;
  pdfAttachmentUrl?: string;
  optionsAttachmentUrl?: string; // Ảnh cắt vùng đáp số / lời giải
  topic?: string;
  difficulty?: QuestionDifficulty;
  grade?: 10 | 11 | 12;
  interactiveEmbed?: InteractiveEmbedConfig;
}

export interface QuestionPart4Essay {
  id: string;
  part: 'part_4_essay';
  questionNumber: number;
  prompt: string;
  latex?: string;
  sampleAnswer?: string; // Đáp án gợi ý / Hướng dẫn chấm tự luận
  explanation: string;
  points: number;
  imageAttachment?: string;
  pdfAttachmentName?: string;
  pdfAttachmentUrl?: string;
  optionsAttachmentUrl?: string;
  topic?: string;
  difficulty?: QuestionDifficulty;
  grade?: 10 | 11 | 12;
  interactiveEmbed?: InteractiveEmbedConfig;
}

export type Question = 
  | QuestionPart1MCQ 
  | QuestionPart2TrueFalse 
  | QuestionPart3ShortAnswer
  | QuestionPart4Essay;

export type ExamGrade = 10 | 11 | 12 | 'tong_hop';

export function normalizeExamGrade(grade: unknown): ExamGrade {
  const raw = String(grade ?? '').trim().toLowerCase();
  if (raw === 'tong_hop' || raw === 'tonghop' || raw === 'combined' || raw === '0' || raw === 'tổng hợp') {
    return 'tong_hop';
  }
  const num = Number(grade);
  if (num === 10) return 10;
  if (num === 11) return 11;
  return 12;
}

export function parseExamGradeInput(value: string | number): ExamGrade {
  return normalizeExamGrade(value);
}

export function formatExamGradeLabel(grade: unknown, variant: 'short' | 'full' = 'short'): string {
  const normalized = normalizeExamGrade(grade);
  if (normalized === 'tong_hop') {
    return variant === 'full' ? 'Kho đề tổng hợp' : 'Tổng hợp';
  }
  return variant === 'full' ? `Lớp ${normalized}` : `Khối ${normalized}`;
}

export interface QuestionBankItem {
  id: string;
  grade: ExamGrade;
  subject?: string;
  topic: string;
  difficulty: QuestionDifficulty;
  createdById: string;
  createdByName: string;
  createdAt: string;
  sourceExamTitle?: string;
  question: Question;
}

export type ScoreVisibilityMode = 'immediate' | 'after_close' | 'hidden';

export type ExamQuestionDisplayMode = 'all' | 'one_by_one';

export interface Exam {
  id: string;
  title: string;
  grade: ExamGrade;
  year: number;
  durationMinutes: number;
  totalPoints: number;
  status: 'draft' | 'approved' | 'archived';
  createdBy: string;
  teacherId?: string;
  createdById?: string;
  createdByEmail?: string;
  createdAt: string;
  questions: Question[];
  // Tính năng mới cho giáo viên
  maxAttempts?: number; // Giới hạn số lượt làm bài (1, 2, 3... hoặc 0/undefined là không giới hạn)
  openTime?: string; // Thời gian mở đề thi (YYYY-MM-DDTHH:mm)
  closeTime?: string; // Thời gian đóng đề thi (YYYY-MM-DDTHH:mm)
  distributionType?: 'classroom' | 'repository' | 'both'; // Giao cho nhóm lớp hoặc đưa vào kho tổng hợp
  targetClassIds?: string[]; // Danh sách nhóm lớp được giao đề
  allowViewAnswersAfterSubmit?: boolean; // Bật/tắt cho phép xem đáp án & lời giải chi tiết khi làm xong
  scoreVisibility?: ScoreVisibilityMode; // Cho biết điểm ngay ('immediate'), sau khi đóng/công bố ('after_close'), hoặc không cho biết điểm ('hidden')
  questionDisplayMode?: ExamQuestionDisplayMode; // Cách hiển thị đề cho học sinh: toàn bộ danh sách ('all') hoặc từng câu một kiểu phòng Live ('one_by_one')
  enableScreenMonitoring?: boolean; // Bật/tắt ô kiểm soát màn hình: bắt buộc toàn màn hình, cấm chuyển tab, ghi nhật ký rời màn hình
  maxInfractions?: number; // Số lần vi phạm tối đa trước khi tự động nộp bài (mặc định: 3)
  variantCode?: string; // Mã đề khi trộn đề (VD: '101', '102')
  parentExamId?: string; // ID đề gốc tạo nên mã đề này
  isPracticeWrongBank?: boolean; // Đề tự luyện tạo từ kho câu sai
}

export function canStudentViewExamScore(exam?: Exam | null, nowMs: number = Date.now()): boolean {
  if (!exam) return true;
  const mode: ScoreVisibilityMode = exam.scoreVisibility || 'immediate';
  if (mode === 'hidden') return false;
  if (mode === 'after_close') {
    if (!exam.closeTime) return false;
    const closeMs = new Date(exam.closeTime).getTime();
    return Number.isFinite(closeMs) && nowMs >= closeMs;
  }
  return true;
}

export function getExamScoreVisibilityLabel(mode?: ScoreVisibilityMode): string {
  if (mode === 'hidden') return 'Không cho biết điểm';
  if (mode === 'after_close') return 'Biết điểm sau';
  return 'Biết điểm ngay';
}

export function getExamQuestionDisplayModeLabel(mode?: ExamQuestionDisplayMode): string {
  return mode === 'one_by_one' ? 'Hiện từng câu một' : 'Hiện toàn bộ đề';
}

export function isPracticeWrongBankSubmission(
  sub?: Pick<StudentExamSubmission, 'examId' | 'isPracticeWrongBank'> | null,
  exam?: Pick<Exam, 'isPracticeWrongBank'> | null
): boolean {
  if (exam?.isPracticeWrongBank) return true;
  if (!sub) return false;
  return Boolean(
    sub.isPracticeWrongBank ||
      (typeof sub.examId === 'string' && sub.examId.startsWith('exam_wrong_practice_'))
  );
}

export function compareExamsByTitle(
  a: Pick<Exam, 'title' | 'createdAt' | 'id'> | null | undefined,
  b: Pick<Exam, 'title' | 'createdAt' | 'id'> | null | undefined
): number {
  const titleA = (a?.title || '').trim();
  const titleB = (b?.title || '').trim();
  const cmp = titleA.localeCompare(titleB, 'vi', { numeric: true, sensitivity: 'base' });
  if (cmp !== 0) return cmp;
  return new Date(a?.createdAt || 0).getTime() - new Date(b?.createdAt || 0).getTime();
}

export function sortExamsByTitle(list: Exam[]): Exam[] {
  return [...list].sort(compareExamsByTitle);
}

export interface ExamAttempt {
  id: string;
  examId: string;
  studentId: string;
  startTime: string;
  endTime?: string;
  answers: Record<string, any>;
  score?: number;
  partScores?: {
    part1: number;
    part2: number;
    part3: number;
    part4: number;
  };
  infractionCount: number;
  isDisqualified: boolean;
  status: 'in_progress' | 'submitted' | 'disqualified';
}

export interface CheatLog {
  id: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentName: string;
  timestamp: string;
  infractionNumber: number;
  event: 'app_state_blur' | 'visibility_hidden' | 'window_unfocus' | 'screen_capture';
  reason: string;
  actionTaken: 'warning_1' | 'warning_2' | 'auto_submitted_disqualified';
}

export interface ClassroomRankingConfig {
  pointsPerExam: number;
  pointsPerLesson: number;
  examScoreBonusMax?: number;
}

export interface ClassroomBonusPointLog {
  id: string;
  studentId: string;
  studentName: string;
  delta: number;
  note?: string;
  awardedBy: string;
  createdAt: string;
}

export interface Classroom {
  id: string;
  name: string;
  code: string;
  grade: 10 | 11 | 12;
  teacherId: string;
  teacherName: string;
  studentIds: string[];
  pendingStudentIds?: string[]; // Học sinh đang chờ giáo viên duyệt vào lớp
  requiresApproval?: boolean; // Chế độ duyệt thành viên
  visibility?: 'public' | 'private'; // 'public': Nhóm lớp công khai, 'private': Nhóm lớp cá nhân (chỉ thành viên trong nhóm mới nhìn thấy)
  assignedExamIds: string[];
  rankingConfig?: ClassroomRankingConfig;
  bonusPointsByStudent?: Record<string, number>;
  bonusPointLogs?: ClassroomBonusPointLog[];
  rankingUpdatedAt?: string;
  chapterOrder?: string[]; // Thứ tự sắp xếp các chương học thủ công do giáo viên thiết lập
  createdAt: string;
  description?: string;
}

export interface ClassroomLesson {
  id: string;
  classId: string;
  title: string;
  chapter: string; // Chuyên đề / Chương bài học
  description: string;
  theoryContent: string; // 1. Ô Bài học: Nội dung lý thuyết & trọng tâm kiến thức
  practiceContent?: string; // 2. Ô Luyện tập / Bài tập về nhà: Nội dung câu hỏi và bài tập rèn luyện
  exercisesContent?: string; // Tương thích ngược
  content?: string; // Tương thích ngược
  teacherName: string;
  createdAt: string;
  publishedAt?: string; // Dấu thời gian ISO đầy đủ khi giáo viên đăng bài
  updatedAt?: string; // Thời gian cập nhật / chỉnh sửa gần nhất
  sortOrder?: number; // Thứ tự sắp xếp bài học thủ công trong chương do giáo viên thiết lập
  externalLink?: string; // Gắn link tài liệu trực tuyến (Google Drive, Youtube...)
  pdfAttachment?: {
    // File PDF gắn cho ô bài học (lý thuyết & bài giảng)
    fileName: string;
    fileSize: string; // Dung lượng (tối đa khoảng 10MB)
    fileData?: string; // Dữ liệu file PDF Data URL
    fileUrl?: string; // URL tải / xem file trực tiếp từ máy chủ
  };
  practicePdfAttachment?: {
    // File PDF gắn cho ô luyện tập
    fileName: string;
    fileSize: string; // Dung lượng (tối đa khoảng 10MB)
    fileData?: string; // Dữ liệu file PDF Data URL
    fileUrl?: string; // URL tải / xem file trực tiếp từ máy chủ
  };
  attachments?: {
    name: string;
    type: 'pdf' | 'image' | 'link';
    url: string;
    size?: string;
  }[];
  exercisesCount?: number; // Số câu luyện tập
  attachedExamIds?: string[]; // Danh sách ID đề thi từ Kho Đề gắn trực tiếp vào bài học / Ô bài tập về nhà
  completedStudentIds?: string[];
  interactiveEmbed?: InteractiveEmbedConfig;
}

export interface EssayQuestionGrade {
  score: number;
  feedback?: string;
  gradedAt?: string;
  gradedBy?: string;
}

export interface StudentExamSubmission {
  id: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  classId: string;
  submittedAt: string;
  score: number;
  partScores: {
    part1: number;
    part2: number;
    part3: number;
    part4?: number;
  };
  answers: Record<string, any>;
  essayGrades?: Record<string, EssayQuestionGrade>;
  infractionCount: number;
  isDisqualified: boolean;
  timeSpentSeconds: number;
  isPracticeWrongBank?: boolean;
}

// ==========================================
// CHAT TRONG NHÓM LỚP (GỬI ẢNH & TAG TÊN)
// ==========================================
export interface ChatMention {
  userId: string;
  userName: string;
}

export interface ChatReaction {
  emoji: string;
  count: number;
  userIds: string[];
}

export interface ClassroomChatMessage {
  id: string;
  classId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  senderAvatar?: string;
  content: string;
  imageUrl?: string;
  mentions?: ChatMention[];
  reactions?: ChatReaction[];
  timestamp: string;
}

// ==========================================
// HỆ THỐNG KẾT BẠN QUA ID
// (GV - GV, HS - HS, GV - HS)
// ==========================================
export interface FriendRequest {
  id: string;
  fromUserId: string;
  fromUserName: string;
  fromUserRole: UserRole;
  fromUserEmail: string;
  fromUserAvatar?: string;
  toUserId: string;
  toUserName?: string;
  timestamp: string;
  status: 'pending' | 'accepted' | 'declined';
}

export interface FriendRelation {
  id: string;
  userId1: string;
  userId2: string;
  friendedAt: string;
}

export type BroadcastTargetAudience = 'all' | 'teacher' | 'student';

export type BroadcastCategory = 'general' | 'exam' | 'urgent' | 'maintenance' | 'event';

export interface AdminBroadcastMessage {
  id: string;
  title: string;
  content: string;
  senderId: string;
  senderName: string;
  priority?: 'normal' | 'important';
  category?: BroadcastCategory;
  targetAudience?: BroadcastTargetAudience;
  isPinned?: boolean;
  pinnedAt?: string;
  createdAt: string;
  deletedByUserIds: string[];
}

export function resolveBroadcastCategory(
  broadcast?: Pick<AdminBroadcastMessage, 'category' | 'priority'> | null
): BroadcastCategory {
  if (
    broadcast?.category === 'general' ||
    broadcast?.category === 'exam' ||
    broadcast?.category === 'urgent' ||
    broadcast?.category === 'maintenance' ||
    broadcast?.category === 'event'
  ) {
    return broadcast.category;
  }
  if (broadcast?.priority === 'important') {
    return 'urgent';
  }
  return 'general';
}

export const BROADCAST_CATEGORY_META: Record<
  BroadcastCategory,
  {
    label: string;
    shortLabel: string;
    cardBg: string;
    cardBorder: string;
    badgeClass: string;
    textClass: string;
    selectActiveClass: string;
    iconBgActiveClass: string;
  }
> = {
  general: {
    label: 'Thông báo chung',
    shortLabel: 'Chung',
    cardBg: 'bg-blue-50/70',
    cardBorder: 'border-blue-200',
    badgeClass: 'bg-blue-600 text-white',
    textClass: 'text-blue-700',
    selectActiveClass: 'bg-blue-50 border-blue-500 text-blue-900 ring-2 ring-blue-100',
    iconBgActiveClass: 'bg-blue-600 text-white',
  },
  exam: {
    label: 'Lịch thi & Kiểm tra',
    shortLabel: 'Lịch thi',
    cardBg: 'bg-sky-50/70',
    cardBorder: 'border-sky-200',
    badgeClass: 'bg-sky-600 text-white',
    textClass: 'text-sky-700',
    selectActiveClass: 'bg-sky-50 border-sky-500 text-sky-900 ring-2 ring-sky-100',
    iconBgActiveClass: 'bg-sky-600 text-white',
  },
  urgent: {
    label: 'Khẩn cấp / Quan trọng',
    shortLabel: 'Khẩn cấp',
    cardBg: 'bg-rose-50/80',
    cardBorder: 'border-rose-200',
    badgeClass: 'bg-rose-600 text-white',
    textClass: 'text-rose-700',
    selectActiveClass: 'bg-rose-50 border-rose-500 text-rose-900 ring-2 ring-rose-100',
    iconBgActiveClass: 'bg-rose-600 text-white',
  },
  maintenance: {
    label: 'Bảo trì & Hệ thống',
    shortLabel: 'Hệ thống',
    cardBg: 'bg-amber-50/80',
    cardBorder: 'border-amber-200',
    badgeClass: 'bg-amber-600 text-white',
    textClass: 'text-amber-800',
    selectActiveClass: 'bg-amber-50 border-amber-500 text-amber-900 ring-2 ring-amber-100',
    iconBgActiveClass: 'bg-amber-600 text-white',
  },
  event: {
    label: 'Sự kiện & Hoạt động',
    shortLabel: 'Sự kiện',
    cardBg: 'bg-emerald-50/70',
    cardBorder: 'border-emerald-200',
    badgeClass: 'bg-emerald-600 text-white',
    textClass: 'text-emerald-700',
    selectActiveClass: 'bg-emerald-50 border-emerald-500 text-emerald-900 ring-2 ring-emerald-100',
    iconBgActiveClass: 'bg-emerald-600 text-white',
  },
};

export function sortAdminBroadcasts(list: AdminBroadcastMessage[]): AdminBroadcastMessage[] {
  return [...list].sort((a, b) => {
    const pinA = a.isPinned ? 1 : 0;
    const pinB = b.isPinned ? 1 : 0;
    if (pinA !== pinB) return pinB - pinA;
    if (pinA === 1) {
      const pTimeA = new Date(a.pinnedAt || a.createdAt || 0).getTime();
      const pTimeB = new Date(b.pinnedAt || b.createdAt || 0).getTime();
      if (pTimeA !== pTimeB) return pTimeB - pTimeA;
    }
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });
}

export function isBroadcastVisibleToRole(
  broadcast: Pick<AdminBroadcastMessage, 'targetAudience'> | null | undefined,
  role: UserRole
): boolean {
  if (!broadcast) return false;
  if (role === 'admin') return true;
  const target = broadcast.targetAudience || 'all';
  if (target === 'all') return true;
  return target === role;
}

export function getBroadcastAudienceLabel(target?: BroadcastTargetAudience): string {
  if (target === 'teacher') return 'Chỉ Giáo viên';
  if (target === 'student') return 'Chỉ Học sinh';
  return 'Tất cả mọi người';
}

// ==========================================
// ĐẤU TRƯỜNG LIVE TRONG NHÓM LỚP (LIVE QUIZ ARENA)
// ==========================================
export interface LiveQuizParticipant {
  studentId: string;
  studentName: string;
  score: number;
  correctCount: number;
  answeredIndices: Record<string, string>; // key: questionIndex -> answer string
  lastAnsweredAt?: string;
}

export interface LiveQuizTimeByType {
  part_1_mcq: number;
  part_2_true_false: number;
  part_3_short_answer: number;
}

export interface LiveQuizSession {
  id: string;
  classId: string;
  examId: string;
  title: string;
  teacherId: string;
  teacherName: string;
  status: 'waiting' | 'in_progress' | 'finished';
  currentQuestionIndex: number;
  questionStartedAt?: string;
  secondsPerQuestion: number;
  timeByQuestionType?: Partial<LiveQuizTimeByType>;
  autoAdvance?: boolean;
  autoAdvanceDelaySeconds?: number;
  stateVersion?: number;
  questions: Question[];
  participants: Record<string, LiveQuizParticipant>;
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseHealthReport {
  version: number;
  lastUpdated: string;
  dbFileBytes: number;
  uploadsBytes: number;
  uploadsCount: number;
  counts: {
    users: number;
    classrooms: number;
    exams: number;
    submissions: number;
    cheatLogs: number;
    classroomLessons: number;
    messagesTotal: number;
    adminBroadcasts: number;
    questionBank: number;
    liveQuizzes: number;
  };
  estimatedFirestoreMB: number;
  inlineBase64ImagesCount: number;
}

// ==========================================
// TRÒ CHƠI LUYỆN TẬP & BẢNG XẾP HẠNG TOÀN SERVER
// ==========================================
export type GameMode = 'unified_random';

export type GameQuestionType =
  | 'mcq'
  | 'true_false'
  | 'short_answer'
  | 'flashcard'
  | 'listening'
  | 'matching'
  | 'fill_blank';

export const GAME_TIME_BY_TYPE: Record<GameQuestionType, number> = {
  mcq: 90,
  true_false: 180,
  short_answer: 180,
  flashcard: 60,
  listening: 180,
  matching: 180,
  fill_blank: 120,
};

export interface GameQuestionOption {
  key: 'A' | 'B' | 'C' | 'D';
  text: string;
  imageUrl?: string;
}

export interface GameTrueFalseItem {
  subKey: 'a' | 'b' | 'c' | 'd';
  text: string;
  isCorrect: boolean;
  imageUrl?: string;
}

export interface GameMatchingPair {
  id: string;
  left: string;
  right: string;
}

export interface GameQuestion {
  id: string;
  grade: 10 | 11 | 12;
  subject?: GameSubject;
  topic: string;
  difficulty: QuestionDifficulty;
  type: GameQuestionType;
  prompt: string;
  /** Phiên âm IPA / Pinyin tùy chọn dành cho thẻ ghi nhớ Tiếng Anh / Tiếng Trung */
  phonetic?: string;
  options?: GameQuestionOption[];
  tfItems?: GameTrueFalseItem[];
  /** Các cặp nối cột A ↔ cột B cho dạng Nối câu */
  matchingPairs?: GameMatchingPair[];
  /** Danh sách đáp án đúng theo thứ tự chỗ trống ___ (mỗi ô hỗ trợ nhiều đáp án cách nhau bởi |) */
  blankAnswers?: string[];
  correctAnswer: string;
  explanation?: string;
  imageUrl?: string;
  audioUrl?: string;
  audioName?: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
  updatedAt?: string;
  totalAttempts?: number;
  totalCorrect?: number;
  sourceLabel?: string;
}

export interface GamePlayerStats {
  studentId: string;
  studentName: string;
  grade: 10 | 11 | 12;
  avatar?: string;
  schoolName?: string;
  totalAnswered: number;
  totalCorrect: number;
  totalScore: number;
  currentStreak: number;
  bestStreak: number;
  gamesPlayed: number;
  lastPlayedAt: string;
  updatedAt: string;
  answeredCorrectQuestionIds?: string[];
}

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Exam,
  ExamGrade,
  Question,
  QuestionPart4Essay,
  ExamPartType,
  Classroom,
  ScoreVisibilityMode,
  ExamQuestionDisplayMode,
  getExamScoreVisibilityLabel,
  getExamQuestionDisplayModeLabel,
  QuestionBankItem,
  QuestionDifficulty,
  InteractiveEmbedConfig,
  sortExamsByTitle,
  normalizeExamGrade,
  parseExamGradeInput,
  formatExamGradeLabel,
} from '../../types/math';
import { MathView, validateLatexSyntax } from '../MathView';
import { LatexSymbolToolbar, LatexLivePreview } from './LatexFieldTools';
import { ExamImage } from '../common/ExamImage';
import { ParsedExamSchema } from '../../lib/pdfParserSchema';
import {
  FileText,
  Plus,
  Trash2,
  Edit2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FileUp,
  Download,
  Code2,
  Eye,
  ArrowUp,
  ArrowDown,
  Layers,
  Sparkles,
  HelpCircle,
  Save,
  BookOpen,
  X,
  SlidersHorizontal,
  Clock,
  Calendar,
  Users,
  Image as ImageIcon,
  Paperclip,
  Check,
  Compass,
  Loader2,
  ArrowRight,
  ShieldAlert,
  Monitor,
  ClipboardPaste,
  Scissors,
  PenTool,
  ChevronDown,
  ChevronRight,
  Database,
  Shuffle,
  Search,
  ChevronsDownUp,
  ChevronsUpDown,
  Wand2,
} from 'lucide-react';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';
import { parseExamFromLatexOrText, extractExamMetadataFromHeader } from '../../lib/latexExamParser';
import { normalizeLatexExamSource } from '../../lib/ocrNoiseCleaner';
import { QuestionCropStudioView } from './QuestionCropStudioView';
import { QuestionBankPanel } from './QuestionBankPanel';
import { InteractiveEmbedPicker } from '../common/InteractiveEmbedModal';
import { DIFFICULTY_META, TOPIC_SUGGESTIONS, shuffleExamVariant } from '../../lib/questionBankUtils';
import { examNeedsImageCloudSync, persistExamImagesEverywhere } from '../../services/examImageService';
import { convertQuestionPart } from '../../lib/questionConvert';
import {
  QuestionImagePasteZone,
  extractImageFileFromClipboardEvent,
  questionHasFigureHint,
  readImageFileToOptimizedDataUrl,
} from './QuestionImagePasteZone';
import { AiParsedQuestionCard } from './AiParsedQuestionCard';

interface TeacherPortalViewProps {
  onPublishExam?: (newExam: Exam) => Promise<boolean> | void;
  onPreviewExam?: (exam: Exam) => void;
  classrooms?: Classroom[];
  currentUserName?: string;
  currentUserId?: string;
  currentUserEmail?: string;
  examsList?: Exam[];
  onDeleteExam?: (examId: string) => void;
  initialMode?: 'manual' | 'ai_pdf' | 'crop_studio' | 'manage_exams' | 'question_bank';
  onAssignExamToClasses?: (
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
  ) => void;
  onSaveSingleExam?: (updatedExam: Exam) => number | Promise<number> | void;
  onReviewExamInNotes?: (exam: Exam) => void;
  questionBankItems?: QuestionBankItem[];
  onSaveQuestionBankItems?: (items: QuestionBankItem[]) => Promise<boolean> | void;
  onDeleteQuestionBankItem?: (itemId: string) => Promise<boolean> | void;
  onClearQuestionBank?: () => Promise<boolean> | void;
}

export const TeacherPortalView: React.FC<TeacherPortalViewProps> = ({
  onPublishExam,
  onPreviewExam,
  classrooms = [],
  currentUserName = '',
  currentUserId,
  currentUserEmail,
  examsList = [],
  onDeleteExam,
  initialMode,
  onAssignExamToClasses,
  onSaveSingleExam,
  onReviewExamInNotes,
  questionBankItems = [],
  onSaveQuestionBankItems,
  onDeleteQuestionBankItem,
  onClearQuestionBank,
}) => {
  // Chế độ: 'manual' | 'ai_pdf' | 'crop_studio' | 'manage_exams' | 'question_bank'
  const [creationMode, setCreationMode] = useState<'manual' | 'ai_pdf' | 'crop_studio' | 'manage_exams' | 'question_bank'>(
    initialMode || 'manual'
  );

  useEffect(() => {
    if (initialMode) {
      setCreationMode(initialMode);
    }
  }, [initialMode]);

  // Modal trộn nhiều mã đề thi từ 1 đề gốc
  const [examToShuffle, setExamToShuffle] = useState<Exam | null>(null);
  const [shuffleCount, setShuffleCount] = useState<number>(4);
  const [isShufflingVariants, setIsShufflingVariants] = useState<boolean>(false);

  // Modal xác nhận xóa đề thi vĩnh viễn kèm dữ liệu liên quan
  const [examToDelete, setExamToDelete] = useState<Exam | null>(null);
  const [isDeletingExam, setIsDeletingExam] = useState<boolean>(false);

  // Modal & State Giao Đề Cho Các Nhóm Lớp
  const [examToAssign, setExamToAssign] = useState<Exam | null>(null);
  const [assignTargetClassIds, setAssignTargetClassIds] = useState<string[]>([]);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignMaxAttempts, setAssignMaxAttempts] = useState<number>(1);
  const [assignHasTimeWindow, setAssignHasTimeWindow] = useState<boolean>(true);
  const [assignOpenTime, setAssignOpenTime] = useState<string>('');
  const [assignCloseTime, setAssignCloseTime] = useState<string>('');
  const [assignScreenMonitoring, setAssignScreenMonitoring] = useState<boolean>(true);
  const [assignMaxInfractions, setAssignMaxInfractions] = useState<number>(3);
  const [assignScoreVisibility, setAssignScoreVisibility] = useState<ScoreVisibilityMode>('immediate');
  const [assignQuestionDisplayMode, setAssignQuestionDisplayMode] = useState<ExamQuestionDisplayMode>('all');
  const [isSavingAssignment, setIsSavingAssignment] = useState<boolean>(false);
  const [syncingExamId, setSyncingExamId] = useState<string | null>(null);
  const [collapsedRepoGrades, setCollapsedRepoGrades] = useState<Record<ExamGrade, boolean>>({
    10: true,
    11: true,
    12: true,
    tong_hop: true,
  });
  const [repoGradeFilter, setRepoGradeFilter] = useState<'all' | ExamGrade>('all');
  const [repoStatusFilter, setRepoStatusFilter] = useState<'all' | 'assigned' | 'repository'>('all');
  const [repoSearchQuery, setRepoSearchQuery] = useState<string>('');

  // Modal & State Sửa Đề Thi & Chỉnh Đáp Án trong Kho Đề Thi
  const [examToEdit, setExamToEdit] = useState<Exam | null>(null);
  const [editTitle, setEditTitle] = useState<string>('');
  const [editGrade, setEditGrade] = useState<ExamGrade>(12);
  const [editYear, setEditYear] = useState<number>(new Date().getFullYear());
  const [editDuration, setEditDuration] = useState<number>(90);
  const [editAllowViewAnswers, setEditAllowViewAnswers] = useState<boolean>(true);
  const [editQuestionDisplayMode, setEditQuestionDisplayMode] = useState<ExamQuestionDisplayMode>('all');
  const [editQuestions, setEditQuestions] = useState<Question[]>([]);
  const [editExpandedQuestionIds, setEditExpandedQuestionIds] = useState<Record<string, boolean>>({});
  const [editFilterPart, setEditFilterPart] = useState<'all' | ExamPartType>('all');
  const [editExamError, setEditExamError] = useState<string | null>(null);
  const [isSavingEditedExam, setIsSavingEditedExam] = useState<boolean>(false);

  // State theo dõi khi mở đề có sẵn vào trình soạn thủ công để cập nhật
  const [editingExamMeta, setEditingExamMeta] = useState<Exam | null>(null);

  // ================= STATE DÀNH CHO TẠO ĐỀ THỦ CÔNG =================
  const [manualTitle, setManualTitle] = useState('');
  const [manualGrade, setManualGrade] = useState<ExamGrade>(12);
  const [manualYear, setManualYear] = useState<number>(new Date().getFullYear());
  const [manualDuration, setManualDuration] = useState<number>(90);
  const [manualCreatedBy, setManualCreatedBy] = useState(currentUserName || '');

  useEffect(() => {
    if (currentUserName && !editingExamMeta && !manualCreatedBy) {
      setManualCreatedBy(currentUserName);
    }
  }, [currentUserName, editingExamMeta, manualCreatedBy]);

  // 1. Giới hạn số lượt làm bài (0 = Không giới hạn, 1 = Thi chính thức, 2, 3...)
  const [manualMaxAttempts, setManualMaxAttempts] = useState<number>(1);

  const toLocalDateTimeInputValue = (value: number | string): string => {
    const d = typeof value === 'number' ? new Date(value) : new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  // 2. Thời gian mở đề thi và đóng đề thi (theo múi giờ địa phương)
  const [manualHasTimeWindow, setManualHasTimeWindow] = useState<boolean>(true);
  const [manualOpenTime, setManualOpenTime] = useState<string>(() =>
    toLocalDateTimeInputValue(Date.now() - 3600 * 1000)
  );
  const [manualCloseTime, setManualCloseTime] = useState<string>(() =>
    toLocalDateTimeInputValue(Date.now() + 7 * 86400 * 1000)
  );

  // 3. Khi tạo đề mới luôn lưu vào Kho Đề Thi; muốn giao lớp sẽ giao từ Kho Đề Thi -> Nhóm Lớp

  // 4. Cho phép học sinh xem đáp án & lời giải chi tiết khi làm xong + chế độ hiển thị điểm
  const [manualAllowViewAnswers, setManualAllowViewAnswers] = useState<boolean>(true);
  const [manualScoreVisibility, setManualScoreVisibility] = useState<ScoreVisibilityMode>('immediate');
  const [manualQuestionDisplayMode, setManualQuestionDisplayMode] = useState<ExamQuestionDisplayMode>('all');

  // 5. Ô kiểm soát màn hình & Chống gian lận khi thi (bắt buộc toàn màn hình, cấm chuyển tab)
  const [manualScreenMonitoring, setManualScreenMonitoring] = useState<boolean>(true);
  const [manualMaxInfractions, setManualMaxInfractions] = useState<number>(3);

  // Danh sách câu hỏi trong đề thi (Khởi tạo rỗng, không chứa câu hỏi mẫu)
  const [manualQuestions, setManualQuestions] = useState<Question[]>([]);

  // 4. Tổng điểm tính toán tự động dựa trên tổng điểm từng câu hỏi của bài
  const dynamicTotalPoints = manualQuestions.reduce((sum, q) => sum + (q.points || 0), 0);

  // Modal thêm/sửa câu hỏi
  const [showQuestionModal, setShowQuestionModal] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionModalError, setQuestionModalError] = useState<string | null>(null);

  // Form state cho câu hỏi đang tạo/sửa (gồm: part_1_mcq, part_2_true_false, part_3_short_answer, part_4_essay)
  const [modalPart, setModalPart] = useState<ExamPartType>('part_1_mcq');
  const [modalPrompt, setModalPrompt] = useState('');
  const [modalLatex, setModalLatex] = useState('');
  const [modalExplanation, setModalExplanation] = useState('');
  const [modalPoints, setModalPoints] = useState<number>(0.25);

  // File đính kèm ảnh hoặc PDF cho câu hỏi (hỗ trợ dán clipboard Ctrl+V)
  const [modalImageAttachment, setModalImageAttachment] = useState<string | null>(null);
  const [modalOptionsAttachmentUrl, setModalOptionsAttachmentUrl] = useState<string | null>(null);
  const [modalPdfName, setModalPdfName] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);

  // State riêng cho Phần 1 (MCQ)
  const [modalOptA, setModalOptA] = useState('');
  const [modalOptB, setModalOptB] = useState('');
  const [modalOptC, setModalOptC] = useState('');
  const [modalOptD, setModalOptD] = useState('');
  const [modalCorrectMcq, setModalCorrectMcq] = useState<'A' | 'B' | 'C' | 'D'>('A');

  // State riêng cho Phần 2 (Đúng/Sai)
  const [modalTfA, setModalTfA] = useState({ text: '', isCorrect: true });
  const [modalTfB, setModalTfB] = useState({ text: '', isCorrect: false });
  const [modalTfC, setModalTfC] = useState({ text: '', isCorrect: true });
  const [modalTfD, setModalTfD] = useState({ text: '', isCorrect: true });

  // State riêng cho Phần 3 (Trả lời ngắn <= 4 ký tự) & Phần 4 (Tự luận)
  const [modalShortAnswer, setModalShortAnswer] = useState('');
  const [modalSampleAnswer, setModalSampleAnswer] = useState('');

  // Chủ đề, mức độ & mô phỏng 3D/Thí nghiệm đính kèm cho câu hỏi
  const [modalTopic, setModalTopic] = useState('');
  const [modalDifficulty, setModalDifficulty] = useState<QuestionDifficulty>('th');
  const [modalInteractiveEmbed, setModalInteractiveEmbed] = useState<InteractiveEmbedConfig | undefined>(undefined);

  // Refs hỗ trợ chèn nhanh công thức LaTeX đúng vị trí con trỏ
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const latexInputRef = useRef<HTMLInputElement>(null);
  const explanationInputRef = useRef<HTMLTextAreaElement>(null);
  const sampleAnswerInputRef = useRef<HTMLTextAreaElement>(null);
  const aiLatexTextareaRef = useRef<HTMLTextAreaElement>(null);
  const optionInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [focusedMcqKey, setFocusedMcqKey] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [focusedTfKey, setFocusedTfKey] = useState<'a' | 'b' | 'c' | 'd'>('a');

  // Thông báo xuất bản & xóa
  const [publishSuccessMessage, setPublishSuccessMessage] = useState<string | null>(null);
  const [manualValidationErrors, setManualValidationErrors] = useState<string[]>([]);
  const [questionToDelete, setQuestionToDelete] = useState<{ id: string; questionNumber: number; prompt: string } | null>(null);
  const [showClearAllModal, setShowClearAllModal] = useState<boolean>(false);
  const [showPublishConfirmModal, setShowPublishConfirmModal] = useState<boolean>(false);

  // ================= STATE DÀNH CHO AI PDF / WORD & LATEX SCANNER =================
  const [aiInputMethod, setAiInputMethod] = useState<'pdf' | 'latex'>('pdf');
  const [aiPdfFile, setAiPdfFile] = useState<{
    fileName: string;
    fileSize: string;
    fileBase64?: string;
    fileUrl?: string;
    rawFile?: File;
    fileType: 'pdf' | 'word' | 'image';
    extractedText?: string;
    pageImages?: string[];
  } | null>(null);
  const [isConvertingDocument, setIsConvertingDocument] = useState<boolean>(false);
  const [aiLatexText, setAiLatexText] = useState<string>('');
  const [aiExamTitle, setAiExamTitle] = useState<string>('');
  const [hasCustomAiTitle, setHasCustomAiTitle] = useState<boolean>(false);
  const [aiGrade, setAiGrade] = useState<ExamGrade>(12);
  const [hasCustomAiGrade, setHasCustomAiGrade] = useState<boolean>(false);
  const [aiDuration, setAiDuration] = useState<number>(90);
  const [isAiScanning, setIsAiScanning] = useState<boolean>(false);
  const [aiScanError, setAiScanError] = useState<string | null>(null);
  const [aiParsedExam, setAiParsedExam] = useState<Exam | null>(null);
  const [editingAiQuestionIds, setEditingAiQuestionIds] = useState<Record<string, boolean>>({});
  const [aiScanStatusText, setAiScanStatusText] = useState<string>('');
  const [aiScanSource, setAiScanSource] = useState<string | null>(null);
  const [isDraggingPdf, setIsDraggingPdf] = useState<boolean>(false);
  const [isDraggingLatex, setIsDraggingLatex] = useState<boolean>(false);
  const [showLatexQuickPreview, setShowLatexQuickPreview] = useState<boolean>(false);
  const [isPublishingAiExam, setIsPublishingAiExam] = useState<boolean>(false);
  const pdfExamInputRef = useRef<HTMLInputElement>(null);
  const latexFileInputRef = useRef<HTMLInputElement>(null);

  // Cấu hình đề thi khi lưu trực tiếp từ AI / PDF / LaTeX (chỉ lưu vào Kho Đề Thi)
  const [aiMaxAttempts, setAiMaxAttempts] = useState<number>(1);
  const [aiScreenMonitoring, setAiScreenMonitoring] = useState<boolean>(true);
  const [aiMaxInfractions, setAiMaxInfractions] = useState<number>(3);
  const [aiScoreVisibility, setAiScoreVisibility] = useState<ScoreVisibilityMode>('immediate');
  const [aiQuestionDisplayMode, setAiQuestionDisplayMode] = useState<ExamQuestionDisplayMode>('all');

  // Mẫu mã nguồn LaTeX chuẩn Bộ Giáo dục & Đào tạo 2025 có câu đầu đề, trích dẫn nguồn và lời dẫn chung
  const SAMPLE_LATEX_BGD_EXAM = `% BỘ GIÁO DỤC VÀ ĐÀO TẠO - KỲ THI THAM KHẢO TỐT NGHIỆP THPT 2025
% Bài thi môn: TOÁN HỌC - Thời gian làm bài: 90 phút

\\section*{PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (Thí sinh trả lời từ câu 1 đến câu 12. Mỗi câu chỉ chọn một phương án)}

\\begin{ex}[Đề tham khảo Bộ GD&ĐT 2025]
Câu 1. Cho hàm số $y = f(x)$ liên tục trên $\\mathbb{R}$ và có bảng xét dấu đạo hàm $f'(x)$ như sau: $f'(x) > 0$ trên $(-\\infty; 1)$ và $f'(x) < 0$ trên $(1; +\\infty)$. Hàm số $y = f(x)$ đồng biến trên khoảng nào dưới đây?
\\choice
{\\True $(-\\infty; 1)$}
{$(1; +\\infty)$}
{$(0; 2)$}
{$(-\\infty; +\\infty)$}
\\loigiai{Hàm số đồng biến trên khoảng $(-\\infty; 1)$ do đạo hàm $f'(x) > 0$.}
\\end{ex}

\\begin{ex}[Chuyên Lam Sơn 2025]
Câu 2. Trong không gian $Oxyz$, cho mặt cầu $(S): (x-2)^2 + (y+1)^2 + (z-3)^2 = 25$. Tọa độ tâm $I$ và bán kính $R$ của mặt cầu $(S)$ là:
\\choice
{\\True $I(2; -1; 3), R = 5$}
{$I(-2; 1; -3), R = 5$}
{$I(2; -1; 3), R = 25$}
{$I(-2; 1; -3), R = 25$}
\\loigiai{Phương trình chính tắc $(x-a)^2 + (y-b)^2 + (z-c)^2 = R^2 \\implies I(2; -1; 3), R = \\sqrt{25} = 5$.}
\\end{ex}

\\section*{PHẦN II. Câu trắc nghiệm đúng sai (Thí sinh trả lời từ câu 1 đến câu 4. Trong mỗi ý a, b, c, d, chọn Đúng hoặc Sai)}

\\begin{ex}[Đề thi thử THPT Quốc gia]
Câu 3. Cho hàm số bậc ba $y = f(x) = x^3 - 3x^2 + 2$ có đồ thị là $(C)$.
a) Đạo hàm của hàm số là $f'(x) = 3x^2 - 6x$. (Đúng)
b) Đồ thị hàm số có điểm cực đại là $M(0; 2)$. (Đúng)
c) Giá trị cực tiểu của hàm số bằng $-2$ đạt tại $x = 2$. (Đúng)
d) Hàm số luôn đồng biến trên toàn khoảng $(0; 2)$. (Sai)
\\loigiai{Trên khoảng $(0; 2)$, ta có $f'(x) = 3x(x - 2) < 0$ nên hàm số nghịch biến, do đó mệnh đề d là Sai.}
\\end{ex}

\\section*{PHẦN III. Câu trắc nghiệm trả lời ngắn (Thí sinh điền kết quả vào ô trống)}

Dữ kiện sau đây dùng cho Câu 4 và Câu 5:
Một doanh nghiệp sản xuất đồ thị thực nghiệm mô hình chuyển động của vật thể với gia tốc $a(t) = 3t^2 + 2t$ (m/s$^2$), vận tốc ban đầu $v(0) = 5$ m/s.

\\begin{ex}
Câu 4. Vận tốc của vật thể tại thời điểm $t = 2$ giây bằng bao nhiêu m/s?
Đáp số: 17
\\loigiai{Ta có $v(t) = \\int (3t^2 + 2t) dt = t^3 + t^2 + C$. Với $v(0) = 5 \\implies C = 5$. Suy ra $v(2) = 2^3 + 2^2 + 5 = 17$ m/s.}
\\end{ex}

\\begin{ex}
Câu 5. Quãng đường vật thể đi được trong khoảng thời gian từ $t = 0$ đến $t = 3$ giây bằng bao nhiêu mét?
Đáp số: 44
\\loigiai{Quãng đường $s = \\int_0^3 (t^3 + t^2 + 5) dt = [\\frac{t^4}{4} + \\frac{t^3}{3} + 5t]_0^3 = \\frac{81}{4} + 9 + 15 = 44.25$ mét.}
\\end{ex}`;

  // Xử lý nạp mã LaTeX mẫu
  const handleLoadSampleLatex = () => {
    setAiLatexText(SAMPLE_LATEX_BGD_EXAM);
    if (!hasCustomAiTitle || !aiExamTitle.trim()) {
      setAiExamTitle('Đề Thi Thử Tốt Nghiệp THPT 2025 (Mã LaTeX Chuẩn BGD)');
      setHasCustomAiTitle(false);
    }
    setAiParsedExam(null);
    setAiScanError(null);
  };

  // Chuẩn hóa nhanh ký hiệu Unicode & công thức trần trong mã LaTeX
  const handleNormalizeLatexSource = () => {
    if (!aiLatexText.trim()) return;
    const normalized = normalizeLatexExamSource(aiLatexText);
    setAiLatexText(normalized);
    setAiParsedExam(null);
    setAiScanError(null);
    setPublishSuccessMessage('Đã chuẩn hóa các ký hiệu toán Unicode và công thức LaTeX!');
    setTimeout(() => setPublishSuccessMessage(null), 3200);
  };

  // Phân tích nhanh cấu trúc, thống kê câu hỏi & lỗi cú pháp ngay khi giáo viên nhập mã LaTeX
  const latexLiveDiag = useMemo(() => {
    if (aiInputMethod !== 'latex' || !aiLatexText.trim()) {
      return { total: 0, p1: 0, p2: 0, p3: 0, p4: 0, issues: [] as string[], previewQuestions: [] as Question[] };
    }
    const issues = validateLatexSyntax(aiLatexText);
    try {
      const quick = parseExamFromLatexOrText(aiLatexText, aiGrade, Math.max(1, Number(aiDuration) || 90));
      const p1 = quick.questions.filter((q) => q.part === 'part_1_mcq').length;
      const p2 = quick.questions.filter((q) => q.part === 'part_2_true_false').length;
      const p3 = quick.questions.filter((q) => q.part === 'part_3_short_answer').length;
      const p4 = quick.questions.filter((q) => q.part === 'part_4_essay').length;
      return { total: quick.questions.length, p1, p2, p3, p4, issues, previewQuestions: quick.questions };
    } catch {
      return { total: 0, p1: 0, p2: 0, p3: 0, p4: 0, issues, previewQuestions: [] as Question[] };
    }
  }, [aiInputMethod, aiLatexText, aiGrade, aiDuration]);

  // Xử lý dán mã nguồn LaTeX nhanh từ bộ nhớ tạm (Clipboard)
  const handlePasteClipboardToLatex = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          setAiLatexText(text);
          if (!hasCustomAiTitle) {
            const meta = extractExamMetadataFromHeader(text);
            if (meta.detectedTitle) setAiExamTitle(meta.detectedTitle);
          }
          setAiParsedExam(null);
          setAiScanError(null);
          setPublishSuccessMessage(`Đã dán thành công ${text.length} ký tự mã LaTeX từ clipboard!`);
          setTimeout(() => setPublishSuccessMessage(null), 3500);
          return;
        }
      }
      setAiScanError('Không tìm thấy nội dung văn bản trong clipboard. Bạn có thể nhấn Ctrl + V vào ô văn bản bên dưới!');
    } catch {
      setAiScanError('Vui lòng click vào ô văn bản bên dưới và bấm tổ hợp phím Ctrl + V để dán mã LaTeX!');
    }
  };

  // Xử lý dán tệp hoặc dán mã LaTeX (Ctrl + V) trên toàn vùng quét đề
  const handleAiTabPaste = (e: React.ClipboardEvent) => {
    // 1. Nếu dán file từ clipboard (ví dụ copy file PDF, file .tex hoặc ảnh)
    if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
      const file = e.clipboardData.files[0];
      handleProcessPdfFile(file);
      return;
    }
    // 2. Nếu đang focus trong textarea hoặc input thông thường thì để phần tử tự xử lý
    const targetTag = (e.target as HTMLElement)?.tagName?.toLowerCase();
    if (targetTag === 'textarea' || targetTag === 'input') {
      return;
    }
    // 3. Nếu dán chuỗi văn bản (ví dụ copy mã LaTeX từ trang web khác)
    const text = e.clipboardData?.getData('text');
    if (text && text.trim()) {
      setAiLatexText(text);
      if (!hasCustomAiTitle) {
        const meta = extractExamMetadataFromHeader(text);
        if (meta.detectedTitle) setAiExamTitle(meta.detectedTitle);
      }
      setAiInputMethod('latex');
      setAiParsedExam(null);
      setAiScanError(null);
      setPublishSuccessMessage(`Đã dán thành công ${text.length} ký tự mã LaTeX từ clipboard và chuyển sang tab LaTeX!`);
      setTimeout(() => setPublishSuccessMessage(null), 3500);
    }
  };

  // Xử lý tải file (Hỗ trợ PDF, Word .docx/.doc, Ảnh đề thi, TEX, LTX, TXT, LaTeX)
  const handleProcessPdfFile = async (file: File) => {
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const isPdf = lowerName.endsWith('.pdf') || file.type === 'application/pdf';
    const isDocx =
      lowerName.endsWith('.docx') ||
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const isLegacyDoc = lowerName.endsWith('.doc') || file.type === 'application/msword';
    const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lowerName);
    const isTexOrTxt =
      /\.(tex|latex|ltx|txt)$/i.test(lowerName) ||
      file.type.startsWith('text/') ||
      file.type === 'application/x-tex' ||
      file.type === 'application/x-latex';

    if (!isPdf && !isDocx && !isLegacyDoc && !isImage && !isTexOrTxt) {
      setAiScanError('Vui lòng chọn tệp định dạng PDF (.pdf), Word (.docx, .doc), ảnh đề thi hoặc mã nguồn LaTeX (.tex, .ltx, .latex, .txt)!');
      return;
    }

    setAiScanError(null);

    // Nếu là file mã nguồn LaTeX (.tex, .ltx, .latex, .txt) -> giải mã chuẩn Unicode, chuyển về tab LaTeX và tự động phân tích
    if (isTexOrTxt) {
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let rawText = '';

        if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
          rawText = new TextDecoder('utf-16le').decode(bytes);
        } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
          rawText = new TextDecoder('utf-16be').decode(bytes);
        } else {
          try {
            rawText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          } catch {
            try {
              rawText = new TextDecoder('windows-1258').decode(bytes);
            } catch {
              rawText = new TextDecoder('utf-8').decode(bytes);
            }
          }
        }

        const textContent = rawText
          .replace(/^\uFEFF/, '')
          .replace(/\r\n/g, '\n')
          .replace(/\r/g, '\n')
          .normalize('NFC');

        if (!textContent.trim()) {
          setAiScanError(`Tệp "${file.name}" đang trống hoặc không đọc được nội dung văn bản.`);
          return;
        }

        const meta = extractExamMetadataFromHeader(textContent);
        const cleanTitle = file.name.replace(/\.(tex|txt|latex|ltx)$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
        const autoTitle = meta.detectedTitle || cleanTitle || 'Đề Thi LaTeX';
        const resolvedTitle = hasCustomAiTitle && aiExamTitle.trim() ? aiExamTitle.trim() : autoTitle;
        const resolvedGrade: ExamGrade = hasCustomAiGrade
          ? normalizeExamGrade(aiGrade)
          : aiGrade === 'tong_hop'
            ? 'tong_hop'
            : meta.detectedGrade || normalizeExamGrade(aiGrade);
        const resolvedDuration = Math.max(1, Number(meta.detectedDuration || aiDuration) || 90);

        setAiPdfFile(null);
        setAiLatexText(textContent);
        setAiScanError(null);
        setAiInputMethod('latex');
        setCreationMode('ai_pdf');
        if (!hasCustomAiTitle || !aiExamTitle.trim()) {
          setAiExamTitle(resolvedTitle);
        }
        setEditingAiQuestionIds({});
        if (!hasCustomAiGrade && meta.detectedGrade && aiGrade !== 'tong_hop') {
          setAiGrade(meta.detectedGrade);
        }
        if (meta.detectedDuration) setAiDuration(meta.detectedDuration);

        try {
          const autoParsed = parseExamFromLatexOrText(textContent, resolvedGrade, resolvedDuration, resolvedTitle);
          if (autoParsed && autoParsed.questions && autoParsed.questions.length > 0) {
            const parsedQuestions: Question[] = autoParsed.questions;
            setAiParsedExam({
              id: `exam_ai_${Date.now()}`,
              title: resolvedTitle || autoParsed.metadata?.title || 'Đề Thi LaTeX',
              grade: resolvedGrade,
              year: autoParsed.metadata?.year || new Date().getFullYear(),
              durationMinutes: autoParsed.metadata?.durationMinutes || resolvedDuration,
              totalPoints:
                autoParsed.metadata?.totalPoints ||
                Number(parsedQuestions.reduce((sum, q) => sum + (q.points || 0), 0).toFixed(2)),
              status: 'approved',
              createdBy: manualCreatedBy || currentUserName || 'Giáo viên',
              teacherId: currentUserId || undefined,
              createdById: currentUserId || undefined,
              createdByEmail: currentUserEmail || undefined,
              createdAt: new Date().toISOString(),
              questions: parsedQuestions,
              maxAttempts: aiMaxAttempts > 0 ? aiMaxAttempts : undefined,
              openTime: manualHasTimeWindow && manualOpenTime ? manualOpenTime : undefined,
              closeTime: manualHasTimeWindow && manualCloseTime ? manualCloseTime : undefined,
              distributionType: 'repository',
              targetClassIds: undefined,
              allowViewAnswersAfterSubmit: true,
              scoreVisibility: aiScoreVisibility,
              questionDisplayMode: aiQuestionDisplayMode,
              enableScreenMonitoring: aiScreenMonitoring,
              maxInfractions: aiMaxInfractions,
            });
            setAiScanSource('Bộ Giải Mã LaTeX Chuẩn Hóa');
            setShowLatexQuickPreview(true);
            setPublishSuccessMessage(
              `Đã nạp tệp "${file.name}" và nhận diện ngay ${parsedQuestions.length} câu hỏi! Thầy/Cô có thể chỉnh sửa trực tiếp từng câu bên dưới.`
            );
          } else {
            setAiParsedExam(null);
            setShowLatexQuickPreview(false);
            setPublishSuccessMessage(
              `Đã nạp mã nguồn "${file.name}" (${textContent.length} ký tự). Hãy bấm "Chuẩn Hóa LaTeX" hoặc "Phân Tích & Bóc Tách Mã LaTeX"!`
            );
          }
        } catch {
          setAiParsedExam(null);
          setPublishSuccessMessage(
            `Đã nạp thành công mã nguồn LaTeX từ tệp "${file.name}" (${textContent.length} ký tự)!`
          );
        }
        setTimeout(() => setPublishSuccessMessage(null), 4500);
      } catch (readErr: any) {
        setAiScanError(readErr?.message || `Không thể đọc tệp "${file.name}". Vui lòng kiểm tra lại định dạng tệp.`);
      }
      return;
    }

    const sizeStr =
      file.size >= 1024 * 1024 * 1024
        ? (file.size / (1024 * 1024 * 1024)).toFixed(2) + ' GB'
        : file.size >= 1024 * 1024
        ? (file.size / (1024 * 1024)).toFixed(2) + ' MB'
        : Math.max(1, Math.round(file.size / 1024)) + ' KB';

    // Nếu là file Word (.docx hoặc .doc) -> kết xuất thành từng trang ảnh sắc nét & trích xuất nội dung cho Phòng Cắt Câu
    if (isDocx || isLegacyDoc) {
      setIsConvertingDocument(true);
      try {
        // Chỉ mã hóa base64 khi tệp nhỏ hơn 40MB hoặc khi là file .doc cũ cần trích xuất qua máy chủ
        const shouldEncodeBase64 = file.size <= 40 * 1024 * 1024 || isLegacyDoc;
        const base64 = shouldEncodeBase64
          ? await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve((reader.result as string) || '');
              reader.onerror = () => reject(new Error('Không thể đọc tệp Word.'));
              reader.readAsDataURL(file);
            })
          : undefined;

        const cleanTitle = file.name.replace(/\.(docx|doc)$/i, '').replace(/[-_]/g, ' ');
        let pageImages: string[] = [];
        let extractedText = '';

        if (isDocx) {
          const arrayBuffer = await file.arrayBuffer();
          const { renderWordDocxToPageImages } = await import('../../lib/wordExamUtils');
          const rendered = await renderWordDocxToPageImages(arrayBuffer);
          pageImages = rendered.pageDataUrls;
          extractedText = rendered.extractedText;
        }

        // Bổ sung hoặc xử lý file .doc cũ qua server
        if (base64 && (!extractedText || (isLegacyDoc && pageImages.length === 0))) {
          try {
            const resp = await fetch('/api/word/extract', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fileBase64: base64, fileName: file.name }),
            });
            if (resp.ok) {
              const data = await resp.json();
              if (data.success && data.text) {
                extractedText = extractedText || data.text;
              }
            }
          } catch (extractErr) {
            console.warn('Không thể trích xuất nội dung Word từ máy chủ:', extractErr);
          }
        }

        if (pageImages.length === 0 && extractedText) {
          const { renderPlainTextToPageImages } = await import('../../lib/wordExamUtils');
          pageImages = await renderPlainTextToPageImages(extractedText, cleanTitle);
        }

        if (pageImages.length === 0) {
          setAiScanError('Không thể hiển thị nội dung tệp Word này. Nếu là file .doc đời cũ bị khóa định dạng, vui lòng lưu lại dưới dạng .docx hoặc .pdf rồi tải lên.');
          return;
        }

        if (aiPdfFile?.fileUrl) {
          URL.revokeObjectURL(aiPdfFile.fileUrl);
        }
        setAiPdfFile({
          fileName: file.name,
          fileSize: sizeStr,
          fileBase64: base64,
          rawFile: file,
          fileType: 'word',
          extractedText,
          pageImages,
        });
        setAiInputMethod('pdf');
        if (!hasCustomAiTitle || !aiExamTitle.trim()) {
          setAiExamTitle(cleanTitle || 'Đề Thi Word');
        }
        setCreationMode('crop_studio');
        setPublishSuccessMessage(
          `Đã nạp file Word "${file.name}" (${pageImages.length} trang) và chuyển sang Phòng Cắt Câu Đề Thi!`
        );
        setTimeout(() => setPublishSuccessMessage(null), 5000);
      } catch (err: any) {
        console.error('Lỗi khi nạp tệp Word:', err);
        setAiScanError(err?.message || 'Có lỗi xảy ra khi xử lý tệp Word. Thầy/Cô vui lòng kiểm tra lại định dạng tệp.');
      } finally {
        setIsConvertingDocument(false);
      }
      return;
    }

    // Nếu là file PDF hoặc Ảnh đề thi (hỗ trợ không giới hạn dung lượng bằng Object URL + File binary)
    if (aiPdfFile?.fileUrl) {
      URL.revokeObjectURL(aiPdfFile.fileUrl);
    }
    const objectUrl = URL.createObjectURL(file);
    const cleanTitle = file.name.replace(/\.(pdf|png|jpe?g|webp|gif|bmp)$/i, '').replace(/[-_]/g, ' ');

    if (file.size <= 20 * 1024 * 1024) {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = reader.result as string;
        setAiPdfFile({
          fileName: file.name,
          fileSize: sizeStr,
          fileBase64: base64,
          fileUrl: objectUrl,
          rawFile: file,
          fileType: isImage ? 'image' : 'pdf',
        });
        setAiInputMethod('pdf');
        if (!hasCustomAiTitle || !aiExamTitle.trim()) {
          setAiExamTitle(cleanTitle || 'Đề Thi PDF');
        }
        setCreationMode('crop_studio');
        setPublishSuccessMessage(`Đã nạp file "${file.name}" và chuyển sang Phòng Cắt Câu Đề Thi! Thầy/Cô có thể khoanh vùng câu hỏi hoặc dùng "AI Cắt Tự Động Toàn Đề".`);
        setTimeout(() => setPublishSuccessMessage(null), 5000);
      };
      reader.readAsDataURL(file);
    } else {
      setAiPdfFile({
        fileName: file.name,
        fileSize: sizeStr,
        fileUrl: objectUrl,
        rawFile: file,
        fileType: isImage ? 'image' : 'pdf',
      });
      setAiInputMethod('pdf');
      if (!hasCustomAiTitle || !aiExamTitle.trim()) {
        setAiExamTitle(cleanTitle || 'Đề Thi PDF');
      }
      setCreationMode('crop_studio');
      setPublishSuccessMessage(`Đã nạp file dung lượng lớn "${file.name}" (${sizeStr}) và chuyển sang Phòng Cắt Câu Đề Thi!`);
      setTimeout(() => setPublishSuccessMessage(null), 5000);
    }
  };

  // Quét & Bóc tách đề thi bằng AI hoặc Bộ phân tích cú pháp LaTeX
  const handleScanExamWithAi = async () => {
    if (aiInputMethod === 'pdf' && !aiPdfFile) {
      setAiScanError('Vui lòng chọn hoặc kéo thả tệp PDF hoặc Word đề thi!');
      return;
    }
    if (aiInputMethod === 'latex' && !aiLatexText.trim()) {
      setAiScanError('Vui lòng dán mã nguồn LaTeX hoặc nhấn "Nạp Mẫu Đề LaTeX Chuẩn" để bắt đầu!');
      return;
    }

    setIsAiScanning(true);
    setAiScanError(null);
    setAiScanStatusText('Đang nạp dữ liệu đề thi và phân tích...');

    try {
      setAiScanStatusText('Đang phân tích cấu trúc 3 phần và định dạng công thức...');

      let parsed: any = null;
      let scanSource = '';

      const safeAiDuration = Math.max(1, Number(aiDuration) || 90);
      const hasStructuredLatexCommands =
        aiInputMethod === 'latex' &&
        (/\\begin\{(?:ex|bt|vd|cau|cauhoi|baitap|exercise|question|problem|quiz|tasks|listEX|enumerate|itemchoice|document)\}|\\choice|\\choiceTFt?|\\choicetf|\\shortans|\\dapso|\\loigiai|\\itemch|\\immini|\\(?:sub)?section\*?\{|\\cau(?![a-zA-Z])|\\(?:frac|dfrac|sqrt|int|sum|lim|mathbb|vec)\b/i.test(aiLatexText) ||
          (/(?:Câu|Bài)\s*\d+/i.test(aiLatexText) && /\$/.test(aiLatexText)));

      // Bước 1a: Khi ở chế độ Mã LaTeX, ưu tiên bộ giải mã LaTeX chuẩn xác nếu mã có lệnh LaTeX hoặc đã bóc được bộ câu hỏi rõ ràng
      if (aiInputMethod === 'latex') {
        const directParsed = parseExamFromLatexOrText(
          aiLatexText,
          aiGrade,
          safeAiDuration,
          aiExamTitle.trim() || undefined
        );
        const hasRealQuestions =
          directParsed?.questions &&
          directParsed.questions.length > 0 &&
          (hasStructuredLatexCommands ||
            directParsed.questions.some(
              (q) =>
                (q.part === 'part_1_mcq' && q.options.some((o) => o.text && !o.text.startsWith('Phương án '))) ||
                q.part === 'part_2_true_false' ||
                (q.part === 'part_3_short_answer' && q.prompt.length > 15)
            ));

        if (hasRealQuestions) {
          parsed = directParsed;
          scanSource = 'Bộ Giải Mã LaTeX Chuẩn Xác';
        }
      }

      // Bước 1b: Gửi yêu cầu lên Server Gemini API nếu chưa bóc tách được trực tiếp
      if (!parsed || !parsed.questions || parsed.questions.length === 0) {
        try {
          const response = await fetch('/api/gemini/parse-pdf', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              pdfBase64: aiInputMethod === 'pdf' && aiPdfFile?.fileType === 'pdf' ? aiPdfFile?.fileBase64 : undefined,
              wordText: aiInputMethod === 'pdf' && aiPdfFile?.fileType === 'word' ? aiPdfFile?.extractedText : undefined,
              wordBase64: aiInputMethod === 'pdf' && aiPdfFile?.fileType === 'word' ? aiPdfFile?.fileBase64 : undefined,
              latexText: aiInputMethod === 'latex' ? aiLatexText : undefined,
              grade: aiGrade,
              durationMinutes: safeAiDuration,
              examTitle: aiExamTitle.trim() || undefined,
            }),
          });

          if (response.ok) {
            const data = await response.json();
            if (data.success && data.parsedExam && Array.isArray(data.parsedExam.questions) && data.parsedExam.questions.length > 0) {
              parsed = data.parsedExam;
              scanSource = data.source === 'gemini' ? 'Trình Phân Tích AI' : 'Bộ Phân Tích Cú Pháp LaTeX';
            }
          }
        } catch (serverErr) {
          console.warn('Lỗi kết nối máy chủ phân tích đề thi, sử dụng bộ giải mã cục bộ:', serverErr);
        }
      }

      // Bước 2: Dự phòng thông minh - Nếu server chưa trả về câu hỏi, chạy bộ giải mã trực tiếp trên trình duyệt
      if (!parsed || !parsed.questions || parsed.questions.length === 0) {
        const textToFallback = aiInputMethod === 'latex'
          ? (aiLatexText || '')
          : (aiPdfFile?.extractedText || aiPdfFile?.fileName || 'Đề Thi Toán THPT');
        const localParsed = parseExamFromLatexOrText(textToFallback, aiGrade, safeAiDuration, aiExamTitle || aiPdfFile?.fileName);
        if (localParsed && localParsed.questions && localParsed.questions.length > 0) {
          parsed = localParsed;
          scanSource = 'Bộ Phân Tích Cú Pháp Nội Bộ';
        }
      }

      if (!parsed || !parsed.questions || parsed.questions.length === 0) {
        throw new Error('Không thể nhận diện câu hỏi từ tệp đề thi hoặc mã LaTeX đã nhập. Vui lòng kiểm tra lại cấu trúc câu hỏi (Câu 1, \\begin{ex}, \\choice)!');
      }

      const questions: Question[] = parsed.questions.map((q: Question, idx: number) => ({
        ...q,
        id: q.id || `q_ai_${Date.now()}_${idx}`,
        questionNumber: idx + 1,
      }));
      const effectiveExamGrade: ExamGrade = normalizeExamGrade(aiGrade);
      const resolvedScannedTitle = aiExamTitle.trim() || parsed.metadata?.title || 'Đề Thi LaTeX';

      const createdExam: Exam = {
        id: `exam_ai_${Date.now()}`,
        title: resolvedScannedTitle,
        grade: effectiveExamGrade,
        year: parsed.metadata?.year || new Date().getFullYear(),
        durationMinutes: parsed.metadata?.durationMinutes || safeAiDuration,
        totalPoints: Number(questions.reduce((sum, q) => sum + (Number(q.points) || 0), 0).toFixed(2)),
        status: 'approved',
        createdBy: manualCreatedBy || currentUserName || 'Giáo viên',
        teacherId: currentUserId || undefined,
        createdById: currentUserId || undefined,
        createdByEmail: currentUserEmail || undefined,
        createdAt: new Date().toISOString(),
        questions,
        maxAttempts: aiMaxAttempts > 0 ? aiMaxAttempts : undefined,
        openTime: manualHasTimeWindow && manualOpenTime ? manualOpenTime : undefined,
        closeTime: manualHasTimeWindow && manualCloseTime ? manualCloseTime : undefined,
        distributionType: 'repository',
        targetClassIds: undefined,
        allowViewAnswersAfterSubmit: true,
        scoreVisibility: aiScoreVisibility,
        questionDisplayMode: aiQuestionDisplayMode,
        enableScreenMonitoring: aiScreenMonitoring,
        maxInfractions: aiMaxInfractions,
      };

      if (!aiExamTitle.trim()) {
        setAiExamTitle(resolvedScannedTitle);
      }
      setAiParsedExam(createdExam);
      setEditingAiQuestionIds({});
      setAiScanSource(scanSource || 'Đã Bóc Tách Thành Công');
      setAiScanStatusText('');
    } catch (err: any) {
      console.error('Lỗi khi quét đề thi:', err);
      setAiScanError(err.message || 'Có lỗi xảy ra khi bóc tách đề thi.');
    } finally {
      setIsAiScanning(false);
    }
  };

  // Chuyển toàn bộ câu hỏi quét được sang Trình tạo đề thủ công để giáo viên chỉnh sửa từng câu
  const handleTransferToManualEditor = () => {
    if (!aiParsedExam) return;
    setEditingExamMeta(null);
    setManualTitle(aiParsedExam.title);
    setManualGrade(aiParsedExam.grade);
    setManualDuration(aiParsedExam.durationMinutes);
    setManualQuestions(aiParsedExam.questions);
    setManualMaxAttempts(aiMaxAttempts);
    setManualScreenMonitoring(aiScreenMonitoring);
    setManualMaxInfractions(aiMaxInfractions);
    setManualScoreVisibility(aiScoreVisibility);
    setManualQuestionDisplayMode(aiQuestionDisplayMode);
    setCreationMode('manual');
    setPublishSuccessMessage(`Đã chuyển ${aiParsedExam.questions.length} câu hỏi sang Trình Tạo Đề Thủ Công để chỉnh sửa chi tiết!`);
    setTimeout(() => setPublishSuccessMessage(null), 4000);
  };

  // Lưu trực tiếp đề thi vừa quét vào Kho Đề Thi
  const handleDirectPublishAiExam = async () => {
    if (!aiParsedExam || isPublishingAiExam) return;
    if (!aiParsedExam.questions || aiParsedExam.questions.length === 0) {
      setAiScanError('Đề thi chưa có câu hỏi nào. Vui lòng thêm ít nhất 1 câu hỏi trước khi lưu!');
      return;
    }

    setAiScanError(null);
    setIsPublishingAiExam(true);
    try {
      const normalizedQuestions: Question[] = aiParsedExam.questions.map((q, idx): Question => {
        const prompt = (q.prompt || '').trim() || `Câu ${idx + 1}`;
        if (q.part === 'part_3_short_answer') {
          return {
            ...q,
            questionNumber: idx + 1,
            prompt,
            correctAnswer: String(q.correctAnswer || '').trim().replace(/\s+/g, '') || '0',
          };
        }
        return {
          ...q,
          questionNumber: idx + 1,
          prompt,
        };
      });
      const targetGrade = normalizeExamGrade(aiGrade);
      const safeDuration = Math.max(1, Number(aiDuration || aiParsedExam.durationMinutes) || 90);
      const calculatedTotalPoints = Number(
        normalizedQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0).toFixed(2)
      );

      const resolvedPublishTitle = aiExamTitle.trim() || aiParsedExam.title?.trim() || '';
      if (!resolvedPublishTitle) {
        setAiScanError('Vui lòng nhập Tên Đề Thi trước khi lưu vào Kho Đề!');
        setIsPublishingAiExam(false);
        return;
      }

      const publishedExam: Exam = {
        ...aiParsedExam,
        title: resolvedPublishTitle,
        grade: targetGrade,
        durationMinutes: safeDuration,
        totalPoints: calculatedTotalPoints,
        questions: normalizedQuestions,
        teacherId: aiParsedExam.teacherId || currentUserId || undefined,
        createdById: aiParsedExam.createdById || currentUserId || undefined,
        createdByEmail: aiParsedExam.createdByEmail || currentUserEmail || undefined,
        distributionType: 'repository',
        targetClassIds: undefined,
        maxAttempts: aiMaxAttempts > 0 ? aiMaxAttempts : undefined,
        scoreVisibility: aiScoreVisibility,
        questionDisplayMode: aiQuestionDisplayMode,
        enableScreenMonitoring: aiScreenMonitoring,
        maxInfractions: aiMaxInfractions,
      };

      const migrated = await persistExamImagesEverywhere(publishedExam);
      if (onPublishExam) {
        await onPublishExam(migrated.exam);
      }

      setCollapsedRepoGrades((prev) => ({ ...prev, [targetGrade]: false }));
      setRepoGradeFilter('all');
      setAiParsedExam(null);
      setEditingAiQuestionIds({});
      setAiExamTitle('');
      setHasCustomAiTitle(false);
      setPublishSuccessMessage(
        `Đã lưu thành công đề thi "${migrated.exam.title}" vào ${formatExamGradeLabel(targetGrade, 'full')} (${migrated.exam.questions.length} câu - ${migrated.exam.totalPoints} điểm)!`
      );
      setTimeout(() => setPublishSuccessMessage(null), 5000);
      setCreationMode('manage_exams');
    } catch (err: any) {
      console.error('Lỗi khi lưu đề thi AI/LaTeX:', err);
      setAiScanError(err?.message || 'Không thể lưu đề thi. Vui lòng thử lại.');
    } finally {
      setIsPublishingAiExam(false);
    }
  };

  // Cập nhật ảnh minh họa cho 1 câu hỏi đã bóc tách từ LaTeX / AI
  const handleUpdateAiQuestionImage = (questionId: string, nextUrl: string | undefined) => {
    setAiParsedExam((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q) =>
          q.id === questionId
            ? {
                ...q,
                imageAttachment: nextUrl || undefined,
                pdfAttachmentUrl: nextUrl || undefined,
              }
            : q
        ),
      };
    });
  };

  // Chỉnh sửa trực tiếp nội dung 1 câu hỏi trong danh sách đã bóc tách từ LaTeX / AI
  const handleUpdateAiQuestion = (updatedQ: Question) => {
    setAiParsedExam((prev) => {
      if (!prev) return prev;
      const nextQuestions = prev.questions.map((q, idx) =>
        q.id === updatedQ.id ? { ...updatedQ, questionNumber: idx + 1 } : { ...q, questionNumber: idx + 1 }
      );
      const nextTotal = Number(
        nextQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0).toFixed(2)
      );
      return {
        ...prev,
        questions: nextQuestions,
        totalPoints: nextTotal,
      };
    });
  };

  // Bật / tắt chế độ chỉnh sửa trực tiếp trên từng thẻ câu hỏi LaTeX
  const handleToggleAiQuestionEdit = (questionId: string) => {
    setEditingAiQuestionIds((prev) => ({
      ...prev,
      [questionId]: !prev[questionId],
    }));
  };

  // Thêm nhanh 1 câu hỏi mới trực tiếp vào danh sách câu hỏi LaTeX vừa bóc tách
  const handleAddAiQuestion = (partType: ExamPartType) => {
    setAiParsedExam((prev) => {
      if (!prev) return prev;
      const nextNum = prev.questions.length + 1;
      const newId = `q_ai_add_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      let newQuestion: Question;
      if (partType === 'part_1_mcq') {
        newQuestion = {
          id: newId,
          part: 'part_1_mcq',
          questionNumber: nextNum,
          prompt: 'Nhập nội dung câu hỏi trắc nghiệm (hỗ trợ $...$)...',
          options: [
            { key: 'A', text: 'Phương án A' },
            { key: 'B', text: 'Phương án B' },
            { key: 'C', text: 'Phương án C' },
            { key: 'D', text: 'Phương án D' },
          ],
          correctAnswer: 'A',
          explanation: '',
          points: 0.25,
        };
      } else if (partType === 'part_2_true_false') {
        newQuestion = {
          id: newId,
          part: 'part_2_true_false',
          questionNumber: nextNum,
          prompt: 'Cho giả thiết toán học (hỗ trợ $...$)...',
          items: [
            { id: `tf_a_${Date.now()}`, subKey: 'a', text: 'Mệnh đề a', isCorrect: true },
            { id: `tf_b_${Date.now()}`, subKey: 'b', text: 'Mệnh đề b', isCorrect: false },
            { id: `tf_c_${Date.now()}`, subKey: 'c', text: 'Mệnh đề c', isCorrect: true },
            { id: `tf_d_${Date.now()}`, subKey: 'd', text: 'Mệnh đề d', isCorrect: false },
          ],
          explanation: '',
          points: 1.0,
        };
      } else if (partType === 'part_3_short_answer') {
        newQuestion = {
          id: newId,
          part: 'part_3_short_answer',
          questionNumber: nextNum,
          prompt: 'Nhập bài toán trả lời ngắn (hỗ trợ $...$)...',
          correctAnswer: '0',
          explanation: '',
          points: 0.5,
        };
      } else {
        newQuestion = {
          id: newId,
          part: 'part_4_essay',
          questionNumber: nextNum,
          prompt: 'Nhập câu hỏi tự luận (trình bày chi tiết lời giải, hỗ trợ $...$)...',
          sampleAnswer: '',
          explanation: '',
          points: 2.0,
        };
      }
      const nextQuestions = [...prev.questions, newQuestion];
      const nextTotal = Number(
        nextQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0).toFixed(2)
      );
      setEditingAiQuestionIds((edPrev) => ({ ...edPrev, [newId]: true }));
      return {
        ...prev,
        questions: nextQuestions,
        totalPoints: nextTotal,
      };
    });
  };

  // Cập nhật ảnh minh họa cho 1 câu hỏi trong Trình tạo đề thủ công
  const handleUpdateManualQuestionImage = (questionId: string, nextUrl: string | undefined) => {
    setManualQuestions((prev) =>
      prev.map((q) =>
        q.id === questionId
          ? {
              ...q,
              imageAttachment: nextUrl || undefined,
              pdfAttachmentUrl: nextUrl || undefined,
            }
          : q
      )
    );
  };

  // Xử lý dán ảnh trực tiếp khi đang focus vào thẻ câu hỏi (Ctrl + V)
  const handleCardImagePaste = async (
    e: React.ClipboardEvent,
    onApply: (nextUrl: string) => void
  ) => {
    const targetTag = (e.target as HTMLElement)?.tagName?.toLowerCase();
    if (targetTag === 'input' || targetTag === 'textarea') return;
    const file = await extractImageFileFromClipboardEvent(e);
    if (!file) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      const optimized = await readImageFileToOptimizedDataUrl(file);
      onApply(optimized);
    } catch (err: any) {
      setAiScanError(err?.message || 'Không thể dán ảnh vào câu hỏi.');
    }
  };

  // Xóa 1 câu hỏi trong danh sách preview của AI
  const handleDeleteAiQuestion = (questionId: string) => {
    if (!aiParsedExam) return;
    const remaining = aiParsedExam.questions.filter((q) => q.id !== questionId);
    // Đánh lại số thứ tự
    const renumbered = remaining.map((q, idx) => ({ ...q, questionNumber: idx + 1 }));
    const newTotal = Number(renumbered.reduce((s, q) => s + (q.points || 0), 0).toFixed(2));
    setEditingAiQuestionIds((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    setAiParsedExam({
      ...aiParsedExam,
      questions: renumbered,
      totalPoints: newTotal,
    });
  };

  // Mở modal để tạo câu hỏi mới
  const handleOpenAddQuestion = (partType: ExamPartType = 'part_1_mcq') => {
    setEditingQuestionId(null);
    setModalPart(partType);
    setModalPrompt('');
    setModalLatex('');
    setModalExplanation('');
    setModalImageAttachment(null);
    setModalOptionsAttachmentUrl(null);
    setModalPdfName(null);
    setModalTopic('');
    setModalDifficulty('th');
    setModalInteractiveEmbed(undefined);

    if (partType === 'part_1_mcq') {
      setModalPoints(0.25);
      setModalOptA('');
      setModalOptB('');
      setModalOptC('');
      setModalOptD('');
      setModalCorrectMcq('A');
    } else if (partType === 'part_2_true_false') {
      setModalPoints(1.0);
      setModalTfA({ text: '', isCorrect: true });
      setModalTfB({ text: '', isCorrect: false });
      setModalTfC({ text: '', isCorrect: true });
      setModalTfD({ text: '', isCorrect: false });
    } else if (partType === 'part_3_short_answer') {
      setModalPoints(0.5);
      setModalShortAnswer('');
    } else {
      setModalPoints(2.0);
      setModalSampleAnswer('');
    }

    setQuestionModalError(null);
    setShowQuestionModal(true);
  };

  // Xóa hết toàn bộ ô nhập trong modal câu hỏi
  const handleClearQuestionModalFields = () => {
    setQuestionModalError(null);
    setModalPrompt('');
    setModalLatex('');
    setModalExplanation('');
    setModalImageAttachment(null);
    setModalOptionsAttachmentUrl(null);
    setModalPdfName(null);
    setModalTopic('');
    setModalDifficulty('th');
    setModalInteractiveEmbed(undefined);
    if (modalPart === 'part_1_mcq') {
      setModalOptA('');
      setModalOptB('');
      setModalOptC('');
      setModalOptD('');
      setModalCorrectMcq('A');
    } else if (modalPart === 'part_2_true_false') {
      setModalTfA({ text: '', isCorrect: true });
      setModalTfB({ text: '', isCorrect: false });
      setModalTfC({ text: '', isCorrect: true });
      setModalTfD({ text: '', isCorrect: false });
    } else if (modalPart === 'part_3_short_answer') {
      setModalShortAnswer('');
    } else {
      setModalSampleAnswer('');
    }
  };

  // Mở modal để chỉnh sửa câu hỏi
  const handleOpenEditQuestion = (q: Question) => {
    setQuestionModalError(null);
    const safePart = q.part;
    setEditingQuestionId(q.id);
    setModalPart(safePart);
    setModalPrompt(q.prompt);
    setModalLatex(q.latex || '');
    setModalExplanation(q.explanation || '');
    setModalPoints(q.points);
    setModalImageAttachment(q.imageAttachment || q.pdfAttachmentUrl || null);
    setModalOptionsAttachmentUrl(q.optionsAttachmentUrl || null);
    setModalPdfName(q.pdfAttachmentName || null);
    setModalTopic(q.topic || '');
    setModalDifficulty(q.difficulty || 'th');
    setModalInteractiveEmbed(q.interactiveEmbed);

    if (q.part === 'part_1_mcq') {
      setModalOptA(q.options.find((o) => o.key === 'A')?.text || '');
      setModalOptB(q.options.find((o) => o.key === 'B')?.text || '');
      setModalOptC(q.options.find((o) => o.key === 'C')?.text || '');
      setModalOptD(q.options.find((o) => o.key === 'D')?.text || '');
      setModalCorrectMcq(q.correctAnswer);
    } else if (q.part === 'part_2_true_false') {
      const a = q.items.find((i) => i.subKey === 'a');
      const b = q.items.find((i) => i.subKey === 'b');
      const c = q.items.find((i) => i.subKey === 'c');
      const d = q.items.find((i) => i.subKey === 'd');
      setModalTfA({ text: a?.text || '', isCorrect: a?.isCorrect ?? true });
      setModalTfB({ text: b?.text || '', isCorrect: b?.isCorrect ?? false });
      setModalTfC({ text: c?.text || '', isCorrect: c?.isCorrect ?? true });
      setModalTfD({ text: d?.text || '', isCorrect: d?.isCorrect ?? false });
    } else if (q.part === 'part_3_short_answer') {
      setModalShortAnswer(q.correctAnswer);
    } else if (q.part === 'part_4_essay') {
      setModalSampleAnswer(q.sampleAnswer || '');
    }

    setShowQuestionModal(true);
  };

  // Xử lý dán ảnh từ clipboard (Ctrl + V)
  const handlePasteImageFromClipboard = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          const reader = new FileReader();
          reader.onload = (event) => {
            if (event.target?.result) {
              setModalImageAttachment(event.target.result as string);
            }
          };
          reader.readAsDataURL(file);
        }
      }
    }
  };

  // Xử lý tải ảnh từ máy tính (Tối đa 10MB)
  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setQuestionModalError(null);
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        setQuestionModalError('Dung lượng ảnh vượt quá 10MB. Vui lòng chọn ảnh nhỏ hơn 10MB!');
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          setModalImageAttachment(event.target.result as string);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  // Xử lý tải file PDF đính kèm (Tối đa 10MB)
  const handlePdfFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setQuestionModalError(null);
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        setQuestionModalError('Dung lượng file PDF vượt quá 10MB. Vui lòng chọn file PDF nhỏ hơn 10MB!');
        return;
      }
      setModalPdfName(file.name);
    }
  };

  // Lưu câu hỏi vào danh sách (đảm bảo không còn Phần 4 tự luận)
  // Nếu đang mở modal Sửa Đề (examToEdit) thì cập nhật trực tiếp danh sách câu của đề đang sửa
  const handleSaveQuestion = () => {
    setQuestionModalError(null);
    if (!modalPrompt.trim() && !modalImageAttachment) {
      setQuestionModalError('Vui lòng nhập nội dung đề bài hoặc dán/đính kèm file ảnh!');
      return;
    }

    const targetQuestions = examToEdit ? editQuestions : manualQuestions;

    const questionNumber = editingQuestionId
      ? targetQuestions.find((q) => q.id === editingQuestionId)?.questionNumber || 1
      : targetQuestions.length + 1;

    const existingQ = editingQuestionId
      ? targetQuestions.find((q) => q.id === editingQuestionId)
      : null;

    let newQuestion: Question;

    if (modalPart === 'part_1_mcq') {
      if (!modalOptA.trim() && !modalOptB.trim() && !modalOptC.trim() && !modalOptD.trim() && !modalImageAttachment && !modalOptionsAttachmentUrl && !existingQ?.optionsAttachmentUrl) {
        setQuestionModalError('Vui lòng nhập nội dung cho các phương án A, B, C, D hoặc đính kèm ảnh cắt!');
        return;
      }

      const mergedOptions = [
        { key: 'A' as const, text: modalOptA.trim(), imageUrl: existingQ?.part === 'part_1_mcq' ? existingQ.options.find((o) => o.key === 'A')?.imageUrl : undefined },
        { key: 'B' as const, text: modalOptB.trim(), imageUrl: existingQ?.part === 'part_1_mcq' ? existingQ.options.find((o) => o.key === 'B')?.imageUrl : undefined },
        { key: 'C' as const, text: modalOptC.trim(), imageUrl: existingQ?.part === 'part_1_mcq' ? existingQ.options.find((o) => o.key === 'C')?.imageUrl : undefined },
        { key: 'D' as const, text: modalOptD.trim(), imageUrl: existingQ?.part === 'part_1_mcq' ? existingQ.options.find((o) => o.key === 'D')?.imageUrl : undefined },
      ];

      newQuestion = {
        id: editingQuestionId || `q_${Date.now()}`,
        part: 'part_1_mcq',
        questionNumber,
        prompt: modalPrompt.trim() || `Câu ${questionNumber}. Chọn một phương án đúng nhất:`,
        latex: modalLatex.trim() || undefined,
        options: mergedOptions,
        correctAnswer: modalCorrectMcq,
        explanation: modalExplanation.trim(),
        points: modalPoints || 0.25,
        imageAttachment: modalImageAttachment || undefined,
        pdfAttachmentUrl: modalImageAttachment || undefined,
        optionsAttachmentUrl: modalOptionsAttachmentUrl || undefined,
        pdfAttachmentName: modalPdfName || undefined,
        topic: modalTopic.trim() || undefined,
        difficulty: modalDifficulty,
        interactiveEmbed: modalInteractiveEmbed,
      };
    } else if (modalPart === 'part_2_true_false') {
      if (!modalTfA.text.trim() && !modalTfB.text.trim() && !modalTfC.text.trim() && !modalTfD.text.trim() && !modalImageAttachment && !modalOptionsAttachmentUrl) {
        setQuestionModalError('Vui lòng nhập nội dung cho 4 ý mệnh đề a, b, c, d hoặc đính kèm ảnh cắt!');
        return;
      }

      const mergedItems = [
        { id: `tf_a_${Date.now()}`, subKey: 'a' as const, text: modalTfA.text.trim(), isCorrect: modalTfA.isCorrect, imageUrl: existingQ?.part === 'part_2_true_false' ? existingQ.items.find((i) => i.subKey === 'a')?.imageUrl : undefined },
        { id: `tf_b_${Date.now()}`, subKey: 'b' as const, text: modalTfB.text.trim(), isCorrect: modalTfB.isCorrect, imageUrl: existingQ?.part === 'part_2_true_false' ? existingQ.items.find((i) => i.subKey === 'b')?.imageUrl : undefined },
        { id: `tf_c_${Date.now()}`, subKey: 'c' as const, text: modalTfC.text.trim(), isCorrect: modalTfC.isCorrect, imageUrl: existingQ?.part === 'part_2_true_false' ? existingQ.items.find((i) => i.subKey === 'c')?.imageUrl : undefined },
        { id: `tf_d_${Date.now()}`, subKey: 'd' as const, text: modalTfD.text.trim(), isCorrect: modalTfD.isCorrect, imageUrl: existingQ?.part === 'part_2_true_false' ? existingQ.items.find((i) => i.subKey === 'd')?.imageUrl : undefined },
      ];

      newQuestion = {
        id: editingQuestionId || `q_${Date.now()}`,
        part: 'part_2_true_false',
        questionNumber,
        prompt: modalPrompt.trim() || `Câu ${questionNumber}. Xét tính đúng/sai của các mệnh đề sau:`,
        latex: modalLatex.trim() || undefined,
        items: mergedItems,
        explanation: modalExplanation.trim(),
        points: modalPoints || 1.0,
        imageAttachment: modalImageAttachment || undefined,
        pdfAttachmentUrl: modalImageAttachment || undefined,
        optionsAttachmentUrl: modalOptionsAttachmentUrl || undefined,
        pdfAttachmentName: modalPdfName || undefined,
        topic: modalTopic.trim() || undefined,
        difficulty: modalDifficulty,
        interactiveEmbed: modalInteractiveEmbed,
      };
    } else if (modalPart === 'part_3_short_answer') {
      const sanitized = modalShortAnswer.trim().replace(/\s+/g, '');
      if (!sanitized) {
        setQuestionModalError('Vui lòng nhập đáp án cho câu hỏi trả lời ngắn!');
        return;
      }
      if (sanitized.length > 4) {
        setQuestionModalError('Quy chế BGD Phần 3: Đáp án không được vượt quá 4 ký tự!');
        return;
      }
      newQuestion = {
        id: editingQuestionId || `q_${Date.now()}`,
        part: 'part_3_short_answer',
        questionNumber,
        prompt: modalPrompt.trim() || `Câu ${questionNumber}. Điền đáp số của bài toán:`,
        latex: modalLatex.trim() || undefined,
        correctAnswer: sanitized,
        explanation: modalExplanation.trim(),
        points: modalPoints || 0.5,
        imageAttachment: modalImageAttachment || undefined,
        pdfAttachmentUrl: modalImageAttachment || undefined,
        optionsAttachmentUrl: modalOptionsAttachmentUrl || undefined,
        pdfAttachmentName: modalPdfName || undefined,
        topic: modalTopic.trim() || undefined,
        difficulty: modalDifficulty,
        interactiveEmbed: modalInteractiveEmbed,
      };
    } else {
      const essayQ: QuestionPart4Essay = {
        id: editingQuestionId || `q_${Date.now()}`,
        part: 'part_4_essay',
        questionNumber,
        prompt: modalPrompt.trim() || `Câu ${questionNumber}. Trình bày lời giải chi tiết bài toán:`,
        latex: modalLatex.trim() || undefined,
        sampleAnswer: modalSampleAnswer.trim() || undefined,
        explanation: modalExplanation.trim() || modalSampleAnswer.trim(),
        points: modalPoints || 2.0,
        imageAttachment: modalImageAttachment || undefined,
        pdfAttachmentUrl: modalImageAttachment || undefined,
        optionsAttachmentUrl: modalOptionsAttachmentUrl || undefined,
        pdfAttachmentName: modalPdfName || undefined,
        topic: modalTopic.trim() || undefined,
        difficulty: modalDifficulty,
        interactiveEmbed: modalInteractiveEmbed,
      };
      newQuestion = essayQ;
    }

    const applyUpdate = (prev: Question[]) =>
      editingQuestionId ? prev.map((q) => (q.id === editingQuestionId ? newQuestion : q)) : [...prev, newQuestion];

    if (examToEdit) {
      setEditQuestions(applyUpdate);
      setEditExamError(null);
    } else {
      setManualQuestions(applyUpdate);
    }

    setQuestionModalError(null);
    setShowQuestionModal(false);
  };

  // Xác nhận xóa 1 câu hỏi
  const handleConfirmDeleteQuestion = () => {
    if (!questionToDelete) return;
    const qNum = questionToDelete.questionNumber;
    if (examToEdit) {
      const updated = editQuestions.filter((q) => q.id !== questionToDelete.id);
      const renumbered = updated.map((q, idx) => ({ ...q, questionNumber: idx + 1 }));
      setEditQuestions(renumbered);
    } else {
      const updated = manualQuestions.filter((q) => q.id !== questionToDelete.id);
      const renumbered = updated.map((q, idx) => ({ ...q, questionNumber: idx + 1 }));
      setManualQuestions(renumbered);
    }
    setQuestionToDelete(null);
    setPublishSuccessMessage(`Đã xóa câu hỏi số ${qNum} thành công.`);
    setTimeout(() => setPublishSuccessMessage(null), 3000);
  };

  // Xác nhận xóa vĩnh viễn đề thi và TOÀN BỘ dữ liệu liên quan (Bài nộp, Bảng điểm, Cheat Logs, Giao đề)
  const handleConfirmDeleteExam = async () => {
    if (!examToDelete) return;
    setIsDeletingExam(true);
    try {
      if (onDeleteExam) {
        await onDeleteExam(examToDelete.id);
      }
      setPublishSuccessMessage(`Đã xóa vĩnh viễn đề thi "${examToDelete.title}" cùng toàn bộ kết quả nộp bài của học sinh!`);
      setTimeout(() => setPublishSuccessMessage(null), 4000);
      setExamToDelete(null);
    } catch (err) {
      console.error('Lỗi khi xóa đề thi:', err);
    } finally {
      setIsDeletingExam(false);
    }
  };

  // Mở modal giao đề thi từ kho đề cho các nhóm lớp
  const handleOpenAssignModal = (exam: Exam) => {
    setExamToAssign(exam);
    setAssignTargetClassIds(exam.targetClassIds ? [...exam.targetClassIds] : []);
    setAssignError(null);
    setAssignMaxAttempts(exam.maxAttempts ?? 1);
    setAssignHasTimeWindow(Boolean(exam.openTime || exam.closeTime));
    setAssignOpenTime(
      exam.openTime ? toLocalDateTimeInputValue(exam.openTime) : toLocalDateTimeInputValue(Date.now() - 3600 * 1000)
    );
    setAssignCloseTime(
      exam.closeTime ? toLocalDateTimeInputValue(exam.closeTime) : toLocalDateTimeInputValue(Date.now() + 7 * 86400 * 1000)
    );
    setAssignScreenMonitoring(exam.enableScreenMonitoring !== false);
    setAssignMaxInfractions(exam.maxInfractions || 3);
    setAssignScoreVisibility(exam.scoreVisibility || 'immediate');
    setAssignQuestionDisplayMode(exam.questionDisplayMode || 'all');
  };

  // Xác nhận lưu giao đề thi từ kho đề cho các nhóm lớp (chỉ hỗ trợ giao cho nhóm lớp)
  const handleConfirmAssignExam = async () => {
    if (!examToAssign) return;
    if (assignTargetClassIds.length === 0) {
      setAssignError('Vui lòng chọn ít nhất 1 nhóm lớp nhận đề thi (đề từ kho chỉ được giao cho các nhóm lớp).');
      return;
    }
    setAssignError(null);
    setIsSavingAssignment(true);
    try {
      if (onAssignExamToClasses) {
        await onAssignExamToClasses(
          examToAssign.id,
          assignTargetClassIds,
          'classroom',
          assignMaxAttempts,
          assignHasTimeWindow ? assignOpenTime : undefined,
          assignHasTimeWindow ? assignCloseTime : undefined,
          assignScreenMonitoring,
          assignMaxInfractions,
          assignScoreVisibility,
          assignQuestionDisplayMode
        );
      }
      setPublishSuccessMessage(
        `Đã giao đề thi "${examToAssign.title}" cho ${assignTargetClassIds.length} nhóm lớp (${getExamQuestionDisplayModeLabel(assignQuestionDisplayMode)})!`
      );
      setTimeout(() => setPublishSuccessMessage(null), 4000);
      setExamToAssign(null);
    } catch (err) {
      console.error('Lỗi khi giao đề:', err);
    } finally {
      setIsSavingAssignment(false);
    }
  };

  // Mở modal Sửa Đề & Chỉnh Đáp Án trực tiếp từ Kho Đề Thi
  const handleOpenEditExamModal = (exam: Exam) => {
    setExamToEdit(exam);
    setEditTitle(exam.title || '');
    setEditGrade(exam.grade || 12);
    setEditYear(exam.year || new Date().getFullYear());
    setEditDuration(exam.durationMinutes || 90);
    setEditAllowViewAnswers(exam.allowViewAnswersAfterSubmit !== false);
    setEditQuestionDisplayMode(exam.questionDisplayMode || 'all');
    setEditQuestions(JSON.parse(JSON.stringify(exam.questions || [])));
    setEditExpandedQuestionIds({});
    setEditFilterPart('all');
    setEditExamError(null);
  };

  // Nạp đề có sẵn vào trình soạn thảo thủ công đầy đủ để chỉnh toàn diện
  const handleLoadExamIntoManualEditor = (exam: Exam) => {
    setEditingExamMeta(exam);
    setManualTitle(exam.title || '');
    setManualGrade(exam.grade || 12);
    setManualYear(exam.year || new Date().getFullYear());
    setManualDuration(exam.durationMinutes || 90);
    setManualCreatedBy(exam.createdBy || currentUserName || '');
    setManualMaxAttempts(exam.maxAttempts ?? 0);
    setManualHasTimeWindow(Boolean(exam.openTime || exam.closeTime));
    setManualOpenTime(
      exam.openTime ? toLocalDateTimeInputValue(exam.openTime) : toLocalDateTimeInputValue(Date.now() - 3600 * 1000)
    );
    setManualCloseTime(
      exam.closeTime ? toLocalDateTimeInputValue(exam.closeTime) : toLocalDateTimeInputValue(Date.now() + 7 * 86400 * 1000)
    );
    setManualAllowViewAnswers(exam.allowViewAnswersAfterSubmit !== false);
    setManualScoreVisibility(exam.scoreVisibility || 'immediate');
    setManualQuestionDisplayMode(exam.questionDisplayMode || 'all');
    setManualScreenMonitoring(exam.enableScreenMonitoring !== false);
    setManualMaxInfractions(exam.maxInfractions || 3);
    setManualQuestions(JSON.parse(JSON.stringify(exam.questions || [])));
    setManualValidationErrors([]);
    setExamToEdit(null);
    setCreationMode('manual');
    setPublishSuccessMessage(`Đang mở đề "${exam.title}" trong trình soạn thảo để chỉnh sửa!`);
    setTimeout(() => setPublishSuccessMessage(null), 4000);
  };

  // Hủy chế độ đang sửa đề cũ ở trình soạn thủ công
  const handleCancelManualEditing = (returnToRepo: boolean) => {
    setEditingExamMeta(null);
    setManualTitle('');
    setManualQuestions([]);
    setManualValidationErrors([]);
    if (returnToRepo) {
      setCreationMode('manage_exams');
    }
  };

  // Lưu thay đổi đề thi & đáp án từ modal Sửa Đề trong Kho Đề Thi
  const handleSaveEditedExamModal = async () => {
    if (!examToEdit) return;
    setEditExamError(null);

    if (editQuestions.length === 0) {
      setEditExamError('Đề thi cần có ít nhất 1 câu hỏi trước khi lưu!');
      return;
    }

    const safeDuration = Math.max(1, Number(editDuration) || 90);

    for (let i = 0; i < editQuestions.length; i++) {
      const q = editQuestions[i];
      if (q.part === 'part_3_short_answer') {
        const sanitized = (q.correctAnswer || '').trim().replace(/\s+/g, '');
        if (!sanitized) {
          setEditExamError(`Câu ${i + 1} (Phần 3 - Trả lời ngắn) chưa có đáp án.`);
          return;
        }
        if (sanitized.length > 4) {
          setEditExamError(`Câu ${i + 1} (Phần 3): Đáp án "${sanitized}" vượt quá 4 ký tự theo quy chế BGD.`);
          return;
        }
      }
    }

    setIsSavingEditedExam(true);
    try {
      const normalizedQuestions: Question[] = editQuestions.map((q, idx) => {
        if (q.part === 'part_3_short_answer') {
          return {
            ...q,
            questionNumber: idx + 1,
            correctAnswer: (q.correctAnswer || '').trim().replace(/\s+/g, ''),
          };
        }
        return {
          ...q,
          questionNumber: idx + 1,
        };
      });

      const calculatedTotalPoints = Number(
        normalizedQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0).toFixed(2)
      );

      const updatedExam: Exam = {
        ...examToEdit,
        title: editTitle.trim() || examToEdit.title,
        grade: editGrade,
        year: editYear,
        durationMinutes: safeDuration,
        allowViewAnswersAfterSubmit: editAllowViewAnswers,
        questionDisplayMode: editQuestionDisplayMode,
        questions: normalizedQuestions,
        totalPoints: calculatedTotalPoints,
      };

      const migrated = await persistExamImagesEverywhere(updatedExam);
      let regradedCount = 0;
      if (onSaveSingleExam) {
        const res = await onSaveSingleExam(migrated.exam);
        if (typeof res === 'number') regradedCount = res;
      } else if (onPublishExam) {
        await onPublishExam(migrated.exam);
      }

      setPublishSuccessMessage(
        regradedCount > 0
          ? `Đã lưu cập nhật đề thi & đáp án "${migrated.exam.title}" (${normalizedQuestions.length} câu · ${calculatedTotalPoints} điểm) và tự động chấm lại điểm cho ${regradedCount} bài làm đã nộp!`
          : `Đã lưu cập nhật đề thi & đáp án "${migrated.exam.title}" (${normalizedQuestions.length} câu · ${calculatedTotalPoints} điểm)!`
      );
      setTimeout(() => setPublishSuccessMessage(null), 6000);
      setExamToEdit(null);
    } catch (err) {
      console.error('Lỗi khi lưu chỉnh sửa đề thi:', err);
      setEditExamError('Có lỗi xảy ra khi lưu đề thi. Vui lòng thử lại!');
    } finally {
      setIsSavingEditedExam(false);
    }
  };

  // Tự động phân bổ lại điểm số chuẩn Bộ GD&ĐT (bảo toàn điểm câu tự luận)
  const handleAutoNormalizePoints = () => {
    const updated = manualQuestions.map((q) => {
      if (q.part === 'part_1_mcq') return { ...q, points: 0.25 };
      if (q.part === 'part_2_true_false') return { ...q, points: 1.0 };
      if (q.part === 'part_3_short_answer') return { ...q, points: 0.5 };
      return { ...q, points: q.points > 0 ? q.points : 2.0 };
    });
    setManualQuestions(updated);
    setPublishSuccessMessage('Đã phân bổ lại điểm số: Phần 1 (0.25đ), Phần 2 (1.0đ), Phần 3 (0.5đ), Phần 4 tự luận giữ nguyên!');
    setTimeout(() => setPublishSuccessMessage(null), 3000);
  };

  // Bấm nút Xuất bản -> Kiểm tra hợp lệ và Mở hộp thoại thông báo xác nhận
  const handleRequestPublishExam = () => {
    setManualValidationErrors([]);
    const errors: string[] = [];

    if (manualQuestions.length === 0) {
      errors.push('Đề thi chưa có câu hỏi nào. Vui lòng thêm ít nhất 1 câu hỏi vào đề thi trước khi xuất bản!');
    }
    if (!manualDuration || manualDuration < 1) {
      errors.push('Thời lượng làm bài phải từ 1 phút trở lên!');
    }

    if (errors.length > 0) {
      setManualValidationErrors(errors);
      return;
    }

    // Mở bước xác nhận lưu đề vào Kho Đề Thi
    setShowPublishConfirmModal(true);
  };

  // Xác nhận lưu đề thi mới vào Kho Đề Thi hoặc lưu cập nhật đề đang sửa
  const handleConfirmPublishExam = async () => {
    const calculatedTotalPoints = Number(dynamicTotalPoints.toFixed(2));
    const safeManualDuration = Math.max(1, Number(manualDuration) || 90);

    const freshEditingMeta = editingExamMeta
      ? examsList.find((e) => e.id === editingExamMeta.id) || editingExamMeta
      : null;
    const existingTargets =
      freshEditingMeta &&
      freshEditingMeta.targetClassIds &&
      freshEditingMeta.targetClassIds.length > 0 &&
      freshEditingMeta.distributionType !== 'repository'
        ? freshEditingMeta.targetClassIds
        : [];
    const effectiveDistributionType: 'classroom' | 'repository' =
      freshEditingMeta && existingTargets.length > 0 ? 'classroom' : 'repository';

    const normalizedQuestions = manualQuestions.map((q, idx) => ({
      ...q,
      questionNumber: idx + 1,
    }));

    const examPayload: Exam = {
      id: editingExamMeta ? editingExamMeta.id : `exam_manual_${Date.now()}`,
      title: manualTitle.trim() || 'Đề Thi Toán Mới',
      grade: manualGrade,
      year: manualYear,
      durationMinutes: safeManualDuration,
      totalPoints: calculatedTotalPoints,
      status: editingExamMeta?.status || 'approved',
      createdBy: manualCreatedBy.trim() || currentUserName || 'Giáo viên bộ môn',
      teacherId: editingExamMeta?.teacherId || currentUserId || undefined,
      createdById: editingExamMeta?.createdById || currentUserId || undefined,
      createdByEmail: editingExamMeta?.createdByEmail || currentUserEmail || undefined,
      createdAt: editingExamMeta?.createdAt || new Date().toISOString(),
      questions: normalizedQuestions,
      maxAttempts: manualMaxAttempts > 0 ? manualMaxAttempts : undefined,
      openTime: manualHasTimeWindow && manualOpenTime ? manualOpenTime : undefined,
      closeTime: manualHasTimeWindow && manualCloseTime ? manualCloseTime : undefined,
      distributionType: effectiveDistributionType,
      targetClassIds: existingTargets,
      allowViewAnswersAfterSubmit: manualAllowViewAnswers,
      scoreVisibility: manualScoreVisibility,
      questionDisplayMode: manualQuestionDisplayMode,
      enableScreenMonitoring: manualScreenMonitoring,
      maxInfractions: manualMaxInfractions,
    };

    if (editingExamMeta) {
      const migrated = await persistExamImagesEverywhere(examPayload);
      let regradedCount = 0;
      if (onSaveSingleExam) {
        const res = await onSaveSingleExam(migrated.exam);
        if (typeof res === 'number') regradedCount = res;
      } else if (onPublishExam) {
        await onPublishExam(migrated.exam);
      }
      setShowPublishConfirmModal(false);
      setEditingExamMeta(null);
      setCreationMode('manage_exams');
      setPublishSuccessMessage(
        regradedCount > 0
          ? `Đã lưu cập nhật đề thi "${migrated.exam.title}" (${calculatedTotalPoints} điểm) và tự động chấm lại điểm cho ${regradedCount} bài làm đã nộp!`
          : `Đã lưu cập nhật đề thi "${migrated.exam.title}" (${calculatedTotalPoints} điểm) thành công!`
      );
      setTimeout(() => setPublishSuccessMessage(null), 6000);
      return;
    }

    if (onPublishExam) {
      await onPublishExam(examPayload);
    }

    setShowPublishConfirmModal(false);
    setManualTitle('');
    setManualQuestions([]);
    setCreationMode('manage_exams');

    setPublishSuccessMessage(
      `Đã lưu thành công "${examPayload.title}" (${calculatedTotalPoints} điểm) vào Kho Đề Thi! Bấm "Giao Cho Lớp" để giao đề cho các nhóm lớp.`
    );
    setTimeout(() => setPublishSuccessMessage(null), 5000);
  };

  const partCounts = {
    part1: manualQuestions.filter((q) => q.part === 'part_1_mcq').length,
    part2: manualQuestions.filter((q) => q.part === 'part_2_true_false').length,
    part3: manualQuestions.filter((q) => q.part === 'part_3_short_answer').length,
    part4: manualQuestions.filter((q) => q.part === 'part_4_essay').length,
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-8 space-y-6">
      {/* Top Banner */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-blue-600 block">
            Cổng Soạn Đề Thi Giáo Viên
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
            Biên Soạn & Xuất Bản Đề Thi THPT
          </h1>
        </div>

        {/* Chế độ tạo đề */}
        <div className="flex bg-slate-100 p-1.5 rounded-2xl border border-slate-200 text-xs font-bold w-full md:w-auto flex-wrap gap-1">
          <button
            onClick={() => setCreationMode('manual')}
            className={`flex-1 md:flex-initial px-4 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              creationMode === 'manual' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Edit2 size={15} />
            <span>Tự Tạo Đề Thủ Công</span>
          </button>
          <button
            onClick={() => setCreationMode('ai_pdf')}
            className={`flex-1 md:flex-initial px-4 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              creationMode === 'ai_pdf' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileUp size={15} />
            <span>Tải Đề (PDF/Word/LaTeX)</span>
          </button>
          <button
            onClick={() => setCreationMode('crop_studio')}
            className={`flex-1 md:flex-initial px-4 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              creationMode === 'crop_studio' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Scissors size={15} />
            <span>Phòng Cắt Câu Đề Thi</span>
            {aiPdfFile && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block animate-pulse ml-0.5"></span>
            )}
          </button>
          <button
            onClick={() => setCreationMode('manage_exams')}
            className={`flex-1 md:flex-initial px-4 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              creationMode === 'manage_exams' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers size={15} />
            <span>Kho Đề Thi ({examsList.length})</span>
          </button>
          <button
            onClick={() => setCreationMode('question_bank')}
            className={`flex-1 md:flex-initial px-4 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              creationMode === 'question_bank' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Database size={15} />
            <span>Ngân Hàng Câu Hỏi ({questionBankItems.length})</span>
          </button>
        </div>
      </div>

      {/* Thông báo xuất bản thành công */}
      {publishSuccessMessage && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2 animate-in fade-in duration-200">
          <CheckCircle2 size={18} />
          <span>{publishSuccessMessage}</span>
        </div>
      )}

      {/* Thông báo lỗi validation */}
      {manualValidationErrors.length > 0 && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle size={16} />
            <span>Vui lòng kiểm tra lại cấu hình đề thi:</span>
          </div>
          <ul className="list-disc list-inside space-y-0.5 pl-2">
            {manualValidationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODE 1: TỰ TẠO ĐỀ THI THỦ CÔNG                                            */}
      {/* ========================================================================= */}
      {creationMode === 'manual' && (
        <div className="space-y-6">
          {editingExamMeta && (
            <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 text-indigo-950">
                <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <Edit2 size={15} />
                </div>
                <div>
                  <span className="font-extrabold block">
                    Đang chỉnh sửa đề thi: {editingExamMeta.title}
                  </span>
                  <span className="text-[11px] text-indigo-700">
                    Mọi thay đổi câu hỏi, đáp án và cấu hình sẽ được cập nhật trực tiếp vào đề thi này trong kho.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCancelManualEditing(true)}
                className="px-3.5 py-2 rounded-xl bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-xs shrink-0 transition-colors"
              >
                Hủy Sửa & Về Kho Đề
              </button>
            </div>
          )}
          {/* Metadata & Advanced Exam Settings Card */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-6 shadow-xs">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-base">
                <SlidersHorizontal size={18} className="text-blue-600" />
                <span>Cấu Hình Đề Thi & Quản Lý Phân Phối</span>
              </div>
              <span className="text-xs text-blue-600 font-bold bg-blue-50 px-3 py-1 rounded-full">
                Tổng Điểm: {dynamicTotalPoints.toFixed(2)} điểm
              </span>
            </div>

            {/* Hàng 1: Tên đề thi & Giáo viên biên soạn */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 text-xs">
              <div className="md:col-span-7 space-y-1">
                <label className="font-bold text-slate-700">Tên Đề Thi *</label>
                <input
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Nhập tên đề thi (VD: Đề khảo sát chất lượng, Đề thi học kỳ...)"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 font-semibold focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="md:col-span-5 space-y-1">
                <label className="font-bold text-slate-700">Giáo Viên / Tổ Bộ Môn Biên Soạn</label>
                <input
                  type="text"
                  value={manualCreatedBy}
                  onChange={(e) => setManualCreatedBy(e.target.value)}
                  placeholder="Nhập tên giáo viên hoặc tổ bộ môn..."
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 font-semibold focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Cách hiển thị đầu bài khi học sinh thi */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-800 block">Cách hiển thị đầu bài khi học sinh làm bài</span>
                  <span className="text-[11px] text-slate-500">
                    {manualQuestionDisplayMode === 'one_by_one'
                      ? 'Hiện từng câu hỏi độc lập trên màn hình giống phòng Live kèm nút Câu trước / Câu tiếp.'
                      : 'Hiện đầy đủ tất cả câu hỏi theo danh sách từng phần để học sinh cuộn xem.'}
                  </span>
                </div>
                <span
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-lg self-start sm:self-auto ${
                    manualQuestionDisplayMode === 'one_by_one'
                      ? 'bg-indigo-100 text-indigo-800'
                      : 'bg-blue-100 text-blue-800'
                  }`}
                >
                  {getExamQuestionDisplayModeLabel(manualQuestionDisplayMode)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    { mode: 'all', label: 'Hiện toàn bộ đề', desc: 'Danh sách đầy đủ theo từng phần' },
                    { mode: 'one_by_one', label: 'Hiện từng câu một (kiểu phòng Live)', desc: 'Mỗi lần hiện 1 câu, chuyển câu trước/tiếp' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => setManualQuestionDisplayMode(opt.mode)}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      manualQuestionDisplayMode === opt.mode
                        ? opt.mode === 'one_by_one'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-bold text-xs block">{opt.label}</span>
                    <span className={`text-[10px] block mt-0.5 ${manualQuestionDisplayMode === opt.mode ? 'text-white/90' : 'text-slate-500'}`}>
                      {opt.desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Hàng 2: Khối lớp, năm học, thời lượng, số lượt làm bài */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-700">Kho Đề / Khối Lớp</label>
                <select
                  value={manualGrade}
                  onChange={(e) => setManualGrade(parseExamGradeInput(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-semibold bg-white focus:border-blue-600 focus:outline-none"
                >
                  <option value={10}>Lớp 10</option>
                  <option value={11}>Lớp 11</option>
                  <option value={12}>Lớp 12</option>
                  <option value="tong_hop">Kho đề tổng hợp</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">Năm Học</label>
                <input
                  type="number"
                  value={manualYear}
                  onChange={(e) => setManualYear(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-semibold bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">Thời Lượng (phút)</label>
                <div className="relative">
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={manualDuration > 0 ? manualDuration : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '') {
                        setManualDuration(0);
                        return;
                      }
                      const num = Math.min(600, Math.max(0, parseInt(val, 10) || 0));
                      setManualDuration(num);
                    }}
                    onBlur={() => {
                      if (!manualDuration || manualDuration < 1) {
                        setManualDuration(90);
                      }
                    }}
                    placeholder="VD: 45, 90..."
                    className="w-full h-10 pl-3 pr-12 rounded-xl border border-slate-300 font-semibold bg-white focus:border-blue-600 focus:outline-none"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400 pointer-events-none">
                    phút
                  </span>
                </div>
              </div>

              {/* 1. GIỚI HẠN SỐ LƯỢT LÀM BÀI */}
              <div className="space-y-1">
                <label className="font-bold text-slate-700">Số Lượt Làm Bài</label>
                <select
                  value={manualMaxAttempts}
                  onChange={(e) => setManualMaxAttempts(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-semibold bg-white focus:border-blue-600 focus:outline-none"
                >
                  <option value={0}>Không giới hạn</option>
                  <option value={1}>1 lượt (Thi chính thức)</option>
                  <option value={2}>2 lượt</option>
                  <option value={3}>3 lượt</option>
                </select>
              </div>
            </div>

            {/* Hàng 2: 2. THỜI GIAN MỞ VÀ ĐÓNG ĐỀ THI */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualHasTimeWindow}
                    onChange={(e) => setManualHasTimeWindow(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  <Calendar size={15} className="text-blue-600" />
                  <span>Kích hoạt khung thời gian mở và đóng đề thi</span>
                </label>
                {manualHasTimeWindow && (
                  <span className="text-[11px] text-slate-500">
                    Học sinh chỉ được vào phòng thi trong khoảng thời gian này
                  </span>
                )}
              </div>

              {manualHasTimeWindow && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Thời Gian Mở Đề:</label>
                    <input
                      type="datetime-local"
                      value={manualOpenTime}
                      onChange={(e) => setManualOpenTime(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Thời Gian Đóng Đề:</label>
                    <input
                      type="datetime-local"
                      value={manualCloseTime}
                      onChange={(e) => setManualCloseTime(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-mono"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Hàng 3: 3. NƠI LƯU TRỮ MẶC ĐỊNH: KHO ĐỀ THI */}
            <div className="p-4 rounded-2xl bg-blue-50/50 border border-blue-200 flex items-start gap-3 text-xs">
              <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                <Layers size={15} />
              </div>
              <div className="space-y-0.5">
                <span className="font-extrabold text-blue-950 block">
                  {editingExamMeta && editingExamMeta.targetClassIds && editingExamMeta.targetClassIds.length > 0 && editingExamMeta.distributionType !== 'repository'
                    ? `Đang chỉnh sửa đề thi (hiện đã giao cho ${editingExamMeta.targetClassIds.length} nhóm lớp)`
                    : 'Nơi lưu trữ: Kho Đề Thi'}
                </span>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {editingExamMeta
                    ? 'Đề thi sau khi cập nhật vẫn giữ nguyên danh sách lớp đã giao. Để thay đổi lớp nhận đề, vui lòng thao tác tại Kho Đề Thi → Giao Cho Lớp.'
                    : 'Khi tạo đề mới, đề chỉ được tải lên Kho Đề Thi. Sau khi lưu, thầy/cô vào Kho Đề Thi để giao cho các nhóm lớp.'}
                </p>
              </div>
            </div>

            {/* Hàng 4: 4. BẬT/TẮT XEM ĐÁP ÁN & CHẾ ĐỘ HIỂN THỊ ĐIỂM KHI LÀM XONG */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs">
              <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualAllowViewAnswers}
                  onChange={(e) => setManualAllowViewAnswers(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500"
                />
                <Eye size={16} className="text-blue-600" />
                <span>Cho phép học sinh xem đáp án & lời giải chi tiết sau khi nộp bài</span>
              </label>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${manualAllowViewAnswers ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                {manualAllowViewAnswers ? 'Đang Bật' : 'Đang Tắt'}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-800 block">Chế độ cho học sinh biết điểm sau khi nộp bài</span>
                  <span className="text-[11px] text-slate-500">
                    {manualScoreVisibility === 'immediate'
                      ? 'Học sinh xem được tổng điểm và điểm từng phần ngay sau khi nộp bài.'
                      : manualScoreVisibility === 'after_close'
                      ? 'Điểm sẽ tạm ẩn, chỉ hiển thị sau khi hết giờ đóng đề hoặc giáo viên bấm công bố.'
                      : 'Ẩn hoàn toàn điểm số với học sinh (chỉ giáo viên xem được trong Bảng Điểm).'}
                  </span>
                </div>
                <span
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-lg self-start sm:self-auto ${
                    manualScoreVisibility === 'hidden'
                      ? 'bg-rose-100 text-rose-800'
                      : manualScoreVisibility === 'after_close'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {getExamScoreVisibilityLabel(manualScoreVisibility)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    { mode: 'immediate', label: 'Biết điểm ngay (Trước)', desc: 'Hiện ngay sau khi nộp' },
                    { mode: 'after_close', label: 'Biết điểm sau', desc: 'Sau khi đóng đề / GV mở' },
                    { mode: 'hidden', label: 'Không cho biết điểm', desc: 'Ẩn hoàn toàn với HS' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => setManualScoreVisibility(opt.mode)}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      manualScoreVisibility === opt.mode
                        ? opt.mode === 'hidden'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                          : opt.mode === 'after_close'
                          ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                          : 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-bold text-xs block">{opt.label}</span>
                    <span className={`text-[10px] block mt-0.5 ${manualScoreVisibility === opt.mode ? 'text-white/90' : 'text-slate-500'}`}>
                      {opt.desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Hàng 5: Ô KIỂM SOÁT MÀN HÌNH & CHỐNG GIAN LẬN */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-50/70 to-blue-50/50 border-2 border-indigo-200/80 space-y-3 text-xs shadow-2xs">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <label className="flex items-center gap-2.5 font-bold text-indigo-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualScreenMonitoring}
                    onChange={(e) => setManualScreenMonitoring(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                  />
                  <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <ShieldAlert size={16} />
                  </div>
                  <div>
                    <span className="text-sm font-black text-indigo-950 block">Ô Kiểm Soát Màn Hình & Chống Gian Lận</span>
                    <span className="text-[11px] font-normal text-indigo-800">
                      Bắt buộc toàn màn hình, giám sát chuyển tab và ghi nhật ký vi phạm
                    </span>
                  </div>
                </label>
                <div className="flex items-center gap-2">
                  <span className={`text-[11px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider ${
                    manualScreenMonitoring ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-200 text-slate-600'
                  }`}>
                    {manualScreenMonitoring ? 'ĐANG BẬT GIÁM SÁT' : 'LUYỆN TẬP TỰ DO'}
                  </span>
                </div>
              </div>

              {manualScreenMonitoring && (
                <div className="pt-2 border-t border-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-indigo-900 font-semibold text-[11px]">
                    <Monitor size={14} className="text-indigo-600 shrink-0" />
                    <span>Số lần rời màn hình tối đa trước khi tự động nộp bài:</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {[1, 2, 3, 5].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setManualMaxInfractions(cnt)}
                        className={`px-3 py-1 rounded-xl text-xs font-bold border transition-all ${
                          manualMaxInfractions === cnt
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs scale-105'
                            : 'bg-white text-slate-700 border-indigo-200 hover:bg-indigo-50'
                        }`}
                      >
                        {cnt} lần
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Statistics Bar: 4 phần thi chuẩn */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 tabular-nums">
            <div className="p-4 rounded-2xl bg-white border border-slate-200 text-center shadow-xs">
              <span className="text-[11px] text-slate-500 font-semibold block uppercase">Tổng Câu Hỏi</span>
              <span className="text-2xl font-black text-slate-900 font-mono mt-0.5 block">
                {manualQuestions.length}
              </span>
              <span className="text-[11px] text-blue-600 font-bold">
                {dynamicTotalPoints.toFixed(2)} điểm
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-center shadow-xs">
              <span className="text-[11px] text-blue-700 font-semibold block uppercase">Phần 1: MCQ (4 chọn 1)</span>
              <span className="text-2xl font-black text-blue-900 font-mono mt-0.5 block">
                {partCounts.part1}
              </span>
              <span className="text-[10px] text-blue-600 font-bold">4 phương án</span>
            </div>

            <div className="p-4 rounded-2xl bg-teal-50 border border-teal-200 text-center shadow-xs">
              <span className="text-[11px] text-teal-700 font-semibold block uppercase">Phần 2: Đúng / Sai</span>
              <span className="text-2xl font-black text-teal-900 font-mono mt-0.5 block">
                {partCounts.part2}
              </span>
              <span className="text-[10px] text-teal-600 font-bold">4 ý độc lập</span>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-center shadow-xs">
              <span className="text-[11px] text-amber-700 font-semibold block uppercase">Phần 3: Trả Lời Ngắn</span>
              <span className="text-2xl font-black text-amber-900 font-mono mt-0.5 block">
                {partCounts.part3}
              </span>
              <span className="text-[10px] text-amber-600 font-bold">≤ 4 ký tự</span>
            </div>

            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-center shadow-xs col-span-2 sm:col-span-1">
              <span className="text-[11px] text-emerald-700 font-semibold block uppercase">Phần 4: Tự Luận</span>
              <span className="text-2xl font-black text-emerald-900 font-mono mt-0.5 block">
                {partCounts.part4}
              </span>
              <span className="text-[10px] text-emerald-600 font-bold">Chấm tự luận</span>
            </div>
          </div>

          {/* Quick Action Strip */}
          <div className="bg-white p-4 rounded-3xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-500 mr-1">Thêm câu hỏi:</span>
              <button
                onClick={() => handleOpenAddQuestion('part_1_mcq')}
                className="px-3.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs border border-blue-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus size={14} />
                <span>+ Phần 1 (MCQ)</span>
              </button>
              <button
                onClick={() => handleOpenAddQuestion('part_2_true_false')}
                className="px-3.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 font-bold text-xs border border-teal-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus size={14} />
                <span>+ Phần 2 (Đúng/Sai)</span>
              </button>
              <button
                onClick={() => handleOpenAddQuestion('part_3_short_answer')}
                className="px-3.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold text-xs border border-amber-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus size={14} />
                <span>+ Phần 3 (Trả lời ngắn)</span>
              </button>
              <button
                onClick={() => handleOpenAddQuestion('part_4_essay')}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs border border-emerald-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus size={14} />
                <span>+ Phần 4 (Tự luận)</span>
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowClearAllModal(true)}
                className="px-3.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs border border-rose-200 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                title="Xóa toàn bộ câu hỏi để làm lại từ đầu"
              >
                <Trash2 size={14} />
                <span>Xóa Hết Câu Hỏi</span>
              </button>

              <button
                type="button"
                onClick={handleAutoNormalizePoints}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Chuẩn Hóa Điểm Bộ GD
              </button>

              <button
                onClick={handleRequestPublishExam}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 size={16} />
                <span>
                  {editingExamMeta
                    ? `Lưu Cập Nhật Đề (${dynamicTotalPoints.toFixed(2)}đ)`
                    : `Lưu Vào Kho Đề (${dynamicTotalPoints.toFixed(2)}đ)`}
                </span>
              </button>
            </div>
          </div>

          {/* Question List */}
          <div className="space-y-4">
            {manualQuestions.length === 0 ? (
              <div className="bg-white rounded-3xl border-2 border-dashed border-slate-200 p-8 sm:p-12 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto shadow-2xs">
                  <FileText size={28} />
                </div>
                <div className="space-y-1">
                  <h4 className="font-extrabold text-base text-slate-900">
                    Chưa có câu hỏi nào trong đề thi
                  </h4>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => handleOpenAddQuestion('part_1_mcq')}
                    className="px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs border border-blue-200 flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>+ Phần 1: Trắc Nghiệm 4 Chọn 1 (0.25đ)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddQuestion('part_2_true_false')}
                    className="px-4 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 font-bold text-xs border border-teal-200 flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>+ Phần 2: Đúng / Sai 4 Ý (1.0đ)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddQuestion('part_3_short_answer')}
                    className="px-4 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold text-xs border border-amber-200 flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>+ Phần 3: Trả Lời Ngắn (0.5đ)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddQuestion('part_4_essay')}
                    className="px-4 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs border border-emerald-200 flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>+ Phần 4: Tự Luận (2.0đ)</span>
                  </button>
                </div>
              </div>
            ) : (
              manualQuestions.map((q, idx) => (
                <div
                  key={q.id}
                  tabIndex={-1}
                  onPaste={(e) =>
                    handleCardImagePaste(e, (url) => handleUpdateManualQuestionImage(q.id, url))
                  }
                  className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-xs text-xs relative outline-none"
                >
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="w-7 h-7 rounded-lg bg-blue-600 text-white font-bold flex items-center justify-center text-xs">
                      {idx + 1}
                    </span>
                    <div className="inline-flex flex-wrap items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() =>
                          setManualQuestions((prev) =>
                            prev.map((item) => (item.id === q.id ? convertQuestionPart(item, 'part_1_mcq') : item))
                          )
                        }
                        className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                          q.part === 'part_1_mcq'
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                        }`}
                      >
                        Trắc nghiệm
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setManualQuestions((prev) =>
                            prev.map((item) => (item.id === q.id ? convertQuestionPart(item, 'part_2_true_false') : item))
                          )
                        }
                        className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                          q.part === 'part_2_true_false'
                            ? 'bg-teal-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                        }`}
                      >
                        Đúng / Sai
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setManualQuestions((prev) =>
                            prev.map((item) => (item.id === q.id ? convertQuestionPart(item, 'part_3_short_answer') : item))
                          )
                        }
                        className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                          q.part === 'part_3_short_answer'
                            ? 'bg-amber-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                        }`}
                      >
                        Trả lời ngắn
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setManualQuestions((prev) =>
                            prev.map((item) => (item.id === q.id ? convertQuestionPart(item, 'part_4_essay') : item))
                          )
                        }
                        className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                          q.part === 'part_4_essay'
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                        }`}
                      >
                        Tự luận
                      </button>
                    </div>
                    <span className="text-slate-400 font-mono">({q.points} điểm)</span>
                    {q.difficulty && (
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${DIFFICULTY_META[q.difficulty].colorClass}`}>
                        {DIFFICULTY_META[q.difficulty].shortLabel}
                      </span>
                    )}
                    {q.topic && (
                      <span className="text-[11px] font-semibold text-slate-500">· {q.topic}</span>
                    )}
                    {q.interactiveEmbed && (
                      <span className="text-[11px] font-bold text-indigo-600">· Mô phỏng: {q.interactiveEmbed.label}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleOpenEditQuestion(q)}
                      title="Sửa câu hỏi"
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                    >
                      <Edit2 size={15} />
                    </button>
                    <button
                      onClick={() =>
                        setQuestionToDelete({ id: q.id, questionNumber: idx + 1, prompt: q.prompt })
                      }
                      title="Xóa câu hỏi"
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {/* Question Prompt */}
                <div className="font-bold text-slate-900 text-sm leading-relaxed">
                  <MathView math={q.prompt} />
                </div>

                {/* Công thức LaTeX nếu có */}
                {q.latex && (
                  <div className="p-3 bg-slate-50 rounded-xl overflow-x-auto">
                    <MathView latex={q.latex} block />
                  </div>
                )}

                {/* Ảnh minh họa đề bài (cho phép dán trực tiếp Ctrl+V hoặc tải lên) */}
                <QuestionImagePasteZone
                  compact
                  questionNumber={idx + 1}
                  imageUrl={q.pdfAttachmentUrl || q.imageAttachment}
                  hasFigurePlaceholder={questionHasFigureHint(q.prompt, q.explanation)}
                  onChangeImage={(nextUrl) => handleUpdateManualQuestionImage(q.id, nextUrl)}
                />

                {/* Khối đáp án cắt cả khối */}
                {q.optionsAttachmentUrl && (
                  <div className="p-2 bg-teal-50 rounded-2xl border border-teal-200 inline-block max-w-full">
                    <ExamImage
                      src={q.optionsAttachmentUrl}
                      alt="Khối đáp án đã cắt"
                      className="max-h-44 max-w-full w-auto rounded-xl object-contain bg-white"
                    />
                  </div>
                )}

                {/* Tên file PDF đính kèm nếu có */}
                {q.pdfAttachmentName && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 font-semibold text-xs">
                    <Paperclip size={13} />
                    <span>Tài liệu đính kèm: {q.pdfAttachmentName}</span>
                  </div>
                )}

                {/* Render Options for Part 1 */}
                {q.part === 'part_1_mcq' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {q.options.map((opt) => (
                      <div
                        key={opt.key}
                        className={`p-2.5 rounded-xl border flex flex-col gap-1.5 ${
                          opt.key === q.correctAnswer
                            ? 'bg-emerald-50 border-emerald-300 font-bold text-emerald-900'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-md bg-white border border-slate-300 flex items-center justify-center font-bold text-[10px] shrink-0">
                            {opt.key}
                          </span>
                          {opt.text && (
                            <div className="flex-1 min-w-0 text-xs">
                              <MathView math={opt.text} />
                            </div>
                          )}
                        </div>
                        {opt.imageUrl && (
                          <div className="rounded border border-slate-200 bg-white p-1">
                            <ExamImage src={opt.imageUrl} alt={`Đáp án ${opt.key}`} className="max-h-20 max-w-full w-auto object-contain mx-auto" />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Render Items for Part 2 */}
                {q.part === 'part_2_true_false' && (
                  <div className="space-y-1.5 pt-1">
                    {q.items.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 flex-1 min-w-0 text-xs">
                            <span className="font-bold text-teal-700 shrink-0">{item.subKey})</span>
                            {item.text && (
                              <div className="flex-1 min-w-0">
                                <MathView math={item.text} />
                              </div>
                            )}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                              item.isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {item.isCorrect ? 'ĐÚNG' : 'SAI'}
                          </span>
                        </div>
                        {item.imageUrl && (
                          <div className="rounded border border-slate-200 bg-white p-1">
                            <ExamImage src={item.imageUrl} alt={`Ý ${item.subKey}`} className="max-h-20 max-w-full w-auto object-contain mx-auto" />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Render Answer for Part 3 */}
                {q.part === 'part_3_short_answer' && (
                  <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 flex items-center justify-between">
                    <span className="font-bold text-amber-900 text-xs">Đáp án ngắn:</span>
                    <span className="font-mono font-black text-amber-800 text-sm bg-white px-3 py-1 rounded-lg border border-amber-300">
                      {q.correctAnswer}
                    </span>
                  </div>
                )}

                {/* Render Summary for Part 4 (Tự luận) */}
                {q.part === 'part_4_essay' && (
                  <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-emerald-900 text-xs">Bài tập tự luận (Chấm thủ công bởi giáo viên)</span>
                      <span className="text-[11px] font-mono font-bold text-emerald-700">Tối đa {q.points}đ</span>
                    </div>
                    {q.sampleAnswer && (
                      <div className="text-[11px] text-emerald-950 bg-white/90 rounded-lg border border-emerald-200 px-2.5 py-2 leading-relaxed">
                        <span className="font-bold text-emerald-800">Hướng dẫn chấm / Đáp án mẫu: </span>
                        <MathView math={q.sampleAnswer} />
                      </div>
                    )}
                  </div>
                )}

                {/* Explanation */}
                {q.explanation && (
                  <div className="text-[11px] text-slate-500 pt-1 leading-relaxed">
                    <span className="font-bold text-slate-700">Lời giải chi tiết: </span>
                    <MathView math={q.explanation} />
                  </div>
                )}
              </div>
            ))
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODE 2: QUÉT ĐỀ BẰNG TỆP PDF HOẶC DÙNG NGÔN NGỮ LATEX BẰNG AI            */}
      {/* ========================================================================= */}
      {creationMode === 'ai_pdf' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Hộp cấu hình Nguồn Đề Thi & Bộ Bóc Tách */}
          <div
            onPaste={handleAiTabPaste}
            className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-6 shadow-xs"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg text-slate-900 flex items-center gap-2">
                  <Sparkles size={20} className="text-blue-600" />
                  <span>Quét & Nhận Diện Đề Thi Tự Động (AI Vision & LaTeX)</span>
                </h3>
              </div>

              {/* Chuyển đổi phương thức: File PDF hoặc Mã LaTeX */}
              <div className="flex bg-slate-100 p-1 rounded-2xl border border-slate-200 text-xs font-bold shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setAiInputMethod('pdf')}
                  className={`px-3.5 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                    aiInputMethod === 'pdf' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileUp size={14} />
                  <span>File PDF / Word / LaTeX</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAiInputMethod('latex')}
                  className={`px-3.5 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                    aiInputMethod === 'latex' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Code2 size={14} />
                  <span>Mã LaTeX</span>
                </button>
              </div>
            </div>

            {/* VÙNG NHẬP 1: TẢI FILE PDF, WORD HOẶC LATEX (HỖ TRỢ DRAG & DROP & PASTE) */}
            {aiInputMethod === 'pdf' && (
              <div className="space-y-3">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Tệp tài liệu đề thi PDF, Word hoặc Mã nguồn LaTeX *</span>
                  <span className="text-[11px] font-normal text-slate-400">Định dạng .pdf, .docx, .doc, ảnh, .tex, .txt (Không giới hạn dung lượng)</span>
                </label>

                {!aiPdfFile ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingPdf(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setIsDraggingPdf(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingPdf(false);
                      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                        handleProcessPdfFile(e.dataTransfer.files[0]);
                      }
                    }}
                    onClick={() => !isConvertingDocument && pdfExamInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-3xl p-8 sm:p-12 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-3 ${
                      isDraggingPdf
                        ? 'border-blue-500 bg-blue-50/70 scale-[0.99]'
                        : 'border-slate-300 hover:border-blue-400 bg-slate-50/60 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      ref={pdfExamInputRef}
                      type="file"
                      accept=".pdf,.docx,.doc,.tex,.txt,.latex,.ltx,text/plain,text/x-tex,application/x-tex,application/x-latex,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,image/*"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) {
                          handleProcessPdfFile(e.target.files[0]);
                          e.target.value = '';
                        }
                      }}
                    />
                    <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center shadow-xs">
                      {isConvertingDocument ? <Loader2 size={28} className="animate-spin" /> : <FileUp size={28} />}
                    </div>
                    <div>
                      <h4 className="font-extrabold text-sm text-slate-800">
                        {isConvertingDocument
                          ? 'Đang chuyển đổi tài liệu Word sang từng trang cắt câu hỏi...'
                          : 'Kéo thả file PDF, Word (.docx, .doc) hoặc mã nguồn LaTeX vào đây'}
                      </h4>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-12 h-12 rounded-xl flex items-center justify-center font-black text-xs shrink-0 shadow-xs ${
                          aiPdfFile.fileType === 'word'
                            ? 'bg-indigo-100 text-indigo-700'
                            : aiPdfFile.fileType === 'image'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-600'
                        }`}
                      >
                        {aiPdfFile.fileType === 'word' ? 'WORD' : aiPdfFile.fileType === 'image' ? 'ẢNH' : 'PDF'}
                      </div>
                      <div className="min-w-0">
                        <div className="font-extrabold text-xs text-slate-900 truncate">
                          {aiPdfFile.fileName}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Dung lượng: {aiPdfFile.fileSize}
                          {aiPdfFile.pageImages && aiPdfFile.pageImages.length > 0 ? ` · ${aiPdfFile.pageImages.length} trang` : ''} · Đã nạp thành công
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setCreationMode('crop_studio')}
                        className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5"
                      >
                        <Scissors size={14} />
                        <span>Mở Phòng Cắt Câu</span>
                      </button>
                      <button
                        type="button"
                        disabled={isConvertingDocument}
                        onClick={() => pdfExamInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-xl border border-blue-300 bg-white hover:bg-blue-50 text-blue-700 text-xs font-bold transition-colors disabled:opacity-50"
                      >
                        {isConvertingDocument ? 'Đang xử lý...' : 'Đổi Tệp Khác'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAiPdfFile(null);
                          if (pdfExamInputRef.current) pdfExamInputRef.current.value = '';
                        }}
                        className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-100 transition-colors"
                        title="Xóa tệp này"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <input
                      ref={pdfExamInputRef}
                      type="file"
                      accept=".pdf,.docx,.doc,.tex,.txt,.latex,.ltx,text/plain,text/x-tex,application/x-tex,application/x-latex,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,image/*"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) {
                          handleProcessPdfFile(e.target.files[0]);
                          e.target.value = '';
                        }
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {/* VÙNG NHẬP 2: NHẬP MÃ NGUỒN LATEX */}
            {aiInputMethod === 'latex' && (
              <div className="space-y-2.5">
                <input
                  ref={latexFileInputRef}
                  type="file"
                  accept=".tex,.txt,.latex,.ltx,text/plain,text/x-tex,application/x-tex,application/x-latex"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleProcessPdfFile(e.target.files[0]);
                      e.target.value = '';
                    }
                  }}
                />
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Code2 size={15} className="text-indigo-600" />
                    <span>Mã nguồn LaTeX của đề thi (hỗ trợ \begin&#123;ex&#125;, \choice, \choiceTF, \shortans, $...$) *</span>
                  </label>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => latexFileInputRef.current?.click()}
                      className="px-3 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-xs font-bold flex items-center gap-1.5 transition-colors shadow-2xs"
                      title="Chọn tệp .tex, .latex hoặc .txt từ máy tính"
                    >
                      <FileUp size={13} className="text-blue-600" />
                      <span>Tải Tệp .TEX / .TXT</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePasteClipboardToLatex}
                      className="px-3 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 transition-colors shadow-2xs"
                      title="Dán nhanh mã LaTeX từ bộ nhớ tạm (Clipboard)"
                    >
                      <ClipboardPaste size={13} className="text-indigo-600" />
                      <span>Dán Từ Bộ Nhớ Tạm</span>
                    </button>
                    {aiLatexText && (
                      <button
                        type="button"
                        onClick={handleNormalizeLatexSource}
                        className="px-3 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold flex items-center gap-1.5 transition-colors shadow-2xs"
                        title="Tự động chuyển ký hiệu toán Unicode (≤, ≥, ℝ, x², √...) và công thức trần sang $...$ chuẩn KaTeX"
                      >
                        <Wand2 size={13} className="text-emerald-600" />
                        <span>Chuẩn Hóa LaTeX</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleLoadSampleLatex}
                      className="px-3 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold flex items-center gap-1.5 transition-colors shadow-2xs"
                    >
                      <Sparkles size={13} className="text-amber-600" />
                      <span>Nạp Mã LaTeX Mẫu BGD 2025</span>
                    </button>
                    {aiLatexText && (
                      <button
                        type="button"
                        onClick={() => {
                          setAiLatexText('');
                          setAiParsedExam(null);
                          setAiScanError(null);
                          setShowLatexQuickPreview(false);
                          setAiExamTitle('');
                          setHasCustomAiTitle(false);
                        }}
                        className="px-2.5 py-1 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-semibold"
                      >
                        Xóa Trắng
                      </button>
                    )}
                  </div>
                </div>

                <LatexSymbolToolbar
                  targetRef={aiLatexTextareaRef}
                  value={aiLatexText}
                  onChange={(nextVal) => {
                    setAiLatexText(nextVal);
                    if (aiParsedExam) setAiParsedExam(null);
                    if (aiScanError) setAiScanError(null);
                  }}
                  mode="exam_source"
                />

                <div
                  className={`relative rounded-2xl transition-all ${
                    isDraggingLatex ? 'ring-2 ring-blue-500 bg-blue-50/40' : ''
                  }`}
                  onDragOver={(e) => {
                    if (e.dataTransfer?.types?.includes('Files')) {
                      e.preventDefault();
                      setIsDraggingLatex(true);
                    }
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setIsDraggingLatex(false);
                  }}
                  onDrop={(e) => {
                    if (e.dataTransfer?.files && e.dataTransfer.files[0]) {
                      e.preventDefault();
                      setIsDraggingLatex(false);
                      handleProcessPdfFile(e.dataTransfer.files[0]);
                    }
                  }}
                >
                  <textarea
                    ref={aiLatexTextareaRef}
                    rows={12}
                    value={aiLatexText}
                    onChange={(e) => {
                      setAiLatexText(e.target.value);
                      if (aiParsedExam) setAiParsedExam(null);
                      if (aiScanError) setAiScanError(null);
                    }}
                    placeholder={`% Dán mã nguồn LaTeX hoặc kéo thả tệp .tex / .txt vào đây. Ví dụ:\n\\section*{PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn}\n\\begin{ex}\nCâu 1. Cho hàm số $y = f(x)$ đồng biến trên khoảng nào?\n\\choice\n{\\True $(-\\infty; 1)$}\n{$(1; 3)$}\n{$(3; +\\infty)$}\n{$(0; 2)$}\n\\end{ex}`}
                    className="w-full p-4 rounded-2xl border border-slate-300 font-mono text-xs text-slate-800 bg-slate-900/5 focus:bg-white focus:border-blue-600 focus:outline-none leading-relaxed transition-all"
                  />
                  {isDraggingLatex && (
                    <div className="absolute inset-0 rounded-2xl bg-blue-50/90 border-2 border-dashed border-blue-500 flex items-center justify-center pointer-events-none">
                      <div className="text-xs font-extrabold text-blue-700 flex items-center gap-2">
                        <FileUp size={18} />
                        <span>Thả tệp mã nguồn LaTeX (.tex / .txt) vào đây</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    Quy ước: hỗ trợ <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">$...$</code>, <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">\(...\)</code>, <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">\immini</code>, <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">\begin&#123;tabular&#125;</code>, <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">\heva</code>, <code className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">\hoac</code> và tự nhận diện công thức trần.
                  </span>
                  {aiLatexText && (
                    <div className="flex flex-wrap items-center gap-2">
                      {latexLiveDiag.total > 0 && (
                        <>
                          <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-bold">
                            Nhận diện sơ bộ: {latexLiveDiag.total} câu (P1: {latexLiveDiag.p1} · P2: {latexLiveDiag.p2} · P3: {latexLiveDiag.p3}{latexLiveDiag.p4 > 0 ? ` · P4: ${latexLiveDiag.p4}` : ''})
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowLatexQuickPreview((prev) => !prev)}
                            className="px-2.5 py-0.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-bold flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Eye size={12} />
                            <span>{showLatexQuickPreview ? 'Ẩn xem trước' : 'Xem trước hiển thị'}</span>
                          </button>
                        </>
                      )}
                      {latexLiveDiag.issues.length > 0 && (
                        <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                          Lưu ý cú pháp ({latexLiveDiag.issues.length}): {latexLiveDiag.issues[0]}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {showLatexQuickPreview && latexLiveDiag.previewQuestions.length > 0 && (
                  <div className="mt-2 rounded-2xl border border-sky-200 bg-sky-50/40 p-4 space-y-3 max-h-80 overflow-y-auto">
                    <div className="flex items-center justify-between text-xs font-extrabold text-slate-900">
                      <span>Xem trước {Math.min(5, latexLiveDiag.previewQuestions.length)}/{latexLiveDiag.previewQuestions.length} câu nhận diện từ mã LaTeX</span>
                      <span className="text-[11px] font-semibold text-blue-700">Nhấn "Phân Tích & Bóc Tách Mã LaTeX" bên dưới để tạo đề hoàn chỉnh</span>
                    </div>
                    <div className="space-y-2.5">
                      {latexLiveDiag.previewQuestions.slice(0, 5).map((q, idx) => (
                        <div key={q.id || idx} className="rounded-xl bg-white border border-slate-200 p-3 text-xs space-y-2 shadow-2xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-extrabold text-blue-700">Câu {idx + 1}</span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-bold text-[10px]">
                              {q.part === 'part_1_mcq'
                                ? 'Phần I · Trắc nghiệm'
                                : q.part === 'part_2_true_false'
                                ? 'Phần II · Đúng/Sai'
                                : q.part === 'part_3_short_answer'
                                ? 'Phần III · Trả lời ngắn'
                                : 'Phần IV · Tự luận'}
                            </span>
                          </div>
                          <div className="text-slate-900 leading-relaxed">
                            <MathView math={q.prompt} />
                          </div>
                          {q.part === 'part_1_mcq' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                              {q.options.map((opt) => (
                                <div
                                  key={opt.key}
                                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] ${
                                    opt.key === q.correctAnswer
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-semibold'
                                      : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  <span className="font-bold mr-1">{opt.key}.</span>
                                  <MathView math={opt.text} />
                                </div>
                              ))}
                            </div>
                          )}
                          {q.part === 'part_2_true_false' && (
                            <div className="space-y-1 pt-1">
                              {q.items.map((item) => (
                                <div key={item.id} className="flex items-start justify-between gap-2 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                                  <div>
                                    <span className="font-bold mr-1">{item.subKey})</span>
                                    <MathView math={item.text} />
                                  </div>
                                  <span className={`px-1.5 py-0.5 rounded font-bold shrink-0 text-[10px] ${item.isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                    {item.isCorrect ? 'Đúng' : 'Sai'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                          {q.part === 'part_3_short_answer' && (
                            <div className="text-[11px] font-bold text-emerald-700">
                              Đáp số: <span className="font-mono px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200">{q.correctAnswer}</span>
                            </div>
                          )}
                          {q.part === 'part_4_essay' && (
                            <div className="text-[11px] font-semibold text-emerald-700 bg-emerald-50/60 px-2.5 py-1 rounded-lg border border-emerald-200">
                              Câu hỏi tự luận · {q.points}đ
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* CẤU HÌNH THÔNG SỐ ĐỀ THI QUÉT ĐƯỢC */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 text-xs pt-2 border-t border-slate-100">
              <div className="md:col-span-6 space-y-1">
                <label className="font-bold text-slate-700">Tên Đề Thi *</label>
                <input
                  type="text"
                  value={aiExamTitle}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setAiExamTitle(nextTitle);
                    setHasCustomAiTitle(nextTitle.trim().length > 0);
                    setAiParsedExam((prev) => (prev ? { ...prev, title: nextTitle } : prev));
                    if (aiScanError) setAiScanError(null);
                  }}
                  placeholder="Nhập tên đề thi (để trống sẽ tự nhận diện từ tệp / mã LaTeX)..."
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-300 font-semibold focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="md:col-span-3 space-y-1">
                <label className="font-bold text-slate-700">Kho Đề / Khối Lớp *</label>
                <select
                  value={aiGrade}
                  onChange={(e) => {
                    const nextGrade = parseExamGradeInput(e.target.value);
                    setAiGrade(nextGrade);
                    setHasCustomAiGrade(true);
                    setAiParsedExam((prev) => (prev ? { ...prev, grade: nextGrade } : prev));
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-bold focus:border-blue-600 focus:outline-none bg-white cursor-pointer"
                >
                  <option value={10}>Lớp 10 (Chương trình mới)</option>
                  <option value={11}>Lớp 11 (Chương trình mới)</option>
                  <option value={12}>Lớp 12 (Tốt Nghiệp THPT)</option>
                  <option value="tong_hop">Kho đề tổng hợp</option>
                </select>
              </div>

              <div className="md:col-span-3 space-y-1">
                <label className="font-bold text-slate-700">Thời Gian Làm Bài *</label>
                <div className="relative">
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={aiDuration > 0 ? aiDuration : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '') {
                        setAiDuration(0);
                        return;
                      }
                      const num = Math.min(600, Math.max(0, parseInt(val, 10) || 0));
                      setAiDuration(num);
                      if (num >= 1) {
                        setAiParsedExam((prev) => (prev ? { ...prev, durationMinutes: num } : prev));
                      }
                    }}
                    onBlur={() => {
                      if (!aiDuration || aiDuration < 1) {
                        setAiDuration(90);
                        setAiParsedExam((prev) => (prev ? { ...prev, durationMinutes: 90 } : prev));
                      }
                    }}
                    placeholder="VD: 45, 90..."
                    className="w-full h-10 pl-3 pr-12 rounded-xl border border-slate-300 font-bold bg-white focus:border-blue-600 focus:outline-none"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400 pointer-events-none">
                    phút
                  </span>
                </div>
              </div>
            </div>

            {/* Ô KIỂM SOÁT MÀN HÌNH & CHỐNG GIAN LẬN (QUÉT ĐỀ) */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-50/70 to-blue-50/50 border-2 border-indigo-200/80 space-y-3 text-xs shadow-2xs">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <label className="flex items-center gap-2.5 font-bold text-indigo-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiScreenMonitoring}
                    onChange={(e) => setAiScreenMonitoring(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                  />
                  <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <ShieldAlert size={16} />
                  </div>
                  <div>
                    <span className="text-sm font-black text-indigo-950 block">Ô Kiểm Soát Màn Hình & Chống Gian Lận</span>
                    <span className="text-[11px] font-normal text-indigo-800">
                      Bắt buộc toàn màn hình, giám sát chuyển tab và ghi nhật ký vi phạm
                    </span>
                  </div>
                </label>
                <div className="flex items-center gap-2">
                  <span className={`text-[11px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider ${
                    aiScreenMonitoring ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-200 text-slate-600'
                  }`}>
                    {aiScreenMonitoring ? 'ĐANG BẬT GIÁM SÁT' : 'LUYỆN TẬP TỰ DO'}
                  </span>
                </div>
              </div>

              {aiScreenMonitoring && (
                <div className="pt-2 border-t border-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-indigo-900 font-semibold text-[11px]">
                    <Monitor size={14} className="text-indigo-600 shrink-0" />
                    <span>Số lần rời màn hình tối đa trước khi tự động nộp bài:</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {[1, 2, 3, 5].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setAiMaxInfractions(cnt)}
                        className={`px-3 py-1 rounded-xl text-xs font-bold border transition-all ${
                          aiMaxInfractions === cnt
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs scale-105'
                            : 'bg-white text-slate-700 border-indigo-200 hover:bg-indigo-50'
                        }`}
                      >
                        {cnt} lần
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* THÔNG BÁO LỖI NẾU CÓ */}
            {aiScanError && (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 animate-in fade-in">
                <AlertTriangle size={18} className="shrink-0 text-rose-600" />
                <span>{aiScanError}</span>
              </div>
            )}

            {/* TRẠNG THÁI ĐANG QUÉT */}
            {isAiScanning && (
              <div className="p-5 rounded-2xl bg-blue-50/80 border border-blue-200 text-blue-900 text-xs space-y-2 animate-pulse">
                <div className="font-bold flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin text-blue-600" />
                  <span>Đang phân tích nội dung đề thi...</span>
                </div>
                <p className="text-slate-600 text-[11px]">{aiScanStatusText}</p>
              </div>
            )}

            {/* NÚT THỰC THI QUÉT ĐỀ */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isAiScanning}
                onClick={handleScanExamWithAi}
                className={`w-full sm:w-auto px-6 py-3 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all ${
                  isAiScanning
                    ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                    : 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-500/25 hover:scale-[1.01]'
                }`}
              >
                {isAiScanning ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Đang Phân Tích Đề Thi...</span>
                  </>
                ) : aiInputMethod === 'latex' ? (
                  <>
                    <Code2 size={16} />
                    <span>Phân Tích &amp; Bóc Tách Mã LaTeX</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={16} />
                    <span>Quét &amp; Bóc Tách Đề Bằng AI</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* HIỂN THỊ KẾT QUẢ ĐÃ BÓC TÁCH & XEM TRƯỚC BỘ CÂU HỎI                       */}
          {/* ========================================================================= */}
          {aiParsedExam && (
            <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-6 shadow-xs animate-in fade-in duration-300">
              {/* Thanh tiêu đề kết quả */}
              <div className="p-5 rounded-2xl bg-emerald-50/80 border border-emerald-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-600 text-white shadow-xs">
                      {aiScanSource || 'Đã Bóc Tách Thành Công'}
                    </span>
                    <select
                      value={aiGrade}
                      onChange={(e) => {
                        const nextGrade = parseExamGradeInput(e.target.value);
                        setAiGrade(nextGrade);
                        setHasCustomAiGrade(true);
                        setAiParsedExam((prev) => (prev ? { ...prev, grade: nextGrade } : prev));
                      }}
                      title="Chọn Kho Đề / Khối Lớp lưu đề thi"
                      className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white text-emerald-800 border border-emerald-300 focus:border-emerald-600 focus:outline-none cursor-pointer"
                    >
                      <option value={10}>Lớp 10</option>
                      <option value={11}>Lớp 11</option>
                      <option value={12}>Lớp 12</option>
                      <option value="tong_hop">Kho đề tổng hợp</option>
                    </select>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white text-emerald-800 border border-emerald-200">
                      {aiParsedExam.durationMinutes} phút
                    </span>
                  </div>
                  <div className="flex items-center gap-2 max-w-xl">
                    <input
                      type="text"
                      value={aiExamTitle}
                      onChange={(e) => {
                        const nextTitle = e.target.value;
                        setAiExamTitle(nextTitle);
                        setHasCustomAiTitle(nextTitle.trim().length > 0);
                        setAiParsedExam((prev) => (prev ? { ...prev, title: nextTitle } : prev));
                        if (aiScanError) setAiScanError(null);
                      }}
                      placeholder="Nhập tên đề thi..."
                      className="w-full px-3 py-1.5 rounded-xl border border-emerald-300 bg-white/95 font-black text-sm sm:text-base text-emerald-950 focus:border-emerald-600 focus:outline-none shadow-2xs"
                    />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-emerald-800 font-semibold flex-wrap">
                    <span>Tổng: <strong>{aiParsedExam.questions.length} câu</strong></span>
                    <span>·</span>
                    <span>Phần I: <strong>{aiParsedExam.questions.filter(q => q.part === 'part_1_mcq').length} câu</strong></span>
                    <span>·</span>
                    <span>Phần II: <strong>{aiParsedExam.questions.filter(q => q.part === 'part_2_true_false').length} câu</strong></span>
                    <span>·</span>
                    <span>Phần III: <strong>{aiParsedExam.questions.filter(q => q.part === 'part_3_short_answer').length} câu</strong></span>
                    {aiParsedExam.questions.some(q => q.part === 'part_4_essay') && (
                      <>
                        <span>·</span>
                        <span>Phần IV (Tự luận): <strong>{aiParsedExam.questions.filter(q => q.part === 'part_4_essay').length} câu</strong></span>
                      </>
                    )}
                    <span>·</span>
                    <span className="font-mono text-emerald-900 font-extrabold text-sm">
                      Tổng điểm: {aiParsedExam.totalPoints.toFixed(2)}đ
                    </span>
                  </div>
                </div>

                {/* Các nút hành động chính */}
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <button
                    type="button"
                    onClick={handleTransferToManualEditor}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                    title="Chuyển sang trình tạo đề thủ công để thêm, sửa, xóa chi tiết từng câu"
                  >
                    <Edit2 size={14} />
                    <span>Chuyển Trình Soạn Đề</span>
                    <ArrowRight size={14} />
                  </button>

                  <button
                    type="button"
                    disabled={isPublishingAiExam}
                    onClick={handleDirectPublishAiExam}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                    title="Lưu đề thi trực tiếp vào Kho Đề Thi"
                  >
                    {isPublishingAiExam ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                    <span>{isPublishingAiExam ? 'Đang Lưu & Đồng Bộ Ảnh...' : 'Lưu Vào Kho Đề Ngay'}</span>
                  </button>
                </div>
              </div>

              {/* HỘP CẤU HÌNH LƯU TRỮ ĐỀ THI */}
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-3">
                  <div className="flex items-center gap-2 font-bold text-slate-800">
                    <SlidersHorizontal size={16} className="text-blue-600" />
                    <span>Cấu Hình Lưu Vào Kho Đề Thi</span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Đề thi mới tạo được lưu vào Kho Đề Thi trước khi giao cho các nhóm lớp
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                  {/* Nơi lưu trữ cố định: Kho Đề Thi */}
                  <div className="md:col-span-8 p-3 rounded-xl bg-blue-50/70 border border-blue-200 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                      <Layers size={15} />
                    </div>
                    <div>
                      <span className="font-extrabold text-blue-950 block">
                        Lưu vào: {formatExamGradeLabel(aiParsedExam.grade, 'full')}
                      </span>
                      <span className="text-[11px] text-slate-600">
                        Sau khi lưu, vào Kho Đề Thi → bấm Giao lớp để giao cho các nhóm lớp.
                      </span>
                    </div>
                  </div>

                  {/* Số lượt làm bài */}
                  <div className="md:col-span-4 space-y-1.5">
                    <label className="font-bold text-slate-700 block">Số lượt làm bài tối đa:</label>
                    <select
                      value={aiMaxAttempts}
                      onChange={(e) => setAiMaxAttempts(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-semibold focus:border-blue-600 focus:outline-none"
                    >
                      <option value={1}>1 lượt (Thi chính thức)</option>
                      <option value={2}>2 lượt thi</option>
                      <option value={3}>3 lượt thi</option>
                      <option value={0}>Không giới hạn lượt làm</option>
                    </select>
                  </div>
                </div>

                {/* Chế độ hiển thị điểm khi học sinh nộp bài */}
                <div className="pt-2 border-t border-slate-200/60 space-y-2">
                  <label className="font-bold text-slate-700 block">
                    Chế độ cho học sinh biết điểm sau khi nộp bài:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { mode: 'immediate', label: 'Biết điểm ngay' },
                        { mode: 'after_close', label: 'Biết điểm sau' },
                        { mode: 'hidden', label: 'Không cho biết điểm' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.mode}
                        type="button"
                        onClick={() => setAiScoreVisibility(opt.mode)}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                          aiScoreVisibility === opt.mode
                            ? opt.mode === 'hidden'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                              : opt.mode === 'after_close'
                              ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                              : 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Kiểu hiển thị câu hỏi khi làm bài */}
                <div className="pt-2 border-t border-slate-200/60 space-y-2">
                  <label className="font-bold text-slate-700 block">
                    Cách hiển thị đầu bài khi học sinh làm bài:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(
                      [
                        { mode: 'all', label: 'Hiện toàn bộ đề (danh sách)' },
                        { mode: 'one_by_one', label: 'Hiện từng câu một (kiểu phòng Live)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.mode}
                        type="button"
                        onClick={() => setAiQuestionDisplayMode(opt.mode)}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                          aiQuestionDisplayMode === opt.mode
                            ? opt.mode === 'one_by_one'
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Danh sách các câu hỏi xem trước & chỉnh sửa trực tiếp */}
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-extrabold text-sm text-slate-800">
                      Danh Sách Câu Hỏi Đã Bóc Tách ({aiParsedExam.questions.length} câu)
                    </h4>
                    {(() => {
                      const attachedCount = aiParsedExam.questions.filter((q) => Boolean(q.pdfAttachmentUrl || q.imageAttachment)).length;
                      const figureHintCount = aiParsedExam.questions.filter(
                        (q) => !q.pdfAttachmentUrl && !q.imageAttachment && questionHasFigureHint(q.prompt, q.explanation)
                      ).length;
                      return (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                            Đã gắn ảnh: {attachedCount}/{aiParsedExam.questions.length} câu
                          </span>
                          {figureHintCount > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                              {figureHintCount} câu có vị trí hình vẽ
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const anyEditing = aiParsedExam.questions.some((q) => editingAiQuestionIds[q.id]);
                        const nextMap: Record<string, boolean> = {};
                        if (!anyEditing) {
                          aiParsedExam.questions.forEach((q) => {
                            nextMap[q.id] = true;
                          });
                        }
                        setEditingAiQuestionIds(nextMap);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 size={12} />
                      <span>
                        {aiParsedExam.questions.some((q) => editingAiQuestionIds[q.id])
                          ? 'Thu gọn chỉnh sửa tất cả'
                          : 'Mở sửa trực tiếp tất cả'}
                      </span>
                    </button>
                    <span className="text-[11px] text-slate-500">
                      Bấm <strong className="text-slate-700">Sửa trực tiếp</strong> trên từng câu hoặc nhấn <strong className="text-slate-700">Ctrl + V</strong> để dán ảnh
                    </span>
                  </div>
                </div>

                <div className="space-y-4">
                  {aiParsedExam.questions.map((question, index) => (
                    <AiParsedQuestionCard
                      key={question.id}
                      question={question}
                      index={index}
                      isEditing={Boolean(editingAiQuestionIds[question.id])}
                      onToggleEdit={handleToggleAiQuestionEdit}
                      onChangeQuestion={handleUpdateAiQuestion}
                      onUpdateImage={handleUpdateAiQuestionImage}
                      onDeleteQuestion={handleDeleteAiQuestion}
                      onCardPaste={handleCardImagePaste}
                    />
                  ))}
                </div>

                {/* Thêm nhanh câu hỏi trực tiếp trong màn hình LaTeX */}
                <div className="p-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-700">Thêm câu hỏi trực tiếp vào đề:</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAddAiQuestion('part_1_mcq')}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>Phần I (4 chọn 1)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddAiQuestion('part_2_true_false')}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-teal-50 text-teal-700 border border-teal-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>Phần II (Đúng/Sai)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddAiQuestion('part_3_short_answer')}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-50 text-amber-700 border border-amber-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>Phần III (Trả lời ngắn)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddAiQuestion('part_4_essay')}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>Phần IV (Tự luận)</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Thanh nút cuối trang */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-100 flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setAiParsedExam(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold"
                >
                  Quét Lại Đề Khác
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTransferToManualEditor}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                  >
                    <Edit2 size={14} />
                    <span>Chuyển Sang Trình Soạn Đề Thủ Công</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPublishingAiExam}
                    onClick={handleDirectPublishAiExam}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                  >
                    {isPublishingAiExam ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                    <span>{isPublishingAiExam ? 'Đang Lưu & Đồng Bộ Ảnh...' : 'Lưu Vào Kho Đề Ngay'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL THÊM / SỬA CÂU HỎI (HỖ TRỢ DÁN ẢNH CLIPBOARD & FILE PDF)            */}
      {/* ========================================================================= */}
      {showQuestionModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onPaste={handlePasteImageFromClipboard}
        >
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 space-y-5 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-base text-slate-900">
                {editingQuestionId ? 'Chỉnh Sửa Câu Hỏi' : 'Thêm Câu Hỏi Mới Vào Đề Thi'}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearQuestionModalFields}
                  className="px-2.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1.5 transition-colors shadow-2xs"
                  title="Xóa hết toàn bộ nội dung ô nhập để làm lại"
                >
                  <Trash2 size={13} />
                  <span>Xóa Hết Ô Nhập</span>
                </button>
                <button
                  onClick={() => setShowQuestionModal(false)}
                  className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Chọn Loại Câu Hỏi (4 phần thi chuẩn) */}
            <div className="space-y-1 text-xs">
              <label className="font-bold text-slate-700">Chọn cấu trúc phần thi:</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setModalPart('part_1_mcq');
                    if (!editingQuestionId) setModalPoints(0.25);
                  }}
                  className={`p-2.5 rounded-xl border font-bold text-xs transition-all cursor-pointer ${
                    modalPart === 'part_1_mcq'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Phần 1: MCQ (0.25đ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalPart('part_2_true_false');
                    if (!editingQuestionId) setModalPoints(1.0);
                  }}
                  className={`p-2.5 rounded-xl border font-bold text-xs transition-all cursor-pointer ${
                    modalPart === 'part_2_true_false'
                      ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Phần 2: Đúng/Sai (1.0đ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalPart('part_3_short_answer');
                    if (!editingQuestionId) setModalPoints(0.5);
                  }}
                  className={`p-2.5 rounded-xl border font-bold text-xs transition-all cursor-pointer ${
                    modalPart === 'part_3_short_answer'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Phần 3: Ngắn (0.5đ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalPart('part_4_essay');
                    if (!editingQuestionId) setModalPoints(2.0);
                  }}
                  className={`p-2.5 rounded-xl border font-bold text-xs transition-all cursor-pointer ${
                    modalPart === 'part_4_essay'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Phần 4: Tự Luận (2.0đ)
                </button>
              </div>
            </div>

            {/* Điểm số */}
            <div className="space-y-1 text-xs">
              <label className="font-bold text-slate-700">Điểm số cho câu hỏi này:</label>
              <input
                type="number"
                step="0.05"
                value={modalPoints}
                onChange={(e) => setModalPoints(parseFloat(e.target.value) || 0.25)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold"
              />
            </div>

            {/* Nội dung đề bài & Hỗ trợ Dán ảnh clipboard + LaTeX */}
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="font-bold text-slate-700 block">Nội dung câu hỏi (Prompt) *</label>
                <span className="text-[11px] text-slate-500">
                  Công thức trong câu bọc bằng <code className="font-mono px-1 bg-slate-100 rounded text-slate-700">$...$</code> (VD: <code className="font-mono">$y = x^3 - 3x$</code>)
                </span>
              </div>
              <LatexSymbolToolbar
                targetRef={promptInputRef}
                value={modalPrompt}
                onChange={setModalPrompt}
                mode="inline"
              />
              <textarea
                ref={promptInputRef}
                rows={3}
                value={modalPrompt}
                onChange={(e) => setModalPrompt(e.target.value)}
                onPaste={handlePasteImageFromClipboard}
                placeholder="VD: Tìm giá trị cực tiểu của hàm số $y = x^3 - 3x + 2$ trên đoạn $[0; 2]$."
                className="w-full p-3 rounded-xl border border-slate-300 text-xs focus:border-blue-600 focus:outline-none font-mono sm:font-sans"
              />
              {modalPrompt && <LatexLivePreview value={modalPrompt} />}
            </div>

            {/* ĐÍNH KÈM / DÁN FILE ẢNH & FILE PDF */}
            <div className="space-y-2 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
              <span className="font-bold text-slate-700 block">Đính kèm ảnh minh họa hoặc file tài liệu:</span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="file"
                  ref={imageInputRef}
                  onChange={handleImageFileChange}
                  accept="image/*"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold flex items-center gap-1.5"
                >
                  <ImageIcon size={14} className="text-blue-600" />
                  <span>Tải Ảnh Lên (PNG/JPG)</span>
                </button>

                <input
                  type="file"
                  ref={pdfInputRef}
                  onChange={handlePdfFileChange}
                  accept=".pdf"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => pdfInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold flex items-center gap-1.5"
                >
                  <Paperclip size={14} className="text-amber-600" />
                  <span>Đính Kèm File PDF</span>
                </button>

                {/* Preset hình học mẫu */}
                <button
                  type="button"
                  onClick={() => {
                    const oxyzSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="340" viewBox="0 0 520 340"><rect width="520" height="340" fill="#ffffff"/><defs><marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#1e293b"/></marker></defs><g stroke="#e2e8f0" stroke-width="1"><line x1="0" y1="220" x2="520" y2="220"/><line x1="210" y1="0" x2="210" y2="340"/></g><line x1="210" y1="220" x2="105" y2="310" stroke="#1e293b" stroke-width="2" marker-end="url(#arr)"/><line x1="210" y1="220" x2="435" y2="220" stroke="#1e293b" stroke-width="2" marker-end="url(#arr)"/><line x1="210" y1="220" x2="210" y2="32" stroke="#1e293b" stroke-width="2" marker-end="url(#arr)"/><polygon points="210,220 335,220 265,280 140,280" fill="#dbeafe" fill-opacity="0.45" stroke="#2563eb" stroke-width="1.8"/><line x1="210" y1="220" x2="210" y2="90" stroke="#dc2626" stroke-width="2.2"/><line x1="210" y1="90" x2="335" y2="220" stroke="#2563eb" stroke-width="2"/><line x1="210" y1="90" x2="265" y2="280" stroke="#2563eb" stroke-width="2"/><line x1="210" y1="90" x2="140" y2="280" stroke="#2563eb" stroke-width="2"/><line x1="210" y1="220" x2="265" y2="280" stroke="#64748b" stroke-width="1.4" stroke-dasharray="5 4"/><line x1="140" y1="280" x2="335" y2="220" stroke="#64748b" stroke-width="1.4" stroke-dasharray="5 4"/><circle cx="210" cy="90" r="4" fill="#dc2626"/><circle cx="210" cy="220" r="3.5" fill="#1e293b"/><circle cx="335" cy="220" r="3.5" fill="#2563eb"/><circle cx="265" cy="280" r="3.5" fill="#2563eb"/><circle cx="140" cy="280" r="3.5" fill="#2563eb"/><text x="95" y="325" font-family="sans-serif" font-size="16" font-weight="bold" fill="#0f172a">x</text><text x="442" y="226" font-family="sans-serif" font-size="16" font-weight="bold" fill="#0f172a">y</text><text x="218" y="38" font-family="sans-serif" font-size="16" font-weight="bold" fill="#0f172a">z</text><text x="192" y="212" font-family="sans-serif" font-size="14" font-weight="bold" fill="#0f172a">A(O)</text><text x="195" y="84" font-family="sans-serif" font-size="15" font-weight="bold" fill="#dc2626">S</text><text x="122" y="294" font-family="sans-serif" font-size="14" font-weight="bold" fill="#1d4ed8">B</text><text x="266" y="298" font-family="sans-serif" font-size="14" font-weight="bold" fill="#1d4ed8">C</text><text x="342" y="213" font-family="sans-serif" font-size="14" font-weight="bold" fill="#1d4ed8">D</text></svg>`;
                    setModalImageAttachment(`data:image/svg+xml;utf8,${encodeURIComponent(oxyzSvg)}`);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold flex items-center gap-1.5"
                >
                  <Compass size={14} />
                  <span>Lấy Hình 3D Oxyz Mẫu</span>
                </button>
              </div>

              {/* Preview ảnh đính kèm */}
              {modalImageAttachment && (
                <div className="relative inline-block mt-2">
                  <ExamImage
                    src={modalImageAttachment}
                    alt="Preview ảnh đính kèm"
                    className="max-h-36 rounded-xl border border-slate-200 object-contain bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setModalImageAttachment(null)}
                    className="absolute -top-2 -right-2 p-1 rounded-full bg-rose-600 text-white shadow-xs"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}

              {/* Preview ảnh khối đáp án đã cắt */}
              {modalOptionsAttachmentUrl && (
                <div className="relative inline-block mt-2 ml-2">
                  <div className="p-1 rounded-xl border border-teal-200 bg-teal-50 inline-block">
                    <ExamImage
                      src={modalOptionsAttachmentUrl}
                      alt="Preview khối đáp án"
                      className="max-h-36 rounded-lg object-contain bg-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalOptionsAttachmentUrl(null)}
                    className="absolute -top-2 -right-2 p-1 rounded-full bg-rose-600 text-white shadow-xs"
                    title="Xóa khối đáp án"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}

              {modalPdfName && (
                <div className="flex items-center justify-between p-2 rounded-xl bg-white border border-slate-200 mt-2">
                  <div className="flex items-center gap-2">
                    <Paperclip size={14} className="text-amber-600" />
                    <span className="font-semibold text-slate-800">{modalPdfName}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalPdfName(null)}
                    className="text-rose-500 hover:text-rose-700"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
            </div>

            {/* Công thức LaTeX */}
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="font-bold text-slate-700">Công thức LaTeX hiển thị riêng (Tùy chọn)</label>
                <span className="text-[11px] text-slate-500">
                  Nhập trực tiếp công thức, không cần bọc <code className="font-mono">$</code>
                </span>
              </div>
              <LatexSymbolToolbar
                targetRef={latexInputRef}
                value={modalLatex}
                onChange={setModalLatex}
                mode="formula"
              />
              <input
                ref={latexInputRef}
                type="text"
                value={modalLatex}
                onChange={(e) => setModalLatex(e.target.value)}
                placeholder="VD: f'(x) = 3x^2 - 6x hoặc \heva{x+y=2 \\ x-y=0}"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-xs focus:border-blue-600 focus:outline-none"
              />
              {modalLatex && <LatexLivePreview value={modalLatex} block label="Xem trước công thức khối" />}
            </div>

            {/* Form riêng theo từng phần */}
            {modalPart === 'part_1_mcq' && (
              <div className="space-y-2.5 p-3.5 rounded-2xl bg-blue-50/40 border border-blue-200 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-bold text-blue-900">4 Phương án (A, B, C, D) — đang chèn nhanh vào: {focusedMcqKey}</span>
                  <span className="text-[11px] text-blue-700/80">Bấm chữ cái để chọn đáp án đúng</span>
                </div>
                <LatexSymbolToolbar
                  targetRef={{ current: optionInputRefs.current[`mcq_${focusedMcqKey}`] || null }}
                  value={
                    focusedMcqKey === 'A'
                      ? modalOptA
                      : focusedMcqKey === 'B'
                      ? modalOptB
                      : focusedMcqKey === 'C'
                      ? modalOptC
                      : modalOptD
                  }
                  onChange={(nextVal) => {
                    if (focusedMcqKey === 'A') setModalOptA(nextVal);
                    else if (focusedMcqKey === 'B') setModalOptB(nextVal);
                    else if (focusedMcqKey === 'C') setModalOptC(nextVal);
                    else setModalOptD(nextVal);
                  }}
                  mode="inline"
                />
                {[
                  { key: 'A' as const, val: modalOptA, set: setModalOptA },
                  { key: 'B' as const, val: modalOptB, set: setModalOptB },
                  { key: 'C' as const, val: modalOptC, set: setModalOptC },
                  { key: 'D' as const, val: modalOptD, set: setModalOptD },
                ].map((item) => (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setModalCorrectMcq(item.key)}
                        className={`w-7 h-7 rounded-lg font-bold text-xs flex items-center justify-center transition-all shrink-0 ${
                          modalCorrectMcq === item.key
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'bg-white border border-slate-300 text-slate-700'
                        }`}
                      >
                        {item.key}
                      </button>
                      <input
                        ref={(el) => {
                          optionInputRefs.current[`mcq_${item.key}`] = el;
                        }}
                        type="text"
                        value={item.val}
                        onFocus={() => setFocusedMcqKey(item.key)}
                        onChange={(e) => item.set(e.target.value)}
                        placeholder={`Phương án ${item.key} (VD: $x = \\frac{1}{2}$)`}
                        className="flex-1 h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono text-xs focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    {item.val && /[$\\^_=<>]/.test(item.val) && (
                      <div className="ml-9 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs text-slate-800">
                        <MathView math={item.val} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {modalPart === 'part_2_true_false' && (
              <div className="space-y-2.5 p-3.5 rounded-2xl bg-teal-50/40 border border-teal-200 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-bold text-teal-900">4 Mệnh đề Đúng / Sai (a, b, c, d) — đang chèn vào ý: {focusedTfKey})</span>
                </div>
                <LatexSymbolToolbar
                  targetRef={{ current: optionInputRefs.current[`tf_${focusedTfKey}`] || null }}
                  value={
                    focusedTfKey === 'a'
                      ? modalTfA.text
                      : focusedTfKey === 'b'
                      ? modalTfB.text
                      : focusedTfKey === 'c'
                      ? modalTfC.text
                      : modalTfD.text
                  }
                  onChange={(nextVal) => {
                    if (focusedTfKey === 'a') setModalTfA({ ...modalTfA, text: nextVal });
                    else if (focusedTfKey === 'b') setModalTfB({ ...modalTfB, text: nextVal });
                    else if (focusedTfKey === 'c') setModalTfC({ ...modalTfC, text: nextVal });
                    else setModalTfD({ ...modalTfD, text: nextVal });
                  }}
                  mode="inline"
                />
                {[
                  { key: 'a' as const, st: modalTfA, set: setModalTfA },
                  { key: 'b' as const, st: modalTfB, set: setModalTfB },
                  { key: 'c' as const, st: modalTfC, set: setModalTfC },
                  { key: 'd' as const, st: modalTfD, set: setModalTfD },
                ].map((item) => (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-teal-800 w-4 shrink-0">{item.key})</span>
                      <input
                        ref={(el) => {
                          optionInputRefs.current[`tf_${item.key}`] = el;
                        }}
                        type="text"
                        value={item.st.text}
                        onFocus={() => setFocusedTfKey(item.key)}
                        onChange={(e) => item.set({ ...item.st, text: e.target.value })}
                        placeholder={`Mệnh đề ${item.key} (VD: $f'(1) = 0$)`}
                        className="flex-1 h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => item.set({ ...item.st, isCorrect: !item.st.isCorrect })}
                        className={`px-3 py-1.5 rounded-lg font-bold text-xs shrink-0 ${
                          item.st.isCorrect ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                        }`}
                      >
                        {item.st.isCorrect ? 'ĐÚNG' : 'SAI'}
                      </button>
                    </div>
                    {item.st.text && /[$\\^_=<>]/.test(item.st.text) && (
                      <div className="ml-6 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs text-slate-800">
                        <MathView math={item.st.text} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {modalPart === 'part_3_short_answer' && (
              <div className="space-y-1 text-xs">
                <label className="font-bold text-slate-700">Đáp án ngắn (Tối đa 4 ký tự) *</label>
                <input
                  type="text"
                  maxLength={4}
                  value={modalShortAnswer}
                  onChange={(e) => setModalShortAnswer(e.target.value.trim())}
                  placeholder="VD: 4 hoặc 1/2 hoặc -3.5"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold"
                />
              </div>
            )}

            {modalPart === 'part_4_essay' && (
              <div className="space-y-2 p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-200 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="font-bold text-emerald-900">
                    Đáp án mẫu / Biểu điểm hướng dẫn chấm tự luận (Tùy chọn)
                  </label>
                  <span className="text-[11px] text-emerald-700 font-medium">
                    Giáo viên sẽ chấm điểm trực tiếp bài làm học sinh
                  </span>
                </div>
                <LatexSymbolToolbar
                  targetRef={sampleAnswerInputRef}
                  value={modalSampleAnswer}
                  onChange={setModalSampleAnswer}
                  mode="inline"
                />
                <textarea
                  ref={sampleAnswerInputRef}
                  rows={3}
                  value={modalSampleAnswer}
                  onChange={(e) => setModalSampleAnswer(e.target.value)}
                  placeholder="VD: Bước 1 (0.5đ): Tính đạo hàm $f'(x) = 3x^2 - 6x$. Bước 2 (1.0đ): Lập bảng biến thiên..."
                  className="w-full p-2.5 rounded-xl border border-emerald-300 bg-white text-xs focus:border-emerald-600 focus:outline-none"
                />
                {modalSampleAnswer && /[$\\^_=<>]/.test(modalSampleAnswer) && (
                  <LatexLivePreview value={modalSampleAnswer} label="Xem trước đáp án mẫu" />
                )}
              </div>
            )}

            {/* Phân loại chủ đề, mức độ & nhúng mô phỏng 3D / thí nghiệm */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Chuyên đề / Chủ đề (Ngân hàng câu hỏi)</label>
                  <input
                    type="text"
                    list="qb-topic-suggestions"
                    value={modalTopic}
                    onChange={(e) => setModalTopic(e.target.value)}
                    placeholder="VD: Hàm số & Đạo hàm..."
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs"
                  />
                  <datalist id="qb-topic-suggestions">
                    {TOPIC_SUGGESTIONS.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Mức độ nhận thức</label>
                  <select
                    value={modalDifficulty}
                    onChange={(e) => setModalDifficulty(e.target.value as QuestionDifficulty)}
                    className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-semibold text-xs"
                  >
                    <option value="nb">Nhận biết (NB)</option>
                    <option value="th">Thông hiểu (TH)</option>
                    <option value="vd">Vận dụng (VD)</option>
                    <option value="vdc">Vận dụng cao (VDC)</option>
                  </select>
                </div>
              </div>
              <InteractiveEmbedPicker
                value={modalInteractiveEmbed}
                onChange={setModalInteractiveEmbed}
                compact
              />
            </div>

            {/* Lời giải chi tiết */}
            <div className="space-y-1.5 text-xs">
              <label className="font-bold text-slate-700">Lời giải chi tiết</label>
              <LatexSymbolToolbar
                targetRef={explanationInputRef}
                value={modalExplanation}
                onChange={setModalExplanation}
                mode="inline"
              />
              <textarea
                ref={explanationInputRef}
                rows={2}
                value={modalExplanation}
                onChange={(e) => setModalExplanation(e.target.value)}
                placeholder="Lời giải chi tiết (hỗ trợ $...$, \frac, \heva...)..."
                className="w-full p-2.5 rounded-xl border border-slate-300 text-xs focus:border-blue-600 focus:outline-none"
              />
              {modalExplanation && /[$\\^_=<>]/.test(modalExplanation) && (
                <LatexLivePreview value={modalExplanation} label="Xem trước lời giải" />
              )}
            </div>

            {questionModalError && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle size={15} className="shrink-0 text-rose-600" />
                <span>{questionModalError}</span>
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={handleClearQuestionModalFields}
                className="px-4 py-2.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                title="Xóa hết toàn bộ nội dung câu hỏi đang nhập để làm lại"
              >
                <Trash2 size={14} />
                <span>Xóa Hết (Làm Mới)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowQuestionModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSaveQuestion}
                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition-colors"
              >
                Lưu Câu Hỏi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL XÁC NHẬN XÓA TẤT CẢ CÂU HỎI */}
      {showClearAllModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl border border-slate-200 text-center animate-in zoom-in-95">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 size={24} />
            </div>
            <div>
              <h4 className="font-extrabold text-base text-slate-900">Xóa Toàn Bộ Câu Hỏi?</h4>
              <p className="text-xs text-slate-500 mt-1">
                Thao tác này sẽ xóa toàn bộ {manualQuestions.length} câu hỏi hiện có trong đề thi để bắt đầu lại từ đầu. Thao tác không thể hoàn tác.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowClearAllModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Hủy Bỏ
              </button>
              <button
                onClick={() => {
                  setManualQuestions([]);
                  setShowClearAllModal(false);
                }}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs"
              >
                Xóa Hết ({manualQuestions.length} câu)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL XÁC NHẬN XÓA 1 CÂU HỎI */}
      {questionToDelete && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl border border-slate-200 text-center animate-in zoom-in-95">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 size={24} />
            </div>
            <div>
              <h4 className="font-extrabold text-base text-slate-900">Xóa Câu Hỏi Này?</h4>
              <p className="text-xs text-slate-500 mt-1">
                Bạn có chắc chắn muốn xóa câu hỏi số {questionToDelete.questionNumber} khỏi đề thi không?
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setQuestionToDelete(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Hủy Bỏ
              </button>
              <button
                onClick={handleConfirmDeleteQuestion}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs"
              >
                Xác Nhận Xóa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL XÁC NHẬN XUẤT BẢN ĐỀ THI                                            */}
      {/* ========================================================================= */}
      {showPublishConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 space-y-5 shadow-2xl border border-slate-200 animate-in zoom-in-95">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold shrink-0">
                <CheckCircle2 size={24} />
              </div>
              <div>
                <h4 className="font-extrabold text-base text-slate-900">
                  {editingExamMeta ? 'Xác Nhận Lưu Cập Nhật Đề Thi' : 'Xác Nhận Lưu Đề Vào Kho Đề Thi'}
                </h4>
              </div>
            </div>

            {/* Bảng tóm tắt thông số đề thi */}
            <div className="space-y-2.5 p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
              <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-200/70">
                <span className="text-slate-500 font-semibold">Tên đề thi:</span>
                <span className="font-extrabold text-slate-900 text-right">{manualTitle}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">Khối lớp & Thời gian:</span>
                <span className="font-bold text-slate-800">
                  Khối {manualGrade} · {manualDuration} phút ({manualYear})
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">Số lượng câu hỏi:</span>
                <span className="font-bold text-slate-800">
                  {manualQuestions.length} câu (P1: {partCounts.part1}, P2: {partCounts.part2}, P3: {partCounts.part3}{partCounts.part4 > 0 ? `, P4: ${partCounts.part4}` : ''})
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">Tổng điểm bài thi:</span>
                <span className="font-mono font-black text-blue-700 text-sm">
                  {dynamicTotalPoints.toFixed(2)} điểm
                </span>
              </div>

              <div className="flex items-start justify-between gap-2 pt-2 border-t border-slate-200/70">
                <span className="text-slate-500 font-semibold">Nơi lưu trữ:</span>
                <span className="font-bold text-indigo-700 text-right">
                  {editingExamMeta && editingExamMeta.targetClassIds && editingExamMeta.targetClassIds.length > 0 && editingExamMeta.distributionType !== 'repository'
                    ? `Kho Đề Thi (Đang giao ${editingExamMeta.targetClassIds.length} lớp: ${classrooms
                        .filter((c) => editingExamMeta.targetClassIds?.includes(c.id))
                        .map((c) => c.name)
                        .join(', ')})`
                    : 'Kho Đề Thi (Chưa giao cho lớp)'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">Giới hạn số lượt làm:</span>
                <span className="font-bold text-amber-700">
                  {manualMaxAttempts > 0 ? `Tối đa ${manualMaxAttempts} lượt thi` : 'Không giới hạn lượt làm'}
                </span>
              </div>

              {manualHasTimeWindow && (
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500 font-semibold">Thời hạn mở/đóng:</span>
                  <span className="font-bold text-rose-700 text-right">
                    {manualOpenTime ? `Mở: ${manualOpenTime}` : ''}
                    {manualCloseTime ? ` · Đóng: ${manualCloseTime}` : ''}
                  </span>
                </div>
              )}
            </div>

            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-[11px] leading-relaxed">
              ℹ️ <strong>Thông báo:</strong>{' '}
              {editingExamMeta
                ? 'Thay đổi nội dung & đáp án sẽ được cập nhật trực tiếp vào Kho Đề Thi và giữ nguyên các lớp đã giao.'
                : 'Sau khi xác nhận, đề thi sẽ được lưu vào Kho Đề Thi. Để học sinh làm bài, thầy/cô vào Kho Đề Thi → bấm "Giao Cho Lớp".'}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPublishConfirmModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Hủy Bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmPublishExam}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 size={16} />
                <span>{editingExamMeta ? 'Lưu Thay Đổi Đề Thi' : 'Xác Nhận & Lưu Vào Kho'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODE CROP STUDIO: PHÒNG CẮT CÁC CÂU VÀO ĐỀ THI                          */}
      {/* ========================================================================= */}
      {creationMode === 'crop_studio' && (
        <QuestionCropStudioView
          documentData={
            aiPdfFile
              ? {
                  fileName: aiPdfFile.fileName,
                  fileSize: aiPdfFile.fileSize,
                  fileBase64: aiPdfFile.fileBase64,
                  fileUrl: aiPdfFile.fileUrl,
                  rawFile: aiPdfFile.rawFile,
                  extractedText: aiPdfFile.extractedText,
                  isPdf: aiPdfFile.fileType === 'pdf',
                  isWord: aiPdfFile.fileType === 'word',
                  pageImages: aiPdfFile.pageImages,
                }
              : aiLatexText
              ? {
                  fileName: 'Ma_Nguon_Latex.tex',
                  fileSize: `${Math.round(aiLatexText.length / 1024)} KB`,
                  extractedText: aiLatexText,
                  isPdf: false,
                }
              : null
          }
          initialQuestions={aiParsedExam?.questions || []}
          initialTitle={aiExamTitle || 'Đề Thi Phân Đoạn Mới'}
          initialGrade={aiGrade}
          initialDuration={aiDuration}
          classrooms={classrooms}
          currentUserName={currentUserName}
          currentUserId={currentUserId}
          currentUserEmail={currentUserEmail}
          onUploadFile={handleProcessPdfFile}
          isUploadingDocument={isConvertingDocument}
          onPublishExam={async (newExam) => {
            const res = await onPublishExam?.(newExam);
            setPublishSuccessMessage(`Đã lưu đề thi "${newExam.title}" vào Kho Đề Thi và đồng bộ ảnh lên đám mây thành công!`);
            setCreationMode('manage_exams');
            setTimeout(() => setPublishSuccessMessage(null), 5000);
            return typeof res === 'boolean' ? res : true;
          }}
          onTransferToManualEditor={(questions, meta) => {
            setEditingExamMeta(null);
            setManualQuestions(questions);
            setManualTitle(meta.title);
            setManualGrade(meta.grade);
            setManualDuration(meta.duration);
            setCreationMode('manual');
            setPublishSuccessMessage(`Đã chuyển ${questions.length} câu hỏi sang giao diện biên tập thủ công!`);
            setTimeout(() => setPublishSuccessMessage(null), 4000);
          }}
          onBackToUpload={() => setCreationMode('ai_pdf')}
        />
      )}

      {/* ========================================================================= */}
      {/* MODE 3: QUẢN LÝ KHO ĐỀ THI ĐÃ XUẤT BẢN (4 KHO: LỚP 10, 11, 12 & TỔNG HỢP) */}
      {/* ========================================================================= */}
      {creationMode === 'manage_exams' && (() => {
        const gradeGroups = (
          [
            {
              grade: 10 as const,
              title: 'Kho Lớp 10',
              shortCode: '10',
              subtitle: 'Chương trình mới GDPT 2018',
              cardSurfaceClass: 'bg-gradient-to-br from-emerald-50 to-teal-50/70 border-emerald-200 hover:border-emerald-400',
              activeCardClass: 'bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-500 ring-2 ring-emerald-500/30',
              badgeBgClass: 'bg-emerald-600 text-white',
              countTextClass: 'text-emerald-700',
              sectionBorderClass: 'border-emerald-200',
              sectionHeaderClass: 'bg-emerald-50/85 hover:bg-emerald-100/75 border-emerald-200/80',
              sectionCountClass: 'text-emerald-700',
              rawExams: sortExamsByTitle(examsList.filter((ex) => normalizeExamGrade(ex.grade) === 10)),
            },
            {
              grade: 11 as const,
              title: 'Kho Lớp 11',
              shortCode: '11',
              subtitle: 'Chương trình mới GDPT 2018',
              cardSurfaceClass: 'bg-gradient-to-br from-amber-50 to-orange-50/70 border-amber-200 hover:border-amber-400',
              activeCardClass: 'bg-gradient-to-br from-amber-50 to-orange-50 border-amber-500 ring-2 ring-amber-500/30',
              badgeBgClass: 'bg-amber-500 text-white',
              countTextClass: 'text-amber-700',
              sectionBorderClass: 'border-amber-200',
              sectionHeaderClass: 'bg-amber-50/85 hover:bg-amber-100/75 border-amber-200/80',
              sectionCountClass: 'text-amber-700',
              rawExams: sortExamsByTitle(examsList.filter((ex) => normalizeExamGrade(ex.grade) === 11)),
            },
            {
              grade: 12 as const,
              title: 'Kho Lớp 12',
              shortCode: '12',
              subtitle: 'Ôn thi Tốt nghiệp THPT',
              cardSurfaceClass: 'bg-gradient-to-br from-blue-50 to-sky-50/70 border-blue-200 hover:border-blue-400',
              activeCardClass: 'bg-gradient-to-br from-blue-50 to-sky-50 border-blue-600 ring-2 ring-blue-500/30',
              badgeBgClass: 'bg-blue-600 text-white',
              countTextClass: 'text-blue-700',
              sectionBorderClass: 'border-blue-200',
              sectionHeaderClass: 'bg-blue-50/85 hover:bg-blue-100/75 border-blue-200/80',
              sectionCountClass: 'text-blue-700',
              rawExams: sortExamsByTitle(examsList.filter((ex) => normalizeExamGrade(ex.grade) === 12)),
            },
            {
              grade: 'tong_hop' as const,
              title: 'Kho đề tổng hợp',
              shortCode: 'TH',
              subtitle: 'Đề tổng hợp, chuyên đề & thi thử',
              cardSurfaceClass: 'bg-gradient-to-br from-sky-50 to-cyan-50/70 border-sky-200 hover:border-sky-400',
              activeCardClass: 'bg-gradient-to-br from-sky-50 to-cyan-50 border-sky-600 ring-2 ring-sky-500/30',
              badgeBgClass: 'bg-sky-600 text-white',
              countTextClass: 'text-sky-700',
              sectionBorderClass: 'border-sky-200',
              sectionHeaderClass: 'bg-sky-50/85 hover:bg-sky-100/75 border-sky-200/80',
              sectionCountClass: 'text-sky-700',
              rawExams: sortExamsByTitle(examsList.filter((ex) => normalizeExamGrade(ex.grade) === 'tong_hop')),
            },
          ] as const
        );

        const isExamAssigned = (ex: Exam) =>
          Boolean(ex.targetClassIds && ex.targetClassIds.length > 0 && ex.distributionType !== 'repository');

        const normalizedQuery = repoSearchQuery.trim().toLowerCase();
        const matchesRepoFilters = (ex: Exam) => {
          if (repoStatusFilter === 'assigned' && !isExamAssigned(ex)) return false;
          if (repoStatusFilter === 'repository' && isExamAssigned(ex)) return false;
          if (normalizedQuery) {
            const haystack = `${ex.title} ${ex.createdBy || ''} ${ex.year || ''} ${formatExamGradeLabel(ex.grade, 'full')}`.toLowerCase();
            if (!haystack.includes(normalizedQuery)) return false;
          }
          return true;
        };

        const totalAssignedAll = examsList.filter(isExamAssigned).length;
        const totalRepoOnlyAll = examsList.length - totalAssignedAll;
        const visibleGroups = gradeGroups
          .filter((g) => repoGradeFilter === 'all' || g.grade === repoGradeFilter)
          .map((g) => ({
            ...g,
            filteredExams: g.rawExams.filter(matchesRepoFilters),
          }));

        const allCollapsed = visibleGroups.every((g) => collapsedRepoGrades[g.grade]);

        return (
          <div className="space-y-5 animate-in fade-in">
            <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-5 shadow-xs">
              {/* Tiêu đề & Nút tạo đề */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
                    <Layers size={20} />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                      Kho Đề Thi (4 Kho: Lớp 10, Lớp 11, Lớp 12 &amp; Tổng Hợp)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-x-2">
                      <span>Tổng <strong className="text-slate-800">{examsList.length}</strong> đề thi</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-indigo-700 font-semibold">{totalAssignedAll} đã giao lớp</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-teal-700 font-semibold">{totalRepoOnlyAll} lưu trong kho</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (editingExamMeta) {
                      setEditingExamMeta(null);
                      setManualTitle('');
                      setManualQuestions([]);
                      setManualValidationErrors([]);
                    }
                    setCreationMode('manual');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-all self-start sm:self-auto whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus size={15} />
                  <span>Tạo Đề Thi Mới</span>
                </button>
              </div>

              {/* Thẻ tóm tắt & lọc nhanh theo 4 kho đề (bấm thẻ chỉ lọc kho, không tự bung đề) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <button
                  type="button"
                  onClick={() => setRepoGradeFilter('all')}
                  className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    repoGradeFilter === 'all'
                      ? 'bg-gradient-to-br from-indigo-50 to-blue-50 border-indigo-500 ring-2 ring-indigo-500/25'
                      : 'bg-gradient-to-br from-slate-50 to-indigo-50/40 border-slate-200 hover:border-indigo-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-indigo-950">Tất cả 4 kho</span>
                    <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white font-black text-[11px] flex items-center justify-center shrink-0">
                      All
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-2xl font-black text-indigo-700">{examsList.length}</span>
                    <span className="text-xs font-semibold text-indigo-900/70">đề thi</span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
                    {totalAssignedAll} đã giao · {totalRepoOnlyAll} lưu kho
                  </div>
                </button>

                {gradeGroups.map((g) => {
                  const assignedCnt = g.rawExams.filter(isExamAssigned).length;
                  const repoCnt = g.rawExams.length - assignedCnt;
                  const isActive = repoGradeFilter === g.grade;
                  return (
                    <button
                      key={g.grade}
                      type="button"
                      onClick={() => {
                        setRepoGradeFilter(isActive ? 'all' : g.grade);
                      }}
                      className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                        isActive ? g.activeCardClass : g.cardSurfaceClass
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-900">{g.title}</span>
                        <span className={`w-6 h-6 rounded-lg font-black text-xs flex items-center justify-center shrink-0 ${g.badgeBgClass}`}>
                          {g.shortCode}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
                        <span className={`text-2xl font-black ${g.countTextClass}`}>{g.rawExams.length}</span>
                        <span className="text-xs font-semibold text-slate-600">đề thi</span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
                        {assignedCnt} đã giao · {repoCnt} lưu kho
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Thanh tìm kiếm & bộ lọc trạng thái */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-blue-500 pointer-events-none" />
                  <input
                    type="text"
                    value={repoSearchQuery}
                    onChange={(e) => setRepoSearchQuery(e.target.value)}
                    placeholder="Tìm tên đề thi, giáo viên soạn..."
                    className="w-full h-9 pl-9 pr-8 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-800 focus:border-blue-600 focus:outline-none transition-colors"
                  />
                  {repoSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setRepoSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      title="Xóa từ khóa tìm kiếm"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 text-xs">
                    {(
                      [
                        { id: 'all', label: 'Tất cả' },
                        { id: 'assigned', label: 'Đã giao lớp' },
                        { id: 'repository', label: 'Trong kho' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setRepoStatusFilter(st.id)}
                        className={`px-3 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          repoStatusFilter === st.id
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const nextCollapsed = !allCollapsed;
                      setCollapsedRepoGrades({
                        10: nextCollapsed,
                        11: nextCollapsed,
                        12: nextCollapsed,
                        tong_hop: nextCollapsed,
                      });
                    }}
                    className="h-9 px-3 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    {allCollapsed ? <ChevronsUpDown size={14} /> : <ChevronsDownUp size={14} />}
                    <span>{allCollapsed ? 'Mở tất cả' : 'Thu gọn'}</span>
                  </button>
                </div>
              </div>

              {/* Danh sách đề thi từng khối (mặc định thu gọn, chỉ mở khi người dùng bấm vào khối) */}
              <div className="space-y-3.5">
                {visibleGroups.map((section) => {
                  const isCollapsed = collapsedRepoGrades[section.grade] && !normalizedQuery;
                  return (
                    <div
                      key={section.grade}
                      className={`rounded-2xl border ${section.sectionBorderClass} bg-white overflow-hidden shadow-2xs`}
                    >
                      {/* Header Khối */}
                      <div
                        onClick={() =>
                          setCollapsedRepoGrades((prev) => ({
                            ...prev,
                            [section.grade]: !prev[section.grade],
                          }))
                        }
                        className={`px-4 sm:px-5 py-3.5 ${section.sectionHeaderClass} ${isCollapsed ? '' : 'border-b'} flex items-center justify-between gap-3 cursor-pointer select-none transition-colors`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className={`${section.sectionCountClass} shrink-0`}>
                            {isCollapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}
                          </span>
                          <span className={`w-7 h-7 rounded-lg font-black text-xs flex items-center justify-center shrink-0 shadow-2xs ${section.badgeBgClass}`}>
                            {section.shortCode}
                          </span>
                          <h4 className="font-extrabold text-sm sm:text-base text-slate-900 whitespace-nowrap">
                            {section.title}
                          </h4>
                          <span className={`text-xs font-bold tabular-nums whitespace-nowrap ${section.sectionCountClass}`}>
                            · {section.filteredExams.length}
                            {section.filteredExams.length !== section.rawExams.length ? `/${section.rawExams.length}` : ''} đề thi
                          </span>
                          <span className="hidden md:inline text-xs text-slate-500 truncate">
                            — {section.subtitle}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isCollapsed && (
                            <span className="hidden sm:inline text-[11px] font-medium text-slate-500">
                              Nhấn để xem danh sách
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (editingExamMeta) {
                                setEditingExamMeta(null);
                                setManualTitle('');
                                setManualQuestions([]);
                                setManualValidationErrors([]);
                              }
                              setManualGrade(section.grade);
                              setAiGrade(section.grade);
                              setHasCustomAiGrade(true);
                              setCreationMode('manual');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300 text-slate-700 border border-slate-200 font-semibold text-xs flex items-center gap-1 shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            title={`Tạo đề thi mới cho ${section.title}`}
                          >
                            <Plus size={13} className="text-blue-600" />
                            <span>Tạo đề {section.title}</span>
                          </button>
                        </div>
                      </div>

                      {!isCollapsed && (
                        section.filteredExams.length === 0 ? (
                          <div className="py-8 px-4 text-center text-xs text-slate-500 space-y-2 bg-slate-50/40">
                            <p>
                              {section.rawExams.length === 0
                                ? `Chưa có đề thi ${section.title} nào trong kho.`
                                : `Không tìm thấy đề thi ${section.title} phù hợp với bộ lọc hiện tại.`}
                            </p>
                            {section.rawExams.length === 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setManualGrade(section.grade);
                                  setAiGrade(section.grade);
                                  setHasCustomAiGrade(true);
                                  setCreationMode('manual');
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-xs transition-colors cursor-pointer"
                              >
                                <Plus size={13} />
                                <span>Soạn đề {section.title} ngay</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-100">
                            {section.filteredExams.map((exam) => {
                              const needsImageSync = examNeedsImageCloudSync(exam);
                              const assignedClassNames = classrooms
                                .filter((c) => exam.targetClassIds?.includes(c.id))
                                .map((c) => c.name);
                              const assigned = isExamAssigned(exam);
                              const currentScoreMode = exam.scoreVisibility || 'immediate';

                              return (
                                <div
                                  key={exam.id}
                                  className="px-4 sm:px-5 py-4 hover:bg-blue-50/30 transition-colors flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                                >
                                  {/* Thông tin đề thi */}
                                  <div className="space-y-1.5 flex-1 min-w-0">
                                    <div className="flex items-start sm:items-center gap-2 flex-wrap">
                                      <h5 className="font-bold text-sm text-slate-900 leading-snug">
                                        {exam.title}
                                      </h5>
                                      {assigned ? (
                                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                                          <Users size={11} />
                                          <span>
                                            Đã giao {exam.targetClassIds?.length || 0} lớp
                                            {assignedClassNames.length > 0 ? `: ${assignedClassNames.join(', ')}` : ''}
                                          </span>
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center text-[11px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                                          Lưu trong kho
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 flex-wrap tabular-nums">
                                      <span className="font-semibold text-blue-700">{exam.questions.length} câu</span>
                                      <span aria-hidden="true">·</span>
                                      <span>{exam.durationMinutes} phút</span>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-emerald-700">{exam.totalPoints} điểm</span>
                                      {exam.maxAttempts && exam.maxAttempts > 0 && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-amber-700 font-medium">Tối đa {exam.maxAttempts} lượt</span>
                                        </>
                                      )}
                                      {exam.year && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span>Năm {exam.year}</span>
                                        </>
                                      )}
                                      <span aria-hidden="true">·</span>
                                      <span>
                                        GV: <strong className="font-semibold text-slate-700">{exam.createdBy || 'Giáo viên'}</strong>
                                      </span>
                                    </div>

                                    {/* Chế độ hiển thị điểm */}
                                    <div className="flex items-center gap-2 flex-wrap pt-0.5">
                                      <span className="text-[11px] text-slate-500 font-medium">Biết điểm sau khi nộp:</span>
                                      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                                        {(
                                          [
                                            { mode: 'immediate', label: 'Biết ngay', activeCls: 'bg-emerald-600 text-white' },
                                            { mode: 'after_close', label: 'Biết sau', activeCls: 'bg-amber-500 text-white' },
                                            { mode: 'hidden', label: 'Ẩn điểm', activeCls: 'bg-rose-600 text-white' },
                                          ] as const
                                        ).map((opt) => {
                                          const isActive = currentScoreMode === opt.mode;
                                          return (
                                            <button
                                              key={opt.mode}
                                              type="button"
                                              onClick={() => {
                                                if (currentScoreMode === opt.mode) return;
                                                const updatedExam: Exam = { ...exam, scoreVisibility: opt.mode };
                                                if (onSaveSingleExam) {
                                                  onSaveSingleExam(updatedExam);
                                                } else if (onAssignExamToClasses) {
                                                  onAssignExamToClasses(
                                                    exam.id,
                                                    exam.targetClassIds || [],
                                                    exam.targetClassIds && exam.targetClassIds.length > 0 ? 'classroom' : 'repository',
                                                    exam.maxAttempts,
                                                    exam.openTime,
                                                    exam.closeTime,
                                                    exam.enableScreenMonitoring,
                                                    exam.maxInfractions,
                                                    opt.mode
                                                  );
                                                }
                                                setPublishSuccessMessage(
                                                  `Đã chuyển "${exam.title}" sang chế độ: ${getExamScoreVisibilityLabel(opt.mode)}.`
                                                );
                                                setTimeout(() => setPublishSuccessMessage(null), 3500);
                                              }}
                                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                                isActive ? opt.activeCls : 'text-slate-600 hover:text-slate-900'
                                              }`}
                                            >
                                              {opt.label}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>

                                    {/* Cách hiển thị đầu bài khi học sinh làm bài */}
                                    <div className="flex items-center gap-2 flex-wrap pt-0.5">
                                      <span className="text-[11px] text-slate-500 font-medium">Hiển thị câu hỏi:</span>
                                      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                                        {(
                                          [
                                            { mode: 'all', label: 'Toàn bộ đề', activeCls: 'bg-blue-600 text-white' },
                                            { mode: 'one_by_one', label: 'Từng câu một (kiểu Live)', activeCls: 'bg-indigo-600 text-white' },
                                          ] as const
                                        ).map((opt) => {
                                          const currentDisplayMode: ExamQuestionDisplayMode = exam.questionDisplayMode || 'all';
                                          const isActive = currentDisplayMode === opt.mode;
                                          return (
                                            <button
                                              key={opt.mode}
                                              type="button"
                                              onClick={() => {
                                                if (currentDisplayMode === opt.mode) return;
                                                const updatedExam: Exam = { ...exam, questionDisplayMode: opt.mode };
                                                if (onSaveSingleExam) {
                                                  onSaveSingleExam(updatedExam);
                                                } else if (onAssignExamToClasses) {
                                                  onAssignExamToClasses(
                                                    exam.id,
                                                    exam.targetClassIds || [],
                                                    exam.targetClassIds && exam.targetClassIds.length > 0 ? 'classroom' : 'repository',
                                                    exam.maxAttempts,
                                                    exam.openTime,
                                                    exam.closeTime,
                                                    exam.enableScreenMonitoring,
                                                    exam.maxInfractions,
                                                    exam.scoreVisibility,
                                                    opt.mode
                                                  );
                                                }
                                                setPublishSuccessMessage(
                                                  `Đã chuyển "${exam.title}" sang kiểu hiển thị: ${getExamQuestionDisplayModeLabel(opt.mode)}.`
                                                );
                                                setTimeout(() => setPublishSuccessMessage(null), 3500);
                                              }}
                                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                                isActive ? opt.activeCls : 'text-slate-600 hover:text-slate-900'
                                              }`}
                                            >
                                              {opt.label}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Nhóm nút thao tác có màu phân biệt rõ ràng */}
                                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap xl:justify-end">
                                    {needsImageSync && onPublishExam && (
                                      <button
                                        type="button"
                                        disabled={syncingExamId === exam.id}
                                        onClick={async () => {
                                          setSyncingExamId(exam.id);
                                          try {
                                            const migrated = await persistExamImagesEverywhere(exam);
                                            await onPublishExam(migrated.exam);
                                            if (!examNeedsImageCloudSync(migrated.exam)) {
                                              setPublishSuccessMessage(`Đã đồng bộ toàn bộ ảnh đề "${exam.title}" lên đám mây!`);
                                            } else {
                                              setPublishSuccessMessage(
                                                `Đề "${exam.title}" vẫn còn ảnh cũ chưa có trên đám mây (tệp ảnh tạm cũ đã bị xóa khi máy chủ khởi động lại). Vui lòng cắt hoặc tải lại các ảnh bị thiếu rồi xuất bản lại.`
                                              );
                                            }
                                            setTimeout(() => setPublishSuccessMessage(null), 7000);
                                          } finally {
                                            setSyncingExamId(null);
                                          }
                                        }}
                                        className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white font-semibold text-xs flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                                        title="Đồng bộ ảnh cắt đề thi lên đám mây để điện thoại xem được"
                                      >
                                        {syncingExamId === exam.id ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                                        <span>{syncingExamId === exam.id ? 'Đang đồng bộ...' : 'Đồng bộ ảnh'}</span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => handleOpenAssignModal(exam)}
                                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-2xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                                      title="Giao đề thi này cho các nhóm lớp học"
                                    >
                                      <Users size={13} />
                                      <span>Giao lớp</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditExamModal(exam)}
                                      className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                                      title="Sửa thông tin đề, nội dung câu hỏi và chỉnh sửa đáp án"
                                    >
                                      <Edit2 size={13} />
                                      <span>Sửa đề</span>
                                    </button>

                                    {onPreviewExam && (
                                      <button
                                        type="button"
                                        onClick={() => onPreviewExam(exam)}
                                        className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                                        title="Xem thử đề thi như góc nhìn học sinh"
                                      >
                                        <Eye size={13} />
                                        <span>Xem thử</span>
                                      </button>
                                    )}

                                    {onReviewExamInNotes && (
                                      <button
                                        type="button"
                                        onClick={() => onReviewExamInNotes(exam)}
                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                                        title="Chuyển toàn bộ câu hỏi của đề sang Ghi Chú để viết tay chữa đề"
                                      >
                                        <PenTool size={13} />
                                        <span>Chữa đề</span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setExamToShuffle(exam);
                                        setShuffleCount(4);
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                                      title="Nhân bản và xáo trộn thứ tự câu hỏi/đáp án thành nhiều mã đề (101, 102...)"
                                    >
                                      <Shuffle size={13} />
                                      <span>Trộn mã</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setExamToDelete(exam)}
                                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 font-semibold text-xs flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                                      title="Xóa đề thi này và toàn bộ dữ liệu liên quan"
                                    >
                                      <Trash2 size={13} />
                                      <span>Xóa</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODE 5: NGÂN HÀNG CÂU HỎI & SINH ĐỀ TỰ ĐỘNG                              */}
      {/* ========================================================================= */}
      {creationMode === 'question_bank' && (
        <QuestionBankPanel
          questionBankItems={questionBankItems}
          examsList={examsList}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          currentUserEmail={currentUserEmail}
          onSaveQuestionBankItems={onSaveQuestionBankItems}
          onDeleteQuestionBankItem={onDeleteQuestionBankItem}
          onClearQuestionBank={onClearQuestionBank}
          onPublishExamDirectly={onPublishExam}
          onGenerateExamToEditor={(generatedExam, warning) => {
            setEditingExamMeta(null);
            setManualTitle(generatedExam.title);
            setManualGrade(generatedExam.grade);
            setManualYear(generatedExam.year);
            setManualDuration(generatedExam.durationMinutes);
            setManualCreatedBy(generatedExam.createdBy);
            setManualQuestions(generatedExam.questions);
            setManualValidationErrors([]);
            setCreationMode('manual');
            setPublishSuccessMessage(
              `Đã sinh đề "${generatedExam.title}" (${generatedExam.questions.length} câu).${warning ? ` ${warning}` : ''} Vui lòng kiểm tra và lưu vào Kho Đề Thi.`
            );
            setTimeout(() => setPublishSuccessMessage(null), 6000);
          }}
        />
      )}

      {/* MODAL GIAO ĐỀ CHO CÁC NHÓM LỚP KHÁC NHAU */}
      {examToAssign && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 space-y-5 shadow-2xl animate-in fade-in zoom-in-95 my-8">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[11px] font-black uppercase tracking-wider text-blue-600 block">
                  Phân Phối & Giao Đề Thi
                </span>
                <h3 className="font-extrabold text-lg text-slate-900 mt-0.5">
                  Giao Đề Cho Các Nhóm Lớp
                </h3>
                <p className="text-xs text-slate-500 mt-1 line-clamp-1">
                  Đề: <strong className="text-slate-800">{examToAssign.title}</strong> ({examToAssign.questions.length} câu · {examToAssign.durationMinutes} phút)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExamToAssign(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Thông báo nguyên tắc: Đề từ kho chỉ giao cho các nhóm lớp */}
            <div className="px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-[11px] text-blue-900 font-semibold">
              Đề thi từ Kho Đề Thi chỉ được giao trực tiếp cho các nhóm lớp được chọn bên dưới.
            </div>

            {assignError && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-bold flex items-center gap-2">
                <AlertTriangle size={15} className="shrink-0" />
                <span>{assignError}</span>
              </div>
            )}

            {/* Danh sách các nhóm lớp để tích chọn */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700">
                  Chọn nhóm lớp nhận đề thi ({assignTargetClassIds.length}/{classrooms.length}):
                </label>
                {classrooms.length > 0 && (
                  <div className="flex gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setAssignError(null);
                        setAssignTargetClassIds(classrooms.map((c) => c.id));
                      }}
                      className="text-blue-600 font-bold hover:underline"
                    >
                      Chọn tất cả
                    </button>
                    <span className="text-slate-300">·</span>
                    <button
                      type="button"
                      onClick={() => setAssignTargetClassIds([])}
                      className="text-slate-500 font-semibold hover:underline"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                )}
              </div>

              <div className="max-h-48 overflow-y-auto space-y-1.5 p-2 rounded-2xl bg-slate-50 border border-slate-200">
                {classrooms.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">Chưa có nhóm lớp nào. Vui lòng tạo lớp học trước khi giao đề.</p>
                ) : (
                  classrooms.map((cls) => {
                    const isChecked = assignTargetClassIds.includes(cls.id);
                    return (
                      <label
                        key={cls.id}
                        className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-all border ${
                          isChecked
                            ? 'bg-blue-50/70 border-blue-200 text-blue-900'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              setAssignError(null);
                              if (e.target.checked) {
                                setAssignTargetClassIds((prev) => [...prev, cls.id]);
                              } else {
                                setAssignTargetClassIds((prev) => prev.filter((id) => id !== cls.id));
                              }
                            }}
                            className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                          />
                          <div>
                            <span className="font-extrabold text-xs block">{cls.name}</span>
                            <span className="text-[10px] text-slate-400 font-mono">#{cls.code} · Khối {cls.grade}</span>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-slate-500 px-2 py-0.5 rounded-full bg-slate-100">
                          {cls.studentIds?.length || 0} học sinh
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            {/* Cài đặt số lượt làm & thời gian */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-700">Số lượt làm bài tối đa</label>
                <select
                  value={assignMaxAttempts}
                  onChange={(e) => setAssignMaxAttempts(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-semibold focus:border-blue-600 focus:outline-none"
                >
                  <option value={1}>1 lượt (Thi chính thức)</option>
                  <option value={2}>2 lượt thi</option>
                  <option value={3}>3 lượt thi</option>
                  <option value={5}>5 lượt thi</option>
                  <option value={0}>Không giới hạn lượt làm</option>
                </select>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700">Khung giờ mở/đóng</label>
                  <button
                    type="button"
                    onClick={() => setAssignHasTimeWindow(!assignHasTimeWindow)}
                    className="text-[10px] text-blue-600 font-bold hover:underline"
                  >
                    {assignHasTimeWindow ? 'Tắt hẹn giờ' : 'Bật hẹn giờ'}
                  </button>
                </div>
                {assignHasTimeWindow ? (
                  <div className="space-y-1.5">
                    <input
                      type="datetime-local"
                      value={assignOpenTime}
                      onChange={(e) => setAssignOpenTime(e.target.value)}
                      className="w-full h-8 px-2 rounded-lg border border-slate-300 font-mono text-[11px]"
                    />
                    <input
                      type="datetime-local"
                      value={assignCloseTime}
                      onChange={(e) => setAssignCloseTime(e.target.value)}
                      className="w-full h-8 px-2 rounded-lg border border-slate-300 font-mono text-[11px]"
                    />
                  </div>
                ) : (
                  <div className="h-10 flex items-center px-3 rounded-xl bg-slate-100 text-slate-400 font-medium text-[11px]">
                    Đề thi luôn mở không giới hạn giờ
                  </div>
                )}
              </div>
            </div>

            {/* Ô KIỂM SOÁT MÀN HÌNH & CHỐNG GIAN LẬN TRONG MODAL GIAO ĐỀ */}
            <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2.5 text-xs shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 font-bold text-indigo-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assignScreenMonitoring}
                    onChange={(e) => setAssignScreenMonitoring(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <ShieldAlert size={16} className="text-indigo-600 shrink-0" />
                  <span>Ô Kiểm Soát Màn Hình & Chống Gian Lận</span>
                </label>
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider ${
                  assignScreenMonitoring ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-600'
                }`}>
                  {assignScreenMonitoring ? 'Đang Bật' : 'Tắt'}
                </span>
              </div>

              {assignScreenMonitoring && (
                <div className="pt-2 border-t border-indigo-100 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-indigo-900 font-semibold flex items-center gap-1.5">
                    <Monitor size={13} className="text-indigo-600" />
                    <span>Rời màn hình tối đa:</span>
                  </span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 5].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setAssignMaxInfractions(cnt)}
                        className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border transition-all ${
                          assignMaxInfractions === cnt
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-white text-slate-700 border-indigo-200 hover:bg-indigo-50'
                        }`}
                      >
                        {cnt} lần
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Chế độ cho biết điểm sau khi nộp bài trong Modal Giao Đề */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <span className="font-bold text-slate-700 block">
                Hiển thị điểm khi học sinh làm bài xong:
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { mode: 'immediate', label: 'Biết điểm ngay' },
                    { mode: 'after_close', label: 'Biết điểm sau' },
                    { mode: 'hidden', label: 'Không cho biết điểm' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => setAssignScoreVisibility(opt.mode)}
                    className={`py-2 px-2 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                      assignScoreVisibility === opt.mode
                        ? opt.mode === 'hidden'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                          : opt.mode === 'after_close'
                          ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                          : 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                {assignScoreVisibility === 'immediate'
                  ? 'Học sinh xem điểm ngay sau khi nhấn nộp bài.'
                  : assignScoreVisibility === 'after_close'
                  ? 'Điểm tạm ẩn cho tới khi hết hạn đóng đề hoặc thầy/cô bấm chuyển sang "Biết ngay".'
                  : 'Ẩn hoàn toàn điểm số với học sinh (chỉ giáo viên xem được).'}
              </p>
            </div>

            {/* Cách hiển thị đầu bài khi học sinh thi (Toàn bộ hay Từng câu kiểu Live) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <span className="font-bold text-slate-700 block">
                Cách hiển thị đầu bài khi học sinh làm bài:
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    {
                      mode: 'all',
                      label: 'Hiện toàn bộ đề',
                      desc: 'Hiện danh sách toàn bộ câu hỏi theo từng phần',
                    },
                    {
                      mode: 'one_by_one',
                      label: 'Hiện từng câu một (kiểu Live)',
                      desc: 'Chỉ hiện 1 câu mỗi lần kèm nút Câu trước / Câu tiếp',
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => setAssignQuestionDisplayMode(opt.mode)}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      assignQuestionDisplayMode === opt.mode
                        ? opt.mode === 'one_by_one'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-bold text-[11px] block">{opt.label}</span>
                    <span
                      className={`text-[10px] block mt-0.5 ${
                        assignQuestionDisplayMode === opt.mode ? 'text-white/90' : 'text-slate-500'
                      }`}
                    >
                      {opt.desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setExamToAssign(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Hủy Bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmAssignExam}
                disabled={isSavingAssignment}
                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <CheckCircle2 size={16} />
                <span>{isSavingAssignment ? 'Đang Lưu...' : 'Lưu & Giao Đề Ngay'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL SỬA ĐỀ THI & CHỈNH ĐÁP ÁN TRỰC TIẾP TRONG KHO ĐỀ THI               */}
      {/* ========================================================================= */}
      {examToEdit && (() => {
        const editTotalPoints = editQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
        const editPart1Count = editQuestions.filter((q) => q.part === 'part_1_mcq').length;
        const editPart2Count = editQuestions.filter((q) => q.part === 'part_2_true_false').length;
        const editPart3Count = editQuestions.filter((q) => q.part === 'part_3_short_answer').length;
        const editPart4Count = editQuestions.filter((q) => q.part === 'part_4_essay').length;
        const filteredWithIndices = editQuestions
          .map((q, idx) => ({ q, idx }))
          .filter(({ q }) => editFilterPart === 'all' || q.part === editFilterPart);

        const moveEditQuestion = (fromIdx: number, toIdx: number) => {
          if (toIdx < 0 || toIdx >= editQuestions.length) return;
          const copy = [...editQuestions];
          const [moved] = copy.splice(fromIdx, 1);
          copy.splice(toIdx, 0, moved);
          setEditQuestions(copy.map((item, idx) => ({ ...item, questionNumber: idx + 1 })));
        };

        const updateQuestionAt = (idx: number, updater: (prev: Question) => Question) => {
          setEditQuestions((prev) => prev.map((item, i) => (i === idx ? updater(item) : item)));
        };

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
            <div className="bg-white rounded-3xl max-w-5xl w-full max-h-[94vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95">
              {/* Sticky Header */}
              <div className="px-5 sm:px-7 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-600 text-white">
                      Sửa Đề & Chỉnh Đáp Án
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                      {editQuestions.length} câu · {editTotalPoints.toFixed(2)} điểm
                    </span>
                  </div>
                  <h3 className="font-extrabold text-base sm:text-lg text-slate-900 truncate mt-1">
                    {editTitle || examToEdit.title}
                  </h3>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleLoadExamIntoManualEditor({ ...examToEdit, title: editTitle, grade: editGrade, year: editYear, durationMinutes: editDuration, allowViewAnswersAfterSubmit: editAllowViewAnswers, questions: editQuestions })}
                    className="hidden sm:flex px-3.5 py-2 rounded-xl bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 font-bold text-xs items-center gap-1.5 transition-colors"
                    title="Chuyển toàn bộ đề sang trình soạn thảo thủ công để sửa thêm giờ thi, lớp học hoặc giám sát"
                  >
                    <SlidersHorizontal size={14} />
                    <span>Mở Trình Soạn Đầy Đủ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExamToEdit(null)}
                    className="p-2 rounded-xl hover:bg-slate-200/70 text-slate-500 hover:text-slate-800 transition-colors"
                    title="Đóng"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-slate-50/50">
                {/* Metadata card */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs shadow-2xs">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-6 space-y-1">
                      <label className="font-bold text-slate-700">Tên Đề Thi</label>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="Nhập tên đề thi..."
                        className="w-full h-9 px-3 rounded-xl border border-slate-300 font-semibold focus:border-indigo-600 focus:outline-none"
                      />
                    </div>
                    <div className="md:col-span-2 space-y-1">
                      <label className="font-bold text-slate-700">Kho Đề / Khối</label>
                      <select
                        value={editGrade}
                        onChange={(e) => setEditGrade(parseExamGradeInput(e.target.value))}
                        className="w-full h-9 px-2.5 rounded-xl border border-slate-300 font-semibold bg-white focus:border-indigo-600 focus:outline-none"
                      >
                        <option value={10}>Lớp 10</option>
                        <option value={11}>Lớp 11</option>
                        <option value={12}>Lớp 12</option>
                        <option value="tong_hop">Kho đề tổng hợp</option>
                      </select>
                    </div>
                    <div className="md:col-span-2 space-y-1">
                      <label className="font-bold text-slate-700">Thời Lượng (phút)</label>
                      <input
                        type="number"
                        min={1}
                        max={600}
                        value={editDuration > 0 ? editDuration : ''}
                        onChange={(e) => {
                          const v = e.target.value;
                          setEditDuration(v === '' ? 0 : Math.min(600, Math.max(0, parseInt(v, 10) || 0)));
                        }}
                        onBlur={() => {
                          if (!editDuration || editDuration < 1) setEditDuration(90);
                        }}
                        className="w-full h-9 px-3 rounded-xl border border-slate-300 font-semibold focus:border-indigo-600 focus:outline-none"
                      />
                    </div>
                    <div className="md:col-span-2 space-y-1">
                      <label className="font-bold text-slate-700">Năm Học</label>
                      <input
                        type="number"
                        value={editYear}
                        onChange={(e) => setEditYear(Number(e.target.value) || new Date().getFullYear())}
                        className="w-full h-9 px-3 rounded-xl border border-slate-300 font-semibold focus:border-indigo-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
                    <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editAllowViewAnswers}
                        onChange={(e) => setEditAllowViewAnswers(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Cho phép học sinh xem đáp án & lời giải sau khi nộp bài</span>
                    </label>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-semibold text-slate-500">Hiển thị đề:</span>
                      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                        {(
                          [
                            { mode: 'all', label: 'Toàn bộ đề', activeCls: 'bg-blue-600 text-white' },
                            { mode: 'one_by_one', label: 'Từng câu một', activeCls: 'bg-indigo-600 text-white' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.mode}
                            type="button"
                            onClick={() => setEditQuestionDisplayMode(opt.mode)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                              editQuestionDisplayMode === opt.mode
                                ? opt.activeCls
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        handleLoadExamIntoManualEditor({
                          ...examToEdit,
                          title: editTitle,
                          grade: editGrade,
                          year: editYear,
                          durationMinutes: editDuration,
                          allowViewAnswersAfterSubmit: editAllowViewAnswers,
                          questionDisplayMode: editQuestionDisplayMode,
                          questions: editQuestions,
                        })
                      }
                      className="sm:hidden text-blue-600 font-bold underline"
                    >
                      Mở trình soạn đầy đủ
                    </button>
                  </div>
                </div>

                {/* Filter & Quick Add Strip */}
                <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs shadow-2xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `Tất cả (${editQuestions.length})` },
                        { id: 'part_1_mcq', label: `Phần 1: MCQ (${editPart1Count})` },
                        { id: 'part_2_true_false', label: `Phần 2: Đúng/Sai (${editPart2Count})` },
                        { id: 'part_3_short_answer', label: `Phần 3: Trả lời ngắn (${editPart3Count})` },
                        { id: 'part_4_essay', label: `Phần 4: Tự luận (${editPart4Count})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setEditFilterPart(tab.id)}
                        className={`px-3 py-1.5 rounded-xl font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          editFilterPart === tab.id
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenAddQuestion('part_1_mcq')}
                      className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>P1 (MCQ)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddQuestion('part_2_true_false')}
                      className="px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>P2 (Đ/S)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddQuestion('part_3_short_answer')}
                      className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>P3 (Ngắn)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddQuestion('part_4_essay')}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>P4 (TL)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditQuestions((prev) =>
                          prev.map((q) => ({
                            ...q,
                            points:
                              q.part === 'part_1_mcq'
                                ? 0.25
                                : q.part === 'part_2_true_false'
                                ? 1.0
                                : q.part === 'part_3_short_answer'
                                ? 0.5
                                : q.points > 0
                                ? q.points
                                : 2.0,
                          }))
                        );
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 font-bold cursor-pointer"
                    >
                      Chuẩn Hóa Điểm
                    </button>
                  </div>
                </div>

                {/* Questions List with Instant 1-Click Answer Editing */}
                {filteredWithIndices.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                    Không có câu hỏi nào trong mục này.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {filteredWithIndices.map(({ q, idx }) => {
                      const isExpanded = Boolean(editExpandedQuestionIds[q.id]);
                      return (
                        <div
                          key={q.id}
                          className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5 shadow-2xs text-xs"
                        >
                          {/* Question Header */}
                          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="w-7 h-7 rounded-lg bg-indigo-600 text-white font-black flex items-center justify-center text-xs shrink-0">
                                {idx + 1}
                              </span>
                              <div className="inline-flex flex-wrap items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[10px] font-bold">
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateQuestionAt(idx, (prev) => convertQuestionPart(prev, 'part_1_mcq'));
                                    if (editFilterPart !== 'all' && editFilterPart !== 'part_1_mcq') setEditFilterPart('all');
                                  }}
                                  className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                    q.part === 'part_1_mcq'
                                      ? 'bg-blue-600 text-white shadow-2xs'
                                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                                  }`}
                                >
                                  Trắc nghiệm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateQuestionAt(idx, (prev) => convertQuestionPart(prev, 'part_2_true_false'));
                                    if (editFilterPart !== 'all' && editFilterPart !== 'part_2_true_false') setEditFilterPart('all');
                                  }}
                                  className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                    q.part === 'part_2_true_false'
                                      ? 'bg-teal-600 text-white shadow-2xs'
                                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                                  }`}
                                >
                                  Đúng / Sai
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateQuestionAt(idx, (prev) => convertQuestionPart(prev, 'part_3_short_answer'));
                                    if (editFilterPart !== 'all' && editFilterPart !== 'part_3_short_answer') setEditFilterPart('all');
                                  }}
                                  className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                    q.part === 'part_3_short_answer'
                                      ? 'bg-amber-600 text-white shadow-2xs'
                                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                                  }`}
                                >
                                  Trả lời ngắn
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateQuestionAt(idx, (prev) => convertQuestionPart(prev, 'part_4_essay'));
                                    if (editFilterPart !== 'all' && editFilterPart !== 'part_4_essay') setEditFilterPart('all');
                                  }}
                                  className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                    q.part === 'part_4_essay'
                                      ? 'bg-emerald-600 text-white shadow-2xs'
                                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                                  }`}
                                >
                                  Tự luận
                                </button>
                              </div>

                              <label className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
                                <span>Điểm:</span>
                                <input
                                  type="number"
                                  step="0.05"
                                  min="0"
                                  value={q.points}
                                  onChange={(e) => {
                                    const nextPts = parseFloat(e.target.value);
                                    updateQuestionAt(idx, (prev) => ({
                                      ...prev,
                                      points: Number.isFinite(nextPts) && nextPts >= 0 ? nextPts : 0,
                                    }));
                                  }}
                                  className="w-16 h-7 px-2 rounded-lg border border-slate-300 font-mono font-bold text-slate-800 bg-white focus:border-indigo-600 focus:outline-none"
                                />
                              </label>
                            </div>

                            <div className="flex items-center gap-1">
                              {editFilterPart === 'all' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveEditQuestion(idx, idx - 1)}
                                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                                    title="Đưa câu hỏi lên trên"
                                  >
                                    <ArrowUp size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === editQuestions.length - 1}
                                    onClick={() => moveEditQuestion(idx, idx + 1)}
                                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                                    title="Đưa câu hỏi xuống dưới"
                                  >
                                    <ArrowDown size={14} />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setEditExpandedQuestionIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                                }
                                className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border transition-colors ${
                                  isExpanded
                                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {isExpanded ? 'Thu gọn nội dung' : 'Sửa đề bài & lời giải'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditQuestion(q)}
                                className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold text-[11px] flex items-center gap-1"
                                title="Mở cửa sổ sửa đầy đủ (ảnh, PDF, đổi dạng câu...)"
                              >
                                <Edit2 size={12} />
                                <span>Sửa chi tiết</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setQuestionToDelete({ id: q.id, questionNumber: idx + 1, prompt: q.prompt })
                                }
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                                title="Xóa câu hỏi này"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>

                          {/* Question Prompt (Preview or Inline Edit) */}
                          {isExpanded ? (
                            <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="font-bold text-[11px] text-slate-700 block">Nội dung câu hỏi:</label>
                                  <span className="text-[10px] text-slate-500">Bọc công thức bằng <code className="font-mono">$...$</code></span>
                                </div>
                                <textarea
                                  rows={2}
                                  value={q.prompt}
                                  onChange={(e) =>
                                    updateQuestionAt(idx, (prev) => ({ ...prev, prompt: e.target.value }))
                                  }
                                  className="w-full p-2.5 rounded-xl border border-slate-300 bg-white font-mono text-xs focus:border-indigo-600 focus:outline-none"
                                />
                                {q.prompt && <LatexLivePreview value={q.prompt} />}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="space-y-1.5">
                                  <label className="font-bold text-[11px] text-slate-700 block">Công thức LaTeX riêng (nếu có):</label>
                                  <input
                                    type="text"
                                    value={q.latex || ''}
                                    onChange={(e) =>
                                      updateQuestionAt(idx, (prev) => ({
                                        ...prev,
                                        latex: e.target.value || undefined,
                                      }))
                                    }
                                    placeholder="VD: f'(x) = 3x^2 - 6x"
                                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white font-mono text-xs focus:border-indigo-600 focus:outline-none"
                                  />
                                  {q.latex && <LatexLivePreview value={q.latex} block label="Xem trước công thức" />}
                                </div>
                                <div className="space-y-1.5">
                                  <label className="font-bold text-[11px] text-slate-700 block">Lời giải chi tiết:</label>
                                  <input
                                    type="text"
                                    value={q.explanation || ''}
                                    onChange={(e) =>
                                      updateQuestionAt(idx, (prev) => ({ ...prev, explanation: e.target.value }))
                                    }
                                    placeholder="Nhập lời giải..."
                                    className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white text-xs focus:border-indigo-600 focus:outline-none"
                                  />
                                  {q.explanation && /[$\\^_=<>]/.test(q.explanation) && (
                                    <LatexLivePreview value={q.explanation} label="Xem trước lời giải" />
                                  )}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="font-bold text-slate-900 text-sm leading-relaxed">
                                <MathView math={q.prompt} />
                              </div>
                              {q.latex && (
                                <div className="p-2.5 bg-slate-50 rounded-xl overflow-x-auto">
                                  <MathView latex={q.latex} block />
                                </div>
                              )}
                            </div>
                          )}

                          {/* Images for Cropped / Attached Questions */}
                          <div className="space-y-2">
                            <QuestionImagePasteZone
                              compact
                              questionNumber={idx + 1}
                              imageUrl={q.pdfAttachmentUrl || q.imageAttachment}
                              hasFigurePlaceholder={questionHasFigureHint(q.prompt, q.explanation)}
                              onChangeImage={(nextUrl) =>
                                updateQuestionAt(idx, (prev) => ({
                                  ...prev,
                                  imageAttachment: nextUrl || undefined,
                                  pdfAttachmentUrl: nextUrl || undefined,
                                }))
                              }
                            />
                            {q.optionsAttachmentUrl && (
                              <div className="p-1.5 bg-teal-50 rounded-xl border border-teal-200 inline-block max-w-full">
                                <ExamImage
                                  src={q.optionsAttachmentUrl}
                                  alt={`Đáp án ảnh câu ${idx + 1}`}
                                  className="max-h-40 max-w-full w-auto rounded-lg object-contain bg-white"
                                />
                              </div>
                            )}
                          </div>

                          {/* PART 1: 1-CLICK CORRECT ANSWER SELECTOR */}
                          {q.part === 'part_1_mcq' && (
                            <div className="space-y-2 pt-1">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold text-slate-600">
                                  Nhấn chọn đáp án đúng (Đang chọn: <strong className="text-emerald-700">{q.correctAnswer}</strong>):
                                </span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {(['A', 'B', 'C', 'D'] as const).map((optKey) => {
                                  const optObj = q.options.find((o) => o.key === optKey);
                                  const isSelected = q.correctAnswer === optKey;
                                  return (
                                    <div
                                      key={optKey}
                                      onClick={() => {
                                        if (!isExpanded) {
                                          updateQuestionAt(idx, (prev) =>
                                            prev.part === 'part_1_mcq' ? { ...prev, correctAnswer: optKey } : prev
                                          );
                                        }
                                      }}
                                      className={`p-2.5 rounded-xl border transition-all flex flex-col gap-1.5 ${
                                        isExpanded ? '' : 'cursor-pointer'
                                      } ${
                                        isSelected
                                          ? 'bg-emerald-50 border-emerald-400 ring-1 ring-emerald-400 text-emerald-950'
                                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-blue-300 hover:bg-blue-50/40'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            updateQuestionAt(idx, (prev) =>
                                              prev.part === 'part_1_mcq' ? { ...prev, correctAnswer: optKey } : prev
                                            );
                                          }}
                                          className={`w-7 h-7 rounded-lg font-black text-xs flex items-center justify-center shrink-0 transition-colors ${
                                            isSelected
                                              ? 'bg-emerald-600 text-white shadow-2xs'
                                              : 'bg-white border border-slate-300 text-slate-700 hover:border-emerald-400'
                                          }`}
                                          title={`Chọn ${optKey} là đáp án đúng`}
                                        >
                                          {optKey}
                                        </button>

                                        {isExpanded ? (
                                          <div className="flex-1 min-w-0 space-y-1">
                                            <input
                                              type="text"
                                              value={optObj?.text || ''}
                                              onChange={(e) => {
                                                const val = e.target.value;
                                                updateQuestionAt(idx, (prev) => {
                                                  if (prev.part !== 'part_1_mcq') return prev;
                                                  const hasOpt = prev.options.some((o) => o.key === optKey);
                                                  const nextOpts = hasOpt
                                                    ? prev.options.map((o) => (o.key === optKey ? { ...o, text: val } : o))
                                                    : [...prev.options, { key: optKey, text: val }];
                                                  return { ...prev, options: nextOpts };
                                                });
                                              }}
                                              placeholder={`Nội dung phương án ${optKey}...`}
                                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs font-medium focus:border-indigo-600 focus:outline-none"
                                            />
                                            {optObj?.text && /[$\\^_=<>]/.test(optObj.text) && (
                                              <div className="px-2 py-0.5 rounded bg-white border border-slate-200 text-xs">
                                                <MathView math={optObj.text} />
                                              </div>
                                            )}
                                          </div>
                                        ) : (
                                          <div className="flex-1 min-w-0 font-semibold text-xs">
                                            {optObj?.text ? (
                                              <MathView math={optObj.text} />
                                            ) : (
                                              <span className="text-slate-400 italic">Phương án {optKey}</span>
                                            )}
                                          </div>
                                        )}

                                        {isSelected && (
                                          <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-bold text-[10px] shrink-0 flex items-center gap-1">
                                            <Check size={11} />
                                            ĐÚNG
                                          </span>
                                        )}
                                      </div>

                                      {optObj?.imageUrl && (
                                        <div className="rounded border border-slate-200 bg-white p-1">
                                          <ExamImage
                                            src={optObj.imageUrl}
                                            alt={`Phương án ${optKey}`}
                                            className="max-h-20 max-w-full w-auto object-contain mx-auto"
                                          />
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* PART 2: 1-CLICK ĐÚNG / SAI TOGGLES FOR a, b, c, d */}
                          {q.part === 'part_2_true_false' && (
                            <div className="space-y-1.5 pt-1">
                              <span className="text-[11px] font-bold text-slate-600 block">
                                Chỉnh đáp án Đúng / Sai cho từng ý a, b, c, d:
                              </span>
                              {q.items.map((item) => (
                                <div
                                  key={item.id || item.subKey}
                                  className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2.5">
                                    <div className="flex items-center gap-2 flex-1 min-w-0">
                                      <span className="font-black text-teal-700 shrink-0">{item.subKey})</span>
                                      {isExpanded ? (
                                        <div className="flex-1 min-w-0 space-y-1">
                                          <input
                                            type="text"
                                            value={item.text}
                                            onChange={(e) => {
                                              const val = e.target.value;
                                              updateQuestionAt(idx, (prev) =>
                                                prev.part === 'part_2_true_false'
                                                  ? {
                                                      ...prev,
                                                      items: prev.items.map((it) =>
                                                        it.subKey === item.subKey ? { ...it, text: val } : it
                                                      ),
                                                    }
                                                  : prev
                                              );
                                            }}
                                            placeholder={`Nội dung mệnh đề ${item.subKey})...`}
                                            className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs focus:border-teal-600 focus:outline-none"
                                          />
                                          {item.text && /[$\\^_=<>]/.test(item.text) && (
                                            <div className="px-2 py-0.5 rounded bg-white border border-slate-200 text-xs">
                                              <MathView math={item.text} />
                                            </div>
                                          )}
                                        </div>
                                      ) : (
                                        <div className="flex-1 min-w-0">
                                          {item.text ? (
                                            <MathView math={item.text} />
                                          ) : (
                                            <span className="text-slate-400 italic">Mệnh đề {item.subKey}</span>
                                          )}
                                        </div>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateQuestionAt(idx, (prev) =>
                                            prev.part === 'part_2_true_false'
                                              ? {
                                                  ...prev,
                                                  items: prev.items.map((it) =>
                                                    it.subKey === item.subKey ? { ...it, isCorrect: true } : it
                                                  ),
                                                }
                                              : prev
                                          )
                                        }
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all ${
                                          item.isCorrect
                                            ? 'bg-emerald-600 text-white shadow-2xs'
                                            : 'bg-white text-slate-500 border border-slate-200 hover:bg-emerald-50 hover:text-emerald-700'
                                        }`}
                                      >
                                        ĐÚNG
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateQuestionAt(idx, (prev) =>
                                            prev.part === 'part_2_true_false'
                                              ? {
                                                  ...prev,
                                                  items: prev.items.map((it) =>
                                                    it.subKey === item.subKey ? { ...it, isCorrect: false } : it
                                                  ),
                                                }
                                              : prev
                                          )
                                        }
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all ${
                                          !item.isCorrect
                                            ? 'bg-rose-600 text-white shadow-2xs'
                                            : 'bg-white text-slate-500 border border-slate-200 hover:bg-rose-50 hover:text-rose-700'
                                        }`}
                                      >
                                        SAI
                                      </button>
                                    </div>
                                  </div>
                                  {item.imageUrl && (
                                    <div className="rounded border border-slate-200 bg-white p-1">
                                      <ExamImage
                                        src={item.imageUrl}
                                        alt={`Ý ${item.subKey}`}
                                        className="max-h-20 max-w-full w-auto object-contain mx-auto"
                                      />
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* PART 3: DIRECT SHORT ANSWER INPUT */}
                          {q.part === 'part_3_short_answer' && (
                            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <span className="font-bold text-amber-900 text-xs">
                                Đáp án ngắn chuẩn (tối đa 4 ký tự):
                              </span>
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  maxLength={4}
                                  value={q.correctAnswer}
                                  onChange={(e) => {
                                    const val = e.target.value.replace(/\s+/g, '');
                                    updateQuestionAt(idx, (prev) =>
                                      prev.part === 'part_3_short_answer'
                                        ? { ...prev, correctAnswer: val }
                                        : prev
                                    );
                                  }}
                                  placeholder="VD: -3.5"
                                  className="w-28 h-9 px-3 rounded-xl border-2 border-amber-300 bg-white font-mono font-black text-sm text-center text-amber-900 focus:border-blue-600 focus:outline-none"
                                />
                                <span className="text-[11px] font-mono text-amber-800 font-semibold">
                                  {(q.correctAnswer || '').length}/4
                                </span>
                              </div>
                            </div>
                          )}

                          {/* PART 4: ESSAY SAMPLE ANSWER / GRADING GUIDE */}
                          {q.part === 'part_4_essay' && (
                            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-emerald-900 text-xs">
                                  Phần IV · Tự luận — Đáp án mẫu / Biểu điểm hướng dẫn chấm:
                                </span>
                                <span className="text-[11px] font-mono font-bold text-emerald-700">
                                  Tối đa {q.points}đ
                                </span>
                              </div>
                              <textarea
                                rows={2}
                                value={q.sampleAnswer || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  updateQuestionAt(idx, (prev) =>
                                    prev.part === 'part_4_essay'
                                      ? { ...prev, sampleAnswer: val }
                                      : prev
                                  );
                                }}
                                placeholder="Nhập hướng dẫn chấm hoặc đáp án mẫu (hỗ trợ $...$)..."
                                className="w-full p-2.5 rounded-xl border border-emerald-300 bg-white text-xs focus:border-emerald-600 focus:outline-none"
                              />
                              {q.sampleAnswer && /[$\\^_=<>]/.test(q.sampleAnswer) && (
                                <LatexLivePreview value={q.sampleAnswer} label="Xem trước đáp án mẫu" />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Sticky Footer */}
              <div className="px-5 sm:px-7 py-4 border-t border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                <div className="text-xs">
                  {editExamError ? (
                    <div className="text-rose-700 font-bold flex items-center gap-1.5">
                      <AlertTriangle size={15} className="shrink-0" />
                      <span>{editExamError}</span>
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      <span className="text-slate-600 font-semibold block">
                        Tổng cộng <strong className="text-slate-900">{editQuestions.length} câu hỏi</strong> ·{' '}
                        <strong className="text-indigo-700">{editTotalPoints.toFixed(2)} điểm</strong>
                      </span>
                      <span className="text-[11px] text-indigo-700 font-medium block">
                        Lưu thay đổi đáp án sẽ tự động chấm lại điểm các bài làm đã nộp trước đó.
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2.5 self-end sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setExamToEdit(null)}
                    disabled={isSavingEditedExam}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Hủy Bỏ
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEditedExamModal}
                    disabled={isSavingEditedExam}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-xs shadow-xs transition-colors flex items-center gap-1.5"
                  >
                    {isSavingEditedExam ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                    <span>{isSavingEditedExam ? 'Đang Lưu...' : 'Lưu Cập Nhật Đề & Đáp Án'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL TRỘN NHIỀU MÃ ĐỀ TỰ ĐỘNG */}
      {examToShuffle && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl border border-slate-200 animate-in zoom-in-95">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[11px] font-black uppercase tracking-wider text-sky-600 block">
                  Xáo Trộn Mã Đề Chuẩn BGD
                </span>
                <h3 className="font-extrabold text-base text-slate-900 mt-0.5">
                  Trộn Nhiều Mã Đề Tự Động
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                  Đề gốc: <strong className="text-slate-800">{examToShuffle.title}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExamToShuffle(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Hệ thống sẽ giữ nguyên các phần thi, tự động xáo trộn thứ tự câu hỏi và đảo đáp án A/B/C/D (kèm cập nhật lại đáp án đúng và các ý Đúng/Sai a, b, c, d).
              </p>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">Số lượng mã đề cần tạo:</label>
                <div className="grid grid-cols-3 gap-2">
                  {[2, 4, 6].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setShuffleCount(cnt)}
                      className={`py-2.5 rounded-xl border font-bold text-xs transition-all cursor-pointer ${
                        shuffleCount === cnt
                          ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {cnt} mã đề ({101}–{100 + cnt})
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isShufflingVariants}
                onClick={() => setExamToShuffle(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isShufflingVariants || !onPublishExam}
                onClick={async () => {
                  if (!examToShuffle || !onPublishExam) return;
                  setIsShufflingVariants(true);
                  try {
                    const codes: string[] = [];
                    for (let i = 1; i <= shuffleCount; i++) {
                      const code = String(100 + i);
                      codes.push(code);
                      const variant = shuffleExamVariant(examToShuffle, code, {
                        id: currentUserId,
                        name: currentUserName,
                        email: currentUserEmail,
                      });
                      await onPublishExam(variant);
                    }
                    setPublishSuccessMessage(
                      `Đã trộn và lưu thành công ${shuffleCount} mã đề (${codes.join(', ')}) từ đề "${examToShuffle.title}" vào Kho Đề Thi!`
                    );
                    setTimeout(() => setPublishSuccessMessage(null), 6000);
                    setExamToShuffle(null);
                  } finally {
                    setIsShufflingVariants(false);
                  }
                }}
                className="flex-1 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Shuffle size={14} />
                <span>{isShufflingVariants ? 'Đang trộn đề...' : `Tạo ${shuffleCount} Mã Đề`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL HỎI LẠI KHI XÓA ĐỀ THI VÀ TOÀN BỘ DỮ LIỆU LIÊN QUAN */}
      <DeleteConfirmationModal
        isOpen={Boolean(examToDelete)}
        itemType="exam"
        title="Xác Nhận Xóa Đề Thi Vĩnh Viễn"
        itemName={examToDelete?.title || ''}
        itemSubtitle={`${formatExamGradeLabel(examToDelete?.grade, 'full')} · ${examToDelete?.durationMinutes || 90} phút · ${examToDelete?.questions?.length || 0} câu hỏi`}
        isDeleting={isDeletingExam}
        onConfirm={handleConfirmDeleteExam}
        onCancel={() => setExamToDelete(null)}
      />
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  GameMatchingPair,
  GameQuestion,
  GameQuestionType,
  GameTrueFalseItem,
  GAME_SUBJECTS,
  GameSubject,
  QuestionDifficulty,
  UserProfile,
  isGradeScopedGameSubject,
  isLanguageGameSubject,
  normalizeGameSubject,
} from '../../types/math';
import { MathView } from '../MathView';
import {
  dbUploadAudioFile,
  dbUploadImageFile,
  getLastGameSaveError,
} from '../../services/dbSyncService';
import { GameAudioPlayer } from './GameAudioPlayer';
import {
  countFillBlanks,
  formatMatchingAnswerKey,
  formatMatchingReadable,
  formatTrueFalseAnswerKey,
  formatTrueFalseReadable,
  getGameQuestionTypeLabel,
} from './gamePool';
import {
  buildFullSubjectLatexTemplate,
  getGameSubjectLatexTemplate,
} from './gameLatexTemplates';
import {
  ParsedLatexGameItem,
  parseGameLatexQuestions,
} from './gameLatexParser';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Edit3,
  FileText,
  ImagePlus,
  Plus,
  Search,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';

interface GameQuestionManagerPanelProps {
  currentUser: UserProfile;
  gameQuestions: GameQuestion[];
  onSaveQuestions: (items: GameQuestion[]) => Promise<boolean>;
  onDeleteQuestion: (questionId: string) => Promise<boolean>;
  onClearAllQuestions: () => Promise<{ success: boolean; deletedCount: number; error?: string }>;
}

type UploadSubTab = 'manual' | 'latex' | 'bulk' | 'templates';
const PAGE_SIZE = 30;

const DIFF_LABELS: Record<QuestionDifficulty, string> = {
  nb: 'Nhận biết',
  th: 'Thông hiểu',
  vd: 'Vận dụng',
  vdc: 'Vận dụng cao',
};

const BULK_EXAMPLE = `Câu 1: Đạo hàm của hàm số $y = x^3 - 3x$ là:
A. $3x^2 - 3$
B. $3x^2 + 3$
C. $x^2 - 3$
D. $3x - 3$
Đáp án: A
Giải thích: $(x^3 - 3x)' = 3x^2 - 3$.

Câu 2: Nghiệm của phương trình $2x - 6 = 0$ là:
A. 2
B. 3
C. -3
D. 6
Đáp án: B`;

const EMPTY_TF_ITEMS = (): GameTrueFalseItem[] => [
  { subKey: 'a', text: '', isCorrect: true },
  { subKey: 'b', text: '', isCorrect: false },
  { subKey: 'c', text: '', isCorrect: true },
  { subKey: 'd', text: '', isCorrect: false },
];

function parseBulkMcqText(
  rawText: string,
  meta: {
    grade: 10 | 11 | 12;
    subject: GameSubject;
    topic: string;
    difficulty: QuestionDifficulty;
    user: UserProfile;
  }
): GameQuestion[] {
  const blocks = rawText
    .replace(/\r\n/g, '\n')
    .split(/\n(?=\s*(?:Câu|Bài)\s*\d+\s*[:.)])/i)
    .map((b) => b.trim())
    .filter(Boolean);

  const out: GameQuestion[] = [];
  const nowIso = new Date().toISOString();

  blocks.forEach((block, idx) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const promptLines: string[] = [];
    const optionsMap: Partial<Record<'A' | 'B' | 'C' | 'D', string>> = {};
    let answer = '';
    const explanationLines: string[] = [];
    let section: 'prompt' | 'options' | 'explanation' = 'prompt';

    lines.forEach((line) => {
      const ansMatch = line.match(/^(?:Đáp\s*án|DA|Answer|Key)\s*[:=]\s*([A-D])\b/i);
      if (ansMatch) {
        answer = ansMatch[1].toUpperCase();
        return;
      }
      const expMatch = line.match(/^(?:Giải\s*thích|Lời\s*giải|HD)\s*[:=]\s*(.*)$/i);
      if (expMatch) {
        section = 'explanation';
        if (expMatch[1].trim()) explanationLines.push(expMatch[1].trim());
        return;
      }
      if (section === 'explanation') {
        explanationLines.push(line);
        return;
      }
      const optMatch = line.match(/^([ABCD])\s*[.):]\s*(.+)$/);
      if (optMatch) {
        section = 'options';
        const k = optMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D';
        optionsMap[k] = optMatch[2].trim();
        return;
      }
      if (section === 'prompt') {
        promptLines.push(line.replace(/^(?:Câu|Bài)\s*\d+\s*[:.)]\s*/i, '').trim());
      }
    });

    const prompt = promptLines.join('\n').trim();
    const hasAllOptions = (['A', 'B', 'C', 'D'] as const).every((k) => Boolean(optionsMap[k]));
    if (!prompt || !hasAllOptions || !['A', 'B', 'C', 'D'].includes(answer)) return;

    out.push({
      id: `gq_bulk_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      grade: meta.grade,
      subject: meta.subject,
      topic: meta.topic.trim() || 'Tổng hợp',
      difficulty: meta.difficulty,
      type: 'mcq',
      prompt: prompt.slice(0, 4000),
      options: (['A', 'B', 'C', 'D'] as const).map((k) => ({
        key: k,
        text: String(optionsMap[k] || '').slice(0, 1200),
      })),
      correctAnswer: answer,
      explanation: explanationLines.join('\n').trim().slice(0, 4000),
      createdById: meta.user.id,
      createdByName: meta.user.name,
      createdAt: nowIso,
      updatedAt: nowIso,
      totalAttempts: 0,
      totalCorrect: 0,
    });
  });

  return out;
}

const EMPTY_MATCHING_PAIRS = (): GameMatchingPair[] => [
  { id: 'p_1', left: '', right: '' },
  { id: 'p_2', left: '', right: '' },
  { id: 'p_3', left: '', right: '' },
  { id: 'p_4', left: '', right: '' },
];

export const GameQuestionManagerPanel: React.FC<GameQuestionManagerPanelProps> = ({
  currentUser,
  gameQuestions,
  onSaveQuestions,
  onDeleteQuestion,
  onClearAllQuestions,
}) => {
  const [subTab, setSubTab] = useState<UploadSubTab>('manual');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Form thêm/sửa thủ công
  const [editingId, setEditingId] = useState<string | null>(null);
  const [grade, setGrade] = useState<10 | 11 | 12>(12);
  const [subject, setSubject] = useState<GameSubject>('Toán Học');
  const [topic, setTopic] = useState<string>('Tổng hợp');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('th');
  const [qType, setQType] = useState<GameQuestionType>('mcq');
  const [prompt, setPrompt] = useState<string>('');
  const [phonetic, setPhonetic] = useState<string>('');
  const [listeningAnswerMode, setListeningAnswerMode] = useState<'mcq' | 'short_answer'>('mcq');
  const [optA, setOptA] = useState<string>('');
  const [optB, setOptB] = useState<string>('');
  const [optC, setOptC] = useState<string>('');
  const [optD, setOptD] = useState<string>('');
  const [correctMcq, setCorrectMcq] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [tfItems, setTfItems] = useState<GameTrueFalseItem[]>(() => EMPTY_TF_ITEMS());
  const [matchingPairs, setMatchingPairs] = useState<GameMatchingPair[]>(() => EMPTY_MATCHING_PAIRS());
  const [blankAnswers, setBlankAnswers] = useState<string[]>(['']);
  const [correctShort, setCorrectShort] = useState<string>('');
  const [explanation, setExplanation] = useState<string>('');
  const [audioUrl, setAudioUrl] = useState<string>('');
  const [audioName, setAudioName] = useState<string>('');
  const [isUploadingAudio, setIsUploadingAudio] = useState<boolean>(false);

  // Bulk paste
  const [bulkText, setBulkText] = useState<string>('');
  const [bulkGrade, setBulkGrade] = useState<10 | 11 | 12>(12);
  const [bulkSubject, setBulkSubject] = useState<GameSubject>('Toán Học');
  const [bulkTopic, setBulkTopic] = useState<string>('Tổng hợp');
  const [bulkDifficulty, setBulkDifficulty] = useState<QuestionDifficulty>('th');

  // Quản lý danh sách đã đăng (phân trang để tiết kiệm RAM)
  const [listGradeFilter, setListGradeFilter] = useState<'all' | 10 | 11 | 12>('all');
  const [listSubjectFilter, setListSubjectFilter] = useState<'all' | GameSubject>('all');
  const [listTypeFilter, setListTypeFilter] = useState<'all' | GameQuestionType>('all');
  const [listSearch, setListSearch] = useState<string>('');
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);
  const [isClearingAll, setIsClearingAll] = useState<boolean>(false);

  // Mẫu LaTeX theo môn & dạng câu hỏi
  const [templateSubject, setTemplateSubject] = useState<GameSubject>('Toán Học');
  const [templateTypeFilter, setTemplateTypeFilter] = useState<'all' | GameQuestionType>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Nhập & tạo câu hỏi từ mã LaTeX / file .tex (đủ 7 dạng + gắn MP3 từng câu)
  const [latexInput, setLatexInput] = useState<string>('');
  const [latexFileName, setLatexFileName] = useState<string>('');
  const [latexGrade, setLatexGrade] = useState<10 | 11 | 12>(12);
  const [latexSubject, setLatexSubject] = useState<GameSubject>('Toán Học');
  const [latexDifficulty, setLatexDifficulty] = useState<QuestionDifficulty>('th');
  const [latexTopic, setLatexTopic] = useState<string>('Tổng hợp');
  const [latexParsedItems, setLatexParsedItems] = useState<ParsedLatexGameItem[]>([]);
  const [latexWarnings, setLatexWarnings] = useState<Array<{ index: number; message: string }>>([]);
  const [latexUploadingId, setLatexUploadingId] = useState<string | null>(null);
  const [latexUploadingImageId, setLatexUploadingImageId] = useState<string | null>(null);
  const [latexHasParsed, setLatexHasParsed] = useState<boolean>(false);

  const handleParseLatex = (overrideText?: string) => {
    const source = overrideText !== undefined ? overrideText : latexInput;
    if (!source.trim()) {
      setNotice({ type: 'error', text: 'Hãy dán mã LaTeX hoặc tải file .tex trước khi phân tích.' });
      return;
    }
    const result = parseGameLatexQuestions(source, {
      grade: latexGrade,
      subject: latexSubject,
      topic: latexTopic,
      difficulty: latexDifficulty,
      user: currentUser,
    });
    setLatexParsedItems(result.items);
    setLatexWarnings(result.warnings);
    setLatexHasParsed(true);
    if (result.items.length === 0 && result.warnings.length === 0) {
      setNotice({
        type: 'error',
        text: 'Không tìm thấy khối \\begin{gamequestion}...\\end{gamequestion} nào trong nội dung.',
      });
    } else {
      setNotice({
        type: result.items.length > 0 ? 'success' : 'error',
        text: `Đã nhận diện ${result.items.length} câu hợp lệ${result.warnings.length > 0 ? ` (${result.warnings.length} cảnh báo)` : ''}.`,
      });
    }
  };

  const handleLatexFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setLatexFileName(file.name);
      setLatexInput(text);
      handleParseLatex(text);
    } catch {
      setNotice({ type: 'error', text: 'Không thể đọc file LaTeX đã chọn.' });
    }
  };

  const handleLatexItemAudioUpload = async (
    questionId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    setLatexUploadingId(questionId);
    try {
      const res = await dbUploadAudioFile(file);
      if (res.success && res.fileUrl) {
        setLatexParsedItems((prev) =>
          prev.map((it) =>
            it.question.id === questionId
              ? {
                  ...it,
                  needsAudioUpload: false,
                  question: {
                    ...it.question,
                    audioUrl: res.fileUrl,
                    audioName: res.fileName || file.name,
                  },
                }
              : it
          )
        );
        setNotice({
          type: 'success',
          text: `Đã gắn file nghe "${res.fileName || file.name}".`,
        });
      } else {
        setNotice({ type: 'error', text: res.error || 'Tải file nghe thất bại.' });
      }
    } finally {
      setLatexUploadingId(null);
    }
  };

  const handleRemoveLatexItemAudio = (questionId: string) => {
    setLatexParsedItems((prev) =>
      prev.map((it) =>
        it.question.id === questionId
          ? {
              ...it,
              needsAudioUpload: it.question.type === 'listening',
              question: {
                ...it.question,
                audioUrl: undefined,
                audioName: undefined,
              },
            }
          : it
      )
    );
  };

  const handleLatexItemImageUpload = async (
    questionId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    setLatexUploadingImageId(questionId);
    try {
      const res = await dbUploadImageFile(file);
      if (res.success && res.fileUrl) {
        setLatexParsedItems((prev) =>
          prev.map((it) =>
            it.question.id === questionId
              ? {
                  ...it,
                  imageHint: undefined,
                  question: {
                    ...it.question,
                    imageUrl: res.fileUrl,
                  },
                }
              : it
          )
        );
        setNotice({
          type: 'success',
          text: `Đã chèn ảnh "${res.fileName || file.name}".`,
        });
      } else {
        setNotice({ type: 'error', text: res.error || 'Tải ảnh thất bại.' });
      }
    } finally {
      setLatexUploadingImageId(null);
    }
  };

  const handleRemoveLatexItemImage = (questionId: string) => {
    setLatexParsedItems((prev) =>
      prev.map((it) =>
        it.question.id === questionId
          ? {
              ...it,
              question: {
                ...it.question,
                imageUrl: undefined,
              },
            }
          : it
      )
    );
  };

  const handleRemoveLatexPreviewItem = (questionId: string) => {
    setLatexParsedItems((prev) => prev.filter((it) => it.question.id !== questionId));
  };

  const missingListeningAudioCount = useMemo(
    () =>
      latexParsedItems.filter(
        (it) => it.question.type === 'listening' && !it.question.audioUrl
      ).length,
    [latexParsedItems]
  );

  const handleSaveLatexQuestions = async () => {
    if (latexParsedItems.length === 0) return;
    if (missingListeningAudioCount > 0) {
      setNotice({
        type: 'error',
        text: `Còn ${missingListeningAudioCount} câu Bài nghe chưa gắn file MP3. Vui lòng gắn file nghe trước khi đăng.`,
      });
      return;
    }
    setIsSaving(true);
    setNotice(null);
    try {
      const ok = await onSaveQuestions(latexParsedItems.map((it) => it.question));
      if (ok) {
        setNotice({
          type: 'success',
          text: `Đã đăng thành công ${latexParsedItems.length} câu hỏi từ LaTeX.`,
        });
        setLatexParsedItems([]);
        setLatexWarnings([]);
        setLatexInput('');
        setLatexFileName('');
        setLatexHasParsed(false);
      } else {
        setNotice({
          type: 'error',
          text:
            getLastGameSaveError() ||
            'Không thể lưu câu hỏi. Kiểm tra quyền Admin hoặc đăng nhập lại.',
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const activeSubjectTemplate = useMemo(
    () => getGameSubjectLatexTemplate(templateSubject),
    [templateSubject]
  );

  const visibleTemplateSections = useMemo(() => {
    if (templateTypeFilter === 'all') return activeSubjectTemplate.sections;
    return activeSubjectTemplate.sections.filter((s) => s.type === templateTypeFilter);
  }, [activeSubjectTemplate, templateTypeFilter]);

  const handleCopyTemplate = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      setNotice({ type: 'error', text: 'Trình duyệt không cho phép sao chép tự động.' });
    }
  };

  const handleDownloadSubjectLatex = () => {
    const content = buildFullSubjectLatexTemplate(templateSubject);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mau-latex-tro-choi-${activeSubjectTemplate.slug}.tex`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const detectedBlankCount = useMemo(() => countFillBlanks(prompt), [prompt]);

  const resetManualForm = () => {
    setEditingId(null);
    setPrompt('');
    setPhonetic('');
    setListeningAnswerMode('mcq');
    setOptA('');
    setOptB('');
    setOptC('');
    setOptD('');
    setCorrectMcq('A');
    setTfItems(EMPTY_TF_ITEMS());
    setMatchingPairs(EMPTY_MATCHING_PAIRS());
    setBlankAnswers(['']);
    setCorrectShort('');
    setExplanation('');
    setAudioUrl('');
    setAudioName('');
  };

  const handleAudioFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    setIsUploadingAudio(true);
    try {
      const res = await dbUploadAudioFile(file);
      if (res.success && res.fileUrl) {
        setAudioUrl(res.fileUrl);
        setAudioName(res.fileName || file.name);
        setNotice({
          type: 'success',
          text: `Đã tải lên file nghe "${res.fileName || file.name}"${res.fileSize ? ` (${res.fileSize})` : ''}.`,
        });
      } else {
        setNotice({
          type: 'error',
          text: res.error || 'Không thể tải file nghe lên máy chủ.',
        });
      }
    } finally {
      setIsUploadingAudio(false);
    }
  };

  const handleConfirmClearAll = async () => {
    setIsClearingAll(true);
    setNotice(null);
    try {
      const res = await onClearAllQuestions();
      if (res.success) {
        setConfirmClearAll(false);
        setConfirmDeleteId(null);
        setVisibleLimit(PAGE_SIZE);
        setNotice({
          type: 'success',
          text: `Đã xóa nhanh toàn bộ ${res.deletedCount} câu hỏi trong kho trò chơi.`,
        });
      } else {
        setNotice({
          type: 'error',
          text: res.error || 'Không thể xóa toàn bộ câu hỏi. Vui lòng thử lại.',
        });
      }
    } finally {
      setIsClearingAll(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    const effectiveType: GameQuestionType =
      !isLanguageGameSubject(subject) && (qType === 'flashcard' || qType === 'listening')
        ? 'mcq'
        : qType;
    const isMcqLike =
      effectiveType === 'mcq' ||
      (effectiveType === 'listening' && listeningAnswerMode === 'mcq');

    if (!prompt.trim()) {
      setNotice({
        type: 'error',
        text:
          effectiveType === 'flashcard'
            ? 'Vui lòng nhập từ vựng / nội dung mặt trước của thẻ ghi nhớ.'
            : 'Vui lòng nhập nội dung câu hỏi.',
      });
      return;
    }
    if (effectiveType === 'listening' && !audioUrl.trim()) {
      setNotice({
        type: 'error',
        text: 'Vui lòng tải lên file nghe MP3 hoặc dán đường dẫn âm thanh cho bài nghe.',
      });
      return;
    }
    if (isMcqLike && (!optA.trim() || !optB.trim() || !optC.trim() || !optD.trim())) {
      setNotice({ type: 'error', text: 'Vui lòng nhập đầy đủ cả 4 phương án A, B, C, D.' });
      return;
    }
    if (effectiveType === 'true_false' && tfItems.some((it) => !it.text.trim())) {
      setNotice({ type: 'error', text: 'Vui lòng nhập đầy đủ cả 4 mệnh đề a, b, c, d.' });
      return;
    }
    if (
      (effectiveType === 'short_answer' ||
        (effectiveType === 'listening' && listeningAnswerMode === 'short_answer')) &&
      !correctShort.trim()
    ) {
      setNotice({ type: 'error', text: 'Vui lòng nhập đáp án đúng cho câu hỏi.' });
      return;
    }
    if (effectiveType === 'flashcard' && !correctShort.trim()) {
      setNotice({ type: 'error', text: 'Vui lòng nhập nghĩa / nội dung mặt sau của thẻ ghi nhớ.' });
      return;
    }

    const cleanedMatchingPairs = matchingPairs
      .map((p, idx) => ({
        id: p.id || `p_${idx + 1}`,
        left: p.left.trim(),
        right: p.right.trim(),
      }))
      .filter((p) => p.left || p.right);

    if (effectiveType === 'matching') {
      if (cleanedMatchingPairs.length < 2) {
        setNotice({ type: 'error', text: 'Vui lòng nhập ít nhất 2 cặp nối cột A và cột B.' });
        return;
      }
      if (cleanedMatchingPairs.some((p) => !p.left || !p.right)) {
        setNotice({ type: 'error', text: 'Mỗi cặp nối cần điền đầy đủ cả hai cột A và B.' });
        return;
      }
    }

    const blankCount = countFillBlanks(prompt);
    const cleanedBlankAnswers = Array.from({ length: blankCount }, (_, i) =>
      String(blankAnswers[i] || '').trim()
    );
    if (effectiveType === 'fill_blank') {
      if (blankCount < 1) {
        setNotice({
          type: 'error',
          text: 'Hãy chèn ít nhất 1 ô trống bằng ký hiệu ___ (hoặc bấm nút "+ Chèn ô trống") trong nội dung câu hỏi.',
        });
        return;
      }
      if (blankCount > 12) {
        setNotice({ type: 'error', text: 'Mỗi câu điền từ hỗ trợ tối đa 12 ô trống.' });
        return;
      }
      if (cleanedBlankAnswers.some((ans) => !ans)) {
        setNotice({ type: 'error', text: 'Vui lòng nhập đáp án đúng cho tất cả các ô trống.' });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const cleanedTfItems = tfItems.map((it) => ({
      subKey: it.subKey,
      text: it.text.trim(),
      isCorrect: Boolean(it.isCorrect),
    }));
    const item: GameQuestion = {
      id: editingId || `gq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      grade,
      subject,
      topic: topic.trim() || 'Tổng hợp',
      difficulty,
      type: effectiveType,
      prompt: prompt.trim(),
      ...(effectiveType === 'flashcard' && phonetic.trim()
        ? { phonetic: phonetic.trim().slice(0, 200) }
        : {}),
      ...(isMcqLike
        ? {
            options: [
              { key: 'A', text: optA.trim() },
              { key: 'B', text: optB.trim() },
              { key: 'C', text: optC.trim() },
              { key: 'D', text: optD.trim() },
            ],
          }
        : effectiveType === 'true_false'
          ? { tfItems: cleanedTfItems }
          : effectiveType === 'matching'
            ? { matchingPairs: cleanedMatchingPairs }
            : effectiveType === 'fill_blank'
              ? { blankAnswers: cleanedBlankAnswers }
              : {}),
      correctAnswer: isMcqLike
        ? correctMcq
        : effectiveType === 'true_false'
          ? formatTrueFalseAnswerKey(cleanedTfItems)
          : effectiveType === 'matching'
            ? formatMatchingAnswerKey(cleanedMatchingPairs)
            : effectiveType === 'fill_blank'
              ? cleanedBlankAnswers.join(' ; ').slice(0, 1000)
              : correctShort.trim(),
      explanation: explanation.trim(),
      ...(audioUrl.trim()
        ? {
            audioUrl: audioUrl.trim(),
            ...(audioName.trim() ? { audioName: audioName.trim() } : {}),
          }
        : {}),
      createdById: currentUser.id,
      createdByName: currentUser.name,
      createdAt: editingId
        ? gameQuestions.find((q) => q.id === editingId)?.createdAt || nowIso
        : nowIso,
      updatedAt: nowIso,
    };

    setIsSaving(true);
    try {
      const ok = await onSaveQuestions([item]);
      if (ok) {
        setNotice({
          type: 'success',
          text: editingId
            ? 'Đã cập nhật câu hỏi trò chơi thành công.'
            : 'Đã đăng câu hỏi mới vào kho trò chơi thành công.',
        });
        resetManualForm();
      } else {
        setNotice({
          type: 'error',
          text: getLastGameSaveError() || 'Không thể lưu câu hỏi. Vui lòng thử lại.',
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const bulkParsedPreview = useMemo(() => {
    if (!bulkText.trim()) return [];
    return parseBulkMcqText(bulkText, {
      grade: bulkGrade,
      subject: bulkSubject,
      topic: bulkTopic,
      difficulty: bulkDifficulty,
      user: currentUser,
    });
  }, [bulkText, bulkGrade, bulkSubject, bulkTopic, bulkDifficulty, currentUser]);

  const handleBulkSave = async () => {
    if (bulkParsedPreview.length === 0) {
      setNotice({
        type: 'error',
        text: 'Không tách được câu hỏi hợp lệ. Hãy kiểm tra đúng định dạng Câu 1 / A. B. C. D. / Đáp án:.',
      });
      return;
    }
    setIsSaving(true);
    setNotice(null);
    try {
      const ok = await onSaveQuestions(bulkParsedPreview);
      if (ok) {
        setNotice({
          type: 'success',
          text: `Đã tải lên thành công ${bulkParsedPreview.length} câu hỏi vào trò chơi.`,
        });
        setBulkText('');
      } else {
        setNotice({
          type: 'error',
          text: getLastGameSaveError() || 'Lưu hàng loạt thất bại. Vui lòng thử lại.',
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleStartEdit = (q: GameQuestion) => {
    setSubTab('manual');
    setEditingId(q.id);
    setGrade(q.grade);
    const subj = normalizeGameSubject(q.subject);
    setSubject(subj);
    setTopic(q.topic || 'Tổng hợp');
    setDifficulty(q.difficulty || 'th');
    setQType(q.type);
    setPrompt(q.prompt);
    setPhonetic(q.phonetic || '');
    const hasMcqOpts = Array.isArray(q.options) && q.options.length >= 4;
    if (q.type === 'mcq' || (q.type === 'listening' && hasMcqOpts)) {
      setListeningAnswerMode('mcq');
      const opts = q.options || [];
      setOptA(opts.find((o) => o.key === 'A')?.text || '');
      setOptB(opts.find((o) => o.key === 'B')?.text || '');
      setOptC(opts.find((o) => o.key === 'C')?.text || '');
      setOptD(opts.find((o) => o.key === 'D')?.text || '');
      setCorrectMcq(
        (['A', 'B', 'C', 'D'].includes(q.correctAnswer.toUpperCase())
          ? q.correctAnswer.toUpperCase()
          : 'A') as 'A' | 'B' | 'C' | 'D'
      );
      setCorrectShort('');
    } else if (q.type === 'true_false') {
      const existing = q.tfItems || [];
      setTfItems(
        (['a', 'b', 'c', 'd'] as const).map((subKey, idx) => {
          const found = existing.find((it) => it.subKey === subKey) || existing[idx];
          return {
            subKey,
            text: found?.text || '',
            isCorrect: Boolean(found?.isCorrect),
          };
        })
      );
    } else if (q.type === 'matching') {
      const existingPairs = Array.isArray(q.matchingPairs) ? q.matchingPairs : [];
      setMatchingPairs(
        existingPairs.length >= 2
          ? existingPairs.map((p, idx) => ({
              id: p.id || `p_${idx + 1}`,
              left: p.left || '',
              right: p.right || '',
            }))
          : EMPTY_MATCHING_PAIRS()
      );
      setCorrectShort('');
    } else if (q.type === 'fill_blank') {
      const existingBlanks = Array.isArray(q.blankAnswers) ? q.blankAnswers : [];
      setBlankAnswers(existingBlanks.length > 0 ? [...existingBlanks] : ['']);
      setCorrectShort('');
    } else {
      if (q.type === 'listening') setListeningAnswerMode('short_answer');
      setCorrectShort(q.correctAnswer);
    }
    setExplanation(q.explanation || '');
    setAudioUrl(q.audioUrl || '');
    setAudioName(q.audioName || '');
    setNotice(null);
  };

  const filteredList = useMemo(() => {
    const kw = listSearch.trim().toLowerCase();
    return gameQuestions.filter((q) => {
      if (
        listGradeFilter !== 'all' &&
        (!isGradeScopedGameSubject(q.subject) || q.grade !== listGradeFilter)
      ) {
        return false;
      }
      if (listSubjectFilter !== 'all' && normalizeGameSubject(q.subject) !== listSubjectFilter) {
        return false;
      }
      if (listTypeFilter !== 'all' && q.type !== listTypeFilter) {
        return false;
      }
      if (
        kw &&
        !q.prompt.toLowerCase().includes(kw) &&
        !(q.topic || '').toLowerCase().includes(kw) &&
        !normalizeGameSubject(q.subject).toLowerCase().includes(kw) &&
        !getGameQuestionTypeLabel(q.type).toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [gameQuestions, listGradeFilter, listSubjectFilter, listTypeFilter, listSearch]);

  return (
    <div className="space-y-6">
      {/* Thanh chọn cách tải câu hỏi (độc lập hoàn toàn với kho đề thi giáo viên) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100">
          {(
            [
              { id: 'manual' as const, label: 'Thêm từng câu', icon: Plus },
              { id: 'latex' as const, label: 'Tạo từ LaTeX', icon: Code2 },
              { id: 'bulk' as const, label: 'Nhập nhanh MCQ', icon: FileText },
              { id: 'templates' as const, label: 'Mẫu LaTeX', icon: Download },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubTab(t.id);
                  setNotice(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  subTab === t.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon size={13} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
        <span className="text-xs text-slate-500 tabular-nums">
          Tổng cộng <strong className="text-slate-900">{gameQuestions.length}</strong> câu hỏi đang hoạt động
        </span>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <CheckCircle2 size={15} className="shrink-0" />
          <span>{notice.text}</span>
        </div>
      )}

      {/* 1. FORM THÊM / SỬA TỪNG CÂU */}
      {subTab === 'manual' && (
        <form
          onSubmit={handleManualSubmit}
          className="p-5 rounded-2xl bg-white border border-slate-200 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold text-sm text-slate-900">
              {editingId ? 'Chỉnh sửa câu hỏi trò chơi' : 'Đăng câu hỏi mới cho trò chơi'}
            </h4>
            {editingId && (
              <button
                type="button"
                onClick={resetManualForm}
                className="text-xs text-slate-500 hover:text-slate-800 font-semibold cursor-pointer"
              >
                Hủy sửa
              </button>
            )}
          </div>

          <div
            className={`grid grid-cols-2 ${
              isGradeScopedGameSubject(subject) ? 'sm:grid-cols-5' : 'sm:grid-cols-4'
            } gap-3`}
          >
            {isGradeScopedGameSubject(subject) && (
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">Khối lớp</label>
                <select
                  value={grade}
                  onChange={(e) => setGrade(Number(e.target.value) as 10 | 11 | 12)}
                  className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
                >
                  <option value={10}>Khối 10</option>
                  <option value={11}>Khối 11</option>
                  <option value={12}>Khối 12</option>
                </select>
              </div>
            )}
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Môn học</label>
              <select
                value={subject}
                onChange={(e) => {
                  const nextSubj = normalizeGameSubject(e.target.value);
                  setSubject(nextSubj);
                  if (
                    !isLanguageGameSubject(nextSubj) &&
                    (qType === 'flashcard' || qType === 'listening')
                  ) {
                    setQType('mcq');
                  }
                }}
                className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
              >
                {GAME_SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Mức độ</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
                className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
              >
                <option value="nb">Nhận biết</option>
                <option value="th">Thông hiểu</option>
                <option value="vd">Vận dụng</option>
                <option value="vdc">Vận dụng cao</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Dạng câu hỏi</label>
              <select
                value={qType}
                onChange={(e) => setQType(e.target.value as GameQuestionType)}
                className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
              >
                <option value="mcq">Trắc nghiệm</option>
                <option value="true_false">Đúng / Sai (4 ý)</option>
                <option value="short_answer">Trả lời ngắn</option>
                <option value="matching">Nối câu (ghép cặp)</option>
                <option value="fill_blank">Điền từ vào chỗ trống</option>
                {isLanguageGameSubject(subject) && (
                  <>
                    <option value="flashcard">Thẻ ghi nhớ</option>
                    <option value="listening">Bài nghe (MP3)</option>
                  </>
                )}
              </select>
            </div>
            <div className="space-y-1 col-span-2 sm:col-span-1">
              <label className="font-semibold text-slate-700 block">Chủ đề</label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="VD: Đạo hàm"
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          {qType === 'listening' && (
            <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Volume2 size={15} className="text-blue-700 shrink-0" />
                  <label className="font-bold text-slate-900">
                    File nghe MP3 bắt buộc cho bài nghe (tối đa 15 MB)
                  </label>
                </div>
                <label
                  className={`h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isUploadingAudio
                      ? 'bg-slate-200 border-slate-300 text-slate-500 pointer-events-none'
                      : 'bg-blue-600 border-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  <Upload size={13} />
                  <span>{isUploadingAudio ? 'Đang tải lên...' : 'Tải file MP3'}</span>
                  <input
                    type="file"
                    accept=".mp3,.m4a,.wav,.ogg,audio/mpeg,audio/mp3,audio/wav,audio/mp4,audio/ogg"
                    onChange={handleAudioFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={audioUrl}
                  onChange={(e) => setAudioUrl(e.target.value)}
                  placeholder="Hoặc dán đường dẫn https://... tới file MP3"
                  className="flex-1 h-9 px-3 rounded-xl border border-blue-200 bg-white text-xs focus:outline-none focus:border-blue-600"
                />
                {audioUrl.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setAudioUrl('');
                      setAudioName('');
                    }}
                    className="h-9 px-3 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
                  >
                    <X size={13} />
                    <span>Gỡ file nghe</span>
                  </button>
                )}
              </div>

              {audioUrl.trim() && (
                <GameAudioPlayer audioUrl={audioUrl} audioName={audioName} compact />
              )}
            </div>
          )}

          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="font-semibold text-slate-700 block">
                {qType === 'flashcard'
                  ? 'Mặt trước thẻ ghi nhớ (Từ vựng / cụm từ / chữ Hán)'
                  : qType === 'listening'
                    ? 'Yêu cầu / Câu hỏi bài nghe'
                    : qType === 'matching'
                      ? 'Yêu cầu nối câu'
                      : qType === 'fill_blank'
                        ? 'Câu / đoạn văn có chỗ trống (dùng ký hiệu ___ cho mỗi ô trống)'
                        : 'Nội dung câu hỏi (hỗ trợ LaTeX bằng $...$)'}
              </label>
              {qType === 'fill_blank' && (
                <button
                  type="button"
                  onClick={() => {
                    setPrompt((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}___ `);
                  }}
                  className="h-7 px-2.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Plus size={12} />
                  <span>Chèn ô trống (___)</span>
                </button>
              )}
            </div>
            <textarea
              rows={qType === 'flashcard' ? 2 : 3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                qType === 'flashcard'
                  ? subject === 'Tiếng Trung'
                    ? 'VD: 你好 / 学习 / 谢谢'
                    : 'VD: resilience / take for granted'
                  : qType === 'listening'
                    ? 'VD: Nghe đoạn hội thoại và chọn đáp án đúng...'
                    : qType === 'matching'
                      ? 'VD: Nối mỗi khái niệm ở cột A với ý đúng ở cột B.'
                      : qType === 'fill_blank'
                        ? 'VD: Thủ đô của Việt Nam là ___ và nằm ở miền ___.'
                        : 'VD: Tìm giá trị lớn nhất của hàm số $y = -x^2 + 4x + 1$...'
              }
              className="w-full p-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
            />
            {prompt.trim() && qType !== 'flashcard' && qType !== 'fill_blank' && (
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs">
                <span className="text-slate-500 mr-1.5">Xem trước:</span>
                <MathView math={prompt} />
              </div>
            )}
          </div>

          {qType === 'flashcard' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  {subject === 'Tiếng Trung' ? 'Pinyin (tùy chọn)' : 'Phiên âm IPA (tùy chọn)'}
                </label>
                <input
                  type="text"
                  value={phonetic}
                  onChange={(e) => setPhonetic(e.target.value)}
                  placeholder={subject === 'Tiếng Trung' ? 'VD: nǐ hǎo' : 'VD: /rɪˈzɪl.jəns/'}
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  Mặt sau thẻ (Nghĩa tiếng Việt)
                </label>
                <input
                  type="text"
                  value={correctShort}
                  onChange={(e) => setCorrectShort(e.target.value)}
                  placeholder={subject === 'Tiếng Trung' ? 'VD: Xin chào' : 'VD: Sự kiên cường, khả năng phục hồi'}
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-semibold focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>
          )}

          {qType === 'listening' && (
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-700">Hình thức trả lời:</span>
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100">
                <button
                  type="button"
                  onClick={() => setListeningAnswerMode('mcq')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    listeningAnswerMode === 'mcq'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Trắc nghiệm A/B/C/D
                </button>
                <button
                  type="button"
                  onClick={() => setListeningAnswerMode('short_answer')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    listeningAnswerMode === 'short_answer'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Điền đáp án ngắn
                </button>
              </div>
            </div>
          )}

          {qType === 'mcq' || (qType === 'listening' && listeningAnswerMode === 'mcq') ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    { key: 'A' as const, val: optA, set: setOptA },
                    { key: 'B' as const, val: optB, set: setOptB },
                    { key: 'C' as const, val: optC, set: setOptC },
                    { key: 'D' as const, val: optD, set: setOptD },
                  ] as const
                ).map((o) => (
                  <div key={o.key} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCorrectMcq(o.key)}
                      title={`Đặt ${o.key} làm đáp án đúng`}
                      className={`w-8 h-9 rounded-lg font-mono font-bold border shrink-0 cursor-pointer transition-colors ${
                        correctMcq === o.key
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-slate-50 border-slate-300 text-slate-700 hover:border-emerald-400'
                      }`}
                    >
                      {o.key}
                    </button>
                    <input
                      type="text"
                      value={o.val}
                      onChange={(e) => o.set(e.target.value)}
                      placeholder={`Nội dung phương án ${o.key}...`}
                      className="flex-1 h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                Bấm vào ô chữ cái A/B/C/D để chọn đáp án đúng (hiện đang chọn:{' '}
                <strong className="text-emerald-700">{correctMcq}</strong>).
              </p>
            </div>
          ) : qType === 'true_false' ? (
            <div className="space-y-2.5">
              <label className="font-semibold text-slate-700 block">
                4 mệnh đề Đúng / Sai (học sinh phải chọn đúng cả 4 ý để nhận +1 điểm)
              </label>
              <div className="space-y-2">
                {tfItems.map((item, idx) => (
                  <div key={item.subKey} className="flex items-center gap-2">
                    <span className="w-7 h-9 rounded-lg bg-slate-100 border border-slate-200 font-mono font-bold text-slate-700 flex items-center justify-center shrink-0">
                      {item.subKey}
                    </span>
                    <input
                      type="text"
                      value={item.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTfItems((prev) =>
                          prev.map((row, rIdx) => (rIdx === idx ? { ...row, text: val } : row))
                        );
                      }}
                      placeholder={`Nội dung mệnh đề ${item.subKey}...`}
                      className="flex-1 h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
                    />
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setTfItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, isCorrect: true } : row
                            )
                          )
                        }
                        className={`px-2.5 h-8 rounded-md text-[11px] font-bold cursor-pointer ${
                          item.isCorrect
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Đúng
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setTfItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, isCorrect: false } : row
                            )
                          )
                        }
                        className={`px-2.5 h-8 rounded-md text-[11px] font-bold cursor-pointer ${
                          !item.isCorrect
                            ? 'bg-rose-600 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Sai
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : qType === 'matching' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-semibold text-slate-700 block">
                  Các cặp nối cột A ↔ cột B (hệ thống tự động xáo trộn cột B khi học sinh chơi)
                </label>
                {matchingPairs.length < 8 && (
                  <button
                    type="button"
                    onClick={() =>
                      setMatchingPairs((prev) => [
                        ...prev,
                        { id: `p_${Date.now()}_${prev.length + 1}`, left: '', right: '' },
                      ])
                    }
                    className="h-8 px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={13} />
                    <span>Thêm cặp</span>
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {matchingPairs.map((pair, idx) => (
                  <div key={pair.id} className="grid grid-cols-12 gap-2 items-center">
                    <span className="col-span-1 h-9 rounded-lg bg-slate-100 border border-slate-200 font-mono font-bold text-slate-700 flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={pair.left}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMatchingPairs((prev) =>
                          prev.map((row, rIdx) => (rIdx === idx ? { ...row, left: val } : row))
                        );
                      }}
                      placeholder={`Cột A - mục ${idx + 1}...`}
                      className="col-span-5 h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
                    />
                    <input
                      type="text"
                      value={pair.right}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMatchingPairs((prev) =>
                          prev.map((row, rIdx) => (rIdx === idx ? { ...row, right: val } : row))
                        );
                      }}
                      placeholder={`Cột B - cặp tương ứng ${idx + 1}...`}
                      className="col-span-5 h-9 px-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
                    />
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={matchingPairs.length <= 2}
                        onClick={() =>
                          setMatchingPairs((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                        }
                        title="Xóa cặp này"
                        className="h-9 w-9 rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                Tối thiểu 2 cặp, tối đa 8 cặp. Học sinh phải ghép đúng toàn bộ để nhận +1 điểm.
              </p>
            </div>
          ) : qType === 'fill_blank' ? (
            <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">
                  Đáp án cho từng ô trống (phát hiện:{' '}
                  <strong className="text-blue-700 font-mono">{detectedBlankCount}</strong> ô)
                </span>
                <span className="text-[11px] text-slate-500">
                  Có thể ngăn cách nhiều đáp án tương đương bằng dấu | (VD: Hà Nội|Hanoi)
                </span>
              </div>
              {detectedBlankCount === 0 ? (
                <p className="text-xs text-amber-700">
                  Chưa có ô trống nào trong nội dung câu hỏi. Hãy bấm nút &ldquo;Chèn ô trống (___)&rdquo; ở phía trên.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {Array.from({ length: Math.min(12, detectedBlankCount) }, (_, idx) => (
                    <div key={idx} className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600 block">
                        Ô trống ({idx + 1})
                      </label>
                      <input
                        type="text"
                        value={blankAnswers[idx] || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setBlankAnswers((prev) => {
                            const next = [...prev];
                            next[idx] = val;
                            return next;
                          });
                        }}
                        placeholder={`Đáp án cho ô (${idx + 1})...`}
                        className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-semibold focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : qType !== 'flashcard' ? (
            <div className="space-y-1 max-w-sm">
              <label className="font-semibold text-slate-700 block">Đáp án chuẩn</label>
              <input
                type="text"
                value={correctShort}
                onChange={(e) => setCorrectShort(e.target.value)}
                placeholder={
                  qType === 'listening'
                    ? 'VD: library / 你好 / 12:30...'
                    : 'VD: 5, -2.5, 3/4...'
                }
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold focus:outline-none focus:border-blue-600"
              />
            </div>
          ) : null}

          {/* File nghe MP3 tùy chọn cho các dạng câu hỏi khác (Bài nghe đã có ở trên) */}
          {qType !== 'listening' && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Volume2 size={15} className="text-blue-600 shrink-0" />
                  <label className="font-semibold text-slate-800">
                    {qType === 'flashcard'
                      ? 'File phát âm MP3 cho thẻ ghi nhớ (tùy chọn, tối đa 15 MB)'
                      : 'File nghe MP3 cho câu hỏi (tùy chọn, tối đa 15 MB)'}
                  </label>
                </div>
                <label
                  className={`h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isUploadingAudio
                      ? 'bg-slate-200 border-slate-300 text-slate-500 pointer-events-none'
                      : 'bg-white border-blue-200 text-blue-700 hover:bg-blue-50'
                  }`}
                >
                  <Upload size={13} />
                  <span>{isUploadingAudio ? 'Đang tải lên...' : 'Tải file MP3'}</span>
                  <input
                    type="file"
                    accept=".mp3,.m4a,.wav,.ogg,audio/mpeg,audio/mp3,audio/wav,audio/mp4,audio/ogg"
                    onChange={handleAudioFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={audioUrl}
                  onChange={(e) => setAudioUrl(e.target.value)}
                  placeholder="Hoặc dán đường dẫn https://... tới file MP3"
                  className="flex-1 h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs focus:outline-none focus:border-blue-600"
                />
                {audioUrl.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setAudioUrl('');
                      setAudioName('');
                    }}
                    className="h-9 px-3 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
                  >
                    <X size={13} />
                    <span>Gỡ file nghe</span>
                  </button>
                )}
              </div>

              {audioUrl.trim() && (
                <GameAudioPlayer audioUrl={audioUrl} audioName={audioName} compact />
              )}
            </div>
          )}

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">
              {qType === 'flashcard'
                ? 'Ví dụ / ghi chú cách dùng (hiển thị ở mặt sau khi lật thẻ, tùy chọn)'
                : 'Giải thích ngắn gọn (tùy chọn)'}
            </label>
            <textarea
              rows={2}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder={
                qType === 'flashcard'
                  ? subject === 'Tiếng Trung'
                    ? 'VD: 你好，很高兴认识你！ (Xin chào, rất vui được gặp bạn!)'
                    : 'VD: She showed great resilience after the setback.'
                  : 'Ghi chú lời giải nội bộ dành cho quản trị viên (không công bố cho học sinh)...'
              }
              className="w-full p-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={isSaving || isUploadingAudio}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Upload size={14} />
              <span>
                {isSaving
                  ? 'Đang lưu...'
                  : editingId
                    ? 'Lưu thay đổi'
                    : 'Đăng câu hỏi'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* 1B. TẠO CÂU HỎI TỪ MÃ LATEX / FILE .TEX (ĐỦ 7 DẠNG + GẮN MP3 TỪNG CÂU) */}
      {subTab === 'latex' && (
        <div className="p-5 rounded-2xl bg-white border border-slate-200 space-y-5 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h4 className="font-bold text-sm text-slate-900">
                Tạo câu hỏi trò chơi từ mã LaTeX hoặc file .tex
              </h4>
              <p className="text-slate-500">
                Hỗ trợ đủ 7 dạng: Trắc nghiệm, Đúng/Sai, Trả lời ngắn, Nối câu, Điền từ, Thẻ ghi nhớ và Bài nghe MP3 (riêng Tiếng Anh &amp; Tiếng Trung).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const sample = buildFullSubjectLatexTemplate(latexSubject);
                  setLatexInput(sample);
                  setLatexFileName('');
                  handleParseLatex(sample);
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
              >
                Nạp mẫu {latexSubject}
              </button>
              <label className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload size={14} />
                <span>Tải file .tex</span>
                <input
                  type="file"
                  accept=".tex,.txt,text/plain"
                  onChange={handleLatexFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div
            className={`grid grid-cols-2 ${
              isGradeScopedGameSubject(latexSubject) ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
            } gap-3`}
          >
            {isGradeScopedGameSubject(latexSubject) && (
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">Khối mặc định</label>
                <select
                  value={latexGrade}
                  onChange={(e) => setLatexGrade(Number(e.target.value) as 10 | 11 | 12)}
                  className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
                >
                  <option value={10}>Khối 10</option>
                  <option value={11}>Khối 11</option>
                  <option value={12}>Khối 12</option>
                </select>
              </div>
            )}
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Môn mặc định</label>
              <select
                value={latexSubject}
                onChange={(e) => setLatexSubject(normalizeGameSubject(e.target.value))}
                className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
              >
                {GAME_SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Mức độ mặc định</label>
              <select
                value={latexDifficulty}
                onChange={(e) => setLatexDifficulty(e.target.value as QuestionDifficulty)}
                className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
              >
                <option value="nb">Nhận biết</option>
                <option value="th">Thông hiểu</option>
                <option value="vd">Vận dụng</option>
                <option value="vdc">Vận dụng cao</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Chủ đề mặc định</label>
              <input
                type="text"
                value={latexTopic}
                onChange={(e) => setLatexTopic(e.target.value)}
                placeholder="VD: Tổng hợp"
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            {latexFileName && (
              <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 font-semibold">
                <span>Đã tải file: {latexFileName}</span>
                <button
                  type="button"
                  onClick={() => {
                    setLatexFileName('');
                    setLatexInput('');
                    setLatexParsedItems([]);
                    setLatexWarnings([]);
                    setLatexHasParsed(false);
                  }}
                  className="text-blue-600 hover:text-blue-900 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}
            <textarea
              rows={10}
              value={latexInput}
              onChange={(e) => setLatexInput(e.target.value)}
              placeholder={`Dán mã LaTeX theo định dạng \\begin{gamequestion}[type=..., grade=12, diff=th, topic=...] ... \\end{gamequestion} tại đây, hoặc bấm "Tải file .tex" / "Nạp mẫu ${latexSubject}"...`}
              className="w-full p-3 rounded-xl border border-slate-300 bg-slate-50/50 font-mono text-[11px] leading-relaxed focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleParseLatex()}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Code2 size={14} />
              <span>Phân tích mã LaTeX</span>
            </button>
            {latexHasParsed && (
              <span className="text-slate-600 tabular-nums">
                Hợp lệ:{' '}
                <strong className="text-blue-700">{latexParsedItems.length} câu</strong>
                {latexWarnings.length > 0 && (
                  <>
                    {' · '}
                    <strong className="text-amber-700">{latexWarnings.length} cảnh báo</strong>
                  </>
                )}
                {missingListeningAudioCount > 0 && (
                  <>
                    {' · '}
                    <strong className="text-rose-700">
                      {missingListeningAudioCount} câu nghe thiếu MP3
                    </strong>
                  </>
                )}
              </span>
            )}
          </div>

          {/* Cảnh báo lỗi cú pháp */}
          {latexWarnings.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5 text-amber-900">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle size={14} className="shrink-0" />
                <span>Một số khối chưa hợp lệ (đã bỏ qua):</span>
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                {latexWarnings.map((w, i) => (
                  <li key={`${w.index}_${i}`}>{w.message}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Xem trước từng câu & gắn MP3 trực tiếp */}
          {latexParsedItems.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="font-bold text-slate-900">
                  Xem trước câu hỏi ({latexParsedItems.length})
                </h5>
                <button
                  type="button"
                  disabled={
                    isSaving ||
                    missingListeningAudioCount > 0 ||
                    Boolean(latexUploadingId) ||
                    Boolean(latexUploadingImageId)
                  }
                  onClick={handleSaveLatexQuestions}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload size={14} />
                  <span>
                    {isSaving
                      ? 'Đang đăng...'
                      : `Đăng ${latexParsedItems.length} câu hỏi`}
                  </span>
                </button>
              </div>

              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                {latexParsedItems.map((entry, idx) => {
                  const q = entry.question;
                  const canAttachAudio = q.type === 'listening' || q.type === 'flashcard';
                  const isMissingRequiredAudio = q.type === 'listening' && !q.audioUrl;
                  return (
                    <div
                      key={q.id}
                      className={`p-4 rounded-xl border space-y-2.5 ${
                        isMissingRequiredAudio
                          ? 'bg-rose-50/40 border-rose-300'
                          : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900">Câu {idx + 1}</span>
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-semibold text-[11px]">
                            {getGameQuestionTypeLabel(q.type)}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px]">
                            {isGradeScopedGameSubject(q.subject)
                              ? `${q.subject} · Khối ${q.grade}`
                              : q.subject}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 text-[11px]">
                            {DIFF_LABELS[q.difficulty]}
                          </span>
                          {q.topic && (
                            <span className="text-[11px] text-slate-500">{q.topic}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveLatexPreviewItem(q.id)}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-white cursor-pointer"
                          title="Bỏ câu này khỏi danh sách đăng"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      <div className="text-slate-900 font-medium">
                        <MathView math={q.prompt} />
                        {q.phonetic && (
                          <span className="ml-2 text-slate-500 font-mono text-[11px]">
                            [{q.phonetic}]
                          </span>
                        )}
                      </div>

                      {q.options && q.options.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                          {q.options.map((opt) => (
                            <div
                              key={opt.key}
                              className={`px-2.5 py-1.5 rounded-lg border ${
                                q.correctAnswer === opt.key
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <strong>{opt.key}.</strong> <MathView math={opt.text} />
                            </div>
                          ))}
                        </div>
                      )}

                      {q.type === 'true_false' && q.tfItems && (
                        <div className="space-y-1 text-[11px]">
                          {q.tfItems.map((tf) => (
                            <div
                              key={tf.subKey}
                              className="flex items-start justify-between gap-2 px-2.5 py-1 rounded-lg bg-white border border-slate-200"
                            >
                              <span>
                                <strong>{tf.subKey})</strong> <MathView math={tf.text} />
                              </span>
                              <span
                                className={`font-bold shrink-0 ${
                                  tf.isCorrect ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {tf.isCorrect ? 'Đúng' : 'Sai'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {q.type === 'matching' && q.matchingPairs && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                          {q.matchingPairs.map((pair, pIdx) => (
                            <div
                              key={pair.id || pIdx}
                              className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                            >
                              <span className="truncate">
                                <MathView math={pair.left} />
                              </span>
                              <span className="text-slate-400 shrink-0">↔</span>
                              <span className="truncate text-emerald-800 font-medium">
                                <MathView math={pair.right} />
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {q.type === 'fill_blank' && q.blankAnswers && (
                        <div className="text-[11px] text-emerald-800 font-semibold">
                          Đáp án ô trống: {q.blankAnswers.map((a, i) => `(${i + 1}) ${a}`).join(' · ')}
                        </div>
                      )}

                      {(q.type === 'short_answer' || q.type === 'flashcard' || (q.type === 'listening' && !q.options)) && (
                        <div className="text-[11px] text-emerald-800 font-semibold">
                          {q.type === 'flashcard' ? 'Mặt sau: ' : 'Đáp án: '}
                          <MathView math={q.correctAnswer} />
                        </div>
                      )}

                      {/* Chèn ảnh minh họa trực tiếp cho mọi dạng câu hỏi */}
                      <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-1 flex-1 min-w-[200px]">
                          {q.imageUrl ? (
                            <div className="flex flex-wrap items-center gap-3">
                              <img
                                src={q.imageUrl}
                                alt={`Ảnh minh họa câu ${idx + 1}`}
                                className="max-h-28 rounded-lg border border-slate-200 bg-white object-contain"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveLatexItemImage(q.id)}
                                className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                              >
                                Gỡ ảnh
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-500 font-medium flex items-center gap-1">
                              <ImagePlus size={13} />
                              <span>
                                {entry.imageHint
                                  ? `Chèn ảnh (gợi ý trong LaTeX: ${entry.imageHint})`
                                  : 'Ảnh minh họa (tùy chọn — hoặc dùng \\image{url})'}
                              </span>
                            </span>
                          )}
                        </div>
                        <label className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold flex items-center gap-1.5 cursor-pointer shrink-0">
                          <ImagePlus size={13} />
                          <span>
                            {latexUploadingImageId === q.id
                              ? 'Đang tải...'
                              : q.imageUrl
                                ? 'Đổi ảnh'
                                : 'Chèn ảnh'}
                          </span>
                          <input
                            type="file"
                            accept=".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif"
                            disabled={latexUploadingImageId === q.id}
                            onChange={(e) => handleLatexItemImageUpload(q.id, e)}
                            className="hidden"
                          />
                        </label>
                      </div>

                      {canAttachAudio && (
                        <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-1 flex-1 min-w-[200px]">
                            {q.audioUrl ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <GameAudioPlayer audioUrl={q.audioUrl} audioName={q.audioName || 'File nghe'} compact />
                                <button
                                  type="button"
                                  onClick={() => handleRemoveLatexItemAudio(q.id)}
                                  className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                                >
                                  Gỡ file nghe
                                </button>
                              </div>
                            ) : (
                              <span
                                className={`text-[11px] font-semibold flex items-center gap-1 ${
                                  q.type === 'listening' ? 'text-rose-700' : 'text-slate-500'
                                }`}
                              >
                                <Volume2 size={13} />
                                {q.type === 'listening'
                                  ? `Bắt buộc gắn file MP3${entry.audioHint ? ` (gợi ý: ${entry.audioHint})` : ''}`
                                  : `MP3 tùy chọn${entry.audioHint ? ` (gợi ý: ${entry.audioHint})` : ''}`}
                              </span>
                            )}
                          </div>
                          <label className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold flex items-center gap-1.5 cursor-pointer shrink-0">
                            <Upload size={13} />
                            <span>
                              {latexUploadingId === q.id
                                ? 'Đang tải...'
                                : q.audioUrl
                                  ? 'Đổi MP3'
                                  : 'Gắn file MP3'}
                            </span>
                            <input
                              type="file"
                              accept=".mp3,.m4a,.wav,.ogg,audio/mpeg,audio/mp3,audio/wav,audio/mp4,audio/ogg"
                              disabled={latexUploadingId === q.id}
                              onChange={(e) => handleLatexItemAudioUpload(q.id, e)}
                              className="hidden"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. NHẬP NHANH NHIỀU CÂU */}
      {subTab === 'bulk' && (
        <div className="p-5 rounded-2xl bg-white border border-slate-200 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-sm text-slate-900">
              Dán nhanh danh sách câu hỏi trắc nghiệm
            </h4>
            <button
              type="button"
              onClick={() => setBulkText(BULK_EXAMPLE)}
              className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
            >
              Chèn mẫu thử
            </button>
          </div>

          <div
            className={`grid grid-cols-2 ${
              isGradeScopedGameSubject(bulkSubject) ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
            } gap-3`}
          >
            {isGradeScopedGameSubject(bulkSubject) && (
              <select
                value={bulkGrade}
                onChange={(e) => setBulkGrade(Number(e.target.value) as 10 | 11 | 12)}
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
              >
                <option value={10}>Khối 10</option>
                <option value={11}>Khối 11</option>
                <option value={12}>Khối 12</option>
              </select>
            )}
            <select
              value={bulkSubject}
              onChange={(e) => setBulkSubject(normalizeGameSubject(e.target.value))}
              className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
            >
              {GAME_SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={bulkDifficulty}
              onChange={(e) => setBulkDifficulty(e.target.value as QuestionDifficulty)}
              className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
            >
              <option value="nb">Nhận biết</option>
              <option value="th">Thông hiểu</option>
              <option value="vd">Vận dụng</option>
              <option value="vdc">Vận dụng cao</option>
            </select>
            <input
              type="text"
              value={bulkTopic}
              onChange={(e) => setBulkTopic(e.target.value)}
              placeholder="Chủ đề chung..."
              className="h-9 px-3 rounded-xl border border-slate-300 bg-white"
            />
          </div>

          <textarea
            rows={9}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={BULK_EXAMPLE}
            className="w-full p-3 rounded-xl border border-slate-300 bg-slate-50/50 font-mono text-xs focus:outline-none focus:border-blue-600"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-slate-600 tabular-nums">
              Nhận diện hợp lệ:{' '}
              <strong className="text-blue-700">{bulkParsedPreview.length} câu hỏi</strong>
            </span>
            <button
              type="button"
              disabled={isSaving || bulkParsedPreview.length === 0}
              onClick={handleBulkSave}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Upload size={14} />
              <span>
                {isSaving
                  ? 'Đang tải lên...'
                  : `Tải lên ${bulkParsedPreview.length} câu hỏi`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* 3. MẪU LATEX THEO TỪNG MÔN & TỪNG DẠNG CÂU HỎI (2-3 CÂU MẪU/DẠNG) */}
      {subTab === 'templates' && (
        <div className="p-5 rounded-2xl bg-white border border-slate-200 space-y-5 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h4 className="font-bold text-sm text-slate-900">
                Mẫu LaTeX câu hỏi trò chơi theo từng môn
              </h4>
              <p className="text-slate-500">
                Chọn môn học để xem, sao chép hoặc tải file <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">.tex</code> (mỗi dạng có sẵn 2–3 câu mẫu; riêng Tiếng Anh &amp; Tiếng Trung có thêm Thẻ ghi nhớ và Bài nghe MP3).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleCopyTemplate(
                    `all_${templateSubject}`,
                    buildFullSubjectLatexTemplate(templateSubject)
                  )
                }
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedKey === `all_${templateSubject}` ? (
                  <>
                    <Check size={14} className="text-emerald-600" />
                    <span className="text-emerald-700">Đã sao chép cả môn</span>
                  </>
                ) : (
                  <>
                    <Copy size={14} />
                    <span>Sao chép cả môn</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadSubjectLatex}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download size={14} />
                <span>Tải file .tex</span>
              </button>
            </div>
          </div>

          {/* Chọn môn học */}
          <div className="space-y-1.5">
            <span className="font-semibold text-slate-700 block">Chọn môn học (10 môn)</span>
            <div className="flex flex-wrap gap-1.5">
              {GAME_SUBJECTS.map((subj) => {
                const isSelected = templateSubject === subj;
                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => {
                      setTemplateSubject(subj);
                      setTemplateTypeFilter('all');
                    }}
                    className={`px-3 py-1.5 rounded-xl font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {subj}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lọc theo dạng câu hỏi */}
          <div className="space-y-1.5">
            <span className="font-semibold text-slate-700 block">
              Lọc theo dạng câu hỏi ({activeSubjectTemplate.sections.length} dạng)
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setTemplateTypeFilter('all')}
                className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer transition-colors ${
                  templateTypeFilter === 'all'
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                Tất cả dạng
              </button>
              {activeSubjectTemplate.sections.map((sec) => (
                <button
                  key={sec.type}
                  type="button"
                  onClick={() => setTemplateTypeFilter(sec.type)}
                  className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer transition-colors ${
                    templateTypeFilter === sec.type
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {sec.label} ({sec.count} câu)
                </button>
              ))}
            </div>
          </div>

          {/* Danh sách block LaTeX theo từng dạng */}
          <div className="space-y-4">
            {visibleTemplateSections.map((sec) => {
              const secKey = `${templateSubject}_${sec.type}`;
              const isCopied = copiedKey === secKey;
              return (
                <div
                  key={secKey}
                  className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50/60"
                >
                  <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{sec.label}</span>
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[11px] font-semibold">
                          {sec.count} câu mẫu
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">{sec.note}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyTemplate(secKey, sec.latex)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {isCopied ? (
                        <>
                          <Check size={13} className="text-emerald-600" />
                          <span className="text-emerald-700">Đã sao chép</span>
                        </>
                      ) : (
                        <>
                          <Copy size={13} />
                          <span>Sao chép mẫu</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-4 text-[11px] leading-relaxed font-mono text-slate-800 overflow-x-auto whitespace-pre-wrap">
                    {sec.latex}
                  </pre>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* DANH SÁCH CÂU HỎI ĐÃ TẢI LÊN (phân trang để tối ưu RAM) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h4 className="font-bold text-sm text-slate-900">
              Ngân hàng câu hỏi trò chơi ({filteredList.length})
            </h4>
            {filteredList.length > 0 && (
              <p className="text-[11px] text-slate-500 tabular-nums">
                Đang hiển thị {Math.min(visibleLimit, filteredList.length)} / {filteredList.length} câu
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={listSubjectFilter}
              onChange={(e) => {
                const next = e.target.value === 'all' ? 'all' : normalizeGameSubject(e.target.value);
                setListSubjectFilter(next);
                if (next !== 'all' && !isGradeScopedGameSubject(next)) {
                  setListGradeFilter('all');
                }
                setVisibleLimit(PAGE_SIZE);
              }}
              className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white text-xs"
            >
              <option value="all">Tất cả môn</option>
              {GAME_SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            {(listSubjectFilter === 'all' || isGradeScopedGameSubject(listSubjectFilter)) && (
              <select
                value={listGradeFilter}
                onChange={(e) => {
                  setListGradeFilter(
                    e.target.value === 'all' ? 'all' : (Number(e.target.value) as 10 | 11 | 12)
                  );
                  setVisibleLimit(PAGE_SIZE);
                }}
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white text-xs"
              >
                <option value="all">Tất cả khối</option>
                <option value={10}>Khối 10</option>
                <option value={11}>Khối 11</option>
                <option value={12}>Khối 12</option>
              </select>
            )}
            <select
              value={listTypeFilter}
              onChange={(e) => {
                setListTypeFilter(e.target.value as 'all' | GameQuestionType);
                setVisibleLimit(PAGE_SIZE);
              }}
              aria-label="Lọc theo loại câu hỏi"
              className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white text-xs"
            >
              <option value="all">Tất cả loại câu hỏi</option>
              <option value="mcq">Trắc nghiệm</option>
              <option value="true_false">Đúng / Sai</option>
              <option value="short_answer">Trả lời ngắn</option>
              <option value="matching">Nối câu</option>
              <option value="fill_blank">Điền từ</option>
              <option value="flashcard">Thẻ ghi nhớ</option>
              <option value="listening">Bài nghe</option>
            </select>
            <div className="relative">
              <Search
                size={13}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={listSearch}
                onChange={(e) => {
                  setListSearch(e.target.value);
                  setVisibleLimit(PAGE_SIZE);
                }}
                placeholder="Tìm nội dung / chủ đề..."
                className="h-9 pl-8 pr-3 rounded-xl border border-slate-300 bg-white text-xs focus:outline-none focus:border-blue-600"
              />
            </div>

            {gameQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearAll((prev) => !prev)}
                className="h-9 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Trash2 size={13} />
                <span>Xóa tất cả</span>
              </button>
            )}
          </div>
        </div>

        {/* Hộp xác nhận xóa nhanh toàn bộ câu hỏi */}
        {confirmClearAll && gameQuestions.length > 0 && (
          <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-rose-900">
              <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold">
                  Xác nhận xóa toàn bộ {gameQuestions.length} câu hỏi trong kho trò chơi?
                </div>
                <div className="text-rose-700">
                  Các file nghe MP3 gắn riêng với những câu hỏi này cũng sẽ được dọn sạch để giải phóng bộ nhớ. Điểm bảng xếp hạng học sinh được giữ nguyên.
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isClearingAll}
                onClick={() => setConfirmClearAll(false)}
                className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isClearingAll}
                onClick={handleConfirmClearAll}
                className="h-8 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isClearingAll ? 'Đang xóa...' : 'Xóa toàn bộ ngay'}
              </button>
            </div>
          </div>
        )}

        {filteredList.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center text-xs text-slate-500">
            Chưa có câu hỏi nào trong kho trò chơi. Hãy dùng biểu mẫu phía trên để tải câu hỏi đầu tiên.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white overflow-hidden">
              {filteredList.slice(0, visibleLimit).map((q) => {
                const attempts = Number(q.totalAttempts) || 0;
                const right = Number(q.totalCorrect) || 0;
                const acc = attempts > 0 ? Math.round((right / attempts) * 100) : null;
                return (
                  <div
                    key={q.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500 tabular-nums">
                        {isGradeScopedGameSubject(q.subject) && (
                          <>
                            <span className="font-semibold text-slate-800">Khối {q.grade}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{normalizeGameSubject(q.subject)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{q.topic}</span>
                        <span aria-hidden="true">·</span>
                        <span>{DIFF_LABELS[q.difficulty] || 'Thông hiểu'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{getGameQuestionTypeLabel(q.type)}</span>
                        <span aria-hidden="true">·</span>
                        <span>+1đ</span>
                        {q.audioUrl && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-700 font-semibold inline-flex items-center gap-1">
                              <Volume2 size={11} />
                              <span>Có file nghe</span>
                            </span>
                          </>
                        )}
                        {attempts > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 font-semibold">
                              {attempts} lượt ({acc}% đúng)
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-xs font-medium text-slate-900 line-clamp-2">
                        <MathView math={q.prompt} />
                        {q.type === 'flashcard' && q.phonetic && (
                          <span className="ml-2 text-slate-500 font-normal">{q.phonetic}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {q.type === 'flashcard'
                          ? 'Mặt sau: '
                          : q.type === 'matching'
                            ? 'Cặp đúng: '
                            : 'Đáp án: '}
                        <strong className="font-mono text-emerald-700">
                          {q.type === 'true_false'
                            ? formatTrueFalseReadable(q.tfItems, q.correctAnswer)
                            : q.type === 'matching'
                              ? formatMatchingReadable(q.matchingPairs, q.correctAnswer)
                              : q.type === 'fill_blank' && Array.isArray(q.blankAnswers)
                                ? q.blankAnswers
                                    .map((ans, idx) => `(${idx + 1}) ${ans}`)
                                    .join(' · ')
                                : q.correctAnswer}
                        </strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(q)}
                        className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                        title="Chỉnh sửa câu hỏi"
                      >
                        <Edit3 size={14} />
                      </button>
                      {confirmDeleteId === q.id ? (
                        <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 px-2 py-1 rounded-lg text-[11px]">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteQuestion(q.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold cursor-pointer"
                          >
                            Xóa
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1.5 py-0.5 text-slate-600 font-semibold cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(q.id)}
                          className="p-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                          title="Xóa câu hỏi"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredList.length > PAGE_SIZE && (
              <div className="flex items-center justify-center gap-3 pt-1">
                {visibleLimit < filteredList.length && (
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
                    className="h-9 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer tabular-nums"
                  >
                    Xem thêm {Math.min(PAGE_SIZE, filteredList.length - visibleLimit)} câu
                  </button>
                )}
                {visibleLimit > PAGE_SIZE && (
                  <button
                    type="button"
                    onClick={() => setVisibleLimit(PAGE_SIZE)}
                    className="h-9 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
                  >
                    Thu gọn
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

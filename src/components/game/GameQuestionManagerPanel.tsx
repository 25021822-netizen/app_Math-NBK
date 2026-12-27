import React, { useMemo, useState } from 'react';
import {
  Exam,
  GameQuestion,
  GameQuestionType,
  GameTrueFalseItem,
  QuestionBankItem,
  QuestionDifficulty,
  TeachingSubject,
  UserProfile,
} from '../../types/math';
import { MathView } from '../MathView';
import {
  formatTrueFalseAnswerKey,
  formatTrueFalseReadable,
  getGameQuestionTimeLimit,
  getGameQuestionTypeLabel,
  mapExamQuestionToGameQuestion,
} from './gamePool';
import {
  CheckCircle2,
  Edit3,
  FileText,
  Layers,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';

interface GameQuestionManagerPanelProps {
  currentUser: UserProfile;
  gameQuestions: GameQuestion[];
  examsList: Exam[];
  questionBank: QuestionBankItem[];
  onSaveQuestions: (items: GameQuestion[]) => Promise<boolean>;
  onDeleteQuestion: (questionId: string) => Promise<boolean>;
}

type UploadSubTab = 'manual' | 'bulk' | 'import';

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
    subject: TeachingSubject;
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

export const GameQuestionManagerPanel: React.FC<GameQuestionManagerPanelProps> = ({
  currentUser,
  gameQuestions,
  examsList,
  questionBank,
  onSaveQuestions,
  onDeleteQuestion,
}) => {
  const [subTab, setSubTab] = useState<UploadSubTab>('manual');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Form thêm/sửa thủ công
  const [editingId, setEditingId] = useState<string | null>(null);
  const [grade, setGrade] = useState<10 | 11 | 12>(12);
  const [subject, setSubject] = useState<TeachingSubject>('Toán Học');
  const [topic, setTopic] = useState<string>('Tổng hợp');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('th');
  const [qType, setQType] = useState<GameQuestionType>('mcq');
  const [prompt, setPrompt] = useState<string>('');
  const [optA, setOptA] = useState<string>('');
  const [optB, setOptB] = useState<string>('');
  const [optC, setOptC] = useState<string>('');
  const [optD, setOptD] = useState<string>('');
  const [correctMcq, setCorrectMcq] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [tfItems, setTfItems] = useState<GameTrueFalseItem[]>(() => EMPTY_TF_ITEMS());
  const [correctShort, setCorrectShort] = useState<string>('');
  const [explanation, setExplanation] = useState<string>('');

  // Bulk paste
  const [bulkText, setBulkText] = useState<string>('');
  const [bulkGrade, setBulkGrade] = useState<10 | 11 | 12>(12);
  const [bulkSubject, setBulkSubject] = useState<TeachingSubject>('Toán Học');
  const [bulkTopic, setBulkTopic] = useState<string>('Tổng hợp');
  const [bulkDifficulty, setBulkDifficulty] = useState<QuestionDifficulty>('th');

  // Import từ đề thi / ngân hàng câu hỏi có sẵn
  const [importSource, setImportSource] = useState<'exams' | 'bank'>('exams');
  const [selectedExamId, setSelectedExamId] = useState<string>(examsList[0]?.id || '');
  const [importGrade, setImportGrade] = useState<10 | 11 | 12>(12);
  const [importSubject, setImportSubject] = useState<TeachingSubject>('Toán Học');
  const [selectedImportIds, setSelectedImportIds] = useState<Set<string>>(new Set());

  // Quản lý danh sách đã đăng
  const [listGradeFilter, setListGradeFilter] = useState<'all' | 10 | 11 | 12>('all');
  const [listSearch, setListSearch] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const resetManualForm = () => {
    setEditingId(null);
    setPrompt('');
    setOptA('');
    setOptB('');
    setOptC('');
    setOptD('');
    setCorrectMcq('A');
    setTfItems(EMPTY_TF_ITEMS());
    setCorrectShort('');
    setExplanation('');
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    if (!prompt.trim()) {
      setNotice({ type: 'error', text: 'Vui lòng nhập nội dung câu hỏi.' });
      return;
    }
    if (qType === 'mcq' && (!optA.trim() || !optB.trim() || !optC.trim() || !optD.trim())) {
      setNotice({ type: 'error', text: 'Vui lòng nhập đầy đủ cả 4 phương án A, B, C, D.' });
      return;
    }
    if (qType === 'true_false' && tfItems.some((it) => !it.text.trim())) {
      setNotice({ type: 'error', text: 'Vui lòng nhập đầy đủ cả 4 mệnh đề a, b, c, d.' });
      return;
    }
    if (qType === 'short_answer' && !correctShort.trim()) {
      setNotice({ type: 'error', text: 'Vui lòng nhập đáp án đúng cho câu trả lời ngắn.' });
      return;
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
      type: qType,
      prompt: prompt.trim(),
      ...(qType === 'mcq'
        ? {
            options: [
              { key: 'A', text: optA.trim() },
              { key: 'B', text: optB.trim() },
              { key: 'C', text: optC.trim() },
              { key: 'D', text: optD.trim() },
            ],
          }
        : qType === 'true_false'
          ? { tfItems: cleanedTfItems }
          : {}),
      correctAnswer:
        qType === 'mcq'
          ? correctMcq
          : qType === 'true_false'
            ? formatTrueFalseAnswerKey(cleanedTfItems)
            : correctShort.trim(),
      explanation: explanation.trim(),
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
        setNotice({ type: 'error', text: 'Không thể lưu câu hỏi. Vui lòng thử lại.' });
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
        setNotice({ type: 'error', text: 'Lưu hàng loạt thất bại. Vui lòng thử lại.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const selectedExam = useMemo(
    () => examsList.find((ex) => ex.id === selectedExamId) || examsList[0] || null,
    [examsList, selectedExamId]
  );

  const importCandidates = useMemo(() => {
    if (importSource === 'exams') {
      if (!selectedExam) return [];
      const exGrade: 10 | 11 | 12 =
        selectedExam.grade === 10 || selectedExam.grade === 11 ? selectedExam.grade : importGrade;
      return (selectedExam.questions || [])
        .filter(
          (q) =>
            q.part === 'part_1_mcq' ||
            q.part === 'part_2_true_false' ||
            q.part === 'part_3_short_answer'
        )
        .map((q) => ({
          id: q.id,
          question: q,
          grade: q.grade === 10 || q.grade === 11 || q.grade === 12 ? q.grade : exGrade,
          topic: q.topic || selectedExam.title,
        }));
    }
    return (questionBank || [])
      .filter(
        (b) =>
          b.question?.part === 'part_1_mcq' ||
          b.question?.part === 'part_2_true_false' ||
          b.question?.part === 'part_3_short_answer'
      )
      .map((b) => ({
        id: b.id,
        question: b.question,
        grade:
          b.grade === 10 || b.grade === 11 || b.grade === 12 ? b.grade : importGrade,
        topic: b.topic || 'Ngân hàng câu hỏi',
      }));
  }, [importSource, selectedExam, questionBank, importGrade]);

  const handleImportSelected = async () => {
    const picked = importCandidates.filter((c) => selectedImportIds.has(c.id));
    if (picked.length === 0) {
      setNotice({ type: 'error', text: 'Vui lòng tick chọn ít nhất 1 câu hỏi để đưa vào trò chơi.' });
      return;
    }
    const prefix = importSource === 'exams' ? 'gq_ex' : 'gq_qb';
    const converted = picked
      .map((c) =>
        mapExamQuestionToGameQuestion(
          c.question,
          c.grade,
          c.topic,
          importSubject,
          { id: currentUser.id, name: currentUser.name },
          `${prefix}_${c.question.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          importSource === 'exams' ? selectedExam?.title : 'Ngân hàng câu hỏi'
        )
      )
      .filter((x): x is GameQuestion => Boolean(x));

    if (converted.length === 0) {
      setNotice({ type: 'error', text: 'Các câu đã chọn thiếu đáp án hợp lệ.' });
      return;
    }

    setIsSaving(true);
    setNotice(null);
    try {
      const ok = await onSaveQuestions(converted);
      if (ok) {
        setNotice({
          type: 'success',
          text: `Đã đưa ${converted.length} câu hỏi vào kho trò chơi thành công.`,
        });
        setSelectedImportIds(new Set());
      } else {
        setNotice({ type: 'error', text: 'Không thể nhập câu hỏi. Vui lòng thử lại.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleStartEdit = (q: GameQuestion) => {
    setSubTab('manual');
    setEditingId(q.id);
    setGrade(q.grade);
    setSubject(q.subject || 'Toán Học');
    setTopic(q.topic || 'Tổng hợp');
    setDifficulty(q.difficulty || 'th');
    setQType(q.type);
    setPrompt(q.prompt);
    if (q.type === 'mcq') {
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
    } else {
      setCorrectShort(q.correctAnswer);
    }
    setExplanation(q.explanation || '');
    setNotice(null);
  };

  const filteredList = useMemo(() => {
    const kw = listSearch.trim().toLowerCase();
    return gameQuestions.filter((q) => {
      if (listGradeFilter !== 'all' && q.grade !== listGradeFilter) return false;
      if (
        kw &&
        !q.prompt.toLowerCase().includes(kw) &&
        !(q.topic || '').toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [gameQuestions, listGradeFilter, listSearch]);

  return (
    <div className="space-y-6">
      {/* Thanh chọn cách tải câu hỏi */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100">
          {(
            [
              { id: 'manual' as const, label: 'Thêm từng câu', icon: Plus },
              { id: 'bulk' as const, label: 'Nhập nhanh nhiều câu', icon: FileText },
              { id: 'import' as const, label: 'Lấy từ đề thi / Ngân hàng', icon: Layers },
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

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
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
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">Môn học</label>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value as TeachingSubject)}
                className="w-full h-9 px-2.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
              >
                <option value="Toán Học">Toán Học</option>
                <option value="Vật Lý">Vật Lý</option>
                <option value="Hóa Học">Hóa Học</option>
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
                <option value="mcq">Trắc nghiệm (90s)</option>
                <option value="true_false">Đúng / Sai (180s)</option>
                <option value="short_answer">Trả lời ngắn (180s)</option>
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

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">
              Nội dung câu hỏi (hỗ trợ LaTeX bằng $...$)
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="VD: Tìm giá trị lớn nhất của hàm số $y = -x^2 + 4x + 1$..."
              className="w-full p-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
            />
            {prompt.trim() && (
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs">
                <span className="text-slate-500 mr-1.5">Xem trước:</span>
                <MathView math={prompt} />
              </div>
            )}
          </div>

          {qType === 'mcq' ? (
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
          ) : (
            <div className="space-y-1 max-w-xs">
              <label className="font-semibold text-slate-700 block">Đáp án chuẩn</label>
              <input
                type="text"
                value={correctShort}
                onChange={(e) => setCorrectShort(e.target.value)}
                placeholder="VD: 5, -2.5, 3/4..."
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold focus:outline-none focus:border-blue-600"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="font-semibold text-slate-700 block">
              Giải thích ngắn gọn (tùy chọn)
            </label>
            <textarea
              rows={2}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="Gợi ý lời giải hiển thị ngay sau khi học sinh trả lời..."
              className="w-full p-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={isSaving}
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

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <select
              value={bulkGrade}
              onChange={(e) => setBulkGrade(Number(e.target.value) as 10 | 11 | 12)}
              className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
            >
              <option value={10}>Khối 10</option>
              <option value={11}>Khối 11</option>
              <option value={12}>Khối 12</option>
            </select>
            <select
              value={bulkSubject}
              onChange={(e) => setBulkSubject(e.target.value as TeachingSubject)}
              className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
            >
              <option value="Toán Học">Toán Học</option>
              <option value="Vật Lý">Vật Lý</option>
              <option value="Hóa Học">Hóa Học</option>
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

      {/* 3. LẤY TỪ ĐỀ THI / NGÂN HÀNG CÓ SẴN */}
      {subTab === 'import' && (
        <div className="p-5 rounded-2xl bg-white border border-slate-200 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100">
              <button
                type="button"
                onClick={() => {
                  setImportSource('exams');
                  setSelectedImportIds(new Set());
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  importSource === 'exams' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Từ Kho Đề Thi ({examsList.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportSource('bank');
                  setSelectedImportIds(new Set());
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  importSource === 'bank' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Từ Ngân Hàng Câu Hỏi ({questionBank.length})
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={importSubject}
                onChange={(e) => setImportSubject(e.target.value as TeachingSubject)}
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
              >
                <option value="Toán Học">Toán Học</option>
                <option value="Vật Lý">Vật Lý</option>
                <option value="Hóa Học">Hóa Học</option>
              </select>
              <select
                value={importGrade}
                onChange={(e) => setImportGrade(Number(e.target.value) as 10 | 11 | 12)}
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white"
                title="Khối mặc định nếu câu hỏi chưa gắn khối"
              >
                <option value={10}>Mặc định Khối 10</option>
                <option value={11}>Mặc định Khối 11</option>
                <option value={12}>Mặc định Khối 12</option>
              </select>
            </div>
          </div>

          {importSource === 'exams' && (
            <select
              value={selectedExam?.id || ''}
              onChange={(e) => {
                setSelectedExamId(e.target.value);
                setSelectedImportIds(new Set());
              }}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-semibold"
            >
              {examsList.length === 0 ? (
                <option value="">Chưa có đề thi nào trong kho</option>
              ) : (
                examsList.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} (Khối {ex.grade === 'tong_hop' ? 'Tổng hợp' : ex.grade})
                  </option>
                ))
              )}
            </select>
          )}

          {importCandidates.length === 0 ? (
            <div className="p-6 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center text-slate-500">
              Nguồn này hiện chưa có câu hỏi Trắc nghiệm, Đúng / Sai hoặc Trả lời ngắn phù hợp.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 tabular-nums">
                  Tìm thấy {importCandidates.length} câu phù hợp · Đã chọn{' '}
                  <strong className="text-blue-700">{selectedImportIds.size}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedImportIds.size === importCandidates.length) {
                      setSelectedImportIds(new Set());
                    } else {
                      setSelectedImportIds(new Set(importCandidates.map((c) => c.id)));
                    }
                  }}
                  className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  {selectedImportIds.size === importCandidates.length
                    ? 'Bỏ chọn tất cả'
                    : 'Chọn tất cả'}
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
                {importCandidates.map((c) => {
                  const checked = selectedImportIds.has(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`p-3 flex items-start gap-3 cursor-pointer ${
                        checked ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = new Set(selectedImportIds);
                          if (e.target.checked) next.add(c.id);
                          else next.delete(c.id);
                          setSelectedImportIds(next);
                        }}
                        className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-[11px] text-slate-500">
                          Khối {c.grade} ·{' '}
                          {c.question.part === 'part_1_mcq'
                            ? 'Trắc nghiệm (90s)'
                            : c.question.part === 'part_2_true_false'
                              ? 'Đúng / Sai (180s)'
                              : 'Trả lời ngắn (180s)'}{' '}
                          · {c.topic}
                        </div>
                        <div className="text-slate-800 line-clamp-2">
                          <MathView math={c.question.prompt} />
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSaving || selectedImportIds.size === 0}
                  onClick={handleImportSelected}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload size={14} />
                  <span>
                    {isSaving
                      ? 'Đang nhập...'
                      : `Đưa ${selectedImportIds.size} câu vào Trò Chơi`}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* DANH SÁCH CÂU HỎI ĐÃ TẢI LÊN */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="font-bold text-sm text-slate-900">
            Kho câu hỏi trò chơi đã đăng ({filteredList.length})
          </h4>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={listGradeFilter}
              onChange={(e) =>
                setListGradeFilter(
                  e.target.value === 'all' ? 'all' : (Number(e.target.value) as 10 | 11 | 12)
                )
              }
              className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white text-xs"
            >
              <option value="all">Tất cả khối</option>
              <option value={10}>Khối 10</option>
              <option value={11}>Khối 11</option>
              <option value={12}>Khối 12</option>
            </select>
            <div className="relative">
              <Search
                size={13}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                placeholder="Tìm nội dung / chủ đề..."
                className="h-9 pl-8 pr-3 rounded-xl border border-slate-300 bg-white text-xs focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>
        </div>

        {filteredList.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center text-xs text-slate-500">
            Chưa có câu hỏi nào trong kho trò chơi. Hãy dùng biểu mẫu phía trên để tải câu hỏi đầu tiên.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {filteredList.map((q) => {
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
                      <span className="font-semibold text-slate-800">Khối {q.grade}</span>
                      <span aria-hidden="true">·</span>
                      <span>{q.subject || 'Toán Học'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{q.topic}</span>
                      <span aria-hidden="true">·</span>
                      <span>{DIFF_LABELS[q.difficulty] || 'Thông hiểu'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {getGameQuestionTypeLabel(q.type)} ({getGameQuestionTimeLimit(q.type)}s)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>+1đ</span>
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
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Đáp án:{' '}
                      <strong className="font-mono text-emerald-700">
                        {q.type === 'true_false'
                          ? formatTrueFalseReadable(q.tfItems, q.correctAnswer)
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
        )}
      </div>
    </div>
  );
};

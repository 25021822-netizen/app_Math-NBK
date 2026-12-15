import React, { useMemo, useState } from 'react';
import { Exam, ExamGrade, QuestionBankItem, QuestionDifficulty, formatExamGradeLabel, normalizeExamGrade, parseExamGradeInput } from '../../types/math';
import {
  DIFFICULTY_META,
  TOPIC_SUGGESTIONS,
  extractBankItemsFromExam,
  generateBalancedExamFromBank,
} from '../../lib/questionBankUtils';
import { MathView } from '../MathView';
import { ExamImage } from '../common/ExamImage';
import {
  AlertTriangle,
  Database,
  Download,
  Filter,
  Layers,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';

interface QuestionBankPanelProps {
  questionBankItems: QuestionBankItem[];
  examsList: Exam[];
  currentUserId?: string;
  currentUserName?: string;
  currentUserEmail?: string;
  onSaveQuestionBankItems?: (items: QuestionBankItem[]) => Promise<boolean> | void;
  onDeleteQuestionBankItem?: (itemId: string) => Promise<boolean> | void;
  onClearQuestionBank?: () => Promise<boolean> | void;
  onGenerateExamToEditor: (exam: Exam, warning?: string) => void;
  onPublishExamDirectly?: (exam: Exam) => Promise<boolean> | void;
}

export const QuestionBankPanel: React.FC<QuestionBankPanelProps> = ({
  questionBankItems,
  examsList,
  currentUserId,
  currentUserName,
  currentUserEmail,
  onSaveQuestionBankItems,
  onDeleteQuestionBankItem,
  onClearQuestionBank,
  onGenerateExamToEditor,
  onPublishExamDirectly,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [gradeFilter, setGradeFilter] = useState<'all' | ExamGrade>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | QuestionDifficulty>('all');

  const [selectedSourceExamId, setSelectedSourceExamId] = useState<string>('');
  const [isImporting, setIsImporting] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Generator config
  const [genTitle, setGenTitle] = useState('Đề Thi Tổ Hợp Từ Ngân Hàng Câu Hỏi');
  const [genDuration, setGenDuration] = useState(45);
  const [genPart1Count, setGenPart1Count] = useState(12);
  const [genPart2Count, setGenPart2Count] = useState(2);
  const [genPart3Count, setGenPart3Count] = useState(4);
  const [isGenerating, setIsGenerating] = useState(false);

  const availableTopics = useMemo(() => {
    const set = new Set<string>(TOPIC_SUGGESTIONS);
    questionBankItems.forEach((item) => {
      if (item.topic) set.add(item.topic);
    });
    return Array.from(set);
  }, [questionBankItems]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return questionBankItems.filter((item) => {
      if (gradeFilter !== 'all' && normalizeExamGrade(item.grade) !== gradeFilter) return false;
      if (topicFilter !== 'all' && (item.topic || 'Chưa phân loại') !== topicFilter) return false;
      if (difficultyFilter !== 'all' && item.difficulty !== difficultyFilter) return false;
      if (q) {
        const promptMatch = (item.question?.prompt || '').toLowerCase().includes(q);
        const topicMatch = (item.topic || '').toLowerCase().includes(q);
        const srcMatch = (item.sourceExamTitle || '').toLowerCase().includes(q);
        return promptMatch || topicMatch || srcMatch;
      }
      return true;
    });
  }, [questionBankItems, gradeFilter, topicFilter, difficultyFilter, searchTerm]);

  const handleImportFromExam = async () => {
    const targetExamId = selectedSourceExamId || examsList[0]?.id;
    const targetExam = examsList.find((e) => e.id === targetExamId);
    if (!targetExam || !onSaveQuestionBankItems) return;

    setIsImporting(true);
    try {
      const items = extractBankItemsFromExam(targetExam, {
        id: currentUserId,
        name: currentUserName,
        email: currentUserEmail,
      });
      await onSaveQuestionBankItems(items);
      setStatusMessage(`Đã nạp ${items.length} câu hỏi từ đề "${targetExam.title}" vào Ngân hàng câu hỏi.`);
      setTimeout(() => setStatusMessage(null), 4500);
    } finally {
      setIsImporting(false);
    }
  };

  const handleGenerateExam = async (saveDirectly: boolean) => {
    const { exam, warning } = generateBalancedExamFromBank({
      bankItems: questionBankItems,
      title: genTitle,
      grade: gradeFilter,
      topicFilter,
      quotas: {
        part1Count: genPart1Count,
        part2Count: genPart2Count,
        part3Count: genPart3Count,
      },
      durationMinutes: genDuration,
      teacherMeta: {
        id: currentUserId,
        name: currentUserName,
        email: currentUserEmail,
      },
    });

    if (!exam) {
      setStatusMessage(warning || 'Chưa đủ câu hỏi trong Ngân hàng để sinh đề.');
      return;
    }

    if (saveDirectly && onPublishExamDirectly) {
      setIsGenerating(true);
      try {
        await onPublishExamDirectly(exam);
        setStatusMessage(
          `Đã sinh và lưu đề "${exam.title}" (${exam.questions.length} câu) vào Kho Đề Thi.${warning ? ` ${warning}` : ''}`
        );
      } finally {
        setIsGenerating(false);
      }
    } else {
      onGenerateExamToEditor(exam, warning);
    }
  };

  const handleConfirmClearAll = async () => {
    if (!onClearQuestionBank || isClearingAll) return;
    setIsClearingAll(true);
    try {
      await onClearQuestionBank();
      setShowClearConfirmModal(false);
      setStatusMessage('Đã xóa tất cả câu hỏi khỏi Ngân hàng câu hỏi.');
      setTimeout(() => setStatusMessage(null), 4500);
    } finally {
      setIsClearingAll(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header & Quick Import from Exam */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-7 space-y-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Database size={22} />
            </div>
            <div>
              <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                Ngân Hàng Câu Hỏi Theo Chủ Đề &amp; Mức Độ ({questionBankItems.length} câu)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Trích xuất câu hỏi từ các đề đã tạo, gắn nhãn chuyên đề/mức độ và sinh nhanh đề thi mới.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedSourceExamId || examsList[0]?.id || ''}
              onChange={(e) => setSelectedSourceExamId(e.target.value)}
              disabled={examsList.length === 0}
              className="h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 max-w-xs"
            >
              {examsList.length === 0 ? (
                <option value="">Chưa có đề thi nào để nạp</option>
              ) : (
                examsList.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} ({ex.questions.length} câu)
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={examsList.length === 0 || isImporting || !onSaveQuestionBankItems}
              onClick={handleImportFromExam}
              className="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download size={14} />
              <span>{isImporting ? 'Đang nạp...' : 'Nạp câu từ đề'}</span>
            </button>
            {onClearQuestionBank && questionBankItems.length > 0 && (
              <button
                type="button"
                disabled={isClearingAll}
                onClick={() => setShowClearConfirmModal(true)}
                className="h-9 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 border border-rose-200 font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Trash2 size={14} />
                <span>{isClearingAll ? 'Đang xóa...' : `Xóa tất cả (${questionBankItems.length})`}</span>
              </button>
            )}
          </div>
        </div>

        {statusMessage && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
            {statusMessage}
          </div>
        )}

        {/* Auto-Generate Balanced Exam Box */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4 text-xs">
          <div className="flex items-center gap-2 font-extrabold text-slate-900">
            <Wand2 size={16} className="text-blue-600" />
            <span>Sinh Đề Tự Động Từ Bộ Lọc Hiện Tại ({filteredItems.length} câu phù hợp)</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 space-y-1">
              <label className="text-[11px] font-bold text-slate-600">Tên đề thi mới</label>
              <input
                type="text"
                value={genTitle}
                onChange={(e) => setGenTitle(e.target.value)}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-semibold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-600">Thời gian (phút)</label>
              <input
                type="number"
                min={5}
                max={300}
                value={genDuration}
                onChange={(e) => setGenDuration(Math.max(5, Number(e.target.value) || 45))}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-600">Số câu Phần I</label>
              <input
                type="number"
                min={0}
                max={50}
                value={genPart1Count}
                onChange={(e) => setGenPart1Count(Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-600">Số câu Phần II</label>
              <input
                type="number"
                min={0}
                max={20}
                value={genPart2Count}
                onChange={(e) => setGenPart2Count(Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-600">Số câu Phần III</label>
              <input
                type="number"
                min={0}
                max={20}
                value={genPart3Count}
                onChange={(e) => setGenPart3Count(Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={questionBankItems.length === 0 || isGenerating}
              onClick={() => handleGenerateExam(false)}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus size={14} className="text-blue-600" />
              <span>Mở Trong Trình Soạn Đề</span>
            </button>
            {onPublishExamDirectly && (
              <button
                type="button"
                disabled={questionBankItems.length === 0 || isGenerating}
                onClick={() => handleGenerateExam(true)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Sparkles size={14} />
                <span>{isGenerating ? 'Đang sinh đề...' : 'Sinh & Lưu Vào Kho Đề'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm nội dung câu hỏi..."
              className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-300 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value === 'all' ? 'all' : parseExamGradeInput(e.target.value))}
            className="h-9 px-3 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            <option value="all">Tất cả kho đề</option>
            <option value={10}>Kho Lớp 10</option>
            <option value={11}>Kho Lớp 11</option>
            <option value={12}>Kho Lớp 12</option>
            <option value="tong_hop">Kho đề tổng hợp</option>
          </select>
          <select
            value={topicFilter}
            onChange={(e) => setTopicFilter(e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            <option value="all">Tất cả chuyên đề</option>
            {availableTopics.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value as 'all' | QuestionDifficulty)}
            className="h-9 px-3 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            <option value="all">Tất cả mức độ</option>
            <option value="nb">Nhận biết (NB)</option>
            <option value="th">Thông hiểu (TH)</option>
            <option value="vd">Vận dụng (VD)</option>
            <option value="vdc">Vận dụng cao (VDC)</option>
          </select>
        </div>
      </div>

      {/* Question Bank Items List */}
      {filteredItems.length === 0 ? (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-12 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Filter size={22} />
          </div>
          <h4 className="font-extrabold text-sm text-slate-800">
            Ngân hàng câu hỏi chưa có mục phù hợp
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Hãy chọn một đề thi ở thanh trên rồi bấm &quot;Nạp câu từ đề&quot; để lưu toàn bộ câu hỏi vào kho dùng lại.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.slice(0, 60).map((item, idx) => {
            const diff = DIFFICULTY_META[item.difficulty || 'th'];
            const q = item.question;
            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-2.5 text-xs shadow-2xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-mono font-bold text-slate-400">#{idx + 1}</span>
                    <span className="font-bold text-slate-800">
                      {q.part === 'part_1_mcq' ? 'Phần I' : q.part === 'part_2_true_false' ? 'Phần II' : 'Phần III'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-semibold text-blue-700">{formatExamGradeLabel(item.grade, 'full')}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-semibold text-slate-600">{item.topic || 'Chưa phân loại'}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${diff.colorClass}`}>
                      {diff.label}
                    </span>
                    {item.sourceExamTitle && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-400 truncate max-w-[200px]">Từ: {item.sourceExamTitle}</span>
                      </>
                    )}
                  </div>
                  {onDeleteQuestionBankItem && (
                    <button
                      type="button"
                      onClick={() => onDeleteQuestionBankItem(item.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                      title="Xóa khỏi ngân hàng"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                <div className="text-slate-900 font-medium leading-relaxed">
                  <MathView math={q.prompt} />
                </div>

                {(q.pdfAttachmentUrl || q.imageAttachment) && (
                  <div className="inline-block p-1.5 rounded-xl bg-slate-50 border border-slate-200">
                    <ExamImage
                      src={q.pdfAttachmentUrl || q.imageAttachment}
                      alt="Hình minh họa"
                      className="max-h-32 rounded-lg object-contain bg-white"
                    />
                  </div>
                )}
              </div>
            );
          })}
          {filteredItems.length > 60 && (
            <p className="text-center text-xs text-slate-500 py-2">
              Đang hiển thị 60 / {filteredItems.length} câu hỏi. Dùng bộ lọc hoặc tìm kiếm để thu hẹp danh sách.
            </p>
          )}
        </div>
      )}

      {showClearConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div>
                <h4 className="font-black text-base text-slate-900">
                  Xóa tất cả câu hỏi trong Ngân hàng?
                </h4>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Thao tác này sẽ xóa toàn bộ <strong>{questionBankItems.length} câu hỏi</strong> đang lưu trong Ngân hàng câu hỏi. Các đề thi gốc trong Kho Đề Thi vẫn được giữ nguyên.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isClearingAll}
                onClick={() => setShowClearConfirmModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isClearingAll}
                onClick={handleConfirmClearAll}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Trash2 size={14} />
                <span>{isClearingAll ? 'Đang xóa...' : 'Xác nhận xóa tất cả'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useRef } from 'react';
import {
  ExamPartType,
  Question,
  QuestionPart1MCQ,
  QuestionPart2TrueFalse,
  QuestionPart3ShortAnswer,
  QuestionPart4Essay,
} from '../../types/math';
import { MathView } from '../MathView';
import { LatexLivePreview, LatexSymbolToolbar } from './LatexFieldTools';
import { ExamImage } from '../common/ExamImage';
import { convertQuestionPart } from '../../lib/questionConvert';
import { QuestionImagePasteZone, questionHasFigureHint } from './QuestionImagePasteZone';
import { Check, Edit2, Trash2 } from 'lucide-react';

interface AiParsedQuestionCardProps {
  question: Question;
  index: number;
  isEditing: boolean;
  onToggleEdit: (questionId: string) => void;
  onChangeQuestion: (updated: Question) => void;
  onUpdateImage: (questionId: string, nextUrl: string | undefined) => void;
  onDeleteQuestion: (questionId: string) => void;
  onCardPaste: (e: React.ClipboardEvent, onApply: (nextUrl: string) => void) => void;
}

export const AiParsedQuestionCard: React.FC<AiParsedQuestionCardProps> = ({
  question,
  index,
  isEditing,
  onToggleEdit,
  onChangeQuestion,
  onUpdateImage,
  onDeleteQuestion,
  onCardPaste,
}) => {
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const latexRef = useRef<HTMLInputElement>(null);
  const sampleAnswerRef = useRef<HTMLTextAreaElement>(null);
  const explanationRef = useRef<HTMLTextAreaElement>(null);

  const handlePartChange = (nextPart: ExamPartType) => {
    if (nextPart === question.part) return;
    const converted = convertQuestionPart(question, nextPart);
    onChangeQuestion(converted);
  };

  const handlePointsChange = (rawVal: string) => {
    const parsed = parseFloat(rawVal);
    onChangeQuestion({
      ...question,
      points: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
    });
  };

  const shortAnswerTrimmed =
    question.part === 'part_3_short_answer'
      ? (question.correctAnswer || '').trim().replace(/\s+/g, '')
      : '';

  return (
    <div
      tabIndex={-1}
      onPaste={(e) => onCardPaste(e, (url) => onUpdateImage(question.id, url))}
      className={`p-5 rounded-2xl border transition-all space-y-3 shadow-2xs outline-none focus:ring-2 focus:ring-blue-500/30 ${
        isEditing
          ? 'border-indigo-400 bg-white ring-2 ring-indigo-500/15'
          : 'border-slate-200 bg-slate-50/50 hover:bg-white hover:border-blue-300'
      }`}
    >
      {/* Header câu hỏi */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2.5 py-0.5 rounded-lg text-xs font-black bg-blue-100 text-blue-800">
            Câu {question.questionNumber || index + 1}
          </span>
          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-200 text-slate-700 uppercase">
            {question.part === 'part_1_mcq'
              ? 'Phần I: 4 Lựa chọn'
              : question.part === 'part_2_true_false'
              ? 'Phần II: Đúng / Sai'
              : question.part === 'part_4_essay'
              ? 'Phần IV: Tự luận'
              : 'Phần III: Trả lời ngắn'}
          </span>
          <span className="text-[11px] font-bold text-blue-600 tabular-nums">
            +{question.points} điểm
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onToggleEdit(question.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
              isEditing
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
            }`}
            title={isEditing ? 'Hoàn tất chỉnh sửa câu hỏi này' : 'Chỉnh sửa trực tiếp nội dung LaTeX, đáp án và lời giải'}
          >
            {isEditing ? <Check size={13} /> : <Edit2 size={13} />}
            <span>{isEditing ? 'Xong' : 'Sửa trực tiếp'}</span>
          </button>

          <button
            type="button"
            onClick={() => onDeleteQuestion(question.id)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
            title="Xóa câu hỏi này khỏi đề thi"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {/* CHẾ ĐỘ CHỈNH SỬA TRỰC TIẾP NỘI DUNG CÂU HỎI LATEX */}
      {isEditing ? (
        <div className="space-y-4 pt-1 border-t border-indigo-100">
          {/* Loại câu hỏi + Điểm */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs pt-2">
            <div className="sm:col-span-8 space-y-1">
              <label className="font-bold text-slate-700 block">Loại câu hỏi</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'part_1_mcq', label: 'P1 · 4 chọn 1' },
                    { id: 'part_2_true_false', label: 'P2 · Đúng/Sai' },
                    { id: 'part_3_short_answer', label: 'P3 · Trả lời ngắn' },
                    { id: 'part_4_essay', label: 'P4 · Tự luận' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handlePartChange(opt.id)}
                    className={`py-1.5 px-2 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      question.part === opt.id
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-4 space-y-1">
              <label className="font-bold text-slate-700 block">Điểm số</label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="10"
                value={question.points}
                onChange={(e) => handlePointsChange(e.target.value)}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 font-mono font-bold text-slate-800 bg-white focus:border-indigo-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Nội dung câu hỏi (LaTeX + Văn bản) */}
          <div className="space-y-1.5 text-xs">
            <label className="font-bold text-slate-700 block">
              Nội dung câu hỏi (hỗ trợ $...$, $$...$$, \frac, \begin&#123;tabular&#125;...)
            </label>
            <LatexSymbolToolbar
              targetRef={promptRef}
              value={question.prompt}
              onChange={(nextVal) => onChangeQuestion({ ...question, prompt: nextVal })}
              mode="inline"
            />
            <textarea
              ref={promptRef}
              rows={3}
              value={question.prompt}
              onChange={(e) => onChangeQuestion({ ...question, prompt: e.target.value })}
              placeholder="Nhập đề bài hoặc chỉnh sửa trực tiếp mã LaTeX..."
              className="w-full p-3 rounded-xl border border-slate-300 font-mono text-xs text-slate-900 bg-white focus:border-indigo-600 focus:outline-none leading-relaxed"
            />
            <LatexLivePreview value={question.prompt} label="Xem trước câu hỏi" />
          </div>

          {/* Công thức nổi bật riêng (tùy chọn) */}
          <div className="space-y-1.5 text-xs">
            <label className="font-bold text-slate-700 block">
              Công thức toán nổi bật riêng (tùy chọn)
            </label>
            <LatexSymbolToolbar
              targetRef={latexRef}
              value={question.latex || ''}
              onChange={(nextVal) =>
                onChangeQuestion({ ...question, latex: nextVal || undefined })
              }
              mode="formula"
            />
            <input
              ref={latexRef}
              type="text"
              value={question.latex || ''}
              onChange={(e) =>
                onChangeQuestion({
                  ...question,
                  latex: e.target.value || undefined,
                })
              }
              placeholder="VD: y = \frac{x^2 + 1}{x - 1} (để trống nếu đã viết trong nội dung câu hỏi)"
              className="w-full h-9 px-3 rounded-xl border border-slate-300 font-mono text-xs text-slate-900 bg-white focus:border-indigo-600 focus:outline-none"
            />
            {question.latex && (
              <LatexLivePreview value={question.latex} block label="Xem trước công thức" />
            )}
          </div>

          {/* Ảnh minh họa gắn vào câu hỏi */}
          <QuestionImagePasteZone
            questionNumber={question.questionNumber || index + 1}
            imageUrl={question.pdfAttachmentUrl || question.imageAttachment}
            hasFigurePlaceholder={questionHasFigureHint(question.prompt, question.explanation)}
            onChangeImage={(nextUrl) => onUpdateImage(question.id, nextUrl)}
          />

          {/* Đáp án theo từng phần */}
          {question.part === 'part_1_mcq' && (
            <div className="space-y-2 text-xs">
              <label className="font-bold text-slate-700 block">
                Các phương án A, B, C, D (bấm nút chữ cái để chọn đáp án đúng)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(['A', 'B', 'C', 'D'] as const).map((optKey) => {
                  const found = question.options.find((o) => o.key === optKey);
                  const optText = found?.text || '';
                  const isCorrect = question.correctAnswer === optKey;

                  const updateOpt = (val: string) => {
                    const updatedOptions = (['A', 'B', 'C', 'D'] as const).map((k) => {
                      const prev = question.options.find((o) => o.key === k);
                      if (k === optKey) {
                        return { key: k, text: val, ...(prev?.imageUrl ? { imageUrl: prev.imageUrl } : {}) };
                      }
                      return prev || { key: k, text: '' };
                    });
                    onChangeQuestion({
                      ...(question as QuestionPart1MCQ),
                      options: updatedOptions,
                    });
                  };

                  return (
                    <div
                      key={optKey}
                      className={`p-2.5 rounded-xl border space-y-1.5 ${
                        isCorrect
                          ? 'bg-emerald-50/70 border-emerald-300'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeQuestion({
                              ...(question as QuestionPart1MCQ),
                              correctAnswer: optKey,
                            })
                          }
                          className={`w-7 h-7 rounded-lg font-black text-xs shrink-0 flex items-center justify-center transition-colors cursor-pointer ${
                            isCorrect
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'bg-white border border-slate-300 text-slate-700 hover:bg-emerald-50'
                          }`}
                          title={`Đặt ${optKey} là đáp án đúng`}
                        >
                          {optKey}
                        </button>
                        <input
                          type="text"
                          value={optText}
                          onChange={(e) => updateOpt(e.target.value)}
                          placeholder={`Nội dung phương án ${optKey} (hỗ trợ $...$)`}
                          className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                      </div>
                      {optText.trim() && (
                        <div className="pl-9 text-[11px] text-slate-700 overflow-x-auto">
                          <MathView math={optText} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {question.part === 'part_2_true_false' && (
            <div className="space-y-2 text-xs">
              <label className="font-bold text-slate-700 block">
                4 mệnh đề Đúng / Sai (bấm nút ĐÚNG / SAI để đổi đáp án từng ý)
              </label>
              <div className="space-y-2">
                {(['a', 'b', 'c', 'd'] as const).map((sk) => {
                  const found = question.items.find((it) => it.subKey === sk);
                  const itemText = found?.text || '';
                  const isCorrect = Boolean(found?.isCorrect);

                  const updateItem = (patch: Partial<{ text: string; isCorrect: boolean }>) => {
                    const updatedItems = (['a', 'b', 'c', 'd'] as const).map((k) => {
                      const prev = question.items.find((it) => it.subKey === k);
                      const base = prev || {
                        id: `tf_${k}_${Date.now()}`,
                        subKey: k,
                        text: '',
                        isCorrect: false,
                      };
                      return k === sk ? { ...base, ...patch } : base;
                    });
                    onChangeQuestion({
                      ...(question as QuestionPart2TrueFalse),
                      items: updatedItems,
                    });
                  };

                  return (
                    <div
                      key={sk}
                      className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-blue-700 text-xs w-5 shrink-0 uppercase">
                          {sk})
                        </span>
                        <input
                          type="text"
                          value={itemText}
                          onChange={(e) => updateItem({ text: e.target.value })}
                          placeholder={`Nội dung mệnh đề ${sk}) (hỗ trợ $...$)`}
                          className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => updateItem({ isCorrect: !isCorrect })}
                          className={`px-3 h-8 rounded-lg font-black text-[11px] uppercase shrink-0 transition-colors cursor-pointer ${
                            isCorrect
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-rose-600 hover:bg-rose-700 text-white'
                          }`}
                        >
                          {isCorrect ? 'ĐÚNG' : 'SAI'}
                        </button>
                      </div>
                      {itemText.trim() && (
                        <div className="pl-7 text-[11px] text-slate-700 overflow-x-auto">
                          <MathView math={itemText} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {question.part === 'part_3_short_answer' && (
            <div className="space-y-1.5 text-xs">
              <label className="font-bold text-slate-700 block">
                Đáp án trả lời ngắn (tối đa 4 ký tự theo quy chế BGD, VD: 17, -2.5, 3/4)
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  type="text"
                  value={question.correctAnswer}
                  onChange={(e) =>
                    onChangeQuestion({
                      ...(question as QuestionPart3ShortAnswer),
                      correctAnswer: e.target.value,
                    })
                  }
                  placeholder="Nhập đáp số..."
                  className="w-48 h-9 px-3 rounded-xl border border-slate-300 font-mono font-bold text-sm text-blue-800 bg-white focus:border-blue-600 focus:outline-none"
                />
                {shortAnswerTrimmed.length > 4 && (
                  <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                    Lưu ý: Đang có {shortAnswerTrimmed.length} ký tự (BGD giới hạn 4 ký tự)
                  </span>
                )}
              </div>
            </div>
          )}

          {question.part === 'part_4_essay' && (
            <div className="space-y-1.5 text-xs">
              <label className="font-bold text-slate-700 block">
                Hướng dẫn chấm / Đáp án mẫu tự luận (học sinh xem sau khi nộp, giáo viên chấm tay trong Sổ điểm)
              </label>
              <LatexSymbolToolbar
                targetRef={sampleAnswerRef}
                value={question.sampleAnswer || ''}
                onChange={(nextVal) =>
                  onChangeQuestion({
                    ...(question as QuestionPart4Essay),
                    sampleAnswer: nextVal,
                  })
                }
                mode="inline"
              />
              <textarea
                ref={sampleAnswerRef}
                rows={3}
                value={question.sampleAnswer || ''}
                onChange={(e) =>
                  onChangeQuestion({
                    ...(question as QuestionPart4Essay),
                    sampleAnswer: e.target.value,
                  })
                }
                placeholder="Nhập barem chấm điểm hoặc dàn ý lời giải mẫu (hỗ trợ $...$)..."
                className="w-full p-3 rounded-xl border border-slate-300 font-mono text-xs text-slate-900 bg-white focus:border-blue-600 focus:outline-none leading-relaxed"
              />
              {question.sampleAnswer && (
                <LatexLivePreview value={question.sampleAnswer} label="Xem trước đáp án mẫu" />
              )}
            </div>
          )}

          {/* Lời giải chi tiết */}
          <div className="space-y-1.5 text-xs">
            <label className="font-bold text-slate-700 block">
              Lời giải chi tiết (tùy chọn)
            </label>
            <LatexSymbolToolbar
              targetRef={explanationRef}
              value={question.explanation || ''}
              onChange={(nextVal) =>
                onChangeQuestion({ ...question, explanation: nextVal })
              }
              mode="inline"
            />
            <textarea
              ref={explanationRef}
              rows={2}
              value={question.explanation || ''}
              onChange={(e) =>
                onChangeQuestion({ ...question, explanation: e.target.value })
              }
              placeholder="Nhập hướng dẫn giải hoặc mã LaTeX..."
              className="w-full p-3 rounded-xl border border-slate-300 font-mono text-xs text-slate-900 bg-white focus:border-indigo-600 focus:outline-none leading-relaxed"
            />
            {question.explanation && (
              <LatexLivePreview value={question.explanation} label="Xem trước lời giải" />
            )}
          </div>
        </div>
      ) : (
        <>
          {/* CHẾ ĐỘ XEM TRƯỚC + THAO TÁC NHANH */}
          <div className="text-xs text-slate-900 leading-relaxed font-medium">
            <MathView math={question.prompt} block={false} />
          </div>

          {question.latex && (
            <div className="p-2.5 rounded-xl bg-white border border-slate-200 overflow-x-auto">
              <MathView math={question.latex} block={true} />
            </div>
          )}

          {/* Dán / Tải ảnh minh họa trực tiếp vào câu hỏi */}
          <QuestionImagePasteZone
            questionNumber={question.questionNumber || index + 1}
            imageUrl={question.pdfAttachmentUrl || question.imageAttachment}
            hasFigurePlaceholder={questionHasFigureHint(question.prompt, question.explanation)}
            onChangeImage={(nextUrl) => onUpdateImage(question.id, nextUrl)}
          />

          {/* Khối đáp án cắt cả khối */}
          {question.optionsAttachmentUrl && (
            <div className="p-2 bg-teal-50 rounded-2xl border border-teal-200 inline-block max-w-full">
              <ExamImage
                src={question.optionsAttachmentUrl}
                alt={`Khối đáp án câu ${question.questionNumber}`}
                className="max-h-48 max-w-full w-auto rounded-xl object-contain bg-white"
              />
            </div>
          )}

          {/* PHẦN 1: 4 LỰA CHỌN (bấm vào phương án để chọn nhanh đáp án đúng) */}
          {question.part === 'part_1_mcq' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
              {question.options.map((opt) => {
                const isCorrect = opt.key === question.correctAnswer;
                return (
                  <div
                    key={opt.key}
                    onClick={() =>
                      onChangeQuestion({
                        ...(question as QuestionPart1MCQ),
                        correctAnswer: opt.key,
                      })
                    }
                    title="Bấm để đặt làm đáp án đúng"
                    className={`p-2.5 rounded-xl border flex flex-col gap-1.5 text-xs transition-colors cursor-pointer ${
                      isCorrect
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${
                          isCorrect ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {opt.key}
                      </span>
                      <div className="flex-1 min-w-0">
                        <MathView math={opt.text} block={false} />
                      </div>
                      {isCorrect && (
                        <span className="text-[10px] bg-emerald-600 text-white px-1.5 py-0.2 rounded-md font-bold uppercase shrink-0">
                          Đáp án đúng
                        </span>
                      )}
                    </div>
                    {opt.imageUrl && (
                      <div className="rounded border border-slate-200 bg-white p-1 mt-1">
                        <ExamImage
                          src={opt.imageUrl}
                          alt={`Đáp án ${opt.key}`}
                          className="max-h-20 max-w-full w-auto object-contain mx-auto"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* PHẦN 2: ĐÚNG / SAI 4 Ý (bấm ĐÚNG/SAI để đổi nhanh) */}
          {question.part === 'part_2_true_false' && (
            <div className="space-y-1.5 pt-1 text-xs">
              {question.items.map((item) => (
                <div
                  key={item.id || item.subKey}
                  className="p-2.5 rounded-xl border border-slate-200 bg-white flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="font-extrabold text-blue-700 text-xs shrink-0 uppercase">
                        {item.subKey})
                      </span>
                      <div className="min-w-0 text-slate-800">
                        <MathView math={item.text} block={false} />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const updatedItems = question.items.map((it) =>
                          it.subKey === item.subKey ? { ...it, isCorrect: !it.isCorrect } : it
                        );
                        onChangeQuestion({
                          ...(question as QuestionPart2TrueFalse),
                          items: updatedItems,
                        });
                      }}
                      title="Bấm để chuyển nhanh ĐÚNG / SAI"
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase shrink-0 transition-colors cursor-pointer ${
                        item.isCorrect
                          ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800'
                          : 'bg-rose-100 hover:bg-rose-200 text-rose-800'
                      }`}
                    >
                      {item.isCorrect ? 'ĐÚNG' : 'SAI'}
                    </button>
                  </div>
                  {item.imageUrl && (
                    <div className="rounded border border-slate-200 bg-white p-1 mt-1">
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

          {/* PHẦN 3: TRẢ LỜI NGẮN */}
          {question.part === 'part_3_short_answer' && (
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-xs flex items-center justify-between gap-2">
              <span className="text-slate-600 font-semibold">Đáp số chuẩn xác:</span>
              {question.correctAnswer ? (
                <span className="font-mono font-black text-sm bg-white px-3 py-1 rounded-lg border border-blue-200 text-blue-700 shadow-2xs">
                  {question.correctAnswer}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onToggleEdit(question.id)}
                  className="font-bold text-xs bg-amber-100 hover:bg-amber-200 text-amber-800 px-3 py-1 rounded-lg border border-amber-300 cursor-pointer transition-colors"
                >
                  Chưa nhận diện — Bấm để nhập đáp số
                </button>
              )}
            </div>
          )}

          {/* PHẦN 4: TỰ LUẬN */}
          {question.part === 'part_4_essay' && (
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-emerald-900 font-bold">Câu hỏi tự luận (Giáo viên chấm điểm thủ công)</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-emerald-700">
                  +{question.points}đ
                </span>
              </div>
              {question.sampleAnswer ? (
                <div className="text-slate-800 bg-white/85 rounded-lg p-2 border border-emerald-200/70">
                  <strong className="text-emerald-800">Đáp án mẫu / Barem: </strong>
                  <MathView math={question.sampleAnswer} block={false} />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onToggleEdit(question.id)}
                  className="font-semibold text-[11px] bg-white hover:bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-lg border border-emerald-300 cursor-pointer transition-colors"
                >
                  + Thêm hướng dẫn chấm / đáp án mẫu
                </button>
              )}
            </div>
          )}

          {/* Lời giải chi tiết nếu có */}
          {question.explanation && (
            <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/80 text-[11px] text-amber-900 leading-relaxed">
              <strong>Lời giải chi tiết: </strong>
              <MathView math={question.explanation} block={false} />
            </div>
          )}
        </>
      )}
    </div>
  );
};

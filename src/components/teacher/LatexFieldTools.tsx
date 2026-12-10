import React from 'react';
import { AlertCircle, Eye, Wand2 } from 'lucide-react';
import { MathView, validateLatexSyntax } from '../MathView';
import { convertOcrToStandardLatex, normalizeLatexExamSource } from '../../lib/ocrNoiseCleaner';

export type LatexToolbarMode = 'inline' | 'formula' | 'exam_source';

interface LatexSymbolToolbarProps {
  targetRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  value: string;
  onChange: (nextValue: string) => void;
  mode?: LatexToolbarMode;
  className?: string;
}

// Kiểm tra con trỏ hiện tại có đang nằm trong vùng toán $...$ hoặc $$...$$ hay không
function isCursorInsideMathDelimiters(text: string, cursorPos: number): boolean {
  let inSingle = false;
  let inDouble = false;
  let i = 0;
  const limit = Math.min(cursorPos, text.length);

  while (i < limit) {
    if (text[i] === '\\') {
      if (text[i + 1] === '(' && !inSingle && !inDouble) {
        const closeParen = text.indexOf('\\)', i + 2);
        if (closeParen === -1 || closeParen >= limit) return true;
        i = closeParen + 2;
        continue;
      }
      if (text[i + 1] === '[' && !inSingle && !inDouble) {
        const closeBracket = text.indexOf('\\]', i + 2);
        if (closeBracket === -1 || closeBracket >= limit) return true;
        i = closeBracket + 2;
        continue;
      }
      i += 2;
      continue;
    }
    if (text[i] === '$') {
      if (text[i + 1] === '$') {
        if (!inSingle) inDouble = !inDouble;
        i += 2;
        continue;
      }
      if (!inDouble) inSingle = !inSingle;
    }
    i++;
  }

  return inSingle || inDouble;
}

interface SnippetAction {
  id: string;
  label: string;
  title: string;
  rawLatex: string;
  cursorBackOffset?: number;
  wrapDelimiterInInline?: boolean;
  wrapSelection?: boolean;
}

const MATH_SNIPPETS: SnippetAction[] = [
  {
    id: 'wrap_dollar',
    label: '$ ... $',
    title: 'Bọc công thức toán nội dòng $...$',
    rawLatex: '$  $',
    cursorBackOffset: 2,
    wrapSelection: true,
  },
  {
    id: 'frac',
    label: 'a/b',
    title: 'Phân số \\frac{tử}{mẫu}',
    rawLatex: '\\frac{}{}',
    cursorBackOffset: 3,
    wrapDelimiterInInline: true,
  },
  {
    id: 'sqrt',
    label: '√x',
    title: 'Căn bậc hai \\sqrt{}',
    rawLatex: '\\sqrt{}',
    cursorBackOffset: 1,
    wrapDelimiterInInline: true,
  },
  {
    id: 'pow',
    label: 'xⁿ',
    title: 'Số mũ ^{}',
    rawLatex: '^{}',
    cursorBackOffset: 1,
    wrapDelimiterInInline: true,
  },
  {
    id: 'sub',
    label: 'xₙ',
    title: 'Chỉ số dưới _{}',
    rawLatex: '_{}',
    cursorBackOffset: 1,
    wrapDelimiterInInline: true,
  },
  {
    id: 'int',
    label: '∫',
    title: 'Tích phân \\int_{a}^{b}',
    rawLatex: '\\int_{}^{}',
    cursorBackOffset: 4,
    wrapDelimiterInInline: true,
  },
  {
    id: 'lim',
    label: 'lim',
    title: 'Giới hạn \\lim_{x \\to }',
    rawLatex: '\\lim_{x \\to }',
    cursorBackOffset: 1,
    wrapDelimiterInInline: true,
  },
  {
    id: 'vec',
    label: 'v⃗',
    title: 'Vectơ 1 chữ cái \\vec{}',
    rawLatex: '\\vec{}',
    cursorBackOffset: 1,
    wrapDelimiterInInline: true,
  },
  {
    id: 'overvec',
    label: 'AB⃗',
    title: 'Vectơ 2 điểm \\overrightarrow{}',
    rawLatex: '\\overrightarrow{}',
    cursorBackOffset: 1,
    wrapDelimiterInInline: true,
  },
  {
    id: 'angle',
    label: '∠',
    title: 'Góc \\widehat{}',
    rawLatex: '\\widehat{}',
    cursorBackOffset: 1,
    wrapDelimiterInInline: true,
  },
  {
    id: 'binom',
    label: 'Cₙᵏ',
    title: 'Tổ hợp / Nhị thức \\binom{k}{n}',
    rawLatex: '\\binom{}{}',
    cursorBackOffset: 3,
    wrapDelimiterInInline: true,
  },
  {
    id: 'cases',
    label: '{ hệ',
    title: 'Hệ phương trình \\heva{... \\\\ ...}',
    rawLatex: '\\heva{ & \\\\ & }',
    cursorBackOffset: 8,
    wrapDelimiterInInline: true,
  },
  {
    id: 'hoac',
    label: '[ hoặc',
    title: 'Tuyển phương trình \\hoac{... \\\\ ...}',
    rawLatex: '\\hoac{ & \\\\ & }',
    cursorBackOffset: 8,
    wrapDelimiterInInline: true,
  },
  {
    id: 'pm',
    label: '±',
    title: 'Cộng trừ \\pm',
    rawLatex: '\\pm ',
    wrapDelimiterInInline: true,
  },
  {
    id: 'le',
    label: '≤',
    title: 'Nhỏ hơn hoặc bằng \\leq',
    rawLatex: '\\leq ',
    wrapDelimiterInInline: true,
  },
  {
    id: 'ge',
    label: '≥',
    title: 'Lớn hơn hoặc bằng \\geq',
    rawLatex: '\\geq ',
    wrapDelimiterInInline: true,
  },
  {
    id: 'ne',
    label: '≠',
    title: 'Khác \\neq',
    rawLatex: '\\neq ',
    wrapDelimiterInInline: true,
  },
  {
    id: 'infty',
    label: '∞',
    title: 'Vô cực \\infty',
    rawLatex: '\\infty',
    wrapDelimiterInInline: true,
  },
  {
    id: 'inR',
    label: '∈ ℝ',
    title: 'Thuộc tập số thực \\in \\mathbb{R}',
    rawLatex: '\\in \\mathbb{R}',
    wrapDelimiterInInline: true,
  },
];

const EXAM_SOURCE_SNIPPETS: SnippetAction[] = [
  {
    id: 'tpl_mcq',
    label: '+ Câu MCQ',
    title: 'Chèn mẫu 1 câu trắc nghiệm 4 chọn 1 (\\begin{ex}...\\choice)',
    rawLatex:
      '\n\\begin{ex}\nCâu hỏi...\n\\choice\n{\\True Đáp án A đúng}\n{Đáp án B}\n{Đáp án C}\n{Đáp án D}\n\\loigiai{Lời giải chi tiết...}\n\\end{ex}\n',
  },
  {
    id: 'tpl_tf',
    label: '+ Câu Đúng/Sai',
    title: 'Chèn mẫu 1 câu Đúng/Sai 4 ý (\\choiceTF)',
    rawLatex:
      '\n\\begin{ex}\nCho hàm số $y = f(x)$...\n\\choiceTF\n{\\True Mệnh đề a đúng}\n{Mệnh đề b sai}\n{\\True Mệnh đề c đúng}\n{Mệnh đề d sai}\n\\loigiai{Lời giải chi tiết...}\n\\end{ex}\n',
  },
  {
    id: 'tpl_short',
    label: '+ Trả lời ngắn',
    title: 'Chèn mẫu 1 câu trả lời ngắn (\\shortans)',
    rawLatex:
      '\n\\begin{ex}\nTính giá trị biểu thức...\n\\shortans{12}\n\\loigiai{Lời giải chi tiết...}\n\\end{ex}\n',
  },
  ...MATH_SNIPPETS.slice(0, 5),
];

export const LatexSymbolToolbar: React.FC<LatexSymbolToolbarProps> = ({
  targetRef,
  value,
  onChange,
  mode = 'inline',
  className = '',
}) => {
  const snippets =
    mode === 'exam_source'
      ? EXAM_SOURCE_SNIPPETS
      : mode === 'formula'
      ? MATH_SNIPPETS.filter((s) => s.id !== 'wrap_dollar')
      : MATH_SNIPPETS;

  const handleInsert = (action: SnippetAction) => {
    const el = targetRef.current;
    const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : value.length;
    const end = el && typeof el.selectionEnd === 'number' ? el.selectionEnd : value.length;
    const selected = value.slice(start, end);

    let inserted = action.rawLatex;
    let cursorOffsetFromInsertEnd = -(action.cursorBackOffset || 0);

    if (action.wrapSelection) {
      if (selected) {
        const alreadyWrapped = selected.startsWith('$') && selected.endsWith('$') && selected.length >= 2;
        inserted = alreadyWrapped ? selected : `$${selected}$`;
        cursorOffsetFromInsertEnd = 0;
      } else {
        inserted = '$$';
        cursorOffsetFromInsertEnd = -1;
      }
    } else if (mode === 'inline' && action.wrapDelimiterInInline) {
      const insideMath = isCursorInsideMathDelimiters(value, start);
      if (!insideMath) {
        if (selected && action.id === 'frac') {
          inserted = `$\\frac{${selected}}{}$`;
          cursorOffsetFromInsertEnd = -2;
        } else if (selected && action.id === 'sqrt') {
          inserted = `$\\sqrt{${selected}}$`;
          cursorOffsetFromInsertEnd = 0;
        } else {
          inserted = `$${action.rawLatex}$`;
          cursorOffsetFromInsertEnd = -(action.cursorBackOffset || 0) - 1;
        }
      } else if (selected && (action.id === 'frac' || action.id === 'sqrt' || action.id === 'vec')) {
        if (action.id === 'frac') {
          inserted = `\\frac{${selected}}{}`;
          cursorOffsetFromInsertEnd = -1;
        } else if (action.id === 'sqrt') {
          inserted = `\\sqrt{${selected}}`;
          cursorOffsetFromInsertEnd = 0;
        } else {
          inserted = `\\vec{${selected}}`;
          cursorOffsetFromInsertEnd = 0;
        }
      }
    } else if (selected && (action.id === 'frac' || action.id === 'sqrt' || action.id === 'vec')) {
      if (action.id === 'frac') {
        inserted = `\\frac{${selected}}{}`;
        cursorOffsetFromInsertEnd = -1;
      } else if (action.id === 'sqrt') {
        inserted = `\\sqrt{${selected}}`;
        cursorOffsetFromInsertEnd = 0;
      } else {
        inserted = `\\vec{${selected}}`;
        cursorOffsetFromInsertEnd = 0;
      }
    }

    const nextValue = value.slice(0, start) + inserted + value.slice(end);
    onChange(nextValue);

    const nextCursor = Math.max(0, start + inserted.length + cursorOffsetFromInsertEnd);
    requestAnimationFrame(() => {
      const target = targetRef.current;
      if (target) {
        target.focus();
        try {
          target.setSelectionRange(nextCursor, nextCursor);
        } catch {
          // Bỏ qua nếu input type không hỗ trợ selection
        }
      }
    });
  };

  const handleConvertToLatex = () => {
    if (!value || !value.trim()) return;
    const converted =
      mode === 'exam_source'
        ? normalizeLatexExamSource(value)
        : convertOcrToStandardLatex(value);
    if (converted && converted !== value) {
      onChange(converted);
    }
  };

  return (
    <div
      className={`flex flex-wrap items-center gap-1 p-1.5 rounded-lg bg-slate-50 border border-slate-200 ${className}`}
    >
      <span className="text-[10px] font-semibold text-slate-500 px-1.5 select-none">
        Chèn LaTeX:
      </span>
      {snippets.map((item) => (
        <button
          key={item.id}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleInsert(item)}
          title={item.title}
          className="px-2 py-0.5 rounded bg-white hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300 text-slate-700 border border-slate-200 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {item.label}
        </button>
      ))}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleConvertToLatex}
        disabled={!value.trim()}
        title="Tự động chuyển chữ toán (x², √x, <=, >=, (-∞; 1), y = 2x + 1...) sang công thức LaTeX chuẩn"
        className="ml-auto px-2.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-sans text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
      >
        <Wand2 size={11} />
        <span>Chuyển → LaTeX</span>
      </button>
    </div>
  );
};

interface LatexLivePreviewProps {
  value: string;
  block?: boolean;
  label?: string;
  validateDelimiters?: boolean;
  className?: string;
}

export const LatexLivePreview: React.FC<LatexLivePreviewProps> = ({
  value,
  block = false,
  label = 'Xem trước hiển thị',
  validateDelimiters = true,
  className = '',
}) => {
  const trimmed = (value || '').trim();
  if (!trimmed) return null;

  const issues = validateDelimiters ? validateLatexSyntax(trimmed) : [];

  return (
    <div className={`rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-500">
        <span className="flex items-center gap-1">
          <Eye size={12} className="text-blue-600" />
          <span>{label}</span>
        </span>
      </div>

      <div className="text-xs sm:text-sm text-slate-900 leading-relaxed overflow-x-auto">
        <MathView math={trimmed} block={block} />
      </div>

      {issues.length > 0 && (
        <div className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
          <AlertCircle size={13} className="text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            {issues.map((msg, idx) => (
              <div key={idx}>{msg}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

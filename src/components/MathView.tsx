import React, { useMemo } from 'react';
import katex from 'katex';
import { parseTextWithLinks } from '../lib/linkify';

interface MathViewProps {
  math?: string;
  latex?: string;
  block?: boolean;
  className?: string;
}

// Hàm mã hóa an toàn các ký tự HTML trong văn bản thường
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Kiểm tra xem ký tự tại index có bị escape bằng số lượng lẻ dấu backslash hay không
function isEscapedChar(str: string, index: number): boolean {
  let slashCount = 0;
  let k = index - 1;
  while (k >= 0 && str[k] === '\\') {
    slashCount++;
    k--;
  }
  return slashCount % 2 === 1;
}

// Thay thế lệnh LaTeX có đối số ngoặc nhọn cân bằng (vd: \heva{...}, \hoac{...}) mà không bị cắt ở dấu } lồng bên trong
export function replaceBalancedCommand(
  input: string,
  commandNames: string[],
  replacer: (inner: string, command: string) => string
): string {
  if (!input) return '';
  const cmdRegex = new RegExp(`\\\\(${commandNames.join('|')})(?![a-zA-Z])\\*?`, 'g');
  let output = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = cmdRegex.exec(input)) !== null) {
    if (isEscapedChar(input, match.index)) {
      continue;
    }

    let i = match.index + match[0].length;
    while (i < input.length && /\s/.test(input[i])) i++;

    // Bỏ qua tham số tùy chọn [...] nếu có
    if (input[i] === '[') {
      let optDepth = 1;
      i++;
      while (i < input.length && optDepth > 0) {
        if (input[i] === '[' && !isEscapedChar(input, i)) optDepth++;
        else if (input[i] === ']' && !isEscapedChar(input, i)) optDepth--;
        i++;
      }
      while (i < input.length && /\s/.test(input[i])) i++;
    }

    if (input[i] !== '{') {
      continue;
    }

    let depth = 1;
    const contentStart = i + 1;
    i++;
    while (i < input.length && depth > 0) {
      if (input[i] === '{' && !isEscapedChar(input, i)) depth++;
      else if (input[i] === '}' && !isEscapedChar(input, i)) depth--;
      i++;
    }

    if (depth === 0) {
      const inner = input.slice(contentStart, i - 1);
      output += input.slice(lastIdx, match.index) + replacer(inner, match[1]);
      lastIdx = i;
      cmdRegex.lastIndex = i;
    }
  }

  output += input.slice(lastIdx);
  return output;
}

// Kiểm tra cân bằng dấu $ và ngoặc nhọn { } để cảnh báo sớm cho giáo viên khi nhập LaTeX
export function validateLatexSyntax(rawInput: string): string[] {
  if (!rawInput || !rawInput.trim()) return [];
  const issues: string[] = [];

  let i = 0;
  let inSingleDollar = false;
  let inDoubleDollar = false;
  let braceDepth = 0;

  while (i < rawInput.length) {
    const ch = rawInput[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '$') {
      if (rawInput[i + 1] === '$') {
        if (!inSingleDollar) {
          inDoubleDollar = !inDoubleDollar;
        }
        i += 2;
        continue;
      }
      if (!inDoubleDollar) {
        inSingleDollar = !inSingleDollar;
      }
      i++;
      continue;
    }
    if (ch === '{') braceDepth++;
    else if (ch === '}') {
      braceDepth--;
      if (braceDepth < 0) {
        issues.push('Có dấu ngoặc nhọn đóng "}" thừa chưa mở "{".');
        braceDepth = 0;
      }
    }
    i++;
  }

  if (inDoubleDollar) {
    issues.push('Thiếu cặp dấu "$$" đóng công thức.');
  }
  if (inSingleDollar) {
    issues.push('Thiếu 1 dấu "$" đóng công thức.');
  }
  if (braceDepth > 0) {
    issues.push(`Còn ${braceDepth} dấu ngoặc nhọn "{" chưa được đóng "}".`);
  }

  return Array.from(new Set(issues));
}

// Kiểm tra xem chuỗi có phải là công thức LaTeX thuần túy (không bọc trong $)
function isPureLatexFormula(str: string): boolean {
  const trimmed = str.trim();
  if (!trimmed) return false;

  // Nếu đã có delimiter bọc công thức thì để trình tách hỗn hợp xử lý
  if (/(^|[^\\])\$/.test(trimmed) || /\\\(|\\\[/.test(trimmed)) {
    return false;
  }

  // Nếu có chứa từ tiếng Việt có dấu ngoài lệnh \text{...}, thì là văn bản hỗn hợp
  const withoutTextCmds = replaceBalancedCommand(trimmed, ['text', 'textrm', 'textbf', 'textit', 'mbox'], () => ' ');
  const hasVietnameseWords = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(withoutTextCmds);
  if (hasVietnameseWords) {
    return false;
  }

  // Chứa các lệnh LaTeX toán học đặc trưng
  const mathCommandRegex = /\\(?:frac|dfrac|tfrac|sqrt|int|iint|iiint|oint|sum|prod|lim|vec|vect|vt|vv|overline|underline|widehat|widetilde|overset|underset|stackrel|boxed|binom|tbinom|dbinom|sin|cos|tan|cot|tg|cotg|arcsin|arccos|arctan|arctg|log|ln|lg|exp|max|min|sup|inf|det|gcd|heva|hoac|R|N|Z|Q|C|dd|dx|dy|dt|dz|degree|deg|circ|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|pi|sigma|tau|phi|omega|Delta|Omega|Phi|Pi|Sigma|infty|in|notin|subset|subseteq|cup|cap|emptyset|forall|exists|partial|nabla|to|rightarrow|Rightarrow|leftarrow|Leftarrow|leftrightarrow|iff|implies|equiv|neq|le|ge|leq|geq|leqslant|geqslant|approx|sim|cdot|times|div|pm|mp|perp|parallel|angle|triangle|cong|left|right|begin|matrix|pmatrix|bmatrix|cases|text|mathbf|mathit|mathrm|mathbb|mathcal|displaystyle)(?![a-zA-Z])/;

  if (mathCommandRegex.test(trimmed)) {
    return true;
  }

  // Hỗ trợ công thức toán thuần không dùng backslash như: f'(x) = 3x^2 - 6x, a_n = 2n + 1, x^2 + y^2 = R^2
  const hasMathOperatorSyntax = /[\^_]|(?:<=|>=|!=)/.test(trimmed) || (/[=<>]/.test(trimmed) && /[a-zA-Z0-9]/.test(trimmed));
  if (hasMathOperatorSyntax) {
    const strippedMathWords = withoutTextCmds
      .replace(/\b(?:sin|cos|tan|cot|arcsin|arccos|arctan|log|ln|lg|exp|lim|max|min|sup|inf|det|mod)\b/g, '')
      .replace(/[a-zA-Z]\d+/g, '')
      .replace(/[0-9.,+\-*/^_()[\]{}<>=!|;:'\s]/g, ' ');
    const proseWords = strippedMathWords
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    if (proseWords.length === 0) {
      return true;
    }
  }

  return false;
}

// Bổ sung các Macro toán học đặc thù của giáo viên Việt Nam (Hệ phương trình \heva, \hoac, vi phân, vector...)
const VIETNAMESE_MATH_MACROS: Record<string, string> = {
  '\\dd': '\\mathrm{d}',
  '\\dx': '\\mathrm{d}x',
  '\\dy': '\\mathrm{d}y',
  '\\dt': '\\mathrm{d}t',
  '\\dz': '\\mathrm{d}z',
  '\\ds': '\\displaystyle',
  '\\True': '',
  '\\False': '',
  '\\TrueTF': '',
  '\\FalseTF': '',
  '\\degree': '^\\circ',
  '\\deg': '^\\circ',
  '\\arctg': '\\arctan',
  '\\tg': '\\tan',
  '\\cotg': '\\cot',
  '\\arcsin': '\\arcsin',
  '\\arccos': '\\arccos',
};

export function cleanMathFormula(f: string): string {
  if (!f) return '';
  let result = f
    // Khử các macro đánh dấu đáp án của gói test/ex_test
    .replace(/\\True(?![a-zA-Z])/g, '')
    .replace(/\\False(?![a-zA-Z])/g, '')
    .replace(/\\TrueTF(?![a-zA-Z])/g, '')
    .replace(/\\FalseTF(?![a-zA-Z])/g, '');

  // Chuyển đổi \heva{...} và \hoac{...} theo ngoặc nhọn cân bằng (hỗ trợ \frac, \sqrt, \begin lồng bên trong)
  result = replaceBalancedCommand(result, ['heva'], (inner) => `\\begin{cases}${inner}\\end{cases}`);
  result = replaceBalancedCommand(result, ['hoac'], (inner) => `\\left[\\begin{array}{l}${inner}\\end{array}\\right.`);

  return result
    // Chuẩn hóa phân số và nhị thức
    .replace(/\\dfrac(?![a-zA-Z])/g, '\\frac')
    .replace(/\\tfrac(?![a-zA-Z])/g, '\\frac')
    .replace(/\\tbinom(?![a-zA-Z])/g, '\\binom')
    .replace(/\\dbinom(?![a-zA-Z])/g, '\\binom')
    // Chuẩn hóa bất đẳng thức
    .replace(/\\leqslant(?![a-zA-Z])/g, '\\leq')
    .replace(/\\geqslant(?![a-zA-Z])/g, '\\geq')
    // Chuẩn hóa vector: \vect, \vt, \vv -> \vec
    .replace(/\\(?:vect|vt|vv)\{/g, '\\vec{')
    // Chuẩn hóa tập số thực, số tự nhiên, nguyên, hữu tỉ, phức
    .replace(/\\R(?![a-zA-Z])/g, '\\mathbb{R}')
    .replace(/\\N(?![a-zA-Z])/g, '\\mathbb{N}')
    .replace(/\\Z(?![a-zA-Z])/g, '\\mathbb{Z}')
    .replace(/\\Q(?![a-zA-Z])/g, '\\mathbb{Q}')
    .replace(/\\C(?![a-zA-Z])/g, '\\mathbb{C}')
    // Chuẩn hóa độ góc: \degree, \deg -> ^\circ
    .replace(/\\degree(?![a-zA-Z])/g, '^\\circ')
    // Chuẩn hóa hàm số lượng giác kiểu cũ của SGK VN: \tg -> \tan, \cotg -> \cot
    .replace(/\\tg(?![a-zA-Z])/g, '\\tan')
    .replace(/\\cotg(?![a-zA-Z])/g, '\\cot')
    .replace(/\\arctg(?![a-zA-Z])/g, '\\arctan')
    // Chuẩn hóa giới hạn, tích phân limits
    .replace(/\\lim\\limits/g, '\\lim')
    .replace(/\\int\\limits/g, '\\int')
    .replace(/\\sum\\limits/g, '\\sum')
    .replace(/\\prod\\limits/g, '\\prod')
    .replace(/\\min\\limits/g, '\\min')
    .replace(/\\max\\limits/g, '\\max')
    .replace(/\\inf\\limits/g, '\\inf')
    .replace(/\\sup\\limits/g, '\\sup')
    // Khử các lệnh ngắt dòng / căn dòng vô hại trong công thức
    .replace(/\\allowbreak(?![a-zA-Z])/g, '')
    // Khử dấu phần trăm chưa escape gây cắt cụt công thức trong LaTeX
    .replace(/(^|[^\\])%/g, '$1\\%')
    // Khử các khối TikZ lọt vào công thức
    .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/g, '[Hình vẽ đồ thị]')
    .trim();
}

// Tự động đóng dấu $ / $$ nếu bị thiếu ở cuối chuỗi (tránh đếm nhầm $$ là 2 lần lẻ)
function autoCloseMissingDollarDelimiters(input: string): string {
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < input.length) {
    if (input[i] === '\\') {
      i += 2;
      continue;
    }
    if (input[i] === '$') {
      if (input[i + 1] === '$') {
        if (!inSingle) {
          inDouble = !inDouble;
        }
        i += 2;
        continue;
      }
      if (!inDouble) {
        inSingle = !inSingle;
      }
    }
    i++;
  }

  let out = input;
  if (inDouble) out += '$$';
  if (inSingle) out += '$';
  return out;
}

interface MixedSegment {
  type: 'text' | 'inline' | 'display';
  content: string;
}

const STANDALONE_MATH_ENVS = new Set([
  'cases',
  'matrix',
  'pmatrix',
  'bmatrix',
  'vmatrix',
  'Vmatrix',
  'aligned',
  'align',
  'align*',
  'gather',
  'gather*',
  'array',
]);

// Tách an toàn văn bản thường và các khối toán (hỗ trợ $...$, $$...$$, \(...\), \[...\], \begin{...}, \heva{...}, \hoac{...})
function tokenizeMixedMathAndText(input: string): MixedSegment[] {
  const segments: MixedSegment[] = [];
  let textBuf = '';
  let i = 0;

  const flushText = () => {
    if (textBuf) {
      segments.push({ type: 'text', content: textBuf });
      textBuf = '';
    }
  };

  while (i < input.length) {
    // 1. Escaped character outside math
    if (input[i] === '\\') {
      // \[ ... \]
      if (input[i + 1] === '[') {
        const endIdx = input.indexOf('\\]', i + 2);
        if (endIdx !== -1) {
          flushText();
          segments.push({ type: 'display', content: input.slice(i + 2, endIdx) });
          i = endIdx + 2;
          continue;
        }
      }
      // \( ... \)
      if (input[i + 1] === '(') {
        const endIdx = input.indexOf('\\)', i + 2);
        if (endIdx !== -1) {
          flushText();
          segments.push({ type: 'inline', content: input.slice(i + 2, endIdx) });
          i = endIdx + 2;
          continue;
        }
      }
      // \heva{...} or \hoac{...}
      const hvMatch = input.slice(i).match(/^\\(heva|hoac)(?![a-zA-Z])\*?\s*\{/);
      if (hvMatch) {
        const openBraceIdx = i + hvMatch[0].length - 1;
        let depth = 1;
        let k = openBraceIdx + 1;
        while (k < input.length && depth > 0) {
          if (input[k] === '{' && !isEscapedChar(input, k)) depth++;
          else if (input[k] === '}' && !isEscapedChar(input, k)) depth--;
          k++;
        }
        if (depth === 0) {
          flushText();
          segments.push({ type: 'display', content: input.slice(i, k) });
          i = k;
          continue;
        }
      }
      // \begin{env}...\end{env}
      const envMatch = input.slice(i).match(/^\\begin\{([^}]+)\}/);
      if (envMatch && STANDALONE_MATH_ENVS.has(envMatch[1])) {
        const endTag = `\\end{${envMatch[1]}}`;
        const endIdx = input.indexOf(endTag, i + envMatch[0].length);
        if (endIdx !== -1) {
          flushText();
          segments.push({ type: 'display', content: input.slice(i, endIdx + endTag.length) });
          i = endIdx + endTag.length;
          continue;
        }
      }
      // Escaped \$ in plain text -> render literal $
      if (input[i + 1] === '$') {
        textBuf += '$';
        i += 2;
        continue;
      }
      // Escaped \% in plain text -> render literal %
      if (input[i + 1] === '%') {
        textBuf += '%';
        i += 2;
        continue;
      }

      textBuf += input[i];
      i++;
      continue;
    }

    // 2. $$ ... $$ display math
    if (input[i] === '$' && input[i + 1] === '$') {
      let k = i + 2;
      let foundEnd = -1;
      while (k < input.length - 1) {
        if (input[k] === '\\') {
          k += 2;
          continue;
        }
        if (input[k] === '$' && input[k + 1] === '$') {
          foundEnd = k;
          break;
        }
        k++;
      }
      if (foundEnd !== -1) {
        flushText();
        segments.push({ type: 'display', content: input.slice(i + 2, foundEnd) });
        i = foundEnd + 2;
        continue;
      }
    }

    // 3. $ ... $ inline math
    if (input[i] === '$') {
      let k = i + 1;
      let foundEnd = -1;
      while (k < input.length) {
        if (input[k] === '\\') {
          k += 2;
          continue;
        }
        if (input[k] === '$') {
          foundEnd = k;
          break;
        }
        k++;
      }
      if (foundEnd !== -1) {
        flushText();
        segments.push({ type: 'inline', content: input.slice(i + 1, foundEnd) });
        i = foundEnd + 1;
        continue;
      }
    }

    textBuf += input[i];
    i++;
  }

  flushText();
  return segments;
}

function renderKatexFormula(rawFormula: string, displayMode: boolean): string {
  const formula = cleanMathFormula(rawFormula);
  if (!formula) return '';
  try {
    return katex.renderToString(formula, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: true,
      macros: VIETNAMESE_MATH_MACROS,
    });
  } catch {
    return displayMode
      ? `<div class="katex-fallback font-mono text-xs my-2">${escapeHtml(formula)}</div>`
      : `<span class="katex-fallback font-mono text-xs">${escapeHtml(formula)}</span>`;
  }
}

// Render an toàn hỗn hợp văn bản tiếng Việt và công thức toán học KaTeX
export function renderMixedMathAndText(rawInput: string, defaultBlock: boolean = false): string {
  if (!rawInput) return '';

  // 1. Chuẩn hóa font Unicode tiếng Việt (NFC) và tự động đóng dấu $ lẻ ở cuối chuỗi
  const normalized = autoCloseMissingDollarDelimiters(rawInput.normalize('NFC').trim());

  // 2. Nếu là công thức thuần LaTeX không bọc delimiter (vd: \frac{a}{b}, f'(x) = 3x^2 - 6x)
  if (isPureLatexFormula(normalized)) {
    return renderKatexFormula(normalized, defaultBlock);
  }

  // 3. Tách các đoạn toán học và văn bản thường bằng bộ tách cân bằng
  const segments = tokenizeMixedMathAndText(normalized);

  // Nếu toàn bộ chuỗi chỉ là 1 khối toán duy nhất (vd: $x^2+1$ hoặc $$x^2+1$$), tôn trọng prop defaultBlock
  if (segments.length === 1 && segments[0].type !== 'text') {
    const isDisplay = segments[0].type === 'display' || defaultBlock;
    return renderKatexFormula(segments[0].content, isDisplay);
  }

  let resultHtml = '';
  for (const seg of segments) {
    if (seg.type === 'display') {
      resultHtml += renderKatexFormula(seg.content, true);
    } else if (seg.type === 'inline') {
      resultHtml += renderKatexFormula(seg.content, false);
    } else {
      const boldSegments = seg.content.split(/(\*\*[^*]+?\*\*)/g);
      for (const bSeg of boldSegments) {
        if (!bSeg) continue;
        const isBold = bSeg.startsWith('**') && bSeg.endsWith('**') && bSeg.length > 4;
        const inner = isBold ? bSeg.slice(2, -2) : bSeg;
        const linkSegments = parseTextWithLinks(inner);
        let segmentHtml = '';
        for (const lSeg of linkSegments) {
          if (lSeg.type === 'link' && lSeg.href) {
            segmentHtml += `<a href="${escapeHtml(lSeg.href)}" target="_blank" rel="noopener noreferrer" class="text-blue-600 hover:text-blue-800 underline decoration-blue-400/70 underline-offset-2 font-medium break-all">${escapeHtml(lSeg.text)}</a>`;
          } else {
            segmentHtml += escapeHtml(lSeg.text).replace(/\r?\n/g, '<br />');
          }
        }
        resultHtml += isBold ? `<strong class="font-bold">${segmentHtml}</strong>` : segmentHtml;
      }
    }
  }

  return resultHtml;
}

export const MathView: React.FC<MathViewProps> = ({ math, latex, block = false, className = '' }) => {
  const content = math || latex || '';

  const html = useMemo(() => {
    return renderMixedMathAndText(content, block);
  }, [content, block]);

  return (
    <span
      className={`inline-block font-sans ${block ? 'my-2 overflow-x-auto max-w-full text-center block' : ''} ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

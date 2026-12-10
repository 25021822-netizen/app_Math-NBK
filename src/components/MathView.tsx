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

// Kiểm tra cân bằng dấu $, $$, \(...\), \[...\], { } và \begin{...}...\end{...} để cảnh báo sớm cho giáo viên
export function validateLatexSyntax(rawInput: string): string[] {
  if (!rawInput || !rawInput.trim()) return [];
  const issues: string[] = [];

  let i = 0;
  let inSingleDollar = false;
  let inDoubleDollar = false;
  let inParenMath = false;
  let inBracketMath = false;
  let braceDepth = 0;
  const envStack: string[] = [];

  while (i < rawInput.length) {
    const ch = rawInput[i];
    if (ch === '%') {
      const isNumericPercent =
        i > 0 &&
        /\d/.test(rawInput[i - 1]) &&
        !/^%(?:\[|%|-|=|\\)/.test(rawInput.slice(i));
      if (!isNumericPercent) {
        while (i < rawInput.length && rawInput[i] !== '\n') {
          i++;
        }
        continue;
      }
    }
    if (ch === '\\') {
      const nextCh = rawInput[i + 1];
      if (nextCh === '(') {
        if (inParenMath) {
          issues.push('Có cặp "\\(" lồng nhau chưa được đóng "\\)".');
        }
        inParenMath = true;
        i += 2;
        continue;
      }
      if (nextCh === ')') {
        if (!inParenMath) {
          issues.push('Có dấu đóng "\\)" thừa chưa mở "\\(".');
        } else {
          inParenMath = false;
        }
        i += 2;
        continue;
      }
      if (nextCh === '[') {
        if (inBracketMath) {
          issues.push('Có cặp "\\[" lồng nhau chưa được đóng "\\]".');
        }
        inBracketMath = true;
        i += 2;
        continue;
      }
      if (nextCh === ']') {
        if (!inBracketMath) {
          issues.push('Có dấu đóng "\\]" thừa chưa mở "\\[".');
        } else {
          inBracketMath = false;
        }
        i += 2;
        continue;
      }

      const beginMatch = rawInput.slice(i).match(/^\\begin\{([^}]+)\}/);
      if (beginMatch) {
        envStack.push(beginMatch[1].trim());
        i += beginMatch[0].length;
        continue;
      }

      const endMatch = rawInput.slice(i).match(/^\\end\{([^}]+)\}/);
      if (endMatch) {
        const envName = endMatch[1].trim();
        const top = envStack[envStack.length - 1];
        if (top === envName) {
          envStack.pop();
        } else if (envStack.includes(envName)) {
          issues.push(`Môi trường \\begin{${top}} chưa được đóng trước \\end{${envName}}.`);
          while (envStack.length > 0 && envStack[envStack.length - 1] !== envName) {
            envStack.pop();
          }
          envStack.pop();
        } else {
          issues.push(`Có thẻ đóng \\end{${envName}} nhưng thiếu \\begin{${envName}}.`);
        }
        i += endMatch[0].length;
        continue;
      }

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
  if (inParenMath) {
    issues.push('Thiếu cặp dấu "\\)" đóng công thức.');
  }
  if (inBracketMath) {
    issues.push('Thiếu cặp dấu "\\]" đóng công thức.');
  }
  if (braceDepth > 0) {
    issues.push(`Còn ${braceDepth} dấu ngoặc nhọn "{" chưa được đóng "}".`);
  }
  if (envStack.length > 0) {
    issues.push(`Thiếu \\end{${envStack[envStack.length - 1]}} đóng môi trường LaTeX.`);
  }

  return Array.from(new Set(issues));
}

// Kiểm tra xem chuỗi có phải là công thức LaTeX thuần túy (không bọc trong $)
function isPureLatexFormula(str: string): boolean {
  const trimmed = str.trim();
  if (!trimmed) return false;

  // Nếu đã có delimiter bọc công thức hoặc chứa \begin{tabular} thì để trình tách hỗn hợp xử lý
  if (/(^|[^\\])\$/.test(trimmed) || /\\\(|\\\[/.test(trimmed) || /\\begin\{tabular\}/i.test(trimmed)) {
    return false;
  }

  // Nếu có chứa từ tiếng Việt có dấu ngoài lệnh \text{...}, thì là văn bản hỗn hợp
  const withoutTextCmds = replaceBalancedCommand(
    trimmed,
    ['text', 'textrm', 'textbf', 'textit', 'emph', 'mbox', 'operatorname'],
    () => ' '
  );
  const hasVietnameseWords = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(
    withoutTextCmds
  );
  if (hasVietnameseWords) {
    return false;
  }

  // Chứa các lệnh LaTeX toán học đặc trưng
  const mathCommandRegex =
    /\\(?:frac|dfrac|tfrac|sqrt|int|iint|iiint|oint|sum|prod|lim|dint|dlim|dsum|dprod|vec|vect|vt|vv|overrightarrow|overleftarrow|overline|underline|widehat|widetilde|goc|cung|widearc|overset|underset|stackrel|boxed|binom|tbinom|dbinom|sin|cos|tan|cot|tg|cotg|cotan|arcsin|arccos|arctan|arctg|arccot|sh|ch|th|log|ln|lg|exp|max|min|sup|inf|det|gcd|heva|hoac|R|N|Z|Q|C|dd|dx|dy|dt|dz|du|dv|ds|degree|deg|circ|alpha|beta|gamma|delta|epsilon|varepsilon|theta|lambda|mu|pi|sigma|tau|varphi|phi|omega|Delta|Omega|Phi|Pi|Sigma|infty|in|thuoc|notin|kothuoc|subset|subseteq|supset|supseteq|cup|cap|setminus|emptyset|taprong|forall|exists|partial|nabla|to|rightarrow|Rightarrow|leftarrow|Leftarrow|leftrightarrow|Leftrightarrow|iff|implies|equiv|neq|khac|le|ge|leq|geq|leqslant|geqslant|approx|sim|cdot|times|div|pm|mp|perp|vuonggoc|parallel|songsong|angle|triangle|tamgiac|cong|left|right|begin|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|Bmatrix|smallmatrix|cases|dcases|rcases|aligned|array|mathbf|mathit|mathrm|mathbb|mathcal|mathfrak|boldsymbol|bm|operatorname|displaystyle)(?![a-zA-Z])/;

  if (mathCommandRegex.test(trimmed)) {
    return true;
  }

  // Hỗ trợ công thức toán thuần không dùng backslash như: f'(x) = 3x^2 - 6x, a_n = 2n + 1, x^2 + y^2 = R^2, y = x² - 3x
  const hasMathOperatorSyntax =
    /[\^_√≤≥≠≈±×÷∞∈∉⊂⊆∪∩∅∀∃⇒⇔→ℝℕℤℚℂ]|(?:<=|>=|!=)/.test(trimmed) ||
    (/[=<>]/.test(trimmed) && /[a-zA-Z0-9]/.test(trimmed));
  if (hasMathOperatorSyntax) {
    const strippedMathWords = withoutTextCmds
      .replace(
        /\b(?:sin|cos|tan|cot|tg|cotg|arcsin|arccos|arctan|arctg|log|ln|lg|exp|lim|max|min|sup|inf|det|mod)\b/g,
        ''
      )
      .replace(/[a-zA-Z]\d+/g, '')
      .replace(/[0-9.,+\-*/^_()[\]{}<>=!|;:'\s√≤≥≠≈±×÷∞∈∉⊂⊆∪∩∅∀∃⇒⇔→ℝℕℤℚℂ⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/g, ' ');
    const proseWords = strippedMathWords
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 2);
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
  '\\du': '\\mathrm{d}u',
  '\\dv': '\\mathrm{d}v',
  '\\ds': '\\displaystyle',
  '\\dint': '\\displaystyle\\int',
  '\\dlim': '\\displaystyle\\lim',
  '\\dsum': '\\displaystyle\\sum',
  '\\dprod': '\\displaystyle\\prod',
  '\\True': '',
  '\\False': '',
  '\\TrueTF': '',
  '\\FalseTF': '',
  '\\degree': '^\\circ',
  '\\deg': '^\\circ',
  '\\arctg': '\\arctan',
  '\\tg': '\\tan',
  '\\cotg': '\\cot',
  '\\cotan': '\\cot',
  '\\arccot': '\\operatorname{arccot}',
  '\\sh': '\\sinh',
  '\\ch': '\\cosh',
  '\\th': '\\tanh',
  '\\arcsin': '\\arcsin',
  '\\arccos': '\\arccos',
  '\\tamgiac': '\\triangle',
  '\\vuonggoc': '\\perp',
  '\\songsong': '\\parallel',
  '\\khac': '\\neq',
  '\\thuoc': '\\in',
  '\\kothuoc': '\\notin',
  '\\taprong': '\\emptyset',
};

const UNICODE_IN_MATH_MAP: Array<[RegExp, string]> = [
  [/≤/g, '\\leq '],
  [/≥/g, '\\geq '],
  [/≠/g, '\\neq '],
  [/≈/g, '\\approx '],
  [/±/g, '\\pm '],
  [/∓/g, '\\mp '],
  [/×/g, '\\times '],
  [/÷/g, '\\div '],
  [/∞/g, '\\infty '],
  [/∈/g, '\\in '],
  [/∉/g, '\\notin '],
  [/⊂/g, '\\subset '],
  [/⊆/g, '\\subseteq '],
  [/∪/g, '\\cup '],
  [/∩/g, '\\cap '],
  [/∅/g, '\\emptyset '],
  [/∀/g, '\\forall '],
  [/∃/g, '\\exists '],
  [/⇒/g, '\\Rightarrow '],
  [/⇔/g, '\\Leftrightarrow '],
  [/→/g, '\\to '],
  [/←/g, '\\leftarrow '],
  [/⊥/g, '\\perp '],
  [/∥/g, '\\parallel '],
  [/△/g, '\\triangle '],
  [/∠/g, '\\angle '],
  [/°/g, '^\\circ '],
  [/ℝ/g, '\\mathbb{R}'],
  [/ℕ/g, '\\mathbb{N}'],
  [/ℤ/g, '\\mathbb{Z}'],
  [/ℚ/g, '\\mathbb{Q}'],
  [/ℂ/g, '\\mathbb{C}'],
  [/π/g, '\\pi '],
  [/α/g, '\\alpha '],
  [/β/g, '\\beta '],
  [/γ/g, '\\gamma '],
  [/δ/g, '\\delta '],
  [/Δ/g, '\\Delta '],
  [/θ/g, '\\theta '],
  [/λ/g, '\\lambda '],
  [/μ/g, '\\mu '],
  [/σ/g, '\\sigma '],
  [/φ/g, '\\varphi '],
  [/ω/g, '\\omega '],
  [/Ω/g, '\\Omega '],
];

export function cleanMathFormula(f: string): string {
  if (!f) return '';
  let result = f
    // Khử các macro đánh dấu đáp án của gói test/ex_test
    .replace(/\\True(?![a-zA-Z])/g, '')
    .replace(/\\False(?![a-zA-Z])/g, '')
    .replace(/\\TrueTF(?![a-zA-Z])/g, '')
    .replace(/\\FalseTF(?![a-zA-Z])/g, '');

  // Chuyển đổi các macro Việt hóa kiểu ngoặc nhọn cân bằng
  result = replaceBalancedCommand(result, ['heva'], (inner) => `\\begin{cases}${inner}\\end{cases}`);
  result = replaceBalancedCommand(result, ['hoac'], (inner) => `\\left[\\begin{array}{l}${inner}\\end{array}\\right.`);
  result = replaceBalancedCommand(result, ['goc'], (inner) => `\\widehat{${inner}}`);
  result = replaceBalancedCommand(result, ['cung', 'widearc'], (inner) => `\\overset{\\frown}{${inner}}`);
  result = replaceBalancedCommand(result, ['vec', 'vt', 'vect', 'vv'], (inner) => {
    const cleanInner = inner.trim();
    const bareLetters = cleanInner.replace(/[^a-zA-Z0-9]/g, '');
    return bareLetters.length >= 2 ? `\\overrightarrow{${cleanInner}}` : `\\vec{${cleanInner}}`;
  });

  // Thay thế các ký tự toán Unicode lọt vào bên trong $...$
  for (const [pat, rep] of UNICODE_IN_MATH_MAP) {
    result = result.replace(pat, rep);
  }

  // Chuẩn hóa môi trường phương trình mà KaTeX không hỗ trợ trực tiếp như equation/eqnarray
  result = result
    .replace(/\\begin\{equation\*?\}/g, '')
    .replace(/\\end\{equation\*?\}/g, '')
    .replace(/\\begin\{eqnarray\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{eqnarray\*?\}/g, '\\end{aligned}');

  return (
    result
      // Chuẩn hóa phân số và nhị thức
      .replace(/\\dfrac(?![a-zA-Z])/g, '\\frac')
      .replace(/\\tfrac(?![a-zA-Z])/g, '\\frac')
      .replace(/\\tbinom(?![a-zA-Z])/g, '\\binom')
      .replace(/\\dbinom(?![a-zA-Z])/g, '\\binom')
      // Chuẩn hóa \bm -> \boldsymbol
      .replace(/\\bm(?![a-zA-Z])/g, '\\boldsymbol')
      // Chuẩn hóa bất đẳng thức
      .replace(/\\leqslant(?![a-zA-Z])/g, '\\leq')
      .replace(/\\geqslant(?![a-zA-Z])/g, '\\geq')
      // Chuẩn hóa tập số thực, số tự nhiên, nguyên, hữu tỉ, phức
      .replace(/\\R(?![a-zA-Z])/g, '\\mathbb{R}')
      .replace(/\\N(?![a-zA-Z])/g, '\\mathbb{N}')
      .replace(/\\Z(?![a-zA-Z])/g, '\\mathbb{Z}')
      .replace(/\\Q(?![a-zA-Z])/g, '\\mathbb{Q}')
      .replace(/\\C(?![a-zA-Z])/g, '\\mathbb{C}')
      // Chuẩn hóa độ góc và ký hiệu hình học Việt hóa
      .replace(/\\degree(?![a-zA-Z])/g, '^\\circ')
      .replace(/\\tamgiac(?![a-zA-Z])/g, '\\triangle')
      .replace(/\\vuonggoc(?![a-zA-Z])/g, '\\perp')
      .replace(/\\songsong(?![a-zA-Z])/g, '\\parallel')
      .replace(/\\khac(?![a-zA-Z])/g, '\\neq')
      .replace(/\\thuoc(?![a-zA-Z])/g, '\\in')
      .replace(/\\kothuoc(?![a-zA-Z])/g, '\\notin')
      .replace(/\\taprong(?![a-zA-Z])/g, '\\emptyset')
      // Chuẩn hóa hàm số lượng giác & hyperbol kiểu cũ
      .replace(/\\tg(?![a-zA-Z])/g, '\\tan')
      .replace(/\\cotg(?![a-zA-Z])/g, '\\cot')
      .replace(/\\cotan(?![a-zA-Z])/g, '\\cot')
      .replace(/\\arctg(?![a-zA-Z])/g, '\\arctan')
      .replace(/\\arccot(?![a-zA-Z])/g, '\\operatorname{arccot}')
      .replace(/\\sh(?![a-zA-Z])/g, '\\sinh')
      .replace(/\\ch(?![a-zA-Z])/g, '\\cosh')
      .replace(/\\th(?![a-zA-Z])/g, '\\tanh')
      // Chuẩn hóa tích phân/giới hạn display
      .replace(/\\dint(?![a-zA-Z])/g, '\\displaystyle\\int')
      .replace(/\\dlim(?![a-zA-Z])/g, '\\displaystyle\\lim')
      .replace(/\\dsum(?![a-zA-Z])/g, '\\displaystyle\\sum')
      .replace(/\\dprod(?![a-zA-Z])/g, '\\displaystyle\\prod')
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
      .trim()
  );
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

type MixedSegment =
  | { type: 'text' | 'inline' | 'display'; content: string }
  | { type: 'html'; content: string }
  | { type: 'tabular'; colsSpec: string; body: string };

const STANDALONE_MATH_ENVS = new Set([
  'cases',
  'dcases',
  'rcases',
  'matrix',
  'pmatrix',
  'bmatrix',
  'vmatrix',
  'Vmatrix',
  'Bmatrix',
  'smallmatrix',
  'aligned',
  'align',
  'align*',
  'split',
  'gather',
  'gather*',
  'equation',
  'equation*',
  'eqnarray',
  'eqnarray*',
  'array',
]);

// Tập các lệnh toán LaTeX nhận diện tự động ngay cả khi đứng trần ngoài $...$
const NAKED_MATH_COMMANDS = new Set([
  'frac',
  'dfrac',
  'tfrac',
  'sqrt',
  'int',
  'iint',
  'iiint',
  'oint',
  'sum',
  'prod',
  'lim',
  'dint',
  'dlim',
  'dsum',
  'dprod',
  'vec',
  'overrightarrow',
  'overleftarrow',
  'vt',
  'vect',
  'vv',
  'widehat',
  'overline',
  'widetilde',
  'goc',
  'cung',
  'widearc',
  'overset',
  'underset',
  'stackrel',
  'boxed',
  'binom',
  'tbinom',
  'dbinom',
  'mathbb',
  'mathcal',
  'mathfrak',
  'mathrm',
  'mathbf',
  'boldsymbol',
  'bm',
  'operatorname',
  'sin',
  'cos',
  'tan',
  'cot',
  'tg',
  'cotg',
  'cotan',
  'arcsin',
  'arccos',
  'arctan',
  'arctg',
  'arccot',
  'sh',
  'ch',
  'th',
  'log',
  'ln',
  'lg',
  'exp',
  'max',
  'min',
  'sup',
  'inf',
  'det',
  'gcd',
  'leq',
  'le',
  'geq',
  'ge',
  'leqslant',
  'geqslant',
  'neq',
  'khac',
  'approx',
  'equiv',
  'sim',
  'pm',
  'mp',
  'times',
  'div',
  'cdot',
  'infty',
  'in',
  'thuoc',
  'notin',
  'kothuoc',
  'subset',
  'subseteq',
  'supset',
  'supseteq',
  'cup',
  'cap',
  'setminus',
  'emptyset',
  'taprong',
  'forall',
  'exists',
  'to',
  'rightarrow',
  'leftarrow',
  'leftrightarrow',
  'Rightarrow',
  'Leftarrow',
  'Leftrightarrow',
  'implies',
  'iff',
  'perp',
  'vuonggoc',
  'parallel',
  'songsong',
  'angle',
  'triangle',
  'tamgiac',
  'cong',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'varepsilon',
  'theta',
  'lambda',
  'mu',
  'pi',
  'sigma',
  'tau',
  'varphi',
  'phi',
  'omega',
  'Delta',
  'Omega',
  'Phi',
  'Pi',
  'Sigma',
  'R',
  'N',
  'Z',
  'Q',
  'C',
  'dd',
  'dx',
  'dy',
  'dt',
  'dz',
  'du',
  'dv',
  'degree',
  'circ',
  'left',
  'right',
  'partial',
  'nabla',
  'cdots',
  'ldots',
  'vdots',
]);

const GEOMETRY_POINT_FOLLOW_CMDS = new Set([
  'triangle',
  'tamgiac',
  'angle',
  'widehat',
  'goc',
  'cung',
  'widearc',
  'vec',
  'overrightarrow',
  'vt',
  'vect',
  'vv',
  'overline',
  'perp',
  'vuonggoc',
  'parallel',
  'songsong',
]);

const KNOWN_TEXT_MATH_WORDS = new Set([
  'sin',
  'cos',
  'tan',
  'cot',
  'tg',
  'cotg',
  'cotan',
  'arcsin',
  'arccos',
  'arctan',
  'arctg',
  'arccot',
  'sh',
  'ch',
  'th',
  'log',
  'ln',
  'lg',
  'exp',
  'lim',
  'max',
  'min',
  'sup',
  'inf',
  'det',
  'gcd',
  'mod',
  'dx',
  'dy',
  'dt',
  'dz',
  'du',
  'dv',
]);

const VIETNAMESE_CHAR_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

function consumeBalancedGroup(
  str: string,
  startIdx: number,
  openChar: '{' | '[' | '(',
  closeChar: '}' | ']' | ')'
): number {
  if (str[startIdx] !== openChar) return startIdx;
  let depth = 1;
  let i = startIdx + 1;
  while (i < str.length && depth > 0) {
    if (str[i] === openChar && !isEscapedChar(str, i)) depth++;
    else if (str[i] === closeChar && !isEscapedChar(str, i)) depth--;
    i++;
  }
  return depth === 0 ? i : startIdx;
}

// Đọc chuỗi đối số cân bằng hỗ trợ cả ngoặc nửa mở/đóng cho khoảng toán học như [0; +\infty) hoặc (1; 3]
function consumeIntervalOrBalancedGroup(
  str: string,
  startIdx: number,
  openChar: '(' | '[',
  closeCandidates: string[]
): { end: number; inner: string; closeChar: string } | null {
  if (str[startIdx] !== openChar) return null;
  let depth = 1;
  let i = startIdx + 1;
  while (i < str.length && depth > 0) {
    const ch = str[i];
    if (!isEscapedChar(str, i)) {
      if (ch === '\n' || ch === '\r' || ch === '$') return null;
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') {
        depth--;
        if (depth === 0) {
          if (closeCandidates.includes(ch)) {
            return { end: i + 1, inner: str.slice(startIdx + 1, i), closeChar: ch };
          }
          return null;
        }
      }
    }
    i++;
  }
  return null;
}

function isPlainMathBracketInner(inner: string, requireSignal: boolean): boolean {
  if (!inner.trim()) return false;
  if (VIETNAMESE_CHAR_RE.test(inner)) return false;
  if (/^\s*(?:Đúng|Sai|True|False|A|B|C|D|a|b|c|d)\s*$/i.test(inner)) return false;
  if (/^\s*\d[A-Z]\d[YHKVG]\d(?:-\d+)?\s*$/i.test(inner)) return false;
  const words = inner
    .replace(/\\[a-zA-Z]+/g, ' ')
    .split(/[^a-zA-Z]+/)
    .filter((w) => w.length >= 3 && !KNOWN_TEXT_MATH_WORDS.has(w.toLowerCase()) && !/^[A-Z]{2,4}$/.test(w));
  if (words.length > 0) return false;
  if (!requireSignal) return true;
  return /\\[a-zA-Z]+|[\^_=<>]|<=|>=|!=/.test(inner) || (/;/.test(inner) && /[0-9a-zA-Z\\]/.test(inner));
}

// Quét độ dài tối đa của biểu thức toán LaTeX đứng trần kể từ điểm kích hoạt
function scanForwardMathEnd(input: string, startIdx: number): number {
  let i = startIdx;
  let lastMeaningfulEnd = startIdx;
  let lastCmdName = '';
  let justSawOpOrCmd = false;

  const skipSpaces = (idx: number) => {
    while (idx < input.length && (input[idx] === ' ' || input[idx] === '\t')) idx++;
    return idx;
  };

  while (i < input.length) {
    const ch = input[i];
    if (ch === '\n' || ch === '\r' || ch === '$') break;
    if (VIETNAMESE_CHAR_RE.test(ch)) break;

    // 1. Lệnh LaTeX \cmd
    if (ch === '\\') {
      const cmdMatch = input.slice(i).match(/^\\([a-zA-Z]+)/);
      if (cmdMatch) {
        const cmdName = cmdMatch[1];
        if (!NAKED_MATH_COMMANDS.has(cmdName)) {
          break;
        }
        lastCmdName = cmdName;
        i += cmdMatch[0].length;
        let hasBraceOrBracketArg = false;
        // Ăn các đối số [...] và {...} theo sau
        let progressed = true;
        while (progressed) {
          progressed = false;
          const s = skipSpaces(i);
          if (input[s] === '[') {
            const next = consumeBalancedGroup(input, s, '[', ']');
            if (next > s) {
              i = next;
              hasBraceOrBracketArg = true;
              progressed = true;
              continue;
            }
          }
          if (input[s] === '{') {
            const next = consumeBalancedGroup(input, s, '{', '}');
            if (next > s) {
              i = next;
              hasBraceOrBracketArg = true;
              progressed = true;
              continue;
            }
          }
        }
        lastMeaningfulEnd = i;
        justSawOpOrCmd =
          !hasBraceOrBracketArg ||
          /^(?:sin|cos|tan|cot|tg|cotg|cotan|arcsin|arccos|arctan|arctg|log|ln|lg|exp|lim|int|sum|prod|dint|dlim|dsum|dprod|sqrt|triangle|tamgiac|angle|in|thuoc|notin|kothuoc|subset|subseteq|cup|cap|to|rightarrow|leftarrow|Rightarrow|Leftrightarrow|implies|iff|le|leq|leqslant|ge|geq|geqslant|neq|khac|approx|equiv|pm|mp|times|div|cdot|perp|vuonggoc|parallel|songsong)$/.test(
            cmdName
          );
        continue;
      }
      // Ký tự đặc biệt toán trong công thức: \, \; \: \! \{ \} \|
      if (/^\\[,;:!{}\\|]/.test(input.slice(i))) {
        i += 2;
        lastMeaningfulEnd = i;
        continue;
      }
      break;
    }

    // 2. Chỉ số mũ/dưới ^... hoặc _...
    if (ch === '^' || ch === '_') {
      const k = skipSpaces(i + 1);
      if (k >= input.length) break;
      if (input[k] === '{') {
        const next = consumeBalancedGroup(input, k, '{', '}');
        if (next > k) {
          i = next;
          lastMeaningfulEnd = i;
          justSawOpOrCmd = false;
          continue;
        }
        break;
      }
      if (input[k] === '\\') {
        const cmdM = input.slice(k).match(/^\\[a-zA-Z]+/);
        if (cmdM) {
          i = k + cmdM[0].length;
          lastMeaningfulEnd = i;
          justSawOpOrCmd = false;
          continue;
        }
      }
      if (/[a-zA-Z0-9+\-]/.test(input[k])) {
        const tokenM = input.slice(k).match(/^[+-]?[a-zA-Z0-9]+/);
        if (tokenM) {
          i = k + tokenM[0].length;
          lastMeaningfulEnd = i;
          justSawOpOrCmd = false;
          continue;
        }
      }
      break;
    }

    // 3. Ngoặc tròn (...), ngoặc vuông [...] hoặc khoảng nửa mở [a; b), (a; b]
    if (ch === '(' || ch === '[') {
      const grp = consumeIntervalOrBalancedGroup(input, i, ch, [')', ']']);
      if (grp && isPlainMathBracketInner(grp.inner, false)) {
        const isHalfOpen = (ch === '(' && grp.closeChar === ']') || (ch === '[' && grp.closeChar === ')');
        if (!isHalfOpen || /[;\\]|infty/.test(grp.inner)) {
          i = grp.end;
          lastMeaningfulEnd = i;
          lastCmdName = '';
          justSawOpOrCmd = false;
          continue;
        }
      }
      break;
    }

    // 4. Dấu nháy đạo hàm ', số, dấu phép toán nối tiếp
    if (ch === "'" || ch === '|') {
      i++;
      lastMeaningfulEnd = i;
      justSawOpOrCmd = false;
      continue;
    }

    if (/^[=<>+\-*/!]/.test(ch)) {
      const opMatch = input.slice(i).match(/^(?:<=|>=|!=|==|[=<>+\-*/])/);
      if (opMatch) {
        i += opMatch[0].length;
        lastCmdName = '';
        justSawOpOrCmd = true;
        continue;
      }
    }

    if (/\d/.test(ch)) {
      const numMatch = input.slice(i).match(/^\d+(?:[.,]\d+)?/);
      if (numMatch) {
        i += numMatch[0].length;
        lastMeaningfulEnd = i;
        lastCmdName = '';
        justSawOpOrCmd = false;
        continue;
      }
    }

    // 5. Ký tự chữ cái
    if (/[a-zA-Z]/.test(ch)) {
      const wordMatch = input.slice(i).match(/^[a-zA-Z]+/);
      if (wordMatch) {
        const word = wordMatch[0];
        if (KNOWN_TEXT_MATH_WORDS.has(word)) {
          i += word.length;
          lastMeaningfulEnd = i;
          lastCmdName = word;
          justSawOpOrCmd = true;
          continue;
        }
        // Cho phép tên điểm hình học viết hoa (VD: \triangle ABC, AB \perp CD)
        if (
          /^[A-Z]{2,4}$/.test(word) &&
          (GEOMETRY_POINT_FOLLOW_CMDS.has(lastCmdName) ||
            /^\s*(?:\\perp|\\parallel|\\vuonggoc|\\songsong|=|<|>|\^|_)/.test(input.slice(i + word.length)))
        ) {
          i += word.length;
          lastMeaningfulEnd = i;
          lastCmdName = '';
          justSawOpOrCmd = false;
          continue;
        }
        // Biến đơn lẻ (VD: x, y, a, R, M)
        if (word.length === 1) {
          i += 1;
          lastMeaningfulEnd = i;
          lastCmdName = '';
          justSawOpOrCmd = false;
          continue;
        }
        break;
      }
    }

    // 6. Khoảng trắng: nhìn trước xem token tiếp theo có nối tiếp công thức không
    if (ch === ' ' || ch === '\t') {
      const nextNonSpace = skipSpaces(i);
      if (nextNonSpace >= input.length) break;
      const nextCh = input[nextNonSpace];
      if (nextCh === '\n' || nextCh === '\r' || nextCh === '$') break;

      const rest = input.slice(nextNonSpace);
      const nextIsCmd = /^\\([a-zA-Z]+)/.exec(rest);
      const nextIsOp = /^(?:<=|>=|!=|==|[=<>+\-*/^_\|])/.test(rest);
      const nextIsParenMath = /^[(\[]/.test(rest) && scanLooksMathParen(rest);
      const nextIsNumToken =
        /^\d+(?:[.,]\d+)?[a-zA-Z]?(?![a-zA-ZÀ-ỹ])/.test(rest) &&
        (justSawOpOrCmd || /^\d+(?:[.,]\d+)?[a-zA-Z]?\s*(?:<=|>=|!=|[=<>+\-*/^_\|\\])/.test(rest));
      const nextIsSingleVar =
        /^[a-zA-Z](?![a-zA-ZÀ-ỹ])/.test(rest) &&
        (justSawOpOrCmd || /^[a-zA-Z]['\^_=<>+\-*/\|\\]/.test(rest) || /^[a-zA-Z]\s*(?:<=|>=|!=|[=<>+\-*/^_\|\\]|\\in\b)/.test(rest));
      const nextIsKnownFunc = new RegExp(
        `^(?:${Array.from(KNOWN_TEXT_MATH_WORDS).join('|')})(?![a-zA-ZÀ-ỹ])`
      ).test(rest);
      const nextIsGeoPts =
        GEOMETRY_POINT_FOLLOW_CMDS.has(lastCmdName) && /^[A-Z]{1,4}(?![a-zA-ZÀ-ỹ])/.test(rest);

      if (
        (nextIsCmd && NAKED_MATH_COMMANDS.has(nextIsCmd[1])) ||
        nextIsOp ||
        nextIsParenMath ||
        nextIsNumToken ||
        nextIsSingleVar ||
        nextIsKnownFunc ||
        nextIsGeoPts
      ) {
        i = nextNonSpace;
        continue;
      }
      break;
    }

    break;
  }

  return lastMeaningfulEnd;
}

function scanLooksMathParen(str: string): boolean {
  const open = str[0];
  if (open !== '(' && open !== '[') return false;
  const grp = consumeIntervalOrBalancedGroup(str, 0, open, [')', ']']);
  if (!grp) return false;
  return isPlainMathBracketInner(grp.inner, false);
}

// Kéo lùi phần tiền tố toán học ngắn đứng ngay trước lệnh LaTeX (vd: "y = ", "f(x) = ", "x ")
function pullLeadingMathPrefix(textBuf: string): { keptText: string; prefix: string } {
  if (!textBuf) return { keptText: '', prefix: '' };
  // Không kéo từ sau ký tự tiếng Việt có dấu dính liền
  const match = textBuf.match(
    /(?:^|(?<=[\s,;:(\[]))((?:(?:[A-Z]{1,3}|[a-zA-Z]'*(?:\([^()\n]{1,12}\))?|\d+(?:[.,]\d+)?)\s*(?:<=|>=|!=|[=<>+\-*/])\s*)*(?:[A-Z]{1,3}\s+|[a-zA-Z]'*(?:\([^()\n]{1,12}\))?\s*|\d+(?:[.,]\d+)?\s*)?)$/
  );
  if (!match || !match[1]) {
    return { keptText: textBuf, prefix: '' };
  }
  const cand = match[1];
  const trimmedCand = cand.trim();
  if (!trimmedCand || VIETNAMESE_CHAR_RE.test(trimmedCand)) {
    return { keptText: textBuf, prefix: '' };
  }
  // Chỉ kéo nếu chứa phép toán/dấu '=' hoặc chỉ là biến 1 chữ cái / hàm / số / điểm viết hoa ngắn
  const tokens = trimmedCand
    .replace(/(<=|>=|!=|[=<>+\-*/])/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const allTokensValid = tokens.every(
    (t) =>
      /^\d+(?:[.,]\d+)?$/.test(t) ||
      /^[a-zA-Z]'*(?:\([^()]{1,12}\))?$/.test(t) ||
      /^[A-Z]{1,3}$/.test(t) ||
      KNOWN_TEXT_MATH_WORDS.has(t.toLowerCase())
  );
  if (!allTokensValid) {
    return { keptText: textBuf, prefix: '' };
  }
  return {
    keptText: textBuf.slice(0, textBuf.length - cand.length),
    prefix: cand,
  };
}

// Tự động chuyển đổi các ký hiệu Unicode toán học & toán tử ASCII sang cú pháp LaTeX trước khi tách công thức đứng trần
function preNormalizePlainSegmentForMath(rawPlain: string): string {
  if (!rawPlain) return '';
  let s = rawPlain;
  const supMap: Record<string, string> = {
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
    '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
    '⁺': '+', '⁻': '-', 'ⁿ': 'n', 'ⁱ': 'i',
  };
  const subMap: Record<string, string> = {
    '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
    '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
    '₊': '+', '₋': '-',
  };

  if (/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ₀₁₂₃₄₅₆₇₈₉₊₋√≤≥≠≈±∓×÷∞∈∉⊂⊆∪∩∅∀∃⇒⇔→←⊥∥△∠°ℝℕℤℚℂπαβγδΔθλμσφωΩ]|<=|>=|!=|<=>|=>|->/.test(s)) {
    s = s
      .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ]+/g, (seq) => `^{${seq.split('').map((c) => supMap[c] || c).join('')}}`)
      .replace(/[₀₁₂₃₄₅₆₇₈₉₊₋]+/g, (seq) => `_{${seq.split('').map((c) => subMap[c] || c).join('')}}`)
      .replace(/√\s*\(([^()]+)\)/g, '\\sqrt{$1}')
      .replace(/√\s*([a-zA-Z0-9]+)/g, '\\sqrt{$1}')
      .replace(/√/g, '\\sqrt')
      .replace(/(\d+)\s*°/g, '$1^\\circ')
      .replace(/<=|≥|>=|≤|≠|!=|<=>|⇔|⇒|=>|→|<->/g, (op) => {
        if (op === '<=' || op === '≤') return ' \\le ';
        if (op === '>=' || op === '≥') return ' \\ge ';
        if (op === '!=' || op === '≠') return ' \\neq ';
        if (op === '<=>' || op === '⇔') return ' \\iff ';
        if (op === '=>' || op === '⇒') return ' \\implies ';
        if (op === '→') return ' \\to ';
        return op;
      })
      .replace(/\s*(?:-->|->)\s*/g, ' \\to ');

    for (const [pat, rep] of UNICODE_IN_MATH_MAP) {
      s = s.replace(pat, ` ${rep.trim()} `);
    }
  }
  return s;
}

// Tách các công thức LaTeX hoặc biểu thức x^2, a_n, y = 2x + 1, (-\infty; 1) đứng trần trong đoạn văn bản thường
function splitNakedMathInPlainSegment(rawPlainText: string): Array<{ type: 'text' | 'inline'; content: string }> {
  const plainText = preNormalizePlainSegmentForMath(rawPlainText);
  if (!plainText) return [];
  const out: Array<{ type: 'text' | 'inline'; content: string }> = [];
  let textBuf = '';
  let i = 0;

  const flush = () => {
    if (textBuf) {
      out.push({ type: 'text', content: textBuf });
      textBuf = '';
    }
  };

  while (i < plainText.length) {
    // Trigger 1: \mathCmd
    if (plainText[i] === '\\') {
      const cmdMatch = plainText.slice(i).match(/^\\([a-zA-Z]+)/);
      if (cmdMatch && NAKED_MATH_COMMANDS.has(cmdMatch[1])) {
        const endIdx = scanForwardMathEnd(plainText, i);
        if (endIdx > i) {
          const { keptText, prefix } = pullLeadingMathPrefix(textBuf);
          textBuf = keptText;
          flush();
          const mathStr = (prefix + plainText.slice(i, endIdx)).trim();
          if (mathStr) {
            out.push({ type: 'inline', content: mathStr });
          }
          i = endIdx;
          continue;
        }
      }
      textBuf += plainText[i];
      i++;
      continue;
    }

    // Trigger 2: Biểu thức số mũ / chỉ số dưới đứng trần (vd: x^2 - 3x + 1 = 0, a_n = 2n, m^2)
    if (plainText[i] === '^' || plainText[i] === '_') {
      const beforeMatch = textBuf.match(/(?:^|(?<=[\s,;:(\[+\-*/=]))([a-zA-Z0-9\)\]]+)$/);
      const afterSlice = plainText.slice(i + 1);
      const validAfter =
        /^\s*(?:\{[^{}\n]+\}|\\[a-zA-Z]+|[+-]?[a-zA-Z0-9]+)/.test(afterSlice);

      if (beforeMatch && validAfter && !VIETNAMESE_CHAR_RE.test(beforeMatch[1])) {
        const base = beforeMatch[1];
        const baseLetters = base.replace(/[^a-zA-Z]/g, '');
        const validBase =
          baseLetters.length <= 2 ||
          KNOWN_TEXT_MATH_WORDS.has(baseLetters.toLowerCase()) ||
          /^[a-zA-Z]+\)$/.test(base);

        if (validBase) {
          const endIdx = scanForwardMathEnd(plainText, i);
          if (endIdx > i) {
            const withoutBase = textBuf.slice(0, textBuf.length - base.length);
            const { keptText, prefix } = pullLeadingMathPrefix(withoutBase);
            textBuf = keptText;
            flush();
            const mathStr = (prefix + base + plainText.slice(i, endIdx)).trim();
            if (mathStr) {
              out.push({ type: 'inline', content: mathStr });
            }
            i = endIdx;
            continue;
          }
        }
      }
    }

    // Trigger 3: Khoảng / đoạn / điểm tọa độ toán học đứng trần: (-\infty; 1), [0; +\infty), (1; 3], I(2; -1; 3)
    if (plainText[i] === '(' || plainText[i] === '[') {
      const grp = consumeIntervalOrBalancedGroup(plainText, i, plainText[i] as '(' | '[', [')', ']']);
      if (grp && isPlainMathBracketInner(grp.inner, true)) {
        const isBracketEnd = plainText[i] === '[' && grp.closeChar === ']';
        if (!isBracketEnd || /[;\\^_]/.test(grp.inner)) {
          const endIdx = Math.max(grp.end, scanForwardMathEnd(plainText, i));
          const { keptText, prefix } = pullLeadingMathPrefix(textBuf);
          textBuf = keptText;
          flush();
          const mathStr = (prefix + plainText.slice(i, endIdx)).trim();
          if (mathStr) {
            out.push({ type: 'inline', content: mathStr });
          }
          i = endIdx;
          continue;
        }
      }
    }

    // Trigger 4: Phương trình / bất đẳng thức đơn giản đứng trần (vd: y = 2x + 1, f'(x) > 0, m = 2)
    if (
      (i === 0 || /[\s,;:(\[]/.test(plainText[i - 1])) &&
      /[a-zA-Z0-9]/.test(plainText[i])
    ) {
      const relMatch = plainText
        .slice(i)
        .match(
          /^((?:(?:sin|cos|tan|cot|tg|cotg|log|ln|lg|exp|lim)\s*(?:\([^()\n]{1,24}\))?|[a-zA-Z]'*(?:\([^()\n]{1,18}\))?|[+-]?\d+(?:[.,]\d+)?[a-zA-Z]?)(?:\s*[+\-*/]\s*(?:(?:sin|cos|tan|cot|tg|cotg|log|ln|lg|exp)\s*(?:\([^()\n]{1,24}\))?|[a-zA-Z]'*(?:\([^()\n]{1,18}\))?|\d+(?:[.,]\d+)?[a-zA-Z]?))*)\s*(<=|>=|!=|==|[=<>])\s*([+-]?(?:\d|[a-zA-Z(\[\\]))/
        );
      if (relMatch && !VIETNAMESE_CHAR_RE.test(relMatch[0])) {
        const endIdx = scanForwardMathEnd(plainText, i);
        if (endIdx > i + relMatch[1].length) {
          const expr = plainText.slice(i, endIdx).trim();
          if (expr && !VIETNAMESE_CHAR_RE.test(expr)) {
            flush();
            out.push({ type: 'inline', content: expr });
            i = endIdx;
            continue;
          }
        }
      }
    }

    textBuf += plainText[i];
    i++;
  }

  flush();
  return out;
}

// Tách an toàn văn bản thường và các khối toán (hỗ trợ $...$, $$...$$, \(...\), \[...\], \begin{...}, \heva{...}, \hoac{...}, \textbf{...})
function tokenizeMixedMathAndText(input: string): MixedSegment[] {
  const segments: MixedSegment[] = [];
  let textBuf = '';
  let i = 0;

  type BraceContext = { isFormatTag: boolean; closeHtml?: string };
  const braceStack: BraceContext[] = [];

  const flushText = () => {
    if (textBuf) {
      segments.push({ type: 'text', content: textBuf });
      textBuf = '';
    }
  };

  while (i < input.length) {
    // 1. Backslash tokens outside math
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
      // \begin{tabular}{...}...\end{tabular} -> bảng thống kê / bảng giá trị / bảng biến thiên đơn giản
      const tabularMatch = input
        .slice(i)
        .match(/^\\begin\{tabular\}(?:\[[^\]]*\])?\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}([\s\S]*?)\\end\{tabular\}/i);
      if (tabularMatch) {
        flushText();
        segments.push({
          type: 'tabular',
          colsSpec: tabularMatch[1] || '',
          body: tabularMatch[2] || '',
        });
        i += tabularMatch[0].length;
        continue;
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

      // Định dạng văn bản LaTeX bên ngoài công thức: \textbf{...}, \textit{...}, \emph{...}, \underline{...}, \textrm{...}, \text{...}, \textcolor{color}{...}
      const colorCmdMatch = input.slice(i).match(/^\\textcolor(?:\[[^\]]*\])?\{[^}]*\}\s*\{/);
      if (colorCmdMatch) {
        flushText();
        braceStack.push({ isFormatTag: true, closeHtml: '' });
        i += colorCmdMatch[0].length;
        continue;
      }
      const fmtMatch = input.slice(i).match(/^\\(textbf|indam|textit|emph|underline|textrm|text|mbox)\s*\{/);
      if (fmtMatch) {
        const cmd = fmtMatch[1];
        flushText();
        if (cmd === 'textbf' || cmd === 'indam') {
          braceStack.push({ isFormatTag: true, closeHtml: '</strong>' });
          segments.push({ type: 'html', content: '<strong class="font-bold">' });
        } else if (cmd === 'textit' || cmd === 'emph') {
          braceStack.push({ isFormatTag: true, closeHtml: '</em>' });
          segments.push({ type: 'html', content: '<em class="italic">' });
        } else if (cmd === 'underline') {
          braceStack.push({ isFormatTag: true, closeHtml: '</span>' });
          segments.push({ type: 'html', content: '<span class="underline underline-offset-2">' });
        } else {
          braceStack.push({ isFormatTag: true, closeHtml: '' });
        }
        i += fmtMatch[0].length;
        continue;
      }

      // Ngắt dòng và khoảng trắng LaTeX ngoài công thức: \\, \newline, \quad, \qquad, \, \; \: \
      if (input[i + 1] === '\\') {
        textBuf += '\n';
        i += 2;
        continue;
      }
      if (input[i + 1] === ',' || input[i + 1] === ';' || input[i + 1] === ':' || input[i + 1] === ' ') {
        textBuf += ' ';
        i += 2;
        continue;
      }
      const spaceCmd = input.slice(i).match(/^\\(newline|quad|qquad)(?![a-zA-Z])/);
      if (spaceCmd) {
        textBuf += spaceCmd[1] === 'newline' ? '\n' : '  ';
        i += spaceCmd[0].length;
        continue;
      }

      // Escaped \$ \% \& \_ \# \{ \} in plain text
      if (input[i + 1] === '$' || input[i + 1] === '%' || input[i + 1] === '&' || input[i + 1] === '_' || input[i + 1] === '#' || input[i + 1] === '{' || input[i + 1] === '}') {
        textBuf += input[i + 1];
        i += 2;
        continue;
      }

      textBuf += input[i];
      i++;
      continue;
    }

    // Track braces for \textbf{...} etc. outside math
    if (input[i] === '{') {
      braceStack.push({ isFormatTag: false });
      textBuf += '{';
      i++;
      continue;
    }
    if (input[i] === '}') {
      const top = braceStack.pop();
      if (top?.isFormatTag) {
        flushText();
        if (top.closeHtml) {
          segments.push({ type: 'html', content: top.closeHtml });
        }
      } else {
        textBuf += '}';
      }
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
  while (braceStack.length > 0) {
    const top = braceStack.pop();
    if (top?.isFormatTag && top.closeHtml) {
      segments.push({ type: 'html', content: top.closeHtml });
    }
  }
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

function renderPlainNonLinkText(rawText: string): string {
  if (!rawText) return '';
  const cleaned = rawText
    .replace(/~/g, ' ')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/``/g, '“')
    .replace(/''/g, '”');
  return escapeHtml(cleaned).replace(/\r?\n/g, '<br />');
}

function splitUnescapedAmpersands(rowStr: string): string[] {
  const cells: string[] = [];
  let buf = '';
  for (let i = 0; i < rowStr.length; i++) {
    if (rowStr[i] === '&' && !isEscapedChar(rowStr, i)) {
      cells.push(buf);
      buf = '';
      continue;
    }
    buf += rowStr[i];
  }
  cells.push(buf);
  return cells;
}

function splitMarkdownTableRowOutsideMath(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return null;

  const pipePositions: number[] = [];
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\') {
      i++;
      continue;
    }
    if (trimmed[i] === '$') {
      if (trimmed[i + 1] === '$') {
        if (!inSingle) inDouble = !inDouble;
        i++;
        continue;
      }
      if (!inDouble) inSingle = !inSingle;
      continue;
    }
    if (trimmed[i] === '|' && !inSingle && !inDouble) {
      pipePositions.push(i);
    }
  }

  if (pipePositions.length < 2) return null;

  const rawCells: string[] = [];
  let prev = 0;
  for (const pos of pipePositions) {
    rawCells.push(trimmed.slice(prev, pos));
    prev = pos + 1;
  }
  rawCells.push(trimmed.slice(prev));

  if (trimmed.startsWith('|') && rawCells[0].trim() === '') rawCells.shift();
  if (trimmed.endsWith('|') && rawCells[rawCells.length - 1].trim() === '') rawCells.pop();

  if (rawCells.length < 2) return null;
  return rawCells.map((c) => c.trim());
}

function isMarkdownSeparatorRow(cells: string[]): boolean {
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function normalizeValueTablesAndTabularMath(input: string): string {
  if (!input) return input;

  // 1. Gỡ delimiter toán ($, $$, \[, \() bọc ngoài \begin{tabular}...\end{tabular} vì KaTeX không hỗ trợ tabular trong math mode
  let out = input
    .replace(/\$\$\s*(\\begin\{tabular\}[\s\S]*?\\end\{tabular\})\s*\$\$/gi, '$1')
    .replace(/\$\s*(\\begin\{tabular\}[\s\S]*?\\end\{tabular\})\s*\$/gi, '$1')
    .replace(/\\\[\s*(\\begin\{tabular\}[\s\S]*?\\end\{tabular\})\s*\\\]/gi, '$1')
    .replace(/\\\(\s*(\\begin\{tabular\}[\s\S]*?\\end\{tabular\})\s*\\\)/gi, '$1');

  // 2. Chuyển bảng Markdown / bảng giá trị dạng "| x | 0 | 1 |" (từ >= 2 dòng liên tiếp) sang \begin{tabular}
  if (!out.includes('|') || !out.includes('\n')) return out;

  const lines = out.split(/\r?\n/);
  const resultLines: string[] = [];
  let inLatexBlock = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (/\\begin\{(?:tabular|array|aligned|align\*?|cases|matrix|pmatrix|bmatrix)\}/.test(line)) {
      inLatexBlock = true;
    }
    if (inLatexBlock) {
      resultLines.push(line);
      if (/\\end\{(?:tabular|array|aligned|align\*?|cases|matrix|pmatrix|bmatrix)\}/.test(line)) {
        inLatexBlock = false;
      }
      i++;
      continue;
    }

    const firstRow = splitMarkdownTableRowOutsideMath(line);
    if (!firstRow) {
      resultLines.push(line);
      i++;
      continue;
    }

    // Gom các dòng bảng liên tiếp
    const parsedRows: Array<{ cells: string[]; isSep: boolean; rawLine: string }> = [
      { cells: firstRow, isSep: isMarkdownSeparatorRow(firstRow), rawLine: line },
    ];
    let j = i + 1;
    while (j < lines.length) {
      const nextCells = splitMarkdownTableRowOutsideMath(lines[j]);
      if (!nextCells) break;
      parsedRows.push({
        cells: nextCells,
        isSep: isMarkdownSeparatorRow(nextCells),
        rawLine: lines[j],
      });
      j++;
    }

    const dataRows = parsedRows.filter((r) => !r.isSep);
    const hasSep = parsedRows.some((r) => r.isSep);
    const colCounts = dataRows.map((r) => r.cells.length);
    const maxCols = colCounts.length > 0 ? Math.max(...colCounts) : 0;
    const minCols = colCounts.length > 0 ? Math.min(...colCounts) : 0;

    // Xác nhận đúng là bảng (hoặc có dòng phân cách ---|---, hoặc >= 2 hàng có cùng số cột >= 3 hoặc bọc |...|)
    const isLikelyTable =
      dataRows.length >= 2 &&
      maxCols >= 2 &&
      maxCols - minCols <= 1 &&
      (hasSep || maxCols >= 3 || parsedRows.every((r) => /^\s*\|.*\|\s*$/.test(r.rawLine)));

    if (!isLikelyTable) {
      for (const r of parsedRows) resultLines.push(r.rawLine);
      i = j;
      continue;
    }

    const colSpec = `|${Array(maxCols).fill('c').join('|')}|`;
    const bodyRows = dataRows.map((r) => {
      const padded = [...r.cells];
      while (padded.length < maxCols) padded.push('');
      return padded.map((cell) => cell.replace(/(?<!\\)&/g, '\\&')).join(' & ');
    });
    resultLines.push(`\\begin{tabular}{${colSpec}}\n\\hline\n${bodyRows.join(' \\\\ \\hline\n')} \\\\ \\hline\n\\end{tabular}`);
    i = j;
  }

  return resultLines.join('\n');
}

function renderTabularBlock(colsSpec: string, rawBody: string): string {
  const cleanAligns = colsSpec
    .replace(/[^lcr]/gi, '')
    .toLowerCase()
    .split('');

  const rowStrings = rawBody
    .replace(/\\(?:hline|toprule|midrule|bottomrule|cline\{[^}]*\})/gi, '')
    .split(/\\\\(?:\s*\[[^\]]*\])?/)
    .map((r) => r.trim())
    .filter((r) => r.length > 0);

  if (rowStrings.length === 0) return '';

  const rowsHtml = rowStrings
    .map((rowStr, rIdx) => {
      const cells = splitUnescapedAmpersands(rowStr);
      const cellsHtml = cells
        .map((cell, cIdx) => {
          const align = cleanAligns[cIdx] === 'l' ? 'text-left' : cleanAligns[cIdx] === 'r' ? 'text-right' : 'text-center';
          const tag = rIdx === 0 ? 'th' : 'td';
          const cellClass =
            rIdx === 0
              ? `border border-slate-300 bg-slate-100/90 px-3 py-1.5 font-semibold text-slate-800 ${align}`
              : `border border-slate-300 bg-white px-3 py-1.5 text-slate-800 ${align}`;
          const renderedCell = renderMixedMathAndText(cell.trim().replace(/\\&/g, '&'), false);
          return `<${tag} class="${cellClass}">${renderedCell}</${tag}>`;
        })
        .join('');
      return `<tr>${cellsHtml}</tr>`;
    })
    .join('');

  return `<div class="my-2 overflow-x-auto"><table class="border-collapse border border-slate-300 text-xs sm:text-sm rounded-lg overflow-hidden mx-auto">${rowsHtml}</table></div>`;
}

// Render an toàn hỗn hợp văn bản tiếng Việt và công thức toán học KaTeX
export function renderMixedMathAndText(rawInput: string, defaultBlock: boolean = false): string {
  if (!rawInput) return '';

  // 1. Chuẩn hóa font Unicode tiếng Việt (NFC), tách tabular khỏi $...$, quy đổi bảng giá trị Markdown và đóng dấu $ lẻ
  const preprocessed = normalizeValueTablesAndTabularMath(rawInput.normalize('NFC').trim());
  const normalized = autoCloseMissingDollarDelimiters(preprocessed);

  // 2. Nếu là công thức thuần LaTeX không bọc delimiter (vd: \frac{a}{b}, f'(x) = 3x^2 - 6x)
  if (isPureLatexFormula(normalized)) {
    return renderKatexFormula(normalized, defaultBlock);
  }

  // 3. Tách các đoạn toán học và văn bản thường bằng bộ tách cân bằng
  const segments = tokenizeMixedMathAndText(normalized);

  // Nếu toàn bộ chuỗi chỉ là 1 khối toán duy nhất (vd: $x^2+1$ hoặc $$x^2+1$$), tôn trọng prop defaultBlock
  if (segments.length === 1 && (segments[0].type === 'inline' || segments[0].type === 'display')) {
    const isDisplay = segments[0].type === 'display' || defaultBlock;
    return renderKatexFormula(segments[0].content, isDisplay);
  }

  let resultHtml = '';
  for (const seg of segments) {
    if (seg.type === 'html') {
      resultHtml += seg.content;
    } else if (seg.type === 'tabular') {
      resultHtml += renderTabularBlock(seg.colsSpec, seg.body);
    } else if (seg.type === 'display') {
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
            // Nhận diện tự động công thức LaTeX / x^2 đứng trần trong văn bản thường
            const subSegs = splitNakedMathInPlainSegment(lSeg.text);
            for (const sub of subSegs) {
              if (sub.type === 'inline') {
                segmentHtml += renderKatexFormula(sub.content, false);
              } else {
                segmentHtml += renderPlainNonLinkText(sub.content);
              }
            }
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

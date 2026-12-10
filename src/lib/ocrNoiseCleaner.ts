/**
 * Bộ lọc làm sạch ký tự rác (Noise Cleaner) và chuẩn hóa sang định dạng LaTeX cho kết quả quét OCR
 * Tối ưu hóa cho tài liệu toán THPT Việt Nam (sách giáo khoa, ảnh chụp bài thi, viết tay, PDF scan)
 * Giúp tăng độ chính xác tuyệt đối khi bóc tách đề bài và tạo đề thi tự động.
 */

export interface OcrCleanResult {
  cleanedText: string;
  latexFormula: string;
  removedNoiseCount: number;
  detectedArtifacts: string[];
  suggestedPrompt: string;
  extractedOptions?: { key: 'A' | 'B' | 'C' | 'D'; text: string }[];
  detectedCorrectAnswer?: 'A' | 'B' | 'C' | 'D' | string;
}

const VIET_CHAR_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

const STRUCTURAL_TEX_COMMANDS = new Set([
  'begin',
  'end',
  'choice',
  'choiceTF',
  'choiceTFt',
  'choicetf',
  'shortans',
  'dapso',
  'loigiai',
  'huongdan',
  'itemch',
  'True',
  'False',
  'TrueTF',
  'FalseTF',
  'section',
  'subsection',
  'textbf',
  'indam',
  'textit',
  'emph',
  'underline',
  'textrm',
  'text',
  'mbox',
  'item',
  'task',
  'immini',
  'imminiLT',
  'haicot',
  'motcot',
  'bacot',
  'boncot',
  'includegraphics',
  'documentclass',
  'usepackage',
  'noindent',
  'newpage',
  'clearpage',
  'hfill',
  'vfill',
  'vspace',
  'hspace',
]);

const AUTO_WRAP_MATH_COMMANDS = new Set([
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
  'goc',
  'cung',
  'widearc',
  'overset',
  'underset',
  'binom',
  'tbinom',
  'dbinom',
  'mathbb',
  'sin',
  'cos',
  'tan',
  'cot',
  'tg',
  'cotg',
  'arcsin',
  'arccos',
  'arctan',
  'arctg',
  'log',
  'ln',
  'lg',
  'exp',
  'le',
  'leq',
  'leqslant',
  'ge',
  'geq',
  'geqslant',
  'neq',
  'approx',
  'equiv',
  'pm',
  'mp',
  'times',
  'div',
  'cdot',
  'infty',
  'in',
  'notin',
  'subset',
  'subseteq',
  'cup',
  'cap',
  'emptyset',
  'forall',
  'exists',
  'to',
  'rightarrow',
  'leftarrow',
  'Rightarrow',
  'Leftrightarrow',
  'implies',
  'iff',
  'perp',
  'parallel',
  'angle',
  'triangle',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'Delta',
  'theta',
  'lambda',
  'mu',
  'pi',
  'sigma',
  'varphi',
  'phi',
  'omega',
  'Omega',
  'R',
  'N',
  'Z',
  'Q',
  'C',
  'heva',
  'hoac',
]);

const KNOWN_TEXT_MATH_WORDS = new Set([
  'sin',
  'cos',
  'tan',
  'cot',
  'tg',
  'cotg',
  'arcsin',
  'arccos',
  'arctan',
  'arctg',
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
  'mod',
  'dx',
  'dy',
  'dt',
  'dz',
  'du',
  'dv',
]);

function isEscapedAt(str: string, idx: number): boolean {
  let slashes = 0;
  let k = idx - 1;
  while (k >= 0 && str[k] === '\\') {
    slashes++;
    k--;
  }
  return slashes % 2 === 1;
}

function consumeBalanced(str: string, start: number, openCh: '{' | '[' | '(', closeCh: '}' | ']' | ')'): number {
  if (str[start] !== openCh) return start;
  let depth = 1;
  let i = start + 1;
  while (i < str.length && depth > 0) {
    if (str[i] === openCh && !isEscapedAt(str, i)) depth++;
    else if (str[i] === closeCh && !isEscapedAt(str, i)) depth--;
    i++;
  }
  return depth === 0 ? i : start;
}

/**
 * Tách văn bản thành các phần đã nằm trong vùng toán ($...$, $$...$$, \(...\), \[...\]) và phần văn bản ngoài,
 * giúp chỉ biến đổi phần ngoài mà không làm hỏng công thức LaTeX có sẵn.
 */
function mapOutsideMathSegments(input: string, transformOutside: (plain: string) => string): string {
  if (!input) return '';
  let out = '';
  let buf = '';
  let i = 0;

  const flush = () => {
    if (buf) {
      out += transformOutside(buf);
      buf = '';
    }
  };

  while (i < input.length) {
    if (input[i] === '%') {
      const isNumericPercent =
        i > 0 &&
        /\d/.test(input[i - 1]) &&
        !/^%(?:\[|%|-|=|\\)/.test(input.slice(i));
      if (!isNumericPercent) {
        flush();
        const eol = input.indexOf('\n', i);
        const endPos = eol === -1 ? input.length : eol;
        out += input.slice(i, endPos);
        i = endPos;
        continue;
      }
    }

    if (input[i] === '\\') {
      if (input[i + 1] === '[') {
        const end = input.indexOf('\\]', i + 2);
        if (end !== -1) {
          flush();
          out += input.slice(i, end + 2);
          i = end + 2;
          continue;
        }
      }
      if (input[i + 1] === '(') {
        const end = input.indexOf('\\)', i + 2);
        if (end !== -1) {
          flush();
          out += input.slice(i, end + 2);
          i = end + 2;
          continue;
        }
      }
      // Giữ nguyên khối TikZ nếu có
      const tikzMatch = input.slice(i).match(/^\\begin\{(tikzpicture|asy)\}[\s\S]*?\\end\{\1\}/i);
      if (tikzMatch) {
        flush();
        out += tikzMatch[0];
        i += tikzMatch[0].length;
        continue;
      }
      buf += input.slice(i, i + 2);
      i += 2;
      continue;
    }

    if (input[i] === '$' && input[i + 1] === '$') {
      let k = i + 2;
      let found = -1;
      while (k < input.length - 1) {
        if (input[k] === '\\') {
          k += 2;
          continue;
        }
        if (input[k] === '$' && input[k + 1] === '$') {
          found = k;
          break;
        }
        k++;
      }
      if (found !== -1) {
        flush();
        out += input.slice(i, found + 2);
        i = found + 2;
        continue;
      }
    }

    if (input[i] === '$') {
      let k = i + 1;
      let found = -1;
      while (k < input.length) {
        if (input[k] === '\\') {
          if (/^\\(?:end|begin)\{(?:ex|bt|vd|cau|cauhoi|baitap|itemchoice|tasks|enumerate)\}|^\\(?:sub)?section/.test(input.slice(k))) {
            break;
          }
          k += 2;
          continue;
        }
        if (input[k] === '\n' && /^\n[ \t]*\n/.test(input.slice(k))) {
          break;
        }
        if (input[k] === '$') {
          found = k;
          break;
        }
        k++;
      }
      if (found !== -1) {
        flush();
        out += input.slice(i, found + 1);
        i = found + 1;
        continue;
      }
    }

    buf += input[i];
    i++;
  }

  flush();
  return out;
}

const SUPERSCRIPT_CHAR_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
  'ⁿ': 'n',
  'ⁱ': 'i',
};

const SUBSCRIPT_CHAR_MAP: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '₊': '+',
  '₋': '-',
};

function convertUnicodeMathSymbolsToLatex(segment: string): string {
  let s = segment;

  // Chuyển nhóm chỉ số trên Unicode (vd: x²³, xⁿ, cm³) -> x^{23}, x^{n}
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ]+/g, (seq) => {
    const mapped = seq
      .split('')
      .map((ch) => SUPERSCRIPT_CHAR_MAP[ch] || ch)
      .join('');
    return `^{${mapped}}`;
  });

  // Chuyển nhóm chỉ số dưới Unicode (vd: u₁, x₁₂) -> u_{1}, x_{12}
  s = s.replace(/[₀₁₂₃₄₅₆₇₈₉₊₋]+/g, (seq) => {
    const mapped = seq
      .split('')
      .map((ch) => SUBSCRIPT_CHAR_MAP[ch] || ch)
      .join('');
    return `_{${mapped}}`;
  });

  // Căn thức Unicode: √(x+1), √x, √12
  s = s
    .replace(/√\s*\(([^()]+)\)/g, '\\sqrt{$1}')
    .replace(/√\s*([a-zA-Z0-9]+)/g, '\\sqrt{$1}')
    .replace(/√/g, '\\sqrt');

  // Ký hiệu toán học, quan hệ, tập hợp, Hy Lạp Unicode
  const replacements: Array<[RegExp, string]> = [
    [/≤/g, ' \\le '],
    [/≥/g, ' \\ge '],
    [/≠/g, ' \\neq '],
    [/≈/g, ' \\approx '],
    [/±/g, ' \\pm '],
    [/∓/g, ' \\mp '],
    [/×/g, ' \\times '],
    [/÷/g, ' \\div '],
    [/∞/g, ' \\infty '],
    [/∈/g, ' \\in '],
    [/∉/g, ' \\notin '],
    [/⊂/g, ' \\subset '],
    [/⊆/g, ' \\subseteq '],
    [/∪/g, ' \\cup '],
    [/∩/g, ' \\cap '],
    [/∅/g, ' \\emptyset '],
    [/∀/g, ' \\forall '],
    [/∃/g, ' \\exists '],
    [/⇒/g, ' \\implies '],
    [/⇔/g, ' \\iff '],
    [/→/g, ' \\to '],
    [/←/g, ' \\leftarrow '],
    [/∫/g, ' \\int '],
    [/∑/g, ' \\sum '],
    [/∏/g, ' \\prod '],
    [/⊥/g, ' \\perp '],
    [/∥/g, ' \\parallel '],
    [/△/g, ' \\triangle '],
    [/∠/g, ' \\angle '],
    [/(\d+)\s*°/g, '$1^\\circ'],
    [/°/g, '^\\circ'],
    [/ℝ/g, '\\mathbb{R}'],
    [/ℕ/g, '\\mathbb{N}'],
    [/ℤ/g, '\\mathbb{Z}'],
    [/ℚ/g, '\\mathbb{Q}'],
    [/ℂ/g, '\\mathbb{C}'],
    [/π/g, '\\pi'],
    [/α/g, '\\alpha'],
    [/β/g, '\\beta'],
    [/γ/g, '\\gamma'],
    [/δ/g, '\\delta'],
    [/Δ/g, '\\Delta'],
    [/θ/g, '\\theta'],
    [/λ/g, '\\lambda'],
    [/μ/g, '\\mu'],
    [/σ/g, '\\sigma'],
    [/φ/g, '\\varphi'],
    [/ω/g, '\\omega'],
    [/Ω/g, '\\Omega'],
  ];

  for (const [pat, rep] of replacements) {
    s = s.replace(pat, rep);
  }

  return s;
}

const METADATA_SKIP_TEX_COMMANDS = new Set([
  'documentclass',
  'usepackage',
  'section',
  'subsection',
  'subsubsection',
  'shortans',
  'dapso',
  'includegraphics',
  'pagestyle',
  'thispagestyle',
  'geometry',
]);

function consumeBalancedAnyBracket(
  str: string,
  start: number,
  openCh: '{' | '[' | '(',
  closeCandidates: string[]
): { end: number; inner: string; closeCh: string } | null {
  if (str[start] !== openCh) return null;
  let depth = 1;
  let i = start + 1;
  while (i < str.length && depth > 0) {
    const ch = str[i];
    if (!isEscapedAt(str, i)) {
      if (ch === '\n' || ch === '\r' || ch === '$') return null;
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') {
        depth--;
        if (depth === 0) {
          if (closeCandidates.includes(ch)) {
            return { end: i + 1, inner: str.slice(start + 1, i), closeCh: ch };
          }
          return null;
        }
      }
    }
    i++;
  }
  return null;
}

function isMathBracketContent(inner: string, requireMathSignal: boolean): boolean {
  if (!inner.trim()) return false;
  if (VIET_CHAR_RE.test(inner)) return false;
  if (/^\s*(?:Đúng|Sai|True|False|A|B|C|D|a|b|c|d)\s*$/i.test(inner)) return false;
  if (/^\s*\d[A-Z]\d[YHKVG]\d(?:-\d+)?\s*$/i.test(inner)) return false; // ex_test IDs like 2D1H1-2
  const proseWords = inner
    .replace(/\\[a-zA-Z]+/g, ' ')
    .split(/[^a-zA-Z]+/)
    .filter((w) => w.length >= 3 && !KNOWN_TEXT_MATH_WORDS.has(w.toLowerCase()) && !/^[A-Z]{2,4}$/.test(w));
  if (proseWords.length > 0) return false;
  if (!requireMathSignal) return true;
  return (
    /\\[a-zA-Z]+|[\^_=<>]|<=|>=|!=/.test(inner) ||
    (/;/.test(inner) && /[0-9a-zA-Z\\]/.test(inner))
  );
}

function scanMathExpressionEnd(str: string, start: number): number {
  let i = start;
  let lastEnd = start;
  let lastCmd = '';
  let justSawOpOrCmd = false;

  const skipWs = (idx: number) => {
    while (idx < str.length && (str[idx] === ' ' || str[idx] === '\t')) idx++;
    return idx;
  };

  while (i < str.length) {
    const ch = str[i];
    if (ch === '\n' || ch === '\r' || ch === '$') break;
    if (VIET_CHAR_RE.test(ch)) break;

    if (ch === '\\') {
      const m = str.slice(i).match(/^\\([a-zA-Z]+)/);
      if (m) {
        const cmd = m[1];
        if (STRUCTURAL_TEX_COMMANDS.has(cmd) || !AUTO_WRAP_MATH_COMMANDS.has(cmd)) {
          break;
        }
        lastCmd = cmd;
        i += m[0].length;
        let hasArg = false;
        let progressed = true;
        while (progressed) {
          progressed = false;
          const s = skipWs(i);
          if (str[s] === '[') {
            const n = consumeBalanced(str, s, '[', ']');
            if (n > s) {
              i = n;
              hasArg = true;
              progressed = true;
              continue;
            }
          }
          if (str[s] === '{') {
            const n = consumeBalanced(str, s, '{', '}');
            if (n > s) {
              i = n;
              hasArg = true;
              progressed = true;
              continue;
            }
          }
        }
        lastEnd = i;
        justSawOpOrCmd =
          !hasArg ||
          /^(?:sin|cos|tan|cot|tg|cotg|arcsin|arccos|arctan|arctg|log|ln|lg|exp|lim|int|sum|prod|dint|dlim|dsum|dprod|sqrt|triangle|angle|in|notin|subset|subseteq|cup|cap|to|rightarrow|leftarrow|Rightarrow|Leftrightarrow|implies|iff|le|leq|leqslant|ge|geq|geqslant|neq|approx|equiv|pm|mp|times|div|cdot|perp|parallel)$/.test(
            cmd
          );
        continue;
      }
      if (/^\\[,;:!{}\\|]/.test(str.slice(i))) {
        i += 2;
        lastEnd = i;
        continue;
      }
      break;
    }

    if (ch === '^' || ch === '_') {
      const k = skipWs(i + 1);
      if (k >= str.length) break;
      if (str[k] === '{') {
        const n = consumeBalanced(str, k, '{', '}');
        if (n > k) {
          i = n;
          lastEnd = i;
          justSawOpOrCmd = false;
          continue;
        }
        break;
      }
      if (str[k] === '\\') {
        const m = str.slice(k).match(/^\\[a-zA-Z]+/);
        if (m) {
          i = k + m[0].length;
          lastEnd = i;
          justSawOpOrCmd = false;
          continue;
        }
      }
      const tm = str.slice(k).match(/^[+-]?[a-zA-Z0-9]+/);
      if (tm) {
        i = k + tm[0].length;
        lastEnd = i;
        justSawOpOrCmd = false;
        continue;
      }
      break;
    }

    if (ch === '(' || ch === '[') {
      const grp = consumeBalancedAnyBracket(str, i, ch, [')', ']']);
      if (grp && isMathBracketContent(grp.inner, false)) {
        // Không ăn dấu ] nếu đây là câu văn kết thúc trích dẫn, trừ khi có dấu hiệu toán học rõ (;) hoặc \cmd
        const isHalfOpen = (ch === '(' && grp.closeCh === ']') || (ch === '[' && grp.closeCh === ')');
        if (!isHalfOpen || /[;\\]|infty/.test(grp.inner)) {
          i = grp.end;
          lastEnd = i;
          lastCmd = '';
          justSawOpOrCmd = false;
          continue;
        }
      }
      break;
    }

    if (ch === "'" || ch === '|') {
      i++;
      lastEnd = i;
      justSawOpOrCmd = false;
      continue;
    }

    const opM = str.slice(i).match(/^(?:<=|>=|!=|==|[=<>+\-*/])/);
    if (opM) {
      i += opM[0].length;
      lastCmd = '';
      justSawOpOrCmd = true;
      continue;
    }

    const numM = str.slice(i).match(/^\d+(?:[.,]\d+)?/);
    if (numM) {
      i += numM[0].length;
      lastEnd = i;
      lastCmd = '';
      justSawOpOrCmd = false;
      continue;
    }

    if (/[a-zA-Z]/.test(ch)) {
      const wm = str.slice(i).match(/^[a-zA-Z]+/);
      if (wm) {
        const w = wm[0];
        if (KNOWN_TEXT_MATH_WORDS.has(w)) {
          i += w.length;
          lastEnd = i;
          lastCmd = w;
          justSawOpOrCmd = true;
          continue;
        }
        if (
          /^[A-Z]{2,4}$/.test(w) &&
          (lastCmd === 'triangle' ||
            lastCmd === 'angle' ||
            lastCmd === 'widehat' ||
            lastCmd === 'vec' ||
            lastCmd === 'overrightarrow' ||
            /^\s*(?:\\perp|\\parallel|=|<|>|\^|_)/.test(str.slice(i + w.length)))
        ) {
          i += w.length;
          lastEnd = i;
          lastCmd = '';
          justSawOpOrCmd = false;
          continue;
        }
        if (w.length === 1) {
          i += 1;
          lastEnd = i;
          lastCmd = '';
          justSawOpOrCmd = false;
          continue;
        }
        break;
      }
    }

    if (ch === ' ' || ch === '\t') {
      const next = skipWs(i);
      if (next >= str.length || str[next] === '\n' || str[next] === '\r' || str[next] === '$') break;
      const rest = str.slice(next);
      const nextCmd = rest.match(/^\\([a-zA-Z]+)/);
      const nextOp = /^(?:<=|>=|!=|==|[=<>+\-*/^_\|])/.test(rest);
      const nextParen =
        (rest[0] === '(' || rest[0] === '[') &&
        (() => {
          const grp = consumeBalancedAnyBracket(rest, 0, rest[0] as '(' | '[', [')', ']']);
          return Boolean(grp && isMathBracketContent(grp.inner, false));
        })();
      const nextNum =
        /^\d+(?:[.,]\d+)?[a-zA-Z]?(?![a-zA-ZÀ-ỹ])/.test(rest) &&
        (justSawOpOrCmd || /^\d+(?:[.,]\d+)?[a-zA-Z]?\s*(?:<=|>=|!=|[=<>+\-*/^_\|\\])/.test(rest));
      const nextSingleVar =
        /^[a-zA-Z](?![a-zA-ZÀ-ỹ])/.test(rest) &&
        (justSawOpOrCmd || /^[a-zA-Z]['\^_=<>+\-*/\|\\]/.test(rest) || /^[a-zA-Z]\s*(?:<=|>=|!=|[=<>+\-*/^_\|\\]|\\in\b)/.test(rest));
      const nextFunc = /^(?:sin|cos|tan|cot|tg|cotg|log|ln|lg|exp|lim|max|min|dx|dy|dt|dz)(?![a-zA-ZÀ-ỹ])/.test(rest);
      const nextGeo =
        (lastCmd === 'triangle' || lastCmd === 'angle' || lastCmd === 'widehat' || lastCmd === 'vec' || lastCmd === 'overrightarrow') &&
        /^[A-Z]{1,4}(?![a-zA-ZÀ-ỹ])/.test(rest);

      if (
        (nextCmd && AUTO_WRAP_MATH_COMMANDS.has(nextCmd[1]) && !STRUCTURAL_TEX_COMMANDS.has(nextCmd[1])) ||
        nextOp ||
        nextParen ||
        nextNum ||
        nextSingleVar ||
        nextFunc ||
        nextGeo
      ) {
        i = next;
        continue;
      }
      break;
    }

    break;
  }

  return lastEnd;
}

function pullPrefixFromBuffer(out: string): { trimmedOut: string; prefix: string } {
  const prefixMatch = out.match(
    /(?:^|(?<=[\s,;:(\[{]))((?:[a-zA-Z]'*(?:\([^()\n]{1,12}\))?|\d+(?:[.,]\d+)?)\s*(?:<=|>=|!=|[=<>+\-*/])?\s*)$/
  );
  if (!prefixMatch || !prefixMatch[1]) {
    return { trimmedOut: out, prefix: '' };
  }
  const cand = prefixMatch[1];
  const words = cand
    .replace(/(<=|>=|!=|[=<>+\-*/])/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const validPrefix =
    !VIET_CHAR_RE.test(cand) &&
    words.every(
      (w) =>
        /^\d+(?:[.,]\d+)?$/.test(w) ||
        /^[a-zA-Z]'*(?:\([^()]{1,12}\))?$/.test(w) ||
        KNOWN_TEXT_MATH_WORDS.has(w.toLowerCase())
    );
  if (!validPrefix) {
    return { trimmedOut: out, prefix: '' };
  }
  return {
    trimmedOut: out.slice(0, out.length - cand.length),
    prefix: cand,
  };
}

/**
 * Tự động bọc các biểu thức LaTeX đứng trần (vd: \frac{x+1}{2} = \sqrt{3}, x^{2} - 4 = 0, y = 2x + 1, (-\infty; 1))
 * vào cặp $...$ bằng quét cân bằng (không bao giờ cắt đứt $\frac${1}{2} và bỏ qua vùng đã có $...$).
 */
function autoWrapNakedMathOutsideDelimiters(plain: string): string {
  if (!plain) return '';
  let out = '';
  let i = 0;

  while (i < plain.length) {
    // Bỏ qua URL
    if (/^(?:https?:\/\/|www\.)/i.test(plain.slice(i))) {
      const urlEnd = plain.slice(i).search(/\s|$/) + i;
      const sliceEnd = urlEnd > i ? urlEnd : plain.length;
      out += plain.slice(i, sliceEnd);
      i = sliceEnd;
      continue;
    }

    // Gặp lệnh cấu trúc LaTeX (\begin{ex}, \choice, \section*, \shortans, ...): không tự ý bọc $
    if (plain[i] === '\\') {
      const cmdM = plain.slice(i).match(/^\\([a-zA-Z]+)\*?/);
      if (cmdM) {
        const cmd = cmdM[1];
        if (cmd === 'begin' || cmd === 'end') {
          const envTag = plain.slice(i).match(/^\\(?:begin|end)\{[^}]+\}(?:\[[^\]]*\])?/);
          if (envTag) {
            // Riêng \begin{cases}...\end{cases} bọc bằng $...$ nếu đứng trần
            if (cmd === 'begin' && /^\\begin\{(cases|pmatrix|bmatrix|matrix|aligned)\}/.test(envTag[0])) {
              const envName = envTag[0].match(/\{([^}]+)\}/)?.[1];
              const endTag = `\\end{${envName}}`;
              const endPos = plain.indexOf(endTag, i + envTag[0].length);
              if (endPos !== -1) {
                const block = plain.slice(i, endPos + endTag.length);
                out += `$${block}$`;
                i = endPos + endTag.length;
                continue;
              }
            }
            out += envTag[0];
            i += envTag[0].length;
            continue;
          }
        }
        if (METADATA_SKIP_TEX_COMMANDS.has(cmd)) {
          let k = i + cmdM[0].length;
          while (k < plain.length) {
            let ks = k;
            while (ks < plain.length && (plain[ks] === ' ' || plain[ks] === '\t')) ks++;
            if (plain[ks] === '[') {
              const n = consumeBalanced(plain, ks, '[', ']');
              if (n > ks) {
                k = n;
                continue;
              }
            }
            if (plain[ks] === '{') {
              const n = consumeBalanced(plain, ks, '{', '}');
              if (n > ks) {
                k = n;
                continue;
              }
            }
            break;
          }
          out += plain.slice(i, k);
          i = k;
          continue;
        }
        if (STRUCTURAL_TEX_COMMANDS.has(cmd)) {
          out += cmdM[0];
          i += cmdM[0].length;
          continue;
        }
        if (AUTO_WRAP_MATH_COMMANDS.has(cmd)) {
          const end = scanMathExpressionEnd(plain, i);
          if (end > i) {
            const { trimmedOut, prefix } = pullPrefixFromBuffer(out);
            out = trimmedOut;
            const expr = (prefix + plain.slice(i, end)).replace(/[ \t]{2,}/g, ' ').trim();
            out += `$${expr}$`;
            i = end;
            continue;
          }
        }
      }
    }

    // Trigger 2: Số mũ / chỉ số dưới đứng trần: x^{2}, x^2, a_n
    if (plain[i] === '^' || plain[i] === '_') {
      const baseM = out.match(/(?:^|(?<=[\s,;:(\[{+\-*/=]))([a-zA-Z0-9\)\]]+)$/);
      const validAfter = /^\s*(?:\{[^{}\n]+\}|\\[a-zA-Z]+|[+-]?[a-zA-Z0-9]+)/.test(plain.slice(i + 1));
      if (baseM && validAfter && !VIET_CHAR_RE.test(baseM[1])) {
        const base = baseM[1];
        const letters = base.replace(/[^a-zA-Z]/g, '');
        if (letters.length <= 2 || KNOWN_TEXT_MATH_WORDS.has(letters.toLowerCase()) || /^[a-zA-Z]+\)$/.test(base)) {
          const end = scanMathExpressionEnd(plain, i);
          if (end > i) {
            out = out.slice(0, out.length - base.length);
            const { trimmedOut, prefix } = pullPrefixFromBuffer(out);
            out = trimmedOut;
            const expr = (prefix + base + plain.slice(i, end)).replace(/[ \t]{2,}/g, ' ').trim();
            out += `$${expr}$`;
            i = end;
            continue;
          }
        }
      }
    }

    // Trigger 3: Khoảng/đoạn/tọa độ toán học đứng trần (vd: (-\infty; 1), [0; +\infty), (1; 3], I(2; -1; 3))
    if (plain[i] === '(' || plain[i] === '[') {
      const grp = consumeBalancedAnyBracket(plain, i, plain[i] as '(' | '[', [')', ']']);
      if (grp && isMathBracketContent(grp.inner, true)) {
        const isBracketEnd = plain[i] === '[' && grp.closeCh === ']';
        // Không nhầm trích dẫn đề bài đầu \begin{ex}[Chuyên Lam Sơn] hoặc nhãn [A]
        if (!isBracketEnd || /[;\\^_]/.test(grp.inner)) {
          const end = Math.max(grp.end, scanMathExpressionEnd(plain, i));
          const { trimmedOut, prefix } = pullPrefixFromBuffer(out);
          out = trimmedOut;
          const expr = (prefix + plain.slice(i, end)).replace(/[ \t]{2,}/g, ' ').trim();
          out += `$${expr}$`;
          i = end;
          continue;
        }
      }
    }

    // Trigger 4: Phương trình / bất đẳng thức / biểu thức hàm đại số đứng trần không có '\' hay '^' (vd: y = 2x + 1, f'(x) > 0, x <= 3, m = 2)
    if (
      (i === 0 || /[\s,;:(\[{]/.test(plain[i - 1])) &&
      /[a-zA-Z0-9]/.test(plain[i])
    ) {
      const relEqM = plain
        .slice(i)
        .match(
          /^((?:(?:sin|cos|tan|cot|tg|cotg|log|ln|lg|exp|lim)\s*(?:\([^()\n]{1,24}\))?|[a-zA-Z]'*(?:\([^()\n]{1,18}\))?|[+-]?\d+(?:[.,]\d+)?[a-zA-Z]?)(?:\s*[+\-*/]\s*(?:(?:sin|cos|tan|cot|tg|cotg|log|ln|lg|exp)\s*(?:\([^()\n]{1,24}\))?|[a-zA-Z]'*(?:\([^()\n]{1,18}\))?|\d+(?:[.,]\d+)?[a-zA-Z]?))*)\s*(<=|>=|!=|==|[=<>])\s*([+-]?(?:\d|[a-zA-Z(\[\\]))/
        );
      if (relEqM && !VIET_CHAR_RE.test(relEqM[0])) {
        const end = scanMathExpressionEnd(plain, i);
        if (end > i + relEqM[1].length) {
          const expr = plain.slice(i, end).replace(/[ \t]{2,}/g, ' ').trim();
          if (!VIET_CHAR_RE.test(expr)) {
            out += `$${expr}$`;
            i = end;
            continue;
          }
        }
      }
    }

    out += plain[i];
    i++;
  }

  return out;
}

/**
 * 1. Làm sạch ký tự rác, watermark, đốm mực và lỗi font từ văn bản OCR thô
 */
export function cleanOcrNoise(raw: string): { text: string; noiseCount: number; artifacts: string[] } {
  if (!raw) return { text: '', noiseCount: 0, artifacts: [] };

  const artifacts: string[] = [];
  let noiseCount = 0;

  // 1. Chuẩn hóa font Unicode dựng sẵn NFC
  let cleaned = raw.normalize('NFC');

  // 2. Loại bỏ các ký tự vô hình, zero-width, non-breaking space, ký tự điều khiển
  const beforeInvisibleLen = cleaned.length;
  cleaned = cleaned
    .replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u00AD]/g, '') // Zero-width spaces & soft hyphens
    .replace(/\u00A0/g, ' ') // Non-breaking space
    .replace(/\uFFFD/g, '') // Replacement character (lỗi font)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ''); // Ký tự điều khiển ASCII
  if (cleaned.length < beforeInvisibleLen) {
    const diff = beforeInvisibleLen - cleaned.length;
    noiseCount += diff;
    artifacts.push(`${diff} ký tự ẩn / zero-width space`);
  }

  // 3. Chuẩn hóa các dấu nháy và gạch nối đặc thù của OCR
  cleaned = cleaned
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[“”„‟«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—−]/g, '-');

  // 4. Loại bỏ các dòng tiêu đề rác của trang đề thi PDF/Scan (Header/Footer & Page Numbers noise)
  const headerFooterPatterns = [
    /^[ \t]*(?:Trang|Page)\s*\d+(?:\s*(?:\/|of|trên)\s*\d+)?[ \t]*$/gim, // Trang 1/4, Page 2 of 5
    /^[ \t]*[-–—]\s*\d+\s*[-–—][ \t]*$/gm, // - 1 -, — 2 —
    /^[ \t]*\d{1,2}\s*\/\s*\d{1,2}[ \t]*$/gm, // 1/4, 2/4 (số trang lẻ ở mép giấy)
    /^[ \t]*Mã\s+đề(?:\s+thi)?\s*[:\.]?\s*\w+[ \t]*$/gim,
    /^[ \t]*Họ,?\s*tên\s+thí\s+sinh\s*[:\.]?.*$/gim,
    /^[ \t]*Số\s+báo\s+danh\s*[:\.]?.*$/gim,
    /^[ \t]*Thời\s+gian\s+làm\s+bài\s*[:\.]?.*$/gim,
    /^[ \t]*\(?(?:Đề\s+thi\s+gồm\s+có|Đề\s+thi\s+có)\s+\d+\s+trang\)?.*$/gim,
    /^[ \t]*Thí\s+sinh\s+không\s+được\s+sử\s+dụng\s+tài\s+liệu.*$/gim,
    /^[ \t]*Cán\s+bộ\s+coi\s+thi\s+không\s+giải\s+thích\s+gì\s+thêm.*$/gim,
    /^[ \t]*(?:Chữ\s+ký|Giám\s+thị\s+\d).*$/gim,
    /^[ \t]*(?:BỘ|SỞ)\s+(?:GIÁO\s+DỤC\s+VÀ\s+ĐÀO\s+TẠO|GD\s*&\s*ĐT).*$/gim,
    /^[ \t]*KỲ\s+THI\s+(?:TỐT\s+NGHIỆP|THỬ|CHỌN|KHẢO\s+SÁT).*$/gim,
    /^[ \t]*(?:BẢN\s+QUYỀN|PHOTOCOPY|ĐỀ\s+DỰ\s+BỊ|LƯU\s+HÀNH\s+NỘI\s+BỘ|DO\s+NOT\s+COPY).*$/gim,
    /^[ \t]*(?:https?:\/\/|www\.|file:\/\/)[^\s]+[ \t]*$/gim, // URL footer tự động chèn khi in PDF
    /^[ \t]*\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?[ \t]*$/gm, // Dấu mốc thời gian in PDF
    /^[ \t]*(?:-{3,}|—{3,}|\*{3,})\s*(?:HẾT|HET)\s*(?:-{3,}|—{3,}|\*{3,})[ \t]*$/gim,
    /^[ \t]*\|\s*\d{1,2}\s*\|[ \t]*$/gm, // Đánh số lề trang scan
  ];

  headerFooterPatterns.forEach((p) => {
    const matches = cleaned.match(p);
    if (matches) {
      noiseCount += matches.length;
      artifacts.push(`Đầu/chân trang PDF: "${matches[0].trim().slice(0, 32)}..."`);
      cleaned = cleaned.replace(p, '');
    }
  });

  // 5. Loại bỏ đốm mực và ký tự rác quang học (speckles, watermarks) - giữ nguyên "\\" trong LaTeX
  const specklesPattern = /^[ \t]*[~^|_•§©®™]+[ \t]*$/gm;
  const specklesMatches = cleaned.match(specklesPattern);
  if (specklesMatches) {
    noiseCount += specklesMatches.length;
    artifacts.push(`${specklesMatches.length} đốm ký tự rác quang học`);
    cleaned = cleaned.replace(specklesPattern, '');
  }

  // 6. Chuẩn hóa khoảng trắng dư thừa
  cleaned = cleaned
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text: cleaned, noiseCount, artifacts };
}

/**
 * 2. Chuyển đổi các biểu thức toán dạng text OCR / Unicode sang cú pháp LaTeX chuẩn
 */
export function convertOcrToStandardLatex(text: string): string {
  if (!text) return '';

  // Chỉ biến đổi các vùng văn bản nằm ngoài $...$ / $$...$$ / \(...\) / \[...\] để không phá công thức đã chuẩn
  const converted = mapOutsideMathSegments(text, (plain) => {
    let s = plain;

    // Chuẩn hóa tiền tố câu ở đầu đoạn: "câu 1.", "Câu 1:"
    s = s.replace(/^(?:câu|bài|question)\s*(\d+)[\.:\s\-]+/im, 'Câu $1: ');

    // 0. Ký hiệu toán học & chỉ số Unicode (≤, ≥, ≠, ∞, ℝ, x², √...)
    s = convertUnicodeMathSymbolsToLatex(s);

    // 1. Phép toán quan hệ & toán tử logic dạng ASCII
    s = s
      .replace(/<=\s*/g, ' \\le ')
      .replace(/>=\s*/g, ' \\ge ')
      .replace(/!=\s*|<>/g, ' \\neq ')
      .replace(/\+\s*-\s*|\+-\s*/g, ' \\pm ')
      .replace(/\s*(?:->|-->)\s*/g, ' \\to ')
      .replace(/\s*=>\s*/g, ' \\implies ')
      .replace(/\s*<=>\s*/g, ' \\iff ');

    // 2. Ký hiệu hình học không gian THPT
    s = s
      .replace(/(?<![a-zA-ZÀ-ỹ])(?:vecto|vectơ|vec)\s+([A-Z]{2,3})(?![a-zA-ZÀ-ỹ])/gi, ' \\overrightarrow{$1} ')
      .replace(/(?<![a-zA-ZÀ-ỹ])(?:vecto|vectơ|vec)\s+([a-zA-Z])(?![a-zA-ZÀ-ỹ])/gi, ' \\vec{$1} ')
      .replace(/\s*\/\/\s*/g, ' \\parallel ')
      .replace(/\s*_\+_\s*|\s*_\|_\s*/g, ' \\perp ')
      .replace(/(?<![a-zA-ZÀ-ỹ])tam\s+giác\s+([A-Z]{3})(?![a-zA-ZÀ-ỹ])/gi, ' \\triangle $1 ')
      .replace(/(?<![a-zA-ZÀ-ỹ])góc\s+([A-Z]{3})(?![a-zA-ZÀ-ỹ])/gi, ' \\widehat{$1} ')
      .replace(/(\d+)\s*(?:độ)(?![a-zA-ZÀ-ỹ])/gi, '$1^\\circ');

    // 3. Ký hiệu giải tích & đại số THPT (chỉ thay cụm tiếng Việt rõ ràng)
    s = s
      .replace(/(?<![a-zA-ZÀ-ỹ])(?:vo cung|vô cùng|vô cực)(?![a-zA-ZÀ-ỹ])/gi, ' \\infty ')
      .replace(/(?<![a-zA-ZÀ-ỹ])(?:không thuộc|ko thuoc)(?![a-zA-ZÀ-ỹ])/gi, ' \\notin ')
      .replace(/(?<![a-zA-ZÀ-ỹ])(?:căn bậc hai của|căn của|can bac hai cua)\s*\(([^()]+)\)/gi, ' \\sqrt{$1} ')
      .replace(/(?<![a-zA-ZÀ-ỹ])(?:căn bậc hai của|căn của|can bac hai cua)\s*([a-zA-Z0-9\\]+)/gi, ' \\sqrt{$1} ')
      .replace(/(?<![a-zA-ZÀ-ỹ])(?:căn|sqrt)\s*\(([^()]+)\)/gi, ' \\sqrt{$1} ');

    // 4. Số mũ toán học OCR rời rạc (CHỈ áp dụng cho biến toán x,y,z,t,n,m,u,v hoặc dấu ), tuyệt đối không đụng "Câu 2", "Phần 2")
    s = s
      .replace(/(?<![a-zA-ZÀ-ỹ])([xyztmnuv\)])\s+([2-9])(?=\s*(?:[,.\+\-\*\/=]|$))/g, '$1^{$2}')
      .replace(/(?<![a-zA-ZÀ-ỹ])([a-zA-Z\)])\s*\^\s*([0-9a-zA-Z]+)/g, '$1^{$2}');

    // 5. Tích phân dạng text: "tích phân từ a đến b của f(x) dx"
    s = s.replace(
      /\btích\s+phân\s+từ\s+([a-zA-Z0-9\-\+\^\\]+)\s+đến\s+([a-zA-Z0-9\-\+\^\\]+)\s+của\s+([\s\S]+?)\s*d([xyzut])/gi,
      ' \\int_{$1}^{$2} $3 \\, \\mathrm{d}$4 '
    );

    // 6. Hệ phương trình OCR dùng dấu { đầu dòng (KHÔNG chạm vào \cmd{...}, {\\True ...} hoặc {A})
    s = s.replace(/(?<![\\a-zA-Z0-9\^_\}\]])\{\s*([^}{]*?(?:\n|;)[^}{]*?)(?:\}|$)/g, (match, inner) => {
      if (!/[=<>]/.test(inner)) return match;
      const lines = inner
        .split(/[\n;]+/)
        .map((l: string) => l.trim())
        .filter(Boolean);
      if (lines.length >= 2) {
        return `\\begin{cases} ${lines.join(' \\\\ ')} \\end{cases}`;
      }
      return match;
    });

    // 7. Tự động bao bọc các công thức LaTeX đứng trần bằng bộ quét cân bằng ngoặc nhọn
    s = autoWrapNakedMathOutsideDelimiters(s);

    return s;
  });

  // Khử khoảng trắng thừa quanh dấu $ nếu có
  return converted
    .replace(/\$\$\$/g, '$')
    .replace(/\$\s*\$/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Chuẩn hóa nhanh mã nguồn LaTeX của đề thi (dùng trong ô nhập LaTeX của giáo viên):
 * Giữ nguyên cấu trúc \begin{ex}, \choice, \choiceTF, \shortans, \loigiai, \section* và $...$,
 * đồng thời sửa các ký hiệu Unicode (≤, ≥, ℝ, x², √...), toán tử ASCII (<=, >=, !=, =>, <=>, ->) và tự bọc các công thức đứng trần.
 */
export function normalizeLatexExamSource(rawSource: string): string {
  if (!rawSource) return '';
  const baseCleaned = rawSource
    .normalize('NFC')
    .replace(/[\u200B-\u200F\uFEFF\u00AD\u202A-\u202E\u2060]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[“”„‟«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—−]/g, '-');

  return mapOutsideMathSegments(baseCleaned, (plain) => {
    let s = convertUnicodeMathSymbolsToLatex(plain);
    // Chuẩn hóa an toàn các toán tử ASCII sang LaTeX chuẩn trước khi tự bọc $...$
    s = s
      .replace(/\s*<=\s*/g, ' \\le ')
      .replace(/\s*>=\s*/g, ' \\ge ')
      .replace(/\s*!=\s*/g, ' \\neq ')
      .replace(/\s*<=>\s*/g, ' \\iff ')
      .replace(/\s*=>\s*/g, ' \\implies ')
      .replace(/\s*(?:-->|->)\s*/g, ' \\to ');
    s = autoWrapNakedMathOutsideDelimiters(s);
    return s;
  }).trim();
}

/**
 * 3. Trích xuất phương án trắc nghiệm A, B, C, D từ bài toán OCR đã làm sạch
 */
export function extractOptionsFromOcr(text: string): {
  prompt: string;
  options?: { key: 'A' | 'B' | 'C' | 'D'; text: string }[];
  correctAnswer?: 'A' | 'B' | 'C' | 'D';
} {
  const parts = text.split(/(?=(?:^|\s{2,}|\n|\t)\s*(?:[A-D]\s*[\.\:\)]|\([A-D]\)|\[[A-D]\]))/);

  if (parts.length >= 5) {
    const prompt = parts[0].trim();
    const options: { key: 'A' | 'B' | 'C' | 'D'; text: string }[] = [];
    let correct: 'A' | 'B' | 'C' | 'D' = 'A';

    for (let i = 1; i < parts.length; i++) {
      const p = parts[i].trim();
      const match = p.match(/^(?:([A-D])\s*[\.\:\)]|\(([A-D])\)|\[([A-D])\])\s*([\s\S]*)$/i);
      if (match) {
        const key = (match[1] || match[2] || match[3]).toUpperCase() as 'A' | 'B' | 'C' | 'D';
        let optText = match[4].trim();

        // Kiểm tra xem phương án có ký hiệu đúng không
        if (optText.includes('(Đúng)') || optText.includes('[Đúng]') || optText.includes('\\True') || optText.includes('*')) {
          correct = key;
          optText = optText.replace(/\((?:Đúng|Sai)\)|\[(?:Đúng|Sai)\]|\\True|\*/gi, '').trim();
        }

        options.push({ key, text: optText || `Phương án ${key}` });
      }
    }

    if (options.length >= 4) {
      return {
        prompt,
        options: options.slice(0, 4),
        correctAnswer: correct,
      };
    }
  }

  return { prompt: text.trim() };
}

/**
 * 4. Hàm điều phối chính: Làm sạch Noise OCR và chuẩn hóa sang định dạng LaTeX hoàn chỉnh
 */
export function cleanOcrTextAndConvertToLatex(rawInput: string): OcrCleanResult {
  if (!rawInput) {
    return {
      cleanedText: '',
      latexFormula: '',
      removedNoiseCount: 0,
      detectedArtifacts: [],
      suggestedPrompt: '',
    };
  }

  // Bước 1: Khử sạch noise và artifacts
  const { text: noiseCleaned, noiseCount, artifacts } = cleanOcrNoise(rawInput);

  // Bước 2: Chuyển đổi ký hiệu toán sang LaTeX chuẩn
  const latexNormalized = convertOcrToStandardLatex(noiseCleaned);

  // Bước 3: Trích xuất phương án A, B, C, D nếu có
  const { prompt, options, correctAnswer } = extractOptionsFromOcr(latexNormalized);

  // Trích xuất công thức toán học chính (nếu có)
  const mathFormulaMatch = latexNormalized.match(/\$([^$\n\r]{3,})\$/);
  const latexFormula = mathFormulaMatch ? mathFormulaMatch[1].trim() : '';

  return {
    cleanedText: latexNormalized,
    latexFormula,
    removedNoiseCount: noiseCount,
    detectedArtifacts: artifacts,
    suggestedPrompt: prompt || latexNormalized,
    extractedOptions: options,
    detectedCorrectAnswer: correctAnswer,
  };
}

/**
 * 5. Loại bỏ ký tự nhiễu thường gặp trong PDF (header/footer, số trang, mã đề) và chuẩn hóa OCR
 */
export function cleanPdfNoiseAndOcr(raw: string): OcrCleanResult {
  return cleanOcrTextAndConvertToLatex(raw);
}

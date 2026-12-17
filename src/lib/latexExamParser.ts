/**
 * Bộ giải mã & bóc tách đề thi toán học từ mã nguồn LaTeX hoặc văn bản chuẩn Bộ GD&ĐT 2025
 * Hỗ trợ nhận diện thông minh câu đầu đề, tiêu đề kỳ thi, lời dẫn chung, đoạn trích dẫn (citations)
 * và phân loại chính xác 3 phần chuẩn BGD, sửa triệt để lỗi phông chữ và quét sai câu hỏi.
 */

import { ExamGrade, Question, normalizeExamGrade } from '../types/math';
import { extractMcqOptionsFromText, extractTfStatementsFromText } from './questionTextExtractor';

// Chỉ gỡ cặp ngoặc nhọn bọc ngoài khi toàn bộ chuỗi nằm trọn trong đúng 1 cặp { ... } dư thừa
export function unwrapBalancedOuterBraces(input: string): string {
  let content = input.trim();
  while (content.startsWith('{') && content.endsWith('}')) {
    let depth = 0;
    let wrapsEntireString = true;
    for (let idx = 0; idx < content.length; idx++) {
      const ch = content[idx];
      if (ch === '\\') {
        idx++;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0 && idx < content.length - 1) {
          wrapsEntireString = false;
          break;
        }
      }
    }
    if (!wrapsEntireString || depth !== 0) break;
    content = content.slice(1, -1).trim();
  }
  return content;
}

// Trích xuất các khối ngoặc nhọn { ... } lồng nhau cùng vị trí kết thúc sau khối cuối cùng
export function extractBalancedBracesWithEnd(
  text: string,
  startIndex: number,
  maxGroups: number = 4
): { groups: string[]; endIndex: number } {
  const groups: string[] = [];
  let i = startIndex;

  // Bỏ qua tên lệnh ban đầu và các tham số tùy chọn [...], (...) hoặc *
  while (i < text.length && text[i] !== '{') {
    if (text[i] === '[') {
      let optDepth = 1;
      i++;
      while (i < text.length && optDepth > 0) {
        if (text[i] === '[' && (i === 0 || text[i - 1] !== '\\')) optDepth++;
        else if (text[i] === ']' && (i === 0 || text[i - 1] !== '\\')) optDepth--;
        i++;
      }
    } else if (text[i] === '(') {
      let parenDepth = 1;
      i++;
      while (i < text.length && parenDepth > 0) {
        if (text[i] === '(' && (i === 0 || text[i - 1] !== '\\')) parenDepth++;
        else if (text[i] === ')' && (i === 0 || text[i - 1] !== '\\')) parenDepth--;
        i++;
      }
    } else if (/^\\(?:True|true|TrueTF|dung)(?![a-zA-Z])/.test(text.slice(i))) {
      // Giữ lại \True đứng ngay trước dấu { đầu tiên
      break;
    } else if (/^\\(?:loigiai|huongdan|shortans|dapso|end\{)/.test(text.slice(i))) {
      return { groups, endIndex: startIndex };
    } else {
      i++;
    }
  }

  let endIndex = startIndex;
  let pendingTrueFlag = false;
  let pendingFalseFlag = false;

  while (i < text.length && groups.length < maxGroups) {
    // Dừng lại nếu đã chạm tới phần lời giải hoặc kết thúc câu
    if (/^\\(?:loigiai|huongdan|shortans|dapso|end\{)/.test(text.slice(i))) {
      break;
    }

    // Ghi nhận \True / \False đặt ngay trước dấu ngoặc nhọn { ... }
    const trueOutside = text.slice(i).match(/^\\(?:True|true|TrueTF|dung)(?![a-zA-Z])/);
    if (trueOutside) {
      pendingTrueFlag = true;
      i += trueOutside[0].length;
      continue;
    }
    const falseOutside = text.slice(i).match(/^\\(?:False|false|FalseTF|sai)(?![a-zA-Z])/);
    if (falseOutside) {
      pendingFalseFlag = true;
      i += falseOutside[0].length;
      continue;
    }

    if (text[i] === '{') {
      let depth = 1;
      const start = i + 1;
      i++;
      while (i < text.length && depth > 0) {
        if (text[i] === '{') {
          let slashCount = 0;
          let k = i - 1;
          while (k >= start && text[k] === '\\') {
            slashCount++;
            k--;
          }
          if (slashCount % 2 === 0) depth++;
        } else if (text[i] === '}') {
          let slashCount = 0;
          let k = i - 1;
          while (k >= start && text[k] === '\\') {
            slashCount++;
            k--;
          }
          if (slashCount % 2 === 0) depth--;
        }
        i++;
      }
      if (depth === 0) {
        let content = unwrapBalancedOuterBraces(text.slice(start, i - 1));
        if (pendingTrueFlag && !/\\True(?![a-zA-Z])/i.test(content)) {
          content = content ? `\\True ${content}` : '\\True';
        } else if (pendingFalseFlag && !/\\False(?![a-zA-Z])/i.test(content)) {
          content = content ? `\\False ${content}` : '\\False';
        }
        pendingTrueFlag = false;
        pendingFalseFlag = false;
        groups.push(content);
        endIndex = i;
      }
    } else {
      i++;
    }
  }
  return { groups, endIndex };
}

// Trích xuất các khối ngoặc nhọn { ... } lồng nhau cho công thức LaTeX (bỏ qua tham số tùy chọn [...])
export function extractBalancedBraces(text: string, startIndex: number, maxGroups: number = 4): string[] {
  return extractBalancedBracesWithEnd(text, startIndex, maxGroups).groups;
}

// Trích xuất và gỡ macro có 2 đối số ngoặc nhọn cân bằng (vd: \immini{nội dung}{hình vẽ})
function unwrapTwoArgMacros(input: string, macroNames: string[]): string {
  if (!input) return '';
  const regex = new RegExp(`\\\\(?:${macroNames.join('|')})(?![a-zA-Z])\\*?`, 'g');
  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  const readBalancedGroupAt = (str: string, startPos: number): { content: string; endPos: number } | null => {
    let i = startPos;
    while (i < str.length && /\s/.test(str[i])) i++;
    if (str[i] === '[') {
      let optD = 1;
      i++;
      while (i < str.length && optD > 0) {
        if (str[i] === '[' && str[i - 1] !== '\\') optD++;
        else if (str[i] === ']' && str[i - 1] !== '\\') optD--;
        i++;
      }
      while (i < str.length && /\s/.test(str[i])) i++;
    }
    if (str[i] !== '{') return null;
    let depth = 1;
    const start = i + 1;
    i++;
    while (i < str.length && depth > 0) {
      if (str[i] === '{') {
        let s = 0, k = i - 1;
        while (k >= start && str[k] === '\\') { s++; k--; }
        if (s % 2 === 0) depth++;
      } else if (str[i] === '}') {
        let s = 0, k = i - 1;
        while (k >= start && str[k] === '\\') { s++; k--; }
        if (s % 2 === 0) depth--;
      }
      i++;
    }
    if (depth !== 0) return null;
    return { content: str.slice(start, i - 1).trim(), endPos: i };
  };

  while ((m = regex.exec(input)) !== null) {
    const first = readBalancedGroupAt(input, m.index + m[0].length);
    if (!first) continue;
    const second = readBalancedGroupAt(input, first.endPos);
    if (!second) {
      out += input.slice(lastIdx, m.index) + first.content;
      lastIdx = first.endPos;
      regex.lastIndex = first.endPos;
      continue;
    }
    const merged = second.content ? `${first.content}\n${second.content}` : first.content;
    out += input.slice(lastIdx, m.index) + merged;
    lastIdx = second.endPos;
    regex.lastIndex = second.endPos;
  }

  out += input.slice(lastIdx);
  return out;
}

// Thay thế macro 1 đối số ngoặc nhọn cân bằng
function replaceBalancedSingleMacro(
  input: string,
  macroNames: string[],
  replacer: (inner: string) => string
): string {
  if (!input) return '';
  const regex = new RegExp(`\\\\(?:${macroNames.join('|')})(?![a-zA-Z])\\*?`, 'g');
  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(input)) !== null) {
    let i = m.index + m[0].length;
    while (i < input.length && /\s/.test(input[i])) i++;
    if (input[i] !== '{') continue;
    let depth = 1;
    const start = i + 1;
    i++;
    while (i < input.length && depth > 0) {
      if (input[i] === '{') {
        let s = 0, k = i - 1;
        while (k >= start && input[k] === '\\') { s++; k--; }
        if (s % 2 === 0) depth++;
      } else if (input[i] === '}') {
        let s = 0, k = i - 1;
        while (k >= start && input[k] === '\\') { s++; k--; }
        if (s % 2 === 0) depth--;
      }
      i++;
    }
    if (depth === 0) {
      out += input.slice(lastIdx, m.index) + replacer(input.slice(start, i - 1));
      lastIdx = i;
      regex.lastIndex = i;
    }
  }
  out += input.slice(lastIdx);
  return out;
}

// Xóa sạch các lệnh khai báo preamble có ngoặc lồng nhau nhiều cấp (vd: \newcommand{\f}[2]{...{...}...})
function stripPreambleCommandsBalanced(input: string, macroNames: string[]): string {
  if (!input) return '';
  const regex = new RegExp(`\\\\(?:${macroNames.join('|')})(?![a-zA-Z])\\*?`, 'g');
  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  const consumeBracketOpt = (str: string, pos: number): number => {
    let i = pos;
    while (i < str.length && /\s/.test(str[i])) i++;
    if (str[i] !== '[') return pos;
    let d = 1;
    i++;
    while (i < str.length && d > 0) {
      if (str[i] === '[' && str[i - 1] !== '\\') d++;
      else if (str[i] === ']' && str[i - 1] !== '\\') d--;
      i++;
    }
    return d === 0 ? i : pos;
  };

  const consumeBraceGroup = (str: string, pos: number): number | null => {
    let i = pos;
    while (i < str.length && /\s/.test(str[i])) i++;
    if (str[i] !== '{') return null;
    let d = 1;
    const start = i + 1;
    i++;
    while (i < str.length && d > 0) {
      if (str[i] === '{') {
        let s = 0, k = i - 1;
        while (k >= start && str[k] === '\\') { s++; k--; }
        if (s % 2 === 0) d++;
      } else if (str[i] === '}') {
        let s = 0, k = i - 1;
        while (k >= start && str[k] === '\\') { s++; k--; }
        if (s % 2 === 0) d--;
      }
      i++;
    }
    return d === 0 ? i : null;
  };

  while ((m = regex.exec(input)) !== null) {
    let cur = m.index + m[0].length;
    // Bỏ qua token tên lệnh dạng \def\mycmd hoặc \newcommand\mycmd
    while (cur < input.length && /\s/.test(input[cur])) cur++;
    if (input[cur] === '\\') {
      cur++;
      while (cur < input.length && /[a-zA-Z@]/.test(input[cur])) cur++;
    }
    // Tiêu thụ tối đa 2 cặp [...] và 3 cặp {...}
    for (let k = 0; k < 2; k++) cur = consumeBracketOpt(input, cur);
    let consumedAnyBrace = false;
    for (let k = 0; k < 3; k++) {
      const nextOpt = consumeBracketOpt(input, cur);
      const nextBrace = consumeBraceGroup(input, nextOpt);
      if (nextBrace !== null) {
        cur = nextBrace;
        consumedAnyBrace = true;
      } else {
        break;
      }
    }
    if (consumedAnyBrace) {
      out += input.slice(lastIdx, m.index);
      lastIdx = cur;
      regex.lastIndex = cur;
    }
  }

  out += input.slice(lastIdx);
  return out;
}

/**
 * Trích xuất siêu dữ liệu (Tên đề, Khối lớp, Thời gian làm bài) từ câu đầu đề/phần mở đầu của đề thi
 */
export function extractExamMetadataFromHeader(raw: string): {
  detectedTitle?: string;
  detectedGrade?: 10 | 11 | 12;
  detectedDuration?: number;
} {
  const result: {
    detectedTitle?: string;
    detectedGrade?: 10 | 11 | 12;
    detectedDuration?: number;
  } = {};

  if (!raw) return result;

  // Chỉ quét phần đầu đề (trước câu hỏi đầu tiên / phần thi đầu tiên) để không bốc nhầm trích dẫn nguồn ở từng câu
  const firstQuestionBoundary = raw.search(
    /\\begin\{(?:ex|bt|vd|cau|cauhoi|baitap|exercise|question|problem|quiz)\}|\\section\*?\{[^}]*PHẦN\s+[IVX\d]+|(?:^|\n)\s*(?:PHẦN\s+[IVX\d]+|\\cau(?![a-zA-Z])|Câu\s*1\b)/i
  );
  const headerSlice = (
    firstQuestionBoundary > 0 ? raw.slice(0, firstQuestionBoundary) : raw.slice(0, 1800)
  ).slice(0, 2200);

  // 1. Nhận diện thời gian làm bài: e.g. "Thời gian làm bài: 90 phút" hoặc "Thời gian: 50 phút"
  const timeMatch = headerSlice.match(/thời\s+gian(?:\s+làm\s+bài)?\s*[:\.]?\s*(\d{2,3})\s*phút/i);
  if (timeMatch) {
    const mins = parseInt(timeMatch[1], 10);
    if (mins >= 15 && mins <= 180) {
      result.detectedDuration = mins;
    }
  }

  // 2. Nhận diện khối lớp: "Lớp 12", "Lớp 11", "Lớp 10", "Khối 12", "THPT"
  const gradeMatch = headerSlice.match(/(?:Lớp|Khối)\s*(10|11|12)/i);
  if (gradeMatch) {
    result.detectedGrade = parseInt(gradeMatch[1], 10) as 10 | 11 | 12;
  } else if (/tốt\s+nghiệp\s+thpt|kỳ\s+thi\s+thpt|chương\s+trình\s+12/i.test(headerSlice)) {
    result.detectedGrade = 12;
  }

  const sanitizeTitleCandidate = (candidate: string): string =>
    candidate
      .replace(/\\(?:textbf|textit|textrm|textsf|underline|emph|Large|LARGE|huge|Huge|bfseries|scshape|centering)\b/g, ' ')
      .replace(/\\\\/g, ' ')
      .replace(/^\s*%\s*/g, '')
      .replace(/[{}\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  // 3a. Ưu tiên nhận diện lệnh LaTeX \title{...} với ngoặc nhọn cân bằng
  const titleCmdMatch = headerSlice.match(/\\title(?![a-zA-Z])\s*\{/);
  if (titleCmdMatch && titleCmdMatch.index !== undefined) {
    const braceIdx = headerSlice.indexOf('{', titleCmdMatch.index);
    const extracted = extractBalancedBraces(headerSlice, braceIdx, 1);
    if (extracted.length > 0) {
      const cleanT = sanitizeTitleCandidate(extracted[0]);
      if (cleanT.length >= 4 && cleanT.length <= 120) {
        result.detectedTitle = cleanT;
        return result;
      }
    }
  }

  // 3b. Nhận diện tiêu đề đề thi hoặc tên trường/sở trích dẫn ở phần đầu đề:
  const titlePatterns = [
    /(?:ĐỀ\s+THI\s+THỬ|ĐỀ\s+THAM\s+KHẢO|ĐỀ\s+CHÍNH\s+THỨC|ĐỀ\s+KHẢO\s+SÁT|ĐỀ\s+KIỂM\s+TRA|ĐỀ\s+ÔN\s+TẬP|KỲ\s+THI)[^\n\r]+/i,
    /TRƯỜNG\s+THPT[^\n\r]+/i,
    /SỞ\s+GIÁO\s+DỤC\s+VÀ\s+ĐÀO\s+TẠO[^\n\r]+/i,
  ];
  for (const pat of titlePatterns) {
    const tm = headerSlice.match(pat);
    if (tm) {
      const cleanT = sanitizeTitleCandidate(tm[0]);
      if (cleanT.length >= 8 && cleanT.length <= 120) {
        result.detectedTitle = cleanT;
        break;
      }
    }
  }

  return result;
}

// Làm sạch và chuẩn hóa font Unicode, xóa lỗi ký tự đặc biệt của Word/PDF/TCVN3, TikZ và các dòng tiêu đề rác
export function cleanRawLatexText(raw: string): string {
  if (!raw) return '';

  // 1. Chuẩn hóa font Unicode dựng sẵn (NFC) tránh lỗi phông chữ tiếng Việt
  let cleaned = raw.normalize('NFC');

  // 2. Thay thế các ký tự gõ lỗi phông, ký tự điều khiển ẩn và dấu nháy đặc thù
  cleaned = cleaned
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u200B\uFEFF\u200E\u200F\u00AD]/g, '') // Zero-width spaces & soft hyphens
    .replace(/\u00A0/g, ' ') // Non-breaking space
    .replace(/\uFFFD/g, '') // Replacement character
    .replace(/[“”„‟«»]/g, '"')
    .replace(/[‘’`]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/−/g, '-');

  // 3. Nếu có \begin{document} ... \end{document}, chỉ lấy nội dung bên trong tài liệu
  const docMatch = cleaned.match(/\\begin\{document\}([\s\S]*?)(?:\\end\{document\}|$)/i);
  if (docMatch && docMatch[1]) {
    cleaned = docMatch[1];
  } else {
    // Xóa bỏ an toàn các lệnh tiền xử lý preamble có ngoặc lồng nhau
    cleaned = stripPreambleCommandsBalanced(cleaned, [
      'documentclass',
      'usepackage',
      'pagestyle',
      'thispagestyle',
      'geometry',
      'setcounter',
      'newcounter',
      'newtheorem',
      'newcommand',
      'renewcommand',
      'providecommand',
      'DeclareMathOperator',
      'hypersetup',
      'setlength',
      'addtolength',
    ]);
    cleaned = cleaned.replace(/^\\def\\[^\n\r]*$/gm, '');
  }

  // 4. Khử các khối đồ thị TikZ, Asymptote, hình vẽ để tránh KaTeX bị vỡ hoặc in hàng chục dòng mã tọa độ
  cleaned = cleaned
    .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/gi, '\n[Hình vẽ đồ thị / hình học]\n')
    .replace(/\\begin\{asy\}[\s\S]*?\\end\{asy\}/gi, '\n[Hình vẽ minh họa]\n')
    .replace(/\\includegraphics(?:\s*\[[^\]]*\])?\{[^\}]*\}/gi, '\n[Hình ảnh minh họa]\n');

  // 4b. Gỡ khung bố cục 2 cột \immini{đề bài}{hình vẽ} và \imminiLT của gói ex_test
  cleaned = unwrapTwoArgMacros(cleaned, ['immini', 'imminiLT', 'imminiTH']);

  // 5. Khử các môi trường căn dòng và chia cột văn bản thuần LaTeX (bảo toàn khoảng trắng ngăn cách phương án)
  cleaned = cleaned
    .replace(/\\begin\{center\}/gi, '\n')
    .replace(/\\end\{center\}/gi, '\n')
    .replace(/\\begin\{flushleft\}/gi, '\n')
    .replace(/\\end\{flushleft\}/gi, '\n')
    .replace(/\\begin\{flushright\}/gi, '\n')
    .replace(/\\end\{flushright\}/gi, '\n')
    .replace(/\\begin\{multicols\}\{\d+\}/gi, '\n')
    .replace(/\\end\{multicols\}/gi, '\n')
    .replace(/\\begin\{minipage\}(?:\s*\[[^\]]*\])?\{[^\}]*\}/gi, '\n')
    .replace(/\\end\{minipage\}/gi, '\n')
    .replace(/\\(?:par|newline)\b/gi, '\n')
    .replace(/\\(?:noindent|centering|vfill|newpage|clearpage|hrulefill|dotfill|allowbreak|break|smallskip|medskip|bigskip|motcot|haicot|bacot|boncot)\b/gi, ' ')
    .replace(/\\(?:hfill|quad|qquad)(?![a-zA-Z])/gi, '  ')
    .replace(/\\(?:vspace|hspace)\*?\{[^\}]*\}/gi, '  ');

  // 6. Chuẩn hóa các macro toán học & cấu trúc thường gặp của giáo viên Việt Nam
  cleaned = cleaned
    .replace(/\\choiceTFt\b\*?|\\choicetf\*?(?![a-zA-Z])/gi, '\\choiceTF')
    .replace(/\\(?:choice|bonphuongan|choicex)\*(?![a-zA-Z])/gi, '\\choice')
    .replace(/\\bonphuongan(?![a-zA-Z])/gi, '\\choice')
    .replace(/\\shortans\*(?![a-zA-Z])/gi, '\\shortans')
    .replace(/\\kq(?![a-zA-Z])/gi, '\\shortans')
    .replace(/\\true(?![a-zA-Z])/g, '\\True')
    .replace(/\\false(?![a-zA-Z])/g, '\\False')
    .replace(/\\indam(?![a-zA-Z])/g, '\\textbf')
    .replace(/\\dfrac(?![a-zA-Z])/g, '\\frac')
    .replace(/\\tfrac(?![a-zA-Z])/g, '\\frac')
    .replace(/\\tbinom(?![a-zA-Z])/g, '\\binom')
    .replace(/\\dbinom(?![a-zA-Z])/g, '\\binom')
    .replace(/\\bm(?![a-zA-Z])/g, '\\boldsymbol')
    .replace(/\\leqslant(?![a-zA-Z])/g, '\\leq')
    .replace(/\\geqslant(?![a-zA-Z])/g, '\\geq')
    .replace(/\\degree(?![a-zA-Z])/g, '^\\circ')
    .replace(/\\tamgiac(?![a-zA-Z])/g, '\\triangle')
    .replace(/\\vuonggoc(?![a-zA-Z])/g, '\\perp')
    .replace(/\\songsong(?![a-zA-Z])/g, '\\parallel')
    .replace(/\\khac(?![a-zA-Z])/g, '\\neq')
    .replace(/\\thuoc(?![a-zA-Z])/g, '\\in')
    .replace(/\\kothuoc(?![a-zA-Z])/g, '\\notin')
    .replace(/\\taprong(?![a-zA-Z])/g, '\\emptyset')
    .replace(/\\tg(?![a-zA-Z])/g, '\\tan')
    .replace(/\\cotg(?![a-zA-Z])/g, '\\cot')
    .replace(/\\cotan(?![a-zA-Z])/g, '\\cot')
    .replace(/\\arctg(?![a-zA-Z])/g, '\\arctan')
    .replace(/\\dint(?![a-zA-Z])/g, '\\displaystyle\\int')
    .replace(/\\dlim(?![a-zA-Z])/g, '\\displaystyle\\lim')
    .replace(/\\dsum(?![a-zA-Z])/g, '\\displaystyle\\sum')
    .replace(/\\dprod(?![a-zA-Z])/g, '\\displaystyle\\prod')
    .replace(/\\R(?![a-zA-Z])/g, '\\mathbb{R}')
    .replace(/\\N(?![a-zA-Z])/g, '\\mathbb{N}')
    .replace(/\\Z(?![a-zA-Z])/g, '\\mathbb{Z}')
    .replace(/\\Q(?![a-zA-Z])/g, '\\mathbb{Q}')
    .replace(/\\C(?![a-zA-Z])/g, '\\mathbb{C}');

  cleaned = replaceBalancedSingleMacro(cleaned, ['goc'], (inner) => `\\widehat{${inner}}`);
  cleaned = replaceBalancedSingleMacro(cleaned, ['cung', 'widearc'], (inner) => `\\overset{\\frown}{${inner}}`);
  cleaned = replaceBalancedSingleMacro(cleaned, ['vec', 'vt', 'vect', 'vv'], (inner) => {
    const t = inner.trim();
    const bare = t.replace(/[^a-zA-Z0-9]/g, '');
    return bare.length >= 2 ? `\\overrightarrow{${t}}` : `\\vec{${t}}`;
  });

  // 7. Loại bỏ các dòng chú thích % ... (giữ nguyên \% và phần trăm dạng 20%, xóa % sau \\ hoặc sau lệnh/dòng)
  cleaned = cleaned.replace(/((?:^|[^\\])(?:\\\\)*)(%.*)$/gm, (full, prefix: string, commentPart: string) => {
    const lastChar = prefix.slice(-1);
    if (/\d/.test(lastChar) && !/^%(?:\[|%|-|=|\\)/.test(commentPart)) {
      return full;
    }
    return prefix;
  });

  // 8. Loại bỏ các dòng tiêu đề trang, mã đề, số báo danh và quy chế thi boilerplate
  cleaned = cleaned
    .replace(/^[ \t]*(?:Trang|Page)\s+\d+(?:\s*(?:\/|of|trên)\s*\d+)?[ \t]*$/gim, '')
    .replace(/^[ \t]*[-–—]\s*\d+\s*[-–—][ \t]*$/gm, '')
    .replace(/^[ \t]*\d{1,2}\s*\/\s*\d{1,2}[ \t]*$/gm, '')
    .replace(/^[ \t]*Mã\s+đề(?:\s+thi)?\s*[:\.]?\s*\w+[ \t]*$/gim, '')
    .replace(/^[ \t]*Họ,?\s*tên\s+thí\s+sinh\s*[:\.]?.*$/gim, '')
    .replace(/^[ \t]*Số\s+báo\s+danh\s*[:\.]?.*$/gim, '')
    .replace(/^[ \t]*\(Đề\s+thi\s+gồm\s+có\s+\d+\s+trang\)[ \t]*$/gim, '')
    .replace(/^[ \t]*Thí\s+sinh\s+không\s+được\s+sử\s+dụng\s+tài\s+liệu.*$/gim, '')
    .replace(/^[ \t]*Cán\s+bộ\s+coi\s+thi\s+không\s+giải\s+thích\s+gì\s+thêm.*$/gim, '')
    .replace(/^[ \t]*(?:-{3,}|—{3,}|\*{3,})\s*(?:HẾT|HET)\s*(?:-{3,}|—{3,}|\*{3,})[ \t]*$/gim, '');

  return cleaned.trim();
}

export function normalizeShortAnswerValue(raw: string): string {
  if (!raw) return '';
  let s = raw.normalize('NFC').trim();
  if (!s || /^[\s.…_\-?]+$/.test(s)) return '';

  // Chuẩn hóa phân số LaTeX \frac{a}{b}, \dfrac{a}{b}, \tfrac{a}{b} trước khi gỡ ngoặc
  s = s
    .replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
    .replace(/\{,\}/g, '.')
    .replace(/\\(?:,|;|!|:|quad|qquad|\s)/g, '')
    .replace(/\\(?:text|textbf|textit|textrm|mathbf|mathrm|mathit|boldsymbol|indam)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:displaystyle|limits|left|right)(?![a-zA-Z])/g, '')
    .replace(/[−–—]/g, '-')
    .replace(/[\$\{\}]/g, '')
    .replace(/,/g, '.')
    .trim();

  if (!s || /^[\s.…_\-?]+$/.test(s)) return '';

  // Gỡ tiền tố dạng "Đáp số: ", "x = ", "S = " nếu có
  const assignMatch = s.match(/^(?:(?:Đáp\s*(?:án|số)|Kết\s*quả|KQ|ĐA)\s*[:\.]?\s*|[a-zA-Z]\s*=\s*)(.+)$/i);
  if (assignMatch) {
    s = assignMatch[1].trim();
  }

  s = s.replace(/\s+/g, '');
  // Xử lý dấu âm dạng +- hoặc -+ hoặc phân số có dấu âm ở mẫu: 3/-2 -> -3/2
  s = s.replace(/^\+/, '').replace(/^(-?\d+(?:\.\d+)?)\/-(\d+(?:\.\d+)?)$/, (_m, a, b) =>
    String(a).startsWith('-') ? `${String(a).slice(1)}/${b}` : `-${a}/${b}`
  );

  const numMatch = s.match(/^(-?\d+(?:\.\d+|\/\d+)?)/);
  if (!numMatch) return '';
  return numMatch[1].slice(0, 12);
}

function extractShortAnswerCommand(input: string): { value: string; strippedText: string } | null {
  if (!input) return null;

  // 1. Môi trường \begin{shortans}...\end{shortans} hoặc \begin{dapso}...\end{dapso}
  const envMatch = input.match(/\\begin\{(shortans|dapso|kq)\}([\s\S]*?)\\end\{\1\}/i);
  if (envMatch && envMatch.index !== undefined) {
    const value = normalizeShortAnswerValue(envMatch[2]);
    const strippedText = (
      input.slice(0, envMatch.index) +
      ' ' +
      input.slice(envMatch.index + envMatch[0].length)
    ).trim();
    return { value, strippedText };
  }

  // 2. Lệnh \shortans{...}, \dapso{...}, \kq{...}, \tlngan{...}, \traloi{...} (lấy lệnh có giá trị hợp lệ nếu xuất hiện nhiều lần)
  const cmdRegex = /\\(?:shortans|dapso|kq|tlngan|traloi)(?![a-zA-Z])/gi;
  let match: RegExpExecArray | null;
  let currentText = input;
  let bestValue = '';
  let matchedAny = false;

  // Thu thập từ phải sang trái để xóa sạch khỏi prompt/explanation mà không lệch chỉ số
  const foundCommands: Array<{ start: number; end: number; value: string }> = [];
  while ((match = cmdRegex.exec(input)) !== null) {
    const start = match.index;
    const afterCmd = start + match[0].length;
    const extracted = extractBalancedBracesWithEnd(input, afterCmd, 1);
    if (extracted.groups.length > 0 && extracted.endIndex > afterCmd) {
      const val = normalizeShortAnswerValue(extracted.groups[0]);
      foundCommands.push({ start, end: extracted.endIndex, value: val });
      matchedAny = true;
    } else {
      foundCommands.push({ start, end: afterCmd, value: '' });
      matchedAny = true;
    }
  }

  if (!matchedAny) return null;

  for (let idx = foundCommands.length - 1; idx >= 0; idx--) {
    const cmd = foundCommands[idx];
    if (!bestValue && cmd.value) {
      bestValue = cmd.value;
    }
    currentText = (currentText.slice(0, cmd.start) + ' ' + currentText.slice(cmd.end)).trim();
  }

  return { value: bestValue, strippedText: currentText };
}

function extractShortAnswerFromExplanation(rawExpl: string): string | null {
  if (!rawExpl || !rawExpl.trim()) return null;

  const cmdRes = extractShortAnswerCommand(rawExpl);
  if (cmdRes?.value) return cmdRes.value;

  const cleaned = rawExpl
    .normalize('NFC')
    .replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
    .replace(/\{,\}/g, '.')
    .replace(/\\(?:,|;|!|:)(?![a-zA-Z])/g, '')
    .replace(/\\(?:textbf|textit|emph|underline|indam|text|mathrm|mathbf)\s*\{([^{}]*)\}/gi, '$1')
    .replace(/\{\\(?:bf|it)\s+([^{}]*)\}/gi, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/[−–—]/g, '-');

  // 1. Ưu tiên câu có nhãn tường minh: "Đáp số: -3,5", "Đáp án: $15$", "Kết quả: 3/4" (lấy kết quả cuối cùng)
  const explicitMatches = Array.from(
    cleaned.matchAll(/(?:Đáp\s*(?:án|số)|Kết\s*quả|Trả\s*lời|KQ|ĐA)\s*(?:là|bằng|:)?\s*[:\.]?\s*\$?\s*([-+]?\d+(?:[.,]\d+|\/\d+)?)\s*\$?/gi)
  );
  for (let i = explicitMatches.length - 1; i >= 0; i--) {
    const val = normalizeShortAnswerValue(explicitMatches[i][1]);
    if (val) return val;
  }

  // 2. Xét các dòng/câu kết luận cuối cùng ("Vậy ... là/bằng/= 15")
  const nonEmptyLines = cleaned
    .split(/\r?\n|\\\\/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = nonEmptyLines.length - 1; i >= Math.max(0, nonEmptyLines.length - 3); i--) {
    const line = nonEmptyLines[i];
    const conclMatch = line.match(
      /(?:Vậy|Suy\s+ra|Do\s+đó|Ta\s+(?:được|có|tính\s+được)|Giá\s+trị(?:\s+cần\s+tìm)?|Tổng|Tích|Số\s+\S+)\b[^\n\r]*?(?:là|bằng|=)\s*\$?\s*([-+]?\d+(?:[.,]\d+|\/\d+)?)\s*\$?(?:\s*(?:đồng|m|cm|km|giây|phút|giờ|%|lít|kg|g|m\/s|đơn\s*vị))?[\.\s]*$/i
    );
    if (conclMatch) {
      const val = normalizeShortAnswerValue(conclMatch[1]);
      if (val) return val;
    }
  }

  return null;
}

export interface ParsedExamResult {
  metadata: {
    title: string;
    grade: ExamGrade;
    year: number;
    durationMinutes: number;
    totalPoints: number;
  };
  questions: Question[];
}

export interface ExtractedAnswerKeys {
  mcqAnswers: Record<number, 'A' | 'B' | 'C' | 'D'>;
  tfAnswers: Record<number, Record<string, boolean>>;
  shortAnswers: Record<number, string>;
  // Lưu tách biệt theo từng phần phòng trường hợp mỗi phần đều đánh số lại từ Câu 1
  byPart?: {
    part_1_mcq: Record<number, 'A' | 'B' | 'C' | 'D'>;
    part_2_true_false: Record<number, Record<string, boolean>>;
    part_3_short_answer: Record<number, string>;
  };
}

function isTfTrueToken(tok: string): boolean {
  const t = tok.trim().toLowerCase();
  return t === 'đ' || t === 'd' || t === 't' || t === 'đúng' || t === 'dung' || t === 'true' || t === '1' || t === '✓';
}

export function parseTfAnswerSequence(raw: string, allowAsciiD: boolean = false): Record<'a' | 'b' | 'c' | 'd', boolean> | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const hasUnambiguousTfSignal =
    allowAsciiD || /[ĐđS]|đúng|sai|true|false|✓|\b[tf]\b/i.test(s) || /^[ĐSTFD]{4}$/i.test(s.replace(/\s+/g, '')) && /[ĐSTF]/i.test(s);

  // 1. Dạng có nhãn a, b, c, d viết thường: "a-Đ, b-S, c-Đ, d-S" hoặc "a) Đúng b) Sai..."
  // (Chỉ nhận nhãn chữ thường a-d để tránh nhầm chữ hoa "D" trong "D - S - D - S" thành ý d)
  const labeledMatches = Array.from(
    s.matchAll(/\b([a-d])\s*[\)\.\:\-–—=]*\s*(Đúng|Sai|True|False|[ĐSTF]|D(?=\b|[,;\s|]))(?![a-zA-ZÀ-ỹ])/gi)
  ).filter((m) => /^[a-d]$/.test(m[1]));
  if (labeledMatches.length >= 2) {
    const out: Partial<Record<'a' | 'b' | 'c' | 'd', boolean>> = {};
    for (const m of labeledMatches) {
      const valTok = m[2];
      if (valTok.toUpperCase() === 'D' && !hasUnambiguousTfSignal) continue;
      out[m[1] as 'a' | 'b' | 'c' | 'd'] = isTfTrueToken(valTok);
    }
    if (Object.keys(out).length >= 2) {
      return {
        a: out.a ?? false,
        b: out.b ?? false,
        c: out.c ?? false,
        d: out.d ?? false,
      };
    }
  }

  // 2. Dạng 4 chữ cái viết liền: "ĐSĐS", "TFTF", "DSDS" (chỉ nhận D nếu có S hoặc allowAsciiD)
  const compact = s.replace(/[\s,;|\/\-–—]+/g, '');
  if (/^[ĐSTFD]{4}$/i.test(compact) && (allowAsciiD || /[ĐSTF]/i.test(compact))) {
    const chars = compact.split('');
    return {
      a: isTfTrueToken(chars[0]),
      b: isTfTrueToken(chars[1]),
      c: isTfTrueToken(chars[2]),
      d: isTfTrueToken(chars[3]),
    };
  }

  // 3. Dạng 4 từ/ký hiệu rời nhau: "Đúng, Sai, Đúng, Sai", "True - False - True - False", "D - S - D - S"
  const tokenPattern = /(?:^|[\s,;|\/\-–—&:\.\)\(])(Đúng|Sai|True|False|[ĐSTFD])(?=$|[\s,;|\/\-–—&:\.\)\(])/gi;
  const toks: string[] = [];
  let tm: RegExpExecArray | null;
  while ((tm = tokenPattern.exec(s)) !== null) {
    toks.push(tm[1]);
  }
  if (toks.length >= 2 && toks.length <= 4 && (allowAsciiD || toks.some((t) => /^(?:Đúng|Sai|True|False|[ĐSTF])$/i.test(t)))) {
    return {
      a: isTfTrueToken(toks[0]),
      b: isTfTrueToken(toks[1]),
      c: toks[2] ? isTfTrueToken(toks[2]) : false,
      d: toks[3] ? isTfTrueToken(toks[3]) : false,
    };
  }

  return null;
}

/**
 * Trích xuất đáp án Đúng/Sai a, b, c, d từ phần Lời giải / Hướng dẫn giải (\loigiai{...} hoặc Lời giải: ...)
 */
export function extractTfAnswersFromExplanation(rawExpl: string): Partial<Record<'a' | 'b' | 'c' | 'd', boolean>> | null {
  if (!rawExpl || !rawExpl.trim()) return null;
  const cleaned = rawExpl
    .replace(/\\(?:textbf|textit|emph|underline|indam)\{([^{}]*)\}/gi, '$1')
    .replace(/\{\\(?:bf|it)\s+([^{}]*)\}/gi, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1');

  // 1. Dạng dòng tổng kết ngắn trong lời giải: "Đáp án: a-Đ, b-S, c-Đ, d-S" hoặc "Chọn Đ S Đ S"
  const inlineSummaryMatch = cleaned.match(/(?:Đáp\s*án|Chọn|Kết\s*quả|Bảng\s*đáp\s*án)\s*[:\.]?\s*([^\n\r]{4,80})/i);
  if (inlineSummaryMatch) {
    const seq = parseTfAnswerSequence(inlineSummaryMatch[1], false);
    if (seq) return seq;
  }

  // 2. Dạng liệt kê từng ý trong lời giải: "a) Đúng. ...", "b) Sai vì ...", "- Ý c) Đúng..."
  const result: Partial<Record<'a' | 'b' | 'c' | 'd', boolean>> = {};
  const lines = cleaned.split(/\r?\n|\\\\/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const itemMatch = line.match(
      /^(?:[-+*•]|\\item(?:\s*\[[^\]]*\])?|(?:Ý|Mệnh\s*đề)\s*)?\s*(?:\(\s*([a-d])\s*\)|([a-d])\s*[\)\.\:\-–—])\s*(?:(?:Mệnh\s*đề|Phát\s*biểu|Khẳng\s*định|Câu)?\s*(?:này\s+)?(?:là\s+)?)?(Đúng|Sai|True|False|Đ\b|S\b)(?=$|[\s.,;:!\-–—\)])/i
    );
    if (itemMatch) {
      const sk = (itemMatch[1] || itemMatch[2]).toLowerCase() as 'a' | 'b' | 'c' | 'd';
      result[sk] = isTfTrueToken(itemMatch[3]);
    }
  }

  if (Object.keys(result).length >= 2) {
    return result;
  }

  return null;
}

// Bóc tách bảng đáp án (Answer Key Table) ở cuối tài liệu hoặc từ đoạn text bảng đáp án
export function extractAnswerKeysFromTable(fullText: string, forceTreatAsAnswerSection: boolean = false): ExtractedAnswerKeys {
  const mcqAnswers: Record<number, 'A' | 'B' | 'C' | 'D'> = {};
  const tfAnswers: Record<number, Record<string, boolean>> = {};
  const shortAnswers: Record<number, string> = {};
  const part1Map: Record<number, 'A' | 'B' | 'C' | 'D'> = {};
  const part2Map: Record<number, Record<string, boolean>> = {};
  const part3Map: Record<number, string> = {};

  if (!fullText || !fullText.trim()) {
    return {
      mcqAnswers,
      tfAnswers,
      shortAnswers,
      byPart: { part_1_mcq: part1Map, part_2_true_false: part2Map, part_3_short_answer: part3Map },
    };
  }

  let answerText = fullText;
  if (!forceTreatAsAnswerSection) {
    // Tìm vùng bảng đáp án (thường nằm ở cuối file)
    const answerSectionMatch = fullText.match(
      /(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s*(?:CHI\s+TIẾT|THAM\s+KHẢO|ĐỀ\s+THI|CHÍNH\s+THỨC)?|HƯỚNG\s+DẪN\s+CHẤM|BẢNG\s+TRẢ\s+LỜI)[\s\S]*$/i
    );
    if (!answerSectionMatch) {
      return {
        mcqAnswers,
        tfAnswers,
        shortAnswers,
        byPart: { part_1_mcq: part1Map, part_2_true_false: part2Map, part_3_short_answer: part3Map },
      };
    }
    answerText = answerSectionMatch[0];
  }

  answerText = answerText
    .replace(/\\begin\{tabular\}(?:\[[^\]]*\])?\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, '\n')
    .replace(/\\end\{tabular\}/gi, '\n')
    .replace(/\\hline|\\cline\{[^}]*\}/gi, '\n')
    .replace(/\\\\/g, '\n')
    .replace(/\\(?:textbf|textit|emph|indam)\{([^}]*)\}/gi, '$1');

  const lines = answerText.split(/\r?\n/);
  let currentPart: 'unknown' | 'p1' | 'p2' | 'p3' = 'unknown';
  let activeTfQuestionNum: number | null = null;
  let activeTfBuffer: Record<string, boolean> = {};

  const flushActiveTf = () => {
    if (activeTfQuestionNum !== null && Object.keys(activeTfBuffer).length >= 2) {
      const merged = {
        ...(tfAnswers[activeTfQuestionNum] || {}),
        ...activeTfBuffer,
      };
      tfAnswers[activeTfQuestionNum] = merged;
      part2Map[activeTfQuestionNum] = merged;
    }
    activeTfQuestionNum = null;
    activeTfBuffer = {};
  };

  const commitTfMap = (qNum: number, map: Record<string, boolean>) => {
    const merged = { ...(part2Map[qNum] || {}), ...map };
    tfAnswers[qNum] = merged;
    part2Map[qNum] = merged;
  };

  const splitRowCells = (rowStr: string): string[] => {
    if (/[|&\t]/.test(rowStr)) {
      return rowStr
        .split(/[|&\t]+/)
        .map((c) => c.trim())
        .filter(Boolean);
    }
    return rowStr
      .split(/\s{2,}|\s+/)
      .map((c) => c.trim())
      .filter(Boolean);
  };

  // Trả về số dòng phụ đã tiêu thụ (0 nếu không khớp bảng ngang)
  const parseLineTokensForTables = (lineIdx: number): number => {
    const line = lines[lineIdx].trim();
    if (!line) return 0;

    let nextIdx = lineIdx + 1;
    while (nextIdx < lines.length && !lines[nextIdx].trim()) {
      nextIdx++;
    }
    const nextLine = (lines[nextIdx] || '').trim();
    if (!nextLine) return 0;
    const consumedNext = nextIdx - lineIdx;

    // A. Bảng ngang theo từng ý con: "Câu | 1a | 1b | 1c | 1d | 2a | 2b..." / "Đáp án | Đ | S | Đ | S..."
    const subKeyHeaderCells = splitRowCells(line.replace(/^(?:Câu|Bài|STT|Ý)\s*[:\|&]?\s*/i, ''))
      .map((t) => {
        const m = t.match(/^(?:Câu\s*)?(\d{1,2})\s*[\.\-]?\s*([a-d])[\)\.\:]?$/i);
        return m ? { qNum: parseInt(m[1], 10), subKey: m[2].toLowerCase() } : null;
      });
    const validSubKeyHeaders = subKeyHeaderCells.filter(Boolean) as Array<{ qNum: number; subKey: string }>;
    if (validSubKeyHeaders.length >= 2 && validSubKeyHeaders.length === subKeyHeaderCells.length) {
      const valCells = splitRowCells(nextLine.replace(/^(?:Đáp\s*án|Đ\.?\s*án|ĐA|Chọn|Kết\s*quả|KQ)\s*[:\|&]?\s*/i, ''));
      const isTfRow =
        valCells.length >= validSubKeyHeaders.length &&
        valCells
          .slice(0, validSubKeyHeaders.length)
          .every((t) => /^(?:Đúng|Sai|True|False|[ĐSTFD])$/i.test(t));
      if (isTfRow && (currentPart === 'p2' || currentPart === 'unknown' || valCells.some((t) => /[ĐSđs]|Đúng|Sai/i.test(t)))) {
        validSubKeyHeaders.forEach((h, idx) => {
          commitTfMap(h.qNum, { [h.subKey]: isTfTrueToken(valCells[idx]) });
        });
        return consumedNext;
      }
    }

    // B. Bảng ngang chuẩn với tiêu đề số câu: "Câu | 1 | 2 | 3 | 4"
    const numTokens = line
      .replace(/^(?:Câu|Bài|STT)\s*[:\|&]?\s*/i, '')
      .split(/[\s\|\t,;&]+/)
      .map((t) => t.replace(/^(?:Câu|Bài)\s*/i, '').replace(/[\.\:\)]+$/, '').trim())
      .filter((t) => /^\d{1,2}$/.test(t))
      .map((t) => parseInt(t, 10));

    const isExplicitTabularHeader = numTokens.length === 1 && /[|&\t]/.test(line) && /[|&\t]/.test(nextLine);
    if (numTokens.length >= 2 || isExplicitTabularHeader) {
      // B1. Kiểm tra bảng Đúng/Sai nhiều dòng (mỗi hàng là 1 ý a, b, c, d):
      // Row 0: Câu | 1 | 2 | 3 | 4
      // Row 1: a)  | Đ | S | Đ | S
      // Row 2: b)  | S | Đ | Đ | S ...
      let consumedTfRows = 0;
      const collectedSubRows: Array<{ subKey: 'a' | 'b' | 'c' | 'd'; vals: boolean[] }> = [];
      for (let scanIdx = lineIdx + 1; scanIdx < lines.length && collectedSubRows.length < 4; scanIdx++) {
        const subLine = lines[scanIdx].trim();
        if (!subLine) continue;
        const subRowMatch = subLine.match(/^(?:(?:Ý|Mệnh\s*đề)\s*)?\(?\s*([a-d])\s*[\)\.\:\|&]?\s*(.*)$/i);
        if (!subRowMatch) break;
        const sk = subRowMatch[1].toLowerCase() as 'a' | 'b' | 'c' | 'd';
        const rowCells = splitRowCells(subRowMatch[2]);
        if (
          rowCells.length >= numTokens.length &&
          rowCells.slice(0, numTokens.length).every((t) => /^(?:Đúng|Sai|True|False|[ĐSTFD])$/i.test(t))
        ) {
          collectedSubRows.push({
            subKey: sk,
            vals: rowCells.slice(0, numTokens.length).map(isTfTrueToken),
          });
          consumedTfRows = scanIdx - lineIdx;
        } else {
          break;
        }
      }
      if (collectedSubRows.length >= 2) {
        numTokens.forEach((qNum, colIdx) => {
          const map: Record<string, boolean> = {};
          collectedSubRows.forEach((sr) => {
            map[sr.subKey] = sr.vals[colIdx];
          });
          commitTfMap(qNum, map);
        });
        return consumedTfRows;
      }

      // B2. Kiểm tra bảng ngang 2 dòng (MCQ, Đ/S viết liền/cách dấu gạch, hoặc TLN)
      const hasExplicitColSep = /[|&\t]/.test(nextLine);
      const cleanedNext = nextLine
        .replace(/^(?:Đáp\s*án|Đ\.?\s*án|ĐA|Chọn|Kết\s*quả|KQ)\s*[:\|&]?\s*/i, '')
        .replace(/\{,\}/g, '.');
      const nextCells = hasExplicitColSep
        ? splitRowCells(cleanedNext)
        : cleanedNext
            .split(/[\s;]+|,(?!\d)/)
            .map((t) => t.trim())
            .filter(Boolean);

      if (nextCells.length >= numTokens.length) {
        const slice = nextCells.slice(0, numTokens.length);
        const tfParsedCells = slice.map((cell) => parseTfAnswerSequence(cell, currentPart === 'p2'));
        const looksLikeTfRow = tfParsedCells.every(Boolean);
        const looksLikeMcqRow = !looksLikeTfRow && slice.every((t) => /^[A-D]$/i.test(t));
        const normalizedShortCells = slice.map((cell) => normalizeShortAnswerValue(cell));
        const looksLikeShortRow =
          !looksLikeTfRow &&
          !looksLikeMcqRow &&
          normalizedShortCells.every((t) => /^[-+]?\d+(?:[.,\/]\d+)?$/.test(t));

        if (looksLikeTfRow && (currentPart === 'unknown' || currentPart === 'p2')) {
          numTokens.forEach((qNum, idx) => {
            const parsedMap = tfParsedCells[idx];
            if (parsedMap) commitTfMap(qNum, parsedMap);
          });
          return consumedNext;
        } else if (looksLikeMcqRow && (currentPart === 'unknown' || currentPart === 'p1')) {
          numTokens.forEach((qNum, idx) => {
            const ans = slice[idx].toUpperCase() as 'A' | 'B' | 'C' | 'D';
            mcqAnswers[qNum] = ans;
            part1Map[qNum] = ans;
          });
          return consumedNext;
        } else if (looksLikeShortRow && (currentPart === 'unknown' || currentPart === 'p3')) {
          numTokens.forEach((qNum, idx) => {
            const ans = normalizedShortCells[idx].slice(0, 12);
            shortAnswers[qNum] = ans;
            part3Map[qNum] = ans;
          });
          return consumedNext;
        }
      }
    }
    return 0;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      flushActiveTf();
      continue;
    }
    const lower = line.toLowerCase();

    if (/phần\s*(?:iii|3)\b|(?:^|\b)iii\s*[\.\:]|trả\s+lời\s+ngắn|điền\s+đáp/i.test(lower)) {
      flushActiveTf();
      currentPart = 'p3';
    } else if (/phần\s*(?:ii|2)\b|(?:^|\b)ii\s*[\.\:]|đúng\s*[\/\-–—,&]*\s*sai|trắc\s+nghiệm\s+đúng/i.test(lower)) {
      flushActiveTf();
      currentPart = 'p2';
    } else if (/phần\s*(?:i|1)(?!i)\b|(?:^|\b)i\s*[\.\:]|nhiều\s+phương\s+án|trắc\s+nghiệm\s+4/i.test(lower)) {
      flushActiveTf();
      currentPart = 'p1';
    }

    const tableConsumed = parseLineTokensForTables(i);
    if (tableConsumed > 0) {
      flushActiveTf();
      i += tableConsumed;
      continue;
    }

    // 1A. Dạng gắn số câu vào từng ý: "1a-Đ, 1b-S, 1c-Đ, 1d-S" hoặc "Câu 1a: Đúng..." (nhãn ý phải là chữ thường a-d)
    const perSubPairMatches = Array.from(
      line.matchAll(/(?:^|[\s,;|&\t])(?:Câu\s*)?(\d{1,2})\s*[\.\-]?\s*([a-d])\s*[:\.\-–—\)]*\s*(Đúng|Sai|True|False|[ĐSTF]|D(?=$|[\s,;|&\t]))(?![a-zA-ZÀ-ỹ])/gi)
    ).filter((pm) => /^[a-d]$/.test(pm[2]));
    const hasTfSubSignalOnLine =
      currentPart === 'p2' || /[ĐSđs]|Đúng|Sai|True|False|\b[TF]\b/i.test(line);
    if (perSubPairMatches.length >= 2 || (perSubPairMatches.length === 1 && hasTfSubSignalOnLine)) {
      const groupedByQ: Record<number, Record<string, boolean>> = {};
      for (const pm of perSubPairMatches) {
        const qNum = parseInt(pm[1], 10);
        const sk = pm[2];
        const val = pm[3];
        if (val.toUpperCase() === 'D' && !hasTfSubSignalOnLine) continue;
        if (!groupedByQ[qNum]) groupedByQ[qNum] = {};
        groupedByQ[qNum][sk] = isTfTrueToken(val);
      }
      const matchedNums = Object.keys(groupedByQ).map(Number);
      if (matchedNums.length > 0) {
        flushActiveTf();
        for (const qNum of matchedNums) {
          const map = groupedByQ[qNum];
          if (Object.keys(map).length >= 2) {
            commitTfMap(qNum, map);
          } else {
            activeTfQuestionNum = qNum;
            activeTfBuffer = { ...activeTfBuffer, ...map };
          }
        }
        continue;
      }
    }

    // 1B. Quét đáp án Đúng/Sai dạng tường minh: "Câu 1: a-Đ, b-S, c-Đ, d-S" hoặc "Câu 1. Đáp án: a) Đúng..."
    const tfExplicitRegex = /(?:Câu\s*)?(\d+)\s*(?:[:\.\|\-\)\s&]|Đáp\s*án|Chọn|KQ)+((?:[a-d]\s*[:\.\-–—\)]*\s*(?:Đúng|Sai|True|False|[ĐSTF]|D(?=$|[\s,;|&\t]))\s*[,;\|\s&]*){2,4})/gi;
    let tfMatch;
    let matchedTfOnLine = false;
    while ((tfMatch = tfExplicitRegex.exec(line)) !== null) {
      const bodyStr = tfMatch[2];
      // Chỉ xử lý dạng tường minh khi có ít nhất 2 nhãn chữ thường a-d thực sự (tránh bắt nhầm "2. D - S - D - S")
      if ((bodyStr.match(/\b[a-d]\b/g) || []).length < 2 && !/[a-d]\s*[:\.\-–—\)]/g.test(bodyStr)) {
        continue;
      }
      const allowD = currentPart === 'p2' || /[ĐSđs]|Đúng|Sai|True|False/i.test(bodyStr);
      const parsedSeq = parseTfAnswerSequence(bodyStr, allowD);
      if (parsedSeq) {
        commitTfMap(parseInt(tfMatch[1], 10), parsedSeq);
        matchedTfOnLine = true;
      }
    }
    if (matchedTfOnLine) {
      flushActiveTf();
      continue;
    }

    // 1C. Dạng 4 giá trị Đ/S liên tiếp: "Câu 1: Đ - S - Đ - S", "1 | Đúng | Sai | Đúng | Sai", "1. D - S - D - S", "1. ĐSĐS"
    const tfWordTupleRegex = /(?:Câu\s*)?(\d+)\s*(?:[:\.\|\-\)\s&]|Đáp\s*án|Chọn|KQ)+((?:Đúng|Sai|True|False)(?:\s*[-–,|\/&\s]+\s*(?:Đúng|Sai|True|False)){3}|(?:[ĐSTFD])\s*[-–,|\/&\s]*([ĐSTFD])\s*[-–,|\/&\s]*([ĐSTFD])\s*[-–,|\/&\s]*([ĐSTFD]))(?![a-zA-ZÀ-ỹ])/gi;
    let tfWordMatch;
    while ((tfWordMatch = tfWordTupleRegex.exec(line)) !== null) {
      const tupleStr = tfWordMatch[2];
      const allowD = currentPart === 'p2' || /[ĐSđsTF]|Đúng|Sai|True|False/i.test(tupleStr);
      if (currentPart === 'p2' || currentPart === 'unknown') {
        const parsedSeq = parseTfAnswerSequence(tupleStr, allowD);
        if (parsedSeq) {
          commitTfMap(parseInt(tfWordMatch[1], 10), parsedSeq);
          matchedTfOnLine = true;
        }
      }
    }
    if (matchedTfOnLine) {
      flushActiveTf();
      continue;
    }

    // 1D. Dạng Đúng/Sai xuống dòng hoặc khởi đầu bằng "Câu 1: a) Đ" rồi dòng sau "b) S", "c) Đ", "d) S"
    const tfHeaderWithFirstItem = line.match(
      /^(?:Câu|Bài)\s*(\d+)\s*[:\.\-\|\)&]+\s*(?:\(?\s*([a-d])\s*[\)\.\:\-–—\s]+\s*(Đúng|Sai|True|False|[ĐSTF]|D(?=$|[\s,;|&\t]))\s*)?$/i
    );
    if (
      tfHeaderWithFirstItem &&
      (currentPart === 'p2' || activeTfQuestionNum !== null || Boolean(tfHeaderWithFirstItem[2]) || /^(?:Đúng|Sai|Đ|S)/i.test(lines[i + 1]?.trim().replace(/^\(?[a-d]\)?[\)\.\:\-–—\s]+/i, '') || ''))
    ) {
      const nextPreview = (lines[i + 1] || '').trim();
      const nextIsSubTf = /^\(?[a-d]\)?[\)\.\:\-–—\s]+(?:Đúng|Sai|True|False|[ĐSTFD])\b/i.test(nextPreview);
      if (currentPart === 'p2' || Boolean(tfHeaderWithFirstItem[2]) || nextIsSubTf) {
        flushActiveTf();
        activeTfQuestionNum = parseInt(tfHeaderWithFirstItem[1], 10);
        if (tfHeaderWithFirstItem[2] && tfHeaderWithFirstItem[3]) {
          activeTfBuffer[tfHeaderWithFirstItem[2].toLowerCase()] = isTfTrueToken(tfHeaderWithFirstItem[3]);
        }
        continue;
      }
    }

    if (currentPart === 'p2' || activeTfQuestionNum !== null) {
      const singleTfItem = line.match(
        /^(?:[-+*•]|Ý\s*)?\s*\(?\s*([a-d])\s*[\)\.\:\-–—\|\s]+\s*(Đúng|Sai|True|False|[ĐSTFD])(?:\b|$|\s|\.)/i
      );
      if (singleTfItem && activeTfQuestionNum !== null) {
        const k = singleTfItem[1].toLowerCase();
        activeTfBuffer[k] = isTfTrueToken(singleTfItem[2]);
        continue;
      }
    }

    // 2. Quét đáp án Phần I MCQ: dạng "1.A 2.B", "1-A", "1 | A", "1) A", "1,A", "Câu 1: Đáp án A", "1A 2B 3C"
    if (currentPart === 'p1' || currentPart === 'unknown') {
      const explicitChoiceMatch = line.match(/^(?:Câu|Bài)?\s*(\d+)\s*[\.\:\-\|\),;&]*\s*(?:Đáp\s*án|Chọn|ĐA)?\s*[:\.\-\|\(\[&]*\s*([A-D])[\)\]]?\s*$/i);
      if (explicitChoiceMatch) {
        const qNum = parseInt(explicitChoiceMatch[1], 10);
        const ans = explicitChoiceMatch[2].toUpperCase() as 'A' | 'B' | 'C' | 'D';
        if (qNum >= 1 && qNum <= 60) {
          mcqAnswers[qNum] = ans;
          part1Map[qNum] = ans;
          continue;
        }
      }

      const mcqRegex = /(?:Câu\s*)?(\d+)\s*[\.\s:\-\|\),;&]*\s*(?:Đáp\s*án\s*[:\.]?\s*)?([A-D])(?![a-zA-Z0-9À-ỹ])/gi;
      let mMatch;
      while ((mMatch = mcqRegex.exec(line)) !== null) {
        const qNum = parseInt(mMatch[1], 10);
        const ans = mMatch[2].toUpperCase() as 'A' | 'B' | 'C' | 'D';
        if (qNum >= 1 && qNum <= 60) {
          mcqAnswers[qNum] = ans;
          part1Map[qNum] = ans;
        }
      }
    }

    // 3. Quét đáp án Phần III Trả lời ngắn: "Câu 1: 15", "Câu 1. Đáp số: $-3{,}5$", "1 & $\dfrac{3}{2}$", "1. 2025"
    if (currentPart === 'p3' || currentPart === 'unknown') {
      const normalizedShortLine = line
        .replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
        .replace(/\{,\}/g, '.')
        .replace(/\\(?:,|;|!|:)(?![a-zA-Z])/g, '')
        .replace(/[\$\{\}]/g, '')
        .replace(/[−–—]/g, '-');
      const shortRegex =
        /(?:Câu\s*)?(\d+)\s*[\.\s:\-\|\)&]+(?:\s*(?:Đáp\s*(?:án|số)|KQ|ĐA)\s*[:\.\-\s]*)?\s*([-+]?\d+(?:[\.,\/]\d+)?)(?=\s|$|\||,|;|&)/gi;
      let sMatch;
      while ((sMatch = shortRegex.exec(normalizedShortLine)) !== null) {
        const qNum = parseInt(sMatch[1], 10);
        const val = normalizeShortAnswerValue(sMatch[2]);
        if (val && qNum >= 1 && qNum <= 40) {
          if (currentPart === 'p3' || (!tfAnswers[qNum] && !mcqAnswers[qNum])) {
            shortAnswers[qNum] = val;
            part3Map[qNum] = val;
          }
        }
      }
    }
  }

  flushActiveTf();

  return {
    mcqAnswers,
    tfAnswers,
    shortAnswers,
    byPart: {
      part_1_mcq: part1Map,
      part_2_true_false: part2Map,
      part_3_short_answer: part3Map,
    },
  };
}

/**
 * Kiểm tra xem một khối văn bản có phải chỉ là lời dẫn/hướng dẫn quy chế phần thi hay không
 * (Tránh việc biến hướng dẫn phần thi thành câu hỏi rác trong Phần 3)
 */
function isPureSectionInstruction(block: string): boolean {
  const lower = block.toLowerCase().trim();

  // Nếu có phương án trắc nghiệm rõ ràng thì đây là câu hỏi thực sự
  if (
    /\\choice(?![a-zA-Z])/.test(block) ||
    /\\begin\{tasks\}/i.test(block) ||
    /(?:^|\s{2,}|\n|\t)\s*(?:[A-D]\s*[\.\:\)]|\([A-D]\)|\[[A-D]\])/.test(block) ||
    /\\choiceTF/.test(block) ||
    /(?:^|\n|\s{2,}|\t)\s*[a-d]\s*[\)\.\:]/i.test(block)
  ) {
    return false;
  }

  // Các mẫu câu hướng dẫn quy chế phần thi chuẩn BGD 2025
  const instructionKeywords = [
    'thí sinh trả lời từ câu',
    'mỗi câu hỏi thí sinh chỉ chọn',
    'thí sinh chọn đúng hoặc sai',
    'trong mỗi ý a), b), c), d)',
    'mỗi câu trả lời đúng thí sinh được',
    'thí sinh điền kết quả',
    'thí sinh không được sử dụng tài liệu',
    'cán bộ coi thi không giải thích',
    'đề thi gồm có',
  ];

  const hasInstructionWord = instructionKeywords.some((keyword) => lower.includes(keyword));

  // Nếu chứa từ khóa hướng dẫn và không có dấu hiệu câu hỏi cụ thể (ví dụ: không có số câu "Câu 1", "Câu 2")
  const hasQuestionNumber = /(?:^|\n)\s*(?:Câu|CÂU|Bài)\s*\d+[\.:\s]/i.test(block);

  return hasInstructionWord && !hasQuestionNumber;
}

/**
 * Cấu trúc thông tin Dữ kiện chung / Đoạn trích dẫn dùng cho nhiều câu hỏi
 */
interface SharedContextInfo {
  text: string;
  targetQuestions: number[]; // e.g. [1, 2]
  remainingQuestions: number;
}

/**
 * Nhận diện và bóc tách khối Lời dẫn chung / Trích đoạn đề bài chung cho chùm câu hỏi
 * Ví dụ: "Dựa vào bảng biến thiên sau đây, trả lời Câu 1 và Câu 2:" hoặc "Dữ kiện chung cho các câu 4, 5:"
 */
function extractSharedContextBlock(block: string): SharedContextInfo | null {
  const lower = block.toLowerCase().trim();

  // Không áp dụng nếu khối này đã có phương án lựa chọn A, B, C, D
  const hasChoices =
    /\\choice(?![a-zA-Z])/.test(block) ||
    /(?:^|\s{2,}|\n|\t)\s*(?:[A-D]\s*[\.\:\)]|\([A-D]\)|\[[A-D]\])/.test(block);
  if (hasChoices) return null;

  const isSharedPreamble =
    /dựa\s+vào\s+(?:thông\s+tin|dữ\s+kiện|bảng|đồ\s+thị|đoạn\s+trích|hình\s+vẽ)/i.test(lower) ||
    /sử\s+dụng\s+(?:thông\s+tin|dữ\s+kiện|dữ\s+liệu|giả\s+thiết)/i.test(lower) ||
    /thông\s+tin\s+chung/i.test(lower) ||
    /dữ\s+kiện\s+(?:chung|sau\s+đây)/i.test(lower) ||
    /trích\s+(?:đoạn|dẫn|nguồn)\s+sau/i.test(lower) ||
    /bối\s+cảnh\s+thực\s+tế/i.test(lower) ||
    /dùng\s+cho\s+(?:các\s+)?câu\s*\d+/i.test(lower) ||
    /trả\s+lời\s+(?:các\s+)?câu\s+(?:hỏi\s+)?\d+/i.test(lower);

  if (!isSharedPreamble) return null;

  // Trích xuất danh sách các câu hỏi áp dụng: e.g. "Câu 1 và Câu 2" hoặc "từ câu 4 đến 6"
  const targetQuestions: number[] = [];
  const rangeMatch = block.match(/(?:từ\s+câu|câu)\s*(\d+)\s*(?:đến|-)\s*(?:câu\s*)?(\d+)/i);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    for (let q = start; q <= end; q++) targetQuestions.push(q);
  } else {
    const matches = block.matchAll(/câu\s*(\d+)/gi);
    for (const m of matches) {
      targetQuestions.push(parseInt(m[1], 10));
    }
  }

  // Làm sạch văn bản để lấy phần thân của dữ kiện trích dẫn
  const cleanContext = block
    .replace(/^\\(?:noindent|textbf\{[^\}]*\}|section\*?\{[^\}]*\})\s*/gi, '')
    .replace(/^(?:\\item\s+|\[?Dữ kiện|\[?Thông tin|\[?Trích dẫn)[^:\n]*[:\.]\s*/gi, '')
    .trim();

  return {
    text: cleanContext || block.trim(),
    targetQuestions,
    remainingQuestions: targetQuestions.length > 0 ? targetQuestions.length : 2,
  };
}

/**
 * Trích xuất Trích dẫn xuất xứ (Citation) ở đầu câu hỏi nếu có
 * Ví dụ: "Câu 1 (Đề tham khảo BGD 2025): ...", "Câu 2 [Chuyên Lam Sơn 2025]: ...", "Câu 3. \textit{(Đề HSG Tỉnh)}: ..."
 */
function extractInQuestionCitation(text: string): { promptWithoutCitation: string; citation?: string } {
  // 1. Trích dẫn dạng ngoặc vuông [ ... ] ngay sau Câu X
  const bracketMatch = text.match(/^(?:(?:\\item\s+|\[?(?:Câu|CÂU|Bài)\s*\d+\]?[:\.]?\s*))\[([^\]]{3,90})\][:\.]?\s*([\s\S]*)$/i);
  if (bracketMatch) {
    return { citation: bracketMatch[1].trim(), promptWithoutCitation: bracketMatch[2].trim() };
  }

  // 2. Trích dẫn dạng ngoặc tròn ( ... ) ngay sau Câu X
  const parenMatch = text.match(/^(?:(?:\\item\s+|\[?(?:Câu|CÂU|Bài)\s*\d+\]?[:\.]?\s*))\(([^\)]{3,90})\)[:\.]?\s*([\s\S]*)$/i);
  if (parenMatch) {
    return { citation: parenMatch[1].trim(), promptWithoutCitation: parenMatch[2].trim() };
  }

  // 3. Trích dẫn dạng in nghiêng \textit{(...)}
  const itMatch = text.match(/^(?:(?:\\item\s+|\[?(?:Câu|CÂU|Bài)\s*\d+\]?[:\.]?\s*))\\textit\{[\(\[]?([^\}\)\]]{3,90})[\)\]]?\}[:\.]?\s*([\s\S]*)$/i);
  if (itMatch) {
    return { citation: itMatch[1].trim(), promptWithoutCitation: itMatch[2].trim() };
  }

  // 4. Nếu câu hỏi bắt đầu bằng [Trích dẫn ...] trước chữ Câu X: e.g. "[Chuyên KHTN] Câu 1: ..."
  const preBracketMatch = text.match(/^\[([^\]]{3,90})\]\s*(?:(?:\\item\s+|\[?(?:Câu|CÂU|Bài)\s*\d+\]?[:\.]?\s*))([\s\S]*)$/i);
  if (preBracketMatch) {
    return { citation: preBracketMatch[1].trim(), promptWithoutCitation: preBracketMatch[2].trim() };
  }

  return { promptWithoutCitation: text };
}

export function parseExamFromLatexOrText(
  rawInput: string,
  grade: ExamGrade | number = 12,
  durationMinutes: number = 90,
  examTitle?: string
): ParsedExamResult {
  // Trích xuất siêu dữ liệu từ câu đầu đề/tiêu đề của văn bản nguồn nếu có
  const headerMeta = extractExamMetadataFromHeader(rawInput);

  const text = cleanRawLatexText(rawInput);
  const title = examTitle || headerMeta.detectedTitle || 'Đề Thi Toán THPT (Trích Xuất LaTeX / File)';
  const effectiveGrade: ExamGrade =
    grade === 'tong_hop'
      ? 'tong_hop'
      : normalizeExamGrade(grade || headerMeta.detectedGrade || 12);
  const effectiveDuration = Number(durationMinutes) || headerMeta.detectedDuration || 90;

  // Trích xuất bảng đáp án nếu có
  const tableAnswers = extractAnswerKeysFromTable(text);

  const questions: Question[] = [];

  // Loại bỏ vùng Bảng Đáp Án ở cuối văn bản nguồn (sau khi đã trích xuất tableAnswers ở trên) để tránh tách nhầm thành câu hỏi
  const bodyWithoutAnswerSection = text.replace(
    /(?:\\(?:sub)?section\*?\{(?:[^{}]|\{[^{}]*\})*(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s+(?:CHI\s+TIẾT|THAM\s+KHẢO|ĐỀ\s+THI|CHÍNH\s+THỨC)|HƯỚNG\s+DẪN\s+CHẤM)(?:[^{}]|\{[^{}]*\})*\}|(?:^|\n)\s*(?:\*\*|<b>)?\s*(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s+(?:CHI\s+TIẾT|THAM\s+KHẢO|ĐỀ\s+THI|CHÍNH\s+THỨC)|HƯỚNG\s+DẪN\s+CHẤM|BẢNG\s+TRẢ\s+LỜI)\b)[\s\S]*$/i,
    ''
  ).trim();

  // Tách các khối câu hỏi đa năng:
  // Hỗ trợ xen kẽ cả môi trường LaTeX (\begin{ex}...\end{ex}), \begin{enumerate} cấp 1, \cau, câu đánh số 1. 2. và thẻ \section*{PHẦN...}
  const envStartRegex = /\\begin\{(ex|bt|vd|cau|cauhoi|baitap|exercise|question|problem|quiz)\}(?:[ \t]*\[([^\]]*)\])?(?:[ \t]*\[([^\]]*)\])?/gi;
  const questionBoundaryRegex = /(?=(?:\\(?:sub)?section\*?\{|PHẦN\s+[IVX\d]+|(?:\r?\n|^)\s*(?:\\cau(?![a-zA-Z])|(?:\\textbf\{|\\bfseries\s+|{\\bf\s+|\*\*|<b>)?\s*(?:\\item\s+(?:\[[^\]]*\]\s*)?)?(?:(?:Câu|CÂU|Bài|BÀI|Ví\s+dụ|VD|Question|Q)\s*\d+|\[(?:Câu|CÂU|Bài|Question)\s*\d+\]|Dữ\s+kiện\s+sau|Dựa\s+vào\s+thông\s+tin|Trích\s+đoạn\s+sau|Thông\s+tin\s+chung)[\.:\-\/\s\)\b]|(?:\\textbf\{)?\d{1,2}\s*[\.\)]\s+(?=(?:Cho|Tìm|Tính|Xét|Trong|Một|Biết|Giá\s+trị|Hàm\s+số|Phương\s+trình|Bất\s+phương|Hệ|Số|Tập|Có|Gọi|Đồ\s+thị|Đường|Mặt|Hình|Khối|Thể\s+tích|Diện\s+tích|Xác\s+suất|Cấp\s+số|Với|Từ|Trên|Giả\s+sử|\$|\\[a-zA-Z])))))/gi;

  interface RawBlockItem {
    body: string;
    citation?: string;
  }
  const rawBlocks: RawBlockItem[] = [];

  const cleanEnvCitation = (c1?: string, c2?: string): string | undefined => {
    const candidates = [c1, c2].map((s) => (s || '').trim()).filter(Boolean);
    // Loại bỏ mã ID kiểu ex_test như [2D1H1-2], [0H2K3-1]
    const meaningful = candidates.filter((c) => !/^\d[A-Z]\d[YHKVG]\d(?:-\d+)?$/i.test(c));
    return meaningful[0];
  };

  const pushGapBlocks = (gapText: string, seenAnyBlock: boolean) => {
    const trimmedGap = gapText.trim();
    if (!trimmedGap || trimmedGap.length <= 5) return;
    const chunks = trimmedGap.split(questionBoundaryRegex);
    for (const c of chunks) {
      const t = c.trim();
      if (t.length <= 5) continue;
      // Bỏ qua phần đầu đề (tiêu đề sở/trường) đứng trước câu hỏi/phần thi đầu tiên nếu không có tín hiệu câu hỏi hay phân phần
      if (
        !seenAnyBlock &&
        rawBlocks.length === 0 &&
        !/\\section|PHẦN\s+[IVX\d]|(?:Câu|Bài|Question)\s*\d+|\\cau(?![a-zA-Z])|\\choice|\\begin\{tasks\}|Dữ\s+kiện|Dựa\s+vào/i.test(t)
      ) {
        continue;
      }
      rawBlocks.push({ body: t });
    }
  };

  // Trích xuất an toàn các môi trường \begin{ex}...\end{ex} ngay cả khi có khối quên \end{ex}
  const envSpans: Array<{ start: number; end: number; body: string; citation?: string }> = [];
  let startMatch: RegExpExecArray | null;
  const allEnvStarts: Array<{ index: number; bodyStart: number; envName: string; citation?: string }> = [];
  while ((startMatch = envStartRegex.exec(bodyWithoutAnswerSection)) !== null) {
    allEnvStarts.push({
      index: startMatch.index,
      bodyStart: startMatch.index + startMatch[0].length,
      envName: startMatch[1].toLowerCase(),
      citation: cleanEnvCitation(startMatch[2], startMatch[3]),
    });
  }

  for (let idx = 0; idx < allEnvStarts.length; idx++) {
    const cur = allEnvStarts[idx];
    const nextStartIdx = idx + 1 < allEnvStarts.length ? allEnvStarts[idx + 1].index : bodyWithoutAnswerSection.length;
    const searchSlice = bodyWithoutAnswerSection.slice(cur.bodyStart, nextStartIdx);
    const endRegex = new RegExp(`\\\\end\\{${cur.envName}\\}`, 'i');
    const endM = endRegex.exec(searchSlice);
    if (endM) {
      const spanEnd = cur.bodyStart + endM.index + endM[0].length;
      const body = searchSlice.slice(0, endM.index).trim();
      if (body.length > 8) {
        envSpans.push({ start: cur.index, end: spanEnd, body, citation: cur.citation });
      }
    } else {
      const body = searchSlice.trim();
      if (body.length > 8) {
        envSpans.push({ start: cur.index, end: nextStartIdx, body, citation: cur.citation });
      }
    }
  }

  let lastEnvEnd = 0;
  const hasEnvBlocks = envSpans.length > 0;
  for (const span of envSpans) {
    pushGapBlocks(bodyWithoutAnswerSection.slice(lastEnvEnd, span.start), rawBlocks.length > 0);
    rawBlocks.push({ body: span.body, citation: span.citation });
    lastEnvEnd = span.end;
  }

  if (hasEnvBlocks) {
    pushGapBlocks(bodyWithoutAnswerSection.slice(lastEnvEnd), rawBlocks.length > 0);
  }

  // Hỗ trợ đề viết trong \begin{enumerate}...\end{enumerate} cấp 1 (mỗi \item là một câu hỏi, có thể lồng \begin{enumerate} con)
  if (!hasEnvBlocks && bodyWithoutAnswerSection) {
    const topEnumStart = bodyWithoutAnswerSection.search(/\\begin\{enumerate\}/i);
    if (topEnumStart !== -1 && !/\\begin\{(?:ex|bt|vd|cau|cauhoi|baitap|exercise|question|problem|quiz)\}/i.test(bodyWithoutAnswerSection)) {
      const splitByTopEnum = (() => {
        const lines = bodyWithoutAnswerSection.split('\n');
        let depth = 0;
        const collected: string[] = [];
        let currentBuf: string[] = [];
        let seenQuestionItem = false;

        for (const line of lines) {
          const openEnums = (line.match(/\\begin\{enumerate\}/gi) || []).length;
          const closeEnums = (line.match(/\\end\{enumerate\}/gi) || []).length;
          const isTopItem = depth === 1 && /^\s*\\item(?:\s*\[[^\]]*\])?(?![a-zA-Z])/.test(line);

          if (isTopItem) {
            if (currentBuf.length > 0 && seenQuestionItem) {
              collected.push(currentBuf.join('\n').trim());
              currentBuf = [];
            } else if (currentBuf.length > 0 && !seenQuestionItem) {
              const preambleText = currentBuf.join('\n').replace(/\\begin\{enumerate\}(?:\[[^\]]*\])?/gi, '').trim();
              if (/\\(?:sub)?section|PHẦN\s+[IVX\d]/i.test(preambleText)) {
                collected.push(preambleText);
              }
              currentBuf = [];
            }
            seenQuestionItem = true;
            currentBuf.push(line.replace(/^\s*\\item(?:\s*\[[^\]]*\])?\s*/, ''));
          } else {
            const cleanedLine =
              depth === 0 && openEnums > 0
                ? line.replace(/\\begin\{enumerate\}(?:\[[^\]]*\])?/gi, '')
                : depth === 1 && closeEnums > 0
                ? line.replace(/\\end\{enumerate\}/gi, '')
                : line;
            if (cleanedLine.trim()) currentBuf.push(cleanedLine);
          }

          depth = Math.max(0, depth + openEnums - closeEnums);
        }

        if (currentBuf.length > 0 && seenQuestionItem) {
          collected.push(currentBuf.join('\n').trim());
        }

        return collected.filter((c) => c.length > 8);
      })();

      if (splitByTopEnum.length >= 2) {
        splitByTopEnum.forEach((b) => rawBlocks.push({ body: b }));
      }
    }
  }

  // Nếu không dùng môi trường hoàn chỉnh \begin{ex}...\end{ex} hoặc enumerate cấp 1
  if (!hasEnvBlocks && rawBlocks.length === 0 && bodyWithoutAnswerSection) {
    const splitByQuestion = bodyWithoutAnswerSection.split(questionBoundaryRegex);
    for (const b of splitByQuestion) {
      const trimmed = b.trim();
      if (trimmed.length > 8) {
        const headCitMatch = trimmed.match(/^\\begin\{(?:ex|bt|vd|cau|cauhoi|baitap|exercise|question|problem|quiz)\}(?:\[([^\]]*)\])?(?:\[([^\]]*)\])?([\s\S]*)$/i);
        if (headCitMatch) {
          rawBlocks.push({
            body: headCitMatch[3].replace(/\\end\{(?:ex|bt|vd|cau|cauhoi|baitap|exercise|question|problem|quiz)\}/gi, '').trim(),
            citation: cleanEnvCitation(headCitMatch[1], headCitMatch[2]),
          });
        } else {
          rawBlocks.push({ body: trimmed });
        }
      }
    }
  }

  // Nếu vẫn chưa tách được câu nào mà văn bản có nhiều đoạn, thử tách theo dòng trống kép \n\n
  if (rawBlocks.length === 0 && bodyWithoutAnswerSection.length > 15) {
    const paragraphs = bodyWithoutAnswerSection.split(/\n\s*\n+/);
    for (const p of paragraphs) {
      const trimmed = p.trim();
      if (trimmed.length > 10) {
        rawBlocks.push({ body: trimmed });
      }
    }
  }

  let activeSectionPart: 'part_1_mcq' | 'part_2_true_false' | 'part_3_short_answer' | 'part_4_essay' = 'part_1_mcq';
  let activeSharedContext: SharedContextInfo | null = null;
  let part1LocalCount = 0;
  let part2LocalCount = 0;
  let part3LocalCount = 0;
  let part4LocalCount = 0;
  let globalCount = 0;

  for (let bIdx = 0; bIdx < rawBlocks.length; bIdx++) {
    const blockItem = rawBlocks[bIdx];
    let block = blockItem.body;
    let inQuestionCitation = blockItem.citation;
    const lowerBlock = block.toLowerCase();

    // 1. Nhận diện và chuyển đổi section chỉ khi đầu khối là tiêu đề PHẦN / \section rõ ràng
    const headerScope = block.split(/\r?\n/)[0].toLowerCase();
    const looksLikeSectionHeader =
      /^\s*(?:\\(?:sub)?section\*?\{|phần\s+[ivx\d])/i.test(block) ||
      (!inQuestionCitation && block.length < 180 && !/(?:Câu|Bài|Question)\s*\d+|\\choice/i.test(block));
    if (looksLikeSectionHeader) {
      if (
        headerScope.includes('phần iv') ||
        headerScope.includes('phần 4') ||
        headerScope.includes('tự luận') ||
        headerScope.includes('essay')
      ) {
        activeSectionPart = 'part_4_essay';
        activeSharedContext = null;
      } else if (
        headerScope.includes('phần iii') ||
        headerScope.includes('phần 3') ||
        headerScope.includes('trả lời ngắn') ||
        headerScope.includes('điền đáp số') ||
        headerScope.includes('short answer')
      ) {
        activeSectionPart = 'part_3_short_answer';
        activeSharedContext = null;
      } else if (
        headerScope.includes('phần ii') ||
        headerScope.includes('phần 2') ||
        headerScope.includes('đúng sai') ||
        headerScope.includes('đúng/sai') ||
        headerScope.includes('true/false')
      ) {
        activeSectionPart = 'part_2_true_false';
        activeSharedContext = null;
      } else if (
        headerScope.includes('phần i') ||
        headerScope.includes('phần 1') ||
        headerScope.includes('nhiều phương án') ||
        headerScope.includes('trắc nghiệm 4 lựa chọn')
      ) {
        activeSectionPart = 'part_1_mcq';
        activeSharedContext = null;
      }
    }

    // 2. Kiểm tra xem block này có phải CHỈ LÀ LỜI DẪN / HƯỚNG DẪN QUY CHẾ PHẦN THI không
    if (isPureSectionInstruction(block)) {
      continue; // Bỏ qua, không tạo câu hỏi giả mạo
    }

    // 3. Kiểm tra xem block này có phải là LỜI DẪN CHUNG / ĐOẠN TRÍCH DẪN DÙNG CHO NHIỀU CÂU HỎI không
    const detectedShared = extractSharedContextBlock(block);
    if (detectedShared) {
      activeSharedContext = detectedShared;
      continue; // Lưu dữ kiện chung và chuyển sang câu hỏi kế tiếp
    }

    // 4. Nếu block có chứa tiêu đề phần thi ở đầu và theo sau là câu hỏi, ta giữ lại câu hỏi
    let strippedHeader = block.trim();
    const leadingSectionMatch = strippedHeader.match(/^\\(?:sub)?section\*?(?=\s*(?:\[|\{))/i);
    if (leadingSectionMatch) {
      const secExtracted = extractBalancedBracesWithEnd(strippedHeader, leadingSectionMatch[0].length, 1);
      if (secExtracted.groups.length > 0 && secExtracted.endIndex > leadingSectionMatch[0].length) {
        strippedHeader = strippedHeader.slice(secExtracted.endIndex).trim();
      }
    }
    strippedHeader = strippedHeader.replace(/^PHẦN\s+[IVX\d]+[^\n\r]*/i, '').trim();

    if (!strippedHeader || strippedHeader.length < 8) {
      continue;
    }

    const declaredNumMatch = strippedHeader.match(
      /^(?:\\textbf\{)?(?:Câu|CÂU|Bài|BÀI|Ví\s+dụ|VD|Question|Q)\s*(\d{1,3})|^(?:\\textbf\{)?(\d{1,3})\s*[\.\)]/i
    );
    const declaredQuestionNumber = declaredNumMatch
      ? parseInt(declaredNumMatch[1] || declaredNumMatch[2], 10)
      : undefined;

    let questionBody = strippedHeader;
    let explanationText = 'Lời giải chi tiết áp dụng chuẩn kiến thức GDPT 2018.';

    // 5. Tách trích dẫn ở đầu câu hỏi nếu chưa có trích dẫn từ \begin{ex}[...]
    if (!inQuestionCitation) {
      const citResult = extractInQuestionCitation(questionBody);
      if (citResult.citation) {
        inQuestionCitation = citResult.citation;
        questionBody = citResult.promptWithoutCitation;
      }
    }

    // 6. Tách phần lời giải \loigiai{...}, \begin{loigiai}...\end{loigiai} hoặc Lời giải:... và trích xuất trước lệnh \shortans/\dapso nếu nằm trong lời giải
    let shortAnsFromExplCmd = '';
    const loigiaiEnvMatch = questionBody.match(/\\begin\{(loigiai|huongdan)\}([\s\S]*?)\\end\{\1\}/i);
    if (loigiaiEnvMatch && loigiaiEnvMatch.index !== undefined) {
      const rawExpl = loigiaiEnvMatch[2].trim();
      const cmdInExpl = extractShortAnswerCommand(rawExpl);
      if (cmdInExpl?.value) shortAnsFromExplCmd = cmdInExpl.value;
      explanationText = (cmdInExpl ? cmdInExpl.strippedText : rawExpl) || explanationText;
      questionBody = (
        questionBody.slice(0, loigiaiEnvMatch.index) +
        '\n' +
        questionBody.slice(loigiaiEnvMatch.index + loigiaiEnvMatch[0].length)
      ).trim();
    } else {
      const loigiaiMatch = questionBody.match(/\\(?:loigiai|huongdan)(?![a-zA-Z])/);
      if (loigiaiMatch && loigiaiMatch.index !== undefined) {
        const loigiaiIdx = loigiaiMatch.index;
        const extractedLoigiai = extractBalancedBracesWithEnd(questionBody, loigiaiIdx + loigiaiMatch[0].length, 1);
        if (extractedLoigiai.groups.length > 0 && extractedLoigiai.endIndex > loigiaiIdx) {
          const rawExpl = extractedLoigiai.groups[0].trim();
          const cmdInExpl = extractShortAnswerCommand(rawExpl);
          if (cmdInExpl?.value) shortAnsFromExplCmd = cmdInExpl.value;
          explanationText = (cmdInExpl ? cmdInExpl.strippedText : rawExpl) || explanationText;
          questionBody = (
            questionBody.slice(0, loigiaiIdx) +
            '\n' +
            questionBody.slice(extractedLoigiai.endIndex)
          ).trim();
        } else {
          questionBody = questionBody.slice(0, loigiaiIdx).trim();
        }
      } else {
        const lgTextMatch = questionBody.match(/(?:Lời giải|Hướng dẫn giải|HDG|HD)\s*[:\.]\s*([\s\S]*)$/i);
        if (lgTextMatch && lgTextMatch.index !== undefined) {
          const tailLg = lgTextMatch[1].trim();
          const cmdInExpl = extractShortAnswerCommand(tailLg);
          if (cmdInExpl?.value) shortAnsFromExplCmd = cmdInExpl.value;
          explanationText = (cmdInExpl ? cmdInExpl.strippedText : tailLg) || explanationText;
          questionBody = questionBody.slice(0, lgTextMatch.index).trim();
        }
      }
    }

    // 7. Kiểm tra cấu trúc câu hỏi thực tế để phân loại chính xác
    const hasChoiceTF =
      /\\(?:choiceTF|TrueTF|FalseTF)(?![a-zA-Z])/.test(questionBody) ||
      /\\begin\{itemchoice\}/i.test(questionBody);
    const hasItemChoiceEnv = /\\begin\{itemchoice\}/i.test(questionBody);
    const hasChoice = /\\choice(?![a-zA-Z])/.test(questionBody) && !hasChoiceTF;
    const hasTasks = /\\begin\{(?:tasks|listEX)\}/i.test(questionBody);
    const enumMatch = questionBody.match(/\\begin\{enumerate\}(?:\[([^\]]*)\])?([\s\S]*?)\\end\{enumerate\}/i);
    const enumOptSpec = enumMatch?.[1] || '';
    const enumInner = enumMatch?.[2] || '';
    const enumItemsPreview = enumMatch
      ? enumInner.split(/\\item\s*(?:\[[^\]]*\])?/gi).map((t) => t.trim()).filter(Boolean)
      : [];
    const enumHasTfMarkers =
      enumItemsPreview.some((it) =>
        /\\(?:False|TrueTF|FalseTF)(?![a-zA-Z])|\((?:Đúng|Sai|Đ|S)\)|\[(?:Đúng|Sai|Đ|S)\]/i.test(it)
      ) ||
      enumItemsPreview.filter((it) => /\\True(?![a-zA-Z])/.test(it)).length >= 2;
    const hasEnumTf = Boolean(
      enumMatch &&
        ((/a/.test(enumOptSpec) && !/A/.test(enumOptSpec)) ||
          (enumOptSpec === '' &&
            (activeSectionPart === 'part_2_true_false' || enumHasTfMarkers) &&
            enumItemsPreview.length >= 2))
    );
    const hasEnumMcq = Boolean(
      enumMatch &&
        !hasEnumTf &&
        (/A/.test(enumOptSpec) || (enumOptSpec === '' && enumItemsPreview.length >= 4 && activeSectionPart !== 'part_2_true_false'))
    );
    const quickMcqExtract = !hasChoice && !hasTasks && !hasEnumMcq ? extractMcqOptionsFromText(questionBody) : null;
    const quickTfExtract = !hasChoiceTF && !hasEnumTf ? extractTfStatementsFromText(questionBody) : null;
    const hasSubABCD =
      hasEnumTf ||
      hasItemChoiceEnv ||
      (quickTfExtract ? quickTfExtract.items.length >= 3 : false) ||
      /(?:^|\n|\s{2,}|\t)\s*(?:\\textbf\{|{\\bf\s+|\*\*|<b>|\\item\s*(?:\[[^\]]*\]\s*)?)?\s*(?:[a-d]\s*[\)\.\:\-\/]|\\?[a-d]\s*[\)]|\([a-d]\)|\[[a-d]\])/.test(questionBody) ||
      questionBody.includes('(Đúng)') ||
      questionBody.includes('(Sai)') ||
      questionBody.includes('[Đúng]') ||
      questionBody.includes('[Sai]');
    const hasMcqABCD =
      hasEnumMcq ||
      (quickMcqExtract ? quickMcqExtract.options.length >= 3 : false) ||
      /(?:^|\s{2,}|\n|\t)\s*(?:\\textbf\{|{\\bf\s+|\*\*|\*|<b>|\\item\s*(?:\[[^\]]*\]\s*)?)?\s*(?:[A-D]\s*[\.\:\-\/\)]|\([A-D]\)|\[[A-D]\])/.test(questionBody);
    const hasShortAns =
      Boolean(shortAnsFromExplCmd) ||
      /\\(?:shortans|dapso|kq|tlngan|traloi)(?![a-zA-Z])|\\begin\{(?:shortans|dapso|kq)\}/i.test(questionBody) ||
      /(?:Đáp\s*(?:án|số)|Kết\s*quả|Trả\s*lời)\s*(?:là|bằng|:)?\s*[:\.]?\s*\$?\s*[-+]?\d+/i.test(questionBody);

    let determinedPart = activeSectionPart;
    if (hasChoiceTF || (hasSubABCD && !hasChoice && !hasTasks && !hasMcqABCD)) {
      determinedPart = 'part_2_true_false';
    } else if (hasChoice || hasTasks || (hasMcqABCD && !hasSubABCD)) {
      determinedPart = 'part_1_mcq';
    } else if (hasShortAns && !hasChoice && !hasSubABCD && !hasMcqABCD && activeSectionPart !== 'part_4_essay') {
      determinedPart = 'part_3_short_answer';
    }

    // Hàm tiện ích: Gắn trích dẫn nguồn và lời dẫn dữ kiện chung vào prompt của câu hỏi
    const formatFullPrompt = (rawPrompt: string): string => {
      let result = rawPrompt
        .replace(/^(?:\\cau(?:\s*\[[^\]]*\])?(?![a-zA-Z])\s*|\\item\s*(?:\[[^\]]*\])?\s*|\\textbf\{(?:Câu|CÂU|Bài|BÀI)\s*\d+[\.:\)]?\}\s*|\*\*(?:Câu|CÂU|Bài|BÀI)\s*\d+[\.:\)]?\*\*\s*|\[?(?:Câu|CÂU|Bài|BÀI|Question|Q)\s*\d+\]?[:\.\)]?\s*|(?:\\textbf\{)?\d{1,2}\s*[\.\)]\s*\}?\s*)/i, '')
        .replace(/\\end\{(?:ex|bt|vd|cau|cauhoi|baitap|exercise|question|problem|quiz)\}/gi, '')
        .trim();

      // Nếu câu có trích dẫn nguồn riêng (In-question citation)
      if (inQuestionCitation) {
        result = `[Trích dẫn: ${inQuestionCitation}]\n${result}`;
      }

      // Nếu có dữ kiện/lời dẫn chung đang áp dụng
      if (activeSharedContext && activeSharedContext.remainingQuestions > 0) {
        result = `[Dữ kiện trích dẫn chung]: ${activeSharedContext.text}\n\n${result}`;
        activeSharedContext.remainingQuestions--;
        if (activeSharedContext.remainingQuestions <= 0) {
          activeSharedContext = null;
        }
      }

      return result;
    };

    // Hàm phụ trợ làm sạch nội dung phương án lựa chọn
    const cleanOptText = (txt: string): { clean: string; isTrue: boolean } => {
      let isTrue = false;
      let t = (txt || '').trim();
      if (t.includes('\\True') || t.includes('(Đúng)') || t.includes('[Đúng]') || t.startsWith('*')) {
        isTrue = true;
      }
      t = t
        .replace(/\\True(?![a-zA-Z])/g, '')
        .replace(/\\textbf\{[A-D]\.?\}/gi, '')
        .replace(/\((?:Đúng|Sai)\)/gi, '')
        .replace(/\[(?:Đúng|Sai)\]/gi, '')
        .trim();
      t = unwrapBalancedOuterBraces(t);
      return { clean: t, isTrue };
    };

    // ==========================================
    // 1. XỬ LÝ PHẦN 1: MCQ 4 PHƯƠNG ÁN LỰA CHỌN
    // ==========================================
    if (determinedPart === 'part_1_mcq') {
      let prompt = '';
      let optA = '', optB = '', optC = '', optD = '';
      let correct: 'A' | 'B' | 'C' | 'D' = 'A';

      if (hasChoice) {
        const choiceMatch = questionBody.match(/\\choice(?![a-zA-Z])/);
        const choiceIdx = choiceMatch?.index ?? questionBody.indexOf('\\choice');
        prompt = questionBody.slice(0, choiceIdx);
        const optionsBraces = extractBalancedBraces(questionBody, choiceIdx + (choiceMatch?.[0]?.length || 7), 4);
        if (optionsBraces.length >= 2) {
          const resA = cleanOptText(optionsBraces[0] || '');
          const resB = cleanOptText(optionsBraces[1] || '');
          const resC = cleanOptText(optionsBraces[2] || '');
          const resD = cleanOptText(optionsBraces[3] || '');
          optA = resA.clean; if (resA.isTrue) correct = 'A';
          optB = resB.clean; if (resB.isTrue) correct = 'B';
          optC = resC.clean; if (resC.isTrue) correct = 'C';
          optD = resD.clean; if (resD.isTrue) correct = 'D';
        }
      } else if (hasTasks) {
        const tasksMatch = questionBody.match(/\\begin\{(?:tasks|listEX)\}(?:\[[^\]]*\])?(?:\([^)]*\))?([\s\S]*?)\\end\{(?:tasks|listEX)\}/i);
        if (tasksMatch) {
          prompt = questionBody.slice(0, tasksMatch.index);
          const taskItems = tasksMatch[1]
            .split(/\\task(?:\s*\[[^\]]*\])?|\\item(?:\s*\[[^\]]*\])?/gi)
            .map((t) => t.trim())
            .filter(Boolean);
          if (taskItems.length >= 4) {
            const resA = cleanOptText(taskItems[0]);
            const resB = cleanOptText(taskItems[1]);
            const resC = cleanOptText(taskItems[2]);
            const resD = cleanOptText(taskItems[3]);
            optA = resA.clean; if (resA.isTrue) correct = 'A';
            optB = resB.clean; if (resB.isTrue) correct = 'B';
            optC = resC.clean; if (resC.isTrue) correct = 'C';
            optD = resD.clean; if (resD.isTrue) correct = 'D';
          }
        }
      } else if (hasEnumMcq && enumMatch) {
        prompt = questionBody.slice(0, enumMatch.index);
        const enumItems = enumMatch[2].split(/\\item\s*(?:\[[^\]]*\])?/gi).map((t) => t.trim()).filter(Boolean);
        if (enumItems.length >= 4) {
          const stripMcqLabelPrefix = (s: string) => s.replace(/^(?:\\textbf\{)?(?:[A-D]\s*[\.\:\)]|\([A-D]\)|\[[A-D]\])\}?\s*/i, '').trim();
          const resA = cleanOptText(stripMcqLabelPrefix(enumItems[0]));
          const resB = cleanOptText(stripMcqLabelPrefix(enumItems[1]));
          const resC = cleanOptText(stripMcqLabelPrefix(enumItems[2]));
          const resD = cleanOptText(stripMcqLabelPrefix(enumItems[3]));
          optA = resA.clean; if (resA.isTrue) correct = 'A';
          optB = resB.clean; if (resB.isTrue) correct = 'B';
          optC = resC.clean; if (resC.isTrue) correct = 'C';
          optD = resD.clean; if (resD.isTrue) correct = 'D';
        }
      } else {
        const cleanFallbackBody = questionBody
          .replace(/\\begin\{(?:enumerate|itemize|tasks|listEX)\}(?:\[[^\]]*\])?(?:\([^)]*\))?/gi, '\n')
          .replace(/\\end\{(?:enumerate|itemize|tasks|listEX)\}/gi, '');
        // Tách A. B. C. D. thông minh (ưu tiên bộ tách chuỗi có thứ tự A->B->C->D, dự phòng regex LaTeX/HTML)
        if (quickMcqExtract && quickMcqExtract.options.length >= 3 && !/\\textbf\{|\\bf\b|<b>|\\item/i.test(cleanFallbackBody)) {
          prompt = quickMcqExtract.prompt;
          for (const opt of quickMcqExtract.options) {
            const { clean, isTrue } = cleanOptText(opt.text);
            if (opt.key === 'A') { optA = clean; if (isTrue) correct = 'A'; }
            else if (opt.key === 'B') { optB = clean; if (isTrue) correct = 'B'; }
            else if (opt.key === 'C') { optC = clean; if (isTrue) correct = 'C'; }
            else if (opt.key === 'D') { optD = clean; if (isTrue) correct = 'D'; }
          }
        }
        if (!optA || !optB) {
          const optSplitRegex = /(?=(?:^|\n|\s{2,}|\t)\s*(?:\\textbf\{|{\\bf\s+|\*\*|\*|<b>|\\item\s*(?:\[[^\]]*\]\s*)?)?\s*(?:[A-D]\s*[\.\:\-\/\)]|\([A-D]\)|\[[A-D]\]))/;
          const parts = cleanFallbackBody.split(optSplitRegex);
          if (parts.length >= 2) {
            prompt = parts[0];
            for (let i = 1; i < parts.length; i++) {
              const p = parts[i].trim();
              const optMatch = p.match(/^(?:\\textbf\{|{\\bf\s+|\*\*|\*|<b>|\\item\s*(?:\[[^\]]*\]\s*)?)?\s*(?:([A-D])\s*[\.\:\-\/\)]|\(([A-D])\)|\[([A-D])\])\s*\}?\s*([\s\S]*)$/);
              if (optMatch) {
                const key = (optMatch[1] || optMatch[2] || optMatch[3]).toUpperCase();
                const { clean, isTrue } = cleanOptText(optMatch[4] || '');
                if (key === 'A') { optA = clean; if (isTrue) correct = 'A'; }
                else if (key === 'B') { optB = clean; if (isTrue) correct = 'B'; }
                else if (key === 'C') { optC = clean; if (isTrue) correct = 'C'; }
                else if (key === 'D') { optD = clean; if (isTrue) correct = 'D'; }
              }
            }
          }
        }
        if ((!optA || !optB) && quickMcqExtract && quickMcqExtract.options.length >= 2) {
          prompt = prompt || quickMcqExtract.prompt;
          for (const opt of quickMcqExtract.options) {
            if (opt.key === 'A' && !optA) optA = opt.text;
            if (opt.key === 'B' && !optB) optB = opt.text;
            if (opt.key === 'C' && !optC) optC = opt.text;
            if (opt.key === 'D' && !optD) optD = opt.text;
          }
        }
      }

      part1LocalCount++;
      globalCount++;

      // Đối chiếu đáp án từ câu hỏi hoặc bảng đáp án (hỗ trợ cả số câu cục bộ và toàn cục)
      const ansMatch = questionBody.match(/(?:Đáp án|Chọn|Key|ĐÁP ÁN)\s*[:\.]?\s*([A-D])/i);
      if (ansMatch) {
        correct = ansMatch[1].toUpperCase() as any;
      } else if (tableAnswers.byPart?.part_1_mcq[part1LocalCount]) {
        correct = tableAnswers.byPart.part_1_mcq[part1LocalCount];
      } else if (tableAnswers.mcqAnswers[part1LocalCount]) {
        correct = tableAnswers.mcqAnswers[part1LocalCount];
      } else if (tableAnswers.mcqAnswers[globalCount]) {
        correct = tableAnswers.mcqAnswers[globalCount];
      }

      if (optA || optB || optC || optD || (hasChoice && prompt.trim().length > 5)) {
        questions.push({
          id: `q_p1_${Date.now()}_${globalCount}`,
          part: 'part_1_mcq',
          questionNumber: globalCount,
          prompt: formatFullPrompt(prompt || 'Chọn phương án đúng nhất trong các phương án sau:'),
          options: [
            { key: 'A' as const, text: optA || 'Phương án A' },
            { key: 'B' as const, text: optB || 'Phương án B' },
            { key: 'C' as const, text: optC || 'Phương án C' },
            { key: 'D' as const, text: optD || 'Phương án D' },
          ],
          correctAnswer: correct,
          explanation: explanationText,
          points: 0.25,
        });
        continue;
      }
    }

    // ==========================================
    // 2. XỬ LÝ PHẦN 2: TRẮC NGHIỆM ĐÚNG / SAI (4 Ý a, b, c, d)
    // ==========================================
    if (determinedPart === 'part_2_true_false') {
      let prompt = '';
      const subItems: any[] = [];

      let hasExplicitTfMarkersInStem = false;
      const resolveTfItemCorrectness = (rawItemsList: string[], itemRaw: string): boolean => {
        const trueRe = /\\(?:True|TrueTF|dung)(?![a-zA-Z])|\(\s*(?:Đúng|True|Đ)\s*\)|\[\s*(?:Đúng|True|Đ)\s*\]|\|\s*(?:Đúng|Đ|✓)\s*(?:\||$)|^\s*\*\s*/i;
        const falseRe = /\\(?:False|FalseTF|sai)(?![a-zA-Z])|\(\s*(?:Sai|S|False|F)\s*\)|\[\s*(?:Sai|S|False|F)\s*\]|\|\s*(?:Sai|S)\s*(?:\||$)/i;
        const hasAnyExplicitTag = rawItemsList.some((x) => trueRe.test(x) || falseRe.test(x));
        if (hasAnyExplicitTag) hasExplicitTfMarkersInStem = true;
        const hasAnyExplicitTrue = rawItemsList.some((x) => trueRe.test(x));
        const hasItemTrue = trueRe.test(itemRaw);
        const hasItemFalse = falseRe.test(itemRaw);
        if (hasItemFalse) return false;
        if (hasAnyExplicitTrue) return hasItemTrue;
        return true;
      };

      const cleanTfItemText = (raw: string): string =>
        unwrapBalancedOuterBraces(
          raw
            .replace(/^\s*\*\s*/, '')
            .replace(/\\(?:True|False|TrueTF|FalseTF|dung|sai)(?![a-zA-Z])/gi, '')
            .replace(/^(?:[a-d]\s*[\)\.]\s*)/i, '')
            .replace(/\((?:Đúng|Sai|Đ|S|True|False)\)/gi, '')
            .replace(/\[(?:Đúng|Sai|Đ|S|True|False)\]/gi, '')
            .replace(/\|\s*(?:Đúng|Sai|Đ|S|✓)?\s*(?:\||$)/gi, '')
            .trim()
        );

      if (hasItemChoiceEnv) {
        const icMatch = questionBody.match(/\\begin\{itemchoice\}([\s\S]*?)\\end\{itemchoice\}/i);
        if (icMatch) {
          prompt = questionBody.slice(0, icMatch.index);
          const icItems = icMatch[1].split(/\\itemch(?![a-zA-Z])(?:\s*\[[^\]]*\])?|\\item(?:\s*\[[^\]]*\])?/gi).map((t) => t.trim()).filter(Boolean).slice(0, 4);
          const subKeys = ['a', 'b', 'c', 'd'];
          icItems.forEach((itemRaw, idx) => {
            const isCorrect = resolveTfItemCorrectness(icItems, itemRaw);
            const cleanText = cleanTfItemText(itemRaw);
            subItems.push({
              id: `tf_${subKeys[idx]}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              subKey: subKeys[idx],
              text: cleanText || `Mệnh đề ${subKeys[idx].toUpperCase()}`,
              isCorrect,
            });
          });
        }
      } else if (hasChoiceTF) {
        const choiceTfMatch = questionBody.match(/\\(?:choiceTF|TrueTF|FalseTF)(?![a-zA-Z])/);
        const choiceTfIdx = choiceTfMatch?.index ?? questionBody.indexOf('\\choiceTF');
        prompt = questionBody.slice(0, choiceTfIdx);
        const tfBraces = extractBalancedBraces(questionBody, choiceTfIdx + (choiceTfMatch?.[0]?.length || 9), 4);
        const subKeys = ['a', 'b', 'c', 'd'];
        tfBraces.forEach((bText, idx) => {
          const isCorrect = resolveTfItemCorrectness(tfBraces, bText);
          const cleanText = cleanTfItemText(bText);
          subItems.push({
            id: `tf_${subKeys[idx]}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            subKey: subKeys[idx],
            text: cleanText || `Mệnh đề ${subKeys[idx].toUpperCase()}`,
            isCorrect,
          });
        });
      } else if (hasEnumTf && enumMatch) {
        prompt = questionBody.slice(0, enumMatch.index);
        const tfItems = enumMatch[2].split(/\\item\s*(?:\[[^\]]*\])?/gi).map((t) => t.trim()).filter(Boolean).slice(0, 4);
        const subKeys = ['a', 'b', 'c', 'd'];
        tfItems.forEach((itemRaw, idx) => {
          const isCorrect = resolveTfItemCorrectness(tfItems, itemRaw);
          const cleanText = cleanTfItemText(itemRaw);
          subItems.push({
            id: `tf_${subKeys[idx]}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            subKey: subKeys[idx],
            text: cleanText || `Mệnh đề ${subKeys[idx].toUpperCase()}`,
            isCorrect,
          });
        });
      } else {
        if (quickTfExtract && quickTfExtract.items.length >= 3 && !/\\textbf\{|\\bf\b|<b>|\\item/i.test(questionBody)) {
          prompt = quickTfExtract.prompt;
          if (quickTfExtract.items.some((it) => it.isCorrect !== undefined)) {
            hasExplicitTfMarkersInStem = true;
          }
          quickTfExtract.items.forEach((it) => {
            if (it.text) {
              subItems.push({
                id: `tf_${it.subKey}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                subKey: it.subKey,
                text: it.text,
                isCorrect: it.isCorrect !== undefined ? it.isCorrect : true,
              });
            }
          });
        }
        if (subItems.length < 3) {
          subItems.length = 0;
          hasExplicitTfMarkersInStem = false;
          // Tách chính xác các ý a), b), c), d) hỗ trợ \textbf{a)}, **a)**, \item a), a., a)...
          const tfSplitRegex = /(?=(?:^|\n|\s{2,}|\t)\s*(?:\\textbf\{|{\\bf\s+|\*\*|<b>|\\item\s*(?:\[[^\]]*\]\s*)?)?\s*(?:[a-d]\s*[\)\.\:\-\/]|\\?[a-d]\s*[\)]|\([a-d]\)|\[[a-d]\]))/;
          const chunks = questionBody.split(tfSplitRegex);
          if (chunks.length > 1) {
            prompt = chunks[0];
            const rawChunks = chunks.slice(1).map((c) => c.trim());
            const anyExplicitTrue = rawChunks.some((c) =>
              /\\(?:True|TrueTF|dung)(?![a-zA-Z])|\(\s*(?:Đúng|True|Đ)\s*\)|\[\s*(?:Đúng|True|Đ)\s*\]|\|\s*(?:Đúng|Đ|✓)\s*(?:\||$)/i.test(c)
            );
            const anyExplicitFalse = rawChunks.some((c) =>
              /\\(?:False|FalseTF|sai)(?![a-zA-Z])|\(\s*(?:Sai|S|False|F)\s*\)|\[\s*(?:Sai|S|False|F)\s*\]|\|\s*(?:Sai|S)\s*(?:\||$)/i.test(c)
            );
            hasExplicitTfMarkersInStem = anyExplicitTrue || anyExplicitFalse;

            for (let i = 0; i < rawChunks.length; i++) {
              const chunk = rawChunks[i];
              const chunkMatch = chunk.match(/^(?:\\textbf\{|{\\bf\s+|\*\*|<b>|\\item\s*(?:\[[^\]]*\]\s*)?)?\s*(?:([a-d])\s*[\)\.\:\-\/]|\\?([a-d])\s*[\)]|\(([a-d])\)|\[([a-d])\])\s*\}?\s*([\s\S]*)$/);
              if (chunkMatch) {
                const subKey = (chunkMatch[1] || chunkMatch[2] || chunkMatch[3] || chunkMatch[4]).toLowerCase();
                const rawItemText = chunkMatch[5].trim();
                const hasTrueTag =
                  /\\(?:True|TrueTF|dung)(?![a-zA-Z])|\(\s*(?:Đúng|True|Đ)\s*\)|\[\s*(?:Đúng|True|Đ)\s*\]|\|\s*(?:Đúng|Đ|✓)\s*(?:\||$)/i.test(rawItemText);
                const hasFalseTag =
                  /\\(?:False|FalseTF|sai)(?![a-zA-Z])|\(\s*(?:Sai|S|False|F)\s*\)|\[\s*(?:Sai|S|False|F)\s*\]|\|\s*(?:Sai|S)\s*(?:\||$)/i.test(rawItemText) ||
                  /[\-–:\s]\s*(?:Sai)\s*$/i.test(rawItemText);
                const isCorrect = hasFalseTag ? false : anyExplicitTrue ? hasTrueTag : true;

                const itemText = cleanTfItemText(rawItemText);

                if (itemText) {
                  subItems.push({
                    id: `tf_${subKey}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    subKey: subKey as any,
                    text: itemText,
                    isCorrect,
                  });
                }
              }
            }
          }
        }
      }

      part2LocalCount++;
      globalCount++;

      // Đối chiếu bảng đáp án Phần II (hỗ trợ cả part2LocalCount 1, 2, 3, 4, globalCount, và lời giải chi tiết \loigiai)
      const activeTfKey =
        tableAnswers.byPart?.part_2_true_false[part2LocalCount] ||
        tableAnswers.tfAnswers[part2LocalCount] ||
        tableAnswers.tfAnswers[globalCount];
      if (activeTfKey) {
        subItems.forEach((item) => {
          if (activeTfKey[item.subKey] !== undefined) {
            item.isCorrect = activeTfKey[item.subKey];
          }
        });
      } else if (!hasExplicitTfMarkersInStem) {
        const explTfKey =
          extractTfAnswersFromExplanation(explanationText) ||
          extractTfAnswersFromExplanation(questionBody);
        if (explTfKey) {
          subItems.forEach((item) => {
            if (explTfKey[item.subKey as 'a' | 'b' | 'c' | 'd'] !== undefined) {
              item.isCorrect = explTfKey[item.subKey as 'a' | 'b' | 'c' | 'd'];
            }
          });
        }
      }

      if (subItems.length > 0) {
        const presentKeys = subItems.map((s) => s.subKey);
        ['a', 'b', 'c', 'd'].forEach((k) => {
          if (!presentKeys.includes(k)) {
            subItems.push({
              id: `tf_${k}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              subKey: k as any,
              text: `Mệnh đề toán học liên quan đến câu hỏi (${k.toUpperCase()}).`,
              isCorrect: k === 'a' || k === 'b',
            });
          }
        });

        questions.push({
          id: `q_p2_${Date.now()}_${globalCount}`,
          part: 'part_2_true_false',
          questionNumber: globalCount,
          prompt: formatFullPrompt(prompt || 'Cho giả thiết toán học sau. Xét tính đúng/sai của các mệnh đề:'),
          items: subItems.slice(0, 4),
          explanation: explanationText,
          points: 1.0,
        });
        continue;
      }
    }

    // ==========================================
    // 3. XỬ LÝ PHẦN 4: CÂU HỎI TỰ LUẬN
    // ==========================================
    if (determinedPart === 'part_4_essay' && !hasChoice && !hasSubABCD && !hasMcqABCD) {
      part4LocalCount++;
      globalCount++;
      const formattedPrompt = formatFullPrompt(questionBody || 'Trình bày lời giải chi tiết cho bài toán sau:');
      if (formattedPrompt.length > 5) {
        questions.push({
          id: `q_p4_${Date.now()}_${globalCount}`,
          part: 'part_4_essay',
          questionNumber: globalCount,
          prompt: formattedPrompt,
          sampleAnswer: explanationText,
          explanation: explanationText,
          points: 2.0,
        });
        continue;
      }
    }

    // ==========================================
    // 4. XỬ LÝ PHẦN 3: TRẮC NGHIỆM TRẢ LỜI NGẮN
    // ==========================================
    const isMathQuestionSentence =
      /(?:tính|tìm|bao\s+nhiêu|hỏi|giá\s+trị|đáp\s+án|đáp\s+số|kết\s+quả|bằng|nghiệm|cho|thể\s+tích|khoảng\s+cách|đạo\s+hàm|tích\s+phân|nguyên\s+hàm|tọa\s+độ|xác\s+suất|hàm\s+số|\?|\$)/i.test(questionBody);

    if (determinedPart === 'part_3_short_answer' || (!hasChoice && !hasSubABCD && !hasMcqABCD && isMathQuestionSentence)) {
      let prompt = questionBody;
      let ans = '';

      // 1. Ưu tiên lệnh LaTeX \shortans{...}, \dapso{...}, \kq{...} trong thân câu hỏi hoặc trong \loigiai{...}
      const cmdInBody = extractShortAnswerCommand(questionBody);
      if (cmdInBody) {
        prompt = cmdInBody.strippedText;
        if (cmdInBody.value) {
          ans = cmdInBody.value;
        }
      }
      if (!ans && shortAnsFromExplCmd) {
        ans = shortAnsFromExplCmd;
      }

      // 2. Nếu chưa có lệnh \shortans, tìm nhãn tường minh "Đáp số: ...", "Đáp án: ...", "Kết quả: ..." trong thân câu (KHÔNG bắt dấu "=" của phương trình)
      if (!ans) {
        const normalizedBodyForAns = prompt
          .replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
          .replace(/\{,\}/g, '.');
        const bodyExplicitMatches = Array.from(
          normalizedBodyForAns.matchAll(
            /(?:Đáp\s*(?:án|số)|Kết\s*quả|Trả\s*lời|KQ|ĐA)\s*(?:là|bằng|:)?\s*[:\.]?\s*\$?\s*([-+]?\d+(?:[\.,]\d+|\/\d+)?)\s*\$?/gi
          )
        );
        if (bodyExplicitMatches.length > 0) {
          const lastMatch = bodyExplicitMatches[bodyExplicitMatches.length - 1];
          const extractedVal = normalizeShortAnswerValue(lastMatch[1]);
          if (extractedVal) {
            ans = extractedVal;
            if (lastMatch.index !== undefined && lastMatch.index > 8) {
              prompt = prompt.slice(0, lastMatch.index).trim();
            }
          }
        }
      }

      part3LocalCount++;
      globalCount++;

      // 3. Đối chiếu bảng đáp án Phần III (ưu tiên part3LocalCount, số câu khai báo trong đề, rồi globalCount)
      if (!ans) {
        const fromTable =
          tableAnswers.byPart?.part_3_short_answer[part3LocalCount] ||
          (declaredQuestionNumber ? tableAnswers.byPart?.part_3_short_answer[declaredQuestionNumber] : undefined) ||
          tableAnswers.shortAnswers[part3LocalCount] ||
          tableAnswers.shortAnswers[globalCount] ||
          (declaredQuestionNumber ? tableAnswers.shortAnswers[declaredQuestionNumber] : undefined);
        if (fromTable) {
          ans = normalizeShortAnswerValue(fromTable) || fromTable;
        }
      }

      // 4. Dự phòng: Trích xuất từ phần Lời giải chi tiết (\loigiai / Lời giải:)
      if (!ans) {
        const fromExpl = extractShortAnswerFromExplanation(explanationText);
        if (fromExpl) {
          ans = fromExpl;
        }
      }

      const formattedPrompt = formatFullPrompt(prompt || 'Tính giá trị của biểu thức toán học hoặc bài toán sau:');
      if (formattedPrompt.length > 5) {
        questions.push({
          id: `q_p3_${Date.now()}_${globalCount}`,
          part: 'part_3_short_answer',
          questionNumber: globalCount,
          prompt: formattedPrompt,
          correctAnswer: ans,
          explanation: explanationText,
          points: 0.5,
        });
        continue;
      }
    }
  }

  // Đánh lại số thứ tự từ 1 đến N liên tục
  questions.forEach((q, idx) => {
    q.questionNumber = idx + 1;
  });

  const totalPoints = questions.reduce((sum, q) => sum + (q.points || 0), 0);

  return {
    metadata: {
      title,
      grade: effectiveGrade,
      year: 2025,
      durationMinutes: effectiveDuration,
      totalPoints: Number(totalPoints.toFixed(2)),
    },
    questions,
  };
}

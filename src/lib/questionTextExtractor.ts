import { ExamPartType } from '../types/math';

export interface ExtractedMcqOption {
  key: 'A' | 'B' | 'C' | 'D';
  text: string;
}

export interface ExtractedTfStatement {
  subKey: 'a' | 'b' | 'c' | 'd';
  text: string;
  isCorrect?: boolean;
}

export interface ExtractedQuestionContent {
  prompt: string;
  options: ExtractedMcqOption[];
  items: ExtractedTfStatement[];
  inlineMcqAnswer?: 'A' | 'B' | 'C' | 'D';
  inlineShortAnswer?: string;
}

interface MathSpan {
  start: number;
  end: number;
}

function getMathSpans(text: string): MathSpan[] {
  const spans: MathSpan[] = [];
  let i = 0;
  const n = text.length;

  while (i < n) {
    if (text[i] === '\\' && i + 1 < n) {
      if (text[i + 1] === '(') {
        const close = text.indexOf('\\)', i + 2);
        if (close !== -1) {
          spans.push({ start: i, end: close + 2 });
          i = close + 2;
          continue;
        }
      }
      if (text[i + 1] === '[') {
        const close = text.indexOf('\\]', i + 2);
        if (close !== -1) {
          spans.push({ start: i, end: close + 2 });
          i = close + 2;
          continue;
        }
      }
      i += 2;
      continue;
    }

    if (text[i] === '$') {
      const isDouble = text[i + 1] === '$';
      const delimLen = isDouble ? 2 : 1;
      let j = i + delimLen;
      let found = -1;
      while (j < n) {
        if (text[j] === '\\') {
          j += 2;
          continue;
        }
        if (isDouble) {
          if (text[j] === '$' && text[j + 1] === '$') {
            found = j + 2;
            break;
          }
        } else if (text[j] === '$') {
          found = j + 1;
          break;
        } else if (text[j] === '\n' && j - i > 260) {
          break;
        }
        j++;
      }
      if (found !== -1) {
        spans.push({ start: i, end: found });
        i = found;
        continue;
      }
    }
    i++;
  }

  return spans;
}

function isInsideMathSpan(pos: number, spans: MathSpan[]): boolean {
  for (const s of spans) {
    if (pos >= s.start && pos < s.end) return true;
    if (s.start > pos) break;
  }
  return false;
}

export function cleanQuestionStemPrefix(rawPrompt: string): string {
  let out = (rawPrompt || '').trim();
  // Bóc lời dẫn "Câu X." hoặc "Bài X:" ở đầu câu (giữ nguyên trích dẫn nguồn [Trích dẫn: ...] nếu có)
  const citationMatch = out.match(/^(\[(?:Trích dẫn|Dữ kiện)[^\]]*\]\s*)/i);
  const citationPrefix = citationMatch ? citationMatch[1].trim() + '\n' : '';
  if (citationMatch) {
    out = out.slice(citationMatch[0].length).trim();
  }

  out = out
    .replace(/^(?:[\[\(][^\]\)]{1,45}[\]\)]\s*)?(?:Câu|CÂU|Bài|BÀI|Question)\s+\d{1,3}\s*(?:[\.\:\)\/]|[\-–—])?\s*/i, '')
    .replace(/^\d{1,2}[\.\)]\s+(?=[A-ZÀ-Ỹa-zà-ỹ0-9\(\[$])/, '')
    .replace(/\s*\n{3,}/g, '\n\n')
    .trim();

  return `${citationPrefix}${out}`.trim();
}

function stripTrailingSolutionOrAnswer(text: string): string {
  let cleaned = (text || '').trim();
  cleaned = cleaned.replace(
    /(?:^|\n)\s*(?:Lời\s+giải(?:\s+chi\s+tiết)?|Hướng\s+dẫn(?:\s+giải|\s+chấm)?|Bài\s+giải|HDG)\s*[:\.][\s\S]*$/i,
    ''
  );
  cleaned = cleaned.replace(
    /(?:^|\n|\s{2,})\s*(?:Đáp\s*(?:án|số)|Chọn|Key)\s*[:\.]?\s*(?:[A-D]|[-+]?\d+(?:[.,\/]\d+)?)\s*\.?\s*$/i,
    ''
  );
  return cleaned.trim();
}

function countPipesOutsideMath(text: string): number {
  const mathSpans = getMathSpans(text);
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '|' && !isInsideMathSpan(i, mathSpans)) {
      count++;
    }
  }
  return count;
}

function cleanExtractedCellText(raw: string): string {
  let out = (raw || '')
    .replace(/\\(?:True|False|TrueTF|FalseTF)(?![a-zA-Z])/g, '')
    .replace(/\((?:Đúng|Sai|Đ|S|True|False)\)/gi, '')
    .replace(/\[(?:Đúng|Sai|Đ|S|True|False)\]/gi, '')
    // Chỉ cắt cột đánh dấu "| Đúng" / "| Sai" / "| x" ở cuối dòng bảng Word
    .replace(/\s+\|\s*(?:Đúng|Sai|Đ|S|x|X)\s*$/gi, '')
    .trim();

  // Chỉ cắt dấu "|" dư của biên ô bảng nếu không làm gãy cặp giá trị tuyệt đối |...|
  if (/^\|\s+/.test(out)) {
    const pipeCount = countPipesOutsideMath(out);
    if (pipeCount % 2 === 1) {
      out = out.replace(/^\|\s+/, '').trim();
    }
  }
  if (/\s+\|$/.test(out)) {
    const pipeCount = countPipesOutsideMath(out);
    if (pipeCount % 2 === 1) {
      out = out.replace(/\s+\|$/, '').trim();
    }
  }

  const hasStructuredTable = /\\begin\{(?:tabular|array)\}/i.test(out) || (/\|.*\|/.test(out) && /\r?\n/.test(out));
  if (hasStructuredTable) {
    return out.replace(/[ \t]{2,}/g, ' ').replace(/\r?\n{3,}/g, '\n\n').trim();
  }

  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

interface MarkerCandidate<K extends string> {
  key: K;
  orderIdx: number;
  markerStart: number;
  contentStart: number;
  isStrongBoundary: boolean;
}

function selectBestOrderedChain<K extends string>(
  candidates: MarkerCandidate<K>[],
  minLength: number
): MarkerCandidate<K>[] {
  if (candidates.length < minLength) return [];

  let bestChain: MarkerCandidate<K>[] = [];
  let bestScore = -Infinity;

  const dfs = (idx: number, current: MarkerCandidate<K>[]) => {
    if (current.length >= minLength) {
      const strongCount = current.filter((c) => c.isStrongBoundary).length;
      // Ưu tiên chuỗi đủ 4 ý, gần cuối đề bài (để tránh chữ cái A/B trong hình học), và ranh giới rõ
      const startPosBonus = current[0].markerStart * 0.015;
      const lenBonus = current.length * 1000;
      const strongBonus = strongCount * 120;
      const spanPenalty = (current[current.length - 1].markerStart - current[0].markerStart) * 0.004;

      // Phạt nặng nếu nhãn đầu tiên (thường là "A.") không có ranh giới mạnh và cách quá xa cụm B-C-D (dấu hiệu cắt nhầm điểm A trong đề bài)
      let outlierPenalty = 0;
      if (current.length >= 3) {
        const gaps: number[] = [];
        for (let g = 1; g < current.length; g++) {
          gaps.push(current[g].markerStart - current[g - 1].markerStart);
        }
        const sortedTailGaps = gaps.slice(1).sort((a, b) => a - b);
        const refGap = sortedTailGaps[Math.floor(sortedTailGaps.length / 2)] || gaps[0];
        if (!current[0].isStrongBoundary && gaps[0] > Math.max(110, refGap * 4.2)) {
          outlierPenalty += 1500;
        }
        if (current.length === 4 && !current[0].isStrongBoundary && strongCount <= 3 && gaps[0] > Math.max(85, refGap * 3.0)) {
          outlierPenalty += 950;
        }
      }

      const score = lenBonus + strongBonus + startPosBonus - spanPenalty - outlierPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestChain = [...current];
      }
    }

    const lastOrder = current.length > 0 ? current[current.length - 1].orderIdx : -1;
    for (let nextIdx = idx; nextIdx < candidates.length; nextIdx++) {
      const cand = candidates[nextIdx];
      if (cand.orderIdx <= lastOrder) continue;
      // Bắt buộc ý đầu tiên phải là A (orderIdx 0) hoặc B nếu bị sót A
      if (current.length === 0 && cand.orderIdx > 1) continue;
      current.push(cand);
      dfs(nextIdx + 1, current);
      current.pop();
    }
  };

  dfs(0, []);
  return bestChain;
}

export function extractMcqOptionsFromText(
  rawText: string
): { prompt: string; options: ExtractedMcqOption[]; inlineAnswer?: 'A' | 'B' | 'C' | 'D' } {
  const working = stripTrailingSolutionOrAnswer(rawText || '');
  const ansMatch = (rawText || '').match(/(?:Đáp\s*án|Chọn|Key)\s*[:\.]?\s*([A-D])\b/i);
  const inlineAnswer = ansMatch ? (ansMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D') : undefined;

  if (!working.trim()) {
    return { prompt: '', options: [], inlineAnswer };
  }

  const mathSpans = getMathSpans(working);
  const keysOrder: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
  const markerRe = /(?:^|[\n\r\t|\s])(?:\(\s*([A-D])\s*\)|([A-D])\s*([\.\:\)]))(?=\s*\S)/g;

  const candidates: MarkerCandidate<'A' | 'B' | 'C' | 'D'>[] = [];
  let match: RegExpExecArray | null;
  while ((match = markerRe.exec(working)) !== null) {
    const key = (match[1] || match[2]) as 'A' | 'B' | 'C' | 'D';
    const delim = match[3] || ')';
    const orderIdx = keysOrder.indexOf(key);
    if (orderIdx === -1) continue;

    // Tính vị trí bắt đầu thực tế của nhãn (bỏ khoảng trắng phân cách đứng trước)
    const leadingLen = match[0].length - match[0].trimStart().length;
    const markerStart = match.index + leadingLen;
    const contentStart = match.index + match[0].length;

    if (isInsideMathSpan(markerStart, mathSpans)) continue;

    // Tránh nhầm tên điểm/góc hình học trong đề bài (VD: "Cho điểm A. Tìm...", "tam giác vuông tại A. Tính...")
    const beforeSlice = working.slice(Math.max(0, markerStart - 36), markerStart);
    const isGeometryNounPrefix =
      /(?:điểm|đỉnh|tâm|đoạn|cạnh|góc|mặt|chân|trọng\s+tâm|trực\s+tâm|giao\s+điểm|hình\s+chiếu|trung\s+điểm|tam\s+giác|tứ\s+giác|tứ\s+diện|hình(?:\s+\w+)?|mặt\s+phẳng|đường\s+thẳng|tia|vectơ|véc\s*tơ|mp|vuông\s+tại|qua|tại|từ|đến|về|với|của|là|bằng|cho|lấy|gọi|vẽ|kẻ|dựng|nối|thuộc)\s+$/i.test(
        beforeSlice
      );
    if (isGeometryNounPrefix) continue;

    const strongPrefix = working.slice(Math.max(0, markerStart - 3), markerStart);
    const isStrongBoundary =
      markerStart === 0 ||
      /[\n\r\t|]/.test(strongPrefix) ||
      / {2,}$/.test(strongPrefix) ||
      Boolean(match[1]);

    // Nếu dấu "." đứng cuối câu văn bản (sau một chữ thường tiếng Việt và mở đầu bằng động từ hỏi bài) -> không phải nhãn phương án
    if (!isStrongBoundary && delim === '.') {
      const prevChar = markerStart >= 2 ? working.slice(Math.max(0, markerStart - 12), markerStart).trimEnd().slice(-1) : '';
      const afterText = working.slice(contentStart).trimStart();
      const startsQuestionSentence =
        /^(?:Tính|Tìm|Biết|Gọi|Khi|Hỏi|Nếu|Giả\s+sử|Cho|Từ|Theo|Do|Vì|Hãy|Xác\s+định|Khẳng\s+định|Mệnh\s+đề|Chứng\s+minh|Đường|Mặt|Khoảng|Thể\s+tích|Diện\s+tích|Bán\s+kính|Số|Giá\s+trị|Trong|Trên|Với)\b/.test(
          afterText
        );
      if (/[a-zàáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/.test(prevChar) && startsQuestionSentence) {
        continue;
      }
    }

    candidates.push({
      key,
      orderIdx,
      markerStart,
      contentStart,
      isStrongBoundary,
    });
  }

  const bestChain = selectBestOrderedChain(candidates, 3);
  if (bestChain.length < 3) {
    return {
      prompt: cleanQuestionStemPrefix(working),
      options: [],
      inlineAnswer,
    };
  }

  const rawStem = working.slice(0, bestChain[0].markerStart);
  const prompt = cleanQuestionStemPrefix(rawStem);
  const options: ExtractedMcqOption[] = [];

  for (let i = 0; i < bestChain.length; i++) {
    const cur = bestChain[i];
    const nextStart = i + 1 < bestChain.length ? bestChain[i + 1].markerStart : working.length;
    const rawSlice = working.slice(cur.contentStart, nextStart);
    const cleanedOpt = cleanExtractedCellText(rawSlice);
    options.push({ key: cur.key, text: cleanedOpt });
  }

  return { prompt, options, inlineAnswer };
}

export function extractTfStatementsFromText(
  rawText: string
): { prompt: string; items: ExtractedTfStatement[] } {
  const working = stripTrailingSolutionOrAnswer(rawText || '');
  if (!working.trim()) {
    return { prompt: '', items: [] };
  }

  const mathSpans = getMathSpans(working);
  const keysOrder: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];
  // Case-sensitive để không nhầm đáp án A/B/C/D với ý a/b/c/d
  const markerRe = /(?:^|[\n\r\t|\s])(?:\(\s*([a-d])\s*\)|([a-d])\s*([\)\.\:]))(?=\s*\S)/g;

  const candidates: MarkerCandidate<'a' | 'b' | 'c' | 'd'>[] = [];
  let match: RegExpExecArray | null;
  while ((match = markerRe.exec(working)) !== null) {
    const key = (match[1] || match[2]) as 'a' | 'b' | 'c' | 'd';
    const delim = match[3] || ')';
    const orderIdx = keysOrder.indexOf(key);
    if (orderIdx === -1) continue;

    const leadingLen = match[0].length - match[0].trimStart().length;
    const markerStart = match.index + leadingLen;
    const contentStart = match.index + match[0].length;

    if (isInsideMathSpan(markerStart, mathSpans)) continue;

    const strongPrefix = working.slice(Math.max(0, markerStart - 3), markerStart);
    const isStrongBoundary =
      markerStart === 0 ||
      /[\n\r\t|]/.test(strongPrefix) ||
      / {2,}$/.test(strongPrefix) ||
      Boolean(match[1]);

    // Nếu dùng dấu chấm `a.` thì bắt buộc phải đứng ở ranh giới dòng/bảng/2 dấu cách (tránh "giá trị a.")
    if (delim === '.' && !isStrongBoundary) continue;

    const beforeSlice = working.slice(Math.max(0, markerStart - 28), markerStart);
    const isMathVarPrefix =
      /(?:biến|hệ\s+số|tham\s+số|giá\s+trị|số\s+thực|cạnh|độ\s+dài|điểm)\s+$/i.test(beforeSlice);
    if (isMathVarPrefix && !isStrongBoundary) continue;

    candidates.push({
      key,
      orderIdx,
      markerStart,
      contentStart,
      isStrongBoundary,
    });
  }

  const bestChain = selectBestOrderedChain(candidates, 3);
  if (bestChain.length < 3) {
    return {
      prompt: cleanQuestionStemPrefix(working),
      items: [],
    };
  }

  let rawStem = working.slice(0, bestChain[0].markerStart);
  // Bóc tiêu đề bảng "Mệnh đề | Đúng | Sai" nếu file Word dùng bảng
  rawStem = rawStem.replace(/(?:^|\n)\s*Mệnh\s+đề\s*\|\s*Đúng\s*\|\s*Sai\s*$/i, '').trim();
  const prompt = cleanQuestionStemPrefix(rawStem);

  const items: ExtractedTfStatement[] = [];
  for (let i = 0; i < bestChain.length; i++) {
    const cur = bestChain[i];
    const nextStart = i + 1 < bestChain.length ? bestChain[i + 1].markerStart : working.length;
    const rawSlice = working.slice(cur.contentStart, nextStart);

    let isCorrect: boolean | undefined;
    if (
      /\\(?:True|TrueTF)(?![a-zA-Z])/.test(rawSlice) ||
      /\(\s*(?:Đúng|Đ|True|T)\s*\)/i.test(rawSlice) ||
      /\[\s*(?:Đúng|Đ|True|T)\s*\]/i.test(rawSlice) ||
      /\|\s*(?:Đúng|Đ)\s*(?:\||$)/i.test(rawSlice)
    ) {
      isCorrect = true;
    } else if (
      /\\(?:False|FalseTF)(?![a-zA-Z])/.test(rawSlice) ||
      /\(\s*(?:Sai|S|False|F)\s*\)/i.test(rawSlice) ||
      /\[\s*(?:Sai|S|False|F)\s*\]/i.test(rawSlice) ||
      /\|\s*(?:Sai|S)\s*(?:\||$)/i.test(rawSlice)
    ) {
      isCorrect = false;
    }

    const cleanedText = cleanExtractedCellText(rawSlice);
    items.push({
      subKey: cur.key,
      text: cleanedText,
      isCorrect,
    });
  }

  return { prompt, items };
}

export function extractStructuredQuestionContent(
  rawText: string,
  part: ExamPartType
): ExtractedQuestionContent {
  const shortAnsMatch = (rawText || '').match(
    /(?:Đáp\s*(?:án|số)|Kết\s*quả)\s*[:\.]?\s*([-+]?\d+(?:[.,\/]\d+)?)/i
  );
  const inlineShortAnswer = shortAnsMatch ? shortAnsMatch[1].replace(',', '.').slice(0, 10) : undefined;

  if (part === 'part_1_mcq') {
    const mcq = extractMcqOptionsFromText(rawText);
    return {
      prompt: mcq.prompt,
      options: mcq.options,
      items: [],
      inlineMcqAnswer: mcq.inlineAnswer,
      inlineShortAnswer,
    };
  }

  if (part === 'part_2_true_false') {
    const tf = extractTfStatementsFromText(rawText);
    return {
      prompt: tf.prompt,
      options: [],
      items: tf.items,
      inlineShortAnswer,
    };
  }

  const working = stripTrailingSolutionOrAnswer(rawText || '');
  return {
    prompt: cleanQuestionStemPrefix(working),
    options: [],
    items: [],
    inlineShortAnswer,
  };
}

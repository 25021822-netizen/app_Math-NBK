import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { ExamPartType, Question, QuestionPart1MCQ, QuestionPart2TrueFalse, QuestionPart3ShortAnswer } from '../types/math';
import { ExtractedAnswerKeys, extractAnswerKeysFromTable, parseTfAnswerSequence } from './latexExamParser';
import type { CropDocumentData } from '../components/teacher/QuestionCropStudioView';
import { buildServerAuthHeaders } from '../services/dbSyncService';
import type { AiExtractionProvider } from '../services/likiAiService';

export interface RecognizedAnswerEntry {
  part: ExamPartType;
  questionNumber: number;
  mcqAnswer?: 'A' | 'B' | 'C' | 'D';
  tfAnswers?: boolean[];
  shortAnswer?: string;
  explanation?: string;
}

export interface AnswerKeyExtractionResult {
  entries: RecognizedAnswerEntry[];
  rawText: string;
  detectedFormatNote?: string;
  numberingMode?: 'reset_per_part' | 'sequential' | 'mixed';
  source: 'regex' | 'gemini_ai';
}

export interface ApplyAnswerKeysSummary {
  updatedQuestions: Question[];
  matchedCount: number;
  matchedByPart: {
    part1: number;
    part2: number;
    part3: number;
  };
  unmatchedEntriesCount: number;
}

export function buildQuestionsSummary(questions: Question[]) {
  const partCounters: Record<ExamPartType, number> = {
    part_1_mcq: 0,
    part_2_true_false: 0,
    part_3_short_answer: 0,
    part_4_essay: 0,
  };
  return questions.map((q, idx) => {
    partCounters[q.part] = (partCounters[q.part] || 0) + 1;
    return {
      index: idx + 1,
      part: q.part,
      questionNumber: q.questionNumber || idx + 1,
      partLocalNumber: partCounters[q.part],
    };
  });
}

export function convertExtractedKeysToEntries(extracted: ExtractedAnswerKeys): RecognizedAnswerEntry[] {
  const entries: RecognizedAnswerEntry[] = [];
  const seen = new Set<string>();

  const p1Map =
    extracted.byPart?.part_1_mcq && Object.keys(extracted.byPart.part_1_mcq).length > 0
      ? extracted.byPart.part_1_mcq
      : extracted.mcqAnswers;
  Object.entries(p1Map)
    .map(([num, ans]) => [Number(num), ans] as const)
    .sort((a, b) => a[0] - b[0])
    .forEach(([qNum, ans]) => {
      if (!Number.isFinite(qNum) || qNum <= 0) return;
      const upper = String(ans || '').trim().toUpperCase();
      if (!['A', 'B', 'C', 'D'].includes(upper)) return;
      const key = `part_1_mcq:${qNum}`;
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({
        part: 'part_1_mcq',
        questionNumber: qNum,
        mcqAnswer: upper as 'A' | 'B' | 'C' | 'D',
      });
    });

  const p2Map =
    extracted.byPart?.part_2_true_false && Object.keys(extracted.byPart.part_2_true_false).length > 0
      ? extracted.byPart.part_2_true_false
      : extracted.tfAnswers;
  Object.entries(p2Map)
    .map(([num, map]) => [Number(num), map] as const)
    .sort((a, b) => a[0] - b[0])
    .forEach(([qNum, itemsMap]) => {
      if (!Number.isFinite(qNum) || qNum <= 0 || !itemsMap) return;
      const tfArr = (['a', 'b', 'c', 'd'] as const).map((sk) => Boolean(itemsMap[sk]));
      const key = `part_2_true_false:${qNum}`;
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({
        part: 'part_2_true_false',
        questionNumber: qNum,
        tfAnswers: tfArr,
      });
    });

  const p3Map =
    extracted.byPart?.part_3_short_answer && Object.keys(extracted.byPart.part_3_short_answer).length > 0
      ? extracted.byPart.part_3_short_answer
      : extracted.shortAnswers;
  Object.entries(p3Map)
    .map(([num, val]) => [Number(num), val] as const)
    .sort((a, b) => a[0] - b[0])
    .forEach(([qNum, val]) => {
      if (!Number.isFinite(qNum) || qNum <= 0) return;
      const cleanVal = String(val || '').trim().replace(/,/g, '.').slice(0, 12);
      if (!cleanVal) return;
      const key = `part_3_short_answer:${qNum}`;
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({
        part: 'part_3_short_answer',
        questionNumber: qNum,
        shortAnswer: cleanVal,
      });
    });

  return entries;
}

/**
 * Phân tích nhanh bảng đáp án từ văn bản thô bằng bộ bóc tách cục bộ (không cần gọi API).
 */
export function parseAnswerKeysLocally(
  rawText: string,
  forceTreatAsAnswerSection: boolean = true
): AnswerKeyExtractionResult {
  const cleaned = (rawText || '').trim();
  if (!cleaned) {
    return { entries: [], rawText: '', source: 'regex' };
  }

  const extracted = extractAnswerKeysFromTable(cleaned, forceTreatAsAnswerSection);
  let entries = convertExtractedKeysToEntries(extracted);

  // Hỗ trợ thêm dạng giáo viên dán một dãy chữ đáp án liền hoặc cách khoảng trắng (VD: "A B C D A C..." hoặc "ABCDAB")
  // cũng như chuỗi/dòng đáp án Đúng/Sai không đánh số (VD: "Đ S Đ S", "ĐSĐS", "Đúng - Sai - Đúng - Sai")
  if (entries.length === 0) {
    const tokens = cleaned
      .replace(/[,;|\t\r\n]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length >= 3 && tokens.every((t) => /^[A-D]$/i.test(t))) {
      entries = tokens.map((t, i) => ({
        part: 'part_1_mcq' as const,
        questionNumber: i + 1,
        mcqAnswer: t.toUpperCase() as 'A' | 'B' | 'C' | 'D',
      }));
    } else if (
      tokens.length >= 2 &&
      tokens.every((t) => /^[ĐSTFD]{4}$/i.test(t) && /[ĐSTF]/i.test(t))
    ) {
      entries = tokens
        .map((t, i) => {
          const seq = parseTfAnswerSequence(t, true);
          if (!seq) return null;
          return {
            part: 'part_2_true_false' as const,
            questionNumber: i + 1,
            tfAnswers: [seq.a, seq.b, seq.c, seq.d],
          };
        })
        .filter(Boolean) as RecognizedAnswerEntry[];
    } else {
      const compactLetters = cleaned.replace(/\s+/g, '');
      if (compactLetters.length >= 4 && compactLetters.length <= 60 && /^[A-D]+$/i.test(compactLetters)) {
        entries = compactLetters.split('').map((ch, i) => ({
          part: 'part_1_mcq' as const,
          questionNumber: i + 1,
          mcqAnswer: ch.toUpperCase() as 'A' | 'B' | 'C' | 'D',
        }));
      } else {
        // Thử tách theo từng dòng cho Đúng/Sai không ghi "Câu 1, Câu 2..."
        const rawLines = cleaned
          .split(/\r?\n|;/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (rawLines.length >= 1) {
          const parsedTfLines = rawLines.map((line) => parseTfAnswerSequence(line, true));
          if (parsedTfLines.every(Boolean)) {
            entries = parsedTfLines.map((seq, i) => ({
              part: 'part_2_true_false' as const,
              questionNumber: i + 1,
              tfAnswers: [seq!.a, seq!.b, seq!.c, seq!.d],
            }));
          }
        }
      }
    }
  }

  return {
    entries,
    rawText: cleaned,
    source: 'regex',
  };
}

/**
 * Gọi AI Gemini phía Server để nhận diện bảng đáp án từ ảnh, vùng khoanh, PDF, Word hoặc văn bản phức tạp.
 */
export async function extractAnswerKeysWithAi(payload: {
  rawText?: string;
  imagesBase64?: string[];
  pdfBase64?: string;
  wordBase64?: string;
  questions?: Question[];
  aiProvider?: AiExtractionProvider;
  userId?: string;
}): Promise<AnswerKeyExtractionResult> {
  const questionsSummary = Array.isArray(payload.questions) ? buildQuestionsSummary(payload.questions) : [];

  const resp: Response = await fetch('/api/gemini/extract-answer-keys', {
    method: 'POST',
    headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      rawText: payload.rawText || '',
      imagesBase64: payload.imagesBase64 || [],
      pdfBase64: payload.pdfBase64 || '',
      wordBase64: payload.wordBase64 || '',
      questionsSummary,
      aiProvider: payload.aiProvider || 'auto',
      userId: payload.userId,
    }),
  });

  const data: any = await resp.json().catch(() => null);
  if (!resp.ok || !data?.success) {
    throw new Error(data?.error || `Không thể nhận diện đáp án bằng AI (HTTP ${resp.status}).`);
  }

  const entries: RecognizedAnswerEntry[] = Array.isArray(data?.result?.entries) ? data.result.entries : [];
  return {
    entries,
    rawText: data?.result?.rawExtractedSummary || payload.rawText || '',
    detectedFormatNote: data?.result?.detectedFormatNote || '',
    numberingMode: data?.result?.numberingMode || 'reset_per_part',
    source: 'gemini_ai',
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu tệp đã chọn.'));
    reader.readAsDataURL(file);
  });
}

async function ensureImageDataUrl(src: string): Promise<string> {
  const trimmed = (src || '').trim();
  if (!trimmed) return '';
  if (/^data:image\/(png|jpeg|webp);base64,/i.test(trimmed) && trimmed.length < 3_500_000) {
    return trimmed;
  }

  return new Promise((resolve) => {
    const img = new Image();
    if (!/^(?:data:|blob:)/i.test(trimmed)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const natW = img.naturalWidth || 1200;
        const natH = img.naturalHeight || 1600;
        const maxDim = 2200;
        const scale = Math.max(natW, natH) > maxDim ? maxDim / Math.max(natW, natH) : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(natW * scale));
        canvas.height = Math.max(1, Math.round(natH * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        resolve('');
      }
    };
    img.onerror = () => {
      if (/^data:image\/(png|jpeg|jpg|webp|heic|heif);base64,/i.test(trimmed)) {
        resolve(trimmed.replace(/^data:image\/jpg;/i, 'data:image/jpeg;'));
      } else {
        resolve('');
      }
    };
    img.src = trimmed;
  });
}

async function normalizeImageFileToDataUrl(fileOrBlob: Blob): Promise<string> {
  const objectUrl = URL.createObjectURL(fileOrBlob);
  try {
    const converted = await ensureImageDataUrl(objectUrl);
    if (converted) return converted;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  if (fileOrBlob instanceof File) {
    const raw = await readFileAsDataUrl(fileOrBlob);
    return (await ensureImageDataUrl(raw)) || raw;
  }
  return '';
}

function decodeBufferTextSmart(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2)).replace(/^\uFEFF/, '');
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2)).replace(/^\uFEFF/, '');
    }
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
  }
  // Heuristic UTF-16LE without BOM
  let zeroOdds = 0;
  const sampleLen = Math.min(bytes.length, 200);
  for (let i = 1; i < sampleLen; i += 2) {
    if (bytes[i] === 0) zeroOdds++;
  }
  if (sampleLen >= 10 && zeroOdds > sampleLen / 4) {
    return new TextDecoder('utf-16le').decode(bytes).replace(/\u0000/g, '').replace(/^\uFEFF/, '');
  }
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

function stripHtmlToAnswerTableText(html: string): string {
  if (!html) return '';
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const lines: string[] = [];
    const tables = Array.from(doc.querySelectorAll('table'));
    if (tables.length > 0) {
      tables.forEach((tbl) => {
        Array.from(tbl.querySelectorAll('tr')).forEach((tr) => {
          const cells = Array.from(tr.querySelectorAll('th, td'))
            .map((td) => (td.textContent || '').replace(/\s+/g, ' ').trim())
            .filter(Boolean);
          if (cells.length > 0) lines.push(cells.join(' | '));
        });
      });
    }
    const bodyText = (doc.body?.innerText || doc.body?.textContent || '').trim();
    return [...lines, bodyText].filter(Boolean).join('\n').trim();
  } catch {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

function stripRtfToPlainText(rtf: string): string {
  if (!rtf) return '';
  return rtf
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|\*\\[^}]+)[\s\S]*?\}/gi, ' ')
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex) => {
      try {
        return String.fromCharCode(parseInt(hex, 16));
      } catch {
        return ' ';
      }
    })
    .replace(/\\u(-?\d+)\??/g, (_, code) => {
      const n = parseInt(code, 10);
      return String.fromCharCode(n < 0 ? n + 65536 : n);
    })
    .replace(/\\(?:par|line|row)\b\s?/gi, '\n')
    .replace(/\\(?:tab|cell)\b\s?/gi, ' | ')
    .replace(/\\[a-z]+-?\d*\s?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractSpreadsheetText(buf: ArrayBuffer): string {
  const workbook = XLSX.read(buf, { type: 'array' });
  const sheetBlocks: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' });
    const rowLines = rows
      .map((row) =>
        (Array.isArray(row) ? row : [])
          .map((cell) => String(cell ?? '').replace(/\s+/g, ' ').trim())
          .filter((cell) => cell.length > 0)
          .join(' | ')
      )
      .filter(Boolean);
    if (rowLines.length > 0) {
      sheetBlocks.push(
        workbook.SheetNames.length > 1 ? `[Sheet: ${sheetName}]\n${rowLines.join('\n')}` : rowLines.join('\n')
      );
    }
  }
  return sheetBlocks.join('\n\n').trim();
}

async function extractImagesFromDocxZip(buf: ArrayBuffer, maxImages: number = 6): Promise<string[]> {
  try {
    const zip = await JSZip.loadAsync(buf);
    const mediaEntries = Object.keys(zip.files)
      .filter((name) => /^word\/media\/.+\.(png|jpe?g|webp|gif|bmp)$/i.test(name))
      .sort();
    const out: string[] = [];
    for (const entryName of mediaEntries.slice(0, maxImages)) {
      const fileObj = zip.file(entryName);
      if (!fileObj) continue;
      const blob = await fileObj.async('blob');
      const dataUrl = await normalizeImageFileToDataUrl(blob);
      if (dataUrl) out.push(dataUrl);
    }
    return out;
  } catch {
    return [];
  }
}

async function getPdfJsInstance(): Promise<any> {
  let pdfjs = (window as any).pdfjsLib;
  if (!pdfjs) {
    let attempts = 0;
    while (!pdfjs && attempts < 25) {
      await new Promise((r) => setTimeout(r, 120));
      pdfjs = (window as any).pdfjsLib;
      attempts++;
    }
  }
  return pdfjs || null;
}

async function extractPdfAnswerPagesAndText(
  pdfInput: { rawFile?: File; fileUrl?: string; fileBase64?: string },
  onProgress?: (msg: string) => void,
  mode: 'exam_document' | 'standalone_answer_file' = 'exam_document'
): Promise<{ candidateText: string; fullText: string; candidateImages: string[] }> {
  const pdfjs = await getPdfJsInstance();
  if (!pdfjs) {
    throw new Error('Trình đọc PDF chưa sẵn sàng. Vui lòng thử lại sau giây lát.');
  }

  let docInput: any;
  if (pdfInput.rawFile) {
    const buf = await pdfInput.rawFile.arrayBuffer();
    docInput = { data: new Uint8Array(buf) };
  } else if (pdfInput.fileUrl) {
    docInput = { url: pdfInput.fileUrl };
  } else {
    const cleanB64 = String(pdfInput.fileBase64 || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    const binary = atob(cleanB64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    docInput = { data: bytes };
  }

  const pdf = await pdfjs.getDocument(docInput).promise;
  const numPages = pdf.numPages || 0;
  const pageTexts: string[] = [];

  for (let p = 1; p <= numPages; p++) {
    onProgress?.(`Đang kiểm tra văn bản trang ${p}/${numPages}...`);
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const rowBuckets: Array<{ y: number; items: Array<{ x: number; str: string }> }> = [];
    for (const item of tc.items as any[]) {
      const str = String(item?.str || '');
      if (!str.trim()) continue;
      const x = Array.isArray(item?.transform) ? Number(item.transform[4] || 0) : 0;
      const y = Array.isArray(item?.transform) ? Number(item.transform[5] || 0) : 0;
      const existingRow = rowBuckets.find((r) => Math.abs(r.y - y) <= 4.5);
      if (existingRow) {
        existingRow.items.push({ x, str });
      } else {
        rowBuckets.push({ y, items: [{ x, str }] });
      }
    }
    rowBuckets.sort((a, b) => b.y - a.y);
    const lines = rowBuckets
      .map((row) => {
        row.items.sort((a, b) => a.x - b.x);
        let line = '';
        let prevX = -Infinity;
        for (const it of row.items) {
          const s = it.str;
          if (line && !line.endsWith(' ') && !s.startsWith(' ')) {
            line += prevX !== -Infinity && it.x - prevX > 36 ? ' | ' : ' ';
          }
          line += s;
          prevX = it.x + s.length * 4;
        }
        return line.replace(/\s+/g, ' ').trim();
      })
      .filter(Boolean);
    pageTexts.push(lines.join('\n'));
  }

  const fullText = pageTexts.join('\n\n').trim();

  // Xác định các trang có khả năng chứa Bảng đáp án / Hướng dẫn chấm / Lời giải
  const answerHeadingRe = /(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s*(?:CHI\s+TIẾT|THAM\s+KHẢO|ĐỀ\s+THI|CHÍNH\s+THỨC)?|HƯỚNG\s+DẪN\s+CHẤM|LỜI\s+GIẢI\s+CHI\s+TIẾT|B¶ng\s+®¸p\s+¸n|§¸p\s+¸n)/i;
  let candidatePageNums: number[] = [];

  const firstAnswerHeadingIdx = pageTexts.findIndex((txt) => answerHeadingRe.test(txt));
  if (firstAnswerHeadingIdx !== -1) {
    for (let p = firstAnswerHeadingIdx + 1; p <= numPages; p++) {
      candidatePageNums.push(p);
    }
    // Với file đáp án riêng, lấy 6 trang đầu kể từ tiêu đề; với đề thi có cả lời giải dài phía sau, giữ 3 trang đầu (chứa bảng tổng hợp đáp án) + 3 trang cuối
    if (candidatePageNums.length > 6) {
      candidatePageNums =
        mode === 'standalone_answer_file'
          ? candidatePageNums.slice(0, 6)
          : [...candidatePageNums.slice(0, 3), ...candidatePageNums.slice(-3)];
    }
  } else if (numPages <= 6) {
    for (let p = 1; p <= numPages; p++) {
      candidatePageNums.push(p);
    }
  } else if (mode === 'standalone_answer_file') {
    // Với file đáp án riêng dài > 6 trang không bắt được tiêu đề, lấy cả 3 trang đầu lẫn 3 trang cuối
    candidatePageNums = [1, 2, 3, numPages - 2, numPages - 1, numPages];
  } else {
    const startPage = Math.max(1, numPages - 3);
    for (let p = startPage; p <= numPages; p++) {
      candidatePageNums.push(p);
    }
  }

  candidatePageNums = Array.from(new Set(candidatePageNums.filter((p) => p >= 1 && p <= numPages)));

  const candidateImages: string[] = [];
  for (const pNum of candidatePageNums) {
    onProgress?.(`Đang kết xuất ảnh trang đáp án ${pNum}/${numPages}...`);
    const page = await pdf.getPage(pNum);
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      candidateImages.push(canvas.toDataURL('image/jpeg', 0.88));
    }
  }

  const candidateText = candidatePageNums.map((pNum) => pageTexts[pNum - 1] || '').join('\n\n').trim();
  return { candidateText, fullText, candidateImages };
}

async function runAiWithLocalFallback(
  aiPayload: {
    rawText?: string;
    imagesBase64?: string[];
    pdfBase64?: string;
    wordBase64?: string;
    questions?: Question[];
    aiProvider?: AiExtractionProvider;
    userId?: string;
  },
  localFallbackText: string,
  forceTreatAsAnswerSection: boolean
): Promise<AnswerKeyExtractionResult> {
  try {
    const aiRes = await extractAnswerKeysWithAi(aiPayload);
    if (aiRes.entries.length > 0) {
      return aiRes;
    }
    if (localFallbackText.trim()) {
      const localRes = parseAnswerKeysLocally(localFallbackText, forceTreatAsAnswerSection);
      if (localRes.entries.length > 0) {
        return {
          ...localRes,
          detectedFormatNote: 'Đã đọc bằng bộ phân tích bảng đáp án nội bộ.',
        };
      }
    }
    return aiRes;
  } catch (aiErr: any) {
    if (localFallbackText.trim()) {
      const localRes = parseAnswerKeysLocally(localFallbackText, forceTreatAsAnswerSection);
      if (localRes.entries.length > 0) {
        return {
          ...localRes,
          detectedFormatNote: `Đã đọc bằng bộ phân tích nội bộ (${aiErr?.message || 'AI tạm bận'}).`,
        };
      }
    }
    throw aiErr;
  }
}

/**
 * Quét bảng đáp án từ chính tài liệu đang mở trên Bàn Cắt.
 */
export async function extractAnswerKeysFromLoadedDocument(
  documentData: CropDocumentData,
  questions: Question[],
  onProgress?: (msg: string) => void,
  aiOptions?: { aiProvider?: AiExtractionProvider; userId?: string }
): Promise<AnswerKeyExtractionResult> {
  if (documentData.isPdf && (documentData.rawFile || documentData.fileUrl || documentData.fileBase64)) {
    try {
      const { candidateText, fullText, candidateImages } = await extractPdfAnswerPagesAndText(
        {
          rawFile: documentData.rawFile,
          fileUrl: documentData.fileUrl,
          fileBase64: documentData.fileBase64,
        },
        onProgress,
        'exam_document'
      );

      onProgress?.('AI đang đọc bảng đáp án từ các trang vừa quét...');
      return await runAiWithLocalFallback(
        {
          rawText: candidateText || fullText,
          imagesBase64: candidateImages,
          questions,
          aiProvider: aiOptions?.aiProvider,
          userId: aiOptions?.userId,
        },
        fullText,
        false
      );
    } catch (pdfErr) {
      if (documentData.fileBase64) {
        onProgress?.('Đang gửi tệp PDF lên máy chủ để đọc bảng đáp án...');
        return await extractAnswerKeysWithAi({
          pdfBase64: documentData.fileBase64,
          rawText: documentData.extractedText || '',
          questions,
          aiProvider: aiOptions?.aiProvider,
          userId: aiOptions?.userId,
        });
      }
      throw pdfErr;
    }
  }

  if (documentData.isWord || /\.docx?$/i.test(documentData.fileName || '')) {
    let wordText = (documentData.extractedText || '').trim();
    if (!wordText && documentData.rawFile && /\.docx$/i.test(documentData.rawFile.name)) {
      onProgress?.('Đang trích xuất văn bản từ tệp Word...');
      const buf = await documentData.rawFile.arrayBuffer();
      const { extractWordTextFromDocx } = await import('./wordExamUtils');
      wordText = await extractWordTextFromDocx(buf);
    }

    const rawAnswerImgs =
      Array.isArray(documentData.pageImages) && documentData.pageImages.length > 0
        ? documentData.pageImages.slice(-4)
        : [];
    const answerImgs = (await Promise.all(rawAnswerImgs.map(ensureImageDataUrl))).filter(Boolean);

    if (wordText || answerImgs.length > 0) {
      onProgress?.('AI đang nhận diện bảng đáp án từ tài liệu Word...');
      return await runAiWithLocalFallback(
        {
          rawText: wordText,
          imagesBase64: answerImgs,
          questions,
          aiProvider: aiOptions?.aiProvider,
          userId: aiOptions?.userId,
        },
        wordText,
        false
      );
    }
  }

  // Trường hợp trang ảnh đơn hoặc danh sách pageImages
  const rawImages: string[] = [];
  if (documentData.pageImages && documentData.pageImages.length > 0) {
    rawImages.push(...documentData.pageImages.slice(-4));
  } else if (documentData.fileBase64 && documentData.fileBase64.startsWith('data:image/')) {
    rawImages.push(documentData.fileBase64);
  } else if (documentData.fileUrl && !documentData.isPdf) {
    rawImages.push(documentData.fileUrl);
  }

  const images = (await Promise.all(rawImages.map(ensureImageDataUrl))).filter(Boolean);

  const rawText = (documentData.extractedText || '').trim();
  if (images.length === 0 && !rawText) {
    throw new Error('Tài liệu đang mở chưa có dữ liệu ảnh hoặc văn bản để quét đáp án.');
  }

  onProgress?.('AI đang nhận diện đáp án từ hình ảnh tài liệu...');
  return await runAiWithLocalFallback(
    {
      rawText,
      imagesBase64: images,
      questions,
      aiProvider: aiOptions?.aiProvider,
      userId: aiOptions?.userId,
    },
    rawText,
    false
  );
}

/**
 * Nhận diện bảng đáp án từ một file đáp án riêng biệt (PDF, Word, Excel, Ảnh, TXT/TEX/CSV) không giới hạn dung lượng.
 */
export async function extractAnswerKeysFromUploadedFile(
  file: File,
  questions: Question[],
  onProgress?: (msg: string) => void,
  aiOptions?: { aiProvider?: AiExtractionProvider; userId?: string }
): Promise<AnswerKeyExtractionResult> {
  const lowerName = file.name.toLowerCase();

  if (
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|bmp|gif|jfif|heic|heif)$/i.test(lowerName)
  ) {
    onProgress?.('Đang đọc và chuẩn hóa ảnh bảng đáp án...');
    const dataUrl = await normalizeImageFileToDataUrl(file);
    if (!dataUrl) {
      throw new Error('Không thể đọc dữ liệu ảnh bảng đáp án này. Vui lòng thử ảnh PNG/JPG khác.');
    }
    onProgress?.('AI Vision đang nhận diện bảng đáp án từ ảnh...');
    return await extractAnswerKeysWithAi({
      imagesBase64: [dataUrl],
      questions,
      aiProvider: aiOptions?.aiProvider,
      userId: aiOptions?.userId,
    });
  }

  const fileBuf = await file.arrayBuffer();
  const headerBytes = new Uint8Array(fileBuf.slice(0, 16));
  const isPdfMagic =
    headerBytes.length >= 4 &&
    headerBytes[0] === 0x25 &&
    headerBytes[1] === 0x50 &&
    headerBytes[2] === 0x44 &&
    headerBytes[3] === 0x46; // %PDF
  const isZipMagic =
    headerBytes.length >= 2 && headerBytes[0] === 0x50 && headerBytes[1] === 0x4b; // PK

  if (file.type === 'application/pdf' || lowerName.endsWith('.pdf') || isPdfMagic) {
    try {
      const { candidateText, fullText, candidateImages } = await extractPdfAnswerPagesAndText(
        { rawFile: file },
        onProgress,
        'standalone_answer_file'
      );
      if (candidateText.trim() || fullText.trim() || candidateImages.length > 0) {
        onProgress?.('AI đang trích xuất đáp án từ tệp PDF...');
        return await runAiWithLocalFallback(
          {
            rawText: candidateText || fullText,
            imagesBase64: candidateImages,
            questions,
            aiProvider: aiOptions?.aiProvider,
            userId: aiOptions?.userId,
          },
          fullText || candidateText,
          true
        );
      }
    } catch (pdfJsErr) {
      console.warn('[AnswerKeys PDFJS] Fallback sang gửi PDF trực tiếp lên server:', pdfJsErr);
    }

    onProgress?.('Đang gửi trực tiếp tệp PDF lên máy chủ AI để đọc đáp án...');
    const pdfDataUrl = await readFileAsDataUrl(file);
    return await extractAnswerKeysWithAi({
      pdfBase64: pdfDataUrl,
      questions,
      aiProvider: aiOptions?.aiProvider,
      userId: aiOptions?.userId,
    });
  }

  if (/\.(xlsx|xls|ods)$/i.test(lowerName)) {
    onProgress?.('Đang đọc bảng tính Excel chứa đáp án...');
    const sheetText = extractSpreadsheetText(fileBuf);
    if (!sheetText) {
      throw new Error('Tệp Excel đang trống hoặc không có dữ liệu bảng đáp án.');
    }
    onProgress?.('AI đang trích xuất đáp án từ bảng Excel...');
    return await runAiWithLocalFallback(
      {
        rawText: sheetText,
        questions,
        aiProvider: aiOptions?.aiProvider,
        userId: aiOptions?.userId,
      },
      sheetText,
      true
    );
  }

  if (lowerName.endsWith('.docx') || (lowerName.endsWith('.doc') && isZipMagic)) {
    onProgress?.('Đang trích xuất nội dung & hình ảnh từ tệp Word (.docx)...');
    const { extractWordTextFromDocx, renderWordDocxToPageImages } = await import('./wordExamUtils');
    const text = await extractWordTextFromDocx(fileBuf);
    let images = await extractImagesFromDocxZip(fileBuf, 6);

    if (!text.trim() && images.length === 0) {
      onProgress?.('Đang kết xuất trang Word thành hình ảnh để nhận diện...');
      try {
        const rendered = await renderWordDocxToPageImages(fileBuf);
        images = rendered.pageDataUrls.slice(0, 6);
      } catch (renderErr) {
        console.warn('[AnswerKeys DOCX Render] Lỗi kết xuất trang Word:', renderErr);
      }
    }

    if (!text.trim() && images.length === 0) {
      throw new Error('Tệp Word (.docx) không có nội dung văn bản hay hình ảnh bảng đáp án.');
    }

    onProgress?.('AI đang bóc tách bảng đáp án từ file Word...');
    return await runAiWithLocalFallback(
      {
        rawText: text,
        imagesBase64: images,
        questions,
        aiProvider: aiOptions?.aiProvider,
        userId: aiOptions?.userId,
      },
      text,
      true
    );
  }

  if (lowerName.endsWith('.doc')) {
    const rawPreview = decodeBufferTextSmart(fileBuf.slice(0, Math.min(fileBuf.byteLength, 2048))).trimStart();
    if (/^\{\\rtf/i.test(rawPreview)) {
      onProgress?.('Đang đọc tệp Word định dạng RTF...');
      const rtfText = stripRtfToPlainText(decodeBufferTextSmart(fileBuf));
      if (!rtfText) {
        throw new Error('Tệp RTF đáp án đang trống.');
      }
      return await runAiWithLocalFallback({ rawText: rtfText, questions, aiProvider: aiOptions?.aiProvider, userId: aiOptions?.userId }, rtfText, true);
    }
    if (/^(?:<!doctype|<html|<table|mime-version:)/i.test(rawPreview)) {
      onProgress?.('Đang đọc bảng đáp án từ tệp Word HTML...');
      const htmlText = stripHtmlToAnswerTableText(decodeBufferTextSmart(fileBuf));
      if (!htmlText) {
        throw new Error('Không tìm thấy nội dung bảng đáp án trong tệp này.');
      }
      return await runAiWithLocalFallback({ rawText: htmlText, questions, aiProvider: aiOptions?.aiProvider, userId: aiOptions?.userId }, htmlText, true);
    }

    onProgress?.('Đang gửi tệp Word (.doc) lên máy chủ để đọc đáp án...');
    const dataUrl = await readFileAsDataUrl(file);
    return await extractAnswerKeysWithAi({
      wordBase64: dataUrl,
      questions,
      aiProvider: aiOptions?.aiProvider,
      userId: aiOptions?.userId,
    });
  }

  if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) {
    onProgress?.('Đang đọc tệp CSV/TSV đáp án...');
    let csvText = '';
    try {
      csvText = extractSpreadsheetText(fileBuf);
    } catch {
      csvText = decodeBufferTextSmart(fileBuf);
    }
    if (!csvText.trim()) {
      throw new Error('Tệp CSV đáp án đang trống.');
    }
    onProgress?.('AI đang trích xuất đáp án từ tệp CSV...');
    return await runAiWithLocalFallback({ rawText: csvText, questions, aiProvider: aiOptions?.aiProvider, userId: aiOptions?.userId }, csvText, true);
  }

  // TXT / TEX / RTF / MD
  onProgress?.('Đang đọc văn bản từ tệp đáp án...');
  let plainText = decodeBufferTextSmart(fileBuf);
  if (/^\{\\rtf/i.test(plainText.trimStart())) {
    plainText = stripRtfToPlainText(plainText);
  } else if (/^(?:<!doctype|<html|<table)/i.test(plainText.trimStart())) {
    plainText = stripHtmlToAnswerTableText(plainText);
  }
  if (!plainText.trim()) {
    throw new Error('Tệp văn bản đáp án đang trống.');
  }
  onProgress?.('AI đang trích xuất đáp án từ văn bản...');
  return await runAiWithLocalFallback(
    {
      rawText: plainText,
      questions,
      aiProvider: aiOptions?.aiProvider,
      userId: aiOptions?.userId,
    },
    plainText,
    true
  );
}

/**
 * Khớp danh sách đáp án đã nhận diện vào danh sách câu hỏi trong đề thi.
 * Tự động xử lý cả 2 kiểu đánh số: đánh số lại từ Câu 1 ở mỗi phần (BGD 2025) hoặc đánh số liên tục 1..N.
 */
export function applyAnswerKeysToQuestions(
  questions: Question[],
  entries: RecognizedAnswerEntry[]
): ApplyAnswerKeysSummary {
  if (!questions.length || !entries.length) {
    return {
      updatedQuestions: questions,
      matchedCount: 0,
      matchedByPart: { part1: 0, part2: 0, part3: 0 },
      unmatchedEntriesCount: entries.length,
    };
  }

  const partCounters: Record<ExamPartType, number> = {
    part_1_mcq: 0,
    part_2_true_false: 0,
    part_3_short_answer: 0,
    part_4_essay: 0,
  };

  const qMeta = questions.map((q, idx) => {
    partCounters[q.part] = (partCounters[q.part] || 0) + 1;
    return {
      idx,
      seqNum: idx + 1,
      printedNum: q.questionNumber || idx + 1,
      partLocalNum: partCounters[q.part],
      part: q.part,
    };
  });

  // Xác định chiến lược khớp số cho từng phần (local theo phần hay liên tục toàn đề)
  const detectPreferLocalForPart = (part: ExamPartType): boolean => {
    const partMetas = qMeta.filter((m) => m.part === part);
    const partEntries = entries.filter((e) => e.part === part);
    if (partMetas.length === 0 || partEntries.length === 0) return true;
    if (part === 'part_1_mcq') return true;

    const localSet = new Set(partMetas.map((m) => m.partLocalNum));
    const seqSet = new Set(partMetas.flatMap((m) => [m.seqNum, m.printedNum]));
    const localHits = partEntries.filter((e) => localSet.has(e.questionNumber)).length;
    const seqHits = partEntries.filter((e) => seqSet.has(e.questionNumber)).length;
    return localHits >= seqHits;
  };

  const preferLocal: Record<ExamPartType, boolean> = {
    part_1_mcq: detectPreferLocalForPart('part_1_mcq'),
    part_2_true_false: detectPreferLocalForPart('part_2_true_false'),
    part_3_short_answer: detectPreferLocalForPart('part_3_short_answer'),
    part_4_essay: detectPreferLocalForPart('part_4_essay'),
  };

  const matchedEntryIndices = new Set<number>();
  let matchedByPart = { part1: 0, part2: 0, part3: 0 };

  const updatedQuestions = questions.map((q, idx) => {
    const meta = qMeta[idx];
    const preferLoc = preferLocal[q.part];

    const findEntryIdx = (targetNum: number): number =>
      entries.findIndex(
        (e, eIdx) => !matchedEntryIndices.has(eIdx) && e.part === q.part && e.questionNumber === targetNum
      );

    let entryIdx = -1;
    if (preferLoc) {
      entryIdx = findEntryIdx(meta.partLocalNum);
      if (entryIdx === -1) entryIdx = findEntryIdx(meta.printedNum);
      if (entryIdx === -1) entryIdx = findEntryIdx(meta.seqNum);
    } else {
      entryIdx = findEntryIdx(meta.printedNum);
      if (entryIdx === -1) entryIdx = findEntryIdx(meta.seqNum);
      if (entryIdx === -1) entryIdx = findEntryIdx(meta.partLocalNum);
    }

    if (entryIdx === -1) return q;

    const entry = entries[entryIdx];
    matchedEntryIndices.add(entryIdx);

    if (q.part === 'part_1_mcq' && entry.mcqAnswer) {
      matchedByPart.part1 += 1;
      const updated: QuestionPart1MCQ = {
        ...q,
        correctAnswer: entry.mcqAnswer,
        ...(entry.explanation ? { explanation: entry.explanation } : {}),
      };
      return updated;
    }

    if (q.part === 'part_2_true_false' && Array.isArray(entry.tfAnswers) && entry.tfAnswers.length > 0) {
      matchedByPart.part2 += 1;
      const baseItems = q.items || [
        { id: `tf_a_${q.id}`, subKey: 'a' as const, text: '', isCorrect: false },
        { id: `tf_b_${q.id}`, subKey: 'b' as const, text: '', isCorrect: false },
        { id: `tf_c_${q.id}`, subKey: 'c' as const, text: '', isCorrect: false },
        { id: `tf_d_${q.id}`, subKey: 'd' as const, text: '', isCorrect: false },
      ];
      const newItems = (['a', 'b', 'c', 'd'] as const).map((sk, itemIdx) => {
        const existing = baseItems.find((it) => it.subKey === sk) || baseItems[itemIdx];
        const entryVal = entry.tfAnswers?.[itemIdx];
        return {
          id: existing?.id || `tf_${sk}_${q.id}`,
          subKey: sk,
          text: existing?.text || '',
          isCorrect: typeof entryVal === 'boolean' ? entryVal : Boolean(existing?.isCorrect),
          ...(existing?.latex ? { latex: existing.latex } : {}),
          ...(existing?.imageUrl ? { imageUrl: existing.imageUrl } : {}),
        };
      });
      const updated: QuestionPart2TrueFalse = {
        ...q,
        items: newItems,
        ...(entry.explanation ? { explanation: entry.explanation } : {}),
      };
      return updated;
    }

    if (q.part === 'part_3_short_answer' && entry.shortAnswer) {
      matchedByPart.part3 += 1;
      const updated: QuestionPart3ShortAnswer = {
        ...q,
        correctAnswer: entry.shortAnswer,
        ...(entry.explanation ? { explanation: entry.explanation } : {}),
      };
      return updated;
    }

    return q;
  });

  const matchedCount = matchedByPart.part1 + matchedByPart.part2 + matchedByPart.part3;
  return {
    updatedQuestions,
    matchedCount,
    matchedByPart,
    unmatchedEntriesCount: Math.max(0, entries.length - matchedEntryIndices.size),
  };
}

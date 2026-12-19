import { ExamPartType, Question, QuestionPart1MCQ, QuestionPart2TrueFalse, QuestionPart3ShortAnswer, QuestionPart4Essay } from '../types/math';
import {
  extractAnswerKeysFromTable,
  extractExamMetadataFromHeader,
  extractTfAnswersFromExplanation,
  parseTfAnswerSequence,
} from './latexExamParser';
import { cleanQuestionStemPrefix, extractStructuredQuestionContent } from './questionTextExtractor';
import { buildServerAuthHeaders } from '../services/dbSyncService';

export type AutoCropMode = 'image_crop' | 'extract_text';
export type PdfAutoCropAiProvider = 'auto' | 'liki' | 'gemini';

export interface PdfAutoCropResult {
  questions: Question[];
  extractedText: string;
  metadata: {
    title?: string;
    grade?: 10 | 11 | 12;
    durationMinutes?: number;
  };
  methodUsed: 'pdf_coordinates' | 'gemini_vision' | 'local_layout' | 'hybrid';
  errorMessage?: string;
  noticeMessage?: string;
}

export interface VisionAnswerKeyEntry {
  part: 'part_1_mcq' | 'part_2_true_false' | 'part_3_short_answer';
  questionNumber: number;
  mcqAnswer?: string;
  tfAnswers?: boolean[];
  shortAnswer?: string;
}

interface PdfTextSegment {
  text: string;
  xMin: number;
  xMax: number;
  yTop: number;
  yBottom: number;
}

interface ColumnSlice {
  pageNumber: number;
  canvas: HTMLCanvasElement;
  cropXMin: number;
  cropXMax: number;
  segments: PdfTextSegment[];
}

interface RawCroppedQuestion {
  part: ExamPartType;
  declaredNumber: number;
  localPartNumber: number;
  canvases: HTMLCanvasElement[];
  fallbackCanvases?: HTMLCanvasElement[];
  hasIllustration?: boolean;
  textLines: string[];
  explanationLines: string[];
  presetCorrectAnswer?: string;
  extractedPrompt?: string;
  extractedOptions?: Array<{ key: 'A' | 'B' | 'C' | 'D'; text: string }>;
  extractedItems?: Array<{ subKey: 'a' | 'b' | 'c' | 'd'; text: string; isCorrect?: boolean }>;
}

const PDF_QUESTION_START_RE =
  /^(?:(?:PHẦN|Phần)\s+[IVX123]+\s*[\.\:\-]?\s*)?(?:[\[\(][^\]\)]{1,45}[\]\)]\s*)?(?:C\s*[â©ª]\s*u|CÂU|B\s*[àµ]\s*i|BÀI|Question)\s+(\d{1,3})(?=(?:\s*[\.\:\)\/\[(\*]|\s*[\-–—]\s*(?!\d)|\s+(?!(?:và|hoặc|,|đến|tới)\b)|\s*$))/i;
const PDF_QUESTION_RANGE_RE =
  /^(?:C\s*[â©ª]\s*u|CÂU|B\s*[àµ]\s*i|BÀI|Question)\s+\d{1,3}\s*(?:[\-–—]|đến|tới|và|,)\s*(?:câu|bài)?\s*\d{1,3}/i;
const PDF_ALT_NUM_START_RE = /^(\d{1,2})[\.\)\:\/]\s+(?=[A-ZÀ-Ỹa-zà-ỹ0-9\(\[$])/;

function matchPdfQuestionStart(text: string): RegExpMatchArray | null {
  const trimmed = (text || '').trim();
  if (!trimmed || PDF_QUESTION_RANGE_RE.test(trimmed)) return null;
  return trimmed.match(PDF_QUESTION_START_RE);
}

function detectPartFromLine(text: string): ExamPartType | null {
  const lower = text.toLowerCase();
  if (text.length > 260 && !/^(?:phần|phÇn)\s+[ivx1234]/i.test(text.trim())) return null;
  if (/\b(?:phần|phÇn)\s*(?:iv|4)\b/i.test(lower) || (/^(?:phần\s*(?:iv|4)\b[\.\:\-]?\s*)?tự\s+luận\b/i.test(lower) && text.length < 220)) {
    return 'part_4_essay';
  }
  if (/\b(?:phần|phÇn)\s*(?:iii|3)\b/i.test(lower) || (/trả\s+lời\s+ngắn|điền\s+đáp\s+số|điền\s+kết\s+quả/i.test(lower) && text.length < 220)) {
    return 'part_3_short_answer';
  }
  if (/\b(?:phần|phÇn)\s*(?:ii|2)\b/i.test(lower) || (/trắc\s+nghiệm\s+đúng\s*\/?\s*sai|chọn\s+đúng\s+hoặc\s+sai/i.test(lower) && text.length < 220)) {
    return 'part_2_true_false';
  }
  if (/\b(?:phần|phÇn)\s*(?:i|1)\b(?!i)/i.test(lower) || (/trắc\s+nghiệm\s+(?:nhiều\s+phương\s+án|4\s+lựa\s+chọn)/i.test(lower) && text.length < 220)) {
    return 'part_1_mcq';
  }
  return null;
}

function isAnswerSectionLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 120 || trimmed.includes('?')) return false;
  if (/nào\s+(?:dưới|sau)\s+đây/i.test(trimmed)) return false;
  return /^(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s*(?:CHI\s+TIẾT|THAM\s+KHẢO|ĐỀ\s+THI|CHÍNH\s+THỨC)?|HƯỚNG\s+DẪN\s+CHẤM|LỜI\s+GIẢI\s+CHI\s+TIẾT|ĐÁP\s+ÁN\s+VÀ\s+HƯỚNG\s+DẪN|B¶ng\s+®¸p\s+¸n|§¸p\s+¸n)/i.test(
    trimmed
  );
}

function isNoiseOrBoilerplateLine(text: string): boolean {
  const lower = text.toLowerCase().trim();
  if (!lower) return true;
  if (/^(?:trang|page)\s+\d+(?:\s*\/\s*\d+)?$/i.test(lower)) return true;
  if (/^[-–—]\s*\d+\s*[-–—]$/.test(lower)) return true;
  if (/^\d{1,2}\s*\/\s*\d{1,2}$/.test(lower)) return true;
  if (/^[-–—\*\s_]{2,}(?:hết|het)[-–—\*\s_]{0,}$/i.test(lower) || /^hết\.?$/i.test(lower)) return true;
  if (
    lower.includes('thí sinh không được sử dụng tài liệu') ||
    lower.includes('cán bộ coi thi không giải thích') ||
    lower.includes('giám thị không giải thích') ||
    lower.includes('thí sinh trả lời từ câu') ||
    lower.includes('mỗi câu hỏi thí sinh chỉ chọn') ||
    lower.includes('trong mỗi ý a), b), c), d)') ||
    lower.includes('thí sinh chọn đúng hoặc sai') ||
    lower.includes('mỗi ý đúng được') ||
    lower.includes('tô vào phiếu trả lời')
  ) {
    return true;
  }
  return false;
}

function isHeaderTitleOrSectionBanner(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return true;
  if (isNoiseOrBoilerplateLine(trimmed)) return true;

  // Nếu là dòng mở đầu câu hỏi thực sự ("Câu 1. Cho hàm số...") thì KHÔNG coi là tiêu đề
  if (matchPdfQuestionStart(trimmed)) return false;

  const lower = trimmed.toLowerCase();
  // Nếu chứa dấu hỏi hoặc phương án trả lời thực sự (ngoài dòng quy chế đã lọc ở trên) -> câu hỏi
  if (trimmed.includes('?') || hasMcqOptionMarkers(trimmed) || hasTrueFalseItemMarkers(trimmed)) {
    return false;
  }

  if (detectPartFromLine(trimmed) !== null) return true;

  if (trimmed.length <= 220) {
    if (
      /^(?:\d{1,2}[\.\)]\s*)?(?:sở\s+(?:giáo\s+dục|gd\s*(?:&|và)\s*đào\s+tạo|gdđt)|bộ\s+giáo\s+dục|ubnd\s+|phòng\s+(?:giáo\s+dục|gd)|trường\s+(?:thpt|thcs|chuyên|liên\s+cấp)|cụm\s+(?:trường|thpt))/i.test(
        lower
      )
    ) {
      return true;
    }
    if (
      /^(?:đề\s+(?:thi|kiểm\s+tra|khảo\s+sát|tham\s+khảo|minh\s+họa|chính\s+thức|ôn\s+tập)|kỳ\s+thi|kiểm\s+tra\s+(?:giữa|cuối|định\s+kỳ|học\s+kỳ)|thi\s+thử\s+tốt\s+nghiệp)/i.test(
        lower
      )
    ) {
      return true;
    }
    if (
      /^(?:năm\s+học\s+\d{4}|môn\s*[:\s]*toán|thời\s+gian\s+làm\s+bài|họ\s*(?:và\s*)?tên\s*(?:thí\s+sinh|học\s+sinh)?|số\s+báo\s+danh|sbd\s*[:\.]|mã\s+đề(?:\s+thi)?\s*[:\s\d]*|lớp\s*[:\.]|đề\s+(?:thi\s+)?gồm\s+có\s+\d+\s+trang|cộng\s+hòa\s+xã\s+hội|độc\s+lập\s*-\s*tự\s+do)/i.test(
        lower
      )
    ) {
      return true;
    }
    if (
      /^(?:câu\s+trắc\s+nghiệm\s+(?:nhiều\s+phương\s+án|đúng\s*\/?\s*sai|trả\s+lời\s+ngắn)|trắc\s+nghiệm\s+(?:nhiều\s+phương\s+án|đúng\s*\/?\s*sai|trả\s+lời\s+ngắn)|tự\s+luận|trắc\s+nghiệm\s+khách\s+quan)\b/i.test(
        lower
      )
    ) {
      return true;
    }
  }

  return false;
}

function isPageEdgeFooterOrHeader(seg: PdfTextSegment, pageHeight: number): boolean {
  const t = seg.text.trim();
  if (matchPdfQuestionStart(t) || detectPartFromLine(t) || isAnswerSectionLine(t)) return false;
  if (seg.yTop > pageHeight * 0.92 && (/^(?:trang|page|\d+|mã\s*đề)/i.test(t) || t.length < 35)) {
    return true;
  }
  if (seg.yBottom < pageHeight * 0.055 && (/^(?:trang|page|mã\s*đề|sở\s+gd|trường\s+thpt)/i.test(t) || t.length < 40)) {
    return true;
  }
  return false;
}

interface CanvasThresholds {
  whiteLuma: number;
  inkLuma: number;
}

const canvasThresholdCache = new WeakMap<HTMLCanvasElement, CanvasThresholds>();

/**
 * Ước lượng độ sáng nền giấy thực tế (85th percentile) để xử lý chính xác cả PDF sắc nét lẫn ảnh chụp đề bằng điện thoại
 */
function getCanvasThresholds(canvas: HTMLCanvasElement): CanvasThresholds {
  const cached = canvasThresholdCache.get(canvas);
  if (cached) return cached;

  const fallback: CanvasThresholds = { whiteLuma: 236, inkLuma: 224 };
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 20 || canvas.height < 20) return fallback;

  const W = canvas.width;
  const H = canvas.height;
  const data = ctx.getImageData(0, 0, W, H).data;
  const lumas: number[] = [];
  const sy = Math.max(4, Math.floor(H / 90));
  const sx = Math.max(4, Math.floor(W / 90));

  for (let y = Math.round(H * 0.04); y < Math.round(H * 0.96); y += sy) {
    for (let x = Math.round(W * 0.04); x < Math.round(W * 0.96); x += sx) {
      const idx = (y * W + x) * 4;
      const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      lumas.push(luma);
    }
  }

  if (lumas.length === 0) return fallback;
  lumas.sort((a, b) => a - b);
  const bgLuma = lumas[Math.min(lumas.length - 1, Math.floor(lumas.length * 0.85))];
  const res: CanvasThresholds =
    bgLuma >= 246
      ? { whiteLuma: 236, inkLuma: 224 }
      : {
          whiteLuma: Math.max(135, Math.round(bgLuma - 18)),
          inkLuma: Math.max(115, Math.round(bgLuma - 28)),
        };

  canvasThresholdCache.set(canvas, res);
  return res;
}

function isPixelInk(r: number, g: number, b: number, inkLuma: number): boolean {
  return 0.299 * r + 0.587 * g + 0.114 * b < inkLuma;
}

function isPixelWhite(r: number, g: number, b: number, whiteLuma: number): boolean {
  return 0.299 * r + 0.587 * g + 0.114 * b >= whiteLuma;
}

/**
 * Quét pixel trắng trên canvas để tìm rãnh hở ngang sạch nhất gần approxY, tránh cắt ngang chữ hoặc dấu thanh
 */
function findNearestWhitespaceRow(
  canvas: HTMLCanvasElement,
  approxY: number,
  minY: number,
  maxY: number,
  x0: number,
  x1: number,
  preferDirection: 'up' | 'down' | 'nearest' = 'nearest'
): number {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const clampedTarget = Math.max(0, Math.min(canvas.height - 1, Math.round(approxY)));
  if (!ctx) return clampedTarget;

  const { whiteLuma } = getCanvasThresholds(canvas);
  const startY = Math.max(0, Math.floor(Math.min(minY, maxY)));
  const endY = Math.min(canvas.height - 1, Math.ceil(Math.max(minY, maxY)));
  const left = Math.max(0, Math.floor(x0));
  const width = Math.max(1, Math.min(canvas.width - left, Math.ceil(x1 - left)));
  if (endY <= startY || width <= 2) return clampedTarget;

  const imgData = ctx.getImageData(left, startY, width, endY - startY + 1).data;
  const stepX = Math.max(2, Math.floor(width / 170));

  let bestRow = clampedTarget;
  let bestScore = -Infinity;

  for (let row = startY; row <= endY; row++) {
    const relRow = row - startY;
    const rowOffset = relRow * width * 4;
    let whiteCount = 0;
    let totalCount = 0;

    for (let px = 0; px < width; px += stepX) {
      const idx = rowOffset + px * 4;
      if (isPixelWhite(imgData[idx], imgData[idx + 1], imgData[idx + 2], whiteLuma)) {
        whiteCount++;
      }
      totalCount++;
    }

    const whiteRatio = totalCount > 0 ? whiteCount / totalCount : 1;
    const dist = Math.abs(row - clampedTarget);
    let dirPenalty = dist * 0.0011;
    if (preferDirection === 'up' && row > clampedTarget) {
      dirPenalty += (row - clampedTarget) * 0.004;
    } else if (preferDirection === 'down' && row < clampedTarget) {
      dirPenalty += (clampedTarget - row) * 0.004;
    }
    const cleanBonus = whiteRatio >= 0.985 ? 0.08 : 0;
    const score = whiteRatio + cleanBonus - dirPenalty;

    if (score > bestScore) {
      bestScore = score;
      bestRow = row;
    }
  }

  return bestRow;
}

/**
 * Tìm khe hở dọc ở giữa trang (nếu có chia 2 cột) để tránh khung cắt cột trái lấn chữ cột phải
 */
function detectPageVerticalGutter(canvas: HTMLCanvasElement): { hasTwoColumns: boolean; gutterX: number } {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const W = canvas.width;
  const H = canvas.height;
  if (!ctx || W < 120 || H < 120) return { hasTwoColumns: false, gutterX: Math.round(W * 0.5) };

  const { inkLuma } = getCanvasThresholds(canvas);
  const bodyStartY = Math.round(H * 0.14);
  const bodyEndY = Math.round(H * 0.92);
  const imgData = ctx.getImageData(0, bodyStartY, W, bodyEndY - bodyStartY).data;
  const bodyH = bodyEndY - bodyStartY;
  const stepY = Math.max(2, Math.floor(bodyH / 260));

  let bestGutterX = Math.round(W * 0.5);
  let bestDensity = Infinity;

  for (let gx = Math.round(W * 0.44); gx <= Math.round(W * 0.56); gx += 4) {
    let ink = 0;
    let total = 0;
    for (let x = Math.max(0, gx - 5); x <= Math.min(W - 1, gx + 5); x += 2) {
      for (let ry = 0; ry < bodyH; ry += stepY) {
        const idx = (ry * W + x) * 4;
        if (isPixelInk(imgData[idx], imgData[idx + 1], imgData[idx + 2], inkLuma)) ink++;
        total++;
      }
    }
    const d = total > 0 ? ink / total : 1;
    if (d < bestDensity) {
      bestDensity = d;
      bestGutterX = gx;
    }
  }

  return {
    hasTwoColumns: bestDensity < 0.015,
    gutterX: bestGutterX,
  };
}

/**
 * Cắt gọn vùng ảnh từ canvas và loại bỏ khoảng trắng thừa ở trên/dưới nội dung mực thực tế
 */
function cropCanvasWithTrim(
  srcCanvas: HTMLCanvasElement,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  padY = 12,
  padX = 12
): HTMLCanvasElement | null {
  const left = Math.max(0, Math.floor(x0));
  const right = Math.min(srcCanvas.width, Math.ceil(x1));
  const top = Math.max(0, Math.floor(y0));
  const bottom = Math.min(srcCanvas.height, Math.ceil(y1));

  const w = right - left;
  const h = bottom - top;
  if (w < 24 || h < 14) return null;

  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  const { whiteLuma } = getCanvasThresholds(srcCanvas);
  const trimLuma = Math.min(whiteLuma, 236);

  let trimTop = top;
  let trimBottom = bottom;
  let trimLeft = left;
  let trimRight = right;

  if (ctx) {
    const data = ctx.getImageData(left, top, w, h).data;
    const stepX = Math.max(1, Math.floor(w / 200));
    const stepY = Math.max(1, Math.floor(h / 200));

    let firstInkY = -1;
    let lastInkY = -1;
    for (let r = 0; r < h; r++) {
      let hasInk = false;
      const rowOff = r * w * 4;
      for (let c = 0; c < w; c += stepX) {
        const idx = rowOff + c * 4;
        if (isPixelInk(data[idx], data[idx + 1], data[idx + 2], trimLuma)) {
          hasInk = true;
          break;
        }
      }
      if (hasInk) {
        if (firstInkY === -1) firstInkY = r;
        lastInkY = r;
      }
    }

    if (firstInkY === -1 || lastInkY === -1) {
      return null; // Khung hoàn toàn trắng
    }

    let firstInkX = -1;
    let lastInkX = -1;
    for (let c = 0; c < w; c += 2) {
      let hasInk = false;
      for (let r = firstInkY; r <= lastInkY; r += stepY) {
        const idx = (r * w + c) * 4;
        if (isPixelInk(data[idx], data[idx + 1], data[idx + 2], trimLuma)) {
          hasInk = true;
          break;
        }
      }
      if (hasInk) {
        if (firstInkX === -1) firstInkX = c;
        lastInkX = c;
      }
    }

    trimTop = Math.max(0, top + firstInkY - padY);
    trimBottom = Math.min(srcCanvas.height, top + lastInkY + padY);
    if (firstInkX !== -1 && lastInkX !== -1) {
      trimLeft = Math.max(0, left + firstInkX - padX);
      trimRight = Math.min(srcCanvas.width, left + lastInkX + padX);
    }
  }

  const finalW = trimRight - trimLeft;
  const finalH = trimBottom - trimTop;
  if (finalW < 24 || finalH < 14) return null;

  const out = document.createElement('canvas');
  out.width = finalW;
  out.height = finalH;
  const oCtx = out.getContext('2d');
  if (!oCtx) return null;
  oCtx.fillStyle = '#ffffff';
  oCtx.fillRect(0, 0, finalW, finalH);
  oCtx.drawImage(srcCanvas, trimLeft, trimTop, finalW, finalH, 0, 0, finalW, finalH);
  return out;
}

/**
 * Ghép nối 1 hoặc nhiều mảnh canvas (khi câu hỏi bắc qua 2 cột hoặc 2 trang) thành ảnh JPEG sắc nét <= 1200px
 */
function stitchCanvasesToDataUrl(canvases: HTMLCanvasElement[]): string {
  const valid = canvases.filter((c) => c && c.width > 10 && c.height > 10);
  if (valid.length === 0) return '';

  const gap = 10;
  const rawW = Math.max(...valid.map((c) => c.width));
  const rawH = valid.reduce((sum, c, idx) => sum + c.height + (idx > 0 ? gap : 0), 0);

  const MAX_W = 1200;
  const scale = rawW > MAX_W ? MAX_W / rawW : 1;
  const outW = Math.max(1, Math.round(rawW * scale));
  const outH = Math.max(1, Math.round(rawH * scale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  let yCursor = 0;
  for (const piece of valid) {
    const dw = Math.round(piece.width * scale);
    const dh = Math.round(piece.height * scale);
    ctx.drawImage(piece, 0, 0, piece.width, piece.height, 0, Math.round(yCursor * scale), dw, dh);
    yCursor += piece.height + gap;
  }

  return out.toDataURL('image/jpeg', 0.9);
}

/**
 * Tái cấu trúc các text item từ PDF.js thành danh sách dòng văn bản giữ nguyên tọa độ & tách biệt 2 cột
 */
function extractPositionedSegments(
  textContent: any,
  viewport: any,
  pdfjs: any,
  pageWidth: number
): PdfTextSegment[] {
  const items = Array.isArray(textContent?.items) ? textContent.items : [];
  const scaleFactor = viewport.scale || 2.0;

  interface CharRun {
    str: string;
    xMin: number;
    xMax: number;
    yBaseline: number;
    yTop: number;
    yBottom: number;
    fontPx: number;
  }

  const runs: CharRun[] = [];
  for (const item of items) {
    const str = String(item.str || '');
    if (!str.trim()) continue;
    const m = pdfjs.Util.transform(viewport.transform, item.transform);
    const xMin = m[4];
    const yBaseline = m[5];
    const fontPx = Math.max(10, Math.hypot(m[0], m[1]) || (item.height || 12) * scaleFactor);
    const wPx = Math.max(4, (item.width || str.length * 4) * scaleFactor);
    runs.push({
      str,
      xMin,
      xMax: xMin + wPx,
      yBaseline,
      yTop: yBaseline - fontPx * 0.98,
      yBottom: yBaseline + fontPx * 0.34,
      fontPx,
    });
  }

  if (runs.length === 0) return [];
  runs.sort((a, b) => a.yBaseline - b.yBaseline || a.xMin - b.xMin);

  // Gom nhóm theo hàng ngang (chịu sai số nhỏ cho chỉ số trên/dưới trong công thức toán)
  const rows: CharRun[][] = [];
  for (const r of runs) {
    const lastRow = rows[rows.length - 1];
    if (lastRow) {
      const refY = lastRow[0].yBaseline;
      const refFont = lastRow[0].fontPx;
      if (Math.abs(r.yBaseline - refY) <= Math.max(8, refFont * 0.55)) {
        lastRow.push(r);
        continue;
      }
    }
    rows.push([r]);
  }

  const columnGapThreshold = Math.max(55, pageWidth * 0.055);
  const segments: PdfTextSegment[] = [];

  for (const row of rows) {
    row.sort((a, b) => a.xMin - b.xMin);
    let currentRuns: CharRun[] = [row[0]];

    const flushSegment = () => {
      if (currentRuns.length === 0) return;
      let text = '';
      let prevEnd = currentRuns[0].xMin;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (let i = 0; i < currentRuns.length; i++) {
        const cur = currentRuns[i];
        const gap = cur.xMin - prevEnd;
        if (i > 0 && gap > cur.fontPx * 0.22 && !text.endsWith(' ') && !cur.str.startsWith(' ')) {
          text += ' ';
        }
        text += cur.str;
        prevEnd = Math.max(prevEnd, cur.xMax);
        minX = Math.min(minX, cur.xMin);
        maxX = Math.max(maxX, cur.xMax);
        minY = Math.min(minY, cur.yTop);
        maxY = Math.max(maxY, cur.yBottom);
      }

      const cleaned = text.replace(/\s+/g, ' ').trim();
      if (cleaned) {
        segments.push({
          text: cleaned,
          xMin: minX,
          xMax: maxX,
          yTop: minY,
          yBottom: maxY,
        });
      }
    };

    for (let i = 1; i < row.length; i++) {
      const prev = currentRuns[currentRuns.length - 1];
      const cur = row[i];
      if (cur.xMin - prev.xMax > columnGapThreshold) {
        flushSegment();
        currentRuns = [cur];
      } else {
        currentRuns.push(cur);
      }
    }
    flushSegment();
  }

  return segments;
}

/**
 * Gom các segment cùng hàng ngang thành một chuỗi phân tách bởi " | " để giữ nguyên cấu trúc bảng đáp án PDF
 * (VD: bảng BGD 2025 dạng lưới Câu 1..4 và hàng a), b), c), d) Đ/S).
 */
function buildRowJoinedLinesFromSegments(segments: PdfTextSegment[]): string[] {
  if (!segments || segments.length === 0) return [];
  const sorted = [...segments].sort((a, b) => a.yTop - b.yTop || a.xMin - b.xMin);
  const rows: PdfTextSegment[][] = [];
  for (const seg of sorted) {
    const lastRow = rows[rows.length - 1];
    if (lastRow) {
      const refSeg = lastRow[0];
      const tol = Math.max(10, Math.min(20, (refSeg.yBottom - refSeg.yTop) * 0.65));
      if (Math.abs(seg.yTop - refSeg.yTop) <= tol) {
        lastRow.push(seg);
        continue;
      }
    }
    rows.push([seg]);
  }
  return rows
    .map((row) => {
      row.sort((a, b) => a.xMin - b.xMin);
      return row
        .map((s) => s.text.trim())
        .filter(Boolean)
        .join(' | ');
    })
    .filter(Boolean);
}

/**
 * Giữ nguyên cấu trúc hàng bảng giá trị / bảng số liệu (>= 3 ô cùng hàng ngang) thành dạng "| ..." khi gom text câu hỏi
 */
function formatQuestionSegmentsToLines(segments: PdfTextSegment[]): string[] {
  if (!segments || segments.length === 0) return [];
  const sorted = [...segments].sort((a, b) => a.yTop - b.yTop || a.xMin - b.xMin);
  const rows: PdfTextSegment[][] = [];
  for (const seg of sorted) {
    const lastRow = rows[rows.length - 1];
    if (lastRow) {
      const refSeg = lastRow[0];
      const tol = Math.max(7, Math.min(12, (refSeg.yBottom - refSeg.yTop) * 0.45));
      if (Math.abs(seg.yTop - refSeg.yTop) <= tol) {
        lastRow.push(seg);
        continue;
      }
    }
    rows.push([seg]);
  }

  const out: string[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.xMin - b.xMin);
    const texts = row.map((s) => s.text.trim()).filter(Boolean);
    if (texts.length === 0) continue;
    if (texts.length === 1) {
      out.push(texts[0]);
      continue;
    }
    const optionMarkerCount = texts.filter((t) => /^(?:\(\s*[A-Da-d]\s*\)|[A-Da-d]\s*[\.\:\)])\s*\S/.test(t)).length;
    if (texts.length >= 3 && optionMarkerCount < 2) {
      out.push(`| ${texts.join(' | ')} |`);
    } else if (optionMarkerCount >= 2) {
      out.push(texts.join('   '));
    } else {
      for (const t of texts) out.push(t);
    }
  }
  return out;
}

/**
 * Quét xuống phía dưới dòng chữ cuối cùng của câu hỏi để giữ trọn hình vẽ/đồ thị đi kèm
 * mà không ôm thừa khoảng trắng trống hoặc chân trang bên dưới.
 */
function findConnectedDiagramBottom(
  canvas: HTMLCanvasElement,
  textBottomY: number,
  maxAllowedY: number,
  x0: number,
  x1: number
): number {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const startY = Math.max(0, Math.min(canvas.height - 1, Math.round(textBottomY + 4)));
  const endY = Math.max(startY, Math.min(canvas.height - 1, Math.round(maxAllowedY)));
  if (!ctx || endY <= startY + 8) return Math.min(canvas.height, Math.round(textBottomY + 24));

  const left = Math.max(0, Math.floor(x0));
  const width = Math.max(1, Math.min(canvas.width - left, Math.ceil(x1 - left)));
  if (width <= 8) return Math.min(canvas.height, Math.round(textBottomY + 24));

  const { inkLuma } = getCanvasThresholds(canvas);
  const data = ctx.getImageData(left, startY, width, endY - startY + 1).data;
  const stepX = Math.max(2, Math.floor(width / 180));

  let lastInkRelRow = 0;
  let blankStreak = 0;
  let sawDiagramInk = false;

  for (let relY = 0; relY <= endY - startY; relY++) {
    const rowOff = relY * width * 4;
    let darkCount = 0;
    for (let px = 0; px < width; px += stepX) {
      const idx = rowOff + px * 4;
      if (isPixelInk(data[idx], data[idx + 1], data[idx + 2], inkLuma)) {
        darkCount++;
      }
    }
    if (darkCount >= 2) {
      lastInkRelRow = relY;
      blankStreak = 0;
      if (relY > 14) sawDiagramInk = true;
    } else {
      blankStreak++;
      if (!sawDiagramInk && blankStreak > 64) break;
      if (sawDiagramInk && blankStreak > 46) break;
    }
  }

  return Math.min(endY, Math.max(startY + 18, startY + lastInkRelRow + 18));
}

/**
 * Tách RIÊNG vùng hình minh họa / đồ thị / bảng biến thiên nằm ngoài các hộp chữ PDF (dùng cho chế độ tọa độ PDF)
 * Trả về null nếu câu hỏi chỉ gồm chữ viết và công thức toán học thông thường.
 */
function extractFigureCanvasOutsideText(
  canvas: HTMLCanvasElement,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  segs: PdfTextSegment[] | undefined
): HTMLCanvasElement | null {
  if (!segs || segs.length === 0) return null;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const left = Math.max(0, Math.floor(x0));
  const right = Math.min(canvas.width, Math.ceil(x1));
  const top = Math.max(0, Math.floor(y0));
  const bottom = Math.min(canvas.height, Math.ceil(y1));
  const w = right - left;
  const h = bottom - top;
  if (w < 60 || h < 48) return null;

  const { inkLuma } = getCanvasThresholds(canvas);
  const imgData = ctx.getImageData(left, top, w, h).data;

  // Mask tất cả hộp text PDF (mở rộng nhẹ để không bắt nhầm nét phân số/căn thức/mũ trong dòng chữ)
  const masks = segs.map((s) => ({
    x0: s.xMin - left - 5,
    x1: s.xMax - left + 5,
    y0: s.yTop - top - 5,
    y1: s.yBottom - top + 5,
  }));

  const isInsideMask = (rx: number, ry: number): boolean => {
    for (let i = 0; i < masks.length; i++) {
      const m = masks[i];
      if (rx >= m.x0 && rx <= m.x1 && ry >= m.y0 && ry <= m.y1) return true;
    }
    return false;
  };

  const step = 2;
  const rowDark = new Int32Array(h);
  const rowMinX = new Int32Array(h);
  const rowMaxX = new Int32Array(h);
  rowMinX.fill(w);
  rowMaxX.fill(-1);

  interface HorzRuleRow {
    y: number;
    xMin: number;
    xMax: number;
  }
  const minRuleSpan = Math.max(85, Math.round(w * 0.24));
  const horzRules: HorzRuleRow[] = [];

  for (let ry = 0; ry < h; ry += step) {
    let cnt = 0;
    let mn = w;
    let mx = -1;
    let rawDark = 0;
    let rawMin = w;
    let rawMax = -1;
    const rowOff = ry * w * 4;
    for (let rx = 0; rx < w; rx += step) {
      const idx = rowOff + rx * 4;
      if (isPixelInk(imgData[idx], imgData[idx + 1], imgData[idx + 2], inkLuma)) {
        rawDark++;
        if (rx < rawMin) rawMin = rx;
        if (rx > rawMax) rawMax = rx;

        if (!isInsideMask(rx, ry)) {
          cnt++;
          if (rx < mn) mn = rx;
          if (rx > mx) mx = rx;
        }
      }
    }
    rowDark[ry] = cnt;
    rowMinX[ry] = mn;
    rowMaxX[ry] = mx;

    const rawSpan = rawMax - rawMin;
    if (rawSpan >= minRuleSpan && rawDark * step >= rawSpan * 0.42) {
      horzRules.push({ y: ry, xMin: rawMin, xMax: rawMax });
    }
  }

  // Gom các dải hàng dọc liên tiếp có mực phi-văn-bản
  interface FigBand {
    yTop: number;
    yBottom: number;
    xMin: number;
    xMax: number;
    darkSum: number;
    activeRows: number;
  }
  const bands: FigBand[] = [];
  let cur: FigBand | null = null;
  let blankRows = 0;

  for (let ry = 0; ry < h; ry += step) {
    if (rowDark[ry] >= 2) {
      if (!cur) {
        cur = {
          yTop: ry,
          yBottom: ry,
          xMin: rowMinX[ry],
          xMax: rowMaxX[ry],
          darkSum: rowDark[ry],
          activeRows: 1,
        };
      } else {
        cur.yBottom = ry;
        if (rowMinX[ry] < cur.xMin) cur.xMin = rowMinX[ry];
        if (rowMaxX[ry] > cur.xMax) cur.xMax = rowMaxX[ry];
        cur.darkSum += rowDark[ry];
        cur.activeRows += 1;
      }
      blankRows = 0;
    } else if (cur) {
      blankRows += step;
      if (blankRows > 18) {
        bands.push(cur);
        cur = null;
      }
    }
  }
  if (cur) bands.push(cur);

  // Phát hiện bảng giá trị / bảng biến thiên / bảng số liệu theo các đường kẻ ngang song song trên nền raw
  const tableBands: FigBand[] = [];
  if (horzRules.length >= 2) {
    // Khử các nét dày trùng nhau trong cùng 1 đường kẻ (cách nhau <= 6px)
    const distinctRules: HorzRuleRow[] = [];
    for (const r of horzRules) {
      const prev = distinctRules[distinctRules.length - 1];
      if (prev && r.y - prev.y <= 6) {
        prev.xMin = Math.min(prev.xMin, r.xMin);
        prev.xMax = Math.max(prev.xMax, r.xMax);
      } else {
        distinctRules.push({ ...r });
      }
    }

    let rStart = 0;
    for (let i = 1; i <= distinctRules.length; i++) {
      if (i === distinctRules.length || distinctRules[i].y - distinctRules[i - 1].y > 110) {
        const group = distinctRules.slice(rStart, i);
        const spanY = group[group.length - 1].y - group[0].y;
        if (group.length >= 2 && spanY >= 24) {
          tableBands.push({
            yTop: Math.max(0, group[0].y - 32),
            yBottom: Math.min(h, group[group.length - 1].y + 32),
            xMin: Math.max(0, Math.min(...group.map((g) => g.xMin)) - 18),
            xMax: Math.min(w, Math.max(...group.map((g) => g.xMax)) + 18),
            darkSum: 200,
            activeRows: 20,
          });
        }
        rStart = i;
      }
    }
  }

  // Chỉ nhận vùng thực sự là hình vẽ / đồ thị / bảng biến thiên / bảng giá trị
  const qualifying = [
    ...bands.filter(
      (b) => b.yBottom - b.yTop >= 48 && b.xMax - b.xMin >= 60 && b.activeRows >= 12 && b.darkSum >= 95
    ),
    ...tableBands,
  ];
  if (qualifying.length === 0) return null;

  const figMinX = left + Math.max(0, Math.min(...qualifying.map((b) => b.xMin)) - 14);
  const figMaxX = left + Math.min(w, Math.max(...qualifying.map((b) => b.xMax)) + 14);
  const figTop = top + Math.max(0, Math.min(...qualifying.map((b) => b.yTop)) - 12);
  const figBot = top + Math.min(h, Math.max(...qualifying.map((b) => b.yBottom)) + 14);

  return cropCanvasWithTrim(canvas, figMinX, figTop, figMaxX, figBot, 8, 8);
}

function isOptionOnlySegment(text: string): boolean {
  const t = text.trim();
  return /^(?:(?:\(\s*[A-D]\s*\)|\[\s*[A-D]\s*\]|[A-D]\s*[\.\:\)])|(?:\(\s*[a-d]\s*\)|\[\s*[a-d]\s*\]|[a-d]\s*[\)\.\:]))\s*\S/.test(t) && !matchPdfQuestionStart(t);
}

/**
 * Tự động phân tích trang là 1 cột, 2 cột hay hỗn hợp (ví dụ: trên 2 cột MCQ, dưới 1 cột Đúng/Sai)
 * và tránh cắt nhầm trang 1 cột có 4 đáp án A B C D xếp hàng ngang thành 2 cột.
 */
function buildPageColumns(
  pageNumber: number,
  canvas: HTMLCanvasElement,
  rawSegments: PdfTextSegment[]
): ColumnSlice[] {
  const W = canvas.width;
  const H = canvas.height;
  const segments = rawSegments.filter((s) => !isPageEdgeFooterOrHeader(s, H));
  if (segments.length === 0) {
    return [{ pageNumber, canvas, cropXMin: 0, cropXMax: W, segments: [] }];
  }

  const sortedAll = [...segments].sort((a, b) => a.yTop - b.yTop || a.xMin - b.xMin);
  const bodySegs = sortedAll.filter((s) => !(pageNumber === 1 && s.yTop < H * 0.2));

  // Tìm khe hở dọc ở vùng giữa trang [0.43W .. 0.57W]
  const leftStarts = bodySegs.filter((s) => s.xMin < W * 0.44);
  const rightStarts = bodySegs.filter((s) => s.xMin >= W * 0.48 && s.xMin <= W * 0.72);

  let bestGutterX = W * 0.5;
  let minCrossings = Infinity;

  if (leftStarts.length >= 3 && rightStarts.length >= 3) {
    for (let gx = Math.round(W * 0.44); gx <= Math.round(W * 0.56); gx += 8) {
      const crossings = bodySegs.filter((s) => s.xMin < gx - 6 && s.xMax > gx + 6).length;
      if (crossings < minCrossings) {
        minCrossings = crossings;
        bestGutterX = gx;
      }
    }
  }

  // Phát hiện các hàng ngang chứa đáp án (VD: bên trái có "A. ..." hoặc "C. ...", bên phải cùng dòng là "B. ..." / "D. ..." hoặc giá trị đáp án)
  const leftOptionRows = leftStarts.filter(
    (l) => isOptionOnlySegment(l.text) || hasMcqOptionMarkers(l.text) || hasTrueFalseItemMarkers(l.text)
  );
  const isAlignedWithLeftOptionRow = (seg: PdfTextSegment) =>
    leftOptionRows.some((l) => Math.abs(seg.yTop - l.yTop) <= 14);

  // Kiểm tra cột phải thực sự có câu hỏi hoặc đoạn văn dài (tránh nhầm phương án C, D hoặc hàng đáp án của trang 1 cột)
  const rightQuestionStarts = rightStarts.filter(
    (s) => s.xMin >= bestGutterX - 8 && matchPdfQuestionStart(s.text) !== null
  ).length;
  const rightProseSegs = rightStarts.filter(
    (s) =>
      s.xMin >= bestGutterX - 8 &&
      !isOptionOnlySegment(s.text) &&
      !isAlignedWithLeftOptionRow(s) &&
      s.text.trim().length >= 14
  );
  const rightProseChars = rightProseSegs.reduce((sum, s) => sum + s.text.trim().length, 0);

  const twoColumnDetected =
    leftStarts.length >= 3 &&
    rightStarts.length >= 3 &&
    minCrossings <= Math.max(3, Math.floor(bodySegs.length * 0.12)) &&
    (rightQuestionStarts >= 1 || (rightProseSegs.length >= 3 && rightProseChars >= 70));

  if (!twoColumnDetected) {
    const minX = Math.min(...sortedAll.map((s) => s.xMin));
    const maxX = Math.max(...sortedAll.map((s) => s.xMax));
    return [
      {
        pageNumber,
        canvas,
        cropXMin: Math.max(0, Math.floor(minX - 24)),
        cropXMax: Math.min(W, Math.ceil(maxX + 24)),
        segments: sortedAll,
      },
    ];
  }

  // Hỗ trợ trang hỗn hợp: tìm các câu/tiêu đề PHẦN rộng ngang cả 2 cột (full-width anchors)
  const fullWidthAnchors = bodySegs.filter(
    (s) =>
      s.xMin < bestGutterX - W * 0.06 &&
      s.xMax > bestGutterX + W * 0.06 &&
      s.xMax - s.xMin > W * 0.44 &&
      (matchPdfQuestionStart(s.text) !== null || detectPartFromLine(s.text) !== null || s.text.trim().length >= 38)
  );

  // Chia các đoạn theo từng dải dọc (zone): vùng nào có ít đoạn vắt ngang thì đọc 2 cột, vùng full-width đọc 1 cột
  const yCutPoints: number[] = [];
  if (pageNumber === 1 && sortedAll.some((s) => s.yTop < H * 0.2 && s.xMax > bestGutterX + W * 0.06 && s.xMin < bestGutterX - W * 0.06)) {
    const firstColSeg = bodySegs[0];
    if (firstColSeg && firstColSeg.yTop > H * 0.08) {
      yCutPoints.push(firstColSeg.yTop - 4);
    }
  }
  for (const fw of fullWidthAnchors) {
    if (fw.yTop > H * 0.12 && !yCutPoints.some((yc) => Math.abs(yc - fw.yTop) < 30)) {
      yCutPoints.push(fw.yTop - 6);
    }
  }
  yCutPoints.sort((a, b) => a - b);

  const boundaries = [-1, ...yCutPoints, H + 100];
  const cols: ColumnSlice[] = [];

  for (let b = 0; b < boundaries.length - 1; b++) {
    const yStart = boundaries[b];
    const yEnd = boundaries[b + 1];
    const zoneSegs = sortedAll.filter((s) => s.yTop >= yStart && s.yTop < yEnd);
    if (zoneSegs.length === 0) continue;

    const zoneCrossings = zoneSegs.filter((s) => s.xMin < bestGutterX - 8 && s.xMax > bestGutterX + 8);
    const zLeft = zoneSegs.filter(
      (s) => s.xMin < bestGutterX - 4 && s.xMax <= bestGutterX + Math.max(18, W * 0.025)
    );
    const zRight = zoneSegs.filter((s) => s.xMin >= bestGutterX - 10 && !zLeft.includes(s));
    const zRightProse = zRight.filter(
      (s) => !isOptionOnlySegment(s.text) && !isAlignedWithLeftOptionRow(s) && s.text.trim().length >= 12
    );

    const zoneIsTwoCol =
      zLeft.length >= 2 &&
      zRight.length >= 2 &&
      (zRight.some((s) => matchPdfQuestionStart(s.text) !== null) || zRightProse.length >= 2) &&
      zoneCrossings.length <= Math.max(1, Math.floor(zoneSegs.length * 0.15));

    if (!zoneIsTwoCol) {
      const minX = Math.min(...zoneSegs.map((s) => s.xMin));
      const maxX = Math.max(...zoneSegs.map((s) => s.xMax));
      cols.push({
        pageNumber,
        canvas,
        cropXMin: Math.max(0, Math.floor(minX - 24)),
        cropXMax: Math.min(W, Math.ceil(maxX + 24)),
        segments: zoneSegs,
      });
    } else {
      const lMinX = Math.min(...zLeft.map((s) => s.xMin));
      cols.push({
        pageNumber,
        canvas,
        cropXMin: Math.max(0, Math.floor(lMinX - 16)),
        cropXMax: Math.min(W, Math.floor(bestGutterX - 4)),
        segments: zLeft,
      });
      const rMaxX = Math.max(...zRight.map((s) => s.xMax));
      cols.push({
        pageNumber,
        canvas,
        cropXMin: Math.max(0, Math.ceil(bestGutterX + 4)),
        cropXMax: Math.min(W, Math.ceil(rMaxX + 16)),
        segments: zRight,
      });
    }
  }

  return cols.length > 0
    ? cols
    : [{ pageNumber, canvas, cropXMin: 0, cropXMax: W, segments: sortedAll }];
}

function hasMcqOptionMarkers(text: string): boolean {
  const hasA = /(?:^|\n|\s)\s*(?:\(\s*A\s*\)\s*\S|A\s*[\.\:\)]\s*\S)/m.test(text);
  const hasB = /(?:^|\n|\s)\s*(?:\(\s*B\s*\)\s*\S|B\s*[\.\:\)]\s*\S)/m.test(text);
  const hasC = /(?:^|\n|\s)\s*(?:\(\s*C\s*\)\s*\S|C\s*[\.\:\)]\s*\S)/m.test(text);
  const hasD = /(?:^|\n|\s)\s*(?:\(\s*D\s*\)\s*\S|D\s*[\.\:\)]\s*\S)/m.test(text);
  const hitCount = Number(hasA) + Number(hasB) + Number(hasC) + Number(hasD);
  if (hitCount >= 3) return true;
  // Hỗ trợ dạng A. ... B. ... tách riêng trên dòng/khoảng trống rộng
  const strictA = /(?:^|\n|\s{2,})\s*(?:\(\s*A\s*\)\s*\S|A\s*[\.\:\)]\s*\S)/m.test(text);
  const strictB = /(?:^|\n|\s{2,})\s*(?:\(\s*B\s*\)\s*\S|B\s*[\.\:\)]\s*\S)/m.test(text);
  const strictC = /(?:^|\n|\s{2,})\s*(?:\(\s*C\s*\)\s*\S|C\s*[\.\:\)]\s*\S)/m.test(text);
  const strictD = /(?:^|\n|\s{2,})\s*(?:\(\s*D\s*\)\s*\S|D\s*[\.\:\)]\s*\S)/m.test(text);
  return (strictA && strictB && (strictC || strictD)) || (strictC && strictD && (strictA || strictB));
}

function hasTrueFalseItemMarkers(text: string): boolean {
  const hasA = /(?:^|\n|\s)\s*(?:\(\s*a\s*\)\s*\S|a\s*\)\s*\S)/m.test(text) || /(?:^|\n|\s{2,})\s*a\s*\.\s*\S/m.test(text);
  const hasB = /(?:^|\n|\s)\s*(?:\(\s*b\s*\)\s*\S|b\s*\)\s*\S)/m.test(text) || /(?:^|\n|\s{2,})\s*b\s*\.\s*\S/m.test(text);
  const hasC = /(?:^|\n|\s)\s*(?:\(\s*c\s*\)\s*\S|c\s*\)\s*\S)/m.test(text) || /(?:^|\n|\s{2,})\s*c\s*\.\s*\S/m.test(text);
  const hasD = /(?:^|\n|\s)\s*(?:\(\s*d\s*\)\s*\S|d\s*\)\s*\S)/m.test(text) || /(?:^|\n|\s{2,})\s*d\s*\.\s*\S/m.test(text);
  return Number(hasA) + Number(hasB) + Number(hasC) + Number(hasD) >= 3;
}

function finalizeQuestionsFromRaw(
  rawList: RawCroppedQuestion[],
  fullDocumentText: string,
  answerKeyText: string,
  idPrefix: string,
  structuredEntries: VisionAnswerKeyEntry[] = [],
  cropMode: AutoCropMode = 'extract_text'
): Question[] {
  // Hợp nhất đáp án từ toàn bộ văn bản trước, sau đó phủ kết quả từ phần answerKeyText chuyên biệt (tránh bỏ sót Đúng/Sai khi answerKeyText chỉ có 1 phần)
  const docKeys = fullDocumentText ? extractAnswerKeysFromTable(fullDocumentText, false) : extractAnswerKeysFromTable('', false);
  const ansKeys = answerKeyText ? extractAnswerKeysFromTable(answerKeyText, true) : null;

  const parsedKeys = {
    mcqAnswers: { ...docKeys.mcqAnswers, ...(ansKeys?.mcqAnswers || {}) },
    tfAnswers: { ...docKeys.tfAnswers, ...(ansKeys?.tfAnswers || {}) },
    shortAnswers: { ...docKeys.shortAnswers, ...(ansKeys?.shortAnswers || {}) },
    byPart: {
      part_1_mcq: { ...(docKeys.byPart?.part_1_mcq || {}), ...(ansKeys?.byPart?.part_1_mcq || {}) },
      part_2_true_false: {
        ...(docKeys.byPart?.part_2_true_false || {}),
        ...(ansKeys?.byPart?.part_2_true_false || {}),
      },
      part_3_short_answer: {
        ...(docKeys.byPart?.part_3_short_answer || {}),
        ...(ansKeys?.byPart?.part_3_short_answer || {}),
      },
    },
  };

  // Hợp nhất bảng đáp án có cấu trúc trực tiếp từ AI Vision (ưu tiên cao hơn regex)
  for (const entry of structuredEntries) {
    const qNum = Number(entry.questionNumber);
    if (!Number.isFinite(qNum) || qNum <= 0) continue;
    if (entry.part === 'part_1_mcq' && entry.mcqAnswer && /^[A-D]$/i.test(entry.mcqAnswer.trim())) {
      const ans = entry.mcqAnswer.trim().toUpperCase() as 'A' | 'B' | 'C' | 'D';
      parsedKeys.mcqAnswers[qNum] = ans;
      if (parsedKeys.byPart) parsedKeys.byPart.part_1_mcq[qNum] = ans;
    } else if (entry.part === 'part_2_true_false' && Array.isArray(entry.tfAnswers) && entry.tfAnswers.length >= 2) {
      const tfMap: Record<string, boolean> = {};
      (['a', 'b', 'c', 'd'] as const).forEach((sk, idx) => {
        if (typeof entry.tfAnswers![idx] === 'boolean') tfMap[sk] = entry.tfAnswers![idx];
      });
      if (Object.keys(tfMap).length >= 2) {
        parsedKeys.tfAnswers[qNum] = tfMap;
        if (parsedKeys.byPart) parsedKeys.byPart.part_2_true_false[qNum] = tfMap;
      }
    } else if (entry.part === 'part_3_short_answer' && entry.shortAnswer && entry.shortAnswer.trim()) {
      const sVal = entry.shortAnswer.trim().replace(',', '.').slice(0, 10);
      parsedKeys.shortAnswers[qNum] = sVal;
      if (parsedKeys.byPart) parsedKeys.byPart.part_3_short_answer[qNum] = sVal;
    }
  }

  // Pass 1: Xác định dạng câu hỏi ban đầu dựa trên nhãn phương án thực tế (A-D vs a-d vs không có phương án)
  const resolved = rawList.map((item) => {
    const fullQText = item.textLines.join('\n');
    const fullExpl = item.explanationLines.join('\n').trim();
    const hasUpper =
      hasMcqOptionMarkers(fullQText) ||
      (item.extractedOptions ? item.extractedOptions.filter((o) => o.text.trim()).length >= 3 : false);
    const hasLower =
      hasTrueFalseItemMarkers(fullQText) ||
      (item.extractedItems ? item.extractedItems.filter((it) => it.text.trim()).length >= 3 : false);

    let part = item.part;
    if (hasUpper && !hasLower) {
      part = 'part_1_mcq';
    } else if (hasLower && !hasUpper) {
      part = 'part_2_true_false';
    } else if (
      part === 'part_1_mcq' &&
      !hasUpper &&
      !hasLower &&
      fullQText.trim().length > 30 &&
      /(?:trả\s*lời\s*ngắn|điền\s*(?:đáp\s*số|kết\s*quả)|viết\s+kết\s*quả|làm\s+tròn\s+(?:đến|kết\s*quả)\s+hàng)/i.test(fullQText)
    ) {
      part = 'part_3_short_answer';
    }

    return {
      item,
      part,
      hasUpper,
      hasLower,
      fullQText,
      fullExpl,
    };
  });

  // Pass 2: Sửa sai lệch cục bộ theo tính liên tục của từng PHẦN trong đề thi (tránh 1 câu bị tụt nhầm dạng giữa khối Đúng/Sai hoặc Trả lời ngắn)
  let sawTfBlock = false;
  let inTailShortAnswer = false;
  for (let i = 0; i < resolved.length; i++) {
    const cur = resolved[i];
    const prev = i > 0 ? resolved[i - 1] : null;
    const next = i + 1 < resolved.length ? resolved[i + 1] : null;

    if (cur.part === 'part_2_true_false') sawTfBlock = true;
    if (cur.part === 'part_3_short_answer') inTailShortAnswer = true;

    if (!cur.hasUpper && !cur.hasLower && cur.part !== 'part_4_essay') {
      // Kẹp giữa 2 câu Đúng/Sai -> Đúng/Sai
      if (prev?.part === 'part_2_true_false' && next?.part === 'part_2_true_false') {
        cur.part = 'part_2_true_false';
      } else if (prev?.part === 'part_3_short_answer' && next?.part === 'part_3_short_answer') {
        cur.part = 'part_3_short_answer';
      } else if (prev?.part === 'part_4_essay' && next?.part === 'part_4_essay') {
        cur.part = 'part_4_essay';
      } else if (
        cur.part === 'part_1_mcq' &&
        sawTfBlock &&
        prev?.part === 'part_2_true_false' &&
        cur.item.declaredNumber === 1 &&
        prev.item.declaredNumber >= 2
      ) {
        // Số câu reset về 1 ngay sau khối Đúng/Sai nhưng không có A-D và không có a-d -> sang Phần III Trả lời ngắn
        cur.part = 'part_3_short_answer';
        inTailShortAnswer = true;
      } else if (
        cur.part === 'part_1_mcq' &&
        inTailShortAnswer &&
        prev?.part === 'part_3_short_answer' &&
        cur.item.declaredNumber === prev.item.declaredNumber + 1
      ) {
        cur.part = 'part_3_short_answer';
      } else if (
        cur.part === 'part_1_mcq' &&
        sawTfBlock &&
        cur.fullQText.trim().length > 35 &&
        /(?:trả\s*lời\s*ngắn|điền\s*(?:đáp\s*số|kết\s*quả)|làm\s+tròn\s+(?:đến|kết\s*quả)|bằng\s+bao\s+nhiêu\s*\??)/i.test(
          cur.fullQText
        )
      ) {
        cur.part = 'part_3_short_answer';
        inTailShortAnswer = true;
      }
    }
  }

  const baseTs = Date.now();
  const questions: Question[] = [];

  for (let i = 0; i < resolved.length; i++) {
    const entry = resolved[i];
    const item = entry.item;
    const seqNum = i + 1;
    const fullQText = entry.fullQText;
    const fullExpl = entry.fullExpl;
    const finalPart = entry.part;

    const numCandidates = [item.declaredNumber, item.localPartNumber, seqNum];
    const parsedContent = extractStructuredQuestionContent(fullQText, finalPart);
    const extractedStem = cleanQuestionStemPrefix(item.extractedPrompt || '') || parsedContent.prompt;

    const resolvedOptions = (['A', 'B', 'C', 'D'] as const).map((k) => {
      const visionOpt = item.extractedOptions?.find((o) => o.key === k);
      const parsedOpt = parsedContent.options.find((o) => o.key === k);
      return {
        key: k,
        text: (visionOpt?.text || parsedOpt?.text || '').trim(),
      };
    });

    const resolvedTfTexts = (['a', 'b', 'c', 'd'] as const).map((sk) => {
      const visionIt = item.extractedItems?.find((it) => it.subKey === sk);
      const parsedIt = parsedContent.items.find((it) => it.subKey === sk);
      return {
        sk,
        visionIt,
        parsedIt,
        text: (visionIt?.text || parsedIt?.text || '').trim(),
      };
    });

    const hasPlaceholderOpt =
      finalPart === 'part_1_mcq'
        ? resolvedOptions.some((o) => /\[hình\s*vẽ/i.test(o.text))
        : finalPart === 'part_2_true_false'
        ? resolvedTfTexts.some((it) => /\[hình\s*vẽ/i.test(it.text))
        : false;

    const hasCompleteText =
      extractedStem.trim().length >= 5 &&
      !hasPlaceholderOpt &&
      (finalPart === 'part_1_mcq'
        ? resolvedOptions.filter((o) => o.text.length > 0).length >= 3
        : finalPart === 'part_2_true_false'
        ? resolvedTfTexts.filter((it) => it.text.length > 0).length >= 3
        : extractedStem.trim().length >= 8);

    const isImageOnlyMode = cropMode === 'image_crop';
    const figureDataUrl = stitchCanvasesToDataUrl(item.canvases);
    const fallbackDataUrl =
      item.fallbackCanvases && item.fallbackCanvases.length > 0
        ? stitchCanvasesToDataUrl(item.fallbackCanvases)
        : '';

    const combinedText = `${extractedStem}\n${fullQText}`;
    const hasStructuredInlineTable =
      /\\begin\{(?:tabular|array)\}/i.test(extractedStem) ||
      (/\|.*\|/.test(extractedStem) && /\r?\n[^\n]*\|.*\|/.test(extractedStem));
    const mentionsTableOrFigure =
      /(?:bảng\s+(?:giá\s*trị|số\s*liệu|thống\s*kê|tần\s*số|phân\s*bố|biến\s*thiên|xét\s*dấu|sau|dưới\s*đây|bên)|mẫu\s+số\s*liệu(?:\s+sau)?|biểu\s+đồ|đồ\s+thị|hình\s+(?:vẽ|bên|sau|dưới))/i.test(
        combinedText
      );
    const hasSuspectedRawStackedFraction =
      !item.extractedPrompt &&
      /\n\s*[-+]?(?:[a-zA-Z0-9]{1,8})\s*\n\s*[-+]?(?:[a-zA-Z0-9]{1,8})\s*(?:\n|$)/.test(fullQText);

    // Nếu ở chế độ Cắt câu hỏi (giống ban đầu): luôn ưu tiên ảnh nguyên câu; nếu ở chế độ Trích xuất: chỉ gắn ảnh hình minh họa (hoặc dự phòng nếu thiếu chữ/thiếu bảng/phân số tách dòng)
    const croppedDataUrl = isImageOnlyMode
      ? fallbackDataUrl || figureDataUrl
      : figureDataUrl ||
        (!hasCompleteText || (mentionsTableOrFigure && !hasStructuredInlineTable) || hasSuspectedRawStackedFraction
          ? fallbackDataUrl
          : '');

    if (finalPart === 'part_2_true_false') {
      let tfKey: Record<string, boolean> | undefined;
      if (item.presetCorrectAnswer) {
        const parsedPreset = parseTfAnswerSequence(item.presetCorrectAnswer, true);
        if (parsedPreset) {
          tfKey = parsedPreset;
        }
      }
      if (!tfKey) {
        for (const n of numCandidates) {
          if (parsedKeys.byPart?.part_2_true_false?.[n]) {
            tfKey = parsedKeys.byPart.part_2_true_false[n];
            break;
          }
        }
      }
      if (!tfKey) {
        for (const n of numCandidates) {
          if (parsedKeys.tfAnswers[n]) {
            tfKey = parsedKeys.tfAnswers[n];
            break;
          }
        }
      }

      const explTfKey = extractTfAnswersFromExplanation(fullExpl);

      const qObj: QuestionPart2TrueFalse = {
        id: `${idPrefix}_${baseTs}_${seqNum}`,
        part: 'part_2_true_false',
        questionNumber: seqNum,
        prompt: isImageOnlyMode
          ? `Câu ${seqNum}. Xét tính đúng/sai của các mệnh đề sau:`
          : extractedStem || `Câu ${seqNum}. Xét tính đúng/sai của các mệnh đề sau:`,
        pdfAttachmentUrl: croppedDataUrl || undefined,
        imageAttachment: croppedDataUrl || undefined,
        items: resolvedTfTexts.map(({ sk, visionIt, parsedIt, text: itemText }) => {
          const resolvedCorrect =
            tfKey && tfKey[sk] !== undefined
              ? tfKey[sk]
              : typeof parsedIt?.isCorrect === 'boolean'
              ? parsedIt.isCorrect
              : explTfKey && explTfKey[sk] !== undefined
              ? explTfKey[sk]!
              : typeof visionIt?.isCorrect === 'boolean'
              ? visionIt.isCorrect
              : sk === 'a' || sk === 'b';
          return {
            id: `tf_${sk}_${baseTs}_${i}`,
            subKey: sk,
            text: isImageOnlyMode ? '' : itemText,
            isCorrect: resolvedCorrect,
          };
        }),
        explanation: fullExpl,
        points: 1.0,
      };
      questions.push(qObj);
    } else if (finalPart === 'part_3_short_answer') {
      let ans = (item.presetCorrectAnswer || '').trim().slice(0, 10);
      if (!ans && parsedContent.inlineShortAnswer) {
        ans = parsedContent.inlineShortAnswer;
      }
      if (!ans) {
        const inlineAns = (fullQText + '\n' + fullExpl).match(/(?:Đáp\s*(?:án|số)|Kết\s*quả)\s*[:\.]?\s*([-+]?\d+(?:[.,\/]\d+)?)/i);
        if (inlineAns) ans = inlineAns[1].replace(',', '.').slice(0, 10);
      }
      if (!ans) {
        for (const n of numCandidates) {
          const k = parsedKeys.byPart?.part_3_short_answer?.[n] || parsedKeys.shortAnswers[n];
          if (k) {
            ans = k;
            break;
          }
        }
      }
      const qObj: QuestionPart3ShortAnswer = {
        id: `${idPrefix}_${baseTs}_${seqNum}`,
        part: 'part_3_short_answer',
        questionNumber: seqNum,
        prompt: isImageOnlyMode
          ? `Câu ${seqNum}. Điền đáp số của bài toán:`
          : extractedStem || `Câu ${seqNum}. Điền đáp số của bài toán:`,
        pdfAttachmentUrl: croppedDataUrl || undefined,
        imageAttachment: croppedDataUrl || undefined,
        correctAnswer: ans,
        explanation: fullExpl,
        points: 0.5,
      };
      questions.push(qObj);
    } else if (finalPart === 'part_4_essay') {
      const qObj: QuestionPart4Essay = {
        id: `${idPrefix}_${baseTs}_${seqNum}`,
        part: 'part_4_essay',
        questionNumber: seqNum,
        prompt: isImageOnlyMode
          ? `Câu ${seqNum}. Trình bày lời giải chi tiết:`
          : extractedStem || `Câu ${seqNum}. Trình bày lời giải chi tiết:`,
        pdfAttachmentUrl: croppedDataUrl || undefined,
        imageAttachment: croppedDataUrl || undefined,
        sampleAnswer: fullExpl || undefined,
        explanation: fullExpl,
        points: 2.0,
      };
      questions.push(qObj);
    } else {
      let mcqAns: 'A' | 'B' | 'C' | 'D' = 'A';
      if (item.presetCorrectAnswer && /^[A-D]$/i.test(item.presetCorrectAnswer.trim())) {
        mcqAns = item.presetCorrectAnswer.trim().toUpperCase() as 'A' | 'B' | 'C' | 'D';
      } else if (parsedContent.inlineMcqAnswer) {
        mcqAns = parsedContent.inlineMcqAnswer;
      } else {
        const inlineAns = (fullQText + '\n' + fullExpl).match(/(?:Đáp\s*án|Chọn|Key)\s*[:\.]?\s*([A-D])\b/i);
        if (inlineAns) {
          mcqAns = inlineAns[1].toUpperCase() as 'A' | 'B' | 'C' | 'D';
        } else {
          for (const n of numCandidates) {
            const k = parsedKeys.byPart?.part_1_mcq?.[n] || parsedKeys.mcqAnswers[n];
            if (k) {
              mcqAns = k;
              break;
            }
          }
        }
      }

      const qObj: QuestionPart1MCQ = {
        id: `${idPrefix}_${baseTs}_${seqNum}`,
        part: 'part_1_mcq',
        questionNumber: seqNum,
        prompt: isImageOnlyMode
          ? `Câu ${seqNum}. Chọn một phương án đúng nhất:`
          : extractedStem || `Câu ${seqNum}. Chọn một phương án đúng nhất:`,
        pdfAttachmentUrl: croppedDataUrl || undefined,
        imageAttachment: croppedDataUrl || undefined,
        options: isImageOnlyMode
          ? (['A', 'B', 'C', 'D'] as const).map((k) => ({ key: k, text: '' }))
          : resolvedOptions,
        correctAnswer: mcqAns,
        explanation: fullExpl,
        points: 0.25,
      };
      questions.push(qObj);
    }
  }

  return questions;
}

async function loadImageToCanvas(src: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!/^(?:data:|blob:)/i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 1200;
      canvas.height = img.naturalHeight || 1600;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
      }
      resolve(canvas);
    };
    img.onerror = () => reject(new Error('Không thể tải ảnh trang tài liệu.'));
    img.src = src;
  });
}

function canvasHasSubstantialInk(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 40 || canvas.height < 40) return false;
  const W = canvas.width;
  const H = canvas.height;
  const { inkLuma } = getCanvasThresholds(canvas);
  const imgData = ctx.getImageData(0, 0, W, H).data;
  let dark = 0;
  const sy = Math.max(4, Math.floor(H / 120));
  const sx = Math.max(4, Math.floor(W / 120));
  for (let y = Math.round(H * 0.08); y < Math.round(H * 0.9); y += sy) {
    for (let x = Math.round(W * 0.06); x < Math.round(W * 0.94); x += sx) {
      const idx = (y * W + x) * 4;
      if (isPixelInk(imgData[idx], imgData[idx + 1], imgData[idx + 2], inkLuma)) {
        dark++;
        if (dark >= 45) return true;
      }
    }
  }
  return false;
}

/**
 * Tách khung câu hỏi bằng Computer Vision cục bộ dựa trên khe trắng, đối xứng cột và căn lề trái
 * (hỗ trợ cả ảnh chụp nền tối nhờ ngưỡng độ sáng giấy thích ứng)
 */
function extractLayoutRawQuestionsForPage(
  canvas: HTMLCanvasElement,
  pIdx: number,
  startQuestionIndex: number
): RawCroppedQuestion[] {
  const W = canvas.width;
  const H = canvas.height;
  const rawQuestions: RawCroppedQuestion[] = [];
  if (W < 40 || H < 40) return rawQuestions;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return rawQuestions;

  const { inkLuma } = getCanvasThresholds(canvas);
  const imgData = ctx.getImageData(0, 0, W, H).data;
  const isInk = (x: number, y: number): boolean => {
    const idx = (y * W + x) * 4;
    return isPixelInk(imgData[idx], imgData[idx + 1], imgData[idx + 2], inkLuma);
  };

  // 1. Dò xem trang có chia 2 cột hay không (kiểm tra cả khe giữa lẫn tỷ lệ dòng xuyên qua giữa trang)
  const bodyStartY = pIdx === 0 ? Math.round(H * 0.16) : Math.round(H * 0.05);
  const bodyEndY = Math.round(H * 0.93);
  const bodyStepY = Math.max(2, Math.floor((bodyEndY - bodyStartY) / 320));

  let bestGutterX = -1;
  let bestGutterInk = Infinity;
  const searchStartX = Math.round(W * 0.43);
  const searchEndX = Math.round(W * 0.57);

  for (let gx = searchStartX; gx <= searchEndX; gx += 4) {
    let colInk = 0;
    let samples = 0;
    for (let x = Math.max(0, gx - 5); x <= Math.min(W - 1, gx + 5); x += 2) {
      for (let y = bodyStartY; y < bodyEndY; y += bodyStepY) {
        if (isInk(x, y)) colInk++;
        samples++;
      }
    }
    const density = samples > 0 ? colInk / samples : 1;
    if (density < bestGutterInk) {
      bestGutterInk = density;
      bestGutterX = gx;
    }
  }

  const countSideInk = (x0: number, x1: number) => {
    let ink = 0;
    const sx = Math.max(3, Math.floor((x1 - x0) / 80));
    for (let y = bodyStartY; y < bodyEndY; y += bodyStepY * 2) {
      for (let x = x0; x < x1; x += sx) {
        if (isInk(x, y)) ink++;
      }
    }
    return ink;
  };

  // Đếm tỷ lệ dòng vắt ngang vùng giữa (nếu nhiều dòng kéo dài xuyên tâm thì là 1 cột chứ không phải 2 cột)
  let centerCrossingRows = 0;
  let activeBodyRows = 0;
  if (bestGutterX > 0) {
    for (let y = bodyStartY; y < bodyEndY; y += bodyStepY * 2) {
      let hasLeft = false;
      let hasRight = false;
      let hasMid = false;
      for (let x = Math.round(W * 0.15); x < bestGutterX - 24; x += 6) {
        if (isInk(x, y)) {
          hasLeft = true;
          break;
        }
      }
      for (let x = bestGutterX + 24; x < Math.round(W * 0.85); x += 6) {
        if (isInk(x, y)) {
          hasRight = true;
          break;
        }
      }
      for (let x = bestGutterX - 18; x <= bestGutterX + 18; x += 4) {
        if (isInk(x, y)) {
          hasMid = true;
          break;
        }
      }
      if (hasLeft || hasRight) activeBodyRows++;
      if (hasLeft && hasMid && hasRight) centerCrossingRows++;
    }
  }

  const isTwoColumn =
    bestGutterX > 0 &&
    bestGutterInk < 0.015 &&
    activeBodyRows > 10 &&
    centerCrossingRows / activeBodyRows < 0.16 &&
    countSideInk(Math.round(W * 0.08), bestGutterX - 18) > 45 &&
    countSideInk(bestGutterX + 18, Math.round(W * 0.92)) > 45;

  // Ở trang 1, dò đường kẻ ngang phân cách phần tiêu đề Sở/Trường/Kỳ thi/Mã đề (trong khoảng 6%..28% chiều cao)
  let page1HeaderCutoffY = pIdx === 0 ? Math.round(H * 0.085) : Math.round(H * 0.04);
  if (pIdx === 0) {
    let lastDividerY = -1;
    for (let y = Math.round(H * 0.06); y <= Math.round(H * 0.27); y++) {
      let dark = 0;
      let total = 0;
      for (let x = Math.round(W * 0.08); x <= Math.round(W * 0.92); x += 4) {
        if (isInk(x, y)) dark++;
        total++;
      }
      if (total > 0 && dark / total >= 0.42) {
        lastDividerY = y;
      }
    }
    if (lastDividerY > H * 0.08) {
      page1HeaderCutoffY = Math.min(Math.round(H * 0.28), lastDividerY + 8);
    }
  }

  const colYStart = pIdx === 0 ? page1HeaderCutoffY : Math.round(H * 0.04);
  const columnRanges: Array<{ x0: number; x1: number; yStart: number }> = isTwoColumn
    ? [
        { x0: Math.round(W * 0.02), x1: bestGutterX - 4, yStart: colYStart },
        { x0: bestGutterX + 4, x1: Math.round(W * 0.98), yStart: colYStart },
      ]
    : [{ x0: Math.round(W * 0.02), x1: Math.round(W * 0.98), yStart: colYStart }];

  for (const col of columnRanges) {
    const yEnd = Math.round(H * 0.94);
    const colW = col.x1 - col.x0;
    const stepX = Math.max(2, Math.floor(colW / 240));

    const rowHasInk: boolean[] = new Array(yEnd - col.yStart).fill(false);
    const rowLeftX: number[] = new Array(yEnd - col.yStart).fill(col.x1);
    const rowRightX: number[] = new Array(yEnd - col.yStart).fill(col.x0);

    for (let y = col.yStart; y < yEnd; y++) {
      let dark = 0;
      let firstX = col.x1;
      let lastX = col.x0;
      for (let x = col.x0; x < col.x1; x += stepX) {
        if (isInk(x, y)) {
          dark++;
          if (x < firstX) firstX = x;
          if (x > lastX) lastX = x;
        }
      }
      if (dark >= 2) {
        const rel = y - col.yStart;
        rowHasInk[rel] = true;
        rowLeftX[rel] = firstX;
        rowRightX[rel] = lastX;
      }
    }

    interface InkBand {
      top: number;
      bottom: number;
      leftX: number;
      rightX: number;
    }
    const bands: InkBand[] = [];
    let curStart = -1;
    let blankRun = 0;
    for (let i = 0; i < rowHasInk.length; i++) {
      if (rowHasInk[i]) {
        if (curStart === -1) curStart = i;
        blankRun = 0;
      } else if (curStart !== -1) {
        blankRun++;
        if (blankRun > 5) {
          const bandEnd = i - blankRun;
          let minLX = col.x1;
          let maxRX = col.x0;
          for (let r = curStart; r <= bandEnd; r++) {
            if (rowHasInk[r]) {
              if (rowLeftX[r] < minLX) minLX = rowLeftX[r];
              if (rowRightX[r] > maxRX) maxRX = rowRightX[r];
            }
          }
          bands.push({
            top: col.yStart + curStart,
            bottom: col.yStart + bandEnd,
            leftX: minLX,
            rightX: maxRX,
          });
          curStart = -1;
          blankRun = 0;
        }
      }
    }
    if (curStart !== -1) {
      let minLX = col.x1;
      let maxRX = col.x0;
      for (let r = curStart; r < rowHasInk.length; r++) {
        if (rowHasInk[r]) {
          if (rowLeftX[r] < minLX) minLX = rowLeftX[r];
          if (rowRightX[r] > maxRX) maxRX = rowRightX[r];
        }
      }
      bands.push({ top: col.yStart + curStart, bottom: yEnd - 1, leftX: minLX, rightX: maxRX });
    }

    const cleanBands = bands.filter((b) => {
      const bh = b.bottom - b.top + 1;
      const bw = b.rightX - b.leftX;
      if (bh < 5 || bw < 10) return false;
      if (pIdx === 0 && b.top < H * 0.14 && bh < 48) return false;
      if (b.top > H * 0.9 && bh < 36) return false;
      return true;
    });
    if (cleanBands.length === 0) continue;

    // Tính lề trái chuẩn của cột để phân biệt dòng bắt đầu câu ("Câu X.") với hình vẽ/tiêu đề căn giữa
    const significantLefts = cleanBands
      .filter((b) => b.rightX - b.leftX > colW * 0.28)
      .map((b) => b.leftX)
      .sort((a, b) => a - b);
    const colLeftMargin =
      significantLefts.length > 0
        ? significantLefts[Math.min(significantLefts.length - 1, Math.floor(significantLefts.length * 0.15))]
        : col.x0 + colW * 0.05;

    // Loại bỏ tiêu đề đề thi, dòng metadata đầu trang 1 và các tiêu đề PHẦN I/II/III căn giữa đứng tách biệt
    const bodyBands = cleanBands.filter((b, idx) => {
      const bh = b.bottom - b.top + 1;
      const isCentered = b.leftX > colLeftMargin + colW * 0.1 && b.rightX < col.x1 - colW * 0.08;
      if (pIdx === 0 && b.top < H * 0.23 && (isCentered || bh < 46)) {
        return false;
      }
      // Băng tiêu đề PHẦN / --- HẾT --- căn giữa, mỏng, tách rời phía trên câu hỏi
      const nextGap = idx + 1 < cleanBands.length ? cleanBands[idx + 1].top - b.bottom : 40;
      const prevGap = idx > 0 ? b.top - cleanBands[idx - 1].bottom : 40;
      if (isCentered && bh <= 48 && prevGap >= 14 && nextGap >= 14) {
        return false;
      }
      return true;
    });
    if (bodyBands.length === 0) continue;

    const gaps: number[] = [];
    for (let i = 1; i < bodyBands.length; i++) {
      gaps.push(bodyBands[i].top - bodyBands[i - 1].bottom);
    }
    const sortedGaps = [...gaps].filter((g) => g > 0).sort((a, b) => a - b);
    const medianGap = sortedGaps.length > 0 ? sortedGaps[Math.floor(sortedGaps.length * 0.45)] : 12;
    const questionSplitGap = Math.max(22, Math.round(medianGap * 1.85));

    const blocks: Array<{ top: number; bottom: number; leftX: number; rightX: number }> = [];
    let blockTop = bodyBands[0].top;
    let blockBottom = bodyBands[0].bottom;
    let blockLeftX = bodyBands[0].leftX;
    let blockRightX = bodyBands[0].rightX;

    for (let i = 1; i < bodyBands.length; i++) {
      const band = bodyBands[i];
      const gap = band.top - bodyBands[i - 1].bottom;
      const currentBlockH = blockBottom - blockTop;
      const isFlushLeft = band.leftX <= colLeftMargin + Math.max(26, colW * 0.08);

      const shouldSplit =
        isFlushLeft &&
        ((gap >= questionSplitGap && currentBlockH >= 48) ||
          (currentBlockH > H * 0.28 && gap >= Math.max(14, Math.round(medianGap * 1.35))));

      if (shouldSplit) {
        blocks.push({ top: blockTop, bottom: blockBottom, leftX: blockLeftX, rightX: blockRightX });
        blockTop = band.top;
        blockBottom = band.bottom;
        blockLeftX = band.leftX;
        blockRightX = band.rightX;
      } else {
        blockBottom = band.bottom;
        blockLeftX = Math.min(blockLeftX, band.leftX);
        blockRightX = Math.max(blockRightX, band.rightX);
      }
    }
    blocks.push({ top: blockTop, bottom: blockBottom, leftX: blockLeftX, rightX: blockRightX });

    // Không gộp các mảnh tiêu đề mỏng ở đầu trang 1 hoặc khối căn giữa vào câu trước; gộp khối đáp án 2 hàng mỏng (h < 105) vào đề bài đứng ngay trên nó
    const mergedBlocks: Array<{ top: number; bottom: number; leftX: number; rightX: number }> = [];
    for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
      const blk = blocks[bIdx];
      const h = blk.bottom - blk.top;
      const isCenteredBanner = blk.leftX > colLeftMargin + colW * 0.09 && blk.rightX < col.x1 - colW * 0.08 && h < 58;
      if (pIdx === 0 && blk.top < H * 0.24 && h < 60 && bIdx < blocks.length - 1) {
        continue;
      }
      if (isCenteredBanner) {
        continue;
      }
      const prevBlk = mergedBlocks.length > 0 ? mergedBlocks[mergedBlocks.length - 1] : null;
      const prevH = prevBlk ? prevBlk.bottom - prevBlk.top : 0;
      const gapFromPrev = prevBlk ? blk.top - prevBlk.bottom : Infinity;
      const looksLikeOptionTailBlock =
        prevBlk &&
        gapFromPrev < 85 &&
        (h < 48 || (h < 105 && prevH >= 55 && prevH < H * 0.42 && blk.leftX >= prevBlk.leftX - 8));
      if (looksLikeOptionTailBlock && prevBlk) {
        prevBlk.bottom = blk.bottom;
        prevBlk.rightX = Math.max(prevBlk.rightX, blk.rightX);
      } else {
        mergedBlocks.push({ ...blk });
      }
    }

    for (const blk of mergedBlocks) {
      if (blk.bottom - blk.top < 36) continue;
      const cropped = cropCanvasWithTrim(canvas, col.x0, blk.top - 8, col.x1, blk.bottom + 8);
      if (cropped && cropped.height >= 36) {
        const qIndex = startQuestionIndex + rawQuestions.length + 1;
        rawQuestions.push({
          part: 'part_1_mcq',
          declaredNumber: qIndex,
          localPartNumber: qIndex,
          canvases: [cropped],
          textLines: [],
          explanationLines: [],
        });
      }
    }
  }

  return rawQuestions;
}

/**
 * Phân tích khe trắng & cột trên ảnh trang bằng Computer Vision cục bộ (không cần API key)
 * Dùng làm bộ dự phòng tự động khi AI Vision gặp lỗi khóa API/hạn mức hoặc mất kết nối
 */
export async function autoCropPageCanvasesByLayout(
  pageCanvases: HTMLCanvasElement[],
  options?: {
    onProgress?: (msg: string) => void;
    initialExtractedText?: string;
    visionErrorReason?: string;
    cropMode?: AutoCropMode;
  }
): Promise<PdfAutoCropResult> {
  const onProgress = options?.onProgress;
  const rawQuestions: RawCroppedQuestion[] = [];

  for (let pIdx = 0; pIdx < pageCanvases.length; pIdx++) {
    onProgress?.(`Đang tự động phân đoạn khe trắng trang ${pIdx + 1}/${pageCanvases.length}...`);
    const pageItems = extractLayoutRawQuestionsForPage(pageCanvases[pIdx], pIdx, rawQuestions.length);
    rawQuestions.push(...pageItems);
  }

  const fullText = options?.initialExtractedText || '';
  const questions = finalizeQuestionsFromRaw(rawQuestions, fullText, '', 'q_layout', [], options?.cropMode || 'extract_text');
  const layoutMeta = extractExamMetadataFromHeader(fullText);

  const reasonPrefix = options?.visionErrorReason ? `${options.visionErrorReason} ` : '';

  return {
    questions,
    extractedText: fullText,
    metadata: {
      title: layoutMeta.detectedTitle,
      grade: layoutMeta.detectedGrade,
      durationMinutes: layoutMeta.detectedDuration,
    },
    methodUsed: 'local_layout',
    noticeMessage:
      questions.length > 0
        ? `${reasonPrefix}Hệ thống đã tự động chuyển sang bộ tách khung khe trắng cục bộ và cắt được ${questions.length} khung câu hỏi. Thầy/Cô kiểm tra và chỉnh đáp án ở cột bên phải.`
        : undefined,
    errorMessage:
      questions.length === 0
        ? options?.visionErrorReason || 'Không thể nhận diện khung câu hỏi tự động trên trang này.'
        : undefined,
  };
}

/**
 * Tạo chuỗi neo tọa độ văn bản từ PDF.js [y=top..bot, x=left..right] thang 0..1000 để giúp AI Vision định vị chuẩn xác từng pixel
 */
function buildPositionedTextHintsForPage(
  segs: PdfTextSegment[] | undefined,
  pageW: number,
  pageH: number
): string {
  if (!segs || segs.length === 0 || pageW <= 0 || pageH <= 0) return '';
  const ordered = [...segs].sort((a, b) => a.yTop - b.yTop || a.xMin - b.xMin);
  const selected: PdfTextSegment[] = [];
  for (const s of ordered) {
    const t = s.text.trim();
    if (!t) continue;
    const isImportant =
      matchPdfQuestionStart(t) !== null ||
      detectPartFromLine(t) !== null ||
      isAnswerSectionLine(t) ||
      /^(?:Lời\s+giải|Hướng\s+dẫn|Bài\s+giải|Phương\s+pháp|HDG|Giải)/i.test(t) ||
      /(?:^|\s)(?:\(\s*[A-D]\s*\)|[A-D]\s*[\.\:\)])\s*\S/.test(t) ||
      /(?:^|\s)(?:\(\s*[a-d]\s*\)|[a-d]\s*[\)\.])\s*\S/.test(t) ||
      /(?:dựa\s+vào|dữ\s+kiện\s+chung|thông\s+tin\s+sau)/i.test(t);
    if (isImportant || selected.length < 75) {
      selected.push(s);
    }
    if (selected.length >= 145) break;
  }

  return selected
    .map((s) => {
      const yTopN = Math.max(0, Math.min(999, Math.round((s.yTop / pageH) * 1000)));
      const yBotN = Math.max(yTopN, Math.min(999, Math.round((s.yBottom / pageH) * 1000)));
      const xMinN = Math.max(0, Math.min(999, Math.round((s.xMin / pageW) * 1000)));
      const xMaxN = Math.max(xMinN, Math.min(999, Math.round((s.xMax / pageW) * 1000)));
      return `[y=${yTopN}..${yBotN},x=${xMinN}..${xMaxN}] ${s.text.slice(0, 110)}`;
    })
    .join('\n');
}

interface VisionNormBox {
  raw: any;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  xminN: number;
  xmaxN: number;
  colBucket: 'left' | 'right' | 'full';
  stopLimitY?: number;
}

/**
 * Sắp xếp lại thứ tự đọc chuẩn (vùng full-width chia dải dọc; trong mỗi dải đọc hết cột trái từ trên xuống, rồi mới cột phải)
 * để sửa triệt để lỗi AI Vision thỉnh thoảng trả về theo hàng ngang [Trái 1, Phải 1, Trái 2, Phải 2]
 */
function sortVisionBoxesInReadingOrder(boxes: VisionNormBox[]): VisionNormBox[] {
  if (boxes.length <= 1) return boxes;
  const fullBoxes = boxes.filter((b) => b.colBucket === 'full').sort((a, b) => a.y0 - b.y0);
  if (fullBoxes.length === 0) {
    const lefts = boxes.filter((b) => b.colBucket === 'left').sort((a, b) => a.y0 - b.y0);
    const rights = boxes.filter((b) => b.colBucket === 'right').sort((a, b) => a.y0 - b.y0);
    return [...lefts, ...rights];
  }

  const ordered: VisionNormBox[] = [];
  const colBoxes = boxes.filter((b) => b.colBucket !== 'full');
  let prevY = -Infinity;

  for (const fb of fullBoxes) {
    const zoneCols = colBoxes.filter((b) => {
      const midY = (b.y0 + b.y1) / 2;
      return midY >= prevY && midY < fb.y0 + 12;
    });
    const zLeft = zoneCols.filter((b) => b.colBucket === 'left').sort((a, b) => a.y0 - b.y0);
    const zRight = zoneCols.filter((b) => b.colBucket === 'right').sort((a, b) => a.y0 - b.y0);
    ordered.push(...zLeft, ...zRight, fb);
    prevY = fb.y0 + 12;
  }

  const trailingCols = colBoxes.filter((b) => (b.y0 + b.y1) / 2 >= prevY);
  const tLeft = trailingCols.filter((b) => b.colBucket === 'left').sort((a, b) => a.y0 - b.y0);
  const tRight = trailingCols.filter((b) => b.colBucket === 'right').sort((a, b) => a.y0 - b.y0);
  ordered.push(...tLeft, ...tRight);

  // Bảo đảm không sót box nào
  if (ordered.length !== boxes.length) {
    const seen = new Set(ordered);
    for (const b of boxes) {
      if (!seen.has(b)) ordered.push(b);
    }
  }
  return ordered;
}

function isPdfStopAnchorSegment(seg: PdfTextSegment): boolean {
  const t = seg.text.trim();
  if (!t) return false;
  if (matchPdfQuestionStart(t) !== null) return true;
  if (detectPartFromLine(t) !== null) return true;
  if (isAnswerSectionLine(t)) return true;
  if (/^(?:Lời\s+giải(?:\s+chi\s+tiết)?|Hướng\s+dẫn(?:\s+giải|\s+chấm)?|Bài\s+giải|Phương\s+pháp|HDG|Giải)\s*(?:[:\.]|$)/i.test(t)) {
    return true;
  }
  if (/^[-–—\*\s_]{2,}(?:hết|het)[-–—\*\s_]{0,}$/i.test(t) || /^hết\.?$/i.test(t)) return true;
  return false;
}

/**
 * Hiệu chỉnh cứng tọa độ hộp cắt AI Vision bằng các đoạn text segment thực tế từ PDF.js:
 * - Khóa mép trên ngay trên đúng dòng "Câu X." (loại bỏ hoàn toàn phương án D của câu trước nếu AI cắt lấn lên)
 * - Chặn cứng mép dưới không bao giờ vượt qua "Câu X+1." / "Lời giải:" / "PHẦN..." kế tiếp
 * - Tự động mở rộng mép dưới nếu AI dừng sớm bỏ sót các dòng đáp án A-D / a-d hoặc hình vẽ thuộc câu X
 */
function calibrateVisionBoxesWithPdfSegments(
  boxes: VisionNormBox[],
  pageSegs: PdfTextSegment[] | undefined,
  canvas: HTMLCanvasElement
): void {
  if (!pageSegs || pageSegs.length === 0 || boxes.length === 0) return;

  const cleanSegs = pageSegs
    .filter((s) => !isPageEdgeFooterOrHeader(s, canvas.height))
    .sort((a, b) => a.yTop - b.yTop || a.xMin - b.xMin);
  if (cleanSegs.length === 0) return;

  const qAnchors = cleanSegs
    .map((seg) => {
      const m = matchPdfQuestionStart(seg.text);
      return m ? { seg, qNum: parseInt(m[1], 10) } : null;
    })
    .filter((a): a is { seg: PdfTextSegment; qNum: number } => Boolean(a));

  const stopAnchors = cleanSegs.filter((s) => isPdfStopAnchorSegment(s));

  for (const box of boxes) {
    const colSegs = cleanSegs.filter((s) => Math.min(box.x1, s.xMax) - Math.max(box.x0, s.xMin) > 14);
    if (colSegs.length === 0) continue;

    const colQAnchors = qAnchors.filter(
      (a) => Math.min(box.x1, a.seg.xMax) - Math.max(box.x0, a.seg.xMin) > 14
    );
    const colStops = stopAnchors.filter(
      (s) => Math.min(box.x1, s.xMax) - Math.max(box.x0, s.xMin) > 14
    );

    const declaredNum = Number(box.raw?.questionNumber);
    let matchedAnchor: { seg: PdfTextSegment; qNum: number } | null = null;

    if (Number.isFinite(declaredNum) && declaredNum > 0) {
      const sameNum = colQAnchors.filter(
        (a) => a.qNum === declaredNum && a.seg.yTop >= box.y0 - 160 && a.seg.yTop <= box.y1 + 60
      );
      if (sameNum.length === 1) {
        matchedAnchor = sameNum[0];
      } else if (sameNum.length > 1) {
        matchedAnchor = sameNum.sort((a, b) => Math.abs(a.seg.yTop - box.y0) - Math.abs(b.seg.yTop - box.y0))[0];
      }
    }

    if (!matchedAnchor && colQAnchors.length > 0) {
      const nearStart = colQAnchors
        .filter((a) => Math.abs(a.seg.yTop - box.y0) <= 130 && a.seg.yTop < box.y1 - 12)
        .sort((a, b) => Math.abs(a.seg.yTop - box.y0) - Math.abs(b.seg.yTop - box.y0));
      if (nearStart.length > 0) {
        matchedAnchor = nearStart[0];
      }
    }

    let anchorTopY = box.y0;
    if (matchedAnchor) {
      const aSeg = matchedAnchor.seg;
      // Kiểm tra đoạn văn bản ngang hàng hoặc tử số phân số nằm ngay phía trên dòng "Câu X."
      const sameRowTop = colSegs
        .filter(
          (s) =>
            !isHeaderTitleOrSectionBanner(s.text) &&
            !isOptionOnlySegment(s.text) &&
            ((Math.abs(s.yTop - aSeg.yTop) <= 16 && s.xMin >= aSeg.xMin - 8) ||
              (s.yBottom >= aSeg.yTop - 16 &&
                aSeg.yTop - s.yTop <= 32 &&
                s.xMin > aSeg.xMin + 8 &&
                s.text.trim().length <= 42 &&
                !/[.?!]$/.test(s.text.trim())))
        )
        .reduce((minY, s) => Math.min(minY, s.yTop), aSeg.yTop);

      // Bảo đảm không lấn lên phía trên stopAnchor đứng ngay trước câu X
      const prevStop = [...colStops].reverse().find((st) => st.yTop < aSeg.yTop - 4);
      const minBoundY = prevStop ? prevStop.yBottom + 3 : 0;
      anchorTopY = Math.max(minBoundY, sameRowTop - 8);
      box.y0 = anchorTopY;
    }

    // Tìm ranh giới dừng tiếp theo trong cùng cột (Câu tiếp theo / PHẦN / Lời giải / Bảng đáp án / Hết)
    const searchStopAfterY = matchedAnchor ? matchedAnchor.seg.yBottom + 4 : box.y0 + 18;
    const nextStop = colStops.find((st) => st.yTop > searchStopAfterY);
    const nextStopLimitY = nextStop ? nextStop.yTop - 5 : canvas.height;
    box.stopLimitY = nextStopLimitY;

    // 1. Chặn cứng y1 không vượt sang câu hỏi tiếp theo hoặc phần lời giải
    if (box.y1 > nextStopLimitY) {
      box.y1 = nextStopLimitY;
    }

    // 2. Nếu trong khoảng (box.y1 .. nextStopLimitY] vẫn còn dòng chữ/đáp án thuộc câu X -> mở rộng y1 để ôm trọn đáp án
    const trailingSegs = colSegs.filter(
      (s) =>
        s.yTop >= (matchedAnchor ? matchedAnchor.seg.yTop : box.y0) &&
        s.yBottom <= nextStopLimitY + 2 &&
        !isHeaderTitleOrSectionBanner(s.text) &&
        !isPdfStopAnchorSegment(s)
    );
    if (trailingSegs.length > 0) {
      const maxSegBottom = Math.min(nextStopLimitY, Math.max(...trailingSegs.map((s) => s.yBottom)) + 8);
      if (maxSegBottom > box.y1) {
        box.y1 = maxSegBottom;
      }
    }

    // Mở rộng thêm vùng hình vẽ/bảng biến thiên liền kề ngay dưới dòng chữ cuối của câu nhưng vẫn chặn trước nextStopLimitY
    if (nextStopLimitY - box.y1 > 20 && nextStopLimitY - box.y1 < canvas.height * 0.45) {
      const diagBot = findConnectedDiagramBottom(canvas, box.y1, nextStopLimitY - 2, box.x0, box.x1);
      if (diagBot > box.y1 && diagBot <= nextStopLimitY) {
        box.y1 = diagBot;
      }
    }
  }
}

/**
 * Bảo vệ mép trên/dưới hộp Vision không cắt ngang qua các đoạn text segment đã định vị bởi PDF.js
 */
function protectBoundariesWithPdfSegments(
  y0: number,
  y1: number,
  x0: number,
  x1: number,
  segs: PdfTextSegment[] | undefined,
  maxCanvasY: number
): { y0: number; y1: number } {
  if (!segs || segs.length === 0) return { y0, y1 };
  let outY0 = y0;
  let outY1 = y1;

  for (const s of segs) {
    const xOverlap = Math.min(x1, s.xMax) - Math.max(x0, s.xMin);
    if (xOverlap < 14) continue;
    // Nếu mép trên cắt ngang qua thân chữ của segment -> đẩy nhẹ lên trên đỉnh segment
    if (s.yTop < outY0 && s.yBottom > outY0 + 3 && outY0 - s.yTop <= 28) {
      outY0 = Math.max(0, s.yTop - 5);
    }
    // Nếu mép dưới cắt ngang qua thân chữ của segment -> đẩy nhẹ xuống dưới đáy segment (không vượt maxCanvasY)
    if (s.yTop < outY1 - 3 && s.yBottom > outY1 && s.yBottom - outY1 <= 28 && !isPdfStopAnchorSegment(s)) {
      outY1 = Math.min(maxCanvasY, s.yBottom + 5);
    }
  }

  return { y0: outY0, y1: outY1 };
}

/**
 * Tự động cắt ảnh từng câu hỏi từ danh sách ảnh trang
 * (kết hợp AI Vision + Neo tọa độ văn bản + Kẹp khe cột dọc + Căn khe trắng hướng an toàn + Shared Context + Bảng đáp án cấu trúc)
 */
export async function autoCropPageCanvasesWithVision(
  pageCanvases: HTMLCanvasElement[],
  options?: {
    onProgress?: (msg: string) => void;
    initialExtractedText?: string;
    pageTexts?: string[];
    pageSegmentsList?: PdfTextSegment[][];
    skipLocalLayoutFallback?: boolean;
    cropMode?: AutoCropMode;
    aiProvider?: PdfAutoCropAiProvider;
    userId?: string;
  }
): Promise<PdfAutoCropResult> {
  const onProgress = options?.onProgress;
  const cropMode: AutoCropMode = options?.cropMode || 'extract_text';
  const aiProvider: PdfAutoCropAiProvider = options?.aiProvider || 'auto';
  const userId = options?.userId;
  const rawQuestions: RawCroppedQuestion[] = [];
  const answerKeyParts: string[] = [];
  const structuredAnswerKeys: VisionAnswerKeyEntry[] = [];
  const sharedContextQueue: Array<{
    targetQuestions: number[];
    figCanvas: HTMLCanvasElement | null;
    fullCanvas: HTMLCanvasElement | null;
    hasIllustration: boolean;
    summary: string;
    pageIdx: number;
  }> = [];

  let activePartHint: ExamPartType = 'part_1_mcq';
  const partCounters: Record<ExamPartType, number> = { part_1_mcq: 0, part_2_true_false: 0, part_3_short_answer: 0, part_4_essay: 0 };
  let lastErrorMsg = '';
  let lastErrorCode = '';
  let usedHybridFallbackPages = 0;

  for (let pIdx = 0; pIdx < pageCanvases.length; pIdx++) {
    const canvas = pageCanvases[pIdx];
    onProgress?.(
      aiProvider === 'liki' || aiProvider === 'auto'
        ? `AI LIKI Vision đang phân tích thông minh trang ${pIdx + 1}/${pageCanvases.length}...`
        : `AI Vision đang phân tích thông minh trang ${pIdx + 1}/${pageCanvases.length}...`
    );

    const sendMaxW = 1760;
    const scaleDown = canvas.width > sendMaxW ? sendMaxW / canvas.width : 1;
    const sendCanvas = document.createElement('canvas');
    sendCanvas.width = Math.max(1, Math.round(canvas.width * scaleDown));
    sendCanvas.height = Math.max(1, Math.round(canvas.height * scaleDown));
    const sCtx = sendCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(0, 0, sendCanvas.width, sendCanvas.height);
      sCtx.drawImage(canvas, 0, 0, sendCanvas.width, sendCanvas.height);
    }
    const pageDataUrl = sendCanvas.toDataURL('image/jpeg', 0.92);
    const extractedPageText = options?.pageTexts?.[pIdx] || '';
    const pageSegs = options?.pageSegmentsList?.[pIdx];
    const pageTextHints = buildPositionedTextHintsForPage(pageSegs, canvas.width, canvas.height);

    const lastQ = rawQuestions.length > 0 ? rawQuestions[rawQuestions.length - 1] : null;
    const trailingQuestionSummary = lastQ
      ? `Câu ${lastQ.declaredNumber} (${lastQ.part}): ${lastQ.textLines.join(' ').slice(0, 200)}`
      : '';

    try {
      const resp: Response = await fetch('/api/gemini/auto-crop-page', {
        method: 'POST',
        headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          pageImageBase64: pageDataUrl,
          pageNumber: pIdx + 1,
          totalPages: pageCanvases.length,
          currentPartHint: activePartHint,
          extractedPageText,
          pageTextHints,
          trailingQuestionSummary,
          cropMode,
          aiProvider,
          userId,
        }),
      });

      if (!resp.ok) {
        try {
          const errData = await resp.json();
          lastErrorMsg = errData?.error || '';
          lastErrorCode = errData?.code || '';
        } catch {
          lastErrorMsg = `Máy chủ AI trả về lỗi HTTP ${resp.status}.`;
        }
        if (
          resp.status === 401 ||
          resp.status === 403 ||
          resp.status === 429 ||
          resp.status === 503 ||
          ['MISSING_API_KEY', 'API_KEY_INVALID', 'QUOTA_EXCEEDED', 'MODEL_NOT_FOUND'].includes(lastErrorCode)
        ) {
          break;
        }
        if (canvasHasSubstantialInk(canvas)) {
          const fallbackItems = extractLayoutRawQuestionsForPage(canvas, pIdx, rawQuestions.length);
          if (fallbackItems.length > 0) {
            rawQuestions.push(...fallbackItems);
            usedHybridFallbackPages++;
          }
        }
        continue;
      }

      const data: any = await resp.json();
      const res: any = data?.result;
      if (!res) continue;

      if (res.rawAnswerKeyText) {
        answerKeyParts.push(String(res.rawAnswerKeyText));
      }
      if (Array.isArray(res.answerKeyEntries)) {
        for (const entry of res.answerKeyEntries) {
          if (entry && typeof entry === 'object' && entry.questionNumber) {
            structuredAnswerKeys.push(entry as VisionAnswerKeyEntry);
          }
        }
      }

      const gutterInfo =
        res.layout === 'two_column' || res.layout === 'mixed'
          ? detectPageVerticalGutter(canvas)
          : { hasTwoColumns: false, gutterX: Math.round(canvas.width * 0.5) };

      let continuationRect: { x0: number; x1: number; y1: number } | null = null;

      // Ghép phần nội dung bị tràn từ trang trước vào câu cuối cùng của trang trước
      if (res.hasTopContinuation && res.continuationBox && rawQuestions.length > 0) {
        const cb = res.continuationBox;
        const x0 = Math.max(0, ((Number(cb.xmin) || 0) - 8) / 1000) * canvas.width;
        const x1 = Math.min(canvas.width, ((Number(cb.xmax) || 1000) + 8) / 1000) * canvas.width;
        const approxY0 = (Math.max(0, Number(cb.ymin || 0)) / 1000) * canvas.height;
        const approxY1 = (Math.min(1000, Number(cb.ymax || 1000)) / 1000) * canvas.height;
        const y0 = findNearestWhitespaceRow(canvas, approxY0, approxY0 - 28, approxY0 + 6, x0, x1, 'up');
        const y1 = findNearestWhitespaceRow(canvas, approxY1, approxY1 - 6, approxY1 + 28, x0, x1, 'down');
        const safeCont = protectBoundariesWithPdfSegments(y0, y1, x0, x1, pageSegs, canvas.height);
        const contSlice = cropCanvasWithTrim(canvas, x0, safeCont.y0, x1, safeCont.y1);
        if (contSlice) {
          const prevQ = rawQuestions[rawQuestions.length - 1];
          continuationRect = { x0, x1, y1: safeCont.y1 };
          if (!prevQ.fallbackCanvases) prevQ.fallbackCanvases = [];
          prevQ.fallbackCanvases.push(contSlice);

          let contSegs: PdfTextSegment[] = [];
          if (pageSegs && pageSegs.length > 0) {
            contSegs = pageSegs
              .filter(
                (s) =>
                  s.yBottom > safeCont.y0 &&
                  s.yTop < safeCont.y1 &&
                  Math.min(x1, s.xMax) - Math.max(x0, s.xMin) > 12 &&
                  !isHeaderTitleOrSectionBanner(s.text)
              )
              .sort((a, c) => a.yTop - c.yTop);
            for (const cs of contSegs) prevQ.textLines.push(cs.text);
          }

          // Nếu là Cắt câu hỏi -> ghép nguyên ảnh tràn; nếu Trích xuất -> chỉ cắt phần hình (nếu có)
          const contFig =
            cropMode === 'image_crop'
              ? contSlice
              : contSegs.length > 0
              ? extractFigureCanvasOutsideText(canvas, x0, safeCont.y0, x1, safeCont.y1, contSegs)
              : prevQ.hasIllustration
              ? contSlice
              : null;
          if (contFig) prevQ.canvases.push(contFig);
        }
      }

      // Lưu các khung dữ kiện chung trên trang để ghép vào đầu các câu hỏi liên quan
      if (Array.isArray(res.sharedContexts)) {
        for (const sc of res.sharedContexts) {
          if (!sc || typeof sc !== 'object') continue;
          const sx0 = Math.max(0, ((Number(sc.xmin) || 0) - 8) / 1000) * canvas.width;
          const sx1 = Math.min(canvas.width, ((Number(sc.xmax) || 1000) + 8) / 1000) * canvas.width;
          const sy0R = (Math.max(0, Number(sc.ymin || 0)) / 1000) * canvas.height;
          const sy1R = (Math.min(1000, Number(sc.ymax || 1000)) / 1000) * canvas.height;
          const sy0 = findNearestWhitespaceRow(canvas, sy0R, sy0R - 26, sy0R + 6, sx0, sx1, 'up');
          const sy1 = findNearestWhitespaceRow(canvas, sy1R, sy1R - 6, sy1R + 26, sx0, sx1, 'down');
          const scCrop = cropCanvasWithTrim(canvas, sx0, sy0, sx1, sy1);

          let scFigCrop: HTMLCanvasElement | null = null;
          const scHasIllus = Boolean(sc.hasIllustration);
          if (cropMode === 'image_crop') {
            scFigCrop = scCrop;
          } else if (scHasIllus) {
            if (sc.figureBox && typeof sc.figureBox === 'object') {
              const fb = sc.figureBox;
              const fx0 = Math.max(0, ((Number(fb.xmin) || 0) - 6) / 1000) * canvas.width;
              const fx1 = Math.min(canvas.width, ((Number(fb.xmax) || 1000) + 6) / 1000) * canvas.width;
              const fy0R = (Math.max(0, Number(fb.ymin || 0)) / 1000) * canvas.height;
              const fy1R = (Math.min(1000, Number(fb.ymax || 1000)) / 1000) * canvas.height;
              if (fy1R > fy0R + 18 && fx1 > fx0 + 20) {
                scFigCrop = cropCanvasWithTrim(canvas, fx0, fy0R - 4, fx1, fy1R + 4, 8, 8);
              }
            }
            if (!scFigCrop) {
              scFigCrop = scCrop;
            }
          }

          let scSummary = String(sc.summary || '').trim();
          if (!scSummary && pageSegs && pageSegs.length > 0) {
            scSummary = pageSegs
              .filter((s) => s.yBottom > sy0 && s.yTop < sy1 && Math.min(sx1, s.xMax) - Math.max(sx0, s.xMin) > 12)
              .sort((a, b) => a.yTop - b.yTop)
              .map((s) => s.text)
              .join('\n')
              .trim();
          }

          if (scCrop || scSummary) {
            sharedContextQueue.push({
              targetQuestions: Array.isArray(sc.targetQuestions)
                ? sc.targetQuestions.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
                : [],
              figCanvas: scFigCrop,
              fullCanvas: scCrop,
              hasIllustration: scHasIllus,
              summary: scSummary,
              pageIdx: pIdx,
            });
          }
        }
      }

      if (res.isAnswerKeyPage) {
        continue;
      }

      const rawBoxes: any[] = Array.isArray(res.questions) ? res.questions : [];
      if (rawBoxes.length === 0 && canvasHasSubstantialInk(canvas)) {
        const fallbackItems = extractLayoutRawQuestionsForPage(canvas, pIdx, rawQuestions.length);
        if (fallbackItems.length > 0) {
          rawQuestions.push(...fallbackItems);
          usedHybridFallbackPages++;
        }
        continue;
      }

      const rawNormBoxes: VisionNormBox[] = rawBoxes
        .filter((box) => box && box.isValidQuestion !== false)
        .map((box) => {
          const xminN = Math.max(0, Number(box.xmin) || 0);
          const xmaxN = Math.min(1000, Number(box.xmax) || 1000);
          const yminN = Math.max(0, Number(box.ymin) || 0);
          const ymaxN = Math.min(1000, Number(box.ymax) || 1000);
          const colBucket: 'left' | 'right' | 'full' =
            xminN < 400 && xmaxN > 600
              ? 'full'
              : xmaxN <= 545
              ? 'left'
              : xminN >= 455
              ? 'right'
              : 'full';

          let x0 = Math.max(0, (xminN - 8) / 1000) * canvas.width;
          let x1 = Math.min(canvas.width, (xmaxN + 8) / 1000) * canvas.width;

          // Kẹp theo khe hở cột dọc thực tế để cột trái không dính chữ cột phải
          if (gutterInfo.hasTwoColumns) {
            if (colBucket === 'left') {
              x1 = Math.min(x1, gutterInfo.gutterX - 2);
            } else if (colBucket === 'right') {
              x0 = Math.max(x0, gutterInfo.gutterX + 2);
            }
          }

          return {
            raw: box,
            x0,
            x1,
            y0: (yminN / 1000) * canvas.height,
            y1: (ymaxN / 1000) * canvas.height,
            xminN,
            xmaxN,
            colBucket,
          };
        })
        // Loại bỏ box bị trùng continuationBox (chỉ xét khi giao nhau theo chiều ngang để tránh mất câu cột phải) hoặc thực chất là khối tiêu đề / đề mục / quy chế
        .filter((b) => {
          if (b.y1 <= b.y0 + 16 || b.x1 <= b.x0 + 24) return false;
          if (continuationRect) {
            const overlapX = Math.min(b.x1, continuationRect.x1) - Math.max(b.x0, continuationRect.x0);
            if (overlapX > 24) {
              if ((b.y0 + b.y1) / 2 < continuationRect.y1) return false;
              if (b.y0 < continuationRect.y1 - 6 && b.y1 > continuationRect.y1 + 20) {
                b.y0 = continuationRect.y1 + 2;
              }
            }
          }

          const summaryStr = String(b.raw?.shortSummary || '').trim();
          if (summaryStr && isHeaderTitleOrSectionBanner(summaryStr)) {
            return false;
          }

          if (pageSegs && pageSegs.length > 0) {
            const overlapping = pageSegs
              .filter(
                (s) =>
                  s.yBottom > b.y0 + 2 &&
                  s.yTop < b.y1 - 2 &&
                  Math.min(b.x1, s.xMax) - Math.max(b.x0, s.xMin) > 12
              )
              .sort((a, c) => a.yTop - c.yTop);

            if (overlapping.length > 0) {
              const nonHeaderSegs = overlapping.filter((s) => !isHeaderTitleOrSectionBanner(s.text));
              if (nonHeaderSegs.length === 0) {
                return false;
              }
              // Nếu AI cắt dính tiêu đề PHẦN hoặc tiêu đề trang 1 ngay phía trên "Câu X.", gọt mép trên y0 xuống ngay trên câu hỏi thực tế
              const firstBodySeg = nonHeaderSegs[0];
              if (firstBodySeg.yTop > b.y0 + 8 && overlapping[0].yTop < firstBodySeg.yTop) {
                b.y0 = Math.max(b.y0, firstBodySeg.yTop - 6);
              }
            }
          }

          return b.y1 > b.y0 + 16;
        });

      const normBoxes = sortVisionBoxesInReadingOrder(rawNormBoxes);
      calibrateVisionBoxesWithPdfSegments(normBoxes, pageSegs, canvas);

      // Giải quyết chồng lấn dọc giữa 2 câu kề nhau trong cùng một cột
      for (const bucket of ['left', 'right', 'full'] as const) {
        const colItems = normBoxes.filter((b) => b.colBucket === bucket).sort((a, b) => a.y0 - b.y0);
        for (let k = 0; k < colItems.length - 1; k++) {
          const cur = colItems[k];
          const nxt = colItems[k + 1];
          if (cur.y1 > nxt.y0 - 4) {
            const overlapMid = (Math.min(cur.y1, nxt.y0) + Math.max(cur.y1, nxt.y0)) / 2;
            const sharedX0 = Math.max(0, Math.min(cur.x0, nxt.x0));
            const sharedX1 = Math.min(canvas.width, Math.max(cur.x1, nxt.x1));
            const cleanSplitY = findNearestWhitespaceRow(
              canvas,
              overlapMid,
              Math.max(cur.y0 + 24, overlapMid - 28),
              Math.min(nxt.y1 - 24, overlapMid + 28),
              sharedX0,
              sharedX1,
              'nearest'
            );
            cur.y1 = cleanSplitY - 1;
            nxt.y0 = cleanSplitY + 1;
          }
        }
      }

      // Tính giới hạn chặn dưới theo hộp kế tiếp trong cùng cột và stopAnchor của PDF để tránh mở rộng xuống lấn vào câu dưới
      const nextTopLimit = new Map<VisionNormBox, number>();
      for (const bucket of ['left', 'right', 'full'] as const) {
        const colItems = normBoxes.filter((b) => b.colBucket === bucket).sort((a, b) => a.y0 - b.y0);
        for (let k = 0; k < colItems.length; k++) {
          const boxLimit = k < colItems.length - 1 ? colItems[k + 1].y0 - 2 : canvas.height;
          const stopLim = colItems[k].stopLimitY ?? canvas.height;
          nextTopLimit.set(colItems[k], Math.min(boxLimit, stopLim));
        }
      }

      for (const nb of normBoxes) {
        const box = nb.raw;
        let part: ExamPartType =
          box.part === 'part_4_essay' || box.optionStyle === 'essay_open' || box.optionStyle === 'essay'
            ? 'part_4_essay'
            : box.optionStyle === 'abcd_lowercase_tf'
            ? 'part_2_true_false'
            : box.optionStyle === 'short_answer_no_options'
            ? 'part_3_short_answer'
            : box.optionStyle === 'abcd_uppercase'
            ? 'part_1_mcq'
            : box.part === 'part_2_true_false'
            ? 'part_2_true_false'
            : box.part === 'part_3_short_answer'
            ? 'part_3_short_answer'
            : 'part_1_mcq';
        activePartHint = part;
        partCounters[part] += 1;

        const maxAllowedBottom = nextTopLimit.get(nb) ?? canvas.height;
        const y0 = findNearestWhitespaceRow(canvas, nb.y0 - 6, nb.y0 - 34, nb.y0 + 6, nb.x0, nb.x1, 'up');
        const y1 = Math.min(
          maxAllowedBottom,
          findNearestWhitespaceRow(
            canvas,
            nb.y1 + 6,
            nb.y1 - 6,
            Math.min(maxAllowedBottom, nb.y1 + 38),
            nb.x0,
            nb.x1,
            'down'
          )
        );

        const safeBounds = protectBoundariesWithPdfSegments(y0, y1, nb.x0, nb.x1, pageSegs, maxAllowedBottom);

        const canvases: HTMLCanvasElement[] = [];
        const fallbackCanvases: HTMLCanvasElement[] = [];
        const declaredNum = Number(box.questionNumber) || rawQuestions.length + 1;
        const textLines: string[] = [];

        // Ghép dữ kiện chung (nếu có) vào phía trên câu hỏi liên quan (chỉ kèm ảnh nếu dữ kiện có hình/biểu đồ)
        for (const sc of sharedContextQueue) {
          if (pIdx - sc.pageIdx <= 1 && sc.targetQuestions.includes(declaredNum)) {
            if (sc.figCanvas) canvases.push(sc.figCanvas);
            if (sc.fullCanvas) fallbackCanvases.push(sc.fullCanvas);
            if (sc.summary) textLines.push(sc.summary);
          }
        }

        const mainCrop = cropCanvasWithTrim(canvas, nb.x0, safeBounds.y0, nb.x1, safeBounds.y1);
        if (mainCrop) fallbackCanvases.push(mainCrop);

        // Nếu câu hỏi tràn từ cuối cột trái sang đầu cột phải trên cùng 1 trang
        let secCrop: HTMLCanvasElement | null = null;
        if (box.secondaryBox && typeof box.secondaryBox === 'object') {
          const sb = box.secondaryBox;
          let sx0 = Math.max(0, ((Number(sb.xmin) || 0) - 8) / 1000) * canvas.width;
          const sx1 = Math.min(canvas.width, ((Number(sb.xmax) || 1000) + 8) / 1000) * canvas.width;
          if (gutterInfo.hasTwoColumns && (Number(sb.xmin) || 0) >= 455) {
            sx0 = Math.max(sx0, gutterInfo.gutterX + 2);
          }
          const sy0Raw = (Math.max(0, Number(sb.ymin || 0)) / 1000) * canvas.height;
          const sy1Raw = (Math.min(1000, Number(sb.ymax || 1000)) / 1000) * canvas.height;
          const sy0 = findNearestWhitespaceRow(canvas, sy0Raw - 4, sy0Raw - 26, sy0Raw + 6, sx0, sx1, 'up');
          const sy1 = findNearestWhitespaceRow(canvas, sy1Raw + 4, sy1Raw - 6, sy1Raw + 26, sx0, sx1, 'down');
          const secSafe = protectBoundariesWithPdfSegments(sy0, sy1, sx0, sx1, pageSegs, canvas.height);
          secCrop = cropCanvasWithTrim(canvas, sx0, secSafe.y0, sx1, secSafe.y1);
          if (secCrop) fallbackCanvases.push(secCrop);
        }

        let matchedSegs: PdfTextSegment[] = [];
        if (pageSegs && pageSegs.length > 0) {
          let sawAnchorForThisBox = false;
          matchedSegs = pageSegs
            .filter(
              (s) =>
                s.yBottom > safeBounds.y0 + 2 &&
                s.yTop < safeBounds.y1 - 2 &&
                Math.min(nb.x1, s.xMax) - Math.max(nb.x0, s.xMin) > 14 &&
                !isHeaderTitleOrSectionBanner(s.text)
            )
            .sort((a, c) => a.yTop - c.yTop)
            .filter((s) => {
              if (!sawAnchorForThisBox && matchPdfQuestionStart(s.text) !== null) {
                sawAnchorForThisBox = true;
                return true;
              }
              // Không bao giờ nuốt dòng mở đầu câu tiếp theo hoặc lời giải ở rìa dưới hộp
              if (sawAnchorForThisBox && isPdfStopAnchorSegment(s)) {
                return false;
              }
              return true;
            });
          for (const line of formatQuestionSegmentsToLines(matchedSegs)) {
            textLines.push(line);
          }
          if (matchedSegs.length === 0 && (box.promptText || box.shortSummary)) {
            textLines.push(String(box.promptText || box.shortSummary));
          }
        } else if (box.promptText || box.shortSummary) {
          textLines.push(String(box.promptText || box.shortSummary));
        }

        // Nếu Cắt câu hỏi -> lấy ảnh nguyên câu; nếu Trích xuất -> chỉ cắt riêng phần hình minh họa
        const hasIllus = Boolean(box.hasIllustration);
        if (cropMode === 'image_crop') {
          if (mainCrop) canvases.push(mainCrop);
          if (secCrop) canvases.push(secCrop);
        } else if (hasIllus) {
          let figCrop: HTMLCanvasElement | null = null;
          if (box.figureBox && typeof box.figureBox === 'object') {
            const fb = box.figureBox;
            const fxminN = Math.max(0, Number(fb.xmin) || 0);
            const fxmaxN = Math.min(1000, Number(fb.xmax) || 1000);
            const fyminN = Math.max(0, Number(fb.ymin) || 0);
            const fymaxN = Math.min(1000, Number(fb.ymax) || 1000);
            let fx0 = Math.max(0, (fxminN - 6) / 1000) * canvas.width;
            let fx1 = Math.min(canvas.width, (fxmaxN + 6) / 1000) * canvas.width;
            if (gutterInfo.hasTwoColumns) {
              if (nb.colBucket === 'left') fx1 = Math.min(fx1, gutterInfo.gutterX - 2);
              else if (nb.colBucket === 'right') fx0 = Math.max(fx0, gutterInfo.gutterX + 2);
            }
            const fy0Raw = (fyminN / 1000) * canvas.height;
            const fy1Raw = (fymaxN / 1000) * canvas.height;
            if (fy1Raw > fy0Raw + 18 && fx1 > fx0 + 20) {
              const fy0 = findNearestWhitespaceRow(canvas, fy0Raw - 3, fy0Raw - 18, fy0Raw + 6, fx0, fx1, 'up');
              const fy1 = findNearestWhitespaceRow(
                canvas,
                fy1Raw + 3,
                fy1Raw - 6,
                Math.min(maxAllowedBottom, fy1Raw + 20),
                fx0,
                fx1,
                'down'
              );
              figCrop = cropCanvasWithTrim(canvas, fx0, fy0, fx1, fy1, 8, 8);
            }
          }

          if (!figCrop && matchedSegs.length > 0) {
            figCrop = extractFigureCanvasOutsideText(canvas, nb.x0, safeBounds.y0, nb.x1, safeBounds.y1, matchedSegs);
          }

          if (figCrop) {
            canvases.push(figCrop);
          } else {
            if (mainCrop) canvases.push(mainCrop);
            if (secCrop) canvases.push(secCrop);
          }
        }

        const extractedPrompt =
          typeof box.promptText === 'string' && box.promptText.trim()
            ? cleanQuestionStemPrefix(box.promptText)
            : undefined;

        const extractedOptions = Array.isArray(box.mcqOptions)
          ? box.mcqOptions
              .map((o: any) => {
                const k = String(o?.key || '').trim().toUpperCase();
                if (!['A', 'B', 'C', 'D'].includes(k)) return null;
                const cleanText = String(o?.text || '')
                  .replace(/^(?:\(\s*[A-D]\s*\)|[A-D]\s*[\.\:\)])\s*/i, '')
                  .trim();
                return { key: k as 'A' | 'B' | 'C' | 'D', text: cleanText };
              })
              .filter(Boolean) as Array<{ key: 'A' | 'B' | 'C' | 'D'; text: string }>
          : undefined;

        const extractedItems = Array.isArray(box.tfStatements)
          ? box.tfStatements
              .map((it: any) => {
                const sk = String(it?.subKey || '').trim().toLowerCase();
                if (!['a', 'b', 'c', 'd'].includes(sk)) return null;
                const cleanText = String(it?.text || '')
                  .replace(/^(?:\(\s*[a-d]\s*\)|[a-d]\s*[\)\.\:])\s*/i, '')
                  .trim();
                return {
                  subKey: sk as 'a' | 'b' | 'c' | 'd',
                  text: cleanText,
                  isCorrect: typeof it?.isCorrect === 'boolean' ? it.isCorrect : undefined,
                };
              })
              .filter(Boolean) as Array<{ subKey: 'a' | 'b' | 'c' | 'd'; text: string; isCorrect?: boolean }>
          : undefined;

        if (canvases.length > 0 || fallbackCanvases.length > 0 || Boolean(extractedPrompt)) {
          rawQuestions.push({
            part,
            declaredNumber: declaredNum,
            localPartNumber: partCounters[part],
            canvases,
            fallbackCanvases,
            hasIllustration: hasIllus,
            textLines,
            explanationLines: box.explanation ? [String(box.explanation)] : [],
            presetCorrectAnswer: box.correctAnswer ? String(box.correctAnswer) : undefined,
            extractedPrompt,
            extractedOptions: extractedOptions && extractedOptions.length > 0 ? extractedOptions : undefined,
            extractedItems: extractedItems && extractedItems.length > 0 ? extractedItems : undefined,
          });
        }
      }

      if (
        res.sectionPartHint === 'part_2_true_false' ||
        res.sectionPartHint === 'part_3_short_answer' ||
        res.sectionPartHint === 'part_4_essay' ||
        res.sectionPartHint === 'part_1_mcq'
      ) {
        activePartHint = res.sectionPartHint;
      }
    } catch (netErr: any) {
      lastErrorMsg = netErr?.message || 'Lỗi kết nối máy chủ AI Vision.';
      break;
    }
  }

  if (rawQuestions.length === 0) {
    if (options?.skipLocalLayoutFallback) {
      return {
        questions: [],
        extractedText: options?.initialExtractedText || '',
        metadata: {},
        methodUsed: 'gemini_vision',
        errorMessage: lastErrorMsg || 'Không thể nhận diện khung câu hỏi từ AI Vision.',
      };
    }
    return autoCropPageCanvasesByLayout(pageCanvases, {
      onProgress,
      initialExtractedText: options?.initialExtractedText,
      visionErrorReason: lastErrorMsg || undefined,
      cropMode,
    });
  }

  const answerText = answerKeyParts.join('\n');
  const fullText = [options?.initialExtractedText || '', answerText].filter(Boolean).join('\n');
  const questions = finalizeQuestionsFromRaw(
    rawQuestions,
    fullText,
    answerText,
    'q_vision',
    structuredAnswerKeys,
    cropMode
  );

  const visionMeta = extractExamMetadataFromHeader(fullText);
  return {
    questions,
    extractedText: fullText,
    metadata: {
      title: visionMeta.detectedTitle,
      grade: visionMeta.detectedGrade,
      durationMinutes: visionMeta.detectedDuration,
    },
    methodUsed: usedHybridFallbackPages > 0 || options?.pageSegmentsList ? 'hybrid' : 'gemini_vision',
    errorMessage: questions.length === 0 ? lastErrorMsg : undefined,
    noticeMessage:
      lastErrorMsg && rawQuestions.length > 0 && usedHybridFallbackPages === 0
        ? `${lastErrorMsg} (Mới nhận diện được đến trang có câu hỏi trên.)`
        : undefined,
  };
}

export async function autoCropImagePages(
  pageImages: string[],
  options?: {
    onProgress?: (msg: string) => void;
    initialExtractedText?: string;
    cropMode?: AutoCropMode;
    aiProvider?: PdfAutoCropAiProvider;
    userId?: string;
  }
): Promise<PdfAutoCropResult> {
  const onProgress = options?.onProgress;
  const canvases: HTMLCanvasElement[] = [];
  for (let i = 0; i < pageImages.length; i++) {
    onProgress?.(`Đang chuẩn bị ảnh trang ${i + 1}/${pageImages.length}...`);
    const canvas = await loadImageToCanvas(pageImages[i]);
    canvases.push(canvas);
  }
  return autoCropPageCanvasesWithVision(canvases, options);
}

/**
 * Kiểm tra chất lượng lớp text PDF (phát hiện lỗi font VNI/TCVN3/PUA hoặc thiếu tiêu đề PHẦN)
 */
function analyzePdfTextUsability(
  fullExtractedText: string,
  allTextLines: string[],
  numPages: number
): {
  isScanOrEmpty: boolean;
  isGarbledFont: boolean;
  hasMissingSectionHeaders: boolean;
  cauHits: number;
} {
  const totalChars = fullExtractedText.replace(/\s+/g, '').length;
  const cauHits = allTextLines.filter((t) => matchPdfQuestionStart(t) !== null).length;
  const isScanOrEmpty = totalChars < numPages * 45 || (cauHits === 0 && numPages >= 1 && totalChars < 350);

  const garbledMatches = (fullExtractedText.match(/[\uFFFD\uE000-\uF8FF©µ§¸¶ÇØ]/g) || []).length;
  const isGarbledFont = garbledMatches >= 8 || (totalChars > 100 && garbledMatches / totalChars > 0.03);

  const partHeaders = allTextLines.filter((t) => detectPartFromLine(t) !== null).length;
  const q1Count = allTextLines.filter((t) => /(?:^|\s)Câu\s+1\b/i.test(t)).length;
  const hasMissingSectionHeaders = q1Count >= 2 && partHeaders === 0;

  return { isScanOrEmpty, isGarbledFont, hasMissingSectionHeaders, cauHits };
}

/**
 * Bộ cắt đề bằng định vị tọa độ PDF.js nâng cao (dùng cho chế độ nhanh hoặc dự phòng khi AI Vision không khả dụng)
 */
function runPdfCoordinateCrop(
  pageCanvases: HTMLCanvasElement[],
  pageSegmentsList: PdfTextSegment[][],
  fullExtractedText: string,
  cauHits: number,
  onProgress?: (msg: string) => void,
  cropMode: AutoCropMode = 'extract_text'
): PdfAutoCropResult | null {
  const numPages = pageCanvases.length;
  const allColumns: ColumnSlice[] = [];
  for (let p = 0; p < numPages; p++) {
    const cols = buildPageColumns(p + 1, pageCanvases[p], pageSegmentsList[p]);
    allColumns.push(...cols);
  }

  const useAltNumbering = cauHits < 2;
  const rawQuestions: RawCroppedQuestion[] = [];
  const answerKeyLines: string[] = [];
  let activePart: ExamPartType = 'part_1_mcq';
  let inAnswerSection = false;
  let lastDeclaredNum = 0;
  const partCounters: Record<ExamPartType, number> = { part_1_mcq: 0, part_2_true_false: 0, part_3_short_answer: 0, part_4_essay: 0 };

  interface ColAnchor {
    kind: 'question' | 'part' | 'answer' | 'solution' | 'end_exam' | 'skip_banner';
    segIdx: number;
    seg: PdfTextSegment;
    qNumber?: number;
    part?: ExamPartType;
  }

  for (let cIdx = 0; cIdx < allColumns.length; cIdx++) {
    const col = allColumns[cIdx];
    const segs = col.segments;
    if (segs.length === 0) continue;

    if (inAnswerSection) {
      answerKeyLines.push(...buildRowJoinedLinesFromSegments(segs));
      continue;
    }

    const anchors: ColAnchor[] = [];
    for (let sIdx = 0; sIdx < segs.length; sIdx++) {
      const seg = segs[sIdx];
      const txt = seg.text;

      if (isAnswerSectionLine(txt)) {
        anchors.push({ kind: 'answer', segIdx: sIdx, seg });
        continue;
      }

      if (/^[-–—\*\s_]{2,}(?:hết|het)[-–—\*\s_]{0,}$/i.test(txt) || /^hết\.?$/i.test(txt.trim())) {
        anchors.push({ kind: 'end_exam', segIdx: sIdx, seg });
        continue;
      }

      const detectedPart = detectPartFromLine(txt);
      const isBanner = isHeaderTitleOrSectionBanner(txt);
      const qMatch =
        matchPdfQuestionStart(txt) ||
        (useAltNumbering && !isBanner ? txt.match(PDF_ALT_NUM_START_RE) : null);

      if (qMatch) {
        anchors.push({
          kind: 'question',
          segIdx: sIdx,
          seg,
          qNumber: parseInt(qMatch[1], 10),
          part: detectedPart || undefined,
        });
        continue;
      }

      if (detectedPart) {
        anchors.push({ kind: 'part', segIdx: sIdx, seg, part: detectedPart });
        continue;
      }

      if (isBanner) {
        anchors.push({ kind: 'skip_banner', segIdx: sIdx, seg });
        continue;
      }

      if (/^(?:Lời\s+giải(?:\s+chi\s+tiết)?|Hướng\s+dẫn(?:\s+giải|\s+chấm)?|Bài\s+giải|Phương\s+pháp|HDG|Giải)\s*(?:[:\.]|$)/i.test(txt)) {
        anchors.push({ kind: 'solution', segIdx: sIdx, seg });
        continue;
      }
    }

    // Tính vị trí bắt đầu thực tế cho từng anchor câu hỏi để ôm trọn tử số phân số / cận tích phân dòng đầu tiên
    const effectiveStartIdx = anchors.map((a) => a.segIdx);
    const effectiveTopY = anchors.map((a) => a.seg.yTop);
    for (let aIdx = 0; aIdx < anchors.length; aIdx++) {
      const a = anchors[aIdx];
      if (a.kind !== 'question') continue;
      const minAllowedSeg = aIdx > 0 ? anchors[aIdx - 1].segIdx + 1 : 0;
      let startIdx = a.segIdx;
      let topY = a.seg.yTop;
      for (let back = a.segIdx - 1; back >= Math.max(minAllowedSeg, a.segIdx - 2); back--) {
        const cand = segs[back];
        if (isHeaderTitleOrSectionBanner(cand.text)) break;
        const closeAbove = cand.yBottom >= a.seg.yTop - 16 && a.seg.yTop - cand.yTop <= 36;
        const startsRightOfNum = cand.xMin > a.seg.xMin + 8;
        const looksLikeNumerator = cand.text.trim().length <= 42 && !/[.?!]$/.test(cand.text.trim());
        if (closeAbove && startsRightOfNum && looksLikeNumerator) {
          startIdx = back;
          topY = Math.min(topY, cand.yTop);
        } else {
          break;
        }
      }
      effectiveStartIdx[aIdx] = startIdx;
      effectiveTopY[aIdx] = topY;
    }

    // Kiểm tra phần đầu cột hiện tại có phải đoạn nối tiếp của câu hỏi trang/cột trước không (bỏ qua hoàn toàn tiêu đề/quy chế/đề mục)
    const firstAnchorIdx = anchors.length > 0 ? effectiveStartIdx[0] : segs.length;
    if (rawQuestions.length > 0 && firstAnchorIdx > 0) {
      const leadingSegs = segs.slice(0, firstAnchorIdx).filter((s) => !isHeaderTitleOrSectionBanner(s.text));
      if (leadingSegs.length > 0) {
        const contTopRaw = leadingSegs[0].yTop - 10;
        const contBotRaw =
          anchors.length > 0
            ? Math.min(effectiveTopY[0] - 6, leadingSegs[leadingSegs.length - 1].yBottom + 14)
            : leadingSegs[leadingSegs.length - 1].yBottom + 14;

        const y0 = findNearestWhitespaceRow(
          col.canvas,
          contTopRaw,
          contTopRaw - 24,
          leadingSegs[0].yTop - 2,
          col.cropXMin,
          col.cropXMax,
          'up'
        );
        const y1 = findNearestWhitespaceRow(
          col.canvas,
          contBotRaw,
          contBotRaw - 6,
          contBotRaw + 24,
          col.cropXMin,
          col.cropXMax,
          'down'
        );
        const contCanvas = cropCanvasWithTrim(col.canvas, col.cropXMin, y0, col.cropXMax, y1);
        const contFig =
          cropMode === 'image_crop'
            ? contCanvas
            : extractFigureCanvasOutsideText(col.canvas, col.cropXMin, y0, col.cropXMax, y1, leadingSegs);
        if (contCanvas || leadingSegs.length > 0) {
          const lastQ = rawQuestions[rawQuestions.length - 1];
          if (contFig) lastQ.canvases.push(contFig);
          if (contCanvas) {
            if (!lastQ.fallbackCanvases) lastQ.fallbackCanvases = [];
            lastQ.fallbackCanvases.push(contCanvas);
          }
          leadingSegs.forEach((ls) => lastQ.textLines.push(ls.text));
        }
      }
    }

    for (let aIdx = 0; aIdx < anchors.length; aIdx++) {
      const anchor = anchors[aIdx];

      if (anchor.kind === 'answer') {
        inAnswerSection = true;
        answerKeyLines.push(...buildRowJoinedLinesFromSegments(segs.slice(anchor.segIdx)));
        break;
      }

      if (anchor.kind === 'end_exam') {
        break;
      }

      if (anchor.kind === 'skip_banner') {
        continue;
      }

      if (anchor.kind === 'part' && anchor.part) {
        activePart = anchor.part;
        lastDeclaredNum = 0;
        continue;
      }

      if (anchor.kind === 'solution') {
        if (rawQuestions.length > 0) {
          const endIdx = aIdx + 1 < anchors.length ? effectiveStartIdx[aIdx + 1] : segs.length;
          const solSegs = segs.slice(anchor.segIdx, endIdx);
          solSegs.forEach((ss) => rawQuestions[rawQuestions.length - 1].explanationLines.push(ss.text));
        }
        continue;
      }

      if (anchor.kind === 'question') {
        const qNum = anchor.qNumber || rawQuestions.length + 1;
        if (anchor.part) {
          activePart = anchor.part;
        } else if (qNum === 1 && lastDeclaredNum >= 4) {
          // Nếu tiêu đề PHẦN bị vẽ bằng ảnh nên không đọc được trong text nhưng số câu reset về 1
          if (activePart === 'part_1_mcq') activePart = 'part_2_true_false';
          else if (activePart === 'part_2_true_false') activePart = 'part_3_short_answer';
          else if (activePart === 'part_3_short_answer') activePart = 'part_4_essay';
        }
        lastDeclaredNum = qNum;
        partCounters[activePart] += 1;

        const nextAnchor = anchors[aIdx + 1];
        const endSegIdx = nextAnchor ? effectiveStartIdx[aIdx + 1] : segs.length;
        const qSegs = segs.slice(effectiveStartIdx[aIdx], endSegIdx).filter((s) => !isHeaderTitleOrSectionBanner(s.text));

        onProgress?.(`Đang cắt ảnh Câu ${rawQuestions.length + 1} (Trang ${col.pageNumber})...`);

        // Lấy yTop nhỏ nhất của toàn bộ các đoạn text cùng hàng ngang với "Câu X." để không cắt cụt phân số/tích phân đầu câu
        const sameRowYTop = qSegs
          .filter((s) => Math.abs(s.yTop - anchor.seg.yTop) <= 32 || s.yBottom >= anchor.seg.yTop - 16)
          .reduce((minY, s) => Math.min(minY, s.yTop), effectiveTopY[aIdx]);

        const approxTop = sameRowYTop - 10;
        const y0 = findNearestWhitespaceRow(
          col.canvas,
          approxTop,
          sameRowYTop - 32,
          sameRowYTop - 2,
          col.cropXMin,
          col.cropXMax,
          'up'
        );

        const nextAnchorTop = nextAnchor ? effectiveTopY[aIdx + 1] : col.canvas.height;
        let rawBottom: number;
        if (nextAnchor) {
          rawBottom = nextAnchorTop - 8;
        } else {
          const lastTextY = qSegs.length > 0 ? Math.max(...qSegs.map((s) => s.yBottom)) : anchor.seg.yBottom;
          rawBottom = findConnectedDiagramBottom(
            col.canvas,
            lastTextY,
            col.canvas.height * 0.92,
            col.cropXMin,
            col.cropXMax
          );
        }

        const y1 = nextAnchor
          ? findNearestWhitespaceRow(
              col.canvas,
              rawBottom,
              Math.max(y0 + 20, nextAnchorTop - 24),
              nextAnchorTop - 2,
              col.cropXMin,
              col.cropXMax,
              'down'
            )
          : rawBottom;

        const cropped = cropCanvasWithTrim(col.canvas, col.cropXMin, y0, col.cropXMax, y1);
        const figCrop =
          cropMode === 'image_crop'
            ? cropped
            : extractFigureCanvasOutsideText(col.canvas, col.cropXMin, y0, col.cropXMax, y1, qSegs);
        const qLines = formatQuestionSegmentsToLines(qSegs);

        if (cropped || qLines.length > 0) {
          rawQuestions.push({
            part: activePart,
            declaredNumber: qNum,
            localPartNumber: partCounters[activePart],
            canvases: figCrop ? [figCrop] : [],
            fallbackCanvases: cropped ? [cropped] : [],
            hasIllustration: Boolean(figCrop),
            textLines: qLines,
            explanationLines: [],
          });
        }
      }
    }
  }

  if (rawQuestions.length === 0 || (numPages >= 2 && rawQuestions.length < 2)) {
    return null;
  }

  const answerText = answerKeyLines.join('\n');
  const questions = finalizeQuestionsFromRaw(rawQuestions, fullExtractedText, answerText, 'q_pdfcrop', [], cropMode);
  const coordMeta = extractExamMetadataFromHeader(fullExtractedText);

  return {
    questions,
    extractedText: fullExtractedText,
    metadata: {
      title: coordMeta.detectedTitle,
      grade: coordMeta.detectedGrade,
      durationMinutes: coordMeta.detectedDuration,
    },
    methodUsed: 'pdf_coordinates',
  };
}

/**
 * Tự động cắt đề thi PDF bằng hệ thống AI hợp nhất (AI Vision + Neo tọa độ văn bản PDF + căn khe trắng pixel).
 * Tự động tối ưu: dùng AI Vision lai tọa độ cho PDF <= 12 trang, scan, lỗi font hoặc thiếu tiêu đề phần;
 * tự động dùng bộ định vị tọa độ PDF siêu tốc cho đề > 12 trang có text sạch hoặc khi cần dự phòng.
 */
export async function autoCropPdfDocument(
  pdfSource: string | File | ArrayBuffer | Uint8Array,
  options?: {
    onProgress?: (msg: string) => void;
    cropMode?: AutoCropMode;
    aiProvider?: PdfAutoCropAiProvider;
    userId?: string;
  }
): Promise<PdfAutoCropResult> {
  const onProgress = options?.onProgress;
  const cropMode: AutoCropMode = options?.cropMode || 'extract_text';
  const aiProvider: PdfAutoCropAiProvider = options?.aiProvider || 'auto';
  const userId = options?.userId;

  let pdfjs = (window as any).pdfjsLib;
  if (!pdfjs) {
    let attempts = 0;
    while (!pdfjs && attempts < 25) {
      await new Promise((r) => setTimeout(r, 120));
      pdfjs = (window as any).pdfjsLib;
      attempts++;
    }
  }
  if (!pdfjs) {
    throw new Error('Trình đọc PDF chưa sẵn sàng.');
  }

  let docInput: any;
  if (typeof File !== 'undefined' && pdfSource instanceof File) {
    const buf = await pdfSource.arrayBuffer();
    docInput = { data: new Uint8Array(buf) };
  } else if (pdfSource instanceof ArrayBuffer) {
    docInput = { data: new Uint8Array(pdfSource) };
  } else if (pdfSource instanceof Uint8Array) {
    docInput = { data: pdfSource };
  } else if (typeof pdfSource === 'string' && (pdfSource.startsWith('blob:') || pdfSource.startsWith('http://') || pdfSource.startsWith('https://'))) {
    docInput = { url: pdfSource };
  } else {
    const cleanB64 = String(pdfSource || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    const binary = atob(cleanB64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    docInput = { data: bytes };
  }

  const pdf = await pdfjs.getDocument(docInput).promise;
  const numPages = pdf.numPages || 0;
  if (numPages === 0) {
    return { questions: [], extractedText: '', metadata: {}, methodUsed: 'pdf_coordinates' };
  }

  const pageCanvases: HTMLCanvasElement[] = [];
  const pageSegmentsList: PdfTextSegment[][] = [];
  const allTextLines: string[] = [];

  for (let p = 1; p <= numPages; p++) {
    onProgress?.(`Đang đọc tọa độ & kết xuất trang ${p}/${numPages}...`);
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 2.0 });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
    }

    const textContent = await page.getTextContent();
    const segs = extractPositionedSegments(textContent, viewport, pdfjs, canvas.width);

    pageCanvases.push(canvas);
    pageSegmentsList.push(segs);
    segs.forEach((s) => allTextLines.push(s.text));
  }

  const pageTexts = pageSegmentsList.map((segs) => segs.map((s) => s.text).join('\n'));
  const fullExtractedText = allTextLines.join('\n').trim();
  const quality = analyzePdfTextUsability(fullExtractedText, allTextLines, numPages);

  // Giữ nguyên cấu trúc hàng bảng đáp án (nối cell cùng hàng bằng " | ") cho các trang chứa tiêu đề đáp án hoặc cuối đề
  const rowJoinedAnswerPages = pageSegmentsList
    .map((segs, idx) => {
      const joined = buildRowJoinedLinesFromSegments(segs).join('\n');
      const isTrailing = idx >= Math.max(0, numPages - 3);
      const hasAnsHeader = /(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s*(?:CHI\s+TIẾT|THAM\s+KHẢO|ĐỀ\s+THI|CHÍNH\s+THỨC)?|HƯỚNG\s+DẪN\s+CHẤM|PHẦN\s*II|ĐÚNG\s*[-–—]?\s*SAI)/i.test(joined);
      return isTrailing || hasAnsHeader ? joined : '';
    })
    .filter(Boolean)
    .join('\n\n')
    .trim();
  const fullTextWithAnswerRows = [fullExtractedText, rowJoinedAnswerPages].filter(Boolean).join('\n\n').trim();

  // Hợp nhất AI Vision + Neo tọa độ PDF (kèm dự phòng tọa độ nhanh cho đề > 12 trang có text sạch)
  const shouldUseVisionHybrid =
    quality.isScanOrEmpty ||
    quality.isGarbledFont ||
    quality.hasMissingSectionHeaders ||
    numPages <= 12;

  if (shouldUseVisionHybrid) {
    onProgress?.(
      quality.isScanOrEmpty || quality.isGarbledFont
        ? 'Phát hiện PDF ảnh/scan hoặc font đặc biệt, AI đang nhận diện và cắt từng câu...'
        : 'Đang kết hợp AI Vision & Neo tọa độ PDF để nhận diện và cắt chuẩn xác...'
    );

    const hasUsableDigitalText = !quality.isScanOrEmpty && !quality.isGarbledFont && quality.cauHits >= 2;
    const visionResult = await autoCropPageCanvasesWithVision(pageCanvases, {
      onProgress,
      initialExtractedText: fullTextWithAnswerRows,
      pageTexts,
      pageSegmentsList,
      skipLocalLayoutFallback: hasUsableDigitalText,
      cropMode,
      aiProvider,
      userId,
    });

    if (
      hasUsableDigitalText &&
      (visionResult.questions.length === 0 ||
        Boolean(visionResult.noticeMessage) ||
        visionResult.questions.length < Math.max(2, Math.floor(quality.cauHits * 0.7)))
    ) {
      onProgress?.('Đang đối chiếu với bộ định vị tọa độ văn bản PDF để đủ toàn bộ câu hỏi...');
      const coordFallback = runPdfCoordinateCrop(
        pageCanvases,
        pageSegmentsList,
        fullTextWithAnswerRows,
        quality.cauHits,
        onProgress,
        cropMode
      );
      if (coordFallback && coordFallback.questions.length > visionResult.questions.length) {
        return {
          ...coordFallback,
          noticeMessage: visionResult.errorMessage || visionResult.noticeMessage
            ? `${visionResult.errorMessage || visionResult.noticeMessage} Hệ thống đã dùng bộ định vị tọa độ PDF để cắt đủ ${coordFallback.questions.length} câu hỏi.`
            : undefined,
        };
      }
    }

    if (visionResult.questions.length > 0) {
      return visionResult;
    }

    return autoCropPageCanvasesByLayout(pageCanvases, {
      onProgress,
      initialExtractedText: fullTextWithAnswerRows,
      visionErrorReason: visionResult.errorMessage,
      cropMode,
    });
  }

  // Đề dài > 12 trang có text sạch -> cắt theo tọa độ PDF siêu tốc, lùi về AI Vision nếu không đủ câu
  const coordResult = runPdfCoordinateCrop(
    pageCanvases,
    pageSegmentsList,
    fullTextWithAnswerRows,
    quality.cauHits,
    onProgress,
    cropMode
  );
  if (coordResult && coordResult.questions.length > 0) {
    return coordResult;
  }

  onProgress?.('Định dạng font PDF phức tạp hoặc ít text, chuyển sang AI Vision nhận diện khung cắt...');
  return autoCropPageCanvasesWithVision(pageCanvases, {
    onProgress,
    initialExtractedText: fullExtractedText,
    pageTexts,
    pageSegmentsList,
    cropMode,
    aiProvider,
    userId,
  });
}

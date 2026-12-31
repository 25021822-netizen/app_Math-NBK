import express from 'express';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import dotenv from 'dotenv';
import crypto from 'crypto';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { initializeApp, getApps } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  deleteField,
  setLogLevel,
} from 'firebase/firestore';
import {
  extractAnswerKeysFromTable,
  extractTfAnswersFromExplanation,
  parseExamFromLatexOrText,
  parseTfAnswerSequence,
} from './src/lib/latexExamParser';
import { cleanPdfNoiseAndOcr } from './src/lib/ocrNoiseCleaner';
import {
  cleanQuestionStemPrefix,
  extractMcqOptionsFromText,
  extractTfStatementsFromText,
} from './src/lib/questionTextExtractor';

const requireFromHere = createRequire(import.meta.url);

dotenv.config();

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Khởi tạo Gemini AI Client phía Server theo chuẩn @google/genai
const apiKey = (process.env.GEMINI_API_KEY || '').trim();
const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function stripOptionalQuotes(val: string): string {
  return (val || '').trim().replace(/^["']|["']$/g, '').trim();
}

function normalizeLikiSecret(raw: string): string {
  let cleaned = stripOptionalQuotes(raw);
  if (/^LIKI\s*=/i.test(cleaned)) {
    cleaned = stripOptionalQuotes(cleaned.replace(/^LIKI\s*=/i, ''));
  }
  if (/^Bearer\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^Bearer\s+/i, '').trim();
  }
  return cleaned;
}

function isPlaceholderGeminiKey(key: string): boolean {
  const trimmed = stripOptionalQuotes(key);
  if (!trimmed) return true;
  const upper = trimmed.toUpperCase();
  return (
    upper === 'LIKI' ||
    upper === 'MY_GEMINI_API_KEY' ||
    upper === 'YOUR_GEMINI_API_KEY' ||
    upper === 'YOUR_API_KEY' ||
    upper.startsWith('YOUR_') ||
    upper.startsWith('MY_') ||
    upper.includes('PLACEHOLDER')
  );
}

function resolveLikiApiKey(): string {
  return normalizeLikiSecret(process.env.LIKI || '');
}

function resolveGeminiApiKey(preferLiki = false): string {
  if (preferLiki) {
    return resolveLikiApiKey();
  }
  return stripOptionalQuotes(process.env.GEMINI_API_KEY || apiKey || '');
}

function createGeminiClientForKey(key: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getActiveGeminiClient(preferLiki = false): GoogleGenAI | null {
  const currentKey = resolveGeminiApiKey(preferLiki);
  if (isPlaceholderGeminiKey(currentKey)) return null;
  if (currentKey !== apiKey) {
    return createGeminiClientForKey(currentKey);
  }
  return ai;
}

function extractGeminiErrorDetails(err: any): {
  status: number;
  detailMessage: string;
  detailStatus: string;
  reasons: string[];
} {
  let status = Number(err?.status || err?.statusCode || err?.code || 0);
  let detailMessage = '';
  let detailStatus = '';
  const reasons: string[] = [];

  const inspectErrorObject = (obj: any) => {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      if (obj.length > 0) inspectErrorObject(obj[0]);
      return;
    }
    const inner = obj.error && typeof obj.error === 'object' ? obj.error : obj;
    if (!status && (inner.code || obj.code)) {
      const numericCode = Number(inner.code || obj.code);
      if (Number.isFinite(numericCode) && numericCode >= 400 && numericCode < 600) {
        status = numericCode;
      }
    }
    if (!detailMessage && typeof inner.message === 'string' && inner.message.trim()) {
      detailMessage = inner.message.trim();
    }
    if (!detailStatus && typeof inner.status === 'string' && inner.status.trim()) {
      detailStatus = inner.status.trim();
    }
    if (!detailStatus && typeof inner.code === 'string' && inner.code.trim()) {
      detailStatus = inner.code.trim();
    }
    if (Array.isArray(inner.details)) {
      for (const d of inner.details) {
        if (typeof d?.reason === 'string' && d.reason.trim()) {
          reasons.push(d.reason.trim());
        }
        if (!detailMessage && typeof d?.message === 'string' && d.message.trim()) {
          detailMessage = d.message.trim();
        }
      }
    }
  };

  inspectErrorObject(err?.error);
  inspectErrorObject(err?.data$);

  if (typeof err?.body === 'string' && err.body.trim()) {
    const rawBody = err.body.trim();
    try {
      const parsed = JSON.parse(rawBody);
      inspectErrorObject(parsed);
    } catch {
      if (!detailMessage) detailMessage = rawBody.slice(0, 300);
    }
  }

  if (!detailMessage && typeof err?.message === 'string') {
    const msg = err.message.trim();
    if (!msg.includes('"httpMeta":{"response":{}')) {
      detailMessage = msg;
    }
  }

  return { status, detailMessage, detailStatus, reasons };
}

function redactSecrets(text: string): string {
  return String(text || '').replace(
    /\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9_-]{8,}|xai-[A-Za-z0-9_-]{8,})\b/g,
    '[REDACTED_KEY]'
  );
}

function isValidHttpUrl(value: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function looksLikeApiKeyToken(value: string): boolean {
  const cleaned = normalizeLikiSecret(value);
  return /^(?:sk-|AIza|gsk_|xai-)/i.test(cleaned);
}

function classifyGeminiError(
  err: any,
  preferLiki = false
): { status: number; code: string; message: string; detail: string } {
  const { status, detailMessage, detailStatus, reasons } = extractGeminiErrorDetails(err);
  const rawFallback = String(err?.message || err || '');
  const searchable = [detailMessage, detailStatus, reasons.join(' '), rawFallback].join(' ').toUpperCase();
  const currentKey = resolveGeminiApiKey(preferLiki);
  const readableDetail = detailMessage || rawFallback;

  if (isPlaceholderGeminiKey(currentKey) || searchable.includes('MISSING_API_KEY')) {
    return {
      status: 503,
      code: 'MISSING_API_KEY',
      detail: readableDetail,
      message: preferLiki
        ? 'Trợ lý AI LIKI chưa được gắn khóa API LIKI. Vui lòng thiết lập secret LIKI trong bảng Settings > Secrets của ứng dụng.'
        : 'Hệ thống chưa được gắn khóa Gemini API (GEMINI_API_KEY). Vui lòng thiết lập khóa trong bảng Settings > Secrets của ứng dụng.',
    };
  }
  if (
    searchable.includes('API_KEY_INVALID') ||
    searchable.includes('API KEY NOT VALID') ||
    searchable.includes('INVALID API KEY') ||
    searchable.includes('INCORRECT API KEY') ||
    searchable.includes('INVALID_API_KEY') ||
    searchable.includes('AUTHENTICATION_ERROR') ||
    searchable.includes('API_KEY_HTTP_REFERRER_BLOCKED') ||
    searchable.includes('API_KEY_SERVICE_BLOCKED')
  ) {
    return {
      status: status >= 400 && status < 500 ? status : 400,
      code: 'API_KEY_INVALID',
      detail: readableDetail,
      message: preferLiki
        ? 'Khóa API LIKI hiện tại không hợp lệ hoặc sai nhà cung cấp. Vui lòng kiểm tra lại giá trị secret LIKI trong bảng Settings > Secrets.'
        : 'Khóa Gemini API hiện tại không hợp lệ. Vui lòng kiểm tra lại giá trị khóa trong bảng Settings > Secrets.',
    };
  }
  if (
    status === 401 ||
    status === 403 ||
    searchable.includes('PERMISSION_DENIED') ||
    searchable.includes('ACCESS_DENIED') ||
    searchable.includes('PROJECT-UNAVAILABLE') ||
    searchable.includes('FREE TIER IS NOT AVAILABLE')
  ) {
    return {
      status: status === 401 ? 401 : 403,
      code: 'PERMISSION_DENIED',
      detail: readableDetail,
      message: preferLiki
        ? 'Khóa API LIKI chưa được cấp quyền hoặc tài khoản API LIKI chưa khả dụng cho mô hình đang gọi. Vui lòng kiểm tra lại secret LIKI trong bảng Settings > Secrets.'
        : 'Khóa API hiện tại chưa được cấp quyền hoặc dự án chưa kích hoạt gói sử dụng Gemini API. Vui lòng kiểm tra khóa trong bảng Settings > Secrets.',
    };
  }
  if (status === 402 || searchable.includes('INSUFFICIENT CREDITS') || searchable.includes('PAYMENT REQUIRED')) {
    return {
      status: 402,
      code: 'QUOTA_EXCEEDED',
      detail: redactSecrets(readableDetail),
      message: preferLiki
        ? 'Tài khoản OpenRouter / API LIKI hiện không đủ tín dụng cho mô hình trả phí hoặc đã hết hạn mức miễn phí. Vui lòng kiểm tra số dư trên OpenRouter hoặc thử lại sau.'
        : 'Tài khoản API hiện không đủ tín dụng. Vui lòng kiểm tra hạn mức thanh toán.',
    };
  }
  if (status === 429 || searchable.includes('RESOURCE_EXHAUSTED') || searchable.includes('QUOTA')) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      detail: redactSecrets(readableDetail),
      message:
        'Đã tạm vượt hạn mức gọi AI API. Vui lòng thử lại sau ít phút hoặc kiểm tra hạn mức khóa trong Settings > Secrets.',
    };
  }
  if (status === 404 || searchable.includes('NOT_FOUND')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      detail: redactSecrets(readableDetail),
      message: 'Mô hình AI được yêu cầu tạm thời không khả dụng. Vui lòng thử lại sau.',
    };
  }
  if (status === 400 || searchable.includes('INVALID_ARGUMENT')) {
    return {
      status: 400,
      code: 'INVALID_REQUEST',
      detail: redactSecrets(readableDetail),
      message: `Dữ liệu gửi lên AI chưa hợp lệ (${redactSecrets(readableDetail).slice(0, 220)}).`,
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    code: 'AI_ERROR',
    detail: redactSecrets(readableDetail),
    message: `Lỗi kết nối AI: ${redactSecrets(readableDetail) || 'Không thể xử lý yêu cầu lúc này. Vui lòng thử lại.'}`,
  };
}

async function callWithTransientRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const status = Number(err?.status || 0);
      const isTransient = status === 0 || status >= 500;
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
    }
  }
  throw lastError;
}

function buildInlinePartFromDataUrl(dataUrl: string) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  let mimeType = 'image/jpeg';
  const match = dataUrl.match(/^data:([^;]+);base64,/i);
  if (match && match[1]) {
    mimeType = match[1].trim().toLowerCase();
  }
  if (mimeType === 'image/jpg') {
    mimeType = 'image/jpeg';
  }
  const allowedMimes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'application/pdf',
  ]);
  if (!allowedMimes.has(mimeType)) {
    return null;
  }
  const cleanBase64 = dataUrl.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!cleanBase64) return null;
  return {
    inlineData: {
      mimeType,
      data: cleanBase64,
    },
  };
}

function restoreCorruptedJsonLatexControlChars(value: any): any {
  if (typeof value === 'string') {
    return value
      .replace(/\f(?=[a-zA-Z{])/g, '\\f')
      .replace(/\x08(?=[a-zA-Z{])/g, '\\b')
      .replace(
        /\t(?=(?:imes|ext(?:bf|it|rm|color|tt)?|an|heta|riangle|abular|frac|binom|ilde|au|op|o)(?![a-zA-ZÀ-ỹ]))/g,
        '\\t'
      )
      .replace(/\r(?=(?:ight(?:arrow)?|cases|ho)(?![a-zA-ZÀ-ỹ]))/g, '\\r')
      .replace(/\n(?=(?:eq|otin|abla|ewline)(?![a-zA-ZÀ-ỹ]))/g, '\\n');
  }
  if (Array.isArray(value)) {
    return value.map(restoreCorruptedJsonLatexControlChars);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = restoreCorruptedJsonLatexControlChars(v);
    }
    return out;
  }
  return value;
}

function safeParseObjectJsonWithLatex(rawText: string): any {
  if (!rawText) return null;
  let clean = rawText.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const firstBrace = clean.indexOf('{');
  const lastBrace = clean.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    clean = clean.slice(firstBrace, lastBrace + 1);
  }
  try {
    return restoreCorruptedJsonLatexControlChars(JSON.parse(clean));
  } catch {
    // Khắc phục dấu backslash LaTeX chưa escape trong chuỗi JSON (ví dụ \frac, \text, \to)
    try {
      let inString = false;
      let out = '';
      for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (ch === '"') {
          let slashes = 0;
          let k = i - 1;
          while (k >= 0 && clean[k] === '\\') {
            slashes++;
            k--;
          }
          if (slashes % 2 === 0) inString = !inString;
          out += ch;
        } else if (inString) {
          if (ch === '\n') out += '\\n';
          else if (ch === '\r') continue;
          else if (ch === '\t') out += ' ';
          else if (ch === '\\') {
            const next = clean[i + 1] || '';
            const after = clean[i + 2] || '';
            if (next === '"' || next === '\\' || next === '/') {
              out += '\\' + next;
              i++;
            } else if (next === 'u' && /^[0-9a-fA-F]{4}/.test(clean.slice(i + 2, i + 6))) {
              out += '\\u';
            } else if ((next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') && !/[a-zA-Z]/.test(after)) {
              out += '\\' + next;
              i++;
            } else {
              out += '\\\\';
            }
          } else {
            out += ch;
          }
        } else {
          out += ch;
        }
      }
      out = out.replace(/,\s*([\]}])/g, '$1');
      return restoreCorruptedJsonLatexControlChars(JSON.parse(out));
    } catch {
      return null;
    }
  }
}

// =========================================================================
// HELPER: PARSER DỰ PHÒNG THÔNG MINH CHO MÃ NGUỒN LATEX & VĂN BẢN ĐỀ THI BGD
// =========================================================================

// Hàm trích xuất các khối ngoặc nhọn { ... } lồng nhau cho công thức LaTeX (tránh lỗi ngắt sớm khi có phân số, căn thức...)
function extractBalancedBraces(text: string, startIndex: number, maxGroups: number = 4): string[] {
  const groups: string[] = [];
  let i = startIndex;
  while (i < text.length && groups.length < maxGroups) {
    if (text[i] === '{') {
      let depth = 1;
      const start = i + 1;
      i++;
      while (i < text.length && depth > 0) {
        if (text[i] === '{' && (i === 0 || text[i - 1] !== '\\')) {
          depth++;
        } else if (text[i] === '}' && (i === 0 || text[i - 1] !== '\\')) {
          depth--;
        }
        i++;
      }
      if (depth === 0) {
        groups.push(text.slice(start, i - 1).trim());
      }
    } else {
      i++;
    }
  }
  return groups;
}

function normalizeServerExamGrade(grade: unknown): 10 | 11 | 12 | 'tong_hop' {
  const raw = String(grade ?? '').trim().toLowerCase();
  if (raw === 'tong_hop' || raw === 'tonghop' || raw === 'combined' || raw === '0' || raw === 'tổng hợp') {
    return 'tong_hop';
  }
  const num = Number(grade);
  if (num === 10) return 10;
  if (num === 11) return 11;
  return 12;
}

function legacyParseExamFromLatexOrText(rawInput: string, grade: number | string = 12, durationMinutes: number = 90, examTitle?: string) {
  const text = (rawInput || '').trim();
  const title = examTitle || (text ? 'Đề Thi Toán THPT (Trích Xuất LaTeX / PDF)' : 'Đề Thi Thử Tốt Nghiệp THPT 2025 Chuẩn BGD');

  const questions: any[] = [];

  // Tách các khối câu hỏi: Ưu tiên bóc theo môi trường \begin{ex} ... \end{ex}
  const hasExEnv = text.includes('\\begin{ex}');
  const rawBlocks: string[] = [];

  if (hasExEnv) {
    const exRegex = /\\begin\{ex\}([\s\S]*?)\\end\{ex\}/g;
    let match;
    while ((match = exRegex.exec(text)) !== null) {
      if (match[1] && match[1].trim().length > 10) {
        rawBlocks.push(match[1].trim());
      }
    }
  }

  // Nếu không dùng \begin{ex}, tách theo Câu 1, Câu 2... hoặc \item
  if (rawBlocks.length === 0 && text) {
    const splitByQuestion = text.split(/(?=(?:\\section\*?\{|PHẦN\s+[I|V|X\d]+|(?:\r?\n)(?:Câu|CÂU|Bài)\s*\d+[:\.]))/gi);
    for (const b of splitByQuestion) {
      const trimmed = b.trim();
      if (trimmed.length > 15) {
        rawBlocks.push(trimmed);
      }
    }
  }

  let qCounter = 1;
  let activeSectionPart: 'part_1_mcq' | 'part_2_true_false' | 'part_3_short_answer' | 'part_4_essay' = 'part_1_mcq';

  for (const block of rawBlocks) {
    const lowerBlock = block.toLowerCase();

    // Cập nhật section nếu phát hiện tiêu đề phần
    if (lowerBlock.includes('phần iv') || lowerBlock.includes('phần 4') || lowerBlock.includes('tự luận')) {
      activeSectionPart = 'part_4_essay';
    } else if (lowerBlock.includes('phần iii') || lowerBlock.includes('phần 3') || lowerBlock.includes('trả lời ngắn') || lowerBlock.includes('điền đáp số')) {
      activeSectionPart = 'part_3_short_answer';
    } else if (lowerBlock.includes('phần ii') || lowerBlock.includes('phần 2') || lowerBlock.includes('đúng sai') || lowerBlock.includes('trắc nghiệm đúng/sai')) {
      activeSectionPart = 'part_2_true_false';
    } else if (lowerBlock.includes('phần i') || lowerBlock.includes('phần 1') || lowerBlock.includes('nhiều phương án')) {
      activeSectionPart = 'part_1_mcq';
    }

    // Tách phần lời giải \loigiai{...} nếu có
    let questionBody = block;
    let explanationText = 'Lời giải chi tiết áp dụng công thức giải tích và hình học chuẩn GDPT 2018.';
    const loigiaiIdx = block.indexOf('\\loigiai');
    if (loigiaiIdx !== -1) {
      const extractedLoigiai = extractBalancedBraces(block, loigiaiIdx, 1);
      if (extractedLoigiai.length > 0) {
        explanationText = extractedLoigiai[0];
      }
      questionBody = block.slice(0, loigiaiIdx).trim();
    }

    // Xác định loại câu hỏi dựa trên cấu trúc thực tế của câu hỏi (đảm bảo không bị phân loại sai)
    const hasChoiceTF = questionBody.includes('\\choiceTF');
    const hasChoice = /\\choice(?![a-zA-Z])/.test(questionBody) && !hasChoiceTF;
    const hasSubABCD = /(?:^|\n|\r)[a-d]\s*[\)\.\:]/i.test(questionBody) || questionBody.includes('(Đúng)') || questionBody.includes('(Sai)');
    const hasMcqABCD = /(?:^|\n|\r)[A-D]\s*[\.\:]/i.test(questionBody);
    const hasShortAns =
      /\\(?:shortans|dapso|kq|tlngan|traloi)(?![a-zA-Z])/i.test(questionBody) ||
      /\\(?:shortans|dapso|kq|tlngan|traloi)(?![a-zA-Z])/i.test(explanationText) ||
      /(?:Đáp\s*(?:án|số)|Kết\s*quả|Trả\s*lời)\s*[:\.]?\s*\$?\s*[-+]?\d+/i.test(questionBody);

    let determinedPart = activeSectionPart;
    if (hasChoiceTF || (hasSubABCD && !hasChoice)) {
      determinedPart = 'part_2_true_false';
    } else if (hasChoice || (hasMcqABCD && !hasSubABCD)) {
      determinedPart = 'part_1_mcq';
    } else if (hasShortAns && !hasChoice && !hasSubABCD && activeSectionPart !== 'part_4_essay') {
      determinedPart = 'part_3_short_answer';
    }

    // ==========================================
    // 1. XỬ LÝ PHẦN 1: MCQ 4 PHƯƠNG ÁN LỰA CHỌN
    // ==========================================
    if (determinedPart === 'part_1_mcq') {
      let prompt = '';
      let optA = '', optB = '', optC = '', optD = '';
      let correct: 'A' | 'B' | 'C' | 'D' = 'A';

      if (hasChoice) {
        const choiceIdx = questionBody.indexOf('\\choice');
        prompt = questionBody.slice(0, choiceIdx).replace(/^(?:Câu|CÂU|Bài)\s*\d+[:\.]?\s*/i, '').trim();
        const optionsBraces = extractBalancedBraces(questionBody, choiceIdx, 4);
        if (optionsBraces.length >= 4) {
          optA = optionsBraces[0];
          optB = optionsBraces[1];
          optC = optionsBraces[2];
          optD = optionsBraces[3];

          if (optA.includes('\\True')) { correct = 'A'; optA = optA.replace('\\True', '').trim(); }
          if (optB.includes('\\True')) { correct = 'B'; optB = optB.replace('\\True', '').trim(); }
          if (optC.includes('\\True')) { correct = 'C'; optC = optC.replace('\\True', '').trim(); }
          if (optD.includes('\\True')) { correct = 'D'; optD = optD.replace('\\True', '').trim(); }
        }
      } else {
        // Tách A. B. C. D. thông thường
        const parts = questionBody.split(/(?=[A-D]\s*[\.\:])/);
        if (parts.length >= 4) {
          prompt = parts[0].replace(/^(?:Câu|CÂU|Bài)\s*\d+[:\.]?\s*/i, '').trim();
          for (let i = 1; i < parts.length; i++) {
            const p = parts[i].trim();
            if (p.startsWith('A')) optA = p.replace(/^A\s*[\.\:]\s*/, '').trim();
            else if (p.startsWith('B')) optB = p.replace(/^B\s*[\.\:]\s*/, '').trim();
            else if (p.startsWith('C')) optC = p.replace(/^C\s*[\.\:]\s*/, '').trim();
            else if (p.startsWith('D')) optD = p.replace(/^D\s*[\.\:]\s*/, '').trim();
          }
        }
      }

      const ansMatch = questionBody.match(/(?:Đáp án|Chọn|Key)\s*[:\.]?\s*([A-D])/i);
      if (ansMatch) {
        correct = ansMatch[1].toUpperCase() as any;
      }

      if (prompt && (optA || optB)) {
        questions.push({
          id: `q_p1_${Date.now()}_${qCounter}`,
          part: 'part_1_mcq',
          questionNumber: qCounter++,
          prompt: prompt.replace(/\\end\{ex\}/g, '').trim(),
          options: [
            { key: 'A', text: optA || 'Phương án A' },
            { key: 'B', text: optB || 'Phương án B' },
            { key: 'C', text: optC || 'Phương án C' },
            { key: 'D', text: optD || 'Phương án D' },
          ],
          correctAnswer: correct,
          explanation: explanationText,
          points: 0.25,
        });
        continue;
      }
    }

    // ==========================================
    // 2. XỬ LÝ PHẦN 2: TRẮC NGHIỆM ĐÚNG / SAI (4 Ý)
    // ==========================================
    if (determinedPart === 'part_2_true_false') {
      let prompt = '';
      const subItems: any[] = [];
      const explTfKey = extractTfAnswersFromExplanation(explanationText);
      const docTableKeys = extractAnswerKeysFromTable(text, false);
      const declaredQNumMatch = questionBody.match(/^(?:Câu|CÂU|Bài)\s*(\d{1,3})/i);
      const declaredQNum = declaredQNumMatch ? parseInt(declaredQNumMatch[1], 10) : qCounter;
      const tableTfKey =
        docTableKeys.byPart?.part_2_true_false?.[declaredQNum] || docTableKeys.tfAnswers?.[declaredQNum];

      if (hasChoiceTF) {
        const choiceTfIdx = questionBody.indexOf('\\choiceTF');
        prompt = questionBody.slice(0, choiceTfIdx).replace(/^(?:Câu|CÂU|Bài)\s*\d+[:\.]?\s*/i, '').trim();
        const tfBraces = extractBalancedBraces(questionBody, choiceTfIdx, 4);
        const subKeys = ['a', 'b', 'c', 'd'] as const;
        const hasAnyExplicitTrue = tfBraces.some(
          (b) =>
            /\\(?:True(?:TF)?|true|dung)\b/i.test(b) ||
            /^\s*(?:\*|✓)/.test(b) ||
            /\|\s*(?:Đúng|Đ|True|✓)\s*\|?\s*$/i.test(b)
        );
        const hasAnyExplicitFalse = tfBraces.some(
          (b) => /\\(?:False(?:TF)?|false|sai)\b/i.test(b) || /\|\s*(?:Sai|S|False)\s*\|?\s*$/i.test(b)
        );

        tfBraces.forEach((bText, idx) => {
          const sk = subKeys[idx] || 'a';
          const explicitTrue =
            /\\(?:True(?:TF)?|true|dung)\b/i.test(bText) ||
            /^\s*(?:\*|✓)/.test(bText) ||
            /(?:\(|\[)\s*(?:Đúng|Đ|True|✓)\s*(?:\)|\])/i.test(bText) ||
            /\|\s*(?:Đúng|Đ|True|✓)\s*\|?\s*$/i.test(bText);
          const explicitFalse =
            /\\(?:False(?:TF)?|false|sai)\b/i.test(bText) ||
            /(?:\(|\[)\s*(?:Sai|S|False)\s*(?:\)|\])/i.test(bText) ||
            /\|\s*(?:Sai|S|False)\s*\|?\s*$/i.test(bText);

          let isCorrect: boolean;
          if (explicitTrue && !explicitFalse) {
            isCorrect = true;
          } else if (explicitFalse && !explicitTrue) {
            isCorrect = false;
          } else if (hasAnyExplicitTrue) {
            // Chuẩn ex_test \choiceTF: chỉ gắn \True cho ý đúng, các ý còn lại là sai
            isCorrect = false;
          } else if (hasAnyExplicitFalse) {
            isCorrect = true;
          } else if (tableTfKey && tableTfKey[sk] !== undefined) {
            isCorrect = tableTfKey[sk];
          } else if (explTfKey && explTfKey[sk] !== undefined) {
            isCorrect = explTfKey[sk]!;
          } else {
            isCorrect = sk === 'a' || sk === 'b';
          }

          const cleanText = bText
            .replace(/\\(?:True(?:TF)?|False(?:TF)?|true|false|dung|sai)\b/gi, '')
            .replace(/^\s*(?:\*|✓)\s*/, '')
            .replace(/(?:\(|\[)\s*(?:Đúng|Sai|True|False|Đ|S|✓)\s*(?:\)|\])/gi, '')
            .replace(/\|\s*(?:Đúng|Sai|True|False|Đ|S|✓)\s*\|?\s*$/gi, '')
            .trim();
          subItems.push({
            id: `tf_${sk}_${Date.now()}_${idx}`,
            subKey: sk,
            text: cleanText || `Mệnh đề ${sk.toUpperCase()}`,
            isCorrect,
          });
        });
      } else {
        // Tách a) b) c) d)
        prompt = questionBody.split(/(?=[a-d]\s*[\)\.\:])/i)[0].replace(/^(?:Câu|CÂU|Bài)\s*\d+[:\.]?\s*/i, '').trim();
        const subMatches = questionBody.matchAll(/([a-d])\s*[\)\.\:]\s*([^\n\r]*?)(?=(?:[a-d]\s*[\)\.\:]|$))/gi);
        for (const sm of subMatches) {
          const subKey = sm[1].toLowerCase() as 'a' | 'b' | 'c' | 'd';
          let itemText = sm[2].trim();
          const explicitTrue =
            /\\(?:True(?:TF)?|true|dung)\b/i.test(itemText) ||
            /^\s*(?:\*|✓)/.test(itemText) ||
            /(?:\(|\[)\s*(?:Đúng|Đ|True|✓)\s*(?:\)|\])/i.test(itemText) ||
            /\|\s*(?:Đúng|Đ|True|✓)\s*\|?\s*$/i.test(itemText);
          const explicitFalse =
            /\\(?:False(?:TF)?|false|sai)\b/i.test(itemText) ||
            /(?:\(|\[)\s*(?:Sai|S|False)\s*(?:\)|\])/i.test(itemText) ||
            /\|\s*(?:Sai|S|False)\s*\|?\s*$/i.test(itemText);

          const isCorrect =
            explicitTrue && !explicitFalse
              ? true
              : explicitFalse && !explicitTrue
              ? false
              : tableTfKey && tableTfKey[subKey] !== undefined
              ? tableTfKey[subKey]
              : explTfKey && explTfKey[subKey] !== undefined
              ? explTfKey[subKey]!
              : subKey === 'a' || subKey === 'b';

          itemText = itemText
            .replace(/\\(?:True(?:TF)?|False(?:TF)?|true|false|dung|sai)\b/gi, '')
            .replace(/^\s*(?:\*|✓)\s*/, '')
            .replace(/(?:\(|\[)\s*(?:Đúng|Sai|True|False|Đ|S|✓)\s*(?:\)|\])/gi, '')
            .replace(/\|\s*(?:Đúng|Sai|True|False|Đ|S|✓)\s*\|?\s*$/gi, '')
            .trim();
          if (itemText) {
            subItems.push({
              id: `tf_${subKey}_${Date.now()}`,
              subKey,
              text: itemText,
              isCorrect,
            });
          }
        }
      }

      if (prompt && subItems.length > 0) {
        const presentKeys = subItems.map((s) => s.subKey);
        (['a', 'b', 'c', 'd'] as const).forEach((k) => {
          if (!presentKeys.includes(k)) {
            const fallbackCorrect =
              tableTfKey && tableTfKey[k] !== undefined
                ? tableTfKey[k]
                : explTfKey && explTfKey[k] !== undefined
                ? explTfKey[k]!
                : k === 'a' || k === 'b';
            subItems.push({
              id: `tf_${k}_${Date.now()}`,
              subKey: k,
              text: `Mệnh đề toán học liên quan đến giả thiết câu hỏi (${k.toUpperCase()}).`,
              isCorrect: fallbackCorrect,
            });
          }
        });

        questions.push({
          id: `q_p2_${Date.now()}_${qCounter}`,
          part: 'part_2_true_false',
          questionNumber: qCounter++,
          prompt: prompt || 'Cho hàm số và giả thiết toán học sau. Xét tính đúng sai của các mệnh đề:',
          items: subItems.slice(0, 4),
          explanation: explanationText,
          points: 1.0,
        });
        continue;
      }
    }

    // ==========================================
    // 3. XỬ LÝ PHẦN 3: TRẮC NGHIỆM TRẢ LỜI NGẮN
    // ==========================================
    if (determinedPart === 'part_3_short_answer') {
      let prompt = questionBody.replace(/^(?:Câu|CÂU|Bài)\s*\d+[:\.]?\s*/i, '').replace(/\\end\{ex\}/g, '').trim();
      let ans = '';
      const cleanShortToken = (rawVal: string) =>
        rawVal
          .replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2')
          .replace(/\{,\}/g, '.')
          .replace(/[\$\{\}\s]/g, '')
          .replace(',', '.')
          .slice(0, 12);

      const bodyShortMatch = questionBody.match(/\\(?:shortans|dapso|kq)(?![a-zA-Z])(?:\[[^\]]*\])?/i);
      const explShortMatch = explanationText.match(/\\(?:shortans|dapso|kq)(?![a-zA-Z])(?:\[[^\]]*\])?/i);

      if (bodyShortMatch && bodyShortMatch.index !== undefined) {
        const ansBraces = extractBalancedBraces(questionBody, bodyShortMatch.index + bodyShortMatch[0].length, 1);
        if (ansBraces.length > 0) {
          ans = cleanShortToken(ansBraces[0]);
        }
        prompt = questionBody.slice(0, bodyShortMatch.index).replace(/^(?:Câu|CÂU|Bài)\s*\d+[:\.]?\s*/i, '').trim();
      } else if (explShortMatch && explShortMatch.index !== undefined) {
        const ansBraces = extractBalancedBraces(explanationText, explShortMatch.index + explShortMatch[0].length, 1);
        if (ansBraces.length > 0) {
          ans = cleanShortToken(ansBraces[0]);
        }
      } else {
        const numMatch = questionBody.match(/(?:Đáp\s*(?:án|số)|Kết\s*quả|Trả\s*lời)\s*[:\.]?\s*\$?\s*([-+]?\d+(?:[\.,\/]\d+)?)/i);
        if (numMatch) {
          ans = numMatch[1].replace(',', '.').slice(0, 12);
          if (numMatch.index !== undefined && numMatch.index > 8) {
            prompt = questionBody.slice(0, numMatch.index).replace(/^(?:Câu|CÂU|Bài)\s*\d+[:\.]?\s*/i, '').trim();
          }
        } else {
          const explAnsMatch = explanationText.match(/(?:Đáp\s*(?:án|số)|Kết\s*quả)\s*(?:là|bằng|:)?\s*\$?\s*([-+]?\d+(?:[\.,\/]\d+)?)/i);
          if (explAnsMatch) {
            ans = explAnsMatch[1].replace(',', '.').slice(0, 12);
          }
        }
      }

      if (prompt.length > 8) {
        questions.push({
          id: `q_p3_${Date.now()}_${qCounter}`,
          part: 'part_3_short_answer',
          questionNumber: qCounter++,
          prompt,
          correctAnswer: ans,
          explanation: explanationText,
          points: 0.5,
        });
        continue;
      }
    }

    // ==========================================
    // 4. XỬ LÝ PHẦN 4: CÂU HỎI TỰ LUẬN
    // ==========================================
    if (determinedPart === 'part_4_essay') {
      const essayPrompt = questionBody.replace(/^(?:Câu|CÂU|Bài)\s*\d+[:\.]?\s*/i, '').replace(/\\end\{ex\}/g, '').trim();
      if (essayPrompt.length > 8) {
        questions.push({
          id: `q_p4_${Date.now()}_${qCounter}`,
          part: 'part_4_essay',
          questionNumber: qCounter++,
          prompt: essayPrompt,
          sampleAnswer: explanationText,
          explanation: explanationText,
          points: 2.0,
        });
        continue;
      }
    }
  }

  // Không tạo câu hỏi mẫu nếu không bóc tách được câu nào từ tài liệu
  const totalPoints = questions.reduce((sum, q) => sum + (q.points || 0), 0);

  return {
    metadata: {
      title,
      grade: normalizeServerExamGrade(grade),
      year: 2025,
      durationMinutes: Number(durationMinutes) || 90,
      totalPoints: Number(totalPoints.toFixed(2)),
    },
    questions,
  };
}

// Hàm trích xuất an toàn JSON chứa công thức toán học LaTeX từ Gemini AI
function safeParseJsonWithLatex(jsonStr: string): any {
  if (!jsonStr) return null;
  // Làm sạch các khối markdown code fence ```json ... ```
  let clean = jsonStr.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const firstBrace = clean.indexOf('{');
  if (firstBrace !== -1) {
    const lastBrace = clean.lastIndexOf('}');
    if (lastBrace !== -1 && lastBrace > firstBrace) {
      clean = clean.slice(firstBrace, lastBrace + 1);
    } else {
      clean = clean.slice(firstBrace);
    }
  }

  // Helper hàm thử parse hoặc phục hồi ký tự escape của LaTeX
  const tryParseOrRepair = (inputStr: string): any => {
    // 1. Thử parse trực tiếp nếu chuỗi JSON đã hoàn hảo
    try {
      return restoreCorruptedJsonLatexControlChars(JSON.parse(inputStr));
    } catch {
      // Tiếp tục xử lý chuyên sâu
    }

    // 2. Xử lý ký tự thoát LaTeX và ký tự điều khiển trong chuỗi JSON
    try {
      let inString = false;
      let out = '';
      for (let i = 0; i < inputStr.length; i++) {
        const char = inputStr[i];

        if (char === '"') {
          // Kiểm tra xem dấu ngoặc kép này có bị escape bằng số lượng lẻ dấu backslash trước nó không
          let slashCount = 0;
          let k = i - 1;
          while (k >= 0 && inputStr[k] === '\\') {
            slashCount++;
            k--;
          }
          if (slashCount % 2 === 0) {
            inString = !inString;
          }
          out += char;
        } else if (inString) {
          // Xử lý các ký tự điều khiển bị xuống dòng trực tiếp trong chuỗi JSON
          if (char === '\n') {
            out += '\\n';
          } else if (char === '\r') {
            // bỏ qua \r
          } else if (char === '\t') {
            out += ' ';
          } else if (char === '\\') {
            const next = inputStr[i + 1] || '';
            const charAfterNext = inputStr[i + 2] || '';

            if (next === '"' || next === '\\' || next === '/') {
              out += '\\' + next;
              i++;
            } else if (next === 'u' && /^[0-9a-fA-F]{4}/.test(inputStr.slice(i + 2, i + 6))) {
              out += '\\u';
            } else if (next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') {
              // Nếu ký tự sau [bfnrt] là chữ cái [a-zA-Z] -> Đó là lệnh LaTeX (ví dụ: \frac, \text, \to, \right, \beta)
              if (/[a-zA-Z]/.test(charAfterNext)) {
                out += '\\\\';
              } else {
                out += '\\' + next;
                i++;
              }
            } else {
              // Bất kỳ ký tự nào khác sau backslash trong chuỗi JSON (ví dụ: \sqrt, \alpha, \cos, \int)
              out += '\\\\';
            }
          } else {
            out += char;
          }
        } else {
          out += char;
        }
      }

      // Xóa dấu phẩy thừa trước dấu đóng ngoặc } hoặc ]
      out = out.replace(/,\s*([\]}])/g, '$1');

      return restoreCorruptedJsonLatexControlChars(JSON.parse(out));
    } catch {
      return null;
    }
  };

  // Thử parse chuỗi chuẩn ban đầu
  let parsed = tryParseOrRepair(clean);
  if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
    return parsed;
  }

  // 3. Phục hồi JSON bị cắt ngắn do độ dài (Truncated JSON Recovery)
  // Nếu Gemini bị cắt ngang ở câu hỏi thứ N, tìm dấu đóng ngoặc } cuối cùng của mảng questions và đóng lại hợp lệ
  const questionsIdx = clean.indexOf('"questions"');
  if (questionsIdx !== -1) {
    const questionsSlice = clean.slice(questionsIdx);
    const lastObjectClose = questionsSlice.lastIndexOf('}');
    if (lastObjectClose !== -1) {
      const repaired = clean.slice(0, questionsIdx + lastObjectClose + 1) + '\n  ]\n}';
      parsed = tryParseOrRepair(repaired);
      if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
        return parsed;
      }
    }
  }

  // 4. Fallback: Bóc tách từng khối câu hỏi bằng biểu thức chính quy (Regex Extraction)
  try {
    const questionMatches = clean.match(/\{[^{}]*"part"\s*:\s*"[^"]+"[\s\S]*?\}/g);
    if (questionMatches && questionMatches.length > 0) {
      const salvagedQuestions: any[] = [];
      for (const qStr of questionMatches) {
        try {
          const sanitizedQ = qStr
            .replace(/\\([a-zA-Z]+)/g, '\\\\$1')
            .replace(/,\s*([\]}])/g, '$1');
          const qObj = JSON.parse(sanitizedQ);
          if (qObj && qObj.part) {
            salvagedQuestions.push(qObj);
          }
        } catch {
          // Bỏ qua khối lỗi lẻ
        }
      }
      if (salvagedQuestions.length > 0) {
        return {
          metadata: {
            title: 'Đề Thi Toán THPT (Trích Xuất AI Cứu Hộ)',
            grade: 12,
            year: 2025,
            durationMinutes: 90,
            totalPoints: salvagedQuestions.length * 0.25,
          },
          questions: salvagedQuestions,
        };
      }
    }
  } catch (e3) {
    console.warn('[safeParseJsonWithLatex] Regex fallback thất bại:', (e3 as Error).message);
  }

  return null;
}

// API: TRÍCH XUẤT VĂN BẢN TỪ FILE WORD (.DOC / .DOCX)
app.post('/api/word/extract', async (req, res) => {
  try {
    const { fileBase64, fileName } = req.body || {};
    if (!fileBase64 || typeof fileBase64 !== 'string') {
      return res.status(400).json({ success: false, error: 'Thiếu dữ liệu file Word.' });
    }
    const cleanB64 = fileBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    const buffer = Buffer.from(cleanB64, 'base64');
    const wordMod: any = await import('word-extractor');
    const WordExtractorCtor = wordMod?.default || wordMod;
    const extractor = new WordExtractorCtor();
    const doc = await extractor.extract(buffer);
    const parts = [
      doc.getHeaders?.({ includeFooters: false }) || '',
      doc.getBody?.() || '',
      doc.getFooters?.() || '',
    ].filter((s) => typeof s === 'string' && s.trim().length > 0);
    const text = parts.join('\n').trim();
    return res.json({ success: true, text, fileName: fileName || 'document.docx' });
  } catch (err: any) {
    console.warn('[Word Extract] Lỗi trích xuất file Word:', err?.message);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Không thể đọc nội dung tệp Word này.',
    });
  }
});

const likiRateLimitMap = new Map<string, number[]>();
const LIKI_RATE_WINDOW_MS = 60_000;
const LIKI_RATE_MAX_REQ = 25;
const ALLOWED_LIKI_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

interface LikiRuntimeConfig {
  configured: boolean;
  likiKey: string;
  providerKind: 'gemini' | 'openai_compat' | 'anthropic';
  endpointUrl: string;
  modelName: string;
  customLikiModel: string;
}

function resolveLikiRuntimeConfig(hasAnyImage = false): LikiRuntimeConfig {
  const rawBaseEnv = stripOptionalQuotes(
    process.env.LIKI_BASE_URL || process.env.LIKI_API_URL || ''
  );
  let likiKey = resolveLikiApiKey();
  if (isPlaceholderGeminiKey(likiKey) && rawBaseEnv && !isValidHttpUrl(rawBaseEnv) && looksLikeApiKeyToken(rawBaseEnv)) {
    likiKey = normalizeLikiSecret(rawBaseEnv);
  }
  const configured = !isPlaceholderGeminiKey(likiKey);
  const customLikiBaseUrl = isValidHttpUrl(rawBaseEnv) ? rawBaseEnv : '';
  const rawCustomModel = stripOptionalQuotes(process.env.LIKI_MODEL || '');
  const customLikiModel =
    rawCustomModel && !isValidHttpUrl(rawCustomModel) && !looksLikeApiKeyToken(rawCustomModel)
      ? rawCustomModel
      : '';

  let providerKind: 'gemini' | 'openai_compat' | 'anthropic' = 'gemini';
  let endpointUrl = '';
  let modelName = customLikiModel || 'gemini-4-hydrogen';

  if (customLikiBaseUrl) {
    providerKind = 'openai_compat';
    const trimmedBase = customLikiBaseUrl.replace(/\/+$/, '');
    endpointUrl = trimmedBase.endsWith('/chat/completions')
      ? trimmedBase
      : `${trimmedBase}/chat/completions`;
    modelName = customLikiModel || (likiKey.startsWith('sk-or-') ? 'google/gemini-2.5-flash' : 'gpt-4o-mini');
  } else if (likiKey.startsWith('sk-ant-')) {
    providerKind = 'anthropic';
    endpointUrl = 'https://api.anthropic.com/v1/messages';
    modelName = customLikiModel || 'claude-sonnet-4-20250514';
  } else if (likiKey.startsWith('sk-or-')) {
    providerKind = 'openai_compat';
    endpointUrl = 'https://openrouter.ai/api/v1/chat/completions';
    modelName = customLikiModel || 'google/gemini-2.5-flash';
  } else if (likiKey.startsWith('gsk_')) {
    providerKind = 'openai_compat';
    endpointUrl = 'https://api.groq.com/openai/v1/chat/completions';
    modelName =
      customLikiModel ||
      (hasAnyImage
        ? 'meta-llama/llama-4-scout-17b-16e-instruct'
        : 'llama-3.3-70b-versatile');
  } else if (likiKey.startsWith('xai-')) {
    providerKind = 'openai_compat';
    endpointUrl = 'https://api.x.ai/v1/chat/completions';
    modelName = customLikiModel || 'grok-3-mini';
  } else if (likiKey.startsWith('sk-')) {
    providerKind = 'openai_compat';
    endpointUrl = 'https://api.openai.com/v1/chat/completions';
    modelName = customLikiModel || 'gpt-4o-mini';
  }

  return {
    configured,
    likiKey,
    providerKind,
    endpointUrl,
    modelName,
    customLikiModel,
  };
}

async function verifyLikiCaller(
  req: express.Request,
  res: express.Response
): Promise<any | null> {
  await withTimeout(bootHydrationPromise, 2000, undefined);

  const authHeader = String(req.headers.authorization || '').trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const authPayload = verifyServerAuthToken(bearerMatch ? bearerMatch[1].trim() : '');
  const bodyUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim().toLowerCase() : '';
  const authenticatedUser = authPayload
    ? serverDb.users.find((u: any) => String(u?.id || '').trim().toLowerCase() === authPayload.uid.toLowerCase())
    : bodyUserId
    ? serverDb.users.find((u: any) => String(u?.id || '').trim().toLowerCase() === bodyUserId)
    : null;

  if (
    !authenticatedUser ||
    authenticatedUser.status === 'pending_approval' ||
    authenticatedUser.status === 'rejected'
  ) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Vui lòng đăng nhập bằng tài khoản hợp lệ để sử dụng Trợ lý AI LIKI.',
    });
    return null;
  }

  const rateKey = String(authenticatedUser.id || req.ip || 'anon').toLowerCase();
  const nowMs = Date.now();
  const recentTimestamps = (likiRateLimitMap.get(rateKey) || []).filter(
    (ts) => nowMs - ts < LIKI_RATE_WINDOW_MS
  );
  if (recentTimestamps.length >= LIKI_RATE_MAX_REQ) {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      error: 'Bạn đang gửi quá nhiều yêu cầu liên tiếp tới AI LIKI. Vui lòng đợi vài giây rồi thử lại!',
    });
    return null;
  }
  recentTimestamps.push(nowMs);
  likiRateLimitMap.set(rateKey, recentTimestamps);
  return authenticatedUser;
}

function parseDataUrlImageBlock(rawDataUrl: string): { mimeType: string; data: string } | null {
  const inline = buildInlinePartFromDataUrl(rawDataUrl);
  if (!inline?.inlineData?.data) return null;
  return {
    mimeType: inline.inlineData.mimeType || 'image/jpeg',
    data: inline.inlineData.data,
  };
}

async function callAiTextOrJsonWithEngine({
  engine,
  prompt,
  systemInstruction,
  images = [],
  pdfBase64 = '',
  jsonSchema,
  geminiModel = 'gemini-4-hydrogen',
}: {
  engine: 'liki' | 'gemini';
  prompt: string;
  systemInstruction: string;
  images?: Array<{ mimeType: string; data: string }>;
  pdfBase64?: string;
  jsonSchema?: Record<string, any>;
  geminiModel?: string;
}): Promise<string> {
  const cleanPdf = String(pdfBase64 || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');

  if (engine === 'gemini') {
    const client = getActiveGeminiClient(false);
    if (!client) {
      throw new Error('MISSING_API_KEY');
    }
    const content: any[] = [];
    for (const img of images) {
      content.push({ type: 'image', data: img.data, mime_type: img.mimeType });
    }
    if (cleanPdf) {
      content.push({ type: 'document', data: cleanPdf, mime_type: 'application/pdf' });
    }
    content.push({ type: 'text', text: prompt });

    const interaction = await callWithTransientRetry(
      () =>
        client.interactions.create({
          model: geminiModel as any,
          input: content,
          system_instruction: systemInstruction,
          store: false,
          ...(jsonSchema
            ? {
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: jsonSchema,
                },
              }
            : {}),
        }),
      2
    );
    const outText = Array.isArray((interaction as any)?.outputs)
      ? (interaction as any).outputs
          .filter((o: any) => o?.type === 'text' && typeof o?.text === 'string')
          .map((o: any) => o.text)
          .join('\n')
      : '';
    return outText;
  }

  // LIKI engine
  const cfg = resolveLikiRuntimeConfig(images.length > 0);
  if (!cfg.configured) {
    throw new Error('MISSING_API_KEY');
  }

  if (cfg.providerKind === 'gemini') {
    const likiClient = createGeminiClientForKey(cfg.likiKey);
    const content: any[] = [];
    for (const img of images) {
      content.push({ type: 'image', data: img.data, mime_type: img.mimeType });
    }
    if (cleanPdf) {
      content.push({ type: 'document', data: cleanPdf, mime_type: 'application/pdf' });
    }
    content.push({ type: 'text', text: prompt });

    const interaction = await callWithTransientRetry(
      () =>
        likiClient.interactions.create({
          model: (cfg.modelName || geminiModel) as any,
          input: content,
          system_instruction: systemInstruction,
          store: false,
          ...(jsonSchema
            ? {
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: jsonSchema,
                },
              }
            : {}),
        }),
      2
    );
    const outText = Array.isArray((interaction as any)?.outputs)
      ? (interaction as any).outputs
          .filter((o: any) => o?.type === 'text' && typeof o?.text === 'string')
          .map((o: any) => o.text)
          .join('\n')
      : '';
    return outText;
  }

  if (cfg.providerKind === 'anthropic') {
    const userContent: any[] = images.map((img) => ({
      type: 'image',
      source: {
        type: 'base64',
        media_type: img.mimeType,
        data: img.data,
      },
    }));
    userContent.push({ type: 'text', text: prompt });

    const upstreamRes = await fetch(cfg.endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.likiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: cfg.modelName,
        max_tokens: 4096,
        system: systemInstruction,
        messages: [{ role: 'user', content: userContent }],
      }),
    });

    if (!upstreamRes.ok) {
      const errBodyText = await upstreamRes.text().catch(() => '');
      const errObj: any = new Error(errBodyText || `HTTP ${upstreamRes.status}`);
      errObj.status = upstreamRes.status;
      errObj.body = errBodyText;
      throw errObj;
    }

    const jsonData: any = await upstreamRes.json();
    const blocks = Array.isArray(jsonData?.content) ? jsonData.content : [];
    return blocks
      .filter((b: any) => b?.type === 'text' && typeof b?.text === 'string')
      .map((b: any) => b.text)
      .join('\n');
  }

  // OpenAI-compatible (OpenRouter, OpenAI, Groq, xAI, LIKI_BASE_URL)
  const userMsgContent: any =
    images.length === 0
      ? prompt
      : [
          ...images.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:${img.mimeType};base64,${img.data}` },
          })),
          { type: 'text', text: prompt },
        ];

  const upstreamHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${cfg.likiKey}`,
  };
  if (cfg.endpointUrl.includes('openrouter.ai')) {
    upstreamHeaders['HTTP-Referer'] =
      stripOptionalQuotes(process.env.APP_URL || '') || 'https://toanhocliki.app';
    upstreamHeaders['X-Title'] = 'Toan Hoc LIKI';
  }

  const doFetch = (targetModel: string, withJsonMode: boolean) =>
    fetch(cfg.endpointUrl, {
      method: 'POST',
      headers: upstreamHeaders,
      body: JSON.stringify({
        model: targetModel,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userMsgContent },
        ],
        stream: false,
        ...(withJsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
    });

  let upstreamRes = await doFetch(cfg.modelName, Boolean(jsonSchema));
  if (!upstreamRes.ok && jsonSchema && upstreamRes.status === 400) {
    await upstreamRes.text().catch(() => '');
    upstreamRes = await doFetch(cfg.modelName, false);
  }
  if (
    !upstreamRes.ok &&
    cfg.endpointUrl.includes('openrouter.ai') &&
    !cfg.customLikiModel &&
    cfg.modelName !== 'openrouter/free' &&
    (upstreamRes.status === 400 || upstreamRes.status === 402 || upstreamRes.status === 404 || upstreamRes.status === 403)
  ) {
    await upstreamRes.text().catch(() => '');
    const fallbackModels =
      images.length > 0
        ? ['google/gemma-3-27b-it:free', 'meta-llama/llama-3.2-11b-vision-instruct:free', 'openrouter/free']
        : ['openrouter/free'];
    for (const fbModel of fallbackModels) {
      upstreamRes = await doFetch(fbModel, false);
      if (upstreamRes.ok) break;
      await upstreamRes.text().catch(() => '');
    }
  }

  if (!upstreamRes.ok) {
    const errBodyText = await upstreamRes.text().catch(() => '');
    const errObj: any = new Error(errBodyText || `HTTP ${upstreamRes.status}`);
    errObj.status = upstreamRes.status;
    errObj.body = errBodyText;
    throw errObj;
  }

  const jsonData: any = await upstreamRes.json();
  const rawChoice = jsonData?.choices?.[0]?.message?.content;
  if (typeof rawChoice === 'string') return rawChoice;
  if (Array.isArray(rawChoice)) {
    return rawChoice
      .filter((p: any) => p?.type === 'text' && typeof p?.text === 'string')
      .map((p: any) => p.text)
      .join('');
  }
  return '';
}

function resolveRequestedExtractionEngine(
  aiProvider: any,
  hasAnyImage = false
): { engine: 'liki' | 'gemini' | null; preferLikiError: boolean } {
  const normalized = typeof aiProvider === 'string' ? aiProvider.trim().toLowerCase() : 'auto';
  const hasLiki = resolveLikiRuntimeConfig(hasAnyImage).configured;
  const hasGemini = Boolean(getActiveGeminiClient(false));

  if (normalized === 'liki') {
    return { engine: hasLiki ? 'liki' : null, preferLikiError: true };
  }
  if (normalized === 'gemini') {
    return { engine: hasGemini ? 'gemini' : null, preferLikiError: false };
  }
  // auto: ưu tiên AI LIKI làm mặc định, chỉ dự phòng sang Gemini khi chưa có khóa LIKI
  if (hasLiki) return { engine: 'liki', preferLikiError: true };
  if (hasGemini) return { engine: 'gemini', preferLikiError: false };
  return { engine: null, preferLikiError: true };
}

// API 3: AI PDF, WORD & LATEX EXAM PARSER (4 PHẦN CHUẨN BGD 2025 — HỖ TRỢ GEMINI & AI LIKI)
app.post('/api/gemini/parse-pdf', async (req, res) => {
  const { pdfText, pdfBase64, wordText, wordBase64, latexText, grade = 12, durationMinutes = 90, examTitle, aiProvider = 'auto' } = req.body || {};
  let extractedPdfText = pdfText || wordText || '';

  try {
    // 1a. Nếu có pdfBase64, làm sạch tiền tố và trích xuất text nhị phân trực tiếp bằng pdf-parse
    let cleanBase64 = '';
    if (pdfBase64) {
      try {
        cleanBase64 = String(pdfBase64).replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
        const pdfBuffer = Buffer.from(cleanBase64, 'base64');
        const { PDFParse } = await import('pdf-parse');
        const parser = new PDFParse({ data: pdfBuffer });
        const textResult = await parser.getText();
        if (textResult && textResult.text) {
          extractedPdfText = textResult.text.trim();
          console.log(`[PDF Parser] Đã trích xuất thành công ${extractedPdfText.length} ký tự từ file PDF.`);
        }
        await parser.destroy().catch(() => {});
      } catch (pdfErr: any) {
        console.warn('[PDF Parser] Lỗi khi trích xuất text từ PDF bằng PDFParse:', pdfErr?.message);
      }
    }

    // 1b. Nếu có wordBase64 nhưng chưa có wordText, trích xuất text bằng WordExtractor
    if (!extractedPdfText && wordBase64) {
      try {
        const cleanWordB64 = String(wordBase64).replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
        const wordBuffer = Buffer.from(cleanWordB64, 'base64');
        const wordMod: any = await import('word-extractor');
        const WordExtractorCtor = wordMod?.default || wordMod;
        const extractor = new WordExtractorCtor();
        const doc = await extractor.extract(wordBuffer);
        const wordBody = (doc.getBody?.() || '').trim();
        if (wordBody) {
          extractedPdfText = wordBody;
          console.log(`[Word Parser] Đã trích xuất thành công ${extractedPdfText.length} ký tự từ file Word.`);
        }
      } catch (wordErr: any) {
        console.warn('[Word Parser] Lỗi trích xuất text từ Word:', wordErr?.message);
      }
    }

    const rawContent = latexText || wordText || extractedPdfText || pdfText || '';
    const isLatexPayload = Boolean(latexText && String(latexText).trim().length > 0);
    // Nếu là mã LaTeX có cấu trúc chuẩn (\begin{ex}, \choice, \choiceTF, \shortans, \cau...), giải mã chuẩn xác ngay trên server
    if (
      isLatexPayload &&
      /\\begin\{(?:ex|bt|vd|cau|cauhoi|baitap|exercise|question|problem|quiz|tasks|listEX|enumerate|itemchoice)\}|\\choice|\\choiceTFt?|\\choicetf|\\shortans|\\dapso|\\loigiai|\\itemch|\\immini|\\(?:sub)?section\*?\{|\\cau(?![a-zA-Z])/i.test(
        String(latexText)
      )
    ) {
      const directLatexExam = parseExamFromLatexOrText(String(latexText), grade, durationMinutes, examTitle);
      if (directLatexExam && directLatexExam.questions && directLatexExam.questions.length > 0) {
        return res.json({ success: true, parsedExam: directLatexExam, source: 'latex_parser', textExtracted: false });
      }
    }

    // Chỉ chạy bộ lọc rác PDF/OCR cho tài liệu PDF/Word/ảnh scan, không làm biến dạng mã nguồn LaTeX thuần
    const cleanedContent = isLatexPayload
      ? String(latexText).normalize('NFC')
      : cleanPdfNoiseAndOcr(rawContent).cleanedText || rawContent;

    // Xác định engine AI (AI LIKI hoặc Gemini Vision)
    const { engine: selectedEngine } = resolveRequestedExtractionEngine(aiProvider, false);
    if (!selectedEngine) {
      console.warn('[AI PDF Parser] Không có API Key, sử dụng bộ giải mã LaTeX/PDF thông minh');
      const fallbackExam = parseExamFromLatexOrText(cleanedContent, grade, durationMinutes, examTitle);
      return res.json({ success: true, parsedExam: fallbackExam, source: 'latex_parser', textExtracted: Boolean(extractedPdfText) });
    }
    if (selectedEngine === 'liki') {
      const authed = await verifyLikiCaller(req, res);
      if (!authed) return;
    }
    const activeClient = selectedEngine === 'gemini' ? getActiveGeminiClient() : null;

    const systemPrompt = `Bạn là chuyên gia thẩm định và bóc tách đề thi Toán học THPT Việt Nam (Bộ Giáo dục & Đào tạo định dạng mới 2025).
Nhiệm vụ của bạn: Bóc tách TOÀN BỘ các câu hỏi từ đề thi được cung cấp thành định dạng JSON chuẩn hóa 3 phần.

HƯỚNG DẪN QUAN TRỌNG ĐỂ KHÔNG QUÉT SAI CÂU HỎI VÀ LỖI PHÔNG CHỮ:
1. ĐỌC THEO CỘT VĂN BẢN (TRÁNH TRỘN CÂU):
   - Đề thi Toán THPT thường in 2 CỘT trên mỗi trang. Bạn PHẢI đọc hết cột bên trái từ trên xuống dưới, sau đó mới đọc cột bên phải từ trên xuống dưới.
   - Tuyệt đối KHÔNG đọc ngang hàng làm trộn lẫn câu hỏi hoặc phương án giữa cột trái và cột phải.
2. CẤU TRÚC ĐỀ THI CHUẨN BGD (HỖ TRỢ ĐẾN 4 PHẦN):
   - PHẦN I ("part_1_mcq"): Trắc nghiệm 4 lựa chọn (A, B, C, D). Mỗi câu có mảng options gồm 4 phần tử với key: 'A', 'B', 'C', 'D' và text; correctAnswer là 'A', 'B', 'C' hoặc 'D'; points: 0.25.
   - PHẦN II ("part_2_true_false"): Trắc nghiệm Đúng/Sai. Mỗi câu có đúng 4 ý độc lập a, b, c, d. Trường "items" là mảng đúng 4 phần tử: subKey ('a', 'b', 'c', 'd'), text, và isCorrect: boolean (true = Đúng, false = Sai); points: 1.0.
     Lưu ý: Trong đề bài, Phần II thường được đánh số lại là Câu 1, Câu 2... Bạn PHẢI phân loại vào "part_2_true_false".
   - PHẦN III ("part_3_short_answer"): Trắc nghiệm trả lời ngắn (điền kết quả). KHÔNG có phương án A, B, C, D. Trường "correctAnswer" là số hoặc phân số rút gọn (ví dụ: "12", "-2.5", "3/4"); points: 0.5.
   - PHẦN IV ("part_4_essay", nếu đề có phần Tự luận): Câu hỏi tự luận trình bày lời giải chi tiết (chứng minh, giải phương trình, bài toán tổng hợp...). Dùng khi đề có mục "PHẦN IV" / "TỰ LUẬN" hoặc câu hỏi tự luận mở không phải điền số ngắn; trường "sampleAnswer" (hướng dẫn chấm/lời giải mẫu ngắn gọn) và "explanation"; points: 2.0.
3. BẢNG ĐÁP ÁN Ở CUỐI ĐỀ THI:
   - Nếu trong tài liệu có BẢNG ĐÁP ÁN hoặc LỜI GIẢI / HƯỚNG DẪN CHẤM ở cuối đề hoặc trang cuối, bạn BẮT BUỘC phải đối chiếu bảng đáp án này để gán chính xác correctAnswer cho Phần I, isCorrect cho từng ý a, b, c, d của Phần II, và đáp số cho Phần III.
   - Nếu không có bảng đáp án, bạn hãy giải toán chính xác để xác định đáp án đúng.
4. CÔNG THỨC TOÁN HỌC, PHÂN SỐ & BẢNG GIÁ TRỊ:
   - Mọi biểu thức toán, phân số, căn thức, tích phân, đồ thị hàm số phải được bọc trong cú pháp LaTeX chuẩn $...$ hoặc $$...$$ (ví dụ: $y = f(x)$, $\\int_0^1 x dx$, $\\frac{a}{b}$, $-\\frac{1}{2}$, $\\sqrt{x^2+1}$, $\\in$, $\\mathbb{R}$).
   - Khi đọc từ file PDF, LUÔN đối chiếu trực tiếp hình ảnh trang PDF để đọc đúng phân số xếp dọc (tử trên mẫu dưới -> $\\frac{tử}{mẫu}$, chú ý dấu âm trước dấu gạch phân số), không chép nhầm các dòng text PDF bị tách tử số/mẫu số rời rạc.
   - Nếu câu hỏi có BẢNG GIÁ TRỊ / BẢNG TẦN SỐ / BẢNG SỐ LIỆU / BẢNG PHÂN BỐ XÁC SUẤT: đọc chính xác từng ô theo đúng hàng và cột, trình bày rõ ràng bằng khối \\begin{tabular}{|c|c|...} hàng 1 cột 1 & hàng 1 cột 2 \\\\ hàng 2 cột 1 & hàng 2 cột 2 \\end{tabular} (mỗi công thức/số toán bọc $...$), không viết dồn các ô thành chuỗi lộn xộn.
   - Tất cả văn bản tiếng Việt phải dùng font Unicode UTF-8 chuẩn (dựng sẵn NFC), giữ nguyên dấu câu, không viết hoa/thường sai lệch, không dính chữ.
5. XỬ LÝ CÂU ĐẦU ĐỀ, TRÍCH DẪN NGUỒN VÀ DỮ KIỆN CHUNG:
   - Nếu câu hỏi có trích dẫn xuất xứ ở đầu (ví dụ: '[Chuyên Lam Sơn 2025]', '(Đề tham khảo BGD)', '\\textit{(Đề thi HSG)}'), hãy GIỮ NGUYÊN trích dẫn này ở đầu prompt dưới dạng '[Trích dẫn: ...]'.
   - Nếu có đoạn văn bản trích dẫn dữ kiện chung cho nhiều câu (ví dụ: 'Dựa vào thông tin sau để trả lời Câu 1 và Câu 2:', 'Dữ kiện chung cho các câu 4, 5:'), hãy gắn kèm dữ kiện này vào phần đầu prompt của TẤT CẢ các câu hỏi liên quan để câu hỏi có đầy đủ dữ kiện giải toán.
   - TUYỆT ĐỐI KHÔNG tạo câu hỏi giả mạo từ các câu hướng dẫn quy chế phần thi (ví dụ: 'Thí sinh trả lời từ câu 1 đến câu 12', 'Mỗi câu hỏi thí sinh chỉ chọn một phương án').
   - Lời giải (explanation) viết ngắn gọn 1-2 dòng xúc tích để đảm bảo phản hồi không bị quá tải.

Cấu trúc JSON đầu ra bắt buộc:
{
  "metadata": {
    "title": "${examTitle || 'Đề Thi Toán THPT Chuẩn BGD'}",
    "grade": ${JSON.stringify(grade)},
    "year": 2025,
    "durationMinutes": ${durationMinutes},
    "totalPoints": 10.0
  },
  "questions": [
    {
      "id": "q1",
      "part": "part_1_mcq",
      "questionNumber": 1,
      "prompt": "Lời dẫn câu hỏi có chứa công thức $...$",
      "options": [
        { "key": "A", "text": "Phương án A có công thức $...$" },
        { "key": "B", "text": "Phương án B có công thức $...$" },
        { "key": "C", "text": "Phương án C có công thức $...$" },
        { "key": "D", "text": "Phương án D có công thức $...$" }
      ],
      "correctAnswer": "A",
      "explanation": "Lời giải chi tiết ngắn gọn",
      "points": 0.25
    },
    {
      "id": "q2",
      "part": "part_2_true_false",
      "questionNumber": 2,
      "prompt": "Lời dẫn câu hỏi Đúng/Sai",
      "items": [
        { "subKey": "a", "text": "Ý a", "isCorrect": true },
        { "subKey": "b", "text": "Ý b", "isCorrect": false },
        { "subKey": "c", "text": "Ý c", "isCorrect": true },
        { "subKey": "d", "text": "Ý d", "isCorrect": false }
      ],
      "explanation": "Lời giải chi tiết",
      "points": 1.0
    },
    {
      "id": "q3",
      "part": "part_3_short_answer",
      "questionNumber": 3,
      "prompt": "Lời dẫn câu hỏi trả lời ngắn",
      "correctAnswer": "15",
      "explanation": "Lời giải chi tiết",
      "points": 0.5
    }
  ]
}
Trả về DUY NHẤT chuỗi JSON hợp lệ, không có văn bản giải thích nào ngoài JSON.`;

    let contentsPayload: any;

    if (cleanBase64) {
      const textInstruction = extractedPdfText && extractedPdfText.length > 20
        ? `${systemPrompt}\n\n[DỮ LIỆU BỔ TRỢ TỪ TỆP]: Dưới đây là chuỗi ký tự text trích xuất từ file PDF (hãy kết hợp đọc cùng các trang in PDF ở trên để nhận diện chính xác câu hỏi, công thức KaTeX và bảng đáp án):\n${extractedPdfText.slice(0, 45000)}`
        : systemPrompt;

      contentsPayload = {
        parts: [
          {
            inlineData: {
              mimeType: 'application/pdf',
              data: cleanBase64,
            },
          },
          {
            text: textInstruction,
          },
        ],
      };
    } else {
      contentsPayload = `${systemPrompt}\n\nNỘI DUNG ĐỀ THI / MÃ NGUỒN LATEX CỦA GIÁO VIÊN:\n${rawContent}`;
    }

    let rawText = '';
    if (selectedEngine === 'liki') {
      const likiUserPrompt = cleanBase64
        ? extractedPdfText && extractedPdfText.length > 20
          ? `${systemPrompt}\n\n[DỮ LIỆU BỔ TRỢ TỪ TỆP PDF]:\n${extractedPdfText.slice(0, 45000)}`
          : systemPrompt
        : `${systemPrompt}\n\nNỘI DUNG ĐỀ THI / MÃ NGUỒN LATEX CỦA GIÁO VIÊN:\n${rawContent}`;
      rawText = await callAiTextOrJsonWithEngine({
        engine: 'liki',
        prompt: likiUserPrompt,
        systemInstruction: 'Bạn là Trợ lý AI LIKI chuyên bóc tách đề thi THPT Việt Nam chuẩn BGD 2025 sang JSON.',
        pdfBase64: cleanBase64 || undefined,
      });
    } else if (activeClient) {
      const response = await activeClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: contentsPayload,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          responseMimeType: 'application/json',
        },
      });
      rawText = response.text || '';
    }

    const parsedExam = safeParseJsonWithLatex(rawText);

    if (parsedExam && Array.isArray(parsedExam.questions) && parsedExam.questions.length > 0) {
      const baseTs = Date.now();
      parsedExam.questions.forEach((q: any, idx: number) => {
        if (!q.id) q.id = `q_ai_${idx + 1}_${baseTs}`;
        q.questionNumber = idx + 1;

        if (q.part === 'part_1_mcq') {
          q.points = q.points || 0.25;
          const rawOpts = Array.isArray(q.options) ? q.options : [];
          const hasTextInOpts = rawOpts.some((o: any) => String(o?.text || '').trim().length > 0);
          let extractedFallback: ReturnType<typeof extractMcqOptionsFromText> | null = null;
          if (!hasTextInOpts && typeof q.prompt === 'string') {
            extractedFallback = extractMcqOptionsFromText(q.prompt);
            if (extractedFallback.options.length >= 2 && extractedFallback.prompt) {
              q.prompt = extractedFallback.prompt;
            }
          }
          q.prompt = cleanQuestionStemPrefix(String(q.prompt || '')) || `Chọn một phương án đúng nhất:`;
          q.options = (['A', 'B', 'C', 'D'] as const).map((k, optIdx) => {
            const matched =
              rawOpts.find((o: any) => String(o?.key || '').trim().toUpperCase().startsWith(k)) ||
              rawOpts[optIdx];
            const fb = extractedFallback?.options.find((o) => o.key === k);
            const rawOptText = String(matched?.text || fb?.text || '')
              .replace(/^(?:\(\s*[A-D]\s*\)|[A-D]\s*[\.\:\)])\s*/i, '')
              .trim();
            return {
              key: k,
              text: rawOptText,
              ...(matched?.latex ? { latex: matched.latex } : {}),
              ...(matched?.imageUrl ? { imageUrl: matched.imageUrl } : {}),
            };
          });
          const ansUpper = String(q.correctAnswer || extractedFallback?.inlineAnswer || 'A').trim().toUpperCase();
          q.correctAnswer = (['A', 'B', 'C', 'D'].includes(ansUpper) ? ansUpper : 'A') as 'A' | 'B' | 'C' | 'D';
        } else if (q.part === 'part_2_true_false') {
          q.points = q.points || 1.0;
          const rawItems = Array.isArray(q.items) ? q.items : [];
          const hasTextInItems = rawItems.some((it: any) => String(it?.text || '').trim().length > 0);
          let extractedTf: ReturnType<typeof extractTfStatementsFromText> | null = null;
          if (!hasTextInItems && typeof q.prompt === 'string') {
            extractedTf = extractTfStatementsFromText(q.prompt);
            if (extractedTf.items.length >= 2 && extractedTf.prompt) {
              q.prompt = extractedTf.prompt;
            }
          }
          q.prompt = cleanQuestionStemPrefix(String(q.prompt || '')) || `Xét tính đúng/sai của các mệnh đề sau:`;
          q.items = (['a', 'b', 'c', 'd'] as const).map((sk, itemIdx) => {
            const matched =
              rawItems.find((it: any) => String(it?.subKey || it?.key || '').trim().toLowerCase().startsWith(sk)) ||
              rawItems[itemIdx];
            const fb = extractedTf?.items.find((it) => it.subKey === sk);
            const rawItemText = String(matched?.text || fb?.text || '')
              .replace(/^(?:\(\s*[a-d]\s*\)|[a-d]\s*[\)\.\:])\s*/i, '')
              .trim();
            return {
              id: matched?.id || `tf_${sk}_${baseTs}_${idx}`,
              subKey: sk,
              text: rawItemText,
              isCorrect:
                typeof matched?.isCorrect === 'boolean'
                  ? matched.isCorrect
                  : typeof fb?.isCorrect === 'boolean'
                  ? fb.isCorrect
                  : sk === 'a' || sk === 'b',
              ...(matched?.latex ? { latex: matched.latex } : {}),
              ...(matched?.imageUrl ? { imageUrl: matched.imageUrl } : {}),
            };
          });
        } else if (q.part === 'part_4_essay') {
          q.part = 'part_4_essay';
          q.points = q.points || 2.0;
          q.prompt = cleanQuestionStemPrefix(String(q.prompt || '')) || `Trình bày lời giải chi tiết cho bài toán sau:`;
          q.sampleAnswer = String(q.sampleAnswer || q.explanation || '').trim();
        } else {
          q.part = 'part_3_short_answer';
          q.points = q.points || 0.5;
          q.prompt = cleanQuestionStemPrefix(String(q.prompt || '')) || `Điền đáp số của bài toán:`;
        }
      });

      const total = parsedExam.questions.reduce((sum: number, q: any) => sum + (q.points || 0), 0);
      parsedExam.metadata = {
        ...parsedExam.metadata,
        title: examTitle || parsedExam.metadata?.title || 'Đề Thi Toán THPT (Quét AI)',
        grade: normalizeServerExamGrade(grade),
        year: 2025,
        durationMinutes: Number(durationMinutes) || 90,
        totalPoints: Number(total.toFixed(2)),
      };

      return res.json({ success: true, parsedExam, source: selectedEngine === 'liki' ? 'liki' : 'gemini', textExtracted: Boolean(extractedPdfText) });
    }

    const fallbackExam = parseExamFromLatexOrText(rawContent || 'Đề Thi Toán THPT', grade, durationMinutes, examTitle);
    res.json({ success: true, parsedExam: fallbackExam, source: 'latex_parser', textExtracted: Boolean(extractedPdfText) });
  } catch (error: any) {
    console.warn('[Gemini PDF Parser] Model error or JSON parse issue, using intelligent LaTeX/PDF parser:', error?.message);
    const rawFallbackContent = latexText || extractedPdfText || pdfText || examTitle || 'Đề Thi Toán THPT';
    const fallbackExam = parseExamFromLatexOrText(rawFallbackContent, grade, durationMinutes, examTitle);
    res.json({
      success: true,
      parsedExam: fallbackExam,
      source: 'latex_parser',
      textExtracted: Boolean(extractedPdfText),
    });
  }
});

// API 3.5: AI VISION AUTO-CROP BOUNDING BOXES CHO TRANG PDF SCAN / ẢNH ĐỀ THI
app.post('/api/gemini/auto-crop-page', async (req, res) => {
  const {
    pageImageBase64,
    pageNumber = 1,
    totalPages = 1,
    currentPartHint = 'part_1_mcq',
    extractedPageText = '',
    pageTextHints = '',
    trailingQuestionSummary = '',
    cropMode = 'extract_text',
    aiProvider = 'auto',
  } = req.body || {};
  const isImageCropOnly = cropMode === 'image_crop';

  if (!pageImageBase64 || typeof pageImageBase64 !== 'string') {
    return res.status(400).json({
      success: false,
      code: 'EMPTY_INPUT',
      error: 'Thiếu ảnh trang đề thi để nhận diện khung câu hỏi.',
    });
  }

  let { engine: selectedEngine, preferLikiError } = resolveRequestedExtractionEngine(aiProvider, true);
  if (!selectedEngine) {
    const errInfo = classifyGeminiError(new Error('MISSING_API_KEY'), preferLikiError);
    return res.status(errInfo.status).json({
      success: false,
      code: errInfo.code,
      error: errInfo.message,
    });
  }
  if (selectedEngine === 'liki') {
    const authed = await verifyLikiCaller(req, res);
    if (!authed) return;
  }
  const activeClient = selectedEngine === 'gemini' ? getActiveGeminiClient() : null;

  try {
    const imgPart = buildInlinePartFromDataUrl(pageImageBase64);
    if (!imgPart) {
      return res.status(400).json({ success: false, code: 'INVALID_IMAGE', error: 'Dữ liệu ảnh trang không hợp lệ.' });
    }

    const normalizedHints = typeof pageTextHints === 'string' ? pageTextHints.trim().slice(0, 6000) : '';
    const normalizedPageText = typeof extractedPageText === 'string' ? extractedPageText.trim().slice(0, 6500) : '';
    const trailingNote =
      typeof trailingQuestionSummary === 'string' && trailingQuestionSummary.trim()
        ? `\n- Câu cuối cùng ở trang trước (${trailingQuestionSummary.trim().slice(0, 260)}) có thể còn thiếu đáp án/hình vẽ tràn sang đầu trang này: hãy kiểm tra kỹ phần đỉnh trang trước câu hỏi đầu tiên.`
        : '';

    const textHintBlock = normalizedHints
      ? `\n\nNEO TỌA ĐỘ VĂN BẢN TỪ PDF [y=top..bot, x=left..right] (thang 0..1000, dùng để đối chiếu chính xác ranh giới Câu, PHẦN, Lời giải và phương án A-D vs a-d):\n${normalizedHints}`
      : normalizedPageText
      ? `\n\nVĂN BẢN THAM CHIẾU TỪ TRANG NÀY (đối chiếu cùng ảnh để đọc chính xác tiêu đề PHẦN I/II/III, số Câu và đáp án):\n${normalizedPageText}`
      : '';

    const prompt = `Bạn là chuyên gia Computer Vision & Phân tích cấu trúc đề thi THPT Việt Nam (đặc biệt định dạng BGD 2025 gồm 3 phần: Trắc nghiệm A/B/C/D, Đúng/Sai a/b/c/d, và Trả lời ngắn).
Đang phân tích TRANG ${pageNumber}/${totalPages} (Phần đang tiếp nối từ trang trước: "${currentPartHint}").${trailingNote}

QUY TẮC ĐỊNH VỊ BOUNDING BOX [ymin, xmin, ymax, xmax] (số nguyên 0..1000 theo chiều cao & chiều rộng ảnh):
1. ĐỘ CHÍNH XÁC RANH GIỚI CÂU HỎI (KHÔNG CẮT LẸM CHỮ HAY HÌNH, KHÔNG DÍNH CÂU TRƯỚC/CÂU SAU):
   - Mỗi hộp phải ôm trọn từ mép trên chữ "Câu X." (hoặc dòng đầu tiên/công thức phân số cao nhất của câu) đến hết dòng cuối cùng (bao gồm ĐẦY ĐỦ toàn bộ 4 đáp án A, B, C, D / 4 ý a, b, c, d / bảng biến thiên / đồ thị / hình vẽ minh họa nằm bên dưới hoặc bên cạnh câu đó).
   - TUYỆT ĐỐI KHÔNG đặt ymin cao lên trên khiến khung nuốt phần đáp án D hoặc dòng cuối của "Câu X-1." đứng ngay bên trên; và TUYỆT ĐỐI KHÔNG kéo ymax xuống chạm vào "Câu X+1.", "PHẦN ...", "Lời giải:" hoặc "--- HẾT ---" bên dưới! Hãy đối chiếu trực tiếp cặp số [y=top..bot] trong neo tọa độ để căn đúng ymin ngay phía trên "Câu X." và ymax ngay dưới dòng đáp án/hình cuối cùng của "Câu X.".
   - Đặt ymin/ymax nằm ở KHE TRẮNG SẠCH ngay trước và ngay sau câu hỏi; tuyệt đối không cắt xuyên qua mũ số, dấu tích phân, dấu tiếng Việt hay đường viền hình vẽ.
   - CẤM TUYỆT ĐỐI CẮT NHẦM TIÊU ĐỀ / ĐỀ MỤC / QUY CHẾ (KHÔNG đưa vào mảng "questions" và KHÔNG gộp phần đầu này vào ymin của Câu 1):
     * Khối tiêu đề đầu trang 1: SỞ GIÁO DỤC / TRƯỜNG THPT / ĐỀ THI THỬ / KỲ THI / MÔN TOÁN / Thời gian làm bài / Họ và tên / Số báo danh / Mã đề / đường kẻ ngang phân cách tiêu đề.
     * Khối tiêu đề từng phần & dòng hướng dẫn: "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn", "PHẦN II. Câu trắc nghiệm đúng sai", "PHẦN III. Câu trắc nghiệm trả lời ngắn", "Thí sinh trả lời từ câu...", "Mỗi câu hỏi thí sinh chỉ chọn một phương án", "Trong mỗi ý a), b), c), d)...", số trang, tiêu đề lặp đầu trang, dòng "--- HẾT ---".
     * Mép trên (ymin) của câu đầu tiên ngay dưới tiêu đề đề thi hoặc tiêu đề PHẦN I/II/III PHẢI bắt đầu ngay phía trên dòng "Câu X.", tuyệt đối KHÔNG bao trùm tiêu đề PHẦN hoặc tiêu đề đề thi phía trên nó!
     * Chỉ xuất câu hỏi thực sự (isValidQuestion = true). Nếu một khung chỉ là tiêu đề/đề mục thì KHÔNG trả về khung đó.
   - Nếu ngay dưới một câu có khối "Lời giải:" / "Hướng dẫn giải:" / "Giải:" / "HDG:": dừng ymax NGAY TRƯỚC dòng lời giải đó (không đưa lời giải vào ảnh đề của học sinh) và tóm tắt lời giải vào trường "explanation".

2. BỐ CỤC CỘT & THỨ TỰ ĐỌC CHUẨN:
   - Nếu trang chia 2 cột: đọc HẾT CỘT TRÁI từ trên xuống dưới trước, sau đó mới đến CỘT PHẢI từ trên xuống dưới. Đảm bảo xmax cột trái KHÔNG lấn sang chữ ở cột phải và ngược lại.
   - Nếu trang có BỐ CỤC HỖN HỢP (ví dụ nửa trên 2 cột Phần I, nửa dưới 1 cột Phần II/III rộng ngang trang): dùng layout = "mixed", chia theo từng vùng dọc (hết vùng trên mới tới vùng dưới), giữ đúng xmin/xmax thực tế của từng câu.
   - KHÔNG NHẦM 4 ĐÁP ÁN XẾP NGANG (A.. B.. / C.. D..) THÀNH 2 CỘT CÂU HỎI: nếu đề bài câu hỏi chạy ngang toàn trang thì đó là 1 CỘT (xmin..xmax ôm trọn bề ngang câu).
   - Nếu một câu bắt đầu ở cuối CỘT TRÁI và phần đáp án/hình vẽ tràn lên đầu CỘT PHẢI cùng trang: đặt phần đầu ở [ymin,xmin,ymax,xmax] và phần tràn ở "secondaryBox".

3. DỮ KIỆN CHUNG CHO NHIỀU CÂU (SHARED CONTEXT):
   - Nếu trên trang có đoạn ngữ liệu/bảng số liệu/biểu đồ dùng chung (ví dụ: "Dựa vào thông tin sau để trả lời Câu 1 và Câu 2...", "Thông tin chung cho các câu 4, 5:"): đưa tọa độ khung dữ kiện chung đó vào "sharedContexts" kèm danh sách số câu áp dụng "targetQuestions", KHÔNG biến nó thành một câu hỏi riêng.

4. KIỂM TRA HÌNH THỨC ĐÁP ÁN ("optionStyle") TRƯỚC KHI PHÂN LOẠI "part":
   - Hãy nhìn trực tiếp vào phần phương án ở bên dưới câu hỏi để chọn đúng "optionStyle" và "part":
     * Nếu có các nhãn chữ IN HOA A., B., C., D. (hoặc A) B) C) D) hoặc (A)(B)(C)(D)) -> optionStyle = "abcd_uppercase", part = "part_1_mcq".
     * Nếu có các mệnh đề con chữ THƯỜNG a), b), c), d) (hoặc a. b. c. d. hoặc bảng chọn Đúng - Sai) hoặc thuộc PHẦN II -> optionStyle = "abcd_lowercase_tf", part = "part_2_true_false". (Lưu ý: Phần II thường đánh số lại từ "Câu 1.", phải phân loại là "part_2_true_false", tuyệt đối không nhầm sang "part_1_mcq").
     * Nếu KHÔNG có phương án A-D và KHÔNG có ý a-d (chỉ có đề bài yêu cầu tính kết quả/điền số/làm tròn hoặc thuộc PHẦN III) -> optionStyle = "short_answer_no_options", part = "part_3_short_answer". (Lưu ý: Phần III thường đánh số lại từ "Câu 1.", phải phân loại là "part_3_short_answer").
      * Nếu thuộc PHẦN IV / TỰ LUẬN hoặc là câu hỏi tự luận mở (chứng minh, giải phương trình, bài toán tổng hợp trình bày lời giải chi tiết, không phải điền số ngắn 4 ký tự) -> optionStyle = "essay_open", part = "part_4_essay".
   - Cập nhật "sectionPartHint" theo phần đang hoạt động ở CUỐI trang.
   - Nếu trong câu có đáp án được tô đỏ, gạch chân, khoanh tròn, bôi đậm hoặc ghi "Chọn B" / "Đáp án: 12": ghi vào "correctAnswer" ("A"/"B"/"C"/"D", "Đ,S,Đ,S" cho Đúng/Sai, hoặc số/phân số cho Trả lời ngắn). Nếu không thấy dấu hiệu đáp án in sẵn, để "".
   - Trong "shortSummary": chép ngắn gọn dòng đầu của câu (gồm chữ "Câu X.") + các ký hiệu phương án nhìn thấy (ví dụ: "Câu 3. Tìm tập xác định... A. B. C. D." hoặc "Câu 1. Cho hàm số... a) b) c) d)" hoặc "Câu 2. Tính tổng... (trả lời ngắn)").

${
  isImageCropOnly
    ? `5. CHẾ ĐỘ CẮT ẢNH CÂU HỎI (KHÔNG TRÍCH XUẤT CHỮ DÀI):
   - Hệ thống đang ở chế độ cắt ảnh nguyên câu hỏi như ban đầu. Tập trung tối đa vào ĐỘ CHÍNH XÁC của khung [ymin, xmin, ymax, xmax] (và secondaryBox nếu tràn cột), optionStyle, part, correctAnswer và answerKeyEntries.
   - Đặt promptText = "", mcqOptions = [], tfStatements = [], hasIllustration = false để tăng tốc độ xử lý.`
    : `5. TRÍCH XUẤT NỘI DUNG CÂU HỎI, ĐÁP ÁN A/B/C/D VÀ MỆNH ĐỀ a/b/c/d BẰNG CHỮ & LATEX:
   - Hệ thống sẽ nhập câu hỏi dưới dạng CHỮ + CÔNG THỨC LATEX để học sinh làm bài sắc nét (không hiển thị ảnh chụp toàn bộ chữ đề bài nếu không có hình). Vì vậy hãy đọc ĐẦY ĐỦ và CHÍNH XÁC từng ký tự, dấu, số, biến và công thức dựa trực tiếp vào ẢNH TRANG ĐỀ:
   - QUY TẮC ĐỌC PHÂN SỐ & BIỂU THỨC: Lớp text PDF tham chiếu thường tách rời tử số lên trên và mẫu số xuống dưới; do đó TUYỆT ĐỐI KHÔNG chép mù theo thứ tự dòng của văn bản tham chiếu đối với công thức toán. Hãy nhìn trực tiếp ảnh trang đề để viết đúng phân số xếp dọc dạng $\\frac{tử}{mẫu}$ (kể cả phân số phức tạp, dấu âm đứng trước gạch ngang $-\\frac{...}{...}$, số mũ trên phân số, cận tích phân $\\int_a^b$). Nhớ escape đầy đủ dấu backslash \\ trong JSON.
   - QUY TẮC ĐỌC BẢNG GIÁ TRỊ / BẢNG SỐ LIỆU / BẢNG THỐNG KÊ: Nếu câu hỏi có bảng giá trị, bảng tần số ghép nhóm, bảng phân bố xác suất, bảng biến thiên hoặc bảng xét dấu, PHẢI đọc thẳng hàng theo đúng từng cột (giá trị hàng trên tương ứng giá trị hàng dưới) và trình bày trong "promptText" bằng định dạng \\begin{tabular}{|c|c|...} cột1 & cột2 \\\\ ... \\end{tabular} (với biểu thức toán bọc $...$), tuyệt đối không gộp phẳng các số rời rạc mất cột.
   - "promptText": Chép đầy đủ lời dẫn/đề bài của câu hỏi bằng tiếng Việt UTF-8 chuẩn + công thức toán học bọc trong $...$. KHÔNG lặp lại chữ "Câu X." ở đầu và KHÔNG đưa các đáp án A/B/C/D hay mệnh đề a/b/c/d vào "promptText".
   - "mcqOptions": Nếu câu hỏi thuộc part_1_mcq (optionStyle = "abcd_uppercase"), BẮT BUỘC trích xuất ĐẦY ĐỦ 4 phần tử { key: "A"|"B"|"C"|"D", text: "..." } chứa nội dung từng phương án (công thức phân số/căn thức bọc trong $...$, KHÔNG kèm nhãn A., B., C., D. ở đầu text). Nếu một phương án chỉ là hình vẽ/đồ thị không có chữ, ghi ngắn gọn "[Hình vẽ phương án A]". Nếu không phải câu trắc nghiệm A-D thì để mảng rỗng [].
   - "tfStatements": Nếu câu hỏi thuộc part_2_true_false (optionStyle = "abcd_lowercase_tf"), BẮT BUỘC trích xuất ĐẦY ĐỦ 4 phần tử { subKey: "a"|"b"|"c"|"d", text: "...", isCorrect: boolean } chứa nội dung từng mệnh đề đúng/sai (công thức bọc trong $...$, KHÔNG kèm nhãn a), b), c), d) ở đầu text; xác định isCorrect dựa vào dấu hiệu đáp án trên ảnh hoặc giải toán chính xác). Nếu không phải câu Đúng/Sai thì để mảng rỗng [].

6. PHÁT HIỆN HÌNH MINH HỌA & CHỈ CẮT RIÊNG PHẦN HÌNH ("hasIllustration" & "figureBox"):
   - "hasIllustration": Đặt true KHI câu hỏi có hình vẽ hình học, đồ thị hàm số, BẢNG BIẾN THIÊN, BẢNG XÉT DẤU, BẢNG GIÁ TRỊ, BẢNG TẦN SỐ / BẢNG SỐ LIỆU THỐNG KÊ / BẢNG XÁC SUẤT, biểu đồ, ảnh sơ đồ/thí nghiệm hoặc các phương án A/B/C/D là 4 hình vẽ/đồ thị. Nếu câu hỏi CHỈ là chữ viết và công thức toán học (kể cả phân số, căn thức, tích phân, hệ phương trình) -> đặt hasIllustration = false.
   - "figureBox": Khi hasIllustration = true, xác định tọa độ CHẶT CHẼ [ymin, xmin, ymax, xmax] (0..1000) ôm CHỈ RIÊNG PHẦN HÌNH VẼ / ĐỒ THỊ / BẢNG BIẾN THIÊN / BẢNG GIÁ TRỊ / BIỂU ĐỒ minh họa trong câu đó (bao gồm trọn vẹn đường viền bảng và tất cả chữ/số nằm bên trong bảng; KHÔNG bao gồm đoạn chữ lời dẫn "Câu X. ..." hay các đáp án chữ đứng tách rời phía trên/dưới). Nếu 4 phương án A, B, C, D là 4 hình đồ thị, figureBox ôm trọn khối hình vẽ đó.
   - Với "sharedContexts": nếu ngữ liệu chung có hình vẽ/biểu đồ/bảng số liệu thì đặt hasIllustration = true (kèm figureBox ôm trọn bảng/biểu đồ và chép chữ vào "summary"); nếu ngữ liệu chung chỉ là đoạn văn bản thì đặt hasIllustration = false và chép toàn bộ nội dung văn bản vào "summary".`
}

7. TRÀN TRANG & BẢNG ĐÁP ÁN:
   - Nếu đầu trang có phần tiếp nối của câu cuối trang trước (trước khi tới Câu đầu tiên của trang này): đặt hasTopContinuation = true, continuationBox = { ymin, xmin, ymax, xmax }, và KHÔNG đưa vùng continuationBox này vào "questions".
   - Nếu trang chứa BẢNG ĐÁP ÁN / HƯỚNG DẪN CHẤM: trích xuất toàn bộ các đáp án vào mảng "answerKeyEntries" (theo từng phần part_1_mcq, part_2_true_false, part_3_short_answer) VÀ chuỗi "rawAnswerKeyText". Đặc biệt với bảng Đúng/Sai kiểu lưới 2 chiều (cột là số Câu 1, 2, 3, 4; hàng là a, b, c, d), PHẢI ĐỌC DỌC THEO TỪNG CỘT CÂU HỎI để điền đúng 4 giá trị [a, b, c, d] vào "tfAnswers", tuyệt đối không đọc nhầm ngang hàng a thành 1 câu. Nếu cả trang chỉ là bảng đáp án thì đặt isAnswerKeyPage = true và questions = [].${textHintBlock}`;

    const boxSchema = {
      type: Type.OBJECT,
      properties: {
        ymin: { type: Type.INTEGER },
        xmin: { type: Type.INTEGER },
        ymax: { type: Type.INTEGER },
        xmax: { type: Type.INTEGER },
      },
      required: ['ymin', 'xmin', 'ymax', 'xmax'],
    };

    const autoCropBoxSchemaJson = {
      type: 'object',
      properties: {
        ymin: { type: 'integer' },
        xmin: { type: 'integer' },
        ymax: { type: 'integer' },
        xmax: { type: 'integer' },
      },
      required: ['ymin', 'xmin', 'ymax', 'xmax'],
    };
    const autoCropSchemaJson = {
      type: 'object',
      properties: {
        isAnswerKeyPage: { type: 'boolean' },
        rawAnswerKeyText: { type: 'string' },
        answerKeyEntries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              part: { type: 'string', enum: ['part_1_mcq', 'part_2_true_false', 'part_3_short_answer'] },
              questionNumber: { type: 'integer' },
              mcqAnswer: { type: 'string' },
              tfAnswers: { type: 'array', items: { type: 'boolean' } },
              shortAnswer: { type: 'string' },
            },
            required: ['part', 'questionNumber'],
          },
        },
        layout: { type: 'string', enum: ['single_column', 'two_column', 'mixed'] },
        sectionPartHint: { type: 'string', enum: ['part_1_mcq', 'part_2_true_false', 'part_3_short_answer', 'part_4_essay'] },
        hasTopContinuation: { type: 'boolean' },
        continuationBox: autoCropBoxSchemaJson,
        sharedContexts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              ymin: { type: 'integer' },
              xmin: { type: 'integer' },
              ymax: { type: 'integer' },
              xmax: { type: 'integer' },
              hasIllustration: { type: 'boolean' },
              figureBox: autoCropBoxSchemaJson,
              targetQuestions: { type: 'array', items: { type: 'integer' } },
              summary: { type: 'string' },
            },
            required: ['ymin', 'xmin', 'ymax', 'xmax'],
          },
        },
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              questionNumber: { type: 'integer' },
              isValidQuestion: { type: 'boolean' },
              optionStyle: {
                type: 'string',
                enum: ['abcd_uppercase', 'abcd_lowercase_tf', 'short_answer_no_options', 'essay_open'],
              },
              part: {
                type: 'string',
                enum: ['part_1_mcq', 'part_2_true_false', 'part_3_short_answer', 'part_4_essay'],
              },
              ymin: { type: 'integer' },
              xmin: { type: 'integer' },
              ymax: { type: 'integer' },
              xmax: { type: 'integer' },
              secondaryBox: autoCropBoxSchemaJson,
              hasIllustration: { type: 'boolean' },
              figureBox: autoCropBoxSchemaJson,
              correctAnswer: { type: 'string' },
              explanation: { type: 'string' },
              shortSummary: { type: 'string' },
              promptText: { type: 'string' },
              mcqOptions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    key: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
                    text: { type: 'string' },
                  },
                  required: ['key', 'text'],
                },
              },
              tfStatements: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    subKey: { type: 'string', enum: ['a', 'b', 'c', 'd'] },
                    text: { type: 'string' },
                    isCorrect: { type: 'boolean' },
                  },
                  required: ['subKey', 'text'],
                },
              },
            },
            required: ['questionNumber', 'isValidQuestion', 'optionStyle', 'part', 'ymin', 'xmin', 'ymax', 'xmax'],
          },
        },
      },
      required: ['isAnswerKeyPage', 'layout', 'hasTopContinuation', 'questions'],
    };

    let rawAiText = '';
    if (selectedEngine === 'liki') {
      const likiImg = {
        mimeType: imgPart.inlineData.mimeType || 'image/jpeg',
        data: imgPart.inlineData.data,
      };
      rawAiText = await callAiTextOrJsonWithEngine({
        engine: 'liki',
        prompt: `${prompt}\n\nYÊU CẦU ĐẦU RA JSON: Trả về DUY NHẤT JSON object khớp cấu trúc { "isAnswerKeyPage", "rawAnswerKeyText", "answerKeyEntries", "layout", "sectionPartHint", "hasTopContinuation", "continuationBox", "sharedContexts", "questions": [{ "questionNumber", "isValidQuestion", "optionStyle", "part", "ymin", "xmin", "ymax", "xmax", "secondaryBox", "hasIllustration", "figureBox", "correctAnswer", "explanation", "shortSummary", "promptText", "mcqOptions", "tfStatements" }] }.`,
        systemInstruction: 'Bạn là Trợ lý AI LIKI Vision chuyên nhận diện khung cắt và trích xuất câu hỏi đề thi THPT Việt Nam thành JSON chuẩn.',
        images: [likiImg],
        jsonSchema: autoCropSchemaJson,
      });
    } else {
      const response = await callWithTransientRetry(
        () =>
          activeClient!.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts: [imgPart, { text: prompt }] },
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  isAnswerKeyPage: { type: Type.BOOLEAN },
                  rawAnswerKeyText: { type: Type.STRING },
                  answerKeyEntries: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        part: {
                          type: Type.STRING,
                          enum: ['part_1_mcq', 'part_2_true_false', 'part_3_short_answer'],
                        },
                        questionNumber: { type: Type.INTEGER },
                        mcqAnswer: { type: Type.STRING },
                        tfAnswers: {
                          type: Type.ARRAY,
                          items: { type: Type.BOOLEAN },
                        },
                        shortAnswer: { type: Type.STRING },
                      },
                      required: ['part', 'questionNumber'],
                    },
                  },
                  layout: { type: Type.STRING, enum: ['single_column', 'two_column', 'mixed'] },
                  sectionPartHint: {
                    type: Type.STRING,
                    enum: ['part_1_mcq', 'part_2_true_false', 'part_3_short_answer', 'part_4_essay'],
                  },
                  hasTopContinuation: { type: Type.BOOLEAN },
                  continuationBox: boxSchema,
                  sharedContexts: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        ymin: { type: Type.INTEGER },
                        xmin: { type: Type.INTEGER },
                        ymax: { type: Type.INTEGER },
                        xmax: { type: Type.INTEGER },
                        hasIllustration: { type: Type.BOOLEAN },
                        figureBox: boxSchema,
                        targetQuestions: {
                          type: Type.ARRAY,
                          items: { type: Type.INTEGER },
                        },
                        summary: { type: Type.STRING },
                      },
                      required: ['ymin', 'xmin', 'ymax', 'xmax'],
                    },
                  },
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        questionNumber: { type: Type.INTEGER },
                        isValidQuestion: { type: Type.BOOLEAN },
                        optionStyle: {
                          type: Type.STRING,
                          enum: ['abcd_uppercase', 'abcd_lowercase_tf', 'short_answer_no_options', 'essay_open'],
                        },
                        part: {
                          type: Type.STRING,
                          enum: ['part_1_mcq', 'part_2_true_false', 'part_3_short_answer', 'part_4_essay'],
                        },
                        ymin: { type: Type.INTEGER },
                        xmin: { type: Type.INTEGER },
                        ymax: { type: Type.INTEGER },
                        xmax: { type: Type.INTEGER },
                        secondaryBox: boxSchema,
                        hasIllustration: { type: Type.BOOLEAN },
                        figureBox: boxSchema,
                        correctAnswer: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                        shortSummary: { type: Type.STRING },
                        promptText: { type: Type.STRING },
                        mcqOptions: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              key: { type: Type.STRING, enum: ['A', 'B', 'C', 'D'] },
                              text: { type: Type.STRING },
                            },
                            required: ['key', 'text'],
                          },
                        },
                        tfStatements: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              subKey: { type: Type.STRING, enum: ['a', 'b', 'c', 'd'] },
                              text: { type: Type.STRING },
                              isCorrect: { type: Type.BOOLEAN },
                            },
                            required: ['subKey', 'text'],
                          },
                        },
                      },
                      required: ['questionNumber', 'isValidQuestion', 'optionStyle', 'part', 'ymin', 'xmin', 'ymax', 'xmax'],
                    },
                  },
                },
                required: ['isAnswerKeyPage', 'layout', 'hasTopContinuation', 'questions'],
              },
            },
          }),
        2
      );
      rawAiText = response.text || '';
    }

    const parsed = safeParseObjectJsonWithLatex(rawAiText);
    if (!parsed) {
      throw new Error('Không thể phân tích tọa độ câu hỏi từ phản hồi AI.');
    }

    return res.json({
      success: true,
      engineUsed: selectedEngine,
      pageNumber,
      result: {
        isAnswerKeyPage: Boolean(parsed.isAnswerKeyPage),
        rawAnswerKeyText: String(parsed.rawAnswerKeyText || ''),
        answerKeyEntries: Array.isArray(parsed.answerKeyEntries) ? parsed.answerKeyEntries : [],
        layout:
          parsed.layout === 'two_column' || parsed.layout === 'mixed' ? parsed.layout : 'single_column',
        sectionPartHint:
          parsed.sectionPartHint === 'part_2_true_false' ||
          parsed.sectionPartHint === 'part_3_short_answer' ||
          parsed.sectionPartHint === 'part_4_essay'
            ? parsed.sectionPartHint
            : 'part_1_mcq',
        hasTopContinuation: Boolean(parsed.hasTopContinuation),
        continuationBox: parsed.continuationBox || null,
        sharedContexts: Array.isArray(parsed.sharedContexts) ? parsed.sharedContexts : [],
        questions: Array.isArray(parsed.questions) ? parsed.questions : [],
      },
    });
  } catch (error: any) {
    const errInfo = classifyGeminiError(error, aiProvider === 'liki');
    console.warn('[AutoCrop Vision] Error:', errInfo.code, error?.message);
    return res.status(errInfo.status).json({
      success: false,
      code: errInfo.code,
      error: errInfo.message,
    });
  }
});

// API 3.6: AI NHẬN DIỆN BẢNG ĐÁP ÁN & LỜI GIẢI CHI TIẾT (TỪ ẢNH, VÙNG KHOANH, PDF, WORD HOẶC VĂN BẢN)
app.post('/api/gemini/extract-answer-keys', async (req, res) => {
  const {
    rawText = '',
    imagesBase64 = [],
    pdfBase64 = '',
    wordBase64 = '',
    questionsSummary = [],
    aiProvider = 'auto',
  } = req.body || {};

  const imageList = Array.isArray(imagesBase64)
    ? imagesBase64.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 12)
    : [];

  let combinedText = typeof rawText === 'string' ? rawText.trim() : '';
  let cleanPdfB64 = '';

  if (pdfBase64 && typeof pdfBase64 === 'string') {
    cleanPdfB64 = pdfBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    if (!combinedText && cleanPdfB64) {
      try {
        const pdfBuffer = Buffer.from(cleanPdfB64, 'base64');
        const { PDFParse } = await import('pdf-parse');
        const parser = new PDFParse({ data: pdfBuffer });
        const textResult = await parser.getText();
        if (textResult?.text) {
          combinedText = textResult.text.trim();
        }
        await parser.destroy().catch(() => {});
      } catch (err: any) {
        console.warn('[AnswerKeys PDFParse] Lỗi đọc text PDF:', err?.message);
      }
    }
  }

  if (!combinedText && wordBase64 && typeof wordBase64 === 'string') {
    try {
      const cleanWordB64 = wordBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      const wordBuffer = Buffer.from(cleanWordB64, 'base64');
      const prefix = wordBuffer.subarray(0, 512).toString('utf8').trimStart();

      if (wordBuffer.length >= 2 && wordBuffer[0] === 0x50 && wordBuffer[1] === 0x4b) {
        const mammothMod: any = await import('mammoth');
        const resDocx = await (mammothMod.extractRawText || mammothMod.default?.extractRawText)({
          buffer: wordBuffer,
        });
        if (resDocx?.value?.trim()) {
          combinedText = resDocx.value.trim();
        }
      } else if (/^\{\\rtf/i.test(prefix)) {
        const rawRtf = wordBuffer.toString('utf8');
        combinedText = rawRtf
          .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|\*\\[^}]+)[\s\S]*?\}/gi, ' ')
          .replace(/\\(?:par|line|row)\b\s?/gi, '\n')
          .replace(/\\(?:tab|cell)\b\s?/gi, ' | ')
          .replace(/\\[a-z]+-?\d*\s?/gi, '')
          .replace(/[{}]/g, '')
          .replace(/[ \t]+/g, ' ')
          .trim();
      } else if (/^(?:<!doctype|<html|<table|mime-version:)/i.test(prefix)) {
        combinedText = wordBuffer
          .toString('utf8')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<\/(?:tr|p|div|li|h[1-6])>/gi, '\n')
          .replace(/<\/(?:td|th)>/gi, ' | ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/gi, ' ')
          .replace(/[ \t]+/g, ' ')
          .trim();
      } else {
        const wordMod: any = await import('word-extractor');
        const WordExtractorCtor = wordMod?.default || wordMod;
        const extractor = new WordExtractorCtor();
        const doc = await extractor.extract(wordBuffer);
        const bodyText = (doc.getBody?.() || '').trim();
        if (bodyText) {
          combinedText = bodyText;
        }
      }
    } catch (err: any) {
      console.warn('[AnswerKeys WordExtractor] Lỗi đọc text Word:', err?.message);
    }
  }

  if (!combinedText && imageList.length === 0 && !cleanPdfB64) {
    return res.status(400).json({
      success: false,
      code: 'EMPTY_INPUT',
      error: 'Vui lòng cung cấp ảnh, vùng khoanh, file đáp án hoặc đoạn văn bản chứa đáp án.',
    });
  }

  const { engine: selectedEngine, preferLikiError } = resolveRequestedExtractionEngine(aiProvider, imageList.length > 0);
  if (!selectedEngine) {
    const errInfo = classifyGeminiError(new Error('MISSING_API_KEY'), preferLikiError);
    return res.status(errInfo.status).json({
      success: false,
      code: errInfo.code,
      error: errInfo.message,
    });
  }
  if (selectedEngine === 'liki') {
    const authed = await verifyLikiCaller(req, res);
    if (!authed) return;
  }
  const activeClient = selectedEngine === 'gemini' ? getActiveGeminiClient() : null;

  try {
    const summaryArr = Array.isArray(questionsSummary) ? questionsSummary.slice(0, 120) : [];
    const p1Total = summaryArr.filter((q: any) => q?.part === 'part_1_mcq').length;
    const p2Total = summaryArr.filter((q: any) => q?.part === 'part_2_true_false').length;
    const p3Total = summaryArr.filter((q: any) => q?.part === 'part_3_short_answer').length;

    const structureHint =
      summaryArr.length > 0
        ? `\nCẤU TRÚC ĐỀ THI ĐANG MỞ CỦA GIÁO VIÊN (${summaryArr.length} câu):
- Phần I (Trắc nghiệm 4 lựa chọn A/B/C/D): ${p1Total} câu.
- Phần II (Đúng/Sai 4 ý a, b, c, d): ${p2Total} câu.
- Phần III (Trả lời ngắn điền số): ${p3Total} câu.
(Lưu ý: Khi bảng đáp án của Phần II hoặc Phần III đánh số lại từ "Câu 1", hãy giữ nguyên questionNumber theo đúng số thứ tự trong Phần đó; nếu bảng đánh số nối tiếp ví dụ 13..16 thì giữ nguyên số đó và vẫn gắn đúng "part".)`
        : '';

    const prompt = `Bạn là chuyên gia đọc và trích xuất BẢNG ĐÁP ÁN / HƯỚNG DẪN CHẤM đề thi THPT Việt Nam (chuẩn BGD 2025 gồm 3 phần).
Nhiệm vụ của bạn: Đọc thật chính xác TẤT CẢ đáp án xuất hiện trong dữ liệu đầu vào (bảng đáp án ngang/dọc, danh sách 1.A 2.B..., đề có tô màu/gạch chân/bôi đậm đáp án đúng, hoặc lời giải chi tiết).${structureHint}

QUY TẮC BÓC TÁCH BẮT BUỘC:
1. PHÂN LOẠI CHÍNH XÁC 3 PHẦN:
   - "part_1_mcq": Trắc nghiệm 4 lựa chọn -> "mcqAnswer" CHỈ là 1 trong "A", "B", "C", "D".
   - "part_2_true_false": Trắc nghiệm Đúng/Sai 4 mệnh đề (a, b, c, d) -> "tfAnswers" BẮT BUỘC là mảng đúng 4 boolean [a, b, c, d] (true = Đúng/Đ/D/T/✓, false = Sai/S/F).
     * Ví dụ: "Đ S Đ S", "ĐSĐS", "D - S - D - S", "a-Đ, b-S, c-Đ, d-Đ", hoặc bảng lưới BGD 2025.
     * QUAN TRỌNG CHO BẢNG LƯỚI 2 CHIỀU ĐÚNG/SAI: Nếu bảng có hàng tiêu đề là số câu ("Câu | 1 | 2 | 3 | 4") và 4 hàng bên dưới là các ý ("a) | Đ | S | Đ | S", "b) | ...", "c) | ...", "d) | ..."), thì PHẢI ĐỌC DỌC THEO TỪNG CỘT của Câu 1, Câu 2, Câu 3, Câu 4 để tạo mảng [a, b, c, d] cho từng câu — TUYỆT ĐỐI KHÔNG đọc ngang cả hàng a) thành một câu. Nếu bảng đánh cột "1a | 1b | 1c | 1d | 2a ...", gom 4 cột a, b, c, d của cùng một câu lại thành mảng [a, b, c, d].
   - "part_3_short_answer": Trả lời ngắn điền kết quả -> "shortAnswer" chuẩn hóa về số hoặc phân số gọn (dùng dấu chấm "." cho số thập phân nếu có, ví dụ "12", "-3.5", "0.25", "3/4", KHÔNG ghi đơn vị thừa trừ khi cần).
2. CHỐNG LỆCH CỘT & LỆCH HÀNG TRONG BẢNG:
   - Đọc cẩn thận từng cặp (Số câu <-> Đáp án) theo đúng cột hoặc từng dòng trong bảng lưới. Nếu có nhiều Mã đề trên cùng trang (ví dụ Mã đề 101, 102...), ưu tiên mã đề đầu tiên trừ khi chỉ có một bảng duy nhất, và ghi chú lại trong "detectedFormatNote".
3. TRÍCH LỜI GIẢI NGẮN (NẾU CÓ):
   - Nếu dữ liệu đầu vào có phần hướng dẫn giải / lời giải cho câu nào thì tóm tắt ngắn gọn 1-2 câu vào "explanation" (bọc công thức LaTeX trong $...$); nếu chỉ là bảng đáp án thì để "".
4. KHÔNG BỊA ĐẶT:
   - Chỉ trả về các câu thực sự tìm thấy đáp án hoặc có hướng dẫn giải/đánh dấu đáp án trong dữ liệu cung cấp.

${combinedText ? `\nVĂN BẢN ĐẦU VÀO:\n${combinedText.slice(0, 60000)}` : ''}`;

    const parts: any[] = [];
    for (const imgB64 of imageList) {
      const part = buildInlinePartFromDataUrl(imgB64);
      if (part) parts.push(part);
    }
    if (cleanPdfB64 && imageList.length === 0) {
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: cleanPdfB64,
        },
      });
    }
    parts.push({ text: prompt });

    const answerKeysSchemaJson = {
      type: 'object',
      properties: {
        detectedFormatNote: { type: 'string' },
        rawExtractedSummary: { type: 'string' },
        numberingMode: {
          type: 'string',
          enum: ['reset_per_part', 'sequential', 'mixed'],
        },
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              part: {
                type: 'string',
                enum: ['part_1_mcq', 'part_2_true_false', 'part_3_short_answer'],
              },
              questionNumber: { type: 'integer' },
              mcqAnswer: { type: 'string' },
              tfAnswers: {
                type: 'array',
                items: { type: 'boolean' },
              },
              shortAnswer: { type: 'string' },
              explanation: { type: 'string' },
            },
            required: ['part', 'questionNumber'],
          },
        },
      },
      required: ['entries'],
    };

    let rawAnswerAiText = '';
    if (selectedEngine === 'liki') {
      const likiImages = imageList
        .map((b) => parseDataUrlImageBlock(b))
        .filter((x): x is { mimeType: string; data: string } => Boolean(x));
      rawAnswerAiText = await callAiTextOrJsonWithEngine({
        engine: 'liki',
        prompt: `${prompt}\n\nTrả về JSON hợp lệ theo mẫu: { "detectedFormatNote": "", "rawExtractedSummary": "", "numberingMode": "reset_per_part", "entries": [{ "part": "part_1_mcq|part_2_true_false|part_3_short_answer", "questionNumber": 1, "mcqAnswer": "A", "tfAnswers": [true,false,true,false], "shortAnswer": "", "explanation": "" }] }`,
        systemInstruction: 'Bạn là Trợ lý AI LIKI chuyên đọc và trích xuất chính xác bảng đáp án đề thi THPT Việt Nam.',
        images: likiImages,
        pdfBase64: cleanPdfB64 && likiImages.length === 0 ? cleanPdfB64 : undefined,
        jsonSchema: answerKeysSchemaJson,
      });
    } else {
      const response = await callWithTransientRetry(
        () =>
          activeClient!.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts },
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  detectedFormatNote: { type: Type.STRING },
                  rawExtractedSummary: { type: Type.STRING },
                  numberingMode: {
                    type: Type.STRING,
                    enum: ['reset_per_part', 'sequential', 'mixed'],
                  },
                  entries: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        part: {
                          type: Type.STRING,
                          enum: ['part_1_mcq', 'part_2_true_false', 'part_3_short_answer'],
                        },
                        questionNumber: { type: Type.INTEGER },
                        mcqAnswer: { type: Type.STRING },
                        tfAnswers: {
                          type: Type.ARRAY,
                          items: { type: Type.BOOLEAN },
                        },
                        shortAnswer: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                      },
                      required: ['part', 'questionNumber'],
                    },
                  },
                },
                required: ['entries'],
              },
            },
          }),
        2
      );
      rawAnswerAiText = response.text || '';
    }

    const parsed = safeParseObjectJsonWithLatex(rawAnswerAiText);
    if (!parsed || !Array.isArray(parsed.entries)) {
      throw new Error('AI không trích xuất được danh sách đáp án hợp lệ từ dữ liệu đã cung cấp.');
    }

    const normalizedEntries = parsed.entries
      .map((entry: any) => {
        const qNum = Number(entry?.questionNumber || 0);
        if (!Number.isFinite(qNum) || qNum <= 0) return null;

        const hasTfArray = Array.isArray(entry?.tfAnswers) && entry.tfAnswers.length >= 2;
        const fallbackTfSource = String(
          entry?.part === 'part_2_true_false'
            ? entry?.shortAnswer || entry?.mcqAnswer || ''
            : entry?.mcqAnswer && !/^[A-D]$/i.test(String(entry.mcqAnswer).trim())
            ? entry.mcqAnswer
            : ''
        ).trim();
        const parsedFallbackTf = fallbackTfSource ? parseTfAnswerSequence(fallbackTfSource, true) : null;

        const part =
          entry?.part === 'part_2_true_false' || hasTfArray || parsedFallbackTf
            ? 'part_2_true_false'
            : entry?.part === 'part_3_short_answer'
            ? 'part_3_short_answer'
            : 'part_1_mcq';

        if (part === 'part_1_mcq') {
          const rawAns = String(entry?.mcqAnswer || '').trim().toUpperCase();
          const letter = rawAns.match(/^[A-D]$/)?.[0] || rawAns.match(/\b([A-D])\b/)?.[1];
          if (!letter) return null;
          return {
            part,
            questionNumber: qNum,
            mcqAnswer: letter as 'A' | 'B' | 'C' | 'D',
            explanation: typeof entry?.explanation === 'string' ? entry.explanation.trim() : '',
          };
        }

        if (part === 'part_2_true_false') {
          const tfArr: boolean[] = hasTfArray
            ? entry.tfAnswers.slice(0, 4).map((val: any) => {
                if (typeof val === 'boolean') return val;
                const s = String(val ?? '').trim().toLowerCase();
                return (
                  s === 'true' ||
                  s === '1' ||
                  s === 'đ' ||
                  s === 'd' ||
                  s === 'đúng' ||
                  s === 'dung' ||
                  s === 't' ||
                  s === '✓'
                );
              })
            : parsedFallbackTf
            ? [parsedFallbackTf.a, parsedFallbackTf.b, parsedFallbackTf.c, parsedFallbackTf.d]
            : [];
          if (tfArr.length < 2) return null;
          while (tfArr.length < 4) tfArr.push(false);
          return {
            part: 'part_2_true_false' as const,
            questionNumber: qNum,
            tfAnswers: tfArr,
            explanation: typeof entry?.explanation === 'string' ? entry.explanation.trim() : '',
          };
        }

        const shortVal = String(entry?.shortAnswer || '')
          .trim()
          .replace(/,/g, '.')
          .slice(0, 12);
        if (!shortVal) return null;
        return {
          part: 'part_3_short_answer' as const,
          questionNumber: qNum,
          shortAnswer: shortVal,
          explanation: typeof entry?.explanation === 'string' ? entry.explanation.trim() : '',
        };
      })
      .filter(Boolean);

    return res.json({
      success: true,
      result: {
        detectedFormatNote: String(parsed.detectedFormatNote || ''),
        rawExtractedSummary: String(parsed.rawExtractedSummary || ''),
        numberingMode:
          parsed.numberingMode === 'sequential' || parsed.numberingMode === 'mixed'
            ? parsed.numberingMode
            : 'reset_per_part',
        entries: normalizedEntries,
      },
    });
  } catch (error: any) {
    const errInfo = classifyGeminiError(error, aiProvider === 'liki');
    console.warn('[ExtractAnswerKeys] Error:', errInfo.code, error?.message);
    return res.status(errInfo.status).json({
      success: false,
      code: errInfo.code,
      error: errInfo.message,
    });
  }
});

// =========================================================================
// 1C-EXT: AI LIKI TRÍCH XUẤT & GIẢI 1 CÂU HỎI TỪ VÙNG CẮT + AI LIKI VẼ HÌNH 3D
// =========================================================================
app.post('/api/liki/crop-extract-question', async (req, res) => {
  try {
    const authedUser = await verifyLikiCaller(req, res);
    if (!authedUser) return;

    const { imageBase64 = '', rawText = '', partHint = 'auto', aiProvider = 'auto' } = req.body || {};
    const imgBlock = typeof imageBase64 === 'string' && imageBase64.trim() ? parseDataUrlImageBlock(imageBase64) : null;
    const cleanedRawText = typeof rawText === 'string' ? rawText.trim().slice(0, 6000) : '';

    if (!imgBlock && !cleanedRawText) {
      return res.status(400).json({
        success: false,
        code: 'EMPTY_INPUT',
        error: 'Vui lòng khoanh vùng ảnh câu hỏi hoặc cung cấp nội dung câu hỏi để AI LIKI trích xuất.',
      });
    }

    const preferLikiOnly = aiProvider === 'liki';
    const hasLiki = resolveLikiRuntimeConfig(Boolean(imgBlock)).configured;
    const hasGemini = Boolean(getActiveGeminiClient(false));
    const engine: 'liki' | 'gemini' | null = preferLikiOnly
      ? (hasLiki ? 'liki' : null)
      : (hasLiki ? 'liki' : hasGemini ? 'gemini' : null);

    if (!engine) {
      const errInfo = classifyGeminiError(new Error('MISSING_API_KEY'), true);
      return res.status(errInfo.status).json({ success: false, code: errInfo.code, error: errInfo.message });
    }

    const schemaJson = {
      type: 'object',
      properties: {
        part: {
          type: 'string',
          enum: ['part_1_mcq', 'part_2_true_false', 'part_3_short_answer', 'part_4_essay'],
        },
        prompt: { type: 'string' },
        options: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
              text: { type: 'string' },
            },
            required: ['key', 'text'],
          },
        },
        correctAnswer: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              subKey: { type: 'string', enum: ['a', 'b', 'c', 'd'] },
              text: { type: 'string' },
              isCorrect: { type: 'boolean' },
            },
            required: ['subKey', 'text', 'isCorrect'],
          },
        },
        sampleAnswer: { type: 'string' },
        explanation: { type: 'string' },
      },
      required: ['part', 'prompt', 'explanation'],
    };

    const promptText = `Bạn là Trợ lý AI LIKI chuyên trích xuất và giải câu hỏi Toán THPT Việt Nam chuẩn BGD 2025.
Hãy đọc kỹ ${imgBlock ? 'ảnh vùng đề bài vừa cắt' : 'nội dung câu hỏi'}${partHint && partHint !== 'auto' ? ` (gợi ý dạng: ${partHint})` : ''}:
1. Chuyển toàn bộ công thức toán, phân số, căn thức, tích phân, vector sang LaTeX chuẩn đặt trong $...$.
2. Phân loại chính xác "part":
   - "part_1_mcq": Trắc nghiệm 4 phương án A, B, C, D -> trả mảng "options" đủ A..D và "correctAnswer" là A/B/C/D.
   - "part_2_true_false": Đúng/Sai 4 ý a, b, c, d -> trả mảng "items" đủ 4 phần tử (subKey, text, isCorrect).
   - "part_3_short_answer": Trả lời ngắn điền số -> trả "correctAnswer" dạng số/phân số ngắn gọn (VD: "12", "-2.5", "3/4").
   - "part_4_essay": Tự luận trình bày lời giải -> trả "sampleAnswer" hướng dẫn giải chi tiết & đáp số.
3. Viết lời giải rõ ràng ngắn gọn (2-5 dòng, bọc công thức $...$) vào trường "explanation".
${cleanedRawText ? `\nVăn bản hiện có của câu hỏi:\n${cleanedRawText}` : ''}

Trả về DUY NHẤT JSON object hợp lệ.`;

    const aiRaw = await callAiTextOrJsonWithEngine({
      engine,
      prompt: promptText,
      systemInstruction: 'Bạn là Trợ lý AI LIKI chuyên trích xuất & giải chính xác đề thi Toán THPT Việt Nam sang JSON.',
      images: imgBlock ? [imgBlock] : [],
      jsonSchema: schemaJson,
    });

    const parsed = safeParseObjectJsonWithLatex(aiRaw);
    if (!parsed || !parsed.prompt) {
      throw new Error('AI LIKI chưa trích xuất được nội dung câu hỏi hợp lệ.');
    }

    return res.json({
      success: true,
      engineUsed: engine,
      question: parsed,
    });
  } catch (error: any) {
    const errInfo = classifyGeminiError(error, true);
    console.warn('[LIKI Crop Question] Error:', errInfo.code, redactSecrets(errInfo.detail));
    return res.status(errInfo.status).json({
      success: false,
      code: errInfo.code,
      error: errInfo.message,
    });
  }
});

function normalizeGeoTokenServer(raw: any): string {
  const s = String(raw || '')
    .trim()
    .replace(/[’′`]/g, "'")
    .replace(/\s+/g, '');
  if (!s) return '';
  const up = s.toUpperCase();
  if (up === "A'" || up === 'A_1') return 'A1';
  if (up === "B'" || up === 'B_1') return 'B1';
  if (up === "C'" || up === 'C_1') return 'C1';
  if (up === "D'" || up === 'D_1') return 'D1';
  if (up === "O'" || up === 'O_1') return 'O1';
  if (/^[A-Z][0-9]?$/.test(up)) return up;
  return s.replace(/^([a-z])([0-9']?)$/, (_m, l, r) => l.toUpperCase() + (r === "'" ? '1' : r));
}

function normalizeGeometry3DPlan(raw: any): any | null {
  if (!raw || typeof raw !== 'object') return null;
  const validShapes = ['pyramid_quad', 'pyramid_tri', 'cube', 'prism', 'cone', 'cylinder'];
  const rawShape = String(raw.shape || '').trim().toLowerCase();
  const shape = validShapes.includes(rawShape)
    ? rawShape
    : rawShape.includes('tri') || rawShape.includes('tetra')
    ? 'pyramid_tri'
    : rawShape.includes('quad') || rawShape.includes('pyramid') || rawShape.includes('chop')
    ? 'pyramid_quad'
    : rawShape.includes('cube') || rawShape.includes('box') || rawShape.includes('hop')
    ? 'cube'
    : rawShape.includes('prism') || rawShape.includes('lang')
    ? 'prism'
    : rawShape.includes('cone') || rawShape.includes('non')
    ? 'cone'
    : rawShape.includes('cyl') || rawShape.includes('tru')
    ? 'cylinder'
    : '';
  if (!shape) return null;

  const validQuadBases = ['parallelogram', 'trapezoid', 'quadrilateral'];
  const quadBaseType =
    shape === 'pyramid_quad' && validQuadBases.includes(raw.quadBaseType)
      ? raw.quadBaseType
      : shape === 'pyramid_quad'
      ? 'parallelogram'
      : undefined;

  const validTrapVars = ['normal', 'isosceles', 'right'];
  const trapezoidVariant =
    shape === 'pyramid_quad' && quadBaseType === 'trapezoid' && validTrapVars.includes(raw.trapezoidVariant)
      ? raw.trapezoidVariant
      : shape === 'pyramid_quad' && quadBaseType === 'trapezoid'
      ? 'normal'
      : undefined;

  const validAligns = ['center', 'over_A', 'over_B', 'over_C', 'over_D', 'over_O'];
  const rawAlign = String(raw.apexAlignment || '').trim();
  const apexAlignment = validAligns.includes(rawAlign) ? rawAlign : 'center';

  const edgeLengths = Array.isArray(raw.edgeLengths)
    ? raw.edgeLengths
        .map((e: any) => ({
          p1: normalizeGeoTokenServer(e?.p1),
          p2: normalizeGeoTokenServer(e?.p2),
          value: Number(e?.value),
        }))
        .filter((e: any) => e.p1 && e.p2 && e.p1 !== e.p2 && Number.isFinite(e.value) && e.value > 0)
    : [];

  const validModes = ['midpoint', 'ratio', 'centroid', 'intersect_segments', 'intersect_line_plane'];
  const points = Array.isArray(raw.points)
    ? raw.points
        .filter((p: any) => p && validModes.includes(p.mode) && normalizeGeoTokenServer(p.name))
        .map((p: any) => ({
          name: normalizeGeoTokenServer(p.name),
          mode: p.mode,
          ...(p.p1 ? { p1: normalizeGeoTokenServer(p.p1) } : {}),
          ...(p.p2 ? { p2: normalizeGeoTokenServer(p.p2) } : {}),
          ...(typeof p.k === 'number' && Number.isFinite(p.k) ? { k: p.k } : {}),
          ...(p.a ? { a: normalizeGeoTokenServer(p.a) } : {}),
          ...(p.b ? { b: normalizeGeoTokenServer(p.b) } : {}),
          ...(p.c ? { c: normalizeGeoTokenServer(p.c) } : {}),
          ...(p.seg1A ? { seg1A: normalizeGeoTokenServer(p.seg1A) } : {}),
          ...(p.seg1B ? { seg1B: normalizeGeoTokenServer(p.seg1B) } : {}),
          ...(p.seg2A ? { seg2A: normalizeGeoTokenServer(p.seg2A) } : {}),
          ...(p.seg2B ? { seg2B: normalizeGeoTokenServer(p.seg2B) } : {}),
          ...(typeof p.extend === 'boolean' ? { extend: p.extend } : {}),
          ...(p.lineA ? { lineA: normalizeGeoTokenServer(p.lineA) } : {}),
          ...(p.lineB ? { lineB: normalizeGeoTokenServer(p.lineB) } : {}),
          ...(p.plane1 ? { plane1: normalizeGeoTokenServer(p.plane1) } : {}),
          ...(p.plane2 ? { plane2: normalizeGeoTokenServer(p.plane2) } : {}),
          ...(p.plane3 ? { plane3: normalizeGeoTokenServer(p.plane3) } : {}),
          ...(typeof p.restrictToSegment === 'boolean' ? { restrictToSegment: p.restrictToSegment } : {}),
        }))
    : [];

  const validLineTypes = ['segment', 'line', 'ray', 'perpendicular'];
  const lines = Array.isArray(raw.lines)
    ? raw.lines
        .filter((l: any) => l && validLineTypes.includes(l.type) && normalizeGeoTokenServer(l.p1))
        .map((l: any) => ({
          type: l.type,
          p1: normalizeGeoTokenServer(l.p1),
          ...(l.p2 ? { p2: normalizeGeoTokenServer(l.p2) } : {}),
          style: l.style === 'dashed' ? 'dashed' : 'solid',
          ...(typeof l.color === 'string' && l.color.trim() ? { color: l.color.trim() } : {}),
        }))
    : [];

  const validThemes = ['amber', 'cyan', 'emerald', 'violet'];
  const planes = Array.isArray(raw.planes)
    ? raw.planes
        .map((pl: any, i: number) => ({
          pointNames: Array.isArray(pl?.pointNames)
            ? pl.pointNames.map((n: any) => normalizeGeoTokenServer(n)).filter(Boolean)
            : [],
          colorTheme: validThemes.includes(pl?.colorTheme) ? pl.colorTheme : validThemes[i % 3],
          opacity:
            typeof pl?.opacity === 'number' && Number.isFinite(pl.opacity)
              ? Math.min(0.65, Math.max(0.15, pl.opacity))
              : 0.34,
        }))
        .filter((pl: any) => pl.pointNames.length >= 3)
    : [];

  return {
    shape,
    ...(quadBaseType ? { quadBaseType } : {}),
    ...(trapezoidVariant ? { trapezoidVariant } : {}),
    apexAlignment,
    edgeLengths,
    points,
    lines,
    planes,
    showDiagonals: Boolean(raw.showDiagonals),
    showCenterPoint: Boolean(raw.showCenterPoint),
    ...(typeof raw.extractedText === 'string' && raw.extractedText.trim()
      ? { extractedText: raw.extractedText.trim().slice(0, 1200) }
      : {}),
    summary:
      typeof raw.summary === 'string' && raw.summary.trim()
        ? raw.summary.trim()
        : 'AI LIKI đã dựng xong mô hình 3D theo yêu cầu.',
  };
}

function parseMathLengthExpr(raw: string): number | null {
  let s = String(raw || '')
    .trim()
    .replace(/[.,;:]+$/, '')
    .replace(/,/g, '.')
    .replace(/\\sqrt\{([^}]+)\}/gi, 'sqrt($1)')
    .replace(/√\s*\(([^)]+)\)/g, 'sqrt($1)')
    .replace(/√\s*(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/\s+/g, '');
  if (!s) return null;

  // Replace 'a' variable with 1 cleanly across forms: 2a, 2a√3, a√2, a/2, a
  s = s
    .replace(/(\d+(?:\.\d+)?)a(?=sqrt|\()/gi, '$1*')
    .replace(/(\d+(?:\.\d+)?)a\b/gi, '$1*1')
    .replace(/\ba(\d+(?:\.\d+)?)/gi, '1*$1')
    .replace(/\ba(?=sqrt|\()/gi, '1*')
    .replace(/\ba\b/gi, '1');
  s = s.replace(/(\d)(sqrt|\()/gi, '$1*$2');
  s = s.replace(/sqrt\((\d+(?:\.\d+)?)\)/gi, (_m, n) => String(Math.sqrt(Number(n))));

  // Evaluate simple positive rational expressions: num / den or num * num2
  if (/^[\d.*\/]+$/.test(s)) {
    const parts = s.split('/');
    if (parts.length === 1) {
      const prod = parts[0].split('*').reduce((acc, p) => acc * Number(p), 1);
      return Number.isFinite(prod) && prod > 0 ? Math.round(prod * 1000) / 1000 : null;
    }
    if (parts.length === 2) {
      const num = parts[0].split('*').reduce((acc, p) => acc * Number(p), 1);
      const den = parts[1].split('*').reduce((acc, p) => acc * Number(p), 1);
      const val = den > 0 ? num / den : NaN;
      return Number.isFinite(val) && val > 0 ? Math.round(val * 1000) / 1000 : null;
    }
  }
  return null;
}

function parseVietnameseGeometry3DPlan(description: string): any | null {
  const raw = String(description || '').trim();
  if (!raw) return null;
  const low = raw.toLowerCase();
  const normalized = raw.replace(/[’′`]/g, "'").replace(/⊥/g, ' vuông góc ');
  const lowNorm = normalized.toLowerCase();

  let shape: 'pyramid_quad' | 'pyramid_tri' | 'cube' | 'prism' | 'cone' | 'cylinder' = 'pyramid_quad';
  let quadBaseType: 'parallelogram' | 'trapezoid' | 'quadrilateral' = 'parallelogram';
  let trapezoidVariant: 'normal' | 'isosceles' | 'right' = 'normal';

  if (/hình\s*nón|khối\s*nón|\bcone\b/i.test(low)) {
    shape = 'cone';
  } else if (/hình\s*trụ|khối\s*trụ|\bcylinder\b/i.test(low)) {
    shape = 'cylinder';
  } else if (/lập\s*phương|hình\s*hộp|\bcube\b/i.test(low)) {
    shape = 'cube';
  } else if (/lăng\s*trụ|\bprism\b/i.test(low)) {
    shape = 'prism';
  } else if (/tứ\s*diện|chóp\s*tam\s*giác|\bs\.abc\b(?![a-z])/i.test(low)) {
    shape = 'pyramid_tri';
  } else if (/chóp\s*tứ\s*giác|hình\s*chóp|\bs\.abcd\b/i.test(low)) {
    shape = 'pyramid_quad';
  }

  if (shape === 'pyramid_quad') {
    if (/hình\s*thang\s*vuông/i.test(low)) {
      quadBaseType = 'trapezoid';
      trapezoidVariant = 'right';
    } else if (/hình\s*thang\s*cân/i.test(low)) {
      quadBaseType = 'trapezoid';
      trapezoidVariant = 'isosceles';
    } else if (/hình\s*thang/i.test(low)) {
      quadBaseType = 'trapezoid';
      trapezoidVariant = 'normal';
    } else if (/tứ\s*giác\s*(lồi|bất\s*kỳ|thường)/i.test(low)) {
      quadBaseType = 'quadrilateral';
    } else {
      quadBaseType = 'parallelogram';
    }
  }

  // Apex alignment
  let apexAlignment: 'center' | 'over_A' | 'over_B' | 'over_C' | 'over_D' | 'over_O' = 'center';
  if (/\bsa\s*vuông\s*góc/i.test(lowNorm)) apexAlignment = 'over_A';
  else if (/\bsb\s*vuông\s*góc/i.test(lowNorm)) apexAlignment = 'over_B';
  else if (/\bsc\s*vuông\s*góc/i.test(lowNorm)) apexAlignment = 'over_C';
  else if (/\bsd\s*vuông\s*góc/i.test(lowNorm)) apexAlignment = 'over_D';
  else if (/\bso\s*vuông\s*góc|chóp\s*(tứ\s*giác\s*)?đều/i.test(lowNorm)) apexAlignment = 'over_O';

  // Edge lengths
  const edgeMap = new Map<string, { p1: string; p2: string; value: number }>();
  const setEdge = (p1: string, p2: string, value: number) => {
    const a = normalizeGeoTokenServer(p1);
    const b = normalizeGeoTokenServer(p2);
    if (!a || !b || a === b || !Number.isFinite(value) || value <= 0) return;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    edgeMap.set(key, { p1: a, p2: b, value: Math.round(value * 1000) / 1000 });
  };

  // Match chains like "AB = AD = a", "SA = SB = SC = 2a", "AB = 2a, AD = DC = a"
  const eqChainRegex = /((?:[A-Z][0-9']?\s*){2}(?:\s*=\s*(?:[A-Z][0-9']?\s*){2})*)\s*=\s*([0-9a-zA-Z√\\{}()\/.,]+)/g;
  let eqMatch: RegExpExecArray | null;
  while ((eqMatch = eqChainRegex.exec(normalized)) !== null) {
    const lhsRaw = eqMatch[1];
    const rhsRaw = eqMatch[2];
    const val = parseMathLengthExpr(rhsRaw);
    if (val === null) continue;
    const edges = lhsRaw
      .split('=')
      .map((s) => s.replace(/\s+/g, ''))
      .filter((s) => s.length >= 2 && s.length <= 4);
    for (const seg of edges) {
      const m = seg.match(/^([A-Z]'?|[A-Z][0-9])([A-Z]'?|[A-Z][0-9])$/);
      if (m) setEdge(m[1], m[2], val);
    }
  }

  // Standard base geometry keywords
  if (shape === 'pyramid_quad') {
    const squareM = lowNorm.match(/hình\s*vuông\s*(?:cạnh\s*([0-9a√\\{}()\/.,]+))?/i);
    if (squareM) {
      const side = (squareM[1] && parseMathLengthExpr(squareM[1])) || 1;
      if (!edgeMap.has('A|B')) setEdge('A', 'B', side);
      if (!edgeMap.has('B|C')) setEdge('B', 'C', side);
      if (!edgeMap.has('A|C')) setEdge('A', 'C', side * Math.SQRT2);
    }
    if (/hình\s*chữ\s*nhật/i.test(lowNorm)) {
      const ab = edgeMap.get('A|B')?.value;
      const bc = edgeMap.get('B|C')?.value || edgeMap.get('A|D')?.value;
      if (ab && bc && !edgeMap.has('A|C')) {
        setEdge('A', 'C', Math.hypot(ab, bc));
      }
    }
  } else if (shape === 'pyramid_tri' || shape === 'prism') {
    const eqTriM = lowNorm.match(/tam\s*giác\s*đều\s*(?:cạnh\s*([0-9a√\\{}()\/.,]+))?/i);
    if (eqTriM) {
      const side = (eqTriM[1] && parseMathLengthExpr(eqTriM[1])) || 1;
      if (!edgeMap.has('A|B')) setEdge('A', 'B', side);
      if (!edgeMap.has('B|C')) setEdge('B', 'C', side);
      if (!edgeMap.has('A|C')) setEdge('A', 'C', side);
    }
    const rightA = /vuông\s*(?:cân\s*)?tại\s*a\b/i.test(lowNorm);
    const rightB = /vuông\s*(?:cân\s*)?tại\s*b\b/i.test(lowNorm);
    if (rightA) {
      const ab = edgeMap.get('A|B')?.value || 1;
      const ac = edgeMap.get('A|C')?.value || 1;
      if (!edgeMap.has('B|C')) setEdge('B', 'C', Math.hypot(ab, ac));
    } else if (rightB) {
      const ab = edgeMap.get('A|B')?.value || 1;
      const bc = edgeMap.get('B|C')?.value || 1;
      if (!edgeMap.has('A|C')) setEdge('A', 'C', Math.hypot(ab, bc));
    }
  } else if (shape === 'cube') {
    const cubeM = lowNorm.match(/lập\s*phương\s*(?:cạnh\s*([0-9a√\\{}()\/.,]+))?/i);
    if (cubeM) {
      const side = (cubeM[1] && parseMathLengthExpr(cubeM[1])) || 1;
      if (!edgeMap.has('A|B')) setEdge('A', 'B', side);
      if (!edgeMap.has('B|C')) setEdge('B', 'C', side);
      if (!edgeMap.has('A|A1')) setEdge('A', 'A1', side);
    }
  }

  // Points
  const points: any[] = [];
  let showDiagonals = false;
  let showCenterPoint = false;
  const knownPoints = new Set<string>(
    shape === 'pyramid_quad'
      ? ['S', 'A', 'B', 'C', 'D']
      : shape === 'pyramid_tri'
      ? ['S', 'A', 'B', 'C']
      : shape === 'cube'
      ? ['A', 'B', 'C', 'D', 'A1', 'B1', 'C1', 'D1']
      : shape === 'prism'
      ? ['A', 'B', 'C', 'A1', 'B1', 'C1']
      : shape === 'cone'
      ? ['S', 'O', 'A', 'B']
      : ['O', 'O1', 'A', 'B', 'A1', 'B1']
  );

  if (shape === 'pyramid_quad' && (apexAlignment === 'over_O' || /\bo\s*(là\s*tâm|=|\s*giao)/i.test(lowNorm))) {
    showDiagonals = true;
    showCenterPoint = true;
    points.push({ name: 'O', mode: 'intersect_segments', seg1A: 'A', seg1B: 'C', seg2A: 'B', seg2B: 'D', extend: true });
    knownPoints.add('O');
  }

  // Midpoints: "M là trung điểm (của) (cạnh/đoạn) SC"
  const midRegex = /\b([A-Z][0-9']?)\s*(?:là|=)?\s*trung\s*điểm\s*(?:của\s*)?(?:cạnh|đoạn)?\s*([A-Z]'?|[A-Z][0-9])([A-Z]'?|[A-Z][0-9])/gi;
  let midM: RegExpExecArray | null;
  while ((midM = midRegex.exec(normalized)) !== null) {
    const name = normalizeGeoTokenServer(midM[1]);
    const p1 = normalizeGeoTokenServer(midM[2]);
    const p2 = normalizeGeoTokenServer(midM[3]);
    if (name && p1 && p2 && !knownPoints.has(name)) {
      points.push({ name, mode: 'midpoint', p1, p2 });
      knownPoints.add(name);
    }
  }

  // Centroids: "G là trọng tâm (của) (tam giác) ABC"
  const cenRegex = /\b([A-Z][0-9']?)\s*(?:là|=)?\s*trọng\s*tâm\s*(?:của\s*)?(?:tam\s*giác|Δ)?\s*([A-Z]'?)([A-Z]'?)([A-Z]'?)/gi;
  let cenM: RegExpExecArray | null;
  while ((cenM = cenRegex.exec(normalized)) !== null) {
    const name = normalizeGeoTokenServer(cenM[1]);
    const a = normalizeGeoTokenServer(cenM[2]);
    const b = normalizeGeoTokenServer(cenM[3]);
    const c = normalizeGeoTokenServer(cenM[4]);
    if (name && a && b && c && !knownPoints.has(name)) {
      points.push({ name, mode: 'centroid', a, b, c });
      knownPoints.add(name);
    }
  }

  // Lines: "nối SG và AM", "vẽ đoạn MN", "nối AC, BD"
  const lines: any[] = [];
  const lineSeen = new Set<string>();
  const addLine = (p1: string, p2: string, type: 'segment' | 'perpendicular' = 'segment', style: 'solid' | 'dashed' = 'solid') => {
    const a = normalizeGeoTokenServer(p1);
    const b = normalizeGeoTokenServer(p2);
    if (!a || !b || a === b) return;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (lineSeen.has(k)) return;
    lineSeen.add(k);
    lines.push({ type, p1: a, p2: b, style, color: type === 'perpendicular' ? '#dc2626' : '#2563eb' });
  };

  if (apexAlignment === 'over_O') addLine('S', 'O', 'perpendicular', 'dashed');
  const connectClauseRegex = /(?:nối|vẽ\s*(?:đoạn|đường(?:\s*thẳng)?)|kẻ)\s+([^.;\n]+)/gi;
  let connM: RegExpExecArray | null;
  while ((connM = connectClauseRegex.exec(normalized)) !== null) {
    const clause = connM[1];
    if (/mặt\s*phẳng|mp\s*\(/i.test(clause)) continue;
    const pairRegex = /\b([A-Z]'?)([A-Z]'?)\b/g;
    let pm: RegExpExecArray | null;
    while ((pm = pairRegex.exec(clause)) !== null) {
      const a = normalizeGeoTokenServer(pm[1]);
      const b = normalizeGeoTokenServer(pm[2]);
      if (knownPoints.has(a) && knownPoints.has(b)) {
        addLine(a, b, 'segment', 'solid');
      }
    }
  }

  // Planes: "mặt phẳng (ABM)" or "mp (SBC)"
  const planes: any[] = [];
  const planeRegex = /(?:mặt\s*phẳng|mp|thiết\s*diện)\s*\(([A-Z0-9',\s]{3,10})\)/gi;
  let plM: RegExpExecArray | null;
  const themes: Array<'amber' | 'cyan' | 'emerald'> = ['amber', 'cyan', 'emerald'];
  while ((plM = planeRegex.exec(normalized)) !== null) {
    const tokens = plM[1].replace(/[\s,]/g, '').match(/[A-Z]'?/g) || [];
    const pts = tokens.map((t) => normalizeGeoTokenServer(t)).filter((t) => knownPoints.has(t));
    if (pts.length >= 3) {
      planes.push({ pointNames: pts, colorTheme: themes[planes.length % themes.length], opacity: 0.34 });
    }
  }

  const shapeLabels: Record<string, string> = {
    pyramid_quad: 'chóp tứ giác S.ABCD',
    pyramid_tri: 'chóp tam giác / tứ diện S.ABC',
    cube: 'lập phương / hộp ABCD.A\'B\'C\'D\'',
    prism: 'lăng trụ tam giác ABC.A\'B\'C\'',
    cone: 'hình nón',
    cylinder: 'hình trụ',
  };
  const alignLabel =
    apexAlignment !== 'center' ? `, ${apexAlignment === 'over_O' ? 'SO' : `S${apexAlignment.replace('over_', '')}`} ⊥ đáy` : '';
  const summary = `Đã dựng ${shapeLabels[shape]}${alignLabel}${
    points.length ? `, ${points.length} điểm phụ (${points.map((p) => p.name).join(', ')})` : ''
  }${planes.length ? `, ${planes.length} mặt phẳng` : ''}.`;

  return normalizeGeometry3DPlan({
    shape,
    quadBaseType,
    trapezoidVariant,
    apexAlignment,
    edgeLengths: Array.from(edgeMap.values()),
    points,
    lines,
    planes,
    showDiagonals,
    showCenterPoint,
    summary,
  });
}

app.post('/api/liki/geometry-3d', async (req, res) => {
  let primaryEngine: 'liki' | 'gemini' | null = null;
  let lastError: any = null;
  const { description = '', imageBase64 = '', currentShape = '' } = req.body || {};
  const cleanDesc = typeof description === 'string' ? description.trim().slice(0, 3000) : '';
  const imgBlock = typeof imageBase64 === 'string' && imageBase64.trim() ? parseDataUrlImageBlock(imageBase64) : null;

  try {
    const authedUser = await verifyLikiCaller(req, res);
    if (!authedUser) return;

    if (!cleanDesc && !imgBlock) {
      return res.status(400).json({
        success: false,
        code: 'EMPTY_INPUT',
        error: 'Vui lòng nhập đề bài hoặc đính kèm ảnh bài toán hình học không gian 3D.',
      });
    }

    const hasLiki = resolveLikiRuntimeConfig(Boolean(imgBlock)).configured;
    const hasGemini = Boolean(getActiveGeminiClient(false));
    const candidateEngines: Array<'liki' | 'gemini'> = [];
    if (hasLiki) candidateEngines.push('liki');
    if (hasGemini) candidateEngines.push('gemini');
    primaryEngine = candidateEngines[0] || null;

    const geometrySchemaJson = {
      type: 'object',
      properties: {
        shape: {
          type: 'string',
          enum: ['pyramid_quad', 'pyramid_tri', 'cube', 'prism', 'cone', 'cylinder'],
        },
        quadBaseType: {
          type: 'string',
          enum: ['parallelogram', 'trapezoid', 'quadrilateral'],
        },
        trapezoidVariant: {
          type: 'string',
          enum: ['normal', 'isosceles', 'right'],
        },
        apexAlignment: {
          type: 'string',
          enum: ['center', 'over_A', 'over_B', 'over_C', 'over_D', 'over_O'],
        },
        edgeLengths: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              p1: { type: 'string' },
              p2: { type: 'string' },
              value: { type: 'number' },
            },
            required: ['p1', 'p2', 'value'],
          },
        },
        points: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              mode: {
                type: 'string',
                enum: ['midpoint', 'ratio', 'centroid', 'intersect_segments', 'intersect_line_plane'],
              },
              p1: { type: 'string' },
              p2: { type: 'string' },
              k: { type: 'number' },
              a: { type: 'string' },
              b: { type: 'string' },
              c: { type: 'string' },
              seg1A: { type: 'string' },
              seg1B: { type: 'string' },
              seg2A: { type: 'string' },
              seg2B: { type: 'string' },
              extend: { type: 'boolean' },
              lineA: { type: 'string' },
              lineB: { type: 'string' },
              plane1: { type: 'string' },
              plane2: { type: 'string' },
              plane3: { type: 'string' },
              restrictToSegment: { type: 'boolean' },
            },
            required: ['name', 'mode'],
          },
        },
        lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['segment', 'line', 'ray', 'perpendicular'] },
              p1: { type: 'string' },
              p2: { type: 'string' },
              style: { type: 'string', enum: ['solid', 'dashed'] },
              color: { type: 'string' },
            },
            required: ['type', 'p1'],
          },
        },
        planes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              pointNames: { type: 'array', items: { type: 'string' } },
              colorTheme: { type: 'string', enum: ['amber', 'violet', 'emerald', 'cyan'] },
              opacity: { type: 'number' },
            },
            required: ['pointNames'],
          },
        },
        showDiagonals: { type: 'boolean' },
        showCenterPoint: { type: 'boolean' },
        extractedText: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['shape', 'summary'],
    };

    const sysPrompt = `Bạn là Trợ lý AI LIKI chuyên dựng mô hình Hình học Không gian 3D THPT Việt Nam (GDPT 2018) sang kịch bản dựng hình JSON chuẩn xác.

QUY ƯỚC TÊN ĐỈNH CHUẨN TRONG ENGINE DỰNG HÌNH 3D:
1. "pyramid_quad" (Chóp tứ giác S.ABCD): đỉnh S, đáy A, B, C, D.
   - "quadBaseType":
     * "parallelogram" dùng cho hình vuông, hình chữ nhật, hình thoi, hình bình hành.
     * "trapezoid" dùng cho hình thang (kèm "trapezoidVariant": "normal" | "isosceles" | "right" — hình thang vuông tại A và D).
     * "quadrilateral" dùng cho tứ giác bất kỳ.
2. "pyramid_tri" (Chóp tam giác / tứ diện S.ABC): đỉnh S, đáy A, B, C.
3. "cube" (Lập phương / Hộp chữ nhật): đáy dưới A, B, C, D và đáy trên A1, B1, C1, D1 (A1 là A', B1 là B', C1 là C', D1 là D').
4. "prism" (Lăng trụ tam giác): đáy dưới A, B, C và đáy trên A1, B1, C1 (A1 là A', B1 là B', C1 là C').
5. "cone" (Hình nón): đỉnh S, tâm đáy O, hai đầu đường kính A, B.
6. "cylinder" (Hình trụ): tâm hai đáy O, O1 (O'), đường sinh AA1, BB1.

QUY TẮC DỰNG HÌNH QUAN TRỌNG:
- "apexAlignment":
  * Nếu đề ghi "SA vuông góc với đáy" / "SA ⊥ (ABCD)" / "SA ⊥ (ABC)" -> BẮT BUỘC đặt "apexAlignment": "over_A".
  * Tương tự "SB ⊥ đáy" -> "over_B", "SC ⊥ đáy" -> "over_C", "SD ⊥ đáy" -> "over_D", chóp đều / "SO ⊥ đáy" -> "over_O" hoặc "center".
- "edgeLengths": chuyển ký hiệu chữ như "a", "2a", "a\\sqrt{2}", "a\\sqrt{3}" về hệ số số học dương (với a = 1, VD: a -> 1, 2a -> 2, a\\sqrt{2} -> 1.414, a\\sqrt{3} -> 1.732). Chỉ dùng đúng cặp tên đỉnh chuẩn (VD: S,A | A,B | B,C | C,D | A,A1 | O,A | S,O).
  * Nếu là hình vuông cạnh a -> set AB=1, BC=1, AC=1.414 (để góc vuông đáy chuẩn!). Nếu hình chữ nhật AB=1, BC=2 -> set AB=1, BC=2, AC=2.236!
  * Nếu tam giác đều cạnh a -> AB=1, BC=1, CA=1. Nếu vuông tại A -> AB=1, CA=1, BC=1.414.
- "points": dựng theo thứ tự phụ thuộc (điểm dựng sau có thể dùng tên điểm dựng trước!).
  * Trung điểm đoạn MN: mode="midpoint", p1="M", p2="N", name="I".
  * Điểm chia tỉ lệ trên đoạn AB (vectơ AM = k * AB): mode="ratio", p1="A", p2="B", k=0.33 (hoặc 0.25, 0.67).
  * Trọng tâm tam giác: mode="centroid", a="A", b="B", c="C", name="G".
  * Giao điểm 2 đoạn (ví dụ O = AC ∩ BD): mode="intersect_segments", seg1A="A", seg1B="C", seg2A="B", seg2B="D", extend=true, name="O". (Lưu ý: nếu đề dùng tâm O của đáy ABCD, nên tạo điểm O bằng intersect_segments AC và BD nếu chưa có!).
  * Giao đường và mặt: mode="intersect_line_plane", lineA="...", lineB="...", plane1="...", plane2="...", plane3="...", restrictToSegment=false, name="K".
- "lines": nối các đoạn thẳng/đường thẳng phụ được nhắc trong bài (VD nối AM, BM, MN, đường cao SH...).
  * Nếu là hạ đường cao / hình chiếu vuông góc xuống đáy từ một điểm P -> type="perpendicular", p1="P", style="dashed".
- "planes": tô màu các mặt phẳng thiết diện / mặt phẳng được nhắc tới (ví dụ (ABM) -> pointNames: ["A","B","M"], colorTheme: "amber" hoặc "emerald" hoặc "cyan", opacity: 0.35).
- "extractedText": Nếu có ảnh đính kèm, HÃY đọc kỹ toàn bộ chữ/số/ký hiệu toán học (⊥, √, a, A', ∩, góc...) và các yếu tố quan sát được trên hình vẽ trong ảnh rồi chép lại ngắn gọn, chuẩn xác bằng tiếng Việt vào trường này. Nếu chỉ có văn bản thì có thể để trống.
- "summary": 1-2 câu tiếng Việt mô tả rõ mô hình vừa dựng để hiển thị cho giáo viên/học sinh.`;

    const userPrompt = `${
      imgBlock
        ? `Người dùng có đính kèm ẢNH bài toán / hình vẽ 3D. Hãy đọc kỹ toàn bộ chữ viết tay/chữ in, ký hiệu toán học (⊥, √, a, A'), tên đỉnh, nét đứt, mặt phẳng tô màu và kích thước cạnh trong ảnh, chép lại vào "extractedText", sau đó dựng đúng mô hình 3D tương ứng.`
        : ''
    }${cleanDesc ? `\nĐề bài / Yêu cầu vẽ hình 3D bổ sung:\n${cleanDesc}` : ''}${
      currentShape ? `\n(Hình đang mở hiện tại: ${currentShape})` : ''
    }\n\nTrả về DUY NHẤT JSON hợp lệ khớp schema.`;

    for (const engine of candidateEngines) {
      try {
        const rawGeo = await callAiTextOrJsonWithEngine({
          engine,
          prompt: userPrompt,
          systemInstruction: sysPrompt,
          images: imgBlock ? [imgBlock] : [],
          jsonSchema: geometrySchemaJson,
        });
        const parsedPlan = normalizeGeometry3DPlan(safeParseObjectJsonWithLatex(rawGeo));
        if (parsedPlan) {
          return res.json({
            success: true,
            engineUsed: engine,
            plan: parsedPlan,
          });
        }
        lastError = new Error('AI LIKI chưa nhận diện được khối hình 3D phù hợp từ mô tả này.');
      } catch (engineErr: any) {
        lastError = engineErr;
        primaryEngine = engine;
        console.warn(`[LIKI Geometry 3D] Engine ${engine} failed:`, redactSecrets(String(engineErr?.message || engineErr)));
      }
    }

    // Nếu AI API tạm gián đoạn / chưa có khóa nhưng có mô tả văn bản -> dùng bộ phân tích hình học THPT trực tiếp
    if (cleanDesc) {
      const localPlan = parseVietnameseGeometry3DPlan(cleanDesc);
      if (localPlan) {
        return res.json({
          success: true,
          engineUsed: 'parser',
          plan: localPlan,
        });
      }
    }

    throw lastError || new Error('MISSING_API_KEY');
  } catch (error: any) {
    const errInfo = classifyGeminiError(error, primaryEngine !== 'gemini');
    console.warn('[LIKI Geometry 3D] Error:', errInfo.code, redactSecrets(errInfo.detail));
    return res.status(errInfo.status).json({
      success: false,
      code: errInfo.code,
      error: errInfo.message,
    });
  }
});

// =========================================================================
// 1D. TRỢ LÝ AI LIKI (SỬ DỤNG KHÓA API LIKI / GEMINI_API_KEY + INTERACTIONS API)
// =========================================================================
app.post('/api/liki/chat', async (req, res) => {
  try {
    const authenticatedUser = await verifyLikiCaller(req, res);
    if (!authenticatedUser) return;

    const likiCfg = resolveLikiRuntimeConfig(false);
    const likiKey = likiCfg.likiKey;
    if (!likiCfg.configured) {
      return res.status(503).json({
        success: false,
        code: 'MISSING_API_KEY',
        error:
          'Trợ lý AI LIKI chưa được gắn khóa API LIKI. Vui lòng thiết lập biến secret LIKI trong bảng Settings > Secrets (không dùng GEMINI_API_KEY).',
      });
    }

    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    if (rawMessages.length === 0) {
      return res.status(400).json({
        success: false,
        code: 'EMPTY_MESSAGES',
        error: 'Vui lòng nhập nội dung câu hỏi cho Trợ lý AI LIKI.',
      });
    }

    const subjectMode = typeof req.body?.subject === 'string' ? req.body.subject.trim() : 'auto';
    const userRole = String(authenticatedUser.role || 'student');
    const userName = String(authenticatedUser.name || 'Bạn').slice(0, 60);

    const subjectFocusMap: Record<string, string> = {
      auto: 'Tất cả 3 môn Toán Học, Vật Lý và Hóa Học THPT (GDPT 2018).',
      math: 'Chuyên sâu Toán Học THPT (Đại số, Giải tích, Hình học không gian Oxyz, Xác suất thống kê).',
      physics: 'Chuyên sâu Vật Lý THPT (Dao động, Sóng cơ/ánh sáng, Điện xoay chiều RLC, Vật lý hạt nhân, Nhiệt học).',
      chemistry: 'Chuyên sâu Hóa Học THPT (Hóa đại cương, Vô cơ, Hữu cơ, Cân bằng phản ứng & Chuẩn độ).',
      latex: 'Hỗ trợ giáo viên soạn câu hỏi đề thi THPT định dạng chuẩn BGD 2025 và mã LaTeX sạch ($...$, \\begin{ex}...\\end{ex}).',
    };
    const subjectFocus = subjectFocusMap[subjectMode] || subjectFocusMap.auto;

    const systemInstruction = `Bạn là Trợ lý AI LIKI — trợ giảng thông minh tích hợp chính thức trong nền tảng học tập & luyện thi Toán Học LIKI (THPT Lớp 10, 11, 12 theo chương trình GDPT 2018 Việt Nam).
Người đang trò chuyện: ${userName} (Vai trò: ${userRole === 'teacher' ? 'Giáo viên' : userRole === 'admin' ? 'Quản trị viên' : 'Học sinh'}).
Trọng tâm hỗ trợ hiện tại: ${subjectFocus}

NGUYÊN TẮC TRẢ LỜI:
1. Trả lời bằng tiếng Việt rõ ràng, chính xác, thân thiện, có sư phạm; giải bài tập theo từng bước mạch lạc (Phương pháp -> Lời giải chi tiết -> Đáp số cuối cùng).
2. MỌI công thức Toán, Vật Lý, ký hiệu Hóa Học BẮT BUỘC phải viết bằng cú pháp LaTeX chuẩn đặt trong cặp dấu $...$ (công thức cùng dòng) hoặc $$...$$ (công thức riêng dòng), ví dụ: $\\int_0^1 x^2 \\mathrm{d}x = \\frac{1}{3}$, $\\vec{u} = (1; -2; 3)$, $H_2SO_4 + 2NaOH \\to Na_2SO_4 + 2H_2O$. Không đặt công thức trong block code \`\`\` trừ khi người dùng yêu cầu mã nguồn LaTeX.
3. Nếu người dùng gửi ảnh đề bài, hãy đọc kỹ đề bài/hình vẽ trong ảnh và giải từng bước chính xác; nếu ảnh mờ hoặc thiếu dữ kiện thì nói rõ chỗ chưa rõ để người dùng bổ sung.
4. Giữ câu trả lời súc tích, dễ theo dõi trên khung trò chuyện; không bịa đặt số liệu hoặc kết quả không chắc chắn.`;

    const sanitizedTurns = rawMessages
      .slice(-16)
      .map((m: any) => {
        const role: 'user' | 'assistant' = m?.role === 'assistant' ? 'assistant' : 'user';
        const text = typeof m?.text === 'string' ? m.text.trim().slice(0, 6000) : '';
        const rawImg = m?.image;
        let imageBlock: { type: 'image'; mime_type: string; data: string } | null = null;
        if (
          role === 'user' &&
          rawImg &&
          typeof rawImg.data === 'string' &&
          typeof rawImg.mimeType === 'string' &&
          ALLOWED_LIKI_IMAGE_MIMES.has(rawImg.mimeType)
        ) {
          const cleanB64 = rawImg.data
            .replace(/^data:[^;]+;base64,/, '')
            .replace(/\s+/g, '')
            .trim();
          if (
            cleanB64.length > 0 &&
            cleanB64.length <= 7_000_000 &&
            /^[A-Za-z0-9+/]+={0,2}$/.test(cleanB64)
          ) {
            imageBlock = {
              type: 'image',
              mime_type: rawImg.mimeType,
              data: cleanB64,
            };
          }
        }
        return { role, text, imageBlock };
      })
      .filter((t: { role: 'user' | 'assistant'; text: string; imageBlock: any }) => t.text || t.imageBlock);

    // Chuẩn hóa thứ tự hội thoại: luôn bắt đầu bằng user, xen kẽ user/assistant, và kết thúc bằng user
    const normalizedTurns: Array<{ role: 'user' | 'assistant'; content: any[] }> = [];
    for (const turn of sanitizedTurns) {
      const content: any[] = [];
      if (turn.imageBlock) content.push(turn.imageBlock);
      if (turn.text) content.push({ type: 'text', text: turn.text });
      if (content.length === 0) continue;

      if (normalizedTurns.length === 0 && turn.role === 'assistant') {
        continue;
      }
      const prev = normalizedTurns[normalizedTurns.length - 1];
      if (prev && prev.role === turn.role) {
        prev.content.push(...content);
      } else {
        normalizedTurns.push({ role: turn.role, content });
      }
    }

    if (normalizedTurns.length === 0 || normalizedTurns[normalizedTurns.length - 1].role !== 'user') {
      return res.status(400).json({
        success: false,
        code: 'INVALID_TURN',
        error: 'Lượt cuối cùng phải là câu hỏi của bạn.',
      });
    }

    const hasAnyImage = normalizedTurns.some((t) =>
      t.content.some((c: any) => c?.type === 'image')
    );
    const { providerKind, endpointUrl, modelName, customLikiModel } = resolveLikiRuntimeConfig(hasAnyImage);

    const startSseHeaders = () => {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof (res as any).flushHeaders === 'function') {
        (res as any).flushHeaders();
      }
    };

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    if (providerKind === 'gemini') {
      const likiClient = createGeminiClientForKey(likiKey);
      let interactionInput: any;
      if (normalizedTurns.length === 1) {
        const onlyContent = normalizedTurns[0].content;
        if (onlyContent.length === 1 && onlyContent[0].type === 'text') {
          interactionInput = onlyContent[0].text;
        } else {
          interactionInput = onlyContent;
        }
      } else {
        interactionInput = normalizedTurns.map((turn) => ({
          type: turn.role === 'assistant' ? 'model_output' : 'user_input',
          content: turn.content,
        }));
      }

      const stream = await likiClient.interactions.create({
        model: modelName as any,
        input: interactionInput,
        system_instruction: systemInstruction,
        stream: true,
        store: false,
      });

      startSseHeaders();

      for await (const event of stream as AsyncIterable<any>) {
        if (clientClosed) break;
        if (event?.event_type === 'step.delta' && event?.delta?.type === 'text' && event.delta.text) {
          res.write(`data: ${JSON.stringify({ type: 'delta', text: event.delta.text })}\n\n`);
        } else if (event?.event_type === 'error') {
          const streamErr = classifyGeminiError(event.error || event, true);
          res.write(`data: ${JSON.stringify({ type: 'error', message: streamErr.message })}\n\n`);
          res.end();
          return;
        }
      }

      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
      }
      return;
    }

    if (providerKind === 'anthropic') {
      const anthropicMessages = normalizedTurns.map((turn) => ({
        role: turn.role,
        content: turn.content.map((block: any) =>
          block.type === 'image'
            ? {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: block.mime_type,
                  data: block.data,
                },
              }
            : { type: 'text', text: block.text }
        ),
      }));

      const upstreamRes = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': likiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: modelName,
          max_tokens: 4096,
          system: systemInstruction,
          messages: anthropicMessages,
          stream: true,
        }),
      });

      if (!upstreamRes.ok) {
        const errBodyText = await upstreamRes.text().catch(() => '');
        const errObj: any = new Error(errBodyText || `HTTP ${upstreamRes.status}`);
        errObj.status = upstreamRes.status;
        errObj.body = errBodyText;
        throw errObj;
      }

      startSseHeaders();
      const reader = upstreamRes.body?.getReader();
      if (!reader) {
        throw new Error('Không đọc được luồng phản hồi từ API LIKI.');
      }

      const decoder = new TextDecoder('utf-8');
      let sseBuffer = '';
      while (true) {
        if (clientClosed) break;
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const events = sseBuffer.split(/\r?\n\r?\n/);
        sseBuffer = events.pop() || '';
        for (const rawEvent of events) {
          for (const line of rawEvent.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const jsonText = trimmed.slice(5).trim();
            if (!jsonText || jsonText === '[DONE]') continue;
            try {
              const parsed = JSON.parse(jsonText);
              const deltaText =
                parsed?.type === 'content_block_delta' && parsed?.delta?.type === 'text_delta'
                  ? parsed.delta.text
                  : '';
              if (deltaText) {
                res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
              }
            } catch {
              // ignore partial SSE line
            }
          }
        }
      }

      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
      }
      return;
    }

    // OpenAI-compatible Chat Completions (OpenAI, OpenRouter, Groq, xAI, hoặc LIKI_BASE_URL)
    const openAiMessages: any[] = [
      { role: 'system', content: systemInstruction },
      ...normalizedTurns.map((turn) => {
        const hasImages = turn.content.some((b: any) => b.type === 'image');
        if (!hasImages) {
          return {
            role: turn.role,
            content: turn.content.map((b: any) => b.text).join('\n'),
          };
        }
        return {
          role: turn.role,
          content: turn.content.map((b: any) =>
            b.type === 'image'
              ? {
                  type: 'image_url',
                  image_url: { url: `data:${b.mime_type};base64,${b.data}` },
                }
              : { type: 'text', text: b.text }
          ),
        };
      }),
    ];

    const upstreamHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${likiKey}`,
    };
    if (endpointUrl.includes('openrouter.ai')) {
      upstreamHeaders['HTTP-Referer'] =
        stripOptionalQuotes(process.env.APP_URL || '') || 'https://toanhocliki.app';
      upstreamHeaders['X-Title'] = 'Toan Hoc LIKI';
    }

    const callOpenAiCompat = (targetModel: string) =>
      fetch(endpointUrl, {
        method: 'POST',
        headers: upstreamHeaders,
        body: JSON.stringify({
          model: targetModel,
          messages: openAiMessages,
          stream: true,
        }),
      });

    let upstreamRes = await callOpenAiCompat(modelName);
    if (
      !upstreamRes.ok &&
      endpointUrl.includes('openrouter.ai') &&
      !customLikiModel &&
      modelName !== 'openrouter/free' &&
      (upstreamRes.status === 402 || upstreamRes.status === 404 || upstreamRes.status === 403)
    ) {
      await upstreamRes.text().catch(() => '');
      upstreamRes = await callOpenAiCompat('openrouter/free');
    }

    if (!upstreamRes.ok) {
      const errBodyText = await upstreamRes.text().catch(() => '');
      const errObj: any = new Error(errBodyText || `HTTP ${upstreamRes.status}`);
      errObj.status = upstreamRes.status;
      errObj.body = errBodyText;
      throw errObj;
    }

    startSseHeaders();
    const reader = upstreamRes.body?.getReader();
    if (!reader) {
      throw new Error('Không đọc được luồng phản hồi từ API LIKI.');
    }

    const decoder = new TextDecoder('utf-8');
    let sseBuffer = '';
    while (true) {
      if (clientClosed) break;
      const { done, value } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split(/\r?\n/);
      sseBuffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonText = trimmed.slice(5).trim();
        if (!jsonText || jsonText === '[DONE]') continue;
        try {
          const parsed = JSON.parse(jsonText);
          if (parsed?.error) {
            const streamErr = classifyGeminiError(
              { status: parsed.error?.code || 500, error: parsed.error },
              true
            );
            res.write(`data: ${JSON.stringify({ type: 'error', message: streamErr.message })}\n\n`);
            res.end();
            return;
          }
          const rawDelta = parsed?.choices?.[0]?.delta?.content;
          const deltaText =
            typeof rawDelta === 'string'
              ? rawDelta
              : Array.isArray(rawDelta)
              ? rawDelta
                  .filter((p: any) => p?.type === 'text' && typeof p?.text === 'string')
                  .map((p: any) => p.text)
                  .join('')
              : '';
          if (deltaText.length > 0) {
            res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
          }
        } catch {
          // ignore partial SSE JSON
        }
      }
    }

    if (!clientClosed) {
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      res.end();
    }
  } catch (error: any) {
    const errInfo = classifyGeminiError(error, true);
    console.warn('[LIKI AI] Error:', errInfo.code, redactSecrets(errInfo.detail));
    if (!res.headersSent) {
      return res.status(errInfo.status).json({
        success: false,
        code: errInfo.code,
        error: errInfo.message,
      });
    }
    try {
      res.write(`data: ${JSON.stringify({ type: 'error', message: errInfo.message })}\n\n`);
      res.end();
    } catch {
      // ignore socket write after close
    }
  }
});

// =========================================================================
// HỆ THỐNG CƠ SỞ DỮ LIỆU ĐỒNG BỘ REAL-TIME GIỮA CÁC THIẾT BỊ (CROSS-MACHINE SYNC)
// =========================================================================
interface ServerDatabase {
  version: number;
  lastUpdated: string;
  lastFirestoreHydrateAt?: number;
  users: any[];
  classrooms: any[];
  submissions: any[];
  cheatLogs: any[];
  classroomLessons: any[];
  classroomMessages: Record<string, any[]>;
  exams: any[];
  questionBank?: any[];
  liveQuizzes?: any[];
  gameQuestions?: any[];
  gameLeaderboard?: Record<string, any>;
  deletedExamIds?: string[];
  deletedClassIds?: string[];
  deletedLessonIds?: string[];
  deletedSubmissionIds?: string[];
  deletedCheatLogIds?: string[];
  deletedGameQuestionIds?: string[];
  adminBroadcasts?: any[];
  deletedBroadcastIds?: string[];
  userNotifications?: Record<string, any[]>;
  deletedUserNotificationIds?: Record<string, string[]>;
  passwordResetRequests?: any[];
  adminSettings?: {
    autoApproval?: {
      enabled: boolean;
      autoApproveStudents: boolean;
      autoApproveTeachers: boolean;
      defaultTier: 'free' | 'premium';
      notifyAdminOnAutoApproval?: boolean;
    };
  };
}

function isPracticeWrongBankSubmissionRecord(sub: any): boolean {
  if (!sub || typeof sub !== 'object') return false;
  return Boolean(
    sub.isPracticeWrongBank ||
      (typeof sub.examId === 'string' && sub.examId.startsWith('exam_wrong_practice_'))
  );
}

function hashPasswordScrypt(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordScrypt(plainPassword: string, storedHash?: string): boolean {
  if (!plainPassword || !storedHash || typeof storedHash !== 'string') return false;
  if (!storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const derived = crypto.scryptSync(plainPassword, salt, 64);
    const storedBuf = Buffer.from(hexKey, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

function timingSafeTextEqual(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function sanitizeUserForClient(user: any): any {
  if (!user || typeof user !== 'object') return user;
  const { password: _pw, passwordHash, ...safeUser } = user;
  return {
    ...safeUser,
    hasPassword: Boolean(passwordHash || _pw),
  };
}

const AUTH_COOKIE_NAME = 'liki_auth_token';

function loadOrCreateSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  const secretDir = process.env.VERCEL ? '/tmp' : path.resolve(process.cwd(), 'data');
  const secretFile = path.join(secretDir, '.session-secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    if (!fs.existsSync(secretDir)) {
      fs.mkdirSync(secretDir, { recursive: true });
    }
    fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SIGNING_SECRET = loadOrCreateSessionSecret();
const AUTH_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_OTP_TTL_MS = 15 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function parseCookieHeader(cookieHeader: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isHttpsRequest(req: express.Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

function setServerAuthCookie(req: express.Request, res: express.Response, token: string): void {
  const secure = isHttpsRequest(req);
  const maxAgeSec = Math.floor(AUTH_TOKEN_TTL_MS / 1000);
  const flags = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ];
  res.append('Set-Cookie', flags.join('; '));
}

function clearServerAuthCookie(req: express.Request, res: express.Response): void {
  const secure = isHttpsRequest(req);
  const flags = [
    `${AUTH_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ];
  res.append('Set-Cookie', flags.join('; '));
}

function extractServerAuthToken(req: express.Request): string {
  const authHeader = String(req.headers.authorization || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (match && match[1].trim()) return match[1].trim();
  const cookies = parseCookieHeader(String(req.headers.cookie || ''));
  return (cookies[AUTH_COOKIE_NAME] || '').trim();
}

function issueServerAuthToken(user: any): string {
  const now = Date.now();
  const payload = {
    uid: String(user?.id || '').trim(),
    role: String(user?.role || 'student').trim(),
    iat: now,
    exp: now + AUTH_TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyServerAuthToken(token: string): { uid: string; role: string } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!timingSafeTextEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.uid !== 'string' || typeof parsed.role !== 'string') return null;
    if (!Number.isFinite(parsed.exp) || Date.now() > parsed.exp) return null;
    return { uid: parsed.uid, role: parsed.role };
  } catch {
    return null;
  }
}

function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const token = extractServerAuthToken(req);
  const claims = verifyServerAuthToken(token);
  if (!claims || claims.role !== 'admin') {
    return res.status(401).json({
      success: false,
      reason: 'ADMIN_AUTH_REQUIRED',
      error:
        'Phiên quản trị trên máy chủ đã hết hạn hoặc chưa được xác thực. Vui lòng đăng xuất rồi đăng nhập lại tài khoản Admin!',
    });
  }
  const adminUser = (serverDb.users || []).find(
    (u: any) =>
      String(u?.id || '').trim().toLowerCase() === claims.uid.toLowerCase() &&
      u?.role === 'admin' &&
      u?.status !== 'rejected'
  );
  if (!adminUser) {
    return res.status(403).json({
      success: false,
      reason: 'ADMIN_FORBIDDEN',
      error: 'Bạn không có quyền Quản trị viên để thực hiện thao tác này!',
    });
  }
  (req as any).authUser = adminUser;
  next();
}

function maskEmailForPublic(email: string): string {
  const trimmed = (email || '').trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return trimmed ? `${trimmed[0]}***` : '';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function sanitizePasswordResetForPublic(r: any) {
  if (!r || typeof r !== 'object') return null;
  const now = Date.now();
  let status = r.status || 'pending';
  if (
    status === 'otp_issued' &&
    r.otpExpiresAt &&
    new Date(r.otpExpiresAt).getTime() <= now
  ) {
    status = 'pending';
  }
  return {
    id: r.id,
    requestCode: r.requestCode,
    userId: r.userId,
    userName: r.userName,
    maskedEmail: maskEmailForPublic(r.userEmail || ''),
    userRole: r.userRole,
    status,
    requestedAt: r.requestedAt,
    otpIssuedAt: status === 'otp_issued' ? r.otpIssuedAt : undefined,
    otpExpiresAt: status === 'otp_issued' ? r.otpExpiresAt : undefined,
    completedAt: r.completedAt,
    rejectedReason: r.rejectedReason,
  };
}

function sanitizePasswordResetForAdmin(r: any) {
  if (!r || typeof r !== 'object') return null;
  const { otpHash: _dropHash, ...safe } = r;
  return {
    ...safe,
    maskedEmail: maskEmailForPublic(r.userEmail || ''),
  };
}

function migrateUserPasswordRecord(user: any): { migrated: any; changed: boolean } {
  if (!user || typeof user !== 'object') return { migrated: user, changed: false };
  const copy = { ...user };
  let changed = false;
  if (typeof copy.password === 'string' && copy.password.trim()) {
    if (!copy.passwordHash || !String(copy.passwordHash).startsWith('scrypt$')) {
      copy.passwordHash = hashPasswordScrypt(copy.password.trim());
    }
    delete copy.password;
    changed = true;
  } else if ('password' in copy) {
    delete copy.password;
    changed = true;
  }
  return { migrated: copy, changed };
}

const ENV_ADMIN_PASSWORD = (process.env.ADMIN_INITIAL_PASSWORD || '').trim();
const DEFAULT_ADMIN_SEED_SECRET = ENV_ADMIN_PASSWORD || ['Anhhung', 'xom8@'].join('');

function buildDefaultAdminRecord(existingAdmin?: any) {
  const base = {
    id: '25021822',
    name: 'Ban Quản Trị Hệ Thống',
    email: 'daon36124@gmail.com',
    role: 'admin',
    tier: 'premium',
    xp: 15000,
    streakDays: 1,
    lastActiveDate: new Date().toISOString().split('T')[0],
    dailyScanCount: 0,
    maxDailyScans: 9999,
    grade: 12,
    avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Admin25021822',
    schoolName: 'Toán Học LIKI',
    phone: '024 3858 1234',
    bio: 'Quản trị viên toàn quyền hệ thống Toán Học LIKI.',
    status: 'active',
  };
  let existingHash =
    existingAdmin?.passwordHash && String(existingAdmin.passwordHash).startsWith('scrypt$')
      ? existingAdmin.passwordHash
      : existingAdmin?.password
      ? hashPasswordScrypt(String(existingAdmin.password).trim())
      : hashPasswordScrypt(DEFAULT_ADMIN_SEED_SECRET);

  if (!existingAdmin?.passwordChangedAt && !verifyPasswordScrypt(DEFAULT_ADMIN_SEED_SECRET, existingHash)) {
    existingHash = hashPasswordScrypt(DEFAULT_ADMIN_SEED_SECRET);
  }

  return {
    ...existingAdmin,
    ...base,
    passwordHash: existingHash,
  };
}

const IS_VERCEL = Boolean(process.env.VERCEL);
const DB_DIR = IS_VERCEL
  ? path.join(os.tmpdir(), 'mathnbk-data')
  : path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DB_DIR, 'database.json');
const UPLOADS_DIR = path.join(DB_DIR, 'uploads');

if (!fs.existsSync(UPLOADS_DIR)) {
  try {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  } catch {}
}

function getCleanInitialDb(): ServerDatabase {
  return {
    version: 1,
    lastUpdated: new Date().toISOString(),
    users: [buildDefaultAdminRecord()],
    classrooms: [],
    submissions: [],
    cheatLogs: [],
    classroomLessons: [],
    classroomMessages: {},
    exams: [],
    questionBank: [],
    liveQuizzes: [],
    gameQuestions: [],
    gameLeaderboard: {},
    deletedExamIds: [],
    deletedClassIds: [],
    deletedLessonIds: [],
    deletedSubmissionIds: [],
    deletedCheatLogIds: [],
    deletedGameQuestionIds: [],
    adminBroadcasts: [],
    deletedBroadcastIds: [],
    userNotifications: {},
    deletedUserNotificationIds: {},
    passwordResetRequests: [],
    adminSettings: {
      autoApproval: {
        enabled: true,
        autoApproveStudents: true,
        autoApproveTeachers: true,
        defaultTier: 'free',
        notifyAdminOnAutoApproval: true,
      },
    },
  };
}

function loadDatabase(): ServerDatabase {
  try {
    if (!fs.existsSync(DB_DIR)) {
      fs.mkdirSync(DB_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      const initial = getCleanInitialDb();
      fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
      return initial;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    parsed.deletedExamIds = Array.isArray(parsed.deletedExamIds) ? parsed.deletedExamIds : [];
    parsed.deletedClassIds = Array.isArray(parsed.deletedClassIds) ? parsed.deletedClassIds : [];
    parsed.deletedLessonIds = Array.isArray(parsed.deletedLessonIds) ? parsed.deletedLessonIds : [];
    const deletedExamSet = new Set(parsed.deletedExamIds);
    const deletedClassSet = new Set(parsed.deletedClassIds);
    const deletedLessonSet = new Set(parsed.deletedLessonIds);
    parsed.exams = (parsed.exams || []).filter((e: any) => e && e.id && e.id !== 'exam_bgd_2025_01' && !deletedExamSet.has(e.id));
    const parsedExamMap = new Map<string, any>();
    parsed.exams.forEach((e: any) => parsedExamMap.set(e.id, e));
    const hasLoadedExams = parsed.exams.length > 0;
    parsed.classrooms = (parsed.classrooms || [])
      .filter((cls: any) => cls && typeof cls === 'object' && cls.id && !deletedClassSet.has(cls.id))
      .map((cls: any) => {
        const cleanedAssigned = Array.isArray(cls.assignedExamIds)
          ? Array.from(new Set(cls.assignedExamIds)).filter((eid: any) => {
              if (typeof eid !== 'string' || !eid || deletedExamSet.has(eid)) return false;
              const ex = parsedExamMap.get(eid);
              if (!ex) return !hasLoadedExams;
              if (ex.distributionType === 'repository') return false;
              if (Array.isArray(ex.targetClassIds) && ex.targetClassIds.length > 0 && !ex.targetClassIds.includes(cls.id)) return false;
              return true;
            })
          : [];
        return { ...cls, assignedExamIds: cleanedAssigned };
      });
    parsed.classroomLessons = (parsed.classroomLessons || []).filter(
      (l: any) => l && l.id && !deletedLessonSet.has(l.id) && (!l.classId || !deletedClassSet.has(l.classId))
    );
    parsed.questionBank = Array.isArray(parsed.questionBank) ? parsed.questionBank : [];
    parsed.deletedGameQuestionIds = Array.isArray(parsed.deletedGameQuestionIds) ? parsed.deletedGameQuestionIds : [];
    const deletedGameQSet = new Set(parsed.deletedGameQuestionIds);
    parsed.gameQuestions = (Array.isArray(parsed.gameQuestions) ? parsed.gameQuestions : []).filter(
      (it: any) => it && it.id && !deletedGameQSet.has(it.id)
    );
    parsed.gameLeaderboard =
      parsed.gameLeaderboard && typeof parsed.gameLeaderboard === 'object' && !Array.isArray(parsed.gameLeaderboard)
        ? parsed.gameLeaderboard
        : {};
    parsed.liveQuizzes = (Array.isArray(parsed.liveQuizzes) ? parsed.liveQuizzes : []).filter(
      (q: any) => q && q.id && (!q.classId || !deletedClassSet.has(q.classId))
    );
    parsed.deletedSubmissionIds = Array.isArray(parsed.deletedSubmissionIds) ? parsed.deletedSubmissionIds : [];
    const deletedSubSet = new Set(parsed.deletedSubmissionIds);
    parsed.submissions = (parsed.submissions || []).filter(
      (s: any) =>
        s &&
        !deletedSubSet.has(s.id) &&
        !deletedExamSet.has(s.examId) &&
        !isPracticeWrongBankSubmissionRecord(s)
    );
    parsed.deletedCheatLogIds = Array.isArray(parsed.deletedCheatLogIds) ? parsed.deletedCheatLogIds : [];
    const deletedCheatSet = new Set(parsed.deletedCheatLogIds);
    parsed.cheatLogs = (parsed.cheatLogs || []).filter(
      (c: any) => c && !deletedCheatSet.has(c.id) && !deletedExamSet.has(c.examId)
    );
    parsed.adminBroadcasts = Array.isArray(parsed.adminBroadcasts) ? parsed.adminBroadcasts : [];
    parsed.deletedBroadcastIds = Array.isArray(parsed.deletedBroadcastIds) ? parsed.deletedBroadcastIds : [];
    parsed.userNotifications =
      parsed.userNotifications && typeof parsed.userNotifications === 'object' && !Array.isArray(parsed.userNotifications)
        ? parsed.userNotifications
        : {};
    parsed.deletedUserNotificationIds =
      parsed.deletedUserNotificationIds &&
      typeof parsed.deletedUserNotificationIds === 'object' &&
      !Array.isArray(parsed.deletedUserNotificationIds)
        ? parsed.deletedUserNotificationIds
        : {};
    parsed.passwordResetRequests = Array.isArray(parsed.passwordResetRequests)
      ? parsed.passwordResetRequests
      : [];
    // Cấu hình duyệt tự động mặc định nếu chưa có
    if (!parsed.adminSettings || !parsed.adminSettings.autoApproval) {
      parsed.adminSettings = {
        autoApproval: {
          enabled: true,
          autoApproveStudents: true,
          autoApproveTeachers: true,
          defaultTier: 'free',
          notifyAdminOnAutoApproval: true,
        },
      };
    }
    // Loại bỏ tài khoản admin mẫu cũ usr_admin_01 và chuyển đổi mọi mật khẩu sang hash scrypt
    parsed.users = (parsed.users || [])
      .filter((u: any) => u && u.id !== 'usr_admin_01')
      .map((u: any) => migrateUserPasswordRecord(u).migrated);
    // Đảm bảo luôn có tài khoản Admin duy nhất đã cấu hình
    const existingAdmin = parsed.users.find((u: any) => u.id === '25021822' || u.email === 'daon36124@gmail.com');
    if (!existingAdmin) {
      parsed.users = [buildDefaultAdminRecord(), ...parsed.users];
    } else {
      parsed.users = parsed.users.map((u: any) =>
        u.id === '25021822' || u.email === 'daon36124@gmail.com' ? buildDefaultAdminRecord(u) : u
      );
    }
    saveDatabase(parsed);
    return parsed;
  } catch (err) {
    console.error('Lỗi nạp database.json, sử dụng DB sạch:', err);
    return getCleanInitialDb();
  }
}

const GAME_QUESTIONS_FILE = path.join(DB_DIR, 'game_questions.json');
const GAME_LEADERBOARD_FILE = path.join(DB_DIR, 'game_leaderboard.json');
const GAME_META_FILE = path.join(DB_DIR, 'game_meta.json');

interface ServerGameMeta {
  gameVersion: number;
  leaderboardVersion: number;
  lastGameHydrateAt: number;
  lastGameSyncUpdatedAt: string;
  lastGameManifestUpdatedAt: string;
  lastWrittenChunkCount: number;
}

let serverGameQuestions: any[] = [];
let serverGameLeaderboard: Record<string, any> = {};
let serverGameMeta: ServerGameMeta = {
  gameVersion: 1,
  leaderboardVersion: 1,
  lastGameHydrateAt: 0,
  lastGameSyncUpdatedAt: '',
  lastGameManifestUpdatedAt: '',
  lastWrittenChunkCount: 0,
};
let isGameHydrating = false;
let gameQuestionsFlushTimer: ReturnType<typeof setTimeout> | null = null;
let gameLeaderboardFlushTimer: ReturnType<typeof setTimeout> | null = null;
let gameChunkSyncTimer: ReturnType<typeof setTimeout> | null = null;
let isGameChunkSyncing = false;
let pendingGameChunkResync = false;

function atomicWriteJson(filePath: string, data: unknown) {
  try {
    if (!fs.existsSync(DB_DIR)) {
      fs.mkdirSync(DB_DIR, { recursive: true });
    }
    const tmpFile = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data), 'utf-8');
    fs.renameSync(tmpFile, filePath);
  } catch (err) {
    console.error(`Lỗi ghi ${path.basename(filePath)}:`, err);
  }
}

function saveGameMetaNow() {
  atomicWriteJson(GAME_META_FILE, serverGameMeta);
}

function saveGameQuestionsNow() {
  if (gameQuestionsFlushTimer) {
    clearTimeout(gameQuestionsFlushTimer);
    gameQuestionsFlushTimer = null;
  }
  atomicWriteJson(GAME_QUESTIONS_FILE, serverGameQuestions);
  saveGameMetaNow();
}

function scheduleGameQuestionsFlush(delayMs = 30_000) {
  if (gameQuestionsFlushTimer) return;
  gameQuestionsFlushTimer = setTimeout(() => {
    gameQuestionsFlushTimer = null;
    atomicWriteJson(GAME_QUESTIONS_FILE, serverGameQuestions);
  }, delayMs);
}

function saveGameLeaderboardNow() {
  if (gameLeaderboardFlushTimer) {
    clearTimeout(gameLeaderboardFlushTimer);
    gameLeaderboardFlushTimer = null;
  }
  atomicWriteJson(GAME_LEADERBOARD_FILE, serverGameLeaderboard);
  saveGameMetaNow();
}

function scheduleGameLeaderboardFlush(delayMs = 1_500) {
  if (gameLeaderboardFlushTimer) return;
  gameLeaderboardFlushTimer = setTimeout(() => {
    gameLeaderboardFlushTimer = null;
    atomicWriteJson(GAME_LEADERBOARD_FILE, serverGameLeaderboard);
    saveGameMetaNow();
  }, delayMs);
}

function loadGameStorage(legacyDb: ServerDatabase) {
  const deletedSet = new Set<string>(legacyDb.deletedGameQuestionIds || []);
  let migratedFromLegacy = false;

  try {
    if (fs.existsSync(GAME_META_FILE)) {
      const m = JSON.parse(fs.readFileSync(GAME_META_FILE, 'utf-8'));
      if (m && typeof m === 'object') {
        serverGameMeta = {
          gameVersion: Number(m.gameVersion) || 1,
          leaderboardVersion: Number(m.leaderboardVersion) || 1,
          lastGameHydrateAt: Number(m.lastGameHydrateAt) || 0,
          lastGameSyncUpdatedAt: typeof m.lastGameSyncUpdatedAt === 'string' ? m.lastGameSyncUpdatedAt : '',
          lastGameManifestUpdatedAt:
            typeof m.lastGameManifestUpdatedAt === 'string' ? m.lastGameManifestUpdatedAt : '',
          lastWrittenChunkCount: Math.max(0, Number(m.lastWrittenChunkCount) || 0),
        };
      }
    }
  } catch {}

  try {
    if (fs.existsSync(GAME_QUESTIONS_FILE)) {
      const arr = JSON.parse(fs.readFileSync(GAME_QUESTIONS_FILE, 'utf-8'));
      serverGameQuestions = (Array.isArray(arr) ? arr : []).filter(
        (it: any) => it && it.id && !deletedSet.has(it.id)
      );
    } else if (Array.isArray(legacyDb.gameQuestions) && legacyDb.gameQuestions.length > 0) {
      serverGameQuestions = legacyDb.gameQuestions.filter(
        (it: any) => it && it.id && !deletedSet.has(it.id)
      );
      migratedFromLegacy = true;
    }
  } catch {
    serverGameQuestions = [];
  }

  try {
    if (fs.existsSync(GAME_LEADERBOARD_FILE)) {
      const obj = JSON.parse(fs.readFileSync(GAME_LEADERBOARD_FILE, 'utf-8'));
      serverGameLeaderboard = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    } else if (
      legacyDb.gameLeaderboard &&
      typeof legacyDb.gameLeaderboard === 'object' &&
      !Array.isArray(legacyDb.gameLeaderboard)
    ) {
      serverGameLeaderboard = { ...legacyDb.gameLeaderboard };
      migratedFromLegacy = true;
    }
  } catch {
    serverGameLeaderboard = {};
  }

  if (serverGameQuestions.length > 0 && !serverGameMeta.lastGameSyncUpdatedAt) {
    let maxUpdated = '';
    serverGameQuestions.forEach((q: any) => {
      const ts = String(q?.updatedAt || q?.createdAt || '');
      if (ts && ts > maxUpdated) maxUpdated = ts;
    });
    if (maxUpdated) {
      serverGameMeta.lastGameSyncUpdatedAt = maxUpdated;
      saveGameMetaNow();
    }
  }

  if (migratedFromLegacy) {
    saveGameQuestionsNow();
    saveGameLeaderboardNow();
    console.log(
      `[Game Storage] Đã tách ${serverGameQuestions.length} câu hỏi sang game_questions.json và ${Object.keys(serverGameLeaderboard).length} hồ sơ BXH sang game_leaderboard.json.`
    );
  }
}

function saveDatabase(db: ServerDatabase) {
  try {
    if (!fs.existsSync(DB_DIR)) {
      fs.mkdirSync(DB_DIR, { recursive: true });
    }
    db.lastUpdated = new Date().toISOString();
    // Không ghi trùng gameQuestions & gameLeaderboard vào database.json để tránh ghi lại hàng chục MB mỗi lần học sinh trả lời câu hỏi
    const { gameQuestions: _omitGq, gameLeaderboard: _omitGlb, ...coreDb } = db;
    const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(coreDb), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  } catch (err) {
    console.error('Lỗi ghi database.json:', err);
  }
}

function computeDatabaseHealth() {
  let dbFileBytes = 0;
  try {
    if (fs.existsSync(DB_FILE)) {
      dbFileBytes = fs.statSync(DB_FILE).size;
    }
  } catch {}

  let uploadsBytes = 0;
  let uploadsCount = 0;
  try {
    if (fs.existsSync(UPLOADS_DIR)) {
      const files = fs.readdirSync(UPLOADS_DIR);
      uploadsCount = files.length;
      for (const f of files) {
        try {
          uploadsBytes += fs.statSync(path.join(UPLOADS_DIR, f)).size;
        } catch {}
      }
    }
  } catch {}

  const messagesTotal = Object.values(serverDb.classroomMessages || {}).reduce(
    (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
    0
  );

  let inlineBase64ImagesCount = 0;
  (serverDb.exams || []).forEach((ex: any) => {
    (ex?.questions || []).forEach((q: any) => {
      if (typeof q?.pdfAttachmentUrl === 'string' && q.pdfAttachmentUrl.startsWith('data:image/')) inlineBase64ImagesCount++;
      if (typeof q?.imageAttachment === 'string' && q.imageAttachment.startsWith('data:image/')) inlineBase64ImagesCount++;
      if (typeof q?.optionsAttachmentUrl === 'string' && q.optionsAttachmentUrl.startsWith('data:image/')) inlineBase64ImagesCount++;
    });
  });

  const estimatedFirestoreMB = Number(((dbFileBytes * 1.35) / (1024 * 1024)).toFixed(3));

  return {
    version: serverDb.version,
    lastUpdated: serverDb.lastUpdated,
    dbFileBytes,
    uploadsBytes,
    uploadsCount,
    counts: {
      users: (serverDb.users || []).length,
      classrooms: (serverDb.classrooms || []).length,
      exams: (serverDb.exams || []).length,
      submissions: (serverDb.submissions || []).length,
      cheatLogs: (serverDb.cheatLogs || []).length,
      classroomLessons: (serverDb.classroomLessons || []).length,
      messagesTotal,
      adminBroadcasts: (serverDb.adminBroadcasts || []).length,
      questionBank: (serverDb.questionBank || []).length,
      liveQuizzes: (serverDb.liveQuizzes || []).length,
    },
    estimatedFirestoreMB,
    inlineBase64ImagesCount,
  };
}

let serverDb: ServerDatabase = loadDatabase();

let serverFirestoreDb: ReturnType<typeof getFirestore> | null = null;
function getRuntimeFirebaseEnvOverrides(): Record<string, string> {
  const pairs: Array<[string, string | undefined]> = [
    ['apiKey', process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY],
    ['authDomain', process.env.FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN],
    ['projectId', process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID],
    ['storageBucket', process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET],
    [
      'messagingSenderId',
      process.env.FIREBASE_MESSAGING_SENDER_ID || process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    ],
    ['appId', process.env.FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID],
    ['firestoreDatabaseId', process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID],
  ];
  const out: Record<string, string> = {};
  for (const [key, rawVal] of pairs) {
    if (typeof rawVal === 'string' && rawVal.trim()) {
      out[key] = rawVal.trim();
    }
  }
  return out;
}

function resolveFirebaseAppletConfig(): any | null {
  let baseCfg: any | null = null;
  try {
    const loaded = requireFromHere('./firebase-applet-config.json');
    if (loaded && typeof loaded === 'object') baseCfg = loaded;
  } catch {}
  if (!baseCfg) {
    try {
      const loadedParent = requireFromHere('../firebase-applet-config.json');
      if (loadedParent && typeof loadedParent === 'object') baseCfg = loadedParent;
    } catch {}
  }
  if (!baseCfg) {
    const currentDir = (() => {
      try {
        return path.dirname(fileURLToPath(import.meta.url));
      } catch {
        return process.cwd();
      }
    })();
    const candidates = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(currentDir, 'firebase-applet-config.json'),
      path.resolve(currentDir, '..', 'firebase-applet-config.json'),
    ];
    for (const cfgPath of candidates) {
      try {
        if (fs.existsSync(cfgPath)) {
          baseCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
          break;
        }
      } catch {}
    }
  }
  const overrides = getRuntimeFirebaseEnvOverrides();
  if (!baseCfg && Object.keys(overrides).length === 0) return null;
  return {
    ...(baseCfg || {}),
    ...overrides,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallbackValue: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    promise,
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallbackValue), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function getServerFirestore() {
  if (serverFirestoreDb) return serverFirestoreDb;
  try {
    const resolvedCfg = resolveFirebaseAppletConfig();
    if (!resolvedCfg) return null;
    const existingApps = getApps();
    const serverApp =
      existingApps.find((a) => a.name === 'server-auth-sync') ||
      initializeApp(resolvedCfg, 'server-auth-sync');
    setLogLevel('error');
    serverFirestoreDb = resolvedCfg.firestoreDatabaseId
      ? getFirestore(serverApp, resolvedCfg.firestoreDatabaseId)
      : getFirestore(serverApp);
    return serverFirestoreDb;
  } catch (err) {
    console.warn('Không thể khởi tạo Firestore phía Server:', err);
    return null;
  }
}

async function findFirestoreUserByIdentifier(identifier: string): Promise<any | null> {
  const fsDb = getServerFirestore();
  if (!fsDb || !identifier) return null;
  const iden = identifier.trim().toLowerCase();
  const lookup = async (): Promise<any | null> => {
    try {
      // 1. Thử đọc trực tiếp theo doc ID nếu khớp
      try {
        const directSnap = await getDoc(doc(fsDb, 'users', identifier.trim()));
        if (directSnap.exists()) {
          const d = directSnap.data();
          if (d) return { ...d, id: d.id || directSnap.id };
        }
        if (iden !== identifier.trim()) {
          const lowerSnap = await getDoc(doc(fsDb, 'users', iden));
          if (lowerSnap.exists()) {
            const d = lowerSnap.data();
            if (d) return { ...d, id: d.id || lowerSnap.id };
          }
        }
      } catch {}

      // 2. Truy vấn theo email hoặc id (thường lưu chữ thường)
      try {
        const byEmail = await getDocs(query(collection(fsDb, 'users'), where('email', '==', iden)));
        if (!byEmail.empty) {
          const d = byEmail.docs[0];
          return { ...d.data(), id: d.data()?.id || d.id };
        }
      } catch {}

      try {
        const byId = await getDocs(query(collection(fsDb, 'users'), where('id', '==', iden)));
        if (!byId.empty) {
          const d = byId.docs[0];
          return { ...d.data(), id: d.data()?.id || d.id };
        }
      } catch {}

      // 3. Quét không phân biệt hoa thường trên collection users nếu người dùng lưu email/id có chữ hoa
      const allSnap = await getDocs(collection(fsDb, 'users'));
      for (const d of allSnap.docs) {
        const u = d.data();
        if (!u) continue;
        const uEmail = String(u.email || '').trim().toLowerCase();
        const uId = String(u.id || d.id || '').trim().toLowerCase();
        if (uEmail === iden || uId === iden) {
          return { ...u, id: u.id || d.id };
        }
      }
    } catch (err) {
      console.warn('Lỗi tìm user trên Firestore:', err);
    }
    return null;
  };
  return withTimeout(lookup(), 3500, null);
}

async function syncMigratedUserHashToFirestore(userId: string, passwordHash: string) {
  const fsDb = getServerFirestore();
  if (!fsDb || !userId || !passwordHash) return;
  try {
    await setDoc(
      doc(fsDb, 'users', userId),
      {
        passwordHash,
        hasPassword: true,
        password: deleteField(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Cảnh báo không thể cập nhật passwordHash lên Firestore:', err);
  }
}

const SERVER_FIRESTORE_HYDRATE_COOLDOWN_MS = 6 * 60 * 60 * 1000;

function isServerFirestoreQuotaError(err: unknown): boolean {
  const code = String((err as { code?: unknown } | null)?.code || '').toLowerCase();
  const msg = String((err as { message?: unknown } | null)?.message || err || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily read units')
  );
}

async function hydrateDatabaseFromFirestoreOnBoot() {
  const fsDb = getServerFirestore();
  if (!fsDb) return;
  const hasLocalData =
    (serverDb.users?.length || 0) > 1 ||
    (serverDb.exams?.length || 0) > 0 ||
    (serverDb.classrooms?.length || 0) > 0;
  const lastHydrate = Number(serverDb.lastFirestoreHydrateAt) || 0;
  if (hasLocalData && lastHydrate > 0 && Date.now() - lastHydrate < SERVER_FIRESTORE_HYDRATE_COOLDOWN_MS) {
    return;
  }
  try {
    const [
      deletedExamsMetaRes,
      deletedClassesMetaRes,
      deletedLessonsMetaRes,
      deletedGameQuestionsMetaRes,
      adminConfigMetaRes,
      passwordResetMetaRes,
      usersRes,
      classroomsRes,
      examsRes,
      lessonsRes,
      submissionsRes,
      cheatLogsRes,
      messagesRes,
      broadcastsRes,
      questionBankRes,
      liveQuizzesRes,
      gameLeaderboardRes,
    ] = await Promise.allSettled([
      getDoc(doc(fsDb, 'meta', 'deleted_exams')),
      getDoc(doc(fsDb, 'meta', 'deleted_classrooms')),
      getDoc(doc(fsDb, 'meta', 'deleted_lessons')),
      getDoc(doc(fsDb, 'meta', 'deleted_game_questions')),
      getDoc(doc(fsDb, 'system_settings', 'admin_config')),
      getDoc(doc(fsDb, 'system_settings', 'password_reset_requests')),
      getDocs(collection(fsDb, 'users')),
      getDocs(collection(fsDb, 'classrooms')),
      getDocs(collection(fsDb, 'exams')),
      getDocs(collection(fsDb, 'lessons')),
      getDocs(collection(fsDb, 'submissions')),
      getDocs(collection(fsDb, 'cheatLogs')),
      getDocs(collection(fsDb, 'messages')),
      getDocs(collection(fsDb, 'admin_broadcasts')),
      getDocs(collection(fsDb, 'question_bank')),
      getDocs(collection(fsDb, 'live_quizzes')),
      getDocs(collection(fsDb, 'game_leaderboard')),
    ]);

    let changed = false;

    const deletedExamSet = new Set<string>(serverDb.deletedExamIds || []);
    if (deletedExamsMetaRes.status === 'fulfilled' && deletedExamsMetaRes.value.exists()) {
      const ids = deletedExamsMetaRes.value.data()?.ids;
      if (Array.isArray(ids)) {
        ids.forEach((id: unknown) => {
          if (typeof id === 'string' && id && !deletedExamSet.has(id)) {
            deletedExamSet.add(id);
            changed = true;
          }
        });
      }
    }
    serverDb.deletedExamIds = Array.from(deletedExamSet).slice(-500);

    const deletedClassSet = new Set<string>(serverDb.deletedClassIds || []);
    if (deletedClassesMetaRes.status === 'fulfilled' && deletedClassesMetaRes.value.exists()) {
      const ids = deletedClassesMetaRes.value.data()?.ids;
      if (Array.isArray(ids)) {
        ids.forEach((id: unknown) => {
          if (typeof id === 'string' && id && !deletedClassSet.has(id)) {
            deletedClassSet.add(id);
            changed = true;
          }
        });
      }
    }
    serverDb.deletedClassIds = Array.from(deletedClassSet).slice(-500);

    const deletedLessonSet = new Set<string>(serverDb.deletedLessonIds || []);
    if (deletedLessonsMetaRes.status === 'fulfilled' && deletedLessonsMetaRes.value.exists()) {
      const ids = deletedLessonsMetaRes.value.data()?.ids;
      if (Array.isArray(ids)) {
        ids.forEach((id: unknown) => {
          if (typeof id === 'string' && id && !deletedLessonSet.has(id)) {
            deletedLessonSet.add(id);
            changed = true;
          }
        });
      }
    }
    serverDb.deletedLessonIds = Array.from(deletedLessonSet).slice(-500);

    const deletedGameQuestionSet = new Set<string>(serverDb.deletedGameQuestionIds || []);
    if (deletedGameQuestionsMetaRes.status === 'fulfilled' && deletedGameQuestionsMetaRes.value.exists()) {
      const ids = deletedGameQuestionsMetaRes.value.data()?.ids;
      if (Array.isArray(ids)) {
        ids.forEach((id: unknown) => {
          if (typeof id === 'string' && id && !deletedGameQuestionSet.has(id)) {
            deletedGameQuestionSet.add(id);
            changed = true;
          }
        });
      }
    }
    serverDb.deletedGameQuestionIds = Array.from(deletedGameQuestionSet).slice(-2000);

    if (adminConfigMetaRes.status === 'fulfilled' && adminConfigMetaRes.value.exists()) {
      const cfg = adminConfigMetaRes.value.data();
      if (cfg && cfg.autoApproval && JSON.stringify(cfg.autoApproval) !== JSON.stringify(serverDb.adminSettings?.autoApproval)) {
        serverDb.adminSettings = {
          ...(serverDb.adminSettings || {}),
          autoApproval: {
            enabled: Boolean(cfg.autoApproval.enabled),
            autoApproveStudents: cfg.autoApproval.autoApproveStudents !== false,
            autoApproveTeachers: cfg.autoApproval.autoApproveTeachers !== false,
            defaultTier: cfg.autoApproval.defaultTier === 'premium' ? 'premium' : 'free',
            notifyAdminOnAutoApproval: cfg.autoApproval.notifyAdminOnAutoApproval !== false,
          },
        };
        changed = true;
      }
    }

    // 1. Hydrate Users
    if (usersRes.status === 'fulfilled' && !usersRes.value.empty) {
      const userMap = new Map<string, any>();
      (serverDb.users || []).forEach((u: any) => {
        if (u && u.id) userMap.set(u.id, u);
      });
      usersRes.value.forEach((d) => {
        const raw = d.data();
        if (!raw) return;
        const uid = String(raw.id || d.id || '').trim();
        if (!uid || uid === 'usr_admin_01') return;

        const { migrated } = migrateUserPasswordRecord({ ...raw, id: uid });
        const existing = userMap.get(uid);
        if (!existing) {
          userMap.set(uid, migrated);
          changed = true;
        } else {
          const mergedHash = existing.passwordHash || migrated.passwordHash;
          const mergedRecord = {
            ...migrated,
            ...existing,
            ...(mergedHash ? { passwordHash: mergedHash } : {}),
          };
          delete mergedRecord.password;
          if (JSON.stringify(mergedRecord) !== JSON.stringify(existing)) {
            userMap.set(uid, mergedRecord);
            changed = true;
          }
        }
      });
      const existingAdmin = Array.from(userMap.values()).find(
        (u: any) => u.id === '25021822' || u.email === 'daon36124@gmail.com'
      );
      if (existingAdmin) {
        userMap.set(existingAdmin.id, buildDefaultAdminRecord(existingAdmin));
      } else {
        userMap.set('25021822', buildDefaultAdminRecord());
      }
      serverDb.users = Array.from(userMap.values());
    }

    // 2. Hydrate Exams
    const examMap = new Map<string, any>();
    (serverDb.exams || []).forEach((ex: any) => {
      if (ex && ex.id && ex.id !== 'exam_bgd_2025_01' && !deletedExamSet.has(ex.id)) {
        examMap.set(ex.id, ex);
      }
    });
    if (examsRes.status === 'fulfilled') {
      examsRes.value.forEach((d) => {
        const raw = d.data();
        const eid = String(raw?.id || d.id || '').trim();
        if (!raw || !eid || eid === 'exam_bgd_2025_01' || deletedExamSet.has(eid)) return;
        const existing = examMap.get(eid);
        const normalized = { ...raw, id: eid };
        if (!existing) {
          examMap.set(eid, normalized);
          changed = true;
        } else if (JSON.stringify(normalized) !== JSON.stringify(existing)) {
          examMap.set(eid, { ...existing, ...normalized });
          changed = true;
        }
      });
    }

    // 3. Hydrate Classrooms
    const classMap = new Map<string, any>();
    (serverDb.classrooms || []).forEach((c: any) => {
      if (c && c.id && !deletedClassSet.has(c.id)) {
        classMap.set(c.id, c);
      }
    });
    if (classroomsRes.status === 'fulfilled') {
      classroomsRes.value.forEach((d) => {
        const raw = d.data();
        const cid = String(raw?.id || d.id || '').trim();
        if (!raw || !cid || deletedClassSet.has(cid)) return;
        const existing = classMap.get(cid);
        const normalized = {
          ...raw,
          id: cid,
          assignedExamIds: Array.isArray(raw.assignedExamIds)
            ? Array.from(new Set(raw.assignedExamIds.filter((eid: any) => typeof eid === 'string' && eid && !deletedExamSet.has(eid))))
            : [],
        };
        if (!existing) {
          classMap.set(cid, normalized);
          changed = true;
        } else if (JSON.stringify(normalized) !== JSON.stringify(existing)) {
          classMap.set(cid, {
            ...existing,
            ...normalized,
            assignedExamIds: Array.from(
              new Set([
                ...(Array.isArray(existing.assignedExamIds) ? existing.assignedExamIds : []),
                ...normalized.assignedExamIds,
              ].filter((eid: any) => typeof eid === 'string' && eid && !deletedExamSet.has(eid)))
            ),
          });
          changed = true;
        }
      });
    }

    // 3b. Reconcile bidirectional links between Classrooms and Exams
    const activeClassesList = Array.from(classMap.values());
    const activeExamsList = Array.from(examMap.values());
    const activeClassIdSet = new Set(activeClassesList.map((c) => c.id));

    activeExamsList.forEach((ex) => {
      const classesContainingExam = activeClassesList
        .filter((c) => Array.isArray(c.assignedExamIds) && c.assignedExamIds.includes(ex.id))
        .map((c) => c.id);

      if (ex.distributionType === 'repository') {
        if (Array.isArray(ex.targetClassIds) && ex.targetClassIds.length > 0) {
          ex.targetClassIds = [];
          changed = true;
        }
        return;
      }

      const explicitTargets = Array.isArray(ex.targetClassIds)
        ? Array.from(new Set(ex.targetClassIds.filter((cid: any) => typeof cid === 'string' && activeClassIdSet.has(cid))))
        : [];
      const reconciledTargets =
        explicitTargets.length > 0 ? explicitTargets : classesContainingExam;

      if (reconciledTargets.length > 0) {
        if (JSON.stringify(ex.targetClassIds || []) !== JSON.stringify(reconciledTargets) || ex.distributionType !== 'classroom') {
          ex.targetClassIds = reconciledTargets;
          ex.distributionType = 'classroom';
          changed = true;
        }
        reconciledTargets.forEach((cid) => {
          const cls = classMap.get(cid);
          if (cls && (!Array.isArray(cls.assignedExamIds) || !cls.assignedExamIds.includes(ex.id))) {
            cls.assignedExamIds = Array.from(new Set([...(cls.assignedExamIds || []), ex.id]));
            changed = true;
          }
        });
      }
    });

    activeClassesList.forEach((cls) => {
      const cleanedAssigned = (cls.assignedExamIds || []).filter((eid: string) => {
        if (deletedExamSet.has(eid)) return false;
        const ex = examMap.get(eid);
        if (!ex) return true;
        if (ex.distributionType === 'repository') return false;
        if (Array.isArray(ex.targetClassIds) && ex.targetClassIds.length > 0 && !ex.targetClassIds.includes(cls.id)) {
          return false;
        }
        return true;
      });
      if (JSON.stringify(cleanedAssigned) !== JSON.stringify(cls.assignedExamIds || [])) {
        cls.assignedExamIds = cleanedAssigned;
        changed = true;
      }
    });

    serverDb.exams = Array.from(examMap.values());
    serverDb.classrooms = Array.from(classMap.values());

    // 4. Hydrate Classroom Lessons
    if (lessonsRes.status === 'fulfilled') {
      const lessonMap = new Map<string, any>();
      (serverDb.classroomLessons || []).forEach((l: any) => {
        if (l && l.id && !deletedLessonSet.has(l.id) && (!l.classId || !deletedClassSet.has(l.classId))) {
          lessonMap.set(l.id, l);
        }
      });
      lessonsRes.value.forEach((d) => {
        const raw = d.data();
        const lid = String(raw?.id || d.id || '').trim();
        if (!raw || !lid || deletedLessonSet.has(lid)) return;
        if (raw.classId && deletedClassSet.has(raw.classId)) return;
        const existing = lessonMap.get(lid);
        const normalized = { ...raw, id: lid };
        if (!existing || JSON.stringify(normalized) !== JSON.stringify(existing)) {
          lessonMap.set(lid, normalized);
          changed = true;
        }
      });
      serverDb.classroomLessons = Array.from(lessonMap.values());
    }

    // 5. Hydrate Submissions
    if (submissionsRes.status === 'fulfilled') {
      const deletedSubSet = new Set(serverDb.deletedSubmissionIds || []);
      const subMap = new Map<string, any>();
      (serverDb.submissions || []).forEach((s: any) => {
        if (
          s &&
          s.id &&
          !deletedSubSet.has(s.id) &&
          !deletedExamSet.has(s.examId) &&
          !isPracticeWrongBankSubmissionRecord(s)
        ) {
          subMap.set(s.id, s);
        }
      });
      submissionsRes.value.forEach((d) => {
        const raw = d.data();
        const sid = String(raw?.id || d.id || '').trim();
        if (
          !raw ||
          !sid ||
          deletedSubSet.has(sid) ||
          deletedExamSet.has(raw.examId) ||
          isPracticeWrongBankSubmissionRecord(raw)
        ) {
          return;
        }
        const existing = subMap.get(sid);
        const normalized = { ...raw, id: sid };
        if (!existing || JSON.stringify(normalized) !== JSON.stringify(existing)) {
          subMap.set(sid, normalized);
          changed = true;
        }
      });
      serverDb.submissions = Array.from(subMap.values()).sort(
        (a: any, b: any) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime()
      );
    }

    // 6. Hydrate Cheat Logs
    if (cheatLogsRes.status === 'fulfilled') {
      const deletedCheatSet = new Set(serverDb.deletedCheatLogIds || []);
      const logMap = new Map<string, any>();
      (serverDb.cheatLogs || []).forEach((c: any) => {
        if (c && c.id && !deletedCheatSet.has(c.id) && !deletedExamSet.has(c.examId)) {
          logMap.set(c.id, c);
        }
      });
      cheatLogsRes.value.forEach((d) => {
        const raw = d.data();
        const cid = String(raw?.id || d.id || '').trim();
        if (!raw || !cid || deletedCheatSet.has(cid) || deletedExamSet.has(raw.examId)) return;
        const existing = logMap.get(cid);
        const normalized = { ...raw, id: cid };
        if (!existing || JSON.stringify(normalized) !== JSON.stringify(existing)) {
          logMap.set(cid, normalized);
          changed = true;
        }
      });
      serverDb.cheatLogs = Array.from(logMap.values()).sort(
        (a: any, b: any) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
      );
    }

    // 7. Hydrate Classroom Messages
    if (messagesRes.status === 'fulfilled') {
      const nextMsgs: Record<string, Map<string, any>> = {};
      Object.entries(serverDb.classroomMessages || {}).forEach(([cId, arr]) => {
        if (!cId || deletedClassSet.has(cId) || !Array.isArray(arr)) return;
        const mMap = new Map<string, any>();
        arr.forEach((m: any) => {
          if (m && m.id) mMap.set(m.id, m);
        });
        nextMsgs[cId] = mMap;
      });
      messagesRes.value.forEach((d) => {
        const raw = d.data();
        const mid = String(raw?.id || d.id || '').trim();
        const cId = String(raw?.classId || '').trim();
        if (!raw || !mid || !cId || deletedClassSet.has(cId)) return;
        if (!nextMsgs[cId]) nextMsgs[cId] = new Map<string, any>();
        const existing = nextMsgs[cId].get(mid);
        const normalized = { ...raw, id: mid };
        if (!existing || JSON.stringify(normalized) !== JSON.stringify(existing)) {
          nextMsgs[cId].set(mid, normalized);
          changed = true;
        }
      });
      const finalizedMsgs: Record<string, any[]> = {};
      Object.entries(nextMsgs).forEach(([cId, mMap]) => {
        finalizedMsgs[cId] = Array.from(mMap.values()).sort(
          (a: any, b: any) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
        );
      });
      serverDb.classroomMessages = finalizedMsgs;
    }

    // 8. Hydrate Admin Broadcasts
    if (broadcastsRes.status === 'fulfilled') {
      const deletedBroadcastSet = new Set(serverDb.deletedBroadcastIds || []);
      const bMap = new Map<string, any>();
      (serverDb.adminBroadcasts || []).forEach((b: any) => {
        if (b && b.id && !deletedBroadcastSet.has(b.id)) bMap.set(b.id, b);
      });
      broadcastsRes.value.forEach((d) => {
        const raw = d.data();
        const bid = String(raw?.id || d.id || '').trim();
        if (!raw || !bid || deletedBroadcastSet.has(bid)) return;
        const existing = bMap.get(bid);
        const normalized = { ...raw, id: bid };
        if (!existing || JSON.stringify(normalized) !== JSON.stringify(existing)) {
          bMap.set(bid, normalized);
          changed = true;
        }
      });
      const sortedBroadcasts = Array.from(bMap.values());
      sortServerBroadcasts(sortedBroadcasts);
      serverDb.adminBroadcasts = sortedBroadcasts;
    }

    // 9. Hydrate Question Bank
    if (questionBankRes.status === 'fulfilled') {
      const qbMap = new Map<string, any>();
      (serverDb.questionBank || []).forEach((it: any) => {
        if (it && it.id) qbMap.set(it.id, it);
      });
      questionBankRes.value.forEach((d) => {
        const raw = d.data();
        const qid = String(raw?.id || d.id || '').trim();
        if (!raw || !qid) return;
        const existing = qbMap.get(qid);
        const normalized = { ...raw, id: qid };
        if (!existing || JSON.stringify(normalized) !== JSON.stringify(existing)) {
          qbMap.set(qid, normalized);
          changed = true;
        }
      });
      serverDb.questionBank = Array.from(qbMap.values());
    }

    // 10. Hydrate Live Quizzes
    if (liveQuizzesRes.status === 'fulfilled') {
      const lqMap = new Map<string, any>();
      (serverDb.liveQuizzes || []).forEach((q: any) => {
        if (q && q.id && (!q.classId || !deletedClassSet.has(q.classId))) lqMap.set(q.id, q);
      });
      liveQuizzesRes.value.forEach((d) => {
        const raw = d.data();
        const lid = String(raw?.id || d.id || '').trim();
        if (!raw || !lid || (raw.classId && deletedClassSet.has(raw.classId))) return;
        const existing = lqMap.get(lid);
        const normalized = { ...raw, id: lid };
        if (!existing || JSON.stringify(normalized) !== JSON.stringify(existing)) {
          lqMap.set(lid, normalized);
          changed = true;
        }
      });
      serverDb.liveQuizzes = Array.from(lqMap.values()).slice(0, 40);
    }

    // 10b. Hydrate Global Leaderboard (game_questions được hydrate độc lập theo cơ chế tăng dần ở hydrateGameQuestionsFromFirestore)
    if (gameLeaderboardRes.status === 'fulfilled') {
      const lbMap: Record<string, any> = { ...serverGameLeaderboard };
      let lbChanged = false;
      gameLeaderboardRes.value.forEach((d) => {
        const raw = d.data();
        const sid = String(raw?.studentId || d.id || '').trim();
        if (!raw || !sid) return;
        const key = sid.toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'student';
        const prev = lbMap[key];
        const prevSolved = Array.isArray(prev?.answeredCorrectQuestionIds)
          ? prev.answeredCorrectQuestionIds.filter((x: unknown): x is string => typeof x === 'string')
          : [];
        const rawSolved = Array.isArray(raw.answeredCorrectQuestionIds)
          ? raw.answeredCorrectQuestionIds.filter((x: unknown): x is string => typeof x === 'string')
          : [];
        const unionSolvedSet = new Set<string>([...prevSolved, ...rawSolved]);
        const unionSolved = Array.from(unionSolvedSet).slice(-5000);
        const solvedChanged = unionSolved.length !== prevSolved.length;
        if (
          !prev ||
          solvedChanged ||
          (Number(raw.totalAnswered) || 0) > (Number(prev.totalAnswered) || 0) ||
          (Number(raw.totalScore) || 0) > (Number(prev.totalScore) || 0) ||
          new Date(raw.updatedAt || 0).getTime() > new Date(prev.updatedAt || 0).getTime()
        ) {
          lbMap[key] = {
            ...prev,
            ...raw,
            studentId: raw.studentId || prev?.studentId || sid,
            totalAnswered: Math.max(Number(prev?.totalAnswered) || 0, Number(raw.totalAnswered) || 0),
            totalCorrect: Math.max(Number(prev?.totalCorrect) || 0, Number(raw.totalCorrect) || 0),
            totalScore: Math.max(Number(prev?.totalScore) || 0, Number(raw.totalScore) || 0),
            bestStreak: Math.max(Number(prev?.bestStreak) || 0, Number(raw.bestStreak) || 0),
            gamesPlayed: Math.max(Number(prev?.gamesPlayed) || 0, Number(raw.gamesPlayed) || 0),
            answeredCorrectQuestionIds: unionSolved,
          };
          lbChanged = true;
        }
      });
      if (lbChanged) {
        serverGameLeaderboard = lbMap;
        serverGameMeta.leaderboardVersion += 1;
        saveGameLeaderboardNow();
      }
    }

    // 11. Hydrate Password Reset Requests (từ system_settings/password_reset_requests)
    if (passwordResetMetaRes.status === 'fulfilled' && passwordResetMetaRes.value.exists()) {
      const remoteItems = passwordResetMetaRes.value.data()?.items;
      if (Array.isArray(remoteItems)) {
        const reqMap = new Map<string, any>();
        (serverDb.passwordResetRequests || []).forEach((r: any) => {
          if (r && r.id) reqMap.set(r.id, r);
        });
        remoteItems.forEach((r: any) => {
          if (!r || !r.id) return;
          const existing = reqMap.get(r.id);
          if (!existing) {
            reqMap.set(r.id, r);
            changed = true;
          } else {
            const existingTs = new Date(
              existing.completedAt || existing.otpIssuedAt || existing.requestedAt || 0
            ).getTime();
            const remoteTs = new Date(
              r.completedAt || r.otpIssuedAt || r.requestedAt || 0
            ).getTime();
            if (remoteTs > existingTs) {
              reqMap.set(r.id, r);
              changed = true;
            }
          }
        });
        serverDb.passwordResetRequests = Array.from(reqMap.values())
          .sort((a: any, b: any) => new Date(b.requestedAt || 0).getTime() - new Date(a.requestedAt || 0).getTime())
          .slice(0, 100);
      }
    }

    const anyQuotaError = [
      deletedExamsMetaRes,
      deletedClassesMetaRes,
      deletedLessonsMetaRes,
      adminConfigMetaRes,
      passwordResetMetaRes,
      deletedGameQuestionsMetaRes,
      usersRes,
      classroomsRes,
      examsRes,
      lessonsRes,
      submissionsRes,
      cheatLogsRes,
      messagesRes,
      broadcastsRes,
      questionBankRes,
      liveQuizzesRes,
      gameLeaderboardRes,
    ].some((r) => r.status === 'rejected' && isServerFirestoreQuotaError(r.reason));

    if (anyQuotaError) {
      serverDb.lastFirestoreHydrateAt = Date.now();
      saveDatabase(serverDb);
      console.warn('[Boot Sync] Firestore đã hết lượt đọc miễn phí trong ngày; máy chủ tiếp tục phục vụ từ dữ liệu cục bộ.');
    } else {
      serverDb.lastFirestoreHydrateAt = Date.now();
      if (changed) {
        serverDb.version = (serverDb.version || 1) + 1;
        console.log(
          `[Boot Sync] Đã đồng bộ Firestore -> Server: ${serverDb.users.length} users, ${serverDb.classrooms.length} classrooms, ${serverDb.classroomLessons.length} lessons, ${serverDb.exams.length} exams, ${serverDb.submissions.length} submissions.`
        );
      }
      saveDatabase(serverDb);
    }
  } catch (err) {
    if (isServerFirestoreQuotaError(err)) {
      serverDb.lastFirestoreHydrateAt = Date.now();
      saveDatabase(serverDb);
      console.warn('[Boot Sync] Firestore đã hết lượt đọc miễn phí trong ngày; máy chủ tiếp tục phục vụ từ dữ liệu cục bộ.');
      return;
    }
    console.warn('Không thể nạp toàn bộ cơ sở dữ liệu từ Firestore khi khởi động:', err);
  }
}

const GAME_HYDRATE_COOLDOWN_MS = 15 * 60 * 1000;
const GAME_CHUNK_MAX_BYTES = 700_000;
const GAME_CHUNK_MAX_ITEMS = 250;

function formatGameChunkId(index: number): string {
  return `chunk_${String(index).padStart(3, '0')}`;
}

function buildGameQuestionChunks(items: any[], updatedAt: string): Array<{
  id: string;
  index: number;
  count: number;
  totalChunks: number;
  totalQuestions: number;
  updatedAt: string;
  payloadJson: string;
}> {
  const cleanItems = (Array.isArray(items) ? items : []).filter((it) => it && it.id);
  if (cleanItems.length === 0) return [];

  const buckets: any[][] = [];
  let current: any[] = [];
  let currentBytes = 2; // "[]"

  for (const item of cleanItems) {
    const itemStr = JSON.stringify(item);
    const itemBytes = Buffer.byteLength(itemStr, 'utf8') + (current.length > 0 ? 1 : 0);
    if (
      current.length > 0 &&
      (current.length >= GAME_CHUNK_MAX_ITEMS || currentBytes + itemBytes > GAME_CHUNK_MAX_BYTES)
    ) {
      buckets.push(current);
      current = [item];
      currentBytes = 2 + Buffer.byteLength(itemStr, 'utf8');
    } else {
      current.push(item);
      currentBytes += itemBytes;
    }
  }
  if (current.length > 0) buckets.push(current);

  const totalChunks = buckets.length;
  const totalQuestions = cleanItems.length;
  return buckets.map((bucket, idx) => ({
    id: formatGameChunkId(idx),
    index: idx,
    count: bucket.length,
    totalChunks,
    totalQuestions,
    updatedAt,
    payloadJson: JSON.stringify(bucket),
  }));
}

async function syncGameQuestionChunksToFirestore(items: any[]): Promise<void> {
  const fsDb = getServerFirestore();
  if (!fsDb) return;
  if (isGameChunkSyncing) {
    pendingGameChunkResync = true;
    return;
  }
  isGameChunkSyncing = true;
  try {
    const updatedAt = new Date().toISOString();
    const chunks = buildGameQuestionChunks(items, updatedAt);
    const prevManifestSnap = await getDoc(doc(fsDb, 'meta', 'game_questions_manifest')).catch(() => null);
    const prevChunkCount = Math.max(
      serverGameMeta.lastWrittenChunkCount || 0,
      prevManifestSnap && prevManifestSnap.exists()
        ? Math.max(0, Number(prevManifestSnap.data()?.totalChunks) || 0)
        : 0
    );

    const WRITE_BATCH_SIZE = 5;
    for (let i = 0; i < chunks.length; i += WRITE_BATCH_SIZE) {
      const slice = chunks.slice(i, i + WRITE_BATCH_SIZE);
      const batch = writeBatch(fsDb);
      slice.forEach((chunk) => {
        batch.set(doc(fsDb, 'game_question_chunks', chunk.id), chunk);
      });
      await batch.commit();
    }

    if (prevChunkCount > chunks.length) {
      const staleIds: string[] = [];
      for (let i = chunks.length; i < prevChunkCount; i += 1) {
        staleIds.push(formatGameChunkId(i));
      }
      for (let i = 0; i < staleIds.length; i += 100) {
        const batch = writeBatch(fsDb);
        staleIds.slice(i, i + 100).forEach((cid) => {
          batch.delete(doc(fsDb, 'game_question_chunks', cid));
        });
        await batch.commit();
      }
    }

    await setDoc(doc(fsDb, 'meta', 'game_questions_manifest'), {
      totalChunks: chunks.length,
      totalQuestions: items.length,
      updatedAt,
      version: serverGameMeta.gameVersion,
    });

    serverGameMeta.lastGameManifestUpdatedAt = updatedAt;
    serverGameMeta.lastWrittenChunkCount = chunks.length;
    saveGameMetaNow();
    console.log(
      `[Game Chunks] Đã đóng gói ${items.length} câu hỏi thành ${chunks.length} chunk trên Firestore.`
    );
  } catch (err) {
    if (isServerFirestoreQuotaError(err)) {
      console.warn('[Game Chunks] Firestore tạm hết lượt ghi trong ngày; sẽ thử lại sau.');
    } else {
      console.warn('[Game Chunks] Cảnh báo đồng bộ snapshot:', err);
    }
  } finally {
    isGameChunkSyncing = false;
    if (pendingGameChunkResync) {
      pendingGameChunkResync = false;
      scheduleGameChunkSync(1500);
    }
  }
}

function scheduleGameChunkSync(delayMs = 2000) {
  if (gameChunkSyncTimer) clearTimeout(gameChunkSyncTimer);
  gameChunkSyncTimer = setTimeout(() => {
    gameChunkSyncTimer = null;
    void syncGameQuestionChunksToFirestore(serverGameQuestions);
  }, delayMs);
}

async function hydrateGameQuestionsFromFirestore(force = false): Promise<void> {
  const fsDb = getServerFirestore();
  if (!fsDb) return;
  const now = Date.now();
  const hasLocalQuestions = serverGameQuestions.length > 0;
  if (
    !force &&
    hasLocalQuestions &&
    Boolean(serverGameMeta.lastGameManifestUpdatedAt) &&
    serverGameMeta.lastGameHydrateAt > 0 &&
    now - serverGameMeta.lastGameHydrateAt < GAME_HYDRATE_COOLDOWN_MS
  ) {
    return;
  }
  isGameHydrating = true;
  try {
    // 1. Chỉ đọc 1 document manifest trước để biết có cần tải snapshot hay không!
    const [manifestRes, deletedMetaRes] = await Promise.all([
      getDoc(doc(fsDb, 'meta', 'game_questions_manifest')).catch(() => null),
      getDoc(doc(fsDb, 'meta', 'deleted_game_questions')).catch(() => null),
    ]);
    const deletedSet = new Set<string>(serverDb.deletedGameQuestionIds || []);
    if (deletedMetaRes && deletedMetaRes.exists()) {
      const ids = deletedMetaRes.data()?.ids;
      if (Array.isArray(ids)) {
        ids.forEach((id: unknown) => {
          if (typeof id === 'string' && id) deletedSet.add(id);
        });
      }
    }
    serverDb.deletedGameQuestionIds = Array.from(deletedSet).slice(-2000);

    const manifest = manifestRes && manifestRes.exists() ? manifestRes.data() : null;
    const manifestUpdatedAt = typeof manifest?.updatedAt === 'string' ? manifest.updatedAt : '';
    const manifestTotalChunks = Math.max(0, Number(manifest?.totalChunks) || 0);
    const manifestTotalQuestions = Math.max(0, Number(manifest?.totalQuestions) || 0);

    // Trường hợp A: Đã có cache cục bộ và manifest trùng khớp -> chỉ tốn đúng 2 lượt đọc!
    if (
      hasLocalQuestions &&
      manifest &&
      manifestUpdatedAt &&
      manifestUpdatedAt === serverGameMeta.lastGameManifestUpdatedAt &&
      manifestTotalQuestions === serverGameQuestions.length
    ) {
      serverGameMeta.lastGameHydrateAt = Date.now();
      serverGameMeta.lastWrittenChunkCount = manifestTotalChunks;
      saveGameMetaNow();
      return;
    }

    // Trường hợp B: Chưa từng có manifest trên Firestore
    if (!manifest) {
      if (hasLocalQuestions) {
        serverGameMeta.lastGameHydrateAt = Date.now();
        saveGameMetaNow();
        // Đóng gói sẵn cache cục bộ lên Firestore chunk để các lần khởi động sau chỉ đọc vài doc!
        scheduleGameChunkSync(800);
        return;
      }
      // Lần đầu tiên trên máy chủ trắng: đọc fallback game_questions 1 lần duy nhất rồi đóng gói chunk
      const fallbackSnap = await getDocs(collection(fsDb, 'game_questions'));
      const gqMap = new Map<string, any>();
      let maxUpdated = '';
      fallbackSnap.forEach((d) => {
        const raw = d.data();
        const gid = String(raw?.id || d.id || '').trim();
        if (!raw || !gid || deletedSet.has(gid)) return;
        const normalized: Record<string, any> = { ...raw, id: gid };
        const ts = String(raw?.updatedAt || raw?.createdAt || '');
        if (ts && ts > maxUpdated) maxUpdated = ts;
        gqMap.set(gid, normalized);
      });
      serverGameQuestions = Array.from(gqMap.values()).sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      serverGameMeta.lastGameHydrateAt = Date.now();
      if (maxUpdated) serverGameMeta.lastGameSyncUpdatedAt = maxUpdated;
      serverGameMeta.gameVersion += 1;
      saveGameQuestionsNow();
      console.log(
        `[Game Sync] Khởi tạo lần đầu từ game_questions (${fallbackSnap.size} docs -> tổng ${serverGameQuestions.length} câu), đang đóng gói chunk.`
      );
      if (serverGameQuestions.length > 0) {
        scheduleGameChunkSync(500);
      }
      return;
    }

    // Trường hợp C: Manifest báo kho rỗng
    if (manifestTotalChunks === 0 && manifestTotalQuestions === 0) {
      serverGameQuestions = [];
      serverGameMeta.lastGameHydrateAt = Date.now();
      serverGameMeta.lastGameManifestUpdatedAt = manifestUpdatedAt;
      serverGameMeta.lastWrittenChunkCount = 0;
      serverGameMeta.gameVersion += 1;
      saveGameQuestionsNow();
      return;
    }

    // Trường hợp D: Tải toàn bộ câu hỏi từ các chunk nén (~5-8 lượt đọc cho 1.100 câu!)
    const chunkSnap = await getDocs(collection(fsDb, 'game_question_chunks'));
    const parsedChunks: Array<{ index: number; items: any[] }> = [];
    chunkSnap.forEach((d) => {
      const raw = d.data();
      if (!raw || typeof raw.payloadJson !== 'string') return;
      try {
        const arr = JSON.parse(raw.payloadJson);
        if (Array.isArray(arr)) {
          parsedChunks.push({ index: Number(raw.index) || 0, items: arr });
        }
      } catch {
        // Bỏ qua chunk lỗi JSON để tránh sập server
      }
    });
    parsedChunks.sort((a, b) => a.index - b.index);

    const gqMap = new Map<string, any>();
    let maxUpdated = serverGameMeta.lastGameSyncUpdatedAt || '';
    parsedChunks.forEach((chunk) => {
      chunk.items.forEach((raw: any) => {
        const gid = String(raw?.id || '').trim();
        if (!raw || !gid || deletedSet.has(gid)) return;
        const normalized: Record<string, any> = { ...raw, id: gid };
        const ts = String(raw?.updatedAt || raw?.createdAt || '');
        if (ts && ts > maxUpdated) maxUpdated = ts;
        gqMap.set(gid, normalized);
      });
    });

    serverGameQuestions = Array.from(gqMap.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    serverGameMeta.lastGameHydrateAt = Date.now();
    serverGameMeta.lastGameManifestUpdatedAt = manifestUpdatedAt;
    serverGameMeta.lastWrittenChunkCount = chunkSnap.size;
    if (maxUpdated) serverGameMeta.lastGameSyncUpdatedAt = maxUpdated;
    serverGameMeta.gameVersion += 1;
    saveGameQuestionsNow();
    console.log(
      `[Game Sync] Đã nạp ${serverGameQuestions.length} câu hỏi từ ${chunkSnap.size} chunk Firestore (thay vì đọc từng câu).`
    );
  } catch (err) {
    if (isServerFirestoreQuotaError(err)) {
      serverGameMeta.lastGameHydrateAt = Date.now();
      saveGameMetaNow();
      console.warn('[Game Sync] Firestore đã hết lượt đọc miễn phí trong ngày; phục vụ từ game_questions.json cục bộ.');
    } else {
      console.warn('[Game Sync] Cảnh báo hydrate game_questions:', err);
    }
  } finally {
    isGameHydrating = false;
  }
}

loadGameStorage(serverDb);
const bootHydrationPromise: Promise<void> = hydrateDatabaseFromFirestoreOnBoot().catch(() => {});
let bootGameHydrationPromise: Promise<void> = hydrateGameQuestionsFromFirestore(false).catch(() => {});

// 0. Kiểm tra phiên bản nhẹ (giảm tải băng thông polling)
app.get('/api/db/version', async (_req, res) => {
  await withTimeout(bootHydrationPromise, 2500, undefined);
  res.json({
    success: true,
    version: serverDb.version,
    lastUpdated: serverDb.lastUpdated,
  });
});

// 0b. Báo cáo dung lượng & sức khỏe CSDL cho Quản trị viên
app.get('/api/db/health', async (_req, res) => {
  await withTimeout(bootHydrationPromise, 2500, undefined);
  res.json({
    success: true,
    health: computeDatabaseHealth(),
  });
});

// 0c. Dọn dẹp / tối ưu CSDL bởi Quản trị viên
app.post('/api/db/cleanup', requireAdminAuth, (req, res) => {
  const { action, days } = req.body || {};
  let removedCount = 0;

  if (action === 'purge_old_cheat_logs') {
    const keepDays = typeof days === 'number' && days > 0 ? days : 30;
    const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
    const before = (serverDb.cheatLogs || []).length;
    const removedIds: string[] = [];
    serverDb.cheatLogs = (serverDb.cheatLogs || []).filter((c: any) => {
      const ts = c?.timestamp ? new Date(c.timestamp).getTime() : 0;
      const keep = !Number.isFinite(ts) || ts >= cutoff;
      if (!keep && c?.id) removedIds.push(c.id);
      return keep;
    });
    removedCount = before - serverDb.cheatLogs.length;
    if (removedIds.length > 0) {
      const delSet = new Set(serverDb.deletedCheatLogIds || []);
      removedIds.forEach((id) => delSet.add(id));
      serverDb.deletedCheatLogIds = Array.from(delSet).slice(-1000);
    }
  } else if (action === 'purge_finished_live_quizzes') {
    const before = (serverDb.liveQuizzes || []).length;
    serverDb.liveQuizzes = (serverDb.liveQuizzes || []).filter((q: any) => q && q.status !== 'finished');
    removedCount = before - serverDb.liveQuizzes.length;
  } else if (action === 'dedupe_submissions') {
    const seen = new Set<string>();
    const before = (serverDb.submissions || []).length;
    serverDb.submissions = (serverDb.submissions || []).filter((s: any) => {
      if (!s || !s.id || seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
    removedCount = before - serverDb.submissions.length;
  } else if (action === 'trim_tombstones') {
    const bExam = (serverDb.deletedExamIds || []).length;
    const bSub = (serverDb.deletedSubmissionIds || []).length;
    const bLog = (serverDb.deletedCheatLogIds || []).length;
    serverDb.deletedExamIds = (serverDb.deletedExamIds || []).slice(-100);
    serverDb.deletedSubmissionIds = (serverDb.deletedSubmissionIds || []).slice(-200);
    serverDb.deletedCheatLogIds = (serverDb.deletedCheatLogIds || []).slice(-200);
    removedCount =
      (bExam - serverDb.deletedExamIds.length) +
      (bSub - serverDb.deletedSubmissionIds.length) +
      (bLog - serverDb.deletedCheatLogIds.length);
  } else {
    return res.status(400).json({ success: false, error: 'Hành động dọn dẹp không hợp lệ!' });
  }

  if (removedCount > 0) {
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }

  res.json({
    success: true,
    removedCount,
    version: serverDb.version,
    health: computeDatabaseHealth(),
  });
});

// 1. Lấy toàn bộ trạng thái cơ sở dữ liệu đồng bộ (ẩn hoàn toàn mật khẩu/hash và yêu cầu OTP)
app.get('/api/db/state', async (_req, res) => {
  await withTimeout(bootHydrationPromise, 2500, undefined);
  const {
    passwordResetRequests: _omitResetReqs,
    gameQuestions: _omitGameQuestions,
    gameLeaderboard: _omitGameLeaderboard,
    ...safeServerDb
  } = serverDb;
  res.json({
    success: true,
    version: serverDb.version,
    gameVersion: serverGameMeta.gameVersion,
    leaderboardVersion: serverGameMeta.leaderboardVersion,
    data: {
      ...safeServerDb,
      gameLeaderboard: serverGameLeaderboard,
      users: (serverDb.users || []).map(sanitizeUserForClient),
    },
  });
});

// 1b. Đăng nhập xác thực mật khẩu an toàn phía Server (scrypt + tự động fallback Firestore)
app.post('/api/auth/login', async (req, res) => {
  try {
    const { identifier, password, fallbackUser } = req.body || {};
    const rawIden = typeof identifier === 'string' ? identifier.trim() : '';
    const iden = rawIden.toLowerCase();
    const rawPass = typeof password === 'string' ? password : '';
    const pass = rawPass.trim();

    if (!iden || !pass) {
      return res.status(400).json({ success: false, error: 'Vui lòng nhập đầy đủ Email/ID và Mật khẩu!' });
    }

    await withTimeout(bootHydrationPromise, 2000, undefined);

    let matchedIndex = serverDb.users.findIndex(
      (u: any) =>
        (u?.email || '').trim().toLowerCase() === iden ||
        (u?.id || '').trim().toLowerCase() === iden
    );

    let targetUser = matchedIndex >= 0 ? serverDb.users[matchedIndex] : null;
    let fromFallback = false;

    const targetHasCreds = Boolean(
      targetUser &&
        ((typeof targetUser.passwordHash === 'string' && targetUser.passwordHash.startsWith('scrypt$')) ||
          (typeof targetUser.password === 'string' && targetUser.password.length > 0))
    );

    // Nếu server DB chưa có user (ví dụ vừa cold-start) hoặc bản ghi thiếu credential -> tra cứu trực tiếp trên Firestore
    if (!targetUser || !targetHasCreds) {
      const fsUser = await findFirestoreUserByIdentifier(rawIden);
      if (fsUser) {
        targetUser = targetUser
          ? {
              ...fsUser,
              ...targetUser,
              passwordHash: targetUser.passwordHash || fsUser.passwordHash,
              password: targetUser.password || fsUser.password,
            }
          : fsUser;
        fromFallback = true;
      }
    }

    if (!targetUser && fallbackUser && typeof fallbackUser === 'object') {
      const fbId = String(fallbackUser.id || '').trim().toLowerCase();
      const fbEmail = String(fallbackUser.email || '').trim().toLowerCase();
      if (fbId === iden || fbEmail === iden) {
        targetUser = fallbackUser;
        fromFallback = true;
      }
    }

    if (!targetUser && (iden === '25021822' || iden === 'daon36124@gmail.com')) {
      targetUser = buildDefaultAdminRecord();
      fromFallback = true;
    }

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        reason: 'USER_NOT_FOUND',
        error: 'Không tìm thấy tài khoản với Email hoặc ID này trên hệ thống!',
      });
    }

    if (targetUser.status === 'pending_approval') {
      return res.status(403).json({
        success: false,
        reason: 'PENDING_APPROVAL',
        error: 'Tài khoản của bạn đang chờ Admin phê duyệt! Vui lòng liên hệ Ban Quản Trị hoặc đợi duyệt trước khi đăng nhập.',
      });
    }
    if (targetUser.status === 'rejected') {
      return res.status(403).json({
        success: false,
        reason: 'REJECTED',
        error: `Tài khoản đã bị từ chối phê duyệt.${targetUser.rejectionReason ? ` Lý do: ${targetUser.rejectionReason}` : ''}`,
      });
    }

    const activeEnvAdminPass = (process.env.ADMIN_INITIAL_PASSWORD || ENV_ADMIN_PASSWORD || '').trim();
    const hasVerifyMaterial = Boolean(
      (targetUser.passwordHash && String(targetUser.passwordHash).startsWith('scrypt$')) ||
        (typeof targetUser.password === 'string' && targetUser.password.length > 0) ||
        (targetUser.role === 'admin' && activeEnvAdminPass)
    );

    let verified = false;
    let migratedHash = targetUser.passwordHash;
    let hadLegacyPlaintext = false;

    if (targetUser.passwordHash && String(targetUser.passwordHash).startsWith('scrypt$')) {
      verified =
        verifyPasswordScrypt(pass, targetUser.passwordHash) ||
        (rawPass !== pass && verifyPasswordScrypt(rawPass, targetUser.passwordHash));
    }

    if (!verified && targetUser.role === 'admin' && activeEnvAdminPass) {
      verified = timingSafeTextEqual(pass, activeEnvAdminPass);
      if (verified) {
        migratedHash = hashPasswordScrypt(activeEnvAdminPass);
      }
    }

    if (!verified && typeof targetUser.password === 'string' && targetUser.password.length > 0) {
      const storedPass = targetUser.password;
      const storedTrimmed = storedPass.trim();
      verified =
        timingSafeTextEqual(pass, storedPass) ||
        timingSafeTextEqual(pass, storedTrimmed) ||
        (rawPass !== pass && timingSafeTextEqual(rawPass, storedPass));
      if (verified) {
        migratedHash = hashPasswordScrypt(pass);
        hadLegacyPlaintext = true;
      }
    }

    if (!verified) {
      if (targetUser.authProvider === 'google' && !hasVerifyMaterial) {
        return res.status(400).json({
          success: false,
          reason: 'GOOGLE_ONLY_ACCOUNT',
          error:
            'Tài khoản này được đăng ký bằng Google và chưa đặt mật khẩu riêng. Vui lòng nhấn "Đăng nhập bằng Google" bên dưới!',
        });
      }
      return res.status(401).json({
        success: false,
        reason: hasVerifyMaterial ? 'WRONG_PASSWORD' : 'NO_CREDENTIALS',
        error: 'Mật khẩu không chính xác! Vui lòng kiểm tra lại.',
      });
    }

    // Nâng cấp hash scrypt và lưu cache user từ Firestore vào server DB
    if (fromFallback || hadLegacyPlaintext || (!targetUser.passwordHash && migratedHash)) {
      const { password: _drop, ...rest } = targetUser;
      const savedRecord = {
        ...rest,
        ...(migratedHash ? { passwordHash: migratedHash } : {}),
        hasPassword: Boolean(migratedHash),
      };
      if (matchedIndex >= 0) {
        serverDb.users[matchedIndex] = savedRecord;
      } else {
        serverDb.users.push(savedRecord);
      }
      serverDb.version = (serverDb.version || 1) + 1;
      saveDatabase(serverDb);
      targetUser = savedRecord;

      if (hadLegacyPlaintext && migratedHash && targetUser.id) {
        syncMigratedUserHashToFirestore(targetUser.id, migratedHash).catch(() => {});
      }
    }

    const authToken = issueServerAuthToken(targetUser);
    setServerAuthCookie(req, res, authToken);
    return res.json({
      success: true,
      user: sanitizeUserForClient(targetUser),
      authToken,
    });
  } catch (err: any) {
    console.error('Lỗi xử lý đăng nhập /api/auth/login:', err);
    return res.status(500).json({
      success: false,
      error: 'Có lỗi máy chủ khi xác thực đăng nhập. Vui lòng thử lại!',
    });
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearServerAuthCookie(req, res);
  return res.json({ success: true });
});

// Bộ nhớ đệm chứng chỉ công khai X509 của Google để xác thực Firebase ID Token phía Server
let cachedFirebaseCerts: Record<string, string> = {};
let cachedFirebaseCertsExpiresAt = 0;

async function fetchFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && Object.keys(cachedFirebaseCerts).length > 0 && now < cachedFirebaseCertsExpiresAt) {
    return cachedFirebaseCerts;
  }
  const certRes = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!certRes.ok) {
    throw new Error(`Không thể tải chứng chỉ xác thực Google (HTTP ${certRes.status})`);
  }
  const certs = (await certRes.json()) as Record<string, string>;
  const cacheControl = String(certRes.headers.get('cache-control') || '');
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedFirebaseCerts = certs && typeof certs === 'object' ? certs : {};
  cachedFirebaseCertsExpiresAt = now + maxAgeSec * 1000;
  return cachedFirebaseCerts;
}

interface VerifiedFirebaseGoogleClaims {
  uid: string;
  email: string;
  name: string;
  picture: string;
}

async function verifyFirebaseGoogleIdToken(idToken: string): Promise<VerifiedFirebaseGoogleClaims | null> {
  if (!idToken || typeof idToken !== 'string') return null;
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;

  let header: any;
  let payload: any;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    return null;
  }

  const firebaseCfg = resolveFirebaseAppletConfig();
  const projectId = String(firebaseCfg?.projectId || '').trim();
  if (!projectId) return null;

  let certs = await fetchFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await fetchFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem || typeof certPem !== 'string') return null;

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const isSigValid = verifier.verify(certPem, Buffer.from(signatureB64, 'base64url'));
    if (!isSigValid) return null;
  } catch {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || typeof payload !== 'object') return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) return null;
  if (!Number.isFinite(payload.exp) || payload.exp <= nowSec) return null;
  if (!Number.isFinite(payload.iat) || payload.iat > nowSec + 300) return null;
  if (!Number.isFinite(payload.auth_time) || payload.auth_time > nowSec + 300) return null;

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@') || payload.email_verified !== true) return null;

  return {
    uid: payload.sub.trim(),
    email,
    name: typeof payload.name === 'string' ? payload.name.trim() : '',
    picture: typeof payload.picture === 'string' ? payload.picture.trim() : '',
  };
}

// 1b-google. Đăng nhập hoặc Đăng ký tài khoản bằng Google (xác thực Firebase ID Token phía Server)
app.post('/api/auth/google', async (req, res) => {
  try {
    const {
      idToken,
      completeRegistration,
      role,
      grade,
      subject,
      schoolName,
      name,
      customId,
    } = req.body || {};

    if (typeof idToken !== 'string' || !idToken.trim()) {
      return res.status(401).json({
        success: false,
        reason: 'INVALID_GOOGLE_TOKEN',
        error: 'Thiếu mã xác thực Google (ID Token). Vui lòng thử lại!',
      });
    }

    const decoded = await verifyFirebaseGoogleIdToken(idToken);
    if (!decoded) {
      return res.status(401).json({
        success: false,
        reason: 'INVALID_GOOGLE_TOKEN',
        error: 'Phiên xác thực Google không hợp lệ, đã hết hạn hoặc email chưa được xác minh.',
      });
    }

    await withTimeout(bootHydrationPromise, 2000, undefined);

    let matchedIndex = (serverDb.users || []).findIndex(
      (u: any) =>
        (u?.email || '').trim().toLowerCase() === decoded.email ||
        (u?.googleUid && String(u.googleUid).trim() === decoded.uid)
    );
    let targetUser = matchedIndex >= 0 ? serverDb.users[matchedIndex] : null;

    if (!targetUser) {
      const fsUser = await findFirestoreUserByIdentifier(decoded.email);
      if (fsUser) {
        targetUser = fsUser;
      }
    }

    if (!targetUser && decoded.email === 'daon36124@gmail.com') {
      targetUser = buildDefaultAdminRecord();
    }

    // Trường hợp 1: Đã có tài khoản khớp với email Google đã xác minh
    if (targetUser) {
      if (targetUser.status === 'pending_approval') {
        return res.status(403).json({
          success: false,
          reason: 'PENDING_APPROVAL',
          error:
            'Tài khoản của bạn đang chờ Admin phê duyệt! Vui lòng liên hệ Ban Quản Trị hoặc đợi duyệt trước khi đăng nhập.',
        });
      }
      if (targetUser.status === 'rejected') {
        return res.status(403).json({
          success: false,
          reason: 'REJECTED',
          error: `Tài khoản đã bị từ chối phê duyệt.${targetUser.rejectionReason ? ` Lý do: ${targetUser.rejectionReason}` : ''}`,
        });
      }

      const hasLocalCreds = Boolean(
        (typeof targetUser.passwordHash === 'string' && targetUser.passwordHash.startsWith('scrypt$')) ||
          (typeof targetUser.password === 'string' && targetUser.password.length > 0) ||
          targetUser.hasPassword
      );
      const nextAuthProvider = hasLocalCreds ? 'local+google' : 'google';
      const needsLinkUpdate =
        targetUser.googleUid !== decoded.uid ||
        targetUser.authProvider !== nextAuthProvider ||
        (!targetUser.avatar && decoded.picture);

      if (needsLinkUpdate || matchedIndex < 0) {
        const updatedRecord = {
          ...targetUser,
          googleUid: decoded.uid,
          authProvider: nextAuthProvider,
          ...(!targetUser.avatar && decoded.picture ? { avatar: decoded.picture } : {}),
        };
        if (matchedIndex >= 0) {
          serverDb.users[matchedIndex] = updatedRecord;
        } else {
          serverDb.users.push(updatedRecord);
        }
        serverDb.version = (serverDb.version || 1) + 1;
        saveDatabase(serverDb);
        targetUser = updatedRecord;

        const fsDb = getServerFirestore();
        if (fsDb && targetUser.id) {
          setDoc(
            doc(fsDb, 'users', targetUser.id),
            {
              googleUid: decoded.uid,
              authProvider: nextAuthProvider,
              ...(!targetUser.avatar && decoded.picture ? { avatar: decoded.picture } : {}),
            },
            { merge: true }
          ).catch(() => {});
        }
      }

      const authToken = issueServerAuthToken(targetUser);
      setServerAuthCookie(req, res, authToken);
      return res.json({
        success: true,
        mode: 'login',
        user: sanitizeUserForClient(targetUser),
        authToken,
      });
    }

    // Trường hợp 2: Chưa có tài khoản trên hệ thống
    if (completeRegistration !== true) {
      return res.json({
        success: true,
        mode: 'needs_profile',
        googleProfile: {
          uid: decoded.uid,
          email: decoded.email,
          name: decoded.name || decoded.email.split('@')[0],
          avatar: decoded.picture || '',
        },
      });
    }

    // Hoàn tất đăng ký tài khoản mới qua Google (TUYỆT ĐỐI KHÔNG CHO TẠO ADMIN)
    const safeRole: 'student' | 'teacher' = role === 'teacher' ? 'teacher' : 'student';
    const parsedGrade = Number(grade);
    const safeGrade: 10 | 11 | 12 =
      parsedGrade === 10 || parsedGrade === 11 || parsedGrade === 12 ? parsedGrade : 12;
    const allowedSubjects = ['Toán Học', 'Vật Lý', 'Hóa Học'];
    const safeSubject =
      safeRole === 'teacher'
        ? allowedSubjects.includes(String(subject || '').trim())
          ? String(subject).trim()
          : 'Toán Học'
        : 'Toán - Lý - Hóa THPT';
    const safeName = (
      typeof name === 'string' && name.trim()
        ? name.trim()
        : decoded.name || decoded.email.split('@')[0]
    ).slice(0, 100);
    const safeSchool = (
      typeof schoolName === 'string' && schoolName.trim() ? schoolName.trim() : 'Toán Học LIKI'
    ).slice(0, 120);

    let finalId = '';
    const requestedId = typeof customId === 'string' ? customId.trim().toLowerCase() : '';
    if (requestedId) {
      if (/\s/.test(requestedId) || !/^[a-z0-9_.-]{3,40}$/.test(requestedId)) {
        return res.status(400).json({
          success: false,
          error:
            'Mã ID tài khoản chỉ được gồm 3–40 ký tự chữ thường, số, dấu gạch dưới (_), dấu chấm (.) hoặc gạch ngang (-)!',
        });
      }
      const idTakenLocally = (serverDb.users || []).some(
        (u: any) => String(u?.id || '').trim().toLowerCase() === requestedId
      );
      const idTakenFs = idTakenLocally ? null : await findFirestoreUserByIdentifier(requestedId);
      if (idTakenLocally || idTakenFs) {
        return res.status(400).json({
          success: false,
          error: 'Mã ID tài khoản này đã tồn tại trên hệ thống! Vui lòng chọn ID khác.',
        });
      }
      finalId = requestedId;
    } else {
      const prefix = safeRole === 'teacher' ? 'gv' : 'hs';
      const emailSlug = (decoded.email.split('@')[0] || 'user')
        .replace(/[^a-z0-9_.-]/gi, '')
        .slice(0, 14)
        .toLowerCase();
      for (let attempt = 0; attempt < 6; attempt++) {
        const candidate = `${prefix}_${emailSlug || 'user'}_${crypto.randomBytes(2).toString('hex')}`;
        const exists = (serverDb.users || []).some(
          (u: any) => String(u?.id || '').trim().toLowerCase() === candidate
        );
        if (!exists) {
          finalId = candidate;
          break;
        }
      }
      if (!finalId) {
        finalId = `${prefix}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
      }
    }

    const autoApproval = serverDb.adminSettings?.autoApproval;
    const isAutoApprove = Boolean(
      autoApproval?.enabled &&
        ((safeRole === 'student' && autoApproval.autoApproveStudents) ||
          (safeRole === 'teacher' && autoApproval.autoApproveTeachers))
    );
    const initialStatus = isAutoApprove ? 'active' : 'pending_approval';
    const initialTier = isAutoApprove ? autoApproval?.defaultTier || 'free' : 'free';
    const nowIso = new Date().toISOString();

    const newUser: any = {
      id: finalId,
      name: safeName,
      email: decoded.email,
      role: safeRole,
      tier: initialTier,
      xp: 100,
      streakDays: 1,
      lastActiveDate: nowIso.split('T')[0],
      dailyScanCount: 0,
      maxDailyScans: 9999,
      grade: safeGrade,
      avatar:
        decoded.picture ||
        `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(safeName)}`,
      schoolName: safeSchool,
      bio: `${safeRole === 'teacher' ? `Giáo viên bộ môn ${safeSubject} THPT` : `Học sinh lớp ${safeGrade} THPT`}, tài khoản đăng ký qua Google trên nền tảng Toán Học LIKI.`,
      subject: safeSubject,
      hasPassword: false,
      authProvider: 'google',
      googleUid: decoded.uid,
      status: initialStatus,
      requestedAt: nowIso,
      autoApproved: isAutoApprove,
      ...(isAutoApprove ? { approvedAt: nowIso } : {}),
    };

    serverDb.users.push(newUser);
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);

    const fsDb = getServerFirestore();
    if (fsDb) {
      try {
        await setDoc(doc(fsDb, 'users', newUser.id), newUser, { merge: true });
      } catch (fsErr) {
        console.warn('Cảnh báo đồng bộ tài khoản Google mới lên Firestore:', fsErr);
      }
    }

    const authToken = isAutoApprove ? issueServerAuthToken(newUser) : undefined;
    if (authToken) setServerAuthCookie(req, res, authToken);
    return res.json({
      success: true,
      mode: isAutoApprove ? 'registered_active' : 'registered_pending',
      user: sanitizeUserForClient(newUser),
      isAutoApproved: isAutoApprove,
      ...(authToken ? { authToken } : {}),
    });
  } catch (err: any) {
    console.error('Lỗi xác thực Google /api/auth/google:', err);
    return res.status(500).json({
      success: false,
      error: 'Có lỗi máy chủ khi xác thực tài khoản Google. Vui lòng thử lại!',
    });
  }
});

async function syncPasswordResetRequestsToFirestore(items: any[] = []) {
  const fsDb = getServerFirestore();
  if (!fsDb) return;
  try {
    const cleaned = (items || []).slice(0, 100).map((item) => {
      const copy: Record<string, any> = {};
      Object.entries(item || {}).forEach(([k, v]) => {
        if (v !== undefined) copy[k] = v;
      });
      return copy;
    });
    await setDoc(
      doc(fsDb, 'system_settings', 'password_reset_requests'),
      {
        items: cleaned,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Cảnh báo không thể đồng bộ password_reset_requests lên Firestore:', err);
  }
}

async function pushAdminPasswordResetNotification(reqItem: any) {
  const adminUid = '25021822';
  const notifId = `notif_pwr_${reqItem.id}`;
  const notif = {
    id: notifId,
    userId: adminUid,
    title: `Yêu cầu khôi phục mật khẩu (${reqItem.requestCode})`,
    message: `${reqItem.userName} (${reqItem.userRole === 'teacher' ? 'Giáo viên' : 'Học sinh'} · ID: ${reqItem.userId}) yêu cầu đặt lại mật khẩu.${reqItem.verificationNote ? ` Ghi chú: ${reqItem.verificationNote}` : ''}`,
    type: 'system',
    timestamp: new Date().toISOString(),
    isRead: false,
    targetTab: 'admin_dashboard',
    actionLabel: 'Mở Quản Trị',
  };
  if (!serverDb.userNotifications || typeof serverDb.userNotifications !== 'object') {
    serverDb.userNotifications = {};
  }
  const current = Array.isArray(serverDb.userNotifications[adminUid])
    ? serverDb.userNotifications[adminUid]
    : [];
  serverDb.userNotifications[adminUid] = [
    notif,
    ...current.filter((n: any) => n && n.id !== notifId),
  ].slice(0, 60);
  saveDatabase(serverDb);

  const fsDb = getServerFirestore();
  if (fsDb) {
    try {
      await setDoc(doc(fsDb, 'user_notifications', notifId), notif, { merge: true });
    } catch {}
  }
}

async function resolveUserForPasswordReset(rawIdentifier: string) {
  const trimmed = String(rawIdentifier || '').trim();
  const iden = trimmed.toLowerCase();
  if (!iden) return null;

  let targetUser = (serverDb.users || []).find(
    (u: any) =>
      (u?.email || '').trim().toLowerCase() === iden ||
      (u?.id || '').trim().toLowerCase() === iden
  );

  if (!targetUser) {
    const fsUser = await findFirestoreUserByIdentifier(trimmed);
    if (fsUser) {
      targetUser = fsUser;
    }
  }

  if (!targetUser && (iden === '25021822' || iden === 'daon36124@gmail.com')) {
    targetUser = buildDefaultAdminRecord();
  }

  return targetUser || null;
}

async function applyUserNewPassword(userId: string, newPlainPassword: string) {
  const passwordHash = hashPasswordScrypt(newPlainPassword);
  const nowIso = new Date().toISOString();
  const idx = (serverDb.users || []).findIndex(
    (u: any) => String(u?.id || '').trim().toLowerCase() === String(userId || '').trim().toLowerCase()
  );

  let updatedUser: any = null;
  if (idx >= 0) {
    const copy = {
      ...serverDb.users[idx],
      passwordHash,
      hasPassword: true,
      passwordChangedAt: nowIso,
    };
    delete copy.password;
    serverDb.users[idx] = copy;
    updatedUser = copy;
  } else {
    const fsUser = await findFirestoreUserByIdentifier(userId);
    if (fsUser) {
      const copy = {
        ...fsUser,
        passwordHash,
        hasPassword: true,
        passwordChangedAt: nowIso,
      };
      delete copy.password;
      serverDb.users.push(copy);
      updatedUser = copy;
    }
  }

  if (updatedUser) {
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
    const fsDb = getServerFirestore();
    if (fsDb) {
      try {
        await setDoc(
          doc(fsDb, 'users', updatedUser.id),
          {
            passwordHash,
            hasPassword: true,
            passwordChangedAt: nowIso,
            password: deleteField(),
          },
          { merge: true }
        );
      } catch (err) {
        console.warn('Cảnh báo không thể cập nhật mật khẩu mới lên Firestore:', err);
      }
    }
  }

  return updatedUser;
}

// 1c. Gửi yêu cầu khôi phục mật khẩu (Học sinh / Giáo viên)
app.post('/api/auth/forgot-password/request', async (req, res) => {
  try {
    const { identifier, verificationNote } = req.body || {};
    const rawIden = typeof identifier === 'string' ? identifier.trim() : '';
    const note = typeof verificationNote === 'string' ? verificationNote.trim().slice(0, 200) : '';

    if (!rawIden) {
      return res.status(400).json({
        success: false,
        error: 'Vui lòng nhập Email hoặc Mã ID tài khoản cần khôi phục!',
      });
    }

    await withTimeout(bootHydrationPromise, 2000, undefined);

    const targetUser = await resolveUserForPasswordReset(rawIden);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        reason: 'USER_NOT_FOUND',
        error: 'Không tìm thấy tài khoản nào khớp với Email hoặc Mã ID này!',
      });
    }

    if (targetUser.role === 'admin') {
      return res.status(403).json({
        success: false,
        reason: 'ADMIN_PROTECTED',
        error:
          'Tài khoản Quản trị viên được bảo vệ trực tiếp trên máy chủ. Vui lòng cập nhật biến môi trường ADMIN_INITIAL_PASSWORD trong phần Settings > Secrets và khởi động lại ứng dụng.',
      });
    }

    if (targetUser.status === 'pending_approval') {
      return res.status(403).json({
        success: false,
        reason: 'PENDING_APPROVAL',
        error: 'Tài khoản này đang chờ Admin phê duyệt kích hoạt, chưa thể đặt lại mật khẩu.',
      });
    }

    if (targetUser.status === 'rejected') {
      return res.status(403).json({
        success: false,
        reason: 'REJECTED',
        error: 'Tài khoản này đã bị từ chối phê duyệt. Vui lòng liên hệ Ban Quản Trị.',
      });
    }

    if (!Array.isArray(serverDb.passwordResetRequests)) {
      serverDb.passwordResetRequests = [];
    }

    const uidLower = String(targetUser.id || '').trim().toLowerCase();
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    // Nếu người dùng đã có yêu cầu đang chờ / đang có OTP còn hạn trong 30 giây gần đây thì tái sử dụng
    const existingActive = serverDb.passwordResetRequests.find(
      (r: any) =>
        r &&
        String(r.userId || '').trim().toLowerCase() === uidLower &&
        (r.status === 'pending' ||
          (r.status === 'otp_issued' && r.otpExpiresAt && new Date(r.otpExpiresAt).getTime() > nowMs))
    );

    if (existingActive) {
      if (note && note !== existingActive.verificationNote) {
        existingActive.verificationNote = note;
        saveDatabase(serverDb);
        syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests).catch(() => {});
      }
      return res.json({
        success: true,
        reused: true,
        request: sanitizePasswordResetForPublic(existingActive),
      });
    }

    const requestCode = `KP${crypto.randomInt(1000, 10000)}`;
    const newReq = {
      id: `pwr_${nowMs}_${crypto.randomBytes(3).toString('hex')}`,
      requestCode,
      userId: targetUser.id,
      userName: targetUser.name || targetUser.id,
      userEmail: targetUser.email || '',
      userRole: targetUser.role === 'teacher' ? 'teacher' : 'student',
      userGrade: targetUser.grade || 12,
      verificationNote: note,
      status: 'pending',
      requestedAt: nowIso,
      attempts: 0,
    };

    serverDb.passwordResetRequests = [newReq, ...serverDb.passwordResetRequests].slice(0, 100);
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);

    await Promise.allSettled([
      syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests),
      pushAdminPasswordResetNotification(newReq),
    ]);

    return res.json({
      success: true,
      request: sanitizePasswordResetForPublic(newReq),
    });
  } catch (err) {
    console.error('Lỗi /api/auth/forgot-password/request:', err);
    return res.status(500).json({
      success: false,
      error: 'Không thể tạo yêu cầu khôi phục mật khẩu lúc này. Vui lòng thử lại!',
    });
  }
});

// 1d. Kiểm tra trạng thái yêu cầu khôi phục mật khẩu hiện tại của người dùng
app.get('/api/auth/forgot-password/status', async (req, res) => {
  try {
    const rawIden = String(req.query?.identifier || '').trim();
    if (!rawIden) {
      return res.status(400).json({ success: false, error: 'Thiếu Email hoặc Mã ID!' });
    }

    await withTimeout(bootHydrationPromise, 2000, undefined);

    const targetUser = await resolveUserForPasswordReset(rawIden);
    if (!targetUser || targetUser.role === 'admin') {
      return res.status(404).json({ success: false, error: 'Không tìm thấy yêu cầu phù hợp!' });
    }

    const uidLower = String(targetUser.id || '').trim().toLowerCase();
    const list = Array.isArray(serverDb.passwordResetRequests) ? serverDb.passwordResetRequests : [];
    const latest = list.find(
      (r: any) => r && String(r.userId || '').trim().toLowerCase() === uidLower
    );

    if (!latest) {
      return res.status(404).json({ success: false, error: 'Chưa có yêu cầu khôi phục nào!' });
    }

    return res.json({
      success: true,
      request: sanitizePasswordResetForPublic(latest),
    });
  } catch {
    return res.status(500).json({ success: false, error: 'Lỗi kiểm tra trạng thái khôi phục!' });
  }
});

// 1e. Xác nhận mã OTP 6 chữ số do Admin cấp và đặt lại mật khẩu mới
app.post('/api/auth/forgot-password/confirm', async (req, res) => {
  try {
    const { identifier, otp, newPassword } = req.body || {};
    const rawIden = typeof identifier === 'string' ? identifier.trim() : '';
    const cleanOtp = typeof otp === 'string' ? otp.trim().replace(/\s+/g, '') : '';
    const cleanPass = typeof newPassword === 'string' ? newPassword.trim() : '';

    if (!rawIden) {
      return res.status(400).json({ success: false, error: 'Vui lòng nhập Email hoặc Mã ID tài khoản!' });
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ success: false, error: 'Mã xác nhận OTP phải gồm đúng 6 chữ số!' });
    }
    if (cleanPass.length < 8 || cleanPass.length > 128) {
      return res.status(400).json({
        success: false,
        error: 'Mật khẩu mới phải có từ 8 đến 128 ký tự!',
      });
    }

    await withTimeout(bootHydrationPromise, 2000, undefined);

    const targetUser = await resolveUserForPasswordReset(rawIden);
    if (!targetUser) {
      return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản trên hệ thống!' });
    }
    if (targetUser.role === 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Không thể đặt lại mật khẩu Quản trị viên qua luồng công khai.',
      });
    }

    const uidLower = String(targetUser.id || '').trim().toLowerCase();
    const list = Array.isArray(serverDb.passwordResetRequests) ? serverDb.passwordResetRequests : [];
    const reqIndex = list.findIndex(
      (r: any) =>
        r &&
        String(r.userId || '').trim().toLowerCase() === uidLower &&
        r.status === 'otp_issued'
    );

    if (reqIndex < 0) {
      return res.status(400).json({
        success: false,
        error:
          'Tài khoản này chưa có mã xác nhận (OTP) đang hoạt động. Vui lòng gửi yêu cầu hoặc liên hệ Admin cấp mã!',
      });
    }

    const resetReq = list[reqIndex];
    if (!resetReq.otpExpiresAt || new Date(resetReq.otpExpiresAt).getTime() <= Date.now()) {
      resetReq.status = 'pending';
      delete resetReq.otpHash;
      saveDatabase(serverDb);
      syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests).catch(() => {});
      return res.status(400).json({
        success: false,
        error: 'Mã xác nhận OTP đã hết hạn (15 phút). Vui lòng nhờ Admin cấp lại mã mới!',
      });
    }

    const currentAttempts = Number(resetReq.attempts || 0);
    if (currentAttempts >= MAX_OTP_ATTEMPTS) {
      resetReq.status = 'locked';
      delete resetReq.otpHash;
      saveDatabase(serverDb);
      syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests).catch(() => {});
      return res.status(429).json({
        success: false,
        error: 'Bạn đã nhập sai mã OTP quá 5 lần. Vui lòng gửi yêu cầu mới để được cấp mã khác!',
      });
    }

    const isOtpMatch = verifyPasswordScrypt(cleanOtp, resetReq.otpHash);
    if (!isOtpMatch) {
      const nextAttempts = currentAttempts + 1;
      resetReq.attempts = nextAttempts;
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        resetReq.status = 'locked';
        delete resetReq.otpHash;
      }
      saveDatabase(serverDb);
      syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests).catch(() => {});
      const remain = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
      return res.status(401).json({
        success: false,
        error:
          remain > 0
            ? `Mã xác nhận OTP chưa chính xác! Bạn còn ${remain} lần thử.`
            : 'Bạn đã nhập sai mã OTP 5 lần. Mã hiện tại đã bị khóa, vui lòng gửi yêu cầu mới!',
      });
    }

    const updatedUser = await applyUserNewPassword(targetUser.id, cleanPass);
    if (!updatedUser) {
      return res.status(500).json({
        success: false,
        error: 'Không thể cập nhật mật khẩu cho tài khoản lúc này. Vui lòng thử lại!',
      });
    }

    resetReq.status = 'completed';
    resetReq.completedAt = new Date().toISOString();
    delete resetReq.otpHash;
    saveDatabase(serverDb);
    syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests).catch(() => {});

    return res.json({
      success: true,
      identifier: updatedUser.email || updatedUser.id,
      userName: updatedUser.name,
    });
  } catch (err) {
    console.error('Lỗi /api/auth/forgot-password/confirm:', err);
    return res.status(500).json({
      success: false,
      error: 'Có lỗi máy chủ khi đặt lại mật khẩu. Vui lòng thử lại!',
    });
  }
});

// 1f. Admin lấy danh sách yêu cầu khôi phục mật khẩu
app.get('/api/auth/forgot-password/admin/list', requireAdminAuth, async (_req, res) => {
  await withTimeout(bootHydrationPromise, 2000, undefined);
  const items = (serverDb.passwordResetRequests || [])
    .map(sanitizePasswordResetForAdmin)
    .filter(Boolean);
  res.json({ success: true, requests: items });
});

// 1g. Admin cấp mã xác nhận OTP 6 chữ số (hiệu lực 15 phút)
app.post('/api/auth/forgot-password/admin/issue-otp', requireAdminAuth, async (req, res) => {
  const { requestId } = req.body || {};
  const rid = typeof requestId === 'string' ? requestId.trim() : '';
  if (!rid) {
    return res.status(400).json({ success: false, error: 'Thiếu requestId!' });
  }
  const list = Array.isArray(serverDb.passwordResetRequests) ? serverDb.passwordResetRequests : [];
  const target = list.find((r: any) => r && r.id === rid);
  if (!target) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy yêu cầu khôi phục!' });
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const nowMs = Date.now();
  target.otpHash = hashPasswordScrypt(otp);
  target.otpIssuedAt = new Date(nowMs).toISOString();
  target.otpExpiresAt = new Date(nowMs + PASSWORD_RESET_OTP_TTL_MS).toISOString();
  target.status = 'otp_issued';
  target.attempts = 0;
  delete target.rejectedReason;

  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests).catch(() => {});

  return res.json({
    success: true,
    otp,
    request: sanitizePasswordResetForAdmin(target),
  });
});

// 1h. Admin đặt lại mật khẩu mới trực tiếp cho yêu cầu khôi phục
app.post('/api/auth/forgot-password/admin/reset-password', requireAdminAuth, async (req, res) => {
  const { requestId, newPassword } = req.body || {};
  const rid = typeof requestId === 'string' ? requestId.trim() : '';
  const cleanPass = typeof newPassword === 'string' ? newPassword.trim() : '';
  if (!rid) {
    return res.status(400).json({ success: false, error: 'Thiếu requestId!' });
  }
  if (cleanPass.length < 8 || cleanPass.length > 128) {
    return res.status(400).json({
      success: false,
      error: 'Mật khẩu mới phải có từ 8 đến 128 ký tự!',
    });
  }

  const list = Array.isArray(serverDb.passwordResetRequests) ? serverDb.passwordResetRequests : [];
  const target = list.find((r: any) => r && r.id === rid);
  if (!target) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy yêu cầu khôi phục!' });
  }

  const updatedUser = await applyUserNewPassword(target.userId, cleanPass);
  if (!updatedUser) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản tương ứng!' });
  }

  target.status = 'completed_by_admin';
  target.completedAt = new Date().toISOString();
  delete target.otpHash;
  delete target.rejectedReason;
  saveDatabase(serverDb);
  syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests).catch(() => {});

  return res.json({
    success: true,
    request: sanitizePasswordResetForAdmin(target),
  });
});

// 1i. Admin từ chối yêu cầu khôi phục mật khẩu
app.post('/api/auth/forgot-password/admin/reject', requireAdminAuth, (req, res) => {
  const { requestId, reason } = req.body || {};
  const rid = typeof requestId === 'string' ? requestId.trim() : '';
  const cleanReason =
    typeof reason === 'string' && reason.trim()
      ? reason.trim().slice(0, 200)
      : 'Thông tin xác minh chưa khớp với chủ tài khoản.';
  if (!rid) {
    return res.status(400).json({ success: false, error: 'Thiếu requestId!' });
  }

  const list = Array.isArray(serverDb.passwordResetRequests) ? serverDb.passwordResetRequests : [];
  const target = list.find((r: any) => r && r.id === rid);
  if (!target) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy yêu cầu khôi phục!' });
  }

  target.status = 'rejected';
  target.rejectedReason = cleanReason;
  target.completedAt = new Date().toISOString();
  delete target.otpHash;
  saveDatabase(serverDb);
  syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests).catch(() => {});

  return res.json({
    success: true,
    request: sanitizePasswordResetForAdmin(target),
  });
});

// 1j. Admin xóa bản ghi yêu cầu khôi phục mật khẩu đã xử lý
app.delete('/api/auth/forgot-password/admin/:requestId', requireAdminAuth, (req, res) => {
  const rid = String(req.params?.requestId || '').trim();
  const list = Array.isArray(serverDb.passwordResetRequests) ? serverDb.passwordResetRequests : [];
  const next = list.filter((r: any) => r && r.id !== rid);
  if (next.length !== list.length) {
    serverDb.passwordResetRequests = next;
    saveDatabase(serverDb);
    syncPasswordResetRequestsToFirestore(serverDb.passwordResetRequests).catch(() => {});
  }
  return res.json({ success: true });
});

// 2. Đăng ký tài khoản mới (gửi yêu cầu đến Admin, hỗ trợ trường ID tự đặt)
app.post('/api/db/register', (req, res) => {
  const { user } = req.body || {};
  if (!user || !user.email) {
    return res.status(400).json({ success: false, error: 'Thiếu thông tin người dùng!' });
  }

  const emailLower = user.email.trim().toLowerCase();
  let idLower = (user.id || '').trim().toLowerCase();
  if (!idLower) {
    const prefix = user.role === 'teacher' ? 'usr_teacher' : 'usr_student';
    idLower = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  }

  // Kiểm tra trùng ID tài khoản
  if (serverDb.users.some((u) => u.id.trim().toLowerCase() === idLower)) {
    if (user.id && user.id.trim()) {
      return res.status(400).json({ success: false, error: 'Mã ID tài khoản này đã tồn tại trên hệ thống!' });
    }
    idLower = `${idLower}_${Math.random().toString(36).slice(2, 5)}`;
  }

  // Kiểm tra trùng Email
  if (serverDb.users.some((u) => u.email.trim().toLowerCase() === emailLower)) {
    return res.status(400).json({ success: false, error: 'Địa chỉ Email này đã tồn tại trên hệ thống!' });
  }

  // Kiểm tra độ dài mật khẩu tối thiểu 8 ký tự
  if (!user.password || String(user.password).trim().length < 8) {
    return res.status(400).json({ success: false, error: 'Mật khẩu phải có tối thiểu 8 ký tự!' });
  }

  // Kiểm tra cấu hình Duyệt Tự Động của Admin
  const autoApproval = serverDb.adminSettings?.autoApproval;
  const isAutoApprove = Boolean(
    autoApproval?.enabled &&
    ((user.role === 'student' && autoApproval.autoApproveStudents) ||
     (user.role === 'teacher' && autoApproval.autoApproveTeachers))
  );

  const initialStatus = isAutoApprove ? 'active' : 'pending_approval';
  const initialTier = isAutoApprove ? (autoApproval?.defaultTier || 'free') : (user.tier || 'free');
  const safeRole = user.role === 'teacher' ? 'teacher' : 'student';

  const { password: rawPass, passwordHash: _ignoredHash, ...restUser } = user;
  const passwordHash = hashPasswordScrypt(String(rawPass).trim());

  // Khởi tạo tài khoản người dùng với mật khẩu đã băm scrypt
  const newUser = {
    ...restUser,
    role: safeRole,
    id: idLower,
    email: emailLower,
    passwordHash,
    status: initialStatus,
    tier: initialTier,
    requestedAt: new Date().toISOString(),
    autoApproved: isAutoApprove,
    ...(isAutoApprove ? { approvedAt: new Date().toISOString() } : {}),
  };

  serverDb.users.push(newUser);
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);

  res.json({
    success: true,
    user: sanitizeUserForClient(newUser),
    passwordHash,
    isAutoApproved: isAutoApprove,
    version: serverDb.version,
  });
});

// 3. Admin phê duyệt kích hoạt tài khoản
app.post('/api/db/user/approve', requireAdminAuth, (req, res) => {
  const { userId } = req.body || {};
  let found = false;
  serverDb.users = serverDb.users.map((u) => {
    if (u.id === userId) {
      found = true;
      return { ...u, status: 'active', rejectionReason: undefined, approvedAt: new Date().toISOString() };
    }
    return u;
  });

  if (found) {
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }

  res.json({ success: found, version: serverDb.version });
});

// 3b. Admin Phê Duyệt Tự Động Toàn Bộ Người Dùng Chờ Duyệt (Bulk Auto-Approve)
app.post('/api/db/user/approve-all', requireAdminAuth, (req, res) => {
  const { targetRole, tier } = req.body || {};
  let approvedCount = 0;
  const approvedIds: string[] = [];

  serverDb.users = serverDb.users.map((u) => {
    if (u.status === 'pending_approval') {
      if (!targetRole || targetRole === 'all' || u.role === targetRole) {
        approvedCount++;
        approvedIds.push(u.id);
        return {
          ...u,
          status: 'active',
          tier: tier || u.tier || 'free',
          rejectionReason: undefined,
          approvedAt: new Date().toISOString(),
        };
      }
    }
    return u;
  });

  if (approvedCount > 0) {
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }

  res.json({
    success: true,
    approvedCount,
    approvedIds,
    version: serverDb.version,
    users: serverDb.users.map(sanitizeUserForClient),
  });
});

// 3c. Lấy cấu hình Admin Settings (Duyệt tự động, ...)
app.get('/api/db/admin/settings', (_req, res) => {
  res.json({
    success: true,
    settings: serverDb.adminSettings || {
      autoApproval: {
        enabled: true,
        autoApproveStudents: true,
        autoApproveTeachers: true,
        defaultTier: 'free',
        notifyAdminOnAutoApproval: true,
      },
    },
  });
});

// 3d. Cập nhật cấu hình Admin Settings (Duyệt tự động, ...)
app.post('/api/db/admin/settings', requireAdminAuth, (req, res) => {
  const { autoApproval } = req.body || {};
  if (!serverDb.adminSettings) {
    serverDb.adminSettings = {
      autoApproval: {
        enabled: true,
        autoApproveStudents: true,
        autoApproveTeachers: true,
        defaultTier: 'free',
        notifyAdminOnAutoApproval: true,
      },
    };
  }

  if (autoApproval) {
    serverDb.adminSettings.autoApproval = {
      ...serverDb.adminSettings.autoApproval,
      ...autoApproval,
    };
  }

  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);

  res.json({
    success: true,
    settings: serverDb.adminSettings,
    version: serverDb.version,
  });
});

// 4. Admin từ chối phê duyệt
app.post('/api/db/user/reject', requireAdminAuth, (req, res) => {
  const { userId, reason } = req.body || {};
  let found = false;
  serverDb.users = serverDb.users.map((u) => {
    if (u.id === userId) {
      found = true;
      return { ...u, status: 'rejected', rejectionReason: reason || 'Thông tin tài khoản không hợp lệ' };
    }
    return u;
  });

  if (found) {
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }

  res.json({ success: found, version: serverDb.version });
});

// 5. Admin xóa tài khoản
app.post('/api/db/user/delete', requireAdminAuth, (req, res) => {
  const { userId } = req.body || {};
  const initialLength = serverDb.users.length;
  serverDb.users = serverDb.users.filter((u) => u.id !== userId);

  if (serverDb.users.length !== initialLength) {
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }

  res.json({ success: true, version: serverDb.version });
});

// 6. Cập nhật hồ sơ tài khoản (đổi mật khẩu băm scrypt, nâng gói, cập nhật thông tin, hoặc tạo mới từ Admin)
app.post('/api/db/user/update', async (req, res) => {
  const { user } = req.body || {};
  if (!user || !user.id) {
    return res.status(400).json({ success: false, error: 'Thiếu dữ liệu user!' });
  }

  const { password: rawPass, hasPassword: _hp, ...incomingFields } = user;
  if (typeof incomingFields.name === 'string') {
    const trimmedName = incomingFields.name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 100) {
      return res.status(400).json({ success: false, error: 'Họ và tên phải có từ 2 đến 100 ký tự!' });
    }
    incomingFields.name = trimmedName;
  }
  if (incomingFields.grade !== undefined) {
    const parsedGrade = Number(incomingFields.grade);
    if (parsedGrade !== 10 && parsedGrade !== 11 && parsedGrade !== 12) {
      return res.status(400).json({ success: false, error: 'Khối học chỉ chấp nhận 10, 11 hoặc 12!' });
    }
    incomingFields.grade = parsedGrade;
  }

  const trimmedPass = typeof rawPass === 'string' ? rawPass.trim() : '';
  if (trimmedPass && trimmedPass.length < 8) {
    return res.status(400).json({ success: false, error: 'Mật khẩu phải có tối thiểu 8 ký tự!' });
  }

  const nextPasswordHash = trimmedPass ? hashPasswordScrypt(trimmedPass) : undefined;
  let savedRecord: any = null;
  const idx = serverDb.users.findIndex((u: any) => u.id === user.id);

  let preservedHash = idx >= 0 ? serverDb.users[idx]?.passwordHash : undefined;
  let preservedLegacyPassword = idx >= 0 ? serverDb.users[idx]?.password : undefined;
  if (!nextPasswordHash && !preservedHash && !preservedLegacyPassword) {
    const fsExisting = await findFirestoreUserByIdentifier(user.id);
    if (fsExisting) {
      if (fsExisting.passwordHash && String(fsExisting.passwordHash).startsWith('scrypt$')) {
        preservedHash = fsExisting.passwordHash;
      } else if (typeof fsExisting.password === 'string' && fsExisting.password.trim()) {
        preservedLegacyPassword = fsExisting.password;
      }
    }
  }

  if (idx >= 0) {
    const existing = serverDb.users[idx];
    savedRecord = {
      ...existing,
      ...incomingFields,
      ...(nextPasswordHash || preservedHash ? { passwordHash: nextPasswordHash || preservedHash } : {}),
      ...(nextPasswordHash ? { passwordChangedAt: new Date().toISOString() } : {}),
      ...(nextPasswordHash || preservedHash
        ? {}
        : preservedLegacyPassword
        ? { password: preservedLegacyPassword }
        : {}),
    };
    if (savedRecord.passwordHash) {
      delete savedRecord.password;
    }
    serverDb.users[idx] = savedRecord;
  } else {
    savedRecord = {
      ...incomingFields,
      ...(nextPasswordHash || preservedHash ? { passwordHash: nextPasswordHash || preservedHash } : {}),
      ...(nextPasswordHash ? { passwordChangedAt: new Date().toISOString() } : {}),
      ...(nextPasswordHash || preservedHash
        ? {}
        : preservedLegacyPassword
        ? { password: preservedLegacyPassword }
        : {}),
    };
    if (savedRecord.passwordHash) {
      delete savedRecord.password;
    }
    serverDb.users.unshift(savedRecord);
  }

  // Đồng bộ tên & khối học mới sang bảng xếp hạng trò chơi trong bộ nhớ (không tốn lượt đọc/ghi Firestore)
  if (serverGameLeaderboard && typeof serverGameLeaderboard === 'object' && savedRecord?.id) {
    let lbProfileChanged = false;
    Object.values(serverGameLeaderboard).forEach((entry: any) => {
      if (entry && entry.studentId === savedRecord.id) {
        if (typeof savedRecord.name === 'string' && savedRecord.name.trim() && entry.studentName !== savedRecord.name.trim()) {
          entry.studentName = savedRecord.name.trim();
          lbProfileChanged = true;
        }
        if ((savedRecord.grade === 10 || savedRecord.grade === 11 || savedRecord.grade === 12) && entry.grade !== savedRecord.grade) {
          entry.grade = savedRecord.grade;
          lbProfileChanged = true;
        }
      }
    });
    if (lbProfileChanged) {
      serverGameMeta.leaderboardVersion += 1;
      scheduleGameLeaderboardFlush(1500);
    }
  }

  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);

  res.json({
    success: true,
    version: serverDb.version,
    user: sanitizeUserForClient(savedRecord),
    passwordHash: savedRecord.passwordHash,
  });
});

// 7. Đồng bộ danh sách lớp học (merge an toàn theo ID trừ khi replaceAll === true, luôn lọc bỏ lớp/đề đã xóa)
app.post('/api/db/classrooms', (req, res) => {
  const { classrooms: rawIncoming, replaceAll } = req.body || {};
  const incomingClasses = Array.isArray(rawIncoming) ? rawIncoming : [];
  const delExamSet = new Set(serverDb.deletedExamIds || []);
  const delClassSet = new Set(serverDb.deletedClassIds || []);

  const sanitizeClass = (cls: any) => ({
    ...cls,
    assignedExamIds: Array.isArray(cls.assignedExamIds)
      ? Array.from(new Set(cls.assignedExamIds.filter((eid: any) => typeof eid === 'string' && eid && !delExamSet.has(eid))))
      : [],
  });

  if (replaceAll === true) {
    serverDb.classrooms = incomingClasses
      .filter((cls: any) => cls && typeof cls === 'object' && cls.id && !delClassSet.has(cls.id))
      .map(sanitizeClass);
  } else {
    const classMap = new Map<string, any>();
    (serverDb.classrooms || []).forEach((cls: any) => {
      if (cls && cls.id && !delClassSet.has(cls.id)) {
        classMap.set(cls.id, sanitizeClass(cls));
      }
    });
    incomingClasses.forEach((cls: any) => {
      if (cls && typeof cls === 'object' && cls.id && !delClassSet.has(cls.id)) {
        const prev = classMap.get(cls.id);
        const sanitizedIncoming = sanitizeClass(cls);
        if (prev) {
          const prevRankMs = new Date(prev.rankingUpdatedAt || 0).getTime();
          const incRankMs = new Date(sanitizedIncoming.rankingUpdatedAt || 0).getTime();
          if (prevRankMs > incRankMs) {
            classMap.set(cls.id, {
              ...sanitizedIncoming,
              bonusPointsByStudent: prev.bonusPointsByStudent,
              bonusPointLogs: prev.bonusPointLogs,
              rankingConfig: prev.rankingConfig ?? sanitizedIncoming.rankingConfig,
              rankingUpdatedAt: prev.rankingUpdatedAt,
            });
            return;
          }
        }
        classMap.set(cls.id, sanitizedIncoming);
      }
    });
    serverDb.classrooms = Array.from(classMap.values());
  }

  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, version: serverDb.version });
});

// 7a-0. Cộng / trừ điểm thưởng xếp hạng học sinh nguyên tử trên Server
app.post('/api/db/classroom/bonus', (req, res) => {
  const { classId, studentId, studentName, delta, note, awardedBy, aliasKeys } = req.body || {};
  const roundedDelta = Math.round(Number(delta));
  if (typeof classId !== 'string' || !classId || typeof studentId !== 'string' || !studentId.trim()) {
    return res.status(400).json({ success: false, error: 'Thiếu thông tin lớp học hoặc học sinh!' });
  }
  if (!Number.isFinite(roundedDelta) || roundedDelta === 0) {
    return res.status(400).json({ success: false, error: 'Số điểm điều chỉnh phải khác 0!' });
  }

  const idx = (serverDb.classrooms || []).findIndex((c: any) => c && c.id === classId);
  if (idx < 0) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy nhóm lớp!' });
  }

  const cls = serverDb.classrooms[idx];
  const canonicalKey = studentId.trim().toLowerCase();
  const aliasSet = new Set<string>([canonicalKey]);
  if (Array.isArray(aliasKeys)) {
    aliasKeys.forEach((k: any) => {
      const clean = String(k || '').trim().toLowerCase();
      if (clean) aliasSet.add(clean);
    });
  }
  const matchedUser = (serverDb.users || []).find(
    (u: any) =>
      String(u?.id || '').trim().toLowerCase() === canonicalKey ||
      String(u?.email || '').trim().toLowerCase() === canonicalKey
  );
  if (matchedUser?.id) aliasSet.add(String(matchedUser.id).trim().toLowerCase());
  if (matchedUser?.email) aliasSet.add(String(matchedUser.email).trim().toLowerCase());

  const existingMap: Record<string, number> = { ...(cls.bonusPointsByStudent || {}) };
  let currentPoints = 0;
  for (const [k, v] of Object.entries(existingMap)) {
    if (aliasSet.has(String(k || '').trim().toLowerCase())) {
      const num = Number(v);
      if (Number.isFinite(num)) currentPoints += Math.round(num);
      delete existingMap[k];
    }
  }

  const nextPoints = currentPoints + roundedDelta;
  if (nextPoints !== 0) {
    existingMap[canonicalKey] = nextPoints;
  }

  const trimmedNote = typeof note === 'string' ? note.trim().slice(0, 140) : '';
  const nowIso = new Date().toISOString();
  const newLog = {
    id: `bonus_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    studentId: studentId.trim(),
    studentName: String(studentName || matchedUser?.name || studentId).trim(),
    delta: roundedDelta,
    ...(trimmedNote ? { note: trimmedNote } : {}),
    awardedBy: String(awardedBy || 'Giáo viên').trim(),
    createdAt: nowIso,
  };
  const nextLogs = [newLog, ...(Array.isArray(cls.bonusPointLogs) ? cls.bonusPointLogs : [])].slice(0, 150);

  const updatedClassroom = {
    ...cls,
    bonusPointsByStudent: existingMap,
    bonusPointLogs: nextLogs,
    rankingUpdatedAt: nowIso,
  };
  serverDb.classrooms[idx] = updatedClassroom;
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, classroom: updatedClassroom, version: serverDb.version });
});

// 7a-0b. Cập nhật cấu hình thang điểm xếp hạng lớp học nguyên tử
app.post('/api/db/classroom/ranking-config', (req, res) => {
  const { classId, rankingConfig } = req.body || {};
  if (typeof classId !== 'string' || !classId || !rankingConfig || typeof rankingConfig !== 'object') {
    return res.status(400).json({ success: false, error: 'Dữ liệu cấu hình xếp hạng không hợp lệ!' });
  }
  const idx = (serverDb.classrooms || []).findIndex((c: any) => c && c.id === classId);
  if (idx < 0) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy nhóm lớp!' });
  }
  const nowIso = new Date().toISOString();
  const normalizedConfig = {
    pointsPerExam: Math.max(0, Math.min(10000, Math.round(Number(rankingConfig.pointsPerExam) || 0))),
    examScoreBonusMax: Math.max(0, Math.min(10000, Math.round(Number(rankingConfig.examScoreBonusMax) || 0))),
    pointsPerLesson: 0,
  };
  const updatedClassroom = {
    ...serverDb.classrooms[idx],
    rankingConfig: normalizedConfig,
    rankingUpdatedAt: nowIso,
  };
  serverDb.classrooms[idx] = updatedClassroom;
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, classroom: updatedClassroom, version: serverDb.version });
});

// 7a. Gỡ 1 đề thi khỏi 1 nhóm lớp (cập nhật đồng thời cả Classroom lẫn Exam để không bao giờ bị sync ngược)
app.post('/api/db/classroom/remove-exam', (req, res) => {
  const { classId, examId } = req.body || {};
  if (typeof classId === 'string' && classId && typeof examId === 'string' && examId) {
    serverDb.classrooms = (serverDb.classrooms || []).map((cls: any) =>
      cls && cls.id === classId
        ? {
            ...cls,
            assignedExamIds: (cls.assignedExamIds || []).filter((id: string) => id !== examId),
          }
        : cls
    );

    serverDb.exams = (serverDb.exams || []).map((ex: any) => {
      if (!ex || ex.id !== examId) return ex;
      const nextTargets = (Array.isArray(ex.targetClassIds) ? ex.targetClassIds : []).filter(
        (cid: string) => cid !== classId
      );
      return {
        ...ex,
        targetClassIds: nextTargets,
        distributionType: nextTargets.length === 0 ? 'repository' : 'classroom',
      };
    });

    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 7a-2. Giao / cập nhật phân phối 1 đề thi cho các nhóm lớp nguyên tử (cập nhật đồng thời Exam và tất cả Classroom liên quan)
app.post('/api/db/exam/assign-classes', (req, res) => {
  const { exam, targetClassIds, ownedClassIds } = req.body || {};
  const delExamSet = new Set(serverDb.deletedExamIds || []);
  if (!exam || !exam.id || delExamSet.has(exam.id)) {
    return res.json({ success: false, deleted: Boolean(exam?.id && delExamSet.has(exam.id)), version: serverDb.version });
  }

  const normalizedTargets: string[] = Array.isArray(targetClassIds)
    ? Array.from(new Set(targetClassIds.filter((cid: any) => typeof cid === 'string' && cid)))
    : Array.isArray(exam.targetClassIds)
    ? Array.from(new Set(exam.targetClassIds.filter((cid: any) => typeof cid === 'string' && cid)))
    : [];

  const updatedExam = {
    ...exam,
    targetClassIds: normalizedTargets,
    distributionType: normalizedTargets.length > 0 ? 'classroom' : 'repository',
  };

  const existingIdx = (serverDb.exams || []).findIndex((e: any) => e && e.id === updatedExam.id);
  if (existingIdx >= 0) {
    serverDb.exams[existingIdx] = updatedExam;
  } else {
    serverDb.exams = [updatedExam, ...(serverDb.exams || [])];
  }

  const targetSet = new Set(normalizedTargets);
  const scopeSet = Array.isArray(ownedClassIds) ? new Set(ownedClassIds) : null;

  serverDb.classrooms = (serverDb.classrooms || []).map((cls: any) => {
    if (!cls || !cls.id) return cls;
    if (scopeSet && !scopeSet.has(cls.id) && !targetSet.has(cls.id)) {
      return cls;
    }
    const currAssigned: string[] = Array.isArray(cls.assignedExamIds) ? cls.assignedExamIds : [];
    const shouldHave = targetSet.has(cls.id);
    if (shouldHave && !currAssigned.includes(updatedExam.id)) {
      return { ...cls, assignedExamIds: [...currAssigned, updatedExam.id] };
    }
    if (!shouldHave && currAssigned.includes(updatedExam.id)) {
      return { ...cls, assignedExamIds: currAssigned.filter((eid) => eid !== updatedExam.id) };
    }
    return cls;
  });

  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, version: serverDb.version });
});

// 7b. Giải tán / Xóa nhóm lớp (Xóa lớp học, bài học của lớp, Live Quiz và toàn bộ tin nhắn nhóm + lưu tombstone)
app.post('/api/db/classroom/delete', (req, res) => {
  const { classId } = req.body || {};
  if (classId) {
    serverDb.classrooms = (serverDb.classrooms || []).filter((cls: any) => cls.id !== classId);
    serverDb.classroomLessons = (serverDb.classroomLessons || []).filter((l: any) => l.classId !== classId);
    serverDb.liveQuizzes = (serverDb.liveQuizzes || []).filter((q: any) => q.classId !== classId);
    if (serverDb.classroomMessages && serverDb.classroomMessages[classId]) {
      delete serverDb.classroomMessages[classId];
    }
    const delClassSet = new Set(serverDb.deletedClassIds || []);
    delClassSet.add(classId);
    serverDb.deletedClassIds = Array.from(delClassSet).slice(-500);
    serverDb.exams = (serverDb.exams || []).map((ex: any) => {
      if (!ex || !Array.isArray(ex.targetClassIds) || !ex.targetClassIds.includes(classId)) return ex;
      const nextTargets = ex.targetClassIds.filter((cid: string) => cid !== classId);
      return {
        ...ex,
        targetClassIds: nextTargets,
        distributionType: nextTargets.length === 0 ? 'repository' : 'classroom',
      };
    });
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 8. Lưu kết quả nộp bài thi của học sinh
app.post('/api/db/submissions', (req, res) => {
  const { submission } = req.body || {};
  if (submission && !isPracticeWrongBankSubmissionRecord(submission)) {
    serverDb.submissions = [submission, ...serverDb.submissions.filter((s) => s.id !== submission.id)];
    serverDb.deletedSubmissionIds = (serverDb.deletedSubmissionIds || []).filter((id) => id !== submission.id);
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 8a. Cập nhật hàng loạt bài nộp (ví dụ khi giáo viên sửa đáp án và hệ thống chấm lại điểm)
app.post('/api/db/submissions/batch', (req, res) => {
  const { submissions } = req.body || {};
  if (Array.isArray(submissions) && submissions.length > 0) {
    const incomingMap = new Map<string, any>();
    submissions.forEach((s: any) => {
      if (s && typeof s.id === 'string' && s.id.trim() && !isPracticeWrongBankSubmissionRecord(s)) {
        incomingMap.set(s.id, s);
      }
    });
    if (incomingMap.size > 0) {
      const existingIds = new Set<string>();
      const updatedExisting = (serverDb.submissions || []).map((s: any) => {
        if (s && s.id && incomingMap.has(s.id)) {
          existingIds.add(s.id);
          return incomingMap.get(s.id);
        }
        return s;
      });
      const brandNew: any[] = [];
      incomingMap.forEach((sub, id) => {
        if (!existingIds.has(id)) {
          brandNew.push(sub);
        }
      });
      serverDb.submissions = [...brandNew, ...updatedExisting];
      serverDb.version = (serverDb.version || 1) + 1;
      saveDatabase(serverDb);
    }
  }
  res.json({ success: true, version: serverDb.version });
});

// 8b. Giáo viên xóa 1 hoặc nhiều bài nộp của học sinh
app.post('/api/db/submissions/delete', (req, res) => {
  const { submissionId, submissionIds } = req.body || {};
  const idsToDelete = new Set<string>();
  if (typeof submissionId === 'string' && submissionId.trim()) {
    idsToDelete.add(submissionId.trim());
  }
  if (Array.isArray(submissionIds)) {
    submissionIds.forEach((id: unknown) => {
      if (typeof id === 'string' && id.trim()) {
        idsToDelete.add(id.trim());
      }
    });
  }

  if (idsToDelete.size > 0) {
    serverDb.submissions = (serverDb.submissions || []).filter((s: any) => !idsToDelete.has(s.id));
    const delSet = new Set(serverDb.deletedSubmissionIds || []);
    idsToDelete.forEach((id) => delSet.add(id));
    serverDb.deletedSubmissionIds = Array.from(delSet).slice(-1000);
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }

  res.json({ success: true, deletedCount: idsToDelete.size, version: serverDb.version });
});

// 9. Lưu nhật ký vi phạm quy chế thi
app.post('/api/db/cheat-logs', (req, res) => {
  const { log } = req.body || {};
  if (log && log.id) {
    serverDb.cheatLogs = [log, ...(serverDb.cheatLogs || []).filter((c: any) => c.id !== log.id)];
    serverDb.deletedCheatLogIds = (serverDb.deletedCheatLogIds || []).filter((id) => id !== log.id);
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 9b. Admin xóa 1 hoặc nhiều nhật ký thi
app.post('/api/db/cheat-logs/delete', (req, res) => {
  const { logId, logIds } = req.body || {};
  const idsToDelete = new Set<string>();
  if (typeof logId === 'string' && logId.trim()) {
    idsToDelete.add(logId.trim());
  }
  if (Array.isArray(logIds)) {
    logIds.forEach((id: unknown) => {
      if (typeof id === 'string' && id.trim()) {
        idsToDelete.add(id.trim());
      }
    });
  }

  if (idsToDelete.size > 0) {
    serverDb.cheatLogs = (serverDb.cheatLogs || []).filter((c: any) => !idsToDelete.has(c.id));
    const delSet = new Set(serverDb.deletedCheatLogIds || []);
    idsToDelete.forEach((id) => delSet.add(id));
    serverDb.deletedCheatLogIds = Array.from(delSet).slice(-1000);
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }

  res.json({ success: true, deletedCount: idsToDelete.size, version: serverDb.version });
});

// 9c. Admin xóa toàn bộ nhật ký thi
app.post('/api/db/cheat-logs/clear', requireAdminAuth, (_req, res) => {
  const delSet = new Set(serverDb.deletedCheatLogIds || []);
  (serverDb.cheatLogs || []).forEach((c: any) => {
    if (c?.id) delSet.add(c.id);
  });
  serverDb.deletedCheatLogIds = Array.from(delSet).slice(-1000);
  serverDb.cheatLogs = [];
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, version: serverDb.version });
});

// 10. Lưu danh sách chuyên đề bài học (merge an toàn theo ID trừ khi replaceAll === true)
app.post('/api/db/lessons', (req, res) => {
  const { lessons: rawLessons, replaceAll } = req.body || {};
  const incomingLessons = Array.isArray(rawLessons) ? rawLessons : [];
  const delLessonSet = new Set(serverDb.deletedLessonIds || []);
  const delClassSet = new Set(serverDb.deletedClassIds || []);

  if (replaceAll === true) {
    serverDb.classroomLessons = incomingLessons.filter(
      (l: any) => l && l.id && !delLessonSet.has(l.id) && (!l.classId || !delClassSet.has(l.classId))
    );
  } else {
    const lessonMap = new Map<string, any>();
    (serverDb.classroomLessons || []).forEach((l: any) => {
      if (l && l.id && !delLessonSet.has(l.id) && (!l.classId || !delClassSet.has(l.classId))) {
        lessonMap.set(l.id, l);
      }
    });
    incomingLessons.forEach((l: any) => {
      if (l && l.id && !delLessonSet.has(l.id) && (!l.classId || !delClassSet.has(l.classId))) {
        lessonMap.set(l.id, l);
      }
    });
    serverDb.classroomLessons = Array.from(lessonMap.values());
  }

  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, version: serverDb.version });
});

// 10b. Lưu 1 bài học (Thêm mới hoặc Cập nhật)
app.post('/api/db/lesson/save', (req, res) => {
  const { lesson } = req.body || {};
  if (lesson && lesson.id) {
    serverDb.deletedLessonIds = (serverDb.deletedLessonIds || []).filter((id) => id !== lesson.id);
    const existingIdx = (serverDb.classroomLessons || []).findIndex((l: any) => l.id === lesson.id);
    if (existingIdx >= 0) {
      serverDb.classroomLessons[existingIdx] = lesson;
    } else {
      serverDb.classroomLessons = [lesson, ...(serverDb.classroomLessons || [])];
    }
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 10c. Xóa 1 bài học khỏi lớp và toàn bộ dữ liệu liên quan + lưu tombstone
app.post('/api/db/lesson/delete', (req, res) => {
  const { lessonId } = req.body || {};
  if (lessonId) {
    serverDb.classroomLessons = (serverDb.classroomLessons || []).filter((l: any) => l.id !== lessonId);
    const delLessonSet = new Set(serverDb.deletedLessonIds || []);
    delLessonSet.add(lessonId);
    serverDb.deletedLessonIds = Array.from(delLessonSet).slice(-500);
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 10d. Lưu danh sách toàn bộ đề thi (tuyệt đối không hồi sinh các mã đề đã xóa)
app.post('/api/db/exams', (req, res) => {
  const incoming = Array.isArray((req.body || {}).exams) ? req.body.exams : [];
  const delSet = new Set(serverDb.deletedExamIds || []);
  serverDb.exams = incoming.filter((e: any) => e && e.id && !delSet.has(e.id));
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, version: serverDb.version });
});

// 10e. Lưu 1 đề thi mới / cập nhật đề thi (tuyệt đối không ghi đè nếu đề đã nằm trong danh sách xóa)
app.post('/api/db/exam/save', (req, res) => {
  const { exam } = req.body || {};
  if (exam && exam.id) {
    const delSet = new Set(serverDb.deletedExamIds || []);
    if (delSet.has(exam.id)) {
      return res.json({ success: false, deleted: true, version: serverDb.version });
    }
    const existingIdx = (serverDb.exams || []).findIndex((e: any) => e && e.id === exam.id);
    const existingExam = existingIdx >= 0 ? serverDb.exams[existingIdx] : null;
    const rawTargets =
      exam.distributionType === 'repository'
        ? []
        : Array.isArray(exam.targetClassIds)
        ? exam.targetClassIds
        : Array.isArray(existingExam?.targetClassIds)
        ? existingExam.targetClassIds
        : [];
    const cleanTargets = Array.from(
      new Set(rawTargets.filter((cid: any) => typeof cid === 'string' && cid.trim()))
    );
    const normalizedDistributionType =
      cleanTargets.length > 0 && exam.distributionType !== 'repository' ? 'classroom' : 'repository';
    const normalizedExam = {
      ...exam,
      targetClassIds: cleanTargets,
      distributionType: normalizedDistributionType,
    };

    if (existingIdx >= 0) {
      serverDb.exams[existingIdx] = normalizedExam;
    } else {
      serverDb.exams = [normalizedExam, ...(serverDb.exams || [])];
    }
    if (normalizedExam.distributionType === 'repository') {
      serverDb.classrooms = (serverDb.classrooms || []).map((cls: any) =>
        cls && Array.isArray(cls.assignedExamIds) && cls.assignedExamIds.includes(normalizedExam.id)
          ? { ...cls, assignedExamIds: cls.assignedExamIds.filter((eid: string) => eid !== normalizedExam.id) }
          : cls
      );
    }
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 10f. Xóa 1 đề thi và TOÀN BỘ dữ liệu liên quan (Bài nộp, Bảng điểm, Cheat Logs, Giao đề trong các lớp)
app.post('/api/db/exam/delete', (req, res) => {
  const { examId } = req.body || {};
  if (examId) {
    // 1. Xóa đề thi và lưu dấu vết đã xóa để đồng bộ xóa sạch trên mọi máy
    serverDb.exams = (serverDb.exams || []).filter((e: any) => e.id !== examId);
    const delSet = new Set(serverDb.deletedExamIds || []);
    delSet.add(examId);
    serverDb.deletedExamIds = Array.from(delSet).slice(-500);

    // 2. Xóa toàn bộ bài làm / bài nộp (submissions) của đề này
    serverDb.submissions = (serverDb.submissions || []).filter((s: any) => s.examId !== examId);

    // 3. Xóa toàn bộ nhật ký vi phạm quy chế thi (cheatLogs) của đề này
    serverDb.cheatLogs = (serverDb.cheatLogs || []).filter((c: any) => c.examId !== examId);

    // 4. Gỡ đề thi khỏi danh sách đã giao của toàn bộ các nhóm lớp
    serverDb.classrooms = (serverDb.classrooms || []).map((cls: any) => ({
      ...cls,
      assignedExamIds: (cls.assignedExamIds || []).filter((id: string) => id !== examId),
    }));

    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 10g. Lấy danh sách đề thi
app.get('/api/db/exams', async (_req, res) => {
  await withTimeout(bootHydrationPromise, 2500, undefined);
  res.json({ success: true, data: serverDb.exams || [] });
});

// 10h. Xóa sạch toàn bộ dữ liệu đề thi cũ, bài làm, cheat logs và phân bổ đề thi
app.post('/api/db/exams/purge-all', requireAdminAuth, (_req, res) => {
  const delSet = new Set(serverDb.deletedExamIds || []);
  (serverDb.exams || []).forEach((e: any) => {
    if (e?.id) delSet.add(e.id);
  });
  delSet.add('exam_bgd_2025_01');
  serverDb.deletedExamIds = Array.from(delSet).slice(-500);
  serverDb.exams = [];
  serverDb.submissions = [];
  serverDb.cheatLogs = [];
  serverDb.classrooms = (serverDb.classrooms || []).map((cls: any) => ({
    ...cls,
    assignedExamIds: [],
  }));
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, message: 'Đã xóa toàn bộ dữ liệu đề thi cũ!', version: serverDb.version });
});

// 11. Lưu tin nhắn chat lớp học (Thêm mới hoặc cập nhật phản ứng)
app.post('/api/db/messages', (req, res) => {
  const { classId, message } = req.body || {};
  if (classId && message) {
    if (!serverDb.classroomMessages[classId]) {
      serverDb.classroomMessages[classId] = [];
    }
    const index = serverDb.classroomMessages[classId].findIndex((m: any) => m.id === message.id);
    if (index >= 0) {
      serverDb.classroomMessages[classId][index] = { ...serverDb.classroomMessages[classId][index], ...message };
    } else {
      serverDb.classroomMessages[classId].push(message);
    }
    // Sắp xếp tin nhắn theo thời gian tăng dần
    serverDb.classroomMessages[classId].sort(
      (a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 11b. Lấy danh sách tin nhắn chat theo lớp học
app.get('/api/db/messages', async (req, res) => {
  await withTimeout(bootHydrationPromise, 2500, undefined);
  const classId = req.query.classId as string;
  if (classId) {
    const list = serverDb.classroomMessages[classId] || [];
    return res.json({ success: true, data: list });
  }
  res.json({ success: true, data: serverDb.classroomMessages });
});

// 11b. Thả biểu cảm Emoji tin nhắn chat
app.post('/api/db/message/reaction', (req, res) => {
  const { classId, messageId, emoji, userId } = req.body || {};
  if (classId && messageId && emoji && userId && serverDb.classroomMessages[classId]) {
    serverDb.classroomMessages[classId] = serverDb.classroomMessages[classId].map((msg: any) => {
      if (msg.id === messageId) {
        const reactions = msg.reactions || [];
        const existing = reactions.find((r: any) => r.emoji === emoji);
        let nextReactions;
        if (existing) {
          if (existing.userIds.includes(userId)) {
            const nextUsers = existing.userIds.filter((uid: string) => uid !== userId);
            if (nextUsers.length === 0) {
              nextReactions = reactions.filter((r: any) => r.emoji !== emoji);
            } else {
              nextReactions = reactions.map((r: any) =>
                r.emoji === emoji ? { ...r, count: nextUsers.length, userIds: nextUsers } : r
              );
            }
          } else {
            nextReactions = reactions.map((r: any) =>
              r.emoji === emoji ? { ...r, count: r.count + 1, userIds: [...r.userIds, userId] } : r
            );
          }
        } else {
          nextReactions = [...reactions, { emoji, count: 1, userIds: [userId] }];
        }
        return { ...msg, reactions: nextReactions };
      }
      return msg;
    });
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 11c. Xóa tin nhắn chat trong nhóm lớp
app.post('/api/db/message/delete', (req, res) => {
  const { classId, messageId } = req.body || {};
  if (classId && messageId && serverDb.classroomMessages[classId]) {
    serverDb.classroomMessages[classId] = serverDb.classroomMessages[classId].filter((m: any) => m.id !== messageId);
    serverDb.version = (serverDb.version || 1) + 1;
    saveDatabase(serverDb);
  }
  res.json({ success: true, version: serverDb.version });
});

// 11d. Hệ thống thông báo tin nhắn toàn hệ thống từ Admin (Hiển thị tại Nhóm Lớp & xóa hẳn theo từng tài khoản)
app.get('/api/db/broadcasts', async (_req, res) => {
  await withTimeout(bootHydrationPromise, 2500, undefined);
  res.json({ success: true, data: serverDb.adminBroadcasts || [] });
});

const VALID_BROADCAST_CATEGORIES = new Set(['general', 'exam', 'urgent', 'maintenance', 'event']);

const sortServerBroadcasts = (arr: any[]) =>
  arr.sort((a: any, b: any) => {
    const pinA = a?.isPinned ? 1 : 0;
    const pinB = b?.isPinned ? 1 : 0;
    if (pinA !== pinB) return pinB - pinA;
    if (pinA === 1) {
      const pTimeA = new Date(a?.pinnedAt || a?.createdAt || 0).getTime();
      const pTimeB = new Date(b?.pinnedAt || b?.createdAt || 0).getTime();
      if (pTimeA !== pTimeB) return pTimeB - pTimeA;
    }
    return new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime();
  });

app.post('/api/db/broadcasts/send', (req, res) => {
  const { broadcast } = req.body || {};
  if (!broadcast || !broadcast.id || !broadcast.title || !broadcast.content) {
    return res.status(400).json({ success: false, error: 'Thiếu thông tin thông báo!' });
  }
  const list = Array.isArray(serverDb.adminBroadcasts) ? serverDb.adminBroadcasts : [];
  const existingIdx = list.findIndex((b: any) => b.id === broadcast.id);
  const targetAudience =
    broadcast.targetAudience === 'teacher' || broadcast.targetAudience === 'student'
      ? broadcast.targetAudience
      : 'all';
  const category = VALID_BROADCAST_CATEGORIES.has(broadcast.category)
    ? broadcast.category
    : broadcast.priority === 'important'
    ? 'urgent'
    : 'general';
  const isPinned = Boolean(broadcast.isPinned);
  const createdAt = broadcast.createdAt || new Date().toISOString();
  const sanitized = {
    ...broadcast,
    targetAudience,
    category,
    priority: category === 'urgent' || broadcast.priority === 'important' ? 'important' : 'normal',
    isPinned,
    pinnedAt: isPinned ? broadcast.pinnedAt || createdAt : undefined,
    deletedByUserIds: Array.isArray(broadcast.deletedByUserIds) ? broadcast.deletedByUserIds : [],
    createdAt,
  };
  if (existingIdx >= 0) {
    list[existingIdx] = { ...list[existingIdx], ...sanitized };
  } else {
    list.unshift(sanitized);
  }
  sortServerBroadcasts(list);
  serverDb.adminBroadcasts = list;
  serverDb.deletedBroadcastIds = (serverDb.deletedBroadcastIds || []).filter((id) => id !== broadcast.id);
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, data: sanitized, version: serverDb.version });
});

app.post('/api/db/broadcasts/pin', (req, res) => {
  const { broadcastId, isPinned } = req.body || {};
  if (!broadcastId || typeof isPinned !== 'boolean') {
    return res.status(400).json({ success: false, error: 'Thiếu broadcastId hoặc trạng thái ghim!' });
  }
  const list = Array.isArray(serverDb.adminBroadcasts) ? serverDb.adminBroadcasts : [];
  let updatedItem: any = null;
  const nextList = list.map((b: any) => {
    if (b && b.id === broadcastId) {
      updatedItem = {
        ...b,
        isPinned,
        pinnedAt: isPinned ? new Date().toISOString() : undefined,
      };
      return updatedItem;
    }
    return b;
  });
  if (!updatedItem) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy thông báo!' });
  }
  sortServerBroadcasts(nextList);
  serverDb.adminBroadcasts = nextList;
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, data: updatedItem, version: serverDb.version });
});

app.post('/api/db/broadcasts/dismiss', (req, res) => {
  const { broadcastId, userId } = req.body || {};
  const normUserId = typeof userId === 'string' ? userId.trim().toLowerCase() : '';
  if (!broadcastId || !normUserId) {
    return res.status(400).json({ success: false, error: 'Thiếu broadcastId hoặc userId!' });
  }
  const list = Array.isArray(serverDb.adminBroadcasts) ? serverDb.adminBroadcasts : [];
  const targetBroadcast = list.find((b: any) => b && b.id === broadcastId);
  if (targetBroadcast?.isPinned) {
    return res.status(403).json({ success: false, error: 'Thông báo đang được ghim, người dùng không thể tự xóa!' });
  }
  let updatedItem: any = null;
  serverDb.adminBroadcasts = list.map((b: any) => {
    if (b && b.id === broadcastId) {
      const prevDeleted = Array.isArray(b.deletedByUserIds) ? b.deletedByUserIds : [];
      const hasAlready = prevDeleted.some((id: string) => String(id).trim().toLowerCase() === normUserId);
      const nextDeleted = hasAlready ? prevDeleted : [...prevDeleted, normUserId];
      updatedItem = { ...b, deletedByUserIds: nextDeleted };
      return updatedItem;
    }
    return b;
  });
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, data: updatedItem, version: serverDb.version });
});

app.post('/api/db/broadcasts/delete', (req, res) => {
  const { broadcastId } = req.body || {};
  if (!broadcastId) {
    return res.status(400).json({ success: false, error: 'Thiếu broadcastId!' });
  }
  serverDb.adminBroadcasts = (serverDb.adminBroadcasts || []).filter((b: any) => b.id !== broadcastId);
  const delSet = new Set(serverDb.deletedBroadcastIds || []);
  delSet.add(broadcastId);
  serverDb.deletedBroadcastIds = Array.from(delSet).slice(-500);
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, version: serverDb.version });
});

// 11d-2. Hệ thống thông báo cá nhân độc lập theo từng userId
const normalizeServerNotifUserId = (raw: unknown): string =>
  typeof raw === 'string' ? raw.trim().toLowerCase() : '';

app.get('/api/db/notifications', async (req, res) => {
  await withTimeout(bootHydrationPromise, 2500, undefined);
  const uid = normalizeServerNotifUserId(req.query?.userId);
  if (!uid) {
    return res.status(400).json({ success: false, error: 'Thiếu userId!' });
  }
  const map = serverDb.userNotifications || {};
  const deletedMap = serverDb.deletedUserNotificationIds || {};
  const deletedSet = new Set(Array.isArray(deletedMap[uid]) ? deletedMap[uid] : []);
  const items = (Array.isArray(map[uid]) ? map[uid] : [])
    .filter((n: any) => n && n.id && !deletedSet.has(n.id))
    .sort((a: any, b: any) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
    .slice(0, 60);
  res.json({ success: true, data: items, deletedIds: Array.from(deletedSet) });
});

app.post('/api/db/notifications/save', (req, res) => {
  const { userId, notification } = req.body || {};
  const uid = normalizeServerNotifUserId(userId || notification?.userId);
  if (!uid || !notification || !notification.id) {
    return res.status(400).json({ success: false, error: 'Thiếu thông tin thông báo cá nhân!' });
  }
  if (!serverDb.userNotifications || typeof serverDb.userNotifications !== 'object') {
    serverDb.userNotifications = {};
  }
  if (!serverDb.deletedUserNotificationIds || typeof serverDb.deletedUserNotificationIds !== 'object') {
    serverDb.deletedUserNotificationIds = {};
  }
  const deletedList = Array.isArray(serverDb.deletedUserNotificationIds[uid])
    ? serverDb.deletedUserNotificationIds[uid]
    : [];
  if (deletedList.includes(notification.id)) {
    return res.json({ success: true, skippedDeleted: true });
  }
  const current = Array.isArray(serverDb.userNotifications[uid]) ? serverDb.userNotifications[uid] : [];
  const sanitized = {
    ...notification,
    userId: uid,
    title: String(notification.title || '').slice(0, 300),
    message: String(notification.message || '').slice(0, 1500),
    isRead: Boolean(notification.isRead),
    timestamp: notification.timestamp || new Date().toISOString(),
  };
  const next = [sanitized, ...current.filter((item: any) => item && item.id !== sanitized.id)]
    .sort((a: any, b: any) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
    .slice(0, 60);
  serverDb.userNotifications[uid] = next;
  saveDatabase(serverDb);
  res.json({ success: true, data: sanitized });
});

app.post('/api/db/notifications/mark-read', (req, res) => {
  const { userId, notificationIds } = req.body || {};
  const uid = normalizeServerNotifUserId(userId);
  if (!uid) {
    return res.status(400).json({ success: false, error: 'Thiếu userId!' });
  }
  if (!serverDb.userNotifications || !Array.isArray(serverDb.userNotifications[uid])) {
    return res.json({ success: true });
  }
  const markAll = notificationIds === 'all';
  const idSet = new Set(Array.isArray(notificationIds) ? notificationIds : []);
  serverDb.userNotifications[uid] = serverDb.userNotifications[uid].map((item: any) =>
    item && (markAll || idSet.has(item.id)) ? { ...item, isRead: true } : item
  );
  saveDatabase(serverDb);
  res.json({ success: true });
});

app.post('/api/db/notifications/delete', (req, res) => {
  const { userId, notificationIds } = req.body || {};
  const uid = normalizeServerNotifUserId(userId);
  if (!uid) {
    return res.status(400).json({ success: false, error: 'Thiếu userId!' });
  }
  if (!serverDb.userNotifications || typeof serverDb.userNotifications !== 'object') {
    serverDb.userNotifications = {};
  }
  if (!serverDb.deletedUserNotificationIds || typeof serverDb.deletedUserNotificationIds !== 'object') {
    serverDb.deletedUserNotificationIds = {};
  }
  const current = Array.isArray(serverDb.userNotifications[uid]) ? serverDb.userNotifications[uid] : [];
  const deleteAll = notificationIds === 'all';
  const targetIds = deleteAll
    ? current.map((n: any) => n?.id).filter((id: unknown): id is string => typeof id === 'string')
    : Array.isArray(notificationIds)
    ? notificationIds.filter((id: unknown): id is string => typeof id === 'string')
    : [];
  const idSet = new Set(targetIds);
  const deletedSet = new Set<string>(
    Array.isArray(serverDb.deletedUserNotificationIds[uid]) ? serverDb.deletedUserNotificationIds[uid] : []
  );
  targetIds.forEach((id: string) => deletedSet.add(id));
  serverDb.deletedUserNotificationIds[uid] = Array.from(deletedSet).slice(-400);
  serverDb.userNotifications[uid] = deleteAll
    ? []
    : current.filter((item: any) => item && !idSet.has(item.id));
  saveDatabase(serverDb);
  res.json({ success: true });
});

// 11e. Ngân hàng câu hỏi tái sử dụng (Question Bank)
app.get('/api/db/question-bank', async (_req, res) => {
  await withTimeout(bootHydrationPromise, 2500, undefined);
  res.json({ success: true, data: serverDb.questionBank || [] });
});

app.post('/api/db/question-bank/save', (req, res) => {
  const { items } = req.body || {};
  if (!Array.isArray(items)) {
    return res.status(400).json({ success: false, error: 'Danh sách câu hỏi không hợp lệ!' });
  }
  const map = new Map<string, any>();
  (serverDb.questionBank || []).forEach((it: any) => {
    if (it && it.id) map.set(it.id, it);
  });
  items.forEach((it: any) => {
    if (it && it.id) map.set(it.id, it);
  });
  serverDb.questionBank = Array.from(map.values());
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, count: serverDb.questionBank.length, version: serverDb.version });
});

app.post('/api/db/question-bank/delete', (req, res) => {
  const { itemId } = req.body || {};
  if (!itemId) {
    return res.status(400).json({ success: false, error: 'Thiếu itemId!' });
  }
  serverDb.questionBank = (serverDb.questionBank || []).filter((it: any) => it.id !== itemId);
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, version: serverDb.version });
});

app.post('/api/db/question-bank/clear', requireAdminAuth, (_req, res) => {
  serverDb.questionBank = [];
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, count: 0, version: serverDb.version });
});

// 11e-2. Trò chơi luyện tập & Bảng xếp hạng toàn server theo khối lớp
const safeServerGamePlayerKey = (studentId: string) =>
  String(studentId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_') || 'student';

const normalizeServerGameGrade = (val: unknown): 10 | 11 | 12 => {
  const num = Number(val);
  if (num === 10) return 10;
  if (num === 11) return 11;
  return 12;
};

app.get('/api/db/game/version', (_req, res) => {
  res.json({
    success: true,
    gameVersion: serverGameMeta.gameVersion,
    leaderboardVersion: serverGameMeta.leaderboardVersion,
    questionCount: serverGameQuestions.length,
    hydrating: isGameHydrating,
  });
});

app.get('/api/db/game/state', async (req, res) => {
  // Nếu kho cục bộ chưa có câu hỏi (cold-start / container mới), chờ hydrate game_questions tối đa 12s để học sinh luôn tải được ngay
  if (serverGameQuestions.length === 0) {
    if (!isGameHydrating && Date.now() - serverGameMeta.lastGameHydrateAt > 30_000) {
      bootGameHydrationPromise = hydrateGameQuestionsFromFirestore(false).catch(() => {});
    }
    await withTimeout(bootGameHydrationPromise, 12000, undefined);
  }
  const sinceVersionRaw = req.query.sinceVersion;
  const sinceVersion = sinceVersionRaw !== undefined ? Number(sinceVersionRaw) : NaN;
  const sinceLbVersionRaw = req.query.sinceLbVersion;
  const sinceLbVersion = sinceLbVersionRaw !== undefined ? Number(sinceLbVersionRaw) : NaN;

  const questionsUnchanged =
    Number.isFinite(sinceVersion) &&
    sinceVersion === serverGameMeta.gameVersion &&
    serverGameQuestions.length > 0;
  const lbUnchanged =
    Number.isFinite(sinceLbVersion) && sinceLbVersion === serverGameMeta.leaderboardVersion;

  if (questionsUnchanged && lbUnchanged) {
    return res.json({
      success: true,
      unchanged: true,
      hydrating: isGameHydrating,
      gameVersion: serverGameMeta.gameVersion,
      leaderboardVersion: serverGameMeta.leaderboardVersion,
      questionCount: serverGameQuestions.length,
    });
  }

  res.json({
    success: true,
    hydrating: isGameHydrating,
    gameVersion: serverGameMeta.gameVersion,
    leaderboardVersion: serverGameMeta.leaderboardVersion,
    questionCount: serverGameQuestions.length,
    data: {
      ...(questionsUnchanged ? {} : { gameQuestions: serverGameQuestions }),
      ...(lbUnchanged ? {} : { gameLeaderboard: serverGameLeaderboard }),
    },
  });
});

app.post('/api/db/game/questions/save', requireAdminAuth, (req, res) => {
  const { items } = req.body || {};
  const authUser = (req as any).authUser;
  if (!Array.isArray(items)) {
    return res.status(400).json({ success: false, error: 'Danh sách câu hỏi trò chơi không hợp lệ!' });
  }
  const map = new Map<string, any>();
  serverGameQuestions.forEach((it: any) => {
    if (it && it.id) map.set(it.id, it);
  });
  let savedCount = 0;
  const replacedAudioUrls: string[] = [];
  const replacedImageUrls: string[] = [];
  const nowIso = new Date().toISOString();
  const allowedTypes = [
    'mcq',
    'true_false',
    'short_answer',
    'flashcard',
    'listening',
    'matching',
    'fill_blank',
  ];
  const allowedGameSubjects = [
    'Toán Học',
    'Vật Lý',
    'Hóa Học',
    'Ngữ Văn',
    'Tiếng Anh',
    'Tiếng Trung',
    'Lịch Sử',
    'Địa Lý',
    'Sinh Học',
    'Pháp Luật',
  ];
  const sanitizeGameAudioUrl = (rawUrl: unknown): string => {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim().slice(0, 2000);
    if (!trimmed) return '';
    if (trimmed.startsWith('/api/files/')) return trimmed;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
    } catch {
      return '';
    }
    return '';
  };

  items.slice(0, 200).forEach((raw: any) => {
    if (!raw || typeof raw !== 'object') return;
    const id = String(raw.id || '').trim().slice(0, 128);
    const prompt = String(raw.prompt || '').trim().slice(0, 4000);
    const correctAnswer = String(raw.correctAnswer || '').trim().slice(0, 1000);
    if (!id || !prompt || !correctAnswer) return;
    const prev = map.get(id);
    const type = allowedTypes.includes(raw.type) ? String(raw.type) : 'mcq';
    const diff = ['nb', 'th', 'vd', 'vdc'].includes(raw.difficulty) ? raw.difficulty : 'th';
    const hasMcqOptions =
      (type === 'mcq' || type === 'listening') &&
      Array.isArray(raw.options) &&
      raw.options.length >= 4;
    const sanitizedOptions = hasMcqOptions
      ? raw.options.slice(0, 4).map((o: any, idx: number) => ({
          key: (['A', 'B', 'C', 'D'].includes(String(o?.key || '').toUpperCase())
            ? String(o.key).toUpperCase()
            : ['A', 'B', 'C', 'D'][idx]) as 'A' | 'B' | 'C' | 'D',
          text: String(o?.text || '').trim().slice(0, 1200),
          ...(typeof o?.imageUrl === 'string' && o.imageUrl.trim()
            ? { imageUrl: o.imageUrl.trim().slice(0, 2000) }
            : {}),
        }))
      : undefined;
    if (type === 'mcq' && (!sanitizedOptions || sanitizedOptions.length < 4)) return;
    const sanitizedTfItems =
      type === 'true_false' && Array.isArray(raw.tfItems)
        ? raw.tfItems.slice(0, 4).map((item: any, idx: number) => {
            const rawSub = String(item?.subKey || '').toLowerCase();
            const subKey = (['a', 'b', 'c', 'd'].includes(rawSub)
              ? rawSub
              : ['a', 'b', 'c', 'd'][idx]) as 'a' | 'b' | 'c' | 'd';
            return {
              subKey,
              text: String(item?.text || '').trim().slice(0, 1200),
              isCorrect: Boolean(item?.isCorrect),
              ...(typeof item?.imageUrl === 'string' && item.imageUrl.trim()
                ? { imageUrl: item.imageUrl.trim().slice(0, 2000) }
                : {}),
            };
          })
        : undefined;
    if (type === 'true_false' && (!sanitizedTfItems || sanitizedTfItems.length < 4)) return;
    const sanitizedMatchingPairs =
      type === 'matching' && Array.isArray(raw.matchingPairs)
        ? raw.matchingPairs
            .slice(0, 8)
            .map((p: any, idx: number) => ({
              id: String(p?.id || `p_${idx + 1}`).trim().slice(0, 64),
              left: String(p?.left || '').trim().slice(0, 500),
              right: String(p?.right || '').trim().slice(0, 500),
            }))
            .filter((p: any) => p.left && p.right)
        : undefined;
    if (type === 'matching' && (!sanitizedMatchingPairs || sanitizedMatchingPairs.length < 2)) {
      return;
    }
    const sanitizedBlankAnswers =
      type === 'fill_blank' && Array.isArray(raw.blankAnswers)
        ? raw.blankAnswers
            .slice(0, 12)
            .map((a: any) => String(a || '').trim().slice(0, 240))
            .filter(Boolean)
        : undefined;
    if (type === 'fill_blank' && (!sanitizedBlankAnswers || sanitizedBlankAnswers.length < 1)) {
      return;
    }
    const rawSubj = String(raw.subject || '').trim();
    let normalizedSubject = 'Toán Học';
    if (allowedGameSubjects.includes(rawSubj)) {
      normalizedSubject = rawSubj;
    } else {
      const lower = rawSubj.toLowerCase();
      if (lower.includes('vật lý') || lower.includes('vat ly') || lower === 'lý' || lower === 'ly') normalizedSubject = 'Vật Lý';
      else if (lower.includes('hóa') || lower.includes('hoa')) normalizedSubject = 'Hóa Học';
      else if (lower.includes('văn') || lower.includes('van')) normalizedSubject = 'Ngữ Văn';
      else if (lower.includes('anh') || lower.includes('english')) normalizedSubject = 'Tiếng Anh';
      else if (
        lower.includes('tiếng trung') ||
        lower.includes('tieng trung') ||
        lower.includes('trung') ||
        lower.includes('chinese') ||
        lower.includes('mandarin') ||
        lower.includes('hán ngữ') ||
        lower.includes('han ngu') ||
        lower.includes('hsk') ||
        lower.includes('中文')
      ) {
        normalizedSubject = 'Tiếng Trung';
      }
      else if (lower.includes('sử') || lower.includes('su') || lower.includes('history')) normalizedSubject = 'Lịch Sử';
      else if (lower.includes('địa') || lower.includes('dia')) normalizedSubject = 'Địa Lý';
      else if (lower.includes('sinh') || lower.includes('bio')) normalizedSubject = 'Sinh Học';
      else if (lower.includes('pháp luật') || lower.includes('phap luat') || lower.includes('gdkt') || lower.includes('gdcd')) normalizedSubject = 'Pháp Luật';
    }
    const nextAudioUrl = sanitizeGameAudioUrl(raw.audioUrl);
    const nextAudioName =
      nextAudioUrl && typeof raw.audioName === 'string'
        ? raw.audioName.trim().slice(0, 240)
        : '';
    const replacedOldAudio =
      prev?.audioUrl && prev.audioUrl !== nextAudioUrl ? String(prev.audioUrl) : '';
    const sanitizedPhonetic =
      type === 'flashcard' && typeof raw.phonetic === 'string'
        ? raw.phonetic.trim().slice(0, 200)
        : '';
    const finalCorrectAnswer =
      type === 'mcq' || (type === 'listening' && sanitizedOptions)
        ? correctAnswer.toUpperCase()
        : correctAnswer;
    map.set(id, {
      id,
      grade: normalizeServerGameGrade(raw.grade),
      subject: normalizedSubject,
      topic: String(raw.topic || 'Tổng hợp').trim().slice(0, 160),
      difficulty: diff,
      type,
      prompt,
      ...(sanitizedPhonetic ? { phonetic: sanitizedPhonetic } : {}),
      ...(sanitizedOptions ? { options: sanitizedOptions } : {}),
      ...(sanitizedTfItems ? { tfItems: sanitizedTfItems } : {}),
      ...(sanitizedMatchingPairs ? { matchingPairs: sanitizedMatchingPairs } : {}),
      ...(sanitizedBlankAnswers ? { blankAnswers: sanitizedBlankAnswers } : {}),
      correctAnswer: finalCorrectAnswer,
      explanation: typeof raw.explanation === 'string' ? raw.explanation.trim().slice(0, 4000) : '',
      ...(typeof raw.imageUrl === 'string' && /^(\/api\/files\/|\/assets\/|https?:\/\/)/i.test(raw.imageUrl.trim())
        ? { imageUrl: raw.imageUrl.trim().slice(0, 2000) }
        : {}),
      ...(nextAudioUrl ? { audioUrl: nextAudioUrl } : {}),
      ...(nextAudioName ? { audioName: nextAudioName } : {}),
      createdById: String(authUser?.id || raw.createdById || prev?.createdById || 'admin').trim().slice(0, 128),
      createdByName: String(authUser?.name || raw.createdByName || prev?.createdByName || 'Quản trị viên').trim().slice(0, 160),
      createdAt: String(raw.createdAt || prev?.createdAt || nowIso),
      updatedAt: nowIso,
      totalAttempts: Math.max(0, Number(prev?.totalAttempts ?? raw.totalAttempts) || 0),
      totalCorrect: Math.max(0, Number(prev?.totalCorrect ?? raw.totalCorrect) || 0),
    });
    if (replacedOldAudio) {
      replacedAudioUrls.push(replacedOldAudio);
    }
    const nextImgUrl =
      typeof raw.imageUrl === 'string' && /^(\/api\/files\/|\/assets\/|https?:\/\/)/i.test(raw.imageUrl.trim())
        ? raw.imageUrl.trim().slice(0, 2000)
        : '';
    if (prev?.imageUrl && prev.imageUrl !== nextImgUrl) {
      replacedImageUrls.push(String(prev.imageUrl));
    }
    savedCount += 1;
  });
  serverGameQuestions = Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
  if (Array.isArray(serverDb.deletedGameQuestionIds) && serverDb.deletedGameQuestionIds.length > 0) {
    const prevDeletedLen = serverDb.deletedGameQuestionIds.length;
    const savedIds = new Set(items.map((raw: any) => String(raw?.id || '').trim()).filter(Boolean));
    serverDb.deletedGameQuestionIds = serverDb.deletedGameQuestionIds.filter((id) => !savedIds.has(id));
    if (serverDb.deletedGameQuestionIds.length !== prevDeletedLen) {
      saveDatabase(serverDb);
    }
  }
  if (replacedAudioUrls.length > 0) {
    cleanupOrphanedGameAudioFiles(replacedAudioUrls);
  }
  if (replacedImageUrls.length > 0) {
    cleanupOrphanedGameImageFiles(replacedImageUrls);
  }
  serverGameMeta.gameVersion += 1;
  serverGameMeta.lastGameSyncUpdatedAt = nowIso;
  saveGameQuestionsNow();
  scheduleGameChunkSync(2000);
  res.json({
    success: true,
    savedCount,
    count: serverGameQuestions.length,
    gameVersion: serverGameMeta.gameVersion,
    version: serverDb.version,
  });
});

app.post('/api/db/game/questions/delete', requireAdminAuth, (req, res) => {
  const { questionId } = req.body || {};
  if (!questionId) {
    return res.status(400).json({ success: false, error: 'Thiếu questionId!' });
  }
  const targetId = String(questionId);
  const removedAudioUrls: string[] = [];
  const removedImageUrls: string[] = [];
  serverGameQuestions = serverGameQuestions.filter((it: any) => {
    if (it && it.id === targetId) {
      if (typeof it.audioUrl === 'string' && it.audioUrl) removedAudioUrls.push(it.audioUrl);
      if (typeof it.imageUrl === 'string' && it.imageUrl) removedImageUrls.push(it.imageUrl);
      return false;
    }
    return true;
  });
  serverDb.deletedGameQuestionIds = Array.from(
    new Set([...(serverDb.deletedGameQuestionIds || []), targetId])
  ).slice(-2000);
  if (removedAudioUrls.length > 0) {
    cleanupOrphanedGameAudioFiles(removedAudioUrls);
  }
  if (removedImageUrls.length > 0) {
    cleanupOrphanedGameImageFiles(removedImageUrls);
  }
  serverGameMeta.gameVersion += 1;
  saveGameQuestionsNow();
  saveDatabase(serverDb);
  scheduleGameChunkSync(2000);
  res.json({ success: true, gameVersion: serverGameMeta.gameVersion, version: serverDb.version });
});

app.post('/api/db/game/questions/clear', requireAdminAuth, (_req, res) => {
  const existing = serverGameQuestions;
  const deletedIds = existing.map((it: any) => String(it?.id || '')).filter(Boolean);
  const removedAudioUrls = existing
    .map((it: any) => (typeof it?.audioUrl === 'string' ? it.audioUrl : ''))
    .filter(Boolean);
  const removedImageUrls = existing
    .map((it: any) => (typeof it?.imageUrl === 'string' ? it.imageUrl : ''))
    .filter(Boolean);
  serverGameQuestions = [];
  if (deletedIds.length > 0) {
    serverDb.deletedGameQuestionIds = Array.from(
      new Set([...(serverDb.deletedGameQuestionIds || []), ...deletedIds])
    ).slice(-2000);
  }
  const removedAudioFiles = cleanupOrphanedGameAudioFiles(removedAudioUrls);
  const removedImageFiles = cleanupOrphanedGameImageFiles(removedImageUrls);
  serverGameMeta.gameVersion += 1;
  saveGameQuestionsNow();
  saveDatabase(serverDb);
  scheduleGameChunkSync(500);
  res.json({
    success: true,
    deletedCount: deletedIds.length,
    deletedIds,
    removedAudioFiles,
    removedImageFiles,
    gameVersion: serverGameMeta.gameVersion,
    version: serverDb.version,
  });
});

app.post('/api/db/game/stats/record', (req, res) => {
  const {
    studentId,
    studentName,
    grade,
    avatar,
    schoolName,
    answeredDelta,
    correctDelta,
    scoreDelta,
    currentStreak,
    bestStreak,
    gamesPlayedDelta,
    questionId,
    isCorrect,
  } = req.body || {};

  const sid = String(studentId || '').trim().slice(0, 128);
  if (!sid) {
    return res.status(400).json({ success: false, error: 'Thiếu studentId!' });
  }
  const key = safeServerGamePlayerKey(sid);
  const nowIso = new Date().toISOString();
  if (!serverGameLeaderboard || typeof serverGameLeaderboard !== 'object') {
    serverGameLeaderboard = {};
  }
  const prev = serverGameLeaderboard[key] || {
    studentId: sid,
    studentName: String(studentName || 'Học sinh').trim().slice(0, 160),
    grade: normalizeServerGameGrade(grade),
    totalAnswered: 0,
    totalCorrect: 0,
    totalScore: 0,
    currentStreak: 0,
    bestStreak: 0,
    gamesPlayed: 0,
    lastPlayedAt: nowIso,
    updatedAt: nowIso,
    answeredCorrectQuestionIds: [],
  };

  const aDelta = Math.max(0, Math.min(200, Math.floor(Number(answeredDelta) || 0)));
  const cDelta = Math.max(0, Math.min(aDelta || 200, Math.floor(Number(correctDelta) || 0)));
  const sDelta = Math.max(0, Math.min(50000, Math.floor(Number(scoreDelta) || 0)));
  const gDelta = Math.max(0, Math.min(10, Math.floor(Number(gamesPlayedDelta) || 0)));
  const nextStreak =
    currentStreak !== undefined && Number.isFinite(Number(currentStreak))
      ? Math.max(0, Math.floor(Number(currentStreak)))
      : Number(prev.currentStreak) || 0;
  const nextBestStreak = Math.max(
    Number(prev.bestStreak) || 0,
    nextStreak,
    Math.max(0, Math.floor(Number(bestStreak) || 0))
  );

  let solvedIds: string[] = Array.isArray(prev.answeredCorrectQuestionIds)
    ? prev.answeredCorrectQuestionIds.filter((x: unknown): x is string => typeof x === 'string')
    : [];
  if (isCorrect && typeof questionId === 'string' && questionId.trim()) {
    const qid = questionId.trim().slice(0, 128);
    if (!solvedIds.includes(qid)) {
      solvedIds = [...solvedIds.slice(-4999), qid];
    }
  }

  const nextRecord = {
    ...prev,
    studentId: sid,
    studentName: String(studentName || prev.studentName || 'Học sinh').trim().slice(0, 160),
    grade: normalizeServerGameGrade(grade ?? prev.grade),
    ...(typeof avatar === 'string' && avatar.trim() ? { avatar: avatar.trim().slice(0, 2000) } : {}),
    ...(typeof schoolName === 'string' && schoolName.trim()
      ? { schoolName: schoolName.trim().slice(0, 200) }
      : {}),
    totalAnswered: (Number(prev.totalAnswered) || 0) + aDelta,
    totalCorrect: (Number(prev.totalCorrect) || 0) + cDelta,
    totalScore: (Number(prev.totalScore) || 0) + sDelta,
    currentStreak: nextStreak,
    bestStreak: nextBestStreak,
    gamesPlayed: (Number(prev.gamesPlayed) || 0) + gDelta,
    lastPlayedAt: nowIso,
    updatedAt: nowIso,
    answeredCorrectQuestionIds: solvedIds,
  };

  serverGameLeaderboard[key] = nextRecord;
  serverGameMeta.leaderboardVersion += 1;
  scheduleGameLeaderboardFlush(1500);

  // Cập nhật bộ đếm thống kê câu hỏi trong RAM và ghi đĩa theo chu kỳ (không viết lại cả kho hay tăng serverDb.version mỗi câu trả lời)
  if (typeof questionId === 'string' && questionId.trim() && aDelta > 0) {
    const qid = questionId.trim();
    const qIdx = serverGameQuestions.findIndex((it: any) => it && it.id === qid);
    if (qIdx >= 0) {
      serverGameQuestions[qIdx] = {
        ...serverGameQuestions[qIdx],
        totalAttempts: (Number(serverGameQuestions[qIdx].totalAttempts) || 0) + aDelta,
        totalCorrect: (Number(serverGameQuestions[qIdx].totalCorrect) || 0) + cDelta,
      };
      scheduleGameQuestionsFlush(30_000);
    }
  }

  res.json({
    success: true,
    stats: nextRecord,
    leaderboardVersion: serverGameMeta.leaderboardVersion,
    version: serverDb.version,
  });
});

// 11f. Đấu trường Live Quiz trong nhóm lớp
app.get('/api/db/live-quizzes', async (_req, res) => {
  await withTimeout(bootHydrationPromise, 2500, undefined);
  res.json({ success: true, data: serverDb.liveQuizzes || [] });
});

const safeServerLiveParticipantKey = (studentId: string) =>
  String(studentId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_') || 'student';

const mergeServerLiveParticipants = (a: Record<string, any> = {}, b: Record<string, any> = {}) => {
  const out: Record<string, any> = {};
  const ingest = (map: Record<string, any>) => {
    if (!map || typeof map !== 'object') return;
    for (const [k, p] of Object.entries(map)) {
      if (!p || typeof p !== 'object') continue;
      const sid = String(p.studentId || k || '').trim();
      const sKey = safeServerLiveParticipantKey(sid);
      const prev = out[sKey];
      if (!prev) {
        out[sKey] = {
          ...p,
          studentId: sid || sKey,
          score: Number(p.score) || 0,
          correctCount: Number(p.correctCount) || 0,
          answeredIndices: { ...(p.answeredIndices || {}) },
        };
      } else {
        out[sKey] = {
          ...prev,
          ...p,
          studentId: sid || prev.studentId,
          studentName: p.studentName || prev.studentName,
          score: Math.max(Number(prev.score) || 0, Number(p.score) || 0),
          correctCount: Math.max(Number(prev.correctCount) || 0, Number(p.correctCount) || 0),
          answeredIndices: { ...(prev.answeredIndices || {}), ...(p.answeredIndices || {}) },
        };
      }
    }
  };
  ingest(a);
  ingest(b);
  return out;
};

const liveStatusRank = (status?: string) =>
  status === 'finished' ? 2 : status === 'in_progress' ? 1 : 0;

const pickMoreProgressedServerLiveQuiz = (existing: any, incoming: any) => {
  if (!existing) return incoming;
  if (!incoming) return existing;
  const mergedParticipants = mergeServerLiveParticipants(existing.participants || {}, incoming.participants || {});
  const exVer = Number(existing.stateVersion) || 0;
  const inVer = Number(incoming.stateVersion) || 0;
  let winner = incoming;
  if (exVer !== inVer) {
    winner = exVer > inVer ? existing : incoming;
  } else {
    const exStatus = liveStatusRank(existing.status);
    const inStatus = liveStatusRank(incoming.status);
    if (exStatus !== inStatus) {
      winner = exStatus > inStatus ? existing : incoming;
    } else if (existing.status === 'in_progress' && incoming.status === 'in_progress') {
      const exQIdx = Number(existing.currentQuestionIndex) || 0;
      const inQIdx = Number(incoming.currentQuestionIndex) || 0;
      if (exQIdx !== inQIdx) {
        winner = exQIdx > inQIdx ? existing : incoming;
      } else {
        const exTime = new Date(existing.questionStartedAt || existing.updatedAt || 0).getTime();
        const inTime = new Date(incoming.questionStartedAt || incoming.updatedAt || 0).getTime();
        winner = inTime >= exTime ? incoming : existing;
      }
    } else {
      const exTime = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
      const inTime = new Date(incoming.updatedAt || incoming.createdAt || 0).getTime();
      winner = inTime >= exTime ? incoming : existing;
    }
  }
  return {
    ...winner,
    participants: mergedParticipants,
  };
};

app.post('/api/db/live-quizzes/save', (req, res) => {
  const { quiz } = req.body || {};
  if (!quiz || !quiz.id) {
    return res.status(400).json({ success: false, error: 'Dữ liệu phiên Live Quiz không hợp lệ!' });
  }
  const list = Array.isArray(serverDb.liveQuizzes) ? serverDb.liveQuizzes : [];
  const idx = list.findIndex((q: any) => q.id === quiz.id);
  const nextQuiz = {
    ...quiz,
    stateVersion: Number(quiz.stateVersion) || 1,
    updatedAt: new Date().toISOString(),
  };
  if (idx >= 0) {
    list[idx] = pickMoreProgressedServerLiveQuiz(list[idx], nextQuiz);
  } else {
    list.unshift({
      ...nextQuiz,
      participants: mergeServerLiveParticipants(nextQuiz.participants || {}, {}),
    });
  }
  serverDb.liveQuizzes = list.slice(0, 40);
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, quiz: list[idx >= 0 ? idx : 0], version: serverDb.version });
});

app.post('/api/db/live-quizzes/answer', (req, res) => {
  const { quizId, studentId, studentName, questionIndex, answer, isCorrect, scoreDelta } = req.body || {};
  if (!quizId || !studentId || questionIndex === undefined) {
    return res.status(400).json({ success: false, error: 'Thiếu thông tin trả lời Live Quiz!' });
  }
  const list = Array.isArray(serverDb.liveQuizzes) ? serverDb.liveQuizzes : [];
  const idx = list.findIndex((q: any) => q.id === quizId);
  if (idx < 0) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy phòng Live Quiz!' });
  }
  const quiz = list[idx];
  const qKey = String(questionIndex);
  const safeKey = safeServerLiveParticipantKey(String(studentId));
  const normId = String(studentId).trim().toLowerCase();
  const participants = mergeServerLiveParticipants(quiz.participants || {}, {});
  const matched =
    participants[safeKey] ||
    Object.values(participants).find((p: any) => String(p?.studentId || '').trim().toLowerCase() === normId);
  const prev = matched || {
    studentId,
    studentName: studentName || studentId,
    score: 0,
    correctCount: 0,
    answeredIndices: {},
  };
  if (prev.answeredIndices && prev.answeredIndices[qKey] !== undefined) {
    return res.json({ success: true, quiz: { ...quiz, participants }, alreadyAnswered: true });
  }
  const nextParticipant = {
    ...prev,
    studentId,
    studentName: studentName || prev.studentName,
    score: (Number(prev.score) || 0) + (Number(scoreDelta) || 0),
    correctCount: (Number(prev.correctCount) || 0) + (isCorrect ? 1 : 0),
    answeredIndices: { ...(prev.answeredIndices || {}), [qKey]: String(answer ?? '') },
    lastAnsweredAt: new Date().toISOString(),
  };
  participants[safeKey] = nextParticipant;
  list[idx] = { ...quiz, participants };
  serverDb.liveQuizzes = list;
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, quiz: list[idx], version: serverDb.version });
});

app.post('/api/db/live-quizzes/delete', (req, res) => {
  const { quizId } = req.body || {};
  if (!quizId) return res.status(400).json({ success: false, error: 'Thiếu quizId!' });
  serverDb.liveQuizzes = (serverDb.liveQuizzes || []).filter((q: any) => q.id !== quizId);
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({ success: true, version: serverDb.version });
});

// 12. Khởi tạo lại dữ liệu sạch (Chỉ giữ duy nhất 1 tài khoản Admin)
app.post('/api/db/reset-clean', requireAdminAuth, (_req, res) => {
  serverDb = getCleanInitialDb();
  serverDb.version = (serverDb.version || 1) + 1;
  saveDatabase(serverDb);
  res.json({
    success: true,
    version: serverDb.version,
    data: { ...serverDb, users: serverDb.users.map(sanitizeUserForClient) },
  });
});

const ALLOWED_AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.wav', '.ogg']);
const MAX_AUDIO_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.docx',
  '.doc',
  '.txt',
  '.tex',
  '.latex',
  '.ltx',
  '.mp3',
  '.m4a',
  '.wav',
  '.ogg',
]);

const INLINE_SAFE_MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

function cleanupOrphanedGameAudioFiles(candidateUrls: string[]): number {
  if (!Array.isArray(candidateUrls) || candidateUrls.length === 0) return 0;
  const stillReferenced = new Set<string>();
  serverGameQuestions.forEach((q: any) => {
    if (typeof q?.audioUrl === 'string' && q.audioUrl.startsWith('/api/files/')) {
      stillReferenced.add(q.audioUrl);
    }
  });
  const resolvedUploadsDir = path.resolve(UPLOADS_DIR);
  let removed = 0;
  new Set(candidateUrls).forEach((url) => {
    if (!url || !url.startsWith('/api/files/') || stillReferenced.has(url)) return;
    const rawName = url.slice('/api/files/'.length).split('?')[0];
    let decoded = rawName;
    try {
      decoded = decodeURIComponent(rawName);
    } catch {
      decoded = rawName;
    }
    const safeName = path.basename(decoded);
    const ext = path.extname(safeName).toLowerCase();
    if (!ALLOWED_AUDIO_EXTENSIONS.has(ext)) return;
    const filePath = path.resolve(UPLOADS_DIR, safeName);
    if (!filePath.startsWith(resolvedUploadsDir + path.sep)) return;
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        removed += 1;
      }
    } catch {
      // ignore disk unlink error
    }
  });
  return removed;
}

function cleanupOrphanedGameImageFiles(candidateUrls: string[]): number {
  if (!Array.isArray(candidateUrls) || candidateUrls.length === 0) return 0;
  const stillReferenced = new Set<string>();
  serverGameQuestions.forEach((q: any) => {
    if (typeof q?.imageUrl === 'string' && q.imageUrl.startsWith('/api/files/')) {
      stillReferenced.add(q.imageUrl);
    }
  });
  const resolvedUploadsDir = path.resolve(UPLOADS_DIR);
  let removed = 0;
  new Set(candidateUrls).forEach((url) => {
    if (!url || !url.startsWith('/api/files/') || stillReferenced.has(url)) return;
    const rawName = url.slice('/api/files/'.length).split('?')[0];
    let decoded = rawName;
    try {
      decoded = decodeURIComponent(rawName);
    } catch {
      decoded = rawName;
    }
    const safeName = path.basename(decoded);
    const ext = path.extname(safeName).toLowerCase();
    if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) return;
    const filePath = path.resolve(UPLOADS_DIR, safeName);
    if (!filePath.startsWith(resolvedUploadsDir + path.sep)) return;
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        removed += 1;
      }
    } catch {
      // ignore disk unlink error
    }
  });
  return removed;
}

function toAsciiUploadSlug(rawBaseName: string, fallback = 'document'): string {
  const ascii = String(rawBaseName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50);
  return ascii || fallback;
}

// 13. Tải lên file tài liệu PDF bài học / luyện tập (Lưu file nhị phân chuẩn vào data/uploads)
app.post('/api/upload/file', (req, res) => {
  try {
    const { fileName, fileData } = req.body || {};
    if (!fileName || !fileData) {
      return res.status(400).json({ success: false, error: 'Thiếu thông tin tên file hoặc nội dung file!' });
    }

    // Làm sạch tên file và kiểm tra định dạng cho phép
    const ext = (path.extname(String(fileName)) || '.pdf').toLowerCase();
    if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
      return res.status(400).json({
        success: false,
        error: `Định dạng tệp "${ext}" không được hỗ trợ tải lên!`,
      });
    }

    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }

    const safeBaseName = toAsciiUploadSlug(path.basename(String(fileName), path.extname(String(fileName))));
    const uniqueFileName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBaseName}${ext}`;
    const resolvedUploadsDir = path.resolve(UPLOADS_DIR);
    const targetPath = path.resolve(UPLOADS_DIR, uniqueFileName);
    if (!targetPath.startsWith(resolvedUploadsDir + path.sep)) {
      return res.status(400).json({ success: false, error: 'Đường dẫn tệp không hợp lệ!' });
    }

    // Xử lý Base64 Data URL hoặc base64 thuần
    const base64Data = String(fileData).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');

    if (buffer.length === 0) {
      return res.status(400).json({ success: false, error: 'Dữ liệu file tải lên rỗng!' });
    }
    if (ALLOWED_AUDIO_EXTENSIONS.has(ext) && buffer.length > MAX_AUDIO_UPLOAD_BYTES) {
      return res.status(413).json({
        success: false,
        error: 'File nghe vượt quá giới hạn tối đa 15 MB. Hãy nén nhẹ trước khi tải lên.',
      });
    }
    if (ALLOWED_IMAGE_EXTENSIONS.has(ext) && buffer.length > MAX_IMAGE_UPLOAD_BYTES) {
      return res.status(413).json({
        success: false,
        error: 'Ảnh tải lên vượt quá giới hạn tối đa 10 MB. Hãy nén nhẹ trước khi tải lên.',
      });
    }

    fs.writeFileSync(targetPath, buffer);

    const sizeInMB = (buffer.length / (1024 * 1024)).toFixed(2);
    const fileSizeStr =
      buffer.length >= 1024 * 1024 ? `${sizeInMB} MB` : `${Math.max(1, Math.round(buffer.length / 1024))} KB`;

    console.log(`[Math&NBK File Upload] Đã lưu tệp ${fileName} (${fileSizeStr}) vào ${uniqueFileName}`);

    res.json({
      success: true,
      fileUrl: `/api/files/${uniqueFileName}`,
      fileName: fileName,
      fileSize: fileSizeStr,
      storageMode: IS_VERCEL ? 'ephemeral_tmp' : 'disk',
    });
  } catch (err: any) {
    console.error('Lỗi khi lưu file PDF tải lên:', err);
    res.status(500).json({ success: false, error: err.message || 'Lỗi lưu trữ file trên máy chủ!' });
  }
});

// 13b. Tải lên file nhị phân trực tiếp (không cần mã hóa base64 +33% dung lượng)
app.post(
  '/api/upload/file-binary',
  express.raw({
    type: [
      'application/pdf',
      'application/octet-stream',
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/x-wav',
      'audio/mp4',
      'audio/x-m4a',
      'audio/ogg',
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/webp',
      'image/gif',
    ],
    limit: '100mb',
  }),
  (req, res) => {
    try {
      const rawHeaderName = String(req.headers['x-file-name'] || 'tai_lieu.pdf');
      let fileName = 'tai_lieu.pdf';
      try {
        fileName = decodeURIComponent(rawHeaderName);
      } catch {
        fileName = rawHeaderName;
      }
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      if (buffer.length === 0) {
        return res.status(400).json({ success: false, error: 'Dữ liệu file tải lên rỗng!' });
      }

      const ext = (path.extname(fileName) || '.pdf').toLowerCase();
      if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
        return res.status(400).json({
          success: false,
          error: `Định dạng tệp "${ext}" không được hỗ trợ tải lên!`,
        });
      }
      if (ALLOWED_AUDIO_EXTENSIONS.has(ext) && buffer.length > MAX_AUDIO_UPLOAD_BYTES) {
        return res.status(413).json({
          success: false,
          error: 'File nghe vượt quá giới hạn tối đa 15 MB. Hãy nén nhẹ trước khi tải lên.',
        });
      }
      if (ALLOWED_IMAGE_EXTENSIONS.has(ext) && buffer.length > MAX_IMAGE_UPLOAD_BYTES) {
        return res.status(413).json({
          success: false,
          error: 'Ảnh tải lên vượt quá giới hạn tối đa 10 MB. Hãy nén nhẹ trước khi tải lên.',
        });
      }

      if (!fs.existsSync(UPLOADS_DIR)) {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      }

      const safeBaseName = toAsciiUploadSlug(path.basename(fileName, path.extname(fileName)));
      const uniqueFileName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBaseName}${ext}`;
      const resolvedUploadsDir = path.resolve(UPLOADS_DIR);
      const targetPath = path.resolve(UPLOADS_DIR, uniqueFileName);
      if (!targetPath.startsWith(resolvedUploadsDir + path.sep)) {
        return res.status(400).json({ success: false, error: 'Đường dẫn tệp không hợp lệ!' });
      }

      fs.writeFileSync(targetPath, buffer);
      const sizeInMB = (buffer.length / (1024 * 1024)).toFixed(2);
      const fileSizeStr =
        buffer.length >= 1024 * 1024 ? `${sizeInMB} MB` : `${Math.max(1, Math.round(buffer.length / 1024))} KB`;

      res.json({
        success: true,
        fileUrl: `/api/files/${uniqueFileName}`,
        fileName,
        fileSize: fileSizeStr,
        storageMode: IS_VERCEL ? 'ephemeral_tmp' : 'disk',
      });
    } catch (err: any) {
      console.error('Lỗi khi lưu file nhị phân tải lên:', err);
      res.status(500).json({ success: false, error: err.message || 'Lỗi lưu trữ file trên máy chủ!' });
    }
  }
);

// 14. Phục vụ file PDF nhị phân với đầy đủ Content-Type & Content-Disposition
app.get('/api/files/:filename', (req, res) => {
  try {
    let rawParam = String(req.params.filename || '');
    try {
      rawParam = decodeURIComponent(rawParam);
    } catch {
      // keep raw param
    }
    const safeFileName = path.basename(rawParam);
    const resolvedUploadsDir = path.resolve(UPLOADS_DIR);
    const filePath = path.resolve(UPLOADS_DIR, safeFileName);
    if (!filePath.startsWith(resolvedUploadsDir + path.sep)) {
      return res.status(400).send('Tên tệp không hợp lệ!');
    }

    if (!fs.existsSync(filePath)) {
      const safeDisplayName = safeFileName
        .replace(/^\d+-[a-f0-9]+-/, '')
        .replace(/[&<>"']/g, (ch) =>
          ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
        ) || 'tai_lieu.pdf';
      return res
        .status(404)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Không tìm thấy tài liệu</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;padding:24px;box-sizing:border-box}.card{max-width:460px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;text-align:center;box-shadow:0 4px 20px rgba(15,23,42,.06)}h1{font-size:17px;margin:0 0 8px}p{font-size:13px;line-height:1.6;color:#475569;margin:0}.name{font-family:ui-monospace,monospace;font-size:12px;background:#f1f5f9;padding:4px 8px;border-radius:8px;display:inline-block;margin:10px 0;color:#0f172a;word-break:break-all}</style></head><body><div class="card"><h1>Không tìm thấy tài liệu PDF trên máy chủ</h1><div class="name">${safeDisplayName}</div><p>Tệp PDF cũ được lưu cục bộ trên ổ đĩa máy chủ nên đã bị mất sau khi khởi động lại hoặc chuyển môi trường. Vui lòng mở lại sổ trong mục <strong>Ghi chú</strong> và đăng lại bài học, hoặc chọn <strong>Google Drive</strong> để lưu trữ lâu dài.</p></div></body></html>`);
    }

    // Lấy tên hiển thị gốc nếu có
    const originalName = safeFileName.replace(/^\d+-[a-f0-9]+-/, '') || 'tai_lieu.pdf';
    const asciiFallback =
      originalName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'document.pdf';

    // Xác định Content-Type an toàn theo đuôi file
    const ext = path.extname(safeFileName).toLowerCase();
    const inlineMime = INLINE_SAFE_MIME_MAP[ext];
    const contentType = inlineMime || 'application/octet-stream';
    const dispositionType = inlineMime ? 'inline' : 'attachment';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(originalName)}`
    );
    res.sendFile(filePath);
  } catch (err: any) {
    console.error('Lỗi khi phục vụ file tải lên:', err);
    res.status(500).send('Lỗi khi tải tài liệu hoặc hình ảnh!');
  }
});

// 15. Cung cấp runtime Firebase config overrides từ Secrets / Vercel Env (không cần hardcode trong bundle)
app.get('/api/firebase-env.js', (_req, res) => {
  const overrides = getRuntimeFirebaseEnvOverrides();
  const runtimeKey = overrides.apiKey || '';
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(
    `window.__RUNTIME_FIREBASE_API_KEY__ = ${JSON.stringify(runtimeKey)};\nwindow.__RUNTIME_FIREBASE_CONFIG__ = ${JSON.stringify(overrides)};`
  );
});

app.get('/api/firebase-secret-status', (_req, res) => {
  const runtimeKey = (process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '').trim();
  res.json({ configured: Boolean(runtimeKey) });
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    runtime: IS_VERCEL ? 'vercel' : 'node',
    timestamp: new Date().toISOString(),
  });
});

// ================= PHÒNG HÁT KARAOKE 3D TOÀN SERVER (REAL-TIME, 0 LƯỢT ĐỌC/GHI DB) =================
interface ServerKaraokePlayer {
  userId: string;
  userName: string;
  role: 'student' | 'teacher' | 'admin';
  color: string;
  hairStyle: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  emote: 'idle' | 'walk' | 'dance' | 'clap' | 'cheer' | 'sing';
  micOn: boolean;
  micLevel: number;
  onStage: boolean;
  lastActiveAt: number;
  chatText?: string;
  chatAt?: number;
}

interface ServerKaraokeBackdropVideo {
  videoId: string;
  title: string;
  startedAt: number;
  setByUserId: string;
  setByName: string;
}

interface ServerKaraokeQueueItem {
  id: string;
  userId: string;
  userName: string;
  role: 'student' | 'teacher' | 'admin';
  color: string;
  songId: string;
  songTitle: string;
  customLyrics?: string[];
  youtubeVideoId?: string;
  joinedAt: number;
}

interface ServerKaraokeStageSinger {
  queueItemId: string;
  userId: string;
  userName: string;
  role: 'student' | 'teacher' | 'admin';
  color: string;
  songId: string;
  songTitle: string;
  customLyrics?: string[];
  youtubeVideoId?: string;
  startedAt: number;
  durationSec: number;
  likes: number;
  isPlayingTrack: boolean;
}

interface ServerKaraokeChat {
  id: string;
  userId: string;
  userName: string;
  role: 'student' | 'teacher' | 'admin';
  color: string;
  text: string;
  createdAt: number;
}

const karaokePlayers = new Map<string, ServerKaraokePlayer>();
const karaokeSockets = new Map<string, WebSocket>();
const karaokeVerifiedUsers = new Set<string>();
const karaokeDisconnectTimers = new Map<string, NodeJS.Timeout>();
const karaokeRecentLeaves = new Map<string, number>();
interface ServerKaraokeReaction {
  id: string;
  userId: string;
  userName: string;
  color: string;
  type: string;
  x: number;
  y: number;
  z: number;
  createdAt: number;
}
const karaokeRecentReactions: ServerKaraokeReaction[] = [];
const karaokeQueue: ServerKaraokeQueueItem[] = [];
const karaokeChat: ServerKaraokeChat[] = [];
let karaokeCurrentSinger: ServerKaraokeStageSinger | null = null;
let karaokeBackdropVideo: ServerKaraokeBackdropVideo | null = null;
let karaokeRoomVersion = 1;

function sanitizeYouTubeVideoId(v: unknown): string | undefined {
  const s = String(v || '').trim();
  return /^[a-zA-Z0-9_-]{11}$/.test(s) ? s : undefined;
}

function cancelKaraokeDisconnect(uid: string) {
  const timer = karaokeDisconnectTimers.get(uid);
  if (timer) {
    clearTimeout(timer);
    karaokeDisconnectTimers.delete(uid);
  }
}

const KARAOKE_ALLOWED_EMOTES = new Set(['idle', 'walk', 'dance', 'clap', 'cheer', 'sing']);
const KARAOKE_ALLOWED_REACTIONS = new Set(['heart', 'clap', 'star', 'note']);

function karaokeGroundY(x: number, z: number): number {
  if (x >= -5.4 && x <= 5.4 && z >= -9.1 && z <= -3.5) return 0.85;
  if (x >= -1.75 && x <= 1.75 && z > -3.5 && z <= -1.85) {
    const t = 1 - (z - -3.5) / (-1.85 - -3.5);
    return Math.max(0, Math.min(0.85, t * 0.85));
  }
  return 0;
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeKaraokeRole(r: unknown): 'student' | 'teacher' | 'admin' {
  if (r === 'admin') return 'admin';
  if (r === 'teacher') return 'teacher';
  return 'student';
}

function sanitizeKaraokeColor(c: unknown): string {
  const s = String(c || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : '#38bdf8';
}

function pruneRecentReactions(now = Date.now()) {
  while (karaokeRecentReactions.length > 0 && now - karaokeRecentReactions[0].createdAt > 8000) {
    karaokeRecentReactions.shift();
  }
  if (karaokeRecentReactions.length > 20) {
    karaokeRecentReactions.splice(0, karaokeRecentReactions.length - 20);
  }
}

function buildKaraokeSnapshot() {
  const now = Date.now();
  pruneRecentReactions(now);
  return {
    roomVersion: karaokeRoomVersion,
    players: Array.from(karaokePlayers.values()),
    queue: karaokeQueue,
    currentSinger: karaokeCurrentSinger,
    backdropVideo: karaokeBackdropVideo,
    chat: karaokeChat.slice(-40),
    recentReactions: karaokeRecentReactions.slice(-15),
    serverTime: now,
  };
}

function broadcastKaraoke(payload: Record<string, unknown>) {
  const raw = JSON.stringify(payload);
  for (const ws of karaokeSockets.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(raw);
      } catch {
        // ignore broken socket
      }
    }
  }
}

function promoteNextKaraokeSinger() {
  if (karaokeCurrentSinger) return;
  const next = karaokeQueue.shift();
  if (!next) return;
  karaokeCurrentSinger = {
    queueItemId: next.id,
    userId: next.userId,
    userName: next.userName,
    role: next.role,
    color: next.color,
    songId: next.songId,
    songTitle: next.songTitle,
    customLyrics: next.customLyrics,
    youtubeVideoId: next.youtubeVideoId,
    startedAt: Date.now(),
    // Không giới hạn thời gian hát trên sân khấu (chỉ dừng khi người hát ấn Dừng, hết video/file MP3 hoặc rời phòng)
    durationSec: 0,
    likes: 0,
    isPlayingTrack: true,
  };
  const p = karaokePlayers.get(next.userId);
  if (p) {
    p.x = 0;
    p.z = -5.1;
    p.y = karaokeGroundY(p.x, p.z);
    p.rotY = 0;
    p.onStage = true;
    p.emote = 'sing';
  }
  karaokeRoomVersion += 1;
}

interface KaraokeActionResult {
  reaction?: any;
  error?: string;
  moveDelta?: {
    userId: string;
    x: number;
    y: number;
    z: number;
    rotY: number;
    emote: ServerKaraokePlayer['emote'];
    onStage: boolean;
    micLevel: number;
  };
  forcePos?: {
    userId: string;
    x: number;
    y: number;
    z: number;
    rotY: number;
    onStage: boolean;
  };
}

function applyKaraokeAction(
  msg: any,
  authCtx?: { uid: string; role: 'student' | 'teacher' | 'admin'; verified: boolean }
): KaraokeActionResult {
  const type = String(msg?.type || '');
  const rawUid = String(msg?.userId || '').trim().slice(0, 128);
  const uid = authCtx?.uid ? authCtx.uid : rawUid;
  if (!uid) return {};
  const isVerified = Boolean(authCtx?.verified);
  const effectiveRole: 'student' | 'teacher' | 'admin' = isVerified
    ? authCtx!.role
    : 'student';
  const now = Date.now();

  // Chặn người chưa xác thực giả mạo tài khoản đang kết nối đã xác thực
  if (!isVerified && karaokeVerifiedUsers.has(uid) && type !== 'heartbeat') {
    return { error: 'Tài khoản này đang hoạt động trong một phiên đã xác thực.' };
  }

  if (type === 'join') {
    cancelKaraokeDisconnect(uid);
    karaokeRecentLeaves.delete(uid);
    const existing = karaokePlayers.get(uid);
    const spawnIdx = karaokePlayers.size % 8;
    const rawX = Number(msg.x);
    const rawZ = Number(msg.z);
    const rawRot = Number(msg.rotY);
    const defaultX = existing
      ? existing.x
      : Number.isFinite(rawX)
        ? clampNum(rawX, -11.4, 11.4, 0)
        : -4.2 + spawnIdx * 1.2;
    const defaultZ = existing
      ? existing.z
      : Number.isFinite(rawZ)
        ? clampNum(rawZ, -9.2, 10.2, 2.2)
        : 2.2 + (spawnIdx % 2) * 1.6;
    const defaultRotY = existing
      ? existing.rotY
      : Number.isFinite(rawRot)
        ? clampNum(rawRot, -Math.PI * 2, Math.PI * 2, Math.PI)
        : Math.PI;
    const y = karaokeGroundY(defaultX, defaultZ);
    const p: ServerKaraokePlayer = {
      userId: uid,
      userName: String(msg.userName || existing?.userName || 'Thành viên').trim().slice(0, 48),
      role: isVerified ? effectiveRole : existing?.role ?? 'student',
      color: sanitizeKaraokeColor(msg.color ?? existing?.color),
      hairStyle: Math.max(0, Math.min(2, Math.floor(Number(msg.hairStyle ?? existing?.hairStyle) || 0))),
      x: defaultX,
      y,
      z: defaultZ,
      rotY: defaultRotY,
      emote: existing?.emote ?? 'idle',
      micOn: Boolean(existing?.micOn && karaokeCurrentSinger?.userId === uid),
      micLevel: karaokeCurrentSinger?.userId === uid ? (existing?.micLevel ?? 0) : 0,
      onStage: y >= 0.8,
      lastActiveAt: now,
      chatText: existing?.chatText,
      chatAt: existing?.chatAt,
    };
    karaokePlayers.set(uid, p);
    karaokeRoomVersion += 1;
    return {};
  }

  let player = karaokePlayers.get(uid);
  if (type === 'leave') {
    cancelKaraokeDisconnect(uid);
    karaokeRecentLeaves.set(uid, now);
    karaokePlayers.delete(uid);
    const qIdx = karaokeQueue.findIndex((q) => q.userId === uid);
    if (qIdx >= 0) karaokeQueue.splice(qIdx, 1);
    if (karaokeCurrentSinger?.userId === uid) {
      karaokeCurrentSinger = null;
      promoteNextKaraokeSinger();
    }
    karaokeRoomVersion += 1;
    return {};
  }

  // Tự động khôi phục nhân vật ngay tại vị trí đang đi nếu server vừa khởi động lại hoặc kết nối chập chờn
  // Bỏ qua nếu người dùng vừa chủ động rời phòng (tránh gói move đến trễ hồi sinh người đã thoát)
  if (!player && type === 'move') {
    const leftAt = karaokeRecentLeaves.get(uid);
    if (leftAt && now - leftAt < 5000) return {};
    cancelKaraokeDisconnect(uid);
    const rx = clampNum(msg.x, -11.4, 11.4, 0);
    const rz = clampNum(msg.z, -9.2, 10.2, 2.2);
    const ry = karaokeGroundY(rx, rz);
    const em = String(msg.emote || 'idle');
    player = {
      userId: uid,
      userName: String(msg.userName || 'Thành viên').trim().slice(0, 48),
      role: effectiveRole,
      color: sanitizeKaraokeColor(msg.color),
      hairStyle: Math.max(0, Math.min(2, Math.floor(Number(msg.hairStyle) || 0))),
      x: rx,
      y: ry,
      z: rz,
      rotY: clampNum(msg.rotY, -Math.PI * 2, Math.PI * 2, Math.PI),
      emote: KARAOKE_ALLOWED_EMOTES.has(em) ? (em as ServerKaraokePlayer['emote']) : 'idle',
      micOn: false,
      micLevel: 0,
      onStage: ry >= 0.8,
      lastActiveAt: now,
    };
    karaokePlayers.set(uid, player);
    karaokeRoomVersion += 1;
    return {};
  }

  if (!player) return {};
  cancelKaraokeDisconnect(uid);
  player.lastActiveAt = now;

  if (type === 'heartbeat') {
    return {};
  }

  if (type === 'move') {
    const nextX = clampNum(msg.x, -11.4, 11.4, player.x);
    const nextZ = clampNum(msg.z, -9.2, 10.2, player.z);
    player.x = nextX;
    player.z = nextZ;
    player.y = karaokeGroundY(nextX, nextZ);
    player.rotY = clampNum(msg.rotY, -Math.PI * 2, Math.PI * 2, player.rotY);
    player.onStage = player.y >= 0.8;
    const em = String(msg.emote || 'idle');
    player.emote = KARAOKE_ALLOWED_EMOTES.has(em) ? (em as ServerKaraokePlayer['emote']) : 'idle';
    karaokeRoomVersion += 1;
    return {
      moveDelta: {
        userId: player.userId,
        x: player.x,
        y: player.y,
        z: player.z,
        rotY: player.rotY,
        emote: player.emote,
        onStage: player.onStage,
        micLevel: player.micLevel,
      },
    };
  }

  if (type === 'color') {
    player.color = sanitizeKaraokeColor(msg.color);
    const qItem = karaokeQueue.find((q) => q.userId === uid);
    if (qItem) qItem.color = player.color;
    if (karaokeCurrentSinger?.userId === uid) karaokeCurrentSinger.color = player.color;
    karaokeRoomVersion += 1;
    return {};
  }

  if (type === 'mic') {
    const canUseMic = karaokeCurrentSinger?.userId === uid;
    if (!canUseMic) {
      player.micOn = false;
      player.micLevel = 0;
      return {};
    }
    player.micOn = Boolean(msg.micOn);
    player.micLevel = player.micOn ? clampNum(msg.micLevel, 0, 1, 0) : 0;
    return {};
  }

  if (type === 'queue_join') {
    const alreadyQueued = karaokeQueue.some((q) => q.userId === uid);
    const isSinging = karaokeCurrentSinger?.userId === uid;
    if (!alreadyQueued && !isSinging && karaokeQueue.length < 30) {
      const customLyrics = Array.isArray(msg.customLyrics)
        ? msg.customLyrics
            .map((line: unknown) => String(line || '').trim().slice(0, 120))
            .filter(Boolean)
            .slice(0, 24)
        : undefined;
      const ytId = sanitizeYouTubeVideoId(msg.youtubeVideoId);
      const item: ServerKaraokeQueueItem = {
        id: `kq_${now}_${Math.random().toString(36).slice(2, 6)}`,
        userId: uid,
        userName: player.userName,
        role: player.role,
        color: player.color,
        songId: String(msg.songId || 'dem_nhac_hoc_duong').slice(0, 64),
        songTitle: String(msg.songTitle || 'Đêm Nhạc Học Đường').trim().slice(0, 80),
        customLyrics: customLyrics && customLyrics.length > 0 ? customLyrics : undefined,
        youtubeVideoId: ytId,
        joinedAt: now,
      };
      karaokeQueue.push(item);
      if (!karaokeCurrentSinger) {
        promoteNextKaraokeSinger();
      }
      karaokeRoomVersion += 1;
    }
    return {};
  }

  if (type === 'set_backdrop_video') {
    const isStaff = isVerified && (effectiveRole === 'admin' || effectiveRole === 'teacher');
    const isOwner = karaokeBackdropVideo?.setByUserId === uid;
    const isActiveSinger = karaokeCurrentSinger?.userId === uid;
    if (karaokeCurrentSinger && !isActiveSinger && !isStaff) {
      return {
        error: `Hiện đang có ${karaokeCurrentSinger.userName} hát. Hãy bấm Xếp hàng hát để gắn link YouTube cho lượt của bạn!`,
      };
    }
    if (karaokeBackdropVideo && !isOwner && !isActiveSinger && !isStaff) {
      return {
        error: `Chỉ ${karaokeBackdropVideo.setByName}, ca sĩ đang hát, giáo viên hoặc Admin mới được thay đổi/gỡ video nền.`,
      };
    }
    const rawId = msg.videoId;
    if (!rawId) {
      karaokeBackdropVideo = null;
      karaokeRoomVersion += 1;
      return {};
    }
    const ytId = sanitizeYouTubeVideoId(rawId);
    if (!ytId) return { error: 'Mã video YouTube không hợp lệ.' };
    karaokeBackdropVideo = {
      videoId: ytId,
      title: String(msg.title || 'Video YouTube trên sân khấu').trim().slice(0, 80),
      startedAt: now,
      setByUserId: uid,
      setByName: player.userName,
    };
    karaokeRoomVersion += 1;
    return {};
  }

  if (type === 'queue_leave') {
    const idx = karaokeQueue.findIndex((q) => q.userId === uid);
    if (idx >= 0) {
      karaokeQueue.splice(idx, 1);
      karaokeRoomVersion += 1;
    }
    return {};
  }

  if (type === 'stage_finish') {
    const reqQueueId = msg.queueItemId ? String(msg.queueItemId) : '';
    const queueMatches = !reqQueueId || karaokeCurrentSinger?.queueItemId === reqQueueId;
    // Chỉ chính người đang hát (khi ấn Dừng hoặc khi hết bài) mới được dừng lượt hát hiện tại
    if (karaokeCurrentSinger && karaokeCurrentSinger.userId === uid && queueMatches) {
      const prevSingerId = karaokeCurrentSinger.userId;
      karaokeCurrentSinger = null;
      let forcePos: KaraokeActionResult['forcePos'];
      const prevP = karaokePlayers.get(prevSingerId);
      if (prevP) {
        prevP.x = 0;
        prevP.z = -1.2;
        prevP.y = karaokeGroundY(prevP.x, prevP.z);
        prevP.rotY = Math.PI;
        prevP.onStage = false;
        prevP.emote = 'idle';
        prevP.micOn = false;
        prevP.micLevel = 0;
        forcePos = {
          userId: prevSingerId,
          x: prevP.x,
          y: prevP.y,
          z: prevP.z,
          rotY: prevP.rotY,
          onStage: false,
        };
      }
      promoteNextKaraokeSinger();
      karaokeRoomVersion += 1;
      return { forcePos };
    }
    return {};
  }

  if (type === 'reaction') {
    const rType = String(msg.reactionType || 'heart');
    if (!KARAOKE_ALLOWED_REACTIONS.has(rType)) return {};
    if (rType === 'heart' && karaokeCurrentSinger) {
      karaokeCurrentSinger.likes += 1;
    }
    const reaction: ServerKaraokeReaction = {
      id: `kr_${now}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid,
      userName: player.userName,
      color: player.color,
      type: rType,
      x: player.x,
      y: player.y,
      z: player.z,
      createdAt: now,
    };
    karaokeRecentReactions.push(reaction);
    pruneRecentReactions(now);
    karaokeRoomVersion += 1;
    return { reaction };
  }

  if (type === 'chat') {
    const text = String(msg.text || '').trim().slice(0, 180);
    if (!text) return {};
    player.chatText = text;
    player.chatAt = now;
    karaokeChat.push({
      id: `kc_${now}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid,
      userName: player.userName,
      role: player.role,
      color: player.color,
      text,
      createdAt: now,
    });
    if (karaokeChat.length > 50) karaokeChat.splice(0, karaokeChat.length - 50);
    karaokeRoomVersion += 1;
    return {};
  }

  return {};
}

// Dọn người chơi mất kết nối, tab đóng không gửi leave hoặc socket treo sau proxy
setInterval(() => {
  const now = Date.now();
  let changed = false;

  // Dọn bộ nhớ cache người vừa thoát phòng
  for (const [uid, leftAt] of karaokeRecentLeaves.entries()) {
    if (now - leftAt > 15_000) karaokeRecentLeaves.delete(uid);
  }

  // Dọn socket chết/đã đóng còn sót lại trong karaokeSockets
  for (const [uid, ws] of karaokeSockets.entries()) {
    if (ws.readyState !== WebSocket.OPEN) {
      karaokeSockets.delete(uid);
      karaokeVerifiedUsers.delete(uid);
    }
  }

  for (const [uid, p] of karaokePlayers.entries()) {
    const liveWs = karaokeSockets.get(uid);
    const hasOpenWs = Boolean(liveWs && liveWs.readyState === WebSocket.OPEN);
    const isActiveSinger = karaokeCurrentSinger?.userId === uid;
    // Khán giả: kiểm tra thời gian gửi tín hiệu thật (35s) để dọn zombie sau proxy.
    // Ca sĩ đang hát trên sân khấu: KHÔNG giới hạn thời gian và KHÔNG đá khi kết nối WS vẫn đang mở.
    const isZombie = !isActiveSinger && now - p.lastActiveAt > 35_000;
    const hasGraceTimer = karaokeDisconnectTimers.has(uid);
    const offlineLimitMs = isActiveSinger ? 90_000 : 18_000;
    if (isZombie || (!hasOpenWs && !hasGraceTimer && now - p.lastActiveAt > offlineLimitMs)) {
      if (liveWs) {
        karaokeSockets.delete(uid);
        karaokeVerifiedUsers.delete(uid);
        try {
          liveWs.terminate();
        } catch {
          // ignore
        }
      }
      cancelKaraokeDisconnect(uid);
      karaokePlayers.delete(uid);
      const qIdx = karaokeQueue.findIndex((q) => q.userId === uid);
      if (qIdx >= 0) karaokeQueue.splice(qIdx, 1);
      if (isActiveSinger) {
        karaokeCurrentSinger = null;
        promoteNextKaraokeSinger();
      }
      changed = true;
    }
  }
  if (changed) {
    karaokeRoomVersion += 1;
    broadcastKaraoke({ type: 'state', snapshot: buildKaraokeSnapshot() });
  }
}, 4000);

app.get('/api/karaoke/state', (_req, res) => {
  res.json({ success: true, snapshot: buildKaraokeSnapshot() });
});

app.post('/api/karaoke/action', (req, res) => {
  const body = req.body || {};
  const token = extractServerAuthToken(req);
  const claims = token ? verifyServerAuthToken(token) : null;
  const authCtx = claims
    ? {
        uid: claims.uid,
        role: sanitizeKaraokeRole(claims.role),
        verified: true,
      }
    : undefined;
  const { reaction, error, moveDelta, forcePos } = applyKaraokeAction(body, authCtx);
  const snapshot = buildKaraokeSnapshot();
  if (error) {
    return res.status(403).json({ success: false, error, snapshot });
  }
  if (body.type === 'move' && moveDelta) {
    broadcastKaraoke({
      type: 'player_move',
      player: moveDelta,
      roomVersion: karaokeRoomVersion,
      serverTime: Date.now(),
    });
  } else if (body.type === 'mic') {
    const p = authCtx?.uid ? karaokePlayers.get(authCtx.uid) : karaokePlayers.get(String(body.userId || ''));
    if (p) {
      broadcastKaraoke({
        type: 'mic_level',
        userId: p.userId,
        micOn: p.micOn,
        micLevel: p.micLevel,
      });
    }
  } else if (body.type !== 'heartbeat') {
    broadcastKaraoke({
      type: 'state',
      snapshot,
      ...(reaction ? { reaction } : {}),
      ...(forcePos ? { forcePos } : {}),
    });
  }
  res.json({ success: true, snapshot, reaction, forcePos });
});

app.post('/api/karaoke/voice', (req, res) => {
  const body = req.body || {};
  const token = extractServerAuthToken(req);
  const claims = token ? verifyServerAuthToken(token) : null;
  const uid = claims?.uid ? claims.uid : String(body.userId || '').trim().slice(0, 128);
  const audio = typeof body.audio === 'string' ? body.audio : '';
  if (!uid || !audio || audio.length > 24_000) {
    return res.status(400).json({ success: false });
  }
  if (!karaokeCurrentSinger || karaokeCurrentSinger.userId !== uid) {
    return res.status(403).json({ success: false });
  }
  if (!claims && karaokeVerifiedUsers.has(uid)) {
    return res.status(403).json({ success: false });
  }
  const p = karaokePlayers.get(uid);
  if (p) {
    p.lastActiveAt = Date.now();
    p.micOn = true;
  }
  const sampleRate = clampNum(body.sampleRate, 8000, 48000, 16000);
  broadcastKaraoke({
    type: 'voice_chunk',
    userId: uid,
    userName: p?.userName || 'Ca sĩ',
    audio,
    sampleRate,
  });
  return res.json({ success: true });
});

// Đảm bảo mọi đường dẫn /api/* không khớp hoặc lỗi JSON middleware luôn trả về JSON chuẩn (không rơi vào SPA HTML)
app.all('/api/*', (_req, res) => {
  res.status(404).json({ success: false, error: 'Đường dẫn API không tồn tại.' });
});

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.path.startsWith('/api/')) {
    console.error('Lỗi middleware API:', err?.message || err);
    const status = Number(err?.status || err?.statusCode || 500);
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      success: false,
      error: err?.type === 'entity.parse.failed'
        ? 'Dữ liệu gửi lên máy chủ không đúng định dạng JSON.'
        : 'Máy chủ gặp lỗi khi xử lý yêu cầu API. Vui lòng thử lại!',
    });
  }
  return next(err);
});

function attachKaraokeWebSocket(httpServer: http.Server) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/karaoke' });
  const missedPings = new WeakMap<WebSocket, number>();

  const pingInterval = setInterval(() => {
    for (const ws of wss.clients) {
      const missed = missedPings.get(ws) || 0;
      if (missed >= 4) {
        try {
          ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      missedPings.set(ws, missed + 1);
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.ping();
        } catch {
          // ignore
        }
      }
    }
  }, 15_000);
  wss.on('close', () => clearInterval(pingInterval));

  wss.on('connection', (ws, req) => {
    missedPings.set(ws, 0);
    ws.on('pong', () => missedPings.set(ws, 0));

    const cookies = parseCookieHeader(String(req.headers.cookie || ''));
    const initialToken = (cookies[AUTH_COOKIE_NAME] || '').trim();
    const initialClaims = initialToken ? verifyServerAuthToken(initialToken) : null;

    let verifiedClaims: { uid: string; role: 'student' | 'teacher' | 'admin' } | null = initialClaims
      ? { uid: initialClaims.uid, role: sanitizeKaraokeRole(initialClaims.role) }
      : null;
    let boundUserId = verifiedClaims?.uid || '';

    ws.send(JSON.stringify({ type: 'state', snapshot: buildKaraokeSnapshot() }));

    ws.on('message', (raw) => {
      missedPings.set(ws, 0);
      let msg: any = null;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      // Xác thực bổ sung token trong gói join đầu tiên (hữu ích khi iframe hạn chế cookie)
      if (!verifiedClaims && msg.type === 'join' && typeof msg.token === 'string' && msg.token.trim()) {
        const claims = verifyServerAuthToken(msg.token.trim());
        if (claims) {
          verifiedClaims = { uid: claims.uid, role: sanitizeKaraokeRole(claims.role) };
          boundUserId = claims.uid;
        }
      }

      const rawUid = String(msg.userId || '').trim().slice(0, 128);
      if (!verifiedClaims) {
        // Khi không có token máy chủ: khóa cố định boundUserId theo gói join đầu tiên, không cho đổi sang userId khác
        if (!boundUserId) {
          if (msg.type === 'join' && rawUid) {
            if (karaokeVerifiedUsers.has(rawUid)) {
              ws.send(JSON.stringify({ type: 'error', error: 'Tài khoản này đang hoạt động trong phiên đã xác thực.' }));
              return;
            }
            boundUserId = rawUid;
          } else {
            return;
          }
        } else if (rawUid && rawUid !== boundUserId) {
          return;
        }
      }

      const uid = verifiedClaims ? verifiedClaims.uid : boundUserId;
      if (!uid) return;

      if (msg.type === 'voice_chunk') {
        const audio = typeof msg.audio === 'string' ? msg.audio : '';
        if (!audio || audio.length > 24_000) return;
        // Chỉ cho phép người đang đứng hát trên sân khấu mở mic và truyền giọng hát
        if (!karaokeCurrentSinger || karaokeCurrentSinger.userId !== uid) return;
        const p = karaokePlayers.get(uid);
        if (p) {
          p.lastActiveAt = Date.now();
          p.micOn = true;
        }
        const sampleRate = clampNum(msg.sampleRate, 8000, 48000, 16000);
        const packet = JSON.stringify({
          type: 'voice_chunk',
          userId: uid,
          userName: p?.userName || 'Ca sĩ',
          audio,
          sampleRate,
        });
        for (const client of wss.clients) {
          if (client !== ws && client.readyState === WebSocket.OPEN) {
            try {
              client.send(packet);
            } catch {
              // ignore broken client socket
            }
          }
        }
        return;
      }

      if (msg.type === 'join' || msg.type === 'move' || msg.type === 'heartbeat') {
        const prevWs = karaokeSockets.get(uid);
        if (prevWs && prevWs !== ws) {
          try {
            prevWs.close(1000, 'replaced');
          } catch {
            // ignore
          }
        }
        if (msg.type !== 'move' || !karaokeRecentLeaves.has(uid)) {
          karaokeSockets.set(uid, ws);
          if (verifiedClaims) {
            karaokeVerifiedUsers.add(uid);
          }
          cancelKaraokeDisconnect(uid);
        }
      }

      const { reaction, error, moveDelta, forcePos } = applyKaraokeAction(
        { ...msg, userId: uid },
        {
          uid,
          role: verifiedClaims ? verifiedClaims.role : 'student',
          verified: Boolean(verifiedClaims),
        }
      );

      if (error) {
        try {
          ws.send(JSON.stringify({ type: 'error', error }));
        } catch {
          // ignore
        }
        return;
      }
      if (msg.type === 'heartbeat') return;
      if (msg.type === 'mic') {
        const p = karaokePlayers.get(uid);
        if (p) {
          broadcastKaraoke({
            type: 'mic_level',
            userId: uid,
            micOn: p.micOn,
            micLevel: p.micLevel,
          });
        }
        return;
      }
      if (msg.type === 'move' && moveDelta) {
        const packet = JSON.stringify({
          type: 'player_move',
          player: moveDelta,
          roomVersion: karaokeRoomVersion,
          serverTime: Date.now(),
        });
        for (const client of wss.clients) {
          if (client !== ws && client.readyState === WebSocket.OPEN) {
            try {
              client.send(packet);
            } catch {
              // ignore broken client socket
            }
          }
        }
        return;
      }
      if (msg.type === 'reaction' && reaction) {
        broadcastKaraoke({
          type: 'reaction_event',
          reaction,
          likes: karaokeCurrentSinger ? karaokeCurrentSinger.likes : null,
          roomVersion: karaokeRoomVersion,
          serverTime: Date.now(),
        });
        return;
      }
      if (msg.type === 'leave') {
        if (karaokeSockets.get(uid) === ws) {
          karaokeSockets.delete(uid);
          karaokeVerifiedUsers.delete(uid);
        }
      }
      broadcastKaraoke({
        type: 'state',
        snapshot: buildKaraokeSnapshot(),
        ...(reaction ? { reaction } : {}),
        ...(forcePos ? { forcePos } : {}),
      });
    });

    ws.on('close', (code, reason) => {
      if (boundUserId && karaokeSockets.get(boundUserId) === ws) {
        const uid = boundUserId;
        karaokeSockets.delete(uid);
        karaokeVerifiedUsers.delete(uid);
        const reasonStr = Buffer.isBuffer(reason) ? reason.toString('utf8') : String(reason || '');
        const isCleanExit = code === 1000 && reasonStr === 'page_exit';
        if (isCleanExit) {
          cancelKaraokeDisconnect(uid);
          applyKaraokeAction({ type: 'leave', userId: uid }, { uid, role: 'student', verified: true });
          broadcastKaraoke({ type: 'state', snapshot: buildKaraokeSnapshot() });
          return;
        }
        // Giữ lượt ngắn khi rớt mạng thoáng qua (8s khán giả, 90s ca sĩ đang hát) rồi xóa hẳn nếu không kết nối lại
        const graceMs = karaokeCurrentSinger?.userId === uid ? 90_000 : 8_000;
        cancelKaraokeDisconnect(uid);
        const timer = setTimeout(() => {
          karaokeDisconnectTimers.delete(uid);
          if (karaokeSockets.has(uid)) return;
          const p = karaokePlayers.get(uid);
          if (p && Date.now() - p.lastActiveAt < Math.max(6_000, graceMs - 2_000)) return;
          applyKaraokeAction({ type: 'leave', userId: uid }, { uid, role: 'student', verified: true });
          broadcastKaraoke({ type: 'state', snapshot: buildKaraokeSnapshot() });
        }, graceMs);
        karaokeDisconnectTimers.set(uid, timer);
      }
    });
  });
}

// Khởi chạy Vite Server Middleware
async function startServer() {
  if (process.env.NODE_ENV !== 'production' && !IS_VERCEL) {
    const viteModuleName = 'vite';
    const { createServer: createViteServer } = await import(viteModuleName);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachKaraokeWebSocket(httpServer);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Math&NBK server đang chạy tại http://localhost:${PORT} (WebSocket /ws/karaoke sẵn sàng)`);
  });
}

if (!IS_VERCEL) {
  startServer();
}

export { app };
export default app;

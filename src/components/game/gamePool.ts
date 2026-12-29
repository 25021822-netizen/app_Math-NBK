import {
  GAME_TIME_BY_TYPE,
  GameMatchingPair,
  GameQuestion,
  GameQuestionType,
  GameTrueFalseItem,
  isGradeScopedGameSubject,
  normalizeGameSubject,
} from '../../types/math';
import { isAnswerEquivalent } from '../../lib/scoringEngine';

export const FILL_BLANK_TOKEN_REGEX = /_{3,}|\[\s*_{2,}\s*\]/g;

export function getGameQuestionTypeLabel(type: GameQuestionType): string {
  if (type === 'true_false') return 'Đúng / Sai';
  if (type === 'short_answer') return 'Trả lời ngắn';
  if (type === 'flashcard') return 'Thẻ ghi nhớ';
  if (type === 'listening') return 'Bài nghe';
  if (type === 'matching') return 'Nối câu';
  if (type === 'fill_blank') return 'Điền từ';
  return 'Trắc nghiệm';
}

export function getGameQuestionTimeLimit(type: GameQuestionType): number {
  return GAME_TIME_BY_TYPE[type] ?? 90;
}

export function formatTrueFalseAnswerKey(
  items: Pick<GameTrueFalseItem, 'subKey' | 'isCorrect'>[]
): string {
  const ordered = (['a', 'b', 'c', 'd'] as const).map((k) => {
    const found = items.find((it) => it.subKey === k);
    return `${k}:${found?.isCorrect ? 'Đ' : 'S'}`;
  });
  return ordered.join('|');
}

export function formatTrueFalseReadable(
  items?: GameTrueFalseItem[],
  fallback?: string
): string {
  if (Array.isArray(items) && items.length > 0) {
    return items
      .map((it) => `${it.subKey}) ${it.isCorrect ? 'Đúng' : 'Sai'}`)
      .join(' · ');
  }
  return String(fallback || '')
    .split('|')
    .map((part) => {
      const [k, v] = part.split(':');
      if (!k || !v) return part;
      return `${k}) ${v.toUpperCase() === 'Đ' ? 'Đúng' : 'Sai'}`;
    })
    .join(' · ');
}

export function formatMatchingAnswerKey(
  pairs: Pick<GameMatchingPair, 'left' | 'right'>[]
): string {
  return pairs
    .map((p, idx) => `${idx + 1}: ${p.left.trim()} ↔ ${p.right.trim()}`)
    .join(' | ')
    .slice(0, 1000);
}

export function formatMatchingReadable(
  pairs?: GameMatchingPair[],
  fallback?: string
): string {
  if (Array.isArray(pairs) && pairs.length > 0) {
    return pairs
      .map((p, idx) => `${idx + 1}) ${p.left} ↔ ${p.right}`)
      .join(' · ');
  }
  return String(fallback || '');
}

/**
 * Tách nội dung câu hỏi điền từ thành các đoạn văn bản xen kẽ với ô trống `___`.
 * Trả về mảng `parts` có độ dài = `blankCount + 1`.
 */
export function splitFillBlankPrompt(prompt: string): { parts: string[]; blankCount: number } {
  const safe = String(prompt || '');
  const parts = safe.split(new RegExp(FILL_BLANK_TOKEN_REGEX.source, 'g'));
  return {
    parts,
    blankCount: Math.max(0, parts.length - 1),
  };
}

export function countFillBlanks(prompt: string): number {
  return splitFillBlankPrompt(prompt).blankCount;
}

function normalizeBlankText(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function isFillBlankAnswerCorrect(userInput: string, expectedSpec: string): boolean {
  const cleanedUser = normalizeBlankText(userInput);
  if (!cleanedUser) return false;
  const variants = String(expectedSpec || '')
    .split('|')
    .map((v) => v.trim())
    .filter(Boolean);
  if (variants.length === 0) return false;
  return variants.some((variant) => {
    if (normalizeBlankText(variant) === cleanedUser) return true;
    return isAnswerEquivalent(userInput.trim(), variant);
  });
}

function hashStringSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Xáo trộn xác định danh sách cột B cho câu Nối câu để không bị xếp thẳng hàng với cột A.
 */
export function shuffleMatchingRightItems(
  pairs: GameMatchingPair[],
  seed: string
): Array<{ id: string; text: string; letter: string }> {
  const list = pairs.map((p) => ({ id: p.id, text: p.right }));
  let state = hashStringSeed(seed || 'matching') || 1;
  const nextRand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  // Tránh trường hợp trùng đúng 100% thứ tự ban đầu khi có từ 2 cặp trở lên
  if (list.length >= 2 && list.every((it, idx) => it.id === pairs[idx].id)) {
    [list[0], list[1]] = [list[1], list[0]];
  }
  const letters = 'ABCDEFGH';
  return list.map((item, idx) => ({
    ...item,
    letter: letters[idx] || String(idx + 1),
  }));
}

function normalizeFingerprintText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[.,;:!?()[\]{}'"`~$\\]/g, '')
    .slice(0, 220);
}

function getQuestionFingerprint(q: GameQuestion): string {
  const stem = normalizeFingerprintText(q.prompt || '');
  const extra =
    q.type === 'mcq' || (q.type === 'listening' && Array.isArray(q.options) && q.options.length > 0)
      ? normalizeFingerprintText((q.options || []).map((o) => o.text).join(''))
      : q.type === 'true_false'
        ? normalizeFingerprintText((q.tfItems || []).map((it) => it.text).join(''))
        : q.type === 'matching'
          ? normalizeFingerprintText((q.matchingPairs || []).map((p) => `${p.left}:${p.right}`).join(''))
          : q.type === 'fill_blank'
            ? normalizeFingerprintText((q.blankAnswers || []).join('|'))
            : q.type === 'flashcard'
              ? normalizeFingerprintText(`${q.phonetic || ''}|${q.correctAnswer || ''}`)
              : normalizeFingerprintText(`${q.audioUrl || ''}|${q.correctAnswer || ''}`);
  return `${q.type}|${stem}|${extra.slice(0, 120)}`;
}

/**
 * Xây dựng kho câu hỏi trò chơi HOÀN TOÀN ĐỘC LẬP từ `gameQuestions` do Admin đăng riêng,
 * không lấy hay phụ thuộc vào đề thi / ngân hàng câu hỏi của giáo viên.
 */
export function buildSharedGamePool(gameQuestions: GameQuestion[]): GameQuestion[] {
  const pool: GameQuestion[] = [];
  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();

  (gameQuestions || []).forEach((item) => {
    if (!item || !item.id || !item.prompt?.trim()) return;
    if (seenIds.has(item.id)) return;
    if (item.type === 'true_false' && (!Array.isArray(item.tfItems) || item.tfItems.length < 4)) {
      return;
    }
    if (item.type === 'mcq' && (!Array.isArray(item.options) || item.options.length < 4)) {
      return;
    }
    if (
      item.type === 'matching' &&
      (!Array.isArray(item.matchingPairs) ||
        item.matchingPairs.length < 2 ||
        item.matchingPairs.some((p) => !p.left?.trim() || !p.right?.trim()))
    ) {
      return;
    }
    if (
      item.type === 'fill_blank' &&
      (!Array.isArray(item.blankAnswers) ||
        item.blankAnswers.length < 1 ||
        countFillBlanks(item.prompt) < 1)
    ) {
      return;
    }
    if (item.type === 'flashcard' && !item.correctAnswer?.trim()) {
      return;
    }
    if (item.type === 'listening' && !item.correctAnswer?.trim()) {
      return;
    }
    const fp = getQuestionFingerprint(item);
    if (seenFingerprints.has(fp)) return;
    seenIds.add(item.id);
    seenFingerprints.add(fp);
    pool.push(item);
  });

  return pool;
}

function getSecureRandomIndex(length: number): number {
  if (length <= 1) return 0;
  try {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return buf[0] % length;
    }
  } catch {
    // Fallback below
  }
  return Math.floor(Math.random() * length);
}

/**
 * Bốc ngẫu nhiên hoàn toàn không theo quy luật từ các câu chưa từng làm đúng.
 * Tránh lặp lại ngay câu vừa làm khi còn từ 2 câu chưa làm đúng trở lên.
 */
export function pickNextRandomQuestion(
  pool: GameQuestion[],
  solvedIds: Set<string>,
  lastQuestionId?: string | null
): GameQuestion | null {
  const unsolved = pool.filter((q) => !solvedIds.has(q.id));
  if (unsolved.length === 0) return null;
  if (unsolved.length === 1) return unsolved[0];

  const candidates = lastQuestionId
    ? unsolved.filter((q) => q.id !== lastQuestionId)
    : unsolved;
  const activeList = candidates.length > 0 ? candidates : unsolved;
  return activeList[getSecureRandomIndex(activeList.length)];
}

/**
 * Chỉ Toán Học, Vật Lý và Hóa Học lọc theo khối học của học sinh.
 * Tất cả các môn còn lại dùng chung cho mọi khối (10, 11, 12).
 */
export function isQuestionEligibleForGrade(
  q: Pick<GameQuestion, 'subject' | 'grade'>,
  studentGrade: 10 | 11 | 12
): boolean {
  if (!isGradeScopedGameSubject(normalizeGameSubject(q.subject))) return true;
  return q.grade === studentGrade;
}

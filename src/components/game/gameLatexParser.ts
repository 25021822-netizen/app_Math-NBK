import {
  GAME_SUBJECTS,
  GameMatchingPair,
  GameQuestion,
  GameQuestionType,
  GameSubject,
  GameTrueFalseItem,
  QuestionDifficulty,
  UserProfile,
  isLanguageGameSubject,
  normalizeGameSubject,
} from '../../types/math';
import {
  countFillBlanks,
  formatMatchingAnswerKey,
  formatTrueFalseAnswerKey,
} from './gamePool';

export interface ParsedLatexWarning {
  index: number;
  message: string;
}

export interface ParsedLatexGameItem {
  question: GameQuestion;
  audioHint?: string;
  imageHint?: string;
  needsAudioUpload: boolean;
}

export interface ParseGameLatexResult {
  items: ParsedLatexGameItem[];
  warnings: ParsedLatexWarning[];
  totalBlocksFound: number;
}

const VALID_TYPES = new Set<GameQuestionType>([
  'mcq',
  'true_false',
  'short_answer',
  'matching',
  'fill_blank',
  'flashcard',
  'listening',
]);

const VALID_DIFFS = new Set<QuestionDifficulty>(['nb', 'th', 'vd', 'vdc']);

function stripCommentLines(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !line.trim().startsWith('%'))
    .join('\n');
}

/**
 * Đọc danh sách đối số trong ngoặc nhọn {...} của 1 macro LaTeX có hỗ trợ ngoặc lồng nhau
 * (ví dụ: \choice{A}{$y' = 3x^2 - \frac{1}{2}$}).
 */
function extractMacroCalls(
  body: string,
  macroName: string,
  argCount: number
): Array<{ args: string[]; start: number; end: number }> {
  const results: Array<{ args: string[]; start: number; end: number }> = [];
  const token = `\\${macroName}`;
  let cursor = 0;

  while (cursor < body.length) {
    const idx = body.indexOf(token, cursor);
    if (idx === -1) break;

    const afterToken = body[idx + token.length] || '';
    if (/[a-zA-Z]/.test(afterToken)) {
      cursor = idx + token.length;
      continue;
    }

    let pos = idx + token.length;
    const args: string[] = [];
    let ok = true;

    for (let a = 0; a < argCount; a += 1) {
      while (pos < body.length && /\s/.test(body[pos])) pos += 1;
      if (body[pos] !== '{') {
        ok = false;
        break;
      }
      const openIdx = pos;
      let depth = 0;
      let inEscape = false;
      let closed = false;
      while (pos < body.length) {
        const ch = body[pos];
        if (inEscape) {
          inEscape = false;
          pos += 1;
          continue;
        }
        if (ch === '\\') {
          inEscape = true;
          pos += 1;
          continue;
        }
        if (ch === '{') {
          depth += 1;
        } else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            args.push(body.slice(openIdx + 1, pos).trim());
            pos += 1;
            closed = true;
            break;
          }
        }
        pos += 1;
      }
      if (!closed) {
        ok = false;
        break;
      }
    }

    if (ok && args.length === argCount) {
      results.push({ args, start: idx, end: pos });
      cursor = pos;
    } else {
      cursor = idx + token.length;
    }
  }

  return results;
}

function removeRanges(text: string, ranges: Array<{ start: number; end: number }>): string {
  if (ranges.length === 0) return text;
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  let out = '';
  let last = 0;
  for (const r of sorted) {
    if (r.start >= last) {
      out += text.slice(last, r.start);
      last = r.end;
    }
  }
  out += text.slice(last);
  return out;
}

function parseBlockOptions(optRaw: string): Record<string, string> {
  const opts: Record<string, string> = {};
  optRaw.split(',').forEach((part) => {
    const eq = part.indexOf('=');
    if (eq === -1) return;
    const k = part.slice(0, eq).trim().toLowerCase();
    const v = part.slice(eq + 1).trim();
    if (k && v) opts[k] = v;
  });
  return opts;
}

function normalizeTextFormatting(raw: string): string {
  return raw
    .replace(/``/g, '"')
    .replace(/''/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeGrade(val: unknown, fallback: 10 | 11 | 12): 10 | 11 | 12 {
  const n = Number(val);
  if (n === 10) return 10;
  if (n === 11) return 11;
  if (n === 12) return 12;
  return fallback;
}

function normalizeSubjectFromOption(raw: string | undefined, fallback: GameSubject): GameSubject {
  if (!raw) return fallback;
  const lower = raw.trim().toLowerCase();
  const exact = GAME_SUBJECTS.find((s) => s.toLowerCase() === lower);
  if (exact) return exact;
  return normalizeGameSubject(raw);
}

/**
 * Phân tích mã LaTeX định dạng `\begin{gamequestion}[...] ... \end{gamequestion}`
 * hỗ trợ đủ 7 dạng câu hỏi trò chơi trên cả 10 môn học.
 */
export function parseGameLatexQuestions(
  rawLatex: string,
  defaults: {
    grade: 10 | 11 | 12;
    subject: GameSubject;
    topic: string;
    difficulty: QuestionDifficulty;
    user: UserProfile;
  }
): ParseGameLatexResult {
  const cleaned = stripCommentLines(String(rawLatex || ''));
  const blockRegex = /\\begin\{gamequestion\}(?:\[([^\]]*)\])?([\s\S]*?)\\end\{gamequestion\}/gi;

  const items: ParsedLatexGameItem[] = [];
  const warnings: ParsedLatexWarning[] = [];
  let match: RegExpExecArray | null;
  let blockIndex = 0;
  const nowIso = new Date().toISOString();

  while ((match = blockRegex.exec(cleaned)) !== null) {
    blockIndex += 1;
    const opts = parseBlockOptions(match[1] || '');
    const rawBody = match[2] || '';

    const rawType = (opts.type || 'mcq').toLowerCase() as GameQuestionType;
    if (!VALID_TYPES.has(rawType)) {
      warnings.push({
        index: blockIndex,
        message: `Câu ${blockIndex}: Dạng "${opts.type}" không hợp lệ.`,
      });
      continue;
    }

    const grade = normalizeGrade(opts.grade, defaults.grade);
    const subject = normalizeSubjectFromOption(opts.subject, defaults.subject);
    const difficulty = VALID_DIFFS.has(opts.diff as QuestionDifficulty)
      ? (opts.diff as QuestionDifficulty)
      : defaults.difficulty;
    const topic = (opts.topic || defaults.topic || 'Tổng hợp').trim().slice(0, 160);

    if ((rawType === 'flashcard' || rawType === 'listening') && !isLanguageGameSubject(subject)) {
      warnings.push({
        index: blockIndex,
        message: `Câu ${blockIndex}: Dạng "${rawType === 'flashcard' ? 'Thẻ ghi nhớ' : 'Bài nghe'}" chỉ hỗ trợ cho Tiếng Anh và Tiếng Trung (hiện là ${subject}).`,
      });
      continue;
    }

    const choiceCalls = extractMacroCalls(rawBody, 'choice', 2);
    const itemTfCalls = extractMacroCalls(rawBody, 'itemtf', 3);
    const pairCalls = extractMacroCalls(rawBody, 'pair', 2);
    const blankCalls = extractMacroCalls(rawBody, 'blanks', 1);
    const answerCalls = extractMacroCalls(rawBody, 'answer', 1);
    const explainCalls = extractMacroCalls(rawBody, 'explain', 1);
    const frontCalls = extractMacroCalls(rawBody, 'front', 1);
    const backCalls = extractMacroCalls(rawBody, 'back', 1);
    const phoneticCalls = extractMacroCalls(rawBody, 'phonetic', 1);
    const exampleCalls = extractMacroCalls(rawBody, 'example', 1);
    const audioCalls = extractMacroCalls(rawBody, 'audio', 1);
    const imageCalls = extractMacroCalls(rawBody, 'image', 1);
    const includeGraphicsCalls: Array<{ args: string[]; start: number; end: number }> = [];
    const igRegex = /\\includegraphics(?:\s*\[[^\]]*\])?\s*\{([^{}]+)\}/g;
    let igMatch: RegExpExecArray | null;
    while ((igMatch = igRegex.exec(rawBody)) !== null) {
      includeGraphicsCalls.push({
        args: [igMatch[1].trim()],
        start: igMatch.index,
        end: igMatch.index + igMatch[0].length,
      });
    }
    const promptCalls = extractMacroCalls(rawBody, 'prompt', 1);

    const allMacroRanges = [
      ...choiceCalls,
      ...itemTfCalls,
      ...pairCalls,
      ...blankCalls,
      ...answerCalls,
      ...explainCalls,
      ...frontCalls,
      ...backCalls,
      ...phoneticCalls,
      ...exampleCalls,
      ...audioCalls,
      ...imageCalls,
      ...includeGraphicsCalls,
      ...promptCalls,
    ];

    const leftoverPrompt = normalizeTextFormatting(removeRanges(rawBody, allMacroRanges));
    const explain = normalizeTextFormatting(explainCalls[0]?.args[0] || '').slice(0, 4000);
    const audioHint = audioCalls[0]?.args[0]?.trim() || undefined;
    const rawImageArg = (imageCalls[0]?.args[0] || includeGraphicsCalls[0]?.args[0] || '').trim();
    const isSafeDirectImageUrl =
      rawImageArg.length > 0 &&
      rawImageArg.length <= 2000 &&
      /^(\/api\/files\/|\/assets\/|https?:\/\/)/i.test(rawImageArg);
    const directImageUrl = isSafeDirectImageUrl ? rawImageArg : undefined;
    const imageHint = rawImageArg && !isSafeDirectImageUrl ? rawImageArg : undefined;
    const baseId = `gq_tex_${Date.now()}_${blockIndex}_${Math.random().toString(36).slice(2, 6)}`;

    const commonBase: Omit<GameQuestion, 'type' | 'prompt' | 'correctAnswer'> = {
      id: baseId,
      grade,
      subject,
      topic,
      difficulty,
      createdById: defaults.user.id,
      createdByName: defaults.user.name,
      createdAt: nowIso,
      updatedAt: nowIso,
      totalAttempts: 0,
      totalCorrect: 0,
      ...(explain ? { explanation: explain } : {}),
      ...(directImageUrl ? { imageUrl: directImageUrl } : {}),
    };

    if (rawType === 'mcq') {
      const prompt = normalizeTextFormatting(promptCalls[0]?.args[0] || leftoverPrompt).slice(0, 4000);
      const optMap: Partial<Record<'A' | 'B' | 'C' | 'D', string>> = {};
      choiceCalls.forEach((c) => {
        const k = c.args[0].trim().toUpperCase();
        if (k === 'A' || k === 'B' || k === 'C' || k === 'D') {
          optMap[k] = normalizeTextFormatting(c.args[1]).slice(0, 1200);
        }
      });
      const ans = (answerCalls[0]?.args[0] || '').trim().toUpperCase();
      if (!prompt || !(['A', 'B', 'C', 'D'] as const).every((k) => Boolean(optMap[k])) || !['A', 'B', 'C', 'D'].includes(ans)) {
        warnings.push({
          index: blockIndex,
          message: `Câu ${blockIndex} (Trắc nghiệm): Cần đủ nội dung, 4 \\choice{A..D}{...} và \\answer{A|B|C|D}.`,
        });
        continue;
      }
      items.push({
        imageHint,
        needsAudioUpload: false,
        question: {
          ...commonBase,
          type: 'mcq',
          prompt,
          options: (['A', 'B', 'C', 'D'] as const).map((k) => ({ key: k, text: optMap[k] || '' })),
          correctAnswer: ans,
        },
      });
      continue;
    }

    if (rawType === 'true_false') {
      const prompt = normalizeTextFormatting(promptCalls[0]?.args[0] || leftoverPrompt).slice(0, 4000);
      const tfItems: GameTrueFalseItem[] = itemTfCalls
        .map((c) => {
          const key = c.args[0].trim().toLowerCase();
          if (key !== 'a' && key !== 'b' && key !== 'c' && key !== 'd') return null;
          const flag = c.args[1].trim().toUpperCase();
          const isCorrect = flag === 'Đ' || flag === 'D' || flag === 'T' || flag === 'TRUE' || flag === '1';
          return {
            subKey: key as 'a' | 'b' | 'c' | 'd',
            text: normalizeTextFormatting(c.args[2]).slice(0, 1200),
            isCorrect,
          };
        })
        .filter((x): x is GameTrueFalseItem => Boolean(x && x.text));

      const uniqueKeys = new Set(tfItems.map((it) => it.subKey));
      if (!prompt || uniqueKeys.size < 4) {
        warnings.push({
          index: blockIndex,
          message: `Câu ${blockIndex} (Đúng/Sai): Cần đủ nội dung và 4 mệnh đề \\itemtf{a..d}{Đ|S}{...}.`,
        });
        continue;
      }
      const ordered = (['a', 'b', 'c', 'd'] as const).map(
        (k) => tfItems.find((it) => it.subKey === k) as GameTrueFalseItem
      );
      items.push({
        imageHint,
        needsAudioUpload: false,
        question: {
          ...commonBase,
          type: 'true_false',
          prompt,
          tfItems: ordered,
          correctAnswer: formatTrueFalseAnswerKey(ordered),
        },
      });
      continue;
    }

    if (rawType === 'short_answer') {
      const prompt = normalizeTextFormatting(promptCalls[0]?.args[0] || leftoverPrompt).slice(0, 4000);
      const ans = normalizeTextFormatting(answerCalls[0]?.args[0] || '').slice(0, 1000);
      if (!prompt || !ans) {
        warnings.push({
          index: blockIndex,
          message: `Câu ${blockIndex} (Trả lời ngắn): Cần có nội dung câu hỏi và \\answer{...}.`,
        });
        continue;
      }
      items.push({
        imageHint,
        needsAudioUpload: false,
        question: {
          ...commonBase,
          type: 'short_answer',
          prompt,
          correctAnswer: ans,
        },
      });
      continue;
    }

    if (rawType === 'matching') {
      const prompt = (
        normalizeTextFormatting(promptCalls[0]?.args[0] || leftoverPrompt) ||
        'Nối mỗi nội dung ở cột A với mục tương ứng ở cột B:'
      ).slice(0, 4000);
      const pairs: GameMatchingPair[] = pairCalls
        .map((c, idx) => ({
          id: `p_${idx + 1}`,
          left: normalizeTextFormatting(c.args[0]).slice(0, 500),
          right: normalizeTextFormatting(c.args[1]).slice(0, 500),
        }))
        .filter((p) => p.left && p.right)
        .slice(0, 8);
      if (pairs.length < 2) {
        warnings.push({
          index: blockIndex,
          message: `Câu ${blockIndex} (Nối câu): Cần ít nhất 2 cặp \\pair{cột A}{cột B} (tối đa 8 cặp).`,
        });
        continue;
      }
      items.push({
        imageHint,
        needsAudioUpload: false,
        question: {
          ...commonBase,
          type: 'matching',
          prompt,
          matchingPairs: pairs,
          correctAnswer: formatMatchingAnswerKey(pairs),
        },
      });
      continue;
    }

    if (rawType === 'fill_blank') {
      const prompt = normalizeTextFormatting(promptCalls[0]?.args[0] || leftoverPrompt).slice(0, 4000);
      const blankCount = countFillBlanks(prompt);
      const rawBlanks = (blankCalls[0]?.args[0] || answerCalls[0]?.args[0] || '').trim();
      const blanks = rawBlanks
        .split(';')
        .map((s) => s.trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, 12);

      if (!prompt || blankCount === 0) {
        warnings.push({
          index: blockIndex,
          message: `Câu ${blockIndex} (Điền từ): Trong đề cần ít nhất 1 chỗ trống "___".`,
        });
        continue;
      }
      if (blanks.length !== blankCount) {
        warnings.push({
          index: blockIndex,
          message: `Câu ${blockIndex} (Điền từ): Đề có ${blankCount} ô trống "___" nhưng \\blanks{...} có ${blanks.length} đáp án (phân cách bằng dấu ";").`,
        });
        continue;
      }
      items.push({
        imageHint,
        needsAudioUpload: false,
        question: {
          ...commonBase,
          type: 'fill_blank',
          prompt,
          blankAnswers: blanks,
          correctAnswer: blanks.join(' | ').slice(0, 1000),
        },
      });
      continue;
    }

    if (rawType === 'flashcard') {
      const front = normalizeTextFormatting(frontCalls[0]?.args[0] || leftoverPrompt).slice(0, 4000);
      const back = normalizeTextFormatting(backCalls[0]?.args[0] || answerCalls[0]?.args[0] || '').slice(0, 1000);
      const phonetic = normalizeTextFormatting(phoneticCalls[0]?.args[0] || '').slice(0, 200);
      const example = normalizeTextFormatting(exampleCalls[0]?.args[0] || explain).slice(0, 4000);
      if (!front || !back) {
        warnings.push({
          index: blockIndex,
          message: `Câu ${blockIndex} (Thẻ ghi nhớ): Cần có \\front{...} và \\back{...}.`,
        });
        continue;
      }
      items.push({
        audioHint,
        imageHint,
        needsAudioUpload: false,
        question: {
          ...commonBase,
          type: 'flashcard',
          prompt: front,
          correctAnswer: back,
          ...(phonetic ? { phonetic } : {}),
          ...(example ? { explanation: example } : {}),
        },
      });
      continue;
    }

    if (rawType === 'listening') {
      const prompt = normalizeTextFormatting(promptCalls[0]?.args[0] || leftoverPrompt).slice(0, 4000);
      const optMap: Partial<Record<'A' | 'B' | 'C' | 'D', string>> = {};
      choiceCalls.forEach((c) => {
        const k = c.args[0].trim().toUpperCase();
        if (k === 'A' || k === 'B' || k === 'C' || k === 'D') {
          optMap[k] = normalizeTextFormatting(c.args[1]).slice(0, 1200);
        }
      });
      const hasAllOpts = (['A', 'B', 'C', 'D'] as const).every((k) => Boolean(optMap[k]));
      const rawAns = normalizeTextFormatting(answerCalls[0]?.args[0] || '');
      if (!prompt || !rawAns) {
        warnings.push({
          index: blockIndex,
          message: `Câu ${blockIndex} (Bài nghe): Cần có \\prompt{...} và \\answer{...}.`,
        });
        continue;
      }
      if (hasAllOpts) {
        const mcqKey = rawAns.trim().toUpperCase();
        if (!['A', 'B', 'C', 'D'].includes(mcqKey)) {
          warnings.push({
            index: blockIndex,
            message: `Câu ${blockIndex} (Bài nghe trắc nghiệm): \\answer{...} phải là A, B, C hoặc D.`,
          });
          continue;
        }
        items.push({
          audioHint,
          imageHint,
          needsAudioUpload: true,
          question: {
            ...commonBase,
            type: 'listening',
            prompt,
            options: (['A', 'B', 'C', 'D'] as const).map((k) => ({ key: k, text: optMap[k] || '' })),
            correctAnswer: mcqKey,
          },
        });
      } else {
        items.push({
          audioHint,
          imageHint,
          needsAudioUpload: true,
          question: {
            ...commonBase,
            type: 'listening',
            prompt,
            correctAnswer: rawAns.slice(0, 1000),
          },
        });
      }
    }
  }

  return { items, warnings, totalBlocksFound: blockIndex };
}

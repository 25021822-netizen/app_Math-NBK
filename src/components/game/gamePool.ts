import {
  Exam,
  GAME_TIME_BY_TYPE,
  GameQuestion,
  GameQuestionOption,
  GameQuestionType,
  GameTrueFalseItem,
  Question,
  QuestionBankItem,
  QuestionDifficulty,
  TeachingSubject,
} from '../../types/math';

export function getGameQuestionTypeLabel(type: GameQuestionType): string {
  if (type === 'true_false') return 'Đúng / Sai';
  if (type === 'short_answer') return 'Trả lời ngắn';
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
    q.type === 'mcq'
      ? normalizeFingerprintText((q.options || []).map((o) => o.text).join(''))
      : q.type === 'true_false'
        ? normalizeFingerprintText((q.tfItems || []).map((it) => it.text).join(''))
        : normalizeFingerprintText(q.correctAnswer || '');
  return `${q.type}|${stem}|${extra.slice(0, 120)}`;
}

function resolveSubject(raw?: string): TeachingSubject {
  if (raw === 'Vật Lý' || raw === 'Hóa Học' || raw === 'Toán Học') return raw;
  return 'Toán Học';
}

export function mapExamQuestionToGameQuestion(
  q: Question,
  fallbackGrade: 10 | 11 | 12,
  fallbackTopic: string,
  fallbackSubject: TeachingSubject | string | undefined,
  creator: { id: string; name: string },
  stableId: string,
  sourceLabel?: string
): GameQuestion | null {
  if (!q) return null;
  if (
    q.part !== 'part_1_mcq' &&
    q.part !== 'part_2_true_false' &&
    q.part !== 'part_3_short_answer'
  ) {
    return null;
  }

  const promptText = [q.prompt || '', q.latex ? `$$${q.latex}$$` : '']
    .filter((s) => s && s.trim())
    .join('\n')
    .trim();
  if (!promptText) return null;

  const grade: 10 | 11 | 12 =
    q.grade === 10 || q.grade === 11 || q.grade === 12 ? q.grade : fallbackGrade;
  const difficulty: QuestionDifficulty =
    q.difficulty && ['nb', 'th', 'vd', 'vdc'].includes(q.difficulty)
      ? q.difficulty
      : 'th';
  const nowIso = new Date().toISOString();
  const imgUrl = q.imageAttachment || q.pdfAttachmentUrl;
  const subject = resolveSubject(fallbackSubject);
  const topic = (q.topic || fallbackTopic || 'Tổng hợp').trim().slice(0, 160);
  const explanation = (q.explanation || '').trim().slice(0, 4000);

  if (q.part === 'part_1_mcq') {
    const correct = String(q.correctAnswer || '').trim().toUpperCase().slice(0, 1);
    if (!['A', 'B', 'C', 'D'].includes(correct)) return null;
    const opts: GameQuestionOption[] = (['A', 'B', 'C', 'D'] as const).map((k) => {
      const found = (q.options || []).find((o) => o.key === k);
      const txt = [found?.text || '', found?.latex ? `$${found.latex}$` : '']
        .filter((s) => s.trim())
        .join(' ')
        .trim();
      return {
        key: k,
        text: txt || k,
        ...(found?.imageUrl ? { imageUrl: found.imageUrl } : {}),
      };
    });
    return {
      id: stableId,
      grade,
      subject,
      topic,
      difficulty,
      type: 'mcq',
      prompt: promptText.slice(0, 4000),
      options: opts,
      correctAnswer: correct,
      explanation,
      ...(imgUrl ? { imageUrl: imgUrl } : {}),
      createdById: creator.id,
      createdByName: creator.name,
      createdAt: nowIso,
      updatedAt: nowIso,
      totalAttempts: 0,
      totalCorrect: 0,
      ...(sourceLabel ? { sourceLabel } : {}),
    };
  }

  if (q.part === 'part_2_true_false') {
    const rawItems = Array.isArray(q.items) ? q.items : [];
    if (rawItems.length < 4) return null;
    const tfItems: GameTrueFalseItem[] = (['a', 'b', 'c', 'd'] as const).map(
      (subKey, idx) => {
        const found = rawItems.find((it) => it.subKey === subKey) || rawItems[idx];
        const txt = [found?.text || '', found?.latex ? `$${found.latex}$` : '']
          .filter((s) => s.trim())
          .join(' ')
          .trim();
        return {
          subKey,
          text: txt,
          isCorrect: Boolean(found?.isCorrect),
          ...(found?.imageUrl ? { imageUrl: found.imageUrl } : {}),
        };
      }
    );
    const hasContent = tfItems.every((it) => Boolean(it.text.trim() || it.imageUrl));
    if (!hasContent) return null;
    return {
      id: stableId,
      grade,
      subject,
      topic,
      difficulty,
      type: 'true_false',
      prompt: promptText.slice(0, 4000),
      tfItems,
      correctAnswer: formatTrueFalseAnswerKey(tfItems),
      explanation,
      ...(imgUrl ? { imageUrl: imgUrl } : {}),
      createdById: creator.id,
      createdByName: creator.name,
      createdAt: nowIso,
      updatedAt: nowIso,
      totalAttempts: 0,
      totalCorrect: 0,
      ...(sourceLabel ? { sourceLabel } : {}),
    };
  }

  const correct = String(q.correctAnswer || '').trim().slice(0, 120);
  if (!correct) return null;
  return {
    id: stableId,
    grade,
    subject,
    topic,
    difficulty,
    type: 'short_answer',
    prompt: promptText.slice(0, 4000),
    correctAnswer: correct,
    explanation,
    ...(imgUrl ? { imageUrl: imgUrl } : {}),
    createdById: creator.id,
    createdByName: creator.name,
    createdAt: nowIso,
    updatedAt: nowIso,
    totalAttempts: 0,
    totalCorrect: 0,
    ...(sourceLabel ? { sourceLabel } : {}),
  };
}

/**
 * Hợp nhất toàn bộ kho đề chung (câu hỏi giáo viên đăng + ngân hàng câu hỏi + đề thi đã xuất bản)
 * và loại bỏ trùng lặp để bốc ngẫu nhiên không có quy luật.
 */
export function buildSharedGamePool(
  gameQuestions: GameQuestion[],
  questionBank: QuestionBankItem[],
  examsList: Exam[]
): GameQuestion[] {
  const pool: GameQuestion[] = [];
  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();

  const pushUnique = (item: GameQuestion | null) => {
    if (!item || !item.id || !item.prompt?.trim()) return;
    if (seenIds.has(item.id)) return;
    if (item.type === 'true_false' && (!Array.isArray(item.tfItems) || item.tfItems.length < 4)) {
      return;
    }
    if (item.type === 'mcq' && (!Array.isArray(item.options) || item.options.length < 4)) {
      return;
    }
    const fp = getQuestionFingerprint(item);
    if (seenFingerprints.has(fp)) return;
    seenIds.add(item.id);
    seenFingerprints.add(fp);
    pool.push(item);
  };

  // 1. Ưu tiên câu hỏi giáo viên tải trực tiếp lên mục Trò Chơi
  (gameQuestions || []).forEach((q) => {
    pushUnique({
      ...q,
      sourceLabel: q.sourceLabel || 'Kho trò chơi',
    });
  });

  // 2. Ngân hàng câu hỏi chung
  (questionBank || []).forEach((item) => {
    if (!item?.question) return;
    const g: 10 | 11 | 12 =
      item.grade === 10 || item.grade === 11 ? item.grade : 12;
    const converted = mapExamQuestionToGameQuestion(
      item.question,
      g,
      item.topic || 'Ngân hàng câu hỏi',
      item.subject,
      { id: item.createdById || 'teacher', name: item.createdByName || 'Giáo viên' },
      `pool_qb_${item.id}`,
      item.sourceExamTitle || 'Ngân hàng câu hỏi'
    );
    pushUnique(converted);
  });

  // 3. Các đề thi không phải bản nháp trong Kho đề chung
  (examsList || []).forEach((ex) => {
    if (!ex || ex.status === 'draft' || ex.isPracticeWrongBank) return;
    const g: 10 | 11 | 12 = ex.grade === 10 || ex.grade === 11 ? ex.grade : 12;
    (ex.questions || []).forEach((q) => {
      if (!q?.id) return;
      const converted = mapExamQuestionToGameQuestion(
        q,
        g,
        q.topic || ex.title || 'Kho đề chung',
        'Toán Học',
        { id: ex.createdById || ex.teacherId || 'teacher', name: ex.createdBy || 'Giáo viên' },
        `pool_ex_${ex.id}_${q.id}`,
        ex.title || 'Kho đề chung'
      );
      pushUnique(converted);
    });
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

import { Exam, ExamGrade, Question, QuestionBankItem, QuestionDifficulty, normalizeExamGrade } from '../types/math';

export const DIFFICULTY_META: Record<
  QuestionDifficulty,
  { label: string; shortLabel: string; colorClass: string }
> = {
  nb: {
    label: 'Nhận biết',
    shortLabel: 'NB',
    colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  th: {
    label: 'Thông hiểu',
    shortLabel: 'TH',
    colorClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  vd: {
    label: 'Vận dụng',
    shortLabel: 'VD',
    colorClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  vdc: {
    label: 'Vận dụng cao',
    shortLabel: 'VDC',
    colorClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

export const TOPIC_SUGGESTIONS: string[] = [
  'Hàm số & Đạo hàm',
  'Mũ & Logarit',
  'Nguyên hàm & Tích phân',
  'Hình học không gian & Oxyz',
  'Xác suất & Thống kê',
  'Cấp số & Dãy số',
  'Dao động & Sóng (Lý)',
  'Điện học & Quang lượng tử (Lý)',
  'Nhiệt học & Hạt nhân (Lý)',
  'Điện hóa & Kim loại (Hóa)',
  'Ester & Hữu cơ (Hóa)',
  'Cân bằng hóa học & pH (Hóa)',
];

function fisherYatesShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function extractBankItemsFromExam(
  exam: Exam,
  teacherMeta: { id?: string; name?: string; email?: string }
): QuestionBankItem[] {
  if (!exam || !Array.isArray(exam.questions)) return [];
  const nowIso = new Date().toISOString();
  return exam.questions.map((q, idx) => {
    const clonedQ: Question = JSON.parse(JSON.stringify(q));
    return {
      id: `qb_${exam.id}_${q.id || idx}_${Math.random().toString(36).slice(2, 6)}`,
      createdById: teacherMeta.id || exam.teacherId || exam.createdById || '',
      createdByName: teacherMeta.name || exam.createdBy || 'Giáo viên bộ môn',
      grade: normalizeExamGrade(exam.grade),
      topic: q.topic || 'Chưa phân loại',
      difficulty: q.difficulty || 'th',
      sourceExamTitle: exam.title,
      question: clonedQ,
      createdAt: nowIso,
    };
  });
}

/**
 * Xáo trộn đề thi tạo thành một mã đề mới (VD: Mã đề 101, 102...):
 * - Giữ nguyên cấu trúc 3 phần chuẩn BGD (Phần I -> Phần II -> Phần III), xáo trộn câu hỏi trong từng phần
 * - Xáo trộn phương án A/B/C/D (nếu không dùng ảnh chụp chung khối đáp án) và cập nhật lại correctAnswer
 * - Xáo trộn ý a/b/c/d Phần II (nếu không dùng ảnh chụp chung khối đáp án) và cập nhật lại subKey
 */
export function shuffleExamVariant(
  sourceExam: Exam,
  variantCode: string,
  teacherMeta?: { id?: string; name?: string; email?: string }
): Exam {
  const clonedQuestions: Question[] = JSON.parse(JSON.stringify(sourceExam.questions || []));

  const part1 = fisherYatesShuffle(clonedQuestions.filter((q) => q.part === 'part_1_mcq'));
  const part2 = fisherYatesShuffle(clonedQuestions.filter((q) => q.part === 'part_2_true_false'));
  const part3 = fisherYatesShuffle(clonedQuestions.filter((q) => q.part === 'part_3_short_answer'));
  const part4 = fisherYatesShuffle(clonedQuestions.filter((q) => q.part === 'part_4_essay'));

  const combined = [...part1, ...part2, ...part3, ...part4];

  const finalQuestions: Question[] = combined.map((q, idx) => {
    const newId = `${q.id}_v${variantCode}_${idx}`;
    if (q.part === 'part_1_mcq') {
      const hasBlockImg = Boolean(q.optionsAttachmentUrl);
      if (hasBlockImg || !Array.isArray(q.options) || q.options.length !== 4) {
        return { ...q, id: newId, questionNumber: idx + 1 };
      }
      const tagged = q.options.map((o) => ({
        ...o,
        __wasCorrect: o.key === q.correctAnswer,
      }));
      const shuffled = fisherYatesShuffle(tagged);
      const keys: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
      let newCorrect: 'A' | 'B' | 'C' | 'D' = 'A';
      const remappedOptions = shuffled.map((o, oIdx) => {
        const k = keys[oIdx];
        if (o.__wasCorrect) newCorrect = k;
        return {
          key: k,
          text: o.text,
          ...(o.imageUrl ? { imageUrl: o.imageUrl } : {}),
        };
      });
      return {
        ...q,
        id: newId,
        questionNumber: idx + 1,
        options: remappedOptions,
        correctAnswer: newCorrect,
      };
    }

    if (q.part === 'part_2_true_false') {
      const hasBlockImg = Boolean(q.optionsAttachmentUrl);
      if (hasBlockImg || !Array.isArray(q.items) || q.items.length === 0) {
        return { ...q, id: newId, questionNumber: idx + 1 };
      }
      const shuffledItems = fisherYatesShuffle(q.items);
      const subKeys: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];
      const remappedItems = shuffledItems.map((it, iIdx) => ({
        ...it,
        id: `${it.id}_v${variantCode}_${iIdx}`,
        subKey: subKeys[iIdx] || it.subKey,
      }));
      return {
        ...q,
        id: newId,
        questionNumber: idx + 1,
        items: remappedItems,
      };
    }

    return {
      ...q,
      id: newId,
      questionNumber: idx + 1,
    };
  });

  const cleanBaseTitle = sourceExam.title.replace(/\s*-\s*Mã đề\s+\w+$/i, '').trim();

  return {
    ...sourceExam,
    id: `exam_var_${Date.now()}_${variantCode}_${Math.random().toString(36).slice(2, 6)}`,
    title: `${cleanBaseTitle} - Mã đề ${variantCode}`,
    variantCode,
    parentExamId: sourceExam.parentExamId || sourceExam.id,
    teacherId: sourceExam.teacherId || teacherMeta?.id,
    createdById: sourceExam.createdById || teacherMeta?.id,
    createdByEmail: sourceExam.createdByEmail || teacherMeta?.email,
    createdBy: sourceExam.createdBy || teacherMeta?.name || 'Giáo viên bộ môn',
    createdAt: new Date().toISOString(),
    distributionType: 'repository',
    targetClassIds: [],
    questions: finalQuestions,
  };
}

export function generateBalancedExamFromBank(params: {
  bankItems: QuestionBankItem[];
  title: string;
  grade: ExamGrade | 'all';
  topicFilter: string;
  quotas: {
    part1Count: number;
    part2Count: number;
    part3Count: number;
    part4Count?: number;
  };
  difficultyMix?: Partial<Record<QuestionDifficulty, number>>;
  durationMinutes: number;
  teacherMeta: { id?: string; name?: string; email?: string };
}): { exam: Exam | null; warning?: string } {
  const { bankItems, title, grade, topicFilter, quotas, durationMinutes, teacherMeta } = params;

  const pool = bankItems.filter((item) => {
    if (grade !== 'all' && normalizeExamGrade(item.grade) !== grade) return false;
    if (topicFilter !== 'all' && (item.topic || 'Chưa phân loại') !== topicFilter) return false;
    return true;
  });

  const p1Pool = fisherYatesShuffle(pool.filter((i) => i.question.part === 'part_1_mcq'));
  const p2Pool = fisherYatesShuffle(pool.filter((i) => i.question.part === 'part_2_true_false'));
  const p3Pool = fisherYatesShuffle(pool.filter((i) => i.question.part === 'part_3_short_answer'));
  const p4Pool = fisherYatesShuffle(pool.filter((i) => i.question.part === 'part_4_essay'));

  const picked1 = p1Pool.slice(0, Math.max(0, quotas.part1Count));
  const picked2 = p2Pool.slice(0, Math.max(0, quotas.part2Count));
  const picked3 = p3Pool.slice(0, Math.max(0, quotas.part3Count));
  const picked4 = p4Pool.slice(0, Math.max(0, quotas.part4Count || 0));

  const selectedItems = [...picked1, ...picked2, ...picked3, ...picked4];
  if (selectedItems.length === 0) {
    return {
      exam: null,
      warning: 'Không tìm thấy câu hỏi phù hợp trong Ngân hàng câu hỏi theo bộ lọc đã chọn!',
    };
  }

  const questions: Question[] = selectedItems.map((it, idx) => {
    const qCopy: Question = JSON.parse(JSON.stringify(it.question));
    return {
      ...qCopy,
      id: `q_qb_${Date.now()}_${idx}`,
      questionNumber: idx + 1,
      topic: qCopy.topic || it.topic,
      difficulty: qCopy.difficulty || it.difficulty,
    };
  });

  const totalPoints = Number(
    questions.reduce((sum, q) => sum + (Number(q.points) || 0), 0).toFixed(2)
  );

  const missingWarnings: string[] = [];
  if (picked1.length < quotas.part1Count) {
    missingWarnings.push(`Phần I chỉ có ${picked1.length}/${quotas.part1Count} câu`);
  }
  if (picked2.length < quotas.part2Count) {
    missingWarnings.push(`Phần II chỉ có ${picked2.length}/${quotas.part2Count} câu`);
  }
  if (picked3.length < quotas.part3Count) {
    missingWarnings.push(`Phần III chỉ có ${picked3.length}/${quotas.part3Count} câu`);
  }
  if ((quotas.part4Count || 0) > 0 && picked4.length < (quotas.part4Count || 0)) {
    missingWarnings.push(`Phần IV chỉ có ${picked4.length}/${quotas.part4Count} câu`);
  }

  const exam: Exam = {
    id: `exam_bank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: title.trim() || 'Đề Thi Sinh Tự Động Từ Ngân Hàng',
    grade: grade === 'all' ? 12 : grade,
    year: new Date().getFullYear(),
    durationMinutes: Math.max(5, Number(durationMinutes) || 45),
    totalPoints,
    status: 'approved',
    createdBy: teacherMeta.name || 'Giáo viên bộ môn',
    teacherId: teacherMeta.id,
    createdById: teacherMeta.id,
    createdByEmail: teacherMeta.email,
    createdAt: new Date().toISOString(),
    distributionType: 'repository',
    targetClassIds: [],
    questions,
    allowViewAnswersAfterSubmit: true,
    scoreVisibility: 'immediate',
    enableScreenMonitoring: true,
    maxInfractions: 3,
  };

  return {
    exam,
    warning: missingWarnings.length > 0 ? `Lưu ý: ${missingWarnings.join(', ')}.` : undefined,
  };
}

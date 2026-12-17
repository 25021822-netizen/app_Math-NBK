import {
  ExamPartType,
  Question,
  QuestionPart1MCQ,
  QuestionPart2TrueFalse,
  QuestionPart2TrueFalseItem,
  QuestionPart3ShortAnswer,
  QuestionPart4Essay,
} from '../types/math';

const DEFAULT_PROMPT_REGEX =
  /^Câu\s+\d+\.?\s*(Chọn một phương án đúng nhất:|Xét tính đúng\/sai của các mệnh đề sau:|Điền đáp số của bài toán:|Trình bày lời giải chi tiết cho bài toán sau:)$/i;

export function getDefaultPromptForPart(questionNumber: number, part: ExamPartType): string {
  if (part === 'part_2_true_false') {
    return `Câu ${questionNumber}. Xét tính đúng/sai của các mệnh đề sau:`;
  }
  if (part === 'part_3_short_answer') {
    return `Câu ${questionNumber}. Điền đáp số của bài toán:`;
  }
  if (part === 'part_4_essay') {
    return `Câu ${questionNumber}. Trình bày lời giải chi tiết cho bài toán sau:`;
  }
  return `Câu ${questionNumber}. Chọn một phương án đúng nhất:`;
}

export function getDefaultPointsForPart(part: ExamPartType): number {
  if (part === 'part_2_true_false') return 1.0;
  if (part === 'part_3_short_answer') return 0.5;
  if (part === 'part_4_essay') return 2.0;
  return 0.25;
}

export function getExamPartShortLabel(part: ExamPartType): string {
  if (part === 'part_2_true_false') return 'Phần II (Đúng / Sai)';
  if (part === 'part_3_short_answer') return 'Phần III (Trả lời ngắn)';
  if (part === 'part_4_essay') return 'Phần IV (Tự luận)';
  return 'Phần I (Trắc nghiệm)';
}

/**
 * Chuyển đổi loại câu hỏi giữa Trắc nghiệm (MCQ), Đúng/Sai (ĐS), Trả lời ngắn (TLN) và Tự luận (TL)
 * mà vẫn giữ nguyên toàn bộ ảnh cắt đề bài, khối đáp án, nội dung đề bài và lời giải.
 */
export function convertQuestionPart(question: Question, targetPart: ExamPartType): Question {
  if (question.part === targetPart) {
    return question;
  }

  const qNum = question.questionNumber || 1;
  const trimmedPrompt = (question.prompt || '').trim();
  const nextPrompt =
    !trimmedPrompt || DEFAULT_PROMPT_REGEX.test(trimmedPrompt)
      ? getDefaultPromptForPart(qNum, targetPart)
      : question.prompt;

  const baseFields = {
    id: question.id,
    questionNumber: qNum,
    prompt: nextPrompt,
    latex: question.latex,
    explanation: question.explanation || '',
    imageAttachment: question.imageAttachment,
    pdfAttachmentName: question.pdfAttachmentName,
    pdfAttachmentUrl: question.pdfAttachmentUrl,
    optionsAttachmentUrl: question.optionsAttachmentUrl,
    topic: question.topic,
    difficulty: question.difficulty,
    grade: question.grade,
    interactiveEmbed: question.interactiveEmbed,
  };

  if (targetPart === 'part_1_mcq') {
    const keys: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
    let options: QuestionPart1MCQ['options'] = keys.map((key) => ({ key, text: '' }));

    if (question.part === 'part_2_true_false' && Array.isArray(question.items)) {
      const hasContent = question.items.some((it) => Boolean(it.text?.trim() || it.imageUrl));
      if (hasContent) {
        options = keys.map((key, idx) => {
          const item = question.items[idx];
          return {
            key,
            text: item?.text || '',
            latex: item?.latex,
            imageUrl: item?.imageUrl,
          };
        });
      }
    }

    const converted: QuestionPart1MCQ = {
      ...baseFields,
      part: 'part_1_mcq',
      options,
      correctAnswer: 'A',
      points: getDefaultPointsForPart('part_1_mcq'),
    };
    return converted;
  }

  if (targetPart === 'part_2_true_false') {
    const subKeys: Array<'a' | 'b' | 'c' | 'd'> = ['a', 'b', 'c', 'd'];
    const defaultTruths = [true, true, false, true];
    let items: QuestionPart2TrueFalseItem[] = subKeys.map((subKey, idx) => ({
      id: `tf_${subKey}_${question.id}`,
      subKey,
      text: '',
      isCorrect: defaultTruths[idx],
    }));

    if (question.part === 'part_1_mcq' && Array.isArray(question.options)) {
      const hasContent = question.options.some((opt) => Boolean(opt.text?.trim() || opt.imageUrl));
      if (hasContent) {
        items = subKeys.map((subKey, idx) => {
          const opt = question.options[idx];
          return {
            id: `tf_${subKey}_${question.id}`,
            subKey,
            text: opt?.text || '',
            latex: opt?.latex,
            isCorrect: defaultTruths[idx],
            imageUrl: opt?.imageUrl,
          };
        });
      }
    }

    const converted: QuestionPart2TrueFalse = {
      ...baseFields,
      part: 'part_2_true_false',
      items,
      points: getDefaultPointsForPart('part_2_true_false'),
    };
    return converted;
  }

  if (targetPart === 'part_4_essay') {
    const sampleAnswer =
      question.part === 'part_3_short_answer'
        ? question.correctAnswer
        : question.part === 'part_1_mcq'
        ? `Đáp án ${question.correctAnswer}`
        : '';
    const converted: QuestionPart4Essay = {
      ...baseFields,
      part: 'part_4_essay',
      sampleAnswer,
      points: getDefaultPointsForPart('part_4_essay'),
    };
    return converted;
  }

  const converted: QuestionPart3ShortAnswer = {
    ...baseFields,
    part: 'part_3_short_answer',
    correctAnswer: question.part === 'part_4_essay' ? (question.sampleAnswer || '').slice(0, 4) : '',
    points: getDefaultPointsForPart('part_3_short_answer'),
  };
  return converted;
}

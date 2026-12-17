import html2canvas from 'html2canvas';
import {
  Exam,
  Question,
  QuestionPart1MCQ,
  QuestionPart2TrueFalse,
} from '../types/math';
import { renderMixedMathAndText } from '../components/MathView';
import {
  extractFsImgId,
  fetchExamImageFromFirestore,
  getCachedExamImage,
} from '../services/examImageService';
import {
  InkImageItem,
  InkNoteBook,
  InkTextItem,
  NotePage,
  PAGE_HEIGHT,
  PAGE_WIDTH,
} from '../components/notes/types';

function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const PART_ORDER: Record<Question['part'], number> = {
  part_1_mcq: 0,
  part_2_true_false: 1,
  part_3_short_answer: 2,
  part_4_essay: 3,
};

const PART_BADGE_LABEL: Record<Question['part'], string> = {
  part_1_mcq: 'Phần I · Trắc nghiệm',
  part_2_true_false: 'Phần II · Đúng / Sai',
  part_3_short_answer: 'Phần III · Trả lời ngắn',
  part_4_essay: 'Phần IV · Tự luận',
};

async function resolveImageSrc(url?: string): Promise<string | null> {
  if (!url || typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  const fsImgId = extractFsImgId(trimmed);
  if (fsImgId) {
    const cached = getCachedExamImage(fsImgId);
    if (cached) return cached;
    const fetched = await fetchExamImageFromFirestore(fsImgId);
    if (fetched) return fetched;
    if (trimmed.startsWith('fsimg://')) return null;
  }
  return trimmed;
}

async function waitForIframeAssets(iframeDoc: Document): Promise<void> {
  try {
    if ((iframeDoc as any).fonts?.ready) {
      await Promise.race([
        (iframeDoc as any).fonts.ready,
        new Promise((r) => setTimeout(r, 1500)),
      ]);
    }
  } catch {}

  const imgs = Array.from(iframeDoc.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          const timer = setTimeout(resolve, 2500);
          img.onload = () => {
            clearTimeout(timer);
            resolve();
          };
          img.onerror = () => {
            clearTimeout(timer);
            resolve();
          };
        })
    )
  );
  await new Promise((r) => setTimeout(r, 60));
}

function sanitizeStylesAgainstModernColorFunctions(doc: Document): void {
  const replaceModern = (css: string) =>
    css.replace(/(oklch|oklab|lch|lab|color-mix)\([^)]*\)/gi, '#0f172a');

  doc.querySelectorAll('style').forEach((styleEl) => {
    if (styleEl.textContent && /(oklch|oklab|lch|lab|color-mix)\(/i.test(styleEl.textContent)) {
      styleEl.textContent = replaceModern(styleEl.textContent);
    }
  });
}

async function createCleanQuestionIframe(contentWidth: number): Promise<{
  iframe: HTMLIFrameElement;
  doc: Document;
  staging: HTMLElement;
}> {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-99999px';
  iframe.style.top = '0';
  iframe.style.width = `${contentWidth + 80}px`;
  iframe.style.height = '1800px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    throw new Error('Không thể khởi tạo khung kết xuất câu hỏi.');
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.19.0/dist/katex.min.css" crossorigin="anonymous" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: transparent;
      color: #0f172a;
      font-family: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    #q-staging {
      width: ${contentWidth}px;
      padding: 6px 12px 10px 14px;
      border-left: 4px solid #2563eb;
      background: transparent;
      color: #0f172a;
      font-size: 23px;
      line-height: 1.55;
    }
    .q-header {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 8px;
      flex-wrap: wrap;
    }
    .q-badge {
      display: inline-block;
      background: #2563eb;
      color: #ffffff;
      font-size: 18px;
      font-weight: 800;
      padding: 3px 12px;
      border-radius: 8px;
      line-height: 1.3;
    }
    .q-part-tag {
      display: inline-block;
      background: #eff6ff;
      color: #1d4ed8;
      border: 1px solid #bfdbfe;
      font-size: 15px;
      font-weight: 700;
      padding: 2px 10px;
      border-radius: 8px;
      line-height: 1.3;
    }
    .q-prompt {
      font-weight: 500;
      color: #0f172a;
      word-break: break-word;
    }
    .q-latex-block {
      margin-top: 8px;
      text-align: left;
    }
    .q-img {
      display: block;
      margin-top: 10px;
      max-width: 100%;
      max-height: 520px;
      width: auto;
      height: auto;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
    }
    .q-options-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 24px;
      margin-top: 12px;
    }
    .q-options-grid.single-col {
      grid-template-columns: minmax(0, 1fr);
    }
    .q-option-item {
      display: flex;
      align-items: baseline;
      gap: 8px;
      font-size: 21px;
      line-height: 1.48;
      color: #1e293b;
      word-break: break-word;
    }
    .q-option-key {
      font-weight: 800;
      color: #1d4ed8;
      flex-shrink: 0;
    }
    .q-option-body {
      flex: 1;
      min-width: 0;
    }
    .q-option-img {
      display: block;
      margin-top: 4px;
      max-width: 100%;
      max-height: 220px;
      width: auto;
      height: auto;
      border-radius: 6px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
    }
    .q-tf-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 12px;
    }
    .q-tf-item {
      display: flex;
      align-items: baseline;
      gap: 8px;
      font-size: 21px;
      line-height: 1.48;
      color: #1e293b;
      word-break: break-word;
    }
    .q-tf-key {
      font-weight: 800;
      color: #0d9488;
      flex-shrink: 0;
    }
    .katex {
      font-size: 1.05em;
    }
  </style>
</head>
<body>
  <div id="q-staging"></div>
</body>
</html>`);
  doc.close();

  const staging = doc.getElementById('q-staging');
  if (!staging) {
    iframe.remove();
    throw new Error('Không tìm thấy vùng kết xuất câu hỏi.');
  }

  sanitizeStylesAgainstModernColorFunctions(doc);
  return { iframe, doc, staging };
}

function buildPlainTextFallback(q: Question, displayIndex: number, showPartTag: boolean): string {
  const header = showPartTag
    ? `Câu ${q.questionNumber || displayIndex} (${PART_BADGE_LABEL[q.part]}):`
    : `Câu ${q.questionNumber || displayIndex}:`;
  const lines: string[] = [header];
  if (q.prompt?.trim()) lines.push(q.prompt.trim());
  if (q.latex?.trim() && q.latex.trim() !== q.prompt?.trim()) {
    lines.push(q.latex.trim());
  }
  if (q.part === 'part_1_mcq') {
    const opts = (q.options || [])
      .filter((o) => o.text?.trim() || o.latex?.trim())
      .map((o) => `${o.key}. ${(o.text || o.latex || '').trim()}`);
    if (opts.length > 0) lines.push(opts.join('    '));
  } else if (q.part === 'part_2_true_false') {
    (q.items || []).forEach((it) => {
      const txt = (it.text || it.latex || '').trim();
      if (txt) lines.push(`${it.subKey}) ${txt}`);
    });
  }
  return lines.join('\n');
}

async function buildQuestionInnerHtml(
  q: Question,
  displayIndex: number,
  showPartTag: boolean
): Promise<string> {
  const qNumLabel = q.questionNumber || displayIndex;
  const partBadgeHtml = showPartTag
    ? `<span class="q-part-tag">${escapeHtml(PART_BADGE_LABEL[q.part])}</span>`
    : '';

  const promptHtml = q.prompt?.trim()
    ? `<div class="q-prompt">${renderMixedMathAndText(q.prompt.trim(), false)}</div>`
    : '';

  const latexTrim = q.latex?.trim() || '';
  const promptTrim = q.prompt?.trim() || '';
  const latexHtml =
    latexTrim && latexTrim !== promptTrim && !promptTrim.includes(latexTrim)
      ? `<div class="q-latex-block">${renderMixedMathAndText(latexTrim, true)}</div>`
      : '';

  const mainImgUrl = await resolveImageSrc(q.imageAttachment);
  const mainImgHtml = mainImgUrl
    ? `<img class="q-img" src="${escapeHtml(mainImgUrl)}" onerror="this.style.display='none'" alt="" />`
    : '';

  const optsImgUrl = await resolveImageSrc(q.optionsAttachmentUrl);
  const optsImgHtml = optsImgUrl
    ? `<img class="q-img" src="${escapeHtml(optsImgUrl)}" onerror="this.style.display='none'" alt="" />`
    : '';

  let choicesHtml = '';

  if (q.part === 'part_1_mcq') {
    const mcq = q as QuestionPart1MCQ;
    const resolvedOpts = await Promise.all(
      (mcq.options || []).map(async (opt) => ({
        ...opt,
        resolvedImg: await resolveImageSrc(opt.imageUrl),
      }))
    );

    const hasAnyOptionContent = resolvedOpts.some(
      (opt) => opt.text?.trim() || opt.latex?.trim() || opt.resolvedImg
    );

    if (hasAnyOptionContent) {
      const hasLongOrImage = resolvedOpts.some(
        (opt) =>
          Boolean(opt.resolvedImg) ||
          (opt.text || '').length > 48 ||
          (opt.latex || '').length > 48
      );
      const optionItems = resolvedOpts
        .map((opt) => {
          const textVal = opt.text?.trim() || '';
          const latexVal = opt.latex?.trim() || '';
          let body = '';
          if (textVal) body += renderMixedMathAndText(textVal, false);
          if (latexVal && latexVal !== textVal && !textVal.includes(latexVal)) {
            body += (body ? ' ' : '') + renderMixedMathAndText(latexVal, false);
          }
          if (opt.resolvedImg) {
            body += `<img class="q-option-img" src="${escapeHtml(opt.resolvedImg)}" onerror="this.style.display='none'" alt="" />`;
          }
          if (!body) return '';
          return `<div class="q-option-item"><span class="q-option-key">${escapeHtml(opt.key)}.</span><div class="q-option-body">${body}</div></div>`;
        })
        .filter(Boolean)
        .join('');

      if (optionItems) {
        choicesHtml = `<div class="q-options-grid ${hasLongOrImage ? 'single-col' : ''}">${optionItems}</div>`;
      }
    }
  } else if (q.part === 'part_2_true_false') {
    const tf = q as QuestionPart2TrueFalse;
    const resolvedItems = await Promise.all(
      (tf.items || []).map(async (it) => ({
        ...it,
        resolvedImg: await resolveImageSrc(it.imageUrl),
      }))
    );

    const hasAnyTfContent = resolvedItems.some(
      (it) => it.text?.trim() || it.latex?.trim() || it.resolvedImg
    );

    if (hasAnyTfContent) {
      const tfRows = resolvedItems
        .map((it) => {
          const textVal = it.text?.trim() || '';
          const latexVal = it.latex?.trim() || '';
          let body = '';
          if (textVal) body += renderMixedMathAndText(textVal, false);
          if (latexVal && latexVal !== textVal && !textVal.includes(latexVal)) {
            body += (body ? ' ' : '') + renderMixedMathAndText(latexVal, false);
          }
          if (it.resolvedImg) {
            body += `<img class="q-option-img" src="${escapeHtml(it.resolvedImg)}" onerror="this.style.display='none'" alt="" />`;
          }
          if (!body) return '';
          return `<div class="q-tf-item"><span class="q-tf-key">${escapeHtml(it.subKey)})</span><div class="q-option-body">${body}</div></div>`;
        })
        .filter(Boolean)
        .join('');

      if (tfRows) {
        choicesHtml = `<div class="q-tf-list">${tfRows}</div>`;
      }
    }
  }

  return `
    <div class="q-header">
      <span class="q-badge">Câu ${qNumLabel}</span>
      ${partBadgeHtml}
    </div>
    ${promptHtml}
    ${latexHtml}
    ${mainImgHtml}
    ${optsImgHtml}
    ${choicesHtml}
  `;
}

/**
 * Chuyển toàn bộ các câu hỏi của một đề thi thành sổ ghi chú chữa đề nhiều trang,
 * mỗi câu được đặt ngay ngắn trên nền giấy kẻ ngang và cách nhau một khoảng trắng rộng để giáo viên viết lời giải.
 */
export async function buildExamReviewNotebook(
  exam: Exam,
  onProgress?: (current: number, total: number) => void
): Promise<InkNoteBook> {
  const now = new Date().toISOString();
  const notebookTitle = `Chữa đề: ${exam.title || 'Đề thi Toán'}`;
  const rawQuestions = Array.isArray(exam.questions) ? exam.questions : [];

  const sortedQuestions = [...rawQuestions]
    .map((q, origIdx) => ({ q, origIdx }))
    .sort((a, b) => {
      const partDiff = (PART_ORDER[a.q.part] ?? 9) - (PART_ORDER[b.q.part] ?? 9);
      if (partDiff !== 0) return partDiff;
      const numA = Number(a.q.questionNumber) || a.origIdx + 1;
      const numB = Number(b.q.questionNumber) || b.origIdx + 1;
      if (numA !== numB) return numA - numB;
      return a.origIdx - b.origIdx;
    })
    .map((entry) => entry.q);

  if (sortedQuestions.length === 0) {
    return {
      id: createId('nb'),
      title: notebookTitle,
      subject: 'Toán Học',
      createdAt: now,
      updatedAt: now,
      activePageIndex: 0,
      pages: [
        {
          id: createId('page'),
          paperStyle: 'lined',
          paperTheme: 'white',
          pageTitle: notebookTitle,
          elements: [],
        },
      ],
    };
  }

  const distinctParts = new Set(sortedQuestions.map((q) => q.part));
  const showPartTag = distinctParts.size > 1;

  const CONTENT_X = 108;
  const CONTENT_WIDTH = 1384; // Nằm gọn bên trong hai đường lề đỏ (76.5 .. 1523.5) của PAGE_WIDTH = 1600
  const RENDER_SCALE = 1.25;
  const FIRST_PAGE_START_Y = 162; // Tránh ô TITLE (0..132) ở đầu Trang 1
  const NEXT_PAGE_START_Y = 48;
  const QUESTION_GAP_Y = 264; // ~6 dòng kẻ ngang khoảng trắng giữa mỗi câu để viết chữa bài
  const MIN_BOTTOM_SPACE_Y = 220; // Khoảng trắng tối thiểu dưới câu cuối của mỗi trang

  const pages: NotePage[] = [];
  let currentPage: NotePage = {
    id: createId('page'),
    paperStyle: 'lined',
    paperTheme: 'white',
    pageTitle: notebookTitle,
    elements: [],
  };
  let cursorY = FIRST_PAGE_START_Y;

  const { iframe, doc, staging } = await createCleanQuestionIframe(CONTENT_WIDTH);

  try {
    for (let i = 0; i < sortedQuestions.length; i++) {
      onProgress?.(i + 1, sortedQuestions.length);
      const q = sortedQuestions[i];

      let renderedDataUrl = '';
      let displayW = CONTENT_WIDTH;
      let displayH = 160;

      try {
        staging.innerHTML = await buildQuestionInnerHtml(q, i + 1, showPartTag);
        await waitForIframeAssets(doc);

        if (staging.offsetHeight >= 10 && staging.offsetWidth >= 20) {
          const canvas = await html2canvas(staging, {
            scale: RENDER_SCALE,
            backgroundColor: null,
            useCORS: true,
            logging: false,
          });
          renderedDataUrl = canvas.toDataURL('image/png');
          displayW = Math.min(CONTENT_WIDTH, Math.round(canvas.width / RENDER_SCALE));
          displayH = Math.max(48, Math.round(canvas.height / RENDER_SCALE));
        }
      } catch (err) {
        console.warn('[examToNotes] Lỗi render câu hỏi bằng html2canvas, dùng fallback văn bản:', err);
      }

      const startYForFreshPage = pages.length === 0 && currentPage.elements.length === 0
        ? FIRST_PAGE_START_Y
        : NEXT_PAGE_START_Y;

      // Nếu trang hiện tại đã có câu và đặt câu mới sẽ không còn khoảng trắng viết bài bên dưới -> sang trang mới
      if (
        currentPage.elements.length > 0 &&
        cursorY + displayH + MIN_BOTTOM_SPACE_Y > PAGE_HEIGHT
      ) {
        pages.push(currentPage);
        currentPage = {
          id: createId('page'),
          paperStyle: 'lined',
          paperTheme: 'white',
          elements: [],
        };
        cursorY = NEXT_PAGE_START_Y;
      }

      // Nếu một câu đơn lẻ quá cao vượt quá PAGE_HEIGHT, nới chiều cao trang riêng cho trang đó để không bị cắt mất nội dung & vẫn có khoảng trắng phía dưới
      const requiredHeight = cursorY + displayH + QUESTION_GAP_Y;
      if (requiredHeight > (currentPage.height || PAGE_HEIGHT)) {
        currentPage.height = Math.min(2800, Math.max(PAGE_HEIGHT, requiredHeight));
      }

      if (renderedDataUrl) {
        const imgEl: InkImageItem = {
          id: createId('qimg'),
          kind: 'image',
          x: CONTENT_X,
          y: cursorY,
          width: displayW,
          height: displayH,
          dataUrl: renderedDataUrl,
        };
        currentPage.elements.push(imgEl);
      } else {
        const fallbackText = buildPlainTextFallback(q, i + 1, showPartTag);
        const lineCount = fallbackText.split('\n').length;
        displayH = Math.max(90, lineCount * 34 + 16);
        const textEl: InkTextItem = {
          id: createId('qtxt'),
          kind: 'text',
          x: CONTENT_X,
          y: cursorY,
          text: fallbackText,
          color: '#0f172a',
          fontSize: 23,
        };
        currentPage.elements.push(textEl);
      }

      cursorY = (currentPage.elements.length === 1 && pages.length === 0 ? Math.max(cursorY, startYForFreshPage) : cursorY) + displayH + QUESTION_GAP_Y;
    }

    if (currentPage.elements.length > 0 || pages.length === 0) {
      pages.push(currentPage);
    }
  } finally {
    iframe.remove();
  }

  return {
    id: createId('nb'),
    title: notebookTitle,
    subject: 'Toán Học',
    sourceExamId: exam.id,
    sourceExamTitle: exam.title,
    createdAt: now,
    updatedAt: now,
    activePageIndex: 0,
    pages,
  };
}

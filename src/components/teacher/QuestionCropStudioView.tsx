import React, { useState, useRef, useEffect } from 'react';
import { Question, Exam, ExamGrade, ExamPartType, QuestionPart1MCQ, QuestionPart2TrueFalse, QuestionPart3ShortAnswer, QuestionPart4Essay, Classroom, ScoreVisibilityMode, ExamQuestionDisplayMode, parseExamGradeInput } from '../../types/math';
import { MathView } from '../MathView';
import { LatexLivePreview } from './LatexFieldTools';
import { ExamImage } from '../common/ExamImage';
import { parseExamFromLatexOrText } from '../../lib/latexExamParser';
import { cleanPdfNoiseAndOcr, convertOcrToStandardLatex } from '../../lib/ocrNoiseCleaner';
import { autoCropPdfDocument, autoCropImagePages, AutoCropMode } from '../../lib/pdfAutoCrop';
import { convertQuestionPart, getExamPartShortLabel } from '../../lib/questionConvert';
import {
  RecognizedAnswerEntry,
  parseAnswerKeysLocally,
  extractAnswerKeysWithAi,
  extractAnswerKeysFromLoadedDocument,
  extractAnswerKeysFromUploadedFile,
  applyAnswerKeysToQuestions,
} from '../../lib/answerKeyExtractor';
import { buildServerAuthHeaders } from '../../services/dbSyncService';
import { AiExtractionProvider, extractSingleQuestionWithLiki } from '../../services/likiAiService';
import {
  Scissors,
  Crop,
  Sparkles,
  CheckCircle2,
  Trash2,
  Plus,
  MoveUp,
  MoveDown,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  FileText,
  Image as ImageIcon,
  Check,
  Sliders,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Crosshair,
  ArrowLeft,
  Layers,
  UploadCloud,
  X,
  Target,
  KeyRound,
  ClipboardPaste,
  ScanSearch,
  AlertCircle,
  Wand2,
} from 'lucide-react';

export interface CropDocumentData {
  fileName: string;
  fileSize: string;
  fileBase64?: string;
  fileUrl?: string;
  rawFile?: File;
  extractedText?: string;
  isPdf?: boolean;
  isWord?: boolean;
  pageImages?: string[];
}

interface QuestionCropStudioViewProps {
  documentData?: CropDocumentData | null;
  initialQuestions?: Question[];
  initialTitle?: string;
  initialGrade?: ExamGrade;
  initialDuration?: number;
  classrooms?: Classroom[];
  onPublishExam: (exam: Exam) => Promise<boolean> | void;
  onTransferToManualEditor: (questions: Question[], examMeta: { title: string; grade: ExamGrade; duration: number }) => void;
  onBackToUpload: () => void;
  onUploadFile?: (file: File) => void;
  isUploadingDocument?: boolean;
  currentUserName?: string;
  currentUserId?: string;
  currentUserEmail?: string;
}

export const QuestionCropStudioView: React.FC<QuestionCropStudioViewProps> = ({
  documentData,
  initialQuestions = [],
  initialTitle = '',
  initialGrade = 12,
  initialDuration = 90,
  classrooms = [],
  onPublishExam,
  onTransferToManualEditor,
  onBackToUpload,
  onUploadFile,
  isUploadingDocument = false,
  currentUserName = 'Giáo viên',
  currentUserId,
  currentUserEmail,
}) => {
  // Metadata của đề thi đang cắt
  const [examTitle, setExamTitle] = useState(
    initialTitle || (documentData ? `Đề Thi: ${documentData.fileName.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ')}` : 'Đề Thi Cắt Câu Hỏi Chuẩn BGD 2025')
  );
  const [examGrade, setExamGrade] = useState<ExamGrade>(initialGrade);
  const [examDuration, setExamDuration] = useState<number>(initialDuration);
  const [enableScreenMonitoring, setEnableScreenMonitoring] = useState<boolean>(true);
  const [maxInfractions, setMaxInfractions] = useState<number>(3);
  const [scoreVisibility, setScoreVisibility] = useState<ScoreVisibilityMode>('immediate');
  const [questionDisplayMode, setQuestionDisplayMode] = useState<ExamQuestionDisplayMode>('all');

  // Danh sách câu hỏi đã cắt vào đề (KHÔNG chứa câu hỏi mẫu mặc định)
  const [questions, setQuestions] = useState<Question[]>(() => {
    if (initialQuestions.length > 0) return initialQuestions;
    return [];
  });

  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);
  const [aiProvider, setAiProvider] = useState<AiExtractionProvider>('liki');
  const [isLikiExtractingCrop, setIsLikiExtractingCrop] = useState<boolean>(false);
  const [likiExtractingQuestionId, setLikiExtractingQuestionId] = useState<string | null>(null);
  const [isAiCroppingAll, setIsAiCroppingAll] = useState<boolean>(false);
  const [activeAiCropMode, setActiveAiCropMode] = useState<AutoCropMode | null>(null);
  const [isPublishingExam, setIsPublishingExam] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [cropError, setCropError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'pdf_document'>('canvas');

  // Phân loại câu hỏi đang thao tác / tạo mới
  const [selectedPartType, setSelectedPartType] = useState<'part_1_mcq' | 'part_2_true_false' | 'part_3_short_answer' | 'part_4_essay'>('part_1_mcq');
  // Bộ lọc hiển thị danh sách câu hỏi bên phải
  const [filterPart, setFilterPart] = useState<'all' | 'part_1_mcq' | 'part_2_true_false' | 'part_3_short_answer' | 'part_4_essay'>('all');
  // Khoảng câu chuyển loại hàng loạt (Từ câu ... đến câu ...)
  const [bulkConvertFrom, setBulkConvertFrom] = useState<number>(1);
  const [bulkConvertTo, setBulkConvertTo] = useState<number>(1);

  // Phân biệt lần cắt: Cắt Đề bài (question_prompt) hay Cắt Đáp án (question_answers)
  const [cuttingTargetMode, setCuttingTargetMode] = useState<'question_prompt' | 'question_answers'>('question_prompt');

  // Điều khiển trang PDF
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isRenderingPdf, setIsRenderingPdf] = useState<boolean>(false);
  const [pdfRenderError, setPdfRenderError] = useState<string | null>(null);
  const [pdfDocVersion, setPdfDocVersion] = useState<number>(0);

  // Canvas & tương tác cắt khung
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [rotationAngle, setRotationAngle] = useState<number>(0);
  const [isExpandedView, setIsExpandedView] = useState<boolean>(false);
  const [isDrawingCrop, setIsDrawingCrop] = useState<boolean>(false);
  const [cropStart, setCropStart] = useState<{ x: number; y: number } | null>(null);
  const [cropBox, setCropBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);

  const viewportRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pageCanvasRef = useRef<HTMLCanvasElement>(null);
  const pdfDocRef = useRef<any>(null);
  const pdfRenderTaskRef = useRef<any>(null);
  const directUploadInputRef = useRef<HTMLInputElement>(null);
  const answerKeyFileInputRef = useRef<HTMLInputElement>(null);

  // Trạng thái hệ thống Nhận Đáp Án của đề thi
  const [isAnswerKeyModalOpen, setIsAnswerKeyModalOpen] = useState<boolean>(false);
  const [answerKeySourceTab, setAnswerKeySourceTab] = useState<'paste' | 'document' | 'crop_box' | 'upload_file'>('paste');
  const [answerKeyRawText, setAnswerKeyRawText] = useState<string>('');
  const [answerKeyCropPreviewUrl, setAnswerKeyCropPreviewUrl] = useState<string | null>(null);
  const [isScanningAnswerKeys, setIsScanningAnswerKeys] = useState<boolean>(false);
  const [answerKeyProgressMsg, setAnswerKeyProgressMsg] = useState<string | null>(null);
  const [answerKeyError, setAnswerKeyError] = useState<string | null>(null);
  const [recognizedEntries, setRecognizedEntries] = useState<RecognizedAnswerEntry[]>([]);
  const [answerKeyNote, setAnswerKeyNote] = useState<string | null>(null);

  const updateZoom = (updater: number | ((prev: number) => number)) => {
    setZoomLevel((prev) => {
      const rawNext = typeof updater === 'function' ? updater(prev) : updater;
      const next = Math.max(0.5, Math.min(3.5, Number(rawNext.toFixed(2))));
      if (next !== prev) {
        const ratio = next / prev;
        setCropBox((box) =>
          box ? { x: box.x * ratio, y: box.y * ratio, w: box.w * ratio, h: box.h * ratio } : null
        );
      }
      return next;
    });
  };

  // Hỗ trợ Ctrl/Cmd + Cuộn chuột để phóng to/thu nhỏ trực tiếp trên bàn cắt
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.15 : -0.15;
        updateZoom((z) => z + delta);
      }
    };
    vp.addEventListener('wheel', handleWheel, { passive: false });
    return () => vp.removeEventListener('wheel', handleWheel);
  }, [viewMode, isExpandedView]);

  const prevAutoTitleRef = useRef<string>(examTitle);

  // Đồng bộ và đặt lại trạng thái bàn cắt khi người dùng nạp tệp đề thi mới
  useEffect(() => {
    setCropError(null);
    setPdfRenderError(null);
    setCropBox(null);
    setRotationAngle(0);
    setRecognizedEntries([]);
    setAnswerKeyError(null);
    setAnswerKeyNote(null);
    setViewMode('canvas');
    setCurrentPage(1);

    if (documentData?.fileName) {
      const nextAutoTitle = `Đề Thi: ${documentData.fileName.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ')}`;
      setExamTitle((prev) => {
        if (!prev || prev === prevAutoTitleRef.current || prev.startsWith('Đề Thi:')) {
          prevAutoTitleRef.current = nextAutoTitle;
          return initialTitle && initialTitle !== 'Đề Thi Phân Đoạn Mới' ? initialTitle : nextAutoTitle;
        }
        return prev;
      });
    }

    if (!documentData?.isPdf) {
      pdfDocRef.current = null;
      if (!documentData?.pageImages || documentData.pageImages.length === 0) {
        setTotalPages(1);
      }
    }
  }, [documentData?.fileName, documentData?.fileUrl, documentData?.fileBase64, documentData?.isPdf, documentData?.isWord, documentData?.pageImages, initialTitle]);

  // Khởi tạo danh sách trang ảnh khi tải tài liệu Word (hoặc tài liệu phân trang bằng ảnh)
  useEffect(() => {
    if (!documentData?.pageImages || documentData.pageImages.length === 0) return;
    pdfDocRef.current = null;
    setPdfRenderError(null);
    setViewMode('canvas');
    setTotalPages(documentData.pageImages.length);
    setCurrentPage(1);
    setCropBox(null);
  }, [documentData?.pageImages, documentData?.fileName]);

  // Vẽ trang ảnh (Word phân trang hoặc ảnh đề thi đơn) lên Canvas kèm góc xoay thực tế để tọa độ cắt chuẩn 100%
  useEffect(() => {
    if (viewMode !== 'canvas') return;
    const hasPageImages = Boolean(documentData?.pageImages && documentData.pageImages.length > 0);
    const singleImageSrc =
      !hasPageImages && !documentData?.isPdf && !documentData?.isWord
        ? documentData?.fileUrl || documentData?.fileBase64 || ''
        : '';
    const pageSrc = hasPageImages ? documentData?.pageImages?.[currentPage - 1] : singleImageSrc;
    if (!pageSrc) return;

    let isMounted = true;
    setIsRenderingPdf(true);
    const img = new Image();
    if (!/^(?:data:|blob:)/i.test(pageSrc)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (!isMounted) return;
      const canvas = pageCanvasRef.current;
      if (canvas) {
        const natW = img.naturalWidth || 1588;
        const natH = img.naturalHeight || 2245;
        const normRot = ((rotationAngle % 360) + 360) % 360;
        const swap = normRot === 90 || normRot === 270;
        canvas.width = swap ? natH : natW;
        canvas.height = swap ? natW : natH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.save();
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate((normRot * Math.PI) / 180);
          ctx.drawImage(img, -natW / 2, -natH / 2);
          ctx.restore();
        }
      }
      setIsRenderingPdf(false);
    };
    img.onerror = () => {
      if (isMounted) setIsRenderingPdf(false);
    };
    img.src = pageSrc;

    return () => {
      isMounted = false;
    };
  }, [documentData?.pageImages, documentData?.fileUrl, documentData?.fileBase64, documentData?.isPdf, documentData?.isWord, currentPage, viewMode, rotationAngle]);

  // Khởi tạo tài liệu PDF qua PDF.js khi có documentData (hỗ trợ File lớn không giới hạn dung lượng, Blob URL hoặc Base64)
  useEffect(() => {
    if (!documentData?.isPdf || (!documentData?.rawFile && !documentData?.fileUrl && !documentData?.fileBase64)) return;
    let isMounted = true;

    const loadPdfDoc = async () => {
      try {
        setIsRenderingPdf(true);
        setPdfRenderError(null);

        let pdfjs = (window as any).pdfjsLib;
        if (!pdfjs) {
          let attempts = 0;
          while (!pdfjs && attempts < 30) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            pdfjs = (window as any).pdfjsLib;
            attempts++;
          }
        }

        if (!pdfjs) {
          if (isMounted) {
            setPdfRenderError('Đang khởi tạo trình hiển thị PDF...');
            setIsRenderingPdf(false);
          }
          return;
        }

        let loadingTask: any;
        if (documentData.rawFile) {
          const buf = await documentData.rawFile.arrayBuffer();
          if (!isMounted) return;
          loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf) });
        } else if (documentData.fileUrl) {
          loadingTask = pdfjs.getDocument({ url: documentData.fileUrl });
        } else {
          const rawBase64 = documentData?.fileBase64 || '';
          const cleanB64 = rawBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
          if (!cleanB64) {
            setIsRenderingPdf(false);
            return;
          }
          const binaryString = atob(cleanB64);
          const bytes = new Uint8Array(binaryString.length);
          for (let i = 0; i < binaryString.length; i++) {
            bytes[i] = binaryString.charCodeAt(i);
          }
          loadingTask = pdfjs.getDocument({ data: bytes });
        }

        const pdf = await loadingTask.promise;
        if (!isMounted) return;

        pdfDocRef.current = pdf;
        setTotalPages(pdf.numPages);
        setCurrentPage(1);
        setPdfDocVersion((v) => v + 1);
      } catch (err: any) {
        console.warn('Lỗi phân giải tệp PDF trên canvas:', err);
        if (isMounted) {
          setPdfRenderError('Không thể nạp trực tiếp PDF lên canvas. Thầy/Cô có thể bấm xem "File PDF Gốc".');
        }
      } finally {
        if (isMounted) setIsRenderingPdf(false);
      }
    };

    loadPdfDoc();

    return () => {
      isMounted = false;
    };
  }, [documentData?.rawFile, documentData?.fileUrl, documentData?.fileBase64, documentData?.isPdf]);

  // Render trang PDF hiện tại lên Canvas khi trang hoặc tài liệu thay đổi (hủy tác vụ render cũ để tránh lỗi canvas-in-use)
  useEffect(() => {
    if (!pdfDocRef.current || documentData?.pageImages?.length || viewMode !== 'canvas') return;
    let isMounted = true;

    const renderCurrentPdfPage = async () => {
      try {
        if (pdfRenderTaskRef.current) {
          try {
            pdfRenderTaskRef.current.cancel();
            await pdfRenderTaskRef.current.promise.catch(() => {});
          } catch {
            // ignore cancellation errors
          }
          pdfRenderTaskRef.current = null;
        }

        if (!isMounted || !pdfDocRef.current) return;
        setIsRenderingPdf(true);
        const page = await pdfDocRef.current.getPage(currentPage);
        if (!isMounted) return;

        const canvas = pageCanvasRef.current;
        if (!canvas) return;

        // Render ở độ nét cao (scale 2.5) kèm góc xoay thực tế để công thức toán siêu nét và tọa độ cắt luôn khớp
        const baseRotate = typeof page.rotate === 'number' ? page.rotate : 0;
        const viewport = page.getViewport({ scale: 2.5, rotation: (baseRotate + rotationAngle) % 360 });
        canvas.width = viewport.width;
        canvas.height = viewport.height;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const renderTask = page.render({ canvasContext: ctx, viewport });
        pdfRenderTaskRef.current = renderTask;
        await renderTask.promise;
        if (pdfRenderTaskRef.current === renderTask) {
          pdfRenderTaskRef.current = null;
        }
      } catch (err: any) {
        if (err?.name === 'RenderingCancelledException') return;
        console.warn('Lỗi vẽ trang PDF lên canvas:', err);
      } finally {
        if (isMounted) setIsRenderingPdf(false);
      }
    };

    renderCurrentPdfPage();

    return () => {
      isMounted = false;
      if (pdfRenderTaskRef.current) {
        try {
          pdfRenderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [currentPage, totalPages, viewMode, documentData?.pageImages, pdfDocVersion, rotationAngle]);

  const hasRenderableDocument = Boolean(
    (documentData?.isPdf && (documentData?.rawFile || documentData?.fileUrl || documentData?.fileBase64)) ||
      (documentData?.pageImages && documentData.pageImages.length > 0) ||
      ((documentData?.fileUrl || documentData?.fileBase64) && !documentData.isPdf && !documentData.isWord)
  );

  // Bảo đảm nhả chuột ngoài khung canvas vẫn kết thúc thao tác kéo khung cắt mượt mà
  useEffect(() => {
    if (!isDrawingCrop) return;
    const handleWindowMouseUp = () => {
      setIsDrawingCrop(false);
    };
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => window.removeEventListener('mouseup', handleWindowMouseUp);
  }, [isDrawingCrop]);

  // Hỗ trợ phím Esc để hủy vùng chọn nhanh
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && cropBox) {
        setCropBox(null);
        setIsDrawingCrop(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cropBox]);

  // Tự động chọn câu đầu tiên khi danh sách câu hỏi thay đổi nếu chưa có câu nào active
  useEffect(() => {
    if (!activeQuestionId && questions.length > 0) {
      setActiveQuestionId(questions[0].id);
    }
  }, [questions, activeQuestionId]);

  // Bắt đầu vẽ khung cắt với tính toán tọa độ chính xác tuyệt đối
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !hasRenderableDocument || isRenderingPdf) return;
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const scaleX = container.offsetWidth / rect.width;
    const scaleY = container.offsetHeight / rect.height;

    const rawX = (e.clientX - rect.left) * scaleX;
    const rawY = (e.clientY - rect.top) * scaleY;

    const x = Math.max(0, Math.min(container.offsetWidth, rawX));
    const y = Math.max(0, Math.min(container.offsetHeight, rawY));

    setIsDrawingCrop(true);
    setCropStart({ x, y });
    setCropBox({ x, y, w: 0, h: 0 });
    setMousePos({ x, y });
  };

  // Kéo chuột để mở rộng khung cắt và cập nhật con trỏ crosshair trực tiếp
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!hasRenderableDocument) return;
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const scaleX = container.offsetWidth / rect.width;
    const scaleY = container.offsetHeight / rect.height;

    const currentX = Math.max(0, Math.min(container.offsetWidth, (e.clientX - rect.left) * scaleX));
    const currentY = Math.max(0, Math.min(container.offsetHeight, (e.clientY - rect.top) * scaleY));

    setMousePos({ x: currentX, y: currentY });

    if (!isDrawingCrop || !cropStart) return;

    const x = Math.min(cropStart.x, currentX);
    const y = Math.min(cropStart.y, currentY);
    const w = Math.abs(currentX - cropStart.x);
    const h = Math.abs(currentY - cropStart.y);

    setCropBox({ x, y, w, h });
  };

  // Thả chuột kết thúc khung cắt
  const handleMouseUp = () => {
    setIsDrawingCrop(false);
  };

  // Khi chuột rời bàn cắt
  const handleMouseLeave = () => {
    if (!isDrawingCrop) {
      setMousePos(null);
    }
  };

  // Trích xuất ảnh cắt chất lượng cao từ canvas (nén nhẹ JPEG 0.88 để giữ độ nét nhưng không làm phình dung lượng đề thi)
  const getCroppedDataUrl = (): string => {
    const source = pageCanvasRef.current;
    const container = containerRef.current;
    if (!source || !cropBox || cropBox.w < 10 || cropBox.h < 10 || !container) {
      return '';
    }

    try {
      const actualWidth = source.width;
      const actualHeight = source.height;

      const scaleX = actualWidth / container.offsetWidth;
      const scaleY = actualHeight / container.offsetHeight;

      const srcX = Math.max(0, Math.round(cropBox.x * scaleX));
      const srcY = Math.max(0, Math.round(cropBox.y * scaleY));
      const srcW = Math.min(actualWidth - srcX, Math.round(cropBox.w * scaleX));
      const srcH = Math.min(actualHeight - srcY, Math.round(cropBox.h * scaleY));

      if (srcW <= 0 || srcH <= 0) return '';

      // Tối ưu hóa kích thước tối đa 1200px để giữ nguyên tỉ lệ và độ phân giải cao cho công thức toán
      let outW = srcW;
      let outH = srcH;
      const MAX_WIDTH = 1200;
      if (outW > MAX_WIDTH) {
        outH = Math.round((outH * MAX_WIDTH) / outW);
        outW = MAX_WIDTH;
      }

      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = outW;
      cropCanvas.height = outH;
      const ctx = cropCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, outW, outH);
        ctx.drawImage(source, srcX, srcY, srcW, srcH, 0, 0, outW, outH);
        // Dùng JPEG 0.88 để ảnh siêu nét cho KaTeX và đồ thị mà dung lượng chỉ ~15-30KB, không bị mất khi giao vào lớp
        return cropCanvas.toDataURL('image/jpeg', 0.88);
      }
    } catch (err) {
      console.warn('Lỗi cắt ảnh từ tài liệu:', err);
    }
    return '';
  };

  // =========================================================
  // LẦN 1: CẮT ĐỀ BÀI (TẠO CÂU MỚI HOẶC GẮN VÀO CÂU ĐANG CHỌN)
  // =========================================================
  const handleCropNewQuestion = (
    part: 'part_1_mcq' | 'part_2_true_false' | 'part_3_short_answer' | 'part_4_essay' = selectedPartType,
    allowEmpty: boolean = false
  ) => {
    const snippetDataUrl = getCroppedDataUrl();
    if (!allowEmpty && !snippetDataUrl) {
      setStatusMessage('Vui lòng kéo chuột khoanh vùng đề bài trên bàn cắt trước khi tạo câu mới!');
      setTimeout(() => setStatusMessage(null), 3200);
      return;
    }
    const newQNumber = questions.length + 1;

    let newQuestion: Question;

    if (part === 'part_2_true_false') {
      newQuestion = {
        id: `q_crop_${Date.now()}_${newQNumber}`,
        part: 'part_2_true_false',
        questionNumber: newQNumber,
        prompt: `Câu ${newQNumber}. Xét tính đúng/sai của các mệnh đề sau:`,
        pdfAttachmentUrl: snippetDataUrl || undefined,
        imageAttachment: snippetDataUrl || undefined,
        items: [
          { id: `tf_a_${Date.now()}`, subKey: 'a', text: '', isCorrect: true },
          { id: `tf_b_${Date.now()}`, subKey: 'b', text: '', isCorrect: true },
          { id: `tf_c_${Date.now()}`, subKey: 'c', text: '', isCorrect: false },
          { id: `tf_d_${Date.now()}`, subKey: 'd', text: '', isCorrect: true },
        ],
        explanation: '',
        points: 1.0,
      };
    } else if (part === 'part_3_short_answer') {
      newQuestion = {
        id: `q_crop_${Date.now()}_${newQNumber}`,
        part: 'part_3_short_answer',
        questionNumber: newQNumber,
        prompt: `Câu ${newQNumber}. Điền đáp số của bài toán:`,
        pdfAttachmentUrl: snippetDataUrl || undefined,
        imageAttachment: snippetDataUrl || undefined,
        correctAnswer: '',
        explanation: '',
        points: 0.5,
      };
    } else if (part === 'part_4_essay') {
      newQuestion = {
        id: `q_crop_${Date.now()}_${newQNumber}`,
        part: 'part_4_essay',
        questionNumber: newQNumber,
        prompt: `Câu ${newQNumber}. Trình bày lời giải chi tiết cho bài toán:`,
        pdfAttachmentUrl: snippetDataUrl || undefined,
        imageAttachment: snippetDataUrl || undefined,
        sampleAnswer: '',
        explanation: '',
        points: 2.0,
      };
    } else {
      newQuestion = {
        id: `q_crop_${Date.now()}_${newQNumber}`,
        part: 'part_1_mcq',
        questionNumber: newQNumber,
        prompt: `Câu ${newQNumber}. Chọn một phương án đúng nhất:`,
        pdfAttachmentUrl: snippetDataUrl || undefined,
        imageAttachment: snippetDataUrl || undefined,
        options: [
          { key: 'A', text: '' },
          { key: 'B', text: '' },
          { key: 'C', text: '' },
          { key: 'D', text: '' },
        ],
        correctAnswer: 'A',
        explanation: '',
        points: 0.25,
      };
    }

    setQuestions((prev) => [...prev, newQuestion]);
    setActiveQuestionId(newQuestion.id);
    setCropBox(null);
    setStatusMessage(
      snippetDataUrl
        ? `Đã cắt Đề Bài thành công và tạo Câu ${newQNumber}! Thầy/Cô có thể tiếp tục cắt đáp án cho câu này.`
        : `Đã thêm Câu ${newQNumber} trống vào danh sách đề thi.`
    );
    setTimeout(() => setStatusMessage(null), 3500);
  };

  // Cắt và cập nhật lại đề bài cho câu đang chọn
  const handleUpdatePromptImageForActiveQuestion = () => {
    if (!activeQuestionId) {
      setStatusMessage('Vui lòng chọn một câu hỏi ở cột bên phải để gắn đề bài!');
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }
    const snippetDataUrl = getCroppedDataUrl();
    if (!snippetDataUrl) {
      setStatusMessage('Vui lòng khoanh vùng khu vực đề bài trên bàn cắt trước khi bấm!');
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }

    handleUpdateQuestion(activeQuestionId, {
      pdfAttachmentUrl: snippetDataUrl,
      imageAttachment: snippetDataUrl,
    });
    const targetQ = questions.find((q) => q.id === activeQuestionId);
    setStatusMessage(`Đã cập nhật ảnh đề bài cho Câu ${targetQ?.questionNumber || ''}!`);
    setCropBox(null);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  // =========================================================
  // LẦN 2: CẮT ĐÁP ÁN (PHẦN TRẮC NGHIỆM VÀ PHẦN ĐÚNG SAI)
  // =========================================================

  // Cắt riêng từng phương án A, B, C, D (Phần I - MCQ)
  const handleCropOptionForActiveQuestion = (optKey: 'A' | 'B' | 'C' | 'D') => {
    if (!activeQuestionId) {
      setStatusMessage('Vui lòng chọn một câu trắc nghiệm ở cột bên phải trước khi cắt đáp án!');
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }
    const snippet = getCroppedDataUrl();
    if (!snippet) {
      setStatusMessage(`Vui lòng khoanh vùng phương án ${optKey} trên tài liệu trước khi bấm cắt!`);
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }

    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== activeQuestionId || q.part !== 'part_1_mcq') return q;
        const currentOpts = q.options || [
          { key: 'A', text: '' },
          { key: 'B', text: '' },
          { key: 'C', text: '' },
          { key: 'D', text: '' },
        ];
        const newOpts = currentOpts.map((opt) => (opt.key === optKey ? { ...opt, imageUrl: snippet } : opt));
        return { ...q, options: newOpts } as QuestionPart1MCQ;
      })
    );
    setCropBox(null);
    const targetQ = questions.find((q) => q.id === activeQuestionId);
    setStatusMessage(`Đã cắt thành công phương án [${optKey}] cho Câu ${targetQ?.questionNumber || ''}!`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  // Cắt riêng từng ý a, b, c, d (Phần II - Đúng / Sai)
  const handleCropItemForActiveQuestion = (subKey: 'a' | 'b' | 'c' | 'd') => {
    if (!activeQuestionId) {
      setStatusMessage('Vui lòng chọn một câu Đúng/Sai ở cột bên phải trước khi cắt ý!');
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }
    const snippet = getCroppedDataUrl();
    if (!snippet) {
      setStatusMessage(`Vui lòng khoanh vùng mệnh đề ${subKey}) trên tài liệu trước khi bấm cắt!`);
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }

    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== activeQuestionId || q.part !== 'part_2_true_false') return q;
        const currentItems = q.items || [
          { id: `tf_a_${Date.now()}`, subKey: 'a', text: '', isCorrect: true },
          { id: `tf_b_${Date.now()}`, subKey: 'b', text: '', isCorrect: true },
          { id: `tf_c_${Date.now()}`, subKey: 'c', text: '', isCorrect: false },
          { id: `tf_d_${Date.now()}`, subKey: 'd', text: '', isCorrect: true },
        ];
        const newItems = currentItems.map((item) => (item.subKey === subKey ? { ...item, imageUrl: snippet } : item));
        return { ...q, items: newItems } as QuestionPart2TrueFalse;
      })
    );
    setCropBox(null);
    const targetQ = questions.find((q) => q.id === activeQuestionId);
    setStatusMessage(`Đã cắt thành công mệnh đề [${subKey})] cho Câu ${targetQ?.questionNumber || ''}!`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  // Cắt khối cả 4 đáp án (A-B-C-D hoặc a-b-c-d liền nhau)
  const handleCropOptionsBlockForActiveQuestion = () => {
    if (!activeQuestionId) {
      setStatusMessage('Vui lòng chọn câu hỏi ở cột bên phải để gắn khối đáp án!');
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }
    const snippet = getCroppedDataUrl();
    if (!snippet) {
      setStatusMessage('Vui lòng khoanh vùng khối các đáp án trên tài liệu trước khi bấm!');
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }

    handleUpdateQuestion(activeQuestionId, { optionsAttachmentUrl: snippet });
    setCropBox(null);
    const targetQ = questions.find((q) => q.id === activeQuestionId);
    setStatusMessage(`Đã gắn khối đáp án vào Câu ${targetQ?.questionNumber || ''}!`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  // Cắt đáp số / lời giải ngắn (Phần III)
  const handleCropShortAnswerForActiveQuestion = () => {
    if (!activeQuestionId) {
      setStatusMessage('Vui lòng chọn câu hỏi ở cột bên phải!');
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }
    const snippet = getCroppedDataUrl();
    if (!snippet) {
      setStatusMessage('Vui lòng khoanh vùng đáp số / lời giải trên tài liệu!');
      setTimeout(() => setStatusMessage(null), 3000);
      return;
    }

    handleUpdateQuestion(activeQuestionId, { optionsAttachmentUrl: snippet });
    setCropBox(null);
    const targetQ = questions.find((q) => q.id === activeQuestionId);
    setStatusMessage(`Đã gắn ảnh đáp số/lời giải vào Câu ${targetQ?.questionNumber || ''}!`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  // Chuyển đổi chữ toán / ký hiệu Unicode của 1 câu hỏi hoặc toàn bộ câu hỏi sang LaTeX chuẩn
  const convertSingleQuestionFieldsToLatex = (q: Question): Question => {
    const conv = (txt?: string) => (txt ? convertOcrToStandardLatex(txt) : txt);
    const nextPrompt = conv(q.prompt) || q.prompt;
    const nextExpl = conv(q.explanation) ?? q.explanation;
    if (q.part === 'part_1_mcq') {
      return {
        ...q,
        prompt: nextPrompt,
        explanation: nextExpl,
        options: (q.options || []).map((o) => ({ ...o, text: conv(o.text) || '' })),
      };
    }
    if (q.part === 'part_2_true_false') {
      return {
        ...q,
        prompt: nextPrompt,
        explanation: nextExpl,
        items: (q.items || []).map((it) => ({ ...it, text: conv(it.text) || '' })),
      };
    }
    return {
      ...q,
      prompt: nextPrompt,
      explanation: nextExpl,
    };
  };

  const handleConvertQuestionToLatex = (qId: string) => {
    setQuestions((prev) => prev.map((q) => (q.id === qId ? convertSingleQuestionFieldsToLatex(q) : q)));
    const targetQ = questions.find((q) => q.id === qId);
    setStatusMessage(`Đã chuyển công thức/chữ toán của Câu ${targetQ?.questionNumber || ''} sang LaTeX chuẩn!`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleNormalizeAllQuestionsToLatex = () => {
    if (questions.length === 0) return;
    setQuestions((prev) => prev.map(convertSingleQuestionFieldsToLatex));
    setStatusMessage(`Đã chuẩn hóa chữ toán & công thức sang LaTeX cho toàn bộ ${questions.length} câu hỏi!`);
    setTimeout(() => setStatusMessage(null), 3500);
  };

  // Helper chuyển kết quả LIKI thành đối tượng Question hoàn chỉnh
  const buildQuestionFromLikiExtracted = (
    extracted: Awaited<ReturnType<typeof extractSingleQuestionWithLiki>>['question'],
    questionNumber: number,
    existingQ?: Question,
    croppedImageUrl?: string
  ): Question => {
    const id = existingQ?.id || `q_liki_${Date.now()}_${questionNumber}`;
    const keepAttachment = existingQ?.pdfAttachmentUrl || existingQ?.imageAttachment || croppedImageUrl || undefined;
    const basePrompt = extracted.prompt?.trim() || existingQ?.prompt || `Câu ${questionNumber}`;
    const expl = extracted.explanation?.trim() || existingQ?.explanation || '';

    if (extracted.part === 'part_2_true_false') {
      const tfItems = (['a', 'b', 'c', 'd'] as const).map((sk, idx) => {
        const matched = (extracted.items || []).find((it) => it.subKey === sk) || extracted.items?.[idx];
        return {
          id: `tf_${sk}_${id}`,
          subKey: sk,
          text: matched?.text || '',
          isCorrect: typeof matched?.isCorrect === 'boolean' ? matched.isCorrect : false,
        };
      });
      const q2: QuestionPart2TrueFalse = {
        id,
        part: 'part_2_true_false',
        questionNumber,
        prompt: basePrompt,
        ...(keepAttachment ? { pdfAttachmentUrl: keepAttachment, imageAttachment: keepAttachment } : {}),
        items: tfItems,
        explanation: expl,
        points: existingQ?.points || 1.0,
      };
      return q2;
    }

    if (extracted.part === 'part_3_short_answer') {
      const q3: QuestionPart3ShortAnswer = {
        id,
        part: 'part_3_short_answer',
        questionNumber,
        prompt: basePrompt,
        ...(keepAttachment ? { pdfAttachmentUrl: keepAttachment, imageAttachment: keepAttachment } : {}),
        correctAnswer: (extracted.correctAnswer || '').trim(),
        explanation: expl,
        points: existingQ?.points || 0.5,
      };
      return q3;
    }

    if (extracted.part === 'part_4_essay') {
      const q4: QuestionPart4Essay = {
        id,
        part: 'part_4_essay',
        questionNumber,
        prompt: basePrompt,
        ...(keepAttachment ? { pdfAttachmentUrl: keepAttachment, imageAttachment: keepAttachment } : {}),
        sampleAnswer: (extracted.sampleAnswer || extracted.explanation || '').trim(),
        explanation: expl,
        points: existingQ?.points || 2.0,
      };
      return q4;
    }

    const mcqOpts = (['A', 'B', 'C', 'D'] as const).map((k, idx) => {
      const matched = (extracted.options || []).find((o) => o.key === k) || extracted.options?.[idx];
      return {
        key: k,
        text: matched?.text || '',
      };
    });
    const ansUpper = String(extracted.correctAnswer || 'A').trim().toUpperCase();
    const q1: QuestionPart1MCQ = {
      id,
      part: 'part_1_mcq',
      questionNumber,
      prompt: basePrompt,
      ...(keepAttachment ? { pdfAttachmentUrl: keepAttachment, imageAttachment: keepAttachment } : {}),
      options: mcqOpts,
      correctAnswer: (['A', 'B', 'C', 'D'].includes(ansUpper) ? ansUpper : 'A') as 'A' | 'B' | 'C' | 'D',
      explanation: expl,
      points: existingQ?.points || 0.25,
    };
    return q1;
  };

  // Trích xuất & giải 1 câu mới trực tiếp từ vùng vừa khoanh trên bàn cắt bằng AI LIKI
  const handleLikiExtractNewQuestion = async () => {
    const snippetDataUrl = getCroppedDataUrl();
    if (!snippetDataUrl) {
      setCropError('Vui lòng kéo chuột khoanh vùng đề bài trên bàn cắt trước khi gọi AI LIKI!');
      return;
    }
    setIsLikiExtractingCrop(true);
    setCropError(null);
    setStatusMessage('AI LIKI đang đọc vùng khoanh, chuẩn hóa LaTeX và giải chi tiết...');
    try {
      const { question: extracted, engineUsed } = await extractSingleQuestionWithLiki({
        userId: currentUserId,
        imageBase64: snippetDataUrl,
        partHint: selectedPartType,
        aiProvider: aiProvider === 'gemini' ? 'gemini' : 'liki',
      });
      const newNum = questions.length + 1;
      const built = buildQuestionFromLikiExtracted(extracted, newNum, undefined, snippetDataUrl);
      setQuestions((prev) => [...prev, built]);
      setActiveQuestionId(built.id);
      setCropBox(null);
      setStatusMessage(
        `AI ${engineUsed === 'liki' ? 'LIKI' : 'Gemini'} đã trích xuất & giải xong Câu ${newNum} (${getExamPartShortLabel(built.part)})!`
      );
    } catch (err: any) {
      setStatusMessage(null);
      setCropError(err?.message || 'AI LIKI chưa thể trích xuất vùng khoanh này.');
    } finally {
      setIsLikiExtractingCrop(false);
    }
  };

  // Trích xuất & giải / chuẩn hóa LaTeX 1 câu đã cắt bằng AI LIKI
  const handleLikiExtractSingleQuestion = async (qId: string) => {
    const targetQ = questions.find((q) => q.id === qId);
    if (!targetQ) return;

    const imgUrl = targetQ.pdfAttachmentUrl || targetQ.imageAttachment || '';
    const textPieces: string[] = [targetQ.prompt || ''];
    if (targetQ.part === 'part_1_mcq') {
      (targetQ.options || []).forEach((o) => {
        if (o.text) textPieces.push(`${o.key}. ${o.text}`);
      });
    } else if (targetQ.part === 'part_2_true_false') {
      (targetQ.items || []).forEach((it) => {
        if (it.text) textPieces.push(`${it.subKey}) ${it.text}`);
      });
    }
    const rawText = textPieces.filter(Boolean).join('\n').trim();

    if (!imgUrl && !rawText) {
      setCropError('Câu hỏi chưa có ảnh hoặc nội dung chữ để AI LIKI trích xuất.');
      return;
    }

    setLikiExtractingQuestionId(qId);
    setCropError(null);
    setStatusMessage(`AI LIKI đang đọc & giải Câu ${targetQ.questionNumber}...`);
    try {
      const { question: extracted, engineUsed } = await extractSingleQuestionWithLiki({
        userId: currentUserId,
        imageBase64: imgUrl,
        rawText,
        partHint: targetQ.part,
        aiProvider: aiProvider === 'gemini' ? 'gemini' : 'liki',
      });
      const updated = buildQuestionFromLikiExtracted(extracted, targetQ.questionNumber, targetQ, imgUrl || undefined);
      setQuestions((prev) => prev.map((q) => (q.id === qId ? updated : q)));
      setStatusMessage(
        `AI ${engineUsed === 'liki' ? 'LIKI' : 'Gemini'} đã trích xuất LaTeX & lời giải cho Câu ${targetQ.questionNumber}!`
      );
    } catch (err: any) {
      setStatusMessage(null);
      setCropError(err?.message || `Không thể dùng AI LIKI cho Câu ${targetQ.questionNumber}.`);
    } finally {
      setLikiExtractingQuestionId(null);
    }
  };

  // Xóa ảnh phương án riêng
  const handleRemoveOptionImage = (qId: string, optKey: 'A' | 'B' | 'C' | 'D') => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId || q.part !== 'part_1_mcq') return q;
        const newOpts = (q.options || []).map((opt) => (opt.key === optKey ? { ...opt, imageUrl: undefined } : opt));
        return { ...q, options: newOpts } as QuestionPart1MCQ;
      })
    );
  };

  // Xóa ảnh ý Đúng/Sai riêng
  const handleRemoveItemImage = (qId: string, subKey: 'a' | 'b' | 'c' | 'd') => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId || q.part !== 'part_2_true_false') return q;
        const newItems = (q.items || []).map((item) => (item.subKey === subKey ? { ...item, imageUrl: undefined } : item));
        return { ...q, items: newItems } as QuestionPart2TrueFalse;
      })
    );
  };

  // Tự động nhận diện đề thi theo 2 chế độ: 'image_crop' (cắt ảnh nguyên câu) hoặc 'extract_text' (trích xuất chữ + đáp án A/B/C/D)
  const handleAutoCropAllQuestions = async (cropMode: AutoCropMode = 'extract_text') => {
    if (
      !documentData ||
      (!documentData.rawFile &&
        !documentData.fileUrl &&
        !documentData.fileBase64 &&
        !documentData.extractedText &&
        (!documentData.pageImages || documentData.pageImages.length === 0))
    ) {
      setCropError('Chưa có tệp đề thi nào được nạp. Vui lòng tải lên tệp PDF, Word (.docx) hoặc ảnh đề thi trước!');
      return;
    }

    setIsAiCroppingAll(true);
    setActiveAiCropMode(cropMode);
    setCropError(null);
    setStatusMessage(
      cropMode === 'image_crop'
        ? 'Đang tự động cắt ảnh từng câu hỏi như ban đầu...'
        : 'Đang nhận diện đề bài, đáp án A/B/C/D và tách riêng hình minh họa...'
    );

    try {
      const safeExamDuration = Math.max(1, Number(examDuration) || 90);
      let croppedQuestions: Question[] = [];
      let detectedMeta: { title?: string; grade?: ExamGrade; durationMinutes?: number } = {};
      let usedVisualMethodLabel = '';
      let noticeMsg = '';
      let visualErrMsg = '';

      // 1. FILE WORD (.DOCX / .DOC): Cắt trực quan từng khối câu hỏi từ DOM Word + KaTeX
      if (documentData?.isWord) {
        const lowerName = (documentData.fileName || '').toLowerCase();
        const isDocxBinary =
          lowerName.endsWith('.docx') ||
          Boolean(documentData.fileBase64?.includes('openxmlformats-officedocument'));

        if (isDocxBinary && (documentData.rawFile || documentData.fileBase64)) {
          let docxBuffer: ArrayBuffer;
          if (documentData.rawFile) {
            docxBuffer = await documentData.rawFile.arrayBuffer();
          } else {
            const cleanB64 = documentData.fileBase64!.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
            const binary = atob(cleanB64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
              bytes[i] = binary.charCodeAt(i);
            }
            docxBuffer = bytes.buffer;
          }
          const { autoCropWordDocxToQuestions } = await import('../../lib/wordExamUtils');
          const wordResult = await autoCropWordDocxToQuestions(docxBuffer, {
            onProgress: (msg) => setStatusMessage(msg),
            cropMode,
          });
          croppedQuestions = wordResult.questions;
          detectedMeta = wordResult.metadata || {};
          if (croppedQuestions.length > 0) {
            usedVisualMethodLabel = 'Word cấu trúc & công thức KaTeX';
          }
        }

        // Nếu là file .doc cũ hoặc Word thuần ảnh không đọc được khối DOM -> chuyển sang ảnh trang + AI Vision / khe trắng
        if (croppedQuestions.length === 0 && documentData.pageImages && documentData.pageImages.length > 0) {
          const imgRes = await autoCropImagePages(documentData.pageImages, {
            onProgress: (msg) => setStatusMessage(msg),
            initialExtractedText: documentData.extractedText,
            cropMode,
            aiProvider,
            userId: currentUserId,
          });
          croppedQuestions = imgRes.questions;
          detectedMeta = imgRes.metadata || {};
          noticeMsg = imgRes.noticeMessage || '';
          if (croppedQuestions.length > 0) {
            usedVisualMethodLabel =
              imgRes.methodUsed === 'local_layout'
                ? 'Phân tích khe trắng cục bộ'
                : aiProvider === 'liki'
                ? 'AI LIKI Vision phân trang Word'
                : 'AI Vision phân trang Word';
          } else if (imgRes.errorMessage) {
            visualErrMsg = imgRes.errorMessage;
          }
        }
      }
      // 2. FILE PDF: Hệ thống AI hợp nhất (AI LIKI/Gemini Vision + Neo tọa độ PDF + khe trắng pixel, tự lùi tọa độ/khe trắng)
      else if (documentData?.isPdf && (documentData.rawFile || documentData.fileUrl || documentData.fileBase64)) {
        const pdfSource = documentData.rawFile || documentData.fileUrl || documentData.fileBase64!;
        const pdfRes = await autoCropPdfDocument(pdfSource, {
          onProgress: (msg) => setStatusMessage(msg),
          cropMode,
          aiProvider,
          userId: currentUserId,
        });
        croppedQuestions = pdfRes.questions;
        detectedMeta = pdfRes.metadata || {};
        noticeMsg = pdfRes.noticeMessage || '';
        if (croppedQuestions.length > 0) {
          const aiTag = aiProvider === 'liki' ? 'AI LIKI Vision' : 'AI Vision';
          usedVisualMethodLabel =
            pdfRes.methodUsed === 'gemini_vision'
              ? `${aiTag} (PDF Scan)`
              : pdfRes.methodUsed === 'hybrid'
              ? `${aiTag} + Neo tọa độ PDF lai`
              : pdfRes.methodUsed === 'local_layout'
              ? 'Phân tích bố cục khe trắng (PDF Scan)'
              : 'Định vị tọa độ PDF & khe trắng';
        } else if (pdfRes.errorMessage) {
          visualErrMsg = pdfRes.errorMessage;
        }
      }
      // 3. FILE ẢNH ĐỀ THI HOẶC TÀI LIỆU ĐÃ PHÂN TRANG ẢNH
      else if (
        (documentData?.pageImages && documentData.pageImages.length > 0) ||
        (!documentData?.isPdf && !documentData?.isWord && (documentData?.fileUrl || documentData?.fileBase64))
      ) {
        const imgs =
          documentData.pageImages && documentData.pageImages.length > 0
            ? documentData.pageImages
            : [documentData.fileUrl || documentData.fileBase64!];
        const imgRes = await autoCropImagePages(imgs, {
          onProgress: (msg) => setStatusMessage(msg),
          initialExtractedText: documentData.extractedText,
          cropMode,
          aiProvider,
          userId: currentUserId,
        });
        croppedQuestions = imgRes.questions;
        detectedMeta = imgRes.metadata || {};
        noticeMsg = imgRes.noticeMessage || '';
        if (croppedQuestions.length > 0) {
          usedVisualMethodLabel =
            imgRes.methodUsed === 'local_layout' ? 'Phân tích khe trắng cục bộ' : 'AI Vision cắt ảnh trực quan';
        } else if (imgRes.errorMessage) {
          visualErrMsg = imgRes.errorMessage;
        }
      }

      if (croppedQuestions.length > 0) {
        setQuestions(croppedQuestions);
        if (detectedMeta.title && !initialTitle) setExamTitle(detectedMeta.title);
        if (detectedMeta.durationMinutes) setExamDuration(detectedMeta.durationMinutes);
        if (detectedMeta.grade) setExamGrade(detectedMeta.grade);
        setActiveQuestionId(croppedQuestions[0].id);

        const p1 = croppedQuestions.filter((q) => q.part === 'part_1_mcq').length;
        const p2 = croppedQuestions.filter((q) => q.part === 'part_2_true_false').length;
        const p3 = croppedQuestions.filter((q) => q.part === 'part_3_short_answer').length;
        const p4 = croppedQuestions.filter((q) => q.part === 'part_4_essay').length;
        const p4Label = p4 > 0 ? `, ${p4} Tự luận` : '';
        const withImg = croppedQuestions.filter((q) => Boolean(q.pdfAttachmentUrl || q.imageAttachment)).length;
        if (cropMode === 'image_crop') {
          setStatusMessage(
            noticeMsg ||
              `Đã cắt ảnh ${croppedQuestions.length} câu hỏi (${p1} MCQ, ${p2} Đúng/Sai, ${p3} Trả lời ngắn${p4Label}) bằng ${usedVisualMethodLabel}!`
          );
        } else {
          const imgNote =
            withImg > 0
              ? `, tách riêng ${withImg} hình minh họa`
              : ', toàn bộ ở dạng chữ & công thức';
          setStatusMessage(
            noticeMsg ||
              `Đã trích xuất ${croppedQuestions.length} câu hỏi (${p1} MCQ, ${p2} Đúng/Sai, ${p3} Trả lời ngắn${p4Label}${imgNote}) bằng ${usedVisualMethodLabel}!`
          );
        }
        return;
      }

      if (visualErrMsg) {
        setStatusMessage(null);
        setCropError(visualErrMsg);
        return;
      }

      // 4. DỰ PHÒNG CHO MÃ NGUỒN LATEX / VĂN BẢN THUẦN (KHÔNG CÓ TRANG ẢNH/PDF)
      let parsed: any = null;
      let serverErrMsg = '';
      if (documentData?.fileBase64 || documentData?.extractedText) {
        try {
          const resp = await fetch('/api/gemini/parse-pdf', {
            method: 'POST',
            headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              pdfBase64: documentData?.isPdf ? documentData.fileBase64 : undefined,
              wordText: documentData?.isWord ? documentData.extractedText : undefined,
              wordBase64: documentData?.isWord ? documentData.fileBase64 : undefined,
              latexText: !documentData?.isPdf && !documentData?.isWord ? documentData.extractedText : undefined,
              grade: examGrade,
              durationMinutes: safeExamDuration,
              examTitle: examTitle,
              aiProvider,
              userId: currentUserId,
            }),
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data.success && data.parsedExam && Array.isArray(data.parsedExam.questions) && data.parsedExam.questions.length > 0) {
              parsed = data.parsedExam;
            } else if (data?.error) {
              serverErrMsg = String(data.error);
            }
          } else {
            const errData = await resp.json().catch(() => null);
            serverErrMsg = errData?.error || `Máy chủ AI trả về lỗi (HTTP ${resp.status}).`;
          }
        } catch (serverErr: any) {
          console.warn('[QuestionCropStudio] Lỗi gọi Gemini parse-pdf:', serverErr);
          serverErrMsg = serverErr?.message || '';
        }
      }

      if (!parsed || !parsed.questions || parsed.questions.length === 0) {
        const textToParse = documentData?.extractedText || '';
        if (textToParse.trim().length > 15) {
          const cleaned = cleanPdfNoiseAndOcr(textToParse);
          parsed = parseExamFromLatexOrText(cleaned.cleanedText || textToParse, examGrade, safeExamDuration, examTitle);
        }
      }

      if (parsed && parsed.questions && parsed.questions.length > 0) {
        setQuestions(parsed.questions);
        if (parsed.metadata?.title) setExamTitle(parsed.metadata.title);
        if (parsed.metadata?.durationMinutes) setExamDuration(parsed.metadata.durationMinutes);
        if (parsed.metadata?.grade) setExamGrade(parsed.metadata.grade);
        setActiveQuestionId(parsed.questions[0].id);
        setStatusMessage(`Đã tự động bóc tách thành công ${parsed.questions.length} câu hỏi vào đề thi!`);
      } else if (serverErrMsg) {
        setStatusMessage(null);
        setCropError(serverErrMsg);
      } else {
        setStatusMessage(
          'Chưa nhận diện được cấu trúc câu hỏi tự động trên tệp này. Thầy/Cô vui lòng kéo chuột khoanh vùng cắt trực tiếp từng câu!'
        );
      }
    } catch (err: any) {
      console.warn('Lỗi auto crop:', err);
      setStatusMessage(null);
      setCropError(err?.message || 'Có lỗi khi tự động cắt đề. Thầy/Cô có thể khoanh chuột cắt thủ công từng câu.');
    } finally {
      setIsAiCroppingAll(false);
      setActiveAiCropMode(null);
    }
  };

  // Cập nhật thông tin câu hỏi đang chỉnh sửa
  const handleUpdateQuestion = (qId: string, updates: Partial<Question>) => {
    setQuestions((prev) => prev.map((q) => (q.id === qId ? ({ ...q, ...updates } as Question) : q)));
  };

  // Chuyển đổi loại câu hỏi đơn lẻ (Trắc nghiệm <-> Đúng/Sai <-> Trả lời ngắn)
  const handleChangeQuestionPart = (qId: string, targetPart: ExamPartType) => {
    const targetQ = questions.find((item) => item.id === qId);
    if (!targetQ || targetQ.part === targetPart) return;

    setQuestions((prev) => prev.map((q) => (q.id === qId ? convertQuestionPart(q, targetPart) : q)));
    setActiveQuestionId(qId);
    if (filterPart !== 'all' && filterPart !== targetPart) {
      setFilterPart('all');
    }
    setCropError(null);
    setStatusMessage(`Đã chuyển Câu ${targetQ.questionNumber || ''} sang ${getExamPartShortLabel(targetPart)}!`);
  };

  // Chuyển đổi hàng loạt theo khoảng số thứ tự câu (VD: Câu 13 -> 16 sang Đ/S, Câu 17 -> 22 sang TLN)
  const handleBulkConvertQuestionsPart = (targetPart: ExamPartType) => {
    if (questions.length === 0) return;
    const minPos = Math.max(1, Math.min(bulkConvertFrom || 1, bulkConvertTo || questions.length));
    const maxPos = Math.min(questions.length, Math.max(bulkConvertFrom || 1, bulkConvertTo || questions.length));

    let convertedCount = 0;
    setQuestions((prev) =>
      prev.map((q, idx) => {
        const displayNum = idx + 1;
        if (displayNum >= minPos && displayNum <= maxPos) {
          if (q.part !== targetPart) {
            convertedCount += 1;
          }
          return convertQuestionPart(q, targetPart);
        }
        return q;
      })
    );

    if (filterPart !== 'all' && filterPart !== targetPart) {
      setFilterPart('all');
    }
    setCropError(null);
    setStatusMessage(
      convertedCount > 0
        ? `Đã chuyển ${convertedCount} câu (từ Câu ${minPos} đến Câu ${maxPos}) sang ${getExamPartShortLabel(targetPart)}!`
        : `Các câu từ Câu ${minPos} đến Câu ${maxPos} hiện đã thuộc ${getExamPartShortLabel(targetPart)}.`
    );
  };

  useEffect(() => {
    if (questions.length > 0) {
      setBulkConvertFrom((prev) => Math.max(1, Math.min(prev || 1, questions.length)));
      setBulkConvertTo(questions.length);
    } else {
      setBulkConvertFrom(1);
      setBulkConvertTo(1);
    }
  }, [questions.length]);

  // Xóa câu hỏi khỏi đề
  const handleDeleteQuestion = (qId: string) => {
    setQuestions((prev) => {
      const filtered = prev.filter((q) => q.id !== qId);
      return filtered.map((q, idx) => ({ ...q, questionNumber: idx + 1 } as Question));
    });
    if (activeQuestionId === qId) {
      setActiveQuestionId(null);
    }
  };

  // Đổi thứ tự câu hỏi lên/xuống
  const handleMoveQuestion = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= questions.length) return;
    const copy = [...questions];
    const temp = copy[index];
    copy[index] = copy[targetIndex];
    copy[targetIndex] = temp;
    const reindexed = copy.map((q, i) => ({ ...q, questionNumber: i + 1 } as Question));
    setQuestions(reindexed);
  };

  // Tính tổng điểm đề thi
  const totalPoints = questions.reduce((sum, q) => sum + (q.points || 0), 0);

  // Thống kê số lượng câu từng phần
  const p1Count = questions.filter((q) => q.part === 'part_1_mcq').length;
  const p2Count = questions.filter((q) => q.part === 'part_2_true_false').length;
  const p3Count = questions.filter((q) => q.part === 'part_3_short_answer').length;
  const p4Count = questions.filter((q) => q.part === 'part_4_essay').length;

  // Lọc câu hỏi theo tab
  const filteredQuestions = questions.filter((q) => {
    if (filterPart === 'all') return true;
    return q.part === filterPart;
  });

  const activeQuestion = questions.find((q) => q.id === activeQuestionId);

  // Mở hộp thoại Nhận Đáp Án (có thể tự động quét từ vùng đang khoanh trên bàn cắt)
  const handleOpenAnswerKeyModal = (preferredTab?: 'paste' | 'document' | 'crop_box' | 'upload_file', autoRunCrop = false) => {
    const cropped = getCroppedDataUrl();
    if (cropped) {
      setAnswerKeyCropPreviewUrl(cropped);
    }
    const nextTab = preferredTab || (cropped ? 'crop_box' : documentData ? 'document' : 'paste');
    setAnswerKeySourceTab(nextTab);
    setAnswerKeyError(null);
    setAnswerKeyProgressMsg(null);
    setIsAnswerKeyModalOpen(true);

    if (autoRunCrop && cropped) {
      void handleRunAiExtractFromCrop(cropped);
    }
  };

  const handleParseAnswerTextQuick = () => {
    setAnswerKeyError(null);
    setAnswerKeyNote(null);
    const trimmed = answerKeyRawText.trim();
    if (!trimmed) {
      setAnswerKeyError('Vui lòng dán bảng đáp án hoặc chuỗi đáp án vào ô văn bản.');
      return;
    }
    const parsed = parseAnswerKeysLocally(trimmed, true);
    if (parsed.entries.length === 0) {
      setAnswerKeyError('Không nhận diện được định dạng chuẩn bằng tách nhanh. Thầy/Cô hãy bấm "AI Đọc Thông Minh" để AI tự phân tích.');
      return;
    }
    setRecognizedEntries(parsed.entries);
    setAnswerKeyNote(`Đã tách nhanh ${parsed.entries.length} đáp án từ văn bản dán.`);
  };

  const handleParseAnswerTextWithAi = async () => {
    setAnswerKeyError(null);
    setAnswerKeyNote(null);
    const trimmed = answerKeyRawText.trim();
    if (!trimmed) {
      setAnswerKeyError('Vui lòng dán bảng đáp án hoặc lời giải vào ô văn bản.');
      return;
    }
    setIsScanningAnswerKeys(true);
    setAnswerKeyProgressMsg('AI đang phân tích văn bản đáp án...');
    try {
      const res = await extractAnswerKeysWithAi({
        rawText: trimmed,
        questions,
        aiProvider,
        userId: currentUserId,
      });
      if (res.entries.length === 0) {
        setAnswerKeyError('AI không tìm thấy đáp án nào trong đoạn văn bản đã nhập.');
        return;
      }
      setRecognizedEntries(res.entries);
      setAnswerKeyNote(res.detectedFormatNote || `AI đã nhận diện ${res.entries.length} đáp án từ văn bản.`);
    } catch (err: any) {
      setAnswerKeyError(err?.message || 'Lỗi khi AI đọc văn bản đáp án.');
    } finally {
      setIsScanningAnswerKeys(false);
      setAnswerKeyProgressMsg(null);
    }
  };

  const handleScanAnswerKeysFromCurrentDocument = async () => {
    if (!documentData) {
      setAnswerKeyError('Chưa có tệp đề thi đang mở để quét bảng đáp án.');
      return;
    }
    setAnswerKeyError(null);
    setAnswerKeyNote(null);
    setIsScanningAnswerKeys(true);
    setAnswerKeyProgressMsg('Đang quét bảng đáp án từ tài liệu đang mở...');
    try {
      const res = await extractAnswerKeysFromLoadedDocument(
        documentData,
        questions,
        (msg) => {
          setAnswerKeyProgressMsg(msg);
        },
        { aiProvider, userId: currentUserId }
      );
      if (res.entries.length === 0) {
        setAnswerKeyError('Không tìm thấy bảng đáp án trong tài liệu đang mở. Nếu bảng đáp án nằm ở file khác, Thầy/Cô hãy tải ở mục "Tải File Đáp Án Riêng".');
        return;
      }
      setRecognizedEntries(res.entries);
      setAnswerKeyNote(res.detectedFormatNote || `Đã nhận diện ${res.entries.length} đáp án từ tệp đang mở.`);
    } catch (err: any) {
      setAnswerKeyError(err?.message || 'Lỗi khi quét bảng đáp án từ tệp đang mở.');
    } finally {
      setIsScanningAnswerKeys(false);
      setAnswerKeyProgressMsg(null);
    }
  };

  const handleRunAiExtractFromCrop = async (overrideImageUrl?: string) => {
    const targetImg = overrideImageUrl || answerKeyCropPreviewUrl || getCroppedDataUrl();
    if (!targetImg) {
      setAnswerKeyError('Chưa có vùng bảng đáp án được khoanh trên bàn cắt. Hãy khoanh chọn vùng bảng đáp án trên trang tài liệu trước.');
      return;
    }
    setAnswerKeyCropPreviewUrl(targetImg);
    setAnswerKeyError(null);
    setAnswerKeyNote(null);
    setIsScanningAnswerKeys(true);
    setAnswerKeyProgressMsg('AI Vision đang đọc bảng đáp án từ vùng vừa khoanh...');
    try {
      const res = await extractAnswerKeysWithAi({
        imagesBase64: [targetImg],
        questions,
        aiProvider,
        userId: currentUserId,
      });
      if (res.entries.length === 0) {
        setAnswerKeyError('AI không đọc được đáp án từ ảnh vùng khoanh. Thầy/Cô hãy phóng to (Zoom) và khoanh rõ nét bảng đáp án hơn.');
        return;
      }
      setRecognizedEntries(res.entries);
      setAnswerKeyNote(res.detectedFormatNote || `AI Vision đã đọc ${res.entries.length} đáp án từ vùng khoanh.`);
    } catch (err: any) {
      setAnswerKeyError(err?.message || 'Lỗi khi AI Vision đọc vùng khoanh.');
    } finally {
      setIsScanningAnswerKeys(false);
      setAnswerKeyProgressMsg(null);
    }
  };

  const handleUploadAnswerKeyFile = async (file: File) => {
    setAnswerKeyError(null);
    setAnswerKeyNote(null);
    setIsScanningAnswerKeys(true);
    setAnswerKeyProgressMsg(`Đang xử lý tệp đáp án "${file.name}"...`);
    try {
      const res = await extractAnswerKeysFromUploadedFile(
        file,
        questions,
        (msg) => {
          setAnswerKeyProgressMsg(msg);
        },
        { aiProvider, userId: currentUserId }
      );
      if (res.entries.length === 0) {
        setAnswerKeyError(`Không tìm thấy bảng đáp án trong tệp "${file.name}".`);
        return;
      }
      setRecognizedEntries(res.entries);
      setAnswerKeyNote(res.detectedFormatNote || `Đã nhận diện ${res.entries.length} đáp án từ tệp "${file.name}".`);
    } catch (err: any) {
      setAnswerKeyError(err?.message || 'Không thể đọc tệp đáp án vừa tải lên.');
    } finally {
      setIsScanningAnswerKeys(false);
      setAnswerKeyProgressMsg(null);
    }
  };

  const handleUpdateRecognizedEntry = (index: number, patch: Partial<RecognizedAnswerEntry>) => {
    setRecognizedEntries((prev) => prev.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  };

  const handleRemoveRecognizedEntry = (index: number) => {
    setRecognizedEntries((prev) => prev.filter((_, i) => i !== index));
  };

  const handleApplyRecognizedAnswerKeys = () => {
    if (recognizedEntries.length === 0) return;
    if (questions.length === 0) {
      setAnswerKeyError('Đề thi hiện chưa có câu hỏi nào. Hãy cắt hoặc trích xuất câu hỏi trước rồi áp dụng đáp án.');
      return;
    }

    const summary = applyAnswerKeysToQuestions(questions, recognizedEntries);
    if (summary.matchedCount === 0) {
      setAnswerKeyError('Chưa khớp được câu hỏi nào (hãy kiểm tra lại loại câu hỏi Phần I / Phần II / Phần III ở cột bên phải đã đúng chưa).');
      return;
    }

    setQuestions(summary.updatedQuestions);
    setCropBox(null);
    setIsAnswerKeyModalOpen(false);
    setCropError(null);
    setStatusMessage(
      `Đã nhận và áp dụng đáp án cho ${summary.matchedCount}/${questions.length} câu (Phần I: ${summary.matchedByPart.part1}, Phần II: ${summary.matchedByPart.part2}, Phần III: ${summary.matchedByPart.part3}).`
    );
  };

  const answerPreviewMatchStats = applyAnswerKeysToQuestions(questions, recognizedEntries);

  // Xuất bản đề thi trực tiếp (chờ đồng bộ toàn bộ ảnh cắt lên đám mây)
  const handlePublishDirectly = async () => {
    setCropError(null);
    if (questions.length === 0) {
      setCropError('Vui lòng cắt ít nhất 1 câu hỏi vào đề thi trước khi xuất bản!');
      return;
    }

    const safeDuration = Math.max(1, Number(examDuration) || 90);
    const newExam: Exam = {
      id: `exam_crop_${Date.now()}`,
      title: examTitle.trim() || 'Đề Thi Biên Soạn Từ Phòng Cắt Câu',
      grade: examGrade,
      year: new Date().getFullYear(),
      durationMinutes: safeDuration,
      totalPoints: Number(totalPoints.toFixed(2)),
      status: 'approved',
      createdBy: currentUserName || 'Giáo viên',
      teacherId: currentUserId || undefined,
      createdById: currentUserId || undefined,
      createdByEmail: currentUserEmail || undefined,
      createdAt: new Date().toISOString(),
      questions,
      distributionType: 'repository',
      targetClassIds: undefined,
      allowViewAnswersAfterSubmit: true,
      scoreVisibility,
      questionDisplayMode,
      enableScreenMonitoring,
      maxInfractions,
    };

    setIsPublishingExam(true);
    setStatusMessage('Đang lưu đề thi vào Kho Đề Thi...');
    try {
      const ok = await onPublishExam(newExam);
      if (ok === false) {
        setCropError('Không thể lưu đề thi lên máy chủ. Vui lòng kiểm tra kết nối và thử lại!');
      }
    } finally {
      setIsPublishingExam(false);
    }
  };

  // Chuyển sang trình soạn thảo chi tiết
  const handleTransfer = () => {
    onTransferToManualEditor(questions, {
      title: examTitle,
      grade: examGrade,
      duration: Math.max(1, Number(examDuration) || 90),
    });
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-5 pb-16">
      {/* ========================================================= */}
      {/* TOP HEADER & THANH ĐIỀU KHIỂN PHÒNG CẮT CÂU */}
      {/* ========================================================= */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-3 py-1 rounded-full bg-indigo-100 text-indigo-800 text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
                <Scissors size={14} className="text-indigo-600" />
                <span>Bàn Cắt Trực Quan</span>
              </span>
              {documentData && (
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-mono font-bold">
                  {documentData.fileName} ({documentData.fileSize})
                </span>
              )}
            </div>
            <h1 className="text-2xl font-black text-slate-900 mt-1">
              Khu Vực Cắt Câu Hỏi & Đáp Án Từ Đề Thi
            </h1>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full md:w-auto">
            {onUploadFile && (
              <>
                <input
                  ref={directUploadInputRef}
                  type="file"
                  accept=".pdf,.docx,.doc,.tex,.txt,.latex,.ltx,text/plain,text/x-tex,application/x-tex,application/x-latex,image/*,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      onUploadFile(e.target.files[0]);
                      e.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={isUploadingDocument}
                  onClick={() => directUploadInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isUploadingDocument ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={14} />}
                  <span>{isUploadingDocument ? 'Đang Nạp File...' : 'Tải PDF / Word / LaTeX'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onBackToUpload}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>Quay Lại</span>
            </button>

            <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200 flex-wrap">
              <div
                className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-0.5 text-[10px] font-extrabold mr-0.5"
                title="Chọn bộ não AI thực hiện cắt & trích xuất"
              >
                {(
                  [
                    { id: 'liki', label: 'AI LIKI' },
                    { id: 'auto', label: 'Tự động' },
                    { id: 'gemini', label: 'Gemini' },
                  ] as const
                ).map((eng) => (
                  <button
                    key={eng.id}
                    type="button"
                    onClick={() => setAiProvider(eng.id)}
                    className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                      aiProvider === eng.id
                        ? eng.id === 'liki'
                          ? 'bg-cyan-600 text-white shadow-2xs'
                          : 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {eng.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => handleAutoCropAllQuestions('image_crop')}
                disabled={isAiCroppingAll}
                title="Cắt ảnh từng câu hỏi nguyên bản giống như ban đầu"
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200/80 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shadow-2xs"
              >
                {isAiCroppingAll && activeAiCropMode === 'image_crop' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Scissors size={14} />
                )}
                <span>{isAiCroppingAll && activeAiCropMode === 'image_crop' ? 'Đang Cắt Ảnh...' : 'AI Cắt Câu Hỏi'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleAutoCropAllQuestions('extract_text')}
                disabled={isAiCroppingAll}
                title="Nhận diện nội dung câu hỏi, đáp án A/B/C/D, mệnh đề a/b/c/d và chỉ cắt riêng hình minh họa"
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
              >
                <Sparkles size={14} className={isAiCroppingAll && activeAiCropMode === 'extract_text' ? 'animate-spin' : ''} />
                <span>{isAiCroppingAll && activeAiCropMode === 'extract_text' ? 'Đang Trích Xuất...' : 'AI Cắt Trích Xuất'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleOpenAnswerKeyModal()}
              title="Nhận diện đáp án hàng loạt từ bảng đáp án, vùng khoanh, file đáp án riêng hoặc văn bản"
              className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <KeyRound size={14} className="text-emerald-600" />
              <span>AI Nhận Đáp Án</span>
            </button>

            <button
              type="button"
              onClick={handleTransfer}
              className="px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Sliders size={14} />
              <span>Sang Soạn Thảo Chi Tiết</span>
            </button>

            <button
              type="button"
              onClick={handlePublishDirectly}
              disabled={questions.length === 0 || isPublishingExam}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black shadow-md shadow-emerald-600/20 flex items-center gap-1.5 transition-all cursor-pointer"
            >
              {isPublishingExam ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
              <span>{isPublishingExam ? 'Đang Lưu Vào Kho...' : `Lưu Vào Kho Đề (${questions.length} câu)`}</span>
            </button>
          </div>
        </div>

        {/* Thông báo trạng thái nhanh */}
        {statusMessage && (
          <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-bold flex items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-indigo-600 shrink-0" />
              <span>{statusMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-indigo-600 hover:text-indigo-900"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {cropError && (
          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center justify-between gap-2 animate-in fade-in">
            <span>{cropError}</span>
            <button
              type="button"
              onClick={() => setCropError(null)}
              className="text-rose-600 hover:text-rose-900"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* THANH CẤU HÌNH THÔNG SỐ ĐỀ THI & GIAO LỚP */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs pt-1">
          <div className="sm:col-span-5 space-y-1">
            <label className="font-bold text-slate-700">Tên Đề Thi *</label>
            <input
              type="text"
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 font-semibold focus:border-indigo-600 focus:outline-none"
              placeholder="Nhập tên đề thi hiển thị..."
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label className="font-bold text-slate-700">Kho Đề / Khối *</label>
            <select
              value={examGrade}
              onChange={(e) => setExamGrade(parseExamGradeInput(e.target.value))}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 font-bold focus:border-indigo-600 focus:outline-none bg-white cursor-pointer"
            >
              <option value={10}>Lớp 10</option>
              <option value={11}>Lớp 11</option>
              <option value={12}>Lớp 12</option>
              <option value="tong_hop">Kho đề tổng hợp</option>
            </select>
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label className="font-bold text-slate-700">Thời Gian (phút) *</label>
            <div className="relative">
              <input
                type="number"
                min={1}
                max={600}
                value={examDuration > 0 ? examDuration : ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '') {
                    setExamDuration(0);
                    return;
                  }
                  const num = Math.min(600, Math.max(0, parseInt(val, 10) || 0));
                  setExamDuration(num);
                }}
                onBlur={() => {
                  if (!examDuration || examDuration < 1) {
                    setExamDuration(90);
                  }
                }}
                placeholder="VD: 45, 90..."
                className="w-full h-9 pl-3 pr-11 rounded-xl border border-slate-300 font-bold bg-white focus:border-indigo-600 focus:outline-none"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 pointer-events-none">
                phút
              </span>
            </div>
          </div>

          <div className="sm:col-span-3 space-y-1">
            <label className="font-bold text-slate-700">Nơi Lưu Trữ</label>
            <div className="h-9 px-3 rounded-xl border border-indigo-200 bg-indigo-50/70 text-indigo-900 font-bold flex items-center text-[11px]">
              Kho Đề Thi (Giao lớp sau)
            </div>
          </div>
        </div>

        {/* Chế độ cho biết điểm sau khi nộp bài */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100">
          <span className="font-bold text-slate-700">Hiển thị điểm khi học sinh nộp bài xong:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { mode: 'immediate', label: 'Biết điểm ngay' },
                { mode: 'after_close', label: 'Biết điểm sau' },
                { mode: 'hidden', label: 'Không cho biết điểm' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.mode}
                type="button"
                onClick={() => setScoreVisibility(opt.mode)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                  scoreVisibility === opt.mode
                    ? opt.mode === 'hidden'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                      : opt.mode === 'after_close'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Kiểu hiển thị câu hỏi khi học sinh làm bài */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100">
          <span className="font-bold text-slate-700">Cách hiển thị đề khi học sinh làm bài:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { mode: 'all', label: 'Hiện toàn bộ đề' },
                { mode: 'one_by_one', label: 'Hiện từng câu một (kiểu phòng Live)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.mode}
                type="button"
                onClick={() => setQuestionDisplayMode(opt.mode)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                  questionDisplayMode === opt.mode
                    ? opt.mode === 'one_by_one'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* KHÔNG GIAN LÀM VIỆC CHÍNH: 2 CỘT (CẮT TÀI LIỆU | DANH SÁCH CÂU HỎI) */}
      {/* ========================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ========================================================= */}
        {/* CỘT TRÁI: BÀN CẮT TÀI LIỆU VỚI CON TRỎ BẮN TỌA ĐỘ */}
        {/* ========================================================= */}
        <div className={`${isExpandedView ? 'lg:col-span-12' : 'lg:col-span-6'} space-y-4 transition-all`}>
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4 shadow-xs">
            {/* Thanh công cụ Bàn Cắt */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Crosshair size={18} className="text-indigo-600" />
                <h3 className="font-extrabold text-sm text-slate-900">Bàn Cắt Laser Trực Quan</h3>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold">
                  {mousePos ? `X: ${Math.round(mousePos.x)} | Y: ${Math.round(mousePos.y)}` : 'Sẵn sàng'}
                </span>
              </div>

              {/* Chuyển trang tài liệu (PDF hoặc Word đã phân trang) */}
              {(documentData?.isPdf || (documentData?.pageImages && documentData.pageImages.length > 0)) && totalPages > 1 && (
                <div className="flex items-center gap-1.5 bg-indigo-50 border border-indigo-200 p-1 rounded-xl text-xs font-bold text-indigo-950">
                  <button
                    type="button"
                    disabled={currentPage <= 1 || isRenderingPdf}
                    onClick={() => {
                      setCurrentPage((p) => Math.max(1, p - 1));
                      setCropBox(null);
                    }}
                    className="p-1 rounded-lg hover:bg-indigo-100 disabled:opacity-40 transition-colors cursor-pointer"
                    title="Trang trước"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <span className="px-1 text-[11px] font-mono">
                    Trang {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages || isRenderingPdf}
                    onClick={() => {
                      setCurrentPage((p) => Math.min(totalPages, p + 1));
                      setCropBox(null);
                    }}
                    className="p-1 rounded-lg hover:bg-indigo-100 disabled:opacity-40 transition-colors cursor-pointer"
                    title="Trang sau"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              )}

              {/* Chuyển đổi giữa Xem PDF gốc và Bàn Cắt Khung */}
              {documentData?.isPdf && (documentData?.fileUrl || documentData?.fileBase64) && (
                <div className="flex bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setViewMode('canvas')}
                    className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                      viewMode === 'canvas' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Scissors size={13} />
                    <span>Bàn Cắt Khung</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('pdf_document')}
                    className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                      viewMode === 'pdf_document' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText size={13} />
                    <span>File PDF Gốc</span>
                  </button>
                </div>
              )}

              {/* Các công cụ zoom, phóng to bàn cắt và xoay */}
              {viewMode === 'canvas' && (
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-bold text-slate-600 flex-wrap">
                  <button
                    type="button"
                    onClick={() => updateZoom((z) => z - 0.25)}
                    className="p-1.5 rounded-lg hover:bg-white transition-colors cursor-pointer"
                    title="Thu nhỏ (-25%)"
                  >
                    <ZoomOut size={14} />
                  </button>
                  <select
                    value={String(Math.round(zoomLevel * 100))}
                    onChange={(e) => updateZoom(Number(e.target.value) / 100)}
                    className="px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-mono font-bold text-slate-800 cursor-pointer focus:outline-none"
                    title="Chọn mức thu phóng đề"
                  >
                    {[50, 75, 100, 125, 150, 175, 200, 250, 300, 350].map((pct) => (
                      <option key={pct} value={String(pct)}>
                        {pct}%
                      </option>
                    ))}
                    {![50, 75, 100, 125, 150, 175, 200, 250, 300, 350].includes(Math.round(zoomLevel * 100)) && (
                      <option value={String(Math.round(zoomLevel * 100))}>
                        {Math.round(zoomLevel * 100)}%
                      </option>
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => updateZoom((z) => z + 0.25)}
                    className="p-1.5 rounded-lg hover:bg-white transition-colors cursor-pointer"
                    title="Phóng to (+25%)"
                  >
                    <ZoomIn size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateZoom(1)}
                    className={`px-2 py-1 rounded-lg text-[11px] transition-colors cursor-pointer ${
                      Math.round(zoomLevel * 100) === 100 ? 'bg-white text-indigo-700 shadow-2xs' : 'hover:bg-white'
                    }`}
                    title="Khớp vừa khung (100%)"
                  >
                    100%
                  </button>
                  <button
                    type="button"
                    onClick={() => updateZoom(2)}
                    className={`px-2 py-1 rounded-lg text-[11px] transition-colors cursor-pointer ${
                      Math.round(zoomLevel * 100) === 200 ? 'bg-white text-indigo-700 shadow-2xs' : 'hover:bg-white'
                    }`}
                    title="Phóng to 200% để cắt chi tiết"
                  >
                    200%
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRotationAngle((r) => (r + 90) % 360);
                      setCropBox(null);
                    }}
                    className="p-1.5 rounded-lg hover:bg-white transition-colors cursor-pointer"
                    title="Xoay 90 độ"
                  >
                    <RotateCw size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsExpandedView((v) => !v)}
                    className={`px-2 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-[11px] ${
                      isExpandedView ? 'bg-indigo-600 text-white shadow-xs' : 'hover:bg-white text-indigo-700'
                    }`}
                    title={isExpandedView ? 'Thu gọn bàn cắt về 2 cột' : 'Mở rộng bàn cắt toàn chiều ngang'}
                  >
                    {isExpandedView ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                    <span>{isExpandedView ? 'Thu gọn' : 'Mở rộng'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* VÙNG HIỂN THỊ TÀI LIỆU & CON TRỎ BẮN TỌA ĐỘ TRỰC TIẾP */}
            {viewMode === 'pdf_document' && (documentData?.fileUrl || documentData?.fileBase64) ? (
              <div className={`relative rounded-2xl bg-slate-900 overflow-hidden border border-slate-800 min-h-[520px] ${isExpandedView ? 'h-[78vh]' : 'h-[680px]'} flex items-center justify-center`}>
                <object
                  data={documentData.fileUrl || documentData.fileBase64}
                  type="application/pdf"
                  className="w-full h-full rounded-2xl"
                  title="Tài liệu PDF đề thi"
                >
                  <iframe src={documentData.fileUrl || documentData.fileBase64} className="w-full h-full rounded-2xl" title="PDF Frame" />
                </object>
              </div>
            ) : (
              <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-900">
                <div
                  ref={viewportRef}
                  className={`relative min-h-[480px] ${isExpandedView ? 'max-h-[78vh]' : 'max-h-[680px]'} select-none overflow-auto p-4 pb-20`}
                >
                  {isRenderingPdf && (
                    <div className="absolute inset-0 bg-slate-950/70 z-30 flex flex-col items-center justify-center gap-2 text-white">
                      <Loader2 size={28} className="animate-spin text-indigo-400" />
                      <span className="text-xs font-bold">Đang tải và hiển thị Trang {currentPage}...</span>
                    </div>
                  )}

                  {pdfRenderError && (
                    <div className="p-3 mb-2 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs flex items-center justify-between gap-2 z-20 w-full max-w-md mx-auto">
                      <span>{pdfRenderError}</span>
                      <button
                        type="button"
                        onClick={() => setViewMode('pdf_document')}
                        className="px-2 py-1 rounded bg-amber-400 text-slate-900 font-bold text-[10px]"
                      >
                        Mở PDF Gốc
                      </button>
                    </div>
                  )}

                  <div
                    ref={containerRef}
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseLeave}
                    style={{
                      width: `${Math.round(zoomLevel * 100)}%`,
                      transition: isDrawingCrop ? 'none' : 'width 0.12s ease',
                    }}
                    className={`relative block mx-auto shadow-2xl rounded-lg overflow-hidden bg-white ${
                      hasRenderableDocument ? 'cursor-crosshair' : 'cursor-default'
                    }`}
                  >
                    {hasRenderableDocument ? (
                      <canvas
                        ref={pageCanvasRef}
                        className="w-full h-auto block pointer-events-none"
                      />
                    ) : (
                      // Khi chưa có file PDF / Word / Hình ảnh tải lên: Hiển thị hướng dẫn kéo thả & nút tải file ngay tại bàn cắt
                      <div className="w-full min-h-[520px] bg-slate-50 text-slate-800 p-8 flex flex-col items-center justify-center text-center space-y-4 border-2 border-dashed border-slate-300 rounded-lg">
                        <div className="w-16 h-16 rounded-3xl bg-indigo-100 text-indigo-600 flex items-center justify-center shadow-inner">
                          {isUploadingDocument ? <Loader2 size={32} className="animate-spin" /> : <UploadCloud size={32} />}
                        </div>
                        <div className="max-w-sm space-y-1">
                          <h4 className="font-extrabold text-sm text-slate-800">
                            {isUploadingDocument ? 'Đang chuyển đổi tài liệu để cắt câu hỏi...' : 'Chưa có tệp đề thi tải lên'}
                          </h4>
                          <p className="text-xs text-slate-500">
                            Hỗ trợ tệp PDF (.pdf), Word (.docx, .doc), hình ảnh đề thi hoặc mã nguồn LaTeX.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap justify-center">
                          {onUploadFile && (
                            <button
                              type="button"
                              disabled={isUploadingDocument}
                              onClick={() => directUploadInputRef.current?.click()}
                              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold transition-all shadow-md shadow-indigo-600/20 cursor-pointer flex items-center gap-1.5"
                            >
                              <UploadCloud size={15} />
                              <span>Chọn Tệp PDF / Word Lên Ngay</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={onBackToUpload}
                            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition-all cursor-pointer"
                          >
                            Về trang tải tệp
                          </button>
                        </div>
                      </div>
                    )}

                    {/* TIA LASER CON TRỎ CẮT BẮN TỌA ĐỘ TRỰC TIẾP TỪ ĐỀ (CROSSHAIR GUIDELINES) */}
                    {mousePos && (
                      <>
                        {/* Đường laser ngang */}
                        <div
                          className="absolute left-0 right-0 pointer-events-none z-20 border-t border-dashed border-red-500/70"
                          style={{ top: `${mousePos.y}px` }}
                        />
                        {/* Đường laser dọc */}
                        <div
                          className="absolute top-0 bottom-0 pointer-events-none z-20 border-l border-dashed border-red-500/70"
                          style={{ left: `${mousePos.x}px` }}
                        />
                        {/* Tâm ngắm (Reticle) */}
                        <div
                          className="absolute pointer-events-none z-30 transform -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
                          style={{ left: `${mousePos.x}px`, top: `${mousePos.y}px` }}
                        >
                          <div className="w-5 h-5 rounded-full border border-red-500 bg-red-500/10 flex items-center justify-center shadow-xs">
                            <div className="w-1 h-1 rounded-full bg-red-600" />
                          </div>
                          {/* Thẻ chỉ dẫn tọa độ bám sát con trỏ */}
                          <div className="absolute left-3.5 top-3.5 px-2 py-0.5 rounded-md bg-slate-900/90 text-white font-mono text-[9px] whitespace-nowrap shadow-lg border border-slate-700 pointer-events-none flex items-center gap-1">
                            <Target size={10} className="text-red-400" />
                            <span>
                              {Math.round(mousePos.x)}, {Math.round(mousePos.y)}
                              {isDrawingCrop && cropBox ? ` (${Math.round(cropBox.w)}×${Math.round(cropBox.h)})` : ''}
                            </span>
                          </div>
                        </div>
                      </>
                    )}

                    {/* KHUNG CẮT ĐANG KÉO (CROP BOUNDING BOX) VỚI ĐIỂM NEO */}
                    {cropBox && cropBox.w > 5 && cropBox.h > 5 && (
                      <div
                        style={{
                          left: cropBox.x,
                          top: cropBox.y,
                          width: cropBox.w,
                          height: cropBox.h,
                        }}
                        className="absolute border-2 border-dashed border-emerald-400 bg-emerald-500/20 pointer-events-none z-20 flex items-start justify-end p-1.5 shadow-lg"
                      >
                        {/* 4 Điểm neo góc định vị */}
                        <div className="absolute -top-1 -left-1 w-2.5 h-2.5 bg-emerald-500 border border-white rounded-xs shadow-xs" />
                        <div className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-500 border border-white rounded-xs shadow-xs" />
                        <div className="absolute -bottom-1 -left-1 w-2.5 h-2.5 bg-emerald-500 border border-white rounded-xs shadow-xs" />
                        <div className="absolute -bottom-1 -right-1 w-2.5 h-2.5 bg-emerald-500 border border-white rounded-xs shadow-xs" />

                        <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold shadow-md">
                          {Math.round(cropBox.w)} × {Math.round(cropBox.h)} px
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* THANH THAO TÁC NHANH NỔI NGAY TRÊN BÀN CẮT KHI VỪA KHOANH VÙNG */}
                {cropBox && cropBox.w >= 12 && cropBox.h >= 12 && !isDrawingCrop && (
                  <div className="absolute bottom-3 left-3 right-3 z-40 rounded-2xl bg-slate-950/95 backdrop-blur-md border border-slate-700/80 p-2.5 text-white shadow-2xl flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold border border-emerald-500/30">
                        {Math.round(cropBox.w)}×{Math.round(cropBox.h)}
                      </span>
                      <div className="flex items-center bg-slate-800 rounded-lg p-0.5 text-[10px] font-bold">
                        {(
                          [
                            { part: 'part_1_mcq', label: 'P1' },
                            { part: 'part_2_true_false', label: 'P2' },
                            { part: 'part_3_short_answer', label: 'P3' },
                            { part: 'part_4_essay', label: 'P4' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.part}
                            type="button"
                            onClick={() => setSelectedPartType(opt.part)}
                            className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                              selectedPartType === opt.part ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCropNewQuestion(selectedPartType)}
                        className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer shadow-sm"
                      >
                        <Plus size={13} />
                        <span>Cắt Thành Câu Mới</span>
                      </button>
                      <button
                        type="button"
                        disabled={isLikiExtractingCrop}
                        onClick={handleLikiExtractNewQuestion}
                        title="Dùng AI LIKI đọc ảnh vùng vừa khoanh, chuyển chữ/công thức sang LaTeX và giải sẵn đáp án"
                        className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer shadow-sm"
                      >
                        {isLikiExtractingCrop ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                        <span>{isLikiExtractingCrop ? 'LIKI đang trích...' : 'LIKI Trích & Giải'}</span>
                      </button>
                      {activeQuestion && (
                        <button
                          type="button"
                          onClick={handleUpdatePromptImageForActiveQuestion}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <ImageIcon size={12} />
                          <span>Gắn Đề Câu {activeQuestion.questionNumber}</span>
                        </button>
                      )}
                      {activeQuestion?.part === 'part_1_mcq' &&
                        (['A', 'B', 'C', 'D'] as const).map((k) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => handleCropOptionForActiveQuestion(k)}
                            className="px-2 py-1.5 rounded-lg bg-emerald-700/80 hover:bg-emerald-600 text-white text-[11px] font-extrabold cursor-pointer"
                            title={`Cắt làm phương án ${k} cho Câu ${activeQuestion.questionNumber}`}
                          >
                            {k}
                          </button>
                        ))}
                      {activeQuestion?.part === 'part_2_true_false' &&
                        (['a', 'b', 'c', 'd'] as const).map((sk) => (
                          <button
                            key={sk}
                            type="button"
                            onClick={() => handleCropItemForActiveQuestion(sk)}
                            className="px-2 py-1.5 rounded-lg bg-sky-700/80 hover:bg-sky-600 text-white text-[11px] font-extrabold cursor-pointer"
                            title={`Cắt làm ý ${sk}) cho Câu ${activeQuestion.questionNumber}`}
                          >
                            {sk})
                          </button>
                        ))}
                      {activeQuestion && (
                        <button
                          type="button"
                          onClick={handleCropOptionsBlockForActiveQuestion}
                          className="px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-[11px] font-bold cursor-pointer"
                        >
                          Khối ĐA
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenAnswerKeyModal('crop_box', true)}
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <KeyRound size={12} />
                        <span>Nhận Đáp Án</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCropBox(null)}
                        className="px-2 py-1.5 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        title="Hủy khung cắt (Esc)"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ========================================================= */}
            {/* BẢNG ĐIỀU KHIỂN CẮT PHÂN BIỆT: ĐỀ BÀI vs ĐÁP ÁN */}
            {/* ========================================================= */}
            <div className="p-4 rounded-3xl bg-slate-50 border border-slate-200 space-y-4">
              {/* Tab chuyển đổi mục tiêu: Cắt Đề Bài vs Cắt Đáp Án */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div className="flex bg-slate-200 p-1 rounded-2xl text-xs font-bold w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setCuttingTargetMode('question_prompt')}
                    className={`flex-1 sm:flex-none px-4 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      cuttingTargetMode === 'question_prompt'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Scissors size={14} />
                    <span>Lần Cắt 1: Cắt Đề Bài</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCuttingTargetMode('question_answers')}
                    className={`flex-1 sm:flex-none px-4 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      cuttingTargetMode === 'question_answers'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <CheckCircle2 size={14} />
                    <span>Lần Cắt 2: Cắt Đáp Án</span>
                  </button>
                </div>

                {cropBox && cropBox.w > 20 && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-full">
                      Đã khoanh: {Math.round(cropBox.w)} × {Math.round(cropBox.h)} px
                    </span>
                    <button
                      type="button"
                      onClick={() => handleOpenAnswerKeyModal('crop_box', true)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                      title="Dùng AI đọc trực tiếp bảng đáp án trong vùng vừa khoanh"
                    >
                      <KeyRound size={12} />
                      <span>Nhận Đáp Án Vùng Khoanh</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCropBox(null)}
                      className="text-[11px] font-bold text-rose-600 hover:text-rose-700 underline cursor-pointer"
                    >
                      Hủy khung
                    </button>
                  </div>
                )}
              </div>

              {/* ===================================== */}
              {/* NỘI DUNG LẦN CẮT 1: CẮT ĐỀ BÀI */}
              {/* ===================================== */}
              {cuttingTargetMode === 'question_prompt' && (
                <div className="space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                      <Layers size={14} className="text-indigo-600" />
                      <span>Chọn Loại Câu Hỏi Cần Tạo Từ Vùng Cắt:</span>
                    </span>
                    {activeQuestion && (
                      <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-lg border border-indigo-200">
                        Đang chọn: Câu {activeQuestion.questionNumber}
                      </span>
                    )}
                  </div>

                  {/* Nút phân loại câu hỏi (Phần I, II, III, IV) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPartType('part_1_mcq')}
                      className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                        selectedPartType === 'part_1_mcq'
                          ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-200'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-black text-xs text-blue-900 block">Phần I. Trắc Nghiệm</span>
                      <span className="text-[10px] text-blue-700 block mt-0.5">4 Lựa chọn (A-D) • 0.25đ</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedPartType('part_2_true_false')}
                      className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                        selectedPartType === 'part_2_true_false'
                          ? 'border-teal-500 bg-teal-50 ring-2 ring-teal-200'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-black text-xs text-teal-900 block">Phần II. Đúng / Sai</span>
                      <span className="text-[10px] text-teal-700 block mt-0.5">4 Ý (a, b, c, d) • 1.0đ</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedPartType('part_3_short_answer')}
                      className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                        selectedPartType === 'part_3_short_answer'
                          ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-200'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-black text-xs text-amber-900 block">Phần III. Điền Số</span>
                      <span className="text-[10px] text-amber-700 block mt-0.5">Trả lời ngắn • 0.5đ/câu</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedPartType('part_4_essay')}
                      className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                        selectedPartType === 'part_4_essay'
                          ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-black text-xs text-emerald-900 block">Phần IV. Tự Luận</span>
                      <span className="text-[10px] text-emerald-700 block mt-0.5">GV chấm điểm • 2.0đ</span>
                    </button>
                  </div>

                  {/* Hành động cắt đề bài */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleCropNewQuestion(selectedPartType)}
                      className="py-3 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                      <Plus size={15} />
                      <span>
                        Cắt Vùng Đề Bài & Tạo Câu Mới ({selectedPartType === 'part_1_mcq' ? 'Phần I' : selectedPartType === 'part_2_true_false' ? 'Phần II' : selectedPartType === 'part_4_essay' ? 'Phần IV' : 'Phần III'})
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={!activeQuestionId}
                      onClick={handleUpdatePromptImageForActiveQuestion}
                      className="py-3 px-4 rounded-2xl bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white text-xs font-bold shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                      <ImageIcon size={15} />
                      <span>
                        Gắn Làm Đề Bài Cho Câu {activeQuestion ? activeQuestion.questionNumber : 'Đang Chọn'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* ===================================== */}
              {/* NỘI DUNG LẦN CẮT 2: CẮT ĐÁP ÁN (MCQ & ĐÚNG/SAI) */}
              {/* ===================================== */}
              {cuttingTargetMode === 'question_answers' && (
                <div className="space-y-3 animate-in fade-in">
                  {!activeQuestion ? (
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold text-center">
                      Thầy/Cô vui lòng nhấp chọn một câu hỏi ở cột bên phải để bắt đầu cắt đáp án cho câu đó!
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                          <CheckCircle2 size={14} className="text-emerald-600" />
                          <span>
                            Cắt Đáp Án Cho: Câu {activeQuestion.questionNumber} (
                            {activeQuestion.part === 'part_1_mcq'
                              ? 'Trắc Nghiệm 4 Lựa Chọn'
                              : activeQuestion.part === 'part_2_true_false'
                              ? 'Đúng / Sai 4 Ý'
                              : activeQuestion.part === 'part_4_essay'
                              ? 'Tự Luận'
                              : 'Trả Lời Ngắn'}
                            )
                          </span>
                        </span>
                      </div>

                      {/* 1. Nếu là Phần I: Trắc nghiệm 4 lựa chọn (A, B, C, D) */}
                      {activeQuestion.part === 'part_1_mcq' && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {(['A', 'B', 'C', 'D'] as const).map((key) => {
                              const hasImg = activeQuestion.options?.find((o) => o.key === key)?.imageUrl;
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  onClick={() => handleCropOptionForActiveQuestion(key)}
                                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                                    hasImg
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-black'
                                      : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800 font-bold'
                                  }`}
                                >
                                  <span className="block text-xs">✂️ Cắt Phương Án [{key}]</span>
                                  <span className="block text-[10px] text-slate-500 mt-0.5">
                                    {hasImg ? 'Đã có ảnh (Bấm để cắt lại)' : 'Chưa có ảnh'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={handleCropOptionsBlockForActiveQuestion}
                              className="w-full py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                            >
                              <Crop size={14} />
                              <span>Cắt Khối Cả 4 Đáp Án (A, B, C, D liền nhau)</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* 2. Nếu là Phần II: Đúng / Sai 4 ý (a, b, c, d) */}
                      {activeQuestion.part === 'part_2_true_false' && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {(['a', 'b', 'c', 'd'] as const).map((subKey) => {
                              const hasImg = activeQuestion.items?.find((it) => it.subKey === subKey)?.imageUrl;
                              return (
                                <button
                                  key={subKey}
                                  type="button"
                                  onClick={() => handleCropItemForActiveQuestion(subKey)}
                                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                                    hasImg
                                      ? 'bg-indigo-50 border-indigo-300 text-indigo-900 font-black'
                                      : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800 font-bold'
                                  }`}
                                >
                                  <span className="block text-xs">✂️ Cắt Ý [{subKey})]</span>
                                  <span className="block text-[10px] text-slate-500 mt-0.5">
                                    {hasImg ? 'Đã có ảnh (Cắt lại)' : 'Chưa có ảnh'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={handleCropOptionsBlockForActiveQuestion}
                              className="w-full py-2.5 px-3 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                            >
                              <Crop size={14} />
                              <span>Cắt Khối Cả 4 Mệnh Đề (a, b, c, d liền nhau)</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* 3. Nếu là Phần III: Trả lời ngắn hoặc Phần IV: Tự luận */}
                      {(activeQuestion.part === 'part_3_short_answer' || activeQuestion.part === 'part_4_essay') && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={handleCropShortAnswerForActiveQuestion}
                            className={`w-full py-2.5 px-3 rounded-xl text-white text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                              activeQuestion.part === 'part_4_essay'
                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                : 'bg-amber-600 hover:bg-amber-700'
                            }`}
                          >
                            <Crop size={14} />
                            <span>
                              {activeQuestion.part === 'part_4_essay'
                                ? 'Cắt Vùng Hướng Dẫn Chấm / Lời Giải Mẫu'
                                : 'Cắt Vùng Đáp Số / Hướng Dẫn Giải Ngắn'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* CỘT PHẢI: DANH SÁCH CÂU HỎI ĐÃ CẮT VÀO ĐỀ */}
        {/* ========================================================= */}
        <div className={`${isExpandedView ? 'lg:col-span-12' : 'lg:col-span-6'} space-y-4 transition-all`}>
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4 shadow-xs">
            {/* Header danh sách & Điểm */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-xs font-bold">
                  {questions.length}
                </span>
                <h3 className="font-extrabold text-sm text-slate-900">Danh Sách Câu Hỏi Trong Đề</h3>
              </div>

              <div className="flex items-center gap-2 text-xs font-bold flex-wrap">
                <span className="text-slate-500">Tổng điểm:</span>
                <span className="text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 font-mono">
                  {totalPoints.toFixed(2)} điểm
                </span>
                <button
                  type="button"
                  onClick={() => handleOpenAnswerKeyModal()}
                  className="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  title="Nhận đáp án tự động cho toàn bộ câu hỏi trong đề"
                >
                  <KeyRound size={13} />
                  <span>Nhận Đáp Án</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCropNewQuestion(selectedPartType, true)}
                  className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  title="Thêm câu hỏi mới"
                >
                  <Plus size={13} />
                  <span>Thêm Câu</span>
                </button>
              </div>
            </div>

            {/* BỘ LỌC CÂU HỎI THEO PHẦN */}
            <div className="flex items-center gap-1.5 flex-wrap bg-slate-100 p-1 rounded-2xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setFilterPart('all')}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                  filterPart === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tất cả ({questions.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterPart('part_1_mcq')}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                  filterPart === 'part_1_mcq' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Phần I ({p1Count})
              </button>
              <button
                type="button"
                onClick={() => setFilterPart('part_2_true_false')}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                  filterPart === 'part_2_true_false' ? 'bg-teal-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Phần II ({p2Count})
              </button>
              <button
                type="button"
                onClick={() => setFilterPart('part_3_short_answer')}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                  filterPart === 'part_3_short_answer' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Phần III ({p3Count})
              </button>
              <button
                type="button"
                onClick={() => setFilterPart('part_4_essay')}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                  filterPart === 'part_4_essay' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Phần IV ({p4Count})
              </button>
            </div>

            {/* THANH CHUYỂN ĐỔI LOẠI CÂU HỎI HÀNG LOẠT (SAU KHI AI CẮT HOẶC CẮT THỦ CÔNG) */}
            {questions.length > 0 && (
              <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 font-bold text-slate-700 flex-wrap">
                  <span className="text-slate-600">Chuyển loại nhanh:</span>
                  <span>Từ câu</span>
                  <input
                    type="number"
                    min={1}
                    max={questions.length}
                    value={bulkConvertFrom}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setBulkConvertFrom(Number.isFinite(val) ? Math.max(1, Math.min(questions.length, val)) : 1);
                    }}
                    className="w-12 h-7 px-1.5 rounded-lg border border-slate-300 bg-white text-center font-mono font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <span>đến</span>
                  <input
                    type="number"
                    min={1}
                    max={questions.length}
                    value={bulkConvertTo}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setBulkConvertTo(Number.isFinite(val) ? Math.max(1, Math.min(questions.length, val)) : questions.length);
                    }}
                    className="w-12 h-7 px-1.5 rounded-lg border border-slate-300 bg-white text-center font-mono font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleBulkConvertQuestionsPart('part_1_mcq')}
                    className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold transition-colors cursor-pointer"
                    title="Chuyển khoảng câu đã chọn sang Trắc nghiệm nhiều lựa chọn (0.25đ)"
                  >
                    → Trắc nghiệm
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkConvertQuestionsPart('part_2_true_false')}
                    className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 font-bold transition-colors cursor-pointer"
                    title="Chuyển khoảng câu đã chọn sang Đúng / Sai 4 ý (1.0đ)"
                  >
                    → Đúng / Sai (ĐS)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkConvertQuestionsPart('part_3_short_answer')}
                    className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-bold transition-colors cursor-pointer"
                    title="Chuyển khoảng câu đã chọn sang Trả lời ngắn (0.5đ)"
                  >
                    → Trả lời ngắn (TLN)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkConvertQuestionsPart('part_4_essay')}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold transition-colors cursor-pointer"
                    title="Chuyển khoảng câu đã chọn sang Tự luận (2.0đ)"
                  >
                    → Tự luận (TL)
                  </button>
                  <button
                    type="button"
                    onClick={handleNormalizeAllQuestionsToLatex}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Tự động chuyển toàn bộ chữ toán / Unicode (x², ≤, ≥, √...) trong đề bài và đáp án sang LaTeX chuẩn"
                  >
                    <Wand2 size={11} />
                    <span>Chuẩn hóa LaTeX</span>
                  </button>
                </div>
              </div>
            )}

            {/* DANH SÁCH CÁC THẺ CÂU HỎI */}
            {filteredQuestions.length === 0 ? (
              <div className="p-10 text-center rounded-2xl border-2 border-dashed border-slate-200 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                  <Scissors size={24} />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-slate-800">Chưa có câu hỏi nào trong đề</h4>
                </div>
              </div>
            ) : (
              <div className="space-y-4 max-h-[720px] overflow-y-auto pr-1">
                {filteredQuestions.map((q, idx) => {
                  const isActive = activeQuestionId === q.id;
                  const realIndex = questions.findIndex((item) => item.id === q.id);

                  return (
                    <div
                      key={q.id}
                      onClick={() => setActiveQuestionId(q.id)}
                      className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                        isActive
                          ? 'border-indigo-500 bg-indigo-50/20 shadow-md ring-2 ring-indigo-200'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      {/* Tiêu đề thẻ câu hỏi, Chuyển loại câu & Nút điều khiển */}
                      <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 flex-wrap gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`w-7 h-7 rounded-xl font-extrabold text-xs flex items-center justify-center shadow-xs ${
                              isActive ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {q.questionNumber || idx + 1}
                          </span>
                          <span className="text-xs font-bold text-slate-900">
                            Câu {q.questionNumber || idx + 1}
                          </span>

                          {/* Bộ chuyển đổi trực tiếp loại câu hỏi: Trắc nghiệm / Đúng-Sai / Trả lời ngắn / Tự luận */}
                          <div
                            className="inline-flex items-center flex-wrap bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[10px] font-bold"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => handleChangeQuestionPart(q.id, 'part_1_mcq')}
                              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                q.part === 'part_1_mcq'
                                  ? 'bg-blue-600 text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                              }`}
                              title="Chuyển sang Trắc nghiệm nhiều lựa chọn (0.25đ)"
                            >
                              Trắc nghiệm
                            </button>
                            <button
                              type="button"
                              onClick={() => handleChangeQuestionPart(q.id, 'part_2_true_false')}
                              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                q.part === 'part_2_true_false'
                                  ? 'bg-teal-600 text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                              }`}
                              title="Chuyển sang Đúng / Sai 4 ý a, b, c, d (1.0đ)"
                            >
                              Đúng / Sai
                            </button>
                            <button
                              type="button"
                              onClick={() => handleChangeQuestionPart(q.id, 'part_3_short_answer')}
                              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                q.part === 'part_3_short_answer'
                                  ? 'bg-amber-600 text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                              }`}
                              title="Chuyển sang Trả lời ngắn (0.5đ)"
                            >
                              Trả lời ngắn
                            </button>
                            <button
                              type="button"
                              onClick={() => handleChangeQuestionPart(q.id, 'part_4_essay')}
                              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                q.part === 'part_4_essay'
                                  ? 'bg-emerald-600 text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                              }`}
                              title="Chuyển sang Tự luận (2.0đ)"
                            >
                              Tự luận
                            </button>
                          </div>

                          <span className="text-[10px] font-mono text-slate-400">
                            {q.points || (q.part === 'part_2_true_false' ? 1.0 : q.part === 'part_3_short_answer' ? 0.5 : q.part === 'part_4_essay' ? 2.0 : 0.25)} đ
                          </span>
                        </div>

                        <div className="flex items-center gap-1 text-slate-400" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            disabled={likiExtractingQuestionId === q.id}
                            onClick={() => handleLikiExtractSingleQuestion(q.id)}
                            className="px-2 py-1 rounded-lg bg-cyan-50 hover:bg-cyan-100 disabled:opacity-60 text-cyan-800 border border-cyan-200 text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            title="Dùng AI LIKI đọc lại ảnh/chữ câu này sang LaTeX chuẩn và tự giải đáp án"
                          >
                            {likiExtractingQuestionId === q.id ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Sparkles size={11} />
                            )}
                            <span>{likiExtractingQuestionId === q.id ? 'Đang trích...' : 'LIKI Trích & Giải'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConvertQuestionToLatex(q.id)}
                            className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer mr-1"
                            title="Chuyển chữ toán & ký hiệu Unicode trong câu này sang LaTeX chuẩn"
                          >
                            <Wand2 size={11} />
                            <span>Chuyển → LaTeX</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveQuestion(realIndex, 'up')}
                            disabled={realIndex <= 0}
                            className="p-1 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                            title="Di chuyển lên"
                          >
                            <MoveUp size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveQuestion(realIndex, 'down')}
                            disabled={realIndex < 0 || realIndex >= questions.length - 1}
                            className="p-1 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                            title="Di chuyển xuống"
                          >
                            <MoveDown size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(q.id)}
                            className="p-1 hover:text-rose-600 transition-colors cursor-pointer ml-1"
                            title="Xóa câu này"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      {/* ẢNH ĐỀ BÀI ĐÃ CẮT (LẦN 1) */}
                      {(q.pdfAttachmentUrl || q.imageAttachment) && (
                        <div className="mt-2.5 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 p-2 relative group">
                          <div className="flex items-center justify-between pb-1 text-[10px] font-bold text-slate-500">
                            <span>🖼️ Ảnh Đề Bài Đã Cắt:</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUpdateQuestion(q.id, { pdfAttachmentUrl: undefined, imageAttachment: undefined });
                              }}
                              className="text-rose-600 hover:text-rose-800 underline cursor-pointer"
                            >
                              Xóa ảnh
                            </button>
                          </div>
                          <ExamImage
                            src={q.pdfAttachmentUrl || q.imageAttachment}
                            alt={`Đề bài câu ${q.questionNumber}`}
                            className="max-h-36 max-w-full w-auto object-contain mx-auto rounded"
                          />
                        </div>
                      )}

                      {/* ẢNH KHỐI CẢ 4 ĐÁP ÁN (NẾU CẮT NGUYÊN KHỐI) */}
                      {q.optionsAttachmentUrl && (
                        <div className="mt-2.5 rounded-xl overflow-hidden border border-teal-200 bg-teal-50/50 p-2 relative group">
                          <div className="flex items-center justify-between pb-1 text-[10px] font-bold text-teal-800">
                            <span>📑 Khối Đáp Án Đã Cắt:</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUpdateQuestion(q.id, { optionsAttachmentUrl: undefined });
                              }}
                              className="text-rose-600 hover:text-rose-800 underline cursor-pointer"
                            >
                              Xóa khối đáp án
                            </button>
                          </div>
                          <ExamImage
                            src={q.optionsAttachmentUrl}
                            alt={`Khối đáp án câu ${q.questionNumber}`}
                            className="max-h-32 max-w-full w-auto object-contain mx-auto rounded"
                          />
                        </div>
                      )}

                      {/* Nội dung đề bài dạng text / LaTeX */}
                      <div className="mt-3 space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <textarea
                          rows={2}
                          value={q.prompt}
                          onChange={(e) => handleUpdateQuestion(q.id, { prompt: e.target.value })}
                          className="w-full p-2 rounded-xl border border-slate-200 font-mono text-xs focus:border-indigo-600 focus:outline-none"
                          placeholder="Nhập nội dung đề bài (tùy chọn nếu đã cắt ảnh)..."
                        />
                        {q.prompt && /[$\\^_=<>√≤≥≠≈±×÷∞∈∉⊂⊆∪∩∅∀∃⇒⇔→←⊥∥°ℝℕℤℚℂ⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/.test(q.prompt) && (
                          <LatexLivePreview value={q.prompt} className="mt-1" />
                        )}
                      </div>

                      {/* ===================================== */}
                      {/* PHẦN 1: MCQ 4 PHƯƠNG ÁN A, B, C, D */}
                      {/* ===================================== */}
                      {q.part === 'part_1_mcq' && (
                        <div className="mt-3 space-y-2 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-black text-slate-600">
                              Các Phương Án (Nhấp chọn đáp án đúng):
                            </span>
                            <span className="text-[10px] text-slate-400">
                              Đáp án đúng: <strong className="text-emerald-700">{q.correctAnswer}</strong>
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {(['A', 'B', 'C', 'D'] as const).map((key) => {
                              const opt = q.options?.find((o) => o.key === key) || { key, text: '' };
                              const isCorrect = q.correctAnswer === key;

                              return (
                                <div
                                  key={key}
                                  onClick={() => handleUpdateQuestion(q.id, { correctAnswer: key })}
                                  className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                                    isCorrect
                                      ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold ring-1 ring-emerald-300'
                                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1 mb-1">
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={`w-5 h-5 rounded-md text-[11px] font-black flex items-center justify-center shrink-0 ${
                                          isCorrect ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'
                                        }`}
                                      >
                                        {key}
                                      </span>
                                      <span className="text-[11px]">
                                        {isCorrect ? 'Đáp Án Đúng' : `Phương Án ${key}`}
                                      </span>
                                    </div>

                                    {opt.imageUrl && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleRemoveOptionImage(q.id, key);
                                        }}
                                        className="text-[10px] text-rose-500 hover:text-rose-700 underline"
                                      >
                                        Xóa ảnh
                                      </button>
                                    )}
                                  </div>

                                  {/* Hiển thị ảnh phương án nếu đã cắt */}
                                  {opt.imageUrl ? (
                                    <div className="rounded border border-slate-200 bg-white p-1 my-1">
                                      <ExamImage
                                        src={opt.imageUrl}
                                        alt={`Phương án ${key}`}
                                        className="max-h-16 max-w-full w-auto object-contain mx-auto"
                                      />
                                    </div>
                                  ) : null}

                                  <input
                                    type="text"
                                    value={opt.text}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => {
                                      const newOptions = (q.options || []).map((o) => (o.key === key ? { ...o, text: e.target.value } : o));
                                      handleUpdateQuestion(q.id, { options: newOptions });
                                    }}
                                    className="w-full bg-white/70 px-2 py-1 rounded border border-slate-200 text-xs focus:outline-none focus:border-indigo-500 font-mono"
                                    placeholder={opt.imageUrl ? 'Công thức (tùy chọn)...' : `Nhập nội dung ${key}...`}
                                  />
                                  {opt.text && /[$\\^_=<>√≤≥≠≈±×÷∞∈∉⊂⊆∪∩∅∀∃⇒⇔→←⊥∥°ℝℕℤℚℂ⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/.test(opt.text) && (
                                    <LatexLivePreview value={opt.text} className="mt-1" />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* ===================================== */}
                      {/* PHẦN 2: TRẮC NGHIỆM ĐÚNG / SAI 4 Ý a, b, c, d */}
                      {/* ===================================== */}
                      {q.part === 'part_2_true_false' && (
                        <div className="mt-3 space-y-2 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                          <span className="text-[11px] font-black text-slate-600 block">
                            4 Mệnh Đề Độc Lập (Đánh giá tính Đúng / Sai):
                          </span>

                          <div className="space-y-2">
                            {q.items?.map((item, itemIdx) => (
                              <div
                                key={item.id || itemIdx}
                                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 flex-1">
                                    <span className="w-5 h-5 rounded-md bg-indigo-100 text-indigo-800 text-[11px] font-black flex items-center justify-center shrink-0 uppercase">
                                      {item.subKey}
                                    </span>
                                    <input
                                      type="text"
                                      value={item.text}
                                      onChange={(e) => {
                                        const newItems = [...(q.items || [])];
                                        newItems[itemIdx] = { ...newItems[itemIdx], text: e.target.value };
                                        handleUpdateQuestion(q.id, { items: newItems });
                                      }}
                                      className="w-full bg-white/70 px-2 py-1 rounded border border-slate-200 text-xs focus:outline-none focus:border-indigo-500 font-mono text-slate-800"
                                      placeholder={item.imageUrl ? 'Đã cắt ảnh mệnh đề...' : `Nội dung mệnh đề ${item.subKey.toUpperCase()}...`}
                                    />
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const newItems = [...(q.items || [])];
                                        newItems[itemIdx] = { ...newItems[itemIdx], isCorrect: true };
                                        handleUpdateQuestion(q.id, { items: newItems });
                                      }}
                                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                                        item.isCorrect
                                          ? 'bg-emerald-600 text-white shadow-xs'
                                          : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                                      }`}
                                    >
                                      Đúng
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const newItems = [...(q.items || [])];
                                        newItems[itemIdx] = { ...newItems[itemIdx], isCorrect: false };
                                        handleUpdateQuestion(q.id, { items: newItems });
                                      }}
                                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                                        !item.isCorrect
                                          ? 'bg-rose-600 text-white shadow-xs'
                                          : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                                      }`}
                                    >
                                      Sai
                                    </button>
                                  </div>
                                </div>

                                {item.text && /[$\\^_=<>√≤≥≠≈±×÷∞∈∉⊂⊆∪∩∅∀∃⇒⇔→←⊥∥°ℝℕℤℚℂ⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/.test(item.text) && (
                                  <LatexLivePreview value={item.text} className="mt-1" />
                                )}

                                {/* Hiển thị ảnh của ý nếu có */}
                                {item.imageUrl && (
                                  <div className="rounded border border-slate-200 bg-white p-1 relative">
                                    <div className="flex justify-between items-center pb-0.5 text-[9px] text-slate-400">
                                      <span>Ảnh ý {item.subKey})</span>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveItemImage(q.id, item.subKey)}
                                        className="text-rose-500 hover:text-rose-700 underline"
                                      >
                                        Xóa ảnh
                                      </button>
                                    </div>
                                    <ExamImage
                                      src={item.imageUrl}
                                      alt={`Mệnh đề ${item.subKey}`}
                                      className="max-h-16 max-w-full w-auto object-contain mx-auto"
                                    />
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* ===================================== */}
                      {/* PHẦN 3: ĐIỀN ĐÁP SỐ NGẮN */}
                      {/* ===================================== */}
                      {q.part === 'part_3_short_answer' && (
                        <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between gap-3 text-xs" onClick={(e) => e.stopPropagation()}>
                          <label className="font-bold text-slate-700">Đáp án điền số:</label>
                          <input
                            type="text"
                            value={q.correctAnswer || ''}
                            onChange={(e) => handleUpdateQuestion(q.id, { correctAnswer: e.target.value.slice(0, 10) })}
                            className="w-32 h-8 px-2.5 rounded-lg border border-slate-300 font-mono font-bold text-blue-700 text-center focus:border-blue-600 focus:outline-none"
                            placeholder="VD: 15 hoặc -3.5"
                          />
                        </div>
                      )}

                      {/* ===================================== */}
                      {/* PHẦN 4: TỰ LUẬN */}
                      {/* ===================================== */}
                      {q.part === 'part_4_essay' && (
                        <div className="mt-3 pt-2 border-t border-slate-100 space-y-1.5 text-xs" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-between gap-2">
                            <label className="font-bold text-emerald-800">Hướng dẫn chấm / Đáp án mẫu tự luận:</label>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] text-slate-500 font-semibold">Điểm:</span>
                              <input
                                type="number"
                                step="0.25"
                                min="0.25"
                                max="10"
                                value={q.points || 2.0}
                                onChange={(e) => {
                                  const v = parseFloat(e.target.value);
                                  handleUpdateQuestion(q.id, { points: Number.isFinite(v) && v >= 0 ? v : 0 });
                                }}
                                className="w-16 h-7 px-1.5 rounded-lg border border-slate-300 font-mono font-bold text-emerald-700 text-center focus:border-emerald-600 focus:outline-none"
                              />
                            </div>
                          </div>
                          <textarea
                            rows={2}
                            value={q.sampleAnswer || ''}
                            onChange={(e) => handleUpdateQuestion(q.id, { sampleAnswer: e.target.value, explanation: e.target.value })}
                            className="w-full p-2 rounded-lg border border-slate-300 font-mono text-[11px] text-slate-800 bg-slate-50 focus:bg-white focus:border-emerald-600 focus:outline-none"
                            placeholder="Nhập đáp án mẫu / barem chấm điểm (hỗ trợ LaTeX $...$)..."
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* MODAL: NHẬN ĐÁP ÁN ĐỀ THI THÔNG MINH (4 NGUỒN ĐẦU VÀO) */}
      {/* ========================================================= */}
      {isAnswerKeyModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <KeyRound size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-black text-slate-900">Nhận Đáp Án Đề Thi Thông Minh</h2>
                  <p className="text-xs text-slate-500 font-medium">
                    Tự động nhận diện đáp án Phần I (A/B/C/D), Phần II (Đúng/Sai a,b,c,d) và Phần III (Trả lời ngắn) rồi ghép vào {questions.length} câu hỏi trong đề.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAnswerKeyModalOpen(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer"
                title="Đóng"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Cột trái: Nguồn đọc đáp án */}
              <div className="lg:col-span-6 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-100 p-1.5 rounded-2xl text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setAnswerKeySourceTab('paste');
                      setAnswerKeyError(null);
                    }}
                    className={`px-2.5 py-2 rounded-xl transition-all flex flex-col items-center gap-1 cursor-pointer ${
                      answerKeySourceTab === 'paste' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ClipboardPaste size={15} />
                    <span>Dán Chữ / Bảng</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAnswerKeySourceTab('document');
                      setAnswerKeyError(null);
                    }}
                    className={`px-2.5 py-2 rounded-xl transition-all flex flex-col items-center gap-1 cursor-pointer ${
                      answerKeySourceTab === 'document' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText size={15} />
                    <span>File Đang Mở</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAnswerKeySourceTab('crop_box');
                      setAnswerKeyError(null);
                      const fresh = getCroppedDataUrl();
                      if (fresh) setAnswerKeyCropPreviewUrl(fresh);
                    }}
                    className={`px-2.5 py-2 rounded-xl transition-all flex flex-col items-center gap-1 cursor-pointer ${
                      answerKeySourceTab === 'crop_box' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ScanSearch size={15} />
                    <span>Vùng Đang Khoanh</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAnswerKeySourceTab('upload_file');
                      setAnswerKeyError(null);
                    }}
                    className={`px-2.5 py-2 rounded-xl transition-all flex flex-col items-center gap-1 cursor-pointer ${
                      answerKeySourceTab === 'upload_file' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UploadCloud size={15} />
                    <span>File Đáp Án Riêng</span>
                  </button>
                </div>

                {/* Tab 1: Dán văn bản / bảng đáp án */}
                {answerKeySourceTab === 'paste' && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700 block">
                        Dán bảng đáp án hoặc đoạn lời giải (hỗ trợ mọi định dạng):
                      </label>
                      <textarea
                        rows={10}
                        value={answerKeyRawText}
                        onChange={(e) => setAnswerKeyRawText(e.target.value)}
                        placeholder={`Ví dụ:\nPhần I:\n1.A 2.B 3.C 4.D 5.A 6.B...\n\nPhần II:\nCâu 1: a-Đ, b-S, c-Đ, d-S\nCâu 2: Đ S Đ Đ\n\nPhần III:\nCâu 1: 12.5\nCâu 2: -4`}
                        className="w-full p-3.5 rounded-2xl border border-slate-300 text-xs font-mono leading-relaxed focus:border-emerald-600 focus:outline-none bg-slate-50/40"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isScanningAnswerKeys || !answerKeyRawText.trim()}
                        onClick={handleParseAnswerTextQuick}
                        className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 size={14} />
                        <span>Tách Nhanh Từ Bảng</span>
                      </button>

                      <button
                        type="button"
                        disabled={isScanningAnswerKeys || !answerKeyRawText.trim()}
                        onClick={handleParseAnswerTextWithAi}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                      >
                        {isScanningAnswerKeys ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                        <span>AI Đọc Thông Minh</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Tab 2: Quét từ tài liệu đang mở */}
                {answerKeySourceTab === 'document' && (
                  <div className="p-5 rounded-2xl border border-slate-200 bg-slate-50 space-y-4">
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                        Tài liệu đang mở trên bàn cắt
                      </span>
                      <p className="text-sm font-extrabold text-slate-900">
                        {documentData ? documentData.fileName : 'Chưa có tệp đề thi nào được nạp'}
                      </p>
                      <p className="text-xs text-slate-600">
                        Hệ thống sẽ tự tìm các trang chứa "Bảng đáp án", "Hướng dẫn chấm", "Lời giải" ở cuối file PDF/Word/Ảnh để đọc đáp án cho cả 3 phần.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isScanningAnswerKeys || !documentData}
                      onClick={handleScanAnswerKeysFromCurrentDocument}
                      className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                    >
                      {isScanningAnswerKeys ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                      <span>{isScanningAnswerKeys ? 'Đang Quét Bảng Đáp Án...' : 'Quét Bảng Đáp Án Từ Tài Liệu Này'}</span>
                    </button>
                  </div>
                )}

                {/* Tab 3: Vùng đang khoanh trên bàn cắt */}
                {answerKeySourceTab === 'crop_box' && (
                  <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
                    {answerKeyCropPreviewUrl ? (
                      <>
                        <div className="rounded-xl border border-slate-300 bg-white p-2 max-h-60 overflow-auto flex items-center justify-center">
                          <img
                            src={answerKeyCropPreviewUrl}
                            alt="Vùng bảng đáp án vừa khoanh"
                            className="max-w-full max-h-52 object-contain mx-auto"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={isScanningAnswerKeys}
                          onClick={() => handleRunAiExtractFromCrop()}
                          className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                        >
                          {isScanningAnswerKeys ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                          <span>{isScanningAnswerKeys ? 'AI Đang Đọc Bảng Đáp Án...' : 'AI Đọc Đáp Án Từ Vùng Khoanh Này'}</span>
                        </button>
                      </>
                    ) : (
                      <div className="py-8 text-center space-y-2">
                        <Crop size={28} className="mx-auto text-slate-400" />
                        <p className="text-xs font-bold text-slate-700">Chưa có vùng bảng đáp án được khoanh</p>
                        <p className="text-[11px] text-slate-500 max-w-xs mx-auto">
                          Thầy/Cô hãy đóng hộp thoại này, kéo chuột khoanh vùng chứa bảng đáp án trên trang tài liệu rồi bấm nút "Nhận Đáp Án Vùng Khoanh".
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 4: Tải lên file đáp án riêng */}
                {answerKeySourceTab === 'upload_file' && (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const droppedFile = e.dataTransfer.files?.[0];
                      if (droppedFile && !isScanningAnswerKeys) {
                        void handleUploadAnswerKeyFile(droppedFile);
                      }
                    }}
                    className="p-5 rounded-2xl border-2 border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/40 text-center space-y-3 transition-colors"
                  >
                    <input
                      ref={answerKeyFileInputRef}
                      type="file"
                      accept=".pdf,.docx,.doc,.xlsx,.xls,.ods,.csv,.tsv,.txt,.tex,.rtf,.md,image/*,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          void handleUploadAnswerKeyFile(f);
                          e.target.value = '';
                        }
                      }}
                    />
                    <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                      {isScanningAnswerKeys ? <Loader2 size={24} className="animate-spin" /> : <UploadCloud size={24} />}
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-extrabold text-slate-800">
                        Tải lên hoặc kéo thả file Đáp án / Lời giải riêng (không giới hạn dung lượng)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Hỗ trợ ảnh chụp bảng đáp án (.png, .jpg), file PDF, Word (.docx, .doc), Excel (.xlsx, .xls, .csv), hoặc file chữ (.txt, .tex).
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isScanningAnswerKeys}
                      onClick={() => answerKeyFileInputRef.current?.click()}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                    >
                      <UploadCloud size={14} />
                      <span>{isScanningAnswerKeys ? 'Đang Đọc File Đáp Án...' : 'Chọn File Đáp Án'}</span>
                    </button>
                  </div>
                )}

                {/* Thông báo tiến trình / lỗi */}
                {answerKeyProgressMsg && (
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-bold flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin shrink-0" />
                    <span>{answerKeyProgressMsg}</span>
                  </div>
                )}

                {answerKeyError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-start gap-2">
                    <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
                    <span>{answerKeyError}</span>
                  </div>
                )}

                {answerKeyNote && !answerKeyError && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-start gap-2">
                    <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
                    <span>{answerKeyNote}</span>
                  </div>
                )}
              </div>

              {/* Cột phải: Xem trước & Chỉnh sửa nhanh các đáp án đã nhận diện */}
              <div className="lg:col-span-6 flex flex-col border border-slate-200 rounded-2xl overflow-hidden bg-slate-50/40 min-h-[340px]">
                <div className="px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-slate-900">
                      Đáp Án Đã Nhận ({recognizedEntries.length})
                    </span>
                    {questions.length > 0 && recognizedEntries.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                        Khớp {answerPreviewMatchStats.matchedCount}/{questions.length} câu
                      </span>
                    )}
                  </div>
                  {recognizedEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRecognizedEntries([]);
                        setAnswerKeyNote(null);
                      }}
                      className="text-[11px] font-bold text-rose-600 hover:text-rose-700 cursor-pointer"
                    >
                      Xóa tất cả
                    </button>
                  )}
                </div>

                {recognizedEntries.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2 text-slate-400">
                    <KeyRound size={32} className="text-slate-300" />
                    <p className="text-xs font-bold text-slate-500">Chưa có đáp án được nhận diện</p>
                    <p className="text-[11px] text-slate-400 max-w-xs">
                      Chọn một trong 4 cách ở bên trái (dán chữ, quét file đang mở, đọc vùng khoanh hoặc tải file đáp án riêng) để trích xuất đáp án.
                    </p>
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto p-3 space-y-2 max-h-[420px]">
                    {recognizedEntries.map((entry, idx) => (
                      <div
                        key={`${entry.part}_${entry.questionNumber}_${idx}`}
                        className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 flex-wrap text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                              entry.part === 'part_1_mcq'
                                ? 'bg-blue-100 text-blue-800'
                                : entry.part === 'part_2_true_false'
                                ? 'bg-teal-100 text-teal-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {entry.part === 'part_1_mcq' ? 'Phần I' : entry.part === 'part_2_true_false' ? 'Phần II' : entry.part === 'part_4_essay' ? 'Phần IV' : 'Phần III'}
                          </span>
                          <span className="font-extrabold text-slate-800">Câu {entry.questionNumber}</span>
                        </div>

                        <div className="flex items-center gap-2">
                          {entry.part === 'part_1_mcq' && (
                            <div className="flex items-center gap-1">
                              {(['A', 'B', 'C', 'D'] as const).map((letter) => (
                                <button
                                  key={letter}
                                  type="button"
                                  onClick={() => handleUpdateRecognizedEntry(idx, { mcqAnswer: letter })}
                                  className={`w-6 h-6 rounded-lg font-black text-[11px] transition-all cursor-pointer ${
                                    entry.mcqAnswer === letter
                                      ? 'bg-emerald-600 text-white shadow-2xs'
                                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                  }`}
                                >
                                  {letter}
                                </button>
                              ))}
                            </div>
                          )}

                          {entry.part === 'part_2_true_false' && (
                            <div className="flex items-center gap-1">
                              {(['a', 'b', 'c', 'd'] as const).map((sk, skIdx) => {
                                const isT = Boolean(entry.tfAnswers?.[skIdx]);
                                return (
                                  <button
                                    key={sk}
                                    type="button"
                                    onClick={() => {
                                      const nextTf = [...(entry.tfAnswers || [false, false, false, false])];
                                      nextTf[skIdx] = !isT;
                                      handleUpdateRecognizedEntry(idx, { tfAnswers: nextTf });
                                    }}
                                    className={`px-1.5 py-0.5 rounded-md font-bold text-[10px] border transition-all cursor-pointer ${
                                      isT
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-rose-50 text-rose-700 border-rose-200'
                                    }`}
                                    title={`Bấm để đổi ý ${sk})`}
                                  >
                                    {sk}:{isT ? 'Đ' : 'S'}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {entry.part === 'part_3_short_answer' && (
                            <input
                              type="text"
                              value={entry.shortAnswer || ''}
                              onChange={(e) =>
                                handleUpdateRecognizedEntry(idx, {
                                  shortAnswer: e.target.value.replace(/,/g, '.').slice(0, 12),
                                })
                              }
                              className="w-24 h-7 px-2 rounded-lg border border-slate-300 font-mono font-bold text-indigo-700 text-center text-xs focus:border-emerald-600 focus:outline-none"
                            />
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveRecognizedEntry(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Xóa đáp án này"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-slate-600 font-semibold">
                {questions.length === 0 ? (
                  <span className="text-amber-700">Lưu ý: Hiện đề chưa có câu hỏi nào. Hãy cắt câu hỏi vào đề trước khi áp dụng đáp án.</span>
                ) : recognizedEntries.length > 0 ? (
                  <span>
                    Sẵn sàng cập nhật:{' '}
                    <strong className="text-emerald-700">
                      Phần I ({answerPreviewMatchStats.matchedByPart.part1}), Phần II ({answerPreviewMatchStats.matchedByPart.part2}), Phần III ({answerPreviewMatchStats.matchedByPart.part3})
                    </strong>
                  </span>
                ) : (
                  <span>Thầy/Cô có thể chỉnh sửa trực tiếp từng đáp án trước khi áp dụng.</span>
                )}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => setIsAnswerKeyModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={recognizedEntries.length === 0 || questions.length === 0 || answerPreviewMatchStats.matchedCount === 0}
                  onClick={handleApplyRecognizedAnswerKeys}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black shadow-md shadow-emerald-600/20 flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <CheckCircle2 size={15} />
                  <span>Áp Dụng Vào Đề ({answerPreviewMatchStats.matchedCount} câu)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

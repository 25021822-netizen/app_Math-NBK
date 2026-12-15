import React, { useRef, useState } from 'react';
import { ClipboardPaste, Image as ImageIcon, Loader2, Trash2, Upload } from 'lucide-react';
import { ExamImage } from '../common/ExamImage';
import { compressImageDataUrl } from '../../services/examImageService';

interface QuestionImagePasteZoneProps {
  questionNumber: number;
  imageUrl?: string;
  hasFigurePlaceholder?: boolean;
  onChangeImage: (nextUrl: string | undefined) => void;
  compact?: boolean;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export async function readImageFileToOptimizedDataUrl(file: File): Promise<string> {
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Dung lượng ảnh vượt quá 10MB. Vui lòng chọn ảnh nhỏ hơn 10MB.');
  }
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh.'));
    reader.readAsDataURL(file);
  });

  if (!rawDataUrl || !rawDataUrl.startsWith('data:image/')) {
    throw new Error('Tệp được chọn không phải là hình ảnh hợp lệ.');
  }

  // Giữ nguyên SVG vector sắc nét nếu nhỏ; ảnh raster lớn tự động nén gọn để đồng bộ Cloud
  if (rawDataUrl.startsWith('data:image/svg+xml') && rawDataUrl.length <= 220_000) {
    return rawDataUrl;
  }

  return compressImageDataUrl(rawDataUrl, 220_000);
}

export function questionHasFigureHint(prompt?: string, explanation?: string): boolean {
  const combined = `${prompt || ''} ${explanation || ''}`;
  return /\[Hình vẽ đồ thị \/ hình học\]|\[Hình vẽ minh họa\]|\[Hình ảnh minh họa\]/i.test(combined);
}

export async function extractImageFileFromClipboardEvent(e: React.ClipboardEvent): Promise<File | null> {
  const items = e.clipboardData?.items;
  if (items) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) return file;
      }
    }
  }
  const files = e.clipboardData?.files;
  if (files && files.length > 0) {
    for (let i = 0; i < files.length; i++) {
      if (files[i].type.startsWith('image/')) {
        return files[i];
      }
    }
  }
  return null;
}

export const QuestionImagePasteZone: React.FC<QuestionImagePasteZoneProps> = ({
  questionNumber,
  imageUrl,
  hasFigurePlaceholder = false,
  onChangeImage,
  compact = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pasteBoxRef = useRef<HTMLDivElement>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    setFeedback(null);
    setIsProcessing(true);
    try {
      const optimized = await readImageFileToOptimizedDataUrl(file);
      onChangeImage(optimized);
    } catch (err: any) {
      setFeedback(err?.message || 'Không thể xử lý ảnh. Vui lòng thử ảnh khác.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePasteEvent = async (e: React.ClipboardEvent) => {
    const file = await extractImageFileFromClipboardEvent(e);
    if (!file) return;
    e.preventDefault();
    e.stopPropagation();
    await handleFile(file);
  };

  const handleClipboardButtonClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setFeedback(null);

    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.read === 'function') {
      try {
        const clipboardItems = await navigator.clipboard.read();
        for (const item of clipboardItems) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const ext = imgType.split('/')[1]?.split(';')[0] || 'png';
            const file = new File([blob], `clipboard_q${questionNumber}.${ext}`, { type: imgType });
            await handleFile(file);
            return;
          }
        }
        setFeedback('Bộ nhớ tạm hiện chưa có ảnh. Hãy chụp/copy ảnh trước rồi bấm nút này hoặc nhấn Ctrl + V.');
        pasteBoxRef.current?.focus();
        return;
      } catch {
        // Trình duyệt chặn clipboard.read -> chuyển focus để người dùng nhấn Ctrl+V trực tiếp
      }
    }

    pasteBoxRef.current?.focus();
    setFeedback('Đã chọn khung câu hỏi — hãy nhấn Ctrl + V (hoặc Cmd + V) để dán ảnh!');
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      await handleFile(file);
    } else if (file) {
      setFeedback('Vui lòng kéo thả tệp hình ảnh (PNG, JPG, WebP, SVG).');
    }
  };

  return (
    <div
      ref={pasteBoxRef}
      tabIndex={0}
      onPaste={handlePasteEvent}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
      }}
      onDrop={handleDrop}
      className={`rounded-2xl border transition-all outline-none focus:ring-2 focus:ring-blue-500/40 ${
        isDragging
          ? 'border-blue-500 bg-blue-50/70'
          : imageUrl
          ? 'border-slate-200 bg-slate-50/80'
          : hasFigurePlaceholder
          ? 'border-dashed border-amber-400 bg-amber-50/50 hover:border-amber-500 focus:border-blue-500'
          : 'border-dashed border-slate-300 bg-slate-50/60 hover:border-blue-400 focus:border-blue-500'
      } ${compact ? 'p-2.5' : 'p-3'}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            handleFile(f);
            e.target.value = '';
          }
        }}
      />

      {imageUrl ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
              <ImageIcon size={13} className="text-blue-600" />
              <span>Ảnh minh họa câu {questionNumber}</span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleClipboardButtonClick}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                title="Dán ảnh mới từ Clipboard (Ctrl+V)"
              >
                <ClipboardPaste size={12} />
                <span>Dán lại (Ctrl+V)</span>
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Upload size={12} />
                <span>Đổi ảnh</span>
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={(e) => {
                  e.stopPropagation();
                  setFeedback(null);
                  onChangeImage(undefined);
                }}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                title="Xóa ảnh minh họa"
              >
                <Trash2 size={12} />
                <span>Xóa ảnh</span>
              </button>
            </div>
          </div>

          <div className="p-1.5 rounded-xl bg-white border border-slate-200 inline-block max-w-full">
            <ExamImage
              src={imageUrl}
              alt={`Ảnh minh họa câu ${questionNumber}`}
              className="max-h-52 max-w-full w-auto rounded-lg object-contain bg-white"
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                hasFigurePlaceholder ? 'bg-amber-100 text-amber-700' : 'bg-white text-slate-500 border border-slate-200'
              }`}
            >
              {isProcessing ? <Loader2 size={14} className="animate-spin text-blue-600" /> : <ImageIcon size={14} />}
            </div>
            <div className="min-w-0">
              <div className={`text-[11px] font-bold truncate ${hasFigurePlaceholder ? 'text-amber-900' : 'text-slate-700'}`}>
                {isProcessing
                  ? 'Đang tối ưu & gắn ảnh...'
                  : hasFigurePlaceholder
                  ? 'Câu có vị trí hình vẽ — Bấm vào đây rồi nhấn Ctrl + V để dán ảnh minh họa'
                  : 'Chưa có ảnh minh họa — Bấm vào đây nhấn Ctrl + V, kéo thả hoặc tải ảnh'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={isProcessing}
              onClick={handleClipboardButtonClick}
              className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
              title="Dán ảnh từ Clipboard"
            >
              <ClipboardPaste size={12} />
              <span>Dán ảnh</span>
            </button>
            <button
              type="button"
              disabled={isProcessing}
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
              title="Chọn tệp ảnh từ máy tính"
            >
              <Upload size={12} />
              <span>Chọn ảnh</span>
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div className="mt-2 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
          {feedback}
        </div>
      )}
    </div>
  );
};

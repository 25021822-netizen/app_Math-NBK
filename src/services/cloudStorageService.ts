import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from '../lib/firebase';

export interface CloudPdfUploadResult {
  downloadUrl: string;
  storagePath: string;
  sizeBytes: number;
}

function sanitizeSegment(raw: string, fallback: string, maxLen: number = 48): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9\u00C0-\u1EF9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return cleaned || fallback;
}

function mapFirebaseStorageError(err: any): string {
  const code = String(err?.code || '');
  const message = String(err?.message || '');

  if (code === 'storage/unauthorized') {
    return 'Firebase Storage đang chặn quyền tải lên (storage/unauthorized). Vui lòng mở Firebase Console > Storage > Rules để bật quyền lưu cho thư mục lesson_pdfs/ (hoặc bấm lưu tạm lên Máy chủ ứng dụng).';
  }
  if (code === 'storage/bucket-not-found' || code === 'storage/project-not-found') {
    return 'Dự án chưa kích hoạt Firebase Storage. Vui lòng vào Firebase Console > Build > Storage > Get started để bật kho lưu trữ đám mây.';
  }
  if (code === 'storage/quota-exceeded') {
    return 'Kho Firebase Storage đã đạt giới hạn dung lượng miễn phí.';
  }
  if (code === 'storage/retry-limit-exceeded' || code === 'storage/canceled') {
    return 'Hết thời gian kết nối tới Firebase Storage (có thể Storage chưa được bật hoặc chưa cấu hình quyền trên Firebase Console).';
  }
  return message || 'Không thể tải tệp PDF lên Firebase Storage.';
}

export function isFirebaseStorageConfigured(): boolean {
  return Boolean(storage);
}

export async function uploadLessonPdfToFirebaseStorage(
  pdfBlob: Blob,
  options: {
    classId: string;
    fileName: string;
    onProgress?: (percent: number) => void;
  }
): Promise<CloudPdfUploadResult> {
  if (!storage) {
    throw new Error(
      'Chưa cấu hình bucket Firebase Storage trong firebase-applet-config.json.'
    );
  }

  // Prevent Firebase's default 10-minute retry hang when Storage bucket is not yet enabled
  storage.maxUploadRetryTime = 12000;
  storage.maxOperationRetryTime = 12000;

  const safeClass = sanitizeSegment(options.classId, 'general', 40);
  const rawName = options.fileName.replace(/\.pdf$/i, '');
  const safeFile = `${sanitizeSegment(rawName, 'bai_chua', 64)}.pdf`;
  const uniquePrefix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const storagePath = `lesson_pdfs/${safeClass}/${uniquePrefix}_${safeFile}`;
  const fileRef = ref(storage, storagePath);

  return new Promise<CloudPdfUploadResult>((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, pdfBlob, {
      contentType: 'application/pdf',
      customMetadata: {
        classId: safeClass,
        originalFileName: safeFile,
      },
    });

    let settled = false;
    let lastProgressAt = Date.now();

    const stallWatcher = window.setInterval(() => {
      if (settled) return;
      if (Date.now() - lastProgressAt > 15000) {
        settled = true;
        window.clearInterval(stallWatcher);
        try {
          task.cancel();
        } catch {}
        reject(
          new Error(
            'Không nhận được phản hồi từ Firebase Storage (có thể Storage chưa được kích hoạt trên Firebase Console).'
          )
        );
      }
    }, 2000);

    task.on(
      'state_changed',
      (snapshot) => {
        lastProgressAt = Date.now();
        if (snapshot.totalBytes > 0 && options.onProgress) {
          const pct = Math.min(
            99,
            Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
          );
          options.onProgress(pct);
        }
      },
      (err) => {
        if (settled) return;
        settled = true;
        window.clearInterval(stallWatcher);
        reject(new Error(mapFirebaseStorageError(err)));
      },
      async () => {
        if (settled) return;
        settled = true;
        window.clearInterval(stallWatcher);
        try {
          options.onProgress?.(100);
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({
            downloadUrl,
            storagePath,
            sizeBytes: pdfBlob.size,
          });
        } catch (err) {
          reject(new Error(mapFirebaseStorageError(err)));
        }
      }
    );
  });
}

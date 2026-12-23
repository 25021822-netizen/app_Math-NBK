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

let cachedBucketProbe: { available: boolean; reason?: string; checkedAt: number } | null = null;

function mapFirebaseStorageError(err: any): string {
  const code = String(err?.code || '');
  const message = String(err?.message || '');

  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
    return 'Firebase Storage đang chặn quyền tải lên (storage/unauthorized). Vui lòng mở Firebase Console > Storage > Rules để bật quyền lưu cho thư mục lesson_pdfs/.';
  }
  if (
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    message.includes('404')
  ) {
    cachedBucketProbe = {
      available: false,
      reason: 'Dự án chưa kích hoạt Firebase Storage (404).',
      checkedAt: Date.now(),
    };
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

export async function probeFirebaseStorageAvailability(forceRefresh = false): Promise<{
  available: boolean;
  reason?: string;
}> {
  if (!storage) {
    return {
      available: false,
      reason: 'Chưa cấu hình bucket Firebase Storage trong firebase-applet-config.json.',
    };
  }
  const bucket = String(storage.app?.options?.storageBucket || '').trim();
  if (!bucket) {
    return {
      available: false,
      reason: 'Thiếu thông tin storageBucket trong cấu hình Firebase.',
    };
  }

  if (
    !forceRefresh &&
    cachedBucketProbe &&
    Date.now() - cachedBucketProbe.checkedAt < 60_000
  ) {
    return { available: cachedBucketProbe.available, reason: cachedBucketProbe.reason };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?maxResults=1`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);

    if (res.status === 404) {
      cachedBucketProbe = {
        available: false,
        reason: 'Dự án Firebase chưa kích hoạt Firebase Storage (bucket trả về 404). Vui lòng bật Storage trong Firebase Console.',
        checkedAt: Date.now(),
      };
      return { available: false, reason: cachedBucketProbe.reason };
    }

    // HTTP 200 or 401/403 means bucket exists (rules determine upload permission)
    cachedBucketProbe = {
      available: true,
      checkedAt: Date.now(),
    };
    return { available: true };
  } catch {
    return { available: true };
  }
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

  // Fail fast if Firebase Storage bucket has not been enabled yet (HTTP 404)
  const probe = await probeFirebaseStorageAvailability();
  if (!probe.available) {
    throw new Error(probe.reason || 'Dự án chưa kích hoạt Firebase Storage.');
  }

  // Prevent Firebase's default 10-minute retry hang when Storage rules/bucket reject
  storage.maxUploadRetryTime = 8000;
  storage.maxOperationRetryTime = 8000;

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
    let hasReceivedProgress = false;

    const stallWatcher = window.setInterval(() => {
      if (settled) return;
      const idleLimit = hasReceivedProgress ? 18000 : 9000;
      if (Date.now() - lastProgressAt > idleLimit) {
        settled = true;
        window.clearInterval(stallWatcher);
        try {
          task.cancel();
        } catch {}
        reject(
          new Error(
            'Không nhận được phản hồi từ Firebase Storage (có thể Storage chưa được kích hoạt hoặc chưa cấu hình Rules trên Firebase Console).'
          )
        );
      }
    }, 1500);

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.bytesTransferred > 0) {
          hasReceivedProgress = true;
        }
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

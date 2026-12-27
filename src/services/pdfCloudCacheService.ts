import { doc, getDoc, getDocFromServer, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

const MAX_CLOUD_PDF_BYTES = 3.5 * 1024 * 1024;
const CHUNK_CHAR_SIZE = 450_000;
const PDF_META_PREFIX = 'pdf_doc_';
const PDF_CHUNK_PREFIX = 'pdf_chunk_';

const resolvedPdfCache = new Map<string, Blob>();

export function extractFsPdfId(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('fspdf://')) {
    const id = url.slice('fspdf://'.length).trim();
    return id || null;
  }
  const match = url.match(/[?&]fsPdf=([^&#]+)/);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  return null;
}

export function attachFsPdfParam(fileUrl: string, pdfId: string): string {
  if (!fileUrl || !pdfId) return fileUrl;
  if (extractFsPdfId(fileUrl)) return fileUrl;
  const sep = fileUrl.includes('?') ? '&' : '?';
  return `${fileUrl}${sep}fsPdf=${encodeURIComponent(pdfId)}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Không đọc được dữ liệu PDF.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error('Lỗi đọc dữ liệu PDF.'));
    reader.readAsDataURL(blob);
  });
}

function base64ToPdfBlob(base64: string): Blob {
  const binaryStr = atob(base64);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'application/pdf' });
}

/**
 * Best-effort chunked backup of uploaded PDF into Firestore `meta/` collection
 * so PDFs remain accessible across container restarts, Vercel cold starts, and devices.
 * Never throws: returns pdfId on success or null on failure/too large.
 */
export async function backupPdfBlobToFirestore(
  pdfBlob: Blob,
  fileName: string
): Promise<string | null> {
  if (!pdfBlob || pdfBlob.size === 0 || pdfBlob.size > MAX_CLOUD_PDF_BYTES) {
    return null;
  }

  try {
    const base64 = await blobToBase64(pdfBlob);
    if (!base64) return null;

    const totalChunks = Math.ceil(base64.length / CHUNK_CHAR_SIZE);
    if (totalChunks <= 0 || totalChunks > 14) return null;

    const pdfId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    // Write chunks in small sequential batches to avoid saturating Firestore write queue
    const BATCH_SIZE = 3;
    for (let i = 0; i < totalChunks; i += BATCH_SIZE) {
      const batchPromises: Promise<void>[] = [];
      for (let j = i; j < Math.min(i + BATCH_SIZE, totalChunks); j++) {
        const start = j * CHUNK_CHAR_SIZE;
        const data = base64.slice(start, start + CHUNK_CHAR_SIZE);
        batchPromises.push(
          setDoc(doc(db, 'meta', `${PDF_CHUNK_PREFIX}${pdfId}_${j}`), {
            pdfId,
            index: j,
            data,
          })
        );
      }
      await Promise.all(batchPromises);
    }

    await setDoc(doc(db, 'meta', `${PDF_META_PREFIX}${pdfId}`), {
      id: pdfId,
      fileName: fileName || 'tai_lieu.pdf',
      mimeType: 'application/pdf',
      sizeBytes: pdfBlob.size,
      totalChunks,
      createdAt: new Date().toISOString(),
    });

    resolvedPdfCache.set(pdfId, pdfBlob.type === 'application/pdf' ? pdfBlob : new Blob([pdfBlob], { type: 'application/pdf' }));
    return pdfId;
  } catch (err) {
    console.warn('[pdfCloudCacheService] Không thể sao lưu dự phòng PDF lên Firestore:', err);
    return null;
  }
}

export async function fetchPdfBlobFromFirestore(pdfId: string): Promise<Blob | null> {
  if (!pdfId) return null;
  const cached = resolvedPdfCache.get(pdfId);
  if (cached) return cached;

  try {
    const manifestRef = doc(db, 'meta', `${PDF_META_PREFIX}${pdfId}`);
    let manifestSnap = await getDoc(manifestRef).catch(() => null);
    if (!manifestSnap || !manifestSnap.exists()) {
      manifestSnap = await getDocFromServer(manifestRef).catch(() => null);
    }
    if (!manifestSnap || !manifestSnap.exists()) return null;

    const totalChunks = Number(manifestSnap.data()?.totalChunks || 0);
    if (!Number.isFinite(totalChunks) || totalChunks <= 0 || totalChunks > 20) return null;

    const chunkPromises: Promise<string | null>[] = [];
    for (let i = 0; i < totalChunks; i++) {
      const cRef = doc(db, 'meta', `${PDF_CHUNK_PREFIX}${pdfId}_${i}`);
      chunkPromises.push(
        (async () => {
          let snap = await getDoc(cRef).catch(() => null);
          if (!snap || !snap.exists()) {
            snap = await getDocFromServer(cRef).catch(() => null);
          }
          const data = snap?.exists() ? snap.data()?.data : null;
          return typeof data === 'string' && data.length > 0 ? data : null;
        })()
      );
    }

    const parts = await Promise.all(chunkPromises);
    if (parts.some((p) => !p)) return null;

    const fullBase64 = parts.join('');
    const blob = base64ToPdfBlob(fullBase64);
    if (blob.size > 0) {
      resolvedPdfCache.set(pdfId, blob);
      return blob;
    }
    return null;
  } catch (err) {
    console.warn('[pdfCloudCacheService] Lỗi khôi phục PDF từ Firestore:', err);
    return null;
  }
}

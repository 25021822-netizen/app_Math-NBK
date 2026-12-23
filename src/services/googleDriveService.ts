import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import { auth, resolvedFirebaseProjectId } from '../lib/firebase';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;
export const DEFAULT_DRIVE_FOLDER_NAME = 'Math&NBK - Bài chữa & Tài liệu';

export interface GoogleDriveAccountInfo {
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export interface UploadedDriveFileResult {
  id: string;
  name: string;
  webViewLink: string;
  webContentLink: string;
  previewUrl: string;
  downloadUrl: string;
  sizeBytes?: number;
}

// In-memory OAuth token cache ONLY (never persisted to localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;
let cachedAccount: GoogleDriveAccountInfo | null = null;
let cachedFirebaseUid: string | null = null;
let isSigningIn = false;

function isTokenStillValid(): boolean {
  if (!cachedAccessToken) return false;
  if (cachedTokenExpiresAt > 0 && Date.now() >= cachedTokenExpiresAt) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    return false;
  }
  return true;
}

export function clearGoogleDriveTokenCache(): void {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
}

export function getGoogleDriveAccessToken(): string | null {
  return isTokenStillValid() ? cachedAccessToken : null;
}

export function getGoogleDriveAccountInfo(): GoogleDriveAccountInfo | null {
  return isTokenStillValid() ? cachedAccount : null;
}

export function initGoogleDriveAuth(
  onAuthSuccess?: (user: User, token: string, account: GoogleDriveAccountInfo) => void,
  onAuthCleared?: () => void
): Unsubscribe {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (isTokenStillValid() && cachedAccessToken) {
      // Only clear if Firebase switched to a different authenticated user
      if (user && cachedFirebaseUid && user.uid !== cachedFirebaseUid && !isSigningIn) {
        clearGoogleDriveTokenCache();
        cachedAccount = null;
        cachedFirebaseUid = null;
        onAuthCleared?.();
        return;
      }
      if (user) {
        const account: GoogleDriveAccountInfo = {
          email: user.email || cachedAccount?.email || null,
          displayName: user.displayName || cachedAccount?.displayName || null,
          photoURL: user.photoURL || cachedAccount?.photoURL || null,
        };
        cachedAccount = account;
        onAuthSuccess?.(user, cachedAccessToken, account);
      }
      return;
    }

    if (!isSigningIn) {
      clearGoogleDriveTokenCache();
      cachedAccount = null;
      cachedFirebaseUid = null;
      onAuthCleared?.();
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
  account: GoogleDriveAccountInfo;
}> {
  try {
    isSigningIn = true;
    const driveProvider = new GoogleAuthProvider();
    for (const scope of DRIVE_SCOPES) {
      driveProvider.addScope(scope);
    }
    driveProvider.setCustomParameters({
      prompt: 'select_account consent',
      include_granted_scopes: 'true',
    });

    const result = await signInWithPopup(auth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Google không trả về mã truy cập Drive (có thể bạn chưa tick quyền truy cập Google Drive). Vui lòng thử lại và nhấn "Cho phép".'
      );
    }

    cachedAccessToken = credential.accessToken;
    // Google OAuth access tokens typically expire in 60 minutes; cache for 50 minutes safely
    cachedTokenExpiresAt = Date.now() + 50 * 60 * 1000;
    cachedFirebaseUid = result.user.uid;
    const account: GoogleDriveAccountInfo = {
      email: result.user.email,
      displayName: result.user.displayName,
      photoURL: result.user.photoURL,
    };
    cachedAccount = account;
    return {
      user: result.user,
      accessToken: cachedAccessToken,
      account,
    };
  } catch (error: any) {
    const code = String(error?.code || '').toLowerCase();
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.');
    }
    if (code === 'auth/popup-blocked') {
      const inIframe =
        typeof window !== 'undefined' &&
        (() => {
          try {
            return window.self !== window.top;
          } catch {
            return true;
          }
        })();
      throw new Error(
        inIframe
          ? 'Trình duyệt hoặc khung xem trước đang chặn cửa sổ bật lên (pop-up). Hãy mở trang ở tab mới hoặc cho phép pop-up rồi thử lại!'
          : 'Trình duyệt đang chặn cửa sổ bật lên (pop-up). Vui lòng cho phép pop-up và thử lại.'
      );
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      throw new Error(
        'Môi trường trình duyệt này không hỗ trợ cửa sổ đăng nhập Google Drive. Vui lòng mở trang ở tab trình duyệt mới.'
      );
    }
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      throw new Error(
        `Tên miền "${host}" chưa được cấp phép trong Firebase Auth Authorized Domains (Project: ${resolvedFirebaseProjectId || 'Firebase'}). Vui lòng thêm tên miền này trong Firebase Console → Authentication → Settings → Authorized domains.`
      );
    }
    if (code === 'auth/network-request-failed') {
      throw new Error('Lỗi kết nối mạng khi đăng nhập Google Drive. Vui lòng kiểm tra Internet và thử lại.');
    }
    throw new Error(error?.message || 'Không thể kết nối tài khoản Google Drive.');
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleDrive(): Promise<void> {
  const tokenToRevoke = cachedAccessToken;
  clearGoogleDriveTokenCache();
  cachedAccount = null;
  cachedFirebaseUid = null;

  // Revoke only the in-memory Google Drive access token — do NOT sign the user out of the app's Firebase session
  if (tokenToRevoke) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
    } catch {
      // Token has already been cleared from memory
    }
  }
}

export function isDriveAuthExpiredError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '');
  return msg.includes('hết hạn') || msg.includes('401') || msg.includes('UNAUTHENTICATED');
}

async function parseDriveError(res: Response, fallbackMsg: string): Promise<string> {
  if (res.status === 401) {
    clearGoogleDriveTokenCache();
    cachedAccount = null;
    return 'Phiên kết nối Google Drive đã hết hạn (HTTP 401). Vui lòng đăng nhập lại Google Drive.';
  }
  try {
    const data = await res.json();
    const apiMsg = String(data?.error?.message || '');
    const reason = String(data?.error?.errors?.[0]?.reason || '');
    if (res.status === 403 && (reason === 'accessNotConfigured' || apiMsg.includes('has not been used in project') || apiMsg.includes('disabled'))) {
      return `Google Drive API chưa được bật trong Google Cloud project (${resolvedFirebaseProjectId || 'dự án'}). Vui lòng bật "Google Drive API" trong Google Cloud Console hoặc chọn "Máy chủ web".`;
    }
    if (res.status === 403 && (reason === 'insufficientPermissions' || apiMsg.toLowerCase().includes('insufficient'))) {
      clearGoogleDriveTokenCache();
      return 'Tài khoản chưa cấp đủ quyền Google Drive. Vui lòng ngắt kết nối và nhấn "Sign in with Google", sau đó tích chọn quyền truy cập Drive.';
    }
    if (apiMsg) return `${fallbackMsg}: ${apiMsg}`;
  } catch {}
  return `${fallbackMsg} (HTTP ${res.status})`;
}

export async function findOrCreateDriveFolder(
  accessToken: string,
  folderName: string = DEFAULT_DRIVE_FOLDER_NAME
): Promise<string | null> {
  const safeName = folderName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and trashed=false and name='${safeName}'`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!searchRes.ok) {
    throw new Error(await parseDriveError(searchRes, 'Không thể kiểm tra thư mục trên Google Drive'));
  }

  const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (Array.isArray(searchData.files) && searchData.files.length > 0 && searchData.files[0]?.id) {
    return searchData.files[0].id;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  if (!createRes.ok) {
    throw new Error(await parseDriveError(createRes, 'Không thể tạo thư mục trên Google Drive'));
  }

  const created = (await createRes.json()) as { id?: string };
  return created.id || null;
}

export async function uploadPdfToGoogleDrive(
  accessToken: string,
  options: {
    fileName: string;
    pdfBlob: Blob;
    folderId?: string | null;
    description?: string;
  }
): Promise<UploadedDriveFileResult> {
  const cleanName = (options.fileName || 'bai_hoc.pdf').trim();
  const metadata: Record<string, unknown> = {
    name: cleanName.toLowerCase().endsWith('.pdf') ? cleanName : `${cleanName}.pdf`,
    mimeType: 'application/pdf',
  };
  if (options.folderId) {
    metadata.parents = [options.folderId];
  }
  if (options.description) {
    metadata.description = options.description;
  }

  // Google Drive v3 uploadType=multipart strictly requires multipart/related (NOT FormData / multipart/form-data)
  const boundary = `mathnbk_drive_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const metadataPart =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/pdf\r\n\r\n';
  const closingPart = `\r\n--${boundary}--`;
  const pdfBinary = options.pdfBlob.type === 'application/pdf'
    ? options.pdfBlob
    : new Blob([options.pdfBlob], { type: 'application/pdf' });
  const multipartBody = new Blob([metadataPart, pdfBinary, closingPart], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,webContentLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!uploadRes.ok) {
    throw new Error(await parseDriveError(uploadRes, 'Không thể tải tệp PDF lên Google Drive'));
  }

  const data = (await uploadRes.json()) as {
    id: string;
    name?: string;
    webViewLink?: string;
    webContentLink?: string;
    size?: string;
  };

  if (!data.id) {
    throw new Error('Google Drive không trả về mã tệp hợp lệ sau khi tải lên.');
  }

  const fileId = data.id;
  const viewUrl = data.webViewLink || `https://drive.google.com/file/d/${fileId}/view`;
  const previewUrl = `https://drive.google.com/file/d/${fileId}/preview`;
  const downloadUrl =
    data.webContentLink || `https://drive.google.com/uc?export=download&id=${fileId}`;

  return {
    id: fileId,
    name: data.name || (metadata.name as string),
    webViewLink: viewUrl,
    webContentLink: downloadUrl,
    previewUrl,
    downloadUrl,
    sizeBytes: data.size ? Number(data.size) : options.pdfBlob.size,
  };
}

export async function shareDriveFileAnyoneReader(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );

  if (!res.ok) {
    throw new Error(await parseDriveError(res, 'Đã tải file lên Drive nhưng chưa bật được quyền chia sẻ liên kết'));
  }
}

export function extractGoogleDriveFileId(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.includes('drive.google.com') && !trimmed.includes('docs.google.com')) {
    return null;
  }

  const filePathMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (filePathMatch?.[1]) return filePathMatch[1];

  const queryIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (queryIdMatch?.[1]) return queryIdMatch[1];

  return null;
}

export function isGoogleDriveUrl(rawUrl?: string): boolean {
  return Boolean(extractGoogleDriveFileId(rawUrl));
}

export function toGoogleDrivePreviewUrl(rawUrl?: string): string | null {
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (!fileId) return null;
  return `https://drive.google.com/file/d/${fileId}/preview`;
}

export function toGoogleDriveDownloadUrl(rawUrl?: string): string | null {
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (!fileId) return null;
  return `https://drive.google.com/uc?export=download&id=${fileId}`;
}

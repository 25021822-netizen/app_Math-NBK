import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const runtimeSecretKey =
  typeof window !== 'undefined' &&
  typeof (window as Window & { __RUNTIME_FIREBASE_API_KEY__?: unknown }).__RUNTIME_FIREBASE_API_KEY__ === 'string'
    ? ((window as Window & { __RUNTIME_FIREBASE_API_KEY__?: string }).__RUNTIME_FIREBASE_API_KEY__ || '').trim()
    : '';
const buildSecretKey = (import.meta.env.VITE_FIREBASE_API_KEY || '').trim();
const fallbackKey = ((firebaseConfig as { apiKey?: string }).apiKey || '').trim();
const resolvedApiKey = runtimeSecretKey || buildSecretKey || fallbackKey;

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  apiKey: resolvedApiKey,
};

export const app = initializeApp(resolvedFirebaseConfig);
export const db = getFirestore(app, resolvedFirebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage: FirebaseStorage | null = (() => {
  try {
    return resolvedFirebaseConfig.storageBucket ? getStorage(app) : null;
  } catch {
    return null;
  }
})();

export interface GooglePopupAuthResult {
  idToken: string;
  uid: string;
  email: string;
  name: string;
  avatar: string;
}

export function mapFirebaseGoogleAuthError(err: any): string {
  const code = String(err?.code || '').toLowerCase();
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Bạn đã đóng cửa sổ chọn tài khoản Google. Vui lòng thử lại khi sẵn sàng!';
  }
  if (code === 'auth/popup-blocked') {
    return 'Trình duyệt đang chặn cửa sổ bật lên (Popup). Vui lòng cho phép mở popup cho trang này rồi thử lại!';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `Tên miền "${host}" chưa được cấp phép trong Firebase Auth Authorized Domains.`;
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Nhà cung cấp đăng nhập Google chưa được bật trong Firebase Authentication.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Lỗi kết nối mạng khi xác thực Google. Vui lòng kiểm tra Internet và thử lại!';
  }
  return err?.message || 'Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại!';
}

export async function signInWithGooglePopup(): Promise<GooglePopupAuthResult> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  const idToken = await cred.user.getIdToken();
  return {
    idToken,
    uid: cred.user.uid,
    email: (cred.user.email || '').trim().toLowerCase(),
    name: (cred.user.displayName || '').trim(),
    avatar: (cred.user.photoURL || '').trim(),
  };
}

export async function signOutFirebaseAuth(): Promise<void> {
  try {
    await signOut(auth);
  } catch {}
}

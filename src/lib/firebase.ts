import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

interface RuntimeFirebaseConfigOverrides {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

const runtimeWindow =
  typeof window !== 'undefined'
    ? (window as Window & {
        __RUNTIME_FIREBASE_API_KEY__?: unknown;
        __RUNTIME_FIREBASE_CONFIG__?: unknown;
      })
    : undefined;

const runtimeOverrides: RuntimeFirebaseConfigOverrides =
  runtimeWindow &&
  runtimeWindow.__RUNTIME_FIREBASE_CONFIG__ &&
  typeof runtimeWindow.__RUNTIME_FIREBASE_CONFIG__ === 'object'
    ? (runtimeWindow.__RUNTIME_FIREBASE_CONFIG__ as RuntimeFirebaseConfigOverrides)
    : {};

const pickConfigField = (
  runtimeVal: unknown,
  envVal: unknown,
  fallbackVal: unknown
): string => {
  const candidates = [runtimeVal, envVal, fallbackVal];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
};

const runtimeSecretKey =
  runtimeWindow && typeof runtimeWindow.__RUNTIME_FIREBASE_API_KEY__ === 'string'
    ? runtimeWindow.__RUNTIME_FIREBASE_API_KEY__.trim()
    : '';

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  apiKey: pickConfigField(
    runtimeSecretKey || runtimeOverrides.apiKey,
    import.meta.env.VITE_FIREBASE_API_KEY,
    (firebaseConfig as { apiKey?: string }).apiKey
  ),
  authDomain: pickConfigField(
    runtimeOverrides.authDomain,
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    (firebaseConfig as { authDomain?: string }).authDomain
  ),
  projectId: pickConfigField(
    runtimeOverrides.projectId,
    import.meta.env.VITE_FIREBASE_PROJECT_ID,
    (firebaseConfig as { projectId?: string }).projectId
  ),
  storageBucket: pickConfigField(
    runtimeOverrides.storageBucket,
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    (firebaseConfig as { storageBucket?: string }).storageBucket
  ),
  messagingSenderId: pickConfigField(
    runtimeOverrides.messagingSenderId,
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    (firebaseConfig as { messagingSenderId?: string }).messagingSenderId
  ),
  appId: pickConfigField(
    runtimeOverrides.appId,
    import.meta.env.VITE_FIREBASE_APP_ID,
    (firebaseConfig as { appId?: string }).appId
  ),
  firestoreDatabaseId: pickConfigField(
    runtimeOverrides.firestoreDatabaseId,
    import.meta.env.VITE_FIREBASE_DATABASE_ID,
    (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId
  ),
};

export const resolvedFirebaseProjectId = resolvedFirebaseConfig.projectId;
export const resolvedFirebaseAuthDomain = resolvedFirebaseConfig.authDomain;
export const firebaseAuthorizedDomainsConsoleUrl = resolvedFirebaseProjectId
  ? `https://console.firebase.google.com/project/${encodeURIComponent(
      resolvedFirebaseProjectId
    )}/authentication/settings`
  : 'https://console.firebase.google.com/';

export const app = initializeApp(resolvedFirebaseConfig);
export const db = resolvedFirebaseConfig.firestoreDatabaseId
  ? getFirestore(app, resolvedFirebaseConfig.firestoreDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);
export const storage: FirebaseStorage | null = (() => {
  try {
    return resolvedFirebaseConfig.storageBucket ? getStorage(app) : null;
  } catch {
    return null;
  }
})();

const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

const GOOGLE_REDIRECT_SOURCE_KEY = 'mathnbk_google_redirect_source';

export interface GooglePopupAuthResult {
  idToken: string;
  uid: string;
  email: string;
  name: string;
  avatar: string;
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isFirebasePopupBlockedError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment'
  );
}

export function isFirebaseUnauthorizedDomainError(err: any): boolean {
  return String(err?.code || '').toLowerCase() === 'auth/unauthorized-domain';
}

export function mapFirebaseGoogleAuthError(err: any): string {
  const code = String(err?.code || '').toLowerCase();
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Bạn đã đóng cửa sổ chọn tài khoản Google. Vui lòng thử lại khi sẵn sàng!';
  }
  if (code === 'auth/popup-blocked') {
    return isRunningInIframe()
      ? 'Khung xem trước hoặc trình duyệt đang chặn cửa sổ bật lên (Popup). Vui lòng mở trang ở tab mới hoặc cho phép popup để đăng nhập bằng Google!'
      : 'Trình duyệt đang chặn cửa sổ bật lên (Popup). Hệ thống sẽ chuyển sang đăng nhập trực tiếp bằng Google!';
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return 'Trình duyệt hiện tại không hỗ trợ cửa sổ đăng nhập Google (Popup). Vui lòng mở trang ở tab mới hoặc cho phép chuyển hướng!';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `Tên miền "${host}" chưa được cấp phép trong Firebase Auth Authorized Domains (Project: ${resolvedFirebaseProjectId || 'Firebase'}).`;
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
  const cred = await signInWithPopup(auth, googleAuthProvider);
  const idToken = await cred.user.getIdToken();
  return {
    idToken,
    uid: cred.user.uid,
    email: (cred.user.email || '').trim().toLowerCase(),
    name: (cred.user.displayName || '').trim(),
    avatar: (cred.user.photoURL || '').trim(),
  };
}

export async function startGoogleRedirectSignIn(source: 'login' | 'register'): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(GOOGLE_REDIRECT_SOURCE_KEY, source);
    } catch {}
  }
  await signInWithRedirect(auth, googleAuthProvider);
}

export async function consumeGoogleRedirectResult(): Promise<{
  result: GooglePopupAuthResult;
  source: 'login' | 'register';
} | null> {
  const cred = await getRedirectResult(auth);
  let source: 'login' | 'register' = 'login';
  if (typeof window !== 'undefined') {
    try {
      const saved = window.sessionStorage.getItem(GOOGLE_REDIRECT_SOURCE_KEY);
      if (saved === 'register' || saved === 'login') {
        source = saved;
      }
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_SOURCE_KEY);
    } catch {}
  }
  if (!cred?.user) return null;
  const idToken = await cred.user.getIdToken();
  return {
    source,
    result: {
      idToken,
      uid: cred.user.uid,
      email: (cred.user.email || '').trim().toLowerCase(),
      name: (cred.user.displayName || '').trim(),
      avatar: (cred.user.photoURL || '').trim(),
    },
  };
}

export async function signOutFirebaseAuth(): Promise<void> {
  try {
    await signOut(auth);
  } catch {}
}

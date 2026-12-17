import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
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

export interface GooglePopupAuthResult {
  idToken: string;
  uid: string;
  email: string;
  name: string;
  avatar: string;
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
    return 'Trình duyệt đang chặn cửa sổ bật lên (Popup). Vui lòng cho phép mở popup cho trang này rồi thử lại!';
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

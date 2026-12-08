/**
 * Math&NBK - Push Notification & Sound Service
 * Quản lý thông báo đẩy (Web Push Notifications API) và âm thanh báo hiệu
 * Đảm bảo hoàn toàn độc lập theo từng tài khoản người dùng (per-user isolation)
 */

export interface PushNotificationItem {
  id: string;
  userId?: string;
  title: string;
  message: string;
  type: 'exam_published' | 'lesson_published' | 'exam_graded' | 'chat_message' | 'system' | 'error';
  timestamp: string;
  isRead: boolean;
  targetTab?: string;
  targetClassId?: string;
  lessonId?: string;
  examId?: string;
  actionLabel?: string;
  score?: number;
  isMuted?: boolean;
}

const NOTIFICATION_ENABLED_PREFIX = 'math_nbk_notifications_enabled';
const NOTIFICATION_SOUND_PREFIX = 'math_nbk_notification_sound_enabled';

let activeNotificationUserId: string | null = null;

export const normalizeNotificationUserId = (userId?: string | null): string =>
  typeof userId === 'string' ? userId.trim().toLowerCase() : '';

const resolveEffectiveUserId = (userId?: string | null): string =>
  normalizeNotificationUserId(userId) || activeNotificationUserId || '';

const getEnabledStorageKey = (userId?: string | null): string => {
  const uid = resolveEffectiveUserId(userId);
  return uid ? `${NOTIFICATION_ENABLED_PREFIX}_${uid}` : `${NOTIFICATION_ENABLED_PREFIX}_guest`;
};

const getSoundStorageKey = (userId?: string | null): string => {
  const uid = resolveEffectiveUserId(userId);
  return uid ? `${NOTIFICATION_SOUND_PREFIX}_${uid}` : `${NOTIFICATION_SOUND_PREFIX}_guest`;
};

export const getNotificationActiveUser = (): string | null => activeNotificationUserId;

export const setNotificationActiveUser = (userId?: string | null): void => {
  const normalized = normalizeNotificationUserId(userId) || null;
  if (activeNotificationUserId === normalized) return;
  activeNotificationUserId = normalized;
  try {
    window.dispatchEvent(
      new CustomEvent('math_nbk_notification_user_changed', {
        detail: {
          userId: normalized,
          enabled: isNotificationsEnabled(normalized),
          soundEnabled: isNotificationSoundEnabled(normalized),
        },
      })
    );
    window.dispatchEvent(
      new CustomEvent('math_nbk_notifications_toggle', {
        detail: { userId: normalized, enabled: isNotificationsEnabled(normalized) },
      })
    );
    window.dispatchEvent(
      new CustomEvent('math_nbk_sound_toggle', {
        detail: { userId: normalized, enabled: isNotificationSoundEnabled(normalized) },
      })
    );
  } catch {}
};

// Kiểm tra trạng thái cần gạt BẬT / TẮT thông báo theo từng tài khoản (mặc định BẬT - true)
export const isNotificationsEnabled = (userId?: string | null): boolean => {
  try {
    const val = localStorage.getItem(getEnabledStorageKey(userId));
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
};

// Thiết lập trạng thái cần gạt BẬT / TẮT thông báo cho riêng tài khoản hiện tại
export const setNotificationsEnabled = (enabled: boolean, userId?: string | null): void => {
  try {
    const uid = resolveEffectiveUserId(userId);
    localStorage.setItem(getEnabledStorageKey(uid), String(enabled));
    window.dispatchEvent(
      new CustomEvent('math_nbk_notifications_toggle', { detail: { enabled, userId: uid || null } })
    );
  } catch {}
};

// Kiểm tra trạng thái âm thanh chuông báo theo từng tài khoản
export const isNotificationSoundEnabled = (userId?: string | null): boolean => {
  try {
    const val = localStorage.getItem(getSoundStorageKey(userId));
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
};

// Thiết lập trạng thái âm thanh chuông báo cho riêng tài khoản hiện tại
export const setNotificationSoundEnabled = (enabled: boolean, userId?: string | null): void => {
  try {
    const uid = resolveEffectiveUserId(userId);
    localStorage.setItem(getSoundStorageKey(uid), String(enabled));
    window.dispatchEvent(
      new CustomEvent('math_nbk_sound_toggle', { detail: { enabled, userId: uid || null } })
    );
  } catch {}
};

let sharedAudioCtx: AudioContext | null = null;

// Phát âm thanh báo hiệu bằng Web Audio API (không cần tải file ngoài)
export const playNotificationChime = (
  type: 'published' | 'graded' | 'chat' | 'error' | 'general' = 'general',
  userId?: string | null
) => {
  if (!isNotificationsEnabled(userId) || !isNotificationSoundEnabled(userId)) {
    return;
  }

  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioContextClass();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (type === 'chat') {
      const now = ctx.currentTime;
      [659.25, 880.0].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.12, now + idx * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.1 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.1);
        osc.stop(now + idx * 0.1 + 0.26);
      });
    } else if (type === 'graded') {
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.12, now + idx * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.12);
        osc.stop(now + idx * 0.12 + 0.35);
      });
    } else if (type === 'published') {
      const now = ctx.currentTime;
      [698.46, 880.0].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.15, now + idx * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.1 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.1);
        osc.stop(now + idx * 0.1 + 0.3);
      });
    } else {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 800;
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  } catch {
    // Ignore audio autoplay restrictions
  }
};

// Xin quyền thông báo trình duyệt (Browser Push Notification Permission)
export const requestNotificationPermission = async (): Promise<boolean> => {
  if (!('Notification' in window)) {
    return false;
  }
  if (Notification.permission === 'granted') {
    return true;
  }
  if (Notification.permission !== 'denied') {
    const permission = await Notification.requestPermission();
    return permission === 'granted';
  }
  return false;
};

// Gửi thông báo đẩy hệ thống và trình duyệt (chỉ gắn với đúng userId sở hữu)
export const triggerPushNotification = async (
  title: string,
  options: {
    userId?: string;
    message: string;
    type: 'exam_published' | 'lesson_published' | 'exam_graded' | 'chat_message' | 'system' | 'error';
    targetTab?: string;
    targetClassId?: string;
    lessonId?: string;
    examId?: string;
    actionLabel?: string;
    score?: number;
  }
): Promise<PushNotificationItem> => {
  const ownerUserId = resolveEffectiveUserId(options.userId);
  const enabled = isNotificationsEnabled(ownerUserId);

  const newNotification: PushNotificationItem = {
    id: `notif_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
    userId: ownerUserId || undefined,
    title,
    message: options.message,
    type: options.type,
    timestamp: new Date().toISOString(),
    isRead: false,
    targetTab: options.targetTab,
    targetClassId: options.targetClassId,
    lessonId: options.lessonId,
    examId: options.examId,
    actionLabel: options.actionLabel,
    score: options.score,
    isMuted: !enabled,
  };

  if (!ownerUserId) {
    return newNotification;
  }

  // 1. Chỉ phát âm thanh chuông báo khi cần gạt thông báo của tài khoản này đang BẬT (ON)
  if (enabled) {
    playNotificationChime(
      options.type === 'chat_message'
        ? 'chat'
        : options.type === 'exam_graded'
        ? 'graded'
        : options.type === 'exam_published' || options.type === 'lesson_published'
        ? 'published'
        : options.type === 'error'
        ? 'error'
        : 'general',
      ownerUserId
    );
  }

  // 2. Chỉ gửi Web Push Notification lên trình duyệt khi cần gạt thông báo đang BẬT (ON)
  if (enabled) {
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, {
          body: options.message,
          icon: '/icon.svg',
          badge: '/icon.svg',
          tag: `${ownerUserId}_${newNotification.id}`,
        });
      }
    } catch {
      // Fallback in iframe or unsupported browsers
    }
  }

  // 3. Dispatch Custom Event để chỉ đúng tài khoản đang đăng nhập phản hồi
  try {
    const event = new CustomEvent('math_nbk_push_notification', { detail: newNotification });
    window.dispatchEvent(event);
  } catch {
    // ignore
  }

  return newNotification;
};

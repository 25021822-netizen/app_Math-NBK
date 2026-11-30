export type NameSortMode = 'default' | 'name_asc' | 'name_desc';

/**
 * Tách phần tên chính (từ cuối cùng trong họ tên tiếng Việt) để ưu tiên sắp xếp theo Tên trước,
 * sau đó mới so sánh Họ và Tên đệm.
 */
function splitVietnamesePersonName(fullName: string): {
  givenName: string;
  prefixName: string;
  normalizedFull: string;
} {
  const normalized = (fullName || '').trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return { givenName: '', prefixName: '', normalizedFull: '' };
  }
  const parts = normalized.split(' ');
  const givenName = parts[parts.length - 1];
  const prefixName = parts.slice(0, -1).join(' ');
  return { givenName, prefixName, normalizedFull: normalized };
}

/**
 * So sánh 2 họ tên tiếng Việt ưu tiên theo Tên (A→Z hoặc Z→A).
 */
export function compareVietnamesePersonNames(
  nameA: string,
  nameB: string,
  order: 'asc' | 'desc' = 'asc'
): number {
  const parsedA = splitVietnamesePersonName(nameA);
  const parsedB = splitVietnamesePersonName(nameB);
  const dir = order === 'desc' ? -1 : 1;

  if (!parsedA.normalizedFull && !parsedB.normalizedFull) return 0;
  if (!parsedA.normalizedFull) return 1 * dir;
  if (!parsedB.normalizedFull) return -1 * dir;

  const givenCmp = parsedA.givenName.localeCompare(parsedB.givenName, 'vi', {
    numeric: true,
    sensitivity: 'base',
  });
  if (givenCmp !== 0) return givenCmp * dir;

  const prefixCmp = parsedA.prefixName.localeCompare(parsedB.prefixName, 'vi', {
    numeric: true,
    sensitivity: 'base',
  });
  if (prefixCmp !== 0) return prefixCmp * dir;

  return (
    parsedA.normalizedFull.localeCompare(parsedB.normalizedFull, 'vi', {
      numeric: true,
      sensitivity: 'base',
    }) * dir
  );
}

/**
 * So sánh tiêu đề bài học hoặc chương học tiếng Việt theo thứ tự tự nhiên (VD: Bài 2 đứng trước Bài 10).
 */
export function compareTitlesNatural(
  titleA: string,
  titleB: string,
  order: 'asc' | 'desc' = 'asc'
): number {
  const normA = (titleA || '').trim().replace(/\s+/g, ' ');
  const normB = (titleB || '').trim().replace(/\s+/g, ' ');
  const dir = order === 'desc' ? -1 : 1;

  return (
    normA.localeCompare(normB, 'vi', {
      numeric: true,
      sensitivity: 'base',
    }) * dir
  );
}

export const SORT_STORAGE_KEYS = {
  LESSONS: 'math_liki_sort_lessons',
  STUDENTS: 'math_liki_sort_students',
  ADMIN_USERS: 'math_liki_sort_admin_users',
  GRADEBOOK: 'math_liki_sort_gradebook',
} as const;

export function loadPersistedSortMode(
  key: string,
  fallback: NameSortMode = 'default'
): NameSortMode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(key);
      if (saved === 'default' || saved === 'name_asc' || saved === 'name_desc') {
        return saved;
      }
    }
  } catch {}
  return fallback;
}

export function savePersistedSortMode(key: string, mode: NameSortMode): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, mode);
    }
  } catch {}
}

export type GradebookSortField = 'score' | 'time' | 'date' | 'name';
export type GradebookSortOrder = 'desc' | 'asc';

export function loadPersistedGradebookSort(): {
  field: GradebookSortField;
  order: GradebookSortOrder;
} {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SORT_STORAGE_KEYS.GRADEBOOK);
      if (raw) {
        const parsed = JSON.parse(raw);
        const validField =
          parsed?.field === 'score' ||
          parsed?.field === 'time' ||
          parsed?.field === 'date' ||
          parsed?.field === 'name';
        const validOrder = parsed?.order === 'asc' || parsed?.order === 'desc';
        if (validField && validOrder) {
          return { field: parsed.field, order: parsed.order };
        }
      }
    }
  } catch {}
  return { field: 'score', order: 'desc' };
}

export function savePersistedGradebookSort(
  field: GradebookSortField,
  order: GradebookSortOrder
): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        SORT_STORAGE_KEYS.GRADEBOOK,
        JSON.stringify({ field, order })
      );
    }
  } catch {}
}

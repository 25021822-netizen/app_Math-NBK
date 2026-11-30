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

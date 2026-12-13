import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignJustify,
  BookOpenCheck,
  Check,
  CheckSquare,
  ChevronDown,
  Copy,
  Download,
  Eraser,
  FileDown,
  FileUp,
  Grid3X3,
  ImagePlus,
  Lasso,
  Loader2,
  Maximize2,
  Menu,
  Minimize2,
  Palette,
  PenLine,
  PenTool,
  Pencil,
  Plus,
  Redo2,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  HIGHLIGHTER_COLOR_SWATCHES,
  INK_COLOR_SWATCHES,
  InkElement,
  InkImageItem,
  InkNoteBook,
  InkShapeKind,
  InkStroke,
  InkTool,
  NotePage,
  NoteSubject,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PAPER_THEME_META,
  PaperStyle,
  PaperTheme,
  isShapeTool,
} from './types';
import {
  recolorElement,
  renderPageToCanvas,
  translateElement,
} from './inkRenderer';
import { InkPageCanvas } from './InkPageCanvas';
import type { Classroom, ClassroomLesson, Exam } from '../../types/math';
import { buildExamReviewNotebook } from '../../lib/examToNotes';
import { SaveNotesAsLessonModal } from './SaveNotesAsLessonModal';

interface InkNotesViewProps {
  currentUserId: string;
  currentUserName?: string;
  pendingExamImport?: { exam: Exam; nonce: number } | null;
  onConsumePendingExamImport?: () => void;
  userRole?: 'student' | 'teacher' | 'admin';
  classrooms?: Classroom[];
  exams?: Exam[];
  lessons?: ClassroomLesson[];
  onSaveLesson?: (lesson: ClassroomLesson) => Promise<void> | void;
  onOpenSavedLesson?: (classId: string, lessonId: string) => void;
}

interface PageHistory {
  past: InkElement[][];
  future: InkElement[][];
}

const NOTE_SUBJECTS: NoteSubject[] = ['Chung', 'Toán Học', 'Vật Lý', 'Hóa Học'];

const SCRBLE_PEN_SWATCHES = [
  { color: '#dc2626', label: 'Đỏ' },
  { color: '#2563eb', label: 'Xanh dương' },
  { color: '#7c3aed', label: 'Tím' },
  { color: '#059669', label: 'Xanh lá' },
  { color: '#0f172a', label: 'Đen mực' },
];

const SCRBLE_HIGHLIGHTER_SWATCHES = HIGHLIGHTER_COLOR_SWATCHES.slice(0, 3);

function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function createBlankPage(
  paperStyle: PaperStyle = 'lined',
  paperTheme: PaperTheme = 'white'
): NotePage {
  return {
    id: createId('page'),
    paperStyle,
    paperTheme,
    elements: [],
  };
}

function createNewNotebook(
  title: string = 'Ghi chú mới',
  subject: NoteSubject = 'Toán Học',
  paperStyle: PaperStyle = 'lined',
  paperTheme: PaperTheme = 'white'
): InkNoteBook {
  const now = new Date().toISOString();
  return {
    id: createId('nb'),
    title,
    subject,
    createdAt: now,
    updatedAt: now,
    activePageIndex: 0,
    pages: [createBlankPage(paperStyle, paperTheme)],
  };
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function isNotebookEmpty(nb: InkNoteBook): boolean {
  return nb.pages.every((pg) => pg.elements.length === 0 && !pg.backgroundDataUrl);
}

function sanitizeNotebooks(rawList: unknown): InkNoteBook[] {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const cleaned: InkNoteBook[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const nb = item as Partial<InkNoteBook>;
    const rawPages = Array.isArray(nb.pages) && nb.pages.length > 0 ? nb.pages : [createBlankPage()];
    const pages: NotePage[] = rawPages.map((p) => ({
      id: typeof p?.id === 'string' && p.id ? p.id : createId('page'),
      paperStyle:
        p?.paperStyle === 'blank' ||
        p?.paperStyle === 'lined' ||
        p?.paperStyle === 'grid' ||
        p?.paperStyle === 'dots'
          ? p.paperStyle
          : 'lined',
      paperTheme:
        p?.paperTheme === 'white' ||
        p?.paperTheme === 'cream' ||
        p?.paperTheme === 'slate' ||
        p?.paperTheme === 'chalkboard'
          ? p.paperTheme
          : 'white',
      pageTitle: typeof p?.pageTitle === 'string' ? p.pageTitle : undefined,
      height:
        typeof p?.height === 'number' && Number.isFinite(p.height) && p.height >= 400
          ? p.height
          : undefined,
      backgroundDataUrl:
        typeof p?.backgroundDataUrl === 'string' && p.backgroundDataUrl.startsWith('data:image/')
          ? p.backgroundDataUrl
          : undefined,
      elements: Array.isArray(p?.elements)
        ? p.elements.filter((el): el is InkElement => {
            if (!el || typeof el !== 'object') return false;
            const kind = (el as InkElement).kind;
            if (kind === 'stroke') {
              return Array.isArray((el as InkStroke).points) && (el as InkStroke).points.length > 0;
            }
            return kind === 'shape' || kind === 'text' || kind === 'image';
          })
        : [],
    }));
    const idx =
      typeof nb.activePageIndex === 'number' && Number.isFinite(nb.activePageIndex)
        ? Math.max(0, Math.min(pages.length - 1, nb.activePageIndex))
        : 0;
    cleaned.push({
      id: typeof nb.id === 'string' && nb.id ? nb.id : createId('nb'),
      title: typeof nb.title === 'string' && nb.title.trim() ? nb.title : 'Ghi chú chưa đặt tên',
      subject:
        nb.subject === 'Chung' ||
        nb.subject === 'Toán Học' ||
        nb.subject === 'Vật Lý' ||
        nb.subject === 'Hóa Học'
          ? nb.subject
          : 'Toán Học',
      sourceExamId: typeof nb.sourceExamId === 'string' && nb.sourceExamId ? nb.sourceExamId : undefined,
      sourceExamTitle:
        typeof nb.sourceExamTitle === 'string' && nb.sourceExamTitle ? nb.sourceExamTitle : undefined,
      createdAt: typeof nb.createdAt === 'string' ? nb.createdAt : new Date().toISOString(),
      updatedAt: typeof nb.updatedAt === 'string' ? nb.updatedAt : new Date().toISOString(),
      activePageIndex: idx,
      pages,
    });
  }
  return cleaned;
}

function loadNotebooksFromStorage(key: string): InkNoteBook[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const sanitized = sanitizeNotebooks(JSON.parse(raw));
      if (sanitized.length > 0) return sanitized;
    }
  } catch {}
  return [createNewNotebook('Nháp giải bài tập #1', 'Toán Học', 'lined', 'white')];
}

const IDB_NAME = 'MathLikiInkNotesDB';
const IDB_STORE = 'notebooks';
const EMPTY_SELECTED_IDS: string[] = [];

interface NotebookIndexMeta {
  version: 2;
  activeNotebookId: string;
  order: string[];
  activePages: Record<string, number>;
  updatedAt: string;
}

let cachedIdbPromise: Promise<IDBDatabase | null> | null = null;

function openNotesIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (cachedIdbPromise) return cachedIdbPromise;

  cachedIdbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          cachedIdbPromise = null;
        };
        db.onclose = () => {
          cachedIdbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        cachedIdbPromise = null;
        resolve(null);
      };
    } catch {
      cachedIdbPromise = null;
      resolve(null);
    }
  });
  return cachedIdbPromise;
}

function isLightweightForLocalStorage(notebooks: InkNoteBook[]): boolean {
  if (notebooks.length > 3) return false;
  let totalPages = 0;
  let totalElements = 0;
  for (const nb of notebooks) {
    totalPages += nb.pages.length;
    if (totalPages > 4) return false;
    for (const pg of nb.pages) {
      if (pg.backgroundDataUrl) return false;
      totalElements += pg.elements.length;
      if (totalElements > 180) return false;
      for (const el of pg.elements) {
        if (el.kind === 'image') return false;
      }
    }
  }
  return true;
}

async function readNotebooksFromIdb(
  key: string
): Promise<{ notebooks: InkNoteBook[]; activeNotebookId?: string } | null> {
  const db = await openNotesIdb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const metaReq = store.get(`${key}::meta`);
      const legacyReq = store.get(key);

      let metaRaw: NotebookIndexMeta | null = null;
      let legacyRaw: unknown = null;

      metaReq.onsuccess = () => {
        metaRaw = (metaReq.result as NotebookIndexMeta) || null;
      };
      legacyReq.onsuccess = () => {
        legacyRaw = legacyReq.result;
      };

      tx.oncomplete = () => {
        const legacySanitized = sanitizeNotebooks(legacyRaw);
        const legacyNewest = legacySanitized.reduce(
          (m, n) => Math.max(m, Date.parse(n.updatedAt || '') || 0),
          0
        );

        if (metaRaw && metaRaw.version === 2 && Array.isArray(metaRaw.order) && metaRaw.order.length > 0) {
          try {
            const nbTx = db.transaction(IDB_STORE, 'readonly');
            const nbStore = nbTx.objectStore(IDB_STORE);
            const fetched: Array<InkNoteBook | null> = new Array(metaRaw.order.length).fill(null);

            metaRaw.order.forEach((id, i) => {
              const r = nbStore.get(`${key}::nb::${id}`);
              r.onsuccess = () => {
                const candidate = sanitizeNotebooks(r.result ? [r.result] : []);
                if (candidate[0]) {
                  const savedPageIdx = metaRaw?.activePages?.[candidate[0].id];
                  if (typeof savedPageIdx === 'number' && Number.isFinite(savedPageIdx)) {
                    candidate[0].activePageIndex = Math.max(
                      0,
                      Math.min(candidate[0].pages.length - 1, savedPageIdx)
                    );
                  }
                  fetched[i] = candidate[0];
                }
              };
            });

            nbTx.oncomplete = () => {
              const v2List = fetched.filter((x): x is InkNoteBook => Boolean(x));
              const v2Newest = v2List.reduce(
                (m, n) => Math.max(m, Date.parse(n.updatedAt || '') || 0),
                Date.parse(metaRaw?.updatedAt || '') || 0
              );
              if (v2List.length > 0 && v2Newest >= legacyNewest) {
                resolve({
                  notebooks: v2List,
                  activeNotebookId: metaRaw?.activeNotebookId,
                });
              } else if (legacySanitized.length > 0) {
                resolve({ notebooks: legacySanitized });
              } else {
                resolve(null);
              }
            };
            nbTx.onerror = () => {
              resolve(legacySanitized.length > 0 ? { notebooks: legacySanitized } : null);
            };
          } catch {
            resolve(legacySanitized.length > 0 ? { notebooks: legacySanitized } : null);
          }
        } else {
          resolve(legacySanitized.length > 0 ? { notebooks: legacySanitized } : null);
        }
      };

      tx.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeNotebooksIncrementalToIdb(
  key: string,
  notebooks: InkNoteBook[],
  dirtyIds: Set<string>,
  deletedIds: Set<string>,
  activeNotebookId: string,
  activePages: Record<string, number>
): Promise<boolean> {
  const db = await openNotesIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);

      for (const delId of deletedIds) {
        store.delete(`${key}::nb::${delId}`);
      }

      for (const nb of notebooks) {
        if (dirtyIds.has(nb.id)) {
          const savedIdx = activePages[nb.id];
          const toStore =
            typeof savedIdx === 'number' && savedIdx !== nb.activePageIndex
              ? { ...nb, activePageIndex: savedIdx }
              : nb;
          store.put(toStore, `${key}::nb::${nb.id}`);
        }
      }

      const meta: NotebookIndexMeta = {
        version: 2,
        activeNotebookId,
        order: notebooks.map((n) => n.id),
        activePages,
        updatedAt: new Date().toISOString(),
      };
      store.put(meta, `${key}::meta`);

      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

const MoreDotsIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <circle cx="3.5" cy="3.5" r="1.3" />
    <circle cx="8" cy="3.5" r="1.3" />
    <circle cx="12.5" cy="3.5" r="1.3" />
    <circle cx="3.5" cy="8" r="1.3" />
    <circle cx="8" cy="8" r="1.3" />
    <circle cx="12.5" cy="8" r="1.3" />
    <circle cx="3.5" cy="12.5" r="1.3" />
    <circle cx="8" cy="12.5" r="1.3" />
    <circle cx="12.5" cy="12.5" r="1.3" />
  </svg>
);

const PenNibIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 19l7-7 3 3-7 7-3-3z" />
    <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
    <path d="M2 2l7.586 7.586" />
    <circle cx="11" cy="11" r="2" />
  </svg>
);

type RulerGridItemId = 'text' | InkShapeKind;

const RULER_GRID_ITEMS: ReadonlyArray<{ id: RulerGridItemId; label: string }> = [
  // Row 1
  { id: 'text', label: 'Chữ & Ký hiệu Toán (T)' },
  { id: 'line', label: 'Đoạn thẳng' },
  { id: 'dashed_line', label: 'Đoạn thẳng nét đứt' },
  { id: 'dashdot_line', label: 'Đường nét gạch chấm' },
  { id: 'arrow', label: 'Mũi tên / Vectơ' },
  { id: 'double_arrow', label: 'Mũi tên hai chiều' },
  // Row 2
  { id: 'ray', label: 'Tia / Đường tròn tiếp tuyến' },
  { id: 'circle', label: 'Hình tròn' },
  { id: 'ellipse', label: 'Hình Elip / Bầu dục' },
  { id: 'capsule', label: 'Hình viên nang (Bo tròn)' },
  { id: 'rect', label: 'Hình chữ nhật / Hình vuông' },
  { id: 'triangle_right', label: 'Tam giác hướng phải' },
  // Row 3
  { id: 'triangle', label: 'Tam giác cân / đều' },
  { id: 'right_triangle', label: 'Tam giác vuông' },
  { id: 'diamond', label: 'Hình thoi' },
  { id: 'pentagon', label: 'Ngũ giác đều (5 cạnh)' },
  { id: 'hexagon', label: 'Lục giác đều (6 cạnh)' },
  { id: 'heptagon', label: 'Thất giác đều (7 cạnh)' },
  // Row 4
  { id: 'octagon', label: 'Bát giác đều (8 cạnh)' },
  { id: 'nonagon', label: 'Cửu giác đều (9 cạnh)' },
  { id: 'star', label: 'Ngôi sao 5 cánh' },
  { id: 'axes', label: 'Hệ trục tọa độ Oxy' },
  { id: 'axes3d', label: 'Hệ trục tọa độ Oxyz' },
];

function buildRegularPolygonSvgPoints(sides: number, startAngle: number = -Math.PI / 2, r: number = 7.4): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const a = startAngle + (i * 2 * Math.PI) / sides;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

function buildStarSvgPoints(): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 7.8 : 3.3;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

const ShapeGlyph: React.FC<{ shape: RulerGridItemId; size?: number }> = ({ shape, size = 20 }) => {
  if (shape === 'text') {
    return (
      <span
        aria-hidden="true"
        className="font-serif font-normal leading-none select-none"
        style={{ fontSize: Math.round(size * 1.05) }}
      >
        T
      </span>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {shape === 'line' && <line x1="5.5" y1="18.5" x2="18.5" y2="5.5" />}
      {shape === 'dashed_line' && (
        <line x1="5.5" y1="18.5" x2="18.5" y2="5.5" strokeDasharray="3.1 2.8" />
      )}
      {shape === 'dashdot_line' && (
        <line x1="5" y1="19" x2="19" y2="5" strokeDasharray="3.8 2.2 0.8 2.2" />
      )}
      {shape === 'arrow' && (
        <>
          <line x1="18.5" y1="5.5" x2="6" y2="18" />
          <polygon points="5.5,18.5 5.5,12.5 11.5,18.5" fill="currentColor" stroke="none" />
        </>
      )}
      {shape === 'double_arrow' && (
        <>
          <line x1="6.5" y1="17.5" x2="17.5" y2="6.5" />
          <polygon points="5.2,18.8 5.2,12.8 11.2,18.8" fill="currentColor" stroke="none" />
          <polygon points="18.8,5.2 12.8,5.2 18.8,11.2" fill="currentColor" stroke="none" />
        </>
      )}
      {shape === 'ray' && (
        <>
          <circle cx="9.2" cy="14.8" r="4.2" />
          <line x1="12.1" y1="11.9" x2="18.8" y2="5.2" />
        </>
      )}
      {shape === 'circle' && <circle cx="12" cy="12" r="7" />}
      {shape === 'ellipse' && <ellipse cx="12" cy="12" rx="7.6" ry="5.1" />}
      {shape === 'capsule' && <rect x="4.5" y="7.5" width="15" height="9" rx="4.5" />}
      {shape === 'rect' && <rect x="5.2" y="5.2" width="13.6" height="13.6" />}
      {shape === 'triangle_right' && <polygon points="6.5,5.2 18.5,12 6.5,18.8" />}
      {shape === 'triangle' && <polygon points="12,5.2 18.8,18.2 5.2,18.2" />}
      {shape === 'right_triangle' && <polygon points="6,5.2 6,18.5 18.5,18.5" />}
      {shape === 'diamond' && <polygon points="12,4.6 19.4,12 12,19.4 4.6,12" />}
      {shape === 'pentagon' && <polygon points={buildRegularPolygonSvgPoints(5)} />}
      {shape === 'hexagon' && <polygon points={buildRegularPolygonSvgPoints(6, 0)} />}
      {shape === 'heptagon' && <polygon points={buildRegularPolygonSvgPoints(7)} />}
      {shape === 'octagon' && <polygon points={buildRegularPolygonSvgPoints(8, Math.PI / 8)} />}
      {shape === 'nonagon' && <polygon points={buildRegularPolygonSvgPoints(9)} />}
      {shape === 'star' && <polygon points={buildStarSvgPoints()} />}
      {shape === 'axes' && (
        <>
          <line x1="12" y1="20" x2="12" y2="4.5" />
          <polyline points="9.2,7.2 12,4.2 14.8,7.2" />
          <line x1="4" y1="12" x2="19.5" y2="12" />
          <polyline points="16.8,9.2 19.8,12 16.8,14.8" />
          <text
            x="14.2"
            y="19.2"
            fontSize="5.8"
            fontWeight="700"
            fill="currentColor"
            stroke="none"
          >
            xy
          </text>
        </>
      )}
      {shape === 'axes3d' && (
        <>
          <line x1="10" y1="14" x2="10" y2="4.2" />
          <polyline points="7.6,6.8 10,4 12.4,6.8" />
          <line x1="10" y1="14" x2="20" y2="14" />
          <polyline points="17.4,11.6 20.2,14 17.4,16.4" />
          <line x1="10" y1="14" x2="4.2" y2="19.8" />
          <polyline points="4.2,16.4 4,20 7.6,19.8" />
          <text
            x="12.5"
            y="9.2"
            fontSize="5.4"
            fontWeight="700"
            fill="currentColor"
            stroke="none"
          >
            xyz
          </text>
        </>
      )}
    </svg>
  );
};

export const InkNotesView: React.FC<InkNotesViewProps> = ({
  currentUserId,
  currentUserName,
  pendingExamImport,
  onConsumePendingExamImport,
  userRole,
  classrooms = [],
  exams = [],
  lessons = [],
  onSaveLesson,
  onOpenSavedLesson,
}) => {
  const storageKey = useMemo(
    () => `math_liki_ink_notes_${(currentUserId || 'guest').trim() || 'guest'}`,
    [currentUserId]
  );

  // ==========================================
  // NOTEBOOKS STATE & NON-BLOCKING PERSISTENCE
  // ==========================================
  const [notebooks, setNotebooks] = useState<InkNoteBook[]>(() => loadNotebooksFromStorage(storageKey));

  const [activeNotebookId, setActiveNotebookId] = useState<string>(() => {
    const initial = loadNotebooksFromStorage(storageKey);
    return initial[0]?.id || '';
  });

  const activeNotebook = useMemo(
    () => notebooks.find((n) => n.id === activeNotebookId) || notebooks[0],
    [notebooks, activeNotebookId]
  );

  const [activePageIndexState, setActivePageIndexState] = useState<number>(
    () => activeNotebook?.activePageIndex ?? 0
  );
  const activePageIndexMapRef = useRef<Record<string, number>>({});

  // Keep refs synchronized for zero-recreation callbacks & async background flush
  const notebooksRef = useRef<InkNoteBook[]>(notebooks);
  notebooksRef.current = notebooks;
  const activeNotebookRef = useRef<InkNoteBook | undefined>(activeNotebook);
  activeNotebookRef.current = activeNotebook;
  const activeNotebookIdRef = useRef<string>(activeNotebook?.id || activeNotebookId);
  activeNotebookIdRef.current = activeNotebook?.id || activeNotebookId;

  const activePageIndex = Math.min(
    Math.max(0, activePageIndexState),
    Math.max(0, (activeNotebook?.pages?.length ?? 1) - 1)
  );
  const activePageIndexRef = useRef<number>(activePageIndex);
  activePageIndexRef.current = activePageIndex;

  const activePage: NotePage = useMemo(
    () => activeNotebook?.pages?.[activePageIndex] || createBlankPage(),
    [activeNotebook, activePageIndex]
  );
  const activePageRef = useRef<NotePage>(activePage);
  activePageRef.current = activePage;

  useEffect(() => {
    if (!notebooks.some((n) => n.id === activeNotebookId) && notebooks[0]) {
      setActiveNotebookId(notebooks[0].id);
    }
  }, [notebooks, activeNotebookId]);

  useEffect(() => {
    if (!activeNotebook) return;
    const saved = activePageIndexMapRef.current[activeNotebook.id] ?? activeNotebook.activePageIndex ?? 0;
    const clamped = Math.min(Math.max(0, saved), Math.max(0, activeNotebook.pages.length - 1));
    setActivePageIndexState(clamped);
  }, [activeNotebook?.id]);

  const storageKeyRef = useRef<string>(storageKey);
  const prevStorageKeyRef = useRef<string>(storageKey);

  // Dirty-tracking & non-blocking off-main-frame save scheduler
  const dirtyNotebookIdsRef = useRef<Set<string>>(new Set());
  const deletedNotebookIdsRef = useRef<Set<string>>(new Set());
  const persistedV2IdsRef = useRef<Set<string>>(new Set());
  const metaDirtyRef = useRef<boolean>(false);
  const isDrawingRef = useRef<boolean>(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleSaveHandleRef = useRef<number | null>(null);
  const [saveWarning, setSaveWarning] = useState<string | null>(null);

  const flushPersistenceNow = useCallback(async () => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (idleSaveHandleRef.current !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
      (window as any).cancelIdleCallback(idleSaveHandleRef.current);
      idleSaveHandleRef.current = null;
    }

    const dirtyIds = new Set(dirtyNotebookIdsRef.current);
    const deletedIds = new Set(deletedNotebookIdsRef.current);
    const metaDirty = metaDirtyRef.current;

    if (dirtyIds.size === 0 && deletedIds.size === 0 && !metaDirty) {
      return;
    }

    const currentNotebooks = notebooksRef.current;
    // Guarantee every existing notebook has a v2 record before/with any v2 meta write
    for (const nb of currentNotebooks) {
      if (!persistedV2IdsRef.current.has(nb.id)) {
        dirtyIds.add(nb.id);
      }
    }

    dirtyNotebookIdsRef.current.clear();
    deletedNotebookIdsRef.current.clear();
    metaDirtyRef.current = false;

    const currentKey = storageKeyRef.current;
    const activeId = activeNotebookIdRef.current;

    let savedLocal = false;
    if (dirtyIds.size > 0 || deletedIds.size > 0) {
      if (isLightweightForLocalStorage(currentNotebooks)) {
        try {
          localStorage.setItem(currentKey, JSON.stringify(currentNotebooks));
          savedLocal = true;
        } catch {}
      } else {
        try {
          localStorage.removeItem(currentKey);
        } catch {}
      }
    }

    const savedIdb = await writeNotebooksIncrementalToIdb(
      currentKey,
      currentNotebooks,
      dirtyIds,
      deletedIds,
      activeId,
      activePageIndexMapRef.current
    );

    if (savedIdb) {
      dirtyIds.forEach((id) => persistedV2IdsRef.current.add(id));
      deletedIds.forEach((id) => persistedV2IdsRef.current.delete(id));
    }

    if (savedIdb || savedLocal) {
      setSaveWarning(null);
    } else if (dirtyIds.size > 0) {
      setSaveWarning('Bộ nhớ trình duyệt gần đầy, hãy xuất hình ảnh/PDF để lưu bản sao.');
    }
  }, []);

  const scheduleBackgroundSave = useCallback(
    (delayMs: number = 1400) => {
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        if (isDrawingRef.current) {
          scheduleBackgroundSave(900);
          return;
        }
        const runIdle = () => {
          if (isDrawingRef.current) {
            scheduleBackgroundSave(900);
            return;
          }
          void flushPersistenceNow();
        };
        if (typeof window !== 'undefined' && typeof (window as any).requestIdleCallback === 'function') {
          idleSaveHandleRef.current = (window as any).requestIdleCallback(runIdle, { timeout: 1500 });
        } else {
          runIdle();
        }
      }, delayMs);
    },
    [flushPersistenceNow]
  );

  const handleDrawingStateChange = useCallback((drawing: boolean) => {
    isDrawingRef.current = drawing;
  }, []);

  useEffect(() => {
    storageKeyRef.current = storageKey;
    if (prevStorageKeyRef.current === storageKey) return;
    void flushPersistenceNow();
    prevStorageKeyRef.current = storageKey;
    const loaded = loadNotebooksFromStorage(storageKey);
    activePageIndexMapRef.current = {};
    dirtyNotebookIdsRef.current.clear();
    deletedNotebookIdsRef.current.clear();
    persistedV2IdsRef.current.clear();
    metaDirtyRef.current = false;
    setNotebooks(loaded);
    setActiveNotebookId(loaded[0]?.id || '');
    setActivePageIndexState(loaded[0]?.activePageIndex ?? 0);
  }, [storageKey, flushPersistenceNow]);

  // Hydrate newer copy from IndexedDB if localStorage was skipped or full on previous session
  useEffect(() => {
    let cancelled = false;
    readNotebooksFromIdb(storageKey).then((res) => {
      if (cancelled || !res || res.notebooks.length === 0) return;
      const idbList = res.notebooks;
      setNotebooks((prev) => {
        const prevNewest = prev.reduce((m, n) => Math.max(m, Date.parse(n.updatedAt || '') || 0), 0);
        const idbNewest = idbList.reduce((m, n) => Math.max(m, Date.parse(n.updatedAt || '') || 0), 0);
        const prevEmpty =
          prev.length === 1 && prev[0].pages.length === 1 && prev[0].pages[0].elements.length === 0;
        if (idbNewest > prevNewest || idbList.length > prev.length || prevEmpty) {
          for (const n of idbList) {
            activePageIndexMapRef.current[n.id] = n.activePageIndex || 0;
          }
          if (res.activeNotebookId && idbList.some((n) => n.id === res.activeNotebookId)) {
            setActiveNotebookId(res.activeNotebookId);
            const target = idbList.find((n) => n.id === res.activeNotebookId);
            if (target) setActivePageIndexState(target.activePageIndex || 0);
          } else if (idbList[0]) {
            setActivePageIndexState(idbList[0].activePageIndex || 0);
          }
          return idbList;
        }
        return prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [storageKey]);

  // Flush unsaved edits cleanly when closing/hiding tab or unmounting Notes
  useEffect(() => {
    const onVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        void flushPersistenceNow();
      }
    };
    const onPageHide = () => {
      void flushPersistenceNow();
    };
    document.addEventListener('visibilitychange', onVisibilityOrHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityOrHide);
      window.removeEventListener('pagehide', onPageHide);
      void flushPersistenceNow();
    };
  }, [flushPersistenceNow]);

  // ==========================================
  // UI & TOOL STATES
  // ==========================================
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterSubject, setFilterSubject] = useState<'Tất cả' | NoteSubject>('Tất cả');
  const [editingTitle, setEditingTitle] = useState<boolean>(false);
  const [titleDraft, setTitleDraft] = useState<string>('');

  const [tool, setTool] = useState<InkTool>('pen');
  const [lastShapeTool, setLastShapeTool] = useState<InkShapeKind>('line');
  const [showShapeMenu, setShowShapeMenu] = useState<boolean>(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState<boolean>(false);
  const [showZoomMenu, setShowZoomMenu] = useState<boolean>(false);
  const [confirmClearPage, setConfirmClearPage] = useState<boolean>(false);
  const [confirmDeleteNoteId, setConfirmDeleteNoteId] = useState<string | null>(null);
  const [confirmDeletePage, setConfirmDeletePage] = useState<boolean>(false);
  const [cleanupMode, setCleanupMode] = useState<boolean>(false);
  const [selectedBulkNoteIds, setSelectedBulkNoteIds] = useState<string[]>([]);
  const [confirmBulkAction, setConfirmBulkAction] = useState<
    null | { kind: 'selected' | 'empty' | 'others' | 'all'; ids: string[]; label: string }
  >(null);

  const [penColor, setPenColor] = useState<string>('#0f172a');
  const [penWidth, setPenWidth] = useState<number>(3.5);
  const [highlighterColor, setHighlighterColor] = useState<string>('#facc15');
  const [highlighterWidth, setHighlighterWidth] = useState<number>(22);
  const [stylusOnly, setStylusOnly] = useState<boolean>(false);

  const [zoom, setZoom] = useState<number>(0.85);
  const [isFitMode, setIsFitMode] = useState<boolean>(true);
  const [isSpacePressed, setIsSpacePressed] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isImportingPdf, setIsImportingPdf] = useState<boolean>(false);
  const [showSaveLessonModal, setShowSaveLessonModal] = useState<boolean>(false);
  const [examImportProgress, setExamImportProgress] = useState<{
    title: string;
    current: number;
    total: number;
  } | null>(null);
  const lastProcessedExamNonceRef = useRef<number | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Undo / Redo history per page id
  const historyMapRef = useRef<Map<string, PageHistory>>(new Map());
  const [historyTick, setHistoryTick] = useState<number>(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const activeShapeBtnRef = useRef<HTMLButtonElement | null>(null);
  const shapePopoverRef = useRef<HTMLDivElement | null>(null);
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const settingsPopoverRef = useRef<HTMLDivElement | null>(null);
  const zoomBtnRef = useRef<HTMLButtonElement | null>(null);
  const zoomPopoverRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2600);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // Auto-fit paper width to viewport cleanly (Scrble Ink style)
  const fitToViewportWidth = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const availW = Math.max(320, el.clientWidth - 20);
    const fit = Math.min(1.6, Math.max(0.4, Number((availW / PAGE_WIDTH).toFixed(2))));
    setZoom(fit);
    setIsFitMode(true);
  }, []);

  const onConsumePendingExamImportRef = useRef(onConsumePendingExamImport);
  useEffect(() => {
    onConsumePendingExamImportRef.current = onConsumePendingExamImport;
  }, [onConsumePendingExamImport]);

  // Chuyển toàn bộ câu hỏi của đề thi từ Kho Đề Thi sang sổ ghi chú để chữa bài
  useEffect(() => {
    if (!pendingExamImport || !pendingExamImport.exam) return;
    if (lastProcessedExamNonceRef.current === pendingExamImport.nonce) return;
    lastProcessedExamNonceRef.current = pendingExamImport.nonce;

    const targetExam = pendingExamImport.exam;
    const totalCount = Array.isArray(targetExam.questions) ? targetExam.questions.length : 0;
    let cancelled = false;

    setExamImportProgress({
      title: targetExam.title || 'Đề thi',
      current: 0,
      total: totalCount,
    });

    buildExamReviewNotebook(targetExam, (cur, tot) => {
      if (!cancelled) {
        setExamImportProgress({
          title: targetExam.title || 'Đề thi',
          current: cur,
          total: tot,
        });
      }
    })
      .then((newNb) => {
        if (cancelled) return;
        dirtyNotebookIdsRef.current.add(newNb.id);
        metaDirtyRef.current = true;
        activePageIndexMapRef.current[newNb.id] = 0;
        setNotebooks((prev) => [newNb, ...prev]);
        setActiveNotebookId(newNb.id);
        setActivePageIndexState(0);
        setSelectedIds([]);
        setTool('pen');
        scheduleBackgroundSave(500);
        requestAnimationFrame(() => {
          viewportRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
          fitToViewportWidth();
        });
        showToast(
          totalCount > 0
            ? `Đã chuyển ${totalCount} câu hỏi của đề "${targetExam.title}" vào Ghi Chú để chữa bài!`
            : `Đã mở trang ghi chú chữa đề "${targetExam.title}".`
        );
      })
      .catch((err) => {
        console.error('[InkNotesView] Lỗi chuyển đề sang ghi chú:', err);
        if (!cancelled) {
          showToast('Không thể chuyển đề thi sang ghi chú, vui lòng thử lại.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setExamImportProgress(null);
          onConsumePendingExamImportRef.current?.();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pendingExamImport, fitToViewportWidth, showToast]);

  useEffect(() => {
    fitToViewportWidth();
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (isFitMode) {
        const availW = Math.max(320, el.clientWidth - 20);
        const fit = Math.min(1.6, Math.max(0.4, Number((availW / PAGE_WIDTH).toFixed(2))));
        setZoom(fit);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitToViewportWidth, isFitMode]);

  // ==========================================
  // PAGE MUTATION + UNDO / REDO HELPERS
  // ==========================================
  const getPageHistory = (pageId: string): PageHistory => {
    let h = historyMapRef.current.get(pageId);
    if (!h) {
      h = { past: [], future: [] };
      historyMapRef.current.set(pageId, h);
    }
    return h;
  };

  const handleFocusPage = useCallback(
    (pageIdx: number) => {
      const nb = activeNotebookRef.current;
      if (!nb || pageIdx === activePageIndexRef.current) return;
      setSelectedIds([]);
      activePageIndexMapRef.current[nb.id] = pageIdx;
      setActivePageIndexState(pageIdx);
      metaDirtyRef.current = true;
      scheduleBackgroundSave(1800);
    },
    [scheduleBackgroundSave]
  );

  const handleCommitElementsForPage = useCallback(
    (pageIdx: number, nextElements: InkElement[], recordHistory: boolean = true) => {
      const nb = activeNotebookRef.current;
      if (!nb) return;
      const targetPage = nb.pages[pageIdx];
      if (!targetPage) return;

      if (recordHistory) {
        const h = getPageHistory(targetPage.id);
        h.past.push(targetPage.elements);
        if (h.past.length > 40) h.past.shift();
        h.future = [];
        setHistoryTick((t) => t + 1);
      }

      const now = new Date().toISOString();
      activePageIndexMapRef.current[nb.id] = pageIdx;
      if (activePageIndexRef.current !== pageIdx) {
        setActivePageIndexState(pageIdx);
      }

      setNotebooks((prev) =>
        prev.map((item) => {
          if (item.id !== nb.id) return item;
          const nextPages = item.pages.map((p, idx) =>
            idx === pageIdx ? { ...p, elements: nextElements } : p
          );
          return { ...item, updatedAt: now, activePageIndex: pageIdx, pages: nextPages };
        })
      );
      dirtyNotebookIdsRef.current.add(nb.id);
      metaDirtyRef.current = true;
      scheduleBackgroundSave(1400);
    },
    [scheduleBackgroundSave]
  );

  const handleEraseElementsForPage = useCallback(
    (pageIdx: number, erasedIds: Set<string>, pushHistoryOnce: boolean) => {
      const nb = activeNotebookRef.current;
      if (!nb) return;
      const targetPage = nb.pages[pageIdx];
      if (!targetPage) return;

      if (pushHistoryOnce) {
        const h = getPageHistory(targetPage.id);
        h.past.push(targetPage.elements);
        if (h.past.length > 40) h.past.shift();
        h.future = [];
        setHistoryTick((t) => t + 1);
      }

      const now = new Date().toISOString();
      activePageIndexMapRef.current[nb.id] = pageIdx;
      if (activePageIndexRef.current !== pageIdx) {
        setActivePageIndexState(pageIdx);
      }

      setNotebooks((prev) =>
        prev.map((item) => {
          if (item.id !== nb.id) return item;
          return {
            ...item,
            updatedAt: now,
            activePageIndex: pageIdx,
            pages: item.pages.map((p, idx) =>
              idx === pageIdx
                ? { ...p, elements: p.elements.filter((el) => !erasedIds.has(el.id)) }
                : p
            ),
          };
        })
      );
      dirtyNotebookIdsRef.current.add(nb.id);
      metaDirtyRef.current = true;
      scheduleBackgroundSave(1400);
    },
    [scheduleBackgroundSave]
  );

  const handleUpdatePageTitle = useCallback(
    (pageIdx: number, nextTitle: string) => {
      const nb = activeNotebookRef.current;
      if (!nb) return;
      const now = new Date().toISOString();
      setNotebooks((prev) =>
        prev.map((item) => {
          if (item.id !== nb.id) return item;
          const nextPages = item.pages.map((p, idx) =>
            idx === pageIdx ? { ...p, pageTitle: nextTitle } : p
          );
          return {
            ...item,
            title: pageIdx === 0 && nextTitle.trim() ? nextTitle.trim() : item.title,
            updatedAt: now,
            pages: nextPages,
          };
        })
      );
      dirtyNotebookIdsRef.current.add(nb.id);
      metaDirtyRef.current = true;
      scheduleBackgroundSave(800);
    },
    [scheduleBackgroundSave]
  );

  const currentHistory = getPageHistory(activePage.id);
  const canUndo = currentHistory.past.length > 0;
  const canRedo = currentHistory.future.length > 0;
  void historyTick;

  const handleUndo = useCallback(() => {
    const nb = activeNotebookRef.current;
    const pg = activePageRef.current;
    const idx = activePageIndexRef.current;
    if (!nb || !pg) return;
    const h = getPageHistory(pg.id);
    if (h.past.length === 0) return;
    const prevElements = h.past.pop()!;
    h.future.push(pg.elements);
    setSelectedIds([]);
    setHistoryTick((t) => t + 1);

    const now = new Date().toISOString();
    setNotebooks((prev) =>
      prev.map((item) =>
        item.id !== nb.id
          ? item
          : {
              ...item,
              updatedAt: now,
              pages: item.pages.map((p, pIdx) =>
                pIdx === idx ? { ...p, elements: prevElements } : p
              ),
            }
      )
    );
    dirtyNotebookIdsRef.current.add(nb.id);
    metaDirtyRef.current = true;
    scheduleBackgroundSave(1200);
  }, [scheduleBackgroundSave]);

  const handleRedo = useCallback(() => {
    const nb = activeNotebookRef.current;
    const pg = activePageRef.current;
    const idx = activePageIndexRef.current;
    if (!nb || !pg) return;
    const h = getPageHistory(pg.id);
    if (h.future.length === 0) return;
    const nextElements = h.future.pop()!;
    h.past.push(pg.elements);
    setSelectedIds([]);
    setHistoryTick((t) => t + 1);

    const now = new Date().toISOString();
    setNotebooks((prev) =>
      prev.map((item) =>
        item.id !== nb.id
          ? item
          : {
              ...item,
              updatedAt: now,
              pages: item.pages.map((p, pIdx) =>
                pIdx === idx ? { ...p, elements: nextElements } : p
              ),
            }
      )
    );
    dirtyNotebookIdsRef.current.add(nb.id);
    metaDirtyRef.current = true;
    scheduleBackgroundSave(1200);
  }, [scheduleBackgroundSave]);

  // ==========================================
  // INSERT / APPEND PAGE (BETWEEN PAGES OR AT BOTTOM)
  // ==========================================
  const insertPageAtIndexAndScroll = useCallback(
    (insertIndex: number) => {
      const nb = activeNotebookRef.current;
      const fallbackPage = activePageRef.current;
      if (!nb) return;

      const clampedIndex = Math.max(0, Math.min(nb.pages.length, insertIndex));
      const templatePage =
        nb.pages[Math.max(0, clampedIndex - 1)] || nb.pages[clampedIndex] || fallbackPage;
      const newPageStyle: PaperStyle = templatePage.backgroundDataUrl
        ? 'lined'
        : templatePage.paperStyle;
      const newPage = createBlankPage(newPageStyle, templatePage.paperTheme);
      const nextPages = [
        ...nb.pages.slice(0, clampedIndex),
        newPage,
        ...nb.pages.slice(clampedIndex),
      ];

      setSelectedIds([]);
      setConfirmDeletePage(false);
      setConfirmClearPage(false);
      activePageIndexMapRef.current[nb.id] = clampedIndex;
      setActivePageIndexState(clampedIndex);
      setNotebooks((prev) =>
        prev.map((item) =>
          item.id === nb.id
            ? {
                ...item,
                updatedAt: new Date().toISOString(),
                pages: nextPages,
                activePageIndex: clampedIndex,
              }
            : item
        )
      );
      dirtyNotebookIdsRef.current.add(nb.id);
      metaDirtyRef.current = true;
      scheduleBackgroundSave(900);

      if (clampedIndex > 0 && clampedIndex < nextPages.length - 1) {
        showToast(`Đã thêm Trang ${clampedIndex + 1} vào giữa Trang ${clampedIndex} và Trang ${clampedIndex + 2}`);
      } else {
        showToast(`Đã thêm Trang ${clampedIndex + 1}`);
      }

      requestAnimationFrame(() => {
        setTimeout(() => {
          const vp = viewportRef.current;
          if (!vp) return;
          const targetEl = vp.querySelector(`[data-page-index="${clampedIndex}"]`) as HTMLElement | null;
          if (targetEl) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 40);
      });
    },
    [showToast, scheduleBackgroundSave]
  );

  const appendPageAndScroll = useCallback(() => {
    const nb = activeNotebookRef.current;
    if (!nb) return;
    insertPageAtIndexAndScroll(nb.pages.length);
  }, [insertPageAtIndexAndScroll]);

  const scrollRafRef = useRef<number | null>(null);
  const handleViewportScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const vp = viewportRef.current;
      const nb = activeNotebookRef.current;
      if (!vp || !nb) return;

      const midY = vp.scrollTop + vp.clientHeight * 0.45;
      const pageEls = vp.querySelectorAll<HTMLElement>('[data-page-index]');
      let detectedIdx = activePageIndexRef.current;
      pageEls.forEach((el) => {
        const top = el.offsetTop;
        const bottom = top + el.offsetHeight;
        if (midY >= top && midY <= bottom) {
          const idx = Number(el.dataset.pageIndex);
          if (Number.isFinite(idx)) detectedIdx = idx;
        }
      });

      if (detectedIdx !== activePageIndexRef.current) {
        activePageIndexMapRef.current[nb.id] = detectedIdx;
        setActivePageIndexState(detectedIdx);
        metaDirtyRef.current = true;
        scheduleBackgroundSave(1800);
      }
    });
  }, [scheduleBackgroundSave]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.08 : -0.08;
      setIsFitMode(false);
      setZoom((z) => Math.max(0.4, Math.min(2.2, Number((z + delta).toFixed(2)))));
    }
  };

  // ==========================================
  // KEYBOARD SHORTCUTS & PASTE IMAGE
  // ==========================================
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.code === 'Space' && !isTyping) {
        e.preventDefault();
        setIsSpacePressed(true);
        return;
      }

      if (isTyping) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.key === 'Escape') {
        if (showShapeMenu || showSettingsMenu || showZoomMenu) {
          setShowShapeMenu(false);
          setShowSettingsMenu(false);
          setShowZoomMenu(false);
          return;
        }
        if (isFullscreen) {
          setIsFullscreen(false);
          return;
        }
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length > 0) {
        e.preventDefault();
        const delSet = new Set(selectedIds);
        handleCommitElementsForPage(
          activePageIndex,
          activePage.elements.filter((el) => !delSet.has(el.id))
        );
        setSelectedIds([]);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    handleUndo,
    handleRedo,
    selectedIds,
    activePage.elements,
    activePageIndex,
    handleCommitElementsForPage,
    isFullscreen,
    showShapeMenu,
    showSettingsMenu,
    showZoomMenu,
  ]);

  useEffect(() => {
    if (!showShapeMenu && !showSettingsMenu && !showZoomMenu) return;
    const onPointerDownOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        showShapeMenu &&
        !shapePopoverRef.current?.contains(target) &&
        !activeShapeBtnRef.current?.contains(target)
      ) {
        setShowShapeMenu(false);
      }
      if (
        showSettingsMenu &&
        !settingsPopoverRef.current?.contains(target) &&
        !settingsBtnRef.current?.contains(target)
      ) {
        setShowSettingsMenu(false);
      }
      if (
        showZoomMenu &&
        !zoomPopoverRef.current?.contains(target) &&
        !zoomBtnRef.current?.contains(target)
      ) {
        setShowZoomMenu(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDownOutside);
    return () => window.removeEventListener('pointerdown', onPointerDownOutside);
  }, [showShapeMenu, showSettingsMenu, showZoomMenu]);

  const insertImageDataUrl = useCallback(
    (rawDataUrl: string) => {
      const img = new Image();
      img.onload = () => {
        const natW = img.naturalWidth || 400;
        const natH = img.naturalHeight || 300;

        let finalDataUrl = rawDataUrl;
        const maxStoreDim = 1280;
        const storeScale = Math.min(1, maxStoreDim / Math.max(natW, natH));
        if (rawDataUrl.length > 180_000 || storeScale < 1) {
          try {
            const off = document.createElement('canvas');
            off.width = Math.max(1, Math.round(natW * storeScale));
            off.height = Math.max(1, Math.round(natH * storeScale));
            const octx = off.getContext('2d');
            if (octx) {
              octx.fillStyle = '#ffffff';
              octx.fillRect(0, 0, off.width, off.height);
              octx.drawImage(img, 0, 0, off.width, off.height);
              finalDataUrl = off.toDataURL('image/jpeg', 0.86);
            }
          } catch {}
        }

        const maxW = 680;
        const maxH = 520;
        const ratio = Math.min(1, maxW / natW, maxH / natH);
        const w = Math.max(40, Math.round(natW * ratio));
        const h = Math.max(40, Math.round(natH * ratio));

        const newItem: InkImageItem = {
          id: createId('img'),
          kind: 'image',
          x: Math.round((PAGE_WIDTH - w) / 2),
          y: Math.round((PAGE_HEIGHT - h) / 2),
          width: w,
          height: h,
          dataUrl: finalDataUrl,
        };
        handleCommitElementsForPage(activePageIndex, [...activePage.elements, newItem]);
        setSelectedIds([newItem.id]);
        setTool('select');
        showToast('Đã chèn ảnh vào trang ghi chú');
      };
      img.src = rawDataUrl;
    },
    [activePage.elements, activePageIndex, handleCommitElementsForPage, showToast]
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string') {
                insertImageDataUrl(reader.result);
              }
            };
            reader.readAsDataURL(file);
            e.preventDefault();
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [insertImageDataUrl]);

  // ==========================================
  // NOTEBOOK & PAGE OPERATIONS
  // ==========================================
  const handleCreateNotebook = () => {
    const newNb = createNewNotebook(
      `Ghi chú ${notebooks.length + 1}`,
      filterSubject === 'Tất cả' ? 'Toán Học' : filterSubject,
      activePage.paperStyle,
      activePage.paperTheme
    );
    dirtyNotebookIdsRef.current.add(newNb.id);
    metaDirtyRef.current = true;
    activePageIndexMapRef.current[newNb.id] = 0;
    setNotebooks((prev) => [newNb, ...prev]);
    setActiveNotebookId(newNb.id);
    setActivePageIndexState(0);
    setSelectedIds([]);
    scheduleBackgroundSave(600);
    showToast('Đã tạo sổ ghi chú mới');
  };

  const handleDeleteNotebook = (nbId: string) => {
    deletedNotebookIdsRef.current.add(nbId);
    dirtyNotebookIdsRef.current.delete(nbId);
    delete activePageIndexMapRef.current[nbId];
    metaDirtyRef.current = true;

    if (notebooks.length <= 1) {
      const fresh = createNewNotebook('Nháp mới', 'Toán Học', 'lined', 'white');
      dirtyNotebookIdsRef.current.add(fresh.id);
      activePageIndexMapRef.current[fresh.id] = 0;
      setNotebooks([fresh]);
      setActiveNotebookId(fresh.id);
      setActivePageIndexState(0);
      setConfirmDeleteNoteId(null);
      scheduleBackgroundSave(400);
      return;
    }
    const remaining = notebooks.filter((n) => n.id !== nbId);
    setNotebooks(remaining);
    if (activeNotebookId === nbId && remaining[0]) {
      setActiveNotebookId(remaining[0].id);
      setActivePageIndexState(
        activePageIndexMapRef.current[remaining[0].id] ?? remaining[0].activePageIndex ?? 0
      );
    }
    setConfirmDeleteNoteId(null);
    setSelectedIds([]);
    scheduleBackgroundSave(400);
    showToast('Đã xóa sổ ghi chú');
  };

  const handleBulkDeleteNotebooks = (targetIds: string[], toastLabel?: string) => {
    const idSet = new Set(targetIds);
    if (idSet.size === 0) return;

    for (const id of idSet) {
      deletedNotebookIdsRef.current.add(id);
      dirtyNotebookIdsRef.current.delete(id);
      delete activePageIndexMapRef.current[id];
    }
    metaDirtyRef.current = true;

    const remaining = notebooks.filter((n) => !idSet.has(n.id));
    if (remaining.length === 0) {
      const fresh = createNewNotebook('Nháp mới', 'Toán Học', 'lined', 'white');
      dirtyNotebookIdsRef.current.add(fresh.id);
      activePageIndexMapRef.current[fresh.id] = 0;
      setNotebooks([fresh]);
      setActiveNotebookId(fresh.id);
      setActivePageIndexState(0);
    } else {
      setNotebooks(remaining);
      if (idSet.has(activeNotebookId) && remaining[0]) {
        setActiveNotebookId(remaining[0].id);
        setActivePageIndexState(
          activePageIndexMapRef.current[remaining[0].id] ?? remaining[0].activePageIndex ?? 0
        );
      }
    }

    setConfirmDeleteNoteId(null);
    setSelectedBulkNoteIds([]);
    setConfirmBulkAction(null);
    setSelectedIds([]);
    scheduleBackgroundSave(150);
    showToast(toastLabel || `Đã xóa ${idSet.size} sổ ghi chú`);
  };

  const handleSaveTitle = () => {
    if (!activeNotebook) return;
    const cleaned = titleDraft.trim() || 'Ghi chú chưa đặt tên';
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === activeNotebook.id
          ? { ...nb, title: cleaned, updatedAt: new Date().toISOString() }
          : nb
      )
    );
    dirtyNotebookIdsRef.current.add(activeNotebook.id);
    metaDirtyRef.current = true;
    scheduleBackgroundSave(700);
    setEditingTitle(false);
  };

  const handleChangeSubject = (subject: NoteSubject) => {
    if (!activeNotebook) return;
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === activeNotebook.id
          ? { ...nb, subject, updatedAt: new Date().toISOString() }
          : nb
      )
    );
    dirtyNotebookIdsRef.current.add(activeNotebook.id);
    metaDirtyRef.current = true;
    scheduleBackgroundSave(700);
  };

  const handleDuplicatePage = () => {
    if (!activeNotebook) return;
    const copyPage: NotePage = {
      ...activePage,
      id: createId('page'),
      elements: activePage.elements.map((el) => ({ ...el, id: createId(el.kind.slice(0, 3)) })),
    };
    const nextPages = [
      ...activeNotebook.pages.slice(0, activePageIndex + 1),
      copyPage,
      ...activeNotebook.pages.slice(activePageIndex + 1),
    ];
    activePageIndexMapRef.current[activeNotebook.id] = activePageIndex + 1;
    setActivePageIndexState(activePageIndex + 1);
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === activeNotebook.id
          ? {
              ...nb,
              updatedAt: new Date().toISOString(),
              pages: nextPages,
              activePageIndex: activePageIndex + 1,
            }
          : nb
      )
    );
    dirtyNotebookIdsRef.current.add(activeNotebook.id);
    metaDirtyRef.current = true;
    scheduleBackgroundSave(900);
    showToast('Đã nhân bản trang hiện tại');
  };

  const handleDeletePageAtIndex = useCallback(
    (targetIndex: number) => {
      const nb = activeNotebookRef.current;
      if (!nb || nb.pages.length <= 1) return;
      if (targetIndex < 0 || targetIndex >= nb.pages.length) return;
      const curIdx = activePageIndexRef.current;
      const removedPage = nb.pages[targetIndex];
      const nextPages = nb.pages.filter((_, idx) => idx !== targetIndex);
      const nextIndex =
        targetIndex < curIdx ? Math.max(0, curIdx - 1) : Math.min(curIdx, nextPages.length - 1);
      if (removedPage?.id) {
        historyMapRef.current.delete(removedPage.id);
      }
      setSelectedIds([]);
      setConfirmDeletePage(false);
      setConfirmClearPage(false);
      activePageIndexMapRef.current[nb.id] = nextIndex;
      setActivePageIndexState(nextIndex);
      setNotebooks((prev) =>
        prev.map((item) =>
          item.id === nb.id
            ? {
                ...item,
                updatedAt: new Date().toISOString(),
                pages: nextPages,
                activePageIndex: nextIndex,
              }
            : item
        )
      );
      dirtyNotebookIdsRef.current.add(nb.id);
      metaDirtyRef.current = true;
      scheduleBackgroundSave(800);
      showToast(`Đã xóa Trang ${targetIndex + 1}`);
    },
    [showToast, scheduleBackgroundSave]
  );

  const handleDeleteCurrentPage = () => {
    handleDeletePageAtIndex(activePageIndex);
  };

  const handleUpdatePaper = (style: PaperStyle, theme: PaperTheme) => {
    if (!activeNotebook) return;
    const prevTheme = activePage.paperTheme;
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id !== activeNotebook.id
          ? nb
          : {
              ...nb,
              updatedAt: new Date().toISOString(),
              pages: nb.pages.map((p) => ({ ...p, paperStyle: style, paperTheme: theme })),
            }
      )
    );
    dirtyNotebookIdsRef.current.add(activeNotebook.id);
    metaDirtyRef.current = true;
    scheduleBackgroundSave(900);
    const wasDark = prevTheme === 'slate' || prevTheme === 'chalkboard';
    const isDark = theme === 'slate' || theme === 'chalkboard';
    if (!wasDark && isDark && penColor === '#0f172a') {
      setPenColor('#ffffff');
    } else if (wasDark && !isDark && penColor === '#ffffff') {
      setPenColor('#0f172a');
    }
  };

  // ==========================================
  // SELECTION ACTIONS
  // ==========================================
  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    const delSet = new Set(selectedIds);
    handleCommitElementsForPage(
      activePageIndex,
      activePage.elements.filter((el) => !delSet.has(el.id))
    );
    setSelectedIds([]);
  };

  const handleDuplicateSelected = () => {
    if (selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    const clones = activePage.elements
      .filter((el) => selSet.has(el.id))
      .map((el) => ({ ...translateElement(el, 28, 28), id: createId(el.kind.slice(0, 3)) }));
    handleCommitElementsForPage(activePageIndex, [...activePage.elements, ...clones]);
    setSelectedIds(clones.map((c) => c.id));
  };

  const handleRecolorSelected = (color: string) => {
    if (selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    handleCommitElementsForPage(
      activePageIndex,
      activePage.elements.map((el) => (selSet.has(el.id) ? recolorElement(el, color) : el))
    );
  };

  const handleScaleSelectedImages = (factor: number) => {
    if (selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    const maxPageHeight = activePage.height || PAGE_HEIGHT;
    handleCommitElementsForPage(
      activePageIndex,
      activePage.elements.map((el) => {
        if (!selSet.has(el.id) || el.kind !== 'image') return el;
        const nextW = Math.max(80, Math.min(PAGE_WIDTH - 40, Math.round(el.width * factor)));
        const nextH = Math.max(60, Math.min(maxPageHeight - 40, Math.round(el.height * factor)));
        return { ...el, width: nextW, height: nextH };
      })
    );
  };

  const hasSelectedImage = useMemo(() => {
    if (selectedIds.length === 0) return false;
    const selSet = new Set(selectedIds);
    return activePage.elements.some((el) => selSet.has(el.id) && el.kind === 'image');
  }, [selectedIds, activePage.elements]);

  // ==========================================
  // EXPORT PNG & MULTI-PAGE PDF
  // ==========================================
  const handleExportPng = async () => {
    if (!activeNotebook) return;
    setIsExporting(true);
    try {
      const canvas = await renderPageToCanvas(activePage, 1.5);
      const safeTitle = (activeNotebook.title || 'ghi-chu').replace(/[^a-zA-Z0-9\u00C0-\u1EF9_-]+/g, '_');
      const filename = `${safeTitle}_trang_${activePageIndex + 1}.png`;

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((result) => resolve(result), 'image/png');
      });

      const link = document.createElement('a');
      let objectUrl: string | null = null;
      if (blob) {
        objectUrl = URL.createObjectURL(blob);
        link.href = objectUrl;
      } else {
        link.href = canvas.toDataURL('image/png');
      }

      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      if (objectUrl) {
        window.setTimeout(() => URL.revokeObjectURL(objectUrl!), 1500);
      }
      showToast(`Đã lưu hình ảnh PNG (Trang ${activePageIndex + 1})`);
    } catch {
      showToast('Không thể xuất hình ảnh, vui lòng thử lại');
    } finally {
      setIsExporting(false);
    }
  };

  const buildNotebookPdfBlob = useCallback(async (): Promise<{
    blob: Blob;
    fileName: string;
    fileSize: string;
  }> => {
    if (!activeNotebook) {
      throw new Error('Không tìm thấy sổ ghi chú đang mở.');
    }
    const jspdfMod = await import('jspdf');
    const JsPdfCtor = jspdfMod.jsPDF || jspdfMod.default;
    const firstPg = activeNotebook.pages[0];
    const firstH = firstPg?.height || PAGE_HEIGHT;
    const pdf = new JsPdfCtor({
      orientation: firstH > PAGE_WIDTH ? 'portrait' : 'landscape',
      unit: 'px',
      format: [PAGE_WIDTH, firstH],
      hotfixes: ['px_scaling'],
    });
    for (let i = 0; i < activeNotebook.pages.length; i++) {
      const pg = activeNotebook.pages[i];
      const pgH = pg.height || PAGE_HEIGHT;
      if (i > 0) pdf.addPage([PAGE_WIDTH, pgH], pgH > PAGE_WIDTH ? 'portrait' : 'landscape');
      const pageCanvas = await renderPageToCanvas(pg, 1.2);
      const imgData = pageCanvas.toDataURL('image/jpeg', 0.88);
      pdf.addImage(imgData, 'JPEG', 0, 0, PAGE_WIDTH, pgH);
    }
    const safeTitle = (activeNotebook.title || 'ghi-chu').replace(/[^a-zA-Z0-9\u00C0-\u1EF9_-]+/g, '_');
    const blob = pdf.output('blob') as Blob;
    const sizeMb = blob.size / (1024 * 1024);
    const fileSize = sizeMb >= 0.1 ? `${sizeMb.toFixed(2)} MB` : `${Math.max(1, Math.round(blob.size / 1024))} KB`;
    return {
      blob,
      fileName: `${safeTitle}.pdf`,
      fileSize,
    };
  }, [activeNotebook]);

  const handleExportPdf = async () => {
    if (!activeNotebook) return;
    setIsExporting(true);
    try {
      const jspdfMod = await import('jspdf');
      const JsPdfCtor = jspdfMod.jsPDF || jspdfMod.default;
      const firstPg = activeNotebook.pages[0];
      const firstH = firstPg?.height || PAGE_HEIGHT;
      const pdf = new JsPdfCtor({
        orientation: firstH > PAGE_WIDTH ? 'portrait' : 'landscape',
        unit: 'px',
        format: [PAGE_WIDTH, firstH],
        hotfixes: ['px_scaling'],
      });
      for (let i = 0; i < activeNotebook.pages.length; i++) {
        const pg = activeNotebook.pages[i];
        const pgH = pg.height || PAGE_HEIGHT;
        if (i > 0) pdf.addPage([PAGE_WIDTH, pgH], pgH > PAGE_WIDTH ? 'portrait' : 'landscape');
        const pageCanvas = await renderPageToCanvas(pg, 1.25);
        const imgData = pageCanvas.toDataURL('image/jpeg', 0.92);
        pdf.addImage(imgData, 'JPEG', 0, 0, PAGE_WIDTH, pgH);
      }
      const safeTitle = (activeNotebook.title || 'ghi-chu').replace(/[^a-zA-Z0-9\u00C0-\u1EF9_-]+/g, '_');
      pdf.save(`${safeTitle}.pdf`);
      showToast(`Đã xuất file PDF (${activeNotebook.pages.length} trang)`);
    } catch {
      showToast('Không thể xuất file PDF, vui lòng thử lại');
    } finally {
      setIsExporting(false);
    }
  };

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        insertImageDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handlePdfFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsImportingPdf(true);
    showToast('Đang tải và xử lý các trang PDF...');

    try {
      let pdfjs = (window as any).pdfjsLib;
      if (!pdfjs) {
        let attempts = 0;
        while (!pdfjs && attempts < 25) {
          await new Promise((r) => setTimeout(r, 100));
          pdfjs = (window as any).pdfjsLib;
          attempts++;
        }
      }
      if (!pdfjs) {
        throw new Error('Trình đọc PDF chưa sẵn sàng, vui lòng tải lại trang.');
      }

      const arrayBuf = await file.arrayBuffer();
      const pdfDoc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuf) }).promise;
      const maxPagesToImport = Math.min(pdfDoc.numPages, 25);
      const importedPages: NotePage[] = [];

      for (let pageNum = 1; pageNum <= maxPagesToImport; pageNum++) {
        const pdfPage = await pdfDoc.getPage(pageNum);
        const vp1 = pdfPage.getViewport({ scale: 1 });
        const renderWidth = 1400;
        const renderScale = renderWidth / Math.max(1, vp1.width);
        const viewport = pdfPage.getViewport({ scale: renderScale });
        const pageH = Math.max(720, Math.min(2800, Math.round(PAGE_WIDTH * (vp1.height / Math.max(1, vp1.width)))));

        const offCanvas = document.createElement('canvas');
        offCanvas.width = renderWidth;
        offCanvas.height = Math.max(1, Math.round(viewport.height));
        const offCtx = offCanvas.getContext('2d');
        if (!offCtx) continue;

        offCtx.fillStyle = '#ffffff';
        offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);

        await pdfPage.render({
          canvasContext: offCtx,
          viewport,
        }).promise;

        const dataUrl = offCanvas.toDataURL('image/jpeg', 0.8);
        importedPages.push({
          id: createId('page'),
          paperStyle: 'blank',
          paperTheme: 'white',
          height: pageH,
          backgroundDataUrl: dataUrl,
          elements: [],
        });
      }

      if (importedPages.length === 0) {
        throw new Error('Không đọc được trang nào từ tệp PDF này.');
      }

      const cleanTitle = file.name.replace(/\.pdf$/i, '').trim() || 'Tài liệu PDF';
      const now = new Date().toISOString();
      const newNb: InkNoteBook = {
        id: createId('nb'),
        title: cleanTitle,
        subject: activeNotebook?.subject || 'Toán Học',
        createdAt: now,
        updatedAt: now,
        activePageIndex: 0,
        pages: importedPages,
      };

      dirtyNotebookIdsRef.current.add(newNb.id);
      metaDirtyRef.current = true;
      activePageIndexMapRef.current[newNb.id] = 0;
      setNotebooks((prev) => [newNb, ...prev]);
      setActiveNotebookId(newNb.id);
      setActivePageIndexState(0);
      setSelectedIds([]);
      scheduleBackgroundSave(600);

      requestAnimationFrame(() => {
        viewportRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        fitToViewportWidth();
      });

      const suffix =
        pdfDoc.numPages > maxPagesToImport
          ? ` (đã nhập ${maxPagesToImport}/${pdfDoc.numPages} trang đầu)`
          : ` (${importedPages.length} trang)`;
      showToast(`Đã mở file PDF${suffix} — Bạn có thể viết trực tiếp lên trang!`);
    } catch (err: any) {
      showToast(err?.message || 'Không thể mở tệp PDF, vui lòng kiểm tra lại file.');
    } finally {
      setIsImportingPdf(false);
    }
  };

  const handleDismissPopovers = useCallback(() => {
    setShowShapeMenu((v) => (v ? false : v));
    setShowSettingsMenu((v) => (v ? false : v));
    setShowZoomMenu((v) => (v ? false : v));
  }, []);

  const filteredNotebooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notebooks.filter((nb) => {
      if (filterSubject !== 'Tất cả' && nb.subject !== filterSubject) return false;
      if (q && !nb.title.toLowerCase().includes(q) && !nb.subject.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [notebooks, searchQuery, filterSubject]);

  const emptyNotebookIds = useMemo(() => {
    const empties = notebooks.filter((nb) => isNotebookEmpty(nb)).map((nb) => nb.id);
    // Keep 1 empty notebook if every notebook in the library is empty and there is > 0
    if (empties.length === notebooks.length && empties.length > 0) {
      const keepId = empties.includes(activeNotebook?.id || '') ? activeNotebook?.id : empties[0];
      return empties.filter((id) => id !== keepId);
    }
    return empties;
  }, [notebooks, activeNotebook?.id]);

  const isShapeActive = isShapeTool(tool);

  const activeColor = tool === 'highlighter' ? highlighterColor : penColor;
  const activeWidth = tool === 'highlighter' ? highlighterWidth : penWidth;

  return (
    <div
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-50 bg-slate-100 flex flex-col'
          : 'max-w-[1440px] mx-auto px-1 sm:px-3'
      }`}
    >
      <div
        className={`relative bg-white border border-slate-200/90 overflow-hidden flex flex-col ${
          isFullscreen
            ? 'flex-1 rounded-none border-0'
            : 'rounded-2xl shadow-[0_2px_12px_-2px_rgba(15,23,42,0.06)] h-[calc(100dvh-8.75rem)] min-h-[540px]'
        }`}
      >
        {/* ============================================================ */}
        {/* CALM TOP DOCUMENT & EXPORT HEADER BAR                        */}
        {/* ============================================================ */}
        <header className="h-[52px] bg-white/95 backdrop-blur-sm border-b border-slate-200/85 px-2.5 sm:px-4 flex items-center justify-between gap-2.5 shrink-0 z-30">
          {/* LEFT ZONE: Notebook Drawer, Undo/Redo Group, Paper Settings, Zoom */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              title="Danh sách sổ ghi chú"
              aria-label="Danh sách sổ ghi chú"
              className={`h-8 w-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                sidebarOpen
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Menu size={17} />
            </button>

            <div className="flex items-center bg-slate-100/90 border border-slate-200/70 rounded-lg p-0.5 shrink-0">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                title="Hoàn tác (Ctrl+Z)"
                aria-label="Hoàn tác"
                className="h-7 w-7 rounded-md flex items-center justify-center text-slate-700 hover:bg-white hover:shadow-2xs disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:shadow-none transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                <Undo2 size={15} />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                title="Làm lại (Ctrl+Y)"
                aria-label="Làm lại"
                className="h-7 w-7 rounded-md flex items-center justify-center text-slate-700 hover:bg-white hover:shadow-2xs disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:shadow-none transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                <Redo2 size={15} />
              </button>
            </div>

            <button
              ref={settingsBtnRef}
              type="button"
              onClick={() => {
                setShowSettingsMenu((v) => !v);
                setShowShapeMenu(false);
                setShowZoomMenu(false);
              }}
              title="Kiểu giấy, màu nền & quản lý trang"
              className={`h-8 px-2 sm:px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                showSettingsMenu
                  ? 'bg-blue-50 border-blue-300 text-blue-700'
                  : 'bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal size={14} className="shrink-0" />
              <span className="hidden lg:inline">Trang giấy</span>
            </button>

            <button
              ref={zoomBtnRef}
              type="button"
              onClick={() => {
                setShowZoomMenu((v) => !v);
                setShowSettingsMenu(false);
                setShowShapeMenu(false);
              }}
              title="Thu phóng trang giấy (Ctrl + Lăn chuột)"
              className={`flex h-8 px-2 rounded-lg border text-xs font-medium items-center gap-1 tabular-nums transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                showZoomMenu
                  ? 'bg-blue-50 border-blue-300 text-blue-700'
                  : 'bg-white border-slate-200/90 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span className="hidden sm:inline">
                {isFitMode ? `Fit ${Math.round(zoom * 100)}%` : `${Math.round(zoom * 100)}%`}
              </span>
              <span className="sm:hidden">{Math.round(zoom * 100)}%</span>
              <ChevronDown size={13} className="text-slate-400" />
            </button>
          </div>

          {/* CENTER ZONE: Editable Notebook Title · Subject · Page Counter */}
          <div className="flex items-center justify-center gap-1.5 min-w-0 flex-1 px-1">
            {editingTitle ? (
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={handleSaveTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveTitle();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                autoFocus
                className="h-7 px-2.5 rounded-lg border border-blue-500 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none w-36 sm:w-56"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(activeNotebook?.title || '');
                  setEditingTitle(true);
                }}
                title="Nhấn để đổi tên sổ ghi chú"
                className="font-semibold text-xs sm:text-sm text-slate-900 hover:text-blue-700 truncate max-w-[130px] sm:max-w-[240px] px-1.5 py-1 rounded-md hover:bg-slate-100/80 transition-colors cursor-pointer"
              >
                {activeNotebook?.title}
              </button>
            )}

            <span className="text-slate-300 hidden md:inline" aria-hidden="true">·</span>
            <span className="text-xs font-medium text-slate-500 hidden md:inline whitespace-nowrap">
              {activeNotebook?.subject}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-xs font-medium text-slate-600 tabular-nums whitespace-nowrap">
              Trang {activePageIndex + 1}/{activeNotebook?.pages.length || 1}
            </span>
          </div>

          {/* RIGHT ZONE: Insert Image, Open PDF, Export PNG, Export PDF, Fullscreen */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Chèn ảnh vào trang (hoặc Ctrl+V để dán)"
              aria-label="Chèn ảnh"
              className="h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ImagePlus size={15} className="text-slate-600 shrink-0" />
              <span className="hidden xl:inline">Chèn ảnh</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageFileChange}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => pdfInputRef.current?.click()}
              disabled={isImportingPdf}
              title="Tải file PDF lên để viết trực tiếp lên từng trang"
              aria-label="Mở file PDF để viết"
              className="h-8 px-2 sm:px-2.5 rounded-lg border border-slate-200/90 bg-white hover:bg-emerald-50/70 hover:border-emerald-300 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isImportingPdf ? (
                <Loader2 size={14} className="text-emerald-600 animate-spin shrink-0" />
              ) : (
                <FileUp size={14} className="text-emerald-600 shrink-0" />
              )}
              <span className="hidden sm:inline">Mở PDF</span>
            </button>
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={handlePdfFileChange}
              className="hidden"
            />

            <button
              type="button"
              onClick={handleExportPng}
              disabled={isExporting}
              title="Xuất trang hiện tại thành hình ảnh PNG"
              aria-label="Xuất hình ảnh PNG"
              className="h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Download size={14} className="text-slate-600 shrink-0" />
              <span className="hidden lg:inline">Xuất ảnh</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExporting}
              title="Xuất toàn bộ sổ ghi chú thành tệp PDF"
              aria-label="Xuất PDF"
              className="h-8 px-2.5 sm:px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <FileDown size={14} className="shrink-0" />
              <span className="hidden sm:inline">Xuất PDF</span>
            </button>

            {onSaveLesson && userRole !== 'student' && (
              <button
                type="button"
                onClick={() => setShowSaveLessonModal(true)}
                disabled={isExporting || !activeNotebook}
                title="Lưu bài viết PDF & đề đính kèm thành 1 bài học trên Google Drive / Lớp học"
                aria-label="Lưu thành Bài học"
                className="h-8 px-2.5 sm:px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <BookOpenCheck size={14} className="shrink-0" />
                <span className="hidden md:inline">Lưu thành Bài học</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              title={isFullscreen ? 'Thoát toàn màn hình (Esc)' : 'Toàn màn hình'}
              aria-label={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>
        </header>

        {/* FLOATING ZOOM POPOVER */}
        {showZoomMenu && (
          <div
            ref={zoomPopoverRef}
            role="dialog"
            aria-label="Điều chỉnh thu phóng"
            className="absolute top-14 left-3 sm:left-40 z-40 bg-white border border-slate-200 rounded-xl shadow-xl p-2 flex items-center gap-1.5 animate-in fade-in zoom-in-95 duration-100"
          >
            <button
              type="button"
              onClick={() => {
                setIsFitMode(false);
                setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))));
              }}
              title="Thu nhỏ 10%"
              className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
            >
              <ZoomOut size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                fitToViewportWidth();
                setShowZoomMenu(false);
              }}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                isFitMode
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Vừa khung
            </button>
            {[0.75, 1, 1.25].map((preset) => {
              const active = !isFitMode && Math.abs(zoom - preset) < 0.03;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setIsFitMode(false);
                    setZoom(preset);
                    setShowZoomMenu(false);
                  }}
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold tabular-nums border cursor-pointer ${
                    active
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {Math.round(preset * 100)}%
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setIsFitMode(false);
                setZoom((z) => Math.min(2.2, Number((z + 0.1).toFixed(2))));
              }}
              title="Phóng to 10%"
              className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
            >
              <ZoomIn size={14} />
            </button>
          </div>
        )}

        {/* FLOATING PAPER STYLE, THEME & PAGE MANAGEMENT POPOVER */}
        {showSettingsMenu && (
          <div
            ref={settingsPopoverRef}
            role="dialog"
            aria-label="Cài đặt giấy và trang"
            className="absolute top-14 left-2 sm:left-24 z-40 w-[calc(100%-1rem)] max-w-[430px] bg-white border border-slate-200 rounded-2xl shadow-2xl p-4 space-y-4 animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Giấy & Trang số {activePageIndex + 1}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tùy chỉnh kiểu dòng kẻ, màu nền và thao tác trang
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsMenu(false)}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                aria-label="Đóng"
              >
                <X size={15} />
              </button>
            </div>

            {activePage.backgroundDataUrl ? (
              <div className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2.5">
                Đang ghi chú trực tiếp trên trang PDF nhập vào (nét viết lưu cục bộ trên máy).
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">Kiểu dòng kẻ</div>
                  <div className="grid grid-cols-4 gap-2">
                    {(
                      [
                        { id: 'lined', label: 'Kẻ ngang', icon: AlignJustify },
                        { id: 'grid', label: 'Ô ly', icon: Grid3X3 },
                        { id: 'dots', label: 'Chấm bi', icon: MoreDotsIcon },
                        { id: 'blank', label: 'Trơn', icon: Square },
                      ] as const
                    ).map((ps) => {
                      const Icon = ps.icon;
                      const active = activePage.paperStyle === ps.id;
                      return (
                        <button
                          key={ps.id}
                          type="button"
                          onClick={() => handleUpdatePaper(ps.id, activePage.paperTheme)}
                          className={`p-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                            active
                              ? 'bg-blue-50 border-blue-500 text-blue-700 ring-1 ring-blue-500/30'
                              : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <Icon size={16} />
                          <span className="text-[11px]">{ps.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">Màu nền giấy</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(Object.keys(PAPER_THEME_META) as PaperTheme[]).map((themeKey) => {
                      const meta = PAPER_THEME_META[themeKey];
                      const active = activePage.paperTheme === themeKey;
                      return (
                        <button
                          key={themeKey}
                          type="button"
                          onClick={() => handleUpdatePaper(activePage.paperStyle, themeKey)}
                          className={`h-9 px-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                            meta.swatchClass
                          } ${active ? 'ring-2 ring-blue-600 ring-offset-1' : 'opacity-90 hover:opacity-100'}`}
                        >
                          {active && <Check size={12} />}
                          <span className="truncate">{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <button
                type="button"
                onClick={() => setStylusOnly((s) => !s)}
                className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                  stylusOnly
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <PenTool size={14} className={stylusOnly ? 'text-emerald-600' : 'text-slate-500'} />
                  <span>Chỉ nhận bút cảm ứng (chống tì tay)</span>
                </span>
                <span className={`text-[11px] font-bold ${stylusOnly ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {stylusOnly ? 'ĐANG BẬT' : 'TẮT'}
                </span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    insertPageAtIndexAndScroll(activePageIndex + 1);
                    setShowSettingsMenu(false);
                  }}
                  className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} className="text-blue-600" />
                  <span>Chèn trang mới</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleDuplicatePage();
                    setShowSettingsMenu(false);
                  }}
                  className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Copy size={14} />
                  <span>Nhân bản trang</span>
                </button>
              </div>

              {(activeNotebook && activeNotebook.pages.length > 1) || activePage.elements.length > 0 ? (
                <div className="flex items-center gap-2 flex-wrap pt-1">
                  {activeNotebook && activeNotebook.pages.length > 1 && (
                    !confirmDeletePage ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeletePage(true);
                          setConfirmClearPage(false);
                        }}
                        className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 text-slate-600 text-xs font-semibold cursor-pointer"
                      >
                        Xóa trang {activePageIndex + 1}
                      </button>
                    ) : (
                      <div className="flex-1 flex items-center justify-between gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                        <span className="text-[11px] font-semibold text-rose-700">Xóa trang?</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              handleDeleteCurrentPage();
                              setShowSettingsMenu(false);
                            }}
                            className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Xác nhận
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePage(false)}
                            className="px-2 py-0.5 rounded bg-white text-slate-700 text-[11px] border border-slate-200 cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    )
                  )}

                  {activePage.elements.length > 0 && (
                    !confirmClearPage ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmClearPage(true);
                          setConfirmDeletePage(false);
                        }}
                        className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 text-slate-600 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={13} />
                        <span>Xóa sạch nét</span>
                      </button>
                    ) : (
                      <div className="flex-1 flex items-center justify-between gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                        <span className="text-[11px] font-semibold text-rose-700">Xóa hết?</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              handleCommitElementsForPage(activePageIndex, []);
                              setSelectedIds([]);
                              setConfirmClearPage(false);
                              setShowSettingsMenu(false);
                            }}
                            className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Xác nhận
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClearPage(false)}
                            className="px-2 py-0.5 rounded bg-white text-slate-700 text-[11px] border border-slate-200 cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              ) : null}
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* MAIN BODY: COLLAPSIBLE NOTEBOOK DRAWER + CANVAS STAGE        */}
        {/* ============================================================ */}
        <div className="flex-1 flex min-h-0 relative">
          {sidebarOpen && (
            <div
              onClick={() => setSidebarOpen(false)}
              className="fixed inset-0 bg-slate-900/30 z-20 md:hidden"
              aria-hidden="true"
            />
          )}

          {sidebarOpen && (
            <aside className="absolute inset-y-0 left-0 md:static w-72 bg-white border-r border-slate-200/90 flex flex-col shrink-0 z-30 shadow-xl md:shadow-none">
              <div className="p-3 border-b border-slate-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Thư viện ({notebooks.length})
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCleanupMode((v) => !v);
                        setSelectedBulkNoteIds([]);
                        setConfirmBulkAction(null);
                        setConfirmDeleteNoteId(null);
                      }}
                      title="Dọn dẹp các sổ ghi chú không cần thiết"
                      className={`h-7 px-2 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                        cleanupMode
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700'
                      }`}
                    >
                      <CheckSquare size={12} />
                      <span>{cleanupMode ? 'Xong' : 'Dọn dẹp'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSidebarOpen(false)}
                      className="md:hidden w-7 h-7 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex items-center justify-center cursor-pointer"
                      aria-label="Đóng danh sách"
                    >
                      <X size={15} />
                    </button>
                  </div>
                </div>

                {cleanupMode && (
                  <div className="rounded-xl bg-rose-50/70 border border-rose-200/90 p-2.5 space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {emptyNotebookIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmBulkAction({
                              kind: 'empty',
                              ids: emptyNotebookIds,
                              label: `Xóa ${emptyNotebookIds.length} sổ trống chưa viết gì?`,
                            })
                          }
                          className="px-2 py-1 rounded-lg bg-white hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Xóa sổ trống ({emptyNotebookIds.length})
                        </button>
                      )}
                      {notebooks.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const otherIds = notebooks
                              .filter((n) => n.id !== activeNotebook?.id)
                              .map((n) => n.id);
                            if (otherIds.length === 0) return;
                            setConfirmBulkAction({
                              kind: 'others',
                              ids: otherIds,
                              label: `Xóa ${otherIds.length} sổ khác (chỉ giữ lại sổ đang mở)?`,
                            });
                          }}
                          className="px-2 py-1 rounded-lg bg-white hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Chỉ giữ sổ đang mở
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmBulkAction({
                            kind: 'all',
                            ids: notebooks.map((n) => n.id),
                            label: `Xóa sạch toàn bộ ${notebooks.length} sổ ghi chú và tạo 1 nháp trắng mới?`,
                          })
                        }
                        className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Xóa tất cả
                      </button>
                    </div>

                    {selectedBulkNoteIds.length > 0 && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-rose-200/70">
                        <span className="text-[11px] font-semibold text-rose-900">
                          Đã chọn {selectedBulkNoteIds.length} sổ
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmBulkAction({
                              kind: 'selected',
                              ids: selectedBulkNoteIds,
                              label: `Xóa ${selectedBulkNoteIds.length} sổ ghi chú đã chọn?`,
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          Xóa mục đã chọn
                        </button>
                      </div>
                    )}

                    {confirmBulkAction && (
                      <div className="rounded-lg bg-white border border-rose-300 p-2 space-y-2">
                        <p className="text-[11px] font-semibold text-rose-900 leading-snug">
                          {confirmBulkAction.label}
                        </p>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmBulkAction(null)}
                            className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Hủy
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const act = confirmBulkAction;
                              handleBulkDeleteNotebooks(
                                act.ids,
                                act.kind === 'all'
                                  ? 'Đã dọn sạch toàn bộ ghi chú cũ'
                                  : `Đã xóa ${act.ids.length} sổ ghi chú`
                              );
                              setCleanupMode(false);
                            }}
                            className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Xác nhận xóa
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCreateNotebook}
                  className="w-full h-9 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <Plus size={15} />
                  <span>Tạo Sổ Ghi Chú Mới</span>
                </button>

                <div className="space-y-2">
                  <div className="relative">
                    <Search
                      size={14}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm sổ ghi chú..."
                      className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-blue-500"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        aria-label="Xóa tìm kiếm"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                      Môn sổ đang mở
                    </span>
                    <select
                      value={activeNotebook?.subject || 'Toán Học'}
                      onChange={(e) => handleChangeSubject(e.target.value as NoteSubject)}
                      aria-label="Chọn môn học cho sổ đang mở"
                      title="Đổi môn học cho sổ đang mở"
                      className="h-7 px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer focus:outline-none focus:border-blue-500"
                    >
                      {NOTE_SUBJECTS.map((subj) => (
                        <option key={subj} value={subj}>
                          {subj}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                  {(['Tất cả', ...NOTE_SUBJECTS] as const).map((subj) => (
                    <button
                      key={subj}
                      type="button"
                      onClick={() => setFilterSubject(subj)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        filterSubject === subj
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                      }`}
                    >
                      {subj}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {filteredNotebooks.length === 0 ? (
                  <div className="text-center py-10 px-4">
                    <p className="text-xs font-medium text-slate-500">
                      Không có sổ ghi chú phù hợp.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setFilterSubject('Tất cả');
                      }}
                      className="mt-2 text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                    >
                      Xem tất cả sổ
                    </button>
                  </div>
                ) : (
                  filteredNotebooks.map((nb) => {
                    const isActive = nb.id === activeNotebook?.id;
                    const isConfirmingDel = confirmDeleteNoteId === nb.id;
                    const isCheckedBulk = selectedBulkNoteIds.includes(nb.id);
                    const emptyFlag = isNotebookEmpty(nb);
                    return (
                      <div
                        key={nb.id}
                        className={`group rounded-xl p-2.5 border transition-colors ${
                          isCheckedBulk
                            ? 'bg-rose-50/75 border-rose-200'
                            : isActive
                            ? 'bg-blue-50/75 border-blue-200/90'
                            : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200/70'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          {cleanupMode && (
                            <input
                              type="checkbox"
                              checked={isCheckedBulk}
                              onChange={() => {
                                setConfirmBulkAction(null);
                                setSelectedBulkNoteIds((prev) =>
                                  prev.includes(nb.id)
                                    ? prev.filter((x) => x !== nb.id)
                                    : [...prev, nb.id]
                                );
                              }}
                              aria-label={`Chọn sổ ${nb.title}`}
                              className="mt-1 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer shrink-0"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (cleanupMode) {
                                setConfirmBulkAction(null);
                                setSelectedBulkNoteIds((prev) =>
                                  prev.includes(nb.id)
                                    ? prev.filter((x) => x !== nb.id)
                                    : [...prev, nb.id]
                                );
                                return;
                              }
                              setActiveNotebookId(nb.id);
                              setSelectedIds([]);
                              setConfirmDeleteNoteId(null);
                              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                setSidebarOpen(false);
                              }
                            }}
                            className="flex-1 text-left min-w-0 cursor-pointer"
                          >
                            <div
                              className={`text-xs font-semibold truncate ${
                                isActive ? 'text-blue-950' : 'text-slate-900'
                              }`}
                            >
                              {nb.title}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5">
                              <span>{nb.subject}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{nb.pages.length} trang</span>
                              {emptyFlag && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-600 font-medium">Trống</span>
                                </>
                              )}
                              {currentUserName && isActive && !emptyFlag && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{currentUserName}</span>
                                </>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                              {formatShortDate(nb.updatedAt)}
                            </div>
                          </button>

                          {!cleanupMode &&
                            (!isConfirmingDel ? (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteNoteId(nb.id)}
                                title="Xóa sổ ghi chú"
                                className={`p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-opacity shrink-0 cursor-pointer ${
                                  isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                                }`}
                              >
                                <Trash2 size={13} />
                              </button>
                            ) : (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteNotebook(nb.id)}
                                  className="px-2 py-1 rounded-md bg-rose-600 text-white text-[10px] font-bold hover:bg-rose-700 cursor-pointer"
                                >
                                  Xóa
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteNoteId(null)}
                                  className="px-1.5 py-1 rounded-md bg-slate-200 text-slate-700 text-[10px] font-semibold hover:bg-slate-300 cursor-pointer"
                                >
                                  Hủy
                                </button>
                              </div>
                            ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/70 text-[10px] text-slate-500 flex items-center justify-between gap-2">
                <span>Ctrl+Z: Hoàn tác</span>
                <span>·</span>
                <span>Space: Kéo trang</span>
                <span>·</span>
                <span>Ctrl+V: Dán ảnh</span>
              </div>

              {saveWarning && (
                <div className="p-2.5 border-t border-amber-200 bg-amber-50 text-[11px] text-amber-800">
                  {saveWarning}
                </div>
              )}
            </aside>
          )}

          {/* Canvas Interactive Stage */}
          <div className="flex-1 flex flex-col min-w-0 bg-[#eef2f6] relative">
            {/* Floating Selection Bar */}
            {selectedIds.length > 0 && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-lg rounded-xl px-3 py-1.5 flex items-center gap-2 max-w-[calc(100%-1.5rem)] overflow-x-auto no-scrollbar">
                <span className="text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                  Đã chọn {selectedIds.length} mục
                </span>
                <div className="w-px h-4 bg-slate-200 shrink-0" />
                <div className="flex items-center gap-1.5 shrink-0">
                  {INK_COLOR_SWATCHES.slice(0, 6).map((sw) => (
                    <button
                      key={sw.color}
                      type="button"
                      onClick={() => handleRecolorSelected(sw.color)}
                      title={`Đổi màu: ${sw.label}`}
                      className="w-4 h-4 rounded-full border border-slate-300 hover:scale-115 transition-transform cursor-pointer"
                      style={{ backgroundColor: sw.color }}
                    />
                  ))}
                </div>
                <div className="w-px h-4 bg-slate-200 shrink-0" />
                {hasSelectedImage && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleScaleSelectedImages(0.85)}
                      title="Thu nhỏ ảnh"
                      className="px-2 py-1 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <ZoomOut size={13} />
                      <span>Nhỏ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleScaleSelectedImages(1.18)}
                      title="Phóng to ảnh"
                      className="px-2 py-1 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <ZoomIn size={13} />
                      <span>Lớn</span>
                    </button>
                    <div className="w-px h-4 bg-slate-200 shrink-0" />
                  </>
                )}
                <button
                  type="button"
                  onClick={handleDuplicateSelected}
                  className="px-2 py-1 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy size={13} />
                  <span>Nhân bản</span>
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  className="px-2 py-1 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 size={13} />
                  <span>Xóa</span>
                </button>
              </div>
            )}

            {/* Exam Review Import Progress Banner */}
            {examImportProgress && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 bg-blue-700 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2.5 animate-in fade-in">
                <Loader2 size={15} className="animate-spin shrink-0" />
                <span className="tabular-nums">
                  Đang chuyển câu hỏi đề &ldquo;{examImportProgress.title}&rdquo; vào ghi chú (
                  {examImportProgress.current}/{examImportProgress.total})...
                </span>
              </div>
            )}

            {/* Floating Toast Notification */}
            {toastMsg && (
              <div className="absolute top-3 right-3 z-30 bg-slate-900 text-white text-xs font-semibold px-3.5 py-2 rounded-xl shadow-lg flex items-center gap-2 animate-in fade-in">
                <Check size={14} className="text-emerald-400 shrink-0" />
                <span>{toastMsg}</span>
              </div>
            )}

            {/* Continuous Multi-Page Scrollable Viewport */}
            <div
              ref={viewportRef}
              onScroll={handleViewportScroll}
              onWheel={handleViewportWheel}
              className="flex-1 overflow-auto p-2.5 sm:p-6 pb-28"
            >
              <div className="min-w-full w-max flex flex-col items-center">
                {(activeNotebook?.pages || [activePage]).map((pg, idx, arr) => (
                  <InkPageCanvas
                    key={pg.id}
                    page={pg}
                    pageIndex={idx}
                    totalPages={arr.length}
                    isActive={idx === activePageIndex}
                    zoom={zoom}
                    tool={tool}
                    penColor={penColor}
                    penWidth={penWidth}
                    highlighterColor={highlighterColor}
                    highlighterWidth={highlighterWidth}
                    stylusOnly={stylusOnly}
                    isSpacePressed={isSpacePressed}
                    selectedIds={idx === activePageIndex ? selectedIds : EMPTY_SELECTED_IDS}
                    viewportRef={viewportRef}
                    onFocusPage={handleFocusPage}
                    onSelectIds={setSelectedIds}
                    onCommitElements={handleCommitElementsForPage}
                    onEraseElements={handleEraseElementsForPage}
                    onUpdatePageTitle={handleUpdatePageTitle}
                    onInsertPageBefore={insertPageAtIndexAndScroll}
                    onDeletePage={handleDeletePageAtIndex}
                    onDismissPopovers={handleDismissPopovers}
                    onDrawingStateChange={handleDrawingStateChange}
                  />
                ))}

                {/* Bottom Manual Add Page Button */}
                <div className="pt-5 pb-4 flex items-center justify-center shrink-0">
                  <button
                    type="button"
                    onClick={appendPageAndScroll}
                    className="h-9 px-4 rounded-xl border border-slate-200/90 bg-white hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-blue-700 text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={14} className="text-blue-600" />
                    <span>Thêm trang mới</span>
                  </button>
                </div>
              </div>
            </div>

            {/* ============================================================ */}
            {/* FLOATING STUDIO INK DOCK & SHAPE RULER POPOVER               */}
            {/* ============================================================ */}
            {showShapeMenu && (
              <div
                ref={shapePopoverRef}
                role="dialog"
                aria-label="Bảng chọn hình học và văn bản"
                className="absolute bottom-[74px] left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-auto sm:right-6 z-40 w-[292px] bg-white/98 backdrop-blur-md border border-slate-200/95 rounded-2xl shadow-2xl p-3 animate-in fade-in zoom-in-95 duration-100"
              >
                <div className="flex items-center justify-between px-1 pb-2 mb-2 border-b border-slate-100">
                  <span className="text-xs font-semibold text-slate-800">
                    Thước hình &amp; Văn bản
                  </span>
                  <span className="text-[11px] font-medium text-slate-400">Giữ Shift: căn đều</span>
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {RULER_GRID_ITEMS.map((item) => {
                    const isActive = tool === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (item.id === 'text') {
                            setTool('text');
                          } else {
                            setTool(item.id);
                            setLastShapeTool(item.id);
                          }
                          setShowShapeMenu(false);
                        }}
                        title={item.label}
                        aria-label={item.label}
                        aria-pressed={isActive}
                        className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        <ShapeGlyph shape={item.id} size={19} />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div
              aria-label="Thanh công cụ viết tay"
              className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-1rem)] bg-white/95 backdrop-blur-md border border-slate-200/95 shadow-[0_14px_36px_-6px_rgba(15,23,42,0.16),0_2px_8px_rgba(15,23,42,0.06)] rounded-2xl px-3 py-1.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
            >
              {/* Active Pen Nib Swatch Button */}
              <button
                type="button"
                onClick={() => setTool('pen')}
                title="Bút mực viết tay"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-xs shrink-0 cursor-pointer transition-transform hover:scale-105 border border-black/10"
                style={{
                  backgroundColor:
                    tool === 'highlighter'
                      ? '#1e293b'
                      : penColor === '#ffffff'
                      ? '#334155'
                      : penColor,
                }}
              >
                <PenNibIcon size={16} />
              </button>

              {/* Pen Color Dots + Custom Picker */}
              <div className="flex items-center gap-1.5 px-1 shrink-0">
                {SCRBLE_PEN_SWATCHES.map((sw) => {
                  const selected =
                    tool !== 'highlighter' && penColor.toLowerCase() === sw.color.toLowerCase();
                  return (
                    <button
                      key={sw.color}
                      type="button"
                      onClick={() => {
                        setPenColor(sw.color);
                        if (tool === 'highlighter' || tool === 'eraser_stroke') {
                          setTool('pen');
                        }
                      }}
                      title={`Màu mực: ${sw.label}`}
                      aria-label={`Màu mực: ${sw.label}`}
                      className={`rounded-full transition-transform cursor-pointer shrink-0 ${
                        selected
                          ? 'w-4 h-4 ring-2 ring-blue-600 ring-offset-2 scale-105'
                          : 'w-3.5 h-3.5 hover:scale-115 opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: sw.color }}
                    />
                  );
                })}

                <label
                  title="Chọn màu tùy chỉnh"
                  className="w-6 h-6 rounded-full border border-slate-300 overflow-hidden cursor-pointer flex items-center justify-center bg-slate-50 hover:bg-slate-100 shrink-0 transition-colors"
                >
                  <Palette size={12} className="text-slate-600" />
                  <input
                    type="color"
                    value={activeColor}
                    onChange={(e) => {
                      if (tool === 'highlighter') setHighlighterColor(e.target.value);
                      else {
                        setPenColor(e.target.value);
                        if (tool === 'eraser_stroke') setTool('pen');
                      }
                    }}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="w-px h-5 bg-slate-200/90 shrink-0" />

              {/* Highlighter Vibrant Circles */}
              <div className="flex items-center gap-1.5 shrink-0">
                {SCRBLE_HIGHLIGHTER_SWATCHES.map((sw) => {
                  const selected =
                    tool === 'highlighter' &&
                    highlighterColor.toLowerCase() === sw.color.toLowerCase();
                  return (
                    <button
                      key={sw.color}
                      type="button"
                      onClick={() => {
                        setHighlighterColor(sw.color);
                        setTool('highlighter');
                      }}
                      title={`Bút dạ quang: ${sw.label}`}
                      aria-label={`Bút dạ quang: ${sw.label}`}
                      className={`w-5 h-5 rounded-full transition-transform cursor-pointer shrink-0 ${
                        selected
                          ? 'ring-2 ring-slate-900 ring-offset-2 scale-105'
                          : 'hover:scale-110 opacity-90 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: sw.color }}
                    />
                  );
                })}
              </div>

              <div className="w-px h-5 bg-slate-200/90 shrink-0" />

              {/* Stroke Width Presets tinted in active color */}
              <div className="flex items-center gap-1 bg-slate-100/90 rounded-xl p-1 shrink-0">
                {(tool === 'highlighter' ? [14, 22, 34] : [2, 3.5, 6.5]).map((w, idx) => {
                  const sizePx = idx === 0 ? 5 : idx === 1 ? 8.5 : 12.5;
                  const selected = Math.abs(activeWidth - w) < 0.7;
                  const dotColor = activeColor === '#ffffff' ? '#475569' : activeColor;
                  return (
                    <button
                      key={w}
                      type="button"
                      onClick={() => {
                        if (tool === 'highlighter') setHighlighterWidth(w);
                        else setPenWidth(w);
                      }}
                      title={`Cỡ nét ${w}px`}
                      aria-label={`Cỡ nét ${w}px`}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                        selected ? 'bg-white shadow-xs ring-1 ring-slate-300' : 'hover:bg-white/60'
                      }`}
                    >
                      <span
                        className="rounded-full block"
                        style={{ width: sizePx, height: sizePx, backgroundColor: dotColor }}
                      />
                    </button>
                  );
                })}
              </div>

              <div className="w-px h-5 bg-slate-200/90 shrink-0" />

              {/* Primary Drawing Tools */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setTool('pen')}
                  title="Bút mực tự do (hỗ trợ lực nhấn)"
                  aria-label="Bút mực tự do"
                  aria-pressed={tool === 'pen'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                    tool === 'pen'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <PenLine size={16} />
                </button>

                <button
                  type="button"
                  onClick={() => setTool('pencil')}
                  title="Bút chì nét đều"
                  aria-label="Bút chì nét đều"
                  aria-pressed={tool === 'pencil'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                    tool === 'pencil'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Pencil size={15} />
                </button>

                <button
                  ref={activeShapeBtnRef}
                  type="button"
                  onClick={() => {
                    if (!isShapeActive && tool !== 'text') {
                      setTool(lastShapeTool);
                    } else {
                      setShowShapeMenu((v) => !v);
                    }
                    setShowSettingsMenu(false);
                    setShowZoomMenu(false);
                  }}
                  title="Thước hình học & Văn bản (nhấn lần nữa để chọn hình)"
                  aria-label="Thước hình học và văn bản"
                  aria-pressed={isShapeActive || tool === 'text'}
                  className={`h-9 px-2.5 rounded-xl flex items-center gap-1 transition-colors cursor-pointer ${
                    isShapeActive || tool === 'text'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <ShapeGlyph shape={tool === 'text' ? 'text' : lastShapeTool} size={17} />
                  <ChevronDown size={12} className="opacity-75" />
                </button>

                <button
                  type="button"
                  onClick={() => setTool('eraser_stroke')}
                  title="Tẩy nét (chạm hoặc quét qua nét cần xóa)"
                  aria-label="Tẩy nét"
                  aria-pressed={tool === 'eraser_stroke'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                    tool === 'eraser_stroke'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Eraser size={16} />
                </button>

                <button
                  type="button"
                  onClick={() => setTool('select')}
                  title="Chọn, di chuyển, phóng to/nhỏ ảnh & đổi màu"
                  aria-label="Khoanh vùng chọn"
                  aria-pressed={tool === 'select'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                    tool === 'select'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Lasso size={16} />
                </button>

                <button
                  type="button"
                  onClick={() => setTool('laser')}
                  title="Đèn Laser chỉ bài"
                  aria-label="Đèn Laser chỉ bài"
                  aria-pressed={tool === 'laser'}
                  className={`w-9 h-9 rounded-xl hidden sm:flex items-center justify-center transition-colors cursor-pointer ${
                    tool === 'laser'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Sparkles size={15} />
                </button>
              </div>

              <div className="w-px h-5 bg-slate-200/90 shrink-0 hidden md:block" />

              <button
                type="button"
                onClick={() => setStylusOnly((s) => !s)}
                title={stylusOnly ? 'Đang bật chế độ chỉ bút cảm ứng (chống tì tay)' : 'Bật chế độ chỉ bút cảm ứng (chống tì tay)'}
                aria-pressed={stylusOnly}
                className={`h-9 px-2.5 rounded-xl hidden md:flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  stylusOnly
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <PenTool size={14} />
                <span className="hidden lg:inline">Chống tì tay</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {onSaveLesson && activeNotebook && (
        <SaveNotesAsLessonModal
          isOpen={showSaveLessonModal}
          onClose={() => setShowSaveLessonModal(false)}
          notebook={activeNotebook}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          userRole={userRole}
          classrooms={classrooms}
          exams={exams}
          lessons={lessons}
          onSaveLesson={async (lesson) => {
            await onSaveLesson(lesson);
            showToast(`Đã đăng bài học "${lesson.title}" vào lớp học!`);
          }}
          onDeleteNotebookAfterSave={(notebookId) => {
            handleBulkDeleteNotebooks([notebookId], 'Đã đăng bài học và dọn sổ nháp khỏi Ghi chú');
          }}
          onOpenSavedLesson={onOpenSavedLesson}
          generatePdfBlob={buildNotebookPdfBlob}
        />
      )}
    </div>
  );
};

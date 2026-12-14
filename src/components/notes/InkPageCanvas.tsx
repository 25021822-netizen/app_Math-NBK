import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  InkElement,
  InkPoint,
  InkShape,
  InkStroke,
  InkTextItem,
  InkTool,
  MATH_QUICK_SYMBOLS,
  NotePage,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PaperStyle,
  PaperTheme,
  StrokeSmoothingLevel,
  isShapeTool,
} from './types';
import {
  drawElement,
  drawInkShape,
  drawInkStroke,
  drawPageBackgroundImage,
  drawPaperBackground,
  drawYellowObjectBorder,
  getElementBounds,
  hitTestElement,
  isElementInLasso,
  scaleElement,
  simplifyInkPoints,
  translateElement,
} from './inkRenderer';

// Module-level decoded HTMLImageElement cache shared across page remounts & scrolling
const SHARED_IMAGE_CACHE = new Map<string, HTMLImageElement>();

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface SelectionBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const HANDLE_CURSOR_MAP: Record<ResizeHandle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

const HIGH_CONTRAST_ARROW_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 22 22'%3E%3Cpath d='M3 2.5L8.2 17.5L10.9 11.4L17 8.8L3 2.5Z' fill='%230f172a' stroke='%23ffffff' stroke-width='1.8' stroke-linejoin='round'/%3E%3C/svg%3E") 3 2, default`;

function computeSelectionBounds(
  elements: InkElement[],
  selSet: Set<string>
): SelectionBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  for (const el of elements) {
    if (!selSet.has(el.id)) continue;
    const b = getElementBounds(el);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
    found = true;
  }
  return found ? { minX, minY, maxX, maxY } : null;
}

function hitTestResizeHandle(
  bounds: SelectionBounds,
  px: number,
  py: number,
  hitRadius: number
): ResizeHandle | null {
  const pad = 8;
  const left = bounds.minX - pad;
  const top = bounds.minY - pad;
  const right = bounds.maxX + pad;
  const bottom = bounds.maxY + pad;
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;

  const candidates: Array<{ handle: ResizeHandle; x: number; y: number }> = [
    { handle: 'nw', x: left, y: top },
    { handle: 'ne', x: right, y: top },
    { handle: 'se', x: right, y: bottom },
    { handle: 'sw', x: left, y: bottom },
    { handle: 'n', x: cx, y: top },
    { handle: 's', x: cx, y: bottom },
    { handle: 'w', x: left, y: cy },
    { handle: 'e', x: right, y: cy },
  ];

  let best: ResizeHandle | null = null;
  let bestDist = hitRadius;
  for (const c of candidates) {
    const d = Math.hypot(px - c.x, py - c.y);
    if (d <= bestDist) {
      bestDist = d;
      best = c.handle;
    }
  }
  return best;
}

function computeResizedBounds(
  orig: SelectionBounds,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  maxPageWidth: number,
  maxPageHeight: number,
  keepAspect: boolean
): SelectionBounds {
  const minSize = 24;
  const origW = Math.max(minSize, orig.maxX - orig.minX);
  const origH = Math.max(minSize, orig.maxY - orig.minY);

  let minX = orig.minX;
  let minY = orig.minY;
  let maxX = orig.maxX;
  let maxY = orig.maxY;

  if (handle.includes('w')) {
    minX = Math.min(orig.maxX - minSize, Math.max(0, orig.minX + dx));
  }
  if (handle.includes('e')) {
    maxX = Math.max(orig.minX + minSize, Math.min(maxPageWidth, orig.maxX + dx));
  }
  if (handle.includes('n')) {
    minY = Math.min(orig.maxY - minSize, Math.max(0, orig.minY + dy));
  }
  if (handle.includes('s')) {
    maxY = Math.max(orig.minY + minSize, Math.min(maxPageHeight, orig.maxY + dy));
  }

  const isCorner = handle === 'nw' || handle === 'ne' || handle === 'sw' || handle === 'se';
  if (isCorner && keepAspect) {
    const rawW = maxX - minX;
    const rawH = maxY - minY;
    const sx = rawW / origW;
    const sy = rawH / origH;
    let s = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;

    const anchorLeft = handle === 'ne' || handle === 'se';
    const anchorTop = handle === 'sw' || handle === 'se';
    const availW = anchorLeft ? maxPageWidth - orig.minX : orig.maxX;
    const availH = anchorTop ? maxPageHeight - orig.minY : orig.maxY;

    const minScale = Math.max(minSize / origW, minSize / origH);
    const maxScale = Math.max(minScale, Math.min(availW / origW, availH / origH));
    s = Math.max(minScale, Math.min(maxScale, s));

    const w = origW * s;
    const h = origH * s;
    if (anchorLeft) {
      minX = orig.minX;
      maxX = minX + w;
    } else {
      maxX = orig.maxX;
      minX = maxX - w;
    }
    if (anchorTop) {
      minY = orig.minY;
      maxY = minY + h;
    } else {
      maxY = orig.maxY;
      minY = maxY - h;
    }
  }

  return { minX, minY, maxX, maxY };
}

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

interface LaserStroke {
  points: LaserPoint[];
}

export interface InkPageCanvasProps {
  page: NotePage;
  pageIndex: number;
  totalPages: number;
  isActive: boolean;
  zoom: number;
  tool: InkTool;
  penColor: string;
  penWidth: number;
  highlighterColor: string;
  highlighterWidth: number;
  stylusOnly: boolean;
  strokeSmoothing?: StrokeSmoothingLevel;
  isSpacePressed: boolean;
  selectedIds: string[];
  viewportRef: React.RefObject<HTMLDivElement | null>;
  onFocusPage: (pageIndex: number) => void;
  onSelectIds: (ids: string[]) => void;
  onCommitElements: (pageIndex: number, nextElements: InkElement[], recordHistory?: boolean) => void;
  onEraseElements: (pageIndex: number, erasedIds: Set<string>, pushHistoryOnce: boolean) => void;
  onUpdatePageTitle: (pageIndex: number, title: string) => void;
  onInsertPageBefore?: (pageIndex: number) => void;
  onDeletePage?: (pageIndex: number) => void;
  onDismissPopovers: () => void;
  onDrawingStateChange?: (drawing: boolean) => void;
}

function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const SMOOTHING_PRESETS: Record<
  StrokeSmoothingLevel,
  { baseAlpha: number; fastAlpha: number; cornerBoost: number }
> = {
  light: { baseAlpha: 0.72, fastAlpha: 0.94, cornerBoost: 0.22 },
  medium: { baseAlpha: 0.48, fastAlpha: 0.86, cornerBoost: 0.34 },
  high: { baseAlpha: 0.28, fastAlpha: 0.74, cornerBoost: 0.45 },
};

const InkPageCanvasInner: React.FC<InkPageCanvasProps> = ({
  page,
  pageIndex,
  totalPages,
  isActive,
  zoom,
  tool,
  penColor,
  penWidth,
  highlighterColor,
  highlighterWidth,
  stylusOnly,
  strokeSmoothing = 'medium',
  isSpacePressed,
  selectedIds,
  viewportRef,
  onFocusPage,
  onSelectIds,
  onCommitElements,
  onEraseElements,
  onUpdatePageTitle,
  onInsertPageBefore,
  onDeletePage,
  onDismissPopovers,
  onDrawingStateChange,
}) => {
  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [imageLoadTick, setImageLoadTick] = useState<number>(0);
  const [isNearViewport, setIsNearViewport] = useState<boolean>(
    () => pageIndex < 3 || isActive
  );

  const renderedBaseRef = useRef<{
    pageId: string;
    paperStyle: PaperStyle;
    paperTheme: PaperTheme;
    backgroundDataUrl?: string;
    pageHeight: number;
    dpr: number;
    elements: InkElement[];
    hadHidden: boolean;
    imageLoadTick: number;
  } | null>(null);

  const strokeFilterRef = useRef<{
    fx: number;
    fy: number;
    fp: number;
    lastRawX: number;
    lastRawY: number;
    lastRawT: number;
  } | null>(null);
  const pendingClearOverlayRef = useRef<boolean>(false);
  const lastEraserPtRef = useRef<{ x: number; y: number } | null>(null);

  const canvasRectRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const liveCursorElRef = useRef<HTMLDivElement | null>(null);
  const stylusPointerHintRef = useRef<SVGSVGElement | null>(null);
  const lastClientCursorRef = useRef<{ x: number; y: number } | null>(null);

  const handleImageLoaded = useCallback(() => {
    renderedBaseRef.current = null;
    setImageLoadTick((n) => n + 1);
  }, []);

  const [editingTitleBox, setEditingTitleBox] = useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  useEffect(() => {
    setConfirmDelete(false);
  }, [page.id, totalPages]);
  const [pageTitleDraft, setPageTitleDraft] = useState<string>(page.pageTitle || '');

  useEffect(() => {
    setPageTitleDraft(page.pageTitle || '');
  }, [page.pageTitle]);

  const [editingText, setEditingText] = useState<{
    id: string | null;
    x: number;
    y: number;
    text: string;
    fontSize: number;
    color: string;
  } | null>(null);

  // Live drawing refs
  const activeStrokeRef = useRef<InkStroke | null>(null);
  const activeShapeRef = useRef<InkShape | null>(null);
  const lassoPointsRef = useRef<Array<{ x: number; y: number }> | null>(null);
  const draggingSelectionRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    ids: Set<string>;
  } | null>(null);
  const resizingSelectionRef = useRef<{
    active: boolean;
    handle: ResizeHandle;
    startX: number;
    startY: number;
    origBounds: SelectionBounds;
    nextBounds: SelectionBounds;
    ids: Set<string>;
    keepAspect: boolean;
  } | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const hoverCursorRef = useRef<string | null>(null);
  const updateHoverCursor = useCallback((next: string | null) => {
    if (hoverCursorRef.current !== next) {
      hoverCursorRef.current = next;
      setHoverCursor(next);
    }
  }, []);

  useEffect(() => {
    if (tool !== 'select' || !isActive || selectedIds.length === 0) {
      updateHoverCursor(null);
    }
  }, [tool, isActive, selectedIds.length, updateHoverCursor]);

  const hideLiveCursor = useCallback(() => {
    lastClientCursorRef.current = null;
    const el = liveCursorElRef.current;
    if (el) {
      el.style.opacity = '0';
    }
  }, []);

  const positionLiveCursorFromClient = useCallback(
    (clientX: number, clientY: number, pointerType?: string) => {
      const el = liveCursorElRef.current;
      const canvas = overlayCanvasRef.current;
      if (!el || !canvas) return;

      if (stylusOnly && pointerType === 'touch') {
        el.style.opacity = '0';
        return;
      }
      if (isSpacePressed || tool === 'text' || Boolean(hoverCursorRef.current)) {
        el.style.opacity = '0';
        return;
      }

      lastClientCursorRef.current = { x: clientX, y: clientY };
      const rect = canvasRectRef.current || canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const localX = clientX - rect.left;
      const localY = clientY - rect.top;

      if (
        !isPointerDownRef.current &&
        (localX < -2 || localY < -2 || localX > rect.width + 2 || localY > rect.height + 2)
      ) {
        el.style.opacity = '0';
        return;
      }

      el.style.transform = `translate3d(${localX.toFixed(1)}px, ${localY.toFixed(1)}px, 0)`;
      el.style.opacity = '1';
      if (stylusPointerHintRef.current) {
        stylusPointerHintRef.current.style.opacity = pointerType === 'pen' ? '1' : '0';
      }
    },
    [isSpacePressed, stylusOnly, tool]
  );

  useEffect(() => {
    if (isSpacePressed || tool === 'text' || Boolean(hoverCursor)) {
      const el = liveCursorElRef.current;
      if (el) el.style.opacity = '0';
    }
  }, [isSpacePressed, tool, hoverCursor]);

  const panningRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const isPointerDownRef = useRef<boolean>(false);
  const eraserHistoryPushedRef = useRef<boolean>(false);
  const erasedThisGestureRef = useRef<Set<string>>(new Set());
  const laserStrokesRef = useRef<LaserStroke[]>([]);
  const isDrawingLaserRef = useRef<boolean>(false);
  const overlayRafRef = useRef<number | null>(null);

  const pageSelectedIds = isActive ? selectedIds : [];
  const pageHeight = page.height || PAGE_HEIGHT;
  const shouldRenderCanvas = isActive || isNearViewport;

  useEffect(() => {
    if (isActive) {
      setIsNearViewport(true);
    }
  }, [isActive]);

  useEffect(() => {
    const el = pageContainerRef.current;
    const root = viewportRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === el) {
            setIsNearViewport(entry.isIntersecting);
          }
        }
      },
      {
        root: root || null,
        rootMargin: '900px 0px',
        threshold: 0,
      }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewportRef]);

  const redrawBaseCanvas = useCallback(() => {
    const canvas = baseCanvasRef.current;
    if (!canvas) return;

    if (!shouldRenderCanvas) {
      if (canvas.width !== 0 || canvas.height !== 0) {
        canvas.width = 0;
        canvas.height = 0;
      }
      renderedBaseRef.current = null;
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(PAGE_WIDTH * dpr);
    const targetH = Math.round(pageHeight * dpr);
    const resized = canvas.width !== targetW || canvas.height !== targetH;
    if (resized) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const hiddenIds = draggingSelectionRef.current?.active
      ? draggingSelectionRef.current.ids
      : resizingSelectionRef.current?.active
      ? resizingSelectionRef.current.ids
      : null;

    const prev = renderedBaseRef.current;
    const effectiveStyle = page.backgroundDataUrl ? 'blank' : page.paperStyle;
    const effectiveTheme = page.backgroundDataUrl ? 'white' : page.paperTheme;

    // O(1) Incremental fast-path: if only new non-image element(s) were appended, draw ONLY those
    if (
      !resized &&
      !hiddenIds &&
      prev &&
      !prev.hadHidden &&
      prev.pageId === page.id &&
      prev.paperStyle === effectiveStyle &&
      prev.paperTheme === effectiveTheme &&
      prev.backgroundDataUrl === page.backgroundDataUrl &&
      prev.pageHeight === pageHeight &&
      prev.dpr === dpr &&
      prev.imageLoadTick === imageLoadTick &&
      page.elements.length > prev.elements.length
    ) {
      let prefixMatches = true;
      for (let i = 0; i < prev.elements.length; i++) {
        if (prev.elements[i] !== page.elements[i]) {
          prefixMatches = false;
          break;
        }
      }
      if (prefixMatches) {
        let hasAppendedImage = false;
        for (let i = prev.elements.length; i < page.elements.length; i++) {
          if (page.elements[i].kind === 'image') {
            hasAppendedImage = true;
            break;
          }
        }
        if (!hasAppendedImage) {
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          for (let i = prev.elements.length; i < page.elements.length; i++) {
            drawElement(ctx, page.elements[i], SHARED_IMAGE_CACHE, handleImageLoaded);
          }
          ctx.restore();
          renderedBaseRef.current = {
            pageId: page.id,
            paperStyle: effectiveStyle,
            paperTheme: effectiveTheme,
            backgroundDataUrl: page.backgroundDataUrl,
            pageHeight,
            dpr,
            elements: page.elements,
            hadHidden: false,
            imageLoadTick,
          };
          return;
        }
      }
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPaperBackground(ctx, PAGE_WIDTH, pageHeight, effectiveStyle, effectiveTheme);

    if (page.backgroundDataUrl) {
      drawPageBackgroundImage(ctx, page, pageHeight, SHARED_IMAGE_CACHE, handleImageLoaded);
    }

    for (const el of page.elements) {
      if (el.kind === 'image' && (!hiddenIds || !hiddenIds.has(el.id))) {
        drawElement(ctx, el, SHARED_IMAGE_CACHE, handleImageLoaded);
      }
    }
    for (const el of page.elements) {
      if (el.kind !== 'image' && (!hiddenIds || !hiddenIds.has(el.id))) {
        drawElement(ctx, el, SHARED_IMAGE_CACHE, handleImageLoaded);
      }
    }
    ctx.restore();

    renderedBaseRef.current = {
      pageId: page.id,
      paperStyle: effectiveStyle,
      paperTheme: effectiveTheme,
      backgroundDataUrl: page.backgroundDataUrl,
      pageHeight,
      dpr,
      elements: page.elements,
      hadHidden: Boolean(hiddenIds),
      imageLoadTick,
    };
  }, [page, pageHeight, imageLoadTick, shouldRenderCanvas, handleImageLoaded]);

  const redrawOverlayCanvas = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;

    if (!shouldRenderCanvas) {
      if (canvas.width !== 0 || canvas.height !== 0) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(PAGE_WIDTH * dpr);
    const targetH = Math.round(pageHeight * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const drag = draggingSelectionRef.current;
    const resize = resizingSelectionRef.current;
    const activeStroke = activeStrokeRef.current;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Dragged or Resized elements preview
    if (drag?.active) {
      ctx.save();
      ctx.translate(drag.dx, drag.dy);
      for (const el of page.elements) {
        if (drag.ids.has(el.id)) {
          drawElement(ctx, el, SHARED_IMAGE_CACHE);
        }
      }
      ctx.restore();
    } else if (resize?.active) {
      for (const el of page.elements) {
        if (resize.ids.has(el.id)) {
          const scaled = scaleElement(el, resize.origBounds, resize.nextBounds);
          drawElement(ctx, scaled, SHARED_IMAGE_CACHE);
        }
      }
    }

    // 2. Active stroke (pencil / highlighter / fallback)
    if (activeStroke) {
      drawInkStroke(ctx, activeStroke);
    }

    // 3. Active shape
    if (activeShapeRef.current) {
      drawInkShape(ctx, activeShapeRef.current);
    }

    // 4. Selection yellow object borders, 8 resize handles & group bounding box
    if (pageSelectedIds.length > 0) {
      const selSet = new Set(pageSelectedIds);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let found = false;
      const dx = drag?.active ? drag.dx : 0;
      const dy = drag?.active ? drag.dy : 0;

      for (const el of page.elements) {
        if (!selSet.has(el.id)) continue;
        const previewEl = resize?.active ? scaleElement(el, resize.origBounds, resize.nextBounds) : el;
        drawYellowObjectBorder(ctx, previewEl, dx, dy);
        const b = getElementBounds(previewEl);
        minX = Math.min(minX, b.minX + dx);
        minY = Math.min(minY, b.minY + dy);
        maxX = Math.max(maxX, b.maxX + dx);
        maxY = Math.max(maxY, b.maxY + dy);
        found = true;
      }

      if (found) {
        const pad = 8;
        const left = minX - pad;
        const top = minY - pad;
        const right = maxX + pad;
        const bottom = maxY + pad;
        const cx = (left + right) / 2;
        const cy = (top + bottom) / 2;

        ctx.save();
        ctx.strokeStyle = '#ca8a04';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(left, top, right - left, bottom - top);
        ctx.setLineDash([]);

        // 4 Corner resize handles
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 2;
        const corners = [
          [left, top],
          [right, top],
          [left, bottom],
          [right, bottom],
        ];
        corners.forEach(([hx, hy]) => {
          ctx.fillRect(hx - 5.5, hy - 5.5, 11, 11);
          ctx.strokeRect(hx - 5.5, hy - 5.5, 11, 11);
        });

        // 4 Edge midpoint handles
        const hEdges: Array<[number, number, number, number]> = [
          [cx - 8, top - 3.5, 16, 7],
          [cx - 8, bottom - 3.5, 16, 7],
          [left - 3.5, cy - 8, 7, 16],
          [right - 3.5, cy - 8, 7, 16],
        ];
        hEdges.forEach(([rx, ry, rw, rh]) => {
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeRect(rx, ry, rw, rh);
        });

        // Live dimensions badge while actively resizing
        if (resize?.active) {
          const wLabel = Math.round(maxX - minX);
          const hLabel = Math.round(maxY - minY);
          const label = `${wLabel} × ${hLabel}`;
          ctx.font = 'bold 12px Inter, system-ui, sans-serif';
          const tw = ctx.measureText(label).width;
          const bx = Math.min(PAGE_WIDTH - tw - 18, Math.max(6, right - tw - 12));
          const by = Math.min(pageHeight - 28, bottom + 10);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
          ctx.fillRect(bx, by, tw + 14, 22);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(label, bx + 7, by + 15);
        }

        ctx.restore();
      }
    }

    // 5. Freeform Lasso loop + live yellow border preview on enclosed objects
    if (lassoPointsRef.current && lassoPointsRef.current.length >= 2) {
      const pts = lassoPointsRef.current;

      // Highlight every object currently inside the lasso with a yellow border
      for (const el of page.elements) {
        if (isElementInLasso(el, pts)) {
          drawYellowObjectBorder(ctx, el);
        }
      }

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(250, 204, 21, 0.08)';
      ctx.fill();

      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Laser trails
    if (laserStrokesRef.current.length > 0) {
      const now = performance.now();
      const maxAge = 1150;
      const nextLasers: LaserStroke[] = [];

      for (const ls of laserStrokesRef.current) {
        const freshPts = ls.points.filter((pt) => now - pt.t < maxAge);
        if (freshPts.length > 1) {
          nextLasers.push({ points: freshPts });
          for (let i = 1; i < freshPts.length; i++) {
            const p0 = freshPts[i - 1];
            const p1 = freshPts[i];
            const age = now - p1.t;
            const alpha = Math.max(0, 1 - age / maxAge);

            ctx.save();
            ctx.lineCap = 'round';
            ctx.strokeStyle = `rgba(239, 68, 68, ${alpha * 0.45})`;
            ctx.lineWidth = 14 * alpha + 2;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();

            ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.95})`;
            ctx.lineWidth = 4 * alpha + 1;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
            ctx.restore();
          }
          const tip = freshPts[freshPts.length - 1];
          const tipAlpha = Math.max(0, 1 - (now - tip.t) / maxAge);
          if (tipAlpha > 0.05) {
            ctx.save();
            ctx.fillStyle = `rgba(239, 68, 68, ${tipAlpha})`;
            ctx.beginPath();
            ctx.arc(tip.x, tip.y, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = `rgba(255, 255, 255, ${tipAlpha})`;
            ctx.beginPath();
            ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      laserStrokesRef.current = nextLasers;
    }

    ctx.restore();
  }, [page.elements, pageSelectedIds, pageHeight, shouldRenderCanvas]);

  const scheduleOverlayRedraw = useCallback(() => {
    if (overlayRafRef.current !== null) return;
    overlayRafRef.current = requestAnimationFrame(() => {
      overlayRafRef.current = null;
      redrawOverlayCanvas();
      if (laserStrokesRef.current.length > 0) {
        scheduleOverlayRedraw();
      }
    });
  }, [redrawOverlayCanvas]);

  useEffect(() => {
    redrawBaseCanvas();
    if (pendingClearOverlayRef.current) {
      activeStrokeRef.current = null;
      pendingClearOverlayRef.current = false;
    }
    redrawOverlayCanvas();
  }, [redrawBaseCanvas, redrawOverlayCanvas]);

  useEffect(() => {
    return () => {
      if (overlayRafRef.current !== null) cancelAnimationFrame(overlayRafRef.current);
    };
  }, []);

  const handleCommitText = () => {
    if (!editingText) return;
    const trimmed = editingText.text.trim();
    if (editingText.id) {
      if (!trimmed) {
        onCommitElements(
          pageIndex,
          page.elements.filter((el) => el.id !== editingText.id)
        );
      } else {
        onCommitElements(
          pageIndex,
          page.elements.map((el) =>
            el.id === editingText.id && el.kind === 'text'
              ? { ...el, text: editingText.text, fontSize: editingText.fontSize, color: editingText.color }
              : el
          )
        );
      }
    } else if (trimmed) {
      const newText: InkTextItem = {
        id: createId('txt'),
        kind: 'text',
        x: editingText.x,
        y: editingText.y,
        text: editingText.text,
        color: editingText.color,
        fontSize: editingText.fontSize,
      };
      onCommitElements(pageIndex, [...page.elements, newText]);
    }
    setEditingText(null);
  };

  const getCanvasPointFromClient = (
    clientX: number,
    clientY: number,
    pointerType: string,
    pressure: number,
    timeStamp?: number
  ): InkPoint | null => {
    let rect = canvasRectRef.current;
    if (!rect) {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return null;
      const domRect = canvas.getBoundingClientRect();
      rect = {
        left: domRect.left,
        top: domRect.top,
        width: domRect.width,
        height: domRect.height,
      };
    }
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scaleX = PAGE_WIDTH / rect.width;
    const scaleY = pageHeight / rect.height;
    const x = Math.max(0, Math.min(PAGE_WIDTH, (clientX - rect.left) * scaleX));
    const y = Math.max(0, Math.min(pageHeight, (clientY - rect.top) * scaleY));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const p =
      pointerType === 'pen' && pressure > 0 ? Math.max(0.08, Math.min(1, pressure)) : 0.5;
    const t = typeof timeStamp === 'number' && timeStamp > 0 ? timeStamp : performance.now();
    return { x, y, p, t };
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): InkPoint | null =>
    getCanvasPointFromClient(e.clientX, e.clientY, e.pointerType, e.pressure, e.timeStamp);

  const collectEraserHitsAt = (x: number, y: number): boolean => {
    const hit = page.elements.filter(
      (el) =>
        el.kind !== 'image' &&
        !erasedThisGestureRef.current.has(el.id) &&
        hitTestElement(el, x, y, 16)
    );
    if (hit.length === 0) return false;
    hit.forEach((h) => erasedThisGestureRef.current.add(h.id));
    return true;
  };

  const flushEraserHits = () => {
    const pushHistoryOnce = !eraserHistoryPushedRef.current;
    eraserHistoryPushedRef.current = true;
    onEraseElements(pageIndex, new Set(erasedThisGestureRef.current), pushHistoryOnce);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    onFocusPage(pageIndex);
    onDismissPopovers();

    if (pendingClearOverlayRef.current) {
      pendingClearOverlayRef.current = false;
      activeStrokeRef.current = null;
    }

    if (stylusOnly && e.pointerType === 'touch') {
      return;
    }

    if (editingText) {
      handleCommitText();
    }

    // Pan with spacebar or middle mouse button
    if (isSpacePressed || e.button === 1) {
      const vp = viewportRef.current;
      if (!vp) return;
      isPointerDownRef.current = true;
      onDrawingStateChange?.(true);
      panningRef.current = {
        active: true,
        startClientX: e.clientX,
        startClientY: e.clientY,
        scrollLeft: vp.scrollLeft,
        scrollTop: vp.scrollTop,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      return;
    }

    if (e.button !== 0) return;

    const canvas = overlayCanvasRef.current;
    if (canvas) {
      const domRect = canvas.getBoundingClientRect();
      canvasRectRef.current = {
        left: domRect.left,
        top: domRect.top,
        width: domRect.width,
        height: domRect.height,
      };
    }

    const pt = getCanvasPoint(e);
    if (!pt) {
      canvasRectRef.current = null;
      return;
    }

    positionLiveCursorFromClient(e.clientX, e.clientY, e.pointerType);

    if (tool === 'text') {
      canvasRectRef.current = null;
      const hitText = [...page.elements]
        .reverse()
        .find((el): el is InkTextItem => el.kind === 'text' && hitTestElement(el, pt.x, pt.y, 12));
      if (hitText) {
        setEditingText({
          id: hitText.id,
          x: hitText.x,
          y: hitText.y,
          text: hitText.text,
          fontSize: hitText.fontSize || 24,
          color: hitText.color,
        });
      } else {
        setEditingText({
          id: null,
          x: Math.min(PAGE_WIDTH - 240, Math.max(16, pt.x)),
          y: Math.min(pageHeight - 90, Math.max(16, pt.y)),
          text: '',
          fontSize: 24,
          color: penColor,
        });
      }
      return;
    }

    isPointerDownRef.current = true;
    onDrawingStateChange?.(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    if (tool === 'laser') {
      isDrawingLaserRef.current = true;
      laserStrokesRef.current.push({ points: [{ x: pt.x, y: pt.y, t: pt.t }] });
      scheduleOverlayRedraw();
      return;
    }

    if (tool === 'eraser_stroke') {
      erasedThisGestureRef.current.clear();
      eraserHistoryPushedRef.current = false;
      lastEraserPtRef.current = { x: pt.x, y: pt.y };
      if (collectEraserHitsAt(pt.x, pt.y)) {
        flushEraserHits();
      }
      return;
    }

    if (tool === 'select') {
      const selSet = new Set(pageSelectedIds);
      const handleHitRadius = Math.max(14, 18 / Math.max(0.4, zoom));
      if (pageSelectedIds.length > 0) {
        const selBounds = computeSelectionBounds(page.elements, selSet);
        if (selBounds) {
          const hitHandle = hitTestResizeHandle(selBounds, pt.x, pt.y, handleHitRadius);
          if (hitHandle) {
            const hasImage = page.elements.some((el) => selSet.has(el.id) && el.kind === 'image');
            resizingSelectionRef.current = {
              active: true,
              handle: hitHandle,
              startX: pt.x,
              startY: pt.y,
              origBounds: selBounds,
              nextBounds: selBounds,
              ids: selSet,
              keepAspect: hasImage,
            };
            updateHoverCursor(HANDLE_CURSOR_MAP[hitHandle]);
            redrawBaseCanvas();
            scheduleOverlayRedraw();
            return;
          }

          if (
            pt.x >= selBounds.minX - 10 &&
            pt.x <= selBounds.maxX + 10 &&
            pt.y >= selBounds.minY - 10 &&
            pt.y <= selBounds.maxY + 10
          ) {
            draggingSelectionRef.current = {
              active: true,
              startX: pt.x,
              startY: pt.y,
              dx: 0,
              dy: 0,
              ids: selSet,
            };
            updateHoverCursor('move');
            redrawBaseCanvas();
            scheduleOverlayRedraw();
            return;
          }
        }
      }

      const hitEl = [...page.elements].reverse().find((el) => hitTestElement(el, pt.x, pt.y, 12));
      if (hitEl) {
        const nextSelected = e.shiftKey
          ? pageSelectedIds.includes(hitEl.id)
            ? pageSelectedIds.filter((id) => id !== hitEl.id)
            : [...pageSelectedIds, hitEl.id]
          : [hitEl.id];
        onSelectIds(nextSelected);
        draggingSelectionRef.current = {
          active: true,
          startX: pt.x,
          startY: pt.y,
          dx: 0,
          dy: 0,
          ids: new Set(nextSelected),
        };
        redrawBaseCanvas();
        scheduleOverlayRedraw();
      } else {
        onSelectIds([]);
        lassoPointsRef.current = [{ x: pt.x, y: pt.y }];
        scheduleOverlayRedraw();
      }
      return;
    }

    if (isShapeTool(tool)) {
      onSelectIds([]);
      activeShapeRef.current = {
        id: createId('shp'),
        kind: 'shape',
        shape: tool,
        color: penColor,
        width: Math.max(2, Math.min(8, penWidth)),
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
      };
      scheduleOverlayRedraw();
      return;
    }

    if (tool === 'pen' || tool === 'pencil' || tool === 'highlighter') {
      onSelectIds([]);
      const isHighlight = tool === 'highlighter';
      strokeFilterRef.current = {
        fx: pt.x,
        fy: pt.y,
        fp: pt.p,
        lastRawX: pt.x,
        lastRawY: pt.y,
        lastRawT: pt.t,
      };
      activeStrokeRef.current = {
        id: createId('str'),
        kind: 'stroke',
        tool,
        color: isHighlight ? highlighterColor : penColor,
        width: isHighlight ? highlighterWidth : penWidth,
        opacity: isHighlight ? 0.34 : tool === 'pencil' ? 0.88 : 1,
        points: [pt],
      };
      // Paint initial dot immediately without waiting for next rAF
      redrawOverlayCanvas();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPointerDownRef.current) {
      if (tool === 'select' && !isSpacePressed && pageSelectedIds.length > 0) {
        const hoverPt = getCanvasPoint(e);
        if (hoverPt) {
          const selBounds = computeSelectionBounds(page.elements, new Set(pageSelectedIds));
          if (selBounds) {
            const handleHitRadius = Math.max(14, 18 / Math.max(0.4, zoom));
            const h = hitTestResizeHandle(selBounds, hoverPt.x, hoverPt.y, handleHitRadius);
            if (h) {
              updateHoverCursor(HANDLE_CURSOR_MAP[h]);
              hideLiveCursor();
              return;
            }
            if (
              hoverPt.x >= selBounds.minX - 10 &&
              hoverPt.x <= selBounds.maxX + 10 &&
              hoverPt.y >= selBounds.minY - 10 &&
              hoverPt.y <= selBounds.maxY + 10
            ) {
              updateHoverCursor('move');
              hideLiveCursor();
              return;
            }
          }
        }
      }
      updateHoverCursor(null);
      positionLiveCursorFromClient(e.clientX, e.clientY, e.pointerType);
      return;
    }

    positionLiveCursorFromClient(e.clientX, e.clientY, e.pointerType);

    if (panningRef.current?.active) {
      const vp = viewportRef.current;
      if (!vp) return;
      vp.scrollLeft = panningRef.current.scrollLeft - (e.clientX - panningRef.current.startClientX);
      vp.scrollTop = panningRef.current.scrollTop - (e.clientY - panningRef.current.startClientY);
      return;
    }

    const pt = getCanvasPoint(e);
    if (!pt) return;

    if (isDrawingLaserRef.current && laserStrokesRef.current.length > 0) {
      const currentLaser = laserStrokesRef.current[laserStrokesRef.current.length - 1];
      currentLaser.points.push({ x: pt.x, y: pt.y, t: pt.t });
      scheduleOverlayRedraw();
      return;
    }

    if (tool === 'eraser_stroke') {
      const nativeEvent = e.nativeEvent;
      const coalesced =
        typeof nativeEvent.getCoalescedEvents === 'function'
          ? nativeEvent.getCoalescedEvents()
          : null;
      const samples = coalesced && coalesced.length > 0 ? coalesced : [nativeEvent];
      let anyNewHit = false;
      for (const sample of samples) {
        const sPt = getCanvasPointFromClient(
          sample.clientX,
          sample.clientY,
          sample.pointerType || e.pointerType,
          sample.pressure,
          sample.timeStamp
        );
        if (!sPt) continue;
        const prev = lastEraserPtRef.current || sPt;
        const dist = Math.hypot(sPt.x - prev.x, sPt.y - prev.y);
        const steps = Math.max(1, Math.ceil(dist / 8));
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          if (collectEraserHitsAt(prev.x + (sPt.x - prev.x) * t, prev.y + (sPt.y - prev.y) * t)) {
            anyNewHit = true;
          }
        }
        lastEraserPtRef.current = { x: sPt.x, y: sPt.y };
      }
      if (anyNewHit) {
        flushEraserHits();
      }
      return;
    }

    if (resizingSelectionRef.current?.active) {
      const rs = resizingSelectionRef.current;
      const keepAspect = rs.keepAspect ? !e.shiftKey : e.shiftKey;
      rs.nextBounds = computeResizedBounds(
        rs.origBounds,
        rs.handle,
        pt.x - rs.startX,
        pt.y - rs.startY,
        PAGE_WIDTH,
        pageHeight,
        keepAspect
      );
      scheduleOverlayRedraw();
      return;
    }

    if (draggingSelectionRef.current?.active) {
      draggingSelectionRef.current.dx = pt.x - draggingSelectionRef.current.startX;
      draggingSelectionRef.current.dy = pt.y - draggingSelectionRef.current.startY;
      scheduleOverlayRedraw();
      return;
    }

    if (lassoPointsRef.current) {
      const pts = lassoPointsRef.current;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
        pts.push({ x: pt.x, y: pt.y });
        scheduleOverlayRedraw();
      }
      return;
    }

    if (activeShapeRef.current) {
      let x2 = pt.x;
      let y2 = pt.y;
      if (e.shiftKey) {
        const dx = x2 - activeShapeRef.current.x1;
        const dy = y2 - activeShapeRef.current.y1;
        if (
          activeShapeRef.current.shape === 'line' ||
          activeShapeRef.current.shape === 'dashed_line' ||
          activeShapeRef.current.shape === 'dashdot_line' ||
          activeShapeRef.current.shape === 'arrow' ||
          activeShapeRef.current.shape === 'double_arrow' ||
          activeShapeRef.current.shape === 'ray'
        ) {
          const angle = Math.atan2(dy, dx);
          const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
          const dist = Math.hypot(dx, dy);
          x2 = activeShapeRef.current.x1 + Math.cos(snapped) * dist;
          y2 = activeShapeRef.current.y1 + Math.sin(snapped) * dist;
        } else {
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          x2 = activeShapeRef.current.x1 + Math.sign(dx || 1) * side;
          y2 = activeShapeRef.current.y1 + Math.sign(dy || 1) * side;
        }
      }
      activeShapeRef.current = { ...activeShapeRef.current, x2, y2 };
      scheduleOverlayRedraw();
      return;
    }

    if (activeStrokeRef.current) {
      const nativeEvent = e.nativeEvent;
      const coalesced =
        typeof nativeEvent.getCoalescedEvents === 'function'
          ? nativeEvent.getCoalescedEvents()
          : null;
      const samples = coalesced && coalesced.length > 0 ? coalesced : [nativeEvent];
      const pts = activeStrokeRef.current.points;
      const preset = SMOOTHING_PRESETS[strokeSmoothing] || SMOOTHING_PRESETS.medium;
      let filter = strokeFilterRef.current;
      let added = false;

      for (const sample of samples) {
        const sPt = getCanvasPointFromClient(
          sample.clientX,
          sample.clientY,
          sample.pointerType || e.pointerType,
          sample.pressure,
          sample.timeStamp
        );
        if (!sPt) continue;

        if (!filter) {
          filter = {
            fx: sPt.x,
            fy: sPt.y,
            fp: sPt.p,
            lastRawX: sPt.x,
            lastRawY: sPt.y,
            lastRawT: sPt.t,
          };
          strokeFilterRef.current = filter;
        }

        const t = Math.max(filter.lastRawT, sPt.t);
        const dt = Math.max(1, t - filter.lastRawT);
        const rawDx = sPt.x - filter.lastRawX;
        const rawDy = sPt.y - filter.lastRawY;
        const rawDist = Math.hypot(rawDx, rawDy);
        const speed = rawDist / dt;

        // Fast movements reduce filter lag; sharp corners boost responsiveness
        const speedMix = Math.min(1, speed / 1.8);
        let alpha = preset.baseAlpha + (preset.fastAlpha - preset.baseAlpha) * speedMix;

        const prevPt = pts[pts.length - 1];
        if (prevPt && rawDist >= 1.5) {
          const prevDx = filter.lastRawX - prevPt.x;
          const prevDy = filter.lastRawY - prevPt.y;
          const prevLen = Math.hypot(prevDx, prevDy);
          if (prevLen >= 1.5) {
            const cosAngle = (prevDx * rawDx + prevDy * rawDy) / (prevLen * rawDist);
            if (cosAngle < 0.35) {
              alpha = Math.min(
                0.96,
                alpha + preset.cornerBoost * (1 - Math.max(-1, cosAngle))
              );
            }
          }
        }

        filter.fx = filter.fx + (sPt.x - filter.fx) * alpha;
        filter.fy = filter.fy + (sPt.y - filter.fy) * alpha;
        filter.fp = filter.fp + (sPt.p - filter.fp) * 0.55;
        filter.lastRawX = sPt.x;
        filter.lastRawY = sPt.y;
        filter.lastRawT = t;

        if (!prevPt || Math.hypot(filter.fx - prevPt.x, filter.fy - prevPt.y) >= 0.6) {
          pts.push({
            x: filter.fx,
            y: filter.fy,
            p: filter.fp,
            t,
          });
          added = true;
        }
      }
      if (added) {
        const latestSample = samples[samples.length - 1];
        if (latestSample) {
          positionLiveCursorFromClient(
            latestSample.clientX,
            latestSample.clientY,
            latestSample.pointerType || e.pointerType
          );
        }
        scheduleOverlayRedraw();
      }
    }
  };

  const handlePointerUp = () => {
    isPointerDownRef.current = false;
    canvasRectRef.current = null;
    lastEraserPtRef.current = null;
    onDrawingStateChange?.(false);
    eraserHistoryPushedRef.current = false;
    erasedThisGestureRef.current.clear();

    if (panningRef.current?.active) {
      panningRef.current = null;
      return;
    }

    if (isDrawingLaserRef.current) {
      isDrawingLaserRef.current = false;
    }

    if (resizingSelectionRef.current?.active) {
      const rs = resizingSelectionRef.current;
      resizingSelectionRef.current = null;
      const changed =
        Math.abs(rs.nextBounds.minX - rs.origBounds.minX) > 1 ||
        Math.abs(rs.nextBounds.minY - rs.origBounds.minY) > 1 ||
        Math.abs(rs.nextBounds.maxX - rs.origBounds.maxX) > 1 ||
        Math.abs(rs.nextBounds.maxY - rs.origBounds.maxY) > 1;
      if (changed) {
        const nextElements = page.elements.map((el) =>
          rs.ids.has(el.id) ? scaleElement(el, rs.origBounds, rs.nextBounds) : el
        );
        onCommitElements(pageIndex, nextElements);
      } else {
        redrawBaseCanvas();
      }
      scheduleOverlayRedraw();
      return;
    }

    if (draggingSelectionRef.current?.active) {
      const drag = draggingSelectionRef.current;
      draggingSelectionRef.current = null;
      if (Math.abs(drag.dx) > 1 || Math.abs(drag.dy) > 1) {
        const nextElements = page.elements.map((el) =>
          drag.ids.has(el.id) ? translateElement(el, drag.dx, drag.dy) : el
        );
        onCommitElements(pageIndex, nextElements);
      } else {
        redrawBaseCanvas();
      }
      scheduleOverlayRedraw();
      return;
    }

    if (lassoPointsRef.current) {
      const pts = lassoPointsRef.current;
      lassoPointsRef.current = null;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      if (pts.length >= 2 && (maxX - minX > 6 || maxY - minY > 6)) {
        const hitIds = page.elements
          .filter((el) => isElementInLasso(el, pts))
          .map((el) => el.id);
        onSelectIds(hitIds);
      }
      scheduleOverlayRedraw();
      return;
    }

    if (activeShapeRef.current) {
      const shp = activeShapeRef.current;
      activeShapeRef.current = null;
      if (Math.hypot(shp.x2 - shp.x1, shp.y2 - shp.y1) > 4) {
        onCommitElements(pageIndex, [...page.elements, shp]);
      }
      scheduleOverlayRedraw();
      return;
    }

    if (activeStrokeRef.current) {
      const str = activeStrokeRef.current;
      const filter = strokeFilterRef.current;
      strokeFilterRef.current = null;

      // Catch up smooth filtered tail toward exact pointer-lift tip
      if (filter && str.points.length > 0) {
        const last = str.points[str.points.length - 1];
        const tailDist = Math.hypot(filter.lastRawX - last.x, filter.lastRawY - last.y);
        if (tailDist > 0.6) {
          str.points.push({
            x: last.x + (filter.lastRawX - last.x) * 0.72,
            y: last.y + (filter.lastRawY - last.y) * 0.72,
            p: filter.fp,
            t: Math.max(last.t, filter.lastRawT),
          });
        }
      }

      if (str.points.length > 0) {
        const finalizedStroke: InkStroke = {
          ...str,
          points: simplifyInkPoints(str.points, 0.16),
        };
        // Keep stroke visible on overlay until baseCanvas commits it (zero-flicker handoff)
        activeStrokeRef.current = finalizedStroke;
        pendingClearOverlayRef.current = true;
        redrawOverlayCanvas();
        onCommitElements(pageIndex, [...page.elements, finalizedStroke]);
      } else {
        activeStrokeRef.current = null;
        pendingClearOverlayRef.current = false;
        scheduleOverlayRedraw();
      }
    }
  };

  // Standard pointer arrow cursor when writing/drawing (paired with GPU-composited nib cursor so it never disappears mid-stroke)
  const canvasCursorClass =
    isSpacePressed
      ? 'cursor-grab active:cursor-grabbing'
      : tool === 'text'
      ? 'cursor-text'
      : 'cursor-default';

  const scaledW = Math.round(PAGE_WIDTH * zoom);
  const scaledH = Math.round(pageHeight * zoom);
  const isDarkPaper = !page.backgroundDataUrl && (page.paperTheme === 'slate' || page.paperTheme === 'chalkboard');

  const liveNibColor =
    tool === 'highlighter'
      ? highlighterColor
      : tool === 'eraser_stroke'
      ? '#e11d48'
      : tool === 'laser'
      ? '#ef4444'
      : penColor;

  const liveNibDiameter =
    tool === 'eraser_stroke'
      ? Math.max(18, Math.min(34, Math.round(26 * zoom)))
      : tool === 'highlighter'
      ? Math.max(10, Math.min(36, Math.round(highlighterWidth * zoom)))
      : tool === 'laser'
      ? 14
      : Math.max(5, Math.min(18, Math.round(penWidth * zoom) + 2));

  const hasPageContent =
    page.elements.length > 0 || Boolean(page.backgroundDataUrl) || Boolean(page.pageTitle?.trim());

  return (
    <div ref={pageContainerRef} data-page-index={pageIndex} className="flex flex-col items-center shrink-0 select-none">
      {/* Subtle Page Separator + Insert / Delete Page Actions */}
      {(pageIndex > 0 || totalPages > 1) && (
        <div className="w-full flex items-center justify-center py-3.5 select-none">
          <div className="flex items-center gap-2 text-[11px] font-medium text-slate-500 flex-wrap justify-center">
            <span className="h-px w-10 sm:w-20 bg-slate-300/75" />
            <span className="tabular-nums tracking-wide text-slate-600 font-semibold">
              Trang {pageIndex + 1} / {totalPages}
            </span>
            {pageIndex > 0 && onInsertPageBefore && (
              <button
                type="button"
                onClick={() => onInsertPageBefore(pageIndex)}
                title={`Thêm trang mới vào giữa Trang ${pageIndex} và Trang ${pageIndex + 1}`}
                className="h-6 px-2.5 rounded-lg border border-slate-200/90 bg-white/95 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 text-slate-600 text-[11px] font-semibold shadow-2xs flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus size={11} className="text-blue-600" />
                <span>Chèn trang</span>
              </button>
            )}
            {totalPages > 1 && onDeletePage && (
              !confirmDelete ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!hasPageContent) {
                      onDeletePage(pageIndex);
                    } else {
                      setConfirmDelete(true);
                    }
                  }}
                  title={`Xóa Trang ${pageIndex + 1}`}
                  className="h-6 px-2.5 rounded-lg border border-slate-200/90 bg-white/95 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-600 text-slate-500 text-[11px] font-semibold shadow-2xs flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 size={11} />
                  <span>Xóa trang</span>
                </button>
              ) : (
                <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDeletePage(pageIndex);
                    }}
                    className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Xác nhận xóa
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 text-slate-700 text-[11px] border border-slate-200 cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              )
            )}
            <span className="h-px w-10 sm:w-20 bg-slate-300/75" />
          </div>
        </div>
      )}

      <div
        className={`relative shrink-0 rounded-[4px] border transition-shadow duration-150 shadow-[0_12px_34px_-8px_rgba(15,23,42,0.14),0_2px_6px_rgba(15,23,42,0.06)] ${
          isActive && totalPages > 1
            ? 'border-blue-400/80 ring-2 ring-blue-500/15'
            : 'border-slate-300/75'
        }`}
        style={{
          width: scaledW,
          height: scaledH,
        }}
      >
        {/* Layer 1: Static Paper + Committed Strokes/Images */}
        <canvas
          ref={baseCanvasRef}
          className="absolute inset-0 block pointer-events-none rounded-[3px]"
          style={{ width: scaledW, height: scaledH }}
        />

        {/* Layer 2: Active Ink Stroke, Selection, Laser Overlay */}
        <canvas
          ref={overlayCanvasRef}
          onPointerEnter={(e) => positionLiveCursorFromClient(e.clientX, e.clientY, e.pointerType)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => {
            handlePointerUp();
            positionLiveCursorFromClient(e.clientX, e.clientY, e.pointerType);
          }}
          onPointerCancel={() => {
            handlePointerUp();
            hideLiveCursor();
          }}
          onPointerLeave={() => {
            if (!isPointerDownRef.current) {
              updateHoverCursor(null);
              hideLiveCursor();
            }
          }}
          onDoubleClick={(e) => {
            const canvas = overlayCanvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            const x = ((e.clientX - rect.left) * PAGE_WIDTH) / rect.width;
            const y = ((e.clientY - rect.top) * pageHeight) / rect.height;
            const hitText = [...page.elements]
              .reverse()
              .find(
                (el): el is InkTextItem =>
                  el.kind === 'text' && hitTestElement(el, x, y, 12)
              );
            if (hitText) {
              setEditingText({
                id: hitText.id,
                x: hitText.x,
                y: hitText.y,
                text: hitText.text,
                fontSize: hitText.fontSize || 24,
                color: hitText.color,
              });
            }
          }}
          className={`absolute inset-0 block rounded-[3px] ${canvasCursorClass}`}
          style={{
            width: scaledW,
            height: scaledH,
            touchAction: 'none',
            cursor:
              !isSpacePressed && hoverCursor
                ? hoverCursor
                : !isSpacePressed && tool !== 'text'
                ? HIGH_CONTRAST_ARROW_CURSOR
                : undefined,
          }}
        />

        {/* Layer 3: Always-Visible Hardware-Accelerated Writing/Tool Cursor Overlay */}
        <div
          ref={liveCursorElRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform"
          style={{
            opacity: 0,
            transform: 'translate3d(-999px, -999px, 0)',
          }}
        >
          {tool === 'eraser_stroke' ? (
            <div
              className="-translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-rose-500 bg-rose-500/10 shadow-[0_0_0_1.5px_rgba(255,255,255,0.95)] flex items-center justify-center"
              style={{ width: liveNibDiameter, height: liveNibDiameter }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-rose-600 ring-1 ring-white" />
            </div>
          ) : tool === 'highlighter' ? (
            <div
              className="-translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-900/60 shadow-[0_0_0_1.5px_rgba(255,255,255,0.9)] flex items-center justify-center"
              style={{
                width: liveNibDiameter,
                height: liveNibDiameter,
                backgroundColor: `${liveNibColor}55`,
              }}
            >
              <span className="w-1 h-1 rounded-full bg-slate-900 ring-1 ring-white" />
            </div>
          ) : tool === 'laser' ? (
            <div
              className="-translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500/35 border border-rose-500 shadow-[0_0_8px_rgba(239,68,68,0.65)] flex items-center justify-center"
              style={{ width: 16, height: 16 }}
            >
              <span className="w-2 h-2 rounded-full bg-white ring-1 ring-rose-600" />
            </div>
          ) : isShapeTool(tool) ? (
            <div className="-translate-x-1/2 -translate-y-1/2 relative w-5 h-5 flex items-center justify-center">
              <span className="absolute w-4 h-[1.5px] bg-white shadow-[0_0_1px_rgba(15,23,42,0.85)]" />
              <span className="absolute h-4 w-[1.5px] bg-white shadow-[0_0_1px_rgba(15,23,42,0.85)]" />
              <span className="absolute w-3.5 h-[1px] bg-blue-600" />
              <span className="absolute h-3.5 w-[1px] bg-blue-600" />
            </div>
          ) : tool === 'select' ? (
            <div className="-translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-blue-600 bg-blue-500/15 shadow-[0_0_0_1.5px_rgba(255,255,255,0.95)]" />
          ) : (
            <div className="relative">
              {/* Precision nib dot centered exactly on the stroke coordinates */}
              <div
                className="-translate-x-1/2 -translate-y-1/2 rounded-full border border-white shadow-[0_0_0_1.5px_rgba(15,23,42,0.6)]"
                style={{
                  width: liveNibDiameter,
                  height: liveNibDiameter,
                  backgroundColor: liveNibColor,
                }}
              />
              {/* Pointer silhouette revealed for stylus/pen input when OS suppresses native pointer */}
              <svg
                ref={stylusPointerHintRef}
                width="16"
                height="16"
                viewBox="0 0 18 18"
                className="absolute top-0.5 left-0.5 drop-shadow-[0_1px_2px_rgba(15,23,42,0.35)]"
                style={{ opacity: 0 }}
                fill="none"
              >
                <path
                  d="M1.5 1.5L6.2 14.2L8.4 9.2L13.5 7.1L1.5 1.5Z"
                  fill="#0f172a"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          )}
        </div>

        {/* Clean Vietnamese header title box on top of Page 1 (hidden for PDF pages) */}
        {pageIndex === 0 && !page.backgroundDataUrl && (
          <div
            className="absolute pointer-events-none"
            style={{
              left: `${(76.5 / PAGE_WIDTH) * 100}%`,
              right: `${(76.5 / PAGE_WIDTH) * 100}%`,
              top: 0,
              height: `${(132 / pageHeight) * 100}%`,
              border: `1.5px dashed ${isDarkPaper ? 'rgba(148, 163, 184, 0.36)' : 'rgba(100, 116, 139, 0.38)'}`,
              borderTop: 'none',
            }}
          >
            {editingTitleBox ? (
              <div className="pointer-events-auto h-full flex items-center px-3">
                <input
                  type="text"
                  value={pageTitleDraft}
                  onChange={(e) => setPageTitleDraft(e.target.value)}
                  onBlur={() => {
                    onUpdatePageTitle(pageIndex, pageTitleDraft);
                    setEditingTitleBox(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') {
                      onUpdatePageTitle(pageIndex, pageTitleDraft);
                      setEditingTitleBox(false);
                    }
                  }}
                  placeholder="Nhập tiêu đề bài ghi chú..."
                  autoFocus
                  className={`w-full bg-transparent text-lg sm:text-2xl font-bold focus:outline-none ${
                    isDarkPaper ? 'text-white placeholder:text-slate-400' : 'text-slate-900 placeholder:text-slate-400'
                  }`}
                />
              </div>
            ) : (
              <div className="h-full flex flex-col justify-between px-3 py-2">
                <button
                  type="button"
                  onClick={() => {
                    onFocusPage(pageIndex);
                    setEditingTitleBox(true);
                  }}
                  title="Nhấn để nhập tiêu đề trang"
                  className={`pointer-events-auto self-start text-[11px] font-semibold tracking-wide cursor-pointer hover:underline ${
                    isDarkPaper ? 'text-sky-300/85' : 'text-blue-600/85'
                  }`}
                >
                  Tiêu đề trang
                </button>
                {page.pageTitle && (
                  <button
                    type="button"
                    onClick={() => {
                      onFocusPage(pageIndex);
                      setEditingTitleBox(true);
                    }}
                    className={`pointer-events-auto text-left text-base sm:text-xl font-bold truncate cursor-pointer mb-1.5 ${
                      isDarkPaper ? 'text-slate-100' : 'text-slate-900'
                    }`}
                  >
                    {page.pageTitle}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Inline Text Editor Overlay */}
        {editingText && (
          <div
            className="absolute z-30 bg-white/98 backdrop-blur-md border border-slate-200 ring-1 ring-blue-500/25 rounded-2xl shadow-2xl p-3 space-y-2.5 w-72 sm:w-84"
            style={{
              left: Math.max(
                8,
                Math.min(
                  Math.max(8, scaledW - 340),
                  Math.round(editingText.x * zoom)
                )
              ),
              top: Math.max(
                8,
                Math.min(
                  Math.max(8, scaledH - 205),
                  Math.round(editingText.y * zoom)
                )
              ),
            }}
          >
            <textarea
              value={editingText.text}
              onChange={(e) =>
                setEditingText((prev) => (prev ? { ...prev, text: e.target.value } : null))
              }
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleCommitText();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingText(null);
                }
              }}
              placeholder="Nhập văn bản hoặc công thức..."
              rows={3}
              autoFocus
              className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-500 resize-y"
            />
            <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
              {MATH_QUICK_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() =>
                    setEditingText((prev) =>
                      prev ? { ...prev, text: prev.text + sym } : null
                    )
                  }
                  className="w-6 h-6 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-800 text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer"
                >
                  {sym}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
              <div className="flex items-center gap-1">
                {[18, 24, 32, 42].map((fs) => (
                  <button
                    key={fs}
                    type="button"
                    onClick={() =>
                      setEditingText((prev) => (prev ? { ...prev, fontSize: fs } : null))
                    }
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums cursor-pointer transition-colors ${
                      editingText.fontSize === fs
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {fs}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingText(null)}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={handleCommitText}
                  className="px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  Chèn
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const InkPageCanvas = memo(InkPageCanvasInner);

import {
  InkElement,
  InkImageItem,
  InkShape,
  InkStroke,
  InkTextItem,
  NotePage,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PAPER_THEME_META,
  PaperStyle,
  PaperTheme,
} from './types';

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function drawPaperBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  paperStyle: PaperStyle,
  paperTheme: PaperTheme
) {
  const theme = PAPER_THEME_META[paperTheme] || PAPER_THEME_META.white;
  ctx.save();
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, width, height);

  if (paperStyle === 'lined') {
    const step = 44;
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    // Scrble Ink dual vertical left & right margin rules
    ctx.strokeStyle =
      paperTheme === 'slate' || paperTheme === 'chalkboard'
        ? 'rgba(244, 63, 94, 0.28)'
        : 'rgba(225, 29, 72, 0.34)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(76.5, 0);
    ctx.lineTo(76.5, height);
    ctx.moveTo(width - 76.5, 0);
    ctx.lineTo(width - 76.5, height);
    ctx.stroke();
  } else if (paperStyle === 'grid') {
    const minor = 28;
    const major = minor * 5;
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = minor; x < width; x += minor) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = minor; y < height; y += minor) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle =
      paperTheme === 'slate' || paperTheme === 'chalkboard'
        ? 'rgba(148, 163, 184, 0.26)'
        : 'rgba(100, 116, 139, 0.28)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let x = major; x < width; x += major) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = major; y < height; y += major) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
  } else if (paperStyle === 'dots') {
    const step = 32;
    ctx.fillStyle = theme.dot;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
      for (let y = step; y < height; y += step) {
        ctx.moveTo(x + 1.5, y);
        ctx.arc(x, y, 1.5, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  ctx.restore();
}

export function drawInkStroke(ctx: CanvasRenderingContext2D, stroke: InkStroke) {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return;

  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.tool === 'highlighter') {
    ctx.globalAlpha = stroke.opacity ?? 0.34;
    ctx.lineWidth = stroke.width;
    ctx.beginPath();
    if (pts.length === 1) {
      ctx.arc(pts[0].x, pts[0].y, stroke.width / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (stroke.tool === 'pencil') {
    ctx.globalAlpha = stroke.opacity ?? 0.88;
    ctx.lineWidth = stroke.width;
    ctx.beginPath();
    if (pts.length === 1) {
      ctx.arc(pts[0].x, pts[0].y, Math.max(0.75, stroke.width / 2), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Ink pen: pressure & velocity responsive quadratic segments
  ctx.globalAlpha = stroke.opacity ?? 1;
  if (pts.length === 1) {
    const r = Math.max(1, (stroke.width * (0.65 + pts[0].p * 0.55)) / 2);
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  let prevX = pts[0].x;
  let prevY = pts[0].y;
  let prevWidth = stroke.width * (0.65 + Math.min(1, Math.max(0.15, pts[0].p)) * 0.55);

  // Batch consecutive quadratic segments with nearly identical lineWidth to cut stroke() calls
  let batchStarted = false;
  let batchWidth = prevWidth;

  for (let i = 1; i < pts.length; i++) {
    const pCurr = pts[i];
    const pNext = pts[i + 1];
    const endX = pNext ? (pCurr.x + pNext.x) / 2 : pCurr.x;
    const endY = pNext ? (pCurr.y + pNext.y) / 2 : pCurr.y;

    const dx = pCurr.x - pts[i - 1].x;
    const dy = pCurr.y - pts[i - 1].y;
    const dist = Math.hypot(dx, dy);
    const dt = Math.max(1, pCurr.t - pts[i - 1].t);
    const speed = dist / dt; // px per ms
    const speedTapering = Math.max(0.72, Math.min(1.12, 1.08 - speed * 0.1));
    const pressureFactor = pCurr.p !== 0.5 ? 0.58 + pCurr.p * 0.68 : speedTapering;
    const targetWidth = Math.max(1, stroke.width * pressureFactor);
    const segWidth = prevWidth * 0.65 + targetWidth * 0.35;

    if (!batchStarted) {
      batchStarted = true;
      batchWidth = segWidth;
      ctx.beginPath();
      ctx.lineWidth = batchWidth;
      ctx.moveTo(prevX, prevY);
      ctx.quadraticCurveTo(pCurr.x, pCurr.y, endX, endY);
    } else if (Math.abs(segWidth - batchWidth) <= 0.22) {
      ctx.quadraticCurveTo(pCurr.x, pCurr.y, endX, endY);
    } else {
      ctx.stroke();
      batchWidth = segWidth;
      ctx.beginPath();
      ctx.lineWidth = batchWidth;
      ctx.moveTo(prevX, prevY);
      ctx.quadraticCurveTo(pCurr.x, pCurr.y, endX, endY);
    }

    prevX = endX;
    prevY = endY;
    prevWidth = segWidth;
  }

  if (batchStarted) {
    ctx.stroke();
  }

  ctx.restore();
}

export interface PenCursorState {
  drawnCount: number;
  prevX: number;
  prevY: number;
  prevWidth: number;
}

/**
 * Draws only newly appended pen points onto the overlay canvas in O(1) per frame.
 */
export function drawInkPenIncremental(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  cursor: PenCursorState | null
): PenCursorState {
  const pts = stroke.points;
  const len = pts.length;
  if (len === 0) {
    return { drawnCount: 0, prevX: 0, prevY: 0, prevWidth: stroke.width };
  }

  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = stroke.opacity ?? 1;

  if (!cursor || cursor.drawnCount === 0) {
    if (len === 1) {
      const r = Math.max(1, (stroke.width * (0.65 + pts[0].p * 0.55)) / 2);
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return {
        drawnCount: 1,
        prevX: pts[0].x,
        prevY: pts[0].y,
        prevWidth: stroke.width * (0.65 + Math.min(1, Math.max(0.15, pts[0].p)) * 0.55),
      };
    }
  }

  let prevX = cursor && cursor.drawnCount > 0 ? cursor.prevX : pts[0].x;
  let prevY = cursor && cursor.drawnCount > 0 ? cursor.prevY : pts[0].y;
  let prevWidth =
    cursor && cursor.drawnCount > 0
      ? cursor.prevWidth
      : stroke.width * (0.65 + Math.min(1, Math.max(0.15, pts[0].p)) * 0.55);

  const startIdx = cursor && cursor.drawnCount > 1 ? cursor.drawnCount - 1 : 1;
  // Draw up to len - 1 using midpoints, and finalize the tail to pts[len - 1]
  // Note: because penultimate segment used midpoint when next point existed, startIdx >= 1 seamlessly connects
  // from (prevX, prevY) stored at index (drawnCount - 2) if we only finalize non-last points, OR connect smoothly.
  // To guarantee 0 gaps and 0 overdraw on pen (opacity=1), advance prevX/prevY only through i < len - 1,
  // and render the trailing tip to pts[len - 1] cleanly.
  const limit = Math.max(1, len - 1);
  let batchStarted = false;
  let batchWidth = prevWidth;

  for (let i = startIdx; i < limit; i++) {
    const pCurr = pts[i];
    const pNext = pts[i + 1];
    const endX = (pCurr.x + pNext.x) / 2;
    const endY = (pCurr.y + pNext.y) / 2;

    const dx = pCurr.x - pts[i - 1].x;
    const dy = pCurr.y - pts[i - 1].y;
    const dist = Math.hypot(dx, dy);
    const dt = Math.max(1, pCurr.t - pts[i - 1].t);
    const speed = dist / dt;
    const speedTapering = Math.max(0.72, Math.min(1.12, 1.08 - speed * 0.1));
    const pressureFactor = pCurr.p !== 0.5 ? 0.58 + pCurr.p * 0.68 : speedTapering;
    const targetWidth = Math.max(1, stroke.width * pressureFactor);
    const segWidth = prevWidth * 0.65 + targetWidth * 0.35;

    if (!batchStarted) {
      batchStarted = true;
      batchWidth = segWidth;
      ctx.beginPath();
      ctx.lineWidth = batchWidth;
      ctx.moveTo(prevX, prevY);
      ctx.quadraticCurveTo(pCurr.x, pCurr.y, endX, endY);
    } else if (Math.abs(segWidth - batchWidth) <= 0.22) {
      ctx.quadraticCurveTo(pCurr.x, pCurr.y, endX, endY);
    } else {
      ctx.stroke();
      batchWidth = segWidth;
      ctx.beginPath();
      ctx.lineWidth = batchWidth;
      ctx.moveTo(prevX, prevY);
      ctx.quadraticCurveTo(pCurr.x, pCurr.y, endX, endY);
    }

    prevX = endX;
    prevY = endY;
    prevWidth = segWidth;
  }

  if (batchStarted) {
    ctx.stroke();
  }

  // Draw final trailing segment up to latest point for immediate visual tip response
  if (len >= 2) {
    const last = pts[len - 1];
    const prevPt = pts[len - 2];
    const dx = last.x - prevPt.x;
    const dy = last.y - prevPt.y;
    const dist = Math.hypot(dx, dy);
    const dt = Math.max(1, last.t - prevPt.t);
    const speed = dist / dt;
    const speedTapering = Math.max(0.72, Math.min(1.12, 1.08 - speed * 0.1));
    const pressureFactor = last.p !== 0.5 ? 0.58 + last.p * 0.68 : speedTapering;
    const segWidth = prevWidth * 0.65 + Math.max(1, stroke.width * pressureFactor) * 0.35;
    ctx.beginPath();
    ctx.lineWidth = segWidth;
    ctx.moveTo(prevX, prevY);
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }

  ctx.restore();
  return {
    drawnCount: len,
    prevX,
    prevY,
    prevWidth,
  };
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  headLen: number
) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(
    toX - headLen * Math.cos(angle - Math.PI / 6),
    toY - headLen * Math.sin(angle - Math.PI / 6)
  );
  ctx.moveTo(toX, toY);
  ctx.lineTo(
    toX - headLen * Math.cos(angle + Math.PI / 6),
    toY - headLen * Math.sin(angle + Math.PI / 6)
  );
  ctx.stroke();
}

function getRegularPolygonVertices(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sides: number,
  startAngle: number = -Math.PI / 2
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < sides; i++) {
    const a = startAngle + (i * 2 * Math.PI) / sides;
    pts.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
  }
  return pts;
}

function getStarVertices(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  points: number = 5
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  const total = points * 2;
  for (let i = 0; i < total; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const ratio = i % 2 === 0 ? 1 : 0.42;
    pts.push({ x: cx + rx * ratio * Math.cos(a), y: cy + ry * ratio * Math.sin(a) });
  }
  return pts;
}

function getShapePolygonVertices(shape: InkShape): Array<{ x: number; y: number }> | null {
  const minX = Math.min(shape.x1, shape.x2);
  const minY = Math.min(shape.y1, shape.y2);
  const maxX = Math.max(shape.x1, shape.x2);
  const maxY = Math.max(shape.y1, shape.y2);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(1, (maxX - minX) / 2);
  const ry = Math.max(1, (maxY - minY) / 2);

  switch (shape.shape) {
    case 'rect':
      return [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ];
    case 'triangle':
      return [
        { x: cx, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ];
    case 'triangle_right':
      return [
        { x: minX, y: minY },
        { x: maxX, y: cy },
        { x: minX, y: maxY },
      ];
    case 'right_triangle':
      return [
        { x: minX, y: minY },
        { x: minX, y: maxY },
        { x: maxX, y: maxY },
      ];
    case 'diamond':
      return [
        { x: cx, y: minY },
        { x: maxX, y: cy },
        { x: cx, y: maxY },
        { x: minX, y: cy },
      ];
    case 'pentagon':
      return getRegularPolygonVertices(cx, cy, rx, ry, 5);
    case 'hexagon':
      return getRegularPolygonVertices(cx, cy, rx, ry, 6, 0);
    case 'heptagon':
      return getRegularPolygonVertices(cx, cy, rx, ry, 7);
    case 'octagon':
      return getRegularPolygonVertices(cx, cy, rx, ry, 8, Math.PI / 8);
    case 'nonagon':
      return getRegularPolygonVertices(cx, cy, rx, ry, 9);
    case 'star':
      return getStarVertices(cx, cy, rx, ry, 5);
    default:
      return null;
  }
}

export function drawInkShape(ctx: CanvasRenderingContext2D, shape: InkShape) {
  ctx.save();
  ctx.strokeStyle = shape.color;
  ctx.fillStyle = shape.color;
  ctx.lineWidth = shape.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const { x1, y1, x2, y2 } = shape;
  const minX = Math.min(x1, x2);
  const minY = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);

  if (shape.shape === 'line' || shape.shape === 'dashed_line' || shape.shape === 'dashdot_line') {
    if (shape.shape === 'dashed_line') {
      ctx.setLineDash([Math.max(10, shape.width * 3.5), Math.max(8, shape.width * 2.8)]);
    } else if (shape.shape === 'dashdot_line') {
      const dash = Math.max(12, shape.width * 4);
      const gap = Math.max(6, shape.width * 2.2);
      ctx.setLineDash([dash, gap, Math.max(2, shape.width * 0.8), gap]);
    }
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (shape.shape === 'arrow' || shape.shape === 'double_arrow') {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const headLen = Math.max(12, shape.width * 4);
    drawArrowHead(ctx, x1, y1, x2, y2, headLen);
    if (shape.shape === 'double_arrow') {
      drawArrowHead(ctx, x2, y2, x1, y1, headLen);
    }
  } else if (shape.shape === 'ray') {
    const r = Math.max(7, shape.width * 2.2);
    ctx.beginPath();
    ctx.arc(x1, y1, r, 0, Math.PI * 2);
    ctx.stroke();
    const dist = Math.hypot(x2 - x1, y2 - y1);
    if (dist > r) {
      const ux = (x2 - x1) / dist;
      const uy = (y2 - y1) / dist;
      ctx.beginPath();
      ctx.moveTo(x1 + ux * r, y1 + uy * r);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  } else if (shape.shape === 'circle') {
    const r = Math.max(2, Math.max(w, h) / 2);
    ctx.beginPath();
    ctx.arc(minX + w / 2, minY + h / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape.shape === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(minX + w / 2, minY + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape.shape === 'capsule') {
    const r = Math.min(w, h) / 2;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(minX, minY, w, h, r);
    } else {
      ctx.rect(minX, minY, w, h);
    }
    ctx.stroke();
  } else if (shape.shape === 'axes') {
    const cx = minX + w / 2;
    const cy = minY + h / 2;
    const headLen = Math.max(10, shape.width * 3.5);

    // X axis
    ctx.beginPath();
    ctx.moveTo(minX, cy);
    ctx.lineTo(minX + w, cy);
    ctx.stroke();
    if (w > 24) drawArrowHead(ctx, minX, cy, minX + w, cy, headLen);

    // Y axis (pointing up)
    ctx.beginPath();
    ctx.moveTo(cx, minY + h);
    ctx.lineTo(cx, minY);
    ctx.stroke();
    if (h > 24) drawArrowHead(ctx, cx, minY + h, cx, minY, headLen);

    // Tick marks
    const tickStep = 36;
    ctx.lineWidth = Math.max(1, shape.width * 0.7);
    ctx.beginPath();
    for (let tx = cx + tickStep; tx < minX + w - 16; tx += tickStep) {
      ctx.moveTo(tx, cy - 4);
      ctx.lineTo(tx, cy + 4);
    }
    for (let tx = cx - tickStep; tx > minX + 10; tx -= tickStep) {
      ctx.moveTo(tx, cy - 4);
      ctx.lineTo(tx, cy + 4);
    }
    for (let ty = cy + tickStep; ty < minY + h - 10; ty += tickStep) {
      ctx.moveTo(cx - 4, ty);
      ctx.lineTo(cx + 4, ty);
    }
    for (let ty = cy - tickStep; ty > minY + 16; ty -= tickStep) {
      ctx.moveTo(cx - 4, ty);
      ctx.lineTo(cx + 4, ty);
    }
    ctx.stroke();

    // Axis labels
    ctx.font = 'italic 600 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('O', cx - 20, cy + 20);
    ctx.fillText('x', minX + w - 14, cy + 22);
    ctx.fillText('y', cx + 12, minY + 16);
  } else if (shape.shape === 'axes3d') {
    const ox = minX + w * 0.36;
    const oy = minY + h * 0.60;
    const headLen = Math.max(10, shape.width * 3.4);

    // Subtle dashed negative extensions
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox, minY + h * 0.92);
    ctx.moveTo(ox, oy);
    ctx.lineTo(minX + w * 0.08, oy);
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + (ox - minX) * 0.55, oy - (minY + h - oy) * 0.55);
    ctx.stroke();
    ctx.restore();

    // Positive Oz (up), Oy (right), Ox (down-left)
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox, minY);
    ctx.moveTo(ox, oy);
    ctx.lineTo(minX + w, oy);
    ctx.moveTo(ox, oy);
    ctx.lineTo(minX, minY + h);
    ctx.stroke();

    if (h > 24) drawArrowHead(ctx, ox, oy, ox, minY, headLen);
    if (w > 24) drawArrowHead(ctx, ox, oy, minX + w, oy, headLen);
    if (Math.hypot(ox - minX, minY + h - oy) > 24) {
      drawArrowHead(ctx, ox, oy, minX, minY + h, headLen);
    }

    // Labels O, x, y, z
    ctx.font = 'italic 600 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('O', ox - 20, oy - 8);
    ctx.fillText('z', ox + 12, minY + 18);
    ctx.fillText('y', minX + w - 14, oy + 22);
    ctx.fillText('x', minX + 18, minY + h - 8);
  } else {
    const verts = getShapePolygonVertices(shape);
    if (verts && verts.length > 0) {
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < verts.length; i++) {
        ctx.lineTo(verts[i].x, verts[i].y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function drawInkText(ctx: CanvasRenderingContext2D, item: InkTextItem) {
  if (!item.text) return;
  ctx.save();
  ctx.fillStyle = item.color;
  const size = item.fontSize || 22;
  ctx.font = `600 ${size}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  const lines = item.text.split('\n');
  const lineHeight = size * 1.35;
  lines.forEach((line, idx) => {
    ctx.fillText(line, item.x, item.y + idx * lineHeight);
  });
  ctx.restore();
}

export function drawInkImage(
  ctx: CanvasRenderingContext2D,
  item: InkImageItem,
  imageCache: Map<string, HTMLImageElement>,
  onImageLoad?: () => void
) {
  let img = imageCache.get(item.dataUrl) || imageCache.get(item.id);
  if (!img || img.src !== item.dataUrl) {
    img = new Image();
    img.onload = () => {
      onImageLoad?.();
    };
    img.onerror = () => {
      onImageLoad?.();
    };
    img.src = item.dataUrl;
    imageCache.set(item.dataUrl, img);
  }
  if (img.complete && img.naturalWidth > 0) {
    ctx.save();
    ctx.drawImage(img, item.x, item.y, item.width, item.height);
    ctx.restore();
  } else {
    ctx.save();
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(item.x, item.y, item.width, item.height);
    ctx.restore();
  }
}

export function drawElement(
  ctx: CanvasRenderingContext2D,
  el: InkElement,
  imageCache: Map<string, HTMLImageElement>,
  onImageLoad?: () => void
) {
  if (el.kind === 'stroke') {
    drawInkStroke(ctx, el);
  } else if (el.kind === 'shape') {
    drawInkShape(ctx, el);
  } else if (el.kind === 'text') {
    drawInkText(ctx, el);
  } else if (el.kind === 'image') {
    drawInkImage(ctx, el, imageCache, onImageLoad);
  }
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
}

export function getElementBounds(el: InkElement): Bounds {
  if (el.kind === 'stroke') {
    if (!Array.isArray(el.points) || el.points.length === 0) {
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(4, el.width / 2);
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
    };
  }
  if (el.kind === 'shape') {
    const pad = Math.max(6, el.width / 2);
    if (el.shape === 'circle') {
      const minX = Math.min(el.x1, el.x2);
      const minY = Math.min(el.y1, el.y2);
      const w = Math.abs(el.x2 - el.x1);
      const h = Math.abs(el.y2 - el.y1);
      const r = Math.max(2, Math.max(w, h) / 2);
      const cx = minX + w / 2;
      const cy = minY + h / 2;
      return {
        minX: cx - r - pad,
        minY: cy - r - pad,
        maxX: cx + r + pad,
        maxY: cy + r + pad,
      };
    }
    if (el.shape === 'ray') {
      const r = Math.max(7, el.width * 2.2);
      return {
        minX: Math.min(el.x1 - r, el.x2) - pad,
        minY: Math.min(el.y1 - r, el.y2) - pad,
        maxX: Math.max(el.x1 + r, el.x2) + pad,
        maxY: Math.max(el.y1 + r, el.y2) + pad,
      };
    }
    return {
      minX: Math.min(el.x1, el.x2) - pad,
      minY: Math.min(el.y1, el.y2) - pad,
      maxX: Math.max(el.x1, el.x2) + pad,
      maxY: Math.max(el.y1, el.y2) + pad,
    };
  }
  if (el.kind === 'text') {
    const lines = (el.text || '').split('\n');
    const size = el.fontSize || 22;
    const maxLen = lines.reduce((m, l) => Math.max(m, l.length), 1);
    const estWidth = Math.max(48, maxLen * size * 0.62 + 8);
    const estHeight = Math.max(size * 1.4, lines.length * size * 1.38);
    return {
      minX: el.x,
      minY: el.y,
      maxX: el.x + estWidth,
      maxY: el.y + estHeight,
    };
  }
  return {
    minX: el.x,
    minY: el.y,
    maxX: el.x + el.width,
    maxY: el.y + el.height,
  };
}

export function hitTestElement(el: InkElement, x: number, y: number, radius: number = 14): boolean {
  if (el.kind === 'stroke') {
    const threshold = radius + el.width * 0.55;
    const pts = el.points;
    if (pts.length === 0) return false;
    if (pts.length === 1) {
      return Math.hypot(x - pts[0].x, y - pts[0].y) <= threshold;
    }
    for (let i = 1; i < pts.length; i++) {
      if (distToSegment(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= threshold) {
        return true;
      }
    }
    return false;
  }

  if (el.kind === 'shape') {
    const threshold = radius + el.width * 0.5;
    if (
      el.shape === 'line' ||
      el.shape === 'dashed_line' ||
      el.shape === 'dashdot_line' ||
      el.shape === 'arrow' ||
      el.shape === 'double_arrow'
    ) {
      return distToSegment(x, y, el.x1, el.y1, el.x2, el.y2) <= threshold;
    }
    if (el.shape === 'ray') {
      const r = Math.max(7, el.width * 2.2);
      const distStart = Math.hypot(x - el.x1, y - el.y1);
      return (
        Math.abs(distStart - r) <= threshold ||
        distToSegment(x, y, el.x1, el.y1, el.x2, el.y2) <= threshold
      );
    }

    const minX = Math.min(el.x1, el.x2);
    const maxX = Math.max(el.x1, el.x2);
    const minY = Math.min(el.y1, el.y2);
    const maxY = Math.max(el.y1, el.y2);

    if (el.shape === 'axes') {
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      return (
        distToSegment(x, y, minX, cy, maxX, cy) <= threshold ||
        distToSegment(x, y, cx, minY, cx, maxY) <= threshold
      );
    }

    if (el.shape === 'axes3d') {
      const ox = minX + (maxX - minX) * 0.36;
      const oy = minY + (maxY - minY) * 0.60;
      return (
        distToSegment(x, y, ox, oy, ox, minY) <= threshold ||
        distToSegment(x, y, ox, oy, maxX, oy) <= threshold ||
        distToSegment(x, y, ox, oy, minX, maxY) <= threshold
      );
    }

    if (el.shape === 'circle') {
      const w = maxX - minX;
      const h = maxY - minY;
      const r = Math.max(2, Math.max(w, h) / 2);
      const cx = minX + w / 2;
      const cy = minY + h / 2;
      return Math.abs(Math.hypot(x - cx, y - cy) - r) <= threshold + 4;
    }

    if (el.shape === 'capsule') {
      return (
        distToSegment(x, y, minX, minY, maxX, minY) <= threshold + 4 ||
        distToSegment(x, y, maxX, minY, maxX, maxY) <= threshold + 4 ||
        distToSegment(x, y, maxX, maxY, minX, maxY) <= threshold + 4 ||
        distToSegment(x, y, minX, maxY, minX, minY) <= threshold + 4
      );
    }

    const verts = getShapePolygonVertices(el);
    if (verts && verts.length > 1) {
      for (let i = 0; i < verts.length; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % verts.length];
        if (distToSegment(x, y, a.x, a.y, b.x, b.y) <= threshold) {
          return true;
        }
      }
      return false;
    }

    // Ellipse boundary approximation
    const rx = Math.max(1, (maxX - minX) / 2);
    const ry = Math.max(1, (maxY - minY) / 2);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const normDist = Math.hypot((x - cx) / rx, (y - cy) / ry);
    return Math.abs(normDist - 1) * Math.min(rx, ry) <= threshold + 6;
  }

  const b = getElementBounds(el);
  return x >= b.minX - radius && x <= b.maxX + radius && y >= b.minY - radius && y <= b.maxY + radius;
}

export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function pointInPolygon(
  px: number,
  py: number,
  poly: ReadonlyArray<{ x: number; y: number }>
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

function segmentIntersectsPolygon(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  poly: ReadonlyArray<{ x: number; y: number }>
): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (segmentsIntersect(x1, y1, x2, y2, a.x, a.y, b.x, b.y)) {
      return true;
    }
  }
  return false;
}

export function isElementInLasso(
  el: InkElement,
  poly: ReadonlyArray<{ x: number; y: number }>
): boolean {
  if (poly.length < 2) return false;

  let pMinX = Infinity;
  let pMinY = Infinity;
  let pMaxX = -Infinity;
  let pMaxY = -Infinity;
  for (const p of poly) {
    if (p.x < pMinX) pMinX = p.x;
    if (p.y < pMinY) pMinY = p.y;
    if (p.x > pMaxX) pMaxX = p.x;
    if (p.y > pMaxY) pMaxY = p.y;
  }

  const b = getElementBounds(el);
  if (!boundsIntersect(b, { minX: pMinX, minY: pMinY, maxX: pMaxX, maxY: pMaxY })) {
    return false;
  }

  if (poly.length < 3) {
    return true;
  }

  if (el.kind === 'stroke') {
    const pts = el.points;
    for (let i = 0; i < pts.length; i++) {
      if (pointInPolygon(pts[i].x, pts[i].y, poly)) return true;
      if (i > 0 && segmentIntersectsPolygon(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, poly)) {
        return true;
      }
    }
    return false;
  }

  if (
    el.kind === 'shape' &&
    (el.shape === 'line' ||
      el.shape === 'dashed_line' ||
      el.shape === 'dashdot_line' ||
      el.shape === 'arrow' ||
      el.shape === 'double_arrow' ||
      el.shape === 'ray')
  ) {
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const sx = el.x1 + (el.x2 - el.x1) * t;
      const sy = el.y1 + (el.y2 - el.y1) * t;
      if (pointInPolygon(sx, sy, poly)) return true;
    }
    if (segmentIntersectsPolygon(el.x1, el.y1, el.x2, el.y2, poly)) return true;
    return false;
  }

  // For shapes, text, and images: sample a 5x5 grid across element bounds and check edge intersections
  for (let ix = 0; ix <= 4; ix++) {
    const sx = b.minX + ((b.maxX - b.minX) * ix) / 4;
    for (let iy = 0; iy <= 4; iy++) {
      const sy = b.minY + ((b.maxY - b.minY) * iy) / 4;
      if (pointInPolygon(sx, sy, poly)) return true;
    }
  }

  // Check if any lasso vertex falls inside the element bounds
  for (const p of poly) {
    if (p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY) {
      return true;
    }
  }

  // Check if any edge of element bounds crosses the lasso polygon
  return (
    segmentIntersectsPolygon(b.minX, b.minY, b.maxX, b.minY, poly) ||
    segmentIntersectsPolygon(b.maxX, b.minY, b.maxX, b.maxY, poly) ||
    segmentIntersectsPolygon(b.maxX, b.maxY, b.minX, b.maxY, poly) ||
    segmentIntersectsPolygon(b.minX, b.maxY, b.minX, b.minY, poly)
  );
}

export function drawYellowObjectBorder(
  ctx: CanvasRenderingContext2D,
  el: InkElement,
  dx: number = 0,
  dy: number = 0
) {
  const b = getElementBounds(el);
  const pad = 4;
  const x = b.minX + dx - pad;
  const y = b.minY + dy - pad;
  const w = Math.max(8, b.maxX - b.minX + pad * 2);
  const h = Math.max(8, b.maxY - b.minY + pad * 2);
  const r = 6;

  ctx.save();
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.fillStyle = 'rgba(250, 204, 21, 0.13)';
  ctx.fill();

  // Outer soft yellow glow
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.5)';
  ctx.lineWidth = 4.5;
  ctx.stroke();

  // Crisp bright yellow border
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 2.25;
  ctx.stroke();
  ctx.restore();
}

export function translateElement(el: InkElement, dx: number, dy: number): InkElement {
  if (el.kind === 'stroke') {
    return {
      ...el,
      points: el.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
    };
  }
  if (el.kind === 'shape') {
    return {
      ...el,
      x1: el.x1 + dx,
      y1: el.y1 + dy,
      x2: el.x2 + dx,
      y2: el.y2 + dy,
    };
  }
  return {
    ...el,
    x: el.x + dx,
    y: el.y + dy,
  };
}

export function scaleElement(el: InkElement, fromBounds: Bounds, toBounds: Bounds): InkElement {
  const fromW = Math.max(1, fromBounds.maxX - fromBounds.minX);
  const fromH = Math.max(1, fromBounds.maxY - fromBounds.minY);
  const toW = Math.max(12, toBounds.maxX - toBounds.minX);
  const toH = Math.max(12, toBounds.maxY - toBounds.minY);
  const sx = toW / fromW;
  const sy = toH / fromH;

  const mapX = (x: number) => toBounds.minX + (x - fromBounds.minX) * sx;
  const mapY = (y: number) => toBounds.minY + (y - fromBounds.minY) * sy;

  if (el.kind === 'image') {
    return {
      ...el,
      x: mapX(el.x),
      y: mapY(el.y),
      width: Math.max(24, el.width * sx),
      height: Math.max(24, el.height * sy),
    };
  }
  if (el.kind === 'shape') {
    return {
      ...el,
      x1: mapX(el.x1),
      y1: mapY(el.y1),
      x2: mapX(el.x2),
      y2: mapY(el.y2),
    };
  }
  if (el.kind === 'stroke') {
    return {
      ...el,
      points: el.points.map((p) => ({
        ...p,
        x: mapX(p.x),
        y: mapY(p.y),
      })),
    };
  }
  return {
    ...el,
    x: mapX(el.x),
    y: mapY(el.y),
    fontSize: Math.max(10, Math.round((el.fontSize || 22) * ((sx + sy) / 2))),
  };
}

export function recolorElement(el: InkElement, color: string): InkElement {
  if (el.kind === 'image') return el;
  return { ...el, color };
}

export function drawPageBackgroundImage(
  ctx: CanvasRenderingContext2D,
  page: NotePage,
  pageHeight: number,
  imageCache: Map<string, HTMLImageElement>,
  onImageLoad?: () => void
) {
  if (!page.backgroundDataUrl) return;
  const cacheKey = `__bg_${page.id}`;
  let img = imageCache.get(cacheKey);
  if (!img || img.src !== page.backgroundDataUrl) {
    img = new Image();
    img.onload = () => {
      onImageLoad?.();
    };
    img.onerror = () => {
      onImageLoad?.();
    };
    img.src = page.backgroundDataUrl;
    imageCache.set(cacheKey, img);
  }
  if (img.complete && img.naturalWidth > 0) {
    ctx.save();
    ctx.drawImage(img, 0, 0, PAGE_WIDTH, pageHeight);
    ctx.restore();
  }
}

export async function renderPageToCanvas(
  page: NotePage,
  scale: number = 1.5
): Promise<HTMLCanvasElement> {
  const pageHeight = page.height || PAGE_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(PAGE_WIDTH * scale);
  canvas.height = Math.round(pageHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.scale(scale, scale);
  drawPaperBackground(
    ctx,
    PAGE_WIDTH,
    pageHeight,
    page.backgroundDataUrl ? 'blank' : page.paperStyle,
    page.backgroundDataUrl ? 'white' : page.paperTheme
  );

  const imgCache = new Map<string, HTMLImageElement>();

  if (page.backgroundDataUrl) {
    await new Promise<void>((resolve) => {
      const bgImg = new Image();
      bgImg.onload = () => {
        ctx.drawImage(bgImg, 0, 0, PAGE_WIDTH, pageHeight);
        resolve();
      };
      bgImg.onerror = () => resolve();
      bgImg.src = page.backgroundDataUrl!;
    });
  }

  const imageElements = page.elements.filter((el): el is InkImageItem => el.kind === 'image');
  await Promise.all(
    imageElements.map(
      (imgEl) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            imgCache.set(imgEl.id, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = imgEl.dataUrl;
        })
    )
  );

  if (!page.backgroundDataUrl && page.pageTitle && page.pageTitle.trim()) {
    ctx.save();
    ctx.fillStyle =
      page.paperTheme === 'slate' || page.paperTheme === 'chalkboard' ? '#f8fafc' : '#0f172a';
    ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(page.pageTitle.trim(), 96, 66);
    ctx.restore();
  }

  // Render images first, then shapes/strokes/text in natural order
  for (const el of page.elements) {
    if (el.kind === 'image') {
      drawInkImage(ctx, el, imgCache);
    }
  }
  for (const el of page.elements) {
    if (el.kind !== 'image') {
      drawElement(ctx, el, imgCache);
    }
  }

  return canvas;
}

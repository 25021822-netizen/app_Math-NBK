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

function catmullRomSegmentControlPoints(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number }
): { c1x: number; c1y: number; c2x: number; c2y: number } {
  const d1 = Math.max(0.05, Math.sqrt(Math.hypot(p1.x - p0.x, p1.y - p0.y)));
  const d2 = Math.max(0.05, Math.sqrt(Math.hypot(p2.x - p1.x, p2.y - p1.y)));
  const d3 = Math.max(0.05, Math.sqrt(Math.hypot(p3.x - p2.x, p3.y - p2.y)));

  const d1sq = d1 * d1;
  const d2sq = d2 * d2;
  const d3sq = d3 * d3;

  const denom1 = 3 * d1 * (d1 + d2);
  const denom2 = 3 * d3 * (d3 + d2);

  let c1x = (d1sq * p2.x - d2sq * p0.x + (2 * d1sq + 3 * d1 * d2 + d2sq) * p1.x) / denom1;
  let c1y = (d1sq * p2.y - d2sq * p0.y + (2 * d1sq + 3 * d1 * d2 + d2sq) * p1.y) / denom1;
  let c2x = (d3sq * p1.x - d2sq * p3.x + (2 * d3sq + 3 * d3 * d2 + d2sq) * p2.x) / denom2;
  let c2y = (d3sq * p1.y - d2sq * p3.y + (2 * d3sq + 3 * d3 * d2 + d2sq) * p2.y) / denom2;

  if (!Number.isFinite(c1x) || !Number.isFinite(c1y)) {
    c1x = p1.x + (p2.x - p1.x) / 3;
    c1y = p1.y + (p2.y - p1.y) / 3;
  }
  if (!Number.isFinite(c2x) || !Number.isFinite(c2y)) {
    c2x = p2.x - (p2.x - p1.x) / 3;
    c2y = p2.y - (p2.y - p1.y) / 3;
  }
  return { c1x, c1y, c2x, c2y };
}

function traceUniformCatmullRomPath(
  ctx: CanvasRenderingContext2D,
  rawPts: ReadonlyArray<{ x: number; y: number }>
) {
  // Deduplicate ultra-close samples so Catmull-Rom tangents stay stable
  const pts: Array<{ x: number; y: number }> = [rawPts[0]];
  for (let i = 1; i < rawPts.length; i++) {
    const prev = pts[pts.length - 1];
    if (Math.hypot(rawPts[i].x - prev.x, rawPts[i].y - prev.y) >= 0.45 || i === rawPts.length - 1) {
      if (Math.hypot(rawPts[i].x - prev.x, rawPts[i].y - prev.y) >= 0.15) {
        pts.push(rawPts[i]);
      }
    }
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) return;
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
    return;
  }

  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p0 =
      i > 0
        ? pts[i - 1]
        : { x: p1.x + (p1.x - p2.x), y: p1.y + (p1.y - p2.y) };
    const p3 =
      i + 2 < n
        ? pts[i + 2]
        : { x: p2.x + (p2.x - p1.x), y: p2.y + (p2.y - p1.y) };

    const { c1x, c1y, c2x, c2y } = catmullRomSegmentControlPoints(p0, p1, p2, p3);
    ctx.bezierCurveTo(c1x, c1y, c2x, c2y, p2.x, p2.y);
  }
}

function getPenPointTargetRadius(
  baseWidth: number,
  pressure: number,
  smoothedSpeed: number
): number {
  const hasRealPressure = pressure !== 0.5 && pressure > 0;
  const factor = hasRealPressure
    ? 0.44 + Math.pow(Math.max(0.05, Math.min(1, pressure)), 0.85) * 0.82
    : Math.max(0.74, Math.min(1.08, 1.06 - smoothedSpeed * 0.085));
  return Math.max(0.65, (baseWidth * factor) / 2);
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
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, stroke.width / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    traceUniformCatmullRomPath(ctx, pts);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (stroke.tool === 'pencil') {
    ctx.globalAlpha = stroke.opacity ?? 0.88;
    ctx.lineWidth = stroke.width;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, Math.max(0.75, stroke.width / 2), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    traceUniformCatmullRomPath(ctx, pts);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Ink pen: smooth centripetal Catmull-Rom variable-width ribbon outline
  ctx.globalAlpha = stroke.opacity ?? 1;

  // Deduplicate ultra-close samples while keeping final tip
  const cleanPts: typeof pts = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = cleanPts[cleanPts.length - 1];
    const dist = Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y);
    if (dist >= 0.55 || (i === pts.length - 1 && dist >= 0.15)) {
      cleanPts.push(pts[i]);
    }
  }

  if (cleanPts.length === 1) {
    const r = getPenPointTargetRadius(stroke.width, cleanPts[0].p, 0.35);
    ctx.beginPath();
    ctx.arc(cleanPts[0].x, cleanPts[0].y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // 1. Compute smoothed per-point radius (bidirectional EMA for zero step notches)
  const n = cleanPts.length;
  const radii = new Array<number>(n);
  let smoothedSpeed = 0.4;
  radii[0] = getPenPointTargetRadius(stroke.width, cleanPts[0].p, smoothedSpeed);

  for (let i = 1; i < n; i++) {
    const dx = cleanPts[i].x - cleanPts[i - 1].x;
    const dy = cleanPts[i].y - cleanPts[i - 1].y;
    const dist = Math.hypot(dx, dy);
    const dt = Math.max(4, Math.min(80, cleanPts[i].t - cleanPts[i - 1].t || 12));
    const speed = dist / dt;
    smoothedSpeed = smoothedSpeed * 0.72 + speed * 0.28;
    const targetR = getPenPointTargetRadius(stroke.width, cleanPts[i].p, smoothedSpeed);
    radii[i] = radii[i - 1] * 0.62 + targetR * 0.38;
  }

  for (let i = n - 2; i >= 0; i--) {
    radii[i] = radii[i] * 0.68 + radii[i + 1] * 0.32;
  }

  // Gentle natural pen-lift taper on the final tip when ending in motion
  if (n >= 4 && smoothedSpeed > 0.75) {
    radii[n - 1] = Math.max(0.6, radii[n - 1] * 0.84);
  }

  // 2. Subdivide centripetal Catmull-Rom segments into smooth centerline points
  const spine: Array<{ x: number; y: number; r: number }> = [
    { x: cleanPts[0].x, y: cleanPts[0].y, r: radii[0] },
  ];

  for (let i = 0; i < n - 1; i++) {
    const p1 = cleanPts[i];
    const p2 = cleanPts[i + 1];
    const r1 = radii[i];
    const r2 = radii[i + 1];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);

    if (n === 2) {
      const steps = Math.max(2, Math.min(6, Math.ceil(segLen / 6)));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        spine.push({
          x: p1.x + (p2.x - p1.x) * t,
          y: p1.y + (p2.y - p1.y) * t,
          r: r1 + (r2 - r1) * t,
        });
      }
      continue;
    }

    const p0 = i > 0 ? cleanPts[i - 1] : { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
    const p3 = i + 2 < n ? cleanPts[i + 2] : { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y };
    const { c1x, c1y, c2x, c2y } = catmullRomSegmentControlPoints(p0, p1, p2, p3);
    const steps = segLen <= 2.5 ? 1 : Math.min(8, Math.max(2, Math.ceil(segLen / 4)));

    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const mt = 1 - t;
      const mt2 = mt * mt;
      const t2 = t * t;
      const bx = mt2 * mt * p1.x + 3 * mt2 * t * c1x + 3 * mt * t2 * c2x + t2 * t * p2.x;
      const by = mt2 * mt * p1.y + 3 * mt2 * t * c1y + 3 * mt * t2 * c2y + t2 * t * p2.y;
      spine.push({
        x: bx,
        y: by,
        r: r1 + (r2 - r1) * t,
      });
    }
  }

  const m = spine.length;
  if (m < 2) {
    ctx.beginPath();
    ctx.arc(spine[0].x, spine[0].y, spine[0].r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // 3. Build left/right ribbon offset contours with inner-bend pivot clamping
  const leftPts: Array<{ x: number; y: number }> = new Array(m);
  const rightPts: Array<{ x: number; y: number }> = new Array(m);
  let startTheta = 0;
  let endTheta = 0;

  for (let j = 0; j < m; j++) {
    let tx = 0;
    let ty = 0;
    if (j === 0) {
      tx = spine[1].x - spine[0].x;
      ty = spine[1].y - spine[0].y;
    } else if (j === m - 1) {
      tx = spine[m - 1].x - spine[m - 2].x;
      ty = spine[m - 1].y - spine[m - 2].y;
    } else {
      const dx1 = spine[j].x - spine[j - 1].x;
      const dy1 = spine[j].y - spine[j - 1].y;
      const l1 = Math.hypot(dx1, dy1) || 1;
      const dx2 = spine[j + 1].x - spine[j].x;
      const dy2 = spine[j + 1].y - spine[j].y;
      const l2 = Math.hypot(dx2, dy2) || 1;
      tx = dx1 / l1 + dx2 / l2;
      ty = dy1 / l1 + dy2 / l2;
      if (Math.hypot(tx, ty) < 1e-4) {
        tx = dx2;
        ty = dy2;
      }
    }

    const tLen = Math.hypot(tx, ty) || 1;
    const ux = tx / tLen;
    const uy = ty / tLen;
    const nx = -uy;
    const ny = ux;
    const r = spine[j].r;

    if (j === 0) startTheta = Math.atan2(uy, ux);
    if (j === m - 1) endTheta = Math.atan2(uy, ux);

    let lx = spine[j].x + nx * r;
    let ly = spine[j].y + ny * r;
    let rx = spine[j].x - nx * r;
    let ry = spine[j].y - ny * r;

    if (j > 0) {
      const segDx = spine[j].x - spine[j - 1].x;
      const segDy = spine[j].y - spine[j - 1].y;
      const prevL = leftPts[j - 1];
      const prevR = rightPts[j - 1];
      if ((lx - prevL.x) * segDx + (ly - prevL.y) * segDy < -0.05) {
        lx = prevL.x;
        ly = prevL.y;
      }
      if ((rx - prevR.x) * segDx + (ry - prevR.y) * segDy < -0.05) {
        rx = prevR.x;
        ry = prevR.y;
      }
    }

    leftPts[j] = { x: lx, y: ly };
    rightPts[j] = { x: rx, y: ry };
  }

  // 4. Fill single closed ribbon path with smooth round start & end caps
  const first = spine[0];
  const last = spine[m - 1];

  ctx.beginPath();
  ctx.arc(first.x, first.y, first.r, startTheta - Math.PI / 2, startTheta + Math.PI / 2, true);
  for (let j = 1; j < m; j++) {
    ctx.lineTo(leftPts[j].x, leftPts[j].y);
  }
  ctx.arc(last.x, last.y, last.r, endTheta + Math.PI / 2, endTheta - Math.PI / 2, true);
  for (let j = m - 2; j >= 0; j--) {
    ctx.lineTo(rightPts[j].x, rightPts[j].y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export interface PenCursorState {
  drawnCount: number;
  prevX: number;
  prevY: number;
  prevWidth: number;
}

export function drawInkPenIncremental(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  _cursor: PenCursorState | null
): PenCursorState {
  drawInkStroke(ctx, stroke);
  const last = stroke.points[stroke.points.length - 1];
  return {
    drawnCount: stroke.points.length,
    prevX: last?.x ?? 0,
    prevY: last?.y ?? 0,
    prevWidth: stroke.width,
  };
}

/**
 * Gentle Ramer-Douglas-Peucker simplification to trim redundant collinear samples
 * without altering visible curves.
 */
export function simplifyInkPoints<T extends { x: number; y: number }>(
  points: ReadonlyArray<T>,
  epsilon: number = 0.16
): T[] {
  if (points.length <= 12) return [...points];

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    const a = points[start];
    const b = points[end];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLenSq = abx * abx + aby * aby;

    let maxDist = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const p = points[i];
      let d: number;
      if (abLenSq < 1e-6) {
        d = Math.hypot(p.x - a.x, p.y - a.y);
      } else {
        const cross = Math.abs(abx * (p.y - a.y) - aby * (p.x - a.x));
        d = cross / Math.sqrt(abLenSq);
      }
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }

    if (maxDist > epsilon && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const result: T[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) result.push(points[i]);
  }
  return result;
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

function applySafeCrossOrigin(img: HTMLImageElement, src: string) {
  if (!src || /^(data:|blob:)/i.test(src)) return;
  try {
    const resolved = new URL(src, typeof window !== 'undefined' ? window.location.href : 'http://localhost');
    if (typeof window !== 'undefined' && resolved.origin !== window.location.origin) {
      img.crossOrigin = 'anonymous';
    }
  } catch {
    // ignore URL parse error
  }
}

export function drawInkImage(
  ctx: CanvasRenderingContext2D,
  item: InkImageItem,
  imageCache: Map<string, HTMLImageElement>,
  onImageLoad?: () => void
) {
  let img = imageCache.get(item.id) || imageCache.get(item.dataUrl);
  if (!img || (img.dataset.rawSrc !== item.dataUrl && img.src !== item.dataUrl)) {
    img = new Image();
    img.dataset.rawSrc = item.dataUrl;
    applySafeCrossOrigin(img, item.dataUrl);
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
  if (!img || (img.dataset.rawSrc !== page.backgroundDataUrl && img.src !== page.backgroundDataUrl)) {
    img = new Image();
    img.dataset.rawSrc = page.backgroundDataUrl;
    applySafeCrossOrigin(img, page.backgroundDataUrl);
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

function loadExportImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (res: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(res);
    };
    const timer = window.setTimeout(() => finish(null), 4500);
    const img = new Image();
    img.dataset.rawSrc = src;
    applySafeCrossOrigin(img, src);
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

export async function renderPageToCanvas(
  page: NotePage,
  scale: number = 1.5,
  options?: { skipExternalImages?: boolean; maxDimension?: number; maxArea?: number }
): Promise<HTMLCanvasElement> {
  const rawHeight = Number(page.height);
  const pageHeight = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : PAGE_HEIGHT;
  const maxDim = options?.maxDimension ?? 4096;
  const maxArea = options?.maxArea ?? 12_000_000;

  let safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  if (PAGE_WIDTH * safeScale > maxDim) {
    safeScale = Math.min(safeScale, maxDim / PAGE_WIDTH);
  }
  if (pageHeight * safeScale > maxDim) {
    safeScale = Math.min(safeScale, maxDim / pageHeight);
  }
  const area = PAGE_WIDTH * safeScale * (pageHeight * safeScale);
  if (area > maxArea) {
    safeScale = Math.min(safeScale, Math.sqrt(maxArea / (PAGE_WIDTH * pageHeight)));
  }
  safeScale = Math.max(0.2, safeScale);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(PAGE_WIDTH * safeScale));
  canvas.height = Math.max(1, Math.round(pageHeight * safeScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.scale(safeScale, safeScale);
  drawPaperBackground(
    ctx,
    PAGE_WIDTH,
    pageHeight,
    page.backgroundDataUrl ? 'blank' : page.paperStyle,
    page.backgroundDataUrl ? 'white' : page.paperTheme
  );

  const imgCache = new Map<string, HTMLImageElement>();
  const skipExt = Boolean(options?.skipExternalImages);

  if (page.backgroundDataUrl && (!skipExt || /^(data:|blob:)/i.test(page.backgroundDataUrl))) {
    const bgImg = await loadExportImage(page.backgroundDataUrl);
    if (bgImg && bgImg.naturalWidth > 0) {
      try {
        ctx.drawImage(bgImg, 0, 0, PAGE_WIDTH, pageHeight);
      } catch {
        // Ignore broken/tainted background during export
      }
    }
  }

  const elements = Array.isArray(page.elements) ? page.elements : [];
  const imageElements = elements.filter((el): el is InkImageItem => el.kind === 'image');
  await Promise.all(
    imageElements.map(async (imgEl) => {
      if (!imgEl.dataUrl) return;
      if (skipExt && !/^(data:|blob:)/i.test(imgEl.dataUrl)) return;
      const loaded = await loadExportImage(imgEl.dataUrl);
      if (loaded && loaded.naturalWidth > 0) {
        imgCache.set(imgEl.id, loaded);
      }
    })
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

  // Render images first ONLY from successfully preloaded cache so skipExternalImages never re-attaches external URLs
  for (const el of elements) {
    if (el.kind === 'image') {
      const cached = imgCache.get(el.id);
      if (cached && cached.complete && cached.naturalWidth > 0) {
        try {
          ctx.save();
          ctx.drawImage(cached, el.x, el.y, el.width, el.height);
          ctx.restore();
        } catch {
          // Ignore broken image draw
        }
      } else if (!skipExt) {
        ctx.save();
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(el.x, el.y, el.width, el.height);
        ctx.restore();
      }
    }
  }
  for (const el of elements) {
    if (el.kind !== 'image') {
      drawElement(ctx, el, imgCache);
    }
  }

  return canvas;
}

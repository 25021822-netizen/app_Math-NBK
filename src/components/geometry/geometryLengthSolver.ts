export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type SolverShapeKind =
  | 'pyramid_quad'
  | 'pyramid_tri'
  | 'cone'
  | 'cube'
  | 'prism'
  | 'cylinder';

export type SolverQuadBase = 'parallelogram' | 'trapezoid' | 'quadrilateral';
export type SolverTrapVariant = 'normal' | 'isosceles' | 'right';

export interface EdgeDescriptor {
  key: string;
  p1: string;
  p2: string;
  category: string;
  isCustom?: boolean;
}

export interface SolveLengthsResult {
  verts: Record<string, Vec3>;
  scale: number;
  maxRelError: number;
  warning: string | null;
  achievedUnitLengths: Record<string, number>;
}

export function makeEdgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function dist3D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function getShapeEdgeDescriptors(shape: SolverShapeKind): EdgeDescriptor[] {
  const mk = (p1: string, p2: string, category: string): EdgeDescriptor => ({
    key: makeEdgeKey(p1, p2),
    p1,
    p2,
    category,
  });

  switch (shape) {
    case 'pyramid_quad':
      return [
        mk('A', 'B', 'Cạnh đáy'),
        mk('B', 'C', 'Cạnh đáy'),
        mk('C', 'D', 'Cạnh đáy'),
        mk('D', 'A', 'Cạnh đáy'),
        mk('S', 'A', 'Cạnh bên'),
        mk('S', 'B', 'Cạnh bên'),
        mk('S', 'C', 'Cạnh bên'),
        mk('S', 'D', 'Cạnh bên'),
        mk('A', 'C', 'Đường chéo'),
        mk('B', 'D', 'Đường chéo'),
      ];
    case 'pyramid_tri':
      return [
        mk('A', 'B', 'Cạnh đáy'),
        mk('B', 'C', 'Cạnh đáy'),
        mk('C', 'A', 'Cạnh đáy'),
        mk('S', 'A', 'Cạnh bên'),
        mk('S', 'B', 'Cạnh bên'),
        mk('S', 'C', 'Cạnh bên'),
      ];
    case 'cone':
      return [
        mk('O', 'A', 'Bán kính r'),
        mk('A', 'B', 'Đường kính'),
        mk('S', 'O', 'Đường cao h'),
        mk('S', 'A', 'Đường sinh l'),
        mk('S', 'B', 'Đường sinh l'),
      ];
    case 'cylinder':
      return [
        mk('O', 'A', 'Bán kính r'),
        mk('A', 'B', 'Đường kính'),
        mk('O', 'O1', 'Đường cao h'),
        mk('A', 'A1', 'Đường sinh'),
        mk('B', 'B1', 'Đường sinh'),
      ];
    case 'cube':
      return [
        mk('A', 'B', 'Rộng (AB)'),
        mk('B', 'C', 'Sâu (BC)'),
        mk('A', 'A1', 'Cao (AA\')'),
        mk('A', 'C', 'Chéo đáy'),
        mk('A', 'C1', 'Chéo khối'),
      ];
    case 'prism':
      return [
        mk('A', 'B', 'Cạnh đáy'),
        mk('B', 'C', 'Cạnh đáy'),
        mk('C', 'A', 'Cạnh đáy'),
        mk('A', 'A1', 'Cạnh bên'),
        mk('B', 'B1', 'Cạnh bên'),
        mk('C', 'C1', 'Cạnh bên'),
        mk('A1', 'B1', 'Đáy trên'),
        mk('B1', 'C1', 'Đáy trên'),
        mk('C1', 'A1', 'Đáy trên'),
      ];
  }
}

function getBaseVertexKeys(shape: SolverShapeKind): string[] {
  switch (shape) {
    case 'pyramid_quad':
    case 'cube':
      return ['A', 'B', 'C', 'D'];
    case 'pyramid_tri':
    case 'prism':
      return ['A', 'B', 'C'];
    case 'cone':
    case 'cylinder':
      return ['O', 'A', 'B'];
  }
}

export function solveProportionalShape({
  shape,
  quadBase,
  trapVariant,
  currentVerts,
  constrainedLengths,
  currentScale,
  maxExtent,
  minExtent,
  minHeight,
  customEdges = [],
}: {
  shape: SolverShapeKind;
  quadBase: SolverQuadBase;
  trapVariant: SolverTrapVariant;
  currentVerts: Record<string, Vec3>;
  constrainedLengths: Record<string, number>;
  currentScale: number;
  maxExtent: number;
  minExtent: number;
  minHeight: number;
  customEdges?: { p1: string; p2: string }[];
}): SolveLengthsResult {
  const pts: Record<string, Vec3> = {};
  Object.entries(currentVerts).forEach(([k, v]) => {
    pts[k] = { x: v.x, y: v.y, z: v.z };
  });

  // Collect active constraints
  const rawConstraints: { key: string; p1: string; p2: string; userLen: number }[] = [];
  const descriptors = getShapeEdgeDescriptors(shape);
  const descMap = new Map<string, { p1: string; p2: string }>();
  descriptors.forEach((d) => descMap.set(d.key, { p1: d.p1, p2: d.p2 }));
  customEdges.forEach((ce) => {
    const k = makeEdgeKey(ce.p1, ce.p2);
    if (!descMap.has(k)) {
      descMap.set(k, { p1: ce.p1, p2: ce.p2 });
    }
  });

  Object.entries(constrainedLengths).forEach(([key, userLen]) => {
    if (!Number.isFinite(userLen) || userLen <= 0) return;
    let pair = descMap.get(key);
    if (!pair && key.includes('|')) {
      const [p1, p2] = key.split('|');
      if (p1 && p2) pair = { p1, p2 };
    }
    if (pair && pts[pair.p1] && pts[pair.p2]) {
      rawConstraints.push({ key, p1: pair.p1, p2: pair.p2, userLen });
    }
  });

  if (rawConstraints.length === 0) {
    return {
      verts: pts,
      scale: currentScale,
      maxRelError: 0,
      warning: null,
      achievedUnitLengths: {},
    };
  }

  // Calibrate display scale if none or if starting fresh from single constraint
  let scale = currentScale;
  if (!Number.isFinite(scale) || scale <= 0) {
    const first = rawConstraints[0];
    const d0 = dist3D(pts[first.p1], pts[first.p2]);
    scale = (d0 > 1e-4 ? d0 : maxExtent * 0.8) / first.userLen;
  }

  // Check for contradictory constraints on symmetric shapes
  let structuralConflictNote: string | null = null;
  const constraintMap = new Map<string, number>();
  rawConstraints.forEach((c) => constraintMap.set(c.key, c.userLen));

  const syncPair = (k1: string, k2: string, ruleDesc: string) => {
    const v1 = constraintMap.get(k1);
    const v2 = constraintMap.get(k2);
    if (v1 !== undefined && v2 === undefined) {
      constraintMap.set(k2, v1);
    } else if (v2 !== undefined && v1 === undefined) {
      constraintMap.set(k1, v2);
    } else if (v1 !== undefined && v2 !== undefined && Math.abs(v1 - v2) > 1e-3 * Math.max(v1, v2)) {
      structuralConflictNote = ruleDesc;
    }
  };

  if (shape === 'pyramid_quad' && quadBase === 'parallelogram') {
    syncPair(makeEdgeKey('A', 'B'), makeEdgeKey('C', 'D'), 'Hình bình hành đòi hỏi AB = CD và AD = BC.');
    syncPair(makeEdgeKey('B', 'C'), makeEdgeKey('D', 'A'), 'Hình bình hành đòi hỏi AB = CD và AD = BC.');
  } else if (shape === 'pyramid_quad' && quadBase === 'trapezoid' && trapVariant === 'isosceles') {
    syncPair(makeEdgeKey('A', 'D'), makeEdgeKey('B', 'C'), 'Hình thang cân đòi hỏi hai cạnh bên AD = BC.');
  } else if (shape === 'prism') {
    syncPair(makeEdgeKey('A', 'B'), makeEdgeKey('A1', 'B1'), 'Lăng trụ có hai đáy bằng nhau nên AB = A\'B\'.');
    syncPair(makeEdgeKey('B', 'C'), makeEdgeKey('B1', 'C1'), 'Lăng trụ có hai đáy bằng nhau nên BC = B\'C\'.');
    syncPair(makeEdgeKey('C', 'A'), makeEdgeKey('C1', 'A1'), 'Lăng trụ có hai đáy bằng nhau nên CA = C\'A\'.');
    syncPair(makeEdgeKey('A', 'A1'), makeEdgeKey('B', 'B1'), 'Lăng trụ có các cạnh bên bằng nhau AA\' = BB\' = CC\'.');
    syncPair(makeEdgeKey('A', 'A1'), makeEdgeKey('C', 'C1'), 'Lăng trụ có các cạnh bên bằng nhau AA\' = BB\' = CC\'.');
  } else if (shape === 'cone') {
    syncPair(makeEdgeKey('O', 'A'), makeEdgeKey('O', 'B'), 'Bán kính đáy OA = OB.');
  } else if (shape === 'cylinder') {
    syncPair(makeEdgeKey('O', 'O1'), makeEdgeKey('A', 'A1'), 'Đường cao trục OO\' bằng đường sinh AA\', BB\'.');
    syncPair(makeEdgeKey('O', 'O1'), makeEdgeKey('B', 'B1'), 'Đường cao trục OO\' bằng đường sinh AA\', BB\'.');
  }

  const expandedConstraints: { key: string; p1: string; p2: string; userLen: number }[] = [];
  constraintMap.forEach((userLen, key) => {
    let pair = descMap.get(key);
    if (!pair && key.includes('|')) {
      const [p1, p2] = key.split('|');
      if (p1 && p2) pair = { p1, p2 };
    }
    if (pair && pts[pair.p1] && pts[pair.p2]) {
      expandedConstraints.push({ key, p1: pair.p1, p2: pair.p2, userLen });
    }
  });

  // ---------------------------------------------------
  // SPECIALIZED SOLVERS FOR REVOLUTION & BOX SOLIDS
  // ---------------------------------------------------
  if (shape === 'cone') {
    let r = pts.O && pts.B ? dist3D(pts.O, pts.B) : maxExtent * 0.55;
    let h = pts.S && pts.O ? Math.max(minHeight, pts.S.y - pts.O.y) : maxExtent * 0.85;

    const rUser =
      constraintMap.get(makeEdgeKey('O', 'A')) ??
      constraintMap.get(makeEdgeKey('O', 'B')) ??
      (constraintMap.get(makeEdgeKey('A', 'B')) !== undefined
        ? constraintMap.get(makeEdgeKey('A', 'B'))! / 2
        : undefined);
    const hUser = constraintMap.get(makeEdgeKey('S', 'O'));
    const lUser =
      constraintMap.get(makeEdgeKey('S', 'A')) ?? constraintMap.get(makeEdgeKey('S', 'B'));

    if (rUser !== undefined) r = rUser * scale;
    if (hUser !== undefined) h = hUser * scale;
    if (lUser !== undefined) {
      const lTarget = lUser * scale;
      if (rUser !== undefined && hUser === undefined) {
        if (lTarget > r + 1e-3) {
          h = Math.sqrt(lTarget * lTarget - r * r);
        } else {
          h = minHeight;
          structuralConflictNote = 'Đường sinh của hình nón phải lớn hơn bán kính đáy (l > r).';
        }
      } else if (hUser !== undefined && rUser === undefined) {
        if (lTarget > h + 1e-3) {
          r = Math.sqrt(lTarget * lTarget - h * h);
        } else {
          r = minHeight;
          structuralConflictNote = 'Đường sinh của hình nón phải lớn hơn chiều cao (l > h).';
        }
      } else if (rUser === undefined && hUser === undefined) {
        const curL = Math.hypot(r, h) || 1;
        const factor = lTarget / curL;
        r *= factor;
        h *= factor;
      }
    }

    r = Math.max(minHeight * 0.5, r);
    h = Math.max(minHeight, h);

    pts.O = { x: 0, y: 0, z: 0 };
    pts.A = { x: -r, y: 0, z: 0 };
    pts.B = { x: r, y: 0, z: 0 };
    pts.S = { x: 0, y: h, z: 0 };
  } else if (shape === 'cylinder') {
    let r = pts.O && pts.B ? dist3D(pts.O, pts.B) : maxExtent * 0.52;
    let h = pts.O && pts.O1 ? Math.max(minHeight, pts.O1.y - pts.O.y) : maxExtent * 0.72;

    const rUser =
      constraintMap.get(makeEdgeKey('O', 'A')) ??
      constraintMap.get(makeEdgeKey('O', 'B')) ??
      (constraintMap.get(makeEdgeKey('A', 'B')) !== undefined
        ? constraintMap.get(makeEdgeKey('A', 'B'))! / 2
        : undefined);
    const hUser =
      constraintMap.get(makeEdgeKey('O', 'O1')) ??
      constraintMap.get(makeEdgeKey('A', 'A1')) ??
      constraintMap.get(makeEdgeKey('B', 'B1'));

    if (rUser !== undefined) r = rUser * scale;
    if (hUser !== undefined) h = hUser * scale;

    r = Math.max(minHeight * 0.5, r);
    h = Math.max(minHeight, h);

    pts.O = { x: 0, y: 0, z: 0 };
    pts.O1 = { x: 0, y: h, z: 0 };
    pts.A = { x: -r, y: 0, z: 0 };
    pts.B = { x: r, y: 0, z: 0 };
    pts.A1 = { x: -r, y: h, z: 0 };
    pts.B1 = { x: r, y: h, z: 0 };
  } else if (shape === 'cube') {
    let w = pts.A && pts.B ? Math.max(minHeight, Math.abs(pts.B.x - pts.A.x)) : maxExtent * 0.75;
    let d = pts.A && pts.D ? Math.max(minHeight, Math.abs(pts.A.z - pts.D.z)) : maxExtent * 0.75;
    let h = pts.A && pts.A1 ? Math.max(minHeight, Math.abs(pts.A1.y - pts.A.y)) : maxExtent * 0.75;

    const wUser = constraintMap.get(makeEdgeKey('A', 'B'));
    const dUser = constraintMap.get(makeEdgeKey('B', 'C'));
    const hUser = constraintMap.get(makeEdgeKey('A', 'A1'));
    const acUser = constraintMap.get(makeEdgeKey('A', 'C'));
    const ac1User = constraintMap.get(makeEdgeKey('A', 'C1'));

    if (wUser !== undefined) w = wUser * scale;
    if (dUser !== undefined) d = dUser * scale;
    if (hUser !== undefined) h = hUser * scale;

    // Iteratively solve face diagonal AC and space diagonal AC1 if set
    for (let iter = 0; iter < 80; iter++) {
      if (acUser !== undefined) {
        const targetAC = acUser * scale;
        const curAC = Math.hypot(w, d) || 1;
        const ratio = targetAC / curAC;
        if (wUser === undefined && dUser === undefined) {
          w *= ratio;
          d *= ratio;
        } else if (wUser !== undefined && dUser === undefined && targetAC > w + 1e-3) {
          d = Math.sqrt(targetAC * targetAC - w * w);
        } else if (dUser !== undefined && wUser === undefined && targetAC > d + 1e-3) {
          w = Math.sqrt(targetAC * targetAC - d * d);
        }
      }
      if (ac1User !== undefined) {
        const targetD3 = ac1User * scale;
        const baseDiagSq = w * w + d * d;
        if (hUser === undefined && targetD3 * targetD3 > baseDiagSq + 1e-2) {
          h = Math.sqrt(targetD3 * targetD3 - baseDiagSq);
        } else {
          const curD3 = Math.hypot(w, d, h) || 1;
          const factor = targetD3 / curD3;
          if (wUser === undefined) w *= 1 + (factor - 1) * 0.5;
          if (dUser === undefined) d *= 1 + (factor - 1) * 0.5;
          if (hUser === undefined) h *= 1 + (factor - 1) * 0.5;
        }
      }
    }

    w = Math.max(minHeight * 0.5, w);
    d = Math.max(minHeight * 0.5, d);
    h = Math.max(minHeight, h);

    const hw = w * 0.5;
    const hd = d * 0.5;
    pts.A = { x: -hw, y: 0, z: hd };
    pts.B = { x: hw, y: 0, z: hd };
    pts.C = { x: hw, y: 0, z: -hd };
    pts.D = { x: -hw, y: 0, z: -hd };
    pts.A1 = { x: -hw, y: h, z: hd };
    pts.B1 = { x: hw, y: h, z: hd };
    pts.C1 = { x: hw, y: h, z: -hd };
    pts.D1 = { x: -hw, y: h, z: -hd };
  } else {
    // ---------------------------------------------------
    // ITERATIVE 3D CONSTRAINT SOLVER (PYRAMIDS & PRISM)
    // ---------------------------------------------------
    const baseKeys = new Set(getBaseVertexKeys(shape));
    const iterations = 260;

    for (let iter = 0; iter < iterations; iter++) {
      for (const c of expandedConstraints) {
        const p1 = pts[c.p1];
        const p2 = pts[c.p2];
        if (!p1 || !p2) continue;

        const targetLen = c.userLen * scale;
        let dx = p2.x - p1.x;
        let dy = p2.y - p1.y;
        let dz = p2.z - p1.z;
        let dist = Math.hypot(dx, dy, dz);

        if (dist < 1e-5) {
          dx = 0.1;
          dy = p1.y === 0 && p2.y === 0 ? 0 : 0.1;
          dz = 0.05;
          dist = Math.hypot(dx, dy, dz);
        }

        const corr = (dist - targetLen) / dist;
        const p1Base = baseKeys.has(c.p1);
        const p2Base = baseKeys.has(c.p2);

        let w1 = 0.5;
        let w2 = 0.5;
        if (p1Base && !p2Base) {
          w1 = 0.35;
          w2 = 0.65;
        } else if (!p1Base && p2Base) {
          w1 = 0.65;
          w2 = 0.35;
        }

        p1.x += dx * corr * w1;
        p1.y += dy * corr * w1;
        p1.z += dz * corr * w1;

        p2.x -= dx * corr * w2;
        p2.y -= dy * corr * w2;
        p2.z -= dz * corr * w2;
      }

      // Keep base vertices on y = 0 plane
      baseKeys.forEach((bk) => {
        if (pts[bk]) pts[bk].y = 0;
      });

      // Keep apex above base
      if ((shape === 'pyramid_quad' || shape === 'pyramid_tri') && pts.S) {
        if (pts.S.y < minHeight) {
          pts.S.y = Math.max(minHeight, Math.abs(pts.S.y));
        }
      }

      // Enforce shape-specific planar invariants
      if (shape === 'pyramid_quad') {
        const { A, B, C, D } = pts;
        if (A && B && C && D) {
          if (quadBase === 'parallelogram') {
            const ex = B.x + D.x - A.x - C.x;
            const ez = B.z + D.z - A.z - C.z;
            C.x += 0.5 * ex;
            C.z += 0.5 * ez;
            B.x -= 0.2 * ex;
            B.z -= 0.2 * ez;
            D.x -= 0.2 * ex;
            D.z -= 0.2 * ez;
            A.x += 0.1 * ex;
            A.z += 0.1 * ez;
          } else if (quadBase === 'trapezoid') {
            const zFront = (A.z + B.z) * 0.5;
            const zBack = (C.z + D.z) * 0.5;
            const minDepth = minHeight * 0.35;
            if (zFront - zBack < minDepth) {
              const midZ = (zFront + zBack) * 0.5;
              A.z = midZ + minDepth * 0.5;
              B.z = midZ + minDepth * 0.5;
              C.z = midZ - minDepth * 0.5;
              D.z = midZ - minDepth * 0.5;
            } else {
              A.z = zFront;
              B.z = zFront;
              C.z = zBack;
              D.z = zBack;
            }

            if (B.x < A.x + minHeight * 0.3) {
              const mid = (A.x + B.x) * 0.5;
              A.x = mid - minHeight * 0.15;
              B.x = mid + minHeight * 0.15;
            }
            if (C.x < D.x + minHeight * 0.25) {
              const mid = (C.x + D.x) * 0.5;
              D.x = mid - minHeight * 0.125;
              C.x = mid + minHeight * 0.125;
            }

            if (trapVariant === 'right') {
              const xLeft = (A.x + D.x) * 0.5;
              A.x = xLeft;
              D.x = xLeft;
            } else if (trapVariant === 'isosceles') {
              const xMid = (A.x + B.x + C.x + D.x) * 0.25;
              const hAB = Math.max(minHeight * 0.2, (B.x - A.x) * 0.5);
              const hCD = Math.max(minHeight * 0.15, (C.x - D.x) * 0.5);
              A.x = xMid - hAB;
              B.x = xMid + hAB;
              D.x = xMid - hCD;
              C.x = xMid + hCD;
            }
          }
        }
      } else if (shape === 'prism') {
        const { A, B, C, A1, B1, C1 } = pts;
        if (A && B && C && A1 && B1 && C1) {
          const vx = (A1.x - A.x + (B1.x - B.x) + (C1.x - C.x)) / 3;
          const vy = Math.max(minHeight, (A1.y - A.y + (B1.y - B.y) + (C1.y - C.y)) / 3);
          const vz = (A1.z - A.z + (B1.z - B.z) + (C1.z - C.z)) / 3;
          A1.x = A.x + vx;
          A1.y = A.y + vy;
          A1.z = A.z + vz;
          B1.x = B.x + vx;
          B1.y = B.y + vy;
          B1.z = B.z + vz;
          C1.x = C.x + vx;
          C1.y = C.y + vy;
          C1.z = C.z + vz;
        }
      }
    }

    // Final exact parallelogram snap
    if (shape === 'pyramid_quad' && quadBase === 'parallelogram' && pts.A && pts.B && pts.C && pts.D) {
      pts.C = {
        x: pts.B.x + pts.D.x - pts.A.x,
        y: 0,
        z: pts.B.z + pts.D.z - pts.A.z,
      };
    }
  }

  // Re-center horizontally on base centroid
  const baseKeysList = getBaseVertexKeys(shape).filter((k) => Boolean(pts[k]));
  if (baseKeysList.length > 0) {
    let cx = 0;
    let cz = 0;
    baseKeysList.forEach((k) => {
      cx += pts[k].x;
      cz += pts[k].z;
    });
    cx /= baseKeysList.length;
    cz /= baseKeysList.length;
    Object.keys(pts).forEach((k) => {
      pts[k].x -= cx;
      pts[k].z -= cz;
    });
  }

  // Uniform viewport auto-fit while preserving exact ratios and updating scale
  let maxRadius = 0;
  Object.values(pts).forEach((v) => {
    const r = Math.hypot(v.x, v.y * 0.72, v.z);
    if (r > maxRadius) maxRadius = r;
  });

  if (maxRadius > 1e-4) {
    let fitFactor = 1;
    if (maxRadius > maxExtent) {
      fitFactor = (maxExtent * 0.94) / maxRadius;
    } else if (maxRadius < minExtent) {
      fitFactor = (minExtent * 1.1) / maxRadius;
    }

    if (Math.abs(fitFactor - 1) > 0.01) {
      Object.keys(pts).forEach((k) => {
        pts[k].x *= fitFactor;
        pts[k].y *= fitFactor;
        pts[k].z *= fitFactor;
      });
      scale *= fitFactor;
    }
  }

  // Compute achieved unit lengths and relative error
  const achievedUnitLengths: Record<string, number> = {};
  descriptors.forEach((d) => {
    if (pts[d.p1] && pts[d.p2]) {
      achievedUnitLengths[d.key] = dist3D(pts[d.p1], pts[d.p2]) / scale;
    }
  });
  customEdges.forEach((ce) => {
    const k = makeEdgeKey(ce.p1, ce.p2);
    if (pts[ce.p1] && pts[ce.p2]) {
      achievedUnitLengths[k] = dist3D(pts[ce.p1], pts[ce.p2]) / scale;
    }
  });

  let maxRelError = 0;
  expandedConstraints.forEach((c) => {
    if (pts[c.p1] && pts[c.p2]) {
      const actualUnit = dist3D(pts[c.p1], pts[c.p2]) / scale;
      const relErr = Math.abs(actualUnit - c.userLen) / Math.max(c.userLen, 1e-4);
      if (relErr > maxRelError) maxRelError = relErr;
    }
  });

  let warning: string | null = structuralConflictNote;
  if (!warning && maxRelError > 0.045) {
    warning =
      'Bộ độ dài vừa nhập có phần chưa thỏa mãn hoàn toàn điều kiện hình học (ví dụ bất đẳng thức tam giác hoặc ràng buộc mặt phẳng), các đỉnh đã được căn chỉnh về vị trí gần đúng nhất.';
  }

  return {
    verts: pts,
    scale,
    maxRelError,
    warning,
    achievedUnitLengths,
  };
}

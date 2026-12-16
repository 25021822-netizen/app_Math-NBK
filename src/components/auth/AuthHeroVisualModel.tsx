import React, { useEffect, useRef } from 'react';

interface Point3D {
  x: number;
  y: number;
  z: number;
}

const PHI = (1 + Math.sqrt(5)) / 2;

const ICOSAHEDRON_VERTICES: Point3D[] = [
  { x: -1, y: PHI, z: 0 },
  { x: 1, y: PHI, z: 0 },
  { x: -1, y: -PHI, z: 0 },
  { x: 1, y: -PHI, z: 0 },
  { x: 0, y: -1, z: PHI },
  { x: 0, y: 1, z: PHI },
  { x: 0, y: -1, z: -PHI },
  { x: 0, y: 1, z: -PHI },
  { x: PHI, y: 0, z: -1 },
  { x: PHI, y: 0, z: 1 },
  { x: -PHI, y: 0, z: -1 },
  { x: -PHI, y: 0, z: 1 },
].map((v) => {
  const len = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / len, y: v.y / len, z: v.z / len };
});

const ICOSAHEDRON_EDGES: [number, number][] = (() => {
  const edges: [number, number][] = [];
  for (let i = 0; i < ICOSAHEDRON_VERTICES.length; i++) {
    for (let j = i + 1; j < ICOSAHEDRON_VERTICES.length; j++) {
      const a = ICOSAHEDRON_VERTICES[i];
      const b = ICOSAHEDRON_VERTICES[j];
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1.15) {
        edges.push([i, j]);
      }
    }
  }
  return edges;
})();

const OCTAHEDRON_VERTICES: Point3D[] = [
  { x: 0.62, y: 0, z: 0 },
  { x: -0.62, y: 0, z: 0 },
  { x: 0, y: 0.62, z: 0 },
  { x: 0, y: -0.62, z: 0 },
  { x: 0, y: 0, z: 0.62 },
  { x: 0, y: 0, z: -0.62 },
];

const OCTAHEDRON_EDGES: [number, number][] = [
  [0, 2], [0, 3], [0, 4], [0, 5],
  [1, 2], [1, 3], [1, 4], [1, 5],
  [2, 4], [4, 3], [3, 5], [5, 2],
];

const STEM_FLOATING_GLYPHS = [
  { symbol: 'π', x: 0.1, y: 0.22, speed: 0.9, amp: 16, size: 24 },
  { symbol: '∫', x: 0.29, y: 0.81, speed: 0.72, amp: 18, size: 26 },
  { symbol: '∑', x: 0.49, y: 0.15, speed: 0.82, amp: 14, size: 22 },
  { symbol: 'Δ', x: 0.88, y: 0.23, speed: 0.88, amp: 16, size: 22 },
  { symbol: 'ω', x: 0.78, y: 0.84, speed: 0.76, amp: 15, size: 22 },
  { symbol: 'λ', x: 0.58, y: 0.36, speed: 0.68, amp: 13, size: 20 },
  { symbol: 'φ', x: 0.16, y: 0.54, speed: 0.84, amp: 14, size: 20 },
];

const rotate3D = (p: Point3D, ax: number, ay: number): Point3D => {
  const cosY = Math.cos(ay);
  const sinY = Math.sin(ay);
  const x1 = p.x * cosY + p.z * sinY;
  const z1 = -p.x * sinY + p.z * cosY;

  const cosX = Math.cos(ax);
  const sinX = Math.sin(ax);
  const y2 = p.y * cosX - z1 * sinX;
  const z2 = p.y * sinX + z1 * cosX;

  return { x: x1, y: y2, z: z2 };
};

const projectPoint = (p: Point3D, cx: number, cy: number, scale: number) => {
  const cameraDist = 3.2;
  const perspective = cameraDist / (cameraDist - p.z);
  return {
    x: cx + p.x * scale * perspective,
    y: cy + p.y * scale * perspective,
    z: p.z,
    scale: perspective,
  };
};

export const AuthHeroVisualModel: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const speedScale = prefersReducedMotion ? 0.35 : 1;

    let rafId = 0;
    let time = 0;
    let lastTimestamp = performance.now();
    let pointerX = 0;
    let pointerY = 0;
    let smoothPointerX = 0;
    let smoothPointerY = 0;

    const handlePointerMove = (e: PointerEvent) => {
      if (window.innerWidth <= 0 || window.innerHeight <= 0) return;
      pointerX = (e.clientX / window.innerWidth - 0.5) * 2;
      pointerY = (e.clientY / window.innerHeight - 0.5) * 2;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.floor((rect.width || window.innerWidth) * dpr));
      const targetH = Math.max(1, Math.floor((rect.height || window.innerHeight) * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      return dpr;
    };

    const drawBackdrop = () => {
      const dpr = syncCanvasSize();
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Smooth pointer parallax easing
      smoothPointerX += (pointerX - smoothPointerX) * 0.05;
      smoothPointerY += (pointerY - smoothPointerY) * 0.05;

      // 1. Subtle animated coordinate grid
      const gridSize = 48 * dpr;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      const offsetX = ((time * 10 + smoothPointerX * 16) * dpr) % gridSize;
      const offsetY = ((time * 6 + smoothPointerY * 16) * dpr) % gridSize;
      for (let x = offsetX; x < w; x += gridSize) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = offsetY; y < h; y += gridSize) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      // 2. Flowing multi-layer harmonic waves across backdrop
      const waveConfigs = [
        { yRatio: 0.72, amp: 28, freq: 0.0032, speed: 1.45, color: 'rgba(34, 211, 238, 0.24)', width: 1.8 },
        { yRatio: 0.76, amp: 20, freq: 0.0045, speed: -1.1, color: 'rgba(129, 140, 248, 0.20)', width: 1.5 },
        { yRatio: 0.81, amp: 15, freq: 0.0028, speed: 0.85, color: 'rgba(52, 211, 153, 0.17)', width: 1.3 },
      ];
      waveConfigs.forEach((wc) => {
        ctx.beginPath();
        const baseY = h * wc.yRatio + smoothPointerY * 12 * dpr;
        for (let x = 0; x <= w; x += 6 * dpr) {
          const y =
            baseY +
            Math.sin((x / dpr) * wc.freq + time * wc.speed) * wc.amp * dpr +
            Math.cos((x / dpr) * wc.freq * 0.5 - time * 0.7) * (wc.amp * 0.35) * dpr;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = wc.color;
        ctx.lineWidth = wc.width * dpr;
        ctx.stroke();
      });

      // 3. Large visibly rotating 3D Icosahedron + Counter-rotating Octahedron + Oxyz ring
      const polyCx = w * 0.28 + smoothPointerX * 20 * dpr;
      const polyCy = h * 0.48 + smoothPointerY * 20 * dpr;
      const polyScale = Math.min(w, h) * 0.25;
      const ax = 0.42 + time * 0.42 + smoothPointerY * 0.28;
      const ay = -0.5 + time * 0.68 + smoothPointerX * 0.32;

      // Rotating equatorial locus ring
      ctx.beginPath();
      const ringSteps = 60;
      for (let i = 0; i <= ringSteps; i++) {
        const angle = (i / ringSteps) * Math.PI * 2;
        const rp = projectPoint(rotate3D({ x: Math.cos(angle) * 1.18, y: 0, z: Math.sin(angle) * 1.18 }, ax, ay), polyCx, polyCy, polyScale);
        if (i === 0) ctx.moveTo(rp.x, rp.y);
        else ctx.lineTo(rp.x, rp.y);
      }
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
      ctx.lineWidth = 1.4 * dpr;
      ctx.stroke();

      // Outer Icosahedron
      const projOuter = ICOSAHEDRON_VERTICES.map((v) => projectPoint(rotate3D(v, ax, ay), polyCx, polyCy, polyScale));
      ICOSAHEDRON_EDGES.forEach(([i, j]) => {
        const a = projOuter[i];
        const b = projOuter[j];
        const depthAlpha = Math.max(0.16, Math.min(0.48, ((a.z + b.z) * 0.5 + 1.2) * 0.22));
        ctx.strokeStyle = `rgba(34, 211, 238, ${depthAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.6 * dpr;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      });

      projOuter.forEach((v) => {
        const alpha = Math.max(0.22, Math.min(0.65, (v.z + 1.2) * 0.28));
        ctx.fillStyle = `rgba(186, 230, 253, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(v.x, v.y, 2.8 * dpr, 0, Math.PI * 2);
        ctx.fill();
      });

      // Counter-rotating inner octahedron
      const projInner = OCTAHEDRON_VERTICES.map((v) =>
        projectPoint(rotate3D(v, -ax * 1.35, -ay * 1.25), polyCx, polyCy, polyScale)
      );
      OCTAHEDRON_EDGES.forEach(([i, j]) => {
        const a = projInner[i];
        const b = projInner[j];
        ctx.strokeStyle = 'rgba(129, 140, 248, 0.34)';
        ctx.lineWidth = 1.4 * dpr;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      });

      // 4. Secondary spinning 3D Atomic Orbital System on the upper-right backdrop
      const atomCx = w * 0.8 + smoothPointerX * -16 * dpr;
      const atomCy = h * 0.3 + smoothPointerY * -16 * dpr;
      const atomScale = Math.min(w, h) * 0.16;
      const shells = [
        { sx: 0.45, sy: 0.2, speed: 1.65, color: 'rgba(52, 211, 153, 0.34)', dot: 'rgba(110, 231, 183, 0.8)' },
        { sx: -0.78, sy: 0.58, speed: -1.35, color: 'rgba(56, 189, 248, 0.32)', dot: 'rgba(125, 211, 252, 0.8)' },
        { sx: 0.96, sy: -0.5, speed: 1.2, color: 'rgba(167, 139, 250, 0.32)', dot: 'rgba(216, 180, 254, 0.8)' },
      ];

      shells.forEach((sh, idx) => {
        ctx.beginPath();
        const steps = 56;
        for (let i = 0; i <= steps; i++) {
          const theta = (i / steps) * Math.PI * 2;
          const base: Point3D = {
            x: Math.cos(theta) * 1.15,
            y: Math.sin(theta) * 0.55,
            z: Math.sin(theta) * 0.85,
          };
          const p = projectPoint(rotate3D(base, sh.sx + time * 0.32, sh.sy + time * 0.38), atomCx, atomCy, atomScale);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = sh.color;
        ctx.lineWidth = 1.45 * dpr;
        ctx.stroke();

        // Orbiting electron with smooth motion trail
        const theta = time * sh.speed + idx * 2.1;
        const ep = projectPoint(
          rotate3D(
            { x: Math.cos(theta) * 1.15, y: Math.sin(theta) * 0.55, z: Math.sin(theta) * 0.85 },
            sh.sx + time * 0.32,
            sh.sy + time * 0.38
          ),
          atomCx,
          atomCy,
          atomScale
        );

        ctx.beginPath();
        for (let tStep = 0; tStep <= 10; tStep++) {
          const tt = theta - tStep * 0.06 * Math.sign(sh.speed);
          const tp = projectPoint(
            rotate3D(
              { x: Math.cos(tt) * 1.15, y: Math.sin(tt) * 0.55, z: Math.sin(tt) * 0.85 },
              sh.sx + time * 0.32,
              sh.sy + time * 0.38
            ),
            atomCx,
            atomCy,
            atomScale
          );
          if (tStep === 0) ctx.moveTo(tp.x, tp.y);
          else ctx.lineTo(tp.x, tp.y);
        }
        ctx.strokeStyle = sh.dot;
        ctx.lineWidth = 2.2 * dpr;
        ctx.stroke();

        ctx.fillStyle = sh.dot;
        ctx.beginPath();
        ctx.arc(ep.x, ep.y, 3.8 * dpr, 0, Math.PI * 2);
        ctx.fill();
      });

      // Soft nucleus pulse-free glow
      ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.beginPath();
      ctx.arc(atomCx, atomCy, 5 * dpr, 0, Math.PI * 2);
      ctx.fill();

      // 5. Gently floating STEM symbols
      STEM_FLOATING_GLYPHS.forEach((g, idx) => {
        const gx = w * g.x + smoothPointerX * (10 + idx * 2) * dpr;
        const gy = h * g.y + Math.sin(time * g.speed + idx) * g.amp * dpr;
        ctx.fillStyle = 'rgba(186, 230, 253, 0.16)';
        ctx.font = `700 ${Math.round(g.size * dpr)}px "Plus Jakarta Sans", serif`;
        ctx.fillText(g.symbol, gx, gy);
      });
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      time += dt * speedScale;
      drawBackdrop();
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none z-0"
    />
  );
};

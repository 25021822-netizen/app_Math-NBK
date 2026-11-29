import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

interface ConfettiCelebrationProps {
  active: boolean;
  onComplete?: () => void;
}

interface Particle {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  decay: number;
  gravity: number;
  drag: number;
  rotation: number;
  rotationSpeed: number;
  shape: 'rect' | 'circle' | 'ribbon' | 'spark';
  wobble: number;
  wobbleSpeed: number;
}

const CONFETTI_COLORS = [
  '#2563EB', // blue
  '#F59E0B', // amber
  '#10B981', // emerald
  '#EC4899', // pink
  '#7C3AED', // violet
  '#06B6D4', // cyan
  '#EF4444', // red
  '#FACC15', // gold
];

export const ConfettiCelebration: React.FC<ConfettiCelebrationProps> = ({ active, onComplete }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles: Particle[] = [];

    const spawnCannon = (originX: number, originY: number, baseAngleDeg: number, spreadDeg: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const angle = ((baseAngleDeg + (Math.random() - 0.5) * spreadDeg) * Math.PI) / 180;
        const speed = 8 + Math.random() * 12;
        particles.push({
          x: originX,
          y: originY,
          prevX: originX,
          prevY: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 6.5 + Math.random() * 6,
          color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
          alpha: 1,
          decay: 0.0055 + Math.random() * 0.0045,
          gravity: 0.21,
          drag: 0.985,
          rotation: Math.random() * Math.PI * 2,
          rotationSpeed: (Math.random() - 0.5) * 0.25,
          shape: i % 5 === 0 ? 'circle' : i % 2 === 0 ? 'ribbon' : 'rect',
          wobble: Math.random() * 10,
          wobbleSpeed: 0.08 + Math.random() * 0.08,
        });
      }
    };

    const spawnFireworkBurst = (cx: number, cy: number, count: number, ringPalette?: string[]) => {
      const palette = ringPalette || CONFETTI_COLORS;
      const primaryColor = palette[Math.floor(Math.random() * palette.length)];
      const secondaryColor = palette[Math.floor(Math.random() * palette.length)];

      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.16;
        const speed = 2.8 + Math.random() * 7.8;
        const isSpark = i % 3 !== 0;
        particles.push({
          x: cx,
          y: cy,
          prevX: cx,
          prevY: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: isSpark ? 3.5 + Math.random() * 3.5 : 5 + Math.random() * 4.5,
          color: i % 2 === 0 ? primaryColor : secondaryColor,
          alpha: 1,
          decay: 0.0095 + Math.random() * 0.0055,
          gravity: 0.11,
          drag: 0.968,
          rotation: Math.random() * Math.PI * 2,
          rotationSpeed: (Math.random() - 0.5) * 0.22,
          shape: isSpark ? 'spark' : 'circle',
          wobble: Math.random() * 10,
          wobbleSpeed: 0.1,
        });
      }
    };

    const w = window.innerWidth;
    const h = window.innerHeight;

    // Wave 1: Twin side cannons + main center sky firework
    spawnCannon(w * 0.08, h * 0.9, -58, 36, 65);
    spawnCannon(w * 0.92, h * 0.9, -122, 36, 65);
    spawnFireworkBurst(w * 0.5, h * 0.26, 64, ['#FACC15', '#EF4444', '#F97316']);

    // Wave 2: Left & right upper aerial bursts
    const t1 = window.setTimeout(() => {
      const curW = window.innerWidth;
      const curH = window.innerHeight;
      spawnFireworkBurst(curW * 0.24, curH * 0.22, 54, ['#2563EB', '#06B6D4', '#EC4899']);
      spawnFireworkBurst(curW * 0.76, curH * 0.22, 54, ['#10B981', '#FACC15', '#7C3AED']);
    }, 360);

    // Wave 3: Center top shower + encore aerial burst
    const t2 = window.setTimeout(() => {
      const curW = window.innerWidth;
      const curH = window.innerHeight;
      spawnCannon(curW * 0.5, 0, 90, 125, 55);
      spawnFireworkBurst(curW * 0.38, curH * 0.34, 48, ['#EC4899', '#F59E0B', '#FFFFFF']);
      spawnFireworkBurst(curW * 0.62, curH * 0.32, 48, ['#7C3AED', '#06B6D4', '#FACC15']);
    }, 820);

    // Wave 4: Finale sparkle burst
    const t3 = window.setTimeout(() => {
      const curW = window.innerWidth;
      const curH = window.innerHeight;
      spawnFireworkBurst(curW * 0.5, curH * 0.2, 56);
    }, 1350);

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.prevX = p.x;
        p.prevY = p.y;
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.rotationSpeed;
        p.wobble += p.wobbleSpeed;
        p.alpha -= p.decay;

        if (p.alpha <= 0 || p.y > window.innerHeight + 50) {
          particles.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);

        if (p.shape === 'spark') {
          // Glowing firework spark trail
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(2, p.size * 0.52);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.prevX, p.prevY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();

          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.28, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.translate(p.x + Math.sin(p.wobble) * 2, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;

          if (p.shape === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
            ctx.fill();
          } else if (p.shape === 'ribbon') {
            ctx.fillRect(-p.size * 0.65, -p.size * 0.24, p.size * 1.3, p.size * 0.48);
          } else {
            ctx.fillRect(-p.size * 0.48, -p.size * 0.48, p.size * 0.96, p.size * 0.96);
          }
        }
        ctx.restore();
      }

      if (particles.length > 0 && now - startTime < 5200) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        onCompleteRef.current?.();
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [active]);

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-[9999]"
    />,
    document.body
  );
};

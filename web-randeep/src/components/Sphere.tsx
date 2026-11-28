import { useEffect, useRef } from 'react';
import { level } from '../conduit/voice';

const N = 640;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

// Fibonacci lattice. Every 34th point lies on one spiral, so a few residues give lit strands.
const POINTS = Array.from({ length: N }, (_, i) => {
  const y = 1 - (i / (N - 1)) * 2;
  const r = Math.sqrt(1 - y * y);
  const t = GOLDEN * i;
  return { x: Math.cos(t) * r, y, z: Math.sin(t) * r, strand: i % 34 === 5 || i % 34 === 22 };
});

function cssVar(el: Element, name: string) {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

/**
 * Conduit's presence: a dot sphere that turns slowly, breathes, swells with your voice,
 * and flashes its strands when a task is handed out.
 */
export function Sphere({ listening, flash }: { listening: boolean; flash: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({ listening, flashAt: 0 });
  state.current.listening = listening;

  useEffect(() => {
    if (flash) state.current.flashAt = performance.now();
  }, [flash]);

  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext('2d')!;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    let size = 0;
    let ink = '#1f1c17';
    let accent = '#6f9a10';
    let swell = 0;

    const readColors = () => {
      ink = cssVar(c, '--ink') || ink;
      accent = cssVar(c, '--accent-line') || cssVar(c, '--accent') || accent;
    };
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size = c.clientWidth;
      c.width = size * dpr;
      c.height = size * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      readColors();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    const mo = new MutationObserver(readColors);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    resize();

    const draw = (now: number) => {
      const t = reduced.matches ? 0 : now / 1000;
      const speaking = 'speechSynthesis' in window && window.speechSynthesis.speaking;
      const voice = state.current.listening ? level.current : speaking ? 0.25 + 0.2 * Math.sin(t * 9) ** 2 : 0;
      swell += (voice - swell) * 0.12;
      const since = (now - state.current.flashAt) / 1000;
      const flashAmt = state.current.flashAt && since < 1.2 ? 1 - since / 1.2 : 0;

      const breathe = reduced.matches ? 1 : 1 + 0.025 * Math.sin(t * 1.1);
      const R = size * 0.38 * breathe * (1 + swell * 0.18);
      const cx = size / 2;
      const cy = size / 2;
      const rotY = t * 0.18;
      const rotX = 0.38;
      const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX), sinX = Math.sin(rotX);

      ctx.clearRect(0, 0, size, size);
      for (let i = 0; i < N; i++) {
        const p = POINTS[i];
        const wobble = swell ? 1 + swell * 0.12 * Math.sin(i * 1.7 + t * 6) : 1;
        let x = p.x * cosY - p.z * sinY;
        let z = p.x * sinY + p.z * cosY;
        const y = p.y * cosX - z * sinX;
        z = p.y * sinX + z * cosX;
        x *= wobble;
        const depth = (z + 1) / 2; // 0 back, 1 front
        const persp = 1 / (1.9 - z * 0.45);
        const px = cx + x * R * persp * 1.35;
        const py = cy + y * wobble * R * persp * 1.35;
        const lit = p.strand;
        const r = (lit ? 1.7 : 1.15) * (0.55 + depth * 0.75) * (1 + swell * 0.35);
        ctx.globalAlpha = lit ? Math.min(1, 0.35 + depth * 0.65 + flashAmt * 0.4) : 0.1 + depth * 0.5;
        ctx.fillStyle = lit ? accent : ink;
        ctx.beginPath();
        ctx.arc(px, py, r + (lit ? flashAmt * 1.2 : 0), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!reduced.matches || flashAmt || state.current.listening) raf = requestAnimationFrame(draw);
      else raf = window.setTimeout(() => (raf = requestAnimationFrame(draw)), 250) as unknown as number;
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(raf);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  return <canvas ref={canvas} className="sphere" aria-hidden="true" />;
}

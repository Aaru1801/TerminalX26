import { useEffect, useRef } from "react";

/** A slowly turning sphere of dots. Spins faster and glows rose while listening or working. */
export function Orb({ size = 110, active = false }: { size?: number; active?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const N = 360;
    const pts = Array.from({ length: N }, (_, i) => {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = i * Math.PI * (3 - Math.sqrt(5));
      return { x: Math.cos(th) * r, y, z: Math.sin(th) * r, hot: Math.random() < 0.14 };
    });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let angle = 0;
    let speed = 0.004;
    let heat = 0;
    let raf = 0;

    const draw = () => {
      const target = activeRef.current ? 0.018 : 0.004;
      speed += (target - speed) * 0.05;
      heat += ((activeRef.current ? 1 : 0) - heat) * 0.05;
      if (!reduce) angle += speed;
      const R = size * 0.44;
      const c = size / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      ctx.clearRect(0, 0, size, size);
      for (const p of pts) {
        const x = p.x * cos - p.z * sin;
        const z = p.x * sin + p.z * cos;
        const y = p.y * Math.cos(0.35) - z * Math.sin(0.35);
        const zz = p.y * Math.sin(0.35) + z * Math.cos(0.35);
        const depth = (zz + 1) / 2; // 0 back, 1 front
        const hot = p.hot && heat > 0.02;
        const r = (hot ? 1.5 + heat * 0.9 : 0.7) + depth * 0.9;
        ctx.beginPath();
        ctx.arc(c + x * R, c + y * R, r, 0, Math.PI * 2);
        ctx.fillStyle = hot ? `rgba(228,187,151,${0.35 + depth * 0.6 * heat})` : `rgba(237,237,238,${0.12 + depth * 0.6})`;
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden="true" />;
}

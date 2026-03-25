import { useEffect, useRef } from "react";

/**
 * Ant-shaped constellation on canvas — same as antatlas-navigator Hero.
 * Stars connected by faint lines, multi-frequency twinkling.
 */

const ANT_STARS: { x: number; y: number; r: number; bright?: boolean }[] = [
  { x: 0.5, y: 0.12, r: 2.5, bright: true },
  { x: 0.44, y: 0.16, r: 1.8 },
  { x: 0.56, y: 0.16, r: 1.8 },
  { x: 0.5, y: 0.2, r: 2.0 },
  { x: 0.38, y: 0.04, r: 2.2, bright: true },
  { x: 0.43, y: 0.1, r: 1.5 },
  { x: 0.62, y: 0.04, r: 2.2, bright: true },
  { x: 0.57, y: 0.1, r: 1.5 },
  { x: 0.46, y: 0.14, r: 1.4 },
  { x: 0.54, y: 0.14, r: 1.4 },
  { x: 0.5, y: 0.3, r: 2.8, bright: true },
  { x: 0.45, y: 0.27, r: 1.6 },
  { x: 0.55, y: 0.27, r: 1.6 },
  { x: 0.45, y: 0.33, r: 1.6 },
  { x: 0.55, y: 0.33, r: 1.6 },
  { x: 0.5, y: 0.42, r: 1.8 },
  { x: 0.5, y: 0.55, r: 3.0, bright: true },
  { x: 0.44, y: 0.5, r: 1.8 },
  { x: 0.56, y: 0.5, r: 1.8 },
  { x: 0.44, y: 0.6, r: 1.8 },
  { x: 0.56, y: 0.6, r: 1.8 },
  { x: 0.5, y: 0.65, r: 2.0 },
  { x: 0.34, y: 0.24, r: 1.5 },
  { x: 0.26, y: 0.2, r: 1.8, bright: true },
  { x: 0.34, y: 0.32, r: 1.5 },
  { x: 0.24, y: 0.34, r: 1.8, bright: true },
  { x: 0.36, y: 0.4, r: 1.5 },
  { x: 0.26, y: 0.46, r: 1.8, bright: true },
  { x: 0.66, y: 0.24, r: 1.5 },
  { x: 0.74, y: 0.2, r: 1.8, bright: true },
  { x: 0.66, y: 0.32, r: 1.5 },
  { x: 0.76, y: 0.34, r: 1.8, bright: true },
  { x: 0.64, y: 0.4, r: 1.5 },
  { x: 0.74, y: 0.46, r: 1.8, bright: true },
];

const ANT_LINES: [number, number][] = [
  [4, 5],
  [5, 1],
  [6, 7],
  [7, 2],
  [1, 0],
  [0, 2],
  [1, 3],
  [2, 3],
  [3, 10],
  [11, 10],
  [10, 12],
  [11, 13],
  [12, 14],
  [13, 10],
  [14, 10],
  [10, 15],
  [13, 15],
  [14, 15],
  [15, 16],
  [17, 16],
  [16, 18],
  [17, 19],
  [18, 20],
  [19, 21],
  [20, 21],
  [19, 16],
  [20, 16],
  [11, 22],
  [22, 23],
  [13, 24],
  [24, 25],
  [15, 26],
  [26, 27],
  [12, 28],
  [28, 29],
  [14, 30],
  [30, 31],
  [15, 32],
  [32, 33],
];

export default function AntConstellation() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      if (rect) {
        canvas.width = rect.width;
        canvas.height = rect.height;
      }
    };
    resize();

    const phases = ANT_STARS.map(() => Math.random() * Math.PI * 2);
    const speeds = ANT_STARS.map(() => Math.random() * 0.6 + 0.2);
    const phases2 = ANT_STARS.map(() => Math.random() * Math.PI * 2);
    const speeds2 = ANT_STARS.map(() => Math.random() * 1.2 + 0.4);
    const phases3 = ANT_STARS.map(() => Math.random() * Math.PI * 2);
    const speeds3 = ANT_STARS.map(() => Math.random() * 2.5 + 0.8);
    const pulsePhases = ANT_STARS.map(() => Math.random() * Math.PI * 2);
    const pulseSpeeds = ANT_STARS.map(() => Math.random() * 0.12 + 0.04);

    let frame: number;
    const draw = (t: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const w = canvas.width;
      const h = canvas.height;
      const scale = Math.min(w, h) * 1.8;
      const cx = w * 0.67;
      const cy = h / 2 + scale * 0.02;

      const angle = -0.42;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const skewY = 0.92;

      const pts = ANT_STARS.map((s) => {
        const lx = (s.x - 0.5) * scale;
        const ly = (s.y - 0.35) * scale * skewY;
        return {
          x: cx + lx * cosA - ly * sinA,
          y: cy + lx * sinA + ly * cosA,
        };
      });

      for (const [a, b] of ANT_LINES) {
        const twA = Math.sin(t * 0.001 * speeds[a] + phases[a]) * 0.25 + 0.75;
        const twB = Math.sin(t * 0.001 * speeds[b] + phases[b]) * 0.25 + 0.75;
        const alpha = Math.min(twA, twB) * 0.2;
        ctx.beginPath();
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
        ctx.strokeStyle = `hsla(16, 85%, 56%, ${alpha})`;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }

      ANT_STARS.forEach((s, i) => {
        const tt = t * 0.001;
        const wave1 = Math.sin(tt * speeds[i] + phases[i]);
        const wave2 = Math.sin(tt * speeds2[i] + phases2[i]) * 0.5;
        const wave3 = Math.sin(tt * speeds3[i] + phases3[i]) * 0.25;
        const flicker = (wave1 + wave2 + wave3) / 1.75;
        const twinkle = flicker * 0.4 + 0.6;

        const baseAlpha = s.bright ? 0.95 : 0.5;
        const alpha = baseAlpha * twinkle;
        const r = s.r * (s.bright ? 1.1 : 0.9);

        if (s.bright) {
          const breath = Math.sin(tt * pulseSpeeds[i] + pulsePhases[i]);
          const breathScale = 1 + breath * 0.4;
          const breathAlpha = alpha * (0.65 + breath * 0.35);

          const haloR = r * 10 * breathScale;
          const halo = ctx.createRadialGradient(pts[i].x, pts[i].y, 0, pts[i].x, pts[i].y, haloR);
          halo.addColorStop(0, `hsla(16, 85%, 70%, ${breathAlpha * 0.25})`);
          halo.addColorStop(0.3, `hsla(16, 85%, 56%, ${breathAlpha * 0.08})`);
          halo.addColorStop(1, `hsla(16, 85%, 56%, 0)`);
          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, haloR, 0, Math.PI * 2);
          ctx.fillStyle = halo;
          ctx.fill();

          const spikeLen = r * 7 * breathScale;
          ctx.save();
          ctx.globalAlpha = breathAlpha * 0.35;
          ctx.lineWidth = 0.8;
          for (let a = 0; a < 4; a++) {
            const ang = (a * Math.PI) / 2 + 0.4;
            const ex = pts[i].x + Math.cos(ang) * spikeLen;
            const ey = pts[i].y + Math.sin(ang) * spikeLen;
            const spikeGrad = ctx.createLinearGradient(pts[i].x, pts[i].y, ex, ey);
            spikeGrad.addColorStop(0, "hsla(16, 80%, 80%, 1)");
            spikeGrad.addColorStop(1, "hsla(16, 85%, 56%, 0)");
            ctx.beginPath();
            ctx.moveTo(pts[i].x, pts[i].y);
            ctx.lineTo(ex, ey);
            ctx.strokeStyle = spikeGrad;
            ctx.stroke();
          }
          ctx.restore();

          const grad = ctx.createRadialGradient(pts[i].x, pts[i].y, 0, pts[i].x, pts[i].y, r * 4);
          grad.addColorStop(0, `hsla(20, 80%, 90%, ${breathAlpha * 0.8})`);
          grad.addColorStop(0.4, `hsla(16, 85%, 65%, ${breathAlpha * 0.3})`);
          grad.addColorStop(1, `hsla(16, 85%, 56%, 0)`);
          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, r * 4, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, r * 1.0, 0, Math.PI * 2);
          ctx.fillStyle = `hsla(20, 60%, 92%, ${breathAlpha})`;
          ctx.fill();
        } else {
          const grad = ctx.createRadialGradient(pts[i].x, pts[i].y, 0, pts[i].x, pts[i].y, r * 4);
          grad.addColorStop(0, `hsla(16, 85%, 65%, ${alpha * 0.5})`);
          grad.addColorStop(1, `hsla(16, 85%, 56%, 0)`);
          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, r * 4, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, r, 0, Math.PI * 2);
          ctx.fillStyle = `hsla(16, 85%, 75%, ${alpha})`;
          ctx.fill();
        }
      });

      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 z-0 opacity-60"
      aria-hidden
    />
  );
}

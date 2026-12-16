import { useEffect, useRef } from 'react';
import { useCalm, useThemeName } from '../../lib/theme';

const LINK = 130;

/** Drifting aurora, a running grid floor, and a particle network that reaches for the pointer. */
export default function Backdrop() {
  const canvasRef = useRef(null);
  const calm = useCalm();
  const theme = useThemeName();

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    const rgb = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().split(/\s+/).join(',');
    const pointer = { x: -999, y: -999 };
    let dots = [];
    let frame;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.min(85, Math.floor((window.innerWidth * window.innerHeight) / 18_000));
      dots = Array.from({ length: count }, () => ({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
      }));
    };

    const line = (a, b, distance, reach, strength) => {
      context.strokeStyle = `rgba(${rgb},${(1 - distance / reach) * strength})`;
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.stroke();
    };

    const draw = () => {
      const { innerWidth: width, innerHeight: height } = window;
      context.clearRect(0, 0, width, height);
      context.fillStyle = `rgba(${rgb},0.7)`;
      dots.forEach((dot, i) => {
        if (!calm) {
          dot.x = (dot.x + dot.vx + width) % width;
          dot.y = (dot.y + dot.vy + height) % height;
        }
        context.fillRect(dot.x - 1, dot.y - 1, 2, 2);
        for (let j = i + 1; j < dots.length; j += 1) {
          const distance = Math.hypot(dot.x - dots[j].x, dot.y - dots[j].y);
          if (distance < LINK) line(dot, dots[j], distance, LINK, 0.22);
        }
        const near = Math.hypot(dot.x - pointer.x, dot.y - pointer.y);
        if (near < 190) line(dot, pointer, near, 190, 0.65);
      });
    };

    const loop = () => {
      draw();
      frame = requestAnimationFrame(loop); // The browser pauses this in hidden tabs.
    };
    const move = (event) => { pointer.x = event.clientX; pointer.y = event.clientY; };
    const onResize = () => { resize(); if (calm) draw(); };

    resize();
    if (calm) draw();
    else loop();
    window.addEventListener('resize', onResize);
    if (!calm) window.addEventListener('pointermove', move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', move);
    };
  }, [calm, theme]);

  return (
    <div className="backdrop" aria-hidden="true">
      <div className="aurora aurora-1" />
      <div className="aurora aurora-2" />
      <div className="aurora aurora-3" />
      <div className="grid-floor" />
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
    </div>
  );
}

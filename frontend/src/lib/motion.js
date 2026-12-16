import { useEffect, useRef, useState } from 'react';
import { useCalm } from './theme';

/** One delegated listener drives every panel spotlight and every tilt card. */
export function usePointerEffects() {
  useEffect(() => {
    let tilted = null;
    const reset = () => {
      tilted?.style.removeProperty('--rx');
      tilted?.style.removeProperty('--ry');
      tilted = null;
    };
    const move = (event) => {
      const panel = event.target.closest?.('.panel');
      if (panel) {
        const box = panel.getBoundingClientRect();
        panel.style.setProperty('--mx', `${event.clientX - box.left}px`);
        panel.style.setProperty('--my', `${event.clientY - box.top}px`);
      }
      const card = event.target.closest?.('.tilt');
      if (card !== tilted) reset();
      if (card && document.documentElement.dataset.motion !== 'calm') {
        const box = card.getBoundingClientRect();
        card.style.setProperty('--ry', `${((event.clientX - box.left) / box.width - 0.5) * 14}deg`);
        card.style.setProperty('--rx', `${(0.5 - (event.clientY - box.top) / box.height) * 14}deg`);
        tilted = card;
      }
    };
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerleave', reset);
    return () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', reset);
    };
  }, []);
}

/** Eases a number to its value, starting from wherever it was last (so live progress never restarts at 0). */
export function useCountUp(target, duration = 1100) {
  const calm = useCalm();
  const [value, setValue] = useState(0);
  const shown = useRef(0);

  useEffect(() => {
    if (calm) {
      shown.current = target;
      return undefined;
    }
    const from = shown.current;
    let frame;
    let start;
    const tick = (time) => {
      start ??= time;
      const progress = Math.min(1, (time - start) / duration);
      shown.current = Math.round(from + (target - from) * (1 - (1 - progress) ** 3));
      setValue(shown.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, calm]);

  return calm ? target : value;
}

/** Slides a highlight under whichever child of the container is marked data-active="true". */
export function useIndicator(activeKey) {
  const containerRef = useRef(null);
  const indicatorRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    const place = () => {
      const active = container.querySelector('[data-active="true"]');
      const indicator = indicatorRef.current;
      if (!indicator) return;
      indicator.style.width = active ? `${active.offsetWidth}px` : '0px';
      if (active) indicator.style.transform = `translateX(${active.offsetLeft}px)`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(container);
    container.querySelectorAll('[data-active]').forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [activeKey]);

  return { containerRef, indicatorRef };
}

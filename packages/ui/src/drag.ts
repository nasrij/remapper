import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * Dragging with pointer events. The browser's own drag and drop does not work
 * reliably inside IntelliJ, and not at all on touch screens.
 */
export type Zone = 'before' | 'after' | 'inside';
export interface Drag { kind: 'field' | 'node'; id: string; label: string }
export interface Over { target: string; zone: Zone }

export function useDrag(accepts: (d: Drag, target: string) => Zone[], onDrop: (d: Drag, o: Over) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const latest = useRef({ accepts, onDrop });
  latest.current = { accepts, onDrop };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = (e: PointerEvent, d: Drag) => {
    if (e.button || (e.target as Element).closest('input,button,select,textarea')) return;
    if (e.pointerType === 'touch' && !(e.target as Element).closest('.grip')) return;
    const x0 = e.clientX, y0 = e.clientY;
    let active = false, cur: Over | null = null, x = x0, y = y0, timer = 0;

    const hit = () => {
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]');
      let next: Over | null = null;
      if (el) {
        const target = el.dataset.drop!;
        const zones = latest.current.accepts(d, target);
        const r = el.getBoundingClientRect();
        const f = (y - r.top) / r.height;
        const edge = zones.includes('inside') ? 0.28 : 0.5;
        const want: Zone = f < edge ? 'before' : f > 1 - edge ? 'after' : 'inside';
        const zone = zones.includes(want) ? want : zones.includes('inside') ? 'inside' : zones[0];
        if (zone) next = { target, zone };
      }
      if (next?.target !== cur?.target || next?.zone !== cur?.zone) { cur = next; setOver(next); }
    };
    const scroll = () => {
      for (let el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.scroller'); el; el = null) {
        const r = el.getBoundingClientRect();
        const dy = y < r.top + 36 ? -10 : y > r.bottom - 36 ? 10 : 0;
        if (dy) { el.scrollTop += dy; hit(); }
      }
    };
    const moveTo = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY;
      if (!active) {
        if (Math.hypot(x - x0, y - y0) < 5) return;
        active = true;
        setDrag(d);
        document.body.classList.add('dragging');
        getSelection()?.removeAllRanges();
        timer = window.setInterval(scroll, 30);
      }
      ev.preventDefault();
      if (ghost.current) ghost.current.style.transform = `translate(${x + 12}px,${y + 8}px)`;
      hit();
    };
    const end = (drop: boolean) => {
      window.removeEventListener('pointermove', moveTo);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      clearInterval(timer);
      document.body.classList.remove('dragging');
      stop.current = null;
      if (!active) return;
      // The click that follows a drag should not select anything.
      const eat = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, true), 0);
      const o = cur;
      setDrag(null); setOver(null);
      if (drop && o) latest.current.onDrop(d, o);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); end(false); } };
    window.addEventListener('pointermove', moveTo, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
    stop.current = cancel;
  };
  return { drag, over, start, ghost };
}

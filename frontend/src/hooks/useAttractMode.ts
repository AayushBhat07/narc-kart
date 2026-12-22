import { useEffect, useMemo, useState } from 'react';
import type { Seizure } from '../types';
import { supplyKind } from '../utils/supply';
import { haulWeight } from '../utils/haul';

/* Attract mode: when nobody has touched the page for a while, the map
   tours a handful of the biggest recent busts on its own, opening each
   case file (and its source-to-bust trace). Any input hands control back. */

const IDLE_MS = 25_000;
const STOP_MS = 9_000;
const STOPS = 5;
const RECENT_DAYS = 120;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The biggest recent busts, at most one per drug and state, so the tour moves around. */
export function tourStops(seizures: readonly Seizure[], now = Date.now()): Seizure[] {
  const since = new Date(now - RECENT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const ranked = [...seizures].sort((a, b) => haulWeight(b) - haulWeight(a));
  const recent = ranked.filter((s) => s.date >= since);
  const pool = recent.length >= STOPS ? recent : ranked;
  const out: Seizure[] = [];
  const drugs = new Set<string>();
  const states = new Set<string>();
  // Drugs brought in from abroad first: their stops play the source-to-bust trace.
  const imported = (s: Seizure) =>
    ['heroin', 'cocaine', 'opium', 'meth'].includes(s.drugType) && supplyKind(s) !== 'lab';
  const ordered = [...pool.filter(imported), ...pool.filter((s) => !imported(s))];
  for (const s of ordered) {
    if (drugs.has(s.drugType) || states.has(s.location.state)) continue;
    out.push(s);
    drugs.add(s.drugType);
    states.add(s.location.state);
    if (out.length === STOPS) break;
  }
  for (const s of pool) if (out.length < STOPS && !out.includes(s)) out.push(s);
  return out;
}

interface Options {
  /** The page is in a state where a tour may start (main map, nothing open). */
  canStart: boolean;
  seizures: readonly Seizure[];
  show: (s: Seizure) => void;
  /** The tour ran to the end: close the last case file. */
  finish: () => void;
}

export function useAttractMode({ canStart, seizures, show, finish }: Options) {
  const [stop, setStop] = useState<number | null>(null);
  const stops = useMemo(() => tourStops(seizures), [seizures]);
  const running = stop !== null;

  // Start after a quiet spell.
  useEffect(() => {
    if (running || !canStart || stops.length === 0 || reducedMotion()) return;
    let timer = window.setTimeout(start, IDLE_MS);
    function start() {
      if (document.hidden) { timer = window.setTimeout(start, IDLE_MS); return; }
      setStop(0);
    }
    const poke = () => { window.clearTimeout(timer); timer = window.setTimeout(start, IDLE_MS); };
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, poke, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, poke);
    };
  }, [running, canStart, stops.length]);

  // Show each stop, then move on.
  useEffect(() => {
    if (stop === null) return;
    if (stop >= stops.length) { setStop(null); finish(); return; }
    show(stops[stop]);
    const t = window.setTimeout(() => setStop((i) => (i === null ? null : i + 1)), STOP_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop]);

  // Any input ends the tour and leaves whatever is open in place.
  useEffect(() => {
    if (!running) return;
    const end = () => setStop(null);
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    // Ignore the mouse drifting a few pixels; a real move takes over.
    let origin: [number, number] | null = null;
    const move = (e: PointerEvent) => {
      if (!origin) { origin = [e.clientX, e.clientY]; return; }
      if (Math.hypot(e.clientX - origin[0], e.clientY - origin[1]) > 12) end();
    };
    for (const e of events) window.addEventListener(e, end, { passive: true });
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, end);
      window.removeEventListener('pointermove', move);
    };
  }, [running]);

  return { running, stop: stop ?? 0, total: stops.length, end: () => setStop(null) };
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Seizure } from '../types';

/* Month-by-month playback of the seizures on the globe.
   Months run from the earliest to the latest seizure in the data it's given,
   with empty months kept so gaps in the record stay visible. Playback
   accumulates: month i shows every seizure dated up to the end of month i. */

export type TimelineSpeed = 1 | 2 | 4;

/** How long one month stays on screen at 1×. */
const STEP_MS = 900;

const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** "2024-11" → "NOV 2024" */
export function formatMonth(month: string) {
  const [y, m] = month.split('-');
  return `${MONTH_NAMES[Number(m) - 1] ?? m} ${y}`;
}

function monthRange(first: string, last: string) {
  const out: string[] = [];
  let [y, m] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function useTimeline(seizures: Seizure[]) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<TimelineSpeed>(1);
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  /** Seizures with a usable date, and how many fall in each month. */
  const { months, counts } = useMemo(() => {
    const byMonth = new Map<string, number>();
    for (const s of seizures) {
      const m = s.date?.slice(0, 7);
      if (m && /^\d{4}-\d{2}$/.test(m)) byMonth.set(m, (byMonth.get(m) ?? 0) + 1);
    }
    if (!byMonth.size) return { months: [] as string[], counts: [] as number[] };
    const sorted = [...byMonth.keys()].sort();
    const months = monthRange(sorted[0], sorted[sorted.length - 1]);
    return { months, counts: months.map((m) => byMonth.get(m) ?? 0) };
  }, [seizures]);

  const last = months.length - 1;
  const clamped = Math.max(0, Math.min(index, last));
  const month = months[clamped] ?? null;

  // Filters can shorten the range under the scrubber: keep the index inside it.
  useEffect(() => {
    if (index > last && last >= 0) setIndex(last);
  }, [index, last]);

  // Advance one month per tick; stop on the last month.
  useEffect(() => {
    if (!open || !playing || reducedMotion) return;
    if (clamped >= last) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => setIndex(clamped + 1), STEP_MS / speed);
    return () => window.clearTimeout(t);
  }, [open, playing, reducedMotion, clamped, last, speed]);

  useEffect(() => {
    if (reducedMotion) setPlaying(false);
  }, [reducedMotion]);

  /** Open on the first month and play; with reduced motion, open paused on the
      last month (everything visible) for manual scrubbing. */
  const start = useCallback(() => {
    setOpen(true);
    if (prefersReducedMotion()) {
      setIndex(Number.MAX_SAFE_INTEGER); // clamped to the last month
      setPlaying(false);
    } else {
      setIndex(0);
      setPlaying(true);
    }
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setPlaying(false);
  }, []);

  const pause = useCallback(() => setPlaying(false), []);

  const togglePlay = useCallback(() => {
    if (reducedMotion) return;
    // Play from the end starts over.
    if (!playing && clamped >= last) setIndex(0);
    setPlaying(!playing);
  }, [reducedMotion, playing, clamped, last]);

  const scrub = useCallback((i: number) => {
    setPlaying(false);
    setIndex(i);
  }, []);

  /** On screen at the current month: everything dated up to its end. */
  const visible = useMemo(
    () => (open && month ? seizures.filter((s) => s.date && s.date.slice(0, 7) <= month) : seizures),
    [open, month, seizures],
  );

  /** Seizures that appear in the current month (they pulse on the globe). */
  const fresh = useMemo(
    () => new Set(open && month ? seizures.filter((s) => s.date?.slice(0, 7) === month).map((s) => s.id) : []),
    [open, month, seizures],
  );

  return {
    open, start, close,
    months, counts, index: clamped, month,
    playing, togglePlay, pause, scrub,
    speed, setSpeed,
    reducedMotion,
    visible, fresh,
  };
}

export type Timeline = ReturnType<typeof useTimeline>;

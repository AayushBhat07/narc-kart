import type { Seizure } from '../types';

/* The daily updater stamps each record it adds with `addedAt`. The latest
   stamp is the last sweep that found something; records added in the last
   week are shown as NEW. */

const DAY = 86_400_000;
/** A record stops being NEW this many days after the sweep that added it. */
const NEW_FOR_DAYS = 7;

export interface Sweep {
  /** Day of the last sweep that added records (YYYY-MM-DD), if any. */
  last: string | null;
  /** Ids of the records added in the last NEW_FOR_DAYS days. */
  fresh: ReadonlySet<string>;
  /** When the next scheduled sweep runs: daily at 12:30 UTC (6 PM IST). */
  next: Date;
}

export function nextSweep(now = new Date()): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 30));
  if (d <= now) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

export function sweepOf(seizures: readonly Seizure[], now = new Date()): Sweep {
  let last: string | null = null;
  for (const s of seizures) if (s.addedAt && (!last || s.addedAt > last)) last = s.addedAt;
  const since = now.getTime() - NEW_FOR_DAYS * DAY;
  const fresh = new Set(
    seizures.filter((s) => s.addedAt && Date.parse(`${s.addedAt}T00:00:00Z`) >= since).map((s) => s.id),
  );
  return { last, fresh, next: nextSweep(now) };
}

/** "14 DEC" */
export const shortDay = (d: Date | string) =>
  new Date(typeof d === 'string' ? `${d}T00:00:00Z` : d)
    .toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' })
    .toUpperCase();

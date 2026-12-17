import type { Seizure } from '../types';

/* The weekly updater stamps each record it adds with `addedAt`. The latest
   stamp is the last sweep; its records are shown as NEW. */

const DAY = 86_400_000;
/** A sweep's records stop being NEW once it is this old (e.g. if the bot stalls). */
const NEW_FOR_DAYS = 14;

export interface Sweep {
  /** Day of the last sweep that added records (YYYY-MM-DD), if any. */
  last: string | null;
  /** Ids of the records that sweep added, while they still count as new. */
  fresh: ReadonlySet<string>;
  /** When the next scheduled sweep runs: Sundays 12:30 UTC (6 PM IST). */
  next: Date;
}

export function nextSweep(now = new Date()): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 30));
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  if (d <= now) d.setUTCDate(d.getUTCDate() + 7);
  return d;
}

export function sweepOf(seizures: readonly Seizure[], now = new Date()): Sweep {
  let last: string | null = null;
  for (const s of seizures) if (s.addedAt && (!last || s.addedAt > last)) last = s.addedAt;
  const recent = !!last && now.getTime() - Date.parse(`${last}T00:00:00Z`) < NEW_FOR_DAYS * DAY;
  const fresh = new Set(recent ? seizures.filter((s) => s.addedAt === last).map((s) => s.id) : []);
  return { last, fresh, next: nextSweep(now) };
}

/** "14 DEC" */
export const shortDay = (d: Date | string) =>
  new Date(typeof d === 'string' ? `${d}T00:00:00Z` : d)
    .toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' })
    .toUpperCase();

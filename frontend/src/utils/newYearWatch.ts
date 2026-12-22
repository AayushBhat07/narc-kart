import type { Seizure } from '../types';

/* NEW YEAR WATCH: the festival tab's party-season countdown.
   It runs from Dec 20 to Jan 2 (IST). "This season" is every party-drug bust
   from Dec 1 to Jan 5; "last season" is the same window a year earlier, which
   the map draws as faint ghost towers. Add `?nyw` to the URL to see it any day. */

const IST = 5.5 * 3_600_000;
const DAY = 86_400_000;

/** Midnight IST at the start of a day, as a UTC instant. */
const istMidnight = (y: number, m: number, d: number) => Date.UTC(y, m, d) - IST;

export interface WatchWindow {
  /** The year that is ending, e.g. 2026. */
  year: number;
  /** Midnight IST on Jan 1 of the new year. */
  deadline: number;
  /** The countdown is on (Dec 20 to Jan 2), or forced with ?nyw. */
  active: boolean;
}

export function watchWindow(now = Date.now(), forced = false): WatchWindow {
  const ist = new Date(now + IST);
  // From Jan 1 to Jan 2 the season that is closing belongs to last year.
  const year = ist.getUTCMonth() === 0 ? ist.getUTCFullYear() - 1 : ist.getUTCFullYear();
  const start = istMidnight(year, 11, 20);
  const end = istMidnight(year + 1, 0, 3);
  return { year, deadline: istMidnight(year + 1, 0, 1), active: forced || (now >= start && now < end) };
}

export const watchForced = () =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('nyw');

/** The party season ending in `year`: Dec 1 to Jan 5, as YYYY-MM-DD bounds. */
export const seasonOf = (year: number) => ({ from: `${year}-12-01`, to: `${year + 1}-01-05` });
const inSeason = (s: Seizure, year: number) => {
  const { from, to } = seasonOf(year);
  return s.date >= from && s.date <= to;
};

const PARTY_TYPES: ReadonlySet<Seizure['drugType']> = new Set(['mdma', 'cocaine', 'ketamine', 'mephedrone']);
const PARTY_WORDS = /\b(lsd|ecstasy|hydro(ponic)?|party pills?|rave)\b/i;

/** A drug that turns up at parties: MDMA, cocaine, ketamine, MD, LSD or hydro weed. */
export function isPartyBust(s: Seizure) {
  if (PARTY_TYPES.has(s.drugType)) return true;
  return PARTY_WORDS.test(`${s.drugName ?? ''} ${s.description ?? ''}`);
}

/** One bust reported by several outlets (same city, day and drug) counts once, at its biggest figure. */
export function dedupeBusts(recs: readonly Seizure[]) {
  const best = new Map<string, Seizure>();
  for (const s of recs) {
    const k = `${s.location.city.toLowerCase()}|${s.date}|${s.drugType}`;
    const b = best.get(k);
    if (!b || s.quantityKg > b.quantityKg) best.set(k, s);
  }
  return [...best.values()];
}

export interface CityTotal {
  city: string;
  lat: number;
  lon: number;
  count: number;
  kg: number;
}

/** Busts summed per city (busts a few km apart, like an airport and its city, share one). */
export function cityTotals(recs: readonly Seizure[]): CityTotal[] {
  const out: CityTotal[] = [];
  for (const s of recs) {
    const { city, lat, lon } = s.location;
    let c = out.find((t) => t.city.toLowerCase() === city.toLowerCase() && Math.abs(t.lat - lat) < 0.5 && Math.abs(t.lon - lon) < 0.5);
    if (!c) { c = { city, lat, lon, count: 0, kg: 0 }; out.push(c); }
    c.count += 1;
    c.kg += s.quantityKg || 0;
  }
  return out.sort((a, b) => b.kg - a.kg);
}

export interface Watch {
  window: WatchWindow;
  /** This season's party busts, newest first. */
  now: Seizure[];
  /** Last season's party busts. */
  last: Seizure[];
  nowCities: CityTotal[];
  lastCities: CityTotal[];
  /** Busts that came in during the last two days: they drop in with a flash. */
  live: ReadonlySet<string>;
}

/** Everything the festival tab shows for the watch, from party busts only (see isPartyBust). */
export function buildWatch(partyBusts: readonly Seizure[], win: WatchWindow, nowMs = Date.now()): Watch {
  const party = dedupeBusts(partyBusts);
  const now = party.filter((s) => inSeason(s, win.year)).sort((a, b) => (a.date < b.date ? 1 : -1));
  const last = party.filter((s) => inSeason(s, win.year - 1));
  const since = nowMs - 2 * DAY;
  const live = new Set(
    now.filter((s) => Date.parse(`${s.addedAt ?? s.date}T00:00:00+05:30`) >= since).map((s) => s.id),
  );
  return { window: win, now, last, nowCities: cityTotals(now), lastCities: cityTotals(last), live };
}

/** "08D 21:14:05" until the deadline, or null once it has passed. */
export function countdown(deadline: number, now = Date.now()) {
  const ms = deadline - now;
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 86400))}D ${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

export interface NewYearRecord {
  id: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  drugType: Seizure['drugType'];
  drugName?: string;
  quantityKg: number;
  date: string;
  agency: string;
  description: string;
  sourceName: string;
  sourceUrl: string;
}

/** The hand-checked party-season busts in public/data_newyear.json. */
export async function loadNewYearBusts(): Promise<Seizure[]> {
  const r = await fetch(`${import.meta.env.BASE_URL}data_newyear.json`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const json = (await r.json()) as { seizures: NewYearRecord[] };
  return json.seizures.map((x) => ({
    id: x.id,
    location: { city: x.city, state: x.state, lat: x.lat, lon: x.lon },
    drugType: x.drugType,
    drugName: x.drugName,
    quantityKg: x.quantityKg,
    date: x.date,
    source: { name: x.sourceName, url: x.sourceUrl },
    agency: x.agency,
    images: [],
    description: x.description,
  }));
}

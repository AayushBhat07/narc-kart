import type { Seizure, DrugType, ApiStats } from '../types';
import type { CountryTotal } from '../components/map/FlatMap';

/* The world layer: seizures governments reported to UNODC (Individual Drug
   Seizures), 10 kg+ since 2025, written monthly by scripts/update_world.py
   into public/data_world.json. Each country's yearly totals raise its block. */

export const UNODC_SOURCE = 'UNODC Drugs Monitoring Platform · government reported';
export const UNODC_URL = 'https://dmp.unodc.org/downloadIDS';

interface WorldRecord {
  id: string;
  country: string;
  iso3: string;
  city: string;
  region: string;
  lat: number;
  lon: number;
  geo: 'city' | 'region' | 'country';
  drugType: DrugType;
  drugName: string;
  quantityKg: number;
  count?: number;
  unit?: 'tablets';
  date: string;
  place: string;
  transport: string;
}

interface WorldFile {
  lastSeizure: string;
  seizures: WorldRecord[];
  countries: Record<string, { name: string; n3: string; years: Record<string, { seizures: number; kg: number }> }>;
}

export interface WorldData {
  busts: Seizure[];
  countries: CountryTotal[];
  /** Busts in each country's top cities (by kg): shown on the world map before a country is opened. */
  headliners: Seizure[];
  /** Latest seizure date in the file (UNODC lags about six months). */
  lastSeizure: string;
}

const lower = (s: string) => s.toLowerCase();

/** UNODC cities are often district names ("Agri Merkez", "Gagarinskiy Rayon"): keep the town. */
function cleanCity(c: string) {
  return c.replace(/\s+(merkez|rayon|raion|district|municipality)$/i, '').replace(/^(ul\.|g\.)\s*/i, '').trim() || c;
}

/** The country's latest full year: the newest year that isn't the half-reported current one. */
function yearOf(years: Record<string, { seizures: number; kg: number }>, last: string) {
  const keys = Object.keys(years).sort();
  const full = keys.filter((y) => y < last.slice(0, 4));
  return full.length ? full[full.length - 1] : keys[keys.length - 1];
}

export async function loadWorld(): Promise<WorldData> {
  const r = await fetch(`${import.meta.env.BASE_URL}data_world.json`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const f = (await r.json()) as WorldFile;
  const busts: Seizure[] = f.seizures.map((x) => {
    const where = [x.place, x.transport].filter(Boolean).map(lower).join(' · ');
    const approx = x.geo === 'city' ? '' : ` (placed at the ${x.geo} centre)`;
    return {
      id: x.id,
      location: { city: cleanCity(x.city), state: x.region || x.country, lat: x.lat, lon: x.lon },
      drugType: x.drugType,
      drugName: x.drugName,
      quantityKg: x.quantityKg,
      count: x.count,
      unit: x.unit,
      date: x.date,
      source: { name: UNODC_SOURCE, url: UNODC_URL },
      agency: `${x.country} authorities`,
      images: [],
      description: `${x.drugName} seized in ${x.city}, ${x.country}${where ? ` · ${where}` : ''}${approx}`,
      country: x.country,
    };
  });
  const countries: CountryTotal[] = Object.entries(f.countries)
    .filter(([, c]) => c.n3)
    .map(([iso3, c]) => {
      const year = yearOf(c.years, f.lastSeizure);
      return { n3: c.n3, iso3, name: c.name, year, kg: c.years[year].kg, seizures: c.years[year].seizures };
    });
  return { busts, countries, headliners: headliners(f.seizures, busts), lastSeizure: f.lastSeizure };
}

/** Each country's top cities by kg seized (real city matches first), with all their busts. */
function headliners(raw: WorldRecord[], busts: Seizure[], perCountry = 3): Seizure[] {
  const byCountry = new Map<string, Map<string, { kg: number; exact: boolean; idx: number[] }>>();
  raw.forEach((x, i) => {
    let cities = byCountry.get(x.iso3);
    if (!cities) byCountry.set(x.iso3, (cities = new Map()));
    const key = `${x.city}|${x.lat.toFixed(2)},${x.lon.toFixed(2)}`;
    let c = cities.get(key);
    if (!c) cities.set(key, (c = { kg: 0, exact: x.geo === 'city', idx: [] }));
    c.kg += x.quantityKg || 0;
    c.idx.push(i);
  });
  const out: Seizure[] = [];
  for (const cities of byCountry.values()) {
    const top = [...cities.values()].sort((a, b) => Number(b.exact) - Number(a.exact) || b.kg - a.kg).slice(0, perCountry);
    for (const c of top) for (const i of c.idx) out.push(busts[i]);
  }
  return out;
}

/** The header and side-panel stats for an opened country, worked out from its busts. */
export function statsOf(busts: Seizure[]): ApiStats {
  const byState: Record<string, number> = {};
  const byDrugType: Record<string, number> = {};
  const byMonth: Record<string, number> = {};
  const loc = new Map<string, { state: string; city: string; seizureCount: number; totalKg: number }>();
  let kg = 0;
  let last = '';
  for (const s of busts) {
    const st = s.location.state;
    byState[st] = (byState[st] ?? 0) + 1;
    byDrugType[s.drugType] = (byDrugType[s.drugType] ?? 0) + 1;
    byMonth[s.date.slice(0, 7)] = (byMonth[s.date.slice(0, 7)] ?? 0) + 1;
    const k = `${s.location.city}|${st}`;
    const l = loc.get(k) ?? { state: st, city: s.location.city, seizureCount: 0, totalKg: 0 };
    l.seizureCount += 1;
    l.totalKg += s.quantityKg || 0;
    loc.set(k, l);
    kg += s.quantityKg || 0;
    if (s.date > last) last = s.date;
  }
  // UNODC lags months behind: "this week" is the last week on file.
  const weekAgo = last ? new Date(Date.parse(last) - 7 * 864e5).toISOString().slice(0, 10) : '';
  return {
    totalSeizures: busts.length,
    totalQuantityKg: Math.round(kg * 100) / 100,
    raidsThisWeek: busts.filter((s) => s.date > weekAgo).length,
    byState,
    byDrugType,
    byMonth,
    topLocations: [...loc.values()].sort((a, b) => b.seizureCount - a.seizureCount || b.totalKg - a.totalKg).slice(0, 10),
  };
}

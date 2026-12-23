import type { Seizure, DrugType } from '../types';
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
  /** Latest seizure date in the file (UNODC lags about six months). */
  lastSeizure: string;
}

const lower = (s: string) => s.toLowerCase();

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
      location: { city: x.city, state: x.region || x.country, lat: x.lat, lon: x.lon },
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
  return { busts, countries, lastSeizure: f.lastSeizure };
}

import type { Seizure } from '../types';

/* Supply busts: where drugs come into India (by sea or air) and where they
   are made inside it. A record is classified from its headline; busts at sea
   are hand-curated (public/data_sea.json) and carry `atSea`. */

export type SupplyKind = 'sea' | 'air' | 'lab';

const AIR = /airport|\bflight\b|international passenger/i;
const SEA = /coast guard|\bboat\b|vessel|\bship\b|\bdhow\b|container|seaport|\bport\b|maritime/i;
const LAB = /\blab\b|laborator|factory|manufactur/i;

/** The supply kind of a bust, or null for an ordinary bust. A lab raid wins
    over a port or airport, since the model shows what was raided. */
export function supplyKind(s: Seizure): SupplyKind | null {
  if (s.atSea) return 'sea';
  const text = s.description ?? '';
  if (LAB.test(text)) return 'lab';
  if (AIR.test(text)) return 'air';
  if (SEA.test(text)) return 'sea';
  return null;
}

export const SUPPLY_LABEL: Record<SupplyKind, string> = { sea: 'SEAPORT', air: 'AIRPORT', lab: 'LAB RAID' };
export const supplyLabel = (s: Seizure, k: SupplyKind) => (s.atSea ? 'AT SEA' : SUPPLY_LABEL[k]);

interface RawSeaBust {
  id: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  drugType: Seizure['drugType'];
  quantityKg: number;
  date: string;
  agency?: string;
  sourceUrl?: string;
  description?: string;
}

const host = (url: string) => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
};

/** The curated busts at sea, in the site's Seizure shape. */
export async function loadSeaBusts(): Promise<Seizure[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}data_sea.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data: { seizures: RawSeaBust[] } = await res.json();
  return data.seizures.map((s) => {
    const url = /^https:\/\//.test(s.sourceUrl ?? '') ? (s.sourceUrl as string) : '';
    return {
      id: s.id,
      location: { city: s.city, state: s.state, lat: s.lat, lon: s.lon },
      drugType: s.drugType,
      quantityKg: s.quantityKg,
      date: s.date,
      source: { name: host(url) || 'News report', url },
      agency: s.agency ?? '',
      images: [],
      description: s.description,
      atSea: true,
    };
  });
}

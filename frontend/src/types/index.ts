export type DrugType = 'heroin' | 'cocaine' | 'meth' | 'mephedrone' | 'ketamine' | 'mdma' | 'cannabis' | 'opium' | 'methaqualone' | 'pharma' | 'precursor' | 'other';

/** How a counted (not weighed) pharma or precursor haul is measured. */
export type HaulUnit = 'bottles' | 'tablets' | 'capsules' | 'strips' | 'injections' | 'litres';

export interface SeizureLocation {
  city: string;
  state: string;
  lat: number;
  lon: number;
}

export interface SeizureSource {
  name: string;
  url: string;
}

export interface Seizure {
  id: string;
  location: SeizureLocation;
  drugType: DrugType;
  /** Weight in kg; 0 for a haul that was counted instead (see count/unit). */
  quantityKg: number;
  /** Pharma and precursor hauls reported as a count, e.g. 42,960 bottles. */
  count?: number;
  unit?: HaulUnit;
  /** The specific pharma or precursor drug, e.g. "codeine syrup". */
  drugName?: string;
  date: string;
  source: SeizureSource;
  agency: string;
  images: string[];
  caseNo?: string;
  description?: string;
  /** A hand-curated bust at sea (public/data_sea.json); its position is approximate. */
  atSea?: boolean;
  /** Day the daily updater added the record (YYYY-MM-DD). */
  addedAt?: string;
  /** Outside India: a government-reported seizure from UNODC (public/data_world.json). */
  country?: string;
}

export interface FilterState {
  timePeriod: 'all' | '7d' | '30d' | '90d' | '1y';
  drugTypes: DrugType[];
  states: string[];
  severityMin: number;
  severityMax: number;
}

export interface ApiStats {
  totalSeizures: number;
  totalQuantityKg: number;
  raidsThisWeek: number;
  byState: Record<string, number>;
  byDrugType: Record<string, number>;
  byMonth: Record<string, number>;
  topLocations: Array<{ state: string; city: string; seizureCount: number; totalKg: number }>;
}

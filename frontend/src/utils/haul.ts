import type { Seizure, HaulUnit } from '../types';

/*
 * A haul is weighed (quantityKg) or, for pharma and precursor busts, counted
 * (count + unit, e.g. 42,960 bottles). Counts are never turned into kg: kg
 * totals stay weight-only, and counted hauls get their own severity scale.
 */

export const HAUL_UNITS: readonly HaulUnit[] = ['bottles', 'tablets', 'capsules', 'strips', 'injections', 'litres'];

/** Units per "kg" on the severity scale: 1 lakh tablets/bottles reads as critical, 10,000 as high. */
const UNITS_PER_SEVERITY_KG = 500;

export const isCounted = (s: Pick<Seizure, 'count' | 'unit'>) => !!s.count && !!s.unit;

/**
 * A number on the kg severity scale (>100 critical, >10 high) for ranking and
 * colouring one haul. Not a weight: never add it to totals.
 */
export function haulWeight(s: Pick<Seizure, 'quantityKg' | 'count' | 'unit'>): number {
  if (!isCounted(s)) return s.quantityKg || 0;
  return s.unit === 'litres' ? s.count! : s.count! / UNITS_PER_SEVERITY_KG;
}

/** 42,960 → "42,960"; 500,000 → "5 LAKH"; 12,000,000 → "1.2 CRORE". */
export function formatCount(n: number): string {
  const short = (v: number) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10).toString();
  if (n >= 1e7) return `${short(n / 1e7)} CRORE`;
  if (n >= 1e5) return `${short(n / 1e5)} LAKH`;
  return n.toLocaleString('en-IN');
}

const formatKg = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)}T` : `${kg >= 10 ? Math.round(kg) : Math.round(kg * 10) / 10}KG`);

/** "3.2KG", "1.4T" or "42,960 BOTTLES". */
export function formatHaul(s: Pick<Seizure, 'quantityKg' | 'count' | 'unit'>): string {
  return isCounted(s) ? `${formatCount(s.count!)} ${s.unit!.toUpperCase()}` : formatKg(s.quantityKg || 0);
}

/** "PHARMA · CODEINE SYRUP" for pharma/precursor busts, else the drug type. */
export function drugLabel(s: Pick<Seizure, 'drugType' | 'drugName'>): string {
  const t = s.drugType.toUpperCase();
  return s.drugName && s.drugName !== s.drugType ? `${t} · ${s.drugName.toUpperCase()}` : t;
}

const UNIT_SHORT: Record<HaulUnit, string> = {
  bottles: 'BTL', tablets: 'TAB', capsules: 'CAP', strips: 'STRIP', injections: 'INJ', litres: 'L',
};

/** Narrow columns and map labels: "3.2KG", "43K BTL", "41L TAB", "1.2CR TAB". */
export function formatHaulShort(s: Pick<Seizure, 'quantityKg' | 'count' | 'unit'>): string {
  if (!isCounted(s)) return formatKg(s.quantityKg || 0);
  const n = s.count!;
  const short = (v: number) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10).toString();
  const c = n >= 1e7 ? `${short(n / 1e7)}CR` : n >= 1e5 ? `${short(n / 1e5)}L` : n >= 1e4 ? `${short(n / 1e3)}K` : n.toLocaleString('en-IN');
  return `${c} ${UNIT_SHORT[s.unit!]}`;
}

/** A group of busts: its kg, or the biggest counted haul when nothing in it was weighed. */
export function formatGroupHaul(kg: number, recs: readonly Pick<Seizure, 'quantityKg' | 'count' | 'unit'>[]): string {
  if (kg > 0 || recs.length === 0) return formatKg(kg);
  const top = recs.reduce((a, b) => (haulWeight(b) > haulWeight(a) ? b : a));
  return formatHaulShort(top);
}

import * as THREE from 'three';

/* The flat map's projection and its fixed overlays: where drugs are grown,
   the source regions and the main trafficking routes into India. */

/** Equirectangular around India: 1 unit per degree of latitude, x east, z south, y up. */
export const LON0 = 80;
export const LAT0 = 22;
export const KX = Math.cos((LAT0 * Math.PI) / 180);
export const px = (lon: number) => (lon - LON0) * KX;
export const pz = (lat: number) => -(lat - LAT0);
export const toWorld = (lon: number, lat: number, y = 0) => new THREE.Vector3(px(lon), y, pz(lat));

export type LonLat = [number, number];

export interface SourceRegion {
  name: string;
  sub: string;
  at: LonLat;
  countries: string[];
}

/** The two classic opium regions; their countries are hatched red. */
export const SOURCES: SourceRegion[] = [
  { name: 'GOLDEN CRESCENT', sub: 'Afghanistan · Pakistan · Iran', at: [64.5, 31.5], countries: ['Afghanistan', 'Pakistan', 'Iran'] },
  { name: 'GOLDEN TRIANGLE', sub: 'Myanmar · Laos · Thailand', at: [99.5, 20.8], countries: ['Myanmar', 'Laos', 'Thailand'] },
];

export interface Route {
  name: string;
  sea: boolean;
  /** Height of the arc; long-haul routes arch high. */
  arch?: number;
  pts: LonLat[];
}

/** Illustrative routes, from public reporting. */
export const ROUTES: Route[] = [
  { name: 'Andes → India (cocaine, by sea and air)', sea: true, arch: 9, pts: [[-74, 4], [-50, 6], [-25, 6], [0, 4], [25, 2], [50, 10], [72.8, 18.95]] },
  { name: 'Makran coast → Gujarat', sea: true, pts: [[62.3, 25.1], [64.5, 24.4], [66.6, 23.4], [68.6, 22.4], [69.6, 21.7]] },
  { name: 'Makran coast → Mumbai', sea: true, pts: [[62.3, 25.1], [65.0, 21.5], [70.0, 19.6], [72.8, 18.95]] },
  { name: 'Gulf of Oman → Kerala', sea: true, pts: [[59.8, 22.6], [63.5, 19.0], [68.5, 14.5], [72.5, 11.0], [76.1, 9.95]] },
  { name: 'Myanmar → Andaman Sea', sea: true, pts: [[96.2, 16.3], [95.0, 14.6], [93.6, 12.3], [93.2, 10.0]] },
  { name: 'Golden Crescent → Punjab', sea: false, pts: [[66.5, 31.6], [70.0, 31.3], [72.5, 31.3], [74.4, 31.4], [75.3, 31.3]] },
  { name: 'Golden Triangle → Manipur', sea: false, pts: [[99.0, 20.6], [97.0, 22.2], [95.6, 23.6], [94.3, 24.3], [93.9, 24.8]] },
];

export interface Producer {
  country: string;
  crop: 'COCA' | 'OPIUM';
  /** Hectares under illicit cultivation, latest survey. */
  ha: number;
  year: number;
  url: string;
}

/** Where it's grown: latest illicit crop area per country (UNODC and national surveys). */
export const PRODUCERS: Producer[] = [
  { country: 'Colombia', crop: 'COCA', ha: 261000, year: 2024, url: 'https://forbes.co/2026/06/25/actualidad/cultivos-de-coca-llegaron-a-261-000-hectareas-en-2024-tras-aumentar-35/' },
  { country: 'Peru', crop: 'COCA', ha: 92784, year: 2023, url: 'https://www.eeas.europa.eu/node/443157_en' },
  { country: 'Myanmar', crop: 'OPIUM', ha: 53100, year: 2025, url: 'https://myanmar.un.org/my/node/306398' },
  { country: 'Bolivia', crop: 'COCA', ha: 31000, year: 2023, url: 'https://www.riotimesonline.com/bolivias-coca-cultivation-climbs-4-in-2023-tests-government-strategy' },
  { country: 'Afghanistan', crop: 'OPIUM', ha: 10200, year: 2025, url: 'https://reliefweb.int/report/afghanistan/afghanistan-opium-survey-2025-november-2025-endarips-0' },
];

export const formatHa = (ha: number) => (ha >= 1000 ? `${Math.round(ha / 1000)}K HA` : `${ha} HA`);

/** Area of a lon/lat ring, in square degrees (for dropping slivers). */
export function ringArea(r: number[][]) {
  let t = 0;
  for (let i = 0; i < r.length; i++) {
    const [x, y] = r[i];
    const [x2, y2] = r[(i + 1) % r.length];
    t += x * y2 - x2 * y;
  }
  return Math.abs(t / 2);
}

/** Line segments for a set of lon/lat polylines, flat at height y. */
export function lineGeometry(lines: number[][][], y: number, keep?: (p: number[]) => boolean) {
  const pos: number[] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      if (keep && !(keep(a) && keep(b))) continue;
      if (Math.abs(b[0] - a[0]) > 180) continue; // antimeridian wrap
      pos.push(px(a[0]), y, pz(a[1]), px(b[0]), y, pz(b[1]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Polygons of a (Multi)Polygon geometry as THREE shapes in map space. */
export function shapesOf(polys: number[][][][]) {
  return polys.map((poly) => {
    const ring = (r: number[][]) => r.map(([lon, lat]) => new THREE.Vector2(px(lon), -pz(lat)));
    const sh = new THREE.Shape(ring(poly[0]));
    for (const hole of poly.slice(1)) sh.holes.push(new THREE.Path(ring(hole)));
    return sh;
  });
}

export function polygonsOf(g: GeoJSON.Geometry): number[][][][] {
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return [];
}

/** Great-circle distance in km. */
export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371;
  const r = Math.PI / 180;
  const dLa = (b.lat - a.lat) * r;
  const dLo = (b.lon - a.lon) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

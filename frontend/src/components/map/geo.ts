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
  /** Estimated output: potential cocaine, or dry opium. Null where no estimate is published. */
  output: { tons: number; what: string; year: number; url: string } | null;
  /** Where it goes, in short lines. */
  goesTo: string[];
  goesToUrl: string;
}

const COCAINE_ROUTES = [
  'North America and Western and Central Europe are the biggest markets',
  'To Europe directly by container ship, or through West and Central Africa',
  'Supply is growing in Asia; it reaches India by sea (the Andes → Mumbai route on this map)',
];
const COCAINE_ROUTES_URL = 'https://www.issup.net/files/2025-06/WDR25_B1_Key_findings.pdf';

/** Where it's grown: latest illicit crop area per country (UNODC and national surveys), what it makes and where it goes. */
export const PRODUCERS: Producer[] = [
  {
    country: 'Colombia', crop: 'COCA', ha: 261000, year: 2024, url: 'https://forbes.co/2026/06/25/actualidad/cultivos-de-coca-llegaron-a-261-000-hectareas-en-2024-tras-aumentar-35/',
    output: { tons: 3001, what: 'cocaine', year: 2024, url: 'https://www.elcolombiano.com/colombia/colombia-3000-toneladas-produccion-cocaina-2024-cifra-mas-alta-onu-DD30995006' },
    goesTo: COCAINE_ROUTES, goesToUrl: COCAINE_ROUTES_URL,
  },
  {
    country: 'Peru', crop: 'COCA', ha: 92784, year: 2023, url: 'https://www.eeas.europa.eu/node/443157_en',
    output: null,
    goesTo: COCAINE_ROUTES, goesToUrl: COCAINE_ROUTES_URL,
  },
  {
    country: 'Myanmar', crop: 'OPIUM', ha: 53100, year: 2025, url: 'https://myanmar.un.org/my/node/306398',
    output: { tons: 1010, what: 'opium', year: 2025, url: 'https://news.un.org/en/story/2025/12/1166501' },
    goesTo: [
      'Carried by air passengers from Thailand to Europe (seizures in 2024 and 2025)',
      'Now filling markets Afghan heroin used to supply',
      'Into India’s northeast over the Manipur and Mizoram border (the Golden Triangle route on this map)',
    ],
    goesToUrl: 'https://news.un.org/en/story/2025/12/1166501',
  },
  {
    country: 'Bolivia', crop: 'COCA', ha: 31000, year: 2023, url: 'https://www.riotimesonline.com/bolivias-coca-cultivation-climbs-4-in-2023-tests-government-strategy',
    output: { tons: 275, what: 'cocaine', year: 2024, url: 'https://insightcrime.org/news/record-coca-crops-bolivia-feed-growing-global-cocaine-demand/' },
    goesTo: COCAINE_ROUTES, goesToUrl: COCAINE_ROUTES_URL,
  },
  {
    country: 'Afghanistan', crop: 'OPIUM', ha: 10200, year: 2025, url: 'https://reliefweb.int/report/afghanistan/afghanistan-opium-survey-2025-november-2025-endarips-0',
    output: { tons: 296, what: 'opium', year: 2025, url: 'https://news.un.org/en/story/2025/11/1166286' },
    goesTo: [
      'Balkan route: Iran and Turkey into Europe',
      'Southern route: dhows from the Makran coast to India, the Maldives, Sri Lanka and Africa',
      'Northern route: through Central Asia to Russia',
      'Overland into Punjab (the Golden Crescent route on this map)',
    ],
    goesToUrl: 'https://www.unodc.org/unodc/frontpage/2023/May/opiate-trafficking-in-south-asia--understanding-and-addressing-the-threat.html',
  },
];

/** What the crop becomes, and what that drug does to a person (NIDA). */
export const CROP_DRUG: Record<Producer['crop'], { drug: string; madeFrom: string; does: string[]; risks: string[]; url: string }> = {
  COCA: {
    drug: 'COCAINE',
    madeFrom: 'Refined from the leaves of the coca bush.',
    does: [
      'A stimulant: a burst of energy, alertness and euphoria',
      'Faster heart, higher blood pressure and body temperature',
      'Anxiety, restlessness and paranoia',
    ],
    risks: [
      'Heart attack, stroke, seizures and sudden death, even on first use',
      'Addiction; heavy use brings psychosis and hallucinations',
      'Damage to the nose, lungs, heart and gut',
    ],
    url: 'https://nida.nih.gov/research-topics/cocaine',
  },
  OPIUM: {
    drug: 'HEROIN',
    madeFrom: 'Opium is the sap of the poppy pod; heroin is made from the morphine in it.',
    does: [
      'An opioid: a rush, then heavy drowsiness and clouded thinking',
      'Slows the heart and breathing',
      'Nausea, vomiting and itching',
    ],
    risks: [
      'Overdose: breathing slows until it stops (naloxone can reverse it)',
      'Strong physical dependence and addiction',
      'Collapsed veins, lung disease, HIV and hepatitis from shared needles',
    ],
    url: 'https://nida.nih.gov/sites/default/files/heroinrrs_11_14.pdf',
  },
};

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

/** Flat even-odd point-in-polygon over lon/lat rings: far cheaper than d3's
 *  spherical test, and the same answer at the scale it is used for (hatching). */
export function inRings(rings: number[][][], x: number, y: number) {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Is the point inside a [west, south, east, north] box? A cheap check before a polygon test. */
export const inBounds = ([w, s, e, n]: [number, number, number, number], x: number, y: number) => x >= w && x <= e && y >= s && y <= n;

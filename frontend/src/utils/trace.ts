import type { Seizure } from '../types';
import { ROUTES, type LonLat, type Route } from '../components/map/geo';
import { supplyKind } from './supply';

/* Source-to-bust trace: the likely road a seized drug took into India,
   from public reporting on each corridor. Records don't state an origin,
   so this is inferred from the drug and where it was caught, and the HUD
   says so. Drugs grown or made in India (cannabis, lab busts, MDMA) get none. */

export interface Trace {
  /** Where it is grown: shown as step 1. */
  source: { name: string; sub: string; at: LonLat };
  route: Route;
  /** Step 2's label. */
  corridor: string;
  /** Lon/lat from the source, along the route, to the bust. */
  path: LonLat[];
  /** What rides the route: boats at sea, a jet for the Andes, a drone over the Punjab border, a lorry from Myanmar. */
  vehicle: TraceVehicle;
}

export type TraceVehicle = 'boat' | 'jet' | 'drone' | 'truck';

const NORTH_EAST = new Set(['Manipur', 'Mizoram', 'Assam', 'Nagaland', 'Meghalaya', 'Tripura', 'Arunachal Pradesh']);

const CRESCENT = { name: 'GOLDEN CRESCENT', sub: 'Afghanistan · Pakistan · Iran', at: [64.5, 31.5] as LonLat };
const TRIANGLE = { name: 'GOLDEN TRIANGLE', sub: 'Myanmar · Laos · Thailand', at: [99.5, 20.8] as LonLat };
const ANDES = { name: 'THE ANDES', sub: 'Colombia · Peru · Bolivia', at: [-74, 4] as LonLat };

const route = (prefix: string) => ROUTES.find((r) => r.name.startsWith(prefix))!;

function pick(s: Seizure): { source: Trace['source']; route: Route; corridor: string } | null {
  const st = s.location.state;
  const east = s.location.lon > 88;
  const ne = NORTH_EAST.has(st);
  const andaman = /andaman/i.test(st) || (!!s.atSea && east);
  const west = s.location.lon < 77.5;

  if (s.drugType === 'cocaine') return { source: ANDES, route: route('Andes'), corridor: 'SEA AND AIR TO INDIAN PORTS' };
  if (s.drugType !== 'heroin' && s.drugType !== 'opium' && s.drugType !== 'meth') return null;
  // A lab bust was made here, not moved here.
  if (supplyKind(s) === 'lab') return null;

  if (andaman) return { source: TRIANGLE, route: route('Myanmar → Andaman'), corridor: 'ANDAMAN SEA' };
  if (ne) return { source: TRIANGLE, route: route('Golden Triangle'), corridor: 'MYANMAR BORDER' };
  if (st === 'Gujarat' || (s.atSea && west && s.location.lat > 20)) return { source: CRESCENT, route: route('Makran coast → Gujarat'), corridor: 'ARABIAN SEA TO GUJARAT' };
  if (st === 'Maharashtra' || st === 'Goa') return { source: CRESCENT, route: route('Makran coast → Mumbai'), corridor: 'ARABIAN SEA TO MUMBAI' };
  if (st === 'Kerala' || st === 'Tamil Nadu' || st === 'Karnataka' || (s.atSea && west)) return { source: CRESCENT, route: route('Gulf of Oman'), corridor: 'ARABIAN SEA TO KERALA' };
  // Meth seized inland, away from the north-east, is most often made in India.
  if (s.drugType === 'meth') return null;
  return { source: CRESCENT, route: route('Golden Crescent'), corridor: 'PAKISTAN BORDER INTO PUNJAB' };
}

export function traceFor(s: Seizure): Trace | null {
  if (!Number.isFinite(s.location.lat) || !Number.isFinite(s.location.lon)) return null;
  const p = pick(s);
  if (!p) return null;
  const end: LonLat = [s.location.lon, s.location.lat];
  const dist = (a: LonLat, b: LonLat) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // Leave the route where it passes closest to the bust, so the line doesn't overshoot and double back.
  let closest = 0;
  p.route.pts.forEach((q, i) => { if (dist(q, end) < dist(p.route.pts[closest], end)) closest = i; });
  const pts = p.route.pts.slice(0, closest + 1);
  const path: LonLat[] = [];
  if (dist(p.source.at, pts[0]) > 1.5) path.push(p.source.at);
  path.push(...pts);
  while (path.length > 1 && dist(path[path.length - 1], end) < 1.2) path.pop();
  path.push(end);
  const vehicle: TraceVehicle = p.source === ANDES ? 'jet' : p.route.sea ? 'boat' : p.source === CRESCENT ? 'drone' : 'truck';
  return { ...p, path, vehicle };
}

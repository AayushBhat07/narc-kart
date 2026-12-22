/* Every bust must sit where its case file says it is.

   A case file names a city and state; the map puts the bust at its lat/lon.
   If the two disagree (a gazetteer entry with the wrong coordinates, say),
   clicking a place opens a case from somewhere else. This checks every
   record on both maps, and every place the scraper can write, against the
   site's own state borders. Points within ~15 km of their state count, for
   coasts and border towns. Run: node scripts/check-places.mjs */
import fs from 'node:fs';
import { feature, merge } from 'topojson-client';
import { geoContains } from 'd3-geo';

const root = new URL('..', import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, root)));

const india = read('src/components/map/india-districts.topojson');
const obj = india.objects['india-districts'];
const byState = new Map();
for (const g of obj.geometries) {
  const n = g.properties?.NAME_1 ?? '';
  if (!byState.has(n)) byState.set(n, []);
  byState.get(n).push(g);
}
const shapes = new Map([...byState].map(([n, gs]) => [n, { type: 'Feature', properties: {}, geometry: merge(india, gs) }]));

// The map's borders predate a few renames and splits.
const MAP_NAME = {
  Telangana: 'Andhra Pradesh',
  Odisha: 'Orissa',
  Uttarakhand: 'Uttaranchal',
  Ladakh: 'Jammu and Kashmir',
  'Dadra and Nagar Haveli and Daman and Diu': 'Dadra and Nagar Haveli',
};

const R = 0.15; // degrees, ~15 km
const near = (shape, lon, lat) =>
  [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R], [R, R], [R, -R], [-R, R], [-R, -R]]
    .some(([dx, dy]) => geoContains(shape, [lon + dx, lat + dy]));

const problems = [];
function check(where, name, state, lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  const shape = shapes.get(MAP_NAME[state] ?? state);
  if (!shape) return; // at sea, or a state the map doesn't draw
  if (!near(shape, lon, lat)) problems.push(`${where}: ${name}, ${state} is placed at ${lat},${lon}, outside ${state}`);
}

for (const s of read('public/data.json').seizures) check(`data.json ${s.id}`, s.city, s.state, s.lat, s.lon);
for (const s of read('public/data_raves.json').seizures) {
  const l = s.location ?? {};
  check(`data_raves.json ${s.id}`, l.city, l.state, l.lat, l.lon);
}
for (const s of read('public/data_newyear.json').seizures) check(`data_newyear.json ${s.id}`, s.city, s.state, s.lat, s.lon);
for (const c of read('../scripts/data/cities.json').cities) check('cities.json', c.name, c.state, c.lat, c.lon);

if (problems.length) {
  console.error(`${problems.length} misplaced:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('places OK: every bust sits in its own state');

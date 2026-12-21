import type { Topology } from 'topojson-specification';
import worldUrl from 'world-atlas/countries-50m.json?url';

/* The map's two outline files, about 1.6 MB together. main.tsx starts this
   download as the page opens, so it runs alongside the app and three.js
   instead of waiting for the map code to arrive first. */

let files: Promise<[Topology, Topology]> | null = null;

const get = (url: string, what: string) =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${what}: HTTP ${r.status}`);
    return r.json() as Promise<Topology>;
  });

export function loadMapFiles() {
  files ??= Promise.all([
    get(worldUrl, 'world map'),
    get(`${import.meta.env.BASE_URL}india-districts.topojson`, 'India map'),
  ]).catch((e) => {
    files = null; // let a remount try again
    throw e;
  });
  return files;
}

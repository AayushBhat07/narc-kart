import type { Topology } from 'topojson-specification';
import worldUrl from 'world-atlas/countries-50m.json?url';
import indiaUrl from './india-districts.topojson?url';

/* The map's two outline files, about 1.6 MB together. Both are hashed /assets
   files: index.html preloads them (the plugin in vite.config.ts matches these
   names), so the download runs alongside the app instead of after the map code. */

let files: Promise<[Topology, Topology]> | null = null;

const get = (url: string, what: string) =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${what}: HTTP ${r.status}`);
    return r.json() as Promise<Topology>;
  });

export function loadMapFiles() {
  files ??= Promise.all([
    get(worldUrl, 'world map'),
    get(indiaUrl, 'India map'),
  ]).catch((e) => {
    files = null; // let a remount try again
    throw e;
  });
  return files;
}

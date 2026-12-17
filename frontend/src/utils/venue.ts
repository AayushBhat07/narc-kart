import type { Seizure } from '../types';

/* Festival busts by the kind of place they happened. The festival dataset's
   event name is carried in `caseNo` and its headline in `description`
   (see the rave adapter in App.tsx). */

export type VenueKind = 'stage' | 'club' | 'villa' | 'beach' | 'cruise' | 'ring';

const RULES: [VenueKind, RegExp][] = [
  ['cruise', /cruise/],
  ['stage', /concert|festival|sunburn|\bedm\b|nesco|9x9/],
  ['club', /nightclub|\bclub|\bpub\b/],
  ['villa', /villa|farmhouse|apartment|suite/],
  ['ring', /darknet|darkweb|supply|racket|trafficking|cartel|network|parcel|laundering|\blab\b/],
  ['beach', /beach|anjuna|vagator|siolim|goa/],
];

/** The venue a festival bust happened at; a house or private party when nothing else fits. */
export function venueKind(s: Seizure): VenueKind {
  const text = `${s.caseNo ?? ''} ${s.description ?? ''}`.toLowerCase();
  return RULES.find(([, r]) => r.test(text))?.[0] ?? 'villa';
}

export const VENUE_LABEL: Record<VenueKind, string> = {
  stage: 'FESTIVAL STAGE',
  club: 'NIGHTCLUB',
  villa: 'VILLA PARTY',
  beach: 'BEACH PARTY',
  cruise: 'CRUISE',
  ring: 'SUPPLY RING',
};

/* Shareable views. The URL hash says what is open:
     #/case/<id>      a case file (the map flies to it)
     #/state/<name>   a state raised on the map
     #/tab/<tab>      a side panel
   /case/<id> is also a static page (written at build time) whose link
   preview names the bust; it forwards to #/case/<id>. */

export type View =
  | { kind: 'case'; id: string }
  | { kind: 'state'; name: string }
  | { kind: 'tab'; tab: string }
  | { kind: 'home' };

export function parseView(hash: string, path = '/'): View {
  const fromPath = path.match(/^\/case\/([^/]+)\/?$/);
  if (fromPath) return { kind: 'case', id: decodeURIComponent(fromPath[1]) };
  const m = hash.match(/^#\/(case|state|tab)\/(.+)$/);
  if (!m) return { kind: 'home' };
  const value = decodeURIComponent(m[2]);
  if (m[1] === 'case') return { kind: 'case', id: value };
  if (m[1] === 'state') return { kind: 'state', name: value };
  return { kind: 'tab', tab: value };
}

export function viewHash(v: View): string {
  switch (v.kind) {
    case 'case': return `#/case/${encodeURIComponent(v.id)}`;
    case 'state': return `#/state/${encodeURIComponent(v.name)}`;
    case 'tab': return `#/tab/${v.tab}`;
    default: return '';
  }
}

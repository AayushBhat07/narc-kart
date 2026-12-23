import { useEffect, useMemo, useRef, useState } from 'react';
import type { Seizure } from '../types';
import { FlatMap, HAS_MODELS, type CountryTotal, type MapLayers, type MapScope, type StateSummary } from './map/FlatMap';
import { traceFor, type Trace } from '../utils/trace';
import { formatHaul, drugLabel } from '../utils/haul';
import { ProducerCard } from './ProducerCard';
import { NewYearWatch } from './NewYearWatch';
import type { Watch } from '../utils/newYearWatch';
import type { Producer } from './map/geo';
import styles from './SeizureMap.module.css';

/* The site's map: a flat 3D table of India and the world (see map/FlatMap.ts).
   This wrapper owns the HUD around it: scope and layer toggles, the focused
   state's chip and the legend. Selection stays with the App, which opens the
   case file; the map flies to whatever is selected. */

interface Props {
  seizures: Seizure[];
  selected: Seizure | null;
  onSelect: (s: Seizure) => void;
  /** Close the case file: the map moved somewhere it doesn't belong. */
  onDeselect?: () => void;
  mode?: 'main' | 'rave';
  /** A side panel covers the right of the map. */
  panelOpen?: boolean;
  /** Seizures that just appeared in timeline playback: their markers pulse. */
  pulseIds?: ReadonlySet<string>;
  /** Records added in the last 7 days: marked NEW on the map. */
  freshIds?: ReadonlySet<string>;
  /** Timeline playback is open: watch from above India. */
  timeline?: boolean;
  /** Asks the map to fly to a producer country (from the supply panel). */
  showProducer?: { country: string; at: number } | null;
  /** Asks the map to raise a state (from a shared link); null closes it. */
  focusState?: { name: string | null; at: number } | null;
  /** The raised state changed (by a click or a request). */
  onFocusChange?: (name: string | null) => void;
  /** Festival map, Dec 20 to Jan 2: the NEW YEAR WATCH towers and strip. */
  watch?: Watch | null;
  /** Countries with UNODC seizure totals: their blocks rise on the main map. */
  countries?: CountryTotal[];
}

const formatKg = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)}T` : `${Math.round(kg * 10) / 10}KG`);

const GLYPH_SEA = 'M1 7h14l-3 4H3z M5 3h4v4H5z M6.5 0h1v3h-1z';
const GLYPH_LAB = 'M6 0h4v1H9.5v3l4 8h-11l4-8V1H6z';
const Glyph = ({ d }: { d: string }) => (
  <svg className={styles.glyph} viewBox="0 0 16 12" aria-hidden="true"><path d={d} /></svg>
);

export function SeizureMap({ seizures, selected, onSelect, onDeselect, mode = 'main', panelOpen = false, pulseIds, freshIds, timeline = false, showProducer, focusState, onFocusChange, watch = null, countries }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<FlatMap | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onDeselectRef = useRef(onDeselect);
  onDeselectRef.current = onDeselect;
  const onFocusRef = useRef(onFocusChange);
  onFocusRef.current = onFocusChange;
  const [scope, setScope] = useState<MapScope>('india');
  const [focus, setFocus] = useState<StateSummary | null>(null);
  const [layers, setLayers] = useState<MapLayers>({ ports: true, labs: true, routes: true });
  const [status, setStatus] = useState<'loading' | 'ready' | string>('loading');
  const [trace, setTrace] = useState<{ info: Trace; step: number } | null>(null);
  const lastRoute = useRef<string | null>(null);
  const [producer, setProducer] = useState<Producer | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const map = new FlatMap(
      el,
      {
        onSelect: (s) => onSelectRef.current(s),
        onDeselect: () => onDeselectRef.current?.(),
        onFocus: (f) => { setFocus(f); onFocusRef.current?.(f?.name ?? null); },
        onScope: setScope,
        onLoad: () => setStatus('ready'),
        onError: (m) => setStatus(m),
        onTraceStop: () => setTrace((t) => t && { ...t, step: 2 }),
        onProducer: setProducer,
      },
      { callout: styles.callout, list: styles.cityList, source: styles.source, tip: styles.tip, overlay: styles.overlay, tag: styles.modelTag },
    );
    mapRef.current = map;
    return () => {
      map.dispose();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => { mapRef.current?.setData(seizures, mode); }, [seizures, mode]);
  useEffect(() => { mapRef.current?.setPulse(pulseIds); }, [pulseIds]);
  useEffect(() => { mapRef.current?.setFresh(freshIds); }, [freshIds]);
  useEffect(() => { mapRef.current?.setLayers(layers); }, [layers]);
  useEffect(() => { mapRef.current?.setPanelOpen(panelOpen); }, [panelOpen]);
  const watchMarks = useMemo(
    () => (watch && mode === 'rave'
      ? { now: watch.nowCities, last: watch.lastCities, live: watch.now.filter((s) => watch.live.has(s.id)).map((s) => s.location) }
      : null),
    [watch, mode],
  );
  useEffect(() => { mapRef.current?.setWatch(watchMarks); }, [watchMarks]);
  useEffect(() => { mapRef.current?.setCountries(mode === 'main' ? countries ?? [] : []); }, [countries, mode]);

  const playTrace = (s: Seizure, info: Trace) => {
    setTrace({ info, step: 0 });
    mapRef.current?.trace(s, info.path, (step) => setTrace((t) => t && { ...t, step }));
  };

  // Wait for the map files, so a selection made while loading still flies.
  // A bust whose drug came in from abroad plays its source-to-bust trace,
  // unless the last one shown took the same route (browsing Punjab heroin
  // busts would otherwise replay the same flight every click).
  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map) return;
    const info = selected && mode === 'main' && !timeline ? traceFor(selected) : null;
    if (!selected || !info) {
      setTrace(null);
      if (!selected) lastRoute.current = null;
      map.setSelected(selected);
      return;
    }
    const fresh = info.route.name !== lastRoute.current;
    lastRoute.current = info.route.name;
    if (fresh) playTrace(selected, info);
    else {
      setTrace({ info, step: 2 });
      map.setSelected(selected);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, status]);
  useEffect(() => { if (timeline) mapRef.current?.showIndia(); }, [timeline]);
  useEffect(() => { if (showProducer) mapRef.current?.showProducer(showProducer.country); }, [showProducer]);
  useEffect(() => { if (status === 'ready' && focusState) mapRef.current?.focusStateByName(focusState.name); }, [focusState, status]);

  const isMain = mode === 'main';
  const toggle = (k: keyof MapLayers) => setLayers((l) => ({ ...l, [k]: !l[k] }));

  return (
    <div className={styles.root} data-mode={mode}>
      <div
        ref={hostRef}
        className={styles.canvas}
        role="application"
        aria-label="3D map of India: states raised by the drugs seized there, with city markers, sea, air and lab busts and trafficking routes"
      />

      {status !== 'ready' && (
        <div className={styles.status} role="status">
          {status === 'loading' ? 'LOADING MAP…' : `MAP FAILED TO LOAD: ${status}`}
        </div>
      )}

      <div className={styles.tools} role="toolbar" aria-label="Map controls">
        {isMain && (
          <>
            <button type="button" aria-pressed={scope === 'world'} onClick={() => mapRef.current?.setScope('world')}>WORLD</button>
            <button type="button" aria-pressed={scope === 'india'} onClick={() => mapRef.current?.setScope('india')}>INDIA</button>
            {HAS_MODELS.main && (
              <>
                <button type="button" aria-pressed={layers.ports} onClick={() => toggle('ports')}><Glyph d={GLYPH_SEA} />PORTS</button>
                <button type="button" aria-pressed={layers.labs} onClick={() => toggle('labs')}><Glyph d={GLYPH_LAB} />LABS</button>
              </>
            )}
            <button type="button" aria-pressed={layers.routes} onClick={() => toggle('routes')}>ROUTES</button>
          </>
        )}
        <button type="button" onClick={() => mapRef.current?.reset()}>RESET</button>
      </div>

      {watch && mode === 'rave' && !focus && status === 'ready' && <NewYearWatch watch={watch} onSelect={onSelect} />}

      {focus && (
        <div className={styles.chip}>
          <span>{focus.name.toUpperCase()}</span>
          <b>{focus.kg > 0 ? `${formatKg(focus.kg)} seized · ` : ''}{focus.count.toLocaleString('en-IN')} {focus.count === 1 ? 'bust' : 'busts'}{focus.year ? ` in ${focus.year} · UNODC` : ''}</b>
          <button type="button" aria-label="Close state" onClick={() => mapRef.current?.focusStateByName(null)}>×</button>
        </div>
      )}

      {trace && selected && (
        <div className={styles.trace} role="status" aria-live="polite">
          <ol>
            <li data-on={trace.step >= 0 ? '' : undefined} data-now={trace.step === 0 ? '' : undefined}>
              <span>01 PRODUCED</span>
              <b>{trace.info.source.name}</b>
              <small>{trace.info.source.sub}</small>
            </li>
            <li data-on={trace.step >= 1 ? '' : undefined} data-now={trace.step === 1 ? '' : undefined}>
              <span>02 MOVED</span>
              <b>{trace.info.corridor}</b>
            </li>
            <li data-on={trace.step >= 2 ? '' : undefined} data-now={trace.step === 2 ? '' : undefined}>
              <span>03 SEIZED</span>
              <b>{selected.location.city.toUpperCase()}</b>
              <small>{formatHaul(selected)} {drugLabel(selected)} · {selected.date}</small>
            </li>
          </ol>
          <p>
            LIKELY ROUTE, FROM PUBLIC REPORTING
            <button type="button" onClick={() => playTrace(selected, trace.info)}>↻ REPLAY</button>
          </p>
        </div>
      )}

      {producer && isMain && !selected && (
        <ProducerCard producer={producer} seizures={seizures} onClose={() => mapRef.current?.closeProducer()} />
      )}

      {!selected && !timeline && !producer && (
        <div className={styles.legend} aria-hidden="true">
          <i><span className={styles.wall} />STATE HEIGHT = DRUGS SEIZED THERE</i>
          <i><span className={styles.dot} />CITY · DOT COLOUR = BIGGEST BUST</i>
          {HAS_MODELS[mode] && <i><Glyph d={GLYPH_SEA} />CLICK A STATE TO OPEN ITS {isMain ? 'BOATS · SHIPS · JETS · LABS' : 'STAGES · CLUBS · VILLAS · BEACHES'}</i>}
          {isMain && <i><span className={styles.hatch} />RED = WHERE COCA AND OPIUM ARE GROWN · CLICK ONE TO SEE ITS CROP</i>}
          {isMain && !!countries?.length && <i><span className={styles.wall} />OTHER COUNTRIES = SEIZURES GOVERNMENTS REPORTED TO UNODC · CLICK ONE FOR ITS 10 KG+ BUSTS</i>}
          <i>DRAG TO MOVE · SCROLL TO ZOOM · RIGHT-DRAG TO TILT</i>
        </div>
      )}
    </div>
  );
}

export default SeizureMap;

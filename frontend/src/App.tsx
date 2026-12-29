/* Hallmark · genre: tactical ops-center · macrostructure: war-room · design-system: DESIGN.md */
import { useState, useCallback, useMemo, useEffect, useRef, lazy, Suspense } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FilterPanel } from './components/FilterPanel';

import { IntelPanel } from './components/IntelPanel';
import { NetworkPanel } from './components/NetworkPanel';
import { TerminalPanel } from './components/TerminalPanel';
import { TrendingPanel } from './components/TrendingPanel';
import { BustsPanel } from './components/BustsPanel';
import { AgencyPanel } from './components/AgencyPanel';
import { ComparePanel } from './components/ComparePanel';
import { SeizurePopup } from './components/SeizurePopup';
import { OfflineBadge } from './components/OfflineBadge';
import { Clock } from './components/Clock';
import { RavePanel } from './components/RavePanel';
import { SupplyPanel } from './components/SupplyPanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TimelineBar } from './components/TimelineBar';
import { useApi, applyFilterState } from './hooks/useApi';
import { useTimeline } from './hooks/useTimeline';
import { useRaveData } from './hooks/useRaveData';
import { useAttractMode } from './hooks/useAttractMode';
import { Seizure } from './types';
import { loadSeaBusts } from './utils/supply';
import { buildWatch, isPartyBust, loadNewYearBusts, watchForced, watchWindow } from './utils/newYearWatch';
import { loadWorld, statsOf, type WorldData } from './utils/world';
import { formatHaul, haulWeight, drugLabel } from './utils/haul';

import { sweepOf, shortDay } from './utils/freshness';
import { parseView, viewHash, type View } from './utils/deepLink';
import './styles/global.css';
import styles from './App.module.css';

// three.js is heavy; keep it out of the first chunk.
const SeizureMap = lazy(() => import('./components/SeizureMap'));

type Tab = 'radar' | 'intel' | 'network' | 'terminal' | 'trending' | 'busts' | 'supply' | 'agency' | 'compare' | 'rave';
const TABS: readonly string[] = ['radar', 'intel', 'network', 'terminal', 'trending', 'busts', 'supply', 'agency', 'compare', 'rave'];

function getSeverityClass(kg: number) {
  if (kg > 100) return styles['sev--critical'];
  if (kg > 10) return styles['sev--high'];
  return styles['sev--low'];
}

function severityLabel(kg: number) {
  if (kg > 100) return 'CRIT';
  if (kg > 10) return 'HIGH';
  return 'LOW';
}

function TickerItem({ seizure, onSelect, fresh }: { seizure: Seizure; onSelect: (s: Seizure) => void; fresh: boolean }) {
  const kg = haulWeight(seizure);
  return (
    <button type="button" className={styles.tickerItem} onClick={() => onSelect(seizure)} tabIndex={-1}>
      {fresh && <span className={styles.newTag}>NEW</span>}
      <span className={`${styles.sev} ${getSeverityClass(kg)}`}>{severityLabel(kg)}</span>
      <span className={styles.loc}>{seizure.location.city.toUpperCase()}</span>
      <span className={styles.drug}>{drugLabel(seizure)}</span>
      <span className={styles.sep}>·</span>
      <span>{formatHaul(seizure)}</span>
    </button>
  );
}

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('radar');
  const [showFilters, setShowFilters] = useState(false);
  const [selectedSeizure, setSelectedSeizure] = useState<Seizure | null>(null);

  const { seizures, allSeizures, stats, filters, applyFilters, resetFilters, isOffline, lastUpdate, error, loading } = useApi();
  const { data: raveData, loading: raveLoading } = useRaveData();
  const sweep = useMemo(() => sweepOf(allSeizures), [allSeizures]);

  // Hand-curated busts at sea: shown on the main map and in the supply panel.
  const [seaBusts, setSeaBusts] = useState<Seizure[]>([]);
  const [seaReady, setSeaReady] = useState(false);
  useEffect(() => {
    loadSeaBusts()
      .then(setSeaBusts)
      .catch((err) => console.warn('[map] sea busts failed to load', err))
      .finally(() => setSeaReady(true));
  }, []);
  // The world layer (UNODC): every country's totals raise its block; a country's busts load when it is opened.
  const [world, setWorld] = useState<WorldData | null>(null);
  useEffect(() => {
    loadWorld()
      .then(setWorld)
      .catch((err) => console.warn('[map] world seizures failed to load', err));
  }, []);
  const [focusName, setFocusName] = useState<string | null>(null);
  const countryBusts = useMemo(
    () => (world && focusName ? applyFilterState(world.busts.filter((s) => s.country === focusName), filters) : []),
    [world, focusName, filters]
  );
  const mainMapSeizures = useMemo(
    () => [...seizures, ...applyFilterState(seaBusts, filters), ...countryBusts],
    [seizures, seaBusts, filters, countryBusts]
  );
  // An opened country takes over the header stats and the side panels.
  const openCountry = !!world && !!focusName && world.countries.some((c) => c.name === focusName);
  const scopeSeizures = openCountry ? countryBusts : seizures;
  const scopeStats = useMemo(() => (openCountry ? statsOf(countryBusts) : stats), [openCountry, countryBusts, stats]);
  // The map also shows every country's top 2-3 cities; panels stay on the busts above.
  const mainMapWithWorld = useMemo(() => {
    if (!world) return mainMapSeizures;
    const open = new Set(countryBusts.map((s) => s.id));
    return [...mainMapSeizures, ...applyFilterState(world.headliners, filters).filter((s) => !open.has(s.id))];
  }, [world, mainMapSeizures, countryBusts, filters]);
  // NEW YEAR WATCH (festival tab, Dec 20 to Jan 2; ?nyw shows it any day).
  const [watchWin] = useState(() => watchWindow(Date.now(), watchForced()));
  const [newYearBusts, setNewYearBusts] = useState<Seizure[]>([]);
  useEffect(() => {
    if (!watchWin.active) return;
    loadNewYearBusts()
      .then(setNewYearBusts)
      .catch((err) => console.warn('[watch] party-season busts failed to load', err));
  }, [watchWin.active]);

  /** Set by the supply panel: the map flies to where a crop is grown. */
  const [producer, setProducer] = useState<{ country: string; at: number } | null>(null);

  // Project the rave dataset into the standard Seizure shape so we can render
  // them on the same map. Rave seizures may have a slightly different field
  // set; this adapter normalises them.
  const raveSeizures: Seizure[] = useMemo(() => {
    if (!raveData?.seizures) return [];
    return raveData.seizures
      .filter((r) => {
        const lat = r.location?.lat;
        const lon = r.location?.lon;
        return typeof lat === 'number' && typeof lon === 'number' && !isNaN(lat) && !isNaN(lon);
      })
      .map((r) => ({
        id: r.id,
        location: {
          city: r.location?.city ?? '',
          state: r.location?.state ?? '',
          lat: r.location.lat as number,
          lon: r.location.lon as number,
        },
        drugType: 'other' as const,
        quantityKg: r.quantityKg,
        date: r.date,
        source: { name: r.source ?? '', url: r.sourceUrl ?? '' },
        agency: r.agency ?? '',
        images: [],
        caseNo: r.eventName ?? '',   // stash event name so modal could use it
        description: r.headline ?? '',
      }));
  }, [raveData]);

  // Timeline playback runs over the filtered data, but it sets the dates
  // itself, so the time-period filter is set aside while it's open.
  const timelineSeizures = useMemo(
    () => applyFilterState(allSeizures, { ...filters, timePeriod: 'all' }),
    [allSeizures, filters]
  );
  const timeline = useTimeline(timelineSeizures);
  const { open: timelineOpen, close: closeTimeline, pause: pauseTimeline } = timeline;

  // Every party bust the site knows of: the daily feed's, the festival file's and the hand-checked ones.
  const watch = useMemo(
    () => (watchWin.active ? buildWatch([...allSeizures.filter(isPartyBust), ...raveSeizures, ...newYearBusts], watchWin) : null),
    [watchWin, allSeizures, raveSeizures, newYearBusts]
  );
  // During the watch the festival map also shows this season's party busts, so each tower has its case files.
  const festivalSeizures = useMemo(() => {
    if (!watch) return raveSeizures;
    const have = new Set(raveSeizures.map((s) => s.id));
    return [...raveSeizures, ...watch.now.filter((s) => !have.has(s.id))];
  }, [watch, raveSeizures]);

  const isRave = activeTab === 'rave';
  const showTimeline = timelineOpen && !isRave;
  const mapSeizures = isRave ? festivalSeizures : showTimeline ? timeline.visible : mainMapWithWorld;

  // The festival map has its own data: leaving the main map ends playback.
  useEffect(() => {
    if (isRave) closeTimeline();
  }, [isRave, closeTimeline]);

  // Opening a case file (marker, ticker, panel) pauses playback on that month.
  const selectSeizure = useCallback((s: Seizure) => {
    pauseTimeline();
    setSelectedSeizure(s);
  }, [pauseTimeline]);

  const toggleTimeline = useCallback(() => {
    if (timelineOpen) {
      closeTimeline();
    } else {
      setActiveTab('radar');
      timeline.start();
    }
  }, [timelineOpen, closeTimeline, timeline]);

  // Drop the selection when it's no longer on the map (filters / tab switch).
  useEffect(() => {
    if (selectedSeizure && !mapSeizures.some((s) => s.id === selectedSeizure.id)) {
      setSelectedSeizure(null);
    }
  }, [mapSeizures, selectedSeizure]);

  const closeCaseFile = useCallback(() => setSelectedSeizure(null), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelectedSeizure(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A trackpad pinch would zoom the whole page and push the HUD and case file
  // off screen. Chromium sends it as ctrl+wheel, Safari as gesture events.
  // Blocking the default leaves the event to reach the map, which zooms
  // itself; keyboard zoom (Cmd/Ctrl +) still works and reflows the layout.
  // If the page is already zoomed (browsers restore it on reload), a pinch
  // out is let through so it can be undone instead of staying stuck.
  useEffect(() => {
    const pageZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      if (pageZoomed() && e.deltaY > 0) {
        e.stopPropagation(); // keep the map's controls from cancelling it
        return;
      }
      e.preventDefault();
    };
    const onGesture = (e: Event) => { if (!pageZoomed()) e.preventDefault(); };
    window.addEventListener('wheel', onWheel, { passive: false, capture: true });
    window.addEventListener('gesturestart', onGesture);
    window.addEventListener('gesturechange', onGesture);
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true });
      window.removeEventListener('gesturestart', onGesture);
      window.removeEventListener('gesturechange', onGesture);
    };
  }, []);

  const closePanel = useCallback(() => setActiveTab('radar'), []);

  // ── Shareable links: the URL hash mirrors what is open (utils/deepLink.ts) ──
  const [focusRequest, setFocusRequest] = useState<{ name: string | null; at: number } | null>(null);
  const routed = useRef(false);

  const applyView = useCallback((v: View) => {
    if (v.kind === 'case') {
      const main = [...allSeizures, ...seaBusts].find((s) => s.id === v.id);
      const rave = main ? undefined : [...raveSeizures, ...newYearBusts].find((s) => s.id === v.id);
      const hit = main ?? rave;
      if (!hit) return;
      setActiveTab(rave ? 'rave' : 'radar');
      // A shared case may be outside the current filters: clear them so it shows.
      if (main && !mainMapSeizures.some((s) => s.id === hit.id)) resetFilters();
      selectSeizure(hit);
    } else if (v.kind === 'tab' && TABS.includes(v.tab)) {
      setSelectedSeizure(null);
      setActiveTab(v.tab as Tab);
    } else if (v.kind === 'state') {
      setSelectedSeizure(null);
      setActiveTab('radar');
      setFocusRequest({ name: v.name, at: Date.now() });
    } else {
      setSelectedSeizure(null);
      setActiveTab('radar');
      setFocusRequest({ name: null, at: Date.now() });
    }
  }, [allSeizures, seaBusts, raveSeizures, newYearBusts, mainMapSeizures, resetFilters, selectSeizure]);

  // Open the linked view once every dataset a link can point into has loaded.
  useEffect(() => {
    if (routed.current || !allSeizures.length || !seaReady || raveLoading) return;
    routed.current = true;
    const v = parseView(window.location.hash, window.location.pathname);
    if (window.location.pathname !== '/') window.history.replaceState(null, '', `/${viewHash(v)}`);
    if (v.kind !== 'home') applyView(v);
  }, [allSeizures, seaReady, raveLoading, applyView]);

  // Back/forward or a pasted link in the same tab.
  useEffect(() => {
    const onHash = () => applyView(parseView(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [applyView]);

  // Keep the hash in step with what is open, without adding history entries.
  useEffect(() => {
    if (!routed.current) return;
    const v: View = selectedSeizure
      ? { kind: 'case', id: selectedSeizure.id }
      : activeTab !== 'radar'
        ? { kind: 'tab', tab: activeTab }
        : focusName ? { kind: 'state', name: focusName } : { kind: 'home' };
    const hash = viewHash(v);
    if (hash !== window.location.hash) {
      window.history.replaceState(null, '', hash || window.location.pathname + window.location.search);
    }
  }, [selectedSeizure, activeTab, focusName]);

  // Leaderboard row → back to the map, which flies to the selection and opens its case file.
  const selectFromPanel = useCallback((s: Seizure) => {
    selectSeizure(s);
    setActiveTab('radar');
  }, [selectSeizure]);

  const showProducer = useCallback((country: string) => {
    setProducer({ country, at: Date.now() });
    setActiveTab('radar');
  }, []);

  // Attract mode: after a quiet spell the map tours the biggest recent busts.
  const attract = useAttractMode({
    canStart: activeTab === 'radar' && !selectedSeizure && !showTimeline && !showFilters && allSeizures.length > 0,
    seizures: mainMapSeizures,
    show: selectSeizure,
    finish: useCallback(() => {
      setSelectedSeizure(null);
      setFocusRequest({ name: null, at: Date.now() });
    }, []),
  });

  const panelProps = useMemo(
    () => ({ seizures: scopeSeizures, stats: scopeStats, onClose: closePanel }),
    [scopeSeizures, scopeStats, closePanel]
  );

  // Latest seizures, doubled for the seamless marquee loop.
  const tickerItems = useMemo(() => {
    const latest = [...seizures].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
    return [...latest, ...latest];
  }, [seizures]);

  const panelComponent = useMemo(() => {
    switch (activeTab) {
      case 'intel':    return <IntelPanel {...panelProps} />;
      case 'network':  return <NetworkPanel {...panelProps} />;
      case 'trending': return <TrendingPanel {...panelProps} />;
      case 'busts':    return <BustsPanel {...panelProps} onSelect={selectFromPanel} />;
      case 'supply':   return <SupplyPanel seizures={mainMapSeizures} onClose={closePanel} onSelect={selectFromPanel} onProducer={showProducer} />;
      case 'agency':   return <AgencyPanel {...panelProps} />;
      case 'compare':  return <ComparePanel {...panelProps} />;
      case 'terminal': return <TerminalPanel seizures={seizures} onClose={closePanel} />;
      case 'rave':     return <RavePanel onClose={closePanel} watch={watch} onSelect={selectSeizure} />;
      default:         return null;
    }
  }, [activeTab, panelProps, seizures, mainMapSeizures, closePanel, selectFromPanel, showProducer]);

  // During playback the header counts what's on the map so far.
  const counted = showTimeline ? timeline.visible : scopeSeizures;
  const totalSeizures = counted.length;
  const totalKg = counted.reduce((s, sz) => s + (sz.quantityKg || 0), 0);
  const topState = scopeStats?.byState
    ? Object.entries(scopeStats.byState).sort((a, b) => b[1] - a[1])[0]?.[0]
    : '—';

  return (
    <div
      className={styles.shell}
      data-mode={isRave ? 'rave' : undefined}
      data-panel-open={activeTab !== 'radar' ? '' : undefined}
      data-timeline={showTimeline ? '' : undefined}
    >

      {/* ── Loading ─────────────────────────────────── */}
      {loading && seizures.length === 0 && !error && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 200,
          background: 'var(--bg-primary)', display: 'flex',
          alignItems: 'center', justifyContent: 'center',
          flexDirection: 'column', gap: '16px'
        }}>
          <div style={{
            fontFamily: 'var(--font-mono)', fontSize: '11px',
            letterSpacing: '0.2em', color: 'var(--accent)',
            animation: 'pulse 1.5s ease-in-out infinite'
          }}>
            LOADING INTELLIGENCE FEED...
          </div>
        </div>
      )}

      {/* ── Map Layer ───────────────────────────────── */}
      <div className={styles.mapLayer}>
        <ErrorBoundary label="MAP">
          <Suspense fallback={null}>
            <SeizureMap
              seizures={mapSeizures}
              selected={selectedSeizure}
              onSelect={selectSeizure}
              onDeselect={closeCaseFile}
              mode={isRave ? 'rave' : 'main'}
              panelOpen={activeTab !== 'radar'}
              pulseIds={showTimeline ? timeline.fresh : undefined}
              freshIds={showTimeline || isRave ? undefined : sweep.fresh}
              timeline={showTimeline}
              showProducer={producer}
              focusState={focusRequest}
              onFocusChange={setFocusName}
              watch={isRave ? watch : null}
              countries={world?.countries}
            />
          </Suspense>
        </ErrorBoundary>
      </div>

      {/* ── Classified Watermark / Kaleidoscope badge ───── */}
      <div className={styles.classifiedWatermark} aria-hidden="true">
        <div className={styles.classifiedStamp}>CLASSIFIED</div>
      </div>
      <div className={styles.raveBadge} aria-hidden="true">
        <div className={styles.raveBadgeRing} />
        <div className={styles.raveBadgeRing} />
        <div className={styles.raveBadgeCore} />
      </div>

      {/* ── Top HUD Bar ──────────────────────────────── */}
      <header className={styles.hudTop} role="banner">
        <div className={styles.hudLogo}>
          <div className={styles.hudLogoMark} aria-hidden="true">NK</div>
          <div className={styles.hudLogoText}>
            <span className={styles.hudLogoName}>NARC KART</span>
            <span className={styles.hudLogoSub}>OPS CENTER</span>
          </div>
        </div>

        <div className={styles.hudStats} aria-label="Key statistics">
          <div className={styles.hudStat}>
            <span className={styles.hudStatValue}>{totalSeizures.toLocaleString()}</span>
            <span className={styles.hudStatLabel}>SEIZURES</span>
          </div>
          <div className={styles.hudStat}>
            <span className={styles.hudStatValue}>
              {totalKg >= 1000 ? `${(totalKg / 1000).toFixed(1)}T` : `${Math.round(totalKg)}KG`}
            </span>
            <span className={styles.hudStatLabel}>VOLUME</span>
          </div>
          <div className={`${styles.hudStat} ${styles['hudStat--accent']}`}>
            <span className={styles.hudStatValue}>{topState}</span>
            <span className={styles.hudStatLabel}>{openCountry ? 'TOP REGION' : 'TOP STATE'}</span>
          </div>
          {sweep.last && (
            <div
              className={`${styles.hudStat} ${styles.hudSweep}`}
              title={`Updated daily from news reports. NEW = added in the last 7 days. Last sweep with new busts ${shortDay(sweep.last)}; next ${sweep.next.toLocaleString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', hour: 'numeric', timeZone: 'Asia/Kolkata' })} IST.`}
            >
              {sweep.fresh.size > 0 && <span className={styles.hudStatValue}>+{sweep.fresh.size}</span>}
              <span className={styles.hudStatLabel}>
                {sweep.fresh.size > 0 ? 'NEW' : ''}
                <span className={sweep.fresh.size > 0 ? styles.hudSweepDay : undefined}>
                  {sweep.fresh.size > 0 ? ' · ' : ''}SWEEP {shortDay(sweep.last)}
                </span>
                <span className={styles.hudSweepNext}> · NEXT {shortDay(sweep.next)}</span>
              </span>
            </div>
          )}
        </div>

        <div className={styles.hudRight}>
          <Clock />
          <div className={styles.hudStatus} role="status" aria-label="System status">
            <div className={styles.hudStatusDot} aria-hidden="true" />
            <span className={styles.hudStatusText}>ONLINE</span>
          </div>
        </div>
      </header>

      {/* ── Left Icon Rail ───────────────────────────── */}
      <nav className={styles.iconRail} role="navigation" aria-label="Main navigation">
        {([
          { id: 'radar',    icon: '◉', label: 'RADAR' },
          { id: 'intel',    icon: '◈', label: 'INTEL' },
          { id: 'network',  icon: '⬡', label: 'NETWORK' },
          { id: 'trending', icon: '▲', label: 'TRENDING' },
          { id: 'busts',    icon: '◆', label: 'BUSTS' },
          { id: 'supply',   icon: '⚓', label: 'SUPPLY' },
          { id: 'agency',   icon: '◎', label: 'AGENCY' },
          { id: 'compare',  icon: '⊞', label: 'COMPARE' },
          { id: 'rave',     icon: '✺', label: 'FESTIVAL' },
          { id: 'terminal', icon: '▣', label: 'TERMINAL' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            className={`${styles.railBtn} ${activeTab === tab.id ? styles.active : ''}`}
            onClick={() => setActiveTab(tab.id as Tab)}
            aria-pressed={activeTab === tab.id}
            aria-label={tab.label}
          >
            {tab.icon}
            <span className={styles.railTooltip}>{tab.label}</span>
          </button>
        ))}

        {/* Timeline and filter buttons at the bottom of the rail */}
        <div style={{ flex: 1 }} />
        <button
          className={`${styles.railBtn} ${showTimeline ? styles.active : ''}`}
          onClick={toggleTimeline}
          aria-pressed={showTimeline}
          aria-label="Timeline playback"
          style={{ fontSize: 14 }}
        >
          ◷
          <span className={styles.railTooltip}>TIMELINE</span>
        </button>
        <button
          className={`${styles.railBtn} ${showFilters ? styles.active : ''}`}
          onClick={() => setShowFilters(f => !f)}
          aria-pressed={showFilters}
          aria-label="Filters"
          style={{ fontSize: 14 }}
        >
          ⚙
          <span className={styles.railTooltip}>FILTERS</span>
        </button>
      </nav>

      {/* ── Main Viewport ────────────────────────────── */}
      <main className={styles.mainViewport} role="main">
        {activeTab !== 'radar' && (
          <aside className={styles.viewportPanel} role="complementary" aria-label="Panel">
            <ErrorBoundary label={activeTab.toUpperCase()} resetKeys={[activeTab]}>
              {panelComponent}
            </ErrorBoundary>
          </aside>
        )}
      </main>

      {/* ── Bottom Ticker ───────────────────────────── */}
      <div className={styles.ticker} role="marquee" aria-label="Live seizure feed" aria-live="off">
        <div className={styles.tickerLabel}>
          <div className={styles.tickerLabelDot} aria-hidden="true" />
          <span className={styles.tickerLabelText}>LIVE</span>
        </div>
        <div className={styles.tickerTrack} aria-hidden="true">
          <div className={styles.tickerScroll}>
            {tickerItems.map((s, i) => (
              <TickerItem key={`${i}-${s.id}`} seizure={s} onSelect={selectSeizure} fresh={sweep.fresh.has(s.id)} />
            ))}
          </div>
        </div>
      </div>

      {attract.running && (
        <div className={styles.tourBadge} role="status">
          <span className={styles.tourDot} aria-hidden="true" />
          AUTO TOUR {attract.stop + 1}/{attract.total} · MOVE OR TAP TO TAKE OVER
        </div>
      )}

      {/* ── Timeline playback ────────────────────────── */}
      {showTimeline && (
        <ErrorBoundary label="TIMELINE" overlay>
          <TimelineBar timeline={timeline} />
        </ErrorBoundary>
      )}

      {/* ── Filter Panel ─────────────────────────────── */}
      <AnimatePresence>
        {showFilters && (
          <ErrorBoundary label="FILTERS" overlay>
            <FilterPanel
              isOpen={showFilters}
              filters={filters}
              onApply={applyFilters}
              onReset={resetFilters}
              onClose={() => setShowFilters(false)}
              seizures={allSeizures}
              timeLocked={showTimeline}
            />
          </ErrorBoundary>
        )}
      </AnimatePresence>

      {/* ── Case File (selected seizure) ─────────────── */}
      <AnimatePresence>
        {selectedSeizure && (
          <motion.aside
            key="case-file"
            className={styles.caseFile}
            role="dialog"
            aria-label="Seizure case file"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.22 }}
          >
            <ErrorBoundary label="CASE FILE" resetKeys={[selectedSeizure.id]}>
              <SeizurePopup seizure={selectedSeizure} onClose={closeCaseFile} seizures={allSeizures} fresh={sweep.fresh.has(selectedSeizure.id)} />
            </ErrorBoundary>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* ── Offline Badge ────────────────────────────── */}
      {isOffline && <OfflineBadge lastUpdate={lastUpdate} />}
    </div>
  );
}

export default App;

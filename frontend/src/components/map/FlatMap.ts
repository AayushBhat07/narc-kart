import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mesh as topoMesh, merge, feature as topoFeature } from 'topojson-client';
import type { Topology, GeometryCollection, GeometryObject } from 'topojson-specification';
import { geoContains, geoBounds, geoCentroid } from 'd3-geo';
import { loadMapFiles } from './mapFiles';
import type { Seizure } from '../../types';
import { supplyKind, supplyLabel, type SupplyKind } from '../../utils/supply';
import { venueKind, VENUE_LABEL, type VenueKind } from '../../utils/venue';
import {
  px, pz, toWorld, SOURCES, ROUTES, PRODUCERS, formatHa, ringArea, lineGeometry, shapesOf, polygonsOf, inRings, inBounds, km,
  type Producer, type Route, type LonLat,
} from './geo';
import { trawler, aircraft, lab as methLab } from './models/real.js';
import { cargoShip, pillFactory, heroinRefinery, cannabisFarm } from './models/real2.js';
import { festivalStage, nightclub, villaParty, beachParty, cruiseShip, darknetParcel, cocaPlantation, poppyValley } from './models/real3.js';
import { hudify } from './models/hud.js';
import { CityGrid } from './CityGrid';
import { formatHaul, formatGroupHaul, haulWeight, drugLabel } from '../../utils/haul';
import type { CityTotal } from '../../utils/newYearWatch';

/* ════════════════════════════════════════════════════════════════════
   THE FLAT MAP
   A war-room table instead of a globe. Every Indian state is a black block
   whose height is how much has been seized there. Cities are small ring
   markers with the site's HUD callouts. Click a state and it rises and
   opens its supply busts as 3D models: boats, ships, jets and labs, drawn
   black and white in the site's hairline style. Cyan marks trafficking
   routes; red marks where the drugs are grown.
   ════════════════════════════════════════════════════════════════════ */

export type MapMode = 'main' | 'rave';
export type MapScope = 'world' | 'india';

export interface MapLayers {
  ports: boolean;
  labs: boolean;
  routes: boolean;
}

export interface StateSummary {
  name: string;
  kg: number;
  count: number;
  supply: number;
  /** A country from the UNODC data: kg and count are its yearly totals for this year. */
  year?: string;
}

/** A country's government-reported seizures for one year (UNODC): its block rises by the kg. */
export interface CountryTotal {
  /** ISO numeric code, matched to the world outline's id. */
  n3: string;
  iso3: string;
  name: string;
  kg: number;
  seizures: number;
  year: string;
}

/** The festival tab's NEW YEAR WATCH: party busts as towers, last season as ghosts. */
export interface WatchMarks {
  now: CityTotal[];
  last: CityTotal[];
  /** Cities with a bust that just came in: they flash. */
  live: { lat: number; lon: number }[];
}

export interface MapCallbacks {
  onSelect: (s: Seizure) => void;
  /** The open case file no longer matches what the map shows (another state was opened): close it. */
  onDeselect?: () => void;
  onFocus: (state: StateSummary | null) => void;
  onScope: (scope: MapScope) => void;
  onLoad: () => void;
  onError: (message: string) => void;
  /** The person grabbed the map mid-trace. */
  onTraceStop?: () => void;
  /** A producer country was opened (its crop landmark popped up), or closed. */
  onProducer?: (producer: Producer | null) => void;
}

/** CSS module class names for the HTML the map draws over the canvas. */
export interface MapClasses {
  callout: string;
  list: string;
  source: string;
  tip: string;
  overlay: string;
  tag: string;
}

const PALETTE = {
  main: { critical: '#E83D3D', high: '#FF7043', low: '#FFB300' },
  rave: { critical: '#FF1B8D', high: '#00E5FF', low: '#B6FF00' },
};
const CYAN = new THREE.Color('#00E5FF');
const RED = new THREE.Color('#E83D3D');
/** Below this width the map is in phone layout. */
const COMPACT_WIDTH = 700;
/** What covers the right of the map on desktop, in px (App.module.css: .viewportPanel, .caseFile with its margins). */
const PANEL_WIDTH = 380;
const CASE_WIDTH = 340 + 2 * 16;

const formatKg = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)}T` : `${kg >= 10 ? Math.round(kg) : kg.toFixed(1)}KG`);
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const lineMat = (color: THREE.ColorRepresentation, opacity: number) =>
  new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });

/* ── Models ─────────────────────────────────────────────────────────── */

type ModelKey = 'boat' | 'ship' | 'jet' | 'meth' | 'pills' | 'heroin' | 'weed' | VenueKind | 'coca' | 'poppy';
const BUILD: Record<ModelKey, () => THREE.Group> = {
  boat: trawler, ship: cargoShip, jet: aircraft, meth: methLab, pills: pillFactory, heroin: heroinRefinery, weed: cannabisFarm,
  stage: festivalStage, club: nightclub, villa: villaParty, beach: beachParty, cruise: cruiseShip, ring: darknetParcel,
  coca: cocaPlantation, poppy: poppyValley,
};
/** Supply busts on the main map; venues on the festival map. */
type ClusterKind = SupplyKind | VenueKind;
const isVenue = (k: ClusterKind): k is VenueKind => k in VENUE_LABEL;
/** Which maps open 3D bust models in a clicked state. Set aside for now: set a map to true
 *  to bring back its models (main: boat, ship, jet, labs; festival: stage, club, villa…). */
export const HAS_MODELS: Record<MapMode, boolean> = { main: false, rave: false };
const kindLabel = (r: Seizure, k: ClusterKind) => (isVenue(k) ? VENUE_LABEL[k] : supplyLabel(r, k));
/** A bust from the festival file (public/data_raves.json), which knows its venue. */
const isFestivalRecord = (r: Seizure) => r.id.startsWith('IN-RAVE');
/** A lab shows what it made most of: chemistry rig (meth, mephedrone), heroin refinery, cannabis farm, or a pill factory for the rest. */
const LAB_MODEL: Partial<Record<Seizure['drugType'], ModelKey>> = { meth: 'meth', mephedrone: 'meth', heroin: 'heroin', opium: 'heroin', cannabis: 'weed' };

const templates = new Map<ModelKey, THREE.Group>();
/** A model normalised to 1.15 units across, base on the ground, Y up. Built once, cloned per use. */
function template(key: ModelKey) {
  const cached = templates.get(key);
  if (cached) return cached;
  const model = hudify(BUILD[key](), '#FFFFFF');
  model.rotation.x = -Math.PI / 2; // models are Z-up
  const holder = new THREE.Group();
  holder.add(model);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const size = box.getSize(new THREE.Vector3());
  const ctr = box.getCenter(new THREE.Vector3());
  model.position.set(-ctr.x, -box.min.y, -ctr.z);
  const t = new THREE.Group();
  t.add(holder);
  t.scale.setScalar(1.15 / Math.max(size.x, size.z));
  templates.set(key, t);
  return t;
}
/** Puts the model in its holder the first time it is needed: most never are. */
function fill(holder: THREE.Group, key: ModelKey) {
  if (!holder.children.length) holder.add(template(key).clone());
}

/* ── Shaders ────────────────────────────────────────────────────────── */

const SIDE_VS = 'varying float vY; void main(){ vY = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const SIDE_FS = 'uniform vec3 color; uniform float glow; varying float vY; void main(){ gl_FragColor = vec4(color * (0.015 + 0.26 * pow(vY, 2.2)) * glow, 1.0); }';
/* A watch tower: a hollow beam of light, faint at the foot and bright at the top. */
const BEAM_VS = 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const BEAM_FS = 'uniform vec3 color; varying float vY; void main(){ gl_FragColor = vec4(color, 0.12 + 0.78 * pow(vY, 1.6)); }';
/** Watch tower height for the drugs seized in a city this party season. */
const beamHeight = (kg: number) => 0.7 + 1.15 * Math.log10(1 + kg);

/* ── Internal records ───────────────────────────────────────────────── */

interface MapState {
  name: string;
  feature: GeoJSON.Feature;
  bounds: [number, number, number, number];
  group: THREE.Group;
  block: THREE.Mesh;
  outline: THREE.LineSegments;
  districts: THREE.LineSegments;
  top: THREE.MeshBasicMaterial;
  side: THREE.ShaderMaterial;
  h: number;
  hTo: number;
  lift: number;
  liftTo: number;
  kg: number;
  count: number;
  supply: number;
  /** Set on a country block (UNODC data), not an Indian state. */
  country?: CountryTotal;
}

interface Cluster {
  kind: ClusterKind;
  recs: Seizure[];
  kg: number;
  hub: Hub;
  group: THREE.Group;
  hit: THREE.Mesh;
  offset: THREE.Vector3;
  fade: number;
  /** Label over the model: its type and how many busts it stands for. */
  el: HTMLDivElement;
  /** Height of the model's label above the ground. */
  top: number;
  /** Holds the model, which goes in the first time the cluster opens. */
  body: THREE.Group;
  model: ModelKey;
  /** Open: inside the clicked state, or holding the selected bust. */
  show: boolean;
}

interface Hub {
  key: string;
  city: string;
  lat: number;
  lon: number;
  atSea: boolean;
  state: MapState | null;
  recs: Seizure[];
  kg: number;
  clusters: Cluster[];
  group: THREE.Group;
  marks: THREE.Object3D[];
  dot: THREE.MeshBasicMaterial;
  selRing: THREE.Mesh;
  pulse: THREE.Mesh;
  pulseAt: number;
  /** Has a record added in the last 7 days. */
  fresh: boolean;
  hit: THREE.Mesh;
  lead: THREE.LineSegments | null;
  el: HTMLDivElement;
  width: number;
  scale: number;
}

interface ProducerView extends Producer {
  h: number;
  block: THREE.Mesh;
  el: HTMLDivElement;
  pos: THREE.Vector3;
  centroid: [number, number];
  width: number;
  /** The crop landmark: hidden until the country is clicked, then it pops up. */
  mark: THREE.Group;
  markSize: number;
  fade: number;
}

type Pick =
  | { cluster: Cluster }
  | { hub: Hub }
  | { producer: ProducerView }
  | { state: MapState };

/** How high an open state's floor stands, under its towers. */
const FLOOR = 0.14;
const heightOf = (kg: number) => (kg > 0 ? 0.25 + 0.62 * Math.log10(1 + kg) : 0.12);
/** Countries are big and report whole years, so their blocks rise more gently than a state's. */
const countryHeight = (kg: number) => (kg > 0 ? 0.15 + 0.38 * Math.log10(1 + kg) : 0.12);
const ORDER: Record<ClusterKind, number> = { lab: 0, sea: 1, air: 2, stage: 3, club: 4, villa: 5, beach: 6, cruise: 7, ring: 8 };

export class FlatMap {
  private host: HTMLElement;
  private cb: MapCallbacks;
  private cls: MapClasses;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private panelOpen = false;
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);
  private controls: OrbitControls;
  private overlay: HTMLDivElement;
  private tip: HTMLDivElement;
  private time = { value: 0 };
  private raf = 0;
  private flight = 0;
  private last = performance.now();
  private ro: ResizeObserver;
  private disposed = false;
  private loaded = false;

  private states: MapState[] = [];
  private stateCache = new Map<string, MapState | null>();
  private hubs: Hub[] = [];
  private rankCache: { hubs: Hub[]; rank: Map<Hub, number> } | null = null;
  private clusters: Cluster[] = [];
  private producers: ProducerView[] = [];
  private openProducer: ProducerView | null = null;
  /** The model whose busts are listed (it was clicked). */
  private selCluster: Cluster | null = null;
  private pins: { el: HTMLDivElement; pos: THREE.Vector3 }[] = [];
  private hubRoot = new THREE.Group();
  private routeRoot = new THREE.Group();
  private routeMats: THREE.ShaderMaterial[] = [];
  private supplyRoot = new THREE.Group(); // producers + source regions: the main map only
  private districtLines: (name: string) => number[][][] = () => [];
  /** Each opened state's tower grid, built the first time it is opened. */
  private grids = new Map<MapState, CityGrid>();
  private staleGrids = new Set<MapState>();

  private worldTopo: Topology | null = null;
  private countryList: CountryTotal[] = [];
  private countryStates: MapState[] = [];

  private watchRoot = new THREE.Group();
  private watch: WatchMarks | null = null;
  /** Towers rise one after another: `t0` is when each starts, `h` its full height. */
  private watchCols: { obj: THREE.Object3D; st: MapState | null; h: number; t0: number }[] = [];
  private watchLive: { st: MapState | null; at: THREE.Vector3 }[] = [];
  private watchFlashAt = 0;

  private seizures: Seizure[] = [];
  private mode: MapMode = 'main';
  private pulseIds: ReadonlySet<string> = new Set();
  private freshIds: ReadonlySet<string> = new Set();
  private layers: MapLayers = { ports: true, labs: true, routes: true };
  private scope: MapScope;
  private focus: MapState | null = null;
  private selected: Seizure | null = null;
  private selHub: Hub | null = null;
  private downAt: [number, number] | null = null;

  constructor(host: HTMLElement, cb: MapCallbacks, cls: MapClasses) {
    this.host = host;
    this.cb = cb;
    this.cls = cls;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(this.renderer.domElement);
    this.scene.fog = new THREE.Fog(0x000000, 40, 95);

    const c = new OrbitControls(this.camera, this.renderer.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.minDistance = 2.5;
    c.maxDistance = 95; // one region at a time: pan to see the rest
    c.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    c.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    c.panSpeed = 1.2;
    c.maxPolarAngle = 1.25;
    c.minPolarAngle = 0.15;
    c.screenSpacePanning = false;
    c.addEventListener('start', this.cancelFlight);
    this.controls = c;

    this.scope = this.compact() ? 'india' : 'world';
    cb.onScope(this.scope);
    const h = this.homeView();
    c.target.copy(h.target);
    this.camera.position.copy(h.pos);

    this.overlay = document.createElement('div');
    this.overlay.className = cls.overlay;
    host.appendChild(this.overlay);
    this.tip = document.createElement('div');
    this.tip.className = cls.tip;
    this.tip.hidden = true;
    host.appendChild(this.tip);

    this.scene.add(this.hubRoot, this.routeRoot, this.supplyRoot, this.watchRoot);
    this.buildStatic();

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerleave', this.onLeave);

    this.ro = new ResizeObserver(this.resize);
    this.ro.observe(host);
    this.resize();
    this.load();
    this.raf = requestAnimationFrame(this.frame);
  }

  /* ── Public API ───────────────────────────────────────────────────── */

  setData(seizures: Seizure[], mode: MapMode) {
    const modeChanged = mode !== this.mode;
    this.seizures = seizures;
    this.mode = mode;
    this.supplyRoot.visible = mode === 'main';
    if (modeChanged) this.dropGrids(); // the towers glow in the map's own palette
    this.applyLayers();
    if (this.loaded) this.rebuild();
    // The festival map is India only; switching maps starts from the top.
    if (modeChanged) {
      if (mode === 'rave') this.scope = 'india';
      this.setScope(this.scope);
    }
  }

  /** Countries with government-reported seizures (UNODC): each rises as a block by its kg. */
  setCountries(list: CountryTotal[]) {
    this.countryList = list;
    if (this.loaded) {
      this.buildCountries();
      this.rebuild();
    }
  }

  /** Raise the NEW YEAR WATCH towers (festival map), or take them down with null. */
  setWatch(w: WatchMarks | null) {
    this.watch = w;
    if (this.loaded) this.buildWatch();
  }

  setPulse(ids: ReadonlySet<string> | undefined) {
    this.pulseIds = ids ?? new Set();
    const now = performance.now();
    for (const h of this.hubs) if (h.recs.some((r) => this.pulseIds.has(r.id))) h.pulseAt = now;
  }

  /** Records from the latest weekly sweep: their markers ripple slowly and their callouts say NEW. */
  setFresh(ids: ReadonlySet<string> | undefined) {
    this.freshIds = ids ?? new Set();
    if (this.loaded) this.rebuild();
  }

  /** A side panel covers the right of the map: camera moves keep clear of it. */
  setPanelOpen(open: boolean) {
    this.panelOpen = open;
  }

  setLayers(layers: MapLayers) {
    this.layers = { ...layers };
    this.applyLayers();
  }

  /** Show a bust: open its state, fly to its model (or its city marker) and highlight it. */
  setSelected(s: Seizure | null, flyTo = true) {
    if (s !== this.selected) this.clearTrace();
    this.selected = s;
    if (this.selCluster && !(s && this.selCluster.recs.includes(s))) this.selCluster = null;
    const hub = s ? this.hubOf(s) : null;
    this.selHub = hub;
    this.markSelected();
    if (!s || !hub) return;
    this.setOpenProducer(null);
    if (this.scope === 'world' && !hub.state?.country) this.setScope('india', false);
    if (this.scope === 'india' && hub.state?.country) this.setScope('world', false);
    if (hub.state !== this.focus) this.focusState(hub.state, false);
    const cluster = hub.clusters.find((c) => c.recs.includes(s));
    if (cluster && !this.layerOn(cluster.kind)) {
      if (cluster.kind === 'lab') this.layers.labs = true;
      else this.layers.ports = true;
      this.applyLayers();
    }
    if (flyTo) {
      // With a model, close in on it; otherwise keep every marker of the bust's state in view.
      const v = this.bustView(s);
      if (v) this.fly(v.target, v.pos);
    }
  }

  /** Where the camera settles on a selected bust: its model if it has one,
   *  else its whole state, framed clear of the case file. */
  private bustView(s: Seizure) {
    const hub = this.hubOf(s);
    if (!hub) return null;
    const cluster = hub.clusters.find((c) => c.recs.includes(s));
    return !cluster && hub.state ? this.stateView(hub.state, true) : this.selectionView(s);
  }

  /** The close-up on a selected bust: its model if it has one, else its city marker. */
  private selectionView(s: Seizure) {
    const hub = this.hubOf(s);
    if (!hub) return null;
    const cluster = hub.clusters.find((c) => c.recs.includes(s));
    const at = hub.group.position.clone();
    at.y = this.groundAt(hub.state, at.x, at.z, true);
    const compact = this.compact();
    if (cluster) {
      // Zoom in on the model beside the city marker, slightly off-centre so the case file doesn't cover it.
      const mp = at.clone().add(cluster.offset);
      mp.y = this.groundAt(hub.state, mp.x, mp.z, true);
      const d = 2.2 + hub.scale * 5;
      // Desktop: nudge right of the case file. Phones: the case file covers the bottom half, so look past the model.
      const side = compact ? 0 : d * 0.12;
      const down = compact ? d * 0.22 : 0;
      return {
        target: new THREE.Vector3(mp.x + side, mp.y + hub.scale * 0.3, mp.z + down),
        pos: new THREE.Vector3(mp.x + side + d * 0.15, mp.y + d * 0.7, mp.z + down + d * 0.75),
      };
    }
    const d = compact ? 9 : 6;
    const side = compact ? 0 : d * 0.15;
    const down = compact ? d * 0.18 : 0;
    return {
      target: new THREE.Vector3(at.x + side, at.y, at.z + down),
      pos: new THREE.Vector3(at.x + side + d * 0.15, at.y + d * 0.78, at.z + down + d * 0.62),
    };
  }

  /**
   * Source-to-bust trace: the likely route from where the drug is grown to
   * the selected bust, drawn as glowing 3D arcs that hop from waypoint to
   * waypoint, a bright dot bouncing along each one, with a ring where it
   * lands. The camera holds a wide view of the whole route. onStep says which
   * of PRODUCED (0), MOVED (1), SEIZED (2) is on screen.
   */
  trace(s: Seizure, path: LonLat[], onStep: (step: number) => void) {
    this.setSelected(s, false);
    this.clearTrace();
    const hub = this.hubOf(s);
    const endY = hub ? this.stateTop(hub.state, true) + 0.05 : 0.05;
    const ground = path.map(([lon, lat]) => toWorld(lon, lat, 0.2));
    ground[ground.length - 1].y = endY;
    let length = 0;
    for (let i = 1; i < ground.length; i++) length += ground[i].distanceTo(ground[i - 1]);
    const span = Math.min(48, Math.max(11, length / 3.2));

    // Hop points: the source, the bust, and waypoints at least a seventh of the route apart.
    const gap = Math.max(1.5, length / 7);
    const stops = [ground[0]];
    for (let i = 1; i < ground.length - 1; i++) {
      if (ground[i].distanceTo(stops[stops.length - 1]) >= gap) stops.push(ground[i]);
    }
    const last = ground[ground.length - 1];
    if (stops.length > 1 && stops[stops.length - 1].distanceTo(last) < gap * 0.5) stops.pop();
    stops.push(last);

    const root = new THREE.Group();
    this.scene.add(root);
    this.traceRoot = root;
    const arcs = stops.slice(1).map((b, i) => {
      const a = stops[i];
      const d = a.distanceTo(b);
      const mid = a.clone().lerp(b, 0.5);
      mid.y = Math.max(a.y, b.y) + Math.min(14, Math.max(0.8, d * 0.38));
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const progress = { value: 0 };
      const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(24, Math.round(d * 6)), span * 0.0026, 6, false),
        new THREE.ShaderMaterial({
          uniforms: { time: this.time, progress, dashes: { value: Math.max(3, d / (span * 0.05)) } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          // Drawn up to the dot; light streams along the arc, brightest just behind the dot.
          fragmentShader: `uniform float time; uniform float progress; uniform float dashes; varying vec2 vUv;
            void main(){
              if (vUv.x > progress) discard;
              float dash = smoothstep(0.5, 0.8, fract(vUv.x * dashes - time * 1.2));
              float head = exp(-(progress - vUv.x) * 10.0) * step(progress, 0.999);
              gl_FragColor = vec4(vec3(1.0), clamp(0.3 + dash * 0.4 + head * 0.6, 0.0, 1.0));
            }`,
          transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
        }),
      );
      mesh.renderOrder = 5;
      root.add(mesh);
      return { curve, progress, len: d };
    });
    this.traceArcs = arcs.map((a) => a.progress);

    const end = this.bustView(s);
    if (reducedMotion() || !end) {
      for (const a of arcs) a.progress.value = 1;
      onStep(2);
      if (end) this.fly(end.target, end.pos);
      return;
    }

    // Frame the whole route from above, a little south so the bust end sits low on screen.
    const box = new THREE.Box3().setFromPoints(stops);
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const want = Math.max(26, Math.max(size.x, size.z) * (this.compact() ? 2 : 1.5));
    // A long-haul route (the Andes) doesn't fit in one view: start at the source and let the camera follow the dot.
    const follow = want > 85;
    const d = follow ? 45 : want;
    const look = follow ? stops[0].clone() : centre;
    const view = { target: look.clone(), pos: new THREE.Vector3(look.x + d * 0.1, look.y + d * 0.8, look.z + d * 0.6) };
    onStep(0);
    const token = ++this.traceToken;
    this.tracing = true;
    this.fly(view.target, view.pos, 1300);
    this.burst(stops[0], span * 0.08, 3, performance.now() + 900);

    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(span * 0.009, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, depthWrite: false }),
    );
    dot.renderOrder = 6;
    dot.visible = false;
    root.add(dot);

    const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
    const hop = (i: number) => {
      if (token !== this.traceToken) return;
      if (i === arcs.length) {
        this.tracing = false;
        dot.visible = false;
        onStep(2);
        this.burst(stops[stops.length - 1], Math.max(0.5, span * 0.05), 3, performance.now());
        this.fly(end.target, end.pos, 1500);
        return;
      }
      const arc = arcs[i];
      const dur = Math.min(1400, 550 + arc.len * 30);
      const t0 = performance.now();
      dot.visible = true;
      const step = (now: number) => {
        if (token !== this.traceToken) return;
        const t = Math.min(1, (now - t0) / dur);
        const e = ease(t);
        arc.progress.value = e;
        dot.position.copy(arc.curve.getPoint(e));
        if (follow) {
          // Drift the camera toward the dot, keeping the same angle.
          const shift = new THREE.Vector3(dot.position.x, look.y, dot.position.z).sub(this.controls.target).multiplyScalar(0.06);
          this.controls.target.add(shift);
          this.camera.position.add(shift);
        }
        if (t < 1) { this.flight = requestAnimationFrame(step); return; }
        // A small ring where each hop lands, then the next one takes off.
        if (i < arcs.length - 1) this.burst(stops[i + 1], span * 0.03, 1, now);
        this.traceTimers.push(window.setTimeout(() => hop(i + 1), 120));
      };
      this.flight = requestAnimationFrame(step);
    };
    this.traceTimers.push(window.setTimeout(() => { if (token === this.traceToken) { onStep(1); hop(0); } }, 1600));
  }

  private traceRoot: THREE.Group | null = null;
  /** Each arc's drawn fraction, so grabbing the map can finish them at once. */
  private traceArcs: { value: number }[] = [];
  private traceToken = 0;
  private tracing = false;
  private traceTimers: number[] = [];
  /** Short animations (landing rings); each returns false when finished. */
  private fx: ((now: number) => boolean)[] = [];

  /** Rings that spread out from a point on the ground and fade. */
  private burst(at: THREE.Vector3, radius: number, rings: number, t0: number, root: THREE.Group | null = this.traceRoot) {
    if (!root) return;
    for (let i = 0; i < rings; i++) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }),
      );
      m.renderOrder = 6;
      m.position.copy(at);
      root.add(m);
      const start = t0 + i * 280;
      this.fx.push((now) => {
        const k = (now - start) / 1400;
        if (k < 0) return true;
        if (k >= 1 || !m.parent) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); return false; }
        const r = radius * (0.15 + Math.sqrt(k) * 1.6);
        m.scale.set(r, 1, r);
        (m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
        return true;
      });
    }
  }

  private runFx(now: number) {
    if (this.fx.length) this.fx = this.fx.filter((f) => f(now));
  }

  private clearTrace() {
    this.tracing = false;
    this.traceToken++;
    for (const t of this.traceTimers) window.clearTimeout(t);
    this.traceTimers = [];
    this.fx = [];
    this.traceArcs = [];
    if (this.traceRoot) {
      this.scene.remove(this.traceRoot);
      this.traceRoot.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          (o as THREE.Mesh).geometry.dispose();
          ((o as THREE.Mesh).material as THREE.Material).dispose();
        }
      });
      this.traceRoot = null;
    }
  }

  setScope(scope: MapScope, flyHome = true) {
    this.scope = scope;
    this.cb.onScope(scope);
    if (flyHome) {
      this.setOpenProducer(null);
      this.focusState(null, false);
      this.goHome();
    }
  }

  /** Back to the starting view, with nothing focused. */
  reset() {
    this.dropCaseOutside(null);
    this.setOpenProducer(null);
    this.focusState(null, false);
    this.goHome();
  }

  focusStateByName(name: string | null) {
    const st = name ? this.states.find((s) => s.name === name) ?? null : null;
    if (st && !st.country && this.scope === 'world') this.setScope('india', false);
    if (st?.country && this.scope === 'india') this.setScope('world', false);
    this.dropCaseOutside(st);
    this.focusState(st);
    if (!name) this.goHome();
  }

  /** Playback is watched from above India. */
  showIndia() {
    if (this.scope !== 'india') this.setScope('india');
    else if (!this.selected) this.reset();
  }

  private setOpenProducer(p: ProducerView | null) {
    if (p === this.openProducer) return;
    this.openProducer = p;
    if (p) fill(p.mark, p.crop === 'COCA' ? 'coca' : 'poppy');
    const src = p && PRODUCERS.find((q) => q.country === p.country);
    this.cb.onProducer?.(src ?? null);
  }

  /** Put the open producer's landmark away (its card was closed). */
  closeProducer() {
    this.setOpenProducer(null);
  }

  /** Fly to where a crop is grown (from the supply panel). */
  showProducer(country: string) {
    const p = this.producers.find((q) => q.country === country);
    if (!p) return;
    this.setOpenProducer(p);
    if (this.scope !== 'world') this.setScope('world', false);
    const v = this.viewFor(p.centroid[0], p.centroid[1], this.compact() ? 24 : 34, p.h); // close enough to see its crop landmark
    // Its source file covers the right of the map (the lower half on phones): keep the country in the open part.
    const d = v.pos.distanceTo(v.target);
    // Phones: move the look-at point toward the camera along the ground, so the country rises into the top half.
    const toCam = v.pos.clone().sub(v.target).setY(0).normalize();
    const shift = this.compact() ? toCam.multiplyScalar(d * 0.3) : new THREE.Vector3(d * 0.2, 0, 0);
    this.fly(v.target.add(shift), v.pos.add(shift));
  }

  dispose() {
    this.clearTrace();
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.flight);
    this.ro.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerleave', this.onLeave);
    this.controls.removeEventListener('start', this.cancelFlight);
    this.controls.dispose();
    const shared = new Set<unknown>();
    for (const t of templates.values()) t.traverse((o) => { shared.add((o as THREE.Mesh).geometry); shared.add((o as THREE.Mesh).material); });
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !shared.has(m.geometry)) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const x of mats) if (!shared.has(x)) x.dispose();
    });
    this.renderer.dispose();
    this.host.innerHTML = '';
  }

  /* ── Setup ────────────────────────────────────────────────────────── */

  private compact = () => this.host.clientWidth < COMPACT_WIDTH;

  private indiaView() {
    const c = this.compact();
    return { target: toWorld(81, 20.5), pos: new THREE.Vector3(px(81), c ? 70 : 44, pz(20.5) + (c ? 34 : 40)) };
  }

  private worldView() {
    return this.compact()
      ? { target: toWorld(70, 22), pos: new THREE.Vector3(px(70), 84, pz(22) + 34) }
      // Low and a touch from the south-west: India stands up on the right, the routes in run across the table.
      : { target: toWorld(64.2, 22.7), pos: new THREE.Vector3(px(64.2) - 8, 57.3, pz(22.7) + 63.6) };
  }

  private homeView = () => (this.scope === 'world' ? this.worldView() : this.indiaView());

  private resize = () => {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  /** Graticule, lights and routes: everything that doesn't need the map files. */
  private buildStatic() {
    const lines: number[][][] = [];
    for (let lon = -180; lon <= 180; lon += 5) { const l = []; for (let lat = -60; lat <= 80; lat += 1) l.push([lon, lat]); lines.push(l); }
    for (let lat = -60; lat <= 80; lat += 5) { const l = []; for (let lon = -180; lon <= 180; lon += 1) l.push([lon, lat]); lines.push(l); }
    this.scene.add(new THREE.LineSegments(lineGeometry(lines, -0.02), lineMat(0xffffff, 0.07)));
    for (const r of ROUTES) this.routeRoot.add(this.routeTube(r));
  }

  private routeTube(r: Route) {
    const v = r.pts.map(([lon, lat], i, a) => toWorld(lon, lat, 0.05 + Math.sin((i / (a.length - 1)) * Math.PI) * (r.arch ?? (r.sea ? 0.6 : 1.4))));
    const curve = new THREE.CatmullRomCurve3(v);
    const len = curve.getLength();
    const geo = new THREE.TubeGeometry(curve, r.arch ? 400 : 120, r.arch ? 0.1 : 0.05, 6, false);
    // One shipment at a time: a comet of fixed length runs the whole route and drains into
    // the destination, then the next one leaves. Long routes take longer, but not by much.
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        time: this.time, color: { value: CYAN }, seed: { value: Math.random() },
        cycle: { value: THREE.MathUtils.clamp(len / 14, 2.6, 6) },
        tail: { value: THREE.MathUtils.clamp(4 / len, 0.12, 0.45) },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float time; uniform vec3 color; uniform float seed; uniform float cycle; uniform float tail; varying vec2 vUv;
        void main(){ float head = fract(time / cycle + seed) * (1.0 + tail);
        float d = (head - vUv.x) / tail;
        float trail = d >= 0.0 && d <= 1.0 ? (1.0 - d) * (1.0 - d) : 0.0;
        gl_FragColor = vec4(mix(color, vec3(1.0), trail * 0.5) * (0.6 + trail), 0.12 + trail * 0.9); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.routeMats.push(mat);
    return new THREE.Mesh(geo, mat);
  }

  private async load() {
    try {
      const [world, india] = await loadMapFiles();
      if (this.disposed) return;
      this.buildWorld(world);
      this.buildIndia(india);
      this.buildCountries();
      this.loaded = true;
      this.rebuild();
      this.buildWatch();
      this.cb.onLoad();
    } catch (e) {
      if (!this.disposed) this.cb.onError(e instanceof Error ? e.message : String(e));
    }
  }

  private buildWorld(world: Topology) {
    this.worldTopo = world;
    const wobj = world.objects.countries as GeometryCollection;
    const name = (g: GeometryObject) => (g.properties as { name?: string } | undefined)?.name;
    const notIndia = (g: GeometryObject) => name(g) !== 'India';
    const borders = topoMesh(world, wobj, (a, b) => notIndia(a) || notIndia(b));
    this.scene.add(new THREE.LineSegments(lineGeometry(borders.coordinates, 0), lineMat(0xffffff, 0.32)));

    for (const p of PRODUCERS) {
      const g = wobj.geometries.find((x) => name(x) === p.country);
      if (g) this.buildProducer(p, topoFeature(world, g) as GeoJSON.Feature);
    }

    // Source regions: red outline, faint red hatching, and a label.
    const near = (p: number[]) => p[0] > 40 && p[0] < 120 && p[1] > -12 && p[1] < 48;
    for (const src of SOURCES) {
      const geoms = wobj.geometries.filter((g) => src.countries.includes(name(g) ?? ''));
      const ids = new Set(geoms);
      const outer = topoMesh(world, wobj, (a, b) => ids.has(a) !== ids.has(b) || (a === b && ids.has(a)));
      this.supplyRoot.add(new THREE.LineSegments(lineGeometry(outer.coordinates, 0.02, near), lineMat(RED, 0.9)));
      const f: GeoJSON.Feature = { type: 'Feature', properties: {}, geometry: merge(world, geoms as never) };
      const [[w, s], [e, n]] = geoBounds(f);
      const rings = polygonsOf(f.geometry).flat();
      const hatch: number[][][] = [];
      for (let k = w - (n - s); k < e; k += 0.9) {
        let run: number[][] | null = null;
        for (let u = 0; u <= n - s; u += 0.25) {
          const p = [k + u, s + u];
          const inside = p[0] >= w && p[0] <= e && inRings(rings, p[0], p[1]);
          if (inside && !run) run = [p];
          if (!inside && run) { run.push([p[0] - 0.25, p[1] - 0.25]); hatch.push(run); run = null; }
        }
        if (run) { run.push([k + (n - s), n]); hatch.push(run); }
      }
      this.supplyRoot.add(new THREE.LineSegments(lineGeometry(hatch, 0.015), lineMat(RED, 0.22)));
      const el = document.createElement('div');
      el.className = this.cls.source;
      el.innerHTML = `<b>${src.name}</b><small>${src.sub}</small>`;
      this.overlay.appendChild(el);
      this.pins.push({ el, pos: toWorld(src.at[0], src.at[1], 0.4) });
    }
  }

  private buildProducer(p: Producer, f: GeoJSON.Feature) {
    const h = 0.6 + 5 * Math.sqrt(p.ha / 261000);
    const polys = polygonsOf(f.geometry).filter((q) => ringArea(q[0]) > 0.05);
    const geo = new THREE.ExtrudeGeometry(shapesOf(polys), { depth: h, bevelEnabled: false, curveSegments: 1 });
    const top = new THREE.MeshBasicMaterial({ color: 0x0a0303, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const side = new THREE.ShaderMaterial({
      uniforms: { color: { value: RED.clone() }, glow: { value: 2.2 } },
      vertexShader: 'uniform float h; ' + SIDE_VS.replace('vY = position.z', 'vY = position.z / h'),
      fragmentShader: SIDE_FS,
      side: THREE.DoubleSide,
    });
    side.uniforms.h = { value: h };
    const block = new THREE.Mesh(geo, [top, side]);
    block.rotation.x = -Math.PI / 2;
    const outline = new THREE.LineSegments(lineGeometry(polys.flat(), 0), lineMat(RED, 0.95));
    outline.position.y = h + 0.01;
    this.supplyRoot.add(block, outline);
    const centroid = geoCentroid(f) as [number, number];
    // A big landmark of the crop on top of the block: coca fields or a poppy valley, sized by hectares.
    // An empty holder for now: the model goes in the first time the country is opened.
    const mark = new THREE.Group();
    const markSize = 2 + 4 * Math.sqrt(p.ha / 261000); // on top of the template's own normalising scale
    mark.position.copy(toWorld(centroid[0], centroid[1], h + 0.02));
    mark.rotation.y = -0.55;
    mark.visible = false;
    this.supplyRoot.add(mark);
    const el = document.createElement('div');
    el.className = this.cls.callout;
    el.style.setProperty('--c', '#E83D3D');
    el.innerHTML = `<svg width="22" height="22" aria-hidden="true"><path d="M0 22 L12 6 L22 6"/></svg><span></span>`;
    const label = el.querySelector('span')!;
    label.textContent = `${p.country.toUpperCase()} `;
    const b = document.createElement('b');
    b.textContent = `${p.crop} ${formatHa(p.ha)}`;
    label.appendChild(b);
    label.addEventListener('click', () => this.showProducer(p.country));
    this.overlay.appendChild(el);
    const view: ProducerView = { ...p, h, block, el, centroid, mark, markSize, fade: 0, pos: toWorld(centroid[0], centroid[1], h), width: (label.textContent?.length ?? 0) * 6.6 + 30 };
    block.userData.producer = view;
    this.producers.push(view);
  }

  private buildIndia(india: Topology) {
    const obj = india.objects['india-districts'] as GeometryCollection;
    const stateName = (g: GeometryObject) => (g.properties as { NAME_1?: string } | undefined)?.NAME_1 ?? '';
    this.districtLines = (name) => topoMesh(india, obj, (a, b) => a !== b && stateName(a) === name && stateName(b) === name).coordinates;
    const byState = new Map<string, GeometryObject[]>();
    for (const g of obj.geometries) {
      const n = stateName(g);
      if (!byState.has(n)) byState.set(n, []);
      byState.get(n)!.push(g);
    }
    for (const [name, geoms] of byState) {
      const feature: GeoJSON.Feature = { type: 'Feature', properties: { name }, geometry: merge(india, geoms as never) };
      const st = this.buildState(name, feature);
      this.scene.add(st.group);
      this.states.push(st);
    }
  }

  /** A state block of unit depth; its height is set by scaling, so it can grow with the data. */
  private buildState(name: string, feature: GeoJSON.Feature, withDistricts = true): MapState {
    // Merging districts leaves hairline gaps as tiny holes and islets; drop them.
    const polys = polygonsOf(feature.geometry)
      .filter((p) => ringArea(p[0]) > 0.004)
      .map((p) => [p[0], ...p.slice(1).filter((hole) => ringArea(hole) > 0.05)]);
    const geo = new THREE.ExtrudeGeometry(shapesOf(polys), { depth: 1, bevelEnabled: false, curveSegments: 1 });
    const top = new THREE.MeshBasicMaterial({ color: 0x060606, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const side = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(0xffffff) }, glow: { value: 1 } },
      vertexShader: SIDE_VS, fragmentShader: SIDE_FS, side: THREE.DoubleSide,
    });
    const block = new THREE.Mesh(geo, [top, side]);
    block.rotation.x = -Math.PI / 2; // extrude runs along +z in shape space
    const outline = new THREE.LineSegments(lineGeometry(polys.flat(), 0), lineMat(0xffffff, 0.85));
    const districts = new THREE.LineSegments(lineGeometry(withDistricts ? this.districtLines(name) : [], 0), lineMat(0xffffff, 0.1));
    const group = new THREE.Group();
    group.add(block, outline, districts);
    const [[w, s], [e0, n]] = geoBounds(feature);
    const e = e0 < w ? 180 : e0; // Russia crosses the antimeridian: frame the part on this side of it
    const h = heightOf(0);
    const st: MapState = { name, feature, bounds: [w, s, e, n], group, block, outline, districts, top, side, h, hTo: h, lift: 0, liftTo: 0, kg: 0, count: 0, supply: 0 };
    block.userData.state = st;
    return st;
  }

  /** One block per country in the UNODC data (India keeps its states; crop countries keep their red blocks). */
  private buildCountries() {
    for (const st of this.countryStates) {
      this.scene.remove(st.group);
      st.group.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach((x) => x.dispose());
      });
      const g = this.grids.get(st);
      if (g) { this.scene.remove(g.mesh); g.mesh.geometry.dispose(); (g.mesh.material as THREE.Material).dispose(); this.grids.delete(st); }
    }
    this.states = this.states.filter((st) => !st.country);
    if (this.focus?.country) this.focus = null;
    this.countryStates = [];
    this.stateCache.clear();
    const world = this.worldTopo;
    if (!world) return;
    const wobj = world.objects.countries as GeometryCollection;
    const crops = new Set(PRODUCERS.map((p) => p.country));
    for (const c of this.countryList) {
      const g = wobj.geometries.find((x) => String(x.id) === c.n3);
      const outlineName = (g?.properties as { name?: string } | undefined)?.name ?? '';
      if (!g || c.n3 === '356' || crops.has(outlineName)) continue;
      const st = this.buildState(c.name, topoFeature(world, g) as GeoJSON.Feature, false);
      st.country = c;
      this.scene.add(st.group);
      this.states.push(st);
      this.countryStates.push(st);
    }
  }

  private stateAt(lat: number, lon: number) {
    const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
    if (!this.stateCache.has(key)) this.stateCache.set(key, this.states.find((st) => inBounds(st.bounds, lon, lat) && geoContains(st.feature, [lon, lat])) ?? null);
    return this.stateCache.get(key)!;
  }

  /** While a state is open the whole map lies flat: the open state's towers are the only relief. */
  private heightTo(st: MapState) {
    if (!this.focus || !this.grids.has(this.focus)) return st.hTo;
    return st === this.focus ? FLOOR : FLOOR * 0.5;
  }

  /** Height the models and markers stand on. `settled` uses where the state is heading, for camera targets. */
  private stateTop(st: MapState | null, settled = false) {
    if (!st) return 0;
    return settled ? this.heightTo(st) + st.liftTo : st.h + st.lift;
  }

  /** The ground at a point: the state's top plus, in an open state, the tower standing there. */
  private groundAt(st: MapState | null, x: number, z: number, settled = false) {
    const g = st ? this.grids.get(st) : undefined;
    if (!g) return this.stateTop(st, settled);
    return this.stateTop(st, settled) + (settled ? (st === this.focus ? g.finalHeightAt(x, z) : 0) : g.heightAt(x, z));
  }

  private dropGrids() {
    for (const g of this.grids.values()) {
      this.scene.remove(g.mesh);
      g.mesh.geometry.dispose();
      (g.mesh.material as THREE.Material).dispose();
    }
    this.grids.clear();
    this.staleGrids.clear();
  }

  /** Build (once) and heat up the tower grid of the state being opened. */
  private gridFor(st: MapState) {
    let g = this.grids.get(st);
    if (!g) {
      g = new CityGrid(st.feature, st.bounds, this.mode === 'rave' ? PALETTE.rave.critical : CYAN);
      this.grids.set(st, g);
      this.scene.add(g.mesh);
      this.staleGrids.add(st);
    }
    if (this.staleGrids.has(st)) {
      const hubs = this.hubs.filter((h) => h.state === st);
      g.setHeat(
        hubs.map((h) => ({ x: h.group.position.x, z: h.group.position.z, kg: h.kg })),
        hubs.flatMap((h) => h.clusters.map((c) => ({ x: h.group.position.x + c.offset.x, z: h.group.position.z + c.offset.z, r: 0.62 * h.scale }))),
      );
      this.staleGrids.delete(st);
    }
    return g;
  }

  /* ── New Year watch ───────────────────────────────────────────────── */

  private clearWatch() {
    for (const o of [...this.watchRoot.children]) {
      o.traverse((x) => {
        const m = x as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      });
      this.watchRoot.remove(o);
    }
    this.watchCols = [];
    this.watchLive = [];
  }

  /** This season's party busts stand as beams of light over their cities; last
   *  season's stand beside them as faint wireframe ghosts, to compare. */
  private buildWatch() {
    this.clearWatch();
    const w = this.watch;
    if (!w) return;
    const start = performance.now() + 250;
    const color = new THREE.Color(PALETTE.rave.high);
    const placed: THREE.Vector3[] = [];
    w.now.forEach((c, i) => {
      const at = toWorld(c.lon, c.lat);
      const h = beamHeight(c.kg);
      const g = new THREE.Group();
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 1, 28, 1, true).translate(0, 0.5, 0),
        new THREE.ShaderMaterial({
          uniforms: { color: { value: color } }, vertexShader: BEAM_VS, fragmentShader: BEAM_FS,
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        }),
      );
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.026, 1, 8).translate(0, 0.5, 0),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }),
      );
      const cap = new THREE.Mesh(
        new THREE.RingGeometry(0.11, 0.16, 32).rotateX(-Math.PI / 2).translate(0, 1, 0),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
      );
      g.add(beam, core, cap);
      g.renderOrder = 4;
      g.position.copy(at);
      g.scale.y = 0.001;
      this.watchRoot.add(g);
      const st = this.stateAt(c.lat, c.lon);
      this.watchCols.push({ obj: g, st, h, t0: start + i * 110 });
      placed.push(at);
    });
    w.last.forEach((c, i) => {
      let at = toWorld(c.lon, c.lat);
      // Standing on the same city as a beam: step aside so both read.
      if (placed.some((p) => p.distanceTo(at) < 0.22)) at = at.add(new THREE.Vector3(0.26, 0, 0.08));
      const ghost = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.CylinderGeometry(0.09, 0.09, 1, 6).translate(0, 0.5, 0)),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }),
      );
      ghost.position.copy(at);
      ghost.scale.y = 0.001;
      this.watchRoot.add(ghost);
      const st = this.stateAt(c.lat, c.lon);
      this.watchCols.push({ obj: ghost, st, h: beamHeight(c.kg), t0: start + 600 + i * 110 });
    });
    for (const p of w.live) this.watchLive.push({ st: this.stateAt(p.lat, p.lon), at: toWorld(p.lon, p.lat) });
    this.watchFlashAt = start + 900;
  }

  /** Towers rise (a little overshoot), stand on their state, and step aside while a state is open. */
  private updateWatch(now: number, reduced: boolean) {
    if (!this.watchCols.length) return;
    this.watchRoot.visible = !this.focus;
    for (const c of this.watchCols) {
      const k = reduced ? 1 : Math.min(1, Math.max(0, (now - c.t0) / 900));
      const e = k === 1 ? 1 : 1 - Math.pow(1 - k, 3) + 0.08 * Math.sin(k * Math.PI);
      c.obj.scale.y = Math.max(0.001, c.h * e);
      c.obj.position.y = this.stateTop(c.st) + 0.004;
    }
    // A bust that just came in flashes: rings spread from the foot of its tower.
    if (!reduced && this.watchLive.length && !this.focus && now >= this.watchFlashAt) {
      for (const l of this.watchLive) this.burst(new THREE.Vector3(l.at.x, this.stateTop(l.st) + 0.01, l.at.z), 0.35, 2, now, this.watchRoot);
      this.watchFlashAt = now + 3200;
    }
  }

  /* ── Data → hubs ──────────────────────────────────────────────────── */

  private severity(kg: number) {
    const p = PALETTE[this.mode];
    return kg > 100 ? p.critical : kg > 10 ? p.high : p.low;
  }

  private clearHubs() {
    for (const h of this.hubs) {
      h.el.remove();
      h.group.traverse((o) => {
        if ((o as THREE.Mesh).userData.shared) return;
        const m = o as THREE.Mesh;
        if (m.userData.own) { m.geometry?.dispose(); (m.material as THREE.Material)?.dispose(); }
      });
      this.hubRoot.remove(h.group);
    }
    for (const c of this.clusters) {
      c.el.remove();
      this.hubRoot.remove(c.group);
      c.hit.geometry.dispose();
      (c.hit.material as THREE.Material).dispose();
    }
    this.hubs = [];
    this.clusters = [];
  }

  private rebuild() {
    this.clearHubs();
    const recs = this.seizures.filter((s) => Number.isFinite(s.location.lat) && Number.isFinite(s.location.lon));

    // State relief: everything seized in each state.
    for (const st of this.states) { st.kg = 0; st.count = 0; st.supply = 0; }
    for (const s of recs) {
      const st = s.atSea ? null : this.stateAt(s.location.lat, s.location.lon);
      if (st) { st.kg += s.quantityKg || 0; st.count += 1; }
    }
    for (const st of this.states) st.hTo = st.country ? countryHeight(Math.max(st.kg, st.country.kg)) : heightOf(st.kg);

    // One hub per city (or per bust at sea).
    const byKey = new Map<string, Hub>();
    const hubFor = (s: Seizure) => {
      const key = s.atSea ? s.id : `${s.location.city}|${s.location.lat.toFixed(2)},${s.location.lon.toFixed(2)}`;
      let h = byKey.get(key);
      if (!h) {
        h = this.newHub(key, s);
        byKey.set(key, h);
      }
      return h;
    };
    for (const s of recs) hubFor(s).recs.push(s);

    // Supply busts become models on their hub. Labs in one state within ~60 km
    // share one lab, on the hub of the biggest; far-apart labs stay separate.
    const kinds = new Map<Seizure, ClusterKind>();
    if (HAS_MODELS[this.mode]) for (const s of recs) { const k = this.kindOf(s); if (k) kinds.set(s, k); }
    const labAnchors: { state: MapState | null; lat: number; lon: number; hub: Hub; recs: Seizure[] }[] = [];
    const labs = [...kinds].filter(([, k]) => k === 'lab').map(([s]) => s).sort((a, b) => haulWeight(b) - haulWeight(a));
    for (const s of labs) {
      const st = this.stateAt(s.location.lat, s.location.lon);
      const p = { lat: s.location.lat, lon: s.location.lon };
      let a = labAnchors.find((x) => x.state === st && km(x, p) < 60);
      if (!a) { a = { state: st, ...p, hub: hubFor(s), recs: [] }; labAnchors.push(a); }
      a.recs.push(s);
    }
    for (const a of labAnchors) this.addCluster(a.hub, 'lab', a.recs);
    // Everything else: one model per kind at each city (sea and air on the main map, venues on the festival map).
    for (const h of byKey.values()) {
      const byKind = new Map<ClusterKind, Seizure[]>();
      for (const s of h.recs) { const k = kinds.get(s); if (k && k !== 'lab') byKind.set(k, [...(byKind.get(k) ?? []), s]); }
      for (const [k, list] of byKind) this.addCluster(h, k, list);
    }

    // One model per type in each state: busts of the same kind across the state's
    // cities share one model, on the city with the most of them, with a count.
    const byType = new Map<string, Cluster[]>();
    for (const h of byKey.values()) {
      if (!h.state) continue;
      for (const c of h.clusters) {
        const k = `${h.state.name}|${this.modelKey(c)}`;
        if (!byType.has(k)) byType.set(k, []);
        byType.get(k)!.push(c);
      }
    }
    for (const list of byType.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => b.recs.length - a.recs.length || b.kg - a.kg);
      const keep = list[0];
      for (const c of list.slice(1)) {
        keep.recs.push(...c.recs);
        keep.kg += c.kg;
        c.hub.clusters.splice(c.hub.clusters.indexOf(c), 1);
      }
      keep.recs.sort((a, b) => haulWeight(b) - haulWeight(a));
    }

    this.hubs = [...byKey.values()];
    for (const h of this.hubs) this.finishHub(h);
    for (const st of this.states) for (const h of this.hubs) if (h.state === st) st.supply += h.clusters.reduce((t, c) => t + c.recs.length, 0);

    // Keep the selection and focus across data changes (filters, playback).
    this.selHub = this.selected ? this.hubOf(this.selected) : null;
    this.markSelected();
    this.applyLayers();
    for (const st of this.grids.keys()) this.staleGrids.add(st);
    if (this.focus) this.gridFor(this.focus);
    this.applyFocus();
    if (this.pulseIds.size) this.setPulse(this.pulseIds);
  }

  private newHub(key: string, s: Seizure): Hub {
    const group = new THREE.Group();
    group.position.copy(toWorld(s.location.lon, s.location.lat));
    const dot = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true });
    const own = <T extends THREE.Object3D>(o: T) => { o.userData.own = true; return o; };
    const ring = (r0: number, r1: number, op: number) => own(new THREE.Mesh(
      new THREE.RingGeometry(r0, r1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: op, depthWrite: false }),
    ));
    const dotMesh = own(new THREE.Mesh(new THREE.CircleGeometry(0.045, 32).rotateX(-Math.PI / 2), dot));
    dotMesh.position.y = 0.014;
    const ring1 = ring(0.092, 0.104, 0.9);
    ring1.position.y = 0.013;
    const selRing = ring(0.2, 0.214, 1);
    selRing.position.y = 0.013;
    selRing.visible = false;
    const pulse = ring(0.092, 0.104, 0);
    pulse.position.y = 0.013;
    const hit = own(new THREE.Mesh(new THREE.CircleGeometry(0.2, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ visible: false })));
    group.add(dotMesh, ring1, selRing, pulse, hit);
    const atSea = !!s.atSea;
    const hub: Hub = {
      key, city: s.location.city, lat: s.location.lat, lon: s.location.lon, atSea,
      state: atSea ? null : this.stateAt(s.location.lat, s.location.lon),
      recs: [], kg: 0, clusters: [], group, marks: [dotMesh, ring1, selRing, pulse, hit], dot, selRing, pulse, pulseAt: -1e9, fresh: false, hit,
      lead: null, el: document.createElement('div'), width: 0, scale: 0.75,
    };
    hit.userData.hub = hub;
    return hub;
  }

  private addCluster(hub: Hub, kind: ClusterKind, recs: Seizure[]) {
    recs.sort((a, b) => haulWeight(b) - haulWeight(a));
    const c: Cluster = {
      kind, recs, kg: recs.reduce((t, r) => t + (r.quantityKg || 0), 0), hub,
      group: new THREE.Group(), hit: new THREE.Mesh(), offset: new THREE.Vector3(), fade: 0,
      el: document.createElement('div'), top: 0, body: new THREE.Group(), model: 'pills', show: false,
    };
    hub.clusters.push(c);
  }

  private modelKey(c: Cluster): ModelKey {
    if (isVenue(c.kind)) return c.kind;
    if (c.kind === 'air') return 'jet';
    if (c.kind === 'sea') return c.recs[0].atSea ? 'boat' : 'ship';
    const t = new Map<Seizure['drugType'], number>();
    for (const r of c.recs) t.set(r.drugType, (t.get(r.drugType) ?? 0) + (r.quantityKg || 0));
    const top = [...t].sort((a, b) => b[1] - a[1])[0][0];
    return LAB_MODEL[top] ?? 'pills';
  }

  private finishHub(h: Hub) {
    h.recs.sort((a, b) => haulWeight(b) - haulWeight(a));
    h.kg = h.recs.reduce((t, r) => t + (r.quantityKg || 0), 0);
    h.fresh = h.recs.some((r) => this.freshIds.has(r.id));
    h.dot.color.set(this.severity(h.recs[0] ? haulWeight(h.recs[0]) : 0));
    if (h.recs.length > 1) {
      const outer = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.158, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
      outer.userData.own = true;
      outer.position.y = 0.013;
      h.group.add(outer);
      h.marks.push(outer);
    }
    this.hubRoot.add(h.group);

    if (h.clusters.length) {
      // Models stay small, and smaller where cities sit close together, so none overlaps a neighbour.
      let d = Infinity;
      for (const o of this.hubs) if (o !== h && !o.atSea && !h.atSea) d = Math.min(d, Math.hypot(px(o.lon) - px(h.lon), pz(o.lat) - pz(h.lat)));
      h.scale = Math.max(0.3, Math.min(0.75, d * 0.4));
      h.clusters.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
      const n = h.clusters.length;
      // Fan the models out on an arc that widens with their number.
      const spread = n === 1 ? [0] : Array.from({ length: n }, (_, i) => -1.2 + (2.4 * i) / (n - 1));
      const R = h.scale * (n === 1 ? 0.95 : 1.15 + 0.22 * Math.max(0, n - 3));
      const lead: THREE.Vector3[] = [];
      h.clusters.forEach((c, i) => {
        // Up and to the left of the marker: the label runs up and to the right.
        const a = -Math.PI / 2 - 0.85 + spread[i] * 0.85;
        c.offset.set(Math.cos(a) * R, 0, Math.sin(a) * R);
        lead.push(new THREE.Vector3(0, 0.012, 0), c.offset.clone().setY(0.012));
        c.model = this.modelKey(c);
        c.body.scale.setScalar(h.scale);
        c.body.rotation.y = c.kind === 'lab' ? 0.35 : -0.55; // fixed heading: models sit still
        c.group.add(c.body);
        c.hit = new THREE.Mesh(new THREE.SphereGeometry(0.55 * h.scale, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
        c.hit.userData.cluster = c;
        c.group.add(c.hit);
        c.top = h.scale * 0.95;
        c.el.className = this.cls.tag;
        const tag = document.createElement('span');
        tag.setAttribute('role', 'button');
        tag.tabIndex = 0;
        tag.textContent = `${kindLabel(c.recs[0], c.kind)}${c.recs.length > 1 ? ' ×' + c.recs.length : ''}`;
        tag.setAttribute('aria-label', `${kindLabel(c.recs[0], c.kind)}: ${c.recs.length} ${c.recs.length > 1 ? 'busts' : 'bust'}, ${formatGroupHaul(c.kg, c.recs)}`);
        const open = () => this.openCluster(c);
        tag.addEventListener('click', open);
        tag.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
        c.el.appendChild(tag);
        this.overlay.appendChild(c.el);
        c.group.scale.setScalar(0.001);
        c.group.visible = false;
        this.hubRoot.add(c.group);
        this.clusters.push(c);
      });
      h.lead = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lead), lineMat(0xffffff, 0.5));
      h.lead.userData.own = true;
      h.lead.visible = false;
      h.group.add(h.lead);
    }

    // Callout: leader + label, as on the site's globe.
    const el = h.el;
    el.className = this.cls.callout;
    el.style.setProperty('--c', this.severity(h.recs[0] ? haulWeight(h.recs[0]) : 0));
    // Counted from the city's own busts: its models may have merged into a neighbour's.
    const counts = (['sea', 'air', 'lab'] as const).map((k) => (this.mode === 'main' ? h.recs.filter((r) => supplyKind(r) === k).length : 0));
    const tag = h.atSea ? 'AT SEA' : this.mode === 'rave' ? '' : [['SEA', counts[0]], ['AIR', counts[1]], ['LAB', counts[2]]]
      .filter(([, v]) => v).map(([k, v]) => `${k}${(v as number) > 1 ? '×' + v : ''}`).join(' ');
    el.innerHTML = '<svg width="22" height="22" aria-hidden="true"><path d="M0 22 L12 6 L22 6"/></svg><span role="button" tabindex="0"></span>';
    const label = el.querySelector('span')!;
    const city = (h.atSea ? h.city.replace(/,.*$/, '') : h.city).toUpperCase();
    label.append(`${city}${h.recs.length > 1 ? ' ×' + h.recs.length : ''} `);
    if (tag) { const i = document.createElement('i'); i.textContent = tag + ' '; label.appendChild(i); }
    if (h.fresh) { const n = document.createElement('em'); n.textContent = 'NEW'; label.appendChild(n); label.append(' '); }
    const b = document.createElement('b');
    b.textContent = formatGroupHaul(h.kg, h.recs);
    label.appendChild(b);
    label.setAttribute('aria-label', `${h.fresh ? 'New. ' : ''}${h.city}, ${h.recs.length} ${h.recs.length > 1 ? 'seizures' : 'seizure'}, ${formatGroupHaul(h.kg, h.recs)}`);
    const choose = () => { this.selCluster = null; this.cb.onSelect(h.recs[0]); };
    label.addEventListener('click', choose);
    label.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
    this.overlay.appendChild(el);
    h.width = (label.textContent?.length ?? 0) * 6.6 + 30;
  }

  /** The selected city lists every bust there, so each one is a click away. */
  /** A model was clicked: open its biggest bust and list the rest under its label. */
  private openCluster(c: Cluster) {
    this.selCluster = c;
    if (this.selected && c.recs.includes(this.selected)) this.renderCityList();
    else this.cb.onSelect(c.recs[0]);
  }

  private renderCityList() {
    for (const h of this.hubs) h.el.querySelector(`.${this.cls.list}`)?.remove();
    for (const c of this.clusters) c.el.querySelector(`.${this.cls.list}`)?.remove();
    const sc = this.selCluster;
    if (sc && this.selected && sc.recs.includes(this.selected)) {
      if (sc.recs.length > 1) sc.el.appendChild(this.bustList(sc.recs, sc.kg, () => kindLabel(sc.recs[0], sc.kind), true));
      return;
    }
    const h = this.selHub;
    if (!h || h.recs.length < 2) return;
    h.el.appendChild(this.bustList(h.recs, h.kg, (r) => {
      // Party-season busts from the daily feed share the festival map: they have no venue, so show the drug.
      if (this.mode === 'rave' && !isFestivalRecord(r)) return drugLabel(r);
      const k = this.kindOf(r);
      return k ? kindLabel(r, k) : '';
    }, false));
  }

  /** One row per bust, each a click away; a merged model's rows name their city. */
  private bustList(recs: Seizure[], kg: number, label: (r: Seizure) => string, withCity: boolean) {
    const list = document.createElement('div');
    list.className = this.cls.list;
    // The top 8 by size, but the open bust always gets a row.
    const shown = recs.slice(0, 8);
    const sel = this.selected;
    if (sel && recs.includes(sel) && !shown.includes(sel)) shown[7] = sel;
    for (const r of shown) {
      const row = document.createElement('button');
      row.type = 'button';
      if (r === this.selected) row.dataset.on = '';
      row.style.setProperty('--c', this.severity(haulWeight(r)));
      const k = withCity ? '' : label(r);
      const what = (this.mode === 'rave' ? r.caseNo || r.drugType : r.drugName || r.drugType).toUpperCase().slice(0, 34);
      row.textContent = `${r.date} · ${withCity ? r.location.city.toUpperCase() + ' · ' : ''}${what}${k ? ' · ' + k : ''} `;
      const b = document.createElement('b');
      b.textContent = formatHaul(r);
      row.appendChild(b);
      row.addEventListener('click', () => this.cb.onSelect(r));
      list.appendChild(row);
    }
    if (recs.length > 8) {
      const more = document.createElement('small');
      more.textContent = `+${recs.length - 8} more${kg > 0 ? ` · ${formatKg(kg)} in all` : ''}`;
      list.appendChild(more);
    }
    return list;
  }

  /** A case file must always match the place on screen: opening another state
   *  (or going home) closes a case from elsewhere, instead of leaving, say, a
   *  Pune bust open over Haryana. */
  private dropCaseOutside(st: MapState | null) {
    if (!this.selected) return;
    const hub = this.hubOf(this.selected);
    if (st && hub && hub.state === st) return;
    this.cb.onDeselect?.();
  }

  private hubOf(s: Seizure) {
    return this.hubs.find((h) => h.recs.some((r) => r.id === s.id)) ?? null;
  }

  private markSelected() {
    for (const h of this.hubs) {
      const on = h === this.selHub;
      h.selRing.visible = on;
      h.el.toggleAttribute('data-sel', on);
    }
    this.renderCityList();
    this.openModels();
  }

  /** What a bust is, from the record alone: its supply stage on the main map, its venue on the festival map. */
  private kindOf(r: Seizure): ClusterKind | null {
    return this.mode === 'main' ? supplyKind(r) : venueKind(r);
  }

  /** Models open only inside the clicked state, or for the selected bust. */
  private openModels() {
    for (const c of this.clusters) {
      c.show = this.layerOn(c.kind) && ((!!this.focus && c.hub.state === this.focus) || (!!this.selected && c.recs.includes(this.selected)));
      if (c.show) fill(c.body, c.model);
    }
  }

  private layerOn(kind: ClusterKind) {
    if (isVenue(kind)) return true;
    return kind === 'lab' ? this.layers.labs : this.layers.ports;
  }

  private applyLayers() {
    this.routeRoot.visible = this.mode === 'main' && this.layers.routes;
    this.openModels();
  }

  /* ── Focus, camera ────────────────────────────────────────────────── */

  private focusState(st: MapState | null, flyTo = true) {
    this.focus = st;
    if (st && this.loaded) this.gridFor(st);
    this.applyFocus();
    this.cb.onFocus(st ? (st.country
      ? { name: st.name, kg: st.country.kg, count: st.country.seizures, supply: 0, year: st.country.year }
      : { name: st.name, kg: st.kg, count: st.count, supply: st.supply }) : null);
    if (st && flyTo) {
      // Swoop in low over the state, so its towers rise in front of the camera, framing all its markers.
      const v = this.stateView(st, false);
      this.fly(v.target, v.pos, 1600);
    }
  }

  /** The focused state turns into towers and brightens; the rest dim. */
  private applyFocus() {
    const st = this.focus;
    for (const p of this.producers) ((p.block.material as THREE.Material[])[1] as THREE.ShaderMaterial).uniforms.glow.value = st ? 0.7 : 2.2;
    for (const s of this.states) {
      const on = !st || s === st;
      s.liftTo = 0;
      (s.outline.material as THREE.LineBasicMaterial).opacity = on ? 0.85 : 0.25;
      s.side.uniforms.glow.value = on ? (s === st ? 1.8 : 1) : 0.35;
      s.top.color.set(s === st ? 0x0d0d0d : 0x060606);
      (s.districts.material as THREE.LineBasicMaterial).opacity = s === st ? 0.35 : on ? 0.1 : 0.04;
    }
    this.openModels();
  }

  /** A low view over an open state that fits the whole state and all of its city markers
   *  into the part of the map left clear by the panels; `caseOpen` leaves room for the case file. */
  private stateView(st: MapState, caseOpen: boolean) {
    const pts: THREE.Vector3[] = [];
    for (const h of this.hubs) {
      if (h.state !== st) continue;
      const p = h.group.position.clone();
      p.y = this.groundAt(st, p.x, p.z, true);
      pts.push(p, p.clone().setY(p.y + 0.6)); // the marker and its callout above it
    }
    const [w, so, e, n] = st.bounds;
    for (const [lon, lat] of [[w, so], [e, so], [w, n], [e, n]]) pts.push(toWorld(lon, lat, this.stateTop(st, true))); // the whole state
    const centre = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3());
    // The clear part of the canvas, in normalised device coordinates [x0, x1, y0, y1].
    const covered = (this.panelOpen ? PANEL_WIDTH : 0) + (caseOpen ? CASE_WIDTH : 0);
    const clear = this.compact()
      ? caseOpen ? [-0.8, 0.85, 0.3, 0.72] : [-0.85, 0.85, -0.6, 0.6]
      : [-0.9, Math.max(-0.3, 0.9 - (2 * covered) / this.host.clientWidth), -0.8, 0.62];
    const dir = new THREE.Vector3(0.14, 0.62, 0.77).normalize();
    const cam = this.camera.clone();
    const project = (d: number) => {
      cam.position.copy(centre).addScaledVector(dir, d);
      cam.lookAt(centre);
      cam.updateMatrixWorld();
      return new THREE.Box2().setFromPoints(pts.map((c) => { const q = c.clone().project(cam); return new THREE.Vector2(q.x, q.y); }));
    };
    // Back off until it all fits the clear area's size, then slide the view so it sits inside.
    // Sliding changes the perspective a little, so settle over a few rounds.
    let d = 0;
    for (let round = 0; round < 4; round++) {
      let lo = 4, hi = 90; // within the controls' maxDistance
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2;
        const size = project(mid).getSize(new THREE.Vector2());
        if (size.x <= clear[1] - clear[0] && size.y <= clear[3] - clear[2]) hi = mid; else lo = mid;
      }
      d = hi;
      const c = project(d).getCenter(new THREE.Vector2());
      const halfH = d * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      centre.addScaledVector(right, (c.x - (clear[0] + clear[1]) / 2) * halfH * cam.aspect);
      centre.addScaledVector(up, (c.y - (clear[2] + clear[3]) / 2) * halfH);
    }
    return { target: centre, pos: centre.clone().addScaledVector(dir, d) };
  }

  private viewFor(lon: number, lat: number, span: number, y = 0) {
    const t = toWorld(lon, lat, y);
    const dist = Math.max(9, span * (this.compact() ? 2.6 : 1.7));
    const [ux, uy, uz] = [0.18, 0.78, 0.62];
    return { target: t, pos: new THREE.Vector3(t.x + dist * ux, t.y + dist * uy, t.z + dist * uz) };
  }

  private goHome() {
    const h = this.homeView();
    this.fly(h.target, h.pos, 1400);
  }

  private cancelFlight = () => {
    cancelAnimationFrame(this.flight);
    if (this.tracing) {
      this.tracing = false;
      this.traceToken++;
      for (const t of this.traceTimers) window.clearTimeout(t);
      this.traceTimers = [];
      for (const p of this.traceArcs) p.value = 1;
      this.traceRoot?.children.forEach((c) => { if ((c as THREE.Mesh).geometry?.type === 'SphereGeometry') c.visible = false; });
      this.cb.onTraceStop?.();
    }
  };

  private fly(target: THREE.Vector3, pos: THREE.Vector3, dur = 1300) {
    cancelAnimationFrame(this.flight);
    const t0 = performance.now();
    const from = { t: this.controls.target.clone(), p: this.camera.position.clone() };
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
    const d = reducedMotion() ? 0 : dur;
    const step = (now: number) => {
      const t = d ? Math.min(1, (now - t0) / d) : 1;
      const e = ease(t);
      this.controls.target.lerpVectors(from.t, target, e);
      this.camera.position.lerpVectors(from.p, pos, e);
      if (t < 1) this.flight = requestAnimationFrame(step);
    };
    this.flight = requestAnimationFrame(step);
  }

  /** Keep the view over the map: the pan target stays within the world's land. */
  private clampPan() {
    const t = this.controls.target;
    const min = toWorld(-170, 72);
    const max = toWorld(178, -50);
    const c = t.clone().clamp(min, max);
    c.y = t.y;
    if (!c.equals(t)) {
      const d = c.sub(t);
      t.add(d);
      this.camera.position.add(d);
    }
  }

  /* ── Picking ──────────────────────────────────────────────────────── */

  private ray = new THREE.Raycaster();
  private mouse = new THREE.Vector2();

  private pick(ev: PointerEvent): Pick | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.camera);
    const targets: THREE.Object3D[] = [
      ...this.clusters.filter((c) => c.group.visible && c.fade > 0.5).map((c) => c.hit),
      ...this.hubs.filter((h) => h.group.visible).map((h) => h.hit),
      ...this.states.map((s) => s.block),
      ...(this.mode === 'main' ? this.producers.map((p) => p.block) : []),
    ];
    const hits = this.ray.intersectObjects(targets, false);
    if (!hits.length) return null;
    const c = hits.find((x) => x.object.userData.cluster);
    if (c) return { cluster: c.object.userData.cluster as Cluster };
    const h = hits.find((x) => x.object.userData.hub);
    if (h) return { hub: h.object.userData.hub as Hub };
    const o = hits[0].object.userData;
    if (o.producer) return { producer: o.producer as ProducerView };
    return { state: o.state as MapState };
  }

  private onDown = (e: PointerEvent) => { this.downAt = [e.clientX, e.clientY]; };

  private onUp = (e: PointerEvent) => {
    if (!this.downAt || Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) > 6) return;
    const p = this.pick(e);
    if (!p) return;
    if ('cluster' in p) this.openCluster(p.cluster);
    else if ('hub' in p) this.cb.onSelect(p.hub.recs[0]);
    else if ('producer' in p) this.showProducer(p.producer.country);
    else if (p.state) {
      this.setOpenProducer(null);
      if (this.scope === 'world' && !p.state.country) this.setScope('india', false);
      if (this.scope === 'india' && p.state.country) this.setScope('world', false);
      const next = p.state === this.focus ? null : p.state;
      this.dropCaseOutside(next);
      this.focusState(next);
      if (!next) this.goHome();
    }
  };

  private onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const p = this.pick(e);
    this.renderer.domElement.style.cursor = p ? 'pointer' : '';
    if (!p) { this.tip.hidden = true; return; }
    const rect = this.host.getBoundingClientRect();
    this.tip.style.transform = `translate(${e.clientX - rect.left + 14}px,${e.clientY - rect.top + 14}px)`;
    const line = (...parts: (string | [string, string])[]) => {
      const div = document.createElement('div');
      for (const part of parts) {
        if (typeof part === 'string') div.append(part);
        else { const el = document.createElement(part[0]); el.textContent = part[1]; div.appendChild(el); }
      }
      return div;
    };
    this.tip.replaceChildren();
    if ('producer' in p) {
      const q = p.producer;
      this.tip.append(
        line(['b', q.country], ' ', ['span', q.crop === 'COCA' ? 'coca bush' : 'opium poppy']),
        line(`${q.ha.toLocaleString('en-IN')} ha under cultivation`),
        line(['span', `Survey, ${q.year}`]),
      );
    } else if ('cluster' in p) {
      const c = p.cluster;
      this.tip.append(
        line(['b', [...new Set(c.recs.map((r) => r.location.city))].slice(0, 3).join(', ')], ' ', ['span', c.kind === 'lab' ? 'LABS' : kindLabel(c.recs[0], c.kind)]),
        line(`${c.recs.length} ${c.recs.length > 1 ? 'busts' : 'bust'} · ${formatGroupHaul(c.kg, c.recs)}`),
      );
    } else if ('hub' in p) {
      const h = p.hub;
      this.tip.append(line(['b', h.city]), line(`${h.recs.length} ${h.recs.length > 1 ? 'seizures' : 'seizure'} · ${formatGroupHaul(h.kg, h.recs)}`));
    } else {
      const s = p.state;
      this.tip.append(
        line(['b', s.name]),
        line(s.count ? `${s.kg > 0 ? formatKg(s.kg) + ' seized · ' : ''}${s.count} ${s.count > 1 ? 'busts' : 'bust'}` : 'No seizures in the records'),
        ...(this.mode === 'main' ? [line(['span', s.supply ? `${s.supply} sea / air / lab · click to open` : 'click to open'])] : []),
      );
    }
    this.tip.hidden = false;
  };

  private onLeave = () => { this.tip.hidden = true; };

  /* ── Frame ────────────────────────────────────────────────────────── */

  private v3 = new THREE.Vector3();

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const reduced = reducedMotion();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time.value = reduced ? 1.2 : now / 1000;
    // Routes end inside coastal and border states: draw them over the blocks so each one
    // visibly reaches its destination, except while a state is open with its towers.
    const overBlocks = !this.focus;
    for (const m of this.routeMats) m.depthTest = !overBlocks;
    const k = reduced ? 1 : 1 - Math.exp(-dt * 7);

    for (const s of this.states) {
      s.h += (this.heightTo(s) - s.h) * k;
      s.lift += (s.liftTo - s.lift) * k;
      const top = s.h + s.lift;
      s.block.scale.z = top;
      s.outline.position.y = top + 0.004;
      s.districts.position.y = top + 0.006;
    }

    for (const [st, g] of this.grids) {
      g.update(st === this.focus, dt, reduced);
      g.mesh.position.y = this.stateTop(st) + 0.002;
    }

    for (const c of this.clusters) {
      const h = c.hub;
      const target = c.show ? 1 : 0;
      c.fade = reduced ? target : c.fade + (target - c.fade) * 0.18;
      c.group.visible = c.fade > 0.02;
      c.group.scale.setScalar(Math.max(0.001, c.fade));
      const cx = h.group.position.x + c.offset.x;
      const cz = h.group.position.z + c.offset.z;
      c.group.position.set(cx, this.groundAt(h.state, cx, cz) + 0.01, cz);
    }

    // The clicked producer's crop landmark pops up out of its block, with a little overshoot.
    for (const p of this.producers) {
      const target = p === this.openProducer ? 1 : 0;
      p.fade = reduced ? target : p.fade + (target - p.fade) * (target ? 0.09 : 0.2);
      p.mark.visible = p.fade > 0.02;
      const pop = target && !reduced ? 1 + 0.18 * Math.sin(Math.min(1, p.fade) * Math.PI) : 1;
      p.mark.scale.setScalar(p.markSize * Math.max(0.001, p.fade) * pop);
    }

    const dist = this.camera.position.distanceTo(this.controls.target);
    for (const h of this.hubs) {
      // In an open state each city stands on its tower.
      h.group.position.y = this.groundAt(h.state, h.group.position.x, h.group.position.z);
      const dim = !!this.focus && h.state !== this.focus;
      h.dot.opacity = dim ? 0.3 : 1;
      // Markers keep a small, constant size on screen.
      const ms = Math.min(1.6, this.camera.position.distanceTo(h.group.position) * 0.07);
      for (const m of h.marks) m.scale.set(ms, 1, ms);
      if (h.lead) {
        h.lead.visible = h.clusters.some((c) => c.fade > 0.5);
        // Leaders run from the top of the city's tower down to its models on the plaza.
        if (h.lead.visible) {
          const pos = h.lead.geometry.getAttribute('position') as THREE.BufferAttribute;
          h.clusters.forEach((c, i) => pos.setY(2 * i + 1, c.group.position.y - h.group.position.y + 0.002));
          pos.needsUpdate = true;
        }
      }
      const p = (now - h.pulseAt) / 1100;
      const pm = h.pulse.material as THREE.MeshBasicMaterial;
      if (p >= 0 && p < 2 && !reduced) {
        const f = p % 1;
        h.pulse.scale.set(ms * (1 + f * 2.4), 1, ms * (1 + f * 2.4));
        pm.opacity = 0.9 * (1 - f);
      } else if (h.fresh) {
        // NEW since the last sweep: a slow ripple (a still ring with reduced motion).
        const f = reduced ? 0.35 : (now % 2600) / 2600;
        h.pulse.scale.set(ms * (1 + f * 2), 1, ms * (1 + f * 2));
        pm.opacity = reduced ? 0.6 : 0.7 * (1 - f);
      } else pm.opacity = 0;
    }

    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist * 0.9;
    fog.far = dist * 2.0;
    this.controls.update();
    this.clampPan();
    this.updateWatch(now, reduced);
    this.runFx(now);
    this.place();
    this.renderer.render(this.scene, this.camera);
  };

  /** Each hub's place among its own country's hubs by kg (India counts as one country), so every country gets its top cities labelled. */
  private hubRank() {
    if (this.rankCache?.hubs === this.hubs) return this.rankCache.rank;
    const groups = new Map<string, Hub[]>();
    for (const h of this.hubs) {
      const k = h.state?.country?.iso3 ?? (h.atSea ? 'SEA' : 'IND');
      groups.set(k, [...(groups.get(k) ?? []), h]);
    }
    const rank = new Map<Hub, number>();
    for (const [k, g] of groups) {
      // India has the live news feed and dozens of cities: its top four share each tier.
      g.sort((a, b) => b.kg - a.kg).forEach((h, i) => rank.set(h, k === 'IND' ? Math.floor(i / 4) : i));
    }
    this.rankCache = { hubs: this.hubs, rank };
    return rank;
  }

  /** Source labels on their spots; callouts packed so none overlap, the selected and biggest first. */
  private place() {
    const w = this.host.clientWidth;
    const hh = this.host.clientHeight;
    const v3 = this.v3;
    const main = this.mode === 'main';
    for (const p of this.pins) {
      v3.copy(p.pos).project(this.camera);
      const vis = main && v3.z < 1 && Math.abs(v3.x) < 1.1 && Math.abs(v3.y) < 1.1;
      p.el.style.display = vis ? '' : 'none';
      if (vis) p.el.style.transform = `translate(${((v3.x + 1) / 2) * w}px,${((1 - v3.y) / 2) * hh}px)`;
    }
    const placed: number[][] = [];
    const overlaps = (box: number[]) => placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
    for (const p of this.producers) {
      v3.copy(p.pos).project(this.camera);
      const x = ((v3.x + 1) / 2) * w;
      const y = ((1 - v3.y) / 2) * hh;
      const on = main && v3.z < 1 && x > 0 && x + p.width < w && y > 30 && y < hh;
      p.el.toggleAttribute('data-on', on);
      if (on) { placed.push([x, y - 26, x + p.width, y]); p.el.style.transform = `translate(${x}px,${y}px)`; }
    }
    const wide = this.scope === 'world' && !this.focus; // the world view labels every region's top cities
    const max = this.compact() ? (wide ? 7 : 5) : wide ? 30 : 12;
    const sel = this.selHub;
    const focus = this.focus;
    const rank = this.hubRank();
    const order = [...this.hubs].sort((a, b) =>
      Number(b === sel) - Number(a === sel) || Number(b.state === focus) - Number(a.state === focus) ||
      (wide ? rank.get(a)! - rank.get(b)! : 0) || b.kg - a.kg);
    // Model labels first: they sit on what the reader is looking at.
    for (const c of this.clusters) {
      const on = c.fade > 0.6;
      c.el.toggleAttribute('data-on', on);
      c.el.toggleAttribute('data-sel', c === this.selCluster);
      if (!on) continue;
      v3.copy(c.group.position).setY(c.group.position.y + c.top).project(this.camera);
      const x = ((v3.x + 1) / 2) * w;
      const y = ((1 - v3.y) / 2) * hh;
      c.el.style.transform = `translate(${x}px,${y}px)`;
      placed.push([x - 60, y - 18, x + 60, y + (c === this.selCluster ? 24 * Math.min(9, c.recs.length) : 0)]);
    }
    let shown = 0;
    for (const h of order) {
      const isSel = h === sel;
      const dim = !!focus && h.state !== focus;
      v3.copy(h.group.position).project(this.camera);
      const x = ((v3.x + 1) / 2) * w;
      const y = ((1 - v3.y) / 2) * hh;
      const box = [x, y - 26, x + h.width, y];
      const inView = v3.z < 1 && x > 0 && y > 30 && y < hh;
      const on = inView && (isSel || (!dim && h.kg > 10 && shown < max && x + h.width < w && !overlaps(box)));
      h.el.toggleAttribute('data-on', on);
      if (on) {
        placed.push(isSel && h.recs.length > 1 ? [x, y - 26, x + 260, y + 24 * Math.min(9, h.recs.length)] : box);
        if (!isSel) shown++;
        h.el.style.transform = `translate(${x}px,${y}px)`;
      }
    }
  }
}

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mesh as topoMesh, merge, feature as topoFeature } from 'topojson-client';
import type { Topology, GeometryCollection, GeometryObject } from 'topojson-specification';
import { geoContains, geoBounds, geoCentroid } from 'd3-geo';
import worldUrl from 'world-atlas/countries-50m.json?url';
import type { Seizure } from '../../types';
import { supplyKind, supplyLabel, type SupplyKind } from '../../utils/supply';
import { venueKind, VENUE_LABEL, type VenueKind } from '../../utils/venue';
import {
  KX, px, pz, toWorld, SOURCES, ROUTES, PRODUCERS, formatHa, ringArea, lineGeometry, shapesOf, polygonsOf, km,
  type Producer, type Route, type LonLat,
} from './geo';
import type { TraceVehicle } from '../../utils/trace';
import { smugglerDrone, smugglerTruck } from './models/drone.js';
import { trawler, aircraft, lab as methLab } from './models/real.js';
import { cargoShip, pillFactory, heroinRefinery, cannabisFarm } from './models/real2.js';
import { festivalStage, nightclub, villaParty, beachParty, cruiseShip, darknetParcel, cocaPlantation, poppyValley } from './models/real3.js';
import { hudify } from './models/hud.js';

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
}

export interface MapCallbacks {
  onSelect: (s: Seizure) => void;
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

const formatKg = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)}T` : `${kg >= 10 ? Math.round(kg) : kg.toFixed(1)}KG`);
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const lineMat = (color: THREE.ColorRepresentation, opacity: number) =>
  new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });

/* ── Models ─────────────────────────────────────────────────────────── */

type ModelKey = 'boat' | 'ship' | 'jet' | 'drone' | 'truck' | 'meth' | 'pills' | 'heroin' | 'weed' | VenueKind | 'coca' | 'poppy';
const BUILD: Record<ModelKey, () => THREE.Group> = {
  boat: trawler, ship: cargoShip, jet: aircraft, drone: smugglerDrone, truck: smugglerTruck, meth: methLab, pills: pillFactory, heroin: heroinRefinery, weed: cannabisFarm,
  stage: festivalStage, club: nightclub, villa: villaParty, beach: beachParty, cruise: cruiseShip, ring: darknetParcel,
  coca: cocaPlantation, poppy: poppyValley,
};
/** Supply busts on the main map; venues on the festival map. */
type ClusterKind = SupplyKind | VenueKind;
const isVenue = (k: ClusterKind): k is VenueKind => k in VENUE_LABEL;
const kindLabel = (r: Seizure, k: ClusterKind) => (isVenue(k) ? VENUE_LABEL[k] : supplyLabel(r, k));
/** A lab shows what it made most of: meth rig, heroin refinery, cannabis farm, or a pill factory for the rest. */
const LAB_MODEL: Partial<Record<Seizure['drugType'], ModelKey>> = { meth: 'meth', heroin: 'heroin', opium: 'heroin', cannabis: 'weed' };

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

/* ── Shaders ────────────────────────────────────────────────────────── */

const SIDE_VS = 'varying float vY; void main(){ vY = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const SIDE_FS = 'uniform vec3 color; uniform float glow; varying float vY; void main(){ gl_FragColor = vec4(color * (0.015 + 0.26 * pow(vY, 2.2)) * glow, 1.0); }';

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
  /** Has a record from the latest weekly sweep. */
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
  mark: THREE.Object3D;
  markSize: number;
  fade: number;
}

type Pick =
  | { cluster: Cluster }
  | { hub: Hub }
  | { producer: ProducerView }
  | { state: MapState };

const heightOf = (kg: number) => (kg > 0 ? 0.25 + 0.62 * Math.log10(1 + kg) : 0.12);
const ORDER: Record<ClusterKind, number> = { lab: 0, sea: 1, air: 2, stage: 3, club: 4, villa: 5, beach: 6, cruise: 7, ring: 8 };

export class FlatMap {
  private host: HTMLElement;
  private cb: MapCallbacks;
  private cls: MapClasses;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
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
  private clusters: Cluster[] = [];
  private producers: ProducerView[] = [];
  private openProducer: ProducerView | null = null;
  /** The model whose busts are listed (it was clicked). */
  private selCluster: Cluster | null = null;
  private pins: { el: HTMLDivElement; pos: THREE.Vector3 }[] = [];
  private hubRoot = new THREE.Group();
  private routeRoot = new THREE.Group();
  private supplyRoot = new THREE.Group(); // producers + source regions: the main map only
  private districtLines: (name: string) => number[][][] = () => [];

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

    this.scene.add(this.hubRoot, this.routeRoot, this.supplyRoot);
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
    this.applyLayers();
    if (this.loaded) this.rebuild();
    // The festival map is India only; switching maps starts from the top.
    if (modeChanged) {
      if (mode === 'rave') this.scope = 'india';
      this.setScope(this.scope);
    }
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
    if (this.scope === 'world') this.setScope('india', false);
    if (hub.state !== this.focus) this.focusState(hub.state, false);
    const cluster = hub.clusters.find((c) => c.recs.includes(s));
    if (cluster && !this.layerOn(cluster.kind)) {
      if (cluster.kind === 'lab') this.layers.labs = true;
      else this.layers.ports = true;
      this.applyLayers();
    }
    if (flyTo) {
      const v = this.selectionView(s);
      if (v) this.fly(v.target, v.pos);
    }
  }

  /** The close-up on a selected bust: its model if it has one, else its city marker. */
  private selectionView(s: Seizure) {
    const hub = this.hubOf(s);
    if (!hub) return null;
    const cluster = hub.clusters.find((c) => c.recs.includes(s));
    const base = this.stateTop(hub.state, true);
    const at = hub.group.position.clone().setY(base);
    const compact = this.compact();
    if (cluster) {
      // Zoom in on the model beside the city marker, slightly off-centre so the case file doesn't cover it.
      const mp = at.clone().add(cluster.offset);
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
   * Source-to-bust trace: a glowing route from where the drug is grown to the
   * selected bust, drawn as a vehicle carries the load along it (a drone over
   * the Punjab border, a boat at sea, a jet from the Andes, a lorry from
   * Myanmar) with the camera riding behind. Rings burst at the source and the
   * bust. onStep says which of PRODUCED (0), MOVED (1), SEIZED (2) is on screen.
   */
  trace(s: Seizure, path: LonLat[], vehicle: TraceVehicle, onStep: (step: number) => void) {
    this.setSelected(s, false);
    this.clearTrace();
    const hub = this.hubOf(s);
    const endY = hub ? this.stateTop(hub.state, true) + 0.05 : 0.05;
    // Climb gently from the ground at the source to the top of the bust's state.
    const pts = path.map(([lon, lat], i) => {
      const t = i / (path.length - 1);
      return toWorld(lon, lat, 0.25 + (endY - 0.25) * t * t + Math.sin(t * Math.PI) * 0.5);
    });
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const length = curve.getLength();
    // Follow distance grows with the route: the Andes leg is a third of the world.
    const span = Math.min(48, Math.max(11, length / 3.2));

    const root = new THREE.Group();
    this.scene.add(root);
    this.traceRoot = root;
    const progress = { value: 0 };
    const fade = { value: 1 };
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.min(900, Math.round(length * 12) + 120), span * 0.0028, 8, false),
      new THREE.ShaderMaterial({
        uniforms: { time: this.time, progress, fade, dashes: { value: length / (span * 0.06) } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        // Drawn up to the vehicle; packets of light stream along it towards the bust, brightest near the head.
        fragmentShader: `uniform float time; uniform float progress; uniform float fade; uniform float dashes; varying vec2 vUv;
          void main(){
            if (vUv.x > progress) discard;
            // A comet tail: bright at the vehicle, sparking dashes, fading to a faint trace behind.
            float behind = progress - vUv.x;
            float tail = exp(-behind * 9.0);
            float dash = smoothstep(0.55, 0.75, fract(vUv.x * dashes - time * 1.4));
            float a = 0.07 + tail * (0.35 + dash * 0.6) + exp(-behind * 60.0) * 0.6;
            gl_FragColor = vec4(vec3(1.0), clamp(a, 0.0, 1.0) * fade);
          }`,
        transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      }),
    );
    tube.renderOrder = 5;
    root.add(tube);
    this.traceProgress = progress;

    const end = this.selectionView(s);
    if (reducedMotion() || !end) {
      progress.value = 1;
      onStep(2);
      if (end) this.fly(end.target, end.pos);
      return;
    }

    const view = (p: THREE.Vector3, d: number) => ({ target: p.clone(), pos: new THREE.Vector3(p.x + d * 0.1, p.y + d * 0.8, p.z + d * 0.6) });
    // Open wide on the growing region, then close in to ride the route.
    const wide = Math.max(24, span * 1.3);
    const start = view(pts[0], wide);
    onStep(0);
    const token = ++this.traceToken;
    this.tracing = true;
    this.fly(start.target, start.pos, 1300);
    this.burst(pts[0], span * 0.09, 3, performance.now() + 900);

    // The load, carried by its vehicle, black and white like the other models.
    const carrier = template(vehicle).clone();
    const size = span * 0.085;
    carrier.scale.multiplyScalar(size);
    carrier.visible = false;
    carrier.renderOrder = 6;
    root.add(carrier);
    this.traceCarrier = carrier;
    const tan = new THREE.Vector3();
    const place = (u: number, now: number) => {
      const p = curve.getPointAt(u);
      curve.getTangentAt(Math.min(0.999, Math.max(0.001, u)), tan);
      carrier.position.copy(p);
      // The trail streams out behind the vehicle; drones and jets bob as they fly.
      const air = vehicle === 'drone' || vehicle === 'jet';
      carrier.position.y += air ? Math.sin(now / 260) * size * 0.04 : 0;
      carrier.rotation.set(0, Math.atan2(-tan.z, tan.x), 0);
      if (vehicle === 'jet') carrier.rotateX(Math.sin(u * Math.PI * 6) * 0.25); // gentle banking
    };

    // Hold on the source, then ride the route, then land on the bust.
    const ride = window.setTimeout(() => {
      if (token !== this.traceToken) return;
      onStep(1);
      carrier.visible = true;
      const t0 = performance.now();
      const dur = Math.min(7000, 3200 + length * 22);
      const fromPos = this.camera.position.clone(), fromTgt = this.controls.target.clone();
      const flat = new THREE.Vector3(), up = new THREE.Vector3(), chasePos = new THREE.Vector3(), chaseTgt = new THREE.Vector3();
      const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
      const step = (now: number) => {
        if (token !== this.traceToken) return;
        const t = Math.min(1, (now - t0) / dur);
        const e = ease(t);
        progress.value = e;
        place(Math.min(0.999, e), now);
        // Chase cam: low behind the vehicle, looking ahead along the route.
        // It swings in from the wide opening shot over the first fifth.
        const u = Math.min(0.995, e);
        const p = carrier.position;
        curve.getTangentAt(Math.max(0.001, u), tan);
        flat.set(tan.x, 0, tan.z).normalize();
        chaseTgt.copy(p).addScaledVector(flat, size * 5);
        const k = t < 0.2 ? ease(t / 0.2) : 1;
        const out = t > 0.85 ? ease((t - 0.85) / 0.15) : 0; // ease off before the arrival shot
        const back = size * 8 * (1 + out * 1.5);
        chasePos.copy(p).addScaledVector(flat, -back).add(up.set(0, size * 4.2 * (1 + out * 2), 0));
        this.camera.position.lerpVectors(fromPos, chasePos, k);
        this.controls.target.lerpVectors(fromTgt, chaseTgt, k);
        if (t < 1) { this.flight = requestAnimationFrame(step); return; }
        this.tracing = false;
        onStep(2);
        this.burst(pts[pts.length - 1], Math.max(0.5, span * 0.05), 3, performance.now());
        this.beam(pts[pts.length - 1], span, performance.now());
        this.shrinkCarrier(performance.now());
        // Once the load lands the trail fades, leaving the close-up on the bust clean.
        const f0 = performance.now() + 600;
        this.fx.push((now) => {
          fade.value = Math.max(0, 1 - Math.max(0, now - f0) / 1400);
          return fade.value > 0 && token === this.traceToken;
        });
        this.fly(end.target, end.pos, 1500);
      };
      this.flight = requestAnimationFrame(step);
    }, 1700);
    this.traceTimers.push(ride);
  }

  private traceRoot: THREE.Group | null = null;
  private traceCarrier: THREE.Object3D | null = null;
  private traceProgress: { value: number } | null = null;
  private traceToken = 0;
  private tracing = false;
  private traceTimers: number[] = [];
  /** Short animations (bursts, beams); each returns false when finished. */
  private fx: ((now: number) => boolean)[] = [];

  /** Rings that spread out from a point on the ground and fade. */
  private burst(at: THREE.Vector3, radius: number, rings: number, t0: number) {
    const root = this.traceRoot;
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

  /** A shaft of light rising from the bust as the load lands. */
  private beam(at: THREE.Vector3, span: number, t0: number) {
    const root = this.traceRoot;
    if (!root) return;
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 1, 1, 16, 1, true).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    m.position.copy(at);
    root.add(m);
    this.fx.push((now) => {
      const k = (now - t0) / 1800;
      if (k >= 1 || !m.parent) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); return false; }
      const r = span * 0.006, h = span * 0.22;
      m.scale.set(r, h * (0.1 + 0.9 * Math.min(1, k * 3)), r);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.38 * (k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8);
      return true;
    });
  }

  /** The vehicle drops its load into the bust and disappears. */
  private shrinkCarrier(t0: number) {
    const c = this.traceCarrier;
    if (!c) return;
    const s0 = c.scale.x;
    this.fx.push((now) => {
      const k = (now - t0) / 600;
      if (k >= 1 || !c.parent) { c.removeFromParent(); return false; }
      c.scale.setScalar(s0 * (1 - k));
      return true;
    });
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
    this.traceCarrier = null;
    this.traceProgress = null;
    if (this.traceRoot) {
      this.scene.remove(this.traceRoot);
      this.traceRoot.traverse((o) => {
        // The carrier shares the model template's geometry: leave it.
        if ((o as THREE.Mesh).isMesh && o.parent === this.traceRoot && !o.userData.shared) {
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
    this.setOpenProducer(null);
    this.focusState(null, false);
    this.goHome();
  }

  focusStateByName(name: string | null) {
    if (name && this.scope === 'world') this.setScope('india', false);
    this.focusState(name ? this.states.find((s) => s.name === name) ?? null : null);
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
      : { target: toWorld(64, 22), pos: new THREE.Vector3(px(64), 72, pz(22) + 50) };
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
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(v), r.arch ? 400 : 120, r.arch ? 0.1 : 0.05, 6, false);
    const mat = new THREE.ShaderMaterial({
      uniforms: { time: this.time, color: { value: CYAN }, seed: { value: Math.random() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float time; uniform vec3 color; uniform float seed; varying vec2 vUv;
        void main(){ float head = fract(time * 0.22 + seed);
        float d = head - vUv.x; float trail = d > 0.0 ? exp(-d * 9.0) : 0.0;
        gl_FragColor = vec4(mix(color, vec3(1.0), trail * 0.5) * (0.6 + trail), 0.16 + trail * 0.9); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    return new THREE.Mesh(geo, mat);
  }

  private async load() {
    try {
      const [world, india] = await Promise.all([
        fetch(worldUrl).then((r) => { if (!r.ok) throw new Error(`world map: HTTP ${r.status}`); return r.json() as Promise<Topology>; }),
        fetch(`${import.meta.env.BASE_URL}india-districts.topojson`).then((r) => { if (!r.ok) throw new Error(`India map: HTTP ${r.status}`); return r.json() as Promise<Topology>; }),
      ]);
      if (this.disposed) return;
      this.buildWorld(world);
      this.buildIndia(india);
      this.loaded = true;
      this.rebuild();
      this.cb.onLoad();
    } catch (e) {
      if (!this.disposed) this.cb.onError(e instanceof Error ? e.message : String(e));
    }
  }

  private buildWorld(world: Topology) {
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
      const hatch: number[][][] = [];
      for (let k = w - (n - s); k < e; k += 0.9) {
        let run: number[][] | null = null;
        for (let u = 0; u <= n - s; u += 0.25) {
          const p = [k + u, s + u];
          const inside = p[0] >= w && p[0] <= e && geoContains(f, p as [number, number]);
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
    const mark = template(p.crop === 'COCA' ? 'coca' : 'poppy').clone();
    const markSize = mark.scale.x * (2 + 4 * Math.sqrt(p.ha / 261000)); // on top of the template's own normalising scale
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
  private buildState(name: string, feature: GeoJSON.Feature): MapState {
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
    const districts = new THREE.LineSegments(lineGeometry(this.districtLines(name), 0), lineMat(0xffffff, 0.1));
    const group = new THREE.Group();
    group.add(block, outline, districts);
    const [[w, s], [e, n]] = geoBounds(feature);
    const h = heightOf(0);
    const st: MapState = { name, feature, bounds: [w, s, e, n], group, block, outline, districts, top, side, h, hTo: h, lift: 0, liftTo: 0, kg: 0, count: 0, supply: 0 };
    block.userData.state = st;
    return st;
  }

  private stateAt(lat: number, lon: number) {
    const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
    if (!this.stateCache.has(key)) this.stateCache.set(key, this.states.find((st) => geoContains(st.feature, [lon, lat])) ?? null);
    return this.stateCache.get(key)!;
  }

  /** Height the models and markers stand on. `settled` uses where the state is heading, for camera targets. */
  private stateTop(st: MapState | null, settled = false) {
    if (!st) return 0;
    return settled ? st.hTo + st.liftTo : st.h + st.lift;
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
    for (const st of this.states) st.hTo = heightOf(st.kg);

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
    const kinds = new Map<Seizure, SupplyKind>();
    if (this.mode === 'main') for (const s of recs) { const k = supplyKind(s); if (k) kinds.set(s, k); }
    const labAnchors: { state: MapState | null; lat: number; lon: number; hub: Hub; recs: Seizure[] }[] = [];
    const labs = [...kinds].filter(([, k]) => k === 'lab').map(([s]) => s).sort((a, b) => b.quantityKg - a.quantityKg);
    for (const s of labs) {
      const st = this.stateAt(s.location.lat, s.location.lon);
      const p = { lat: s.location.lat, lon: s.location.lon };
      let a = labAnchors.find((x) => x.state === st && km(x, p) < 60);
      if (!a) { a = { state: st, ...p, hub: hubFor(s), recs: [] }; labAnchors.push(a); }
      a.recs.push(s);
    }
    for (const a of labAnchors) this.addCluster(a.hub, 'lab', a.recs);
    for (const h of byKey.values()) {
      for (const kind of ['sea', 'air'] as const) {
        const list = h.recs.filter((s) => kinds.get(s) === kind);
        if (list.length) this.addCluster(h, kind, list);
      }
      // Festival map: one model per kind of venue at each city.
      if (this.mode === 'rave') {
        const byVenue = new Map<VenueKind, Seizure[]>();
        for (const s of h.recs) { const v = venueKind(s); if (!byVenue.has(v)) byVenue.set(v, []); byVenue.get(v)!.push(s); }
        for (const [v, list] of byVenue) this.addCluster(h, v, list);
      }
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
      keep.recs.sort((a, b) => b.quantityKg - a.quantityKg);
    }

    this.hubs = [...byKey.values()];
    for (const h of this.hubs) this.finishHub(h);
    for (const st of this.states) for (const h of this.hubs) if (h.state === st) st.supply += h.clusters.reduce((t, c) => t + c.recs.length, 0);

    // Keep the selection and focus across data changes (filters, playback).
    this.selHub = this.selected ? this.hubOf(this.selected) : null;
    this.markSelected();
    this.applyLayers();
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
    recs.sort((a, b) => b.quantityKg - a.quantityKg);
    const c: Cluster = {
      kind, recs, kg: recs.reduce((t, r) => t + (r.quantityKg || 0), 0), hub,
      group: new THREE.Group(), hit: new THREE.Mesh(), offset: new THREE.Vector3(), fade: 0,
      el: document.createElement('div'), top: 0,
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
    h.recs.sort((a, b) => b.quantityKg - a.quantityKg);
    h.kg = h.recs.reduce((t, r) => t + (r.quantityKg || 0), 0);
    h.fresh = h.recs.some((r) => this.freshIds.has(r.id));
    h.dot.color.set(this.severity(h.recs[0]?.quantityKg || 0));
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
        const body = template(this.modelKey(c)).clone();
        body.scale.multiplyScalar(h.scale);
        body.rotation.y = c.kind === 'lab' ? 0.35 : -0.55; // fixed heading: models sit still
        c.group.add(body);
        c.hit = new THREE.Mesh(new THREE.SphereGeometry(0.55 * h.scale, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
        c.hit.userData.cluster = c;
        c.group.add(c.hit);
        c.top = h.scale * 0.95;
        c.el.className = this.cls.tag;
        const tag = document.createElement('span');
        tag.setAttribute('role', 'button');
        tag.tabIndex = 0;
        tag.textContent = `${kindLabel(c.recs[0], c.kind)}${c.recs.length > 1 ? ' ×' + c.recs.length : ''}`;
        tag.setAttribute('aria-label', `${kindLabel(c.recs[0], c.kind)}: ${c.recs.length} ${c.recs.length > 1 ? 'busts' : 'bust'}, ${formatKg(c.kg)}`);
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
    el.style.setProperty('--c', this.severity(h.recs[0]?.quantityKg || 0));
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
    b.textContent = formatKg(h.kg);
    label.appendChild(b);
    label.setAttribute('aria-label', `${h.fresh ? 'New. ' : ''}${h.city}, ${h.recs.length} ${h.recs.length > 1 ? 'seizures' : 'seizure'}, ${formatKg(h.kg)}`);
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
    const kinds = new Map<Seizure, ClusterKind>();
    for (const c of h.clusters) for (const r of c.recs) kinds.set(r, c.kind);
    h.el.appendChild(this.bustList(h.recs, h.kg, (r) => { const k = kinds.get(r); return k ? kindLabel(r, k) : ''; }, false));
  }

  /** One row per bust, each a click away; a merged model's rows name their city. */
  private bustList(recs: Seizure[], kg: number, label: (r: Seizure) => string, withCity: boolean) {
    const list = document.createElement('div');
    list.className = this.cls.list;
    for (const r of recs.slice(0, 8)) {
      const row = document.createElement('button');
      row.type = 'button';
      if (r === this.selected) row.dataset.on = '';
      row.style.setProperty('--c', this.severity(r.quantityKg || 0));
      const k = withCity ? '' : label(r);
      const what = (this.mode === 'rave' ? r.caseNo || r.drugType : r.drugType).toUpperCase().slice(0, 34);
      row.textContent = `${r.date} · ${withCity ? r.location.city.toUpperCase() + ' · ' : ''}${what}${k ? ' · ' + k : ''} `;
      const b = document.createElement('b');
      b.textContent = formatKg(r.quantityKg || 0);
      row.appendChild(b);
      row.addEventListener('click', () => this.cb.onSelect(r));
      list.appendChild(row);
    }
    if (recs.length > 8) {
      const more = document.createElement('small');
      more.textContent = `+${recs.length - 8} more · ${formatKg(kg)} in all`;
      list.appendChild(more);
    }
    return list;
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
  }

  private layerOn(kind: ClusterKind) {
    if (isVenue(kind)) return true;
    return kind === 'lab' ? this.layers.labs : this.layers.ports;
  }

  private applyLayers() {
    this.routeRoot.visible = this.mode === 'main' && this.layers.routes;
  }

  /* ── Focus, camera ────────────────────────────────────────────────── */

  private focusState(st: MapState | null, flyTo = true) {
    this.focus = st;
    this.applyFocus();
    this.cb.onFocus(st ? { name: st.name, kg: st.kg, count: st.count, supply: st.supply } : null);
    if (st && flyTo) {
      const [w, s, e, n] = st.bounds;
      const v = this.viewFor((w + e) / 2, (s + n) / 2, Math.max((e - w) * KX, n - s), st.hTo);
      this.fly(v.target, v.pos);
    }
  }

  /** The focused state rises and brightens; the rest dim. */
  private applyFocus() {
    const st = this.focus;
    for (const s of this.states) {
      const on = !st || s === st;
      s.liftTo = s === st ? 0.6 : 0;
      (s.outline.material as THREE.LineBasicMaterial).opacity = on ? 0.85 : 0.25;
      s.side.uniforms.glow.value = on ? (s === st ? 1.8 : 1) : 0.35;
      s.top.color.set(s === st ? 0x0d0d0d : 0x060606);
      (s.districts.material as THREE.LineBasicMaterial).opacity = s === st ? 0.35 : on ? 0.1 : 0.04;
    }
  }

  private viewFor(lon: number, lat: number, span: number, y = 0) {
    const t = toWorld(lon, lat, y);
    const dist = Math.max(9, span * (this.compact() ? 2.6 : 1.7));
    return { target: t, pos: new THREE.Vector3(t.x + dist * 0.18, t.y + dist * 0.78, t.z + dist * 0.62) };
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
      if (this.traceProgress) this.traceProgress.value = 1;
      this.traceCarrier?.removeFromParent();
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
      if (this.scope === 'world') this.setScope('india', false);
      const next = p.state === this.focus ? null : p.state;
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
        line(`${c.recs.length} ${c.recs.length > 1 ? 'busts' : 'bust'} · ${formatKg(c.kg)}`),
      );
    } else if ('hub' in p) {
      const h = p.hub;
      this.tip.append(line(['b', h.city]), line(`${h.recs.length} ${h.recs.length > 1 ? 'seizures' : 'seizure'} · ${formatKg(h.kg)}`));
    } else {
      const s = p.state;
      this.tip.append(
        line(['b', s.name]),
        line(s.count ? `${formatKg(s.kg)} seized · ${s.count} ${s.count > 1 ? 'busts' : 'bust'}` : 'No seizures in the records'),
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
    const k = reduced ? 1 : 1 - Math.exp(-dt * 7);

    for (const s of this.states) {
      s.h += (s.hTo - s.h) * k;
      s.lift += (s.liftTo - s.lift) * k;
      const top = s.h + s.lift;
      s.block.scale.z = top;
      s.outline.position.y = top + 0.004;
      s.districts.position.y = top + 0.006;
    }

    for (const c of this.clusters) {
      const h = c.hub;
      // Models open only inside the clicked state, or for the selected bust.
      const show = this.layerOn(c.kind) && ((!!this.focus && h.state === this.focus) || (!!this.selected && c.recs.includes(this.selected)));
      const target = show ? 1 : 0;
      c.fade = reduced ? target : c.fade + (target - c.fade) * 0.18;
      c.group.visible = c.fade > 0.02;
      c.group.scale.setScalar(Math.max(0.001, c.fade));
      c.group.position.set(h.group.position.x + c.offset.x, this.stateTop(h.state) + 0.01, h.group.position.z + c.offset.z);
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
      h.group.position.y = this.stateTop(h.state);
      const dim = !!this.focus && h.state !== this.focus;
      h.dot.opacity = dim ? 0.3 : 1;
      // Markers keep a small, constant size on screen.
      const ms = Math.min(1.6, this.camera.position.distanceTo(h.group.position) * 0.07);
      for (const m of h.marks) m.scale.set(ms, 1, ms);
      if (h.lead) h.lead.visible = h.clusters.some((c) => c.fade > 0.5);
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
    this.runFx(now);
    this.place();
    this.renderer.render(this.scene, this.camera);
  };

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
    const max = this.compact() ? 5 : 12;
    const sel = this.selHub;
    const focus = this.focus;
    const order = [...this.hubs].sort((a, b) =>
      Number(b === sel) - Number(a === sel) || Number(b.state === focus) - Number(a.state === focus) || b.kg - a.kg);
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

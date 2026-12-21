import * as THREE from 'three';
import { geoContains } from 'd3-geo';
import { LON0, LAT0, KX } from './geo';

/* ════════════════════════════════════════════════════════════════════
   THE CITY GRID
   When a state is opened its top turns into a dense field of square
   tiles. They come up as dots, from the middle outward. Around the busts
   they grow into towers, tall where the most kilos were seized and glowing
   cyan; everywhere else the tiles stay flat, in the site's black-and-
   hairline style. Closing the state sinks them back to dots and they fade.
   The ground under each 3D model is kept clear so the models stand on an
   open plaza.
   ════════════════════════════════════════════════════════════════════ */

export interface HeatSpot { x: number; z: number; kg: number }
export interface Plaza { x: number; z: number; r: number }

/** Grows a tower over its share of the opening: `l` runs 0 → 1 for that tower. */
const easeOutBack = (t: number) => {
  const c1 = 1.70158 * 0.6;
  return 1 + (c1 + 1) * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};
/** How far one tower is through the opening, from the grid's overall progress `p` and its delay. */
const local = (p: number, delay: number) => Math.min(1, Math.max(0, (p - delay * 0.45) / 0.55));
const grown = (l: number) => (l <= 0 ? 0 : easeOutBack(l));

const VS = `
attribute float aH; attribute float aHot; attribute float aDelay;
uniform float uP; uniform float uCell;
varying vec2 vUv; varying float vTop; varying float vSide; varying float vY; varying float vHot;
float eob(float t){ float c1 = 1.70158 * 0.6; return 1.0 + (c1 + 1.0) * pow(t - 1.0, 3.0) + c1 * pow(t - 1.0, 2.0); }
void main(){
  float l = clamp((uP - aDelay * 0.45) / 0.55, 0.0, 1.0);
  float g = l <= 0.0 ? 0.0 : eob(l);
  // Tall towers are slimmer than flat tiles, so the gaps between them still show from a low camera.
  float foot = mix(0.2, mix(0.84, 0.6, aHot), smoothstep(0.0, 0.35, l)) * uCell;
  vec3 p = position;
  p.xz *= foot;
  p.y *= max(0.004, aH * g);
  vUv = uv; vTop = normal.y; vSide = abs(normal.x); vY = position.y; vHot = aHot;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
}`;

const FS = `
uniform vec3 uHot; uniform float uA;
varying vec2 vUv; varying float vTop; varying float vSide; varying float vY; varying float vHot;
void main(){
  vec2 e2 = min(vUv, 1.0 - vUv);
  float d = min(e2.x, e2.y);
  float edge = 1.0 - smoothstep(0.0, fwidth(d) * 1.5, d);
  vec3 c = mix(vec3(1.0), uHot, vHot);
  vec3 face = vTop > 0.5 ? c * mix(0.05, 0.45, vHot) : c * (0.015 + mix(0.2, 0.55, vHot) * pow(vY, 2.0));
  // The sides facing east and west are in shade, so each tower reads as its own block.
  face *= 1.0 - 0.6 * vSide;
  vec3 rim = c * mix(0.45, 1.0, vHot);
  gl_FragColor = vec4(mix(face, rim, edge * (vTop > 0.5 ? 1.0 : 0.75)), uA);
}`;

/** Height of a flat tile, as a share of the tallest tower. */
const FLAT = 0.025;

interface Cell { x: number; z: number; delay: number; h: number; hash: number }

export class CityGrid {
  readonly mesh: THREE.InstancedMesh;
  /** Opening progress: 0 = put away, 1 = every tower up. */
  p = 0;
  private cells: Cell[] = [];
  private index = new Map<string, Cell>();
  private x0: number;
  private z0: number;
  private cell: number;
  private span: number;
  private mat: THREE.ShaderMaterial;
  private aH: THREE.InstancedBufferAttribute;
  private aHot: THREE.InstancedBufferAttribute;

  constructor(feature: GeoJSON.Feature, bounds: [number, number, number, number], hot: THREE.ColorRepresentation) {
    const [w, s, e, n] = bounds;
    const sx = (e - w) * KX;
    const sz = n - s;
    this.span = Math.max(sx, sz);
    // About 700 towers over the state's box, whatever its size.
    this.cell = Math.min(0.4, Math.max(0.05, Math.sqrt((sx * sz) / 700)));
    this.x0 = (w - LON0) * KX;
    this.z0 = -(n - LAT0);
    const cx = this.x0 + sx / 2;
    const cz = this.z0 + sz / 2;
    const half = Math.hypot(sx, sz) / 2 || 1;
    for (let j = 0; j * this.cell <= sz; j++) {
      for (let i = 0; i * this.cell <= sx; i++) {
        const x = this.x0 + i * this.cell;
        const z = this.z0 + j * this.cell;
        if (!geoContains(feature, [LON0 + x / KX, LAT0 - z])) continue;
        const hash = fract(Math.sin(i * 127.1 + j * 311.7) * 43758.5453);
        const c: Cell = { x, z, hash, h: 0, delay: Math.min(1, Math.hypot(x - cx, z - cz) / half + hash * 0.12) };
        this.cells.push(c);
        this.index.set(`${i},${j}`, c);
      }
    }

    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const count = this.cells.length;
    this.aH = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    this.aHot = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    const delay = new THREE.InstancedBufferAttribute(new Float32Array(this.cells.map((c) => c.delay)), 1);
    geo.setAttribute('aH', this.aH);
    geo.setAttribute('aHot', this.aHot);
    geo.setAttribute('aDelay', delay);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uP: { value: 0 }, uCell: { value: this.cell }, uHot: { value: new THREE.Color(hot) }, uA: { value: 0 } },
      vertexShader: VS, fragmentShader: FS, transparent: true,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, count);
    const m = new THREE.Matrix4();
    this.cells.forEach((c, k) => this.mesh.setMatrixAt(k, m.makeTranslation(c.x, 0, c.z)));
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.frustumCulled = false; // the shader sizes the towers, so the box three.js would cull by is wrong
    this.mesh.visible = false;
  }

  /** Tall cyan towers around the busts, flat tiles everywhere else, including under the models. */
  setHeat(spots: HeatSpot[], plazas: Plaza[]) {
    const top = Math.min(2.6, Math.max(0.7, this.span * 0.28));
    const sigma = Math.max(this.cell * 1.6, this.span * 0.06);
    const dens = this.cells.map((c) => spots.reduce((t, sp) => {
      const d2 = (c.x - sp.x) ** 2 + (c.z - sp.z) ** 2;
      return t + (Math.log10(1 + sp.kg) + 0.3) * Math.exp(-d2 / (2 * sigma * sigma));
    }, 0));
    const max = Math.max(1e-6, ...dens);
    this.cells.forEach((c, k) => {
      const v = dens[k] / max;
      // Only the area around the busts rises; the rest of the state stays a flat floor of tiles.
      const rise = Math.max(0, (v - 0.15) / 0.85);
      let h = FLAT * top + (rise > 0 ? top * 0.97 * rise ** 1.2 * (0.8 + 0.4 * c.hash) : 0);
      let hot = Math.min(1, Math.max(0, (v - 0.22) / 0.33));
      if (plazas.some((p) => (c.x - p.x) ** 2 + (c.z - p.z) ** 2 < p.r * p.r)) { h = FLAT * top; hot = 0; }
      c.h = h;
      this.aH.setX(k, h);
      this.aHot.setX(k, hot);
    });
    this.aH.needsUpdate = true;
    this.aHot.needsUpdate = true;
  }

  /** Step toward open (1) or put away (0). Opening takes ~1.6 s, closing ~0.9 s. */
  update(open: boolean, dt: number, reduced: boolean) {
    const to = open ? 1 : 0;
    this.p = reduced ? to : open ? Math.min(1, this.p + dt / 1.6) : Math.max(0, this.p - dt / 0.9);
    this.mat.uniforms.uP.value = this.p;
    // The dots fade in at the start of the opening, and out once they have sunk.
    this.mat.uniforms.uA.value = Math.min(1, this.p / 0.06);
    this.mesh.visible = this.p > 0;
  }

  private cellAt(x: number, z: number) {
    return this.index.get(`${Math.round((x - this.x0) / this.cell)},${Math.round((z - this.z0) / this.cell)}`);
  }

  /** How high the tower under a point stands right now. */
  heightAt(x: number, z: number) {
    const c = this.cellAt(x, z);
    return c && this.p > 0 ? c.h * grown(local(this.p, c.delay)) : 0;
  }

  /** How high the tower under a point will stand once the grid is open: for camera targets. */
  finalHeightAt(x: number, z: number) {
    return this.cellAt(x, z)?.h ?? 0;
  }
}

function fract(v: number) {
  return v - Math.floor(v);
}

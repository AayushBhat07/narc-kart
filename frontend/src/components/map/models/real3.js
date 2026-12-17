import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { M, V2, mat, mesh, at, cylZ, boxZ, tube, rod } from './real.js';

/* Festival venues and source-country landmarks, in the same build as
   real.js / real2.js: +X forward, +Z up, about 2 units across, base at z = 0.
   Each returns a THREE.Group. */

const rnd = (() => { let s = 11; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const flat = (m) => { m.userData.flat = true; return m; };
const ground = (c) => mat(c, { roughness: 1 });
const wood = mat(0x6b4a2b, { roughness: 0.9 });
const thatch = mat(0xb59a5a, { roughness: 1 });
const sand = ground(0xd8c28f);
const water = mat(0x2a6f8a, { roughness: 0.15, metalness: 0.1 });
const leaf = new THREE.MeshStandardMaterial({ color: 0x3f7a35, roughness: 0.7, side: THREE.DoubleSide });
const dark = mat(0x1a1a1a, { roughness: 0.6 });
const truss = mat(0x9a9ea3, { metalness: 0.7, roughness: 0.35 });
const cardboard = mat(0xb08b5a, { roughness: 0.9 });
const red = new THREE.MeshStandardMaterial({ color: 0xc8261e, roughness: 0.6, side: THREE.DoubleSide });

/** A slab with rounded corners, top at z = 0. */
function pad(w, d, r, material, h = 0.03) {
  const s = new THREE.Shape();
  const x = w / 2 - r, y = d / 2 - r;
  s.moveTo(-x, -d / 2); s.lineTo(x, -d / 2); s.absarc(x, -y, r, -Math.PI / 2, 0); s.lineTo(w / 2, y);
  s.absarc(x, y, r, 0, Math.PI / 2); s.lineTo(-x, d / 2); s.absarc(-x, y, r, Math.PI / 2, Math.PI);
  s.lineTo(-w / 2, -y); s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  return mesh(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -h), material);
}

/** One merged mesh of small standing people (a crowd), so the map stays cheap. */
function crowd(spots, material = dark, h = 0.11) {
  const gs = [];
  for (const [x, y] of spots) {
    const k = h * (0.85 + rnd() * 0.3);
    gs.push(new THREE.CapsuleGeometry(k * 0.16, k * 0.5, 2, 6).rotateX(Math.PI / 2).translate(x, y, k * 0.42));
    gs.push(new THREE.SphereGeometry(k * 0.13, 8, 6).translate(x, y, k * 0.86));
    if (rnd() > 0.55) gs.push(new THREE.CapsuleGeometry(k * 0.05, k * 0.35, 2, 4).translate(x + k * 0.1, y, k * 1.0)); // a raised arm
  }
  return mesh(mergeGeometries(gs), material);
}

/** A box truss between two points: four chords and zigzag lacing, merged. */
function trussBar(a, b, w = 0.04) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A), len = dir.length();
  const gs = [];
  const chord = (dx, dy) => new THREE.CylinderGeometry(0.005, 0.005, len, 5).rotateZ(Math.PI / 2).translate(len / 2, dx, dy);
  for (const [dx, dy] of [[-w / 2, -w / 2], [w / 2, -w / 2], [-w / 2, w / 2], [w / 2, w / 2]]) gs.push(chord(dx, dy));
  const n = Math.max(2, Math.round(len / w));
  for (let i = 0; i < n; i++) {
    const x0 = (i / n) * len, x1 = ((i + 1) / n) * len;
    for (const [p, q] of [[[x0, -w / 2, -w / 2], [x1, w / 2, -w / 2]], [[x0, -w / 2, w / 2], [x1, w / 2, w / 2]], [[x0, -w / 2, -w / 2], [x1, -w / 2, w / 2]], [[x0, w / 2, -w / 2], [x1, w / 2, w / 2]]]) {
      const P = new THREE.Vector3(...p), Q = new THREE.Vector3(...q), d = Q.clone().sub(P);
      const c = new THREE.CylinderGeometry(0.003, 0.003, d.length(), 4);
      c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
      c.translate(...P.clone().add(d.multiplyScalar(0.5)).toArray());
      gs.push(c);
    }
  }
  const m = mesh(mergeGeometries(gs), truss);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
  m.position.copy(A);
  return m;
}

/** A speaker cabinet with two cones on the front (+X). */
function speaker(w, d, h) {
  const g = new THREE.Group();
  g.add(boxZ(d, w, h, dark));
  for (const z of [h * 0.3, h * 0.72]) g.add(at(mesh(new THREE.CylinderGeometry(w * 0.32, w * 0.36, 0.01, 18).rotateZ(Math.PI / 2), M.darkSteel), d / 2, 0, z));
  return g;
}

/** A palm: curved trunk and a crown of drooping fronds. */
function palm(h, lean = 0.15) {
  const g = new THREE.Group();
  g.add(tube([[0, 0, 0], [lean * 0.3, 0, h * 0.5], [lean, 0, h]], 0.022, wood, 7));
  const fronds = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rnd() * 0.3;
    const s = new THREE.Shape(V2([[0, 0], [0.04, 0.08], [0.03, 0.22], [0, 0.3], [-0.03, 0.22], [-0.04, 0.08]]));
    fronds.push(new THREE.ShapeGeometry(s).rotateX(Math.PI / 2 - 0.9).rotateZ(a - Math.PI / 2).translate(lean, 0, h));
  }
  g.add(flat(mesh(mergeGeometries(fronds), leaf, false)));
  for (let i = 0; i < 3; i++) g.add(at(mesh(new THREE.SphereGeometry(0.016, 8, 6), wood), lean + Math.cos(i * 2) * 0.02, Math.sin(i * 2) * 0.02, h - 0.02));
  return g;
}

/** String lights: a sagging wire with bulbs. */
function lights(a, b, sag = 0.06, n = 9) {
  const g = new THREE.Group();
  const pts = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - Math.sin(Math.PI * t) * sag]); }
  g.add(tube(pts, 0.002, M.rubber, 3));
  const bulbs = [];
  for (let i = 1; i < n; i++) { const t = i / n; bulbs.push(new THREE.SphereGeometry(0.009, 6, 5).translate(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - Math.sin(Math.PI * t) * sag - 0.012)); }
  g.add(mesh(mergeGeometries(bulbs), M.white));
  return g;
}

/* ── Festival main stage: truss roof, LED wall, line arrays, crowd ── */
export function festivalStage() {
  const g = new THREE.Group();
  g.add(pad(2.0, 1.8, 0.25, ground(0x4c5a37)));
  // Stage deck at the back, facing +X towards the crowd.
  const S = new THREE.Group();
  S.add(boxZ(0.62, 1.2, 0.16, dark));
  for (let i = 0; i < 4; i++) S.add(at(boxZ(0.05, 0.3, 0.012, M.steel), 0.31, -0.45 + i * 0.3, 0.05)); // skirt panels
  // Ground-supported roof: four towers and a truss grid.
  const H = 0.82;
  for (const x of [-0.28, 0.28]) for (const y of [-0.62, 0.62]) S.add(trussBar([x, y, 0], [x, y, H], 0.045));
  for (const x of [-0.28, 0.28]) S.add(trussBar([x, -0.62, H], [x, 0.62, H], 0.045));
  for (const y of [-0.62, 0, 0.62]) S.add(trussBar([-0.28, y, H], [0.28, y, H], 0.045));
  const roof = boxZ(0.7, 1.36, 0.02, M.white);
  roof.position.z = H + 0.03;
  S.add(roof);
  // LED wall at the back, DJ riser and booth.
  S.add(at(boxZ(0.03, 0.8, 0.5, mat(0x0e1a2a, { roughness: 0.2 })), -0.27, 0, 0.2));
  for (let i = 1; i < 8; i++) S.add(at(boxZ(0.032, 0.002, 0.5, M.darkSteel), -0.27, -0.4 + i * 0.1, 0.2));
  S.add(at(boxZ(0.24, 0.4, 0.06, dark), -0.08, 0, 0.16));
  S.add(at(boxZ(0.08, 0.36, 0.1, M.darkSteel), 0.02, 0, 0.22));
  S.add(at(crowd([[-0.04, -0.06]], dark, 0.14), 0, 0, 0.22)); // the DJ
  // Flown line arrays either side, sub stacks on the ground.
  for (const y of [-0.72, 0.72]) {
    for (let i = 0; i < 5; i++) { const b = speaker(0.12, 0.08, 0.05); b.position.set(0.24, y, H - 0.12 - i * 0.055); b.rotation.y = -0.04 * i; S.add(b); }
    S.add(at(speaker(0.14, 0.12, 0.2), 0.36, y, 0));
  }
  // Moving-head fixtures on the front truss.
  for (let i = 0; i < 6; i++) S.add(at(mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.05, 10), M.darkSteel), 0.28, -0.5 + i * 0.2, H - 0.05));
  S.position.set(-0.6, 0, 0);
  g.add(S);
  // Crowd barrier and the crowd in front of the stage.
  for (let i = 0; i <= 12; i++) g.add(at(boxZ(0.012, 0.1, 0.07, M.steel), -0.12, -0.6 + i * 0.1, 0));
  g.add(at(boxZ(0.01, 1.22, 0.008, M.steel), -0.12, 0, 0.07));
  const spots = [];
  for (let r = 0; r < 7; r++) for (let c = 0; c < 11; c++) if (rnd() > 0.18) spots.push([-0.02 + r * 0.11 + (rnd() - 0.5) * 0.05, -0.55 + c * 0.11 + (rnd() - 0.5) * 0.05]);
  g.add(crowd(spots));
  // Front-of-house tent.
  const F = new THREE.Group();
  F.add(boxZ(0.16, 0.22, 0.06, dark));
  for (const [x, y] of [[-0.09, -0.12], [0.09, -0.12], [-0.09, 0.12], [0.09, 0.12]]) F.add(at(cylZ(0.006, 0.006, 0.2, 5, M.steel), x, y, 0));
  F.add(at(mesh(new THREE.ConeGeometry(0.17, 0.08, 4).rotateZ(Math.PI / 4).rotateX(Math.PI / 2), M.white), 0, 0, 0.24));
  F.position.set(0.82, 0, 0);
  g.add(F);
  return g;
}

/* ── Nightclub: a cut-away club with a lit dance floor and DJ booth ── */
export function nightclub() {
  const g = new THREE.Group();
  g.add(pad(2.0, 1.7, 0.12, mat(0x3a3a3a, { roughness: 0.95 })));
  const W = 1.3, D = 1.0, H = 0.5;
  const C = new THREE.Group();
  // Floor, back and side walls; the front and right are cut away to show the room.
  C.add(boxZ(W, D, 0.03, mat(0x222222)));
  C.add(at(boxZ(W, 0.04, H, mat(0x2d2d33)), 0, D / 2, 0));
  C.add(at(boxZ(0.04, D, H, mat(0x2d2d33)), -W / 2, 0, 0));
  C.add(at(boxZ(W, 0.04, 0.1, mat(0x2d2d33)), 0, -D / 2, 0)); // low front wall
  // Dance floor tiles.
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) C.add(at(boxZ(0.12, 0.12, 0.008, (i + j) % 2 ? M.white : mat(0x555555)), -0.05 + i * 0.13, -0.24 + j * 0.13, 0.03));
  // DJ booth on a riser against the back wall, speakers either side.
  C.add(at(boxZ(0.4, 0.16, 0.08, dark), -0.1, 0.38, 0.03));
  C.add(at(boxZ(0.32, 0.1, 0.1, M.darkSteel), -0.1, 0.32, 0.11));
  C.add(at(crowd([[-0.1, 0.4]], dark, 0.13), 0, 0, 0.11));
  for (const x of [-0.42, 0.22]) C.add(at(speaker(0.12, 0.1, 0.26), x, 0.4, 0.03));
  // Bar along the left wall with stools and bottle shelves.
  C.add(at(boxZ(0.12, 0.6, 0.14, wood), -0.5, -0.05, 0.03));
  C.add(at(boxZ(0.04, 0.6, 0.18, wood), -0.61, -0.05, 0.22));
  const bottles = [];
  for (let i = 0; i < 14; i++) bottles.push(new THREE.CylinderGeometry(0.008, 0.01, 0.05, 6).rotateX(Math.PI / 2).translate(-0.6, -0.32 + i * 0.04, 0.27));
  C.add(mesh(mergeGeometries(bottles), mat(0x6a8a5a, { roughness: 0.2 })));
  for (let i = 0; i < 5; i++) C.add(at(cylZ(0.022, 0.016, 0.1, 10, M.steel), -0.4, -0.28 + i * 0.12, 0.03));
  // Mirror ball and a ceiling truss.
  C.add(trussBar([-W / 2, 0, H], [W / 2, 0, H], 0.035));
  C.add(rod([0.1, 0, H], [0.1, 0, H - 0.08], 0.002, M.steel));
  C.add(at(mesh(new THREE.IcosahedronGeometry(0.05, 1), M.steel), 0.1, 0, H - 0.13));
  // Dancers.
  const spots = [];
  for (let i = 0; i < 20; i++) spots.push([-0.02 + rnd() * 0.56, -0.28 + rnd() * 0.5]);
  C.add(at(crowd(spots, dark, 0.12), 0, 0, 0.03));
  C.position.set(-0.2, 0.15, 0);
  g.add(C);
  // Entrance canopy, rope line and a queue on the street side.
  g.add(at(boxZ(0.3, 0.06, 0.02, M.white), 0.5, -0.4, 0.34));
  for (const x of [0.38, 0.62]) g.add(at(cylZ(0.006, 0.006, 0.34, 6, M.steel), x, -0.43, 0));
  for (let i = 0; i < 5; i++) g.add(at(cylZ(0.008, 0.01, 0.08, 8, M.steel), 0.62 + i * 0.1, -0.6, 0));
  g.add(tube([[0.62, -0.6, 0.075], [0.67, -0.6, 0.05], [0.72, -0.6, 0.075], [0.77, -0.6, 0.05], [0.82, -0.6, 0.075], [0.87, -0.6, 0.05], [1.02, -0.6, 0.075]], 0.004, red, 4));
  g.add(crowd([[0.66, -0.7], [0.76, -0.72], [0.86, -0.69], [0.95, -0.71], [0.5, -0.5]]));
  // Neon sign frame on the roof.
  const sign = new THREE.Group();
  sign.add(boxZ(0.5, 0.03, 0.14, dark));
  for (let i = 0; i < 4; i++) sign.add(at(mesh(new THREE.TorusGeometry(0.035, 0.005, 6, 16).rotateX(Math.PI / 2), M.white), -0.18 + i * 0.12, -0.02, 0.07));
  sign.position.set(-0.2, -0.36, 0.5);
  g.add(sign);
  return g;
}

/* ── Villa / farmhouse party: house, pool deck, speakers, string lights ── */
export function villaParty() {
  const g = new THREE.Group();
  g.add(pad(2.0, 1.8, 0.2, ground(0x4c5a37)));
  // Two-storey villa with a flat roof terrace and a pergola.
  const V = new THREE.Group();
  V.add(boxZ(0.7, 0.55, 0.32, M.white));
  V.add(at(boxZ(0.48, 0.55, 0.26, M.white), -0.11, 0, 0.32));
  V.add(at(boxZ(0.74, 0.59, 0.02, mat(0xcfcac0)), 0, 0, 0.32));
  V.add(at(boxZ(0.52, 0.59, 0.02, mat(0xcfcac0)), -0.11, 0, 0.58));
  // Glass doors and windows on the pool side (+X).
  for (let i = 0; i < 3; i++) V.add(at(boxZ(0.01, 0.13, 0.22, M.glassDark), 0.35, -0.18 + i * 0.18, 0.04));
  for (let i = 0; i < 2; i++) V.add(at(boxZ(0.01, 0.14, 0.12, M.glassDark), 0.13, -0.12 + i * 0.24, 0.41));
  for (let i = 0; i < 5; i++) V.add(at(boxZ(0.012, 0.012, 0.2, wood), 0.24 + (i % 2) * 0.1, -0.22 + Math.floor(i / 2) * 0.22, 0.34));
  for (let i = 0; i < 4; i++) V.add(at(boxZ(0.14, 0.012, 0.012, wood), 0.29, -0.24 + i * 0.15, 0.54));
  V.position.set(-0.55, 0.15, 0);
  g.add(V);
  // Pool with deck and loungers.
  g.add(at(boxZ(1.0, 0.7, 0.012, wood), 0.32, 0.1, 0));
  g.add(at(boxZ(0.7, 0.4, 0.004, water), 0.34, 0.12, 0.012));
  for (let i = 0; i <= 6; i++) g.add(at(boxZ(0.012, 0.42, 0.016, M.white), -0.01 + i * 0.117, 0.12, 0.012));
  for (let i = 0; i < 4; i++) {
    const L = new THREE.Group();
    L.add(boxZ(0.16, 0.06, 0.03, M.white));
    const back = boxZ(0.05, 0.06, 0.012, M.white); back.rotation.y = -0.9; back.position.set(-0.07, 0, 0.03); L.add(back);
    L.position.set(0.05 + i * 0.18, -0.18, 0.012);
    g.add(L);
  }
  // Inflatable ring and a float in the pool.
  g.add(at(mesh(new THREE.TorusGeometry(0.045, 0.014, 8, 20), red), 0.5, 0.18, 0.02));
  // DJ table and speakers on the lawn, string lights from the house to poles.
  g.add(at(boxZ(0.18, 0.32, 0.12, dark), 0.75, 0.62, 0));
  g.add(at(boxZ(0.1, 0.24, 0.03, M.darkSteel), 0.75, 0.62, 0.12));
  for (const y of [0.4, 0.84]) g.add(at(speaker(0.1, 0.09, 0.22), 0.78, y, 0));
  for (const [x, y] of [[0.85, -0.55], [0.85, 0.35]]) g.add(at(cylZ(0.008, 0.008, 0.42, 6, wood), x, y, 0));
  g.add(lights([-0.2, -0.13, 0.32], [0.85, -0.55, 0.42]));
  g.add(lights([-0.2, 0.43, 0.32], [0.85, 0.35, 0.42]));
  g.add(lights([0.85, -0.55, 0.42], [0.85, 0.35, 0.42], 0.05));
  // Guests on the lawn and the deck, parked cars at the gate.
  const spots = [];
  for (let i = 0; i < 16; i++) spots.push([0.3 + rnd() * 0.5, 0.48 + rnd() * 0.32]);
  for (let i = 0; i < 6; i++) spots.push([-0.05 + rnd() * 0.75, -0.32 + rnd() * 0.08]);
  g.add(crowd(spots));
  for (let i = 0; i < 3; i++) {
    const car = new THREE.Group();
    car.add(at(boxZ(0.22, 0.1, 0.05, i === 1 ? mat(0x8a1c1c) : mat(0x2b2f36)), 0, 0, 0.02));
    car.add(at(boxZ(0.12, 0.09, 0.04, M.glassDark), -0.01, 0, 0.07));
    for (const [x, y] of [[-0.07, -0.05], [0.07, -0.05], [-0.07, 0.05], [0.07, 0.05]]) car.add(at(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 12), M.rubber), x, y, 0.022));
    car.position.set(-0.6 + i * 0.3, -0.7, 0);
    g.add(car);
  }
  // Compound wall and gate.
  for (const [x0, x1] of [[-0.95, -0.15], [0.15, 0.95]]) g.add(at(boxZ(x1 - x0, 0.03, 0.1, M.white), (x0 + x1) / 2, -0.85, 0));
  g.add(palm(0.55, 0.12).translateX(-0.85).translateY(0.7));
  g.add(palm(0.48, -0.1).translateX(0.1).translateY(0.75));
  return g;
}

/* ── Beach party: sand, surf line, shack bar, DJ tent, bonfire, palms ── */
export function beachParty() {
  const g = new THREE.Group();
  g.add(pad(2.0, 1.8, 0.3, sand));
  // Sea along the front edge with a line of surf.
  g.add(at(boxZ(2.0, 0.42, 0.01, water), 0, -0.68, 0));
  g.add(tube(Array.from({ length: 13 }, (_, i) => [-1 + i / 6, -0.47 + Math.sin(i * 1.3) * 0.02, 0.012]), 0.006, M.white, 3));
  // Shack bar: stilts, thatched hip roof, counter and stools.
  const B = new THREE.Group();
  for (const [x, y] of [[-0.25, -0.2], [0.25, -0.2], [-0.25, 0.2], [0.25, 0.2]]) B.add(at(cylZ(0.015, 0.015, 0.34, 6, wood), x, y, 0));
  B.add(at(mesh(new THREE.ConeGeometry(0.44, 0.2, 4).rotateZ(Math.PI / 4).rotateX(Math.PI / 2).scale(1.1, 0.9, 1), thatch), 0, 0, 0.44));
  B.add(at(boxZ(0.5, 0.06, 0.14, wood), 0, -0.2, 0));
  B.add(at(boxZ(0.52, 0.1, 0.012, wood), 0, -0.2, 0.14));
  for (let i = 0; i < 4; i++) B.add(at(cylZ(0.02, 0.014, 0.09, 8, wood), -0.18 + i * 0.12, -0.3, 0));
  for (let i = 0; i < 3; i++) B.add(at(boxZ(0.4, 0.03, 0.01, wood), 0, 0.16, 0.1 + i * 0.08));
  B.position.set(-0.6, 0.45, 0);
  g.add(B);
  // DJ tent with speakers, facing the dancers on the sand.
  const T = new THREE.Group();
  for (const [x, y] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]]) T.add(at(cylZ(0.006, 0.006, 0.3, 5, M.steel), x, y, 0));
  T.add(at(mesh(new THREE.ConeGeometry(0.25, 0.12, 4).rotateZ(Math.PI / 4).rotateX(Math.PI / 2), M.white), 0, 0, 0.36));
  T.add(at(boxZ(0.12, 0.26, 0.1, dark), 0, 0, 0));
  T.add(at(boxZ(0.08, 0.2, 0.03, M.darkSteel), 0, 0, 0.1));
  T.add(at(crowd([[-0.08, 0]], dark, 0.13), 0, 0, 0));
  for (const y of [-0.26, 0.26]) T.add(at(speaker(0.11, 0.1, 0.24), 0.06, y, 0));
  T.position.set(0.55, 0.5, 0);
  g.add(T);
  // Bonfire: logs in a cone and flames.
  const F = new THREE.Group();
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; F.add(rod([Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0], [0, 0, 0.1], 0.008, wood, 5)); }
  F.add(at(mesh(new THREE.ConeGeometry(0.04, 0.12, 7), mat(0xff8a2a, { emissive: 0xff6a00, emissiveIntensity: 0.6 })), 0, 0, 0.1));
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; F.add(at(mesh(new THREE.DodecahedronGeometry(0.02), M.darkSteel), Math.cos(a) * 0.11, Math.sin(a) * 0.11, 0.01)); }
  F.position.set(0.0, -0.12, 0);
  g.add(F);
  // Dancers around the fire and the DJ, string lights between the palms.
  const spots = [];
  for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2, r = 0.18 + rnd() * 0.25; spots.push([Math.cos(a) * r + 0.12, Math.sin(a) * r * 0.9 + 0.1]); }
  g.add(crowd(spots));
  const palms = [[-0.9, -0.2, 0.6, 0.18], [-0.3, -0.35, 0.52, -0.12], [0.9, -0.15, 0.58, -0.16], [0.95, 0.75, 0.5, 0.1]];
  for (const [x, y, h, l] of palms) g.add(palm(h, l).translateX(x).translateY(y));
  g.add(lights([-0.9 + 0.18, -0.2, 0.58], [-0.3 - 0.12, -0.35, 0.5]));
  g.add(lights([-0.3 - 0.12, -0.35, 0.5], [0.9 - 0.16, -0.15, 0.56], 0.09, 12));
  return g;
}

/* ── Cruise ship: tiered superstructure, funnel, pool deck, lifeboats ── */
export function cruiseShip() {
  const g = new THREE.Group();
  const L = 1.9, B = 0.36;
  // Hull: a lofted box with a raked bow and a flat transom, sitting in calm water.
  g.add(at(boxZ(2.0, 0.7, 0.008, water), 0, 0, 0));
  const hull = new THREE.Shape(V2([[-L / 2, -B / 2], [L * 0.28, -B / 2], [L / 2, 0], [L * 0.28, B / 2], [-L / 2, B / 2]]));
  g.add(at(mesh(new THREE.ExtrudeGeometry(hull, { depth: 0.12, bevelEnabled: false }), M.hullBlue), 0, 0, 0));
  g.add(at(mesh(new THREE.ExtrudeGeometry(hull, { depth: 0.006, bevelEnabled: false }), M.white), 0, 0, 0.12));
  // Superstructure decks stepping back; balcony lines along each.
  const decks = [[1.2, 0.33, -0.12], [1.1, 0.31, -0.14], [1.0, 0.29, -0.16], [0.85, 0.27, -0.18], [0.55, 0.24, -0.12]];
  decks.forEach(([len, w, x], i) => {
    const z = 0.126 + i * 0.06;
    g.add(at(boxZ(len, w, 0.056, M.white), x, 0, z));
    for (const s of [-1, 1]) g.add(at(boxZ(len - 0.02, 0.004, 0.012, M.glassDark), x, s * (w / 2 + 0.001), z + 0.03));
  });
  // Bridge with wrap-around windows at the front of the top deck.
  g.add(at(boxZ(0.1, 0.34, 0.05, M.white), 0.2, 0, 0.42));
  g.add(at(boxZ(0.012, 0.3, 0.018, M.glassDark), 0.25, 0, 0.44));
  // Funnel, raked aft, and a pool with deck chairs.
  const funnel = new THREE.Shape(V2([[-0.07, 0], [0.05, 0], [0.03, 0.14], [-0.1, 0.14]]));
  const fg = new THREE.ExtrudeGeometry(funnel, { depth: 0.1, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 0.05, 0);
  g.add(at(mesh(fg, M.white), -0.35, 0, 0.42));
  g.add(at(boxZ(0.12, 0.101, 0.02, mat(0x1c3550)), -0.4, 0, 0.54));
  g.add(at(boxZ(0.18, 0.1, 0.004, water), -0.05, 0, 0.426));
  for (let i = 0; i < 6; i++) g.add(at(boxZ(0.05, 0.02, 0.01, M.white), -0.18 + i * 0.05, (i % 2 ? 1 : -1) * 0.08, 0.426));
  // Lifeboats in davits along both sides.
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const boat = mesh(new THREE.CapsuleGeometry(0.018, 0.07, 3, 8).rotateZ(Math.PI / 2), M.orange);
    g.add(at(boat, -0.55 + i * 0.16, s * 0.185, 0.2));
  }
  // Party on the top deck.
  const spots = [];
  for (let i = 0; i < 12; i++) spots.push([-0.05 + rnd() * 0.25, (rnd() - 0.5) * 0.18]);
  g.add(at(crowd(spots, dark, 0.07), 0, 0, 0.426));
  // Mast and radar.
  g.add(rod([0.18, 0, 0.47], [0.18, 0, 0.6], 0.005, M.steel));
  g.add(at(boxZ(0.012, 0.09, 0.008, M.steel), 0.18, 0, 0.58));
  return g;
}

/* ── Darknet supply: courier parcels, laptop, pill bags and LSD blotter ── */
export function darknetParcel() {
  const g = new THREE.Group();
  g.add(at(pad(1.5, 1.25, 0.15, mat(0x5a4d40, { roughness: 1 })), 0.1, 0, 0));
  // A desk with a laptop open on a dark-market page.
  const D = new THREE.Group();
  D.add(at(boxZ(0.7, 0.4, 0.02, wood), 0, 0, 0.3));
  for (const [x, y] of [[-0.32, -0.17], [0.32, -0.17], [-0.32, 0.17], [0.32, 0.17]]) D.add(at(boxZ(0.025, 0.025, 0.3, wood), x, y, 0));
  D.add(at(boxZ(0.24, 0.17, 0.008, M.darkSteel), 0.02, -0.02, 0.32));
  const screen = new THREE.Group();
  screen.add(boxZ(0.24, 0.008, 0.16, M.darkSteel));
  screen.add(at(boxZ(0.22, 0.002, 0.14, mat(0x0e2a1a, { emissive: 0x0a3a20, emissiveIntensity: 0.6 })), 0, -0.005, 0.01));
  for (let i = 0; i < 5; i++) screen.add(at(boxZ(0.14 - (i % 2) * 0.05, 0.002, 0.008, M.white), -0.03, -0.007, 0.03 + i * 0.022));
  screen.rotation.x = -0.25;
  screen.position.set(0.02, 0.065, 0.328);
  D.add(screen);
  // Digital scale, zip bags of pills, a sheet of blotter on the desk.
  D.add(at(boxZ(0.1, 0.1, 0.015, M.steel), -0.22, -0.04, 0.32));
  D.add(at(cylZ(0.035, 0.035, 0.004, 16, M.white), -0.22, -0.04, 0.335));
  const bag = (x, y) => { const b = new THREE.Group(); b.add(boxZ(0.07, 0.05, 0.008, mat(0xe8e8e8, { transparent: true, opacity: 0.5 }))); for (let i = 0; i < 4; i++) b.add(at(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 10).rotateX(Math.PI / 2), M.orange), -0.02 + (i % 2) * 0.03, -0.01 + Math.floor(i / 2) * 0.02, 0.006)); return at(b, x, y, 0.32); };
  for (const [x, y] of [[0.2, -0.1], [0.27, -0.04], [0.21, 0.02]]) D.add(bag(x, y));
  const blot = new THREE.Group();
  blot.add(boxZ(0.1, 0.1, 0.003, M.white));
  for (let i = 1; i < 5; i++) { blot.add(at(boxZ(0.1, 0.0015, 0.0035, M.darkSteel), 0, -0.05 + i * 0.02, 0)); blot.add(at(boxZ(0.0015, 0.1, 0.0035, M.darkSteel), -0.05 + i * 0.02, 0, 0)); }
  blot.rotation.z = 0.3;
  D.add(at(blot, -0.12, 0.12, 0.32));
  D.add(at(boxZ(0.1, 0.06, 0.06, dark), 0.0, 0.32, 0)); // chair
  D.add(at(boxZ(0.1, 0.012, 0.14, dark), 0.0, 0.36, 0.06));
  D.rotation.z = Math.PI / 2;
  D.position.set(-0.35, 0.05, 0);
  g.add(D);
  // Stack of courier parcels with tape and labels, an open one showing the stash.
  const parcel = (w, d, h) => {
    const p = new THREE.Group();
    p.add(boxZ(w, d, h, cardboard));
    p.add(at(boxZ(w + 0.002, 0.02, 0.003, mat(0xc9b27c)), 0, 0, h));
    p.add(at(boxZ(0.05, 0.035, 0.003, M.white), w * 0.2, d * 0.2, h + 0.001));
    return p;
  };
  const stack = [[0.3, 0.2, 0, 0.26, 0.2, 0.14, 0.1], [0.62, 0.18, 0, 0.22, 0.18, 0.12, -0.2], [0.3, 0.2, 0.14, 0.2, 0.16, 0.1, 0.3], [0.45, -0.25, 0, 0.18, 0.14, 0.1, 0.5], [0.66, -0.12, 0, 0.14, 0.12, 0.08, -0.4]];
  for (const [x, y, z, w, d, h, r] of stack) { const p = parcel(w, d, h); p.position.set(x, y, z); p.rotation.z = r; g.add(p); }
  const open = new THREE.Group();
  open.add(boxZ(0.24, 0.18, 0.1, cardboard));
  for (const s of [-1, 1]) { const f = boxZ(0.24, 0.09, 0.004, cardboard); f.rotation.x = s * 2.2; f.position.set(0, s * 0.09, 0.1); open.add(f); }
  for (let i = 0; i < 3; i++) open.add(at(boxZ(0.07, 0.05, 0.03, mat(0xe8e8e8)), -0.07 + i * 0.07, 0, 0.07));
  open.position.set(0.25, -0.5, 0);
  open.rotation.z = 0.15;
  g.add(open);
  // Courier scooter with a delivery box.
  const S = new THREE.Group();
  for (const x of [-0.12, 0.12]) S.add(at(mesh(new THREE.TorusGeometry(0.04, 0.014, 8, 18).rotateX(Math.PI / 2), M.rubber), x, 0, 0.054));
  S.add(at(boxZ(0.2, 0.06, 0.04, mat(0x8a1c1c)), 0, 0, 0.06));
  S.add(rod([0.12, 0, 0.06], [0.1, 0, 0.22], 0.008, M.steel));
  S.add(rod([0.1, -0.06, 0.22], [0.1, 0.06, 0.22], 0.006, M.steel));
  S.add(at(boxZ(0.12, 0.12, 0.1, mat(0x1c3550)), -0.1, 0, 0.12));
  S.position.set(0.6, 0.55, 0);
  S.rotation.z = -0.4;
  g.add(S);
  return g;
}

/* ── Coca plantation: terraced hillside of coca bushes, jungle, a lab hut ── */
function bush(r, material) {
  const gs = [];
  for (let i = 0; i < 5; i++) gs.push(new THREE.IcosahedronGeometry(r * (0.55 + rnd() * 0.35), 0).scale(1, 1, 0.8).translate((rnd() - 0.5) * r, (rnd() - 0.5) * r, r * (0.5 + rnd() * 0.5)));
  return mergeGeometries(gs.map((x) => x.toNonIndexed()));
}
function tree(h, r) {
  const g = new THREE.Group();
  g.add(cylZ(0.02, 0.014, h * 0.6, 6, wood));
  g.add(at(flat(mesh(bush(r, leaf).scale(1, 1, 1.1), mat(0x2f5d2a, { roughness: 0.9 }))), 0, 0, h * 0.5));
  return g;
}
export function cocaPlantation() {
  const g = new THREE.Group();
  g.add(pad(2.0, 1.8, 0.35, ground(0x3d4a2a)));
  // Hill: three terraces stepping up to the back, each with rows of coca bushes.
  const cocaLeaf = mat(0x4f8a3a, { roughness: 0.8 });
  const rows = [];
  for (let t = 0; t < 3; t++) {
    const y0 = -0.55 + t * 0.4, z0 = t * 0.12;
    g.add(at(boxZ(1.5, 0.42, z0 + 0.04, ground(0x6b4a2e)), -0.15, y0 + 0.2, 0));
    for (let r = 0; r < 2; r++) for (let i = 0; i < 9; i++) {
      const b = bush(0.07, cocaLeaf);
      b.translate(-0.82 + i * 0.16 + (rnd() - 0.5) * 0.03, y0 + 0.1 + r * 0.18, z0 + 0.04);
      rows.push(b);
    }
  }
  g.add(flat(mesh(mergeGeometries(rows), cocaLeaf)));
  // Jungle canopy around the plot.
  for (const [x, y, h, r] of [[0.75, 0.7, 0.7, 0.16], [0.9, 0.4, 0.6, 0.14], [-0.9, 0.75, 0.75, 0.17], [0.85, -0.65, 0.55, 0.13], [0.5, 0.8, 0.8, 0.18], [-0.4, 0.82, 0.65, 0.15]]) g.add(tree(h, r).translateX(x).translateY(y));
  // Jungle lab (a "kitchen"): pole hut under a black tarp, drums, leaf-maceration pit, drying tarps.
  const K = new THREE.Group();
  for (const [x, y] of [[-0.16, -0.14], [0.16, -0.14], [-0.16, 0.14], [0.16, 0.14]]) K.add(at(cylZ(0.012, 0.012, 0.26, 6, wood), x, y, 0));
  const tarp = boxZ(0.42, 0.36, 0.006, mat(0x1d1d1d)); tarp.rotation.y = 0.18; tarp.position.z = 0.26; K.add(tarp);
  for (const [x, y] of [[-0.08, 0.06], [0.04, 0.08], [-0.08, -0.06]]) K.add(at(cylZ(0.05, 0.05, 0.14, 14, M.blueDrum), x, y, 0));
  K.add(at(boxZ(0.2, 0.14, 0.02, mat(0x7a6a4a)), 0.06, -0.06, 0)); // maceration pit
  K.add(at(boxZ(0.18, 0.12, 0.004, mat(0x9ab26a)), 0.06, -0.06, 0.02));
  K.position.set(0.72, -0.3, 0);
  g.add(K);
  const dry = boxZ(0.3, 0.22, 0.004, mat(0x2a4a7a)); dry.position.set(0.72, 0.12, 0); g.add(dry);
  const leaves = [];
  for (let i = 0; i < 40; i++) leaves.push(new THREE.CircleGeometry(0.01, 5).scale(1.6, 1, 1).rotateZ(rnd() * 3).translate(0.6 + rnd() * 0.24, 0.03 + rnd() * 0.18, 0.006));
  g.add(flat(mesh(mergeGeometries(leaves), cocaLeaf, false)));
  // Pickers on the terraces with sacks.
  g.add(crowd([[-0.5, -0.45], [0.1, -0.05], [-0.2, 0.3]], dark, 0.12));
  for (const [x, y] of [[-0.42, -0.45], [0.18, -0.05]]) g.add(at(mesh(new THREE.SphereGeometry(0.035, 8, 6).scale(1, 1, 1.3), mat(0xd9d4c7)), x, y, 0.04));
  // River along the front edge.
  g.add(at(boxZ(2.0, 0.12, 0.006, water), 0, -0.82, 0));
  return g;
}

/* ── Opium poppy valley: mountain ridge, poppy field, mud-brick compound ── */
export function poppyValley() {
  const g = new THREE.Group();
  g.add(pad(2.0, 1.8, 0.35, ground(0x7a6448)));
  // Mountain ridge across the back.
  const ridge = [];
  for (const [x, h, w] of [[-0.75, 0.7, 0.5], [-0.25, 0.95, 0.55], [0.3, 0.8, 0.5], [0.78, 0.6, 0.45]]) {
    ridge.push(new THREE.ConeGeometry(w, h, 5).rotateX(Math.PI / 2).translate(x, 0.72, h / 2).toNonIndexed());
  }
  g.add(mesh(mergeGeometries(ridge), mat(0x8a7356, { roughness: 1 })));
  // Snow caps.
  for (const [x, h, w] of [[-0.25, 0.95, 0.55], [0.3, 0.8, 0.5]]) g.add(at(mesh(new THREE.ConeGeometry(w * 0.3, h * 0.3, 5).rotateX(Math.PI / 2), M.white), x, 0.72, h * 0.85));
  // Poppy field: rows of stems with red flowers and green seed pods, merged per material.
  const stems = [], petals = [], pods = [];
  for (let r = 0; r < 9; r++) for (let i = 0; i < 16; i++) {
    const x = -0.85 + i * 0.075 + (rnd() - 0.5) * 0.03, y = -0.65 + r * 0.085 + (rnd() - 0.5) * 0.03, h = 0.12 + rnd() * 0.05;
    stems.push(new THREE.CylinderGeometry(0.003, 0.004, h, 4).rotateX(Math.PI / 2).translate(x, y, h / 2));
    if (rnd() > 0.4) for (let p = 0; p < 4; p++) petals.push(new THREE.SphereGeometry(0.022, 8, 4, 0, Math.PI * 0.9, 0, Math.PI * 0.42).rotateX(-0.5).rotateZ((p / 4) * Math.PI * 2).translate(x, y, h));
    else pods.push(new THREE.SphereGeometry(0.014, 8, 6).scale(1, 1, 1.25).translate(x, y, h + 0.012));
  }
  g.add(mesh(mergeGeometries(stems), leaf));
  g.add(flat(mesh(mergeGeometries(petals), red, false)));
  g.add(mesh(mergeGeometries(pods), mat(0x7f9a5a, { roughness: 0.6 })));
  // Irrigation channel through the field.
  g.add(at(boxZ(0.03, 0.85, 0.005, water), 0.38, -0.25, 0));
  // Mud-brick compound (qala) with high walls, a watchtower and a flat-roofed house.
  const mud = mat(0x9a7a56, { roughness: 1 });
  const Q = new THREE.Group();
  const s = 0.5, wall = 0.16;
  for (const [x, y, w, d] of [[0, -s / 2, s, 0.03], [0, s / 2, s, 0.03], [-s / 2, 0, 0.03, s], [s / 2, 0.12, 0.03, s - 0.24]]) Q.add(at(boxZ(w, d, wall, mud), x, y, 0));
  Q.add(at(boxZ(0.03, 0.12, 0.1, wood), s / 2, -0.15, 0)); // gate
  Q.add(at(cylZ(0.06, 0.055, 0.3, 12, mud), -s / 2, s / 2, 0));
  Q.add(at(boxZ(0.26, 0.2, 0.14, mud), -0.08, 0.1, 0));
  Q.add(at(boxZ(0.28, 0.22, 0.015, mat(0x7a5d40)), -0.08, 0.1, 0.14));
  for (let i = 0; i < 4; i++) Q.add(at(cylZ(0.006, 0.006, 0.03, 5, wood), -0.2 + i * 0.08, -0.01, 0.12));
  Q.add(at(mesh(new THREE.SphereGeometry(0.05, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), mud), 0.12, -0.12, 0)); // bread oven
  Q.position.set(0.62, -0.1, 0);
  g.add(Q);
  // Farmers lancing pods in the field.
  g.add(crowd([[-0.5, -0.3], [-0.1, -0.5], [0.2, -0.15]], dark, 0.13));
  // A donkey track and a pickup by the gate.
  const truck = new THREE.Group();
  truck.add(at(boxZ(0.24, 0.11, 0.05, M.white), 0, 0, 0.025));
  truck.add(at(boxZ(0.08, 0.1, 0.05, M.white), 0.06, 0, 0.075));
  truck.add(at(boxZ(0.01, 0.09, 0.03, M.glassDark), 0.1, 0, 0.08));
  for (const [x, y] of [[-0.08, -0.06], [0.08, -0.06], [-0.08, 0.06], [0.08, 0.06]]) truck.add(at(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.018, 12), M.rubber), x, y, 0.025));
  truck.position.set(0.95, -0.55, 0);
  truck.rotation.z = 1.2;
  g.add(truck);
  return g;
}

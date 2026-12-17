import * as THREE from 'three';

/* Realistic procedural models: painted steel, glass, rubber, liquid.
   Each faces +X, +Z up, +Y to port, ~2 units long, base at z = 0.
   Each function returns a THREE.Group. */

/** Mirror across the XZ plane, keeping faces pointing outwards. */
export function mirrorY(g) {
  g.scale(1, -1, 1);
  if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]]; }
  else { const p = g.attributes.position; for (let i = 0; i < p.count; i += 3) { const t = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)]; p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)); p.setXYZ(i + 2, ...t); } }
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}
export const V2 = (pts) => pts.map(([x, y]) => new THREE.Vector2(x, y));
export const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, ...o });
export const M = {
  hullBlue: mat(0x1c3550, { roughness: 0.45 }),
  antifoul: mat(0x7a2418, { roughness: 0.7 }),
  white: mat(0xe9e7e1, { roughness: 0.5 }),
  deck: mat(0x6e5d48, { roughness: 0.85 }),
  steel: mat(0x8d9196, { metalness: 0.7, roughness: 0.4 }),
  darkSteel: mat(0x3a3d41, { metalness: 0.6, roughness: 0.5 }),
  rust: mat(0x8a4a24, { roughness: 0.9 }),
  glassDark: mat(0x0d141c, { metalness: 0.3, roughness: 0.08 }),
  orange: mat(0xe0601c, { roughness: 0.5 }),
  net: mat(0x2f5d3a, { roughness: 1 }),
  rubber: mat(0x141414, { roughness: 0.9 }),
  fuselage: mat(0xf1f1ef, { roughness: 0.35, metalness: 0.1 }),
  belly: mat(0xb9bcbf, { roughness: 0.4, metalness: 0.2 }),
  navy: mat(0x1b2d52, { roughness: 0.4 }),
  stainless: mat(0xc9ccd0, { metalness: 0.95, roughness: 0.22 }),
  blueDrum: mat(0x1f4fa3, { roughness: 0.55 }),
  yellow: mat(0xe5b31b, { roughness: 0.5 }),
  green: mat(0x2e5b3c, { roughness: 0.5, metalness: 0.3 }),
  concrete: mat(0x34332f, { roughness: 1 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xeaf6ff, transmission: 0.9, roughness: 0.05, thickness: 0.02, ior: 1.5, transparent: true, opacity: 0.5, metalness: 0, clearcoat: 1, envMapIntensity: 2 }),
  amber: new THREE.MeshStandardMaterial({ color: 0xd8a23a, roughness: 0.15, emissive: 0x3a2400, transparent: true, opacity: 0.9 }),
  cloudy: new THREE.MeshStandardMaterial({ color: 0xcfe6f2, roughness: 0.2, transparent: true, opacity: 0.75 }),
};

export function mesh(geom, material, shadows = true) {
  const m = new THREE.Mesh(geom, material);
  m.castShadow = shadows;
  m.receiveShadow = true;
  return m;
}
export const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
export const cylZ = (r0, r1, h, n, material) => mesh(new THREE.CylinderGeometry(r1, r0, h, n).rotateX(Math.PI / 2).translate(0, 0, h / 2), material);
export const boxZ = (lx, ly, lz, material) => mesh(new THREE.BoxGeometry(lx, ly, lz).translate(0, 0, lz / 2), material);
/** Round tube along a list of points. */
export const tube = (pts, r, material, n = 8) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), Math.max(8, pts.length * 8), r, n), material);
export const rod = (a, b, r, material, n = 6) => tube([a, b], r, material, n);

/* ── Fishing trawler ─────────────────────────────────────────── */
export function smoothHull() {
  // Key stations: x, half-beam, deck height, keel depth. Interpolated into a fair hull.
  const keys = [[-1.0, 0.31, 0.44, 0.13], [-0.8, 0.36, 0.42, 0.04], [-0.45, 0.39, 0.41, 0.0], [0.0, 0.39, 0.42, 0.0],
    [0.4, 0.34, 0.46, 0.02], [0.7, 0.22, 0.53, 0.07], [0.9, 0.09, 0.6, 0.15], [1.02, 0.0, 0.64, 0.26]];
  const spl = (i) => new THREE.CatmullRomCurve3(keys.map((k) => new THREE.Vector3(k[0], k[i], 0)));
  const [cb, ch, ck] = [spl(1), spl(2), spl(3)];
  const NS = 48, NP = 14, WL = 0.2;
  const pos = [], col = [];
  const blue = new THREE.Color(0x1c3550), red = new THREE.Color(0x7a2418), white = new THREE.Color(0xe9e7e1);
  const pt = (i, j) => {
    const t = i / NS;
    const b = Math.max(0, cb.getPoint(t).y), h = ch.getPoint(t).y, k = ck.getPoint(t).y, x = cb.getPoint(t).x;
    const s = j / NP; // 0 = port deck edge, 0.5 = keel, 1 = starboard deck edge
    const a = Math.abs(s - 0.5) * 2; // 1 at deck edge, 0 at keel
    const y = Math.sign(0.5 - s) * b * Math.pow(Math.sin((a * Math.PI) / 2), 0.55);
    const z = k + (h - k) * (1 - Math.cos((a * Math.PI) / 2)) ** 1.2;
    return [x, y, z];
  };
  const colorAt = (z, h) => (z < WL ? red : z > h - 0.06 ? white : blue);
  for (let i = 0; i < NS; i++) for (let j = 0; j < NP; j++) {
    const q = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)];
    for (const idx of [0, 1, 2, 0, 2, 3]) {
      pos.push(...q[idx]);
      const c = colorAt(q[idx][2], ch.getPoint((i + (idx === 1 || idx === 2 ? 1 : 0)) / NS).y);
      col.push(c.r, c.g, c.b);
    }
  }
  // Transom.
  for (let j = 0; j < NP; j++) {
    const c0 = [-1.0, 0, 0.44];
    for (const p of [c0, pt(0, j + 1), pt(0, j)]) { pos.push(...p); const c = p[2] < WL ? red : blue; col.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const hull = mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }));
  // Deck: a fan over the deck edge.
  const dpos = [];
  for (let i = 0; i < NS; i++) {
    const a = pt(i, 0), b = pt(i + 1, 0), c = pt(i + 1, NP), d = pt(i, NP);
    const lift = 0;
    dpos.push(...a, ...d, ...c, ...a, ...c, ...b);
    void lift;
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3));
  dg.computeVertexNormals();
  return { hull, deck: mesh(dg, M.deck), pt, NS, NP };
}

export function trawler() {
  const g = new THREE.Group();
  const { hull, deck, pt, NS, NP } = smoothHull();
  g.add(hull, deck);
  // Bulwark: a thin white wall following the deck edge, with rail posts.
  for (const j of [0, NP]) {
    const pts = [];
    for (let i = 2; i <= NS - 1; i++) { const p = pt(i, j); pts.push([p[0], p[1] * 0.985, p[2] + 0.06]); }
    g.add(tube(pts, 0.008, M.white, 6));
    for (let i = 3; i < NS - 1; i += 2) { const p = pt(i, j); g.add(rod([p[0], p[1] * 0.985, p[2]], [p[0], p[1] * 0.985, p[2] + 0.06], 0.005, M.white, 4)); }
  }
  // Wheelhouse: white block, raked dark windows, roof with overhang.
  const wh = new THREE.Group();
  wh.add(at(boxZ(0.42, 0.44, 0.3, M.white), 0, 0, 0));
  const front = new THREE.Shape(V2([[-0.22, 0], [0.22, 0], [0.22, 0.13], [-0.22, 0.13]]));
  for (let i = 0; i < 4; i++) wh.add(at(mesh(new THREE.BoxGeometry(0.012, 0.085, 0.1).rotateY(-0.25), M.glassDark), 0.212, -0.16 + i * 0.105, 0.2));
  for (const s of [1, -1]) for (let i = 0; i < 3; i++) wh.add(at(mesh(new THREE.BoxGeometry(0.08, 0.01, 0.09), M.glassDark), -0.13 + i * 0.11, s * 0.222, 0.2));
  for (const s of [1, -1]) wh.add(at(mesh(new THREE.TorusGeometry(0.045, 0.012, 8, 20).rotateX(Math.PI / 2), M.orange), 0.12, s * 0.232, 0.13));
  wh.add(at(boxZ(0.52, 0.52, 0.025, M.white), -0.02, 0, 0.3));
  void front;
  wh.position.set(-0.42, 0, 0.41);
  g.add(wh);
  // Funnel with black top band.
  g.add(at(cylZ(0.06, 0.05, 0.28, 16, M.white), -0.72, 0, 0.42));
  g.add(at(cylZ(0.05, 0.05, 0.05, 16, M.rubber), -0.72, 0, 0.7));
  // Radar mast with scanner and two whip antennas, searchlight.
  g.add(at(cylZ(0.015, 0.012, 0.34, 8, M.white), -0.48, 0, 0.735));
  g.add(at(mesh(new THREE.BoxGeometry(0.03, 0.28, 0.025), M.darkSteel), -0.48, 0, 1.08));
  for (const s of [1, -1]) g.add(rod([-0.58, s * 0.2, 0.735], [-0.58, s * 0.2, 1.1], 0.004, M.darkSteel));
  g.add(at(mesh(new THREE.SphereGeometry(0.03, 12, 8), M.steel), -0.25, 0.14, 0.77));
  // Foremast, crow's nest, derrick booms with wires.
  g.add(at(cylZ(0.022, 0.016, 0.72, 12, M.white), 0.18, 0, 0.42));
  g.add(at(cylZ(0.055, 0.055, 0.03, 16, M.steel), 0.18, 0, 0.92));
  for (const s of [1, -1]) {
    const foot = [0.18, 0, 0.56], tip = [0.62, s * 0.42, 0.98];
    g.add(rod(foot, tip, 0.012, M.steel, 8));
    g.add(rod([0.18, 0, 1.12], tip, 0.0025, M.rubber, 3));
    g.add(rod(tip, [tip[0], tip[1] * 0.9, 0.55], 0.0025, M.rubber, 3));
    g.add(rod([0.18, 0, 1.12], [0.18, s * 0.37, 0.5], 0.0025, M.rubber, 3));
  }
  g.add(rod([0.18, 0, 1.12], [1.0, 0, 0.72], 0.0025, M.rubber, 3));
  g.add(rod([0.18, 0, 1.12], [-0.48, 0, 1.06], 0.0025, M.rubber, 3));
  // Stern A-frame gantry (orange), net drum with green net, trawl doors.
  for (const s of [1, -1]) g.add(rod([-0.96, s * 0.26, 0.44], [-0.94, s * 0.22, 0.92], 0.02, M.orange, 8));
  g.add(rod([-0.94, 0.23, 0.92], [-0.94, -0.23, 0.92], 0.02, M.orange, 8));
  g.add(at(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.4, 24), M.net), -0.76, 0, 0.56));
  for (const s of [1, -1]) g.add(at(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.02, 24), M.steel), -0.76, s * 0.21, 0.56));
  for (const s of [1, -1]) g.add(at(mesh(new THREE.BoxGeometry(0.16, 0.02, 0.1), M.rust), -0.88, s * 0.3, 0.42));
  // Fish-hold hatch, winch, life raft canisters.
  g.add(at(boxZ(0.26, 0.24, 0.07, M.white), 0.5, 0, 0.46));
  g.add(at(boxZ(0.22, 0.2, 0.012, M.darkSteel), 0.5, 0, 0.53));
  g.add(at(boxZ(0.1, 0.16, 0.08, M.darkSteel), -0.08, 0, 0.41));
  g.add(at(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 16), M.steel), -0.08, 0, 0.52));
  for (const s of [1, -1]) g.add(at(mesh(new THREE.CapsuleGeometry(0.035, 0.08, 6, 12).rotateZ(Math.PI / 2), M.white), -0.42, s * 0.2, 0.8));
  return g;
}

/* ── Cargo jet ───────────────────────────────────────────────── */
export function aircraft() {
  const g = new THREE.Group();
  const Z = 0.34;
  const prof = V2([[0, 1.08], [0.03, 1.07], [0.06, 1.045], [0.085, 1.01], [0.105, 0.96], [0.12, 0.89], [0.13, 0.8], [0.133, 0.7],
    [0.133, -0.4], [0.128, -0.52], [0.115, -0.66], [0.095, -0.8], [0.068, -0.92], [0.04, -1.0], [0.02, -1.04], [0, -1.05]].reverse());
  const fg = new THREE.LatheGeometry(prof, 40).rotateZ(-Math.PI / 2);
  const p = fg.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); if (x < -0.4) p.setZ(i, p.getZ(i) + (-0.4 - x) * 0.2); }
  fg.computeVertexNormals();
  // Paint: white crown, navy cheatline, grey belly, by height on the body.
  const col = [];
  const cw = new THREE.Color(0xf1f1ef), cn = new THREE.Color(0x1b2d52), cg = new THREE.Color(0xb9bcbf);
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) - (p.getX(i) < -0.4 ? (-0.4 - p.getX(i)) * 0.2 : 0);
    const c = z < -0.06 ? cg : z > -0.035 && z < -0.005 ? cn : cw;
    col.push(c.r, c.g, c.b);
  }
  fg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.add(mesh(fg.translate(0, 0, Z), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.1 })));
  // Cockpit windscreen and cabin windows.
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.32;
    const w = mesh(new THREE.BoxGeometry(0.03, 0.04, 0.022), M.glassDark, false);
    w.position.set(0.925 - Math.abs(i) * 0.012, Math.sin(a) * 0.1, Z + 0.05 + Math.cos(a) * 0.012);
    w.rotation.set(0, -0.6, a);
    g.add(w);
  }
  for (const s of [1, -1]) for (let x = 0.68; x > -0.42; x -= 0.042) g.add(at(mesh(new THREE.BoxGeometry(0.016, 0.004, 0.022), M.glassDark, false), x, s * 0.1335, Z + 0.035));
  for (const s of [1, -1]) for (const x of [0.78, -0.38]) g.add(at(mesh(new THREE.BoxGeometry(0.042, 0.003, 0.1), M.belly, false), x, s * 0.134, Z - 0.01));
  // Wings: airfoil-thick, swept, with dihedral, grey flaps and blended winglets.
  const span = 1.12, sweep = 0.36;
  for (const s of [1, -1]) {
    const sh = new THREE.Shape(V2([[0.32, 0], [-0.08, 0], [-0.08 - sweep + 0.14, span], [0.32 - sweep - 0.08, span]]));
    const wg = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3 });
    wg.rotateX(0.08);
    if (s < 0) mirrorY(wg);
    g.add(mesh(wg.translate(0, 0, Z - 0.1), M.fuselage));
    const fl = new THREE.Shape(V2([[-0.02, 0.15], [-0.08 - (sweep - 0.14) * 0.15 / span - 0.0, 0.15], [-0.08 - (sweep - 0.14) * 0.85, span * 0.85], [-0.02 - (sweep - 0.14) * 0.85, span * 0.85]]));
    const fgm = new THREE.ExtrudeGeometry(fl, { depth: 0.004, bevelEnabled: false }).rotateX(0.08);
    if (s < 0) mirrorY(fgm);
    g.add(mesh(fgm.translate(0, 0, Z - 0.1 + 0.025), M.belly, false));
    const wl = new THREE.Shape(V2([[0, 0], [-0.13, 0], [-0.18, 0.16], [-0.12, 0.16]]));
    const wlg = new THREE.ExtrudeGeometry(wl, { depth: 0.008, bevelEnabled: false }).rotateX(Math.PI / 2);
    g.add(at(mesh(wlg, M.navy), 0.32 - sweep - 0.1, s * (span + 0.004), Z - 0.1 + span * 0.08 + 0.02));
    // Engines: nacelle, dark intake, fan spinner, exhaust cone, pylon.
    for (const [f, x0] of [[0.3, 0.2], [0.6, 0.08]]) {
      const y = s * f * span, ez = Z - 0.17 + f * span * 0.08;
      const nac = new THREE.LatheGeometry(V2([[0.0, -0.2], [0.046, -0.2], [0.05, -0.17], [0.056, -0.05], [0.058, 0.06], [0.055, 0.13], [0.05, 0.15], [0.0, 0.15]]), 28).rotateZ(-Math.PI / 2);
      g.add(at(mesh(nac, M.belly), x0, y, ez));
      g.add(at(mesh(new THREE.CircleGeometry(0.045, 24).rotateY(Math.PI / 2), M.rubber, false), x0 + 0.148, y, ez));
      g.add(at(mesh(new THREE.ConeGeometry(0.018, 0.04, 16).rotateZ(-Math.PI / 2), M.steel), x0 + 0.155, y, ez));
      g.add(at(mesh(new THREE.ConeGeometry(0.03, 0.07, 16).rotateZ(Math.PI / 2), M.darkSteel), x0 - 0.23, y, ez));
      g.add(at(mesh(new THREE.BoxGeometry(0.2, 0.012, 0.06), M.fuselage), x0 - 0.02, y, ez + 0.06));
    }
  }
  // Tailplane and fin with navy tail livery.
  for (const s of [1, -1]) {
    const tp = new THREE.Shape(V2([[-0.72, 0], [-0.92, 0], [-1.03, 0.44], [-0.94, 0.44]]));
    const tg = new THREE.ExtrudeGeometry(tp, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 });
    if (s < 0) mirrorY(tg);
    g.add(mesh(tg.translate(0, 0, Z + 0.1), M.fuselage));
  }
  const fin = new THREE.Shape(V2([[-0.52, 0], [-0.92, 0], [-1.06, 0.48], [-0.94, 0.48]]));
  const fing = new THREE.ExtrudeGeometry(fin, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 }).rotateX(Math.PI / 2);
  g.add(at(mesh(fing, M.navy), 0, 0.006, Z + 0.08));
  // Landing gear: nose and main bogies with tyres.
  const wheel = () => mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.022, 16), M.rubber);
  g.add(rod([0.78, 0, Z - 0.12], [0.78, 0, 0.03], 0.008, M.steel));
  for (const s of [1, -1]) g.add(at(wheel(), 0.78, s * 0.014, 0.028));
  for (const s of [1, -1]) {
    g.add(rod([-0.02, s * 0.09, Z - 0.12], [-0.02, s * 0.11, 0.03], 0.011, M.steel));
    for (const dx of [-0.035, 0.035]) for (const dy of [-0.016, 0.016]) g.add(at(wheel(), -0.02 + dx, s * 0.11 + dy, 0.028));
  }
  return g;
}

/* ── Drug lab: chemistry rig ─────────────────────────────────── */
function flaskRound(r, neck, liquid) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.SphereGeometry(r, 32, 24), M.glass, false));
  g.add(at(mesh(new THREE.CylinderGeometry(neck, neck, r * 1.3, 20, 1, true).rotateX(Math.PI / 2), M.glass, false), 0, 0, r + r * 0.5));
  const liq = mesh(new THREE.SphereGeometry(r * 0.94, 32, 16, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), liquid, false);
  g.add(liq);
  return g;
}
export function erlenmeyer(liquid) {
  const g = new THREE.Group();
  const prof = [[0.001, 0], [0.11, 0], [0.12, 0.012], [0.04, 0.2], [0.035, 0.27], [0.04, 0.28], [0.001, 0.28]];
  g.add(mesh(new THREE.LatheGeometry(V2(prof), 32).rotateX(Math.PI / 2), M.glass, false));
  g.add(mesh(new THREE.LatheGeometry(V2([[0.001, 0.004], [0.108, 0.004], [0.112, 0.012], [0.075, 0.09], [0.001, 0.09]]), 32).rotateX(Math.PI / 2), liquid, false));
  return g;
}

export function lab() {
  const g = new THREE.Group();
  // Concrete pad.
  g.add(mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.03, 48).rotateX(Math.PI / 2).translate(0, 0, -0.015), M.concrete));
  // Jacketed stainless reactor on legs, with motor, agitator, gauges.
  const R = new THREE.Group();
  R.add(at(mesh(new THREE.LatheGeometry(V2([[0, 0], [0.12, 0], [0.2, 0.05], [0.22, 0.12], [0.22, 0.5], [0.2, 0.56], [0.1, 0.6], [0, 0.6]]), 40).rotateX(Math.PI / 2), M.stainless), 0, 0, 0.16));
  for (const z of [0.3, 0.5]) R.add(at(mesh(new THREE.TorusGeometry(0.222, 0.008, 8, 40), M.steel), 0, 0, z));
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; R.add(rod([Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.2], [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0], 0.014, M.steel)); }
  R.add(at(cylZ(0.05, 0.05, 0.1, 20, M.darkSteel), 0, 0, 0.76));
  R.add(at(mesh(new THREE.BoxGeometry(0.1, 0.1, 0.12), M.blueDrum), 0, 0, 0.92));
  R.add(at(cylZ(0.04, 0.04, 0.08, 16, M.steel), 0.1, 0.08, 0.74));
  const gauge = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.015, 20).rotateZ(Math.PI / 2), M.white);
  R.add(at(gauge, 0.13, 0.08, 0.84));
  R.add(at(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 12), M.steel), 0, -0.22, 0.22)); // outlet valve
  R.position.set(-0.45, -0.2, 0);
  g.add(R);
  // Steel work table with glassware: heating mantle + round flask, condenser on a retort stand, Erlenmeyer flasks.
  const T = new THREE.Group();
  T.add(at(boxZ(0.9, 0.4, 0.02, M.stainless), 0, 0, 0.44));
  for (const [x, y] of [[-0.42, -0.17], [0.42, -0.17], [-0.42, 0.17], [0.42, 0.17]]) T.add(at(cylZ(0.012, 0.012, 0.44, 8, M.steel), x, y, 0));
  T.add(at(boxZ(0.84, 0.34, 0.01, M.steel), 0, 0, 0.12)); // lower shelf
  // Heating mantle + boiling flask.
  T.add(at(cylZ(0.11, 0.1, 0.09, 24, M.rubber), -0.22, 0, 0.46));
  T.add(at(flaskRound(0.1, 0.022, M.amber), -0.22, 0, 0.6));
  // Retort stand: base, rod, clamp.
  T.add(at(boxZ(0.16, 0.1, 0.012, M.darkSteel), -0.05, 0.12, 0.46));
  T.add(at(cylZ(0.008, 0.008, 0.6, 8, M.steel), -0.05, 0.12, 0.47));
  T.add(rod([-0.05, 0.12, 0.88], [0.05, 0.04, 0.84], 0.006, M.steel));
  // Liebig condenser: glass tube with inner tube, angled down to receiving flask, water hoses.
  const a = [-0.2, 0, 0.83], b = [0.25, 0, 0.62];
  T.add(rod(a, b, 0.028, M.glass, 16));
  T.add(rod(a, b, 0.009, M.cloudy, 8));
  T.add(rod([-0.22, 0, 0.74], [-0.22, 0, 0.83], 0.02, M.glass, 12)); // still head
  T.add(rod([-0.22, 0, 0.83], a, 0.012, M.glass, 12));
  T.add(tube([[0.18, 0.03, 0.66], [0.2, 0.18, 0.55], [0.3, 0.3, 0.2], [0.4, 0.35, 0.02]], 0.012, M.rubber));
  T.add(tube([[-0.12, 0.03, 0.8], [-0.1, 0.2, 0.75], [-0.2, 0.32, 0.3], [-0.3, 0.38, 0.02]], 0.012, M.rubber));
  T.add(at(erlenmeyer(M.amber), 0.3, 0, 0.46));
  T.add(at(erlenmeyer(M.cloudy), 0.36, -0.13, 0.46));
  T.add(at(erlenmeyer(M.cloudy), 0.1, -0.13, 0.46));
  // Scale and a tray of product on the shelf.
  T.add(at(boxZ(0.12, 0.1, 0.03, M.white), 0.25, 0.08, 0.13));
  T.add(at(boxZ(0.24, 0.16, 0.025, M.steel), -0.2, 0, 0.13));
  T.add(at(boxZ(0.22, 0.14, 0.012, M.cloudy), -0.2, 0, 0.15));
  T.position.set(0.2, 0.28, 0);
  g.add(T);
  // Hose from reactor outlet to the table.
  g.add(tube([[-0.45, -0.42, 0.22], [-0.3, -0.55, 0.1], [0.0, -0.3, 0.05], [0.1, 0.1, 0.12], [0.0, 0.28, 0.4]], 0.016, M.rubber));
  // Blue chemical drums with rib rings, yellow jerrycans, gas cylinders.
  for (const [x, y] of [[0.72, -0.25], [0.6, -0.48], [0.85, -0.5]]) {
    g.add(at(cylZ(0.11, 0.11, 0.32, 32, M.blueDrum), x, y, 0));
    for (const z of [0.1, 0.22]) g.add(at(mesh(new THREE.TorusGeometry(0.112, 0.006, 6, 32), M.blueDrum), x, y, z));
    g.add(at(cylZ(0.02, 0.02, 0.015, 12, M.white), x + 0.05, y, 0.32));
  }
  for (let k = 0; k < 3; k++) {
    const can = new THREE.Group();
    can.add(boxZ(0.1, 0.06, 0.14, M.yellow));
    can.add(at(boxZ(0.025, 0.02, 0.03, M.yellow), 0.03, 0, 0.14));
    can.add(at(mesh(new THREE.TorusGeometry(0.02, 0.006, 6, 12, Math.PI).rotateX(Math.PI / 2), M.yellow), -0.02, 0, 0.14));
    can.position.set(-0.85 + k * 0.12, 0.25, 0);
    can.rotation.z = (k - 1) * 0.15;
    g.add(can);
  }
  for (const [x, y, m] of [[-0.85, -0.45, M.green], [-0.72, -0.55, M.darkSteel]]) {
    g.add(at(mesh(new THREE.CapsuleGeometry(0.06, 0.42, 8, 20).rotateX(Math.PI / 2), m), x, y, 0.27));
    g.add(at(cylZ(0.015, 0.015, 0.05, 10, M.steel), x, y, 0.54));
    g.add(at(mesh(new THREE.TorusGeometry(0.025, 0.006, 6, 14), M.steel), x, y, 0.6));
  }
  return g;
}

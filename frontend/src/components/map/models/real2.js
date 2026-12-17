import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { M, V2, mat, mesh, at, cylZ, boxZ, tube, rod, erlenmeyer } from './real.js';

/* More map tokens in the same build as real.js: +X forward, +Z up,
   about 2 units across, base at z = 0. Each returns a THREE.Group. */

const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const soil = mat(0x4a3a2a, { roughness: 1 });
const mud = mat(0x8b6b4a, { roughness: 1 });
const wood = mat(0x6b4a2b, { roughness: 0.9 });
const leaf = new THREE.MeshStandardMaterial({ color: 0x3f7a35, roughness: 0.7, side: THREE.DoubleSide });
const poppyRed = new THREE.MeshStandardMaterial({ color: 0xc8261e, roughness: 0.6, side: THREE.DoubleSide });
const cloth = new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 1, side: THREE.DoubleSide });
const flat = (m) => { m.userData.flat = true; return m; };

/** A slab with rounded corners, top at z = 0. */
function pad(w, d, r, material, h = 0.03) {
  const s = new THREE.Shape();
  const x = w / 2 - r, y = d / 2 - r;
  s.moveTo(-x, -d / 2); s.lineTo(x, -d / 2); s.absarc(x, -y, r, -Math.PI / 2, 0); s.lineTo(w / 2, y);
  s.absarc(x, y, r, 0, Math.PI / 2); s.lineTo(-x, d / 2); s.absarc(-x, y, r, Math.PI / 2, Math.PI);
  s.lineTo(-w / 2, -y); s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  return mesh(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -h), material);
}
function drum(x, y, material = M.blueDrum, h = 0.3, r = 0.1) {
  const g = new THREE.Group();
  g.add(cylZ(r, r, h, 28, material));
  for (const z of [h * 0.33, h * 0.66]) g.add(at(mesh(new THREE.TorusGeometry(r + 0.002, 0.006, 6, 28), material), 0, 0, z));
  g.add(at(cylZ(0.018, 0.018, 0.014, 10, M.white), r * 0.5, 0, h));
  return at(g, x, y, 0);
}
function jerrycan(x, y, rz = 0, material = M.yellow) {
  const c = new THREE.Group();
  c.add(boxZ(0.1, 0.06, 0.14, material));
  c.add(at(boxZ(0.025, 0.02, 0.03, material), 0.03, 0, 0.14));
  c.add(at(mesh(new THREE.TorusGeometry(0.02, 0.006, 6, 12, Math.PI).rotateX(Math.PI / 2), material), -0.02, 0, 0.14));
  c.position.set(x, y, 0); c.rotation.z = rz;
  return c;
}
function pallet(x, y) {
  const g = new THREE.Group();
  for (const dx of [-0.11, 0, 0.11]) g.add(at(boxZ(0.04, 0.24, 0.03, wood), dx, 0, 0));
  for (let i = 0; i < 5; i++) g.add(at(boxZ(0.26, 0.035, 0.012, wood), 0, -0.1 + i * 0.05, 0.03));
  return at(g, x, y, 0);
}
/** A filled sack, lying flat. */
function sack(material = cloth) {
  const g = new THREE.SphereGeometry(0.1, 16, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 1.25, p.getY(i) * 0.8, Math.max(-0.035, p.getZ(i) * 0.38));
  g.computeVertexNormals();
  return mesh(g.translate(0, 0, 0.036), material);
}

/* ── Container feeder at a quay with a ship-to-shore crane ───── */
export function cargoShip() {
  const g = new THREE.Group();
  // Hull: boxy midbody, raked bow, square transom; dark blue topsides over red bottom.
  const plan = new THREE.Shape(V2([[-0.98, -0.25], [0.55, -0.25], [0.82, -0.2], [0.98, -0.08], [1.04, 0], [0.98, 0.08], [0.82, 0.2], [0.55, 0.25], [-0.98, 0.25]]));
  const ext = (h, inset = 0) => new THREE.ExtrudeGeometry(plan, { depth: h, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015 - inset, bevelSegments: 2 });
  g.add(mesh(ext(0.1).translate(0, 0, 0.0), M.antifoul));
  g.add(mesh(ext(0.18).translate(0, 0, 0.11), M.hullBlue));
  // Forecastle and bulwark at the bow.
  const fc = new THREE.Shape(V2([[0.62, -0.25], [0.82, -0.2], [0.98, -0.08], [1.04, 0], [0.98, 0.08], [0.82, 0.2], [0.62, 0.25]]));
  g.add(mesh(new THREE.ExtrudeGeometry(fc, { depth: 0.07, bevelEnabled: false }).translate(0, 0, 0.3), M.hullBlue));
  g.add(at(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 12), M.darkSteel), 0.85, 0, 0.39)); // windlass
  // Hatch covers and container bays: 5 bays, 5 rows, 2–3 tiers.
  const boxCols = [0xb3402a, 0x2c5f8a, 0xd8a53a, 0x3d7a50, 0x8a8f96, 0xe9e7e1, 0x6a3d6b];
  for (let b = 0; b < 5; b++) {
    const x = -0.36 + b * 0.205;
    g.add(at(boxZ(0.19, 0.46, 0.03, M.darkSteel), x, 0, 0.29));
    const tiers = [3, 3, 2, 3, 2][b];
    for (let r = 0; r < 5; r++) for (let t = 0; t < tiers - (r === 0 || r === 4 ? 1 : 0); t++) {
      const c = boxZ(0.185, 0.084, 0.078, mat(boxCols[Math.floor(rnd() * boxCols.length)], { roughness: 0.7 }));
      g.add(at(c, x, -0.18 + r * 0.09, 0.32 + t * 0.08));
    }
    if (b < 4) for (const s of [1, -1]) g.add(at(boxZ(0.012, 0.012, 0.1, M.steel), x + 0.1, s * 0.22, 0.29)); // lashing bridge posts
  }
  // Accommodation block aft: three decks, bridge with wings and windows, funnel, mast.
  const acc = new THREE.Group();
  acc.add(boxZ(0.26, 0.4, 0.18, M.white));
  acc.add(at(boxZ(0.22, 0.38, 0.12, M.white), 0.01, 0, 0.18));
  acc.add(at(boxZ(0.2, 0.56, 0.1, M.white), 0.02, 0, 0.3)); // bridge deck with wings
  acc.add(at(boxZ(0.24, 0.6, 0.015, M.white), 0.02, 0, 0.4));
  for (let i = -6; i <= 6; i++) acc.add(at(mesh(new THREE.BoxGeometry(0.006, 0.035, 0.04), M.glassDark, false), 0.123, i * 0.04, 0.36));
  for (const z of [0.07, 0.23]) for (const s of [1, -1]) for (let i = -2; i <= 2; i++) acc.add(at(mesh(new THREE.BoxGeometry(0.03, 0.004, 0.025), M.glassDark, false), i * 0.045, s * (z < 0.1 ? 0.201 : 0.191), z));
  acc.position.set(-0.76, 0, 0.29);
  g.add(acc);
  g.add(at(boxZ(0.12, 0.16, 0.28, M.white), -0.92, 0, 0.6));
  g.add(at(boxZ(0.122, 0.162, 0.05, M.antifoul), -0.92, 0, 0.84));
  g.add(at(cylZ(0.012, 0.01, 0.24, 8, M.white), -0.74, 0, 0.7));
  g.add(at(mesh(new THREE.BoxGeometry(0.025, 0.2, 0.015), M.darkSteel), -0.74, 0, 0.9));
  // Lifeboat on davits, stern.
  g.add(at(mesh(new THREE.CapsuleGeometry(0.035, 0.1, 6, 12).rotateZ(Math.PI / 2), M.orange), -0.95, 0.2, 0.46));
  // Quay: concrete apron along the starboard side with fenders, bollards, rails.
  const Q = new THREE.Group();
  const qy = -0.5;
  Q.add(at(boxZ(2.1, 0.32, 0.2, M.concrete), 0, qy - 0.12, 0));
  for (let i = 0; i < 8; i++) Q.add(at(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 12).rotateX(Math.PI / 2), M.rubber), -0.9 + i * 0.26, qy + 0.07, 0.13));
  for (let i = 0; i < 4; i++) Q.add(at(cylZ(0.018, 0.022, 0.04, 10, M.darkSteel), -0.8 + i * 0.52, qy + 0.0, 0.2));
  for (const dy of [-0.2, -0.04]) Q.add(at(boxZ(2.0, 0.008, 0.006, M.steel), 0, qy + dy, 0.2));
  for (const [a, b] of [[[-0.8, qy, 0.24], [-0.85, -0.25, 0.32]], [[0.76, qy, 0.24], [0.8, -0.24, 0.32]]]) Q.add(rod(a, b, 0.003, M.rubber, 3)); // mooring lines
  // Ship-to-shore gantry crane straddling the quay rails, boom out over the ship.
  const C = new THREE.Group();
  const Y0 = qy - 0.2, Y1 = qy - 0.04, H = 0.72;
  for (const x of [-0.13, 0.13]) {
    for (const y of [Y0, Y1]) C.add(at(boxZ(0.035, 0.035, H, M.orange), x, y, 0.2));
    C.add(rod([x, Y0, 0.5], [x, Y1, 0.5], 0.012, M.orange));
    C.add(rod([x, Y0, 0.36], [x, Y1, H + 0.2], 0.008, M.orange));
    for (const y of [Y0, Y1]) C.add(at(boxZ(0.08, 0.05, 0.04, M.darkSteel), x, y, 0.2)); // bogies
  }
  for (const x of [-0.13, 0.13]) C.add(at(boxZ(0.035, 0.95, 0.04, M.orange), x, -0.3, H + 0.26)); // boom girders
  for (let i = 0; i < 10; i++) C.add(at(boxZ(0.26, 0.012, 0.012, M.orange), 0, -0.73 + i * 0.1, H + 0.28));
  for (const x of [-0.13, 0.13]) { C.add(rod([x, Y0, H + 0.58], [x, 0.15, H + 0.3], 0.006, M.steel, 4)); C.add(rod([x, Y0, H + 0.58], [x, -0.78, H + 0.3], 0.006, M.steel, 4)); }
  for (const y of [Y0, Y1]) for (const x of [-0.13, 0.13]) C.add(rod([x, y, H + 0.3], [0, Y0 + 0.11, H + 0.58], 0.012, M.orange));
  C.add(at(boxZ(0.2, 0.14, 0.1, M.white), 0, Y0 - 0.06, H + 0.3)); // machinery house
  C.add(at(boxZ(0.1, 0.08, 0.06, M.white), 0, -0.05, H + 0.2)); // trolley + cab
  C.add(at(mesh(new THREE.BoxGeometry(0.004, 0.05, 0.03), M.glassDark, false), 0.05, -0.05, H + 0.23));
  for (const s of [1, -1]) C.add(rod([s * 0.03, -0.05, H + 0.2], [s * 0.03, -0.05, 0.75], 0.002, M.rubber, 3));
  C.add(at(boxZ(0.19, 0.09, 0.02, M.yellow), 0, -0.05, 0.73)); // spreader
  C.add(at(boxZ(0.185, 0.084, 0.078, mat(0xb3402a)), 0, -0.05, 0.65)); // container in the air
  C.position.x = 0.15;
  Q.add(C);
  Q.rotation.z = Math.PI; // quay on the far side, ship in front
  g.add(Q);
  return g;
}

/* ── Synthetic drug factory: MD, MDMA, alprazolam pills ──────── */
export function pillFactory() {
  const g = new THREE.Group();
  g.add(pad(2.0, 1.7, 0.12, M.concrete));
  // Corrugated back wall and side wall with a roller door frame.
  const wall = (lx, ly, x, y) => {
    const w = new THREE.Group();
    w.add(boxZ(lx, ly, 0.62, mat(0x9aa3a8, { roughness: 0.6, metalness: 0.4 })));
    const n = Math.round(Math.max(lx, ly) / 0.06);
    for (let i = 0; i <= n; i++) {
      const t = -Math.max(lx, ly) / 2 + (i * Math.max(lx, ly)) / n;
      w.add(lx > ly ? at(boxZ(0.008, ly + 0.012, 0.62, M.steel), t, 0, 0) : at(boxZ(lx + 0.012, 0.008, 0.62, M.steel), 0, t, 0));
    }
    return at(w, x, y, 0);
  };
  g.add(wall(1.9, 0.04, 0, 0.8));
  g.add(wall(0.04, 1.0, -0.95, 0.3));
  g.add(at(boxZ(1.98, 0.14, 0.03, M.steel), 0, 0.74, 0.62)); // eave
  // Rotary tablet press.
  const P = new THREE.Group();
  P.add(boxZ(0.36, 0.34, 0.34, M.white));
  P.add(at(boxZ(0.37, 0.35, 0.02, M.steel), 0, 0, 0.34));
  for (const [x, y] of [[-0.14, -0.13], [0.14, -0.13], [-0.14, 0.13], [0.14, 0.13]]) P.add(at(cylZ(0.016, 0.016, 0.3, 10, M.stainless), x, y, 0.36));
  P.add(at(cylZ(0.13, 0.13, 0.05, 36, M.stainless), 0, 0, 0.42)); // die table
  for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; P.add(at(cylZ(0.011, 0.011, 0.07, 8, M.steel), Math.cos(a) * 0.105, Math.sin(a) * 0.105, 0.47)); } // upper punches
  P.add(at(cylZ(0.13, 0.13, 0.03, 36, M.stainless), 0, 0, 0.54));
  P.add(at(boxZ(0.37, 0.35, 0.08, M.white), 0, 0, 0.66));
  P.add(at(mesh(new THREE.LatheGeometry(V2([[0.02, 0], [0.13, 0.17], [0.13, 0.2], [0.12, 0.2], [0.012, 0.01]]), 28).rotateX(Math.PI / 2), M.stainless), 0.06, 0.05, 0.74)); // hopper
  P.add(at(mesh(new THREE.CircleGeometry(0.12, 28), M.cloudy, false), 0.06, 0.05, 0.9)); // powder in hopper
  P.add(rod([0.19, -0.1, 0.4], [0.36, -0.2, 0.28], 0.02, M.stainless, 8)); // discharge chute
  P.add(at(boxZ(0.012, 0.18, 0.13, M.glassDark), 0.19, 0.0, 0.43)); // guard window
  P.add(rod([-0.18, 0.15, 0.5], [-0.32, 0.15, 0.62], 0.01, M.steel)); // panel arm
  P.add(at(boxZ(0.05, 0.16, 0.12, M.white), -0.33, 0.15, 0.56));
  P.add(at(mesh(new THREE.BoxGeometry(0.004, 0.12, 0.07), M.glassDark, false), -0.304, 0.15, 0.63));
  P.position.set(-0.25, 0.1, 0);
  g.add(P);
  // Collecting drum full of pills under the chute.
  g.add(drum(0.2, -0.17, M.blueDrum, 0.22, 0.1));
  const pillG = new THREE.CylinderGeometry(0.014, 0.014, 0.008, 10).rotateX(Math.PI / 2);
  const pills = (n, rx, ry, z0, jitter) => {
    const gs = [];
    for (let i = 0; i < n; i++) gs.push(pillG.clone().rotateX(rnd() * jitter).translate((rnd() - 0.5) * rx, (rnd() - 0.5) * ry, z0 + rnd() * 0.01));
    return mesh(mergeGeometries(gs), M.white);
  };
  g.add(at(pills(26, 0.13, 0.13, 0.22, 0.8), 0.2, -0.17, 0));
  // V-blender on an A-frame.
  const B = new THREE.Group();
  for (const s of [1, -1]) { B.add(rod([-0.1, s * 0.22, 0], [0, s * 0.2, 0.42], 0.016, M.steel)); B.add(rod([0.1, s * 0.22, 0], [0, s * 0.2, 0.42], 0.016, M.steel)); }
  B.add(rod([0, -0.24, 0.42], [0, 0.24, 0.42], 0.015, M.steel));
  for (const s of [1, -1]) {
    const arm = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.34, 24), M.stainless);
    arm.rotation.x = s * 0.5; arm.position.set(0, s * 0.07, 0.56);
    B.add(arm);
    B.add(at(mesh(new THREE.CylinderGeometry(0.03, 0.07, 0.06, 24).rotateX(s * 0.5), M.stainless), 0, s * 0.15, 0.71));
  }
  B.add(at(mesh(new THREE.SphereGeometry(0.075, 20, 12), M.stainless), 0, 0, 0.42));
  B.add(at(boxZ(0.12, 0.1, 0.1, M.blueDrum), 0, -0.3, 0.37));
  B.position.set(-0.55, -0.45, 0);
  B.rotation.z = 0.3;
  g.add(B);
  // Packing table: pill trays, a scale, stacked boxes of bagged tablets.
  const T = new THREE.Group();
  T.add(at(boxZ(0.64, 0.34, 0.02, M.stainless), 0, 0, 0.38));
  for (const [x, y] of [[-0.3, -0.15], [0.3, -0.15], [-0.3, 0.15], [0.3, 0.15]]) T.add(at(cylZ(0.012, 0.012, 0.38, 8, M.steel), x, y, 0));
  for (const [x, y] of [[-0.16, -0.06], [0.06, -0.06], [-0.16, 0.1]]) {
    T.add(at(boxZ(0.19, 0.13, 0.02, M.steel), x, y, 0.4));
    T.add(at(pills(24, 0.16, 0.1, 0.42, 0.3), x, y, 0));
  }
  T.add(at(boxZ(0.1, 0.1, 0.025, M.white), 0.22, 0.1, 0.4));
  T.add(at(boxZ(0.08, 0.08, 0.008, M.stainless), 0.22, 0.1, 0.425));
  for (let i = 0; i < 5; i++) T.add(at(mesh(new THREE.BoxGeometry(0.05, 0.035, 0.01), M.cloudy, false), 0.16 + (i % 3) * 0.05, -0.1 + Math.floor(i / 3) * 0.05, 0.415)); // zip bags
  T.position.set(0.52, 0.42, 0);
  g.add(T);
  // Precursor sacks on a pallet, solvent drums, cartons.
  g.add(pallet(0.68, -0.48));
  for (const [x, y, z, r] of [[0.62, -0.53, 0.042, 0.1], [0.74, -0.43, 0.042, -0.1], [0.68, -0.47, 0.11, 1.6]]) { const s = sack(); s.position.set(x, y, z); s.rotation.z = r; g.add(s); }
  g.add(drum(-0.8, 0.62, M.blueDrum, 0.3, 0.09));
  g.add(drum(-0.6, 0.66, M.blueDrum, 0.3, 0.09));
  g.add(drum(-0.84, 0.42, mat(0x2f2f2f), 0.3, 0.09));
  for (const [x, y, z] of [[0.3, 0.68, 0], [0.42, 0.68, 0], [0.36, 0.68, 0.12]]) g.add(at(boxZ(0.11, 0.1, 0.12, mat(0xb08b5a, { roughness: 0.9 })), x, y, z));
  return g;
}

/* ── Heroin refinery: mud hut, cook barrels, brick press, poppies ─ */
function poppy(h, open) {
  const g = new THREE.Group();
  const lean = (rnd() - 0.5) * 0.12;
  g.add(tube([[0, 0, 0], [lean * 0.4, 0, h * 0.5], [lean, lean * 0.5, h]], 0.0045, leaf, 4));
  for (const s of [1, -1]) { const l = flat(mesh(new THREE.ShapeGeometry(new THREE.Shape(V2([[0, 0], [0.025, 0.05], [0.0, 0.12], [-0.02, 0.05]]))), leaf, false)); l.rotation.set(Math.PI / 2 - 0.6 * s, 0, s * 0.3 + rnd()); l.position.z = h * 0.2; g.add(l); }
  const top = new THREE.Group();
  if (open) {
    for (let i = 0; i < 4; i++) {
      const p = flat(mesh(new THREE.SphereGeometry(0.034, 12, 6, 0, Math.PI * 0.9, 0, Math.PI * 0.42), poppyRed, false));
      p.rotation.set(-0.5, 0, (i / 4) * Math.PI * 2);
      top.add(p);
    }
    top.add(at(mesh(new THREE.SphereGeometry(0.012, 10, 8), mat(0x2b3a1c)), 0, 0, 0.01));
  } else {
    top.add(at(mesh(new THREE.SphereGeometry(0.022, 14, 10).scale(1, 1, 1.25), mat(0x7f9a5a, { roughness: 0.6 })), 0, 0, 0.022));
    top.add(at(cylZ(0.016, 0.006, 0.008, 10, mat(0x5d6f3e)), 0, 0, 0.048)); // stigma crown
    for (const s of [-1, 0, 1]) top.add(at(mesh(new THREE.BoxGeometry(0.002, 0.03, 0.002), mat(0x3a2a1a)), s * 0.009, -0.02, 0.022)); // lancing cuts
  }
  top.position.set(lean, lean * 0.5, h);
  g.add(top);
  return g;
}
export function heroinRefinery() {
  const g = new THREE.Group();
  g.add(pad(2.0, 1.7, 0.4, mat(0x5a4632, { roughness: 1 })));
  // Mud-brick hut with flat roof, protruding beams, open doorway, tarp awning.
  const H = new THREE.Group();
  const W = 0.62, D = 0.5, Hh = 0.42, t = 0.05;
  H.add(at(boxZ(W, t, Hh, mud), 0, D / 2, 0));
  H.add(at(boxZ(t, D, Hh, mud), -W / 2, 0, 0));
  H.add(at(boxZ(t, D, Hh, mud), W / 2, 0, 0));
  H.add(at(boxZ(0.2, t, Hh, mud), -0.21, -D / 2, 0));
  H.add(at(boxZ(0.2, t, Hh, mud), 0.21, -D / 2, 0));
  H.add(at(boxZ(0.22, t, 0.12, mud), 0, -D / 2, Hh - 0.12)); // lintel
  H.add(at(boxZ(W + 0.06, D + 0.06, 0.04, mud), 0, 0, Hh));
  for (let i = 0; i < 5; i++) H.add(at(mesh(new THREE.CylinderGeometry(0.013, 0.013, D + 0.2, 6).rotateX(0), wood), -0.24 + i * 0.12, 0, Hh + 0.02));
  H.add(at(boxZ(0.1, 0.01, 0.08, M.glassDark), -0.18, -D / 2 - 0.02, 0.22)); // window hole
  const tarp = flat(mesh(new THREE.PlaneGeometry(0.5, 0.36, 6, 4), mat(0x2e5d8a, { roughness: 0.9, side: THREE.DoubleSide }), false));
  { const p = tarp.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) + 0.25) * 6) * 0.01); tarp.geometry.computeVertexNormals(); }
  tarp.rotation.x = -0.35; tarp.position.set(0.05, -D / 2 - 0.17, Hh - 0.06);
  H.add(tarp);
  for (const x of [-0.18, 0.28]) H.add(rod([x, -D / 2 - 0.33, 0], [x, -D / 2 - 0.33, Hh - 0.12], 0.01, wood));
  H.position.set(-0.4, 0.4, 0);
  g.add(H);
  // Cook site: two oil drums on a stone fire ring, a big aluminium pot on a tripod.
  const ring = (cx, cy, r) => { for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; const s = mesh(new THREE.DodecahedronGeometry(0.03 + rnd() * 0.01), mat(0x6b6660, { roughness: 1 })); s.position.set(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.02); s.rotation.set(rnd(), rnd(), rnd()); g.add(s); } };
  ring(0.15, -0.35, 0.16);
  g.add(drum(0.15, -0.35, M.rust, 0.28, 0.1));
  g.add(at(cylZ(0.098, 0.098, 0.005, 24, mat(0x2a1a10)), 0.15, -0.35, 0.282)); // dark liquor
  ring(0.55, -0.15, 0.15);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.3; g.add(rod([0.55 + Math.cos(a) * 0.17, -0.15 + Math.sin(a) * 0.17, 0], [0.55, -0.15, 0.45], 0.008, wood)); }
  g.add(at(mesh(new THREE.LatheGeometry(V2([[0.001, 0], [0.1, 0], [0.12, 0.03], [0.12, 0.15], [0.13, 0.16], [0.001, 0.16]]), 28).rotateX(Math.PI / 2), M.stainless), 0.55, -0.15, 0.14));
  g.add(rod([0.55, -0.15, 0.3], [0.55, -0.15, 0.45], 0.002, M.rubber, 3));
  // Filter cloth stretched on a frame, drying.
  g.add(rod([0.05, 0.74, 0], [0.05, 0.74, 0.28], 0.008, wood)); g.add(rod([0.45, 0.74, 0], [0.45, 0.74, 0.28], 0.008, wood));
  const sheet = flat(mesh(new THREE.PlaneGeometry(0.4, 0.22, 6, 3).rotateX(Math.PI / 2 - 0.2), cloth, false));
  g.add(at(sheet, 0.25, 0.74, 0.17));
  // Hydraulic brick press: steel H-frame, bottle jack, mould; stacks of wrapped bricks.
  const P = new THREE.Group();
  for (const s of [1, -1]) P.add(at(boxZ(0.03, 0.03, 0.42, M.darkSteel), s * 0.1, 0, 0));
  P.add(at(boxZ(0.26, 0.05, 0.04, M.darkSteel), 0, 0, 0.42));
  P.add(at(boxZ(0.26, 0.1, 0.03, M.darkSteel), 0, 0, 0.04));
  P.add(at(boxZ(0.12, 0.08, 0.07, M.steel), 0, 0, 0.07)); // mould
  P.add(at(cylZ(0.03, 0.03, 0.12, 16, M.orange), 0, 0, 0.22)); // bottle jack
  P.add(at(cylZ(0.04, 0.04, 0.08, 16, M.orange), 0, 0, 0.14));
  P.add(rod([0.03, 0, 0.18], [0.2, -0.08, 0.2], 0.005, M.steel));
  P.position.set(0.7, 0.25, 0);
  g.add(P);
  const brick = (x, y, z, rz) => { const b = boxZ(0.1, 0.065, 0.03, mat(0xd8d2c2, { roughness: 0.4 })); b.position.set(x, y, z); b.rotation.z = rz; g.add(b); g.add(at(boxZ(0.101, 0.012, 0.031, mat(0x2e5d8a)), x, y, z)); };
  for (let k = 0; k < 4; k++) for (let i = 0; i < 3 - (k > 1 ? 1 : 0); i++) brick(0.42 + i * 0.105, 0.5, k * 0.031, 0);
  brick(0.66, 0.55, 0, 0.5);
  // Precursor: acetic anhydride drums and jerrycans, firewood.
  g.add(drum(0.86, -0.55, M.blueDrum, 0.3, 0.09));
  g.add(drum(0.72, -0.62, M.white, 0.3, 0.09));
  g.add(jerrycan(-0.05, -0.3, 0.3)); g.add(jerrycan(-0.08, -0.17, -0.2, M.white));
  for (let i = 0; i < 6; i++) g.add(rod([-0.15 + (i % 3) * 0.04, -0.02 + Math.floor(i / 3) * 0.035, 0.02 + Math.floor(i / 3) * 0.03], [0.15 + (i % 3) * 0.04, 0.08 + Math.floor(i / 3) * 0.035, 0.02 + Math.floor(i / 3) * 0.03], 0.016, wood));
  // Poppy patch on the left: furrowed bed, pods (lanced) with a few flowers still open.
  const F = new THREE.Group();
  F.add(at(boxZ(0.62, 0.86, 0.02, soil), 0, 0, 0));
  for (let r = 0; r < 5; r++) F.add(at(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.82, 6).rotateX(0).scale(1, 1, 0.5), soil), -0.24 + r * 0.12, 0, 0.02));
  for (let r = 0; r < 5; r++) for (let i = 0; i < 7; i++) {
    const p = poppy(0.2 + rnd() * 0.12, rnd() < 0.3);
    p.position.set(-0.24 + r * 0.12 + (rnd() - 0.5) * 0.03, -0.36 + i * 0.12 + (rnd() - 0.5) * 0.03, 0.03);
    F.add(p);
  }
  F.position.set(-0.62, -0.38, 0);
  F.rotation.z = Math.PI / 2;
  g.add(F);
  return g;
}

/* ── Cannabis farm: crop rows, drying shed, water tank ───────── */
function leaflet(len, wid) {
  // Narrow serrated leaflet, base at origin, tip at +Y.
  const pts = [];
  const n = 7;
  for (let i = 0; i <= n; i++) { const t = i / n; const w = Math.sin(Math.PI * t ** 0.8) * wid * (1 - t * 0.2); pts.push([w * (i % 2 ? 1.0 : 0.78), t * len]); }
  const right = pts, left = pts.slice().reverse().map(([x, y]) => [-x, y]);
  return new THREE.ShapeGeometry(new THREE.Shape(V2([[0, 0], ...right.slice(1), [0, len * 1.02], ...left.slice(0, -1)])));
}
function fanLeaf(size) {
  // 7 leaflets fanned out, lying roughly flat and drooping a little.
  const gs = [];
  const spec = [[0, 1], [0.42, 0.85], [-0.42, 0.85], [0.85, 0.6], [-0.85, 0.6], [1.25, 0.32], [-1.25, 0.32]];
  for (const [a, k] of spec) gs.push(leaflet(size * k, size * 0.13 * (0.7 + k * 0.3)).rotateZ(-a).rotateX(0.5 + Math.abs(a) * 0.08));
  return mergeGeometries(gs);
}
function cannabisPlant(h) {
  // Christmas-tree habit: big fan leaves low down, shorter branches higher up, dense cola on top.
  const g = new THREE.Group();
  g.add(rod([0, 0, 0], [0, 0, h], 0.006, leaf, 5));
  const leaves = [];
  const nodes = 6;
  for (let k = 0; k < nodes; k++) {
    const f = k / (nodes - 1);
    const z = h * (0.12 + f * 0.7), size = 0.2 * (1 - f * 0.55), reach = 0.16 * (1 - f * 0.7) + 0.02;
    for (let j = 0; j < 3; j++) {
      const a = (j / 3) * Math.PI * 2 + k * 1.05 + rnd() * 0.3;
      const tip = [Math.cos(a) * reach, Math.sin(a) * reach, z + 0.04 + reach * 0.3];
      g.add(rod([0, 0, z], tip, 0.0035, leaf, 4));
      leaves.push(fanLeaf(size).rotateZ(a - Math.PI / 2).translate(...tip));
      // small leaf and bud at the branch tip
      leaves.push(fanLeaf(size * 0.45).rotateZ(a + 0.8 - Math.PI / 2).translate(tip[0] * 0.6, tip[1] * 0.6, tip[2] + 0.01));
    }
  }
  g.add(flat(mesh(mergeGeometries(leaves), leaf, false)));
  // Flowering cola: tapering stack of buds with sugar leaves.
  const bud = mat(0x7d9a3e, { roughness: 0.9 });
  for (let i = 0; i < 6; i++) g.add(at(mesh(new THREE.SphereGeometry(0.034 - i * 0.004, 10, 8).scale(1, 1, 1.3), bud), (rnd() - 0.5) * 0.01, (rnd() - 0.5) * 0.01, h - 0.02 + i * 0.03));
  return g;
}
export function cannabisFarm() {
  const g = new THREE.Group();
  g.add(pad(2.0, 1.7, 0.2, mat(0x3c4a2a, { roughness: 1 })));
  // Tilled bed with four raised rows and drip line.
  const F = new THREE.Group();
  F.add(at(boxZ(1.22, 1.06, 0.02, soil), 0, 0, 0));
  for (let r = 0; r < 3; r++) {
    const y = -0.34 + r * 0.34;
    F.add(at(boxZ(1.14, 0.16, 0.05, soil), 0, y, 0.02));
    F.add(rod([-0.57, y - 0.05, 0.075], [0.57, y - 0.05, 0.075], 0.006, M.rubber, 4));
    for (let i = 0; i < 4; i++) {
      const p = cannabisPlant(0.38 + rnd() * 0.1);
      p.position.set(-0.42 + i * 0.28 + (rnd() - 0.5) * 0.03, y, 0.07);
      p.rotation.z = rnd() * 6;
      F.add(p);
    }
  }
  F.position.set(0.3, -0.12, 0);
  g.add(F);
  // Drying shed: pole frame, sloping tin roof, plants hung upside down on wires.
  const S = new THREE.Group();
  const sw = 0.5, sd = 0.7;
  for (const x of [-sw / 2, sw / 2]) for (const y of [-sd / 2, 0, sd / 2]) S.add(at(cylZ(0.014, 0.014, x < 0 ? 0.6 : 0.48, 8, wood), x, y, 0));
  const roof = new THREE.Group();
  roof.add(boxZ(sw + 0.16, sd + 0.12, 0.012, mat(0x8d9196, { metalness: 0.6, roughness: 0.45 })));
  for (let i = 0; i <= 12; i++) roof.add(at(boxZ(sw + 0.16, 0.006, 0.02, M.steel), 0, -(sd + 0.12) / 2 + (i * (sd + 0.12)) / 12, 0));
  roof.rotation.y = 0.22; roof.position.set(0, 0, 0.54);
  S.add(roof);
  for (const x of [-0.12, 0.1]) {
    S.add(rod([x, -sd / 2, 0.44], [x, sd / 2, 0.44], 0.003, M.steel, 4));
    for (let i = 0; i < 6; i++) {
      const y = -sd / 2 + 0.08 + i * 0.11;
      S.add(rod([x, y, 0.44], [x, y, 0.4], 0.002, M.rubber, 3));
      const bunch = mesh(new THREE.ConeGeometry(0.04, 0.16, 8).rotateX(Math.PI / 2), mat(0x5f6b33, { roughness: 1 }));
      S.add(at(bunch, x, y, 0.32));
    }
  }
  S.add(pallet(0.0, 0.2));
  for (const [y, z] of [[0.15, 0.042], [0.26, 0.042], [0.2, 0.11]]) S.add(at(sack(mat(0x7c8a4a, { roughness: 1 })), 0.0, y, z));
  S.position.set(-0.68, 0.18, 0);
  g.add(S);
  // Water tank on a stand, hose to the drip line; fence posts along the front.
  g.add(at(cylZ(0.13, 0.13, 0.3, 28, mat(0x1d1d1d, { roughness: 0.6 })), -0.75, -0.5, 0.12));
  g.add(at(cylZ(0.05, 0.05, 0.03, 16, mat(0x1d1d1d)), -0.75, -0.5, 0.42));
  for (const [x, y] of [[-0.85, -0.6], [-0.65, -0.6], [-0.85, -0.4], [-0.65, -0.4]]) g.add(rod([x, y, 0], [x * 0.98, y * 0.96, 0.12], 0.01, M.steel));
  g.add(tube([[-0.62, -0.5, 0.15], [-0.45, -0.55, 0.03], [-0.3, -0.56, 0.08]], 0.008, M.rubber));
  for (let i = 0; i < 9; i++) g.add(at(cylZ(0.012, 0.012, 0.2, 6, wood), -0.32 + i * 0.165, 0.76, 0));
  for (const z of [0.08, 0.16]) g.add(rod([-0.32, 0.76, z], [1.0, 0.76, z], 0.0025, M.steel, 3));
  return g;
}

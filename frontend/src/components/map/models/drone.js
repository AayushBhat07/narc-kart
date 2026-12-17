import * as THREE from 'three';
import { M, mesh, at, boxZ, cylZ, rod } from './real.js';

/* A heavy-lift smuggling drone: the way most heroin crosses the Punjab
   border now. X forward, Z up, like the other models. */
export function smugglerDrone() {
  const g = new THREE.Group();
  const H = 0.55;
  // Body: flat centre plate with a battery pack and a GPS puck.
  g.add(at(boxZ(0.34, 0.24, 0.07, M.darkSteel), 0, 0, H));
  g.add(at(boxZ(0.2, 0.14, 0.06, M.rubber), -0.02, 0, H + 0.07));
  g.add(at(cylZ(0.035, 0.035, 0.03, 16, M.white), 0.06, 0, H + 0.13));
  // Six arms with motors and rotor discs (hexacopter).
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a) * 0.62;
    const y = Math.sin(a) * 0.62;
    g.add(rod([Math.cos(a) * 0.12, Math.sin(a) * 0.1, H + 0.035], [x, y, H + 0.035], 0.018, M.darkSteel, 6));
    g.add(at(cylZ(0.04, 0.04, 0.07, 12, M.steel), x, y, H + 0.02));
    const disc = mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.006, 28).rotateX(Math.PI / 2), M.rubber, false);
    disc.userData.flat = true;
    g.add(at(disc, x, y, H + 0.1));
  }
  // Landing legs.
  for (const s of [1, -1]) {
    g.add(rod([0.1, s * 0.1, H], [0.14, s * 0.2, 0.18], 0.012, M.darkSteel, 6));
    g.add(rod([-0.1, s * 0.1, H], [-0.14, s * 0.2, 0.18], 0.012, M.darkSteel, 6));
    g.add(rod([0.2, s * 0.2, 0.18], [-0.2, s * 0.2, 0.18], 0.012, M.darkSteel, 6));
  }
  // The payload: a taped package slung under the body on a line.
  g.add(rod([0, 0, H], [0, 0, 0.12], 0.004, M.white, 4));
  g.add(at(boxZ(0.18, 0.12, 0.1, M.yellow), 0, 0, 0.02));
  return g;
}

/* A covered lorry: how heroin and meth move by road from the Myanmar border. */
export function smugglerTruck() {
  const g = new THREE.Group();
  // Chassis and wheels.
  g.add(at(boxZ(1.5, 0.36, 0.06, M.darkSteel), 0, 0, 0.16));
  for (const x of [0.5, -0.25, -0.55]) for (const s of [1, -1]) {
    const w = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 18), M.rubber, false);
    g.add(at(w, x, s * 0.2, 0.12));
  }
  // Cab with windscreen.
  g.add(at(boxZ(0.36, 0.4, 0.4, M.white), 0.55, 0, 0.22));
  g.add(at(mesh(new THREE.BoxGeometry(0.02, 0.34, 0.16), M.glassDark, false), 0.735, 0, 0.5));
  // Tarpaulin-covered cargo bed with ribs.
  g.add(at(boxZ(1.0, 0.42, 0.5, M.net), -0.25, 0, 0.22));
  for (let x = -0.7; x <= 0.2; x += 0.3) g.add(at(boxZ(0.02, 0.44, 0.52, M.darkSteel), x, 0, 0.22));
  return g;
}

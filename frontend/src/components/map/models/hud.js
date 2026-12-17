import * as THREE from 'three';
/* Site style: black solids, white (or severity-coloured) hairline creases, thin outline.
   Glass shows as faint lines; flat parts (leaves, petals, cloth) get a two-sided fill and faint edges. */
export function hudify(root, color = '#ffffff', fade = 1) {
  const fill = new THREE.MeshBasicMaterial({ color: 0x000000, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const fill2 = fill.clone(); fill2.side = THREE.DoubleSide;
  const line = new THREE.LineBasicMaterial({ color, transparent: fade < 1, opacity: fade });
  const faint = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.45 * fade });
  const outline = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, transparent: fade < 1, opacity: fade });
  outline.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normal * 0.0045;'); };
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) {
    const see = m.material.transparent;
    const g = m.geometry;
    m.castShadow = m.receiveShadow = false;
    if (see) { m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), faint)); m.material = new THREE.MeshBasicMaterial({ visible: false }); continue; }
    if (m.userData.flat) { m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), faint)); m.material = fill2; continue; }
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), line));
    m.material = fill;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (g.type !== 'CircleGeometry') m.add(new THREE.Mesh(g, outline));
  }
  return root;
}

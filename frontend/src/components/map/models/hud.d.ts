import type * as THREE from 'three';
/** Redraws a model in the site's style: black fill, hairline edges, thin outline. */
export function hudify<T extends THREE.Object3D>(root: T, color?: string, fade?: number): T;

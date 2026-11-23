import * as THREE from 'three';

/** Diagonal tilt of the whole orbital system (shared by the planets and every toy that lives on its plane). */
export const SYSTEM_TILT: [number, number, number] = [0.22, -0.18, -0.32];
export const SYSTEM_ROTATION = new THREE.Euler(...SYSTEM_TILT);
export const SYSTEM_QUAT = new THREE.Quaternion().setFromEuler(SYSTEM_ROTATION);
export const SYSTEM_QUAT_INV = SYSTEM_QUAT.clone().invert();

export const MAX_SHOCKS = 10;
export const SUN_RADIUS = 1.1;
/** A probe that comes closer than this to the Sun's centre burns up in the corona. */
export const SUN_BURN_RADIUS = 1.45;

export type SparkKind = 'burst' | 'flare';

export interface ToyApi {
  /** Launch a micro-probe from the given cursor position (NDC). */
  launchProbe: (ndcX: number, ndcY: number) => void;
  /** Solar flare + system-wide shockwave from a point on the Sun's surface (world space). */
  flare: (surfacePoint: THREE.Vector3) => void;
  /** Emit glowing particles (world space). */
  sparks: (origin: THREE.Vector3, count: number, speed: number, kind: SparkKind, normal?: THREE.Vector3) => void;
}

/**
 * Mutable scene-side state shared by the toys and the planets/moons they push around.
 * It lives outside React on purpose: it is written and read every frame.
 */
export const toyField = {
  /** Black hole. `local` is in the orbital plane's frame, `world` in world space. */
  hole: {
    strength: 0,
    holdTime: 0,
    local: new THREE.Vector3(),
    world: new THREE.Vector3(),
    /** Screen-space position (NDC) and lens radius (NDC, already scaled by strength), for the starfield warp. */
    ndc: { x: 0, y: 0, e: 0 },
  },
  /** Shockwave fronts (radius in world units from the Sun). Several can be in flight at once. */
  shocks: Array.from({ length: MAX_SHOCKS }, () => ({ active: false, radius: 0, prev: 0, alpha: 0 })),
  /** performance.now() of the last frame in which the hole bent a probe or a moon. */
  influencedAt: 0,
  /** Dust grains swallowed during the current hold. */
  captured: 0,
  /** Set by planet/moon/Sun click handlers so the empty-space click handler skips that click. */
  clickConsumed: false,
  draw: { active: false, x: 0, y: 0 },
  holeInput: { active: false, x: 0, y: 0 },
  api: {
    launchProbe: () => { },
    flare: () => { },
    sparks: () => { },
  } as ToyApi,
};

/** The background starfield, shared so constellations can snap to real stars. */
export interface StarData {
  positions: Float32Array;
  sizes: Float32Array;
  group: THREE.Group;
}
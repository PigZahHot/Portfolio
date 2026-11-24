'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { hud } from '@/lib/hudStore';
import {
  MAX_SHOCKS,
  SUN_BURN_RADIUS,
  SUN_RADIUS,
  SYSTEM_QUAT,
  SYSTEM_QUAT_INV,
  SYSTEM_TILT,
  toyField,
} from '@/lib/toyField';
import type { SparkKind, StarData } from '@/lib/toyField';

/* -------------------------------------------------------------------------- */
/*  Shared helpers                                                            */
/* -------------------------------------------------------------------------- */

const MAX_DT = 0.05;
const rand = Math.random;

/** Soft round sprite shared by every glowing point cloud. */
let spriteTexture: THREE.CanvasTexture | null = null;
function getSprite(): THREE.CanvasTexture {
  if (spriteTexture) return spriteTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  if (g) {
    const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, 64, 64);
  }
  spriteTexture = new THREE.CanvasTexture(canvas);
  return spriteTexture;
}

const raycaster = new THREE.Raycaster();
const ndcVec = new THREE.Vector2();
const plane = new THREE.Plane();

/**
 * Where a cursor position (NDC) meets the orbital plane, returned in the plane's own frame
 * (so y = 0 and the Sun is the origin). Falls back to a point at the Sun's depth when the ray misses.
 */
function cursorOnPlane(x: number, y: number, camera: THREE.Camera, out: THREE.Vector3, maxRadius = 38) {
  ndcVec.set(x, y);
  raycaster.setFromCamera(ndcVec, camera);
  plane.normal.set(0, 1, 0).applyQuaternion(SYSTEM_QUAT);
  plane.constant = 0;
  if (!raycaster.ray.intersectPlane(plane, out)) {
    out.copy(raycaster.ray.direction).multiplyScalar(camera.position.length()).add(camera.position);
  }
  out.applyQuaternion(SYSTEM_QUAT_INV);
  out.y = 0;
  if (out.length() > maxRadius) out.setLength(maxRadius);
  return out;
}

const damp = THREE.MathUtils.damp;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/* -------------------------------------------------------------------------- */
/*  Constellation drawing                                                     */
/* -------------------------------------------------------------------------- */

const MAX_SEGMENTS = 700;
const CONSTELLATION_LIFE = 10;
const SNAP_PX = 38;

interface Segment {
  a: number;
  b: number;
  born: number;
}

function Constellation({ starsRef }: { starsRef: RefObject<StarData | null> }) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const sprite = getSprite();

  const gfx = useMemo(() => {
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array((MAX_SEGMENTS + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage),
    );
    lineGeometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array((MAX_SEGMENTS + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage),
    );
    lineGeometry.setDrawRange(0, 0);

    const nodeGeometry = new THREE.BufferGeometry();
    nodeGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 6), 3).setUsage(THREE.DynamicDrawUsage),
    );
    nodeGeometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 6), 3).setUsage(THREE.DynamicDrawUsage),
    );
    nodeGeometry.setDrawRange(0, 0);

    return {
      lineGeometry,
      nodeGeometry,
      segments: [] as Segment[],
      stroke: null as null | { last: number; stars: Set<number> },
      candidates: null as null | Int32Array,
      candidateCount: -1,
      p: new THREE.Vector3(),
      q: new THREE.Vector3(),
      dir: new THREE.Vector3(),
    };
  }, []);

  useEffect(
    () => () => {
      gfx.lineGeometry.dispose();
      gfx.nodeGeometry.dispose();
    },
    [gfx],
  );

  useEffect(
    () =>
      hud.onClearSky(() => {
        gfx.segments.length = 0;
        gfx.stroke = null;
      }),
    [gfx],
  );

  useFrame((state) => {
    const stars = starsRef.current;
    if (!stars) return;
    const t = state.clock.elapsedTime;
    const { segments, p, q } = gfx;
    const matrix = stars.group.matrixWorld;
    const settings = hud.get().settings;
    const glow = settings.constellationGlow;

    const worldStar = (index: number, out: THREE.Vector3) =>
      out
        .set(stars.positions[index * 3], stars.positions[index * 3 + 1], stars.positions[index * 3 + 2])
        .applyMatrix4(matrix);

    // ---- extend the stroke being drawn ------------------------------------------------------
    const input = toyField.draw;
    if (input.active && settings.drawing) {
      if (!gfx.stroke) gfx.stroke = { last: -1, stars: new Set() };
      if (!gfx.candidates || gfx.candidateCount !== stars.count) {
        const list: number[] = [];
        for (let i = 0; i < stars.count; i++) if (stars.sizes[i] > 1.9) list.push(i);
        gfx.candidates = Int32Array.from(list);
        gfx.candidateCount = stars.count;
      }
      stars.group.updateWorldMatrix(true, false);

      let best = -1;
      let bestD = SNAP_PX * SNAP_PX;
      const half = { w: size.width * 0.5, h: size.height * 0.5 };
      for (let k = 0; k < gfx.candidates.length; k++) {
        const index = gfx.candidates[k];
        worldStar(index, p).project(camera);
        if (p.z < -1 || p.z > 1 || Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05) continue;
        const dx = (p.x - input.x) * half.w;
        const dy = (p.y - input.y) * half.h;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = index;
        }
      }

      const stroke = gfx.stroke;
      if (best >= 0 && best !== stroke.last) {
        if (stroke.last >= 0 && segments.length < MAX_SEGMENTS) {
          segments.push({ a: stroke.last, b: best, born: t });
        } else if (stroke.last >= 0) {
          segments.shift();
          segments.push({ a: stroke.last, b: best, born: t });
        }
        stroke.last = best;
        stroke.stars.add(best);
        if (stroke.stars.size >= 5) hud.unlock('stargazer');
      }
    } else if (gfx.stroke) {
      gfx.stroke = null;
    }

    // ---- drop expired segments, then rewrite the buffers ---------------------------------------
    for (let i = segments.length - 1; i >= 0; i--) {
      if (t - segments[i].born > CONSTELLATION_LIFE) segments.splice(i, 1);
    }

    const linePos = gfx.lineGeometry.getAttribute('position') as THREE.BufferAttribute;
    const lineCol = gfx.lineGeometry.getAttribute('color') as THREE.BufferAttribute;
    const nodePos = gfx.nodeGeometry.getAttribute('position') as THREE.BufferAttribute;
    const nodeCol = gfx.nodeGeometry.getAttribute('color') as THREE.BufferAttribute;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const age = t - seg.born;
      const fadeIn = clamp01(age / 0.25);
      const fadeOut = 1 - Math.pow(clamp01((age - 1.5) / (CONSTELLATION_LIFE - 1.5)), 1.6);
      const a = fadeIn * fadeOut;

      worldStar(seg.a, p);
      worldStar(seg.b, q);
      linePos.setXYZ(i * 2, p.x, p.y, p.z);
      linePos.setXYZ(i * 2 + 1, q.x, q.y, q.z);
      nodePos.setXYZ(i * 2, p.x, p.y, p.z);
      nodePos.setXYZ(i * 2 + 1, q.x, q.y, q.z);
      const line = 0.75 * a * glow;
      lineCol.setXYZ(i * 2, line, line, line * 1.02);
      lineCol.setXYZ(i * 2 + 1, line, line, line * 1.02);
      nodeCol.setXYZ(i * 2, a * glow, a * glow, a * glow);
      nodeCol.setXYZ(i * 2 + 1, a * glow, a * glow, a * glow);
    }

    // Live guide from the last connected star to the cursor.
    let count = segments.length;
    const stroke = gfx.stroke;
    if (stroke && stroke.last >= 0) {
      worldStar(stroke.last, p);
      const distance = p.distanceTo(camera.position);
      gfx.dir.set(input.x, input.y, 0.5).unproject(camera).sub(camera.position).normalize();
      q.copy(camera.position).addScaledVector(gfx.dir, distance);
      linePos.setXYZ(count * 2, p.x, p.y, p.z);
      linePos.setXYZ(count * 2 + 1, q.x, q.y, q.z);
      lineCol.setXYZ(count * 2, 0.45 * glow, 0.45 * glow, 0.46 * glow);
      lineCol.setXYZ(count * 2 + 1, 0.05 * glow, 0.05 * glow, 0.05 * glow);
      count += 1;
    }

    gfx.lineGeometry.setDrawRange(0, count * 2);
    gfx.nodeGeometry.setDrawRange(0, segments.length * 2);
    linePos.needsUpdate = true;
    lineCol.needsUpdate = true;
    nodePos.needsUpdate = true;
    nodeCol.needsUpdate = true;
  });

  return (
    <>
      <lineSegments geometry={gfx.lineGeometry} frustumCulled={false}>
        <lineBasicMaterial
          vertexColors
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
        />
      </lineSegments>
      <points geometry={gfx.nodeGeometry} frustumCulled={false}>
        <pointsMaterial
          vertexColors
          map={sprite}
          size={9}
          sizeAttenuation={false}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
        />
      </points>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Black hole (right-drag / GRAVITY mode)                                    */
/* -------------------------------------------------------------------------- */

const HOLE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * The black hole is just a darker spot in the sky: a very soft patch that dims whatever is behind it
 * (stars, dust) and fades to nothing at its edge. No outline, no rings, no light.
 */
const HOLE_FRAGMENT = /* glsl */ `
  uniform float uStrength;
  varying vec2 vUv;

  void main() {
    float rad = length((vUv - 0.5) * 2.0);
    if (rad > 1.0) discard;
    float spot = pow(smoothstep(1.0, 0.0, rad), 2.4) * 0.78;
    float a = spot * uStrength;
    if (a < 0.003) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
  }
`;

const HOLE_SIZE = 8;

function GravityWell() {
  const camera = useThree((state) => state.camera);
  const groupRef = useRef<THREE.Group>(null);
  const quadRef = useRef<THREE.Mesh>(null);
  const target = useMemo(() => new THREE.Vector3(), []);
  const wasActive = useRef(false);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uStrength: { value: 0 },
        },
        vertexShader: HOLE_VERTEX,
        fragmentShader: HOLE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        fog: false,
        // Premultiplied: the shadow and halo occlude the sky; the ripples add only a trace of light.
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, MAX_DT);
    const hole = toyField.hole;
    const input = toyField.holeInput;
    const active = input.active && hud.get().settings.gravity;

    if (active) {
      cursorOnPlane(input.x, input.y, camera, target);
      if (!wasActive.current) {
        hole.local.copy(target);
        hole.holdTime = 0;
        toyField.captured = 0;
      } else {
        hole.local.lerp(target, 1 - Math.exp(-dt * 18));
      }
      hole.holdTime += dt;
    } else {
      hole.holdTime = 0;
    }
    wasActive.current = active;

    hole.strength = damp(hole.strength, active ? 1 : 0, active ? 7 : 3.5, dt);
    if (hole.strength < 0.002) hole.strength = 0;
    hole.world.copy(hole.local).applyQuaternion(SYSTEM_QUAT);

    if (
      hole.strength > 0.6 &&
      (toyField.captured >= 5 || (hole.holdTime > 1 && performance.now() - toyField.influencedAt < 200))
    ) {
      hud.unlock('gravity');
    }

    const group = groupRef.current;
    const quad = quadRef.current;
    if (!group || !quad) return;
    group.visible = hole.strength > 0;
    if (!group.visible) return;
    group.position.copy(hole.local);
    const grow = 0.35 + 0.65 * hole.strength;
    group.scale.setScalar(grow);

    // Billboard toward the camera (the parent group carries the system tilt, so undo it).
    quad.quaternion.copy(SYSTEM_QUAT_INV).multiply(camera.quaternion);

    material.uniforms.uStrength.value = hole.strength;
  });

  return (
    <group ref={groupRef} visible={false}>
      <mesh ref={quadRef} material={material} renderOrder={3} frustumCulled={false}>
        <planeGeometry args={[HOLE_SIZE, HOLE_SIZE]} />
      </mesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Space dust (pulled by the black hole)                                     */
/* -------------------------------------------------------------------------- */

const DUST_COUNT = 900;

const DUST_VERTEX = /* glsl */ `
  uniform float uPixelRatio;
  attribute float aSize;
  attribute vec3 aColor;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    gl_PointSize = aSize * uPixelRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// A crisp little core with a soft halo, so grains read as tiny motes rather than blurry blobs.
const DUST_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    float core = exp(-d * d * 10.0);
    float halo = exp(-d * d * 2.6) * 0.22;
    gl_FragColor = vec4(vColor * (core + halo), 1.0);
  }
`;

function SpaceDust({ paused }: { paused: boolean }) {
  const sprite = getSprite();
  const pointsRef = useRef<THREE.Points>(null);

  const dust = useMemo(() => {
    const data = {
      ang: new Float32Array(DUST_COUNT),
      rad: new Float32Array(DUST_COUNT),
      yy: new Float32Array(DUST_COUNT),
      bright: new Float32Array(DUST_COUNT),
      alpha: new Float32Array(DUST_COUNT),
      ox: new Float32Array(DUST_COUNT),
      oz: new Float32Array(DUST_COUNT),
      ovx: new Float32Array(DUST_COUNT),
      ovz: new Float32Array(DUST_COUNT),
      tint: new Float32Array(DUST_COUNT * 3),
      size: new Float32Array(DUST_COUNT),
    };
    const respawn = (i: number, fresh: boolean) => {
      data.ang[i] = rand() * Math.PI * 2;
      data.rad[i] = 3.2 + Math.pow(rand(), 0.8) * 27;
      data.yy[i] = (rand() - 0.5) * (0.5 + data.rad[i] * 0.04);
      const size = 1.6 + Math.pow(rand(), 2.4) * 5.4;
      data.size[i] = size;
      data.bright[i] = (0.35 + rand() * 0.5) * (1.15 - size / 9);
      const pick = rand();   // pale amber / dusty rose / cool grey-blue
      const t = pick < 0.5 ? [1, 0.78, 0.55] : pick < 0.78 ? [1, 0.66, 0.6] : [0.7, 0.8, 1];
      data.tint[i * 3] = t[0];
      data.tint[i * 3 + 1] = t[1];
      data.tint[i * 3 + 2] = t[2];
      data.alpha[i] = fresh ? 1 : 0;
      data.ox[i] = data.oz[i] = data.ovx[i] = data.ovz[i] = 0;
    };
    for (let i = 0; i < DUST_COUNT; i++) respawn(i, true);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(DUST_COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      'aColor',
      new THREE.BufferAttribute(new Float32Array(DUST_COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute('aSize', new THREE.BufferAttribute(data.size, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: 1 } },
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return { data, respawn, geometry, material };
  }, []);

  useEffect(
    () => () => {
      dust.geometry.dispose();
      dust.material.dispose();
    },
    [dust],
  );

  useFrame((state, delta) => {
    const points = pointsRef.current;
    const settings = hud.get().settings;
    if (!points) return;
    points.visible = settings.fx === 'high';
    if (!points.visible) return;

    const dt = Math.min(delta, MAX_DT);
    const live = !paused && settings.motion === 'live';
    const hole = toyField.hole;
    const holeOn = hole.strength > 0.02;
    const pull = settings.gravityPull;
    const { ang, rad, yy, bright, alpha, ox, oz, ovx, ovz, tint } = dust.data;
    const position = dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const color = dust.geometry.getAttribute('aColor') as THREE.BufferAttribute;
    dust.material.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
    const k = holeOn ? 0.18 : 1.4;

    for (let i = 0; i < DUST_COUNT; i++) {
      if (live) ang[i] += (0.9 / Math.pow(rad[i], 0.75)) * dt;
      const bx = rad[i] * Math.cos(ang[i]);
      const bz = rad[i] * Math.sin(ang[i]);

      if (holeOn || ox[i] !== 0 || oz[i] !== 0 || ovx[i] !== 0 || ovz[i] !== 0) {
        let ax = -k * ox[i] - 1.6 * ovx[i];
        let az = -k * oz[i] - 1.6 * ovz[i];
        if (holeOn) {
          const dx = hole.local.x - (bx + ox[i]);
          const dz = hole.local.z - (bz + oz[i]);
          const dy = -yy[i];
          const d2 = dx * dx + dz * dz + dy * dy;
          if (d2 < 100) {
            const a = (20 * hole.strength * pull) / (d2 + 0.6);
            const inv = 1 / Math.sqrt(d2 + 1e-4);
            ax += dx * inv * a;
            az += dz * inv * a;
            if (d2 < 0.1 && hole.strength > 0.5) {
              toyField.captured += 1;
              dust.respawn(i, false);
              continue;
            }
          }
        }
        ovx[i] += ax * dt;
        ovz[i] += az * dt;
        ox[i] += ovx[i] * dt;
        oz[i] += ovz[i] * dt;
      }

      alpha[i] = Math.min(1, alpha[i] + dt * 0.8);
      position.setXYZ(i, bx + ox[i], yy[i], bz + oz[i]);
      const c = bright[i] * alpha[i];
      color.setXYZ(i, c * tint[i * 3], c * tint[i * 3 + 1], c * tint[i * 3 + 2]);
    }
    position.needsUpdate = true;
    color.needsUpdate = true;
  });

  return (
    <points ref={pointsRef} geometry={dust.geometry} material={dust.material} frustumCulled={false} />
  );
}

/* -------------------------------------------------------------------------- */
/*  Micro-probes                                                              */
/* -------------------------------------------------------------------------- */

const MAX_PROBES = 10;
const TRAIL_POINTS = 36;
const SUN_GM = 26;
const PROBE_LIFE = 40;
/** Extra Sun pull on a probe that a black hole has let go of. */
const RELEASED_PULL = 2.4;

interface Probe {
  alive: boolean;
  burning: boolean;
  age: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  trailTimer: number;
  /** Has been pulled by a black hole: once released it is slowed so the Sun can take it back. */
  touched: boolean;
  trail: number[]; // x,z pairs, oldest first
}

function Probes() {
  const camera = useThree((state) => state.camera);
  const sprite = getSprite();

  const sim = useMemo(() => {
    const probes: Probe[] = Array.from({ length: MAX_PROBES }, () => ({
      alive: false,
      burning: false,
      age: 0,
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      trailTimer: 0,
      touched: false,
      trail: [],
    }));

    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(MAX_PROBES * (TRAIL_POINTS - 1) * 6), 3).setUsage(THREE.DynamicDrawUsage),
    );
    trailGeometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(MAX_PROBES * (TRAIL_POINTS - 1) * 6), 3).setUsage(THREE.DynamicDrawUsage),
    );
    const headGeometry = new THREE.BufferGeometry();
    headGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(MAX_PROBES * 3), 3).setUsage(THREE.DynamicDrawUsage),
    );
    headGeometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(MAX_PROBES * 3), 3).setUsage(THREE.DynamicDrawUsage),
    );
    return { probes, trailGeometry, headGeometry, tmp: new THREE.Vector3(), tmp2: new THREE.Vector3() };
  }, []);

  useEffect(
    () => () => {
      sim.trailGeometry.dispose();
      sim.headGeometry.dispose();
    },
    [sim],
  );

  useEffect(() => {
    toyField.api.launchProbe = (ndcX, ndcY) => {
      const { probes, tmp, tmp2 } = sim;
      let slot = probes.findIndex((probe) => !probe.alive);
      if (slot < 0) {
        let oldest = 0;
        for (let i = 1; i < probes.length; i++) if (probes[i].age > probes[oldest].age) oldest = i;
        slot = oldest;
      }
      const probe = probes[slot];
      cursorOnPlane(ndcX, ndcY, camera, tmp, 34);
      if (tmp.length() < 2.6) tmp.setLength(2.6);

      const r = tmp.length();
      const ux = tmp.x / r;
      const uz = tmp.z / r;
      const sign = rand() < 0.5 ? 1 : -1;
      const vc = Math.sqrt(SUN_GM / r);
      const vt = vc * (0.1 + rand() * 0.45);
      probe.alive = true;
      probe.burning = false;
      probe.age = 0;
      probe.x = tmp.x;
      probe.z = tmp.z;
      probe.vx = -uz * sign * vt - ux * vc * 0.25;
      probe.vz = ux * sign * vt - uz * vc * 0.25;
      probe.trailTimer = 0;
      probe.touched = false;
      probe.trail = [tmp.x, tmp.z];

      tmp2.copy(tmp).applyQuaternion(SYSTEM_QUAT);
      toyField.api.sparks(tmp2, 7, 0.5, 'burst');
    };
    return () => {
      toyField.api.launchProbe = () => { };
    };
  }, [sim, camera]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_DT);
    const { probes, tmp } = sim;
    const settings = hud.get().settings;
    const hole = toyField.hole;
    const holeOn = hole.strength > 0.05;
    const pull = settings.gravityPull;
    const trailPos = sim.trailGeometry.getAttribute('position') as THREE.BufferAttribute;
    const trailCol = sim.trailGeometry.getAttribute('color') as THREE.BufferAttribute;
    const headPos = sim.headGeometry.getAttribute('position') as THREE.BufferAttribute;
    const headCol = sim.headGeometry.getAttribute('color') as THREE.BufferAttribute;
    const stride = (TRAIL_POINTS - 1) * 2;

    for (let s = 0; s < MAX_PROBES; s++) {
      const probe = probes[s];
      let headBrightness = 0;

      if (probe.alive && !probe.burning) {
        probe.age += dt;
        const steps = 3;
        const h = dt / steps;
        for (let n = 0; n < steps; n++) {
          const r2 = probe.x * probe.x + probe.z * probe.z;
          const r = Math.sqrt(r2);
          const a = (SUN_GM * (probe.touched && !holeOn ? RELEASED_PULL : 1)) / (r2 + 0.05);
          probe.vx += (-probe.x / r) * a * h;
          probe.vz += (-probe.z / r) * a * h;

          if (holeOn) {
            const dx = hole.local.x - probe.x;
            const dz = hole.local.z - probe.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < 144) {
              const g = (26 * hole.strength * pull) / (d2 + 0.5);
              const inv = 1 / Math.sqrt(d2 + 1e-4);
              probe.vx += dx * inv * g * h;
              probe.vz += dz * inv * g * h;
              if (g > 0.5) toyField.influencedAt = performance.now();
              if (g > 0.3) probe.touched = true;
            }
          }
          probe.x += probe.vx * h;
          probe.z += probe.vz * h;
        }

        // After a black hole lets go, the probe keeps the speed it was flung with (no sudden braking). The Sun
        // pulls on it harder from then on, so its path curves back smoothly, and only the speed beyond what the
        // Sun can hold onto is bled off, slowly.
        if (probe.touched && !holeOn) {
          const rr = Math.hypot(probe.x, probe.z);
          const speed = Math.hypot(probe.vx, probe.vz);
          const vhold = Math.sqrt((2 * SUN_GM * RELEASED_PULL) / (rr + 0.2));
          if (speed > vhold) {
            const k = 1 - (1 - vhold / speed) * (1 - Math.exp(-0.35 * dt));
            probe.vx *= k;
            probe.vz *= k;
          }
          probe.age = Math.min(probe.age, PROBE_LIFE * 0.6);
        }

        const r = Math.hypot(probe.x, probe.z);
        if (r < SUN_BURN_RADIUS && settings.toys) {
          probe.burning = true;
          probe.alive = false;
          tmp.set(probe.x, 0, probe.z).applyQuaternion(SYSTEM_QUAT);
          toyField.api.sparks(tmp, 22, 1.6, 'burst');
          hud.unlock('icarus');
        } else if (r < SUN_BURN_RADIUS || r > 70 || probe.age > PROBE_LIFE) {
          probe.alive = false;
        }

        probe.trailTimer += dt;
        if (probe.trailTimer > 0.055) {
          probe.trailTimer = 0;
          probe.trail.push(probe.x, probe.z);
          if (probe.trail.length > TRAIL_POINTS * 2) probe.trail.splice(0, 2);
        }
        headBrightness = clamp01((PROBE_LIFE - probe.age) / 4);
      } else if (probe.trail.length) {
        // Let the trail of a finished probe fade out.
        probe.trailTimer += dt;
        if (probe.trailTimer > 0.055) {
          probe.trailTimer = 0;
          probe.trail.splice(0, 2);
        }
      }

      // ---- write this slot's buffers -------------------------------------------------------
      const points = probe.trail.length / 2;
      for (let i = 0; i < TRAIL_POINTS - 1; i++) {
        const vi = (s * stride + i * 2);
        if (i < points - 1) {
          const t0 = i / (TRAIL_POINTS - 1);
          const t1 = (i + 1) / (TRAIL_POINTS - 1);
          trailPos.setXYZ(vi, probe.trail[i * 2], 0, probe.trail[i * 2 + 1]);
          trailPos.setXYZ(vi + 1, probe.trail[i * 2 + 2], 0, probe.trail[i * 2 + 3]);
          const b0 = 0.8 * t0;
          const b1 = 0.8 * t1;
          trailCol.setXYZ(vi, b0, b0 * 0.93, b0 * 0.8);
          trailCol.setXYZ(vi + 1, b1, b1 * 0.93, b1 * 0.8);
        } else {
          trailPos.setXYZ(vi, 0, 0, 0);
          trailPos.setXYZ(vi + 1, 0, 0, 0);
          trailCol.setXYZ(vi, 0, 0, 0);
          trailCol.setXYZ(vi + 1, 0, 0, 0);
        }
      }
      headPos.setXYZ(s, probe.x, 0, probe.z);
      headCol.setXYZ(s, headBrightness, headBrightness * 0.95, headBrightness * 0.85);
    }
    trailPos.needsUpdate = true;
    trailCol.needsUpdate = true;
    headPos.needsUpdate = true;
    headCol.needsUpdate = true;
  });

  return (
    <>
      <lineSegments geometry={sim.trailGeometry} frustumCulled={false}>
        <lineBasicMaterial vertexColors transparent blending={THREE.AdditiveBlending} depthWrite={false} fog={false} />
      </lineSegments>
      <points geometry={sim.headGeometry} frustumCulled={false}>
        <pointsMaterial
          vertexColors
          map={sprite}
          size={11}
          sizeAttenuation={false}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
        />
      </points>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Sparks (flare plumes, probe burn-up) and the Sun flash                    */
/* -------------------------------------------------------------------------- */

const SPARK_COUNT = 600;
const FLARE_GM = 2.6;

function SparkLayer() {
  const sprite = getSprite();
  const flashRef = useRef<THREE.Sprite>(null);

  const pool = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(SPARK_COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(SPARK_COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage),
    );
    return {
      geometry,
      pos: new Float32Array(SPARK_COUNT * 3),
      vel: new Float32Array(SPARK_COUNT * 3),
      life: new Float32Array(SPARK_COUNT),
      maxLife: new Float32Array(SPARK_COUNT),
      gravity: new Uint8Array(SPARK_COUNT),
      head: 0,
      flash: 0,
      flashPos: new THREE.Vector3(),
    };
  }, []);

  useEffect(() => () => pool.geometry.dispose(), [pool]);

  useEffect(() => {
    const emit = (origin: THREE.Vector3, count: number, speed: number, kind: SparkKind, normal?: THREE.Vector3) => {
      for (let n = 0; n < count; n++) {
        const i = pool.head;
        pool.head = (i + 1) % SPARK_COUNT;
        let vx: number;
        let vy: number;
        let vz: number;
        if (kind === 'flare' && normal) {
          const out = speed * (0.55 + rand() * 0.9);
          vx = normal.x * out + (rand() - 0.5) * 0.7;
          vy = normal.y * out + (rand() - 0.5) * 0.7;
          vz = normal.z * out + (rand() - 0.5) * 0.7;
          pool.life[i] = pool.maxLife[i] = 2.2 + rand() * 1.2;
          pool.gravity[i] = 1;
          pool.pos[i * 3] = origin.x + (rand() - 0.5) * 0.25;
          pool.pos[i * 3 + 1] = origin.y + (rand() - 0.5) * 0.25;
          pool.pos[i * 3 + 2] = origin.z + (rand() - 0.5) * 0.25;
        } else {
          const u = rand() * 2 - 1;
          const phi = rand() * Math.PI * 2;
          const s = Math.sqrt(1 - u * u);
          const v = speed * (0.4 + rand() * 0.8);
          vx = s * Math.cos(phi) * v;
          vy = u * v;
          vz = s * Math.sin(phi) * v;
          pool.life[i] = pool.maxLife[i] = 0.5 + rand() * 0.5;
          pool.gravity[i] = 0;
          pool.pos[i * 3] = origin.x;
          pool.pos[i * 3 + 1] = origin.y;
          pool.pos[i * 3 + 2] = origin.z;
        }
        pool.vel[i * 3] = vx;
        pool.vel[i * 3 + 1] = vy;
        pool.vel[i * 3 + 2] = vz;
      }
    };

    toyField.api.sparks = emit;
    toyField.api.flare = (surfacePoint) => {
      const normal = surfacePoint.clone().normalize();
      const origin = normal.clone().multiplyScalar(SUN_RADIUS * 1.02);
      emit(origin, 36, 1.3, 'flare', normal);
      flareListeners.forEach((listener) => listener(normal));
      // Flashes stack up while the Sun is being spammed, instead of restarting.
      pool.flash = Math.min(1.2, pool.flash + 0.7);
      pool.flashPos.copy(origin);
      // Every click launches its own shock front. A front that is already travelling is never reset:
      // if every slot is busy the click still flares, it just doesn't add another wave.
      // Fronts are also kept apart, so rapid clicking makes a train of distinct waves rather than one solid blur.
      const crowded = toyField.shocks.some((s) => s.active && s.radius < SUN_RADIUS + 3.2);
      const shock = crowded ? undefined : toyField.shocks.find((s) => !s.active);
      if (shock) {
        shock.active = true;
        shock.radius = SUN_RADIUS;
        shock.prev = SUN_RADIUS;
        shock.alpha = 1;
      }
      hud.unlock('flare');
    };
    return () => {
      toyField.api.sparks = () => { };
      toyField.api.flare = () => { };
    };
  }, [pool]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_DT);
    const position = pool.geometry.getAttribute('position') as THREE.BufferAttribute;
    const color = pool.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < SPARK_COUNT; i++) {
      if (pool.life[i] <= 0) {
        color.setXYZ(i, 0, 0, 0);
        continue;
      }
      pool.life[i] -= dt;
      const x = pool.pos[i * 3];
      const y = pool.pos[i * 3 + 1];
      const z = pool.pos[i * 3 + 2];
      if (pool.gravity[i]) {
        const r2 = x * x + y * y + z * z;
        if (r2 < SUN_RADIUS * SUN_RADIUS * 0.9) {
          pool.life[i] = 0;
          continue;
        }
        const inv = 1 / Math.sqrt(r2);
        const a = FLARE_GM / r2;
        pool.vel[i * 3] -= x * inv * a * dt;
        pool.vel[i * 3 + 1] -= y * inv * a * dt;
        pool.vel[i * 3 + 2] -= z * inv * a * dt;
      } else {
        const drag = Math.exp(-dt * 2.2);
        pool.vel[i * 3] *= drag;
        pool.vel[i * 3 + 1] *= drag;
        pool.vel[i * 3 + 2] *= drag;
      }
      pool.pos[i * 3] += pool.vel[i * 3] * dt;
      pool.pos[i * 3 + 1] += pool.vel[i * 3 + 1] * dt;
      pool.pos[i * 3 + 2] += pool.vel[i * 3 + 2] * dt;
      const l = clamp01(pool.life[i] / pool.maxLife[i]);
      position.setXYZ(i, pool.pos[i * 3], pool.pos[i * 3 + 1], pool.pos[i * 3 + 2]);
      color.setXYZ(i, l, l * 0.82, l * 0.58);
    }
    position.needsUpdate = true;
    color.needsUpdate = true;

    const flash = flashRef.current;
    if (flash) {
      pool.flash = Math.max(0, pool.flash - dt * 1.8);
      flash.visible = pool.flash > 0;
      if (flash.visible) {
        flash.position.copy(pool.flashPos);
        flash.scale.setScalar(8 - 4 * Math.min(pool.flash, 1));
        (flash.material as THREE.SpriteMaterial).opacity = Math.min(pool.flash, 1) * Math.min(pool.flash, 1) * 0.55;
      }
    }
  });

  return (
    <>
      <points geometry={pool.geometry} frustumCulled={false}>
        <pointsMaterial
          vertexColors
          map={sprite}
          size={7}
          sizeAttenuation={false}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
        />
      </points>
      <sprite ref={flashRef} visible={false}>
        <spriteMaterial
          map={sprite}
          color="#ffe2b8"
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
        />
      </sprite>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Flare prominences: magnetic loops arching off the Sun, plus an ejected plasma cloud */
/* -------------------------------------------------------------------------- */

const flareListeners = new Set<(normal: THREE.Vector3) => void>();

const LOOP_COUNT = 96;
const LOOPS_PER_FLARE = 4;
const LOOP_POINTS = 34;
const LOOP_LIFE = 3;
const CME_COUNT = 360;
const CME_PER_FLARE = 24;

interface FlareLoop {
  active: boolean;
  age: number;
  delay: number;
  omega: number;
  height: number;
  seed: number;
  a: THREE.Vector3;
  b: THREE.Vector3;
}

const smooth01 = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

function FlareLoops() {
  const sprite = getSprite();

  const gfx = useMemo(() => {
    const loops: FlareLoop[] = Array.from({ length: LOOP_COUNT }, () => ({
      active: false,
      age: 0,
      delay: 0,
      omega: 1,
      height: 1,
      seed: 0,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
    }));
    const mk = (count: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
      return g;
    };
    return {
      loops,
      lineGeometry: mk(LOOP_COUNT * (LOOP_POINTS - 1) * 2),
      pointGeometry: mk(LOOP_COUNT * LOOP_POINTS),
      cmeGeometry: mk(CME_COUNT),
      cmePos: new Float32Array(CME_COUNT * 3),
      cmeVel: new Float32Array(CME_COUNT * 3),
      cmeLife: new Float32Array(CME_COUNT),
      loopHead: 0,
      cmeHead: 0,
      p: new THREE.Vector3(),
      axis: new THREE.Vector3(),
      tmp: new THREE.Vector3(),
    };
  }, []);

  useEffect(
    () => () => {
      gfx.lineGeometry.dispose();
      gfx.pointGeometry.dispose();
      gfx.cmeGeometry.dispose();
    },
    [gfx],
  );

  useEffect(() => {
    const onFlare = (normal: THREE.Vector3) => {
      const { loops, axis, tmp } = gfx;
      // New loops take the next free slots, so earlier flares keep playing while you keep clicking.
      for (let n = 0; n < LOOPS_PER_FLARE; n++) {
        let loop: FlareLoop | undefined;
        for (let k = 0; k < LOOP_COUNT && !loop; k++) {
          const candidate = loops[(gfx.loopHead + k) % LOOP_COUNT];
          if (!candidate.active) {
            loop = candidate;
            gfx.loopHead = (gfx.loopHead + k + 1) % LOOP_COUNT;
          }
        }
        if (!loop) break; // everything is already erupting
        loop.a
          .set(normal.x + (rand() - 0.5) * 0.7, normal.y + (rand() - 0.5) * 0.7, normal.z + (rand() - 0.5) * 0.7)
          .normalize();
        axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(loop.a).normalize();
        const angle = 0.3 + rand() * 0.5;
        loop.b.copy(loop.a).applyAxisAngle(axis, angle);
        loop.omega = angle;
        loop.height = 0.45 + rand() * 0.95;
        loop.delay = rand() * 0.4;
        loop.age = 0;
        loop.seed = rand() * 10;
        loop.active = true;
      }
      // Coronal mass ejection: a loose cloud thrown out along the flare's direction.
      for (let n = 0; n < CME_PER_FLARE; n++) {
        let i = -1;
        for (let k = 0; k < CME_COUNT && i < 0; k++) {
          const candidate = (gfx.cmeHead + k) % CME_COUNT;
          if (gfx.cmeLife[candidate] <= 0) {
            i = candidate;
            gfx.cmeHead = (candidate + 1) % CME_COUNT;
          }
        }
        if (i < 0) break;
        tmp.set(normal.x + (rand() - 0.5) * 0.9, normal.y + (rand() - 0.5) * 0.9, normal.z + (rand() - 0.5) * 0.9).normalize();
        const speed = 1.4 + rand() * 2.2;
        gfx.cmePos[i * 3] = tmp.x * SUN_RADIUS * 1.08;
        gfx.cmePos[i * 3 + 1] = tmp.y * SUN_RADIUS * 1.08;
        gfx.cmePos[i * 3 + 2] = tmp.z * SUN_RADIUS * 1.08;
        gfx.cmeVel[i * 3] = tmp.x * speed;
        gfx.cmeVel[i * 3 + 1] = tmp.y * speed;
        gfx.cmeVel[i * 3 + 2] = tmp.z * speed;
        gfx.cmeLife[i] = 1;
      }
    };
    flareListeners.add(onFlare);
    return () => {
      flareListeners.delete(onFlare);
    };
  }, [gfx]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_DT);
    const { loops, p } = gfx;
    const linePos = gfx.lineGeometry.getAttribute('position') as THREE.BufferAttribute;
    const lineCol = gfx.lineGeometry.getAttribute('color') as THREE.BufferAttribute;
    const pointPos = gfx.pointGeometry.getAttribute('position') as THREE.BufferAttribute;
    const pointCol = gfx.pointGeometry.getAttribute('color') as THREE.BufferAttribute;

    for (let l = 0; l < LOOP_COUNT; l++) {
      const loop = loops[l];
      let brightness = 0;
      let lift = 0;
      let local = 0;
      if (loop.active) {
        loop.age += dt;
        local = loop.age - loop.delay;
        if (local > LOOP_LIFE) loop.active = false;
        else if (local > 0) {
          const rise = 1 - Math.pow(1 - clamp01(local / 0.8), 3);
          const fade = smooth01((local - 1.3) / (LOOP_LIFE - 1.3));
          brightness = rise * (1 - fade);
          lift = rise * (1 - fade * 0.75);
        }
      }
      const sinOmega = Math.sin(loop.omega);
      for (let i = 0; i < LOOP_POINTS; i++) {
        const t = i / (LOOP_POINTS - 1);
        const arc = Math.sin(Math.PI * t);
        // Spherical interpolation between the two footpoints, lifted into an arch with a little writhe.
        p.copy(loop.a)
          .multiplyScalar(Math.sin((1 - t) * loop.omega) / sinOmega)
          .addScaledVector(loop.b, Math.sin(t * loop.omega) / sinOmega)
          .normalize();
        const radius =
          SUN_RADIUS * 1.0 +
          lift * loop.height * Math.pow(arc, 0.75) +
          0.05 * Math.sin(t * 13 + local * 5 + loop.seed) * arc * lift;
        p.multiplyScalar(radius);

        const flicker = 0.72 + 0.28 * Math.sin(local * 17 + i * 0.8 + loop.seed);
        const k = brightness * flicker;
        // White-hot at the footpoints, deepening to orange at the apex.
        const r = k;
        const g = k * (0.93 - 0.42 * arc);
        const b = k * (0.78 - 0.58 * arc);
        const vi = l * LOOP_POINTS + i;
        pointPos.setXYZ(vi, p.x, p.y, p.z);
        const foot = 1 + 0.9 * Math.pow(1 - arc, 3);
        pointCol.setXYZ(vi, r * 0.4 * foot, g * 0.4 * foot, b * 0.4 * foot);

        const li = (l * (LOOP_POINTS - 1) + i) * 2;
        if (i < LOOP_POINTS - 1) {
          linePos.setXYZ(li, p.x, p.y, p.z);
          lineCol.setXYZ(li, r, g, b);
        }
        if (i > 0) {
          const prev = (l * (LOOP_POINTS - 1) + i - 1) * 2 + 1;
          linePos.setXYZ(prev, p.x, p.y, p.z);
          lineCol.setXYZ(prev, r, g, b);
        }
      }
    }
    linePos.needsUpdate = true;
    lineCol.needsUpdate = true;
    pointPos.needsUpdate = true;
    pointCol.needsUpdate = true;

    const cmePos = gfx.cmeGeometry.getAttribute('position') as THREE.BufferAttribute;
    const cmeCol = gfx.cmeGeometry.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < CME_COUNT; i++) {
      if (gfx.cmeLife[i] <= 0) {
        cmeCol.setXYZ(i, 0, 0, 0);
        continue;
      }
      gfx.cmeLife[i] = Math.max(0, gfx.cmeLife[i] - dt * 0.3);
      const drag = Math.exp(-dt * 0.7);
      for (let c = 0; c < 3; c++) {
        gfx.cmeVel[i * 3 + c] *= drag;
        gfx.cmePos[i * 3 + c] += gfx.cmeVel[i * 3 + c] * dt;
      }
      const f = gfx.cmeLife[i];
      const k = f * f * 0.2;
      cmePos.setXYZ(i, gfx.cmePos[i * 3], gfx.cmePos[i * 3 + 1], gfx.cmePos[i * 3 + 2]);
      cmeCol.setXYZ(i, k, k * 0.5, k * 0.2);
    }
    cmePos.needsUpdate = true;
    cmeCol.needsUpdate = true;
  });

  return (
    <>
      <lineSegments geometry={gfx.lineGeometry} frustumCulled={false}>
        <lineBasicMaterial vertexColors transparent blending={THREE.AdditiveBlending} depthWrite={false} fog={false} />
      </lineSegments>
      <points geometry={gfx.pointGeometry} frustumCulled={false}>
        <pointsMaterial
          vertexColors
          map={sprite}
          size={15}
          sizeAttenuation={false}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
        />
      </points>
      <points geometry={gfx.cmeGeometry} frustumCulled={false}>
        <pointsMaterial
          vertexColors
          map={sprite}
          size={46}
          sizeAttenuation={false}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          fog={false}
        />
      </points>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Shockwave ring                                                            */
/* -------------------------------------------------------------------------- */

const SHOCK_SPEED = 7.5;
const SHOCK_MAX = 34;
const SHOCK_PLANE = 80;

const SHOCK_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHOCK_FRAGMENT = /* glsl */ `
  uniform vec2 uShock[${MAX_SHOCKS}]; // x = radius, y = alpha
  uniform float uSize;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    vec2 c = (vUv - 0.5) * uSize;
    float d = length(c);
    float ang = atan(c.y, c.x);
    float total = 0.0;
    float hot = 0.0;

    for (int i = 0; i < ${MAX_SHOCKS}; i++) {
      float radius = uShock[i].x;
      float alpha = uShock[i].y;
      if (alpha <= 0.0) continue;
      float width = 1.2 + radius * 0.08;
      float x = (d - radius) / width;
      // A soft, uneven band of heated plasma rather than a hard ring, trailing a faint wake.
      float lobes = 0.45 + 1.0 * noise(vec2(ang * 3.0 + 2.0 + float(i) * 7.0, radius * 0.22));
      float fine = 0.75 + 0.25 * noise(vec2(ang * 14.0 + float(i) * 3.0, d * 0.9));
      float front = exp(-x * x * 1.3);
      float wake = exp(-pow((x + 2.1) / 1.5, 2.0));
      total += (front * 0.22 + wake * 0.06) * lobes * fine * alpha;
      hot = max(hot, front * alpha);
    }

    float a = min(total, 0.45);
    if (a < 0.003) discard;
    vec3 col = mix(vec3(1.0, 0.52, 0.24), vec3(1.0, 0.9, 0.74), hot);
    gl_FragColor = vec4(col, a);
  }
`;

function Shockwave() {
  const meshRef = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uShock: { value: Array.from({ length: MAX_SHOCKS }, () => new THREE.Vector2(0, 0)) },
          uSize: { value: SHOCK_PLANE },
        },
        vertexShader: SHOCK_VERTEX,
        fragmentShader: SHOCK_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_DT);
    let any = false;
    const uniform = material.uniforms.uShock.value as THREE.Vector2[];
    for (let i = 0; i < MAX_SHOCKS; i++) {
      const shock = toyField.shocks[i];
      if (shock.active) {
        shock.prev = shock.radius;
        shock.radius += SHOCK_SPEED * dt;
        shock.alpha = shock.radius < 22 ? 1 : clamp01(1 - (shock.radius - 22) / (SHOCK_MAX - 22));
        if (shock.radius >= SHOCK_MAX) {
          shock.active = false;
          shock.alpha = 0;
        }
        any = true;
      }
      uniform[i].set(shock.radius, shock.active ? shock.alpha : 0);
    }
    const mesh = meshRef.current;
    if (!mesh) return;
    // Heavy visual only in High FX; the physical nudge still happens either way.
    mesh.visible = any && hud.get().settings.fx === 'high';
  });

  return (
    <mesh ref={meshRef} rotation={[-Math.PI / 2, 0, 0]} material={material} visible={false} frustumCulled={false}>
      <planeGeometry args={[SHOCK_PLANE, SHOCK_PLANE]} />
    </mesh>
  );
}

/* -------------------------------------------------------------------------- */
/*  Pointer input                                                             */
/* -------------------------------------------------------------------------- */

const CLICK_SLOP_PX = 5;

function ToyInput() {
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    const el = gl.domElement;
    const previousTouchAction = el.style.touchAction;
    el.style.touchAction = 'none';

    type Gesture = {
      id: number;
      action: 'draw' | 'gravity';
      secondary: boolean;
      sx: number;
      sy: number;
      active: boolean;
    };
    let gesture: Gesture | null = null;
    let down = { x: 0, y: 0 };

    const ndcOf = (event: PointerEvent | MouseEvent) => {
      const rect = el.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
        y: -(((event.clientY - rect.top) / rect.height) * 2 - 1),
      };
    };

    const update = (event: PointerEvent) => {
      if (!gesture) return;
      const { x, y } = ndcOf(event);
      const target = gesture.action === 'draw' ? toyField.draw : toyField.holeInput;
      target.x = x;
      target.y = y;
    };

    const begin = (event: PointerEvent) => {
      if (!gesture) return;
      const settings = hud.get().settings;
      if (gesture.action === 'draw') {
        if (!settings.drawing) return;
        toyField.draw.active = true;
      } else {
        if (!settings.gravity) return;
        toyField.holeInput.active = true;
      }
      gesture.active = true;
      try {
        el.setPointerCapture(gesture.id);
      } catch {
        /* the pointer may already be gone */
      }
      update(event);
    };

    const end = () => {
      toyField.draw.active = false;
      toyField.holeInput.active = false;
      gesture = null;
    };

    const onDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 2) return;
      if (gesture) return;
      const secondary = event.button === 2;
      gesture = {
        id: event.pointerId,
        // Right button is always the gravity well; the primary button follows the DRAW | GRAVITY toggle.
        action: secondary ? 'gravity' : hud.get().mode,
        secondary,
        sx: event.clientX,
        sy: event.clientY,
        active: false,
      };
      down = { x: event.clientX, y: event.clientY };
      if (secondary) begin(event);
    };

    const onMove = (event: PointerEvent) => {
      if (!gesture || event.pointerId !== gesture.id) return;
      if (!gesture.active) {
        // A primary press becomes a drag only after it travels, so quick clicks stay clicks.
        if (!gesture.secondary && Math.hypot(event.clientX - gesture.sx, event.clientY - gesture.sy) > CLICK_SLOP_PX) {
          begin(event);
        }
      } else {
        update(event);
      }
    };

    const onUp = (event: PointerEvent) => {
      if (gesture && event.pointerId === gesture.id) end();
    };

    const onContextMenu = (event: Event) => event.preventDefault();
    // Dragging across the scene must not select the page text underneath.
    const onMouseDown = (event: MouseEvent) => event.preventDefault();

    // Window + bubble phase: R3F's own onClick handlers (planets, moons, Sun) run first and flag the click.
    const onClick = (event: MouseEvent) => {
      const consumed = toyField.clickConsumed;
      toyField.clickConsumed = false;
      if (event.target !== el || consumed || event.button !== 0) return;
      if (!hud.get().settings.toys) return;
      if (Math.hypot(event.clientX - down.x, event.clientY - down.y) >= CLICK_SLOP_PX) return;
      const { x, y } = ndcOf(event);
      toyField.api.launchProbe(x, y);
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('contextmenu', onContextMenu);
    el.addEventListener('mousedown', onMouseDown);
    window.addEventListener('click', onClick);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('contextmenu', onContextMenu);
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('click', onClick);
      el.style.touchAction = previousTouchAction;
      end();
    };
  }, [gl]);

  return null;
}

/* -------------------------------------------------------------------------- */
/*  Public component                                                          */
/* -------------------------------------------------------------------------- */

export default function SpaceToys({
  starsRef,
  paused,
}: {
  starsRef: RefObject<StarData | null>;
  /** PAUSE FX: freezes ambient motion (dust drift). */
  paused: boolean;
}) {
  return (
    <>
      <ToyInput />
      <SparkLayer />
      <FlareLoops />
      <Constellation starsRef={starsRef} />
      {/* Everything below lives in the orbital plane's frame, so the Sun is the origin. */}
      <group rotation={SYSTEM_TILT}>
        <SpaceDust paused={paused} />
        <GravityWell />
        <Probes />
        <Shockwave />
      </group>
    </>
  );
}
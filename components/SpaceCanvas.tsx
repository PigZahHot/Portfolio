'use client';

import { Component, useEffect, useMemo, useRef, useState } from 'react';
import type { ErrorInfo, ReactNode, RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';

import {
  celestialNodes,
  nodesById,
  orbitLocalPosition,
  orbitPosition,
} from '@/data/portfolioData';
import type { CelestialNode, SectionId } from '@/types/portfolio';

/* -------------------------------------------------------------------------- */
/*  Types & helpers                                                           */
/* -------------------------------------------------------------------------- */

interface PointerState {
  /** Normalised device coordinates, -1..1 (y up). */
  x: number;
  y: number;
  /** False until the pointer has moved at least once. */
  active: boolean;
}

export interface SpaceCanvasProps {
  activeSection: SectionId;
  /** Freezes orbital motion, twinkling, parallax and the cursor wake. */
  paused: boolean;
  /** Shared simulation clock (seconds). Written here, read by the telemetry panel. */
  clockRef: RefObject<number>;
  pointerRef?: RefObject<PointerState>;
}

interface PointerProps {
  pointerRef: RefObject<PointerState>;
}

/** Small deterministic PRNG so the starfield & debris are identical on every load. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "#RRGGBB" -> [r, g, b] in 0..1 (plain sRGB, used directly by custom shaders). */
function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const MAX_DT = 0.05;

/* -------------------------------------------------------------------------- */
/*  Simulation clock                                                          */
/* -------------------------------------------------------------------------- */

function SimClock({
  paused,
  clockRef,
}: {
  paused: boolean;
  clockRef: RefObject<number>;
}) {
  useFrame((_, delta) => {
    if (!paused) clockRef.current += Math.min(delta, MAX_DT);
  });
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Procedural Radial-Gradient Nebula Planes & Starfield                      */
/* -------------------------------------------------------------------------- */

const NEBULA_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const NEBULA_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - vec2(0.5)) * 2.0;
    float alpha = smoothstep(1.0, 0.0, d) * uOpacity;
    if (alpha <= 0.001) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function DeepNebulae() {
  const nebulae = useMemo(() => {
    return [
      { pos: [-18, 6, -35], scale: [48, 48, 1], color: hexToRgb('#0e7490'), opacity: 0.06 },
      { pos: [22, -10, -42], scale: [55, 55, 1], color: hexToRgb('#1e293b'), opacity: 0.07 },
      { pos: [-5, -16, -30], scale: [40, 40, 1], color: hexToRgb('#0891b2'), opacity: 0.05 },
      { pos: [12, 18, -45], scale: [50, 50, 1], color: hexToRgb('#312e81'), opacity: 0.06 },
    ];
  }, []);

  return (
    <group>
      {nebulae.map((neb, idx) => (
        <mesh key={idx} position={neb.pos as [number, number, number]}>
          <planeGeometry args={[neb.scale[0], neb.scale[1]]} />
          <shaderMaterial
            vertexShader={NEBULA_VERTEX}
            fragmentShader={NEBULA_FRAGMENT}
            uniforms={{
              uColor: { value: new THREE.Vector3(...neb.color) },
              uOpacity: { value: neb.opacity },
            }}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      ))}
    </group>
  );
}

const STAR_COUNT = 2800;

const STAR_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aSize;
  attribute float aPhase;
  attribute float aTwinkle;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float twinkle = 0.65 + 0.35 * sin(uTime * aTwinkle + aPhase);
    vColor = aColor;
    vAlpha = twinkle;
    gl_PointSize = aSize * uPixelRatio * (0.8 + 0.2 * twinkle);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float a = smoothstep(0.5, 0.0, d) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

function Starfield({ paused }: { paused: boolean }) {
  const groupRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);

  const { geometry, material } = useMemo(() => {
    const rand = mulberry32(20260101);
    const positions = new Float32Array(STAR_COUNT * 3);
    const colors = new Float32Array(STAR_COUNT * 3);
    const sizes = new Float32Array(STAR_COUNT);
    const phases = new Float32Array(STAR_COUNT);
    const twinkles = new Float32Array(STAR_COUNT);

    const palette = [
      hexToRgb('#E0F2FE'),
      hexToRgb('#67E8F9'),
      hexToRgb('#A5B4FC'),
      hexToRgb('#0891B2'),
    ];

    for (let i = 0; i < STAR_COUNT; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const r = 45 + rand() * 75;
      positions[i * 3] = s * Math.cos(phi) * r;
      positions[i * 3 + 1] = u * r;
      positions[i * 3 + 2] = s * Math.sin(phi) * r;

      const pick = rand();
      const c =
        pick < 0.55 ? palette[0] : pick < 0.8 ? palette[1] : pick < 0.95 ? palette[2] : palette[3];
      const brightness = 0.4 + rand() * 0.6;
      colors[i * 3] = c[0] * brightness;
      colors[i * 3 + 1] = c[1] * brightness;
      colors[i * 3 + 2] = c[2] * brightness;

      sizes[i] = 1.2 + Math.pow(rand(), 3) * 2.8;
      phases[i] = rand() * Math.PI * 2;
      twinkles[i] = 0.5 + rand() * 1.8;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aTwinkle', new THREE.BufferAttribute(twinkles, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 } },
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return { geometry, material };
  }, []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, MAX_DT);
    if (!paused) {
      timeRef.current += dt;
      const group = groupRef.current;
      if (group) {
        group.rotation.y += dt * 0.008;
        group.rotation.x += dt * 0.0015;
      }
    }
    material.uniforms.uTime.value = timeRef.current;
    material.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
  });

  return (
    <group ref={groupRef}>
      <points geometry={geometry} material={material} frustumCulled={false} />
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Asteroid / Rock / Ice Debris Belt Component                               */
/* -------------------------------------------------------------------------- */

interface DebrisBeltProps {
  count: number;
  innerRadius: number;
  outerRadius: number;
  color?: string;
  seed: number;
  speed: number;
  paused: boolean;
}

function DebrisBelt({
  count,
  innerRadius,
  outerRadius,
  color = '#a5f3fc',
  seed,
  speed,
  paused,
}: DebrisBeltProps) {
  const pointsRef = useRef<THREE.Points>(null);

  const { geometry, material } = useMemo(() => {
    const rand = mulberry32(seed);
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const radius = innerRadius + rand() * (outerRadius - innerRadius);
      const theta = rand() * Math.PI * 2;
      const y = (rand() - 0.5) * (outerRadius - innerRadius) * 0.25;

      positions[i * 3] = radius * Math.cos(theta);
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = radius * Math.sin(theta);
      sizes[i] = 1.0 + rand() * 2.2;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

    const mat = new THREE.PointsMaterial({
      color: new THREE.Color(color),
      size: 0.06,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    return { geometry: geom, material: mat };
  }, [count, innerRadius, outerRadius, color, seed]);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((_, delta) => {
    if (!paused && pointsRef.current) {
      const dt = Math.min(delta, MAX_DT);
      pointsRef.current.rotation.y += dt * speed;
    }
  });

  return <points ref={pointsRef} geometry={geometry} material={material} />;
}

/* -------------------------------------------------------------------------- */
/*  Central core (Central Star / Aerospace Core)                              */
/* -------------------------------------------------------------------------- */

function CentralCore({ paused }: { paused: boolean }) {
  const outerRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (paused) return;
    const dt = Math.min(delta, MAX_DT);
    if (outerRef.current) {
      outerRef.current.rotation.y += dt * 0.25;
      outerRef.current.rotation.x += dt * 0.12;
    }
    if (innerRef.current) {
      innerRef.current.rotation.y -= dt * 0.4;
      innerRef.current.rotation.z += dt * 0.2;
    }
      if (ringRef.current) {
        ringRef.current.rotation.z += dt * 0.18;
        ringRef.current.rotation.x += dt * 0.08;
      }
    });

  return (
    <group>
      {/* Central Star: Solid core with rim/key lights + wireframe HUD armature */}
      <mesh ref={innerRef}>
        <sphereGeometry args={[0.9, 48, 48]} />
        <meshStandardMaterial
          color="#0f172a"
          roughness={0.85}
          metalness={0.2}
          emissive="#0891b2"
          emissiveIntensity={0.25}
        />
      </mesh>
      <mesh ref={outerRef}>
        <icosahedronGeometry args={[1.35, 1]} />
        <meshBasicMaterial color="#0891B2" wireframe transparent opacity={0.45} />
      </mesh>

        {/* Halo concentric ring */}
        <mesh ref={ringRef} rotation={[Math.PI / 2.8, 0.1, 0]}>
          <ringGeometry args={[1.65, 1.78, 64]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.35} side={THREE.DoubleSide} />
        </mesh>

        {/* Orbiting rock/ice debris halo */}
        <DebrisBelt
          count={120}
          innerRadius={2.0}
          outerRadius={2.7}
          color="#67e8f9"
          seed={4201}
          speed={0.22}
          paused={paused}
        />
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Orbital rings & nodes                                                     */
/* -------------------------------------------------------------------------- */

interface OrbitNodeProps {
  node: CelestialNode;
  active: boolean;
  paused: boolean;
  clockRef: RefObject<number>;
  seed: number;
}

const RING_SEGMENTS = 160;

  function OrbitNode({ node, active, paused, clockRef, seed }: OrbitNodeProps) {
    const bodyRef = useRef<THREE.Group>(null);
    const planetMeshRef = useRef<THREE.Mesh>(null);
    const planetRingRef = useRef<THREE.Mesh>(null);
    const haloLineRef = useRef<THREE.LineLoop>(null);
    const ringMaterialRef = useRef<THREE.LineBasicMaterial>(null);

    const ringGeometry = useMemo(() => {
      const a = node.orbitRadius;
      const b = a * node.minorRatio;
      const points: THREE.Vector3[] = [];
      for (let i = 0; i < RING_SEGMENTS; i++) {
        const theta = (i / RING_SEGMENTS) * Math.PI * 2;
        points.push(new THREE.Vector3(a * Math.cos(theta), 0, b * Math.sin(theta)));
      }
      return new THREE.BufferGeometry().setFromPoints(points);
    }, [node]);

    const haloGeometry = useMemo(() => {
      const points: THREE.Vector3[] = [];
      const r = node.size * 1.55;
      for (let i = 0; i <= 64; i++) {
        const theta = (i / 64) * Math.PI * 2;
        points.push(new THREE.Vector3(r * Math.cos(theta), 0, r * Math.sin(theta)));
      }
      return new THREE.BufferGeometry().setFromPoints(points);
    }, [node.size]);

    useEffect(
      () => () => {
        ringGeometry.dispose();
        haloGeometry.dispose();
      },
      [ringGeometry, haloGeometry],
    );

    const initialPosition = orbitLocalPosition(node, 0);

    useFrame((_, delta) => {
      const dt = Math.min(delta, MAX_DT);

      const body = bodyRef.current;
      if (body) {
        const [x, y, z] = orbitLocalPosition(node, clockRef.current);
        body.position.set(x, y, z);
        body.scale.setScalar(THREE.MathUtils.damp(body.scale.x, active ? 1.45 : 1, 5, dt));
      }

        const planet = planetMeshRef.current;
        if (planet && !paused) {
          planet.rotation.y += dt * 0.45;
          planet.rotation.x += dt * 0.15;
        }

        const planetRing = planetRingRef.current;
        if (planetRing && !paused) {
          planetRing.rotation.z += dt * 0.3;
        }

        const haloLine = haloLineRef.current;
        if (haloLine && !paused) {
          haloLine.rotation.y += dt * 0.2;
        }

        const ring = ringMaterialRef.current;
        if (ring) {
          ring.opacity = THREE.MathUtils.damp(ring.opacity, active ? 0.75 : 0.2, 4, dt);
        }
      });

    return (
      <group rotation={[node.inclination, 0, 0]}>
        {/* Global elliptical orbit path */}
        <lineLoop geometry={ringGeometry}>
          <lineBasicMaterial ref={ringMaterialRef} color={node.color} transparent opacity={0.2} />
        </lineLoop>

        {/* Planet node body */}
        <group ref={bodyRef} position={initialPosition}>
            {/* Solid rim-lit sphere planet */}
            <mesh ref={planetMeshRef}>
              <sphereGeometry args={[node.size, 48, 48]} />
              <meshStandardMaterial
                color="#0f172a"
                roughness={0.85}
                metalness={0.2}
                emissive={node.color}
                emissiveIntensity={active ? 0.22 : 0.08}
              />
            </mesh>

            {/* Inner subtle core glow */}
            <mesh>
              <sphereGeometry args={[node.size * 0.28, 24, 24]} />
              <meshBasicMaterial color={node.color} transparent opacity={0.8} />
            </mesh>

            {/* Concentric planetary RingGeometry */}
            <mesh
              ref={planetRingRef}
              rotation={[Math.PI / 3.2, 0.2, 0]}
            >
              <ringGeometry args={[node.size * 1.35, node.size * 1.55, 48]} />
              <meshBasicMaterial
                color={node.color}
                transparent
                opacity={active ? 0.45 : 0.25}
                side={THREE.DoubleSide}
              />
            </mesh>

            {/* Concentric LineLoop halo */}
            <lineLoop ref={haloLineRef} geometry={haloGeometry}>
              <lineBasicMaterial
                color={node.color}
                transparent
                opacity={active ? 0.5 : 0.2}
              />
            </lineLoop>

            {/* Orbiting rock/ice debris particles */}
            <DebrisBelt
              count={45}
              innerRadius={node.size * 1.7}
              outerRadius={node.size * 2.2}
              color={node.color}
              seed={seed}
              speed={0.4}
              paused={paused}
            />
        </group>
      </group>
    );
  }

  function OrbitSystem({
    activeSection,
    paused,
    clockRef,
  }: {
    activeSection: SectionId;
    paused: boolean;
    clockRef: RefObject<number>;
  }) {
    return (
          /* Diagonal orbital plane tilt */
          <group rotation={[0.22, -0.18, -0.32]}>
            {celestialNodes.map((node, i) => (
              <OrbitNode
                key={node.id}
                node={node}
                active={activeSection === node.id}
                paused={paused}
                clockRef={clockRef}
                seed={3000 + i * 77}
              />
            ))}
          </group>
        );
}

        /* -------------------------------------------------------------------------- */
        /*  Cursor trail - Dense comet stream of 80-120 additive micro-particles      */
        /* -------------------------------------------------------------------------- */

        const TRAIL_COUNT = 110;
        const TRAIL_DEPTH = 14;

        const TRAIL_VERTEX = /* glsl */ `
        uniform float uPixelRatio;
        attribute float aLife;
        attribute float aSize;
        varying float vLife;

        void main() {
          vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        // Micro-particle sizing with distance attenuation and smooth alpha falloff
        gl_PointSize = aSize * uPixelRatio * (12.0 / max(-mv.z, 0.1)) * (0.2 + 0.8 * aLife);
        gl_Position = projectionMatrix * mv;
  }
        `;

        const TRAIL_FRAGMENT = /* glsl */ `
        varying float vLife;

        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
        // Crisp icy-white to cyan comet tail falloff
        float a = smoothstep(0.5, 0.0, d) * vLife * vLife;
        if (a < 0.005) discard;
        vec3 cometColor = mix(vec3(0.22, 0.83, 0.96), vec3(0.92, 0.98, 1.0), vLife * 0.8);
        gl_FragColor = vec4(cometColor, a * 0.95);
  }
        `;

        function CursorTrail({pointerRef, paused}: PointerProps & {paused: boolean }) {
  const {geometry, material, sim} = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(TRAIL_COUNT * 3), 3),
        );
        geometry.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(TRAIL_COUNT), 1));

        const sizes = new Float32Array(TRAIL_COUNT);
        for (let i = 0; i < TRAIL_COUNT; i++) {
          sizes[i] = 12.0 + Math.random() * 10.0;
    }
        geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

        const material = new THREE.ShaderMaterial({
          uniforms: {uPixelRatio: {value: 1 } },
        vertexShader: TRAIL_VERTEX,
        fragmentShader: TRAIL_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

        const sim = {
          velocities: new Float32Array(TRAIL_COUNT * 3),
        head: 0,
        lastX: 0,
        lastY: 0,
        hasLast: false,
        tmp: new THREE.Vector3(),
    };

        return {geometry, material, sim};
  }, []);

        useEffect(
    () => () => {
          geometry.dispose();
        material.dispose();
    },
        [geometry, material],
        );

  useFrame((state, delta) => {
    const dt = Math.min(delta, MAX_DT);
        const pointer = pointerRef.current;
        const positionAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
        const lifeAttr = geometry.getAttribute('aLife') as THREE.BufferAttribute;
        const positions = positionAttr.array as Float32Array;
        const life = lifeAttr.array as Float32Array;
        const velocities = sim.velocities;
        let dirty = false;

        if (!paused && pointer.active) {
      const dx = pointer.x - sim.lastX;
        const dy = pointer.y - sim.lastY;
      if (!sim.hasLast || dx * dx + dy * dy > 0.000015) {
          sim.lastX = pointer.x;
        sim.lastY = pointer.y;
        sim.hasLast = true;

        const camera = state.camera;
        sim.tmp.set(pointer.x, pointer.y, 0.5).unproject(camera);
        sim.tmp.sub(camera.position).normalize().multiplyScalar(TRAIL_DEPTH).add(camera.position);

        // Emit dense cluster per tick for a continuous comet wake
        const spawnCount = 3;
        for (let n = 0; n < spawnCount; n++) {
          const i = sim.head;
        sim.head = (i + 1) % TRAIL_COUNT;
        const spread = 0.12;
        positions[i * 3] = sim.tmp.x + (Math.random() - 0.5) * spread;
        positions[i * 3 + 1] = sim.tmp.y + (Math.random() - 0.5) * spread;
        positions[i * 3 + 2] = sim.tmp.z + (Math.random() - 0.5) * spread;
        velocities[i * 3] = (Math.random() - 0.5) * 0.45;
        velocities[i * 3 + 1] = (Math.random() - 0.5) * 0.45;
        velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.45;
        life[i] = 1.0;
        }
        dirty = true;
      }
    }

        for (let i = 0; i < TRAIL_COUNT; i++) {
      if (life[i] > 0) {
        life[i] = Math.max(0, life[i] - dt * 1.35);
        positions[i * 3] += velocities[i * 3] * dt;
        positions[i * 3 + 1] += velocities[i * 3 + 1] * dt;
        positions[i * 3 + 2] += velocities[i * 3 + 2] * dt;
        dirty = true;
      }
    }

        if (dirty) {
          positionAttr.needsUpdate = true;
        lifeAttr.needsUpdate = true;
    }
        material.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
  });

        return <points geometry={geometry} material={material} frustumCulled={false} />;
}

        /* -------------------------------------------------------------------------- */
        /*  Camera rig - parallax + offset inspection framing                         */
        /* -------------------------------------------------------------------------- */

        const OVERVIEW_POSITION = new THREE.Vector3(0, 8, 18);
        const WORLD_UP = new THREE.Vector3(0, 1, 0);
        const FOV = 45;
        const SYSTEM_ROTATION = new THREE.Euler(0.22, -0.18, -0.32);

        function CameraRig({
          activeSection,
          paused,
          clockRef,
          pointerRef,
}: PointerProps & {
          activeSection: SectionId;
        paused: boolean;
        clockRef: RefObject<number>;
}) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);

          const scratch = useMemo(
    () => ({
            desiredPos: new THREE.Vector3(),
          desiredLook: new THREE.Vector3(),
          look: new THREE.Vector3(),
          nodePos: new THREE.Vector3(),
          outward: new THREE.Vector3(),
          forward: new THREE.Vector3(),
          right: new THREE.Vector3(),
          camRight: new THREE.Vector3(),
          camUp: new THREE.Vector3(),
          ready: false,
    }),
          [],
          );

  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_DT);
          const aspect = size.width / Math.max(size.height, 1);
    const wide = size.width >= 1024;
          const fit = aspect < 1.4 ? Math.min(1.4 / aspect, 2.2) : 1;

          const {desiredPos, desiredLook, nodePos, outward, forward, right} = scratch;
          const node = activeSection === 'overview' ? null : nodesById[activeSection];

          if (node) {
      // Calculate local orbit position, then transform by the orbital tilt
      const [nx, ny, nz] = orbitPosition(node, clockRef.current);
          nodePos.set(nx, ny, nz).applyEuler(SYSTEM_ROTATION);
          outward.set(nodePos.x, 0, nodePos.z);
          if (outward.lengthSq() < 0.0001) outward.set(0, 0, 1);
          outward.normalize();

          const distance = 7.5 * (wide ? 1 : Math.min(fit, 1.5));
          desiredPos.copy(nodePos).addScaledVector(outward, distance);
          desiredPos.y += 2.6;
          desiredLook.copy(nodePos);

          // Frame planet cleanly in center-right open space away from left-side ContentDrawer
          forward.copy(nodePos).sub(desiredPos).normalize();
          right.crossVectors(forward, WORLD_UP).normalize();

          // Inspection framing offset: target camera lookAt slightly left (-2.2 in view space)
          // so node shifts to the open center-right
          if (wide) {
          desiredLook.addScaledVector(right, -2.2);
      } else {
          desiredLook.y -= 1.2;
      }
    } else {
            desiredPos.copy(OVERVIEW_POSITION).multiplyScalar(fit);
          desiredLook.set(0, 0, 0);
    }

          const pointer = pointerRef.current;
          if (!paused && pointer.active) {
            scratch.camRight.setFromMatrixColumn(camera.matrix, 0);
          scratch.camUp.setFromMatrixColumn(camera.matrix, 1);
          desiredPos.addScaledVector(scratch.camRight, pointer.x * 0.9);
          desiredPos.addScaledVector(scratch.camUp, pointer.y * 0.55);
    }

          if (!scratch.ready) {
            camera.position.copy(desiredPos);
          scratch.look.copy(desiredLook);
          scratch.ready = true;
    } else {
            camera.position.lerp(desiredPos, 1 - Math.exp(-dt * 2.4));
          scratch.look.lerp(desiredLook, 1 - Math.exp(-dt * 3));
    }
          camera.lookAt(scratch.look);
  });

          return null;
}

          /* -------------------------------------------------------------------------- */
          /*  Error boundary - if WebGL is unavailable the HTML UI keeps working        */
          /* -------------------------------------------------------------------------- */

          class CanvasBoundary extends Component<{ children: ReactNode }, {failed: boolean }> {
            state = { failed: false };

          static getDerivedStateFromError() {
    return {failed: true };
  }

          componentDidCatch(error: unknown, info: ErrorInfo) {
            console.warn('[SpaceCanvas] 3D scene disabled:', error, info.componentStack);
  }

          render() {
    return this.state.failed ? null : this.props.children;
  }
}

          /* -------------------------------------------------------------------------- */
          /*  Public component                                                          */
          /* -------------------------------------------------------------------------- */

          export default function SpaceCanvas({activeSection, paused, clockRef}: SpaceCanvasProps) {
  const pointerRef = useRef<PointerState>({x: 0, y: 0, active: false });
            const [lowPower, setLowPower] = useState(false);

  // Window-level listener so the parallax & comet trail track across overlays
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const pointer = pointerRef.current;
            pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
            pointer.y = -((event.clientY / window.innerHeight) * 2 - 1);
            pointer.active = true;
    };
            window.addEventListener('pointermove', onMove, {passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

            return (
            <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
              <CanvasBoundary>
                <Canvas
                  dpr={lowPower ? 1 : [1, 2]}
                  camera={{ position: [0, 8, 18], fov: FOV }}
                  gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
                >
                  {/* Deep space fog */}
                  <fogExp2 attach="fog" args={['#030712', 0.022]} />

                  {/* Key and Rim Lighting for dramatic crescent planet shading */}
                  <ambientLight intensity={0.12} />
                  <directionalLight
                    position={[15, 12, 10]}
                    intensity={2.8}
                    color="#f8fafc"
                  />
                  <directionalLight
                    position={[-15, -8, -12]}
                    intensity={1.9}
                    color="#22d3ee"
                  />
                  <pointLight position={[0, 0, 0]} intensity={1.5} color="#38bdf8" distance={25} />

                  {/* Performance monitor */}
                  <PerformanceMonitor onDecline={() => setLowPower(true)} />
                  <SimClock paused={paused} clockRef={clockRef} />

                  {/* Deep background nebulae & stars */}
                  <DeepNebulae />
                  <Starfield paused={paused} />

                  {/* Central core & tilted orbital system */}
                  <group rotation={[0.22, -0.18, -0.32]}>
                    <CentralCore paused={paused} />
                  </group>
                  <OrbitSystem activeSection={activeSection} paused={paused} clockRef={clockRef} />

                  {/* Dense comet cursor trail */}
                  {!lowPower && <CursorTrail pointerRef={pointerRef} paused={paused} />}

                  {/* Aerospace camera rig with offset inspection framing */}
                  <CameraRig
                    activeSection={activeSection}
                    paused={paused}
                    clockRef={clockRef}
                    pointerRef={pointerRef}
                  />
                </Canvas>
              </CanvasBoundary>
            </div>
            );
}

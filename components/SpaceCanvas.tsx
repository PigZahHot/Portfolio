'use client';

import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ErrorInfo, ReactNode, RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor, useTexture } from '@react-three/drei';
import * as THREE from 'three';

import {
  celestialNodes,
  nodesById,
  orbitLocalPosition,
  orbitPosition,
  projects,
} from '@/data/portfolioData';
import type { CelestialNode, NodeSectionId, ProjectItem, SectionId } from '@/types/portfolio';

/* -------------------------------------------------------------------------- */
/*  Types & helpers                                                           */
/* -------------------------------------------------------------------------- */

export interface PointerState {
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
  /** Optional external pointer state; an internal one is used when omitted. */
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

/** Diagonal tilt of the whole orbital system. */
const SYSTEM_TILT: [number, number, number] = [0.22, -0.18, -0.32];
const SYSTEM_ROTATION = new THREE.Euler(...SYSTEM_TILT);

/** Neutral carbon-black void: used for the canvas background, fog and page background. */
const VOID_COLOR = '#040406';

/* -------------------------------------------------------------------------- */
/*  Textures                                                                  */
/* -------------------------------------------------------------------------- */

const TEXTURE_URLS = {
  sun: '/textures/2k_sun.jpg',
  earth: '/textures/2k_earth_daymap.jpg',
  night: '/textures/2k_earth_nightmap.jpg',
  forge: '/textures/2k_forge_albedo.jpg',
  forgeGlow: '/textures/2k_forge_emissive.jpg',
  forgeBump: '/textures/2k_forge_bump.jpg',
  clouds: '/textures/2k_earth_clouds.jpg',
  gas: '/textures/2k_saturn.jpg',
  ring: '/textures/2k_saturn_ring_alpha.png',
  rock: '/textures/2k_mars.jpg',
  ceres: '/textures/2k_ceres_fictional.jpg',
} as const;

type TextureKey = keyof typeof TEXTURE_URLS;
type SceneTextures = Record<TextureKey, THREE.Texture>;

/** Colour maps are sRGB; the cloud map is data used as an alpha mask and stays linear. */
const ALBEDO_KEYS: ReadonlySet<TextureKey> = new Set<TextureKey>([
  'sun',
  'earth',
  'night',
  'forge',
  'forgeGlow',
  'gas',
  'ring',
  'rock',
  'ceres',
]);

// Start the downloads as soon as this chunk loads, before the canvas has mounted.
useTexture.preload(Object.values(TEXTURE_URLS));

function useSceneTextures(): SceneTextures {
  const textures = useTexture(TEXTURE_URLS);
  const maxAnisotropy = useThree((state) => state.gl.capabilities.getMaxAnisotropy());

  useLayoutEffect(() => {
    for (const key of Object.keys(textures) as TextureKey[]) {
      const texture = textures[key];
      texture.colorSpace = ALBEDO_KEYS.has(key) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.anisotropy = Math.min(8, maxAnisotropy);
      texture.needsUpdate = true;
    }
  }, [textures, maxAnisotropy]);

  return textures;
}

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
/*  Procedural radial-gradient nebula planes & starfield                      */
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
  const nebulae = useMemo(
    () =>
      [
        { pos: [-18, 6, -35], size: 48, color: '#52525b', opacity: 0.045 },
        { pos: [22, -10, -42], size: 55, color: '#3f3f46', opacity: 0.05 },
        { pos: [-5, -16, -30], size: 40, color: '#71717a', opacity: 0.035 },
        { pos: [12, 18, -45], size: 50, color: '#52525b', opacity: 0.04 },
      ].map((neb) => ({
        ...neb,
        pos: neb.pos as [number, number, number],
        uniforms: {
          uColor: { value: new THREE.Vector3(...hexToRgb(neb.color)) },
          uOpacity: { value: neb.opacity },
        },
      })),
    [],
  );

  return (
    <group>
      {nebulae.map((neb, idx) => (
        <mesh key={idx} position={neb.pos}>
          <planeGeometry args={[neb.size, neb.size]} />
          <shaderMaterial
            vertexShader={NEBULA_VERTEX}
            fragmentShader={NEBULA_FRAGMENT}
            uniforms={neb.uniforms}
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
      hexToRgb('#fafafa'),
      hexToRgb('#e4e4e7'),
      hexToRgb('#d4d4d8'),
      hexToRgb('#a1a1aa'),
    ];

    for (let i = 0; i < STAR_COUNT; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const r = 70 + rand() * 90;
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
/*  Fresnel atmosphere / corona shell                                         */
/* -------------------------------------------------------------------------- */

const ATMOSPHERE_VERTEX = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
    vViewDir = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const ATMOSPHERE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uPower;
  uniform float uCorona;
  varying vec3 vNormalView;
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    float d = dot(normalize(vViewDir), normalize(vNormalView));

    // Planet limb: front faces, brightest where the surface grazes the view direction.
    float rim = pow(1.0 - max(d, 0.0), uPower);
    // Star corona: back faces, fading smoothly outwards from the star's disc.
    float corona = pow(max(-d, 0.0), uPower);
    float fresnel = mix(rim, corona, uCorona);

    // The Sun sits at the world origin: scatter only on the hemisphere facing it.
    vec3 toSun = normalize(-vWorldPos);
    float sunlit = smoothstep(-0.2, 0.55, dot(normalize(vNormalWorld), toSun));
    float lit = mix(sunlit, 1.0, uCorona);

    float a = fresnel * lit * uOpacity;
    if (a < 0.002) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

interface AtmosphereProps {
  /** Radius of the body being wrapped (the shell is scaled up from this). */
  radius: number;
  scale: number;
  color: string;
  opacity: number;
  power: number;
  /** "rim" = thin planetary limb, "corona" = soft outward glow around a star. */
  mode?: 'rim' | 'corona';
}

function Atmosphere({ radius, scale, color, opacity, power, mode = 'rim' }: AtmosphereProps) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Vector3(...hexToRgb(color)) },
          uOpacity: { value: opacity },
          uPower: { value: power },
          uCorona: { value: mode === 'corona' ? 1 : 0 },
        },
        vertexShader: ATMOSPHERE_VERTEX,
        fragmentShader: ATMOSPHERE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: mode === 'corona' ? THREE.BackSide : THREE.FrontSide,
      }),
    [color, opacity, power, mode],
  );

  useEffect(() => () => material.dispose(), [material]);

  return (
    <mesh scale={scale} material={material}>
      <sphereGeometry args={[radius, 48, 48]} />
    </mesh>
  );
}

/* -------------------------------------------------------------------------- */
/*  Asteroid / ice debris belt                                                */
/* -------------------------------------------------------------------------- */

interface DebrisBeltProps {
  count: number;
  innerRadius: number;
  outerRadius: number;
  color?: string;
  seed: number;
  speed: number;
  pointSize?: number;
  paused: boolean;
}

function DebrisBelt({
  count,
  innerRadius,
  outerRadius,
  color = '#d4d4d8',
  seed,
  speed,
  pointSize = 0.06,
  paused,
}: DebrisBeltProps) {
  const pointsRef = useRef<THREE.Points>(null);

  const { geometry, material } = useMemo(() => {
    const rand = mulberry32(seed);
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const radius = innerRadius + rand() * (outerRadius - innerRadius);
      const theta = rand() * Math.PI * 2;
      const y = (rand() - 0.5) * (outerRadius - innerRadius) * 0.25;

      positions[i * 3] = radius * Math.cos(theta);
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = radius * Math.sin(theta);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      color: new THREE.Color(color),
      size: pointSize,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    return { geometry: geom, material: mat };
  }, [count, innerRadius, outerRadius, color, seed, pointSize]);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((_, delta) => {
    if (!paused && pointsRef.current) {
      pointsRef.current.rotation.y += Math.min(delta, MAX_DT) * speed;
    }
  });

  return <points ref={pointsRef} geometry={geometry} material={material} />;
}

/* -------------------------------------------------------------------------- */
/*  Central core - textured star                                              */
/* -------------------------------------------------------------------------- */

const CORE_RADIUS = 1.1;

function CentralCore({ paused, textures }: { paused: boolean; textures: SceneTextures }) {
  const sunRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (paused || !sunRef.current) return;
    sunRef.current.rotation.y += Math.min(delta, MAX_DT) * 0.04;
  });

  return (
    <group>
      <mesh ref={sunRef}>
        <sphereGeometry args={[CORE_RADIUS, 64, 64]} />
        {/* Purely emissive: evenly luminous, never shadowed by the light it emits. */}
        <meshStandardMaterial
          color="#000000"
          emissive="#ffedd5"
          emissiveMap={textures.sun}
          emissiveIntensity={1.4}
          roughness={1}
          metalness={0}
        />
        {/* The only real light in the scene: omnidirectional, from the middle of the Sun. */}
        <pointLight position={[0, 0, 0]} intensity={4.5} distance={0} decay={0} color="#fff7ed" />
      </mesh>

      {/* Low-glare warm corona */}
      <Atmosphere
        radius={CORE_RADIUS}
        scale={1.3}
        color="#fcd9a8"
        opacity={0.55}
        power={2.2}
        mode="corona"
      />

      <DebrisBelt
        count={110}
        innerRadius={1.8}
        outerRadius={2.4}
        color="#d4d4d8"
        seed={4201}
        speed={0.12}
        pointSize={0.028}
        paused={paused}
      />
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Planets                                                                   */
/* -------------------------------------------------------------------------- */

interface PlanetStyle {
  map: Exclude<TextureKey, 'sun' | 'night' | 'clouds' | 'ring' | 'forgeGlow' | 'forgeBump'>;
  /** Axial tilt (radians). */
  tilt: number;
  /** Surface spin (rad/s). */
  spin: number;
  /** Bump strength derived from the albedo; 0 disables it. */
  bump: number;
  clouds?: boolean;
  /** Orbiting logo medallions, one per project. */
  moons?: boolean;
  /** Molten "forge world": emissive fault lines that glow on both the day and night sides. */
  forge?: boolean;
  /** City lights (night map) that show only on the side facing away from the Sun. */
  nightLights?: boolean;
  ring?: boolean;
  debris?: boolean;
  /** Fresnel limb opacity. */
  atmosphere: number;
}

const PLANET_STYLES: Record<NodeSectionId, PlanetStyle> = {
  projects: { map: 'forge', tilt: 0.41, spin: 0.22, bump: 0, forge: true, moons: true, atmosphere: 0.08 },
  skills: { map: 'gas', tilt: 0.47, spin: 0.5, bump: 0, ring: true, atmosphere: 0.2 },
  about: { map: 'rock', tilt: 0.44, spin: 0.28, bump: 0.4, debris: true, atmosphere: 0.12 },
  contact: { map: 'ceres', tilt: 0.2, spin: 0.2, bump: 0.4, debris: true, atmosphere: 0.18 },
};

// Relative to the planet radius: with the 0.52 Saturn this gives rings of [0.65, 1.15].
const RING_INNER = 1.25;
const RING_OUTER = 2.2;

/**
 * Earth's city lights: a standard material whose emissive map is faded out wherever the surface
 * faces the Sun (which sits at the world origin), so the lights only show on the dark side.
 */
function createNightLitMaterial(day: THREE.Texture, night: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({
    map: day,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: night,
    emissiveIntensity: 0.8,
    roughness: 0.85,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      /* glsl */ `
      #ifdef USE_EMISSIVEMAP
        vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
        // View-space direction from this fragment to the Sun (world origin).
        vec3 toSunView = normalize( ( viewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz + vViewPosition );
        float nightSide = smoothstep( 0.05, -0.25, dot( normal, toSunView ) );
        totalEmissiveRadiance *= emissiveColor.rgb * nightSide;
      #endif
      `,
    );
  };
  material.customProgramCacheKey = () => 'earth-night-lights';
  return material;
}

/**
 * RingGeometry's default UVs are planar (a square projection), which smears a 1-D ring strip.
 * Rewrite them so U runs radially from the inner to the outer edge: gaps then form concentric circles.
 */
function PlanetRing({ radius, texture }: { radius: number; texture: THREE.Texture }) {
  const geometry = useMemo(() => {
    const inner = radius * RING_INNER;
    const outer = radius * RING_OUTER;
    const geom = new THREE.RingGeometry(inner, outer, 128, 1);
    const position = geom.getAttribute('position');
    const uv = geom.getAttribute('uv');
    for (let i = 0; i < position.count; i++) {
      const r = Math.hypot(position.getX(i), position.getY(i));
      uv.setXY(i, (r - inner) / (outer - inner), 0.5);
    }
    uv.needsUpdate = true;
    return geom;
  }, [radius]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} geometry={geometry}>
      <meshStandardMaterial
        map={texture}
        transparent
        alphaTest={0.01}
        side={THREE.DoubleSide}
        depthWrite={false}
        roughness={1}
        metalness={0}
      />
    </mesh>
  );
}

/* -------------------------------------------------------------------------- */
/*  Project moons - logo medallions orbiting the Projects planet              */
/* -------------------------------------------------------------------------- */

const MOON_BASE_RADIUS = 1.15;
const MOON_RADIUS_STEP = 0.4;
/** Length of a medallion's longest side. */
const MOON_SIZE = 0.44;
const MOON_TILTS = [0.25, -0.35, 0.15, -0.1];
/** Farthest distance from the planet's centre that any moon reaches. */
const MOON_EXTENT =
  MOON_BASE_RADIUS + Math.max(0, projects.length - 1) * MOON_RADIUS_STEP + MOON_SIZE / 2;

/** Lit by the Sun, but with enough self-illumination that a logo never goes black on its dark side. */
function MoonMaterial({ map }: { map: THREE.Texture }) {
  return (
    <meshStandardMaterial
      map={map}
      emissiveMap={map}
      emissive="#ffffff"
      emissiveIntensity={0.55}
      alphaTest={0.5}
      side={THREE.DoubleSide}
      roughness={1}
      metalness={0}
    />
  );
}

function LogoFace({ url }: { url: string }) {
  const texture = useTexture(url);
  const maxAnisotropy = useThree((state) => state.gl.capabilities.getMaxAnisotropy());

  useLayoutEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, maxAnisotropy);
    texture.needsUpdate = true;
  }, [texture, maxAnisotropy]);

  const image = texture.image as { width: number; height: number };
  const aspect = image.width / image.height;
  const width = aspect >= 1 ? MOON_SIZE : MOON_SIZE * aspect;
  const height = aspect >= 1 ? MOON_SIZE / aspect : MOON_SIZE;

  return (
    <mesh>
      <planeGeometry args={[width, height]} />
      <MoonMaterial map={texture} />
    </mesh>
  );
}

/** Placeholder medallion for a project with no logo (or whose logo failed to load). */
function InitialsFace({ title }: { title: string }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const g = canvas.getContext('2d');
    if (g) {
      g.beginPath();
      g.arc(128, 128, 120, 0, Math.PI * 2);
      g.fillStyle = '#18181b';
      g.fill();
      g.lineWidth = 10;
      g.strokeStyle = '#d4d4d8';
      g.stroke();
      g.fillStyle = '#e4e4e7';
      g.font = "bold 92px ui-monospace, Menlo, Consolas, monospace";
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const initials = title
        .split(/\s+/)
        .map((word) => word[0] ?? '')
        .join('')
        .slice(0, 2)
        .toUpperCase();
      g.fillText(initials, 128, 136);
    }
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [title]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh>
      <planeGeometry args={[MOON_SIZE, MOON_SIZE]} />
      <MoonMaterial map={texture} />
    </mesh>
  );
}

function MoonFace({ project }: { project: ProjectItem }) {
  if (!project.logo) return <InitialsFace title={project.title} />;
  return (
    <SceneBoundary label={`${project.title} logo`} fallback={<InitialsFace title={project.title} />}>
      <Suspense fallback={null}>
        <LogoFace url={project.logo} />
      </Suspense>
    </SceneBoundary>
  );
}

interface ProjectMoonProps {
  project: ProjectItem;
  index: number;
  focused: boolean;
  clockRef: RefObject<number>;
}

function ProjectMoon({ project, index, focused, clockRef }: ProjectMoonProps) {
  const orbitRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const lineMaterialRef = useRef<THREE.LineBasicMaterial>(null);
  const parentQuat = useMemo(() => new THREE.Quaternion(), []);

  const radius = MOON_BASE_RADIUS + index * MOON_RADIUS_STEP;
  const speed = (0.9 / (1 + index * 0.35)) * (index % 2 === 0 ? 1 : -1);
  const phase = index * 2.1;
  const tilt = MOON_TILTS[index % MOON_TILTS.length];

  const orbitGeometry = useMemo(() => {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      points.push(new THREE.Vector3(radius * Math.cos(a), 0, radius * Math.sin(a)));
    }
    return new THREE.BufferGeometry().setFromPoints(points);
  }, [radius]);
  useEffect(() => () => orbitGeometry.dispose(), [orbitGeometry]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, MAX_DT);
    const orbit = orbitRef.current;
    const body = bodyRef.current;
    if (!orbit || !body) return;

    const theta = phase + speed * clockRef.current;
    body.position.set(radius * Math.cos(theta), 0, radius * Math.sin(theta));

    // Billboard: always face the camera so the logo stays readable from any angle.
    orbit.getWorldQuaternion(parentQuat).invert();
    body.quaternion.copy(parentQuat).multiply(state.camera.quaternion);

    body.scale.setScalar(THREE.MathUtils.damp(body.scale.x, focused ? 1.2 : 1, 5, dt));
    const line = lineMaterialRef.current;
    if (line) line.opacity = THREE.MathUtils.damp(line.opacity, focused ? 0.3 : 0.14, 4, dt);
  });

  return (
    <group ref={orbitRef} rotation={[tilt, 0, tilt * 0.5]}>
      <lineLoop geometry={orbitGeometry}>
        <lineBasicMaterial ref={lineMaterialRef} color="#a1a1aa" transparent opacity={0.14} />
      </lineLoop>
      <group ref={bodyRef}>
        <MoonFace project={project} />
      </group>
    </group>
  );
}

interface OrbitNodeProps {
  node: CelestialNode;
  textures: SceneTextures;
  active: boolean;
  paused: boolean;
  clockRef: RefObject<number>;
  seed: number;
}

const RING_SEGMENTS = 160;

function OrbitNode({ node, textures, active, paused, clockRef, seed }: OrbitNodeProps) {
  const style = PLANET_STYLES[node.id];
  const bodyRef = useRef<THREE.Group>(null);
  const planetRef = useRef<THREE.Mesh>(null);
  const cloudRef = useRef<THREE.Mesh>(null);
  const pathMaterialRef = useRef<THREE.LineBasicMaterial>(null);
  const moonsRef = useRef<THREE.Group>(null);

  const pathGeometry = useMemo(() => {
    const a = node.orbitRadius;
    const b = a * node.minorRatio;
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const theta = (i / RING_SEGMENTS) * Math.PI * 2;
      points.push(new THREE.Vector3(a * Math.cos(theta), 0, b * Math.sin(theta)));
    }
    return new THREE.BufferGeometry().setFromPoints(points);
  }, [node]);

  useEffect(() => () => pathGeometry.dispose(), [pathGeometry]);

  const initialPosition = orbitLocalPosition(node, 0);
  const surface = textures[style.map];

  const nightMaterial = useMemo(
    () => (style.nightLights ? createNightLitMaterial(surface, textures.night) : null),
    [style.nightLights, surface, textures.night],
  );
  useEffect(() => () => nightMaterial?.dispose(), [nightMaterial]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_DT);

    const [x, y, z] = orbitLocalPosition(node, clockRef.current);
    const body = bodyRef.current;
    if (body) {
      body.position.set(x, y, z);
      body.scale.setScalar(THREE.MathUtils.damp(body.scale.x, active ? 1.45 : 1, 5, dt));
    }
    // Moons ride along with the planet but keep their own size when it swells.
    moonsRef.current?.position.set(x, y, z);

    if (!paused) {
      if (planetRef.current) planetRef.current.rotation.y += dt * style.spin;
      if (cloudRef.current) cloudRef.current.rotation.y += dt * style.spin * 1.35;
    }

    const path = pathMaterialRef.current;
    if (path) path.opacity = THREE.MathUtils.damp(path.opacity, active ? 0.55 : 0.14, 4, dt);
  });

  return (
    <group rotation={[node.inclination, 0, 0]}>
      {/* Elliptical orbit path */}
      <lineLoop geometry={pathGeometry}>
        <lineBasicMaterial ref={pathMaterialRef} color={node.color} transparent opacity={0.14} />
      </lineLoop>

      <group ref={bodyRef} position={initialPosition}>
        <group>
          {/* Axial tilt: spin, clouds and rings share it */}
          <group rotation={[style.ring ? 0.35 : 0, 0, style.tilt]}>
            <mesh ref={planetRef}>
              <sphereGeometry args={[node.size, 64, 64]} />
              {style.forge ? (
                <meshStandardMaterial
                  map={surface}
                  bumpMap={textures.forgeBump}
                  bumpScale={1.5}
                  emissive="#ffffff"
                  emissiveMap={textures.forgeGlow}
                  emissiveIntensity={1.3}
                  roughness={0.9}
                  metalness={0.1}
                />
              ) : nightMaterial ? (
                <primitive object={nightMaterial} attach="material" />
              ) : (
                <meshStandardMaterial
                  map={surface}
                  bumpMap={style.bump > 0 ? surface : null}
                  bumpScale={style.bump}
                  roughness={0.85}
                  metalness={0}
                />
              )}
            </mesh>

            {style.clouds && (
              <mesh ref={cloudRef} scale={1.015}>
                <sphereGeometry args={[node.size, 64, 64]} />
                <meshStandardMaterial
                  color="#ffffff"
                  alphaMap={textures.clouds}
                  transparent
                  depthWrite={false}
                  roughness={1}
                  metalness={0}
                />
              </mesh>
            )}

            {style.ring && <PlanetRing radius={node.size} texture={textures.ring} />}
          </group>

          {/* Fresnel limb scattering - pale silver-ice */}
          <Atmosphere
            radius={node.size}
            scale={1.028}
            color="#e4e4e7"
            opacity={style.atmosphere}
            power={4}
          />

          {style.debris && (
            <DebrisBelt
              count={36}
              innerRadius={node.size * 1.7}
              outerRadius={node.size * 2.2}
              color={node.color}
              seed={seed}
              speed={0.4}
              pointSize={0.02}
              paused={paused}
            />
          )}
        </group>
      </group>

      {style.moons && (
        <group ref={moonsRef} position={initialPosition}>
          {projects.map((project, i) => (
            <ProjectMoon
              key={project.id}
              project={project}
              index={i}
              focused={active}
              clockRef={clockRef}
            />
          ))}
        </group>
      )}
    </group>
  );
}

/** Everything that needs textures; mounted inside <Suspense> so the HUD never waits for it. */
function Planets({
  activeSection,
  paused,
  clockRef,
}: {
  activeSection: SectionId;
  paused: boolean;
  clockRef: RefObject<number>;
}) {
  const textures = useSceneTextures();

  return (
    <group rotation={SYSTEM_TILT}>
      <CentralCore paused={paused} textures={textures} />
      {celestialNodes.map((node, i) => (
        <OrbitNode
          key={node.id}
          node={node}
          textures={textures}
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
/*  Cursor trail - dense icy comet stream                                     */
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
    gl_PointSize = aSize * uPixelRatio * (12.0 / max(-mv.z, 0.1)) * (0.2 + 0.8 * aLife);
    gl_Position = projectionMatrix * mv;
  }
`;

const TRAIL_FRAGMENT = /* glsl */ `
  varying float vLife;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float a = smoothstep(0.5, 0.0, d) * vLife * vLife;
    if (a < 0.005) discard;
    vec3 cometColor = mix(vec3(0.63, 0.63, 0.67), vec3(0.89, 0.89, 0.91), vLife * 0.8);
    gl_FragColor = vec4(cometColor, a * 0.95);
  }
`;

function CursorTrail({ pointerRef, paused }: PointerProps & { paused: boolean }) {
  const { geometry, material, sim } = useMemo(() => {
    const rand = mulberry32(777);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(TRAIL_COUNT * 3), 3),
    );
    geometry.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(TRAIL_COUNT), 1));

    const sizes = new Float32Array(TRAIL_COUNT);
    for (let i = 0; i < TRAIL_COUNT; i++) sizes[i] = 12 + rand() * 10;
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: 1 } },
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

    return { geometry, material, sim };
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

        // Emit a dense cluster per tick for a continuous comet wake
        const spread = 0.12;
        for (let n = 0; n < 3; n++) {
          const i = sim.head;
          sim.head = (i + 1) % TRAIL_COUNT;
          positions[i * 3] = sim.tmp.x + (Math.random() - 0.5) * spread;
          positions[i * 3 + 1] = sim.tmp.y + (Math.random() - 0.5) * spread;
          positions[i * 3 + 2] = sim.tmp.z + (Math.random() - 0.5) * spread;
          velocities[i * 3] = (Math.random() - 0.5) * 0.45;
          velocities[i * 3 + 1] = (Math.random() - 0.5) * 0.45;
          velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.45;
          life[i] = 1;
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

const OVERVIEW_POSITION = new THREE.Vector3(0, 13, 29);
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const FOV = 45;
/** Width of the ContentDrawer on wide screens (30rem) plus its right margin, in px. */
const DRAWER_WIDTH_PX = 496;
/** Inspection distance for the (now much smaller) planets, and the distance the camera height offset was tuned at. */
const INSPECT_DISTANCE = 4.2;
const FRAMING_REFERENCE_DISTANCE = 7.5;
/** Angle between the camera and the Sun, seen from the planet: ~55 degrees shows a lit gibbous phase with its terminator. */
const INSPECT_PHASE_ANGLE = (55 * Math.PI) / 180;

/** How far the camera stands from each node: wide enough to fit its rings or its moons. */
const FOCUS_DISTANCE: Record<NodeSectionId, number> = {
  projects: Math.max(
    INSPECT_DISTANCE,
    (MOON_EXTENT + 0.35) / Math.tan(THREE.MathUtils.degToRad(FOV / 2)),
  ),
  skills: INSPECT_DISTANCE * 1.4,
  about: INSPECT_DISTANCE,
  contact: INSPECT_DISTANCE,
};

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
      sunDir: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      camDir: new THREE.Vector3(),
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

    const { desiredPos, desiredLook, nodePos, outward, sunDir, tangent, camDir, forward, right } = scratch;
    const node = activeSection === 'overview' ? null : nodesById[activeSection];

    if (node) {
      // Local orbit position, then through the same tilt as the orbital system group.
      const [nx, ny, nz] = orbitPosition(node, clockRef.current);
      nodePos.set(nx, ny, nz).applyEuler(SYSTEM_ROTATION);
      outward.set(nodePos.x, 0, nodePos.z);
      if (outward.lengthSq() < 0.0001) outward.set(0, 0, 1);
      outward.normalize();

      const distance = FOCUS_DISTANCE[node.id] * (wide ? 1 : Math.min(fit, 1.5));
      // Scales the camera's height offset with distance.
      const framing = distance / FRAMING_REFERENCE_DISTANCE;
      // The Sun is the only light, so shoot from the sun-lit side: stand off the Sun-planet line by
      // the phase angle instead of directly behind the planet (which would show only its night side).
      sunDir.copy(nodePos).negate().normalize();
      tangent.crossVectors(WORLD_UP, outward).normalize();
      camDir
        .copy(sunDir)
        .multiplyScalar(Math.cos(INSPECT_PHASE_ANGLE))
        .addScaledVector(tangent, Math.sin(INSPECT_PHASE_ANGLE));
      desiredPos.copy(nodePos).addScaledVector(camDir, distance);
      desiredPos.y += 2.6 * framing;
      desiredLook.copy(nodePos);

      // Inspection framing: aim slightly left of the planet so it sits in the open area right of the drawer.
      forward.copy(nodePos).sub(desiredPos).normalize();
      right.crossVectors(forward, WORLD_UP).normalize();
      // Centre the planet in the space the drawer leaves free: left of it on wide screens (drawer on
      // the right), above it on narrow ones (drawer in the bottom half). Sized from the real view
      // frustum, so it holds at any window size and zoom distance.
      const halfHeight = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * distance;
      if (wide) {
        const drawerShare = Math.min(DRAWER_WIDTH_PX / size.width, 0.5);
        desiredLook.addScaledVector(right, halfHeight * aspect * drawerShare);
      } else {
        desiredLook.y -= halfHeight * 0.5;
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
/*  Error boundary - a failure here must never take the HTML UI down          */
/* -------------------------------------------------------------------------- */

class SceneBoundary extends Component<
  { children: ReactNode; label: string; fallback?: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.warn(`[SpaceCanvas] ${this.props.label} disabled:`, error, info.componentStack);
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}

/* -------------------------------------------------------------------------- */
/*  Public component                                                          */
/* -------------------------------------------------------------------------- */

export default function SpaceCanvas({
  activeSection,
  paused,
  clockRef,
  pointerRef: externalPointerRef,
}: SpaceCanvasProps) {
  const internalPointerRef = useRef<PointerState>({ x: 0, y: 0, active: false });
  const pointerRef = externalPointerRef ?? internalPointerRef;
  const [lowPower, setLowPower] = useState(false);

  // Window-level listener so parallax & the comet trail keep tracking over the HTML overlay
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const pointer = pointerRef.current;
      pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.y = -((event.clientY / window.innerHeight) * 2 - 1);
      pointer.active = true;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [pointerRef]);

  return (
    <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
      <SceneBoundary label="3D scene">
        <Canvas
          dpr={lowPower ? 1 : [1, 2]}
          camera={{ position: [0, 13, 29], fov: FOV }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        >
          <color attach="background" args={[VOID_COLOR]} />
          <fogExp2 attach="fog" args={[VOID_COLOR, 0.008]} />

          {/* The Sun's point light (inside CentralCore) is the key light; this is only a neutral grey fill */}
          <ambientLight intensity={0.08} color="#d4d4d8" />

          <PerformanceMonitor onDecline={() => setLowPower(true)} />
          <SimClock paused={paused} clockRef={clockRef} />

          {/* Procedural backdrop renders immediately... */}
          <DeepNebulae />
          <Starfield paused={paused} />

          {/* ...the textured bodies stream in once their images arrive. */}
          <SceneBoundary label="planet textures">
            <Suspense fallback={null}>
              <Planets activeSection={activeSection} paused={paused} clockRef={clockRef} />
            </Suspense>
          </SceneBoundary>

          {!lowPower && <CursorTrail pointerRef={pointerRef} paused={paused} />}

          <CameraRig
            activeSection={activeSection}
            paused={paused}
            clockRef={clockRef}
            pointerRef={pointerRef}
          />
        </Canvas>
      </SceneBoundary>
    </div>
  );
}
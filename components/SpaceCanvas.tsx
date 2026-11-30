'use client';

import { drawerSheet } from '@/lib/drawerSheet';
import {
  Component,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ErrorInfo, ReactNode, RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, PerformanceMonitor, useProgress, useTexture } from '@react-three/drei';
import * as THREE from 'three';

import {
  celestialNodes,
  nodesById,
  orbitLocalPosition,
  orbitPosition,
  projects,
} from '@/data/portfolioData';
import type { CelestialNode, NodeSectionId, ProjectItem, SectionId } from '@/types/portfolio';
import { hud, useHud } from '@/lib/hudStore';
import { SYSTEM_ROTATION, SYSTEM_TILT, toyField } from '@/lib/toyField';
import type { StarData } from '@/lib/toyField';
import SpaceToys from './SpaceToys';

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
  /** Called once the textured scene has mounted and drawn its first frames. */
  onReady?: () => void;
  activeSection: SectionId;
  /** Freezes orbital motion, twinkling, parallax and the cursor wake. */
  paused: boolean;
  /** Shared simulation clock (seconds). Written here, read by the telemetry panel. */
  clockRef: RefObject<number>;
  /** Optional external pointer state; an internal one is used when omitted. */
  pointerRef?: RefObject<PointerState>;
  /** Id of the project moon the camera should follow, if any. */
  activeProject: string | null;
  /** Called when a planet is clicked. */
  onSelectSection: (section: NodeSectionId) => void;
  /** Called when a project moon is clicked. */
  onSelectProject: (id: string) => void;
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

/** Diagonal tilt of the whole orbital system: SYSTEM_TILT / SYSTEM_ROTATION live in lib/toyField (shared with the toys). */

/** Neutral carbon-black void: used for the canvas background, fog and page background. */
const VOID_COLOR = '#040406';

/* -------------------------------------------------------------------------- */
/*  Textures                                                                  */
/* -------------------------------------------------------------------------- */

const TEXTURE_URLS = {
  sun: '/textures/2k_sun.jpg',
  forge: '/textures/2k_forge_albedo.jpg',
  forgeGlow: '/textures/2k_forge_emissive.jpg',
  forgeBump: '/textures/2k_forge_bump.jpg',
  storm: '/textures/2k_storm_albedo.jpg',
  stormGlow: '/textures/2k_storm_emissive.jpg',
  stormBump: '/textures/2k_storm_bump.jpg',
  home: '/textures/2k_home_albedo.jpg',
  homeNight: '/textures/2k_home_night.jpg',
  homeBump: '/textures/2k_home_bump.jpg',
  homeClouds: '/textures/2k_home_clouds.jpg',
  ice: '/textures/2k_ice_albedo.jpg',
  iceGlow: '/textures/2k_ice_emissive.jpg',
  iceBump: '/textures/2k_ice_bump.jpg',
} as const;

type TextureKey = keyof typeof TEXTURE_URLS;
type SceneTextures = Record<TextureKey, THREE.Texture>;

/** Colour maps are sRGB; the cloud map is data used as an alpha mask and stays linear. */
const ALBEDO_KEYS: ReadonlySet<TextureKey> = new Set<TextureKey>([
  'sun',
  'forge',
  'forgeGlow',
  'storm',
  'stormGlow',
  'home',
  'homeNight',
  'ice',
  'iceGlow',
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
  hoverRef,
}: {
  paused: boolean;
  clockRef: RefObject<number>;
  /** Number of planets/moons currently under the pointer. */
  hoverRef: RefObject<number>;
}) {
  const timeScale = useRef(1);
  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_DT);
    // Planet hover no longer slows the clock — it only triggers the scale-up cue.
    timeScale.current = THREE.MathUtils.damp(timeScale.current, 1, 6, dt);
    if (!paused) clockRef.current += dt * timeScale.current;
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

/** Stars allocated; the density slider shows a fraction (or up to all) of them. */
const STAR_COUNT = 5600;
const STAR_BASE_COUNT = 2800;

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
    float twinkle = 0.8 + 0.2 * sin(uTime * aTwinkle + aPhase);
    vColor = aColor;
    vAlpha = twinkle;
    gl_PointSize = aSize * uPixelRatio * (0.8 + 0.2 * twinkle);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  uniform float uBrightness;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    // Bright pinpoint core plus a soft halo.
    float core = exp(-d * d * 14.0);
    float halo = exp(-d * d * 3.2) * 0.35;
    float a = (core + halo) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * 1.35 * uBrightness, min(a * uBrightness, 1.0));
  }
`;

function Starfield({ paused, starsRef }: { paused: boolean; starsRef?: RefObject<StarData | null> }) {
  const groupRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);

  const { geometry, material, positions, sizes } = useMemo(() => {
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
      const brightness = 0.75 + rand() * 0.5;
      colors[i * 3] = c[0] * brightness;
      colors[i * 3 + 1] = c[1] * brightness;
      colors[i * 3 + 2] = c[2] * brightness;

      sizes[i] = 2.2 + Math.pow(rand(), 3) * 4.2;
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
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 }, uBrightness: { value: 1 } },
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return { geometry, material, positions, sizes };
  }, []);

  useEffect(() => {
    if (!starsRef || !groupRef.current) return;
    starsRef.current = { positions, sizes, group: groupRef.current, count: STAR_BASE_COUNT };
    return () => {
      starsRef.current = null;
    };
  }, [starsRef, positions, sizes]);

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
    const settings = hud.get().settings;
    material.uniforms.uBrightness.value = settings.starBrightness;
    // Density: show the first N of the (randomly ordered) stars.
    const shown = Math.min(STAR_COUNT, Math.max(1, Math.round(STAR_BASE_COUNT * settings.starDensity)));
    geometry.setDrawRange(0, shown);
    if (starsRef?.current) starsRef.current.count = shown;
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
      <mesh
        ref={sunRef}
        onClick={(event) => {
          event.stopPropagation();
          toyField.clickConsumed = true;
          if (hud.get().settings.toys) toyField.api.flare(event.point);
        }}
        onPointerOver={(event) => {
          event.stopPropagation();
          if (hud.get().settings.toys) document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
        }}
      >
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
  map: 'forge' | 'storm' | 'home' | 'ice';
  /** Axial tilt (radians). */
  tilt: number;
  /** Surface spin (rad/s). */
  spin: number;
  /** Bump strength derived from the albedo; 0 disables it. */
  bump: number;
  clouds?: boolean;
  /** Orbiting logo medallions, one per project. */
  moons?: boolean;
  /** Emissive fault lines (molten forge, glowing ice cracks) that show on both the day and night sides. */
  glow?: { emissive: TextureKey; bump: TextureKey; intensity: number; bumpScale: number };
  /** Limb scattering colour. */
  atmosphereColor?: string;
  /** City lights (night map) that show only on the side facing away from the Sun. */
  nightLights?: boolean;
  debris?: boolean;
  /** Fresnel limb opacity. */
  atmosphere: number;
}

const PLANET_STYLES: Record<NodeSectionId, PlanetStyle> = {
  projects: {
    map: 'forge', tilt: 0.41, spin: 0.22, bump: 0, moons: true, atmosphere: 0.08,
    glow: { emissive: 'forgeGlow', bump: 'forgeBump', intensity: 1.3, bumpScale: 1.5 },
  },
  // Fulgora-style storm world: dark plains, lighter mesas, and lightning that lights up the surface.
  skills: {
    map: 'storm', tilt: 0.47, spin: 0.2, bump: 0, atmosphere: 0.2, atmosphereColor: '#b9a2ff',
    glow: { emissive: 'stormGlow', bump: 'stormBump', intensity: 1.8, bumpScale: 2.6 },
  },
  // Nauvis-style home world: olive land, shallow seas, clouds, and amber city lights on the night side.
  about: { map: 'home', tilt: 0.41, spin: 0.28, bump: 0, clouds: true, nightLights: true, debris: true, atmosphere: 0.3, atmosphereColor: '#7fb2e0' },
  // Aquilo-style ice world: dark ocean, white ice sheets, cyan melt-water, bright atmosphere rim.
  contact: {
    map: 'ice', tilt: 0.2, spin: 0.2, bump: 0, debris: true, atmosphere: 0.5, atmosphereColor: '#d4ecff',
    glow: { emissive: 'iceGlow', bump: 'iceBump', intensity: 0.8, bumpScale: 1.6 },
  },
};

/**
 * Earth's city lights: a standard material whose emissive map is faded out wherever the surface
 * faces the Sun (which sits at the world origin), so the lights only show on the dark side.
 */
function createNightLitMaterial(day: THREE.Texture, night: THREE.Texture, bump: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({
    map: day,
    bumpMap: bump,
    bumpScale: 2.2,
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

/* -------------------------------------------------------------------------- */
/*  Pointer interaction                                                       */
/* -------------------------------------------------------------------------- */

interface HoverHandle {
  hovered: boolean;
  ref: RefObject<boolean>;
  set: (value: boolean) => void;
}

/** Tracks hover for one target, sets the pointer cursor, and tells the sim clock to slow down. */
function useHover(hoverRef: RefObject<number>): HoverHandle {
  const [hovered, setHovered] = useState(false);
  const ref = useRef(false);

  const set = (value: boolean) => {
    if (ref.current === value) return;
    ref.current = value;
    hoverRef.current += value ? 1 : -1;
    document.body.style.cursor = value ? 'pointer' : '';
    setHovered(value);
  };

  useEffect(
    () => () => {
      if (ref.current) {
        ref.current = false;
        hoverRef.current -= 1;
        document.body.style.cursor = '';
      }
    },
    [hoverRef],
  );

  return { hovered, ref, set };
}

/** Invisible, generously sized click target with a small name label while hovered. */
function HitTarget({
  radius,
  label,
  hover,
  onSelect,
}: {
  radius: number;
  label: string;
  hover: HoverHandle;
  onSelect: () => void;
}) {
  return (
    <mesh
      onClick={(event) => {
        event.stopPropagation();
        // Tell the empty-space handler (probe launch) that a planet/moon already took this click.
        toyField.clickConsumed = true;
        hover.set(false);
        onSelect();
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        hover.set(true);
      }}
      onPointerOut={() => hover.set(false)}
    >
      <sphereGeometry args={[radius, 16, 12]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      {hover.hovered && (
        <Html center position={[0, radius * 1.3, 0]} zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded border border-white/10 bg-zinc-950/80 px-2 py-0.5 text-[10px] tracking-[0.18em] text-zinc-200 backdrop-blur-sm">
            {label}
          </div>
        </Html>
      )}
    </mesh>
  );
}

/* -------------------------------------------------------------------------- */
/*  Project moons - round bodies with the project logo on one face            */
/* -------------------------------------------------------------------------- */

const MOON_RADIUS = 0.18;         // was 0.35 — smaller moons
const MOON_BASE_RADIUS = 2.0;     // was 1.4 — further from planet so it doesn't crowd
const MOON_RADIUS_STEP = 0.55;    // distance between orbits
const MOON_TILTS = [0.25, -0.35, 0.15, -0.1];

/**
 * Up to MOON_SOLO_MAX projects, every moon has its own orbit. Beyond that, moons are packed into shared
 * rings so the system stays compact however many projects there are: ring 0 holds 3 moons, ring 1 holds 5,
 * ring 2 holds 7, ... (8 projects = 2 rings, 15 = 3 rings, 24 = 4 rings).
 */
const MOON_SOLO_MAX = 5;
const shellCapacity = (shell: number) => 3 + 2 * shell;
function moonLayout(index: number, total: number) {
  if (total <= MOON_SOLO_MAX) return { shell: index, slot: 0, inShell: 1, solo: true };
  let shell = 0;
  let start = 0;
  while (index >= start + shellCapacity(shell)) {
    start += shellCapacity(shell);
    shell += 1;
  }
  return { shell, slot: index - start, inShell: Math.min(shellCapacity(shell), total - start), solo: false };
}
const moonShellCount = (total: number) => (total > 0 ? moonLayout(total - 1, total).shell + 1 : 0);
/** Half-width of the logo as a fraction of the ball radius: 0.72 keeps the whole square inside the disc. */
const DECAL_HALF_WIDTH = 0.72;
/** Farthest distance from the planet's centre that any moon reaches. */
const MOON_EXTENT =
  MOON_BASE_RADIUS + Math.max(0, moonShellCount(projects.length) - 1) * MOON_RADIUS_STEP + MOON_RADIUS;
/** Camera distance when zoomed onto a single moon: comfortable framing with full view of surroundings. */
const MOON_FOCUS_DISTANCE = 2.8;

/** Skip the decal anywhere its planar UVs fall outside the image, so nothing smears across the ball. */
function maskOutsideDecal(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <map_fragment>',
    /* glsl */ `
    #ifdef USE_MAP
      if (vMapUv.x < 0.0 || vMapUv.x > 1.0 || vMapUv.y < 0.0 || vMapUv.y > 1.0) discard;
    #endif
    #include <map_fragment>
    `,
  );
}
const decalCacheKey = () => 'moon-decal';

/**
 * A sphere shell whose UVs are a flat projection from the viewer: the logo lies on the ball like a
 * decal. The ball always turns to face the camera, so the decal is always the side you see.
 */
function useDecalGeometry() {
  const geometry = useMemo(() => {
    const geom = new THREE.SphereGeometry(MOON_RADIUS * 1.006, 48, 32);
    const position = geom.getAttribute('position');
    const uv = geom.getAttribute('uv');
    const half = MOON_RADIUS * DECAL_HALF_WIDTH;
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, 0.5 + position.getX(i) / (2 * half), 0.5 + position.getY(i) / (2 * half));
    }
    uv.needsUpdate = true;
    return geom;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

/** A repeatable hue (0-1) for a project with no usable logo colour, so each moon still gets its own colour. */
function hueFromText(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return ((hash >>> 0) % 360) / 360;
}

interface MoonTint {
  h: number;
  s: number;
}

/**
 * The logo's dominant colour: pixels are bucketed by hue and weighted by how saturated, bright and opaque
 * they are, so a navy-and-gold logo picks whichever of the two dominates and white/grey areas are ignored.
 * Returns null for a colourless (grey/white/black) logo.
 */
function dominantTint(image: unknown): MoonTint | null {
  try {
    const source = image as CanvasImageSource & { width: number; height: number };
    if (!source || !source.width || !source.height) return null;
    const size = 48;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(source, 0, 0, size, size);
    const { data } = g.getImageData(0, 0, size, size);
    const BINS = 24;
    const weight = new Float32Array(BINS);
    const satSum = new Float32Array(BINS);
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] / 255;
      if (a < 0.5) continue;
      const r = data[i] / 255;
      const gg = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const max = Math.max(r, gg, b);
      const min = Math.min(r, gg, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      if (sat < 0.25 || max < 0.2) continue;
      let hue = 0;
      const d = max - min;
      if (max === r) hue = ((gg - b) / d + 6) % 6;
      else if (max === gg) hue = (b - r) / d + 2;
      else hue = (r - gg) / d + 4;
      hue /= 6;
      const bin = Math.min(BINS - 1, Math.floor(hue * BINS));
      const w = sat * max * a;
      weight[bin] += w;
      satSum[bin] += sat * w;
    }
    let best = 0;
    for (let i = 1; i < BINS; i++) if (weight[i] > weight[best]) best = i;
    if (weight[best] < 4) return null;
    return { h: (best + 0.5) / BINS, s: Math.min(1, satSum[best] / weight[best]) };
  } catch {
    return null; // e.g. a tainted canvas
  }
}

const MOON_ROCK_URLS = ['/textures/2k_moon_albedo.jpg', '/textures/2k_moon_bump.jpg'];

function MoonBall({ decal, tint, seed }: { decal: THREE.Texture; tint: MoonTint; seed: string }) {
  const decalGeometry = useDecalGeometry();
  const [rockMap, rockBump] = useTexture(MOON_ROCK_URLS);
  const rockRef = useRef<THREE.Mesh>(null);
  useLayoutEffect(() => {
    rockMap.colorSpace = THREE.SRGBColorSpace;
    rockMap.anisotropy = 4;
    rockMap.needsUpdate = true;
  }, [rockMap]);
  const colors = useMemo(() => {
    // A muted wash of the logo colour over detailed rock, so the surface stays the star of the show.
    const sat = 0.3 + 0.35 * tint.s;
    return {
      base: new THREE.Color().setHSL(tint.h, sat, 0.68),
      glow: new THREE.Color().setHSL(tint.h, sat, 0.14),
      halo: '#' + new THREE.Color().setHSL(tint.h, Math.min(1, sat + 0.2), 0.72).getHexString(),
    };
  }, [tint]);
  // Each moon starts at its own angle and turns slowly, like a real body (the logo decal stays put).
  const spin = useMemo(() => hueFromText(seed) * Math.PI * 2, [seed]);
  useFrame((_, delta) => {
    if (rockRef.current) rockRef.current.rotation.y += delta * 0.12;
  });
  return (
    <>
      <mesh ref={rockRef} rotation={[0.3, spin, 0]}>
        <sphereGeometry args={[MOON_RADIUS, 64, 48]} />
        <meshStandardMaterial
          map={rockMap}
          bumpMap={rockBump}
          bumpScale={2.2}
          color={colors.base}
          emissive={colors.glow}
          emissiveMap={rockMap}
          emissiveIntensity={0.6}
          roughness={0.92}
          metalness={0}
        />
      </mesh>
      <mesh geometry={decalGeometry}>
        {/* Lit by the Sun, plus a little self-glow so the logo never goes black on the night side. */}
        <meshStandardMaterial
          map={decal}
          emissiveMap={decal}
          emissive="#ffffff"
          emissiveIntensity={0.45}
          alphaTest={0.5}
          roughness={0.8}
          metalness={0}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
          onBeforeCompile={maskOutsideDecal}
          customProgramCacheKey={decalCacheKey}
        />
      </mesh>
      <Atmosphere radius={MOON_RADIUS} scale={1.08} color={colors.halo} opacity={0.3} power={4} />
    </>
  );
}

function LogoFace({ url, title }: { url: string; title: string }) {
  const texture = useTexture(url);
  const maxAnisotropy = useThree((state) => state.gl.capabilities.getMaxAnisotropy());

  useLayoutEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, maxAnisotropy);
    texture.needsUpdate = true;
  }, [texture, maxAnisotropy]);

  const tint = useMemo(
    () => dominantTint(texture.image) ?? { h: hueFromText(title), s: 0.55 },
    [texture, title],
  );

  return <MoonBall decal={texture} tint={tint} seed={title} />;
}

/** Same ball with the project's initials, for a project that has no logo (or whose logo failed to load). */
function InitialsFace({ title }: { title: string }) {
  const tint = useMemo<MoonTint>(() => ({ h: hueFromText(title), s: 0.55 }), [title]);
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const g = canvas.getContext('2d');
    if (g) {
      g.strokeStyle = `hsl(${Math.round(tint.h * 360)} 55% 65%)`;
      g.lineWidth = 12;
      g.beginPath();
      g.arc(256, 256, 224, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = `hsl(${Math.round(tint.h * 360)} 60% 90%)`;
      g.font = 'bold 184px ui-monospace, Menlo, Consolas, monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const initials = title
        .split(/\s+/)
        .map((word) => word[0] ?? '')
        .join('')
        .slice(0, 2)
        .toUpperCase();
      g.fillText(initials, 256, 272);
    }
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [title, tint]);

  useEffect(() => () => texture.dispose(), [texture]);
  return <MoonBall decal={texture} tint={tint} seed={title} />;
}

function MoonFace({ project }: { project: ProjectItem }) {
  if (!project.logo) return <InitialsFace title={project.title} />;
  return (
    <SceneBoundary label={`${project.title} logo`} fallback={<InitialsFace title={project.title} />}>
      <Suspense fallback={null}>
        <LogoFace url={project.logo} title={project.title} />
      </Suspense>
    </SceneBoundary>
  );
}

interface ProjectMoonProps {
  project: ProjectItem;
  index: number;
  total: number;
  /** The Projects section is open. */
  active: boolean;
  /** This moon is the one the camera is following. */
  selected: boolean;
  clockRef: RefObject<number>;
  /** Shared registry of moon world positions, read by the camera rig. */
  moonPositions: RefObject<Record<string, THREE.Vector3>>;
  hoverRef: RefObject<number>;
  onSelect: (id: string) => void;
}

function ProjectMoon({
  project,
  index,
  total,
  active,
  selected,
  clockRef,
  moonPositions,
  hoverRef,
  onSelect,
}: ProjectMoonProps) {
  const orbitRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const lineMaterialRef = useRef<THREE.LineBasicMaterial>(null);
  const parentQuat = useMemo(() => new THREE.Quaternion(), []);
  const worldPos = useMemo(() => new THREE.Vector3(), []);
  const hover = useHover(hoverRef);
  const moonSpring = useMemo(
    () => ({
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      acc: new THREE.Vector3(),
      tmp: new THREE.Vector3(),
    }),
    [],
  );

  const { shell, slot, inShell, solo } = moonLayout(index, total);
  const radius = MOON_BASE_RADIUS + shell * MOON_RADIUS_STEP;
  const speed = (0.9 / (1 + shell * 0.35)) * (shell % 2 === 0 ? 1 : -1);
  const phase = solo
    ? (index / Math.max(total, 1)) * Math.PI * 2
    : (slot / Math.max(inShell, 1)) * Math.PI * 2 + shell * 0.8;
  const tilt = MOON_TILTS[shell % MOON_TILTS.length];

  const orbitGeometry = useMemo(() => {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      points.push(new THREE.Vector3(radius * Math.cos(a), 0, radius * Math.sin(a)));
    }
    return new THREE.BufferGeometry().setFromPoints(points);
  }, [radius]);
  useEffect(() => () => orbitGeometry.dispose(), [orbitGeometry]);

  useLayoutEffect(() => {
    const positions = moonPositions.current;
    positions[project.id] = worldPos;
    return () => {
      delete positions[project.id];
    };
  }, [moonPositions, project.id, worldPos]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, MAX_DT);
    const orbit = orbitRef.current;
    const body = bodyRef.current;
    if (!orbit || !body) return;

    const theta = phase + speed * clockRef.current;
    orbit.getWorldQuaternion(parentQuat).invert();

    // Orbit position first, so the world-space toys (black hole, shockwave) see where the moon really is.
    body.position.set(radius * Math.cos(theta), 0, radius * Math.sin(theta));
    body.updateWorldMatrix(true, false);
    body.getWorldPosition(worldPos);

    // Damped spring around the orbit: the black hole pulls on it, a shockwave kicks it, and it settles back.
    const spring = moonSpring;
    spring.acc.set(0, 0, 0);
    const hole = toyField.hole;
    if (hole.strength > 0.05) {
      spring.tmp.copy(hole.world).sub(worldPos);
      const d2 = spring.tmp.lengthSq();
      if (d2 < 64) {
        spring.acc.addScaledVector(spring.tmp.normalize(), (9 * hole.strength * hud.get().settings.gravityPull) / (d2 + 1));
        if (hole.strength > 0.5) toyField.influencedAt = performance.now();
      }
    }
    for (const shock of toyField.shocks) {
      if (!shock.active) continue;
      const dist = worldPos.length();
      if (shock.prev < dist && dist <= shock.radius) {
        spring.vel.addScaledVector(spring.tmp.copy(worldPos).normalize(), 1.7);
      }
    }
    spring.vel.addScaledVector(spring.acc, dt);
    spring.vel.multiplyScalar(Math.exp(-2.4 * dt));
    spring.vel.addScaledVector(spring.pos, -6 * dt);
    spring.pos.addScaledVector(spring.vel, dt);
    if (spring.pos.lengthSq() > 0.64) spring.pos.setLength(0.8);
    if (spring.pos.lengthSq() > 1e-8) {
      // The orbit group is tilted, so the world-space offset is rotated into its local frame.
      body.position.add(spring.tmp.copy(spring.pos).applyQuaternion(parentQuat));
    }

    // Face the camera, so the logo side is always the side you see.
    body.quaternion.copy(parentQuat).multiply(state.camera.quaternion);

    const target = selected ? 1.25 : hover.ref.current ? 1.12 : 1;
    body.scale.setScalar(THREE.MathUtils.damp(body.scale.x, target, 6, dt));

    // Force the world matrix to be current before the camera rig reads it this frame.
    body.updateWorldMatrix(true, false);
    body.getWorldPosition(worldPos);

    const line = lineMaterialRef.current;
    if (line) line.opacity = THREE.MathUtils.damp(line.opacity, active ? 0.3 : 0.14, 4, dt);
  });

  return (
    <group ref={orbitRef} rotation={[tilt, 0, tilt * 0.5]}>
      {/* One orbit line per shell, drawn by the shell's first moon. */}
      {slot === 0 && (
        <lineLoop geometry={orbitGeometry}>
          <lineBasicMaterial ref={lineMaterialRef} color="#a1a1aa" transparent opacity={0.14} />
        </lineLoop>
      )}
      <group ref={bodyRef}>
        <MoonFace project={project} />
        <HitTarget
          radius={MOON_RADIUS * 2.8}
          label={project.title.toUpperCase()}
          hover={hover}
          onSelect={() => onSelect(project.id)}
        />
      </group>
    </group>
  );
}

interface OrbitNodeProps {
  node: CelestialNode;
  textures: SceneTextures;
  active: boolean;
  activeProject: string | null;
  paused: boolean;
  clockRef: RefObject<number>;
  seed: number;
  hoverRef: RefObject<number>;
  moonPositions: RefObject<Record<string, THREE.Vector3>>;
  onSelectSection: (section: NodeSectionId) => void;
  onSelectProject: (id: string) => void;
}

const RING_SEGMENTS = 160;

function OrbitNode({
  node,
  textures,
  active,
  activeProject,
  paused,
  clockRef,
  seed,
  hoverRef,
  moonPositions,
  onSelectSection,
  onSelectProject,
}: OrbitNodeProps) {
  const style = PLANET_STYLES[node.id];
  // Planets use a local dummy ref so hovering them does NOT slow the global clock —
  // only moon-hover (which needs a steady aim) slows things down.
  const planetHoverRef = useRef(0);
  const hover = useHover(planetHoverRef);
  const bodyRef = useRef<THREE.Group>(null);
  const planetRef = useRef<THREE.Mesh>(null);
  const cloudRef = useRef<THREE.Mesh>(null);
  const pathMaterialRef = useRef<THREE.LineBasicMaterial>(null);
  const moonsRef = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const glowPos = useMemo(() => new THREE.Vector3(), []);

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
    () => (style.nightLights ? createNightLitMaterial(surface, textures.homeNight, textures.homeBump) : null),
    [style.nightLights, surface, textures.homeNight, textures.homeBump],
  );
  useEffect(() => () => nightMaterial?.dispose(), [nightMaterial]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_DT);

    const [x, y, z] = orbitLocalPosition(node, clockRef.current);
    const body = bodyRef.current;
    if (body) {
      body.position.set(x, y, z);
      body.scale.setScalar(
        THREE.MathUtils.damp(body.scale.x, active ? 1.45 : hover.ref.current ? 1.15 : 1, 5, dt),
      );
    }
    // Moons ride along with the planet but keep their own size when it swells.
    moonsRef.current?.position.set(x, y, z);

    if (!paused) {
      if (planetRef.current) planetRef.current.rotation.y += dt * style.spin;
      if (cloudRef.current) cloudRef.current.rotation.y += dt * style.spin * 1.35;
    }

    const path = pathMaterialRef.current;
    if (path) path.opacity = THREE.MathUtils.damp(path.opacity, active ? 0.55 : 0.14, 4, dt);

    // The Sun's shockwave briefly lights the planet as its front sweeps past.
    const glow = glowRef.current;
    if (glow) {
      let level = 0;
      if (body) {
        let measured = false;
        for (const shock of toyField.shocks) {
          if (!shock.active) continue;
          if (!measured) {
            body.getWorldPosition(glowPos);
            measured = true;
          }
          const off = (glowPos.length() - shock.radius) / 1.8;
          level = Math.max(level, Math.exp(-off * off) * shock.alpha);
        }
      }
      glow.visible = level > 0.01;
      if (glow.visible) (glow.material as THREE.MeshBasicMaterial).opacity = level * 0.6;
    }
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
          <group rotation={[0, 0, style.tilt]}>
            <mesh ref={planetRef}>
              <sphereGeometry args={[node.size, 64, 64]} />
              {style.glow ? (
                <meshStandardMaterial
                  map={surface}
                  bumpMap={textures[style.glow.bump]}
                  bumpScale={style.glow.bumpScale}
                  emissive="#ffffff"
                  emissiveMap={textures[style.glow.emissive]}
                  emissiveIntensity={style.glow.intensity}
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
                  alphaMap={textures.homeClouds}
                  transparent
                  depthWrite={false}
                  roughness={1}
                  metalness={0}
                />
              </mesh>
            )}

          </group>

          <HitTarget
            radius={node.size * (1.8)}
            label={node.label}
            hover={hover}
            onSelect={() => onSelectSection(node.id)}
          />

          {/* Shockwave flash overlay (opacity driven in useFrame) */}
          <mesh ref={glowRef} visible={false}>
            <sphereGeometry args={[node.size * 1.012, 32, 24]} />
            <meshBasicMaterial
              color="#ffe9c9"
              transparent
              opacity={0}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              fog={false}
            />
          </mesh>

          {/* Fresnel limb scattering - pale silver-ice */}
          <Atmosphere
            radius={node.size}
            scale={1.028}
            color={style.atmosphereColor ?? '#e4e4e7'}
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
              total={projects.length}
              active={active}
              selected={activeProject === project.id}
              clockRef={clockRef}
              moonPositions={moonPositions}
              hoverRef={hoverRef}
              onSelect={onSelectProject}
            />
          ))}
        </group>
      )}
    </group>
  );
}

/**
 * Mounted beside the textured bodies inside <Suspense>. Pre-compiles shaders, then waits until
 * every loader is idle AND the frame rate has settled before reporting ready, so the loading
 * screen covers the first-use hitches (shader compiles, texture uploads, logo loads).
 */
function ReadySignal({ onReady }: { onReady?: () => void }) {
  const { gl, scene, camera } = useThree();
  const state = useRef({ frames: 0, smooth: 0, fired: false, idleSince: 0 });

  useEffect(() => {
    try {
      gl.compile(scene, camera);
    } catch {
      /* pre-warm is best effort */
    }
  }, [gl, scene, camera]);

  useFrame((_, delta) => {
    const st = state.current;
    if (st.fired) return;
    st.frames += 1;
    st.smooth = st.frames === 1 ? delta : st.smooth * 0.85 + delta * 0.15;
    const now = performance.now();
    // Read the loader store directly: subscribing would set state while other components render.
    const active = useProgress.getState().active;
    if (active) st.idleSince = 0;
    else if (st.idleSince === 0) st.idleSince = now;
    const idle = st.idleSince !== 0 && now - st.idleSince > 400;
    const smooth = st.frames >= 24 && (st.smooth < 0.045 || st.frames >= 90); // settled ~22fps+, or give up after ~90 frames
    if (idle && smooth) {
      st.fired = true;
      onReady?.();
    }
  });
  return null;
}

/** Everything that needs textures; mounted inside <Suspense> so the HUD never waits for it. */
function Planets({
  activeSection,
  activeProject,
  paused,
  clockRef,
  hoverRef,
  moonPositions,
  onSelectSection,
  onSelectProject,
}: {
  activeSection: SectionId;
  activeProject: string | null;
  paused: boolean;
  clockRef: RefObject<number>;
  hoverRef: RefObject<number>;
  moonPositions: RefObject<Record<string, THREE.Vector3>>;
  onSelectSection: (section: NodeSectionId) => void;
  onSelectProject: (id: string) => void;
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
          activeProject={activeProject}
          paused={paused}
          clockRef={clockRef}
          seed={3000 + i * 77}
          hoverRef={hoverRef}
          moonPositions={moonPositions}
          onSelectSection={onSelectSection}
          onSelectProject={onSelectProject}
        />
      ))}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Cursor trail - dense icy comet stream                                     */
/* -------------------------------------------------------------------------- */

const TRAIL_COUNT = 180;
const TRAIL_DEPTH = 14;

const TRAIL_VERTEX = /* glsl */ `
  uniform float uPixelRatio;
  attribute float aLife;
  attribute float aSize;
  attribute vec3 aTint;
  varying float vLife;
  varying vec3 vTint;

  void main() {
    vLife = aLife;
    vTint = aTint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (12.0 / max(-mv.z, 0.1)) * (0.6 + 0.4 * aLife);
    gl_Position = projectionMatrix * mv;
  }
`;
// Faint motes in the same warm/cool dust tones as the drifting dust: a small core with a soft halo.
const TRAIL_FRAGMENT = /* glsl */ `
  uniform float uBrightness;
  varying float vLife;
  varying vec3 vTint;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    float shape = exp(-d * d * 9.0) + exp(-d * d * 2.6) * 0.2;
    float a = shape * vLife * 0.85 * uBrightness;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vTint * a, 1.0);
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
    const tints = new Float32Array(TRAIL_COUNT * 3);
    for (let i = 0; i < TRAIL_COUNT; i++) {
      sizes[i] = 5 + Math.pow(rand(), 2) * 7;
      const pick = rand();
      const t = pick < 0.5 ? [1, 0.78, 0.55] : pick < 0.78 ? [1, 0.66, 0.6] : [0.7, 0.8, 1];
      tints.set(t, i * 3);
    }
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aTint', new THREE.BufferAttribute(tints, 3));

    const material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: 1 }, uBrightness: { value: 1 } },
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
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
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

    const brightness = hud.get().settings.trailBrightness;
    material.uniforms.uBrightness.value = brightness;

    if (!paused && pointer.active && brightness > 0.01) {
      const dx = pointer.x - sim.lastX;
      const dy = pointer.y - sim.lastY;
      if (!sim.hasLast || dx * dx + dy * dy > 0.000015) {
        sim.lastX = pointer.x;
        sim.lastY = pointer.y;
        sim.hasLast = true;

        const camera = state.camera;
        sim.tmp.set(pointer.x, pointer.y, 0.5).unproject(camera);
        sim.tmp.sub(camera.position).normalize().multiplyScalar(TRAIL_DEPTH).add(camera.position);

        // The cursor sweeps through a haze of dust: a couple of motes per tick are knocked sideways
        // (and dragged a little along the motion), then they drift and slow down.
        const speed = Math.sqrt(dx * dx + dy * dy);
        const push = Math.min(1, speed * 30) * 1.1;
        const len = speed > 1e-6 ? 1 / speed : 0;
        sim.right.setFromMatrixColumn(camera.matrixWorld, 0);
        sim.up.setFromMatrixColumn(camera.matrixWorld, 1);
        const mx = dx * len; // motion direction on screen
        const my = dy * len;
        const count = speed > 0.02 ? 3 : 2;
        for (let n = 0; n < count; n++) {
          const i = sim.head;
          sim.head = (i + 1) % TRAIL_COUNT;
          const spread = 0.35;
          positions[i * 3] = sim.tmp.x + (Math.random() - 0.5) * spread;
          positions[i * 3 + 1] = sim.tmp.y + (Math.random() - 0.5) * spread;
          positions[i * 3 + 2] = sim.tmp.z + (Math.random() - 0.5) * spread;
          const side = (Math.random() - 0.5) * 2 * push;       // perpendicular to the motion
          const along = push * 0.3 * Math.random();
          const vx = -my * side + mx * along + (Math.random() - 0.5) * 0.12;
          const vy = mx * side + my * along + (Math.random() - 0.5) * 0.12;
          velocities[i * 3] = sim.right.x * vx + sim.up.x * vy;
          velocities[i * 3 + 1] = sim.right.y * vx + sim.up.y * vy;
          velocities[i * 3 + 2] = sim.right.z * vx + sim.up.z * vy + (Math.random() - 0.5) * 0.1;
          life[i] = 0.85 + Math.random() * 0.15;
        }
        dirty = true;
      }
    }

    for (let i = 0; i < TRAIL_COUNT; i++) {
      if (life[i] > 0) {
        life[i] = Math.max(0, life[i] - dt * 0.6);
        const drag = Math.exp(-1.5 * dt);
        velocities[i * 3] *= drag;
        velocities[i * 3 + 1] *= drag;
        velocities[i * 3 + 2] *= drag;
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
/** Half the orbit span (world units) that must fit along the long screen axis in the portrait overview. */
const ROLLED_HALF_EXTENT = 25;
/** Roll of the portrait overview: a quarter turn plus a little, so the orbits lean top-left to bottom-right like desktop. */
const ROLLED_ANGLE = Math.PI / 2 + 0.77;
/** Width of the ContentDrawer on wide screens (30rem) plus its right margin, in px. */
const DRAWER_WIDTH_PX = 496;
/** Inspection distance for planets, tuned to show the full disc with breathing room. */
const INSPECT_DISTANCE = 5.5;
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
  activeProject,
  paused,
  clockRef,
  moonPositions,
}: {
  activeSection: SectionId;
  activeProject: string | null;
  paused: boolean;
  clockRef: RefObject<number>;
  moonPositions: RefObject<Record<string, THREE.Vector3>>;
}) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  /** 0 = upright, 1 = rolled a quarter turn (portrait overview), animated. */
  const roll = useRef(0);
  const rollTarget = useRef<number | null>(null);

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

  // Priority 1 (> default 0) guarantees this runs AFTER all planet/moon useFrames,
  // so moonPositions always holds the current-frame world position when we read it.
  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_DT);
    const aspect = size.width / Math.max(size.height, 1);
    // Phones held sideways are short but wide: they get the same side-panel framing as desktop.
    const landscapePhone = size.width > size.height && size.height <= 500;
    const wide = size.width >= 1024 || landscapePhone;
    const drawerPx = size.width >= 1024 ? DRAWER_WIDTH_PX : Math.min(352, size.width * 0.48);
    const fit = aspect < 1.4 ? Math.min(1.4 / aspect, 2.2) : 1;

    // The system is wide, so on a tall phone screen the overview turns a quarter turn: the long axis of
    // the orbits then runs down the screen instead of being squeezed across it.
    const portrait = aspect < 0.85;
    const wantRoll = portrait && activeSection === 'overview' ? 1 : 0;
    // First frame: start already rolled (no spin on load). After that it eases with the camera.
    if (rollTarget.current === null) roll.current = wantRoll;
    rollTarget.current = wantRoll;
    roll.current += (wantRoll - roll.current) * (1 - Math.exp(-dt * 2.4));
    const angle = roll.current * ROLLED_ANGLE;
    camera.up.set(Math.sin(angle), Math.cos(angle), 0);
    const vHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const rolledFit = Math.max(1, ROLLED_HALF_EXTENT / (vHalf * OVERVIEW_POSITION.length()));

    const { desiredPos, desiredLook, nodePos, outward, sunDir, tangent, camDir, forward, right } = scratch;
    const node = activeSection === 'overview' ? null : nodesById[activeSection];

    if (node) {
      // -----------------------------------------------------------------------
      // Moon focus: read the live world-space position directly from the shared
      // Vector3 that ProjectMoon writes into each frame.  We approach from a
      // direction that is *away* from the parent planet so the planet never
      // occludes the moon, and we skip the drawer-framing offset so the moon
      // lands exactly at screen centre.
      // -----------------------------------------------------------------------
      const moonPosVec = activeProject ? moonPositions.current[activeProject] : undefined;

      if (moonPosVec) {
        // Target: the moon itself.
        nodePos.copy(moonPosVec);

        // Parent planet world position (apply the same system tilt).
        const [px, py, pz] = orbitPosition(node, clockRef.current);
        const planetPos = sunDir.set(px, py, pz).applyEuler(SYSTEM_ROTATION); // reuse sunDir temporarily

        // Approach from the direction *away* from the planet so it stays behind
        // the camera and can never clip into view.
        const awayFromPlanet = tangent.copy(nodePos).sub(planetPos);
        if (awayFromPlanet.lengthSq() < 0.0001) awayFromPlanet.set(0, 0, 1);
        awayFromPlanet.normalize();

        const distance = MOON_FOCUS_DISTANCE * (wide ? 1 : Math.min(fit, 1.5));
        desiredPos.copy(nodePos).addScaledVector(awayFromPlanet, distance);
        // Small upward tilt so the moon sits in the upper-centre of the frame.
        desiredPos.y += distance * 0.18;

        // Look straight at the moon — no drawer offset for moon focus.
        desiredLook.copy(nodePos);
      } else {
        // -----------------------------------------------------------------------
        // Planet focus: same phase-angle approach as before.
        // -----------------------------------------------------------------------
        const [nx, ny, nz] = orbitPosition(node, clockRef.current);
        nodePos.set(nx, ny, nz).applyEuler(SYSTEM_ROTATION);

        outward.set(nodePos.x, 0, nodePos.z);
        if (outward.lengthSq() < 0.0001) outward.set(0, 0, 1);
        outward.normalize();

        const baseDistance = FOCUS_DISTANCE[node.id];
        const distance = baseDistance * (wide ? 1 : Math.min(fit, 1.5));
        const framing = distance / FRAMING_REFERENCE_DISTANCE;

        sunDir.copy(nodePos).negate().normalize();
        tangent.crossVectors(WORLD_UP, outward).normalize();
        camDir
          .copy(sunDir)
          .multiplyScalar(Math.cos(INSPECT_PHASE_ANGLE))
          .addScaledVector(tangent, Math.sin(INSPECT_PHASE_ANGLE));
        desiredPos.copy(nodePos).addScaledVector(camDir, distance);
        desiredPos.y += 2.6 * framing;
        desiredLook.copy(nodePos);

        // Shift the lookAt target so the planet frames in the open space left of the drawer.
        forward.copy(nodePos).sub(desiredPos).normalize();
        right.crossVectors(forward, WORLD_UP).normalize();
        const halfHeight = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * distance;
        if (wide) {
          const drawerShare = Math.min(drawerPx / size.width, 0.5);
          desiredLook.addScaledVector(right, halfHeight * aspect * drawerShare);
        } else {
          desiredLook.y -= halfHeight * drawerSheet.frac * 0.95;
        }
      }
    } else {
      desiredPos.copy(OVERVIEW_POSITION).multiplyScalar(portrait ? rolledFit : fit);
      desiredLook.set(0, 0, 0);
      if (landscapePhone) {
        // Intro text sits on the left of a short landscape screen: push the system to the right of it.
        const halfWidth = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * desiredPos.length() * aspect;
        desiredLook.x = -halfWidth * 0.3;
      }
    }

    if (!scratch.ready) {
      camera.position.copy(desiredPos);
      scratch.look.copy(desiredLook);
      scratch.ready = true;
    } else {
      // Moon focus: snap position faster so the camera tracks the orbiting moon
      // without drifting; look lerps at the same faster rate so it stays centred.
      // Planet focus: ease in slowly, then tighten the follow rate as the
      // camera arrives so a moving planet can't leave it behind.
      const gap = camera.position.distanceTo(desiredPos);
      const arrive = 1 - THREE.MathUtils.smoothstep(gap, 2, 12);
      const posSpeed = moonPositions.current[activeProject ?? ''] ? 4.5 : node ? 2.4 + 6 * arrive : 2.4;
      camera.position.lerp(desiredPos, 1 - Math.exp(-dt * posSpeed));
      scratch.look.lerp(desiredLook, 1 - Math.exp(-dt * (posSpeed * 1.25)));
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
  activeProject,
  onSelectSection,
  onSelectProject,
  onReady,
}: SpaceCanvasProps) {
  const internalPointerRef = useRef<PointerState>({ x: 0, y: 0, active: false });
  /** How many planets/moons are under the pointer (orbits slow down while it is > 0). */
  const hoverRef = useRef(0);
  /** World positions of the project moons, filled in by the moons and read by the camera. */
  const moonPositions = useRef<Record<string, THREE.Vector3>>({});
  const pointerRef = externalPointerRef ?? internalPointerRef;
  const [lowPower, setLowPower] = useState(false);
  /** Background stars, shared with the constellation tool. */
  const starsRef = useRef<StarData | null>(null);
  const { settings } = useHud();
  // "Orbital Motion: Paused" stops the sim clock (planets + moons); PAUSE FX still stops everything ambient.
  const clockPaused = paused || settings.motion === 'paused';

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
    <div className="fixed inset-0 z-0" aria-hidden="true" onContextMenu={(event) => event.preventDefault()}>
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
          <SimClock paused={clockPaused} clockRef={clockRef} hoverRef={hoverRef} />

          {/* Procedural backdrop renders immediately... */}
          <DeepNebulae />
          <Starfield paused={paused} starsRef={starsRef} />

          {/* ...the textured bodies stream in once their images arrive. */}
          <SceneBoundary label="planet textures">
            <Suspense fallback={null}>
              <Planets
                activeSection={activeSection}
                activeProject={activeProject}
                paused={paused}
                clockRef={clockRef}
                hoverRef={hoverRef}
                moonPositions={moonPositions}
                onSelectSection={onSelectSection}
                onSelectProject={onSelectProject}
              />
              <ReadySignal onReady={onReady} />
            </Suspense>
          </SceneBoundary>

          <SpaceToys starsRef={starsRef} paused={paused} />

          {!lowPower && <CursorTrail pointerRef={pointerRef} paused={paused} />}

          <CameraRig
            activeSection={activeSection}
            activeProject={activeProject}
            paused={paused}
            clockRef={clockRef}
            moonPositions={moonPositions}
          />
        </Canvas>
      </SceneBoundary>
    </div>
  );
}
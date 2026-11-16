import type {
  CelestialNode,
  ContactLink,
  NodeSectionId,
  ProjectItem,
  SectionId,
  TechCategory,
} from '@/types/portfolio';

/* -------------------------------------------------------------------------- */
/*  Profile (sample content - replace with your own)                          */
/* -------------------------------------------------------------------------- */

export const profile = {
  name: 'Carl Wayne Oliva',
  callsign: 'CW-OLIVA',
  role: 'Full-Stack & Computer Vision Engineer',
  tagline:
    'Engineering high-reliability full-stack applications, real-time computer vision systems, and interactive 3D WebGL experiences.',
  status: 'OPEN TO NEW MISSIONS',
} as const;

/* -------------------------------------------------------------------------- */
/*  Navigation                                                                */
/* -------------------------------------------------------------------------- */

export const SECTION_LABELS: Record<SectionId, string> = {
  overview: 'OVERVIEW',
  projects: 'PROJECTS',
  skills: 'TECH STACK',
  about: 'ABOUT',
  contact: 'CONTACT',
};

export const SECTION_ORDER: readonly SectionId[] = [
  'overview',
  'projects',
  'skills',
  'about',
  'contact',
];

/* -------------------------------------------------------------------------- */
/*  Orbital mechanics (shared by the 3D scene and the telemetry panel)        */
/* -------------------------------------------------------------------------- */

/** Converts scene-units/second into a believable-looking "km/s" readout. */
export const VELOCITY_SCALE = 4.9;

type OrbitParams = Pick<
  CelestialNode,
  'orbitRadius' | 'minorRatio' | 'speed' | 'inclination' | 'phase'
>;

/**
 * Position inside the orbital plane (before the plane is tilted).
 * The ring group in the scene applies the inclination as a rotation.x.
 */
export function orbitLocalPosition(
  node: OrbitParams,
  t: number,
): [number, number, number] {
  const theta = node.phase + node.speed * t;
  const a = node.orbitRadius;
  const b = a * node.minorRatio;
  return [a * Math.cos(theta), 0, b * Math.sin(theta)];
}

/** World-space position of a node at simulation time `t` (seconds). */
export function orbitPosition(
  node: OrbitParams,
  t: number,
): [number, number, number] {
  const [x, , z] = orbitLocalPosition(node, t);
  const c = Math.cos(node.inclination);
  const s = Math.sin(node.inclination);
  // Rotation about the X axis - identical to THREE's `rotation.x`.
  return [x, -z * s, z * c];
}

/** Instantaneous orbital velocity in simulated km/s. */
export function orbitVelocity(node: OrbitParams, t: number): number {
  const theta = node.phase + node.speed * t;
  const a = node.orbitRadius;
  const b = a * node.minorRatio;
  return (
    Math.abs(node.speed) *
    Math.hypot(a * Math.sin(theta), b * Math.cos(theta)) *
    VELOCITY_SCALE
  );
}

/* -------------------------------------------------------------------------- */
/*  Celestial nodes                                                           */
/* -------------------------------------------------------------------------- */

type RawNode = Omit<CelestialNode, 'position'>;

const rawNodes: RawNode[] = [
  {
    id: 'projects',
    label: 'PROJECTS',
    codename: 'PRJ-A',
    orbitRadius: 5,
    minorRatio: 0.8,
    speed: 0.32,
    inclination: 0.12,
    phase: 0.6,
    color: '#22D3EE',
    size: 0.62,
  },
  {
    id: 'skills',
    label: 'TECH STACK',
    codename: 'STK-B',
    orbitRadius: 7.5,
    minorRatio: 0.82,
    speed: 0.24,
    inclination: -0.16,
    phase: 2.4,
    color: '#818CF8',
    size: 0.55,
  },
  {
    id: 'about',
    label: 'ABOUT',
    codename: 'ABT-C',
    orbitRadius: 10,
    minorRatio: 0.8,
    speed: 0.18,
    inclination: 0.2,
    phase: 4.1,
    color: '#67E8F9',
    size: 0.5,
  },
  {
    id: 'contact',
    label: 'CONTACT',
    codename: 'CMS-D',
    orbitRadius: 12.5,
    minorRatio: 0.78,
    speed: 0.13,
    inclination: -0.12,
    phase: 5.4,
    color: '#A5B4FC',
    size: 0.46,
  },
];

export const celestialNodes: CelestialNode[] = rawNodes.map((node) => ({
  ...node,
  position: orbitPosition(node, 0),
}));

export const nodesById = Object.fromEntries(
  celestialNodes.map((node) => [node.id, node]),
) as Record<NodeSectionId, CelestialNode>;

/* -------------------------------------------------------------------------- */
/*  Projects                                                                  */
/* -------------------------------------------------------------------------- */

export const projects: ProjectItem[] = [
  {
    id: 'bark-review-kit',
    title: 'BARK (Board Assessment Review Kit)',
    tagline: 'Full-stack academic review & mock board examination telemetry system.',
    description:
      'A comprehensive mock board examination platform featuring question banks, adaptive test modes, real-time analytics, and LaTeX equation rendering. Integrated with Cloudflare R2 for fast asset delivery and Supabase PostgreSQL for persistent state.',
    stack: ['Next.js App Router', 'React', 'PostgreSQL (Supabase)', 'Cloudflare R2', 'MathLive', 'Tailwind CSS'],
    metrics: [
      { label: 'Latency', value: '<60ms' },
      { label: 'Storage', value: 'Cloudflare R2' },
      { label: 'Math Engine', value: 'LaTeX/MathLive' },
    ],
    liveUrl: 'https://example.com/bark',
    githubUrl: 'https://github.com/CarlWayneOliva/bark',
  },
  {
    id: 'dark-pattern-detector',
    title: 'On-Device Dark Pattern Detector',
    tagline: 'Real-time UI deceptive design detection powered by on-device computer vision.',
    description:
      'Undergraduate CS capstone system deploying YOLOv11n object detection models quantized for mobile hardware via TensorFlow Lite. Features temporal heuristics and bounding box regression to identify deceptive UI patterns live on Android displays without cloud round-trips.',
    stack: ['YOLOv11n', 'TensorFlow Lite', 'Python', 'Android SDK', 'Computer Vision', 'PyTorch'],
    metrics: [
      { label: 'Inference', value: '~24ms' },
      { label: 'Model', value: 'YOLOv11n TFLite' },
      { label: 'Architecture', value: 'On-Device' },
    ],
    liveUrl: 'https://example.com/dark-pattern-detector',
    githubUrl: 'https://github.com/CarlWayneOliva/dark-pattern-detector',
  },
  {
    id: 'orbital-3d-portfolio',
    title: 'Interactive 3D Orbital Portfolio',
    tagline: 'Procedural WebGL aerospace telemetry and interactive stellar systems.',
    description:
      'High-performance 3D portfolio featuring rim-lit celestial mechanics, asteroid belts, orbital inclination, reactive telemetry waveforms, and micro-particle comet cursor trails engineered with React Three Fiber, Three.js, and Next.js 16.',
    stack: ['Next.js 16', 'React Three Fiber', 'Three.js', 'TypeScript', 'Tailwind CSS', 'Framer Motion'],
    metrics: [
      { label: 'Target FPS', value: '60 FPS' },
      { label: 'Shaders', value: 'Custom GLSL' },
      { label: 'Aesthetics', value: 'Aerospace HUD' },
    ],
    liveUrl: 'https://carlwayneoliva.dev',
    githubUrl: 'https://github.com/CarlWayneOliva/portfolio',
  },
];

/* -------------------------------------------------------------------------- */
/*  Tech stack                                                                */
/* -------------------------------------------------------------------------- */

export const techStack: TechCategory[] = [
  {
    name: 'CORE & CV',
    items: ['TypeScript', 'Python', 'PyTorch', 'TensorFlow Lite', 'YOLOv11', 'OpenCV'],
  },
  {
    name: 'FRONTEND & 3D',
    items: ['Next.js 16', 'React', 'Three.js', 'React Three Fiber', 'Tailwind CSS', 'Framer Motion'],
  },
  {
    name: 'BACKEND & CLOUD',
    items: ['Node.js', 'FastAPI', 'PostgreSQL (Supabase)', 'Cloudflare R2', 'REST / gRPC'],
  },
  {
    name: 'TOOLING & DEVOPS',
    items: ['Git', 'Docker', 'Android Studio', 'Vercel', 'Linux', 'JetBrains'],
  },
];

/* -------------------------------------------------------------------------- */
/*  About                                                                     */
/* -------------------------------------------------------------------------- */

export const about = {
  summary: [
    'I am a Full-Stack and Computer Vision Engineer specializing in reliable web architectures, edge AI inference, and interactive WebGL telemetry interfaces.',
    'Based in Laguna, Philippines, I bridge robust backends and machine learning pipelines with high-fidelity, responsive client-side experiences.',
  ],
  facts: [
    { label: 'ROLE', value: profile.role },
    { label: 'LOCATION', value: 'Laguna, Philippines' },
    { label: 'EXPERIENCE', value: 'Full-Stack & CV' },
    { label: 'FOCUS', value: 'Next.js, Python, YOLO, 3D WebGL' },
  ],
} as const;

/* -------------------------------------------------------------------------- */
/*  Contact                                                                   */
/* -------------------------------------------------------------------------- */

export const contactLinks: ContactLink[] = [
  {
    label: 'EMAIL',
    value: 'carlwayneoliva@gmail.com',
    href: 'mailto:carlwayneoliva@gmail.com',
  },
  {
    label: 'GITHUB',
    value: 'github.com/CarlWayneOliva',
    href: 'https://github.com/CarlWayneOliva',
  },
  {
    label: 'LINKEDIN',
    value: 'linkedin.com/in/carlwayneoliva',
    href: 'https://www.linkedin.com/in/carlwayneoliva',
  },
];

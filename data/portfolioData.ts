import type {
  CelestialNode,
  ContactLink,
  NodeSectionId,
  ProjectItem,
  SectionId,
  TechCategory,
} from '@/types/portfolio';

/* -------------------------------------------------------------------------- */
/*  Profile                                                                   */
/* -------------------------------------------------------------------------- */

export const profile = {
  name: 'Carl Wayne Oliva',
  callsign: 'COLIVA-01',
  role: 'Full-Stack Software Engineer',
  tagline:
    'I build full-stack web applications, offline-first systems, and on-device computer vision pipelines.',
  status: 'OPEN TO INTERNSHIP & DEV ROLES',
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
- Position inside the orbital plane (before the plane is tilted).
- The ring group in the scene applies the inclination as a rotation.x.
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
    orbitRadius: 6.5,
    minorRatio: 0.8,
    speed: 0.3,
    inclination: 0.12,
    phase: 0.6,
    color: '#e4e4e7',
    size: 0.78,   // was 0.46 — bigger planet
  },
  {
    id: 'skills',
    label: 'TECH STACK',
    codename: 'STK-B',
    orbitRadius: 11,
    minorRatio: 0.82,
    speed: 0.2,
    inclination: -0.16,
    phase: 2.4,
    color: '#d4d4d8',
    size: 0.88,   // was 0.52
  },
  {
    id: 'about',
    label: 'ABOUT',
    codename: 'ABT-C',
    orbitRadius: 15.5,
    minorRatio: 0.8,
    speed: 0.15,
    inclination: 0.2,
    phase: 4.1,
    color: '#b4b4bb',
    size: 0.72,   // was 0.36
  },
  {
    id: 'contact',
    label: 'CONTACT',
    codename: 'CMS-D',
    orbitRadius: 20,
    minorRatio: 0.78,
    speed: 0.11,
    inclination: -0.12,
    phase: 5.4,
    color: '#a1a1aa',
    size: 0.65,   // was 0.32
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
    id: 'bark',
    title: 'BARK (Board Assessment Review Kit)',
    tagline: 'Role-scoped mock board exam and academic resource platform.',
    description:
      'A full-stack assessment portal built for National University Laguna featuring LaTeX math question authoring, approval workflows, and target-audience academic document sharing backed by Cloudflare R2.',
    stack: ['Next.js', 'TypeScript', 'Tailwind CSS', 'PostgreSQL', 'Cloudflare R2'],
    metrics: [
      { label: 'Storage', value: 'Cloudflare R2' },
      { label: 'Editor', value: 'MathLive LaTeX' },
      { label: 'Access', value: 'Role-Scoped' },
    ],
    liveUrl: 'https://example.com/bark',
    githubUrl: 'https://github.com/your-handle/bark',
    logo: '/textures/bulldog.png',
  },
  {
    id: 'ddpds',
    title: 'On-Device Dark Pattern Detection (DDPDS)',
    tagline: 'Real-time mobile UI dark pattern detection running locally on Android.',
    description:
      'Senior Computer Science thesis system trained on a custom 2,509-image, 10-class UI element benchmark (Dataset V6) and profiled for low-latency, privacy-preserving on-device inference.',
    stack: ['Python', 'Computer Vision', 'Android', 'ADB Profiling'],
    metrics: [
      { label: 'Dataset', value: '2,509 imgs' },
      { label: 'Classes', value: '10 UI types' },
      { label: 'Inference', value: 'On-Device' },
    ],
    liveUrl: 'https://example.com/ddpds',
    githubUrl: 'https://github.com/your-handle/ddpds',
  },
  {
    id: 'family-schedule',
    title: 'Family Schedule PWA',
    tagline: 'Offline-first household rotation scheduler with automated persistence.',
    description:
      'A progressive web app calculating dynamic chore and schedule rotations with a Next.js interface, offline caching, and automated GitHub Actions cron workflows synced to Supabase.',
    stack: ['Next.js', 'React', 'Supabase', 'PWA', 'GitHub Actions'],
    metrics: [
      { label: 'Mode', value: 'Offline-First' },
      { label: 'Sync', value: 'Cron + Supabase' },
      { label: 'Install', value: 'Full PWA' },
    ],
    liveUrl: 'https://example.com/family-schedule',
    githubUrl: 'https://github.com/your-handle/family-schedule',
  },
];

/* -------------------------------------------------------------------------- */
/*  Tech stack                                                                */
/* -------------------------------------------------------------------------- */

export const techStack: TechCategory[] = [
  {
    name: 'LANGUAGES',
    items: ['TypeScript', 'JavaScript', 'Python', 'SQL'],
  },
  {
    name: 'FRONTEND',
    items: ['React', 'Next.js (App Router)', 'Three.js / R3F', 'Tailwind CSS', 'PWA'],
  },
  {
    name: 'BACKEND & DATA',
    items: ['Node.js', 'Express', 'PostgreSQL', 'Supabase', 'MongoDB'],
  },
  {
    name: 'CLOUD & TOOLS',
    items: ['Cloudflare R2', 'GitHub Actions', 'ADB / Profiling', 'Linux / Bash'],
  },
];

/* -------------------------------------------------------------------------- */
/*  About                                                                     */
/* -------------------------------------------------------------------------- */

export const about = {
  summary: [
    'I am a 4th-year Computer Science student at National University Laguna specializing in full-stack web and mobile development, database architecture, and on-device computer vision.',
    'I prefer self-contained, privacy-focused systems—from offline-first progressive web apps to locally profiled Android inference pipelines—backed by empirical metrics.',
  ],
  facts: [
    { label: 'ROLE', value: profile.role },
    { label: 'BASE', value: 'Calamba, Laguna, PH' },
    { label: 'EDUCATION', value: 'BSCS — NU Laguna' },
    { label: 'FOCUS', value: 'Full-Stack, Offline-First, CV' },
  ],
} as const;

/* -------------------------------------------------------------------------- */
/*  Contact                                                                   */
/* -------------------------------------------------------------------------- */

export const contactLinks: ContactLink[] = [
  {
    label: 'EMAIL',
    value: 'your.email@example.com',
    href: 'mailto:your.email@example.com',
  },
  {
    label: 'GITHUB',
    value: 'github.com/your-handle',
    href: 'https://github.com/your-handle',
  },
  {
    label: 'LINKEDIN',
    value: 'linkedin.com/in/your-handle',
    href: 'https://www.linkedin.com/in/your-handle',
  },
];
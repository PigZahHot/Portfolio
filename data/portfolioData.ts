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
  name: 'Carl Wayne N. Oliva',
  callsign: 'COLIVA-01',
  role: 'Full-Stack Software Engineer',
  tagline:
    'I build full-stack web applications, database-backed platforms, and interactive user interfaces.',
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
    size: 0.78,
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
    size: 0.88,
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
    size: 0.72,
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
    size: 0.65,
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
/*  Projects (7 completed/active builds; items with `logo` orbit as 3D moons) */
/* -------------------------------------------------------------------------- */

export const projects: ProjectItem[] = [
  {
    id: 'bark',
    title: 'NU BARK (Board Assessment & Review Kit)',
    tagline: 'Role-scoped mock board exam and academic resource platform.',
    description:
      'Full-stack web platform for board exam question extraction, bulk approval workflows, mock exams, and student performance analytics with role-based dashboards for faculty, deans, and admins, real-time SSE upload alerts, Gemini-assisted imports, and Cloudflare R2 storage.',
    stack: ['React', 'Node.js', 'Express', 'MongoDB Atlas', 'Cloudflare R2'],
    metrics: [
      { label: 'Role', value: 'Lead Full-Stack' },
      { label: 'Storage', value: 'Cloudflare R2' },
      { label: 'Real-Time', value: 'SSE + Gemini AI' },
    ],
    liveUrl: 'https://nubark.board-exam.workers.dev/',
    githubUrl: 'https://github.com/yanvil19/BARK',
    logo: '/textures/bulldog.png',
  },
  {
    id: 'family-schedule',
    title: 'FamilySchedule PWA',
    tagline: 'Household shift-schedule rotation web app with offline PWA support.',
    description:
      'Full-stack production web application featuring a custom algorithmic shift-schedule rotation engine, passphrase-based authentication, and Progressive Web App (PWA) offline caching backed by Supabase.',
    stack: ['Next.js', 'TypeScript', 'Tailwind CSS', 'Supabase (PostgreSQL)', 'PWA'],
    metrics: [
      { label: 'Mode', value: 'Offline-Ready PWA' },
      { label: 'Engine', value: 'Shift Rotation' },
      { label: 'Database', value: 'Supabase' },
    ],
    githubUrl: 'https://github.com/PigZahHot/FamilySchedule',
    logo: '/textures/familyschedule.png',
  },
  {
    id: 'cal-e',
    title: 'CAL-E: Municipal Information Chatbot',
    tagline: 'Civic information assistant covering 12 Calamba City service categories.',
    description:
      'Municipal information assistant engineered with Python, Flask, ChromaDB vector search, and Google Gemini Embeddings to deliver grounded local government service answers.',
    stack: ['Python', 'Flask', 'ChromaDB', 'Google Gemini Embeddings'],
    metrics: [
      { label: 'Scope', value: '12 Categories' },
      { label: 'Vector DB', value: 'ChromaDB' },
      { label: 'Embeddings', value: 'Gemini AI' },
    ],
    githubUrl: 'https://github.com/justhMae/CAL-E_RAG-chatbot',
    logo: '/textures/cal-e.png',
  },
  {
    id: 'academic-scheduler',
    title: 'Automated Academic Scheduling System',
    tagline: 'Constraint-based timetable engine for conflict-free course allocation.',
    description:
      'Deterministic Java scheduling engine processing institutional curricula, room capacities, and multi-tier program priorities (IT, IS, CS) with partner-day course splitting (Mon-Thu, Tue-Fri, Wed-Sat) and room/section collision tracking.',
    stack: ['Java', 'Constraint Logic', 'Algorithms'],
    metrics: [
      { label: 'Programs', value: 'IT / IS / CS' },
      { label: 'Logic', value: 'Deterministic' },
      { label: 'Collisions', value: 'Zero-Conflict' },
    ],
    githubUrl: 'https://github.com/yanvil19/Scheduling-Website',
    logo: '/textures/sigmascheds.png',
  },
  {
    id: 'campus-parking',
    title: 'Campus Parking Management System',
    tagline: 'Real-time slot tracking and digital ticketing to prevent double-booking.',
    description:
      'Dynamic web-based campus parking system featuring live slot availability, digital ticketing, and automated slot-assignment logic to streamline campus entry and eliminate double-booking.',
    stack: ['PHP', 'MySQL', 'JavaScript', 'HTML/CSS'],
    metrics: [
      { label: 'Tracking', value: 'Real-Time Slots' },
      { label: 'Database', value: 'MySQL' },
      { label: 'Feature', value: 'Digital Ticketing' },
    ],
    githubUrl: 'https://github.com/NeilVB/parking-management-system',
    logo: '/textures/parking.png',
  },
  {
    id: 'siklab',
    title: "Siklab: Bagani's Quest",
    tagline: 'IPOPHL-copyrighted 2D action-RPG with custom state and combat systems.',
    description:
      'Co-authored and architected core game logic, state management, and event-handling systems for an original 2D action-RPG, earning an Outstanding curricular rating and official source code copyright registration (NLP/IPOPHL Cert. No. 2025-03504-N).',
    stack: ['Game Logic', 'State Machines', 'Scratch'],
    metrics: [
      { label: 'Copyright', value: 'IPOPHL Registered' },
      { label: 'Rating', value: 'Outstanding' },
      { label: 'Role', value: 'Lead Programmer' },
    ],
    liveUrl: 'https://scratch.mit.edu/projects/1123937736/',
    logo: '/textures/siklab.png',
  },
  {
    id: 'wrong-turn',
    title: 'Wrong Turn (2D Top-Down Survival)',
    tagline: 'Arcade wave-based survival shooter with progressive power-up mechanics.',
    description:
      'Designed and developed a top-down survival shooter featuring progressive enemy wave spawning, collision detection, and dynamic power-up systems including rapid-fire upgrades, explosive ammunition, and defensive boosts.',
    stack: ['Event-Driven Logic', 'Collision Detection', 'Scratch'],
    metrics: [
      { label: 'Genre', value: 'Top-Down Survival' },
      { label: 'Systems', value: 'Waves + Power-Ups' },
      { label: 'Role', value: 'Developer' },
    ],
    liveUrl: 'https://scratch.mit.edu/projects/1130035216/',
    logo: '/textures/wrongturn.png',
  },
];

/* -------------------------------------------------------------------------- */
/*  Tech stack                                                                */
/* -------------------------------------------------------------------------- */

export const techStack: TechCategory[] = [
  {
    name: 'LANGUAGES',
    items: ['Python', 'Java', 'JavaScript', 'TypeScript', 'SQL', 'PHP'],
  },
  {
    name: 'FRONTEND & MOBILE',
    items: ['React', 'Next.js', 'React Native', 'Three.js / R3F', 'Tailwind CSS'],
  },
  {
    name: 'BACKEND & DATABASES',
    items: ['Node.js', 'Express', 'Flask', 'PostgreSQL (Supabase)', 'MongoDB Atlas', 'MySQL'],
  },
  {
    name: 'CLOUD & TOOLS',
    items: ['Cloudflare R2', 'Vercel', 'ChromaDB / Gemini API', 'Git / GitHub', 'REST APIs'],
  },
];

/* -------------------------------------------------------------------------- */
/*  About                                                                     */
/* -------------------------------------------------------------------------- */

export const about = {
  summary: [
    "I am a 4th-year BS Computer Science student (Consistent Dean's Lister) at National University Laguna specializing in full-stack web engineering, database architecture, and backend API design.",
    'From building role-scoped platforms like NU BARK and civic assistants like CAL-E to designing conflict-free scheduling engines in Java, I focus on practical, well-tested software.',
  ],
  facts: [
    { label: 'ROLE', value: profile.role },
    { label: 'BASE', value: 'Calamba, Laguna, PH' },
    { label: 'EDUCATION', value: 'BSCS — NU Laguna (2027)' },
    { label: 'ACHIEVEMENT', value: '1st Place — NU UCTF Qualifier' },
  ],
} as const;

/* -------------------------------------------------------------------------- */
/*  Contact                                                                   */
/* -------------------------------------------------------------------------- */

export const contactLinks: ContactLink[] = [
  {
    label: 'EMAIL',
    value: 'coliva358@gmail.com',
    href: 'mailto:coliva358@gmail.com',
  },
  {
    label: 'GITHUB',
    value: 'github.com/PigZahHot',
    href: 'https://github.com/PigZahHot',
  },
  {
    label: 'LINKEDIN',
    value: 'linkedin.com/in/carl-wayne-oliva',
    href: 'https://www.linkedin.com/in/carl-wayne-oliva',
  },
];
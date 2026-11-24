export type SectionId = 'overview' | 'projects' | 'skills' | 'about' | 'contact';

/** Sections that are represented by a celestial node in the 3D scene. */
export type NodeSectionId = Exclude<SectionId, 'overview'>;

export interface CelestialNode {
  id: NodeSectionId;
  /** Human readable label shown in the HUD. */
  label: string;
  /** Short mission-style designator, e.g. "PRJ-A". */
  codename: string;
  /** Semi-major axis of the elliptical orbit (scene units). */
  orbitRadius: number;
  /** Semi-minor / semi-major ratio (0-1). */
  minorRatio: number;
  /** Angular speed in radians per second. */
  speed: number;
  /** Orbital plane tilt around the X axis (radians). */
  inclination: number;
  /** Starting angle on the orbit (radians). */
  phase: number;
  /** Hex accent colour. */
  color: string;
  /** Radius of the wireframe icosahedron. */
  size: number;
  /** World-space coordinates at t = 0. */
  position: [number, number, number];
}

export interface ProjectMetric {
  label: string;
  value: string;
}

export interface ProjectItem {
  id: string;
  title: string;
  tagline: string;
  description: string;
  stack: string[];
  metrics: ProjectMetric[];
  /** Leave empty (or omit) to hide the LIVE DEMO button. */
  liveUrl?: string;
  /** Leave empty (or omit) to hide the GITHUB button. */
  githubUrl?: string;
  /** Transparent PNG shown as this project's moon (falls back to an initials badge). */
  logo?: string;
}

export interface TechCategory {
  name: string;
  items: string[];
}

export interface ContactLink {
  label: string;
  value: string;
  href: string;
}
import { useSyncExternalStore } from 'react';

import { projects } from '@/data/portfolioData';

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

export type DragMode = 'draw' | 'gravity';

export interface HudSettings {
  /** Left-drag draws constellations. */
  drawing: boolean;
  /** Right-drag (or GRAVITY mode) spawns a black hole. */
  gravity: boolean;
  /** Sun flares and micro-probes. */
  toys: boolean;
  motion: 'live' | 'paused';
  fx: 'high' | 'low';
  toasts: boolean;
  /** Brightness of the constellation lines. */
  constellationGlow: Level3;
  /** How hard the black hole pulls on dust, probes and moons. */
  gravityPull: Level3;
}

export type Level3 = 'low' | 'normal' | 'high';

/** Multipliers behind the two three-step settings. */
export const GLOW_MULT: Record<Level3, number> = { low: 0.45, normal: 1, high: 1.9 };
export const PULL_MULT: Record<Level3, number> = { low: 0.5, normal: 1, high: 2.2 };

export const DEFAULT_SETTINGS: HudSettings = {
  drawing: true,
  gravity: true,
  toys: true,
  motion: 'live',
  fx: 'high',
  toasts: true,
  constellationGlow: 'normal',
  gravityPull: 'normal',
};

export const MISSIONS = [
  { id: 'stargazer', name: 'STARGAZER', hint: 'Connect 5+ stars in one constellation stroke' },
  { id: 'gravity', name: 'GRAVITY BENDER', hint: 'Hold a black hole until it captures dust or bends a probe or moon' },
  { id: 'icarus', name: 'ICARUS', hint: "Launch a micro-probe into the Sun's corona" },
  { id: 'flare', name: 'SOLAR FLARE', hint: 'Click the Sun to send a shockwave through the system' },
  { id: 'explorer', name: 'DEEP SPACE EXPLORER', hint: 'Visit all four planets and inspect every project moon' },
] as const;

export type MissionId = (typeof MISSIONS)[number]['id'];

export interface Toast {
  key: number;
  id: MissionId;
}

export interface HudSnapshot {
  settings: HudSettings;
  mode: DragMode;
  unlocked: readonly MissionId[];
  visitedPlanets: readonly string[];
  visitedMoons: readonly string[];
  toasts: readonly Toast[];
}

const PLANET_IDS = ['projects', 'skills', 'about', 'contact'] as const;

const SETTINGS_KEY = 'coliva.hud.settings.v1';
const MISSIONS_KEY = 'coliva.hud.missions.v1';
const MODE_KEY = 'coliva.hud.mode.v1';
const TOAST_MS = 4800;

/* -------------------------------------------------------------------------- */
/*  Storage helpers (private windows / blocked storage must never break the HUD) */
/* -------------------------------------------------------------------------- */

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/* -------------------------------------------------------------------------- */
/*  Store                                                                     */
/* -------------------------------------------------------------------------- */

/** Only what the visitor has actually changed is saved, so the reduced-motion default still applies until they choose. */
let overrides: Partial<HudSettings> = {};
let reducedMotion = false;
let hydrated = false;

const INITIAL: HudSnapshot = {
  settings: DEFAULT_SETTINGS,
  mode: 'draw',
  unlocked: [],
  visitedPlanets: [],
  visitedMoons: [],
  toasts: [],
};

let snap: HudSnapshot = INITIAL;
const listeners = new Set<() => void>();
const clearListeners = new Set<() => void>();

function emit(next: Partial<HudSnapshot>) {
  snap = { ...snap, ...next };
  listeners.forEach((listener) => listener());
}

function computeSettings(): HudSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...(reducedMotion ? { motion: 'paused' as const } : {}),
    ...overrides,
  };
}

function saveMissions() {
  writeJson(MISSIONS_KEY, {
    unlocked: snap.unlocked,
    planets: snap.visitedPlanets,
    moons: snap.visitedMoons,
  });
}

function checkExplorer() {
  const planetsDone = PLANET_IDS.every((id) => snap.visitedPlanets.includes(id));
  const moonsDone = projects.every((project) => snap.visitedMoons.includes(project.id));
  if (planetsDone && moonsDone) hud.unlock('explorer');
}

export const hud = {
  get: () => snap,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Load saved state. Called once after mount, so server and first client render agree. */
  hydrate() {
    if (hydrated || typeof window === 'undefined') return;
    hydrated = true;
    reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const savedSettings = readJson(SETTINGS_KEY);
    if (isRecord(savedSettings)) {
      const next: Partial<HudSettings> = {};
      for (const key of ['drawing', 'gravity', 'toys', 'toasts'] as const) {
        if (typeof savedSettings[key] === 'boolean') next[key] = savedSettings[key];
      }
      if (savedSettings.motion === 'live' || savedSettings.motion === 'paused') next.motion = savedSettings.motion;
      if (savedSettings.fx === 'high' || savedSettings.fx === 'low') next.fx = savedSettings.fx;
      for (const key of ['constellationGlow', 'gravityPull'] as const) {
        const value = savedSettings[key];
        if (value === 'low' || value === 'normal' || value === 'high') next[key] = value;
      }
      overrides = next;
    }

    const savedMissions = readJson(MISSIONS_KEY);
    const known = new Set<string>(MISSIONS.map((mission) => mission.id));
    const unlocked: MissionId[] = [];
    let planets: string[] = [];
    let moons: string[] = [];
    if (isRecord(savedMissions)) {
      for (const id of strings(savedMissions.unlocked)) if (known.has(id)) unlocked.push(id as MissionId);
      planets = strings(savedMissions.planets);
      moons = strings(savedMissions.moons);
    }

    const savedMode = readJson(MODE_KEY);
    emit({
      settings: computeSettings(),
      mode: savedMode === 'gravity' ? 'gravity' : 'draw',
      unlocked,
      visitedPlanets: planets,
      visitedMoons: moons,
    });
  },

  setSetting<K extends keyof HudSettings>(key: K, value: HudSettings[K]) {
    overrides = { ...overrides, [key]: value };
    writeJson(SETTINGS_KEY, overrides);
    emit({ settings: computeSettings() });
  },

  setMode(mode: DragMode) {
    writeJson(MODE_KEY, mode);
    emit({ mode });
  },

  unlock(id: MissionId) {
    if (snap.unlocked.includes(id)) return;
    const key = Date.now() + Math.random();
    const toasts = snap.settings.toasts ? [...snap.toasts, { key, id }] : snap.toasts;
    emit({ unlocked: [...snap.unlocked, id], toasts });
    saveMissions();
    if (snap.settings.toasts) window.setTimeout(() => hud.dismissToast(key), TOAST_MS);
  },

  dismissToast(key: number) {
    if (!snap.toasts.some((toast) => toast.key === key)) return;
    emit({ toasts: snap.toasts.filter((toast) => toast.key !== key) });
  },

  visitPlanet(id: string) {
    if (!(PLANET_IDS as readonly string[]).includes(id) || snap.visitedPlanets.includes(id)) return;
    emit({ visitedPlanets: [...snap.visitedPlanets, id] });
    saveMissions();
    checkExplorer();
  },

  visitMoon(id: string) {
    if (!projects.some((project) => project.id === id) || snap.visitedMoons.includes(id)) return;
    emit({ visitedMoons: [...snap.visitedMoons, id] });
    saveMissions();
    checkExplorer();
  },

  resetMissions() {
    emit({ unlocked: [], visitedPlanets: [], visitedMoons: [], toasts: [] });
    saveMissions();
  },

  clearSky() {
    clearListeners.forEach((listener) => listener());
  },

  onClearSky(listener: () => void) {
    clearListeners.add(listener);
    return () => {
      clearListeners.delete(listener);
    };
  },
};

export function useHud(): HudSnapshot {
  return useSyncExternalStore(hud.subscribe, hud.get, () => INITIAL);
}
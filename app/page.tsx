'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import ContentDrawer from '@/components/ContentDrawer';
import HeaderOverlay from '@/components/HeaderOverlay';
import TelemetryPanel from '@/components/TelemetryPanel';
import ToyHud from '@/components/ToyHud';
import LoadingScreen from '@/components/LoadingScreen';
import { profile } from '@/data/portfolioData';
import { hud, useHud } from '@/lib/hudStore';
import type { SectionId } from '@/types/portfolio';

// The WebGL scene is client-only: the static UI renders immediately and the canvas streams in after.
const SpaceCanvas = dynamic(() => import('@/components/SpaceCanvas'), {
  ssr: false,
  loading: () => null,
});

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeToReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

const getReducedMotion = () => window.matchMedia(REDUCED_MOTION_QUERY).matches;
const getReducedMotionOnServer = () => false;

const MONO_STACK =
  "var(--font-jetbrains-mono), 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

export default function HomePage() {
  const [activeSection, setActiveSection] = useState<SectionId>('overview');
  // Which project moon the camera is focused on (only meaningful while the Projects section is open).
  const [activeProject, setActiveProject] = useState<string | null>(null);
  // `null` = follow the OS "reduce motion" setting until the visitor toggles PAUSE FX.
  const [userPaused, setUserPaused] = useState<boolean | null>(null);
  const prefersReducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    getReducedMotion,
    getReducedMotionOnServer,
  );
  const paused = userPaused ?? prefersReducedMotion;

  // Saved settings and missions load after mount so the server and first client render agree.
  const { settings } = useHud();
  useEffect(() => hud.hydrate(), []);
  const orbitsFrozen = paused || settings.motion === 'paused';

  // Mission progress: planets visited and project moons inspected.
  useEffect(() => {
    if (activeSection !== 'overview') hud.visitPlanet(activeSection);
  }, [activeSection]);
  useEffect(() => {
    if (activeProject) hud.visitMoon(activeProject);
  }, [activeProject]);

  // Simulation clock shared between the 3D scene (writer) and the telemetry panel (reader).
  const clockRef = useRef(0);
  const [sceneReady, setSceneReady] = useState(false);
  const handleSceneReady = useCallback(() => setSceneReady(true), []);

  const handleSelect = useCallback((section: SectionId) => {
    setActiveSection(section);
    setActiveProject(null);
  }, []);
  const handleReset = useCallback(() => {
    setActiveSection('overview');
    setActiveProject(null);
  }, []);
  const handleSelectProject = useCallback((id: string) => {
    setActiveSection('projects');
    setActiveProject(id);
  }, []);
  const handleClearProject = useCallback(() => setActiveProject(null), []);
  const handleTogglePaused = useCallback(() => setUserPaused(!paused), [paused]);

  return (
    <main
      className="relative min-h-dvh w-full overflow-hidden bg-[#040406] text-zinc-200"
      style={{ fontFamily: MONO_STACK }}
    >
      <h1 className="sr-only">
        {profile.name} - {profile.role}
      </h1>

      {/* z-0: WebGL scene. Planets and moons are clickable shortcuts; the HUD below is the primary navigation. */}
      <SpaceCanvas
        activeSection={activeSection}
        activeProject={activeProject}
        paused={paused}
        clockRef={clockRef}
        onSelectSection={handleSelect}
        onSelectProject={handleSelectProject}
        onReady={handleSceneReady}
      />

      <LoadingScreen ready={sceneReady} />

      {/* z-50: static, always-clickable HUD */}
      <HeaderOverlay
        activeSection={activeSection}
        onSelect={handleSelect}
        paused={paused}
        onTogglePaused={handleTogglePaused}
        activeProject={activeProject}
        orbitsFrozen={orbitsFrozen}
        clockRef={clockRef}
        onReset={handleReset}
      />

      {activeSection === 'overview' && (
        <section
          aria-label="Introduction"
          className="pointer-events-none fixed inset-x-4 bottom-6 z-50 lg:inset-x-auto lg:bottom-auto lg:left-10 lg:top-32 lg:max-w-md [@media(orientation:landscape)_and_(max-height:500px)]:inset-x-auto [@media(orientation:landscape)_and_(max-height:500px)]:bottom-auto [@media(orientation:landscape)_and_(max-height:500px)]:left-4 [@media(orientation:landscape)_and_(max-height:500px)]:top-24 [@media(orientation:landscape)_and_(max-height:500px)]:max-w-[21rem]"
        >
          <p className="text-[clamp(7px,2vw,9px)] tracking-[0.22em] text-zinc-400 lg:text-[10px]">
            {profile.callsign} // {profile.status}
          </p>
          <p className="mt-2 text-[clamp(1.05rem,min(5.4vw,4dvh),1.5rem)] font-semibold tracking-tight text-zinc-100 sm:text-4xl">
            {profile.name}
          </p>
          <p className="mt-0.5 text-[clamp(9px,min(2.7vw,2dvh),12px)] tracking-[0.1em] text-zinc-300 lg:text-sm">{profile.role}</p>
          <p className="mt-[clamp(4px,1dvh,8px)] text-[clamp(9px,min(2.7vw,2dvh),12px)] leading-snug text-zinc-400 lg:text-sm">{profile.tagline}</p>
          <div className="pointer-events-auto mt-[clamp(8px,1.6dvh,14px)] flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleSelect('projects')}
              className="rounded border border-zinc-600/70 bg-zinc-800/70 px-[clamp(10px,3.4vw,16px)] py-[clamp(5px,1dvh,7px)] text-[clamp(8px,2.4vw,10px)] tracking-[0.2em] lg:text-[11px] text-zinc-200 transition-colors hover:bg-zinc-700/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
            >
              VIEW PROJECTS
            </button>
            <button
              type="button"
              onClick={() => handleSelect('contact')}
              className="rounded border border-white/10 px-[clamp(10px,3.4vw,16px)] py-[clamp(5px,1dvh,7px)] text-[clamp(8px,2.4vw,10px)] tracking-[0.2em] lg:text-[11px] text-zinc-300 transition-colors hover:border-zinc-500/80 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
            >
              OPEN CHANNEL
            </button>
          </div>
        </section>
      )}

      {/* z-40: glass inspection panel */}
      <ContentDrawer
        activeSection={activeSection}
        activeProject={activeProject}
        onClose={handleReset}
        onSelectProject={handleSelectProject}
        onClearProject={handleClearProject}
      />

      <TelemetryPanel
        activeSection={activeSection}
        activeProject={activeProject}
        paused={orbitsFrozen}
        clockRef={clockRef}
        onReset={handleReset}
      />

      <ToyHud drawerOpen={activeSection !== 'overview'} />
    </main>
  );
}

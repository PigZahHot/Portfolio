'use client';

import dynamic from 'next/dynamic';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';

import ContentDrawer from '@/components/ContentDrawer';
import HeaderOverlay from '@/components/HeaderOverlay';
import TelemetryPanel from '@/components/TelemetryPanel';
import { profile } from '@/data/portfolioData';
import type { NodeSectionId, SectionId } from '@/types/portfolio';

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
  const [activeProject, setActiveProject] = useState<string | null>(null);
  // `null` = follow the OS "reduce motion" setting until the visitor toggles PAUSE FX.
  const [userPaused, setUserPaused] = useState<boolean | null>(null);
  const prefersReducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    getReducedMotion,
    getReducedMotionOnServer,
  );
  const paused = userPaused ?? prefersReducedMotion;

  // Simulation clock shared between the 3D scene (writer) and the telemetry panel (reader).
  const clockRef = useRef(0);

  const handleSelect = useCallback((section: SectionId) => {
    setActiveSection(section);
    // Clear any focused moon when navigating to a new section
    setActiveProject(null);
  }, []);

  const handleSelectSection = useCallback((section: NodeSectionId) => {
    setActiveSection(section);
    setActiveProject(null);
  }, []);

  const handleSelectProject = useCallback((id: string) => {
    // If the projects section isn't active yet, activate it first
    setActiveSection('projects');
    setActiveProject(id);
  }, []);

  const handleReset = useCallback(() => {
    setActiveSection('overview');
    setActiveProject(null);
  }, []);

  const handleTogglePaused = useCallback(() => setUserPaused(!paused), [paused]);

  return (
    <main
      className="relative min-h-dvh w-full overflow-hidden bg-[#030712] text-slate-200"
      style={{ fontFamily: MONO_STACK }}
    >
      <h1 className="sr-only">
        {profile.name} - {profile.role}
      </h1>

      {/* z-0: decorative WebGL scene */}
      <SpaceCanvas
        activeSection={activeSection}
        paused={paused}
        clockRef={clockRef}
        activeProject={activeProject}
        onSelectSection={handleSelectSection}
        onSelectProject={handleSelectProject}
      />

      {/* z-50: static, always-clickable HUD */}
      <HeaderOverlay
        activeSection={activeSection}
        onSelect={handleSelect}
        paused={paused}
        onTogglePaused={handleTogglePaused}
      />

      {activeSection === 'overview' && (
        <section
          aria-label="Introduction"
          className="fixed inset-x-4 bottom-6 z-50 lg:inset-x-auto lg:bottom-auto lg:left-10 lg:top-32 lg:max-w-md"
        >
          <p className="text-[10px] tracking-[0.3em] text-cyan-400/80">
            {profile.callsign} // {profile.status}
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-100 sm:text-4xl">
            {profile.name}
          </p>
          <p className="mt-1 text-sm tracking-[0.12em] text-cyan-200/90">{profile.role}</p>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">{profile.tagline}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleSelect('projects')}
              className="rounded border border-[#0891B2]/60 bg-[#0891B2]/20 px-4 py-2 text-[11px] tracking-[0.2em] text-cyan-100 transition-colors hover:bg-[#0891B2]/35 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
            >
              VIEW PROJECTS
            </button>
            <button
              type="button"
              onClick={() => handleSelect('contact')}
              className="rounded border border-white/10 px-4 py-2 text-[11px] tracking-[0.2em] text-slate-300 transition-colors hover:border-[#0891B2]/60 hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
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
        onClearProject={() => setActiveProject(null)}
      />

      <TelemetryPanel
        activeSection={activeSection}
        activeProject={activeProject}
        paused={paused}
        clockRef={clockRef}
        onReset={handleReset}
      />
    </main>
  );
}

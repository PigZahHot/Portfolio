'use client';

import { profile, SECTION_LABELS, SECTION_ORDER } from '@/data/portfolioData';
import type { RefObject } from 'react';

import MobileMenu from '@/components/MobileMenu';
import type { SectionId } from '@/types/portfolio';

interface HeaderOverlayProps {
  activeSection: SectionId;
  onSelect: (section: SectionId) => void;
  paused: boolean;
  onTogglePaused: () => void;
  /** Phones get a hamburger menu that also holds telemetry and the sandbox. */
  activeProject: string | null;
  orbitsFrozen: boolean;
  clockRef: RefObject<number>;
  onReset: () => void;
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';

function Logo() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-zinc-300"
    >
      <ellipse
        cx="12"
        cy="12"
        rx="10"
        ry="4.5"
        transform="rotate(-25 12 12)"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
      <circle cx="19.2" cy="8.2" r="1.3" fill="#e4e4e7" />
    </svg>
  );
}

export default function HeaderOverlay({
  activeSection,
  onSelect,
  paused,
  onTogglePaused,
  activeProject,
  orbitsFrozen,
  clockRef,
  onReset,
}: HeaderOverlayProps) {
  return (
    <header className="fixed inset-x-0 top-0 z-[60] border-b border-white/10 bg-zinc-950/60 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-x-4 px-4 py-2 sm:px-6">
        <button
          type="button"
          onClick={() => onSelect('overview')}
          className={`flex items-center gap-2.5 rounded text-left ${FOCUS_RING}`}
          aria-label={`${profile.callsign} - return to overview`}
        >
          <Logo />
          <span className="leading-tight">
            <span className="block whitespace-nowrap text-sm font-semibold tracking-[0.18em] text-zinc-100">
              {profile.callsign}
            </span>
            <span className="hidden text-[10px] tracking-[0.22em] text-zinc-500 sm:block">
              SYS.PORTFOLIO // ONLINE
            </span>
          </span>
        </button>

        <nav aria-label="Primary" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {SECTION_ORDER.map((section) => {
              const isActive = section === activeSection;
              return (
                <li key={section}>
                  <button
                    type="button"
                    onClick={() => onSelect(section)}
                    aria-current={isActive ? 'true' : undefined}
                    className={`flex items-center gap-2 rounded px-3 py-2 text-[11px] tracking-[0.18em] transition-colors ${FOCUS_RING} ${isActive
                        ? 'bg-zinc-800/80 text-zinc-200'
                        : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
                      }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full border transition-all ${isActive
                          ? 'border-zinc-300 bg-zinc-300 shadow-[0_0_8px_#d4d4d8]'
                          : 'border-zinc-600 bg-transparent'
                        }`}
                    />
                    {SECTION_LABELS[section]}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <button
          type="button"
          onClick={onTogglePaused}
          aria-pressed={paused}
          className={`hidden items-center gap-2 whitespace-nowrap rounded border px-3 py-1.5 text-[11px] tracking-[0.18em] transition-colors lg:flex ${FOCUS_RING} ${paused
              ? 'border-amber-400/40 bg-amber-400/10 text-amber-200'
              : 'border-white/10 text-zinc-300 hover:border-zinc-500/80 hover:text-zinc-200'
            }`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${paused ? 'bg-amber-300' : 'bg-emerald-400'}`}
          />
          PAUSE FX
        </button>

        <MobileMenu
          activeSection={activeSection}
          activeProject={activeProject}
          onSelect={onSelect}
          paused={paused}
          orbitsFrozen={orbitsFrozen}
          onTogglePaused={onTogglePaused}
          clockRef={clockRef}
          onReset={onReset}
        />
      </div>
    </header>
  );
}
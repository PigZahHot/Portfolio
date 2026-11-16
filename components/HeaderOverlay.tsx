'use client';

import { profile, SECTION_LABELS, SECTION_ORDER } from '@/data/portfolioData';
import type { SectionId } from '@/types/portfolio';

interface HeaderOverlayProps {
  activeSection: SectionId;
  onSelect: (section: SectionId) => void;
  paused: boolean;
  onTogglePaused: () => void;
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400';

function Logo() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-[#0891B2]"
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
      <circle cx="19.2" cy="8.2" r="1.3" fill="#67E8F9" />
    </svg>
  );
}

export default function HeaderOverlay({
  activeSection,
  onSelect,
  paused,
  onTogglePaused,
}: HeaderOverlayProps) {
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-slate-950/60 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 sm:px-6 lg:flex-nowrap">
        <button
          type="button"
          onClick={() => onSelect('overview')}
          className={`flex items-center gap-2.5 rounded text-left ${FOCUS_RING}`}
          aria-label={`${profile.callsign} - return to overview`}
        >
          <Logo />
          <span className="leading-tight">
            <span className="block text-sm font-semibold tracking-[0.18em] text-slate-100">
              {profile.callsign}
            </span>
            <span className="hidden text-[10px] tracking-[0.22em] text-slate-500 sm:block">
              SYS.PORTFOLIO // ONLINE
            </span>
          </span>
        </button>

        <nav
          aria-label="Primary"
          className="order-3 -mx-1 w-full overflow-x-auto lg:order-none lg:mx-0 lg:w-auto"
        >
          <ul className="flex min-w-max items-center gap-1 px-1 lg:px-0">
            {SECTION_ORDER.map((section) => {
              const isActive = section === activeSection;
              return (
                <li key={section}>
                  <button
                    type="button"
                    onClick={() => onSelect(section)}
                    aria-current={isActive ? 'true' : undefined}
                    className={`flex items-center gap-2 rounded px-3 py-2 text-[11px] tracking-[0.18em] transition-colors ${FOCUS_RING} ${
                      isActive
                        ? 'bg-[#0891B2]/15 text-cyan-200'
                        : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full border transition-all ${
                        isActive
                          ? 'border-cyan-300 bg-cyan-300 shadow-[0_0_8px_#22d3ee]'
                          : 'border-slate-600 bg-transparent'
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
          className={`flex items-center gap-2 rounded border px-3 py-1.5 text-[11px] tracking-[0.18em] transition-colors ${FOCUS_RING} ${
            paused
              ? 'border-amber-400/40 bg-amber-400/10 text-amber-200'
              : 'border-white/10 text-slate-300 hover:border-[#0891B2]/60 hover:text-cyan-200'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${paused ? 'bg-amber-300' : 'bg-emerald-400'}`}
          />
          PAUSE FX
        </button>
      </div>
    </header>
  );
}

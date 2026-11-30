'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import { SandboxContent } from '@/components/ToyHud';
import { TelemetryBody } from '@/components/TelemetryPanel';
import { SECTION_LABELS, SECTION_ORDER } from '@/data/portfolioData';
import { MISSIONS, useHud } from '@/lib/hudStore';
import type { SectionId } from '@/types/portfolio';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';

interface MobileMenuProps {
  activeSection: SectionId;
  activeProject: string | null;
  onSelect: (section: SectionId) => void;
  paused: boolean;
  orbitsFrozen: boolean;
  onTogglePaused: () => void;
  clockRef: RefObject<number>;
  onReset: () => void;
}

type Tool = 'telemetry' | 'sandbox' | null;

function ToolRow({
  id,
  label,
  trailing,
  open,
  onToggle,
  children,
}: {
  id: string;
  label: string;
  trailing?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="border-t border-white/10">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={id}
        className={`flex min-h-11 w-full items-center justify-between px-4 text-[clamp(10px,2.9vw,12px)] tracking-[0.2em] text-zinc-300 ${FOCUS_RING}`}
      >
        <span>{label}</span>
        <span className="flex items-center gap-2">
          {trailing}
          <span aria-hidden="true" className="text-zinc-500">
            {open ? '[-]' : '[+]'}
          </span>
        </span>
      </button>
      <div id={id} hidden={!open} className="pb-2">
        {children}
      </div>
    </div>
  );
}

/** Hamburger button plus the sheet it opens: sections, telemetry, sandbox and the pause switch. */
export default function MobileMenu({
  activeSection,
  activeProject,
  onSelect,
  paused,
  orbitsFrozen,
  onTogglePaused,
  clockRef,
  onReset,
}: MobileMenuProps) {
  const [open, setOpen] = useState(false);
  const [tool, setTool] = useState<Tool>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { unlocked } = useHud();

  // Close on Escape or a tap outside the menu.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const toggleTool = (next: Exclude<Tool, null>) => setTool((current) => (current === next ? null : next));

  return (
    <div ref={wrapperRef} className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="mobile-menu"
        aria-label={open ? 'Close menu' : 'Open menu'}
        className={`flex h-11 w-11 items-center justify-center rounded border border-white/10 text-zinc-300 transition-colors hover:border-zinc-500/80 ${FOCUS_RING}`}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          {open ? (
            <>
              <path d="M5 5l10 10" />
              <path d="M15 5L5 15" />
            </>
          ) : (
            <>
              <path d="M3.5 6h13" />
              <path d="M3.5 10h13" />
              <path d="M3.5 14h13" />
            </>
          )}
        </svg>
      </button>

      {open && (
        <div
          id="mobile-menu"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-b border-white/10 bg-zinc-950/95 shadow-[0_20px_40px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl"
        >
          <nav aria-label="Sections">
            <ul>
              {SECTION_ORDER.map((section) => {
                const active = section === activeSection;
                return (
                  <li key={section}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(section);
                        setOpen(false);
                      }}
                      aria-current={active ? 'true' : undefined}
                      className={`flex min-h-12 w-full items-center gap-3 px-4 text-left text-[clamp(11px,3.3vw,14px)] tracking-[0.2em] transition-colors ${FOCUS_RING} ${active ? 'bg-zinc-800/70 text-zinc-100' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
                        }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full border ${active ? 'border-zinc-300 bg-zinc-300 shadow-[0_0_8px_#d4d4d8]' : 'border-zinc-600'
                          }`}
                      />
                      {SECTION_LABELS[section]}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <ToolRow
            id="mobile-telemetry"
            label="TELEMETRY"
            open={tool === 'telemetry'}
            onToggle={() => toggleTool('telemetry')}
          >
            <TelemetryBody
              activeSection={activeSection}
              activeProject={activeProject}
              paused={orbitsFrozen}
              clockRef={clockRef}
              onReset={() => {
                onReset();
                setOpen(false);
              }}
              live={open && tool === 'telemetry'}
            />
          </ToolRow>

          <ToolRow
            id="mobile-sandbox"
            label="SANDBOX"
            trailing={
              <span className="tabular-nums text-zinc-500">
                {unlocked.length}/{MISSIONS.length}
              </span>
            }
            open={tool === 'sandbox'}
            onToggle={() => toggleTool('sandbox')}
          >
            <SandboxContent idPrefix="mobile-sandbox" />
          </ToolRow>

          <div className="border-t border-white/10">
            <button
              type="button"
              onClick={onTogglePaused}
              aria-pressed={paused}
              className={`flex min-h-11 w-full items-center justify-between px-4 text-[clamp(10px,2.9vw,12px)] tracking-[0.2em] ${FOCUS_RING} ${paused ? 'text-amber-200' : 'text-zinc-300'
                }`}
            >
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${paused ? 'bg-amber-300' : 'bg-emerald-400'}`} />
                PAUSE FX
              </span>
              <span className="text-zinc-500">{paused ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
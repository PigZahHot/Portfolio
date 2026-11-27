'use client';

import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

import { nodesById, orbitPosition, orbitVelocity, projects } from '@/data/portfolioData';
import type { SectionId } from '@/types/portfolio';

interface TelemetryPanelProps {
  activeSection: SectionId;
  /** Id of the project moon in focus, if any. */
  activeProject: string | null;
  paused: boolean;
  /** Shared simulation clock written by the 3D scene. */
  clockRef: RefObject<number>;
  onReset: () => void;
}

/** Camera vantage point of the wide overview shot. */
const OVERVIEW_COORDS: [number, number, number] = [0, 13, 29];

const formatCoord = (value: number) =>
  `${value < 0 ? '-' : '+'}${Math.abs(value).toFixed(2).padStart(5, '0')}`;

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-[10px] tracking-[0.18em] text-zinc-500">{label}</dt>
      <dd className="tabular-nums text-zinc-200">{value}</dd>
    </div>
  );
}

interface TelemetryBodyProps extends TelemetryPanelProps {
  /** Sample the scene clock (only while the readout is on screen). */
  live?: boolean;
}

/** The readout itself, shared by the desktop card and the phone menu. */
export function TelemetryBody({
  activeSection,
  activeProject,
  paused,
  clockRef,
  onReset,
  live = true,
}: TelemetryBodyProps) {
  const [time, setTime] = useState(0);

  // Sample the scene clock ~10x per second while the readout is visible.
  useEffect(() => {
    if (!live) return;
    const id = window.setInterval(() => setTime(clockRef?.current ?? 0), 100);
    return () => window.clearInterval(id);
  }, [live, clockRef]);

  const node = activeSection === 'overview' ? null : nodesById[activeSection];
  const moonIndex = activeProject ? projects.findIndex((project) => project.id === activeProject) : -1;
  const moon = moonIndex >= 0 ? projects[moonIndex] : null;
  const [x, y, z] = node ? orbitPosition(node, time) : OVERVIEW_COORDS;
  const velocity = node ? orbitVelocity(node, time) : 0;
  const period = node ? (Math.PI * 2) / Math.abs(node.speed) : 0;

  return (
    <div className="space-y-2.5 px-3 py-3">
      <dl className="space-y-1.5">
        <Row
          label={moon ? `MOON ${String(moonIndex + 1).padStart(2, '0')}` : node ? `TARGET ${node.codename}` : 'TARGET'}
          value={moon ? moon.title.toUpperCase() : node ? node.label : 'WIDE FIELD'}
        />
        <Row label={node ? 'POS X' : 'VANTAGE X'} value={formatCoord(x)} />
        <Row label={node ? 'POS Y' : 'VANTAGE Y'} value={formatCoord(y)} />
        <Row label={node ? 'POS Z' : 'VANTAGE Z'} value={formatCoord(z)} />
        <Row label="ORBITAL VEL" value={node ? `${velocity.toFixed(2)} KM/S` : '--'} />
        <Row label="PERIOD" value={node ? `${period.toFixed(1)} S` : '--'} />
        <Row label="STATUS" value={paused ? 'HOLD' : 'NOMINAL'} />
      </dl>

      <button
        type="button"
        onClick={onReset}
        disabled={activeSection === 'overview'}
        className="w-full rounded border border-white/10 px-3 py-1.5 text-[10px] tracking-[0.2em] text-zinc-300 transition-colors hover:border-zinc-500/80 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/10 disabled:hover:text-zinc-300 [@media(pointer:coarse)]:min-h-[40px]"
      >
        RESET CAMERA
      </button>
    </div>
  );
}

/** Desktop card. On phones the same readout lives inside the menu instead. */
export default function TelemetryPanel(props: TelemetryPanelProps) {
  const [open, setOpen] = useState(true);

  return (
    <section
      aria-label="Orbital telemetry"
      className="fixed bottom-4 left-4 z-50 hidden w-64 rounded-lg border border-white/10 bg-zinc-950/60 text-[11px] backdrop-blur-md lg:block"
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="telemetry-body"
        className="flex w-full items-center justify-between px-3 py-2 text-[10px] tracking-[0.22em] text-zinc-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
      >
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full bg-zinc-300 ${props.paused ? 'opacity-40' : 'motion-safe:animate-pulse'}`}
          />
          TELEMETRY
        </span>
        <span aria-hidden="true" className="text-zinc-500">
          {open ? '[-]' : '[+]'}
        </span>
      </button>

      <div id="telemetry-body" hidden={!open} className="border-t border-white/10">
        <TelemetryBody {...props} live={open} />
      </div>
    </section>
  );
}
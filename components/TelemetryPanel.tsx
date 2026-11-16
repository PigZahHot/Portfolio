'use client';

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { nodesById, orbitPosition, orbitVelocity } from '@/data/portfolioData';
import type { SectionId } from '@/types/portfolio';

interface TelemetryPanelProps {
  activeSection: SectionId;
  paused: boolean;
  /** Shared simulation clock written by the 3D scene. */
  clockRef: RefObject<number>;
  onReset: () => void;
}

/** Camera vantage point of the wide overview shot. */
const OVERVIEW_COORDS: [number, number, number] = [0, 8, 18];

const formatCoord = (value: number) =>
  `${value < 0 ? '-' : '+'}${Math.abs(value).toFixed(2).padStart(5, '0')}`;

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 font-mono">
      <dt className="text-[10px] tracking-[0.18em] text-slate-500">{label}</dt>
      <dd className="tabular-nums font-mono text-xs text-cyan-200">{value}</dd>
    </div>
  );
}

export default function TelemetryPanel({
  activeSection,
  paused,
  clockRef,
  onReset,
}: TelemetryPanelProps) {
  const [open, setOpen] = useState(true);
  const [time, setTime] = useState(0);
  const [fps, setFps] = useState(60);
  const [wavePhase, setWavePhase] = useState(0);
  const [cursorVelocity, setCursorVelocity] = useState(0);

  // Monitor FPS and cursor activity
  const lastFrameTimeRef = useRef(performance.now());
  const frameCountRef = useRef(0);
  const lastPointerRef = useRef({ x: 0, y: 0, time: performance.now() });

  useEffect(() => {
    let animId: number;
    const calculateFps = () => {
      frameCountRef.current++;
      const now = performance.now();
      const elapsed = now - lastFrameTimeRef.current;
      if (elapsed >= 500) {
        setFps(Math.round((frameCountRef.current * 1000) / elapsed));
        frameCountRef.current = 0;
        lastFrameTimeRef.current = now;
      }
      animId = requestAnimationFrame(calculateFps);
    };
    animId = requestAnimationFrame(calculateFps);

    const onPointerMove = (e: MouseEvent) => {
      const now = performance.now();
      const dt = Math.max(1, now - lastPointerRef.current.time);
      const dx = e.clientX - lastPointerRef.current.x;
      const dy = e.clientY - lastPointerRef.current.y;
      const dist = Math.hypot(dx, dy);
      const speed = dist / dt; // pixels per ms
      setCursorVelocity((prev) => prev * 0.8 + Math.min(speed * 10, 8) * 0.2);
      lastPointerRef.current = { x: e.clientX, y: e.clientY, time: now };
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  // Update clock and animated sine waveform phase
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      setTime(clockRef.current);
      setWavePhase((prev) => (prev + 0.15) % (Math.PI * 2));
      setCursorVelocity((prev) => prev * 0.92); // decay cursor excitation
    }, 60);
    return () => window.clearInterval(id);
  }, [open, clockRef]);

  const node = activeSection === 'overview' ? null : nodesById[activeSection];
  const [x, y, z] = node ? orbitPosition(node, time) : OVERVIEW_COORDS;
  const velocity = node ? orbitVelocity(node, time) : 0;
  const period = node ? (Math.PI * 2) / Math.abs(node.speed) : 0;

  // Generate responsive SVG sine paths for telemetry frequency wave
  const waveWidth = 224;
  const waveHeight = 36;
  const speedFactor = (velocity > 0 ? velocity * 0.15 : 0.8) + cursorVelocity * 0.5;

  const generateWavePath = (freq: number, amplitude: number, phaseOffset: number) => {
    const points: string[] = [];
    const segments = 32;
    for (let i = 0; i <= segments; i++) {
      const px = (i / segments) * waveWidth;
      const angle = (i / segments) * Math.PI * 2 * freq + wavePhase * speedFactor + phaseOffset;
      const py = waveHeight / 2 + Math.sin(angle) * (amplitude + Math.min(cursorVelocity * 2, 8));
      points.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(1)},${py.toFixed(1)}`);
    }
    return points.join(' ');
  };

  const wave1 = generateWavePath(2.2, 8, 0);
  const wave2 = generateWavePath(3.8, 5, Math.PI / 3);

  return (
    <section
      aria-label="Orbital telemetry"
      className="fixed right-4 top-20 z-40 w-64 rounded-xl border border-white/10 bg-slate-950/70 p-3 shadow-[0_4px_30px_rgba(0,0,0,0.5)] backdrop-blur-md transition-all duration-300"
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="telemetry-body"
        className="flex w-full items-center justify-between py-1 text-[10px] tracking-[0.22em] text-slate-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
      >
        <span className="flex items-center gap-2 font-mono">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full bg-cyan-400 ${
              paused ? 'opacity-40' : 'motion-safe:animate-pulse'
            }`}
          />
          TELEMETRY DOCK
        </span>
        <span aria-hidden="true" className="font-mono text-slate-500">
          {open ? '[-]' : '[+]'}
        </span>
      </button>

      <div id="telemetry-body" hidden={!open} className="mt-2.5 space-y-3 border-t border-white/10 pt-2.5">
        {/* Real-time Frequency Wave Visualizer */}
        <div className="rounded-lg border border-cyan-500/20 bg-slate-950/80 p-2">
          <div className="mb-1 flex items-center justify-between text-[9px] tracking-[0.16em] text-cyan-400/80">
            <span>FREQUENCY WAVE</span>
            <span className="font-mono text-slate-400">{node ? node.codename : 'SCANNING'}</span>
          </div>
          <svg
            viewBox={`0 0 ${waveWidth} ${waveHeight}`}
            className="h-10 w-full overflow-hidden"
            preserveAspectRatio="none"
          >
            <path
              d={wave1}
              fill="none"
              stroke="#06b6d4"
              strokeWidth="1.5"
              strokeLinecap="round"
              className="opacity-90"
            />
            <path
              d={wave2}
              fill="none"
              stroke="#818cf8"
              strokeWidth="1.2"
              strokeDasharray="3 2"
              strokeLinecap="round"
              className="opacity-60"
            />
          </svg>
        </div>

        {/* ORBITAL DATA */}
        <div>
          <div className="mb-1 text-[9px] tracking-[0.2em] text-cyan-400/70">ORBITAL DATA</div>
          <dl className="space-y-1">
            <Row label={node ? `TARGET ${node.codename}` : 'TARGET'} value={node ? node.label : 'WIDE FIELD'} />
            <Row label={node ? 'POS X' : 'VANTAGE X'} value={formatCoord(x)} />
            <Row label={node ? 'POS Y' : 'VANTAGE Y'} value={formatCoord(y)} />
            <Row label={node ? 'POS Z' : 'VANTAGE Z'} value={formatCoord(z)} />
          </dl>
        </div>

        {/* LIVE METRICS */}
        <div className="border-t border-white/10 pt-2">
          <div className="mb-1 text-[9px] tracking-[0.2em] text-cyan-400/70">LIVE METRICS</div>
          <dl className="space-y-1">
            <Row label="ORBITAL VEL" value={node ? `${velocity.toFixed(2)} KM/S` : '0.00 KM/S'} />
            <Row label="PERIOD" value={node ? `${period.toFixed(1)} S` : '--'} />
            <Row label="FPS" value={`${fps} FPS`} />
            <Row label="SYSTEM STATE" value={paused ? 'HOLD' : 'NOMINAL'} />
          </dl>
        </div>

        <button
          type="button"
          onClick={onReset}
          disabled={activeSection === 'overview'}
          className="w-full rounded border border-white/10 px-3 py-1.5 font-mono text-[10px] tracking-[0.2em] text-slate-300 transition-colors hover:border-cyan-500/60 hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/10 disabled:hover:text-slate-300"
        >
          RESET CAMERA
        </button>
      </div>
    </section>
  );
}

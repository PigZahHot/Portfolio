'use client';

import { useEffect, useState } from 'react';

interface LoadingScreenProps {
  /** True once the 3D scene has rendered its first frames. */
  ready: boolean;
}

const MIN_VISIBLE_MS = 700; // avoid a one-frame flash on fast loads
const MAX_WAIT_MS = 8000; // never trap the visitor if WebGL stalls or fails
const FADE_MS = 600;

/** Full-screen splash shown until the WebGL scene is ready, then faded out. */
export default function LoadingScreen({ ready }: LoadingScreenProps) {
  const [minElapsed, setMinElapsed] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    const a = window.setTimeout(() => setMinElapsed(true), MIN_VISIBLE_MS);
    const b = window.setTimeout(() => setTimedOut(true), MAX_WAIT_MS);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, []);

  const done = (ready && minElapsed) || timedOut;

  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setGone(true), FADE_MS);
    return () => window.clearTimeout(t);
  }, [done]);

  if (gone) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading portfolio"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#040406] transition-opacity ease-out"
      style={{ opacity: done ? 0 : 1, transitionDuration: `${FADE_MS}ms`, pointerEvents: done ? 'none' : 'auto' }}
    >
      <div className="flex flex-col items-center gap-5 px-6 text-center">
        <svg viewBox="0 0 48 48" className="h-12 w-12 overflow-visible text-zinc-300" aria-hidden="true">
          <circle cx="24" cy="24" r="4" fill="currentColor" />
          <ellipse cx="24" cy="24" rx="20" ry="8" fill="none" stroke="currentColor" strokeWidth="1.5" transform="rotate(-20 24 24)" className="animate-pulse" />
        </svg>
        <p className="text-[clamp(14px,4vw,18px)] font-semibold tracking-[0.35em] text-zinc-100">COLIVA-01</p>
        <p className="text-[clamp(8px,2.4vw,10px)] tracking-[0.3em] text-zinc-500">SYS.PORTFOLIO // INITIALIZING</p>
        <div className="relative h-px w-[min(14rem,60vw)] overflow-hidden bg-zinc-800">
          <span className="absolute inset-y-0 left-0 w-1/3 animate-[loadbar_1.2s_ease-in-out_infinite] bg-zinc-300" />
        </div>
      </div>
      <style>{`@keyframes loadbar{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}`}</style>
    </div>
  );
}
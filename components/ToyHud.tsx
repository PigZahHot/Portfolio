'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

import { hud, MISSIONS, useHud } from '@/lib/hudStore';
import type { HudSettings } from '@/lib/hudStore';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';
const CHIP =
  'rounded border border-white/10 bg-zinc-950/60 px-2.5 py-1.5 text-[10px] tracking-[0.18em] text-zinc-300 backdrop-blur-md transition-colors hover:border-zinc-500/80 hover:text-zinc-200';

/* -------------------------------------------------------------------------- */
/*  Small pieces                                                              */
/* -------------------------------------------------------------------------- */

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[10px] tracking-[0.16em] text-zinc-400">{label}</span>
      <div role="group" aria-label={label} className="flex shrink-0 overflow-hidden rounded border border-white/10">
        {options.map((option) => {
          const on = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(option.value)}
              className={`px-2 py-1 text-[10px] tracking-[0.14em] transition-colors ${FOCUS_RING} ${
                on ? 'bg-amber-400/10 text-amber-200' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const ON_OFF = [
  { value: 'on', label: 'ON' },
  { value: 'off', label: 'OFF' },
] as const;

function Popover({ id, children, label }: { id: string; children: ReactNode; label: string }) {
  return (
    <div
      id={id}
      role="dialog"
      aria-label={label}
      className="absolute right-0 top-full z-10 mt-2 w-72 rounded-lg border border-white/10 bg-zinc-950/85 p-3 text-[11px] shadow-[0_0_40px_-18px_rgba(212,212,216,0.25)] backdrop-blur-xl lg:bottom-full lg:left-0 lg:right-auto lg:top-auto lg:mb-2 lg:mt-0"
    >
      {children}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Missions                                                                  */
/* -------------------------------------------------------------------------- */

function MissionList() {
  const { unlocked, visitedPlanets, visitedMoons } = useHud();
  return (
    <>
      <p className="mb-2 text-[10px] tracking-[0.22em] text-zinc-500">COLIVA-01 // MISSION LOG</p>
      <ul className="space-y-2">
        {MISSIONS.map((mission) => {
          const done = unlocked.includes(mission.id);
          return (
            <li key={mission.id} className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className={`mt-0.5 shrink-0 whitespace-nowrap text-[10px] ${done ? 'text-amber-300' : 'text-zinc-600'}`}
              >
                {done ? '[x]' : '[ ]'}
              </span>
              <span>
                <span className={`block text-[11px] tracking-[0.14em] ${done ? 'text-zinc-100' : 'text-zinc-400'}`}>
                  {mission.name}
                </span>
                <span className="block text-[10px] leading-snug text-zinc-500">{mission.hint}</span>
                {mission.id === 'explorer' && !done && (
                  <span className="mt-0.5 block text-[10px] tabular-nums text-zinc-500">
                    PLANETS {visitedPlanets.length}/4 &middot; MOONS {visitedMoons.length}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Settings                                                                  */
/* -------------------------------------------------------------------------- */

function SettingsList() {
  const { settings } = useHud();
  const onOff = (key: 'drawing' | 'gravity' | 'toys' | 'toasts') => ({
    value: (settings[key] ? 'on' : 'off') as 'on' | 'off',
    options: ON_OFF,
    onChange: (value: 'on' | 'off') => hud.setSetting(key, value === 'on'),
  });

  return (
    <div className="space-y-2.5">
      <p className="text-[10px] tracking-[0.22em] text-zinc-500">SYS_CONFIG</p>
      <Segmented label="CONSTELLATION DRAWING" {...onOff('drawing')} />
      <Segmented label="GRAVITY WELL" {...onOff('gravity')} />
      <Segmented label="FLARES & PROBES" {...onOff('toys')} />
      <Segmented<HudSettings['motion']>
        label="ORBITAL MOTION"
        value={settings.motion}
        options={[
          { value: 'live', label: 'LIVE' },
          { value: 'paused', label: 'PAUSED' },
        ]}
        onChange={(value) => hud.setSetting('motion', value)}
      />
      <Segmented<HudSettings['fx']>
        label="PARTICLE & SHOCKWAVE FX"
        value={settings.fx}
        options={[
          { value: 'high', label: 'HIGH' },
          { value: 'low', label: 'LOW' },
        ]}
        onChange={(value) => hud.setSetting('fx', value)}
      />
      <Segmented label="ACHIEVEMENT TOASTS" {...onOff('toasts')} />
      <button
        type="button"
        onClick={() => hud.resetMissions()}
        className={`w-full rounded border border-white/10 px-3 py-1.5 text-[10px] tracking-[0.2em] text-zinc-300 transition-colors hover:border-amber-400/40 hover:text-amber-200 ${FOCUS_RING}`}
      >
        RESET MISSIONS
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Toasts                                                                    */
/* -------------------------------------------------------------------------- */

function Toasts() {
  const { toasts } = useHud();
  const reduceMotion = useReducedMotion();
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed left-1/2 top-24 z-[60] flex -translate-x-1/2 flex-col items-center gap-2 px-3 lg:top-16"
    >
      <AnimatePresence>
        {toasts.map((toast) => {
          const mission = MISSIONS.find((item) => item.id === toast.id);
          if (!mission) return null;
          return (
            <motion.div
              key={toast.key}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.25 }}
              className="rounded border border-amber-400/30 bg-zinc-950/85 px-4 py-2 text-center backdrop-blur-md"
            >
              <p className="text-[10px] tracking-[0.28em] text-amber-300">[ACHIEVEMENT UNLOCKED]</p>
              <p className="mt-0.5 text-xs tracking-[0.18em] text-zinc-100">{mission.name}</p>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Corner cluster                                                            */
/* -------------------------------------------------------------------------- */

type Panel = 'missions' | 'settings' | null;

export default function ToyHud() {
  const { mode, unlocked, settings } = useHud();
  const [panel, setPanel] = useState<Panel>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Click outside closes the open popover.
  useEffect(() => {
    if (!panel) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setPanel(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [panel]);

  const toggle = (next: Exclude<Panel, null>) => setPanel((current) => (current === next ? null : next));

  return (
    <>
      <Toasts />
      <div
        ref={rootRef}
        className="fixed right-3 top-28 z-50 flex items-center justify-end gap-1.5 lg:bottom-4 lg:left-[19.5rem] lg:right-auto lg:top-auto lg:justify-start"
      >
        {/* Primary drag action, for trackpad / touch visitors without a right button */}
        <div
          role="group"
          aria-label="Drag action"
          className="flex overflow-hidden rounded border border-white/10 bg-zinc-950/60 text-[10px] tracking-[0.18em] backdrop-blur-md"
        >
          <span aria-hidden="true" className="py-1.5 pl-2 pr-1 text-zinc-600">
            [
          </span>
          {(['draw', 'gravity'] as const).map((value, index) => (
            <span key={value} className="flex items-center">
              {index === 1 && (
                <span aria-hidden="true" className="text-zinc-600">
                  |
                </span>
              )}
              <button
                type="button"
                aria-pressed={mode === value}
                onClick={() => hud.setMode(value)}
                className={`px-1.5 py-1.5 transition-colors ${FOCUS_RING} ${
                  mode === value ? 'text-amber-200' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {value.toUpperCase()}
              </button>
            </span>
          ))}
          <span aria-hidden="true" className="py-1.5 pl-1 pr-2 text-zinc-600">
            ]
          </span>
        </div>

        {settings.drawing && (
          <button type="button" onClick={() => hud.clearSky()} className={`${CHIP} ${FOCUS_RING}`}>
            [CLEAR SKY]
          </button>
        )}

        <div className="relative">
          <button
            type="button"
            aria-expanded={panel === 'missions'}
            aria-controls="hud-missions"
            onClick={() => toggle('missions')}
            className={`${CHIP} tabular-nums ${FOCUS_RING}`}
          >
            MISSIONS: {unlocked.length}/{MISSIONS.length}
          </button>
          {panel === 'missions' && (
            <Popover id="hud-missions" label="Mission log">
              <MissionList />
            </Popover>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            aria-expanded={panel === 'settings'}
            aria-controls="hud-settings"
            onClick={() => toggle('settings')}
            className={`${CHIP} ${FOCUS_RING}`}
          >
            [ SYS_CONFIG ]
          </button>
          {panel === 'settings' && (
            <Popover id="hud-settings" label="System settings">
              <SettingsList />
            </Popover>
          )}
        </div>
      </div>
    </>
  );
}

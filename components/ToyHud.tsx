'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

import { hud, MISSIONS, useHud } from '@/lib/hudStore';
import { SLIDER_RANGES } from '@/lib/hudStore';
import type { HudSettings, SliderKey } from '@/lib/hudStore';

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
    <div className="space-y-1">
      <span className="block text-[9px] tracking-[0.2em] text-zinc-500">{label}</span>
      <div
        role="group"
        aria-label={label}
        className="grid grid-flow-col auto-cols-fr overflow-hidden rounded border border-white/10"
      >
        {options.map((option) => {
          const on = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(option.value)}
              className={`px-2 py-1 text-[10px] tracking-[0.14em] [@media(pointer:coarse)]:py-2.5 transition-colors ${FOCUS_RING} ${on ? 'bg-amber-400/10 text-amber-200' : 'text-zinc-500 hover:text-zinc-200'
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

/** Drag-to-set slider (native range input underneath, so keyboard and touch work). */
function SliderRow({ label, setting }: { label: string; setting: SliderKey }) {
  const { settings } = useHud();
  const { min, max, step } = SLIDER_RANGES[setting];
  const value = settings[setting];
  const pct = ((value - min) / (max - min)) * 100;
  const left = `calc(8px + (100% - 16px) * ${pct / 100})`;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between">
        <span className="text-[9px] tracking-[0.2em] text-zinc-500">{label}</span>
        <span className="text-[10px] tabular-nums text-amber-200">{Math.round(value * 100)}%</span>
      </div>
      <div className="relative h-5">
        <div className="absolute inset-x-1 top-1/2 h-1 -translate-y-1/2 rounded-full bg-zinc-800" />
        <div
          className="absolute left-1 top-1/2 h-1 -translate-y-1/2 rounded-full bg-amber-400/60"
          style={{ width: `calc((100% - 8px) * ${pct / 100})` }}
        />
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => hud.setSetting(setting, Number(event.target.value))}
          onDoubleClick={() => hud.setSetting(setting, 1)}
          className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-amber-200 bg-zinc-950 shadow-[0_0_6px_rgba(251,191,36,0.5)] peer-focus-visible:ring-1 peer-focus-visible:ring-zinc-300"
          style={{ left }}
        />
      </div>
    </div>
  );
}

const ON_OFF = [
  { value: 'on', label: 'ON' },
  { value: 'off', label: 'OFF' },
] as const;

/* -------------------------------------------------------------------------- */
/*  Missions                                                                  */
/* -------------------------------------------------------------------------- */

function MissionList() {
  const { unlocked, visitedPlanets, visitedMoons } = useHud();
  return (
    <>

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
      <Segmented label="CONSTELLATION DRAWING" {...onOff('drawing')} />
      <SliderRow label="CONSTELLATION BRIGHTNESS" setting="constellationGlow" />
      <SliderRow label="STAR BRIGHTNESS" setting="starBrightness" />
      <SliderRow label="STAR DENSITY" setting="starDensity" />
      <SliderRow label="CURSOR TRAIL BRIGHTNESS" setting="trailBrightness" />
      <Segmented label="GRAVITY WELL" {...onOff('gravity')} />
      <SliderRow label="GRAVITY STRENGTH" setting="gravityPull" />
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
/*  Sandbox panel                                                             */
/* -------------------------------------------------------------------------- */

function AccordionRow({
  id,
  open,
  onToggle,
  label,
  trailing,
  children,
}: {
  id: string;
  open: boolean;
  onToggle: () => void;
  label: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="border-t border-white/10">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-[10px] tracking-[0.2em] text-zinc-300 transition-colors hover:text-zinc-100 ${FOCUS_RING}`}
      >
        <span>{label}</span>
        <span className="flex items-center gap-2">
          {trailing}
          <span aria-hidden="true" className="text-zinc-500">
            {open ? '[-]' : '[+]'}
          </span>
        </span>
      </button>
      <div id={id} hidden={!open} className="px-3 pb-3">
        {children}
      </div>
    </div>
  );
}

type Section = 'missions' | 'settings' | null;

/** Drag mode, clear sky, missions and settings. Used by the desktop card and by the phone menu. */
export function SandboxContent({ idPrefix }: { idPrefix: string }) {
  const { mode, unlocked, settings } = useHud();
  const [section, setSection] = useState<Section>(null);
  const toggle = (next: Exclude<Section, null>) => setSection((current) => (current === next ? null : next));

  return (
    <>
      <div className="space-y-2 border-t border-white/10 px-3 py-3">
        <div className="space-y-1">
          <span className="block text-[9px] tracking-[0.2em] text-zinc-500">DRAG ACTION</span>
          <div
            role="group"
            aria-label="Drag action"
            className="grid grid-cols-2 overflow-hidden rounded border border-white/10"
          >
            {(['draw', 'gravity'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => hud.setMode(value)}
                className={`px-2 py-1.5 text-[10px] tracking-[0.16em] transition-colors [@media(pointer:coarse)]:py-2.5 ${FOCUS_RING} ${mode === value ? 'bg-amber-400/10 text-amber-200' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
              >
                {value.toUpperCase()}
              </button>
            ))}
          </div>
          <p className="text-[9px] leading-snug text-zinc-600">Right-drag always opens a gravity well.</p>
        </div>

        <button
          type="button"
          onClick={() => hud.clearSky()}
          disabled={!settings.drawing}
          className={`w-full rounded border border-white/10 px-3 py-1.5 text-[10px] tracking-[0.2em] text-zinc-300 transition-colors hover:border-zinc-500/80 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/10 disabled:hover:text-zinc-300 [@media(pointer:coarse)]:min-h-[40px] ${FOCUS_RING}`}
        >
          CLEAR SKY
        </button>
      </div>

      <AccordionRow
        id={`${idPrefix}-missions`}
        open={section === 'missions'}
        onToggle={() => toggle('missions')}
        label="MISSIONS"
        trailing={
          <span className="flex items-center gap-1" aria-label={`${unlocked.length} of ${MISSIONS.length} unlocked`}>
            {MISSIONS.map((mission) => (
              <span
                key={mission.id}
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-[1px] ${unlocked.includes(mission.id) ? 'bg-amber-300' : 'bg-zinc-700'}`}
              />
            ))}
          </span>
        }
      >
        <MissionList />
      </AccordionRow>

      <AccordionRow
        id={`${idPrefix}-settings`}
        open={section === 'settings'}
        onToggle={() => toggle('settings')}
        label="SYS_CONFIG"
      >
        <SettingsList />
      </AccordionRow>
    </>
  );
}

export default function ToyHud({ drawerOpen }: { drawerOpen: boolean }) {
  const { unlocked } = useHud();
  const [open, setOpen] = useState(true);

  // The info panel takes over the right side, so the sandbox steps out of the way until it is closed.
  // (On phones the sandbox lives in the menu, so only the achievement toasts are drawn here.)
  if (drawerOpen) return <Toasts />;

  return (
    <>
      <Toasts />
      <section
        aria-label="Sandbox controls"
        className="fixed right-4 top-[4.5rem] z-50 hidden w-60 rounded-lg border border-white/10 bg-zinc-950/60 text-[11px] backdrop-blur-md lg:block"
      >
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="sandbox-body"
          className={`flex w-full items-center justify-between px-3 py-2 text-[10px] tracking-[0.22em] text-zinc-300 ${FOCUS_RING}`}
        >
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-300" />
            SANDBOX
          </span>
          <span className="flex items-center gap-2">
            <span className="tabular-nums text-zinc-500">
              {unlocked.length}/{MISSIONS.length}
            </span>
            <span aria-hidden="true" className="text-zinc-500">
              {open ? '[-]' : '[+]'}
            </span>
          </span>
        </button>

        <div id="sandbox-body" hidden={!open} className="max-h-[calc(100dvh-10rem)] overflow-y-auto overscroll-contain">
          <SandboxContent idPrefix="sandbox" />
        </div>
      </section>
    </>
  );
}
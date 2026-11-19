'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

import { hud, MISSIONS, useHud } from '@/lib/hudStore';
import type { HudSettings, Level3 } from '@/lib/hudStore';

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
              className={`px-2 py-1 text-[10px] tracking-[0.14em] transition-colors ${FOCUS_RING} ${on ? 'bg-amber-400/10 text-amber-200' : 'text-zinc-500 hover:text-zinc-200'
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

const LEVELS = [
  { value: 'low', label: 'LOW' },
  { value: 'normal', label: 'NORMAL' },
  { value: 'high', label: 'HIGH' },
] as const;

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
      <Segmented<Level3>
        label="CONSTELLATION BRIGHTNESS"
        value={settings.constellationGlow}
        options={LEVELS}
        onChange={(value) => hud.setSetting('constellationGlow', value)}
      />
      <Segmented label="GRAVITY WELL" {...onOff('gravity')} />
      <Segmented<Level3>
        label="GRAVITY STRENGTH"
        value={settings.gravityPull}
        options={LEVELS}
        onChange={(value) => hud.setSetting('gravityPull', value)}
      />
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

export default function ToyHud({ drawerOpen }: { drawerOpen: boolean }) {
  const { mode, unlocked, settings } = useHud();
  const [open, setOpen] = useState(true);
  const [section, setSection] = useState<Section>(null);

  // Start collapsed on phones, where the scene needs the room.
  useEffect(() => {
    if (window.innerWidth < 1024) setOpen(false);
  }, []);

  // While a content panel is open the planet is framed right next to this card, so tuck it away
  // and bring it back to how the visitor had it when the panel closes.
  const openBeforeDrawer = useRef<boolean | null>(null);
  useEffect(() => {
    if (drawerOpen) {
      setOpen((current) => {
        openBeforeDrawer.current = current;
        return false;
      });
    } else if (openBeforeDrawer.current !== null) {
      setOpen(openBeforeDrawer.current);
      openBeforeDrawer.current = null;
    }
  }, [drawerOpen]);

  const toggle = (next: Exclude<Section, null>) => setSection((current) => (current === next ? null : next));

  return (
    <>
      <Toasts />
      <section
        aria-label="Sandbox controls"
        className={`fixed right-3 top-28 z-50 w-56 rounded-lg border border-white/10 bg-zinc-950/60 text-[11px] backdrop-blur-md transition-[right] duration-300 lg:top-[4.5rem] lg:w-60 ${drawerOpen ? 'lg:right-[31.5rem]' : 'lg:right-4'
          }`}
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
                    className={`px-2 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${mode === value ? 'bg-amber-400/10 text-amber-200' : 'text-zinc-500 hover:text-zinc-200'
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
              className={`w-full rounded border border-white/10 px-3 py-1.5 text-[10px] tracking-[0.2em] text-zinc-300 transition-colors hover:border-zinc-500/80 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/10 disabled:hover:text-zinc-300 ${FOCUS_RING}`}
            >
              CLEAR SKY
            </button>
          </div>

          <AccordionRow
            id="sandbox-missions"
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
            id="sandbox-settings"
            open={section === 'settings'}
            onToggle={() => toggle('settings')}
            label="SYS_CONFIG"
          >
            <SettingsList />
          </AccordionRow>
        </div>
      </section>
    </>
  );
}
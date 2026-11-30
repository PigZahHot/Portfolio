'use client';

import { clampSheet, drawerSheet, loadSheet, saveSheet, SHEET_DEFAULT } from '@/lib/drawerSheet';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

import {
  about,
  contactLinks,
  nodesById,
  profile,
  projects,
  techStack,
} from '@/data/portfolioData';
import type { NodeSectionId, ProjectItem, SectionId } from '@/types/portfolio';

interface ContentDrawerProps {
  activeSection: SectionId;
  /** Id of the project moon the camera is focused on, if any. */
  activeProject: string | null;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onClearProject: () => void;
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';

/* -------------------------------------------------------------------------- */
/*  Small building blocks                                                     */
/* -------------------------------------------------------------------------- */

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded border border-white/10 bg-zinc-800/60 px-2 py-0.5 text-[11px] text-zinc-200">
      {children}
    </span>
  );
}

function ExternalLink({
  href,
  label,
  children,
}: {
  href?: string;
  label: string;
  children: ReactNode;
}) {
  // No link, no button.
  if (!href || !href.trim()) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} (opens in a new tab)`}
      className={`rounded border border-zinc-600/70 bg-zinc-800/50 px-3 py-1.5 text-[11px] tracking-[0.16em] text-zinc-200 [@media(pointer:coarse)]:min-h-[40px] [@media(pointer:coarse)]:py-2.5 transition-colors hover:bg-zinc-700/70 ${FOCUS_RING}`}
    >
      {children}
    </a>
  );
}

/* -------------------------------------------------------------------------- */
/*  Section bodies                                                            */
/* -------------------------------------------------------------------------- */

interface ProjectCardProps {
  project: ProjectItem;
  index: number;
  selected: boolean;
  onFocus: () => void;
}

function ProjectCard({ project, index, selected, onFocus }: ProjectCardProps) {
  const ref = useRef<HTMLElement>(null);

  // Picking a moon in the 3D scene should reveal its card.
  useEffect(() => {
    if (!selected) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    ref.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [selected]);

  return (
    <article
      ref={ref}
      aria-current={selected ? 'true' : undefined}
      className={`rounded-lg border p-[clamp(8px,2.6vw,16px)] transition-colors ${selected ? 'border-zinc-400/60 bg-zinc-800/40' : 'border-white/10 bg-zinc-900/40'
        }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] tracking-[0.22em] text-zinc-400">
            {`MISSION ${String(index + 1).padStart(2, '0')}`}
          </p>
          <h3 className="mt-0.5 text-[clamp(11px,3.2vw,16px)] font-semibold leading-tight text-zinc-100">{project.title}</h3>
        </div>
        {project.logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={project.logo}
            alt=""
            className="h-11 w-11 shrink-0 object-contain"
            onError={(event) => {
              event.currentTarget.style.display = 'none';
            }}
          />
        )}
      </div>
      <p className="mt-1 text-[clamp(10px,2.9vw,12px)] text-zinc-300 lg:text-sm">{project.tagline}</p>
      <p className="mt-2 text-[clamp(9px,2.5vw,11px)] leading-snug text-zinc-400 lg:text-xs">{project.description}</p>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        {project.metrics.map((metric) => (
          <div
            key={metric.label}
            className="rounded border border-white/10 bg-zinc-950/50 px-2 py-1.5"
          >
            <dt className="text-[9px] uppercase tracking-wider text-zinc-500">{metric.label}</dt>
            <dd className="mt-0.5 text-sm font-semibold text-zinc-200">{metric.value}</dd>
          </div>
        ))}
      </dl>

      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`${project.title} tech stack`}>
        {project.stack.map((tech) => (
          <li key={tech}>
            <Badge>{tech}</Badge>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onFocus}
          aria-pressed={selected}
          className={`rounded border px-3 py-1.5 text-[11px] tracking-[0.16em] [@media(pointer:coarse)]:min-h-[40px] transition-colors ${FOCUS_RING} ${selected
              ? 'border-zinc-300/70 bg-zinc-200/90 text-zinc-900'
              : 'border-zinc-600/70 text-zinc-200 hover:bg-zinc-700/70'
            }`}
        >
          {selected ? 'IN ORBIT VIEW' : 'VIEW IN ORBIT'}
        </button>
        <ExternalLink href={project.liveUrl} label={`${project.title} live demo`}>
          LIVE DEMO &#8599;
        </ExternalLink>
        <ExternalLink href={project.githubUrl} label={`${project.title} on GitHub`}>
          GITHUB &#8599;
        </ExternalLink>
      </div>
    </article>
  );
}

interface ProjectsBodyProps {
  activeProject: string | null;
  onSelectProject: (id: string) => void;
  onClearProject: () => void;
}

function ProjectsBody({ activeProject, onSelectProject, onClearProject }: ProjectsBodyProps) {
  return (
    <div className="space-y-3">
      {activeProject && (
        <button
          type="button"
          onClick={onClearProject}
          className={`rounded border border-white/10 px-3 py-1.5 text-[10px] tracking-[0.2em] text-zinc-300 transition-colors hover:border-zinc-500/80 hover:text-zinc-200 ${FOCUS_RING}`}
        >
          &#8592; ALL PROJECTS
        </button>
      )}
      <ul className="space-y-3">
        {projects.map((project, index) => (
          <li key={project.id}>
            <ProjectCard
              project={project}
              index={index}
              selected={activeProject === project.id}
              onFocus={() => onSelectProject(project.id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function SkillsBody() {
  return (
    <div className="space-y-4">
      {techStack.map((category) => (
        <section key={category.name} aria-label={category.name}>
          <h3 className="mb-2 text-[10px] tracking-[0.22em] text-zinc-400">{category.name}</h3>
          <ul className="flex flex-wrap gap-1.5">
            {category.items.map((item) => (
              <li key={item}>
                <Badge>{item}</Badge>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function AboutBody() {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[clamp(11px,3.2vw,16px)] font-semibold text-zinc-100">{profile.name}</p>
        <p className="text-[clamp(10px,2.9vw,12px)] text-zinc-300 lg:text-sm">{profile.role}</p>
      </div>
      {about.summary.map((paragraph) => (
        <p key={paragraph} className="text-[clamp(10px,2.7vw,12px)] leading-snug text-zinc-400 lg:text-sm">
          {paragraph}
        </p>
      ))}
      <dl className="grid grid-cols-2 gap-2">
        {about.facts.map((fact) => (
          <div
            key={fact.label}
            className="rounded border border-white/10 bg-zinc-900/40 px-3 py-2"
          >
            <dt className="text-[9px] tracking-[0.2em] text-zinc-500">{fact.label}</dt>
            <dd className="mt-0.5 text-xs text-zinc-200">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ContactBody() {
  return (
    <div className="space-y-4">
      <p className="inline-flex items-center gap-2 rounded border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-[10px] tracking-[0.2em] text-emerald-200">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        {profile.status}
      </p>
      <p className="text-[clamp(10px,2.7vw,12px)] leading-snug text-zinc-400 lg:text-sm">
        Have a system to build, a product to ship or a hard performance problem? Open a channel -
        I reply within a day.
      </p>
      <ul className="space-y-2">
        {contactLinks.map((link) => (
          <li key={link.label}>
            <a
              href={link.href}
              {...(link.href.startsWith('http')
                ? { target: '_blank', rel: 'noopener noreferrer' }
                : {})}
              className={`flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-zinc-900/40 px-4 py-3 transition-colors hover:border-zinc-500/80 ${FOCUS_RING}`}
            >
              <span className="text-[10px] tracking-[0.22em] text-zinc-500">{link.label}</span>
              <span className="truncate text-sm text-zinc-200">{link.value}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SECTION_BODIES: Record<Exclude<NodeSectionId, 'projects'>, () => ReactNode> = {
  skills: () => <SkillsBody />,
  about: () => <AboutBody />,
  contact: () => <ContactBody />,
};

/* -------------------------------------------------------------------------- */
/*  Drawer                                                                    */
/* -------------------------------------------------------------------------- */

export default function ContentDrawer({
  activeSection,
  activeProject,
  onClose,
  onSelectProject,
  onClearProject,
}: ContentDrawerProps) {
  const reduceMotion = useReducedMotion();
  const isOpen = activeSection !== 'overview';

  // Escape steps back: from a focused moon to the whole Projects view, then closes the panel.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (activeProject) onClearProject();
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, activeProject, onClose, onClearProject]);

  const node = activeSection === 'overview' ? null : nodesById[activeSection];

  // Phone bottom-sheet height (fraction of the screen), draggable via the grab bar.
  const [sheetFrac, setSheetFrac] = useState(SHEET_DEFAULT);
  useEffect(() => {
    setSheetFrac(loadSheet());
  }, []);
  const dragging = useRef(false);
  const onGrabDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onGrabMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const v = clampSheet((window.innerHeight - e.clientY) / window.innerHeight);
    drawerSheet.frac = v;
    setSheetFrac(v);
  };
  const onGrabEnd = () => {
    if (!dragging.current) return;
    dragging.current = false;
    saveSheet(drawerSheet.frac);
  };

  return (
    <AnimatePresence>
      {node && (
        <motion.aside
          key="content-drawer"
          style={{ ['--sheet-top' as string]: `${(1 - sheetFrac) * 100}dvh` }}
          aria-label={`${node.label} panel`}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28 }}
          transition={{ duration: reduceMotion ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-x-3 bottom-3 top-[var(--sheet-top,64dvh)] z-40 flex flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-950/70 shadow-[0_0_60px_-20px_rgba(212,212,216,0.18)] backdrop-blur-xl lg:inset-x-auto lg:bottom-4 lg:right-4 lg:top-[4.5rem] lg:w-[30rem] [@media(orientation:landscape)_and_(max-height:500px)]:inset-x-auto [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2 [@media(orientation:landscape)_and_(max-height:500px)]:right-3 [@media(orientation:landscape)_and_(max-height:500px)]:top-14 [@media(orientation:landscape)_and_(max-height:500px)]:w-[min(22rem,48vw)]"
        >
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Drag to resize panel"
            onPointerDown={onGrabDown}
            onPointerMove={onGrabMove}
            onPointerUp={onGrabEnd}
            onPointerCancel={onGrabEnd}
            onDoubleClick={() => {
              saveSheet(SHEET_DEFAULT);
              setSheetFrac(SHEET_DEFAULT);
            }}
            className="flex h-6 shrink-0 cursor-row-resize touch-none items-center justify-center bg-zinc-900/40 lg:hidden [@media(orientation:landscape)_and_(max-height:500px)]:hidden"
          >
            <span className="h-1 w-10 rounded-full bg-zinc-500/70" />
          </div>
          <div className="flex items-center justify-between border-b border-white/10 bg-zinc-900/40 px-3 py-2 lg:px-4 lg:py-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: node.color, boxShadow: `0 0 10px ${node.color}` }}
              />
              <h2 className="text-xs tracking-[0.22em] text-zinc-200">
                {node.codename} // {node.label}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close panel"
              className={`rounded border border-white/10 px-2 py-1 text-[10px] tracking-[0.18em] text-zinc-400 [@media(pointer:coarse)]:min-h-[40px] [@media(pointer:coarse)]:px-3 transition-colors hover:border-zinc-500/80 hover:text-zinc-200 ${FOCUS_RING}`}
            >
              ESC &#10005;
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-[clamp(8px,2.6vw,12px)]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={node.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.18 }}
              >
                {node.id === 'projects' ? (
                  <ProjectsBody
                    activeProject={activeProject}
                    onSelectProject={onSelectProject}
                    onClearProject={onClearProject}
                  />
                ) : (
                  SECTION_BODIES[node.id]()
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
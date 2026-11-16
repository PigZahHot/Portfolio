'use client';

import { useEffect } from 'react';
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
  onClose: () => void;
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400';

/* -------------------------------------------------------------------------- */
/*  Small building blocks                                                     */
/* -------------------------------------------------------------------------- */

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded border border-white/10 bg-indigo-900/30 px-2 py-0.5 text-[11px] text-indigo-100">
      {children}
    </span>
  );
}

function ExternalLink({
  href,
  label,
  children,
}: {
  href: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} (opens in a new tab)`}
      className={`rounded border border-[#0891B2]/50 bg-[#0891B2]/10 px-3 py-1.5 text-[11px] tracking-[0.16em] text-cyan-200 transition-colors hover:bg-[#0891B2]/25 ${FOCUS_RING}`}
    >
      {children}
    </a>
  );
}

/* -------------------------------------------------------------------------- */
/*  Section bodies                                                            */
/* -------------------------------------------------------------------------- */

function ProjectCard({ project, index }: { project: ProjectItem; index: number }) {
  return (
    <article className="rounded-lg border border-white/10 bg-slate-900/40 p-4">
      <p className="text-[10px] tracking-[0.22em] text-cyan-400/80">
        {`MISSION ${String(index + 1).padStart(2, '0')}`}
      </p>
      <h3 className="mt-1 text-base font-semibold text-slate-100">{project.title}</h3>
      <p className="mt-1 text-sm text-cyan-200/90">{project.tagline}</p>
      <p className="mt-2 text-xs leading-relaxed text-slate-400">{project.description}</p>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        {project.metrics.map((metric) => (
          <div
            key={metric.label}
            className="rounded border border-white/10 bg-slate-950/50 px-2 py-1.5"
          >
            <dt className="text-[9px] uppercase tracking-wider text-slate-500">{metric.label}</dt>
            <dd className="mt-0.5 text-sm font-semibold text-cyan-300">{metric.value}</dd>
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

function ProjectsBody() {
  return (
    <ul className="space-y-3">
      {projects.map((project, index) => (
        <li key={project.id}>
          <ProjectCard project={project} index={index} />
        </li>
      ))}
    </ul>
  );
}

function SkillsBody() {
  return (
    <div className="space-y-4">
      {techStack.map((category) => (
        <section key={category.name} aria-label={category.name}>
          <h3 className="mb-2 text-[10px] tracking-[0.22em] text-cyan-400/80">{category.name}</h3>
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
        <p className="text-base font-semibold text-slate-100">{profile.name}</p>
        <p className="text-sm text-cyan-200/90">{profile.role}</p>
      </div>
      {about.summary.map((paragraph) => (
        <p key={paragraph} className="text-sm leading-relaxed text-slate-400">
          {paragraph}
        </p>
      ))}
      <dl className="grid grid-cols-2 gap-2">
        {about.facts.map((fact) => (
          <div
            key={fact.label}
            className="rounded border border-white/10 bg-slate-900/40 px-3 py-2"
          >
            <dt className="text-[9px] tracking-[0.2em] text-slate-500">{fact.label}</dt>
            <dd className="mt-0.5 text-xs text-slate-200">{fact.value}</dd>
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
      <p className="text-sm leading-relaxed text-slate-400">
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
              className={`flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-slate-900/40 px-4 py-3 transition-colors hover:border-[#0891B2]/60 ${FOCUS_RING}`}
            >
              <span className="text-[10px] tracking-[0.22em] text-slate-500">{link.label}</span>
              <span className="truncate text-sm text-cyan-200">{link.value}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SECTION_BODIES: Record<NodeSectionId, () => ReactNode> = {
  projects: () => <ProjectsBody />,
  skills: () => <SkillsBody />,
  about: () => <AboutBody />,
  contact: () => <ContactBody />,
};

/* -------------------------------------------------------------------------- */
/*  Drawer                                                                    */
/* -------------------------------------------------------------------------- */

export default function ContentDrawer({ activeSection, onClose }: ContentDrawerProps) {
  const reduceMotion = useReducedMotion();
  const isOpen = activeSection !== 'overview';

  // Escape closes the (non-modal) panel.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const node = activeSection === 'overview' ? null : nodesById[activeSection];

  return (
    <AnimatePresence>
      {node && (
        <motion.aside
          key="content-drawer"
          aria-label={`${node.label} panel`}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28 }}
          transition={{ duration: reduceMotion ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-x-3 bottom-3 top-[50vh] z-40 flex flex-col overflow-hidden rounded-xl border border-white/10 bg-slate-950/70 shadow-[0_0_60px_-15px_rgba(8,145,178,0.45)] backdrop-blur-xl lg:inset-x-auto lg:bottom-4 lg:left-8 lg:top-[4.5rem] lg:w-[30rem]"
        >
          <div className="flex items-center justify-between border-b border-white/10 bg-indigo-900/20 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: node.color, boxShadow: `0 0 10px ${node.color}` }}
              />
              <h2 className="text-xs tracking-[0.22em] text-slate-200">
                {node.codename} // {node.label}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close panel"
              className={`rounded border border-white/10 px-2 py-1 text-[10px] tracking-[0.18em] text-slate-400 transition-colors hover:border-[#0891B2]/60 hover:text-cyan-200 ${FOCUS_RING}`}
            >
              ESC &#10005;
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={node.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.18 }}
              >
                {SECTION_BODIES[node.id]()}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

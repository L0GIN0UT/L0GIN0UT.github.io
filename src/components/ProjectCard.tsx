import { lazy, Suspense } from 'react'
import type { Project } from '../content'
import { Magnetic } from './Magnetic'
import { MiniDiagram } from './MiniDiagram'
import { HudPanel } from './HudPanel'
import { Reveal } from './Motion'

// Three.js/R3F are heavy — split them into their own chunk so the hero/nav
// don't have to wait on them for first paint.
const CyberBrainCanvas = lazy(() =>
  import('../three/CyberBrainCanvas').then((m) => ({ default: m.CyberBrainCanvas })),
)
const CyberHandCanvas = lazy(() =>
  import('../three/CyberHandCanvas').then((m) => ({ default: m.CyberHandCanvas })),
)
const CyberShieldCanvas = lazy(() =>
  import('../three/CyberShieldCanvas').then((m) => ({ default: m.CyberShieldCanvas })),
)

interface ProjectCardProps {
  project: Project
  index: number
}

function sceneComponentFor(scene: Project['scene']) {
  if (scene === 'brain') return CyberBrainCanvas
  if (scene === 'hand') return CyberHandCanvas
  if (scene === 'shield') return CyberShieldCanvas
  return null
}

function StackTags({ stack }: { stack: string[] }) {
  return (
    <div className="mt-5 flex flex-wrap gap-1.5">
      {stack.map((s) => (
        <span
          key={s}
          className="border border-[var(--color-border)] px-2 py-0.5 font-mono text-[10px] text-[var(--color-fg-subtle)]"
        >
          {s}
        </span>
      ))}
    </div>
  )
}

export function ProjectCard({ project, index }: ProjectCardProps) {
  if (project.featured) {
    const FeaturedScene = sceneComponentFor(project.scene)
    const sceneClassName =
      'h-72 w-full border-b border-[var(--color-border)] lg:order-last lg:h-full lg:border-b-0 lg:border-l'

    return (
      <Reveal as="article" className="col-span-full">
        <HudPanel className="overflow-hidden transition-colors duration-300 hover:border-[var(--color-accent)] lg:grid lg:grid-cols-[1.3fr_1fr]">
          {FeaturedScene ? (
            <Suspense fallback={<div className={sceneClassName} />}>
              <FeaturedScene className={sceneClassName} />
            </Suspense>
          ) : (
            <div className="hidden text-[var(--color-accent)] opacity-20 [&>svg]:h-40 [&>svg]:w-40 lg:order-last lg:flex lg:items-center lg:justify-center">
              <MiniDiagram seed={index} />
            </div>
          )}

          <div className="p-8 sm:p-10 lg:order-first">
            {project.category && (
              <span className="font-mono text-xs uppercase tracking-widest text-[var(--color-accent)]">
                {project.category}
              </span>
            )}
            <h3 className="mt-3 text-2xl font-semibold text-[var(--color-fg)] sm:text-3xl">{project.title}</h3>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--color-fg-muted)]">{project.summary}</p>

            <StackTags stack={project.stack} />

            {project.link && (
              <Magnetic
                as="a"
                href={project.link.href}
                target="_blank"
                rel="noreferrer"
                className="mt-7 inline-flex items-center gap-2 border border-[var(--color-accent)] px-5 py-2.5 font-mono text-sm text-[var(--color-accent)] transition-colors hover:bg-[var(--color-accent)] hover:text-[#00141a]"
              >
                {project.link.label}
                <span aria-hidden="true">↗</span>
              </Magnetic>
            )}
          </div>
        </HudPanel>
      </Reveal>
    )
  }

  const SceneCanvas = sceneComponentFor(project.scene)
  if (SceneCanvas) {
    return (
      <Reveal as="article">
        <HudPanel className="overflow-hidden transition-colors duration-300 hover:border-[var(--color-accent)]">
          <Suspense fallback={<div className="h-72 w-full border-b border-[var(--color-border)]" />}>
            <SceneCanvas className="h-72 w-full border-b border-[var(--color-border)]" />
          </Suspense>
          <div className="p-6">
            {project.role && <p className="font-mono text-xs text-[var(--color-fg-subtle)]">{project.role}</p>}
            <h3 className="mt-2 text-lg font-semibold leading-snug text-[var(--color-fg)]">{project.title}</h3>
            <p className="mt-3 text-sm leading-relaxed text-[var(--color-fg-muted)]">{project.summary}</p>
            <StackTags stack={project.stack} />
          </div>
        </HudPanel>
      </Reveal>
    )
  }

  return (
    <Reveal as="article">
      <HudPanel className="relative flex flex-col overflow-hidden p-6 transition-colors duration-300 hover:border-[var(--color-accent)]">
        <div className="pointer-events-none absolute -right-4 -top-4 text-[var(--color-accent)] opacity-15 [&>svg]:h-28 [&>svg]:w-28">
          <MiniDiagram seed={index} />
        </div>

        <div className="relative">
          {project.role && <p className="font-mono text-xs text-[var(--color-fg-subtle)]">{project.role}</p>}
          <h3 className="mt-2 text-lg font-semibold leading-snug text-[var(--color-fg)]">{project.title}</h3>
          <p className="mt-3 text-sm leading-relaxed text-[var(--color-fg-muted)]">{project.summary}</p>
          <StackTags stack={project.stack} />
        </div>
      </HudPanel>
    </Reveal>
  )
}

import { useLanguage } from '../i18n/LanguageContext'
import { Reveal } from './Motion'
import { ProjectCard } from './ProjectCard'

export function Projects() {
  const { t } = useLanguage()
  const items = t.projects.items
  const featuredIndex = items.findIndex((p) => p.featured)
  const featured = featuredIndex >= 0 ? items[featuredIndex] : null
  const rest = items.map((project, index) => ({ project, index })).filter(({ project }) => !project.featured)

  // Two independent column stacks (not a row-locked grid) so 3D-model
  // cards can stay visibly taller than plain text cards — that height
  // contrast is intentional. Each card type has a matching min-height
  // (see ProjectCard) so same-type cards line up with each other, which
  // keeps both columns' running totals close without forcing every card
  // to stretch to a shared height.
  const left = rest.filter((_, i) => i % 2 === 0)
  const right = rest.filter((_, i) => i % 2 === 1)

  return (
    <section id="projects" className="relative border-t border-[var(--color-border)] py-28">
      <div className="mx-auto max-w-6xl px-6">
        <Reveal>
          <h2 className="font-mono text-xs text-[var(--color-accent)]">// 04 — {t.projects.heading.toUpperCase()}</h2>
          <p className="mt-3 text-2xl font-medium text-[var(--color-fg)] sm:text-3xl">{t.projects.subheading}</p>
        </Reveal>

        <div className="mt-12 space-y-5">
          {featured && <ProjectCard project={featured} index={featuredIndex} />}

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-5">
              {left.map(({ project, index }) => (
                <ProjectCard key={project.id} project={project} index={index} />
              ))}
            </div>
            <div className="flex flex-col gap-5">
              {right.map(({ project, index }) => (
                <ProjectCard key={project.id} project={project} index={index} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

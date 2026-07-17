import { useLanguage } from '../i18n/LanguageContext'
import { Reveal } from './Motion'

export function About() {
  const { t } = useLanguage()

  return (
    <section id="about" className="relative border-t border-[var(--color-border)] py-28">
      <div className="mx-auto max-w-6xl px-6">
        <div className="grid gap-10 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
          <Reveal>
            <h2 className="font-mono text-xs text-[var(--color-accent)]">// 02 — {t.about.heading.toUpperCase()}</h2>
            <p className="mt-4 text-2xl font-medium leading-snug text-[var(--color-fg)] sm:text-3xl">
              {t.about.short}
            </p>
          </Reveal>

          <Reveal delay={0.1}>
            <p className="font-mono text-sm leading-relaxed text-[var(--color-fg-muted)]">
              <span className="text-[var(--color-accent)]">{'>'}</span> {t.about.long}
            </p>
            <p className="mt-6 font-mono text-xs text-[var(--color-fg-subtle)]">// {t.about.deployNote}</p>
          </Reveal>
        </div>
      </div>
    </section>
  )
}

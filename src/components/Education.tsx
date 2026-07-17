import { useLanguage } from '../i18n/LanguageContext'
import { Reveal, StaggerGroup, StaggerItem } from './Motion'

export function Education() {
  const { t } = useLanguage()

  return (
    <section id="education" className="relative border-t border-[var(--color-border)] py-28">
      <div className="mx-auto max-w-6xl px-6">
        <Reveal>
          <h2 className="font-mono text-xs text-[var(--color-accent)]">// 05 — {t.education.heading.toUpperCase()}</h2>
        </Reveal>

        <StaggerGroup className="mt-10 divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
          {t.education.blocks.map((block, i) => (
            <StaggerItem key={i} className="grid gap-2 py-6 sm:grid-cols-[10rem_1fr]">
              <span className="font-mono text-sm text-[var(--color-fg-subtle)]">{block.period}</span>
              <div>
                <p className="text-base font-medium text-[var(--color-fg)]">{block.place}</p>
                <p className="mt-1 text-sm text-[var(--color-fg-muted)]">{block.degree}</p>
                {block.note && <p className="mt-1 font-mono text-xs text-[var(--color-fg-subtle)]">{block.note}</p>}
              </div>
            </StaggerItem>
          ))}
        </StaggerGroup>
      </div>
    </section>
  )
}

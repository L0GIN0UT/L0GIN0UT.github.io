import { useLanguage } from '../i18n/LanguageContext'
import { Reveal, StaggerGroup, StaggerItem } from './Motion'

export function Stack() {
  const { t } = useLanguage()

  return (
    <section id="stack" className="relative border-t border-[var(--color-border)] py-28">
      <div className="mx-auto max-w-6xl px-6">
        <Reveal>
          <h2 className="font-mono text-xs text-[var(--color-accent)]">// 03 — {t.stack.heading.toUpperCase()}</h2>
        </Reveal>

        <StaggerGroup className="mt-8 flex flex-wrap gap-3">
          {t.stack.items.map((item, i) => (
            <StaggerItem
              key={i}
              as="span"
              className="border border-[var(--color-border)] bg-[var(--color-bg-raised)]/50 px-4 py-2.5 font-mono text-sm text-[var(--color-fg-muted)] transition-all duration-300 hover:-translate-y-0.5 hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] hover:shadow-[0_0_20px_-6px_var(--color-accent)]"
            >
              {item}
            </StaggerItem>
          ))}
        </StaggerGroup>
      </div>
    </section>
  )
}

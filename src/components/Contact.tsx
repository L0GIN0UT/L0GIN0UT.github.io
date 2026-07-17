import { useLanguage } from '../i18n/LanguageContext'
import { HudPanel } from './HudPanel'
import { Magnetic } from './Magnetic'
import { Reveal, StaggerGroup, StaggerItem } from './Motion'

export function Contact() {
  const { t } = useLanguage()

  const links = [
    { label: t.contact.email, href: `mailto:${t.contact.email}`, hint: 'EMAIL' },
    { label: '@L0GIN0UT', href: t.contact.telegram, hint: 'TELEGRAM' },
    { label: 'L0GIN0UT', href: t.contact.github, hint: 'GITHUB' },
  ]

  return (
    <section id="contact" className="scanlines relative overflow-hidden border-t border-[var(--color-border)] py-28">
      <div className="cyber-grid absolute inset-0" />
      <div className="relative mx-auto max-w-6xl px-6 text-center">
        <Reveal>
          <h2 className="font-mono text-xs text-[var(--color-accent)]">// 06 — {t.contact.heading.toUpperCase()}</h2>
          <p className="mx-auto mt-4 max-w-md font-mono text-sm text-[var(--color-fg-muted)]">{t.contact.note}</p>
        </Reveal>

        <StaggerGroup className="mt-12 flex flex-col items-center justify-center gap-3 sm:flex-row">
          {links.map((link) => (
            <StaggerItem key={link.hint} as="span">
              <Magnetic as="a" href={link.href} target={link.href.startsWith('http') ? '_blank' : undefined} rel={link.href.startsWith('http') ? 'noreferrer' : undefined} className="block">
                <HudPanel className="flex min-w-[14rem] flex-col items-start gap-1 px-6 py-4 text-left transition-colors hover:border-[var(--color-accent)]">
                  <span className="font-mono text-xs text-[var(--color-fg-subtle)]">{link.hint}</span>
                  <span className="text-base font-medium text-[var(--color-fg)]">{link.label}</span>
                </HudPanel>
              </Magnetic>
            </StaggerItem>
          ))}
        </StaggerGroup>
      </div>
    </section>
  )
}

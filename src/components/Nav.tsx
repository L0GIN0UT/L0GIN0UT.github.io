import { useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { useLanguage } from '../i18n/LanguageContext'
import { useLenisScroll } from '../lib/lenis'
import { Magnetic } from './Magnetic'

export function Nav() {
  const { t, lang, toggleLang } = useLanguage()
  const { scrollTo } = useLenisScroll()
  const [open, setOpen] = useState(false)

  function handleAnchorClick(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    e.preventDefault()
    scrollTo(`#${id}`)
    setOpen(false)
  }

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-[var(--color-border)] bg-[var(--color-bg)]/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
        <a
          href="#hero"
          onClick={(e) => handleAnchorClick(e, 'hero')}
          className="cursor-blink font-mono text-sm font-medium tracking-tight text-[var(--color-fg)]"
        >
          L0GIN0UT
        </a>

        <nav className="hidden items-center gap-4 md:flex">
          {t.nav.sections.map((section, i) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              onClick={(e) => handleAnchorClick(e, section.id)}
              className="font-mono text-xs text-[var(--color-fg-muted)] transition-colors duration-200 hover:text-[var(--color-accent)]"
            >
              <span className="text-[var(--color-fg-subtle)]">0{i + 1}/</span> {section.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Magnetic
            as="button"
            onClick={toggleLang}
            className="border border-[var(--color-border)] px-3 py-1.5 font-mono text-xs text-[var(--color-fg-muted)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-accent)]"
            aria-label="Switch language"
          >
            {lang === 'ru' ? 'EN' : 'RU'}
          </Magnetic>

          <button
            onClick={() => setOpen((v) => !v)}
            className="flex h-8 w-8 items-center justify-center border border-[var(--color-border)] md:hidden"
            aria-label="Toggle menu"
          >
            <span className="relative block h-3 w-4">
              <span
                className={`absolute left-0 top-0 h-px w-4 bg-[var(--color-accent)] transition-transform duration-200 ${open ? 'translate-y-1.5 rotate-45' : ''}`}
              />
              <span
                className={`absolute left-0 bottom-0 h-px w-4 bg-[var(--color-accent)] transition-transform duration-200 ${open ? '-translate-y-1.5 -rotate-45' : ''}`}
              />
            </span>
          </button>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <motion.nav
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            // Absolutely positioned so it overlays the page below the header
            // instead of the header growing to make room for it — animating
            // that growth meant animating `height`, a layout property the
            // browser has to reflow every frame (choppy, especially on
            // mobile). opacity/transform are compositor-only, so this is
            // smooth regardless of device.
            className="absolute inset-x-0 top-full flex flex-col border-t border-[var(--color-border)] bg-[var(--color-bg)] md:hidden"
          >
            {t.nav.sections.map((section, i) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                onClick={(e) => handleAnchorClick(e, section.id)}
                className="border-b border-[var(--color-border)] px-6 py-3 font-mono text-sm text-[var(--color-fg-muted)] hover:text-[var(--color-accent)]"
              >
                <span className="text-[var(--color-fg-subtle)]">0{i + 1}/</span> {section.label}
              </a>
            ))}
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  )
}

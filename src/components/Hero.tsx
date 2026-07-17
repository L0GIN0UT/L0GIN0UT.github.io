import { useState } from 'react'
import { motion } from 'motion/react'
import { useLanguage } from '../i18n/LanguageContext'
import { useLenisScroll } from '../lib/lenis'
import { Magnetic } from './Magnetic'
import { HudPanel } from './HudPanel'
import { StaggerGroup, StaggerItem } from './Motion'

const EASE = [0.16, 1, 0.3, 1] as const
const GLITCH_TAP_DURATION_MS = 400

export function Hero() {
  const { t, lang } = useLanguage()
  const { scrollTo } = useLenisScroll()
  const nameWords = t.hero.firstName.split(' ')
  const [tapGlitching, setTapGlitching] = useState(false)

  // :hover drives the glitch on desktop, but touch devices either never
  // fire :hover or fire it "stuck" after a tap — so give tablets/phones an
  // explicit tap trigger for the same animation instead of relying on it.
  function triggerTapGlitch() {
    setTapGlitching(true)
    window.setTimeout(() => setTapGlitching(false), GLITCH_TAP_DURATION_MS)
  }

  return (
    <section
      id="hero"
      className="scanlines relative flex min-h-screen items-center overflow-hidden pt-24 pb-16"
    >
      <div className="cyber-grid absolute inset-0" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[var(--color-bg)] via-transparent to-[var(--color-bg)]" />

      <div className="relative mx-auto w-full max-w-6xl px-6">
        <div className="flex items-center justify-between gap-8">
          <div>
            <span className="font-mono text-xs text-[var(--color-accent)]">// SYSTEM_IDENTITY</span>

            <h1
              onClick={triggerTapGlitch}
              className={`glitch-text mt-4 w-fit cursor-pointer text-5xl font-semibold tracking-tight text-[var(--color-fg)] sm:text-6xl md:text-7xl ${tapGlitching ? 'glitch-tap-active' : ''}`}
            >
              {nameWords.map((word, i) => (
                <motion.span
                  key={word}
                  initial={{ opacity: 0, y: 24, filter: 'blur(10px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  transition={{ duration: 0.8, delay: 0.15 + i * 0.12, ease: EASE }}
                  className="mr-4 inline-block"
                >
                  {word}
                </motion.span>
              ))}
              {lang === 'ru' && (
                <motion.span
                  initial={{ opacity: 0, y: 16, filter: 'blur(10px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  transition={{ duration: 0.8, delay: 0.15 + nameWords.length * 0.12, ease: EASE }}
                  className="block text-2xl font-normal text-[var(--color-fg-muted)] sm:text-3xl"
                >
                  {t.hero.patronymic}
                </motion.span>
              )}
            </h1>
          </div>

          <div className="hidden shrink-0 xl:block">
            <HudPanel className="w-max px-4 py-3 font-mono text-[11px] text-[var(--color-fg-subtle)]">
              <p>
                STATUS: <span className="text-[var(--color-accent)]">ONLINE</span>
              </p>
              <p>LOC: SAMARA, RU</p>
              <p>ROLE: PYTHON_DEV</p>
            </HudPanel>
          </div>
        </div>

        <div className="max-w-3xl">
          <StaggerGroup className="mt-8 flex flex-wrap gap-2">
            {t.hero.tags.map((tag, i) => (
              <StaggerItem
                key={i}
                as="span"
                className="border border-[var(--color-border)] px-3 py-1.5 font-mono text-xs text-[var(--color-fg-muted)]"
              >
                {tag}
              </StaggerItem>
            ))}
          </StaggerGroup>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.9, ease: EASE }}
            className="mt-8 max-w-xl font-mono text-base leading-relaxed text-[var(--color-fg-muted)]"
          >
            <span className="text-[var(--color-accent)]">{'>'}</span> {t.hero.hook}
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 1.05, ease: EASE }}
            className="mt-10"
          >
            <Magnetic
              as="a"
              href="#contact"
              onClick={(e: React.MouseEvent) => {
                e.preventDefault()
                scrollTo('#contact')
              }}
              className="inline-flex items-center gap-2 border border-[var(--color-accent)] bg-[var(--color-accent)]/10 px-6 py-3 font-mono text-sm font-medium text-[var(--color-accent)] transition-colors hover:bg-[var(--color-accent)] hover:text-[#00141a]"
            >
              {t.hero.cta}
              <span aria-hidden="true">→</span>
            </Magnetic>
          </motion.div>
        </div>
      </div>
    </section>
  )
}

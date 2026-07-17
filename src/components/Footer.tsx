import { useLanguage } from '../i18n/LanguageContext'

export function Footer() {
  const { t } = useLanguage()

  return (
    <footer className="border-t border-[var(--color-border)] py-8">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-6 font-mono text-xs text-[var(--color-fg-subtle)] sm:flex-row">
        <span className="cursor-blink">L0GIN0UT</span>
        <span>
          © {new Date().getFullYear()} {t.footer.rights}
        </span>
      </div>
    </footer>
  )
}

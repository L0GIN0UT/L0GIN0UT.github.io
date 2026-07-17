import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { content, type Content, type Lang } from '../content'

interface LanguageContextValue {
  lang: Lang
  t: Content
  toggleLang: () => void
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

function getInitialLang(): Lang {
  if (typeof window === 'undefined') return 'ru'
  const stored = window.localStorage.getItem('lang')
  if (stored === 'ru' || stored === 'en') return stored
  return 'ru'
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(getInitialLang)

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      t: content[lang],
      toggleLang: () =>
        setLang((prev) => {
          const next = prev === 'ru' ? 'en' : 'ru'
          window.localStorage.setItem('lang', next)
          return next
        }),
    }),
    [lang],
  )

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  const ctx = useContext(LanguageContext)
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider')
  return ctx
}

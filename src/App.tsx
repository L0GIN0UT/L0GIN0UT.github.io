import { useEffect } from 'react'
import { LanguageProvider } from './i18n/LanguageContext'
import { LenisProvider } from './lib/lenis'
import { Nav } from './components/Nav'
import { Hero } from './components/Hero'
import { About } from './components/About'
import { Stack } from './components/Stack'
import { Projects } from './components/Projects'
import { Education } from './components/Education'
import { Contact } from './components/Contact'
import { Footer } from './components/Footer'

function Site() {
  useEffect(() => {
    // Dynamic import so the heavy three.js/drei chunk stays out of the
    // initial bundle — it starts fetching right after mount instead of
    // blocking hero's first paint, and finishes well before the user
    // scrolls down to the 3D project cards.
    import('./three/preload').then((m) => m.preloadModels())
  }, [])

  return (
    <>
      <Nav />
      <main>
        <Hero />
        <About />
        <Stack />
        <Projects />
        <Education />
        <Contact />
      </main>
      <Footer />
    </>
  )
}

function App() {
  return (
    <LanguageProvider>
      <LenisProvider>
        <Site />
      </LenisProvider>
    </LanguageProvider>
  )
}

export default App

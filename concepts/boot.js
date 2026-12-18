// Shared page boot for every site version: hide until the page is built and fonts are in,
// then restore the scroll position without a jump (unless <html data-scroll="top">) and fade the page in.
(() => {
  const root = document.documentElement
  const key = 'scroll:' + location.pathname
  history.scrollRestoration = 'manual'
  root.classList.add('booting')
  const style = document.createElement('style')
  style.textContent = 'html.booting body{opacity:0}body{transition:opacity .28s ease}@media (prefers-reduced-motion:reduce){body{transition:none}}'
  document.head.append(style)

  addEventListener('pagehide', () => sessionStorage.setItem(key, String(Math.round(scrollY))))

  const loaded = new Promise(res => (document.readyState === 'complete' ? res() : addEventListener('load', res, { once: true })))
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve()
  const cap = new Promise(res => setTimeout(res, 1200))
  const frame = () => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)))

  Promise.race([Promise.all([loaded, fonts]), cap]).then(frame).then(() => {
    const saved = Number(sessionStorage.getItem(key))
    if (saved > 0 && !location.hash && root.dataset.scroll !== 'top') window.scrollTo({ top: saved, behavior: 'instant' })
    dispatchEvent(new Event('boot:ready'))
    root.classList.remove('booting')
  })
})()

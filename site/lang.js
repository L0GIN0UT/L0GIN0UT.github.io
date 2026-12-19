// Language for a first visit, when neither ?lang= nor a saved choice exists:
// Russian for readers whose browser prefers Russian or a neighbouring language, English for everyone else.
window.defaultLang = () => {
  const ruLike = ['ru', 'be', 'kk']
  for (const tag of navigator.languages || [navigator.language || '']) {
    const base = tag.toLowerCase().split('-')[0]
    if (ruLike.includes(base)) return 'ru'
    if (base === 'en') return 'en'
  }
  return 'en'
}

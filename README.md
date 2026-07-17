[![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Three.js](https://img.shields.io/badge/Three.js-black?style=for-the-badge&logo=three.js&logoColor=white)](https://threejs.org/)
[![Framer Motion](https://img.shields.io/badge/Framer_Motion-black?style=for-the-badge&logo=framer&logoColor=0055FF)](https://motion.dev/)

# L0GIN0UT — Portfolio

Персональный сайт-портфолио: Python-разработчик, Самара. Киберпанк/HUD-эстетика, 3D-модели проектов (мозг, кибер-протез руки, щит) на React Three Fiber, RU/EN.

## О проекте

Одностраничный лендинг с резюме, стеком и проектами. У части карточек проектов — интерактивная 3D-модель вместо статичной картинки: наклоняется вслед за курсором/пальцем, лениво монтируется по мере скролла и не жрёт GPU, когда её не видно на экране.

## Структура проекта

```
Portfolio-L0GIN0UT-3D-models/
├── public/
│   ├── favicon.svg
│   └── models/                  # decimated GLB (мозг, кисть, щит)
├── src/
│   ├── content.ts                # весь текст сайта, RU/EN
│   ├── App.tsx
│   ├── components/
│   │   ├── Hero.tsx
│   │   ├── About.tsx
│   │   ├── Stack.tsx
│   │   ├── Projects.tsx / ProjectCard.tsx
│   │   ├── Education.tsx
│   │   ├── Contact.tsx
│   │   ├── Nav.tsx / Footer.tsx
│   │   ├── HudPanel.tsx          # консольная панель с уголками
│   │   ├── Magnetic.tsx          # магнитные кнопки/ссылки
│   │   └── Motion.tsx            # Reveal / Stagger обёртки
│   ├── three/
│   │   ├── RawModelViewer.tsx    # рендер модели, tilt-по-курсору, lazy frameloop
│   │   ├── CyberBrainCanvas.tsx / CyberHandCanvas.tsx / CyberShieldCanvas.tsx
│   │   ├── LazyCanvas.tsx        # монтаж по IntersectionObserver
│   │   └── preload.ts            # предзагрузка моделей при старте
│   ├── i18n/LanguageContext.tsx
│   └── lib/lenis.tsx             # плавный скролл
├── scripts/decimate-models.mjs   # сжатие сырых GLB из Meshy перед public/
└── .github/workflows/deploy.yml  # автодеплой на GitHub Pages
```

## Разработка

```bash
npm install
npm run dev
```

## Сборка

```bash
npm run build
npm run preview
```

## Автор

- [L0GIN0UT](https://github.com/L0GIN0UT)

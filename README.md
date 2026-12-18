# L0GIN0UT — портфолио

Личный сайт Ивана Логина, Python backend-разработчика из Самары: резюме, стек, проекты, опыт и контакты на русском и английском.

В репозитории две части:

- **`src/`**: текущий сайт на React, который публикуется на GitHub Pages;
- **`concepts/`**: прототипы редизайна, пять визуальных тем с общим контентом и переключателем тем. После выбора финальной темы она переносится в React-сайт.

## Быстрый старт

Нужен Node.js 22.

```bash
npm ci
npm run dev
```

Dev-сервер стартует на `http://localhost:5174`:

| Адрес | Что открывается |
|---|---|
| `/` | текущий React-сайт |
| `/concepts/site.html` | прототипы: все пять тем с переключателем |
| `/concepts/site.html?v=scheme` | конкретная тема (`scheme`, `monolith`, `depth`, `source`, `session`) |
| `/concepts/scheme.html?lang=en` | одна тема без переключателя, сразу на английском |

## Команды

```bash
npm run dev       # dev-сервер
npm run lint      # oxlint
npm run build     # проверка типов (tsc -b) и сборка в dist/
npm run preview   # локальный просмотр сборки
```

## Текущий сайт (`src/`)

Одностраничный сайт на React 19, TypeScript, Vite, Tailwind CSS 4 и Motion. У части проектов вместо картинки 3D-модель на React Three Fiber.

```
src/
├── content.ts              # весь текст сайта, RU/EN
├── App.tsx, main.tsx
├── components/             # разделы страницы: Hero, About, Stack, Projects, Education, Contact, Nav, Footer
├── three/                  # 3D-модели: ленивый монтаж, наклон за курсором, предзагрузка
├── i18n/LanguageContext.tsx
└── lib/lenis.tsx           # плавный скролл
public/models/              # сжатые GLB-модели
scripts/decimate-models.mjs # сжатие исходных GLB перед public/
```

## Прототипы редизайна (`concepts/`)

Это статические HTML-страницы без сборки: они работают на dev-сервере Vite и не попадают в `dist/`.

Весь текст лежит в `concepts/data.js` (RU и EN). Язык общий для всех тем: он хранится в `localStorage` под ключом `site-lang` и переопределяется параметром `?lang=`.

| Тема | Файл | Идея |
|---|---|---|
| Схема | `scheme.html` | Изометрическая схема на Canvas 2D: каждый проект «разворачивается» как инфраструктура, подписи синхронизированы с текстом |
| Кубы | `monolith.html` | Three.js: одна сетка из тысяч модулей перестраивается в фигуру каждого раздела; качество подбирается под видеокарту |
| Точки | `depth.html` | Three.js: полёт камеры сквозь облако точек, у каждого проекта свой силуэт из частиц |
| Код | `source.html` | Страница переключается в собственный «исходник» (клавиша `U`); переход к разделу в стиле «go to definition» |
| Частицы | `session.html` | 2D-частицы: вход на сайт как login, фигуры разделов собираются из частиц, `logout()` возвращает на стартовый экран |

Общее для тем:

- `site.html` — переключатель тем: плашка внизу слева, переход между двумя iframe; файлы следующей темы подкачиваются при наведении на её точку;
- навигация во всех темах, кроме «Кода»: один жест — один раздел, справа список разделов со сворачиваемыми проектами;
- `boot.js` — плавное появление страницы и восстановление позиции прокрутки;
- `objects3d.js`, `shapes.js`, `monolith-shapes.js`, `depth-points.js` — фигуры для 3D-тем и тем с частицами;
- `logo-marks.js` — логотипы технологий (Simple Icons, CC0) и их выборка в точки.

Остальные файлы в `concepts/` и `concepts/terminal-lab/` — ранние эксперименты, оставлены для истории.

Сторонние материалы:

- логотипы технологий — [Simple Icons](https://simpleicons.org/), CC0;
- силуэт в разделе «О себе» темы «Частицы» — [«Anonymous hacker behind pc»](https://openclipart.org/detail/288357/anonymous-hacker-behind-pc) с Openclipart, общественное достояние.

## Деплой

При пуше в `main` срабатывает `.github/workflows/deploy.yml`: `npm ci`, затем `npm run build`, и содержимое `dist/` публикуется на GitHub Pages. Публикуется только React-сайт из `src/`.

## Автор

Иван Логин — [GitHub](https://github.com/L0GIN0UT) · [Telegram](https://t.me/L0GIN0UT)

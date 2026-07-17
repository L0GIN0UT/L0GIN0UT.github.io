export type Lang = 'ru' | 'en'

export interface Project {
  id: string
  title: string
  category?: string
  role?: string
  summary: string
  stack: string[]
  link?: { label: string; href: string }
  featured?: boolean
  scene?: 'brain' | 'hand' | 'shield'
}

export interface EducationBlock {
  place: string
  period: string
  degree: string
  note?: string
}

export interface Content {
  nav: { subtitle: string; sections: { id: string; label: string }[] }
  hero: {
    firstName: string
    patronymic: string
    tags: string[]
    hook: string
    cta: string
  }
  about: {
    heading: string
    short: string
    long: string
    deployNote: string
  }
  stack: {
    heading: string
    items: string[]
  }
  projects: {
    heading: string
    subheading: string
    items: Project[]
  }
  education: {
    heading: string
    blocks: EducationBlock[]
  }
  contact: {
    heading: string
    cta: string
    note: string
    email: string
    telegram: string
    github: string
  }
  footer: { rights: string }
}

const stackList = [
  'Python',
  'FastAPI',
  'Django / DRF',
  'PostgreSQL',
  'Docker',
  'Nginx',
  'RabbitMQ',
  'Celery',
  'Redis',
  'ELK',
  'GitHub Actions',
]

export const content: Record<Lang, Content> = {
  ru: {
    nav: {
      subtitle: 'Python-разработчик · Самара, Россия',
      sections: [
        { id: 'about', label: 'Обо мне' },
        { id: 'stack', label: 'Стек' },
        { id: 'projects', label: 'Проекты' },
        { id: 'education', label: 'Образование' },
        { id: 'contact', label: 'Контакты' },
      ],
    },
    hero: {
      firstName: 'Логин Иван',
      patronymic: 'Сергеевич',
      tags: [
        'Python-разработка',
        'Проектирование систем',
        'Решение сложных задач',
        'Разработка с нуля',
        'Спокойная и понятная коммуникация',
      ],
      hook: 'Я занимаюсь Python-разработкой и помогаю превращать сложные идеи в рабочие системы.',
      cta: 'Связаться',
    },
    about: {
      heading: 'Обо мне',
      short: 'Я занимаюсь Python-разработкой и помогаю превращать сложные идеи в рабочие системы.',
      long: 'Мне близки задачи, где нужно разобраться в сложной ситуации, продумать структуру решения и собрать рабочую систему из множества частей. Я особенно ценю проекты, которые доходят до реального использования и помогают людям на практике. В работе стараюсь быть надёжным, самостоятельным и понятным в коммуникации, а решения строить не на догадках, а на логике и контексте задачи.',
      deployNote: 'В проде привык к контейнерам, nginx и осмысленному CI/CD.',
    },
    stack: {
      heading: 'Стек',
      items: [...stackList, 'локальный CI/CD (pre-commit)'],
    },
    projects: {
      heading: 'Избранное',
      subheading: 'Архитектура, продакшен, команда',
      items: [
        {
          id: 'bci-samara',
          title: 'Сайт международной конференции BCI Samara',
          category: 'Full-stack / продакшен',
          featured: true,
          summary:
            'С нуля: микросервисный backend (FastAPI gateway, Django/DRF, JWT/OTP), фронт-каркас на React, продакшен на VPS, nginx, Docker Compose, очереди уведомлений. Срок до продакшена — порядка 2–3 недель; после релиза — короткое сопровождение без инцидентов.',
          stack: ['React', 'Vite', 'FastAPI', 'Django REST Framework', 'PostgreSQL', 'Redis', 'RabbitMQ', 'Docker', 'Nginx'],
          link: { label: 'bcisamara.org', href: 'https://bcisamara.org' },
          scene: 'brain',
        },
        {
          id: 'industrial-ids',
          title: 'Прототип анализа трафика и вторжений в промышленной сети',
          role: 'Микросервисы, пайплайн от PCAP до отчётов, интеграция ML в конвейер.',
          summary:
            'Modbus TCP: полный путь обработки трафика — от захвата до разбора, выявления аномалий и выдачи результата через API. Precision/Recall = 1 на размеченных сценариях ARP-спуфинга, ML-контур — 0,72 в агрегированной оценке.',
          stack: ['FastAPI', 'Django', 'PostgreSQL', 'Docker', 'ELK', 'RabbitMQ', 'Celery', 'React', 'Nginx'],
          scene: 'shield',
        },
        {
          id: 'tbi-screening',
          title: 'Аппаратно-программный комплекс для скрининговой диагностики ЧМТ',
          role: 'Ведущий разработчик, команда из 5 человек, архитектура и серверная часть.',
          summary:
            'Сборка модульной системы и целостной архитектуры АПК: декомпозиция задач по спринтам, распределение зон ответственности, архитектурные решения и серверная часть комплекса.',
          stack: ['FastAPI', 'Django', 'PostgreSQL', 'Docker', 'Nginx', 'ELK', 'Celery', 'RabbitMQ', 'Redis', 'React'],
        },
        {
          id: 'fantazer',
          title: 'Фантазёр — геймификация мероприятий',
          role: 'Backend-архитектор: Django/DRF, модели, права, API, PostgreSQL, RabbitMQ.',
          summary:
            'Серверное ядро для единой среды организаторов и участников: ролевая модель, контракты REST API, схема PostgreSQL под рост нагрузки, асинхронная доставка чатов и уведомлений через RabbitMQ.',
          stack: ['Django', 'DRF', 'PostgreSQL', 'Docker', 'RabbitMQ', 'ELK', 'Nginx'],
        },
        {
          id: 'emg-unity',
          title: 'ЭМГ-управление и обратная связь (прототип, VR-кисть)',
          role: 'Модуль сбора ЭМГ, сценарии, связка с Unity (TCP/JSON), pre-commit.',
          summary:
            'Realtime-сценарий: ЭМГ-сигналы с предплечья приводятся к единому формату и превращаются в команды для VR-кисти в Unity. Поток по LSL — 500 Гц, до 8 каналов; фабрика классификаторов без жёсткой привязки к реализации.',
          stack: ['Python', 'NumPy', 'SciPy', 'XGBoost', 'pylsl', 'Pydantic', 'Unity'],
          scene: 'hand',
        },
      ],
    },
    education: {
      heading: 'Образование',
      blocks: [
        {
          place: 'Самарский государственный технический университет',
          period: '2020 – 2024',
          degree: 'Информационная безопасность (комплексная защита объектов информатизации в промышленности), бакалавр',
          note: 'Безопасность БД, информатика и ИТ, теория вероятностей и математическая статистика',
        },
        {
          place: 'GeekBrains',
          period: '2023 – 2024',
          degree: 'ИТ-инженер',
          note: 'ООП, Python, Java, Linux, контейнеризация',
        },
        {
          place: 'Самарский государственный технический университет',
          period: '2024 – 2026',
          degree: 'Интеллектуальные средства в системах безопасности, магистр по информационной безопасности',
        },
      ],
    },
    contact: {
      heading: 'Связаться',
      cta: 'Связаться',
      note: 'Коммерческая и исследовательская разработка с 2023 года.',
      email: 'ivan.login.02@mail.ru',
      telegram: 'https://t.me/L0GIN0UT',
      github: 'https://github.com/L0GIN0UT',
    },
    footer: { rights: 'Все права защищены.' },
  },
  en: {
    nav: {
      subtitle: 'Python Developer · Samara, Russia',
      sections: [
        { id: 'about', label: 'About' },
        { id: 'stack', label: 'Stack' },
        { id: 'projects', label: 'Projects' },
        { id: 'education', label: 'Education' },
        { id: 'contact', label: 'Contact' },
      ],
    },
    hero: {
      firstName: 'Ivan Login',
      patronymic: 'Sergeevich',
      tags: [
        'Python development',
        'Systems design',
        'Complex problem solving',
        'Greenfield development',
        'Clear communication',
      ],
      hook: 'I build with Python, turning complex ideas into systems that actually ship.',
      cta: 'Get in touch',
    },
    about: {
      heading: 'About',
      short: 'I build with Python, turning complex ideas into systems that actually ship.',
      long: 'I gravitate toward messy problems: understanding the context, shaping the architecture, and wiring many moving parts into something dependable. I care about work that ships and helps people in the real world. I aim to be reliable, self-directed, and easy to work with — and I prefer decisions grounded in logic and constraints, not guesswork.',
      deployNote: 'In production settings I’m used to containers, nginx, and pragmatic CI/CD.',
    },
    stack: {
      heading: 'Stack',
      items: [...stackList, 'local CI/CD (pre-commit)'],
    },
    projects: {
      heading: 'Selected work',
      subheading: 'Architecture, production, teamwork',
      items: [
        {
          id: 'bci-samara',
          title: 'BCI Samara conference website',
          category: 'Full-stack / production',
          featured: true,
          summary:
            'End-to-end: microservice-style backend (FastAPI gateway, Django/DRF, JWT/OTP), React app shell, production on a VPS with nginx and Docker Compose, async notifications. Roughly 2–3 weeks to production; short post-launch support, no production incidents.',
          stack: ['React', 'Vite', 'FastAPI', 'Django REST Framework', 'PostgreSQL', 'Redis', 'RabbitMQ', 'Docker', 'Nginx'],
          link: { label: 'bcisamara.org', href: 'https://bcisamara.org' },
          scene: 'brain',
        },
        {
          id: 'industrial-ids',
          title: 'Industrial network traffic analysis & intrusion prototype',
          role: 'Microservices, a PCAP-to-report pipeline, ML integration.',
          summary:
            'Modbus TCP: a full traffic-processing path from capture to parsing, anomaly detection, and API-delivered results. Precision/Recall = 1 on labeled ARP-spoofing scenarios, ML loop at 0.72 in aggregate evaluation.',
          stack: ['FastAPI', 'Django', 'PostgreSQL', 'Docker', 'ELK', 'RabbitMQ', 'Celery', 'React', 'Nginx'],
          scene: 'shield',
        },
        {
          id: 'tbi-screening',
          title: 'Hardware–software system for screening assessment (TBI context)',
          role: 'Lead developer, team of five — architecture and backend.',
          summary:
            'Built a modular system and its overall architecture: sprint-level decomposition, ownership boundaries, architectural decisions, and the backend of the hardware-software complex.',
          stack: ['FastAPI', 'Django', 'PostgreSQL', 'Docker', 'Nginx', 'ELK', 'Celery', 'RabbitMQ', 'Redis', 'React'],
        },
        {
          id: 'fantazer',
          title: '“Fantazer” — event gamification platform',
          role: 'Backend architect: Django/DRF, domain models, permissions, API, PostgreSQL, RabbitMQ.',
          summary:
            'Server core for a shared organizer/participant environment: role model, REST API contracts, a PostgreSQL schema built for growth, async chat and notification delivery via RabbitMQ.',
          stack: ['Django', 'DRF', 'PostgreSQL', 'Docker', 'RabbitMQ', 'ELK', 'Nginx'],
        },
        {
          id: 'emg-unity',
          title: 'EMG-driven control prototype (VR hand)',
          role: 'EMG acquisition module, run scenarios, Unity link (TCP/JSON), pre-commit.',
          summary:
            'Realtime scenario: forearm EMG signals normalized to a common format and turned into commands for a VR hand in Unity. LSL stream at 500 Hz, up to 8 channels; a classifier factory decoupled from any single implementation.',
          stack: ['Python', 'NumPy', 'SciPy', 'XGBoost', 'pylsl', 'Pydantic', 'Unity'],
          scene: 'hand',
        },
      ],
    },
    education: {
      heading: 'Education',
      blocks: [
        {
          place: 'Samara State Technical University',
          period: '2020 – 2024',
          degree: 'Information Security (industrial informatization security), Bachelor',
          note: 'Database security, computer science & IT, probability theory and mathematical statistics',
        },
        {
          place: 'GeekBrains',
          period: '2023 – 2024',
          degree: 'IT Engineer',
          note: 'OOP, Python, Java, Linux, containerization',
        },
        {
          place: 'Samara State Technical University',
          period: '2024 – 2026',
          degree: 'Intelligent tools in security systems, Master’s in Information Security',
        },
      ],
    },
    contact: {
      heading: 'Get in touch',
      cta: 'Get in touch',
      note: 'Professional development work since 2023.',
      email: 'ivan.login.02@mail.ru',
      telegram: 'https://t.me/L0GIN0UT',
      github: 'https://github.com/L0GIN0UT',
    },
    footer: { rights: 'All rights reserved.' },
  },
}

# Документація Avtoservis 2.0

Ця папка містить **актуальні** (підтримувані) документи про репозиторій.

## Основне

- План покращення та синхронізації (Web vs Mobile): [IMPROVEMENT_PLAN.md](./IMPROVEMENT_PLAN.md)
- План прибирання репозиторію: [CLEANUP_PLAN.md](./CLEANUP_PLAN.md)
- План міграції на Render і деплой проекту: [DEPLOY_RENDER_PLAN.md](./DEPLOY_RENDER_PLAN.md)
- Гайд по формі створення запису: [APPOINTMENT_FORM_GUIDE.md](./APPOINTMENT_FORM_GUIDE.md)
- План переходу на PWA: [PWA_MIGRATION_PLAN.md](./PWA_MIGRATION_PLAN.md)
- План адмін-панелі: [ADMIN_PANEL_PLAN.md](./ADMIN_PANEL_PLAN.md)
- Web UX аудит: [WEB_UX_AUDIT.md](./WEB_UX_AUDIT.md)
- Опис екранів і функціоналу: [screens-and-functionality.md](./screens-and-functionality.md)

## Месенджер-боти

- План Telegram-бота (прод, активний): [TELEGRAM_BOT_PLAN.md](./TELEGRAM_BOT_PLAN.md)
- Інструкція користувача Telegram-бота: [TELEGRAM_BOT_USER_GUIDE.md](./TELEGRAM_BOT_USER_GUIDE.md)
- План Viber-бота: [VIBER_BOT_PLAN.md](./VIBER_BOT_PLAN.md)
- План WhatsApp-бота: [WHATSAPP_BOT_PLAN.md](./WHATSAPP_BOT_PLAN.md)

## Продуктова Політика

- Основний клієнт: **Web/PWA**.
- Окремий APK-реліз більше не є цільовим напрямком.
- Папка `mobile/` вважається legacy до повного завершення міграції.

## На Пізніше (Backlog)

- [ ] Оптимізувати GitHub Actions під PWA-first: прибрати або вимкнути `mobile` job, залишити `client + server + pwa`.
- [ ] Додати окремий CI-чек для PWA-релізу: `build`, `manifest`, `service worker`, базовий smoke Lighthouse.
- [ ] Зафіксувати матрицю підтримки: які баги ще виправляються в `mobile/`, а які тільки у Web/PWA.
- [ ] Після фінального паритету — архівувати `mobile/` та прибрати mobile-скрипти/інструкції з релізного процесу.

## Тимчасові обмеження

- OCR розпізнавання номера з фото тимчасово відключено у web flow додавання авто.
- Поточний сценарій: фото додається як звичайне зображення, номер/марка/модель вводяться вручну або через пошук по номеру.
- Повернення OCR заплановане після стабілізації базового функціоналу авто/клієнтів/записів.

## Про `_archive/`

У `docs/_archive/` лежать застарілі документи (аудити, дебаг-плани, тимчасові файли).
Вони збережені для історії, але **не є актуальними** — не орієнтуйтеся на них при розробці.

## Про `.trae/documents/`

У `.trae/documents/` лежать згенеровані Trae-документи (PRD/архітектура/дизайн сторінок). Вони корисні як довідка, але можуть містити кілька версій і не збігатися з поточним кодом.

Рекомендація: підтримувати “канонічну” документацію в `docs/`, а все інше або архівувати, або явно маркувати як чернетки.

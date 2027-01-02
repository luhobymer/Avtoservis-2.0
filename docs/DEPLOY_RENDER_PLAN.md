# План міграції на Render і деплой проекту

> **Статус:** частково застарілий — деплой фактично виконано (див. `render.yaml`,
> `docs/TELEGRAM_BOT_PLAN.md` розділи 1 і 7). Нижче відмічено підтверджене;
> пункти без підтвердження лишено відкритими.

## 1) Передумови та доступи
- [x] Підключити репозиторій до Render.
- [x] Підготувати домени для фронтенду і бекенду (використовуються `*.onrender.com`; власний домен — за потреби).
- [x] Створити Cloudflare API token з доступом до D1/R2 та DNS.
- [x] Підготувати SERVER_API_KEY для захищених ендпоінтів.
- [x] Перевірити D1 і R2 доступи на продакшн акаунті (сервіс працює на D1).

### Статус даних у проекті
- [x] CLOUDFLARE_ACCOUNT_ID знайдено в `.env`.
- [x] CLOUDFLARE_API_TOKEN знайдено в `.env`.
- [x] CLOUDFLARE_API_TOKEN_D1 знайдено в `.env`.
- [x] CLOUDFLARE_D1_DATABASE_ID знайдено в `.env`.
- [x] CORS_ORIGIN знайдено в `.env`.
- [x] APP_BASE_URL знайдено в `.env`.
- [x] GOOGLE_CLIENT_ID знайдено в `.env`.
- [x] SERVER_API_KEY знайдено в `.env`.
- [x] R2_ACCESS_KEY_ID знайдено в `.env`.
- [x] R2_SECRET_ACCESS_KEY знайдено в `.env`.
- [x] R2_BUCKET знайдено в `.env`.
- [x] R2_ENDPOINT знайдено в `.env`.
- [x] R2_PUBLIC_BASE_URL знайдено в `.env`.
- [x] TELEGRAM_BOT_TOKEN знайдено в `.env`.

## 2) Render: Backend (Web Service)
- [x] Додати `render.yaml` для бекенду і бота.
- [x] Створити Web Service з репозиторію (`avtoservis-server`).
- [x] Встановити Root Directory: `server`.
- [x] Build Command: `npm install`.
- [x] Start Command: `npm start`.
- [x] Додати env змінні з `.env.example`.
- [x] Додати `CORS_ORIGIN` і `APP_BASE_URL` з прод доменом.
- [x] Перевірити `/health` на Render URL (пінг через cron-job.org keep-alive).

## 3) Telegram Bot (Render Web Service, webhook)
- [x] Створити Web Service з репозиторію (`avtoservis-telegram-bot`).
- [x] Встановити Root Directory: `telegram-bot`.
- [x] Build Command: `npm install`.
- [x] Start Command: `npm run start:webhook`.
- [x] Додати `BOT_MODE=webhook`, `WEBHOOK_URL`, `WEBHOOK_SECRET`.
- [x] Додати `TELEGRAM_BOT_TOKEN`, `SERVER_API_URL`, `SERVER_API_KEY`.
- [x] Перевірити `/health` і `/status` на Render URL (деталі — `TELEGRAM_BOT_PLAN.md` §1, §7).

## 4) Cloudflare Pages: Frontend
- [ ] Створити Pages проект з папки `client`.
- [ ] Build Command: `npm run build`.
- [ ] Output: `dist`.
- [ ] Додати `VITE_API_BASE_URL=https://api.<домен>`.
- [ ] Перевірити вебдодаток на Pages URL.

> **Уточнити:** фактичний хостинг веб-клієнта (Cloudflare Pages чи інше) —
> зафіксувати в цьому документі після перевірки.

## 5) Cloudflare Cron Worker
- [ ] Заповнити `API_BASE_URL` і `SERVER_API_KEY` у `cloudflare/wrangler.toml`.
- [ ] Виконати `npx wrangler deploy` у папці `cloudflare`.
- [ ] Перевірити, що cron викликає `/api/reminders/run-check`.

> **Примітка:** нагадування зараз обробляються in-process на сервері
> (`SCHEDULER_ENABLED=true`, `reminderScheduler` + `mileageRequestScheduler`).
> Cron Worker може бути не потрібен — уточнити чи дублює він серверний планувальник.

## 6) DNS і HTTPS
- [ ] Додати CNAME `api` → Render backend URL.
- [ ] Додати CNAME root → Cloudflare Pages URL.
- [ ] Увімкнути proxy та HTTPS у Cloudflare.

> Поки використовуються `*.onrender.com` URL — власний домен не підключений.

## 7) Фінальна перевірка
- [ ] Web: логін, записи, профіль, завантаження файлів.
- [x] API: `/health`, `/api/auth/login`, `/api/users/me` (бот працює з API на проді).
- [x] Bot: реєстрація, запис на сервіс, сервісна книга, пробіг, нагадування (перевірено на проді — `TELEGRAM_BOT_PLAN.md` §4.5.7).
- [x] Reminders: cron-логіка працює через `SCHEDULER_ENABLED=true`; keep-alive cron-job.org пінгує `/health` (`TELEGRAM_BOT_PLAN.md` §7.7).

## 8) Реліз і підтримка
- [x] Увімкнути автодеплой на main (`autoDeploy: true` в `render.yaml` для обох сервісів).
- [ ] Додати моніторинг логів Render (див. `TELEGRAM_BOT_PLAN.md` §7.6 — відкритий пункт).
- [x] Зафіксувати всі продакшн змінні середовища (`render.yaml` + `TELEGRAM_BOT_PLAN.md` §1.4, §7.1–7.2).

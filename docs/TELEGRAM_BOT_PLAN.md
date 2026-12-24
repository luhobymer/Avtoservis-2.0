# План: Telegram-бот для клієнтів Avtoservis

> Бот **виключно для клієнтів**: оновлення пробігу, перегляд сервісів/сервісної книги, нагадування, статуси записів.
> Формат: `- [ ]` — не зроблено, `- [x]` — виконано.

---

## 0. Контекст: що вже існує

- `telegram-bot/` — бот на `node-telegram-bot-api`, режими polling/webhook, тести (jest).
- Серверний API для бота: `server/routes/telegram.js` (`/api/telegram/*`, apiKey middleware + JWT).
- Авторизація в боті — по номеру телефону (request_contact), токен зберігається в `telegram-bot/data/users.json` (`src/userManager.js`).
- Серверні ресурси, які треба підключити: `vehicles` (PUT `/:vin` з полем `mileage`), `service-records` (сервісна книга), `reminders`, `maintenance`, `notifications`, `appointments`.
- Планувальник нагадувань `server/services/reminderScheduler.js` — зараз шле тільки web-push/push, Telegram-каналу немає.
- У схемі БД немає `telegram_chat_id` у `users` — зв'язок «користувач ↔ Telegram» існує лише локально в `users.json` бота.

---

## 1. Інфраструктура та конфігурація

> Деплой вже існує: у `render.yaml` два сервіси — `avtoservis-server` (Express API) і `avtoservis-telegram-bot` (webhook-режим, `npm run start:webhook`, autoDeploy). Бот на Render — «Avtoservis-2.0-bot».

- [ ] **1.1.** Створено нового бота в [@BotFather](https://t.me/BotFather) (окремий від наявного, тільки для клієнтів), отримано токен.
- [ ] **1.2.** Токен збережено локально в `telegram-bot/.env` як `TELEGRAM_BOT_TOKEN` (файл `.env` у `.gitignore`; токен **не** комітити). Якщо токен, надісланий у чат, міг десь засвітитись — згенерувати новий через `/revoke` у BotFather.
- [ ] **1.3.** В Render Dashboard → сервіс `avtoservis-telegram-bot` оновлено env: `TELEGRAM_BOT_TOKEN` (новий), `SERVER_API_URL`, `SERVER_API_KEY`, `WEBHOOK_URL`, `WEBHOOK_SECRET`. Після деплою `webhook.js` сам виконає `setWebhook` — перевірити `getWebhookInfo`.
- [ ] **1.4.** У `render.yaml` для сервісу `avtoservis-server` додано env-змінні: `TELEGRAM_BOT_TOKEN` (sync:false — для `telegramService`), `SCHEDULER_ENABLED=true` (інакше `reminderScheduler` не стартує — див. `server/index.js`).
- [ ] **1.5.** В `.env.example` оновлено коментарі під клієнтського бота.
- [ ] **1.6.** Локально для dev: `BOT_MODE=polling`, `npm run dev:polling`; `npm install` в `telegram-bot/` актуальний, Node 20.x.
- [ ] **1.7.** Перевірити, що секрети не дублюються/не розходяться між Render env і локальним `.env` (документувати в `docs/DEPLOY_RENDER_PLAN.md`).

---

## 2. Сервер: Telegram-канал доставки сповіщень

- [x] **2.1.** Додано в БД зв'язок користувач ↔ Telegram — обрано варіант (а): колонки `telegram_chat_id`, `telegram_linked_at` у `users` (`d1_schema.sql` + авто-міграції в `server/db/d1.js` для sqlite та D1/Postgres).
  - [x] **2.1a (рекомендовано):** колонка `telegram_chat_id` (+ `telegram_linked_at`) у таблиці `users` у `d1_schema.sql` + міграція для існуючих БД.
  - [ ] **2.1b (альтернатива):** окрема таблиця `telegram_links (user_id, chat_id, username, linked_at, notifications_enabled)`.
- [x] **2.2.** Створено `server/services/telegramService.js`: обгортка над Bot API (`sendMessage` з `parse_mode: HTML` і `reply_markup`, `sendToUser(user_id)`, `linkChat`/`unlinkChat`/`findUserByChatId`, `escapeHtml`). Таймаут 10с через AbortController; `chat not found`/`blocked` → автоматичне очищення `telegram_chat_id`. NB: retry для 429 (retry_after) — не реалізовано, за потреби додати.
- [x] **2.3.** Ендпоінти `POST /api/telegram/link` і `DELETE /api/telegram/link` (auth, role=client) у `telegramController.linkTelegram/unlinkTelegram`.
- [x] **2.4.** `server/services/reminderScheduler.js`: у `processReminder()` додано відправку в Telegram через `telegramService.sendToUser` (HTML escape, non-blocking try/catch).
- [x] **2.5.** Сповіщення про статус запису: у `appointmentController` (updateAppointmentStatus) після INSERT у `notifications` дублюється Telegram-повідомлення клієнту.
- [x] **2.6.** Щомісячний запит пробігу: `server/services/mileageRequestScheduler.js` — cron `0 10 1 * *` (1-го числа о 10:00), групування авто по клієнтах, inline-кнопки `mileage_<vin>`; ручний запуск `POST /api/telegram/mileage-requests/run` (apiKey). Запускається разом з `startReminderScheduler` при `SCHEDULER_ENABLED=true`.
- [x] **2.7.** Ендпоінти для бота в `server/routes/telegram.js` — реалізовано через mount існуючих роутів + нові:
  - [x] `GET /api/telegram/service-records` — сервісна книга (`serviceRecordRoutes`, фільтр `?vehicle_vin=`).
  - [x] `GET /api/telegram/service-records/:id` — деталі запису.
  - [x] `POST /api/telegram/service-records` — створення запису (з `serviceRecordRoutes`).
  - [x] `GET/POST/PUT/DELETE /api/telegram/reminders*` — через `reminderRoutes`.
  - [x] `PUT /api/telegram/vehicles/:vin` — оновлення авто/пробігу (`vehicleController.updateVehicle`, валідація mileage).
  - [x] `GET/PUT/DELETE /api/telegram/notifications*` — через `notificationRoutes`.
  - [x] `GET /api/telegram/maintenance/:vin` — через `maintenanceRoutes`.
- [x] **2.8.** У `telegramController.js` додано `linkTelegram`/`unlinkTelegram`; решта — mount існуючих роутів (`serviceRecords`, `reminders`, `notifications`, `maintenance`) та `vehicleController.updateVehicle`.
- [x] **2.9.** Авторизація: `/api/telegram/*` = apiKey + JWT `auth`; `POST /link` додатково вимагає `role=client`; бот блокує не-клієнтів при логіні (п.3.1). Всі дані scoped по `req.user`.
- [ ] **2.10.** Тести: jest-тести на нові ендпоінти (`server/tests/`), перевірка 401/403 без токена.

---

## 3. Бот: обмеження «тільки клієнти»

- [x] **3.1.** У реєстрації прибрано вибір ролі — завжди `role: 'client'` (`promptRoleSelection` видалено). При логіні/авто-логіні не-клієнтів (master/admin) показується `CLIENT_ONLY_MESSAGE` і прив'язка не виконується.
- [x] **3.2.** Не-клієнти не можуть прив'язати акаунт — перевірка `isClientRole()` на всіх гілках login/auto-login. Клієнтські кнопки для `master` у `getMainKeyboard` — мертвий код, не заважає.
- [x] **3.3.** Оновлено welcome-текст («помічник для перегляду сервісу та сервісної книги вашого авто») і `/help` (додано сервісну книгу, пробіг, нагадування).
- [ ] **3.4.** Команди бота (`setMyCommands` через Bot API): `/start`, `/help`, `/bookings`, `/vehicles`, `/servicebook`, `/mileage`, `/reminders`. `/start` і `/help` вже працюють (bugfix: додано onText-обробники).

---

## 4. Бот: новий функціонал

### 4.1. Оновлення пробігу
- [ ] **4.1.1.** Кнопка/команда «🛣️ Оновити пробіг» → вибір автомобіля (inline-кнопки) → запит числа → валідація (`Validator`: ціле ≥ 0, ≥ поточного пробігу або підтвердження зниження) → `PUT /api/telegram/vehicles/:vin/mileage` → підтвердження + показ нового пробігу.
- [ ] **4.1.2.** Обробка відповідей на щомісячний запит пробігу з сервера (callback `mileage_request_<vin>` → та сама логіка).
- [ ] **4.1.3.** Після оновлення пробігу — перевірити, чи не настав час нагадувань за пробігом (`due_mileage`), і повідомити.

### 4.2. Сервісна книга
- [ ] **4.2.1.** Команда/кнопка «📖 Сервісна книга» → вибір авто → список `service_records` (дата, тип, пробіг, вартість, хто виконував) з пагінацією/«показати ще».
- [ ] **4.2.2.** Деталі запису сервісної книги (callback `service_record_<id>`).
- [ ] **4.2.3.** Кнопка «Додати запис» (за потреби — `POST /api/telegram/service-records`, поля: тип, дата, пробіг, вартість, опис).
- [ ] **4.2.4.** Підсумок: загальні витрати, кількість візитів (за потреби).

### 4.3. Нагадування
- [ ] **4.3.1.** Команда «🔔 Нагадування» → список (активні/виконані), кнопки: виконати (`is_completed=1`), видалити, вимкнути.
- [ ] **4.3.2.** Створення нагадування з бота: назва, тип (ТО/страховка/техогляд/інше), дата АБО поріг пробігу, повторення (щомісяця/щороку), прив'язка до авто.
- [ ] **4.3.3.** Обробка callback `reminder_done_<id>`, `reminder_delete_<id>`, `reminder_toggle_<id>`.

### 4.4. Перегляд сервісів / записів (наявне — доопрацювати)
- [ ] **4.4.1.** «📋 Мої записи» — додати inline-кнопки: деталі запису, скасування (якщо дозволено), повторний запис.
- [ ] **4.4.2.** «🔧 Послуги» — згрупувати за категоріями/станціями, кнопка «Записатися» → `appointmentFlow`.
- [ ] **4.4.3.** Сповіщення (📬): список непрочитаних + позначити прочитаними.

### 4.5. Технічне
- [ ] **4.5.1.** Рефакторинг: винести обробники з `bot.js` (2138 рядків) у `src/handlers/*` (mileage, serviceBook, reminders, notifications) — `bot.js` лишити як точкою входу.
- [ ] **4.5.2.** Валідація вводу через `src/validator.js` для всіх нових кроків (числа, дати `DD.MM.YYYY`, VIN).
- [ ] **4.5.3.** Стан користувача (`userStates`) — окремі стани для нових флоу; скасування через «❌ Скасувати»; таймаут скидання стану.
- [ ] **4.5.4.** Локалізація uk/ru/en для нових повідомлень (зараз тексти захардкоджені uk — винести в `src/i18n.js` або хоча б тримати константи).
- [ ] **4.5.5.** Обробка `chat not found`/`blocked` при відправці — пропонувати переприв'язку.
- [ ] **4.5.6.** Rate limiting на callback/повідомлення (вже є `express-rate-limit` для webhook-сервера — перевірити покриття).

---

## 5. Безпека

- [ ] **5.1.** Токен бота тільки в `.env`/секретах хостингу; у git не потрапляє (`git status` перевірено).
- [ ] **5.2.** `/api/telegram/*` — apiKey middleware + JWT `auth`; user_id завжди з `req.user`, не з body (перевірити всі нові ендпоінти).
- [ ] **5.3.** Валідація всіх вхідних даних (express-validator на сервері, `Validator` у боті).
- [ ] **5.4.** HTML-escape динамічних даних у `sendMessage` (`parse_mode: HTML`) — захист від XSS/підробки розмітки.
- [ ] **5.5.** Webhook-режим: перевірка `X-Telegram-Bot-Api-Secret-Token` (`WEBHOOK_SECRET`), helmet, rate limit.
- [ ] **5.6.** Прив'язка `chat_id` — тільки після підтвердженої авторизації користувача (nonce/код або auth у боті), щоб уникнути прив'язки чужого чату.

---

## 6. Тестування

- [ ] **6.1.** Jest-тести бота (`telegram-bot/tests/`): нові хендлери mileage/serviceBook/reminders — мок `bot` і `apiClient`.
- [ ] **6.2.** Jest-тести сервера: нові `/api/telegram/*` ендпоінти (401 без JWT, 403 не-клієнт, 200 happy path).
- [ ] **6.3.** Ручне тестування: `npm run dev:polling` локально + `SERVER_API_URL=http://localhost:5001`; повний флоу: /start → контакт → запис → сервісна книга → оновлення пробігу → нагадування.
- [ ] **6.4.** Тест webhook-режиму локально (ngrok/cloudflared tunnel) перед продом.
- [ ] **6.5.** Перевірити cron-джоби: `POST /api/reminders/run-check` і новий mileage-request — запуск вручну, ідемпотентність.

---

## 7. Деплой і запуск

- [ ] **7.1.** Production env на Render (сервіс `avtoservis-telegram-bot`): `TELEGRAM_BOT_TOKEN`, `SERVER_API_URL` (вказує на `avtoservis-server.onrender.com`), `SERVER_API_KEY`, `WEBHOOK_URL`, `WEBHOOK_SECRET`, `BOT_MODE=webhook`.
- [ ] **7.2.** Production env на Render (сервіс `avtoservis-server`): `TELEGRAM_BOT_TOKEN`, `SCHEDULER_ENABLED=true`, `SERVER_API_KEY` — у `render.yaml` як `sync:false`.
- [ ] **7.3.** Після деплою перевірити `getWebhookInfo` (url + last_error_message) і `https://<bot-service>/health`, `/status`.
- [ ] **7.4.** Перевірити, що `reminderScheduler` і mileage-cron працюють на проді (логи `Планувальник нагадувань запущено`).
- [ ] **7.5.** Оновити `telegram-bot/README.md` та `docs/` (інструкція користувача).
- [ ] **7.6.** Моніторинг: алерти на помилки в логах Render, метрика «повідомлення не доставлено» (chat not found).

---

## 8. Майбутні покращення (беклог, не блокери)

- [ ] Підтримка фото в сервісній книзі (фото до/після ремонту).
- [ ] Інлайн-перегляд графіка ТО / прогноз пробігу до наступного ТО.
- [ ] Інтеграція оплати (посилання на оплату) у статусі «готово до видачі».
- [ ] Deep-linking `t.me/bot?start=...` для прив'язки акаунта з веб-застосунку.
- [ ] Mini App замість/разом з ботом для складних сценаріїв.

# План: Telegram-бот для клієнтів Avtoservis

> Бот **виключно для клієнтів**: оновлення пробігу, перегляд сервісів/сервісної книги, нагадування, статуси записів.
> Формат: `- [ ]` — не зроблено, `- [x]` — виконано.
>
> Суміжні плани: [VIBER_BOT_PLAN.md](./VIBER_BOT_PLAN.md), [WHATSAPP_BOT_PLAN.md](./WHATSAPP_BOT_PLAN.md).

---

## 0. Контекст: що вже існує

- `telegram-bot/` — бот на `node-telegram-bot-api`, режими polling/webhook, тести (jest).
- Серверний API для бота: `server/routes/telegram.js` (`/api/telegram/*`, apiKey middleware + JWT).
- Авторизація в боті — по номеру телефону (request_contact), токен зберігається в `telegram-bot/data/users.json` (`src/userManager.js`).
- Серверні ресурси, які треба підключити: `vehicles` (PUT `/:vin` з полем `mileage`), `service-records` (сервісна книга), `reminders`, `maintenance`, `notifications`, `appointments`.
- Планувальник нагадувань `server/services/reminderScheduler.js` — зараз шле тільки web-push/push, Telegram-каналу немає.
- У схемі БД є `telegram_chat_id`/`telegram_linked_at` у `users` (п.2.1); серверний `telegramService` шле повідомлення від імені бота (нагороди, статуси, запити пробігу, повідомлення механіка).

---

## 1. Інфраструктура та конфігурація

> Деплой вже існує: у `render.yaml` два сервіси — `avtoservis-server` (Express API) і `avtoservis-telegram-bot` (webhook-режим, `npm run start:webhook`, autoDeploy). Бот на Render — «Avtoservis-2.0-bot».

- [x] **1.1.** Бот створено в @BotFather (`@Sanya_sto_bot`), токен отримано.
- [x] **1.2.** Токен у `telegram-bot/.env` (`TELEGRAM_BOT_TOKEN`, `.env` у `.gitignore`).
- [x] **1.3.** Render env сервісу `avtoservis-telegram-bot` налаштовано; `webhook.js` виконує `setWebhook` — webhook активний, `pending_update_count: 0`, секрет `X-Telegram-Bot-Api-Secret-Token` перевіряється.
- [x] **1.4.** `render.yaml`: `TELEGRAM_BOT_TOKEN` і `SCHEDULER_ENABLED=true` додано до `avtoservis-server`. **Важливо:** `sync:false` — значення прописуються вручну в Render Dashboard для **кожного** сервісу окремо; токен має бути **однаковий** в обох (інакше сервер отримує `401 Unauthorized` від Bot API — вже траплялось).
- [x] **1.5.** `.env.example` оновлено.
- [x] **1.6.** Локальний dev: `BOT_MODE=polling`, `npm run dev:polling`; Node 20.x.
- [x] **1.7.** Секрети: `SERVER_API_KEY`, `WEBHOOK_SECRET` — в env Render; у git не потрапляють.

---

## 2. Сервер: Telegram-канал доставки сповіщень

- [x] **2.1.** Додано в БД зв'язок користувач ↔ Telegram — обрано варіант (а): колонки `telegram_chat_id`, `telegram_linked_at` у `users` (`d1_schema.sql` + авто-міграції в `server/db/d1.js` для sqlite та D1/Postgres).
  - [x] **2.1a (рекомендовано):** колонка `telegram_chat_id` (+ `telegram_linked_at`) у таблиці `users` у `d1_schema.sql` + міграція для існуючих БД.
  - [ ] **2.1b (альтернатива):** окрема таблиця `telegram_links (user_id, chat_id, username, linked_at, notifications_enabled)`.
- [x] **2.2.** Створено `server/services/telegramService.js`: обгортка над Bot API (`sendMessage` з `parse_mode: HTML` і `reply_markup`, `sendToUser(user_id)`, `linkChat`/`unlinkChat`/`findUserByChatId`, `escapeHtml`). Таймаут 10с через AbortController; `chat not found`/`blocked` → автоматичне очищення `telegram_chat_id`. NB: retry для 429 (retry_after) — не реалізовано, за потреби додати.
- [x] **2.3.** Ендпоінти `POST /api/telegram/link` і `DELETE /api/telegram/link` (auth, role=client) у `telegramController.linkTelegram/unlinkTelegram`.
- [x] **2.4.** `server/services/reminderScheduler.js`: у `processReminder()` додано відправку в Telegram через `telegramService.sendToUser` (HTML escape, non-blocking try/catch). Покриває нагадування за датою (`due_date`) **і за пробігом** (`due_mileage` — спрацьовує, коли `vehicles.mileage >= due_mileage`; перевірка кожні 30 хв + щодня о 9:00).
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
- [x] **2.9a.** `POST /api/telegram/users/telegram-login` — вхід за номером телефону без пароля (Telegram верифікує контакт через `request_contact`); працює для акаунтів, створених і через веб. Тільки apiKey, без JWT. Бот `loginUser()` переведено на нього.
- [x] **2.9b.** `POST /api/telegram/session` — відновлення сесії за `chat_id` (apiKey): сервер по `telegram_chat_id` повертає user + свіжий токен. Потрібно, бо `telegram-bot/data/users.json` на ephemeral FS Render стирається при кожному редеплої/рестарті → бот просив логін знову. `userManager.isUserLinked`/`getServerCredentials` тепер самі викликають restore.
- [x] **2.10.** Тести: `server/tests/telegram-routes.test.js` — 15 тестів (apiKey 401/403, link/unlink, role=client 403, reminders/service-records/notifications 200, mileage update 200/400, telegram-login 401/404/200). Пройшли.
- [x] **2.11.** Повідомлення від механіка клієнтам у Telegram: `POST /api/relationships/message` (JWT, role master/mechanic/admin) — `{message, client_ids: [] | 'all'}`; цілі = accepted-клієнти з `client_mechanics`, лише пов'язані з цим механіком. Для кожного: запис у `notifications` (type `mechanic_message`) + `telegramService.sendToUser` (HTML escape, ім'я механіка у заголовку). Доставка паралельно пачками по 10. Відповідь `{sent, skipped, failed, total, reasons, telegram_configured}` — `reasons` показує `not_linked`/`not_configured`/помилки Bot API; `sendToUser` логує пропуски в `[Telegram]` (видно в Render Logs `avtoservis-server`). `GET /clients` повертає `telegram_linked` замість `telegram_chat_id`. UI: «📨 Повідомлення в Telegram» на «Мої клієнти» — чекбокси/«усі» + textarea (4000), toast з причиною невдачі.

---

## 3. Бот: обмеження «тільки клієнти»

- [x] **3.1.** У реєстрації прибрано вибір ролі — завжди `role: 'client'` (`promptRoleSelection` видалено). При логіні/авто-логіні не-клієнтів (master/admin) показується `CLIENT_ONLY_MESSAGE` і прив'язка не виконується.
- [x] **3.2.** Не-клієнти не можуть прив'язати акаунт — перевірка `isClientRole()` на всіх гілках login/auto-login. Клієнтські кнопки для `master` у `getMainKeyboard` — мертвий код, не заважає.
- [x] **3.3.** Оновлено welcome-текст («помічник для перегляду сервісу та сервісної книги вашого авто») і `/help` (додано сервісну книгу, пробіг, нагадування).
- [x] **3.4.** Команди: `setMyCommands` у `startBot` + onText-обробники `/bookings`, `/vehicles`, `/servicebook`, `/mileage`, `/reminders`, `/notifications` (`/start`, `/help` — раніше).

---

## 4. Бот: новий функціонал

### 4.1. Оновлення пробігу
- [x] **4.1.1.** Кнопка «🛣️ Оновити пробіг» → вибір авто (inline `upd_mileage_<vin>`) → запит числа → валідація (`/^\d+$/`) → `PUT /api/telegram/vehicles/:vin` → підтвердження. Якщо новий пробіг < поточного — inline-підтвердження (`mileage_confirm_<vin>`).
- [x] **4.1.2.** Обробка `mileage_<vin>` з щомісячного запиту сервера — той самий флоу `handleUpdateMileage`.
- [x] **4.1.3.** Після оновлення пробігу — `checkMileageReminders()`: активні нагадування з `due_mileage <= новий пробіг` по цьому авто → повідомлення з переліком.

### 4.2. Сервісна книга
- [x] **4.2.1.** Кнопка «📖 Сервісна книга» → вибір авто (`sb_vehicle_<vin>`) → список `service_records` (останні 10) + кнопки деталей `sb_rec_<id>` + «Додати запис».
- [x] **4.2.2.** Деталі запису (`showServiceRecordDetail`, `GET /service-records/:id`).
- [x] **4.2.3.** Додавання запису: `sbrec_vehicle_<vin>` → тип (inline) → дата ДД.ММ.РРРР/«-» → пробіг/«-» → вартість/«-» → опис/«-» → `POST /service-records` (vehicle_id резолвиться з vin).
- [x] **4.2.4.** Підсумок у `showServiceRecords`: «Разом: N записів, витрати X грн» (сума `cost` по всіх записах авто).

### 4.3. Нагадування
- [x] **4.3.1.** Кнопка «🔔 Нагадування» → список активних/виконаних, inline-кнопки: виконати (`rem_done_<id>` — шле повний об'єкт, бо PUT перезаписує поля), видалити (`rem_del_<id>`).
- [x] **4.3.2.** Створення нагадування: `rem_new` → назва (`reminder_title`) → тип (`rem_type_*`) → дата ДД.ММ.РРРР або пробіг або «-» (`reminder_date`) → прив'язка до авто (`rem_veh_*`).
- [x] **4.3.3.** Обробка callback `rem_done_<id>`, `rem_del_<id>` (+ `rem_type_`, `rem_veh_`, `rem_new`).

### 4.4. Перегляд сервісів / записів (наявне — доопрацювати)
- [x] **4.4.1.** «📋 Мої записи» — inline-кнопки `apt_view_<id>` (деталі) і `apt_cancel_<id>` (скасування для pending/confirmed/new через `PUT /appointments/:id/status`), `apt_list` — назад до списку.
- [ ] **4.4.2.** «🔧 Послуги» — згрупувати за категоріями/станціями, кнопка «Записатися» → `appointmentFlow`. **Відкладено:** кнопки «Послуги» і «Новий запис» тимчасово прибрані з меню (флоу запису на ТО доступний через «Мої авто» → «Записатися на ТО»).
- [x] **4.4.3.** Сповіщення «📬 Сповіщення» — список + «Прочитати всі» (`notif_read_all`) + «Оновити».

### 4.5. Технічне
- [x] **4.5.1.** Рефакторинг: винести обробники з `bot.js` у модулі `telegram-bot/bot/*` — `bot.js` лишено як точку входу (~3100 → ~190 рядків). Структура: `config`, `apiClient`, `api` (AutoServiceAPI), `utils`, `state`, `keyboards`, `commands`, `vehicles`, `clientUtils`, `mileage`, `serviceBook`, `reminders`, `notifications`, `appointments`, `addVehicle`, `auth`, `messageHandler`, `callbackHandler`. Залежності передаються через спільний `deps`-об'єкт (без циклічних require).
- [x] **4.5.2.** Валідація вводу: пробіг (`/^\d+$/`), дата ДД.ММ.РРРР (з перевіркою реальності дати — `32.13.2026` більше не валить `toISOString`), VIN (17 символів), телефон (`+380\d{9}`) — у хендлерах `bot/*`; не через `src/validator.js`.
- [x] **4.5.3.** Стани `update_mileage`, `reminder_title`, `reminder_date`, `sbrec_*` + скасування через «❌ Скасувати»/`back_to_main` (очищає `userStates`, `pendingReminder`, `pendingServiceRecord`, `pendingMileage*`, `vehicleData`, `appointmentFlow`); `add_vehicle_*` стани підключено до `handleAddVehicleFlow`.
- [x] **4.5.7.** Виправлені критичні баги (за результатами ручного тестування на проді):
  - `/start`, `/help` були мертвим кодом — бот мовчав на всі повідомлення.
  - Текстові кнопки меню («📞 Контакти» тощо) транслітерувались у латиницю і підпадали під regex держномера → хибний пошук авто. Тепер пошук за номером тільки якщо є цифри.
  - Номер телефону текстом не оброблявся як логін — додано гілку phone→`processRegistration`.
  - Сервер вимагав email-підтвердження для `@telegram.local`/`@phone.local` → логін завжди падав; тепер `.local` вважаються верифікованими.
  - `back_to_main` передавав reply-клавіатуру в `editMessageText` (підтримує лише inline) → кнопка «Скасувати» падала мовчки; тепер inline чиститься + меню окремим повідомленням.
  - `appointmentFlow.handleMessage()` ніколи не викликався → флоу «Запис на ТО» стартував, але відповіді ігнорувались; додано виклик у message-handler + глобальне «❌ Скасувати»/«⬅️ Назад» на першому кроці.
  - `getMechanicsByStation` ходив на `/api/mechanics` без JWT → 401; тепер передає `Authorization`.
  - `handleProfile` викликав неіснуючі `getTokenExpirationTime()`/`getNotificationsEnabled()` → TypeError; виправлено на `tokenExpires`/`preferences.notifications`.
  - `users.json` бота на ephemeral FS Render стирався при редеплої → постійні повторні логіни; додано `POST /api/telegram/session` (restore за `chat_id`) — див. 2.9b.
  - Free-інстанс Render засинав → webhook-оновлення губились; додано `uncaughtException`/`unhandledRejection` handlers, перевірку `secret_token`, `/health` з `uptimeSec` (webhook.js).
  - Контакт із не-українським/битим номером телефону падав із серверним «Невірний формат телефону» — бот тепер валідує `+380\d{9}` до API-виклику і логіює відхилений номер.
- [ ] **4.5.4.** Локалізація uk/ru/en для нових повідомлень.
- [x] **4.5.5.** Обробка `chat not found`/`blocked` — на сервері реалізовано (auto-clear `telegram_chat_id`); у боті не потрібна.
- [x] **4.5.6.** Rate limiting: `createChatRateLimiter(300)` у `bot/utils.js` — мін. 300 мс між апдейтами одного чату для `message` і `callback_query` (анти-флуд).

---

## 5. Безпека

- [x] **5.1.** Токен бота тільки в `.env`/секретах хостингу; `git ls-files` — у репо лише `.env.example` з плейсхолдерами, реальних секретів немає.
- [x] **5.2.** `/api/telegram/*` — `apiKeyMiddleware` на весь роутер + `auth` (JWT) на користувацьких ендпоінтах; `user_id` береться з `req.user` (для `/vehicles` є перевірка `requestedId === req.user.id || role==='master'`).
- [x] **5.3.** Валідація: сервер — `express-validator` (`check`/`validationResult` на vehicles update тощо); бот — власна валідація у хендлерах (пробіг, дати, VIN, телефон).
- [x] **5.4.** HTML-escape: `src/utils/html.js` (`escapeHtml`) застосовано до всіх динамічних інтерполяцій у `parse_mode: 'HTML'` повідомленнях — `formatVehicleDataMessage`, сервіcна книга, нагадування, сповіщення, записи, авто, помилки API.
- [x] **5.5.** Webhook-режим: `webhook.js` реєструє `setWebhook` із `secret_token` і перевіряє `X-Telegram-Bot-Api-Secret-Token` на кожен POST; helmet/rate-limit — базово.
- [x] **5.6.** Прив'язка `chat_id` — виконується лише після успішної авторизації: `POST /api/telegram/link` вимагає JWT (`auth`) + `role=client`, а в боті — верифікований `request_contact` з номером `+380`, який пройшов серверний `telegram-login`. Чужий чат прив'язати неможливо без доступу до акаунта.

---

## 6. Тестування

- [x] **6.1.** Jest-тести бота: `tests/botHandlers.test.js` — 15 тестів для `bot/mileage.js`, `bot/reminders.js`, `bot/serviceBook.js` (мок `bot`/`api`/`deps`), включно з `escapeHtml` і `createChatRateLimiter`. Під час тестів знайдено й виправлено баг `parseOptionalDate` (RangeError на невалідній даті).
- [x] **6.2.** Jest-тести сервера: `server/tests/telegram-routes.test.js` — 15 тестів passing (apiKey, link/unlink, role=client, resources, mileage, telegram-login).
- [ ] **6.3.** Ручне тестування: `npm run dev:polling` локально + `SERVER_API_URL=http://localhost:5001`; повний флоу: /start → контакт → запис → сервісна книга → оновлення пробігу → нагадування.
- [ ] **6.4.** Тест webhook-режиму локально (ngrok/cloudflared tunnel) перед продом.
- [ ] **6.5.** Перевірити cron-джоби: `POST /api/reminders/run-check` і новий mileage-request — запуск вручну, ідемпотентність.

---

## 7. Деплой і запуск

- [x] **7.1.** Production env `avtoservis-telegram-bot`: `TELEGRAM_BOT_TOKEN`, `SERVER_API_URL`, `SERVER_API_KEY`, `WEBHOOK_URL`, `WEBHOOK_SECRET`, `BOT_MODE=webhook` — налаштовано, webhook активний.
- [x] **7.2.** Production env `avtoservis-server`: `TELEGRAM_BOT_TOKEN` (однаковий з ботом!), `SCHEDULER_ENABLED=true`, `SERVER_API_KEY` — у `render.yaml` як `sync:false`, прописано вручну.
- [x] **7.3.** `getWebhookInfo` перевірено (pending=0, без last_error), `/health`, `/status` відповідають.
- [x] **7.4.** Schedulers працюють: `reminderScheduler` (30 хв + 9:00, дати+пробіг), `mileageRequestScheduler` (1-го числа 10:00, `POST /api/telegram/mileage-requests/run` для ручного запуску).
- [x] **7.5.** Документація оновлена: `telegram-bot/README.md` (нова структура `bot/*`), `docs/TELEGRAM_BOT_USER_GUIDE.md` (інструкція користувача).
- [ ] **7.6.** Моніторинг: алерти на помилки в логах Render, метрика «повідомлення не доставлено» (chat not found). Примітка: пропуски доставки тепер логуються в `[Telegram]` на `avtoservis-server`.
- [x] **7.7.** Keep-alive: cron-job.org пінг `GET https://avtoservis-2-0-bot.onrender.com/health` (і сервер) налаштовано і працює. **Увага:** URL має бути `https://`, не `http://` — Render відповідає 301 і cron-job рахує це помилкою.

---

## 8. Майбутні покращення (беклог, не блокери)

- [ ] Підтримка фото в сервісній книзі (фото до/після ремонту).
- [ ] Інлайн-перегляд графіка ТО / прогноз пробігу до наступного ТО.
- [ ] Інтеграція оплати (посилання на оплату) у статусі «готово до видачі».
- [ ] Deep-linking `t.me/bot?start=...` для прив'язки акаунта з веб-застосунку.
- [ ] Mini App замість/разом з ботом для складних сценаріїв.

# План: Viber-бот для клієнтів Avtoservis

> Бот **виключно для клієнтів**: сервісна книга, оновлення пробігу, нагадування,
> сповіщення, статуси записів — паритет з Telegram-ботом (`TELEGRAM_BOT_PLAN.md`).
> Формат: `- [ ]` — не зроблено, `- [x]` — виконано.

---

## 0. Контекст: що вже існує

- `telegram-bot/` — референс-реалізація клієнтського бота (після рефакторингу —
  модулі в `telegram-bot/bot/*`, спільний `deps`-об'єкт).
- Серверний API: `server/routes/telegram.js` (`/api/telegram/*`, apiKey + JWT),
  `server/services/telegramService.js` (sendMessage до Bot API),
  `server/services/reminderScheduler.js`, `server/services/mileageRequestScheduler.js`.
- Авторизація в Telegram-боті — верифікований `request_contact` (`+380`).
- У БД: `users.telegram_chat_id`/`telegram_linked_at`; таблиці `service_records`,
  `reminders`, `notifications`, `appointments`, `vehicles`.

### Ключові відмінності Viber від Telegram (впливають на дизайн)

| Аспект | Telegram | Viber Bot API |
|---|---|---|
| Ідентифікатор | `chat_id` + верифікований контакт | `user.id` — непрозорий, **без номера телефону** |
| Кнопки | inline keyboard (`callback_data`) + reply keyboard | keyboard з `ActionType: reply` (повертає текст) або `callback` (але не скрізь); клавіатура «липка» — показується остання надіслана |
| Вебхук | polling або webhook з `secret_token` | **тільки webhook**, обов'язковий валідний HTTPS + SSL від довіреного CA; `set_webhook` з `auth_token` |
| Форматування | HTML/Markdown | обмежений HTML-підобний (`<b>`, `<i>`, `<u>`, `<s>`, `<font>`); `parse_mode` не потрібен — звичайний текст з тегами |
| Списки | inline-кнопки без обмежень | keyboard: кнопки у стовпчики/рядки, практично ~до 20 кнопок; для довгих списків — пагінація або відповідь номером |
| Медіа | фото/файли | picture/video/file/sticker/contact/location/url — підтримується, але не потрібне MVP |
| Ціна | безкоштовно | Viber Bot API безкоштовний; перевірити ліміти на broadcast/розсилку (п.1.6) |

**Висновок:** механіка флоу (стани, API, тексти) портиться 1:1; відрізняються
шар адаптера (webhook → події), клавіатури та **спосіб прив'язки акаунта** (п.3).

---

## 1. Інфраструктура та конфігурація

- [ ] **1.1.** Створити публічний акаунт (бот) у Viber Admin Panel: https://partners.viber.com — отримати `bot_token` (формат `<token>` для `Authorization: Bearer`).
- [ ] **1.2.** Верифікувати акаунт (ім'я «Avtoservis», опис, аватар) — для клієнтів СТО.
- [ ] **1.3.** Render Web Service `avtoservis-viber-bot` (rootDir `viber-bot/`, `npm start`) — Viber працює тільки в webhook-режимі, окремий Express-процес.
- [ ] **1.4.** Env сервісу: `VIBER_BOT_TOKEN`, `VIBER_WEBHOOK_SECRET` (auth_token для `set_webhook`), `SERVER_API_URL`, `SERVER_API_KEY`, `PORT`.
- [ ] **1.5.** `render.yaml`: додати env-змінні (`sync:false` для секретів), `autoDeploy: true`.
- [ ] **1.6.** Перевірити умови використання Viber Bot API: безкоштовні ліміти на кількість повідомлень/користувачів, чи потрібна модерація для публічного акаунта, чи дозволені бізнес-сповіщення (нагадування/статуси) — зафіксувати в плані перед продом.
- [ ] **1.7.** `.env.example` у `viber-bot/`: `VIBER_BOT_TOKEN`, `VIBER_WEBHOOK_SECRET`, `PORT`.
- [ ] **1.8.** Локальний dev: `BOT_MODE` не потрібен — Viber тільки webhook; локально через `ngrok`/`cloudflared` тунель на `localhost:PORT`.

---

## 2. Сервер: Viber-канал доставки

### 2.1. Зв'язок користувач ↔ Viber

- [ ] **2.1.** Таблиця `user_messengers` (рекомендовано, бо каналів буде ≥2):
  `id, user_id, channel ('viber'|'whatsapp'), external_id (viber user.id / wa_id),
  phone, name, linked_at, notifications_enabled, created_at, updated_at`.
  Унікальний ключ `(channel, external_id)` і `(user_id, channel)`.
  Міграція в `d1_schema.sql` + авто-міграція в `server/db/d1.js` (як для `telegram_chat_id`).
  - [ ] Альтернатива: окрема таблиця `viber_links` за зразком `telegram_links` (п.2.1b Telegram-плану).
- [ ] **2.1a.** Якщо обираємо таблицю `user_messengers` — мігрувати `telegram_chat_id` туди ж або залишити Telegram як є (рішення зафіксувати; мінімальний ризик — не чіпати Telegram).

### 2.2. Сервіс відправки

- [ ] **2.2.** `server/services/viberService.js` — обгортка над Viber REST API:
  - `sendMessage(externalId, text, keyboard?)` → `POST https://chatapi.viber.com/va/send_message`
    з `Authorization: Bearer <token>`, тіло `{receiver, type:'text', text, keyboard?}`.
  - `sendToUser(user_id, ...)` — резолв `external_id` через `user_messengers`.
  - `escapeHtml` для `<b>/<i>/<u>/<s>` (аналог `telegramService`).
  - Таймаут 10с (AbortController); обробка `status != 0` → лог + `status_message`.
  - ` Status 2/3 (unsubscribed/not registered)` → очищення `external_id` у `user_messengers` (як `chat not found` у Telegram).
- [ ] **2.3.** Ендпоінти в `server/routes/viber.js` (`apiKeyMiddleware` на все + `auth` на клієнтських):
  - `POST /api/viber/pair-code` (JWT, role=client) — генерує 6-значний код на 10 хв (таблиця `messenger_pair_codes` або кеш), повертає код для введення в боті.
  - `POST /api/viber/link` (apiKey) — `{code, viber_user_id, name?}`: якщо код валідний → запис у `user_messengers` + `linked_at`.
  - `POST /api/viber/unlink` (apiKey) — видалення зв'язку.
  - `POST /api/viber/session` (apiKey) — аналог `/api/telegram/session`: по `viber_user_id` повернути user + свіжий JWT (бот `users.json` на ephemeral FS — та сама проблема, що й у Telegram).
  - `GET /api/viber/me` (auth) — профіль прив'язки.
- [ ] **2.4.** Монтування клієнтських ресурсів (той самий підхід, що `/api/telegram/*`):
  `router.use('/service-records', serviceRecordRoutes)`, `/reminders`, `/notifications`,
  `/maintenance`, `PUT /vehicles/:vin` (express-validator), `GET /appointments`,
  `POST /appointments` — без дублювання логіки.
- [ ] **2.5.** `reminderScheduler.js` / `mileageRequestScheduler.js` — додати Viber-канал:
  параметр `channel` або паралельна відправка `viberService.sendToUser` + `telegramService.sendToUser`
  для користувачів, у яких `notifications_enabled` для відповідного каналу.
- [ ] **2.6.** Сповіщення про статус запису: у `appointmentController` дублювати в Viber
  (поруч з існуючим Telegram-блоком).
- [ ] **2.7.** `POST /api/relationships/message` (механік → клієнти): підтримати `channels: ['telegram','viber']`
  або окремий параметр — клієнти без Viber-прив'язки → `skipped` з причиною.
- [ ] **2.8.** Тести: `server/tests/viber-routes.test.js` за зразком `telegram-routes.test.js`
  (apiKey 401/403, pair-code/link/unlink, resources 200, mileage 200/400).

---

## 3. Бот: обмеження «тільки клієнти» + прив'язка

- [ ] **3.1.** Бот для клієнтів: реєстрація не потрібна — акаунт уже існує у вебі/Telegram.
  Після `/start`-аналога (перше повідомлення) бот показує: «Увійдіть через сайт →
  Профіль → Месенджери → згенеруйте код і надішліть його мені».
- [ ] **3.2.** Pairing-флоу: користувач генерує код у вебі (`POST /api/viber/pair-code`),
  надсилає боту текстом → бот викликає `POST /api/viber/link` → зберігає сесію локально
  (`userManager`-аналог: `viber-bot/data/users.json` або спільний механізм).
- [ ] **3.3.** Після прив'язки — `POST /api/viber/session` для відновлення сесії
  (як `2.9b` у Telegram-плані).
- [ ] **3.4.** Захист: код одноразовий, TTL 10 хв, прив'язка `viber_user_id` фіксується
  на конкретний акаунт; неможливо прив'язати чужий `viber_user_id`, бо код знає лише
  власник акаунта.
- [ ] **3.5.** Бот блокує не-клієнтів: серверний `link` перевіряє `role=client`
  (або `isClientRole` на клієнті після `/session`).

---

## 4. Бот: функціонал (паритет із Telegram)

Порядок — той самий, що у `TELEGRAM_BOT_PLAN.md` §4. Структура `viber-bot/` — дзеркало `telegram-bot/` (деталі в §6). Адаптерний шар
відмінностей:

- [ ] **4.0.** Каркас сервісу `viber-bot/`: `index.js`/`webhook.js` (Express webhook),
  `src/viberApi.js` (send/set_webhook/get_user_details + HMAC-валідація),
  `bot.js` — точка входу з `deps`-збіркою як у `telegram-bot/bot.js`;
  `POST /viber/webhook` → роутинг `message`/`conversation_started`/`subscribed`.
- [ ] **4.1.** Вебхук: `GET /viber/webhook` не потрібен (Viber не робить challenge —
  `set_webhook` сам пінгує URL; достатньо POST + перевірка `X-Viber-Content-Signature`
  HMAC-SHA256 з `bot_token`). `set_webhook` викликати з `url`, `auth_token`,
  `event_types: ['message','conversation_started','subscribed','unsubscribed','delivered','seen','failed']`,
  `send_name`, `send_photo` за потреби.
- [ ] **4.2.** «Головне меню» як **липка клавіатура**: кнопки Reply — «📋 Мої записи»,
  «🚗 Мої авто», «📖 Сервісна книга», «🛣️ Оновити пробіг», «🔔 Нагадування»,
  «📬 Сповіщення», «📞 Контакти», «⚙️ Профіль». Текст кнопки = текст команди
  (Viber не має `callback_data` для reply-кнопок — мапимо текст→дію).
  - Якщо використовується `ActionType: callback` — зберігати `callback_token`
    у стані; **перевірити підтримку на версії клієнта** (Viber callback buttons
    працюють не на всіх клієнтах — fallback на reply-текст).
- [ ] **4.3.** Списки (авто, записи, нагадування, сповіщення): keyboard з кнопками
  `Назва (індекс)` → відповідь номером, або посторінкова клавіатура `«◀ 1/3 ▶»`.
  Коди дій кодувати у тексті кнопки (`veh:VIN123`) і парсити у message-handler.
- [ ] **4.4.** Флоу пробігу, сервісної книги (перегляд/деталі/додавання), нагадувань,
  сповіщень, записів — порт логіки `telegram-bot/bot/{mileage,serviceBook,reminders,
  notifications,appointments}.js` через спільний API-шар (`/api/viber/*` ≈ `/api/telegram/*`).
- [ ] **4.5.** Додавання авто за номером: у Viber немає `request_contact` —
  номер вводиться текстом; пошук авто за номером працює без авторизації номера,
  але фінальний `addVehicle` вимагає JWT → тому спочатку обов'язкова прив'язка (п.3).
- [ ] **4.6.** Валідація: пробіг `/^\d+$/`, дати ДД.ММ.РРРР + перевірка реальності,
  VIN 17 символів, pairing-код `^\d{6}$` — як у Telegram-хендлерах.
- [ ] **4.7.** Rate limiting: `createChatRateLimiter` по `user.id` (порт з `bot/utils.js`),
  дедуплікація по `message_token`.
- [ ] **4.8.** Тексти: порт українською 1:1 з Telegram-ботом; HTML-теги Viber —
  `<b>`, `<i>`, `<u>`, `<s>` (не `<code>` — замінити на `<font>` або plain).
- [ ] **4.9.** Локалізація (якщо 4.5.4 Telegram-плану буде реалізовано — порт i18n-шару).
- [ ] **4.10.** `viber-bot/README.md` — структура, env, команди (за зразком `telegram-bot/README.md`).

---

## 5. Безпека

- [ ] **5.1.** `VIBER_BOT_TOKEN`, `VIBER_WEBHOOK_SECRET` — тільки в env/секретах.
- [ ] **5.2.** `/api/viber/*` — apiKey + JWT; `user_id` з `req.user`.
- [ ] **5.3.** Pair-code: одноразовий, TTL, rate-limit спроб (5 помилок → блок на 15 хв).
- [ ] **5.4.** Верифікація вебхука: `X-Viber-Content-Signature` (HMAC-SHA256, ключ = bot_token).
- [ ] **5.5.** EscapeHtml для динаміки у текстах (портувати `src/utils/html.js`).
- [ ] **5.6.** HTTPS webhook з валідним SSL (Render дає `*.onrender.com` — підходить;
  якщо власний домен — Let's Encrypt).

---

## 6. Архітектура: окрема папка `viber-bot/`, дзеркало структури Telegram

- [x] **6.1.** Рішення: окремий сервіс `viber-bot/` у корені репозиторію.
- [x] **6.2.** Структура — дзеркало `telegram-bot/`:
  - `viber-bot/bot.js` — точка входу (Express webhook, `module.exports = { ... }`);
  - `viber-bot/webhook.js` — `POST /viber/webhook` (Viber має тільки webhook-режим);
  - `viber-bot/bot/config.js`, `apiClient.js`, `api.js`, `utils.js`, `state.js` —
    ті ж модулі, що в `telegram-bot/bot/`, адаптовані під Viber;
  - `viber-bot/bot/keyboards.js` — Viber keyboard-білдери (замість inline_keyboard);
  - `viber-bot/bot/commands.js`, `vehicles.js`, `clientUtils.js`, `mileage.js`,
    `serviceBook.js`, `reminders.js`, `notifications.js`, `appointments.js`,
    `addVehicle.js`, `auth.js` — порт логіки Telegram-хендлерів 1:1
    (ті самі тексти, валідації, стани); відмінності лише в каналі відправки
    (`viberApi.sendMessage` замість `bot.sendMessage`) і клавіатурах;
  - `viber-bot/bot/messageHandler.js`, `callbackHandler.js` —
    замість callback-кнопок Viber reply-кнопки → текстові команди
    (`veh:VIN123` коди парсяться в messageHandler);
  - `viber-bot/src/viberApi.js` — REST-клієнт (`send_message`, `set_webhook`,
    `get_user_details`, HMAC-валідація вебхука);
  - `viber-bot/src/userManager.js` — `data/users.json` з `viber_user_id` + JWT.
- [x] **6.3.** Чому не спільний `messenger-bot/shared/`: проєкт не монорепо з
  workspaces; Telegram-модулі жорстко прив'язані до `node-telegram-bot-api`;
  дублювання безпечніше для продового Telegram-бота і дає незалежний деплой.
  Якщо логіка розійдеться — це свідома ціна за ізоляцію платформ.

---

## 7. Тестування

- [ ] **7.1.** Jest: адаптер `viberApi` (мок fetch), парсинг webhook-пейлоадів
  (`message`, `conversation_started`), keyboard-білдер, rate limiter —
  за зразком `tests/botHandlers.test.js`.
- [ ] **7.2.** Серверні тести `viber-routes.test.js` (п.2.8).
- [ ] **7.3.** Ручне тестування локально через тунель: pair-code → прив'язка →
  меню → сервісна книга → пробіг → нагадування → сповіщення.
- [ ] **7.4.** Прод: `set_webhook` → перевірити `get_webhook_info`-еквівалент
  (у Viber — повторний `set_webhook` повертає поточний URL), `/health`, логи.

---

## 8. Деплой і запуск

- [ ] **8.1.** `render.yaml`: сервіс `avtoservis-viber-bot` (rootDir `viber-bot/`,
  `npm run start` → webhook).
- [ ] **8.2.** Keep-alive: Viber webhook — pull-модель, Render free-сервіс засинає;
  додати cron-job.org пінг `/health` (як для Telegram-бота §7.7).
- [ ] **8.3.** Моніторинг: логи Render, алерти на `status != 0` у send_message.

---

## 9. Майбутні покращення (беклог)

- [ ] Rich Media / зображення в сервісній книзі (Viber `picture`/`file`).
- [ ] Viber «розумні» клавіатури (api level 3): `TextSize`, `BgColor` для кращого UX.
- [ ] Broadcast-кампанії (акції СТО) — якщо Viber дозволить безкоштовно.
- [ ] Підтримка `conversation_started` → глибоке привітання з контекстом `context` (deep-link).

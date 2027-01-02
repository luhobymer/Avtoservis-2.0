# План: WhatsApp-бот для клієнтів Avtoservis

> Бот **виключно для клієнтів**: сервісна книга, оновлення пробігу, нагадування,
> сповіщення, статуси записів — паритет з Telegram-ботом (`TELEGRAM_BOT_PLAN.md`)
> та Viber-ботом (`VIBER_BOT_PLAN.md`).
> Формат: `- [ ]` — не зроблено, `- [x]` — виконано.

---

## 0. Контекст: що вже існує

- `telegram-bot/` — референс-реалізація (модулі `telegram-bot/bot/*`, `deps`-патерн).
- `VIBER_BOT_PLAN.md` — паралельний план; спільні серверні рішення
  (`user_messengers`, `/api/<channel>/*`, scheduler-канали) синхронізувати.
- Сервер: `server/routes/telegram.js`, `server/services/telegramService.js`,
  `reminderScheduler.js`, `mileageRequestScheduler.js`.
- Авторизація: телефон `+380` — ідентичність WhatsApp-користувача збігається
  з номером телефону (`wa_id`/`from`), що спрощує прив'язку.

### Ключові відмінності WhatsApp від Telegram/Viber (критично для дизайну)

| Аспект | Telegram | WhatsApp Cloud API |
|---|---|---|
| Ідентифікатор | `chat_id` + контакт | `from` = **номер телефону** (E.164 без `+`) — верифікований WhatsApp'ом |
| Кнопки | inline keyboard без обмежень | **reply buttons: макс 3**, **list message: макс 10 рядків** — меню треба пакувати в списки/кнопки |
| Вікно 24 год | немає | **customer service window**: вільний текст лише 24 год після останнього повідомлення юзера; поза вікном — лише **pre-approved template messages** (utility/marketing/auth) |
| Ініціація | бот може писати будь-коли | бот може писати юзеру лише у вікні або шаблонами; юзер має **opt-in** |
| Вебхук | polling/webhook | тільки webhook: `GET` verification challenge (`hub.verify_token`) + `POST` messages; підпис `X-Hub-Signature-256` (HMAC app secret) |
| Тарифи | безкоштовно | templates — за тарифами Meta (utility/marketing/auth окремо); service messages у вікні — безкоштовно; ліміти рівнів бізнес-активності (250→1k→10k→∞) |
| Очікування | — | typing indicator, read receipts — не критично для MVP |

**Найбільший ризик:** серверні ініційовані повідомлення (нагадування, статуси
записів, щомісячний запит пробігу, повідомлення механіка) **майже завжди
поза 24-год вікном** → потрібні WhatsApp **template messages** з pre-approval
Meta. Це найдовший етап (модерація шаблонів).

---

## 1. Інфраструктура та конфігурація

### 1.1. Meta Business

- [ ] **1.1.** Meta Business Account + WhatsApp Business App перетворити на
  **WhatsApp Business Platform (Cloud API)** — https://developers.facebook.com/docs/whatsapp/cloud-api.
- [ ] **1.2.** Створити WhatsApp Business Phone Number (окремий номер, не той,
  що у Telegram-бота — номери не переносяться між платформами).
- [ ] **1.3.** Отримати: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`,
  `WHATSAPP_ACCESS_TOKEN` (System User token, permanent), `WHATSAPP_APP_SECRET`,
  `WHATSAPP_VERIFY_TOKEN` (власний рядок для webhook challenge).
- [ ] **1.4.** Підтвердження бізнесу в Meta (для templates і лімітів) — якщо ще не пройдено.

### 1.2. Рішення щодо провайдера

- [ ] **1.2a (рекомендовано):** напряму Cloud API — дешевше, більше контролю.
- [ ] **1.2b (альтернатива):** BSP (Twilio, 360dialog, WATI) — простіше
  onboard/підтримка, дорожче, менше контролю над templates. Обрати до старту.

### 1.3. Сервіс

- [ ] **1.3.** Render Web Service `avtoservis-whatsapp-bot` (rootDir `whatsapp-bot/`,
  `npm start`) — окремий сервіс, структура дзеркалить `telegram-bot/` (див. §6).
- [ ] **1.4.** Env: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`,
  `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `SERVER_API_URL`, `SERVER_API_KEY`, `PORT`.
- [ ] **1.5.** `render.yaml` + `.env.example` + keep-alive cron (як Viber §8.2).

---

## 2. Сервер: WhatsApp-канал доставки

### 2.1. Зв'язок користувач ↔ WhatsApp

- [ ] **2.1.** Використати спільну `user_messengers` з `VIBER_BOT_PLAN.md` §2.1:
  `channel='whatsapp'`, `external_id=wa_id` (E.164 без `+`), `phone` — той самий номер.
- [ ] **2.1a.** Оскільки `from` = номер телефону, `phone` у `user_messengers` = `external_id`.

### 2.2. Сервіс відправки

- [ ] **2.2.** `server/services/whatsappService.js`:
  - `sendText(externalId, text)` → `POST https://graph.facebook.com/v21.0/{phone_number_id}/messages`,
    `{messaging_product:'whatsapp', to, type:'text', text:{body}}` — лише у 24-год вікні.
  - `sendInteractiveButtons(externalId, body, buttons[≤3]{id,title})` — `type:'interactive', interactive:{type:'button'}`.
  - `sendInteractiveList(externalId, header, body, rows[≤10]{id,title,description})` — `type:'list'`.
  - `sendTemplate(externalId, templateName, language, components)` — для ініційованих повідомлень.
  - `sendToUser(user_id, ...)` — резолв через `user_messengers`.
  - Обробка помилок: `(#131047) Re-engagement message` (вікно закрито) → fallback на template;
    `(#131026) Message undeliverable` → очищення `external_id`.
- [ ] **2.3.** Ендпоінти `server/routes/whatsapp.js` (apiKey + auth) — дзеркало Viber §2.3:
  - `POST /api/whatsapp/link` (apiKey) `{wa_id, phone?, name?}` — авто-створення пари:
    на відміну від Viber, номер верифікований → можна `telegram-login`-style:
    `POST /api/whatsapp/login` (apiKey) `{phone}` → loginUser → linkUserToServer → запис `user_messengers`.
    **Або** pairing-code для однакового UX з Viber — обрати (рекомендовано login-style: номер уже доведений WhatsApp'ом).
  - `POST /api/whatsapp/unlink`, `POST /api/whatsapp/session`, `GET /api/whatsapp/me`.
- [ ] **2.4.** Монтування ресурсів: `/service-records`, `/reminders`, `/notifications`,
  `/maintenance`, `PUT /vehicles/:vin`, `/appointments` — реюз роутів.
- [ ] **2.5.** Schedulers: `reminderScheduler`, `mileageRequestScheduler` —
  Viber/WhatsApp-канали. **Увага:** WhatsApp-ініційовані повідомлення → templates
  (п.2.6), не free-form.
- [ ] **2.6.** **Templates (найдовший етап):** підготувати й подати на апрув у Meta:
  - `avtoservis_reminder` (utility) — `{{1}}`=назва нагадування, `{{2}}`=дата/пробіг.
  - `avtoservis_status` (utility) — `{{1}}`=статус запису, `{{2}}`=дата.
  - `avtoservis_mileage_request` (utility) — `{{1}}`=марка/модель, `{{2}}`=пробіг-кнопка? (кнопки у templates — URL/quick reply; quick-reply `mileage_<vin>` працює).
  - `avtoservis_mechanic_message` (utility) — `{{1}}`=ім'я механіка, `{{2}}`=текст.
  - Кожен template: `language: uk`, components body+footer, quick-reply buttons де треба.
  - Апрув зазвичай 24–48 год; utility зазвичай проходять швидко.
- [ ] **2.7.** `appointmentController` — статуси: для WhatsApp-користувачів слати template
  (поза вікном) або free-form (якщо вікно відкрите — перевіряти неможливо без збереження
  `last_user_message_at`; **зберігати timestamp останнього вхідного** у `user_messengers`
  → якщо <24 год → free-form, інакше template).
- [ ] **2.8.** `POST /api/relationships/message` — підтримка `channels` + WhatsApp template.
- [ ] **2.9.** Тести: `server/tests/whatsapp-routes.test.js` за зразком telegram-тестів.

---

## 3. Бот: обмеження «тільки клієнти» + прив'язка

- [ ] **3.1.** Перший контакт → привітання + інструкція: «Увійдіть на сайті →
  Профіль → Месенджери → WhatsApp → прив'яжіть цей номер» АБО бот сам:
  «Надішліть номер телефону, прив'язаний до акаунта Avtoservis» →
  `POST /api/whatsapp/login {phone: wa_id_from_webhook}` — номер уже верифікований
  платформою, тож додатковий pairing-code не потрібен (на відміну від Viber).
- [ ] **3.2.** Після login — `linkTelegramToServer`-аналог: `userManager.linkUserToServer`
  локально + `POST /api/whatsapp/link` на сервері + session-restore (`/api/whatsapp/session`).
- [ ] **3.3.** Не-клієнти блокуються `isClientRole()` — як у Telegram.
- [ ] **3.4.** Opt-out: обробка `statuses` з `errors`/`user blocked` + кнопка
  «Відмовитись від сповіщень» → `notifications_enabled=0` (WhatsApp вимагає можливість opt-out).

---

## 4. Бот: функціонал (паритет)

Структура `whatsapp-bot/` — дзеркало `telegram-bot/` (див. Viber-план §6 для
обґрунтування окремих папок). Відмінності WhatsApp сконцентровані в адаптері:

- [ ] **4.0.** Каркас `whatsapp-bot/`: `bot.js` (deps-збірка як у `telegram-bot/bot.js`),
  `src/whatsappApi.js` (send/interactive/templates), `webhook.js` —
  `GET /webhook` (verification: `hub.mode=subscribe`, `hub.verify_token` збіг →
  `hub.challenge`), `POST /webhook` (перевірка `X-Hub-Signature-256` =
  HMAC-SHA256(body, app_secret)).
- [ ] **4.1.** Роутинг вхідних: `messages[].type` = `text` | `interactive`
  (`button_reply.id`/`list_reply.id`) | `button` (template quick-reply) |
  `image`/`document` (ігнор/MVP); `contacts` — ігнор. `statuses` — лише логування.
- [ ] **4.2.** **Меню-стратегія** (головна відмінність від Telegram):
  - Головне меню → `interactive list` (до 10 рядків): Мої записи, Мої авто,
    Сервісна книга, Оновити пробіг, Нагадування, Сповіщення, Контакти, Профіль.
  - Дії з параметрами → `interactive button` (≤3) або `list` (≤10):
    вибір авто, вибір запису, підтвердження дій.
  - Вільний текст → той самий message-handler (стани флоу), що й у Telegram.
  - Коди дій = `button_reply.id`/`list_reply.id` (аналог `callback_data`, ≤256 символів).
- [ ] **4.3.** Флоу пробігу/сервісної книги/нагадувань/сповіщень/записів —
  порт логіки Telegram-хендлерів; `sendMessage`→`sendText`/`sendInteractive*`,
  `reply_markup.inline_keyboard`→`interactive`.
- [ ] **4.4.** Додавання авто: номер вводиться текстом (як Viber); після прив'язки —
  той самий `add_vehicle_*` флоу.
- [ ] **4.5.** Валідація: як Telegram (пробіг, дати+реальність, VIN, телефон `+380`).
- [ ] **4.6.** Rate limiting + дедуплікація по `messages[].id` (Meta може ретраїти webhook).
- [ ] **4.7.** EscapeHtml — WhatsApp text **не підтримує HTML**: надсилати plain text
  (мокапи `<b>` прибрати або замінити `*bold*` — WhatsApp підтримує `*bold*`, `_italic_`,
  `~strike~`, `` `code` ``). Потрібен `whatsappFormat`-адаптер замість escapeHtml.
- [ ] **4.8.** Opt-in: перше повідомлення юзера = opt-in; зберігати згоду
  (`opted_in_at` у `user_messengers`).

---

## 5. Безпека

- [ ] **5.1.** `WHATSAPP_ACCESS_TOKEN` (System User, без expiry), `WHATSAPP_APP_SECRET`,
  `WHATSAPP_VERIFY_TOKEN` — тільки в env.
- [ ] **5.2.** `/api/whatsapp/*` — apiKey + JWT; `user_id` з `req.user`.
- [ ] **5.3.** Webhook: `X-Hub-Signature-256` верифікація + `hub.verify_token`.
- [ ] **5.4.** WhatsApp номер = ідентичність → login-style прив'язка безпечний
  (номер доведений платформою); все одно `role=client` на сервері.
- [ ] **5.5.** Шаблони без PII в тексті (Meta політика); `escapeHtml` не потрібен —
  форматування WhatsApp (`*bold*`).
- [ ] **5.6.** Дані юзерів: Meta Business Data Sharing Terms — не передавати
  стороннім сервісам; Our API calls — до graph.facebook.com лише.

---

## 6. Тестування

- [ ] **6.1.** Jest: парсинг webhook-пейлоадів (text, button_reply, list_reply,
  template button, statuses), `whatsappFormat`, rate limiter, fallback free-form→template.
- [ ] **6.2.** Серверні тести `whatsapp-routes.test.js`.
- [ ] **6.3.** Ручне: Meta-provided test number → login → меню → усі флоу.
- [ ] **6.4.** Тест 24-год вікна: через >24 год після останнього повідомлення —
  нагадування має піти template'ом (перевірити `last_user_message_at` логіку).
- [ ] **6.5.** Templates: апрув у Meta, тестова відправка кожного template.

---

## 7. Деплой і запуск

- [ ] **7.1.** `render.yaml`: `avtoservis-whatsapp-bot` (rootDir `whatsapp-bot/`).
- [ ] **7.2.** Webhook у Meta App Dashboard: `https://<service>.onrender.com/webhook`,
  verify token, subscribe `messages` field.
- [ ] **7.3.** Keep-alive cron `/health`.
- [ ] **7.4.** Моніторинг: delivery `statuses` (sent/delivered/read/failed),
  вікно 24 год, template approvals.

---

## 8. Беклог

- [ ] WhatsApp Flows (формуляри) для сервісної книги замість текстових кроків.
- [ ] Каталог/швидкі replies з товарами (не актуально — послуги, не e-commerce).
- [ ] Broadcast розсилки (opt-in сегменти) — тільки templates.
- [ ] Мультимовність templates (uk/en) за вибором мови профілю.

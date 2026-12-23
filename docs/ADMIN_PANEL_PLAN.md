# План доопрацювання адмін-панелі Avtoservis

> **Мета:** детальний, виконуваний план доопрацювання сторінки адміністратора
> (`/admin` — `AdminPanel.jsx`). План розрахований так, щоб будь-хто міг продовжити
> роботу: кожен пункт — окремий, з файлами, ендпоінтами та критерієм готовності.
>
> **Статус:** актуалізовано 2026-12-22. Виконано: Етап A (A1, A2, частково A4).
> Тимчасовий адмін-логін створено (див. §7).

---

## Зміст

1. [Контекст і поточна архітектура](#1-контекст-і-поточна-архітектура)
2. [Тестовий адмін-акаунт](#2-тестовий-адмін-акаунт)
3. [Етап A — підключення готових компонентів](#3-етап-a--підключення-готових-компонентів)
4. [Етап B — довідники (марки/моделі, виробники)](#4-етап-b--довідники)
5. [Етап C — каталог запчастин](#5-етап-c--каталог-запчастин)
6. [Етап D — доопрацювання існуючих вкладок](#6-етап-d--доопрацювання-існуючих-вкладок)
7. [Відкладено — адміністрування конкретного СТО](#7-відкладено--адміністрування-конкретного-сто)
8. [Відкриті питання](#8-відкриті-питання)
9. [Довідник: команди та конвенції](#9-довідник-команди-та-конвенції)

---

## 1. Контекст і поточна архітектура

### 1.1. Файли адмін-панелі

| Файл | Призначення |
|---|---|
| `client/src/pages/AdminPanel.jsx` | Сторінка `/admin`, рендерить вкладки. Доступ: `isAdmin()` з `useAuth()` |
| `client/src/context/AuthContext.jsx` | `isAdmin() === isMaster()`; дозволені ролі: `client`, `master` |
| `client/src/components/admin/DashboardStats.jsx` | Вкладка «Дашборд» — рахує статистику на клієнті через DAO |
| `client/src/components/admin/StationsManagement.jsx` | ✅ НОВЕ — CRUD СТО (`/api/stations`) |
| `client/src/components/admin/ServicesManagement.jsx` | CRUD послуг (`servicesDao` → `/api/services`) |
| `client/src/components/admin/UsersManagement.jsx` | CRUD користувачів (`/api/admin/users`) |
| `client/src/components/admin/VehiclesManagement.jsx` | Список авто (`/api/admin/vehicles`) |
| `client/src/components/admin/AppointmentsManagement.jsx` | Список записів (`/api/admin/appointments`) |
| `client/src/components/admin/ServiceRecordsManagement.jsx` | Сервісні записи (`/api/admin/service-records`) |
| `client/src/components/admin/PartsManagement.jsx` | CRUD запчастин (`/api/parts`) |
| `client/src/components/admin/InsuranceManagement.jsx` | CRUD страхових полісів (`/api/insurance`) |
| `client/src/api/dao/stationsDao.js` | ✅ НОВЕ — DAO для `/api/stations` |

### 1.2. Backend

| Ендпоінт | Файл | Примітки |
|---|---|---|
| `GET/POST/PUT/DELETE /api/admin/users` | `server/routes/admin.js` | `adminAuth` = `role === 'master'` |
| `GET /api/admin/stats` | `server/routes/admin.js` | Повертає агреговану статистику (вже є, але `DashboardStats` її не використовує) |
| `GET /api/admin/vehicles`, `/appointments`, `/service-records` | `server/routes/admin.js` | Тільки читання |
| `GET/POST/PUT/DELETE /api/stations` | `server/routes/serviceStations.js` + `controllers/serviceStationController.js` | `checkAdmin` дозволяє `master`, `mechanic`. GET повертає `services[]`, `mechanics[]` |
| `GET/POST/PUT/DELETE /api/services`, `/api/service-categories` | `server/routes/services.js`, `serviceCategories.js` | |
| `GET/POST/PUT/DELETE /api/parts` | `server/routes/parts.js` | `manufacturer` — вільний текст |
| `GET/POST/PUT/DELETE /api/insurance` | `server/routes/insurance.js` | Привілейовані ролі бачать усі записи |

### 1.3. Схема БД (`d1_schema.sql`, SQLite `server/avtoservis.sqlite` локально)

- `users`: `id, email (NOT NULL), password, role, name, phone, ...`
- `service_stations`: `id, name, address, phone, working_hours, description`
- `services`: `id, name, description, price/base_price, duration/duration_minutes, service_station_id|station_id, is_active`
- `vehicles`: `make`, `model` — **вільний текст**, довідників немає
- `parts`: `name, article, manufacturer (текст), price, warranty_period, part_number`
- `insurance`: `vehicle_vin, policy_number, insurance_company, start_date, end_date`

### 1.4. Відомі прогалини відносно ТЗ (§2.2)

| Вимога ТЗ | Статус |
|---|---|
| Управління користувачами | ✅ Є |
| Управління СТО | ✅ Backend + ✅ UI (зроблено в Етапі A) |
| Налаштування послуг | ✅ UI підключено; прив'язка до СТО — відкладено |
| Каталог запчастин | ⚠️ Базовий CRUD; немає фото/категорій/фільтрів |
| Марки та моделі авто | ❌ Немає довідника |
| Виробники запчастин | ❌ Немає довідника |
| Страхування | ✅ UI додано в Етапі A |
| 3 ролі (адмін СТО / майстер / клієнт) | ⏸ Відкладено (§7) |

---

## 2. Тестовий адмін-акаунт

> Тимчасово, для початку. **Змінити/видалити перед продом.**

### Прод (основний)

- **Логін:** `+380931112233` (або `0931112233` — клієнт нормалізує в `+380...`)
- **Пароль:** `adminsanya`
- **Роль:** `master` → `isAdmin() = true`
- **Створено:** через `POST /api/auth/register` на проді (phone-only реєстрація, без email — email_verified=1 одразу). ID: `dd69cd93-147f-4acf-a43a-7c8e465567d5`.
- Чому не `admin`: логін без `@` трактується як телефон, а телефон у проді має бути реальним форматом `+380...`; phone-only реєстрація не потребує підтвердження email.

### Локальна SQLite (для dev)

- **Логін:** `admin`, **пароль:** `adminsanya`
- `users.phone='admin'`, `email='admin@avtoservis.local'`, `role='master'`; ID `81888e90-53b3-4cd5-a197-b552492286dc` у `server/avtoservis.sqlite`.
- Для локального входу розкоментувати `VITE_API_BASE_URL=http://localhost:5001` у `client/.env.development`.
- **УВАГА:** локальні Cloudflare-токени в `.env` невалідні (401) → `getDb()` локально працює через SQLite-fallback. Якщо токен стане валідним, локальний юзер «зникне» — створити повторно: `node server/scripts/create_admin_user.js`.

**Як змінити пізніше:** оновити `password` (bcrypt) у таблиці `users` або створити нового
користувача через `/api/auth/register` з `role: 'master'` і реальним email.

---

## 3. Етап A — підключення готових компонентів ✅ ВИКОНАНО

- [x] **A1. Вкладки в `AdminPanel.jsx`** — додано `StationsManagement`, `ServicesManagement`, `InsuranceManagement`; вкладки зроблено `variant="scrollable"` (9 вкладок). Порядок: Dashboard, СТО, Послуги, Користувачі, Авто, Записи, Сервісні записи, Запчастини, Страхування.
- [x] **A2. `stationsDao.js` + `StationsManagement.jsx`** — CRUD через `/api/stations` (name, address, phone, working_hours, description). Створено за зразком `ServicesManagement.jsx`.
- [x] **A3. i18n** — додано ключі в `uk`/`ru`/`en` `translation.json`: `admin.{parts,services,stations,insurance,addStation,newStation,editStation,noStations,confirmDeleteStation,stationName,stationAddress,stationPhone,stationWorkingHours,stationWorkingHoursHint}`, повна секція `insurance.*` (16 ключів), `cars.fetch_error`, `service.*`, `master.*` (ключі для `ServicesManagement`). Перевірено `npm run check:locales` — усі локалі повні (383 ключі).
- [x] **A4. Баг у `InsuranceManagement.jsx`** — початковий `formData` містив `car_id`, а форма працює з `vehicle_vin`; виправлено.
- [x] **A5.** Додано захист від `null` дат у `InsuranceManagement.jsx` (`start_date`/`end_date` → `''`). Empty states (`Alert severity="info"`) вже є в `ServicesManagement`/`StationsManagement`; у `InsuranceManagement` таблиця без empty-state — **можна додати пізніше в D6**.
- [x] **A6. Рішення:** `DashboardStats` **лишаємо на DAO** (`usersDao/vehiclesDao/appointmentsDao/serviceRecordsDao` → `/api/admin/*`). Причина: компонент показує recent-списки з іменами користувачів, а `/api/admin/stats` повертає агрегати без деталей; повні списки все одно потрібні для `recentAppointments/recentServiceRecords`. Ендпоінт `/api/admin/stats` лишається для інших споживачів.

**Критерій готовності Етапу A:** усі 9 вкладок відкриваються без помилок у консолі, CRUD працює для СТО/послуг/страховок.

---

## 4. Етап B — довідники

### B1. Довідник марок і моделей авто ✅ ВИКОНАНО

- [x] Таблиці `car_brands`, `car_models` додано в `d1_schema.sql` (поля `name`, `name_uk/ru/en`, `is_active`; `car_models.brand_id` + індекс). Міграція автоматична через `ensureSchemaSqliteSync`.
- [x] CRUD-ендпоінти в `server/routes/admin.js`: `/api/admin/car-brands` (GET з вкладеними `models[]`, POST, PUT, DELETE — видаляє і моделі), `/api/admin/car-models` (GET з `?brand_id=`, POST, PUT, DELETE).
- [x] DAOs: `client/src/api/dao/carBrandsDao.js`, `client/src/api/dao/partManufacturersDao.js`.
- [x] Компонент `client/src/components/admin/DirectoriesManagement.jsx` (Accordion по марках → таблиця моделей + секція виробників), вкладка «Довідники» в `AdminPanel.jsx`, ключі i18n у 3 локалях.
- [x] Тестові дані: `server/scripts/seed_directories.js` (локальна SQLite, ідемпотентний) і `server/scripts/seed_directories_api.js` (через REST API — для прод/D1). **На проді (D1) вже засіяно**: 5 марок × 3 моделі + 8 виробників. Запуск API-варіанту: `cd server && ADMIN_IDENTIFIER=+380931112233 ADMIN_PASSWORD=adminsanya node scripts/seed_directories_api.js`.
- [x] Фікс D1: `run()` повертає `meta.last_row_id`, не `lastInsertRowid` — додано `lastInsertId()` у `admin.js`.
- [x] Навігація: у `MainLayout.jsx` додано пункт меню «Адміністрування» → `/admin` для майстрів (`nav.adminPanel` у 3 локалях). `/` для майстра = `MasterDashboard` (робочий простір), адмінка — окрема сторінка.
- [x] Перевірено вручну: login `admin`/`adminsanya` → GET/POST/PUT/DELETE працюють.

### B2. Довідник виробників запчастин ✅ ВИКОНАНО

- [x] Таблиця `part_manufacturers (id, name, country, is_active)` в `d1_schema.sql`.
- [x] CRUD `/api/admin/part-manufacturers` в `admin.js`.
- [x] UI — секція «Виробники запчастин» у `DirectoriesManagement.jsx`.

### B3. Прив'язка існуючих даних до довідників ✅ ВИКОНАНО

- [x] `parts.manufacturer`: у `PartsManagement.jsx` текстове поле замінено на `Autocomplete freeSolo` зі списком активних виробників з `partManufacturersDao` — можна обрати зі списку або ввести своє (в БД як і раніше пишеться текст `manufacturer`). Додано відсутні ключі `parts.*` (title, article, manufacturer, warranty_period, add_new, edit, fetch_error тощо) у 3 локалях.
- [x] `vehicles.make/model`: форма `client/src/components/vehicle/VehicleForm.jsx` **вже використовує** `Autocomplete` з даними `client/src/data/vehicleData.js` (`brandModelYears`) — окремої роботи не потрібно. За бажанням пізніше можна синхронізувати `vehicleData.js` з БД-довідником `car_brands`/`car_models` (наприклад, генерувати JSON при seed).
- [x] Опційно: імпорт `vehicleData.js` ↔ `car_brands/car_models` — **зроблено**: `car_models` має `start_year`/`end_year`, `GET /api/admin/car-catalog` (auth-only) віддає каталог будь-якому юзеру, `useVehicleCatalog` хук у `VehicleForm`/`VehicleDetails` бере дані з API з fallback на `vehicleData.js`. Імпорт виконано: `server/scripts/import_vehicle_data_api.js` → 62 нові марки, 539 моделей, 12 оновлено з роками (всього 66 марок у файлі). **Відоме дублювання:** сіджена марка `Mercedes-Benz` і імпортована `MercedesBenz` — різні рядки, можна об'єднати вручну в адмінці.

**Критерій готовності Етапу B:** адмін може CRUD-ити марки/моделі/виробників; форми авто і запчастин пропонують значення зі списку.

---

## 5. Етап C — каталог запчастин (ТЗ §3.2.2)

- [ ] **C1. Поля запчастини:** категорія (`part_categories` таблиця або довідник), характеристики (JSON або key-value), `vehicle_compatibility` (прив'язка до марок/моделей), фото (multiple).
- [ ] **C2. Завантаження фото:** через існуючий `/api/upload`; прев'ю перед завантаженням; зберігання в `uploads/`.
- [ ] **C3. Пошук/фільтри** в `PartsManagement.jsx`: за назвою, артикулом, виробником, категорією, маркою авто.
- [ ] **C4. Історія цін/використання:** таблиця `part_price_history` або лог у `service_history`; вивід у картці запчастини.
- [ ] **C5. OCR для запчастин** (ТЗ §3.2.2, `tesseract.js` вже є в стеку, `eng.traineddata`/`ukr.traineddata` лежать у корені): кнопка «Розпізнати з фото» в формі запчастини.

---

## 6. Етап D — доопрацювання існуючих вкладок

- [ ] **D1. Користувачі** (`UsersManagement.jsx` + `/api/admin/users`): фільтр за роллю, пошук по email/phone/name, пагінація, редагування ролі, блокування (`is_blocked` — потрібна колонка + міграція).
- [ ] **D2. Автомобілі** (`VehiclesManagement.jsx`): кнопки редагування/видалення (зараз, ймовірно, тільки перегляд — перевірити), фільтри за маркою/користувачем.
- [ ] **D3. Записи** (`AppointmentsManagement.jsx`): зміна статусу запису з адмінки (endpoint `PUT /api/appointments/:id/status` — перевірити наявність, інакше додати в `appointments.js`).
- [ ] **D4. Сервісні записи**: фільтри за авто/датою/типом.
- [ ] **D5. Дашборд**: графіки (статуси записів, активність), або спростити до таблиць; залежить від рішення A6.
- [ ] **D6. Глобальні:** підтвердження видалення через `Dialog` замість `window.confirm`, snackbar-сповіщення про успіх у всіх вкладках (зараз не скрізь є), i18n-покриття 100% (прогнати `npm run check:locales`).

---

## 7. Відкладено — адміністрування конкретного СТО

> Окремий етап, коли буде зрозуміла модель multi-СТО.

- [ ] **E1. Ролі:** додати `admin` (адмін СТО) окрім `master` (незалежний майстер) і `client`. Зачепить: `AuthContext.jsx` (`isAdmin`, `allowed`), `server/middleware/checkRole.js` (`checkAdmin`, `checkMechanic`), `server/routes/admin.js` (`adminAuth`), реєстрацію (`authController.js` — `isRoleAllowed`).
- [ ] **E2. Прив'язка до СТО:** `station_id` у `users`/`services`/`appointments`; адмін бачить тільки своє СТО.
- [ ] **E3. Обмежений UI для майстра:** приховати вкладки СТО/користувачів-не-клієнтів тощо.
- [ ] **E4. Публічний профіль СТО**, графік роботи, спеціалізації механіків.
- [ ] **E5. Міграція користувачів + тести ролей.**

---

## 8. Відкриті питання

1. Чи `master` зараз = адмін СТО, а незалежний майстер — окрема роль? (для Етапу E)
2. Чи адмін прив'язаний до одного СТО (`station_id`), чи є super-admin над усіма? (для E2)
3. Джерело довідника марок/моделей: ручний ввід чи імпорт (NHTSA API / CSV)?
4. `vehicles.make/model`: мігрувати на `brand_id`/`model_id` чи залишити текст + автодоповнення?
5. Чи потрібна блокування користувачів (`is_blocked`) — є в ТЗ неявно (безпека)?

---

## 9. Довідник: команди та конвенції

### Команди

```bash
# клієнт
cd client
npm run dev          # dev-сервер Vite
npm run build        # продакшн-збірка (vite build)
npm run check:locales   # перевірка повноти перекладів uk/ru/en
npm run check:placeholders
npm run lint
npm run typecheck

# сервер
cd server
npm run dev          # (перевірити script у server/package.json)
npm test             # jest
```

### Конвенції

- **API-клієнт:** кожен домен — окремий DAO у `client/src/api/dao/*Dao.js`; патерн: `requestJson(url, {method, body})` з `Authorization: Bearer` з `localStorage.auth_token`, `resolveUrl` з `client/src/config/api`. Копіювати `stationsDao.js` як шаблон.
- **Компоненти адмінки:** MUI (`Table`, `Dialog`, `TextField`), `useTranslation()`, стан `loading/error/items/open/selected/form`, `window.confirm` для видалення (тимчасово), `t('key', 'fallback')` — фолбек обов'язковий для нових ключів.
- **i18n:** 3 локалі `uk`/`ru`/`en` у `client/public/locales/*/translation.json`; після додавання ключів проганяти `npm run check:locales`.
- **Backend:** Express + `express-validator`, `getDb()` з `server/db/d1.js` (SQLite локально / Cloudflare D1 у проді), схема в `d1_schema.sql`; міграції — через `ensureSchemaSqliteSync`.
- **Роути:** реєструвати в `server/index.js` (`app.use('/api/...', ...)`).
- **Адмін-доступ на backend:** `adminAuth` у `admin.js` (`role==='master'`) або `checkAdmin` у `middleware/checkRole.js` (`master`/`mechanic`).

### Чеклист для кожної нової вкладки

1. Компонент у `client/src/components/admin/XxxManagement.jsx`
2. DAO у `client/src/api/dao/xxxDao.js` (якщо потрібен)
3. Backend-ендпоінти в `server/routes/` + реєстрація в `index.js`
4. Вкладка + `tabpanel` в `AdminPanel.jsx`
5. Ключі i18n у 3 локалях + `npm run check:locales`
6. Ручна перевірка CRUD в браузері

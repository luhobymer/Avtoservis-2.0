# Web UX Аудит (2026-12-21)

Аналіз веб-частини (`client/`) з погляду кінцевого користувача. Чекбокси — для відмітки виконаного.

> **Примітка щодо TypeScript:** користувач зазначив, що проект ведеться на TypeScript.
> Наразі веб-клієнт (`client/src`) написаний на **JSX/JS** (`.jsx`, `.js`), без `.ts/.tsx` файлів.
> При виконанні пунктів нижче бажано дотримуватися типізації або мігрувати відповідні модулі на TS.

---

## 1. Що зроблено добре

- Адаптивний лейаут: бічна навігація + нижня `BottomNavigation`, FAB не перекривається нижнім баром.
- Індикатори завантаження скрізь (`Skeleton`, `CircularProgress`).
- Повторювані патерни: сортування з `localStorage`, ретраї мережевих запитів.
- Темна тема + мова прив'язані до налаштувань акаунта.
- PWA з push-сповіщеннями.

---

## 2. Критичні проблеми (баги)

### 2.1 ErrorBoundary не підключений глобально
- [x] Обгорнути `<Routes>` у `ErrorBoundary` в `client/src/App.jsx`
  - `client/src/components/ErrorBoundary.jsx` існує, але не використаний глобально
  - Локація: `client/src/App.jsx`

### 2.2 `alert()` замість нормальних повідомлень
- [x] Замінити всі `alert()` на `toast.error/success` (вже є `react-toastify`)
  - `client/src/pages/MyParts.jsx` (рядки 163, 189, 192)
  - `client/src/pages/Reminders.jsx` (рядки 240, 261, 271, 294, 303, 315)
  - `client/src/pages/AppointmentDetails.jsx` (рядки 784, 851)
  - `client/src/pages/MyClients.jsx` (рядок 207)
  - `client/src/pages/MyMechanics.jsx` (рядок 164)
  - `client/src/components/ServiceBookExport.jsx` (рядки 33, 57)
  - `client/src/components/vehicle/MaintenanceTab.jsx` (рядки 148, 158)

### 2.3 Залишкові `console.log` у продакшн-коді
- [x] Прибрати `console.log` з `client/src/pages/Profile.jsx` (рядки 80-110)

### 2.4 Дублікат коду в MyParts
- [x] Видалити дубльований OCR-діалог у `client/src/pages/MyParts.jsx`
  - Є `renderOcrDialog()` (рядок 198) і inline-версія в return (рядок 462)
  - Залишити одну версію (з debug-перемикачем та прев'ю)

### 2.5 Помилкові коментарі-заглушки в Appointments
- [x] Виправити клік по рядку в `client/src/pages/Appointments.jsx` (рядки 373-378)
  - Замінити коментар-заглушку на реальний `navigate(...)`

### 2.6 MyClients створює клієнта з паролем `12345678`
- [x] Виправити створення клієнта в `client/src/pages/MyClients.jsx`
  - Замінити хардкод `password: '12345678'` на випадковий тимчасовий пароль, який показується майстру після створення (також виправлено в `VehicleDetails.jsx`)

---

## 3. UX-недоліки

### 3.1 Таблиці без сортування/фільтрації/пагінації
- [ ] Додати сортування у `client/src/pages/MyParts.jsx`
- [ ] Додати пагінацію у Vehicles, Appointments, ServiceRecords, MyParts
- [ ] Додати глобальний пошук (авто/запис/клієнт)

### 3.2 FAB SpeedDial не закривається при кліку поза ним
- [ ] Виправити `client/src/components/FloatingActionButton.jsx`
  - Додати обробку `onClose` при кліку поза компонентом

### 3.3 ToastContainer без налаштувань
- [ ] Додати `autoClose`, `theme`, `limit` у `client/src/App.jsx` (рядок 253)

### 3.4 Дата у списку записів не відносна
- [ ] Замінювати дати на "сьогодні о 14:00", "завтра", "вчора" тощо
  - `client/src/pages/Appointments.jsx`
  - `client/src/pages/Dashboard.jsx`

### 3.5 Введення пробігу без маски
- [ ] Додати маску/валідацію для пробігу в VehicleDetails, AppointmentDetails

### 3.6 Підтвердження видалення не скрізь
- [ ] Уніфікувати діалог підтвердження видалення (використовувати `DeleteVehicleDialog`-подібний підхід скрізь)

---

## 4. Недороблений функціонал

### 4.1 Адмін-панель не показує наявні інструменти
- [ ] Підключити `ServicesManagement` до вкладок адмін-панелі
  - `client/src/components/admin/ServicesManagement.jsx`
- [ ] Підключити `InsuranceManagement` до вкладок адмін-панелі
  - `client/src/components/admin/InsuranceManagement.jsx`
  - Локація: `client/src/pages/AdminPanel.jsx` (рядки 46-53)

### 4.2 `lazyRoutes.js` не використовується
- [ ] Використати lazy-завантаження з `client/src/routes/lazyRoutes.js`
  - Замінити статичні імпорти в `client/src/App.jsx` (рядки 15-43)

### 4.3 Не всі статуси записів мають унікальний колір
- [ ] Виправити кольори статусів у `client/src/pages/Appointments.jsx` (рядки 144-165)
  - `in_progress`, `confirmed`, `pending` мають однакові кольори

### 4.4 Немає порожнього стану з CTA
- [ ] Додати кнопку "Додати авто" в порожній стан `client/src/pages/Vehicles.jsx` (рядки 320-321)

### 4.5 OCR-відладка доступна звичайному користувачу
- [ ] Приховати перемикач "OCR debug" за прапорцем середовища або роллю
  - `client/src/pages/MyParts.jsx` (рядки 233-243)

### 4.6 Telegram-інтеграція напівручна
- [ ] Автоматизувати прив'язку Telegram username після входу в бота
  - `client/src/pages/Profile.jsx` (рядки 751-804)

---

## 5. Пріоритет виконання

### HIGH (баги)
1. [x] 2.1 ErrorBoundary глобально
2. [x] 2.2 Заміна alert на toast
3. [x] 2.4 Дублікат OCR-діалога
4. [x] 2.5 Клік по рядку в Appointments
5. [x] 2.6 Пароль 12345678

### MEDIUM (UX)
6. [ ] 4.1 Services/Insurance в адмінці
7. [ ] 4.2 lazy routes
8. [ ] 3.1 Пагінація/пошук
9. [ ] 3.2 SpeedDial закривання
10. [x] 2.3 Прибрати console.log

### LOW (полір)
11. [ ] 3.4 Відносні дати
12. [ ] 3.3 Toast налаштування
13. [ ] 4.4 Порожні стани з CTA
14. [ ] 4.5 Приховати OCR-debug
15. [ ] 3.5 Маски вводу
16. [ ] 4.3 Кольори статусів

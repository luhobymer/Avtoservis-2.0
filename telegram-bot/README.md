# Telegram Bot для Автосервісу

Це Telegram-бот для автоматизованого запису на обслуговування автомобілів в автосервіс.

## 🚀 Швидкий старт

### Встановлення залежностей
```bash
npm install
```

### Налаштування

1. Створіть файл `.env` на основі `.env.example`:
```bash
cp .env.example .env
```

2. Отримайте токен бота у [@BotFather](https://t.me/BotFather)

3. Заповніть змінні в `.env`:
- `TELEGRAM_BOT_TOKEN` - токен вашого бота
- `SERVER_API_URL` - URL вашого API сервера
- `SERVER_API_KEY` - ключ доступу до API (якщо потрібен)

### Запуск

#### Для розробки:
```bash
npm run dev
```

#### Для продакшн:
```bash
npm start
```

## 📋 Функціональність

### Основні функції:
- 📋 Перегляд активних записів
- 🚗 Управління автомобілями користувача
- ➕ Створення нових записів на обслуговування
- 🔧 Перегляд доступних послуг
- 📞 Контактна інформація
- ⚙️ Налаштування профілю

### Команди бота:
- `/start` - Почати роботу з ботом
- `/help` - Показати допомогу

## 🏗️ Архітектура

### Структура проекту:
```
telegram-bot/
├── bot.js                 # Точка входу: ініціалізація, команди /start /help тощо, збірка deps
├── webhook.js             # Запуск webhook-сервера (режим BOT_MODE=webhook)
├── package.json          # Залежності
├── .env.example         # Приклад конфігурації
├── README.md           # Цей файл
├── logs/               # Логи
├── bot/                # Модулі бота (рефакторинг з монолітного bot.js)
│   ├── config.js       # Логер (winston), конфігурація, BOT_MODE
│   ├── apiClient.js    # Axios-клієнт до серверного API (інтерсептори, API-ключ)
│   ├── api.js          # AutoServiceAPI — усі запити до сервера
│   ├── utils.js        # normalizePhone, CLIENT_ONLY_MESSAGE, isClientRole
│   ├── state.js        # Тимчасові Maps/Set станів користувачів (userStates, vehicleData, pending* тощо)
│   ├── keyboards.js    # Reply-клавіатури + getMainKeyboard (динамічне меню)
│   ├── commands.js     # BotCommands — /start, /help, «Мої записи», «Мої авто», «Профіль» тощо
│   ├── vehicles.js     # Деталі авто, повна історія, запис на ТО, пошук за номером
│   ├── clientUtils.js  # requireClientCredentials, sendVehiclePicker
│   ├── mileage.js      # Оновлення пробігу (ввід, підтвердження зменшення)
│   ├── serviceBook.js  # Сервісна книга: перегляд, деталі, додавання записів
│   ├── reminders.js    # Нагадування: список, створення, checkMileageReminders
│   ├── notifications.js# Сповіщення: список, «прочитати всі»
│   ├── appointments.js # Деталі запису, скасування
│   ├── addVehicle.js   # Багатокроковий флоу додавання автомобіля
│   ├── auth.js         # Логін/реєстрація, processRegistration, обробник contact
│   ├── messageHandler.js   # Головний bot.on('message'): стани флоу, меню, держномери
│   └── callbackHandler.js  # bot.on('callback_query'): усі inline-кнопки
├── src/
│   ├── userManager.js  # Управління користувачами
│   ├── validator.js    # Валідація даних
│   ├── appointmentFlow.js # Потік запису
│   └── utils/vehicle.js    # Форматування/нормалізація держномерів, VIN
└── tests/              # Тести
```

### Основні компоненти:

1. **bot.js** - точка входу: створює `bot`, `apiClient`, `appointmentFlow`, збирає `deps` і підключає всі хендлери
2. **BotCommands** (`bot/commands.js`) - клас для обробки команд бота
3. **AutoServiceAPI** (`bot/api.js`) - інтерфейс для взаємодії з сервером
4. **AppointmentFlow** (`src/appointmentFlow.js`) - управління потоком створення запису
5. **UserManager** (`src/userManager.js`) - управління даними користувачів
6. **Validator** (`src/validator.js`) - валідація введених даних

### Залежності між модулями

Усі модулі `bot/*` — фабрики `createXHandlers(deps)`, які отримують спільний об'єкт `deps`
(зібраний у `bot.js`): `bot`, `apiClient`, `config`, `logger`, `userManager`,
`appointmentFlow`, `api` (AutoServiceAPI), `keyboards`, `getMainKeyboard`, `getUserRole`,
`BotCommands`, Map-стани з `bot/state.js` та функції інших доменних модулів.
Це уникає циклічних `require` — новий хендлер просто додається у `deps` і використовується
іншими модулями через `deps.<name>`.

## 🔧 Розробка

### Додавання нових команд:
1. Додайте метод в клас `BotCommands` (`bot/commands.js`)
2. Додайте обробник в `bot.onText()` (у `bot.js`) або в `switch` у `bot/messageHandler.js`
3. Додайте кнопку в відповідну клавіатуру (`bot/keyboards.js` або inline у хендлері)

### Приклад нової команди:
```javascript
// В BotCommands
static async handleNewCommand(msg) {
  const chatId = msg.chat.id;
  await bot.sendMessage(chatId, 'Відповідь на команду');
}

// В обробнику повідомлень
case 'Нова команда':
  await BotCommands.handleNewCommand(msg);
  break;
```

## 🧪 Тестування

### Запуск тестів:
```bash
npm test
```

### Ручне тестування:
1. Запустіть бота: `npm run dev`
2. Відкрийте ваш бота в Telegram
3. Надішліть `/start`
4. Перевірте всі функції

## 📊 Моніторинг

### Логи:
- `logs/error.log` - помилки
- `logs/combined.log` - всі події

### Метрики:
- Кількість активних користувачів
- Кількість створених записів
- Час відповіді API

## 🚀 Деплоймент

### На VPS:
1. Встановіть Node.js
2. Клонуйте репозиторій
3. Встановіть залежності: `npm install`
4. Налаштуйте `.env`
5. Використовуйте PM2 для запуску: `pm2 start bot.js`

### На Heroku:
1. Створіть новий додаток
2. Додайте змінні середовища
3. Деплойте код

### Docker:
```bash
docker build -t telegram-bot .
docker run -d --env-file .env telegram-bot
```

## 🔒 Безпека

- Використовуйте HTTPS для webhook
- Зберігайте токени в .env файлі
- Валідуйте всі вхідні дані
- Обмежте доступ до API

## 🤝 Внесок в проект

1. Форкніть репозиторій
2. Створіть гілку для нової функції
3. Зробіть pull request
4. Додайте тести для нового функціоналу

## 📞 Підтримка

Якщо виникли питання:
- Email: support@avtoservis.ua
- Telegram: @support_bot
- Телефон: +380 (99) 123-45-67

## 📄 Ліцензія

MIT License - дивіться файл LICENSE

## 🔄 Оновлення

Для оновлення бота:
1. Зупиніть поточний процес
2. Оновіть код: `git pull`
3. Оновіть залежності: `npm update`
4. Перезапустіть: `npm start`
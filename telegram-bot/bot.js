const TelegramBot = require('node-telegram-bot-api');
require('dotenv').config();

// Модулі
const userManager = require('./src/userManager');
const AppointmentFlow = require('./src/appointmentFlow');

// Модулі з папки bot/
const { logger, BOT_MODE, config } = require('./bot/config');
const { createApiClient } = require('./bot/apiClient');
const { createAutoServiceAPI } = require('./bot/api');
const state = require('./bot/state');
const { keyboards, createKeyboardHelpers } = require('./bot/keyboards');
const { createBotCommands } = require('./bot/commands');
const { createVehicleHandlers } = require('./bot/vehicles');
const { createClientUtils } = require('./bot/clientUtils');
const { createMileageHandlers } = require('./bot/mileage');
const { createServiceBookHandlers } = require('./bot/serviceBook');
const { createReminderHandlers } = require('./bot/reminders');
const { createNotificationHandlers } = require('./bot/notifications');
const { createAppointmentHandlers } = require('./bot/appointments');
const { createAddVehicleHandlers } = require('./bot/addVehicle');
const { createAuthHandlers } = require('./bot/auth');
const { registerMessageHandler } = require('./bot/messageHandler');
const { registerCallbackHandler } = require('./bot/callbackHandler');

// Ініціалізація бота (без миттєвого старту polling)
const bot = new TelegramBot(config.telegramToken, {
  polling: false,
  request: {
    agentOptions: {
      rejectUnauthorized: false
    }
  }
});

// Видаляємо вебхук та явно запускаємо polling
if (BOT_MODE === 'polling') {
  (async () => {
    try {
      await bot.deleteWebHook({ drop_pending_updates: true });
      await bot.startPolling({
        timeout: 30,
        params: { timeout: 30 }
      });
      logger.info('✅ Webhook видалено. Polling запущено.');
    } catch (e) {
      logger.error('❌ Не вдалося запустити polling після видалення вебхука:', e);
      process.exit(1);
    }
  })();
}

// Ініціалізація API клієнта
const apiClient = createApiClient(config, logger);

// Ініціалізація потоку запису
const appointmentFlow = new AppointmentFlow(bot, apiClient);

// Спільний контекст залежностей для всіх хендлерів
const deps = {
  bot,
  apiClient,
  config,
  logger,
  userManager,
  appointmentFlow,
  api: createAutoServiceAPI(apiClient, config),
  keyboards,
  ...state
};

// Клавіатури та динамічне головне меню
Object.assign(deps, createKeyboardHelpers(deps));

// Доменні хендлери (порядок важливий: спочатку залежності)
Object.assign(deps, createClientUtils(deps));
Object.assign(deps, createVehicleHandlers(deps));
Object.assign(deps, createReminderHandlers(deps));
Object.assign(deps, createServiceBookHandlers(deps));
Object.assign(deps, createMileageHandlers(deps));
Object.assign(deps, createNotificationHandlers(deps));
Object.assign(deps, createAppointmentHandlers(deps));
Object.assign(deps, createAddVehicleHandlers(deps));
Object.assign(deps, createAuthHandlers(deps));
deps.BotCommands = createBotCommands(deps);

// Команди бота
bot.onText(/^\/start(?:@\w+)?(?:\s|$)/, async (msg) => {
  await deps.BotCommands.handleStart(msg);
});

bot.onText(/^\/help(?:@\w+)?(?:\s|$)/, async (msg) => {
  await deps.BotCommands.handleHelp(msg);
});

bot.onText(/^\/bookings(?:@\w+)?(?:\s|$)/, async (msg) => {
  await deps.BotCommands.handleMyAppointments(msg);
});

bot.onText(/^\/vehicles(?:@\w+)?(?:\s|$)/, async (msg) => {
  await deps.BotCommands.handleMyVehicles(msg);
});

bot.onText(/^\/servicebook(?:@\w+)?(?:\s|$)/, async (msg) => {
  await deps.handleServiceBook(msg.chat.id);
});

bot.onText(/^\/mileage(?:@\w+)?(?:\s|$)/, async (msg) => {
  await deps.sendVehiclePicker(msg.chat.id, 'upd_mileage_', '🛣️ Оберіть автомобіль для оновлення пробігу:');
});

bot.onText(/^\/reminders(?:@\w+)?(?:\s|$)/, async (msg) => {
  await deps.handleReminders(msg.chat.id);
});

bot.onText(/^\/notifications(?:@\w+)?(?:\s|$)/, async (msg) => {
  await deps.handleNotifications(msg.chat.id);
});

// Обробка введення номера авто (вимкнено на користь єдиного обробника 'message' для уникнення дублювань)
bot.onText(/^[A-ZА-ЯІЇЄ0-9]{5,10}$/i, async (msg) => {
  // Вся логіка обробки держномерів тепер у bot.on('message')
  return;
});

// Реєстрація основних обробників подій
registerMessageHandler(bot, deps);
registerCallbackHandler(bot, deps);
deps.registerContactHandler();

// Обробка помилок
bot.on('polling_error', (error) => {
  logger.error('Polling error:', {
    message: error?.message,
    code: error?.code,
    stack: error?.stack,
    name: error?.name,
    response: error?.response?.data
  });
  console.error('Full polling error:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', {
    promise: promise,
    reason: reason,
    stack: reason?.stack,
    message: reason?.message,
    name: reason?.name
  });
  console.error('Full error details:', reason);
});

// Graceful shutdown
process.on('SIGINT', () => {
  logger.info('Отримано SIGINT, зупинка бота...');
  bot.stopPolling();
  process.exit(0);
});

// Запуск бота
async function startBot() {
  try {
    // Перевірка з'єднання з сервером
    await apiClient.get('/health');
    logger.info('✅ З\'єднання з сервером успішне');
  } catch (error) {
    logger.warn('⚠️ Не вдалося підключитися до сервера, але бот продовжує роботу');
  }

  try {
    await bot.setMyCommands([
      { command: 'start', description: 'Почати роботу' },
      { command: 'help', description: 'Допомога' },
      { command: 'bookings', description: 'Мої записи' },
      { command: 'vehicles', description: 'Мої автомобілі' },
      { command: 'servicebook', description: 'Сервісна книга' },
      { command: 'mileage', description: 'Оновити пробіг' },
      { command: 'reminders', description: 'Нагадування' },
      { command: 'notifications', description: 'Сповіщення' }
    ]);
  } catch (e) {
    logger.warn('Не вдалося встановити команди бота:', e.message);
  }

  logger.info('🚀 Telegram бот запущений!');
  logger.info(`🔗 Server API: ${config.serverUrl}`);
  logger.info(`🤖 Bot: @${(await bot.getMe()).username}`);
}

startBot();

module.exports = { bot, config, logger };

const TelegramBot = require('node-telegram-bot-api');
const axios = require('axios');
const moment = require('moment');
const winston = require('winston');
require('dotenv').config();



// Імпорт модулів
const userManager = require('./src/userManager');
const { Validator, ErrorHandler } = require('./src/validator');
const AppointmentFlow = require('./src/appointmentFlow');
const {
  formatLicensePlate,
  normalizeLicensePlate,
  getRequiredFields,
  getMissingFields,
  formatVehicleDataMessage,
} = require('./src/utils/vehicle');

// Налаштування логування
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'telegram-bot' },
  transports: [
    new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
    new winston.transports.File({ filename: 'logs/combined.log' }),
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});


// Конфігурація
const BOT_MODE = process.env.BOT_MODE || 'polling';
const config = {
  telegramToken: process.env.TELEGRAM_BOT_TOKEN,
  // За замовчуванням використовуємо порт 5001 для локального сервера
  serverUrl: process.env.SERVER_API_URL || 'http://localhost:5001',
  port: process.env.PORT || 3001,
  registryUrl:
    process.env.VEHICLE_REGISTRY_URL ||
    process.env.REGISTRY_API_URL ||
    process.env.SERVER_API_URL ||
    'http://localhost:5001'
};

// Перевірка конфігурації
if (!config.telegramToken) {
  logger.error('TELEGRAM_BOT_TOKEN не вказано в .env файлі');
  process.exit(1);
}

// Якщо режим не polling — не запускаємо polling, але залишаємо ініціалізацію бота для webhook
if (BOT_MODE !== 'polling') {
  console.warn(`BOT_MODE='${BOT_MODE}' — polling вимкнено. Використовуйте webhook.js для режиму webhook.`);
}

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
const apiClient = axios.create({
  baseURL: config.serverUrl,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Додавання API ключа до запитів
apiClient.interceptors.request.use((config) => {
  const apiKey = process.env.SERVER_API_KEY;
  if (apiKey) {
    config.headers['x-api-key'] = apiKey;
  }
  return config;
});

// Обробка помилок
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    logger.error('API Error:', {
      status: error.response?.status,
      message: error.response?.data?.message || error.message,
      url: error.config?.url
    });
    return Promise.reject(error);
  }
);

// Ініціалізація потоку запису
const appointmentFlow = new AppointmentFlow(bot, apiClient);

// Сховище тимчасових даних авто під час додавання
const vehicleData = new Map();

// Команди бота
bot.onText(/^\/start(?:@\w+)?(?:\s|$)/, async (msg) => {
  await BotCommands.handleStart(msg);
});

bot.onText(/^\/help(?:@\w+)?(?:\s|$)/, async (msg) => {
  await BotCommands.handleHelp(msg);
});

bot.onText(/^\/bookings(?:@\w+)?(?:\s|$)/, async (msg) => {
  await BotCommands.handleMyAppointments(msg);
});

bot.onText(/^\/vehicles(?:@\w+)?(?:\s|$)/, async (msg) => {
  await BotCommands.handleMyVehicles(msg);
});

bot.onText(/^\/servicebook(?:@\w+)?(?:\s|$)/, async (msg) => {
  await handleServiceBook(msg.chat.id);
});

bot.onText(/^\/mileage(?:@\w+)?(?:\s|$)/, async (msg) => {
  await sendVehiclePicker(msg.chat.id, 'upd_mileage_', '🛣️ Оберіть автомобіль для оновлення пробігу:');
});

bot.onText(/^\/reminders(?:@\w+)?(?:\s|$)/, async (msg) => {
  await handleReminders(msg.chat.id);
});

bot.onText(/^\/notifications(?:@\w+)?(?:\s|$)/, async (msg) => {
  await handleNotifications(msg.chat.id);
});

// Обробка введення номера авто (вимкнено на користь єдиного обробника 'message' для уникнення дублювань)
bot.onText(/^[A-ZА-ЯІЇЄ0-9]{5,10}$/i, async (msg) => {
  // Вся логіка обробки держномерів тепер у bot.on('message')
  return;
});

// Функція для бронювання сервісу
async function handleBookService(chatId, messageId, vin) {
  try {
    const credentials = await userManager.getServerCredentials(chatId);
    if (!credentials) {
      await bot.editMessageText('❌ Для запису на ТО необхідно авторизуватися', {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: {
          inline_keyboard: [[
            { text: '🔑 Авторизуватися', callback_data: 'login' }
          ]]
        }
      });
      return;
    }
    
    // Запускаємо потік запису на ТО з вказаним VIN
    await appointmentFlow.startFlow(chatId, vin);
    
    // Видаляємо повідомлення з деталями автомобіля
    await bot.deleteMessage(chatId, messageId);
  } catch (error) {
    logger.error('Error in handleBookService:', error);
    await bot.editMessageText('❌ Помилка при спробі запису на ТО', {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: {
        inline_keyboard: [[
          { text: '⬅️ Назад', callback_data: `vehicle_details_${vin}` }
        ]]
      }
    });
  }
}

// Функція для показу повної історії обслуговування
async function handleFullHistory(chatId, messageId, vin) {
  try {
    const credentials = await userManager.getServerCredentials(chatId);
    const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
    const vehicle = vehicles.find(v => v.vin === vin);

    if (!vehicle) {
      await bot.editMessageText('❌ Автомобіль не знайдено', {
        chat_id: chatId,
        message_id: messageId
      });
      return;
    }

    let message = `📊 <b>Повна історія обслуговування</b>\n\n`;
    message += `🚗 <b>Автомобіль:</b> ${vehicle.make} ${vehicle.model} (${vehicle.year})\n`;
    message += `📋 <b>VIN:</b> <code>${vehicle.vin}</code>\n\n`;

    if (vehicle.service_history && vehicle.service_history.length > 0) {
      message += '🔧 <b>Історія обслуговування:</b>\n\n';
      vehicle.service_history.forEach((service, index) => {
        message += `<b>${index + 1}.</b> ${moment(service.service_date).format('DD.MM.YYYY')}\n`;
        message += `   📝 ${service.description}\n`;
        if (service.cost) {
          message += `   💰 Вартість: ${service.cost} грн\n`;
        }
        if (service.mileage) {
          message += `   🛣️ Пробіг: ${service.mileage.toLocaleString()} км\n`;
        }
        if (service.notes) {
          message += `   📋 Примітки: ${service.notes}\n`;
        }
        message += '\n';
      });
    } else {
      message += '📝 Історія обслуговування відсутня\n\n';
      message += '💡 <b>Рекомендація:</b> Регулярне технічне обслуговування допоможе підтримати ваш автомобіль у відмінному стані.';
    }

    const inlineKeyboard = [
      [{ text: '📋 Записатися на ТО', callback_data: `book_service_${vin}` }],
      [{ text: '⬅️ Назад до деталей', callback_data: `vehicle_details_${vin}` }],
      [{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]
    ];

    await bot.editMessageText(message, {
      chat_id: chatId,
      message_id: messageId,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: inlineKeyboard }
    });
  } catch (error) {
    logger.error('Error in handleFullHistory:', error);
    await bot.editMessageText('❌ Помилка при отриманні історії обслуговування', {
      chat_id: chatId,
      message_id: messageId
    });
  }
}

// Функція для показу деталей автомобіля
async function handleVehicleDetails(chatId, messageId, vin) {
  try {
    const credentials = await userManager.getServerCredentials(chatId);
    const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
    const vehicle = vehicles.find(v => v.vin === vin);

    if (!vehicle) {
      await bot.editMessageText('❌ Автомобіль не знайдено', {
        chat_id: chatId,
        message_id: messageId
      });
      return;
    }

    let message = `🚗 <b>${vehicle.make} ${vehicle.model}</b> (${vehicle.year})\n\n`;
    message += `📋 <b>VIN:</b> <code>${vehicle.vin}</code>\n`;
    message += `🎨 <b>Колір:</b> ${vehicle.color || 'не вказано'}\n`;
    if (vehicle.mileage) {
      message += `🛣️ <b>Пробіг:</b> ${vehicle.mileage.toLocaleString()} км\n`;
    }
    message += '\n';

    // Показуємо активні записи
    if (vehicle.appointments && vehicle.appointments.length > 0) {
      const activeAppointments = vehicle.appointments.filter(apt => apt.status === 'pending' || apt.status === 'confirmed');
      if (activeAppointments.length > 0) {
        message += '📅 <b>Активні записи:</b>\n';
        activeAppointments.forEach(apt => {
          message += `• ${moment(apt.scheduled_time).format('DD.MM.YYYY HH:mm')} - ${apt.services?.name || 'Обслуговування'}\n`;
        });
        message += '\n';
      }
    }

    // Показуємо історію обслуговування
    if (vehicle.service_history && vehicle.service_history.length > 0) {
      message += '🔧 <b>Історія обслуговування:</b>\n';
      vehicle.service_history.slice(0, 3).forEach(service => {
        message += `• ${moment(service.service_date).format('DD.MM.YYYY')} - ${service.description}\n`;
        if (service.cost) message += `  💰 ${service.cost} грн\n`;
      });
      if (vehicle.service_history.length > 3) {
        message += `... та ще ${vehicle.service_history.length - 3} записів\n`;
      }
    }

    const inlineKeyboard = [
      [{ text: '📋 Записатися на ТО', callback_data: `book_service_${vin}` }],
      [{ text: '📊 Повна історія', callback_data: `full_history_${vin}` }],
      [{ text: '⬅️ Назад до списку', callback_data: 'back_to_vehicles' }]
    ];

    await bot.editMessageText(message, {
      chat_id: chatId,
      message_id: messageId,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: inlineKeyboard }
    });
  } catch (error) {
    logger.error('Error in handleVehicleDetails:', error);
    await bot.editMessageText('❌ Помилка при отриманні деталей автомобіля', {
      chat_id: chatId,
      message_id: messageId
    });
  }
}

// Обробка callback-запитів від інтерактивних кнопок
bot.on('callback_query', async (callbackQuery) => {
  const chatId = callbackQuery.message.chat.id;
  const data = callbackQuery.data;
  const messageId = callbackQuery.message.message_id;

  try {
    // Підтверджуємо отримання callback
    await bot.answerCallbackQuery(callbackQuery.id);

    switch (data) {
      case 'back_to_main':
        // Скасовуємо всі активні флои (нагадування, сервісна книга, додавання авто тощо)
        userStates.delete(chatId);
        pendingReminder.delete(chatId);
        pendingServiceRecord.delete(chatId);
        pendingMileageVin.delete(chatId);
        pendingMileageValue.delete(chatId);
        vehicleData.delete(chatId);
        appointmentFlow.cancelFlow(chatId);
        const mainKeyboard = await getMainKeyboard(chatId);
        // editMessageText не підтримує reply-клавіатуру — очищаємо inline-кнопки
        // і надсилаємо головне меню окремим повідомленням
        try {
          await bot.editMessageText('🏠 Головне меню', {
            chat_id: chatId,
            message_id: messageId,
            reply_markup: { inline_keyboard: [] }
          });
        } catch (e) {
          // повідомлення могло бути видалене — не критично
        }
        await bot.sendMessage(chatId, 'Оберіть дію:', mainKeyboard);
        break;

      case 'add_vehicle':
        // Запускаємо процес додавання автомобіля з держномера
        userStates.set(chatId, 'add_vehicle_license_plate');
        await bot.editMessageText(
          '🚗 <b>Додавання автомобіля</b>\n\n' +
          'Будь ласка, введіть державний номер вашого автомобіля:\n\n' +
          '<i>Приклад: AA1234BB</i>',
          {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [{ text: '❌ Скасувати', callback_data: 'back_to_vehicles' }]
              ]
            }
          }
        );
        break;

      case 'back_to_vehicles':
        // Очищаємо дані та стан додавання автомобіля
        if (vehicleData.has(chatId)) {
          vehicleData.delete(chatId);
        }
        if (userStates.has(chatId) && userStates.get(chatId).startsWith('add_vehicle_')) {
          userStates.delete(chatId);
        }
        // Повертаємося до списку автомобілів
        const msg = { chat: { id: chatId } };
        await BotCommands.handleMyVehicles(msg);
        break;
        
      case 'use_existing_vehicle_data':
        // Використовуємо існуючі дані автомобіля
        if (vehicleData.has(chatId)) {
          const carData = vehicleData.get(chatId);
          const user = await userManager.getUser(chatId);
          
          if (user && user.isLinkedToServer()) {
            try {
              // Додаємо автомобіль до облікового запису користувача
              await AutoServiceAPI.addVehicle({
                vin: carData.vin,
                make: carData.make || carData.brand,
                model: carData.model,
                year: carData.year,
                color: carData.color || '',
                mileage: carData.mileage || 0,
                licensePlate: carData.licensePlate || carData.license_plate,
                user_id: user.serverUserId
              }, user.getToken());
              
              // Очищаємо тимчасові дані та стан
              vehicleData.delete(chatId);
              userStates.delete(chatId);
              
              // Повідомляємо про успішне додавання
              await bot.sendMessage(chatId, 
                '✅ Автомобіль успішно додано до вашого облікового запису!',
                await getMainKeyboard(chatId)
              );
              
              // Показуємо оновлений список автомобілів
              await BotCommands.handleMyVehicles({ chat: { id: chatId } });
            } catch (error) {
              logger.error('Error adding vehicle:', error);
              await bot.sendMessage(chatId, 
                '❌ Виникла помилка при додаванні автомобіля. Будь ласка, спробуйте ще раз.',
                await getMainKeyboard(chatId)
              );
            }
          } else {
            await bot.sendMessage(chatId, 
              '❌ Для додавання автомобіля необхідно авторизуватися.',
              { reply_markup: keyboards.auth.reply_markup }
            );
          }
        } else {
          await bot.sendMessage(chatId, 
            '❌ Дані автомобіля не знайдено. Будь ласка, спробуйте ще раз.',
            await getMainKeyboard(chatId)
          );
        }
        break;
        
      case 'enter_new_vehicle_data':
        // Переходимо до введення нових даних, починаючи з VIN-коду
        if (vehicleData.has(chatId)) {
          // Зберігаємо тільки номерний знак, решту даних очищаємо
          const licensePlate = vehicleData.get(chatId).licensePlate;
          vehicleData.set(chatId, { licensePlate });
          
          // Переходимо до введення VIN-коду
          userStates.set(chatId, 'add_vehicle_vin');
          
          await bot.sendMessage(chatId, 
            'Введіть VIN-код вашого автомобіля (17 символів):\n\n' +
            '<i>Приклад: WVWZZZ1KZAM123456</i>', 
            {
              parse_mode: 'HTML',
              reply_markup: {
                inline_keyboard: [[
                  { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
                ]]
              }
            }
          );
        } else {
          await bot.sendMessage(chatId, 
            '❌ Дані автомобіля не знайдено. Будь ласка, спробуйте ще раз.',
            await getMainKeyboard(chatId)
          );
        }
        break;

      case 'complete_missing_vehicle_fields':
        // Починаємо процес дозаповнення відсутніх полів
        if (vehicleData.has(chatId)) {
          const carData = vehicleData.get(chatId);
          const missing = getMissingFields(carData);
          
          if (missing.length === 0) {
            // Усі поля заповнені, можна додавати автомобіль
            await bot.sendMessage(chatId, 
              '✅ Всі необхідні дані вже заповнені!',
              await getMainKeyboard(chatId)
            );
          } else {
            // Почнемо з першого відсутнього поля
            const firstMissing = missing[0];
            await startFillingMissingField(chatId, firstMissing, carData);
          }
        } else {
          await bot.sendMessage(chatId, 
            '❌ Дані автомобіля не знайдено. Будь ласка, спробуйте ще раз.',
            await getMainKeyboard(chatId)
          );
        }
        break;

      // edit_license_plate видалено разом з OCR-функціоналом
        
      default:
        // Обробка вибору автомобіля зі списку знайдених
        if (data.startsWith('select_vehicle_')) {
          const vehicleIndex = parseInt(data.replace('select_vehicle_', ''));
          
          if (vehicleData.has(chatId)) {
            const carData = vehicleData.get(chatId);
            const foundVehicles = carData.foundVehicles;
            
            if (foundVehicles && foundVehicles[vehicleIndex]) {
              const selectedVehicle = foundVehicles[vehicleIndex];
              
              // Зберігаємо обрані дані автомобіля
              Object.assign(carData, selectedVehicle);
              delete carData.foundVehicles; // Очищаємо варіанти
              
              const formattedLicensePlate = formatLicensePlate(selectedVehicle.licensePlate);
              const selectedMissing = getMissingFields({
                vin: selectedVehicle.vin || '',
                make: selectedVehicle.make || selectedVehicle.brand || '',
                brand: selectedVehicle.brand || '',
                model: selectedVehicle.model || '',
                year: selectedVehicle.year || '',
                color: selectedVehicle.color || '',
                mileage: selectedVehicle.mileage || 0,
                licensePlate: selectedVehicle.licensePlate || ''
              });
              const selectedMessage = formatVehicleDataMessage({
                vin: selectedVehicle.vin || '',
                make: selectedVehicle.make || selectedVehicle.brand || '',
                brand: selectedVehicle.brand || '',
                model: selectedVehicle.model || '',
                year: selectedVehicle.year || '',
                color: selectedVehicle.color || '',
                mileage: selectedVehicle.mileage || 0,
                licensePlate: selectedVehicle.licensePlate || ''
              }, selectedMissing);
              
              await bot.editMessageText(
                selectedMessage,
                {
                  chat_id: chatId,
                  message_id: messageId,
                  parse_mode: 'HTML',
                  reply_markup: {
                    inline_keyboard: [
                      [
                        { text: '✅ Використати ці дані', callback_data: 'use_existing_vehicle_data' },
                        ...(selectedMissing.length > 0 ? [{ text: '✏️ Доповнити відсутні', callback_data: 'complete_missing_vehicle_fields' }] : []),
                        { text: '❌ Ввести нові дані', callback_data: 'enter_new_vehicle_data' }
                      ]
                    ]
                  }
                }
              );
            } else {
              await bot.editMessageText(
                '❌ Обраний автомобіль не знайдено. Спробуйте ще раз.',
                {
                  chat_id: chatId,
                  message_id: messageId,
                  reply_markup: {
                    inline_keyboard: [[
                      { text: '🔙 Назад', callback_data: 'back_to_vehicles' }
                    ]]
                  }
                }
              );
            }
          } else {
            await bot.editMessageText(
              '❌ Дані автомобіля не знайдено. Спробуйте ще раз.',
              {
                chat_id: chatId,
                message_id: messageId,
                reply_markup: {
                  inline_keyboard: [[
                    { text: '🔙 Назад', callback_data: 'back_to_vehicles' }
                  ]]
                }
              }
            );
          }
        }
        // Обробка callback-запитів для деталей автомобіля
        else if (data.startsWith('vehicle_details_')) {
          const vin = data.replace('vehicle_details_', '');
          await handleVehicleDetails(chatId, messageId, vin);
        } else if (data.startsWith('book_service_')) {
          const vin = data.replace('book_service_', '');
          await handleBookService(chatId, messageId, vin);
        } else if (data.startsWith('full_history_')) {
          const vin = data.replace('full_history_', '');
          await handleFullHistory(chatId, messageId, vin);
        }
        // Оновлення пробігу (кнопка з бота або щомісячний запит із сервера)
        else if (data.startsWith('upd_mileage_')) {
          const vin = data.replace('upd_mileage_', '');
          await handleUpdateMileage(chatId, vin);
        }
        else if (data.startsWith('mileage_confirm_')) {
          const vin = data.replace('mileage_confirm_', '');
          await confirmMileageUpdate(chatId, vin);
        }
        else if (data.startsWith('mileage_')) {
          const vin = data.replace('mileage_', '');
          await handleUpdateMileage(chatId, vin);
        }
        // Сервісна книга
        else if (data.startsWith('sb_vehicle_')) {
          const vin = data.replace('sb_vehicle_', '');
          await showServiceRecords(chatId, vin);
        }
        else if (data.startsWith('sb_rec_')) {
          const id = data.replace('sb_rec_', '');
          await showServiceRecordDetail(chatId, id);
        }
        else if (data.startsWith('sbrec_vehicle_')) {
          const vin = data.replace('sbrec_vehicle_', '');
          await startServiceRecordType(chatId, vin);
        }
        else if (data.startsWith('sbrec_type_')) {
          const type = decodeURIComponent(data.replace('sbrec_type_', ''));
          await handleServiceRecordType(chatId, type);
        }
        else if (data === 'back_to_service_book') {
          const vin = lastServiceBookVin.get(chatId);
          if (vin) await showServiceRecords(chatId, vin);
          else await handleServiceBook(chatId);
        }
        else if (data === 'back_to_service_book_list') {
          await handleServiceBook(chatId);
        }
        // Нагадування
        else if (data === 'rem_new') {
          await startReminderCreation(chatId);
        }
        else if (data.startsWith('rem_type_')) {
          const type = data.replace('rem_type_', '');
          await handleReminderType(chatId, type);
        }
        else if (data.startsWith('rem_veh_')) {
          const value = data.replace('rem_veh_', '');
          await finishReminderCreation(chatId, value === 'none' ? null : value);
        }
        else if (data.startsWith('rem_done_') || data.startsWith('rem_del_')) {
          const credentials = await requireClientCredentials(chatId);
          if (credentials) {
            const isDone = data.startsWith('rem_done_');
            const id = data.replace(isDone ? 'rem_done_' : 'rem_del_', '');
            try {
              if (isDone) {
                // PUT /reminders/:id перезаписує всі поля — надсилаємо повний об'єкт
                const all = await AutoServiceAPI.getReminders(credentials.token);
                const r = (all || []).find((x) => String(x.id) === String(id));
                if (r) {
                  await AutoServiceAPI.updateReminder(id, {
                    title: r.title,
                    description: r.description || null,
                    reminder_type: r.reminder_type || 'custom',
                    due_date: r.due_date || r.reminder_date || null,
                    due_mileage: r.due_mileage ?? r.mileage_threshold ?? null,
                    is_completed: 1,
                    is_recurring: r.is_recurring ? 1 : 0,
                    recurrence_interval: r.recurrence_interval || r.recurring_interval || null,
                    priority: r.priority || 'medium',
                    is_enabled: typeof r.is_enabled !== 'undefined' ? r.is_enabled : 1,
                    vehicle_vin: r.vehicle_vin || null
                  }, credentials.token);
                }
              } else {
                await AutoServiceAPI.deleteReminder(id, credentials.token);
              }
            } catch (e) {
              logger.error('Reminder action failed:', e);
            }
            await handleReminders(chatId);
          }
        }
        // Записи: деталі та скасування
        else if (data.startsWith('apt_view_')) {
          const id = data.replace('apt_view_', '');
          await showAppointmentDetails(chatId, id);
        }
        else if (data.startsWith('apt_cancel_')) {
          const id = data.replace('apt_cancel_', '');
          await cancelAppointment(chatId, id);
        }
        else if (data === 'apt_list') {
          const msg = { chat: { id: chatId } };
          await BotCommands.handleMyAppointments(msg);
        }
        // Сповіщення
        else if (data === 'notif_read_all' || data === 'notif_refresh') {
          const credentials = await requireClientCredentials(chatId);
          if (credentials) {
            if (data === 'notif_read_all') {
              try { await AutoServiceAPI.markAllNotificationsRead(credentials.token); } catch (e) { logger.error(e); }
            }
            await handleNotifications(chatId);
          }
        }
        break;
    }
  } catch (error) {
    logger.error('Error handling callback query:', error);
    await bot.answerCallbackQuery(callbackQuery.id, {
      text: '❌ Виникла помилка при обробці запиту',
      show_alert: true
    });
  }
});

// Бот призначений лише для клієнтів СТО
const CLIENT_ONLY_MESSAGE =
  'ℹ️ Цей бот призначений для клієнтів СТО.\n\n' +
  'Для робочих функцій (запис на ТО, база клієнтів) використовуйте веб-застосунок Avtoservis.';
function isClientRole(role) {
  return !role || role === 'client';
}

// Клавіатури
const keyboards = {
  main: {
    reply_markup: {
      keyboard: [
        ['📋 Мої записи', '🚗 Мої авто'],
        ['➕ Додати авто'],
        ['📞 Контакти'],
        ['⚙️ Профіль']
      ],
      resize_keyboard: true
    }
  },

  auth: {
    reply_markup: {
      keyboard: [
        ['🔑 Увійти', '📝 Зареєструватися'],
        ['📞 Контакти']
      ],
      resize_keyboard: true
    }
  },

  profile: {
    reply_markup: {
      keyboard: [
        ['👤 Особисті дані'],
        ['🔔 Сповіщення', '🌐 Мова'],
        ['🔗 Прив\'язати Telegram'],
        ['🚪 Вийти з облікового запису'],
        ['⬅️ Назад']
      ],
      resize_keyboard: true
    }
  },

  back: {
    reply_markup: {
      keyboard: [['⬅️ Назад']],
      resize_keyboard: true
    }
  },

  cancel: {
    reply_markup: {
      keyboard: [['❌ Скасувати']],
      resize_keyboard: true
    }
  },

  remove: {
    reply_markup: { remove_keyboard: true }
  }
};

// Клас для роботи з API
class AutoServiceAPI {
  static async registerUser(userData) {
    // Формуємо дані для реєстрації відповідно до вимог сервера
    const normalizedPhone = normalizePhone(userData.phone);
    
    // Логуємо нормалізований номер для відлагодження
    console.log(`[Bot] Нормалізований номер для реєстрації: ${normalizedPhone}`);
    
    // Перевіряємо, чи номер відповідає українському формату
    if (!/^\+380\d{9}$/.test(normalizedPhone)) {
      console.log(`[Bot] Попередження: номер не відповідає формату +380XXXXXXXXX: ${normalizedPhone}`);
    }
    
    const requestedRole = userData.role || 'client';
    const normalizedRole = requestedRole === 'mechanic' ? 'master' : requestedRole;
    const registerData = {
      email: `${normalizedPhone.replace(/[^0-9]/g, '')}@telegram.local`,
      password: `telegram${normalizedPhone.replace(/[^0-9]/g, '')}`,
      name: userData.firstName + (userData.lastName ? ' ' + userData.lastName : ''),
      phone: normalizedPhone,
      role: normalizedRole
    };
    
    try {
      const response = await apiClient.post('/api/auth/register', registerData);
      console.log(`[Bot] Успішна реєстрація користувача з номером: ${normalizedPhone}`);
      return response.data;
    } catch (error) {
      console.error(`[Bot] Помилка реєстрації користувача з номером ${normalizedPhone}:`, 
                   error.response?.data || error.message);
      throw error;
    }
  }

  static async loginUser(credentials) {
    const normalizedPhone = normalizePhone(credentials.phone);

    // Логуємо нормалізований номер для відлагодження
    console.log(`[Bot] Нормалізований номер для входу: ${normalizedPhone}`);

    // Вхід за номером телефону без пароля — Telegram верифікує контакт,
    // ендпоінт доступний лише з SERVER_API_KEY
    try {
      const response = await apiClient.post('/api/telegram/users/telegram-login', {
        phone: normalizedPhone
      });
      console.log(`[Bot] Успішний вхід користувача з номером: ${normalizedPhone}`);
      return response.data;
    } catch (error) {
      console.error(`[Bot] Помилка входу користувача з номером ${normalizedPhone}:`,
                   error.response?.data || error.message);
      throw error;
    }
  }

  static async getUserAppointments(userId, token) {
    const response = await apiClient.get('/api/appointments', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async getUserVehicles(userId, token) {
    const response = await apiClient.get('/api/vehicles', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }
  
  static async addVehicle(vehicleData, token) {
    const response = await apiClient.post('/api/telegram/vehicles', vehicleData, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async getServices() {
    const response = await apiClient.get('/api/telegram/services');
    return response.data;
  }

  static async getServiceStations() {
    const response = await apiClient.get('/api/telegram/stations');
    return response.data;
  }

  static async createAppointment(appointmentData, token) {
    const response = await apiClient.post('/api/telegram/appointments', appointmentData, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async getVehicleByLicensePlate(licensePlate) {
    try {
      const encoded = encodeURIComponent(licensePlate);
      const response = await apiClient.get(`/api/vehicles/bot/license/${encoded}`);
      return response.data;
    } catch (error) {
      console.error(`[Bot] Помилка отримання автомобіля за номерним знаком ${licensePlate}:`, 
                   error.response?.data || error.message);
      return null;
    }
  }

  static async getVehicleRegistryByLicensePlate(licensePlate) {
    try {
      const encoded = encodeURIComponent(licensePlate);
      const response = await axios.get(
        `${config.registryUrl}/api/vehicle-registry?license_plate=${encoded}`,
        { timeout: 10000 }
      );
      return response.data;
    } catch (error) {
      console.error(
        `[Bot] Помилка отримання даних реєстру за номерним знаком ${licensePlate}:`,
        error.response?.data || error.message
      );
      return null;
    }
  }

  static async getUserProfile(userId, token) {
    const response = await apiClient.get('/api/auth/me', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async linkTelegram(chatId, token) {
    const response = await apiClient.post('/api/telegram/link', { chat_id: chatId }, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async unlinkTelegram(token) {
    const response = await apiClient.delete('/api/telegram/link', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async getServiceRecords(token, vin) {
    const params = vin ? { vehicle_vin: vin } : {};
    const response = await apiClient.get('/api/telegram/service-records', {
      headers: { 'Authorization': `Bearer ${token}` },
      params
    });
    return response.data;
  }

  static async getReminders(token) {
    const response = await apiClient.get('/api/telegram/reminders', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async createReminder(data, token) {
    const response = await apiClient.post('/api/telegram/reminders', data, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async updateReminder(id, data, token) {
    const response = await apiClient.put(`/api/telegram/reminders/${id}`, data, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async deleteReminder(id, token) {
    const response = await apiClient.delete(`/api/telegram/reminders/${id}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async getNotifications(token) {
    const response = await apiClient.get('/api/telegram/notifications', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async markAllNotificationsRead(token) {
    const response = await apiClient.put('/api/telegram/notifications/read-all', {}, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async updateVehicle(vehicleIdOrVin, data, token) {
    const response = await apiClient.put(`/api/telegram/vehicles/${encodeURIComponent(vehicleIdOrVin)}`, data, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async getServiceRecord(id, token) {
    const response = await apiClient.get(`/api/telegram/service-records/${encodeURIComponent(id)}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async createServiceRecord(data, token) {
    const response = await apiClient.post('/api/telegram/service-records', data, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async getAppointment(id, token) {
    const response = await apiClient.get(`/api/appointments/${encodeURIComponent(id)}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }

  static async updateAppointmentStatus(id, status, token) {
    const response = await apiClient.put(`/api/appointments/${encodeURIComponent(id)}/status`, { status }, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    return response.data;
  }
}

// Функція для динамічного створення головного меню
async function getUserRole(chatId) {
  const user = await userManager.getUser(chatId);
  return user?.role || 'client';
}

async function getMainKeyboard(chatId) {
  try {
    const isLinked = await userManager.isUserLinked(chatId);
    
    if (!isLinked) {
      return keyboards.auth;
    }
    const role = await getUserRole(chatId);
    if (role === 'master') {
      return {
        reply_markup: {
          keyboard: [
            ['📋 Мої записи'],
            ['📞 Контакти'],
            ['⚙️ Профіль']
          ],
          resize_keyboard: true
        }
      };
    }
    
    const credentials = await userManager.getServerCredentials(chatId);
    const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
    
    const hasVehicles = vehicles && vehicles.length > 0;
    
    return {
      reply_markup: {
        keyboard: [
          ['📋 Мої записи', hasVehicles ? '🚗 Мої авто' : '➕ Додати авто'],
          ['📖 Сервісна книга', '🛣️ Оновити пробіг'],
          ['🔔 Нагадування', '📬 Сповіщення'],
          ['📞 Контакти'],
          ['⚙️ Профіль']
        ],
        resize_keyboard: true
      }
    };
  } catch (error) {
    logger.error('Error in getMainKeyboard:', error);
    // Fallback до базової авторизованої клавіатури з "Додати авто" за замовчуванням
    return {
      reply_markup: {
        keyboard: [
          ['📋 Мої записи', '➕ Додати авто'],
          ['📖 Сервісна книга', '🛣️ Оновити пробіг'],
          ['🔔 Нагадування', '📬 Сповіщення'],
          ['📞 Контакти'],
          ['⚙️ Профіль']
        ],
        resize_keyboard: true
      }
    };
  }
}

// Клас команд бота
class BotCommands {
  static async handleStart(msg) {
    const chatId = msg.chat.id;
    const username = msg.from.username || msg.from.first_name;

    const isLinked = await userManager.isUserLinked(chatId);
    const welcomeMessage = isLinked 
      ? `🚗 Ласкаво просимо, ${username}!\n\nВи успішно авторизовані в системі.`
      : `🚗 Ласкаво просимо до Avtoservis, ${username}!\n\nЯ ваш помічник для перегляду сервісу та сервісної книги вашого авто.`;

    const keyboard = await getMainKeyboard(chatId);
    await bot.sendMessage(chatId, welcomeMessage, keyboard);
  }

  static async handleHelp(msg) {
    const chatId = msg.chat.id;
    
    const helpMessage = `
🆘 Допомога

<b>Основні команди:</b>
/start - Почати роботу
/help - Показати цю допомогу

<b>Функції:</b>
📋 <b>Мої записи</b> - Переглянути активні записи
🚗 <b>Мої авто</b> - Переглянути ваші автомобілі
📖 <b>Сервісна книга</b> - Історія обслуговування авто
🛣️ <b>Оновити пробіг</b> - Повідомити актуальний пробіг
🔔 <b>Нагадування</b> - Переглянути та керувати нагадуваннями
📬 <b>Сповіщення</b> - Переглянути сповіщення
📞 <b>Контакти</b> - Контактна інформація
⚙️ <b>Профіль</b> - Налаштування профілю

<b>Авторизація:</b>
🔑 <b>Увійти</b> - Авторизуватися в системі
📝 <b>Зареєструватися</b> - Створити новий обліковий запис

<b>Підтримка:</b>
📧 Email: support@avtoservis.ua
📱 Телефон: +380 (99) 123-45-67
    `;

    await bot.sendMessage(chatId, helpMessage, { parse_mode: 'HTML' });
  }

  static async handleMyAppointments(msg) {
    const chatId = msg.chat.id;

    try {
      const isLinked = await userManager.isUserLinked(chatId);
      if (!isLinked) {
        await bot.sendMessage(chatId, '⚠️ Будь ласка, увійдіть в систему спочатку.');
        return;
      }

      const credentials = await userManager.getServerCredentials(chatId);
      const appointments = await AutoServiceAPI.getUserAppointments(credentials.userId, credentials.token);
      
      if (appointments.length === 0) {
        await bot.sendMessage(chatId, '📭 У вас ще немає активних записів.');
        return;
      }

      let message = '📋 Ваші активні записи:\n\n';
      const inlineKeyboard = [];
      appointments.forEach((appointment, index) => {
        const date = moment(appointment.appointment_date || appointment.scheduled_time).format('DD.MM.YYYY HH:mm');
        const vehicle = appointment.vehicle || {};
        const service = appointment.service || {};
        const station = appointment.service_station || {};
        
        message += `${index + 1}. 📅 <b>${date}</b>\n`;
        message += `   🚗 ${vehicle.make || ''} ${vehicle.model || ''}\n`;
        message += `   🔧 ${service.name || appointment.service_type || ''}\n`;
        message += `   📍 ${station.name || ''}\n`;
        message += `   📝 Статус: <b>${appointment.status || 'pending'}</b>\n\n`;

        inlineKeyboard.push([{ text: `📄 Запис ${index + 1}: ${date}`, callback_data: `apt_view_${appointment.id}` }]);
        if (['pending', 'confirmed', 'new'].includes(String(appointment.status || 'pending'))) {
          inlineKeyboard.push([{ text: `❌ Скасувати запис ${index + 1}`, callback_data: `apt_cancel_${appointment.id}` }]);
        }
      });
      inlineKeyboard.push([{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]);

      await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
    } catch (error) {
      await bot.sendMessage(chatId, '❌ Помилка при отриманні записів.');
    }
  }

  static async handleMyVehicles(msg) {
    const chatId = msg.chat.id;

    try {
      const isLinked = await userManager.isUserLinked(chatId);
      if (!isLinked) {
        await bot.sendMessage(chatId, '⚠️ Будь ласка, увійдіть в систему спочатку.');
        return;
      }

      const credentials = await userManager.getServerCredentials(chatId);
      const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
      
      if (vehicles.length === 0) {
        const addVehicleKeyboard = {
          reply_markup: {
            inline_keyboard: [
              [{ text: '➕ Додати автомобіль', callback_data: 'add_vehicle' }],
              [{ text: '⬅️ Головне меню', callback_data: 'back_to_main' }]
            ]
          }
        };
        await bot.sendMessage(chatId, '🚗 У вас ще немає доданих автомобілів.\n\n➕ Додайте свій перший автомобіль для запису на обслуговування!', addVehicleKeyboard);
        return;
      }

      let message = '🚗 <b>Ваші автомобілі:</b>\n\n';
      const inlineKeyboard = [];
      
      vehicles.forEach((vehicle, index) => {
        message += `${index + 1}. <b>${vehicle.make} ${vehicle.model}</b> (${vehicle.year})\n`;
        message += `   📋 VIN: <code>${vehicle.vin}</code>\n`;
        message += `   🎨 Колір: ${vehicle.color || 'не вказано'}\n`;
        if (vehicle.mileage) message += `   🛣️ Пробіг: ${vehicle.mileage.toLocaleString()} км\n`;
        
        // Додаємо інформацію про записи
        if (vehicle.appointments && vehicle.appointments.length > 0) {
          const activeAppointments = vehicle.appointments.filter(apt => apt.status === 'pending' || apt.status === 'confirmed');
          if (activeAppointments.length > 0) {
            message += `   📅 Активних записів: ${activeAppointments.length}\n`;
          }
        }
        
        // Додаємо інформацію про історію обслуговування
        if (vehicle.service_history && vehicle.service_history.length > 0) {
          const lastService = vehicle.service_history[0];
          message += `   🔧 Останнє ТО: ${moment(lastService.service_date).format('DD.MM.YYYY')}\n`;
        }
        
        message += '\n';
        inlineKeyboard.push([{ text: `🔧 ${vehicle.make} ${vehicle.model}`, callback_data: `vehicle_details_${vehicle.vin}` }]);
      });
      
      inlineKeyboard.push(
        [{ text: '➕ Додати автомобіль', callback_data: 'add_vehicle' }],
        [{ text: '📋 Записи на ТО', callback_data: 'my_appointments' }],
        [{ text: '⬅️ Головне меню', callback_data: 'back_to_main' }]
      );

      await bot.sendMessage(chatId, message, { 
        parse_mode: 'HTML', 
        reply_markup: { inline_keyboard: inlineKeyboard }
      });
    } catch (error) {
      logger.error('Error in handleMyVehicles:', error);
      await bot.sendMessage(chatId, '❌ Помилка при отриманні автомобілів.');
    }
  }

  static async handleServices(msg) {
    const chatId = msg.chat.id;

    try {
      const services = await AutoServiceAPI.getServices();
      
      if (services.length === 0) {
        await bot.sendMessage(chatId, '🔧 Наразі немає доступних послуг.');
        return;
      }

      let message = '🔧 Доступні послуги:\n\n';
      services.forEach((service, index) => {
        message += `${index + 1}. <b>${service.name}</b>\n`;
        message += `   💰 Ціна: <b>${service.price} грн</b>\n`;
        message += `   ⏱️ Тривалість: ${service.duration} хв\n`;
        message += `   📝 ${service.description || 'Опис відсутній'}\n\n`;
      });

      await bot.sendMessage(chatId, message, { parse_mode: 'HTML' });
    } catch (error) {
      await bot.sendMessage(chatId, '❌ Помилка при отриманні послуг.');
    }
  }

  static async handleContacts(msg) {
    const chatId = msg.chat.id;
    
    const contactsMessage = `
📞 Контактна інформація:

📍 <b>Адреса:</b>
вул. Автосервісна, 123
м. Київ, 01001

📱 <b>Телефони:</b>
+380 (99) 123-45-67
+380 (66) 987-65-43

📧 <b>Email:</b>
info@avtoservis.ua
support@avtoservis.ua

🕒 <b>Графік роботи:</b>
Пн-Пт: 9:00 - 18:00
Сб: 9:00 - 15:00
Нд: вихідний

🌐 <b>Веб-сайт:</b>
https://avtoservis.ua
    `;

    await bot.sendMessage(chatId, contactsMessage, { parse_mode: 'HTML' });
  }

  static async handleProfile(msg) {
    const chatId = msg.chat.id;
    // isUserLinked сам відновлює сесію з сервера, якщо users.json стертий
    const linked = await userManager.isUserLinked(chatId);
    const user = await userManager.getUser(chatId);
    
    let message = '⚙️ <b>Налаштування профілю</b>\n\n';
    
    if (linked && user) {
      // Користувач авторизований
      message += '✅ <b>Статус:</b> Авторизовано\n';
      
      // Перевіряємо термін дії токена
      if (user.isTokenExpired()) {
        message += '⚠️ <b>Увага:</b> Термін дії вашого сеансу закінчився. Будь ласка, авторизуйтесь знову.\n';
      } else if (user.tokenExpires) {
        const expiresIn = new Date(user.tokenExpires).getTime() - Date.now();
        const hoursLeft = Math.floor(expiresIn / (1000 * 60 * 60));
        const minutesLeft = Math.floor((expiresIn % (1000 * 60 * 60)) / (1000 * 60));
        
        message += `⏱️ <b>Сеанс активний ще:</b> ${hoursLeft} год ${minutesLeft} хв\n`;
      }
      
      // Додаємо інформацію про сповіщення
      message += `🔔 <b>Сповіщення:</b> ${user.preferences?.notifications !== false ? 'Увімкнено' : 'Вимкнено'}\n`;
      
      // Додаємо кнопку для виходу з облікового запису
      await bot.sendMessage(chatId, message, {
        parse_mode: 'HTML',
        reply_markup: keyboards.profile.reply_markup
      });
    } else {
      // Користувач не авторизований
      message += '❌ <b>Статус:</b> Не авторизовано\n\n';
      message += 'Для доступу до всіх функцій бота, будь ласка, авторизуйтесь або зареєструйтесь.';
      
      await bot.sendMessage(chatId, message, {
        parse_mode: 'HTML',
        reply_markup: keyboards.auth.reply_markup
      });
    }
  }
}




// === Клієнтські функції: пробіг, сервісна книга, нагадування, сповіщення ===

const pendingMileageVin = new Map();
const pendingMileageValue = new Map();
const pendingReminder = new Map();

async function requireClientCredentials(chatId) {
  const isLinked = await userManager.isUserLinked(chatId);
  if (!isLinked) {
    await bot.sendMessage(chatId, '⚠️ Будь ласка, увійдіть в систему спочатку.', keyboards.auth);
    return null;
  }
  try {
    return await userManager.getServerCredentials(chatId);
  } catch (e) {
    await bot.sendMessage(chatId, '❌ Помилка авторизації. Увійдіть знову.', keyboards.auth);
    return null;
  }
}

async function sendVehiclePicker(chatId, callbackPrefix, title) {
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
  if (!vehicles || vehicles.length === 0) {
    await bot.sendMessage(chatId, '🚗 У вас ще немає автомобілів. Додайте авто через «➕ Додати авто».', await getMainKeyboard(chatId));
    return;
  }
  const inlineKeyboard = vehicles.map((v) => [{
    text: `${v.make || ''} ${v.model || ''} (${v.year || ''})`.trim() || 'Авто',
    callback_data: `${callbackPrefix}${v.vin}`
  }]);
  inlineKeyboard.push([{ text: '⬅️ Назад', callback_data: 'back_to_main' }]);
  await bot.sendMessage(chatId, title, { reply_markup: { inline_keyboard: inlineKeyboard } });
}

// --- Оновлення пробігу ---
async function handleUpdateMileage(chatId, vin) {
  pendingMileageVin.set(chatId, vin);
  userStates.set(chatId, 'update_mileage');
  await bot.sendMessage(chatId,
    '🛣️ Введіть поточний пробіг автомобіля в км (ціле число):\n\n<i>Приклад: 125000</i>',
    {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
    });
}

async function handleMileageInput(chatId, text) {
  const trimmed = String(text || '').trim().replace(/\s/g, '');
  if (!/^\d+$/.test(trimmed)) {
    await bot.sendMessage(chatId, '❌ Потрібне ціле число кілометрів. Спробуйте ще раз:');
    return;
  }
  const mileage = parseInt(trimmed, 10);
  const vin = pendingMileageVin.get(chatId);
  userStates.delete(chatId);
  pendingMileageVin.delete(chatId);
  if (!vin) {
    await bot.sendMessage(chatId, '❌ Сесія оновлення пробігу втрачена. Спробуйте ще раз.', await getMainKeyboard(chatId));
    return;
  }

  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;

  try {
    const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
    const vehicle = vehicles.find((v) => v.vin === vin);
    const current = vehicle?.mileage ? Number(vehicle.mileage) : 0;
    if (mileage < current) {
      // Підтвердження зменшення пробігу
      pendingMileageVin.set(chatId, vin);
      pendingMileageValue.set(chatId, mileage);
      userStates.set(chatId, 'update_mileage_confirm');
      await bot.sendMessage(chatId,
        `⚠️ Новий пробіг (${mileage.toLocaleString('uk-UA')} км) менший за поточний (${current.toLocaleString('uk-UA')} км).\n\nПідтвердити оновлення?`,
        {
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✅ Так, оновити', callback_data: `mileage_confirm_${vin}` },
                { text: '❌ Ні', callback_data: 'back_to_main' }
              ]
            ]
          }
        });
      return;
    }
    await AutoServiceAPI.updateVehicle(vin, { mileage }, credentials.token);
    await bot.sendMessage(chatId,
      `✅ Пробіг оновлено: <b>${mileage.toLocaleString('uk-UA')} км</b>\n🚗 ${vehicle ? `${vehicle.make || ''} ${vehicle.model || ''}`.trim() : ''}`,
      { parse_mode: 'HTML', ...(await getMainKeyboard(chatId)) });
    await checkMileageReminders(chatId, vin, mileage, credentials);
  } catch (error) {
    logger.error('Error updating mileage:', error);
    await bot.sendMessage(chatId, '❌ Не вдалося оновити пробіг. Спробуйте пізніше.', await getMainKeyboard(chatId));
  }
}

async function confirmMileageUpdate(chatId, vin) {
  const mileage = pendingMileageValue.get(chatId);
  pendingMileageValue.delete(chatId);
  if (!Number.isFinite(mileage)) {
    userStates.delete(chatId);
    pendingMileageVin.delete(chatId);
    await bot.sendMessage(chatId, '❌ Сесія оновлення пробігу втрачена. Спробуйте ще раз.', await getMainKeyboard(chatId));
    return;
  }
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  try {
    await AutoServiceAPI.updateVehicle(vin, { mileage }, credentials.token);
    await bot.sendMessage(chatId, `✅ Пробіг оновлено: <b>${Number(mileage).toLocaleString('uk-UA')} км</b>`, {
      parse_mode: 'HTML',
      ...(await getMainKeyboard(chatId))
    });
    await checkMileageReminders(chatId, vin, mileage, credentials);
  } catch (error) {
    await bot.sendMessage(chatId, '❌ Не вдалося оновити пробіг.', await getMainKeyboard(chatId));
  } finally {
    pendingMileageVin.delete(chatId);
    userStates.delete(chatId);
  }
}

// --- Сервісна книга ---
async function handleServiceBook(chatId) {
  await sendVehiclePicker(chatId, 'sb_vehicle_', '📖 Оберіть автомобіль для перегляду сервісної книги:');
}

async function showServiceRecords(chatId, vin) {
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  try {
    const records = await AutoServiceAPI.getServiceRecords(credentials.token, vin);
    if (!records || records.length === 0) {
      await bot.sendMessage(chatId, '📖 Сервісна книга порожня — записів про обслуговування немає.', await getMainKeyboard(chatId));
      return;
    }
    const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
    const vehicle = vehicles.find((v) => v.vin === vin);
    let message = `📖 <b>Сервісна книга</b>\n🚗 ${vehicle ? `${vehicle.make || ''} ${vehicle.model || ''} (${vehicle.year || ''})`.trim() : ''}\n\n`;
    const shown = records.slice(0, 10);
    shown.forEach((r, i) => {
      const date = r.service_date || r.serviceDate ? moment(r.service_date || r.serviceDate).format('DD.MM.YYYY') : '—';
      const type = r.service_type || r.service_name || r.serviceType || 'Обслуговування';
      const cost = r.cost ? ` — ${r.cost} грн` : '';
      const mileage = r.mileage ? `, ${Number(r.mileage).toLocaleString('uk-UA')} км` : '';
      message += `<b>${i + 1}.</b> ${date} — ${type}${mileage}${cost}\n`;
    });
    if (records.length > shown.length) {
      message += `\n<i>... та ще ${records.length - shown.length} записів</i>`;
    }
    lastServiceBookVin.set(chatId, vin);
    const inlineKeyboard = shown.slice(0, 10).map((r, i) => [{
      text: `📋 ${i + 1}. ${(r.service_type || r.service_name || 'Запис').slice(0, 30)}`,
      callback_data: `sb_rec_${r.id}`
    }]);
    inlineKeyboard.push([{ text: '➕ Додати запис', callback_data: `sbrec_vehicle_${vin}` }]);
    inlineKeyboard.push([{ text: '🔙 До списку авто', callback_data: 'back_to_service_book_list' }]);
    inlineKeyboard.push([{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]);
    await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
  } catch (error) {
    logger.error('Error loading service records:', error);
    await bot.sendMessage(chatId, '❌ Не вдалося завантажити сервісну книгу.', await getMainKeyboard(chatId));
  }
}

// --- Нагадування ---
const REMINDER_TYPE_LABELS = {
  maintenance: '🔧 ТО',
  inspection: '🔍 Техогляд',
  insurance: '🛡 Страховка',
  custom: '📌 Інше'
};

async function handleReminders(chatId) {
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  try {
    const reminders = await AutoServiceAPI.getReminders(credentials.token);
    const active = (reminders || []).filter((r) => !r.is_completed);
    const done = (reminders || []).filter((r) => r.is_completed);

    let message = '🔔 <b>Ваші нагадування</b>\n\n';
    const inlineKeyboard = [];

    if (active.length === 0 && done.length === 0) {
      message += 'Нагадувань немає. Створіть перше!';
    } else {
      if (active.length > 0) {
        message += '<b>Активні:</b>\n';
        active.slice(0, 10).forEach((r, i) => {
          const due = r.due_date ? moment(r.due_date).format('DD.MM.YYYY') : (r.due_mileage ? `${r.due_mileage} км` : '—');
          const typeLabel = REMINDER_TYPE_LABELS[r.reminder_type] || '📌';
          message += `${i + 1}. ${typeLabel} ${r.title}\n   📅 ${due}\n`;
          inlineKeyboard.push([
            { text: `✅ Виконано: ${String(r.title).slice(0, 20)}`, callback_data: `rem_done_${r.id}` },
            { text: '🗑 Видалити', callback_data: `rem_del_${r.id}` }
          ]);
        });
      }
      if (done.length > 0) {
        message += `\n<b>Виконані:</b> ${done.length}`;
      }
    }
    inlineKeyboard.push([{ text: '➕ Нове нагадування', callback_data: 'rem_new' }]);
    inlineKeyboard.push([{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]);

    await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
  } catch (error) {
    logger.error('Error loading reminders:', error);
    await bot.sendMessage(chatId, '❌ Не вдалося завантажити нагадування.', await getMainKeyboard(chatId));
  }
}

async function startReminderCreation(chatId) {
  pendingReminder.set(chatId, {});
  userStates.set(chatId, 'reminder_title');
  await bot.sendMessage(chatId, '➕ <b>Нове нагадування</b>\n\nВведіть назву нагадування:\n\n<i>Приклад: Заміна мастила</i>', {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
  });
}

async function handleReminderTitle(chatId, text) {
  const pending = pendingReminder.get(chatId) || {};
  pending.title = String(text || '').trim();
  pendingReminder.set(chatId, pending);
  userStates.set(chatId, 'reminder_type');
  await bot.sendMessage(chatId, 'Оберіть тип нагадування:', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🔧 ТО', callback_data: 'rem_type_maintenance' },
          { text: '🔍 Техогляд', callback_data: 'rem_type_inspection' }
        ],
        [
          { text: '🛡 Страховка', callback_data: 'rem_type_insurance' },
          { text: '📌 Інше', callback_data: 'rem_type_custom' }
        ],
        [{ text: '❌ Скасувати', callback_data: 'back_to_main' }]
      ]
    }
  });
}

async function handleReminderType(chatId, type) {
  const pending = pendingReminder.get(chatId) || {};
  pending.reminder_type = type;
  pendingReminder.set(chatId, pending);
  userStates.set(chatId, 'reminder_date');
  await bot.sendMessage(chatId,
    'Введіть дату нагадування у форматі <b>ДД.ММ.РРРР</b> або пробіг у км (число):\n\n<i>Приклад: 15.01.2026 або 150000</i>\n\nАбо надішліть «-», щоб пропустити.',
    {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
    });
}

async function handleReminderDate(chatId, text) {
  const pending = pendingReminder.get(chatId) || {};
  const value = String(text || '').trim();
  if (value !== '-') {
    const dateMatch = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    const mileageMatch = value.match(/^\d+$/);
    if (dateMatch) {
      pending.due_date = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}T00:00:00.000Z`;
    } else if (mileageMatch) {
      pending.due_mileage = parseInt(value, 10);
    } else {
      await bot.sendMessage(chatId, '❌ Невірний формат. Введіть дату ДД.ММ.РРРР, пробіг у км або «-»:');
      return;
    }
  }

  // Вибір автомобіля (необов'язково)
  userStates.set(chatId, 'reminder_vehicle');
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
  const inlineKeyboard = [[{ text: '🚗 Без прив\'язки до авто', callback_data: 'rem_veh_none' }]];
  (vehicles || []).forEach((v) => {
    inlineKeyboard.push([{ text: `${v.make || ''} ${v.model || ''}`.trim() || 'Авто', callback_data: `rem_veh_${v.vin}` }]);
  });
  inlineKeyboard.push([{ text: '❌ Скасувати', callback_data: 'back_to_main' }]);
  await bot.sendMessage(chatId, 'До якого автомобіля прив\'язати нагадування?', { reply_markup: { inline_keyboard: inlineKeyboard } });
}

async function finishReminderCreation(chatId, vin) {
  const pending = pendingReminder.get(chatId) || {};
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  try {
    const data = {
      title: pending.title,
      reminder_type: pending.reminder_type || 'custom',
      vehicle_vin: vin || null
    };
    if (pending.due_date) data.due_date = pending.due_date;
    if (pending.due_mileage) data.due_mileage = pending.due_mileage;
    if (pending.description) data.description = pending.description;
    await AutoServiceAPI.createReminder(data, credentials.token);
    await bot.sendMessage(chatId, `✅ Нагадування «${pending.title}» створено!`, await getMainKeyboard(chatId));
  } catch (error) {
    logger.error('Error creating reminder:', error);
    await bot.sendMessage(chatId, '❌ Не вдалося створити нагадування.', await getMainKeyboard(chatId));
  } finally {
    pendingReminder.delete(chatId);
    userStates.delete(chatId);
  }
}

// --- Сповіщення ---
async function handleNotifications(chatId) {
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  try {
    const notifications = await AutoServiceAPI.getNotifications(credentials.token);
    const list = Array.isArray(notifications) ? notifications : (notifications?.data || []);
    const unread = list.filter((n) => !n.is_read);

    let message = '📬 <b>Сповіщення</b>\n\n';
    if (list.length === 0) {
      message += 'Сповіщень немає.';
    } else {
      list.slice(0, 10).forEach((n, i) => {
        const date = n.created_at ? moment(n.created_at).format('DD.MM.YYYY HH:mm') : '';
        message += `${n.is_read ? '✓' : '•'} ${n.title || 'Сповіщення'}\n   ${n.message || ''} ${date}\n`;
      });
      if (list.length > 10) message += `\n<i>... та ще ${list.length - 10}</i>`;
    }
    const inlineKeyboard = [];
    if (unread.length > 0) {
      inlineKeyboard.push([{ text: `✅ Прочитати всі (${unread.length})`, callback_data: 'notif_read_all' }]);
    }
    inlineKeyboard.push([{ text: '🔄 Оновити', callback_data: 'notif_refresh' }]);
    inlineKeyboard.push([{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]);

    await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
  } catch (error) {
    logger.error('Error loading notifications:', error);
    await bot.sendMessage(chatId, '❌ Не вдалося завантажити сповіщення.', await getMainKeyboard(chatId));
  }
}

// --- Деталі запису сервісної книги ---
const lastServiceBookVin = new Map();
const pendingServiceRecord = new Map();

async function showServiceRecordDetail(chatId, id) {
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  try {
    const r = await AutoServiceAPI.getServiceRecord(id, credentials.token);
    if (!r) {
      await bot.sendMessage(chatId, '❌ Запис не знайдено.', await getMainKeyboard(chatId));
      return;
    }
    const date = r.service_date || r.serviceDate ? moment(r.service_date || r.serviceDate).format('DD.MM.YYYY') : '—';
    let message = '📋 <b>Запис сервісної книги</b>\n\n';
    message += `<b>Дата:</b> ${date}\n`;
    message += `<b>Тип:</b> ${r.service_type || r.service_name || '—'}\n`;
    if (r.mileage) message += `<b>Пробіг:</b> ${Number(r.mileage).toLocaleString('uk-UA')} км\n`;
    if (r.cost) message += `<b>Вартість:</b> ${r.cost} грн\n`;
    if (r.performed_by || r.performedBy) message += `<b>Виконавець:</b> ${r.performed_by || r.performedBy}\n`;
    if (r.description) message += `<b>Опис:</b> ${r.description}\n`;
    if (r.parts) message += `<b>Запчастини:</b> ${typeof r.parts === 'string' ? r.parts : JSON.stringify(r.parts)}\n`;

    const inlineKeyboard = [[{ text: '🔙 Назад до сервісної книги', callback_data: 'back_to_service_book' }]];
    const vin = lastServiceBookVin.get(chatId);
    if (vin) inlineKeyboard.push([{ text: '🚗 Обрати інше авто', callback_data: 'back_to_service_book' }]);
    await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
  } catch (error) {
    logger.error('Error loading service record:', error);
    await bot.sendMessage(chatId, '❌ Не вдалося завантажити запис.', await getMainKeyboard(chatId));
  }
}

// --- Додавання запису в сервісну книгу ---
async function startServiceRecordCreation(chatId) {
  await sendVehiclePicker(chatId, 'sbrec_vehicle_', '➕ Оберіть автомобіль для нового запису сервісної книги:');
}

async function startServiceRecordType(chatId, vin) {
  const pending = pendingServiceRecord.get(chatId) || {};
  pending.vin = vin;
  pendingServiceRecord.set(chatId, pending);
  userStates.set(chatId, 'sbrec_date');
  // Спочатку тип — inline, далі текстові кроки
  await bot.sendMessage(chatId, 'Оберіть тип запису:', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🔧 ТО', callback_data: 'sbrec_type_ТО' },
          { text: '🔍 Діагностика', callback_data: 'sbrec_type_Діагностика' }
        ],
        [
          { text: '🛠 Ремонт', callback_data: 'sbrec_type_Ремонт' },
          { text: '📌 Інше', callback_data: 'sbrec_type_Інше' }
        ],
        [{ text: '❌ Скасувати', callback_data: 'back_to_main' }]
      ]
    }
  });
}

async function handleServiceRecordType(chatId, type) {
  const pending = pendingServiceRecord.get(chatId) || {};
  pending.service_type = type;
  pendingServiceRecord.set(chatId, pending);
  userStates.set(chatId, 'sbrec_date');
  await bot.sendMessage(chatId,
    'Введіть дату запису у форматі <b>ДД.ММ.РРРР</b> або «-» для сьогодні:',
    { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] } });
}

function parseOptionalDate(text) {
  const value = String(text || '').trim();
  if (value === '-') return new Date().toISOString();
  const m = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return undefined;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00.000Z`).toISOString();
}

async function handleServiceRecordStep(chatId, text) {
  const state = userStates.get(chatId);
  const pending = pendingServiceRecord.get(chatId) || {};
  const value = String(text || '').trim();

  if (state === 'sbrec_date') {
    const iso = parseOptionalDate(value);
    if (iso === undefined) {
      await bot.sendMessage(chatId, '❌ Невірна дата. Введіть ДД.ММ.РРРР або «-»:');
      return;
    }
    pending.service_date = iso;
    userStates.set(chatId, 'sbrec_mileage');
    await bot.sendMessage(chatId, 'Введіть пробіг на момент обслуговування (км) або «-»:', {
      reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
    });
    return;
  }

  if (state === 'sbrec_mileage') {
    if (value !== '-' && !/^\d+$/.test(value.replace(/\s/g, ''))) {
      await bot.sendMessage(chatId, '❌ Потрібне ціле число км або «-»:');
      return;
    }
    pending.mileage = value === '-' ? null : parseInt(value.replace(/\s/g, ''), 10);
    userStates.set(chatId, 'sbrec_cost');
    await bot.sendMessage(chatId, 'Введіть вартість (грн) або «-»:', {
      reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
    });
    return;
  }

  if (state === 'sbrec_cost') {
    if (value !== '-' && !/^\d+(\.\d{1,2})?$/.test(value.replace(/\s/g, ''))) {
      await bot.sendMessage(chatId, '❌ Потрібна сума в грн або «-»:');
      return;
    }
    pending.cost = value === '-' ? 0 : parseFloat(value.replace(/\s/g, ''));
    userStates.set(chatId, 'sbrec_desc');
    await bot.sendMessage(chatId, 'Введіть опис робіт або «-» для пропуску:', {
      reply_markup: { inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_main' }]] }
    });
    return;
  }

  if (state === 'sbrec_desc') {
    pending.description = value === '-' ? '' : value;
    await finishServiceRecordCreation(chatId);
    return;
  }
}

async function finishServiceRecordCreation(chatId) {
  const pending = pendingServiceRecord.get(chatId) || {};
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  try {
    const vehicles = await AutoServiceAPI.getUserVehicles(credentials.userId, credentials.token);
    const vehicle = vehicles.find((v) => v.vin === pending.vin);
    const vehicleId = vehicle?.id || vehicle?.vin;
    if (!vehicleId) {
      await bot.sendMessage(chatId, '❌ Автомобіль не знайдено.', await getMainKeyboard(chatId));
      return;
    }
    await AutoServiceAPI.createServiceRecord({
      vehicle_id: vehicleId,
      service_type: pending.service_type,
      service_date: pending.service_date,
      mileage: pending.mileage ?? undefined,
      cost: pending.cost ?? 0,
      description: pending.description || ''
    }, credentials.token);
    await bot.sendMessage(chatId, `✅ Запис «${pending.service_type}» додано до сервісної книги!`, await getMainKeyboard(chatId));
  } catch (error) {
    logger.error('Error creating service record:', error);
    await bot.sendMessage(chatId, '❌ Не вдалося додати запис. Спробуйте пізніше.', await getMainKeyboard(chatId));
  } finally {
    pendingServiceRecord.delete(chatId);
    userStates.delete(chatId);
  }
}

// --- Перевірка нагадувань за пробігом після оновлення ---
async function checkMileageReminders(chatId, vin, mileage, credentials) {
  try {
    const reminders = await AutoServiceAPI.getReminders(credentials.token);
    const due = (reminders || []).filter((r) =>
      !r.is_completed &&
      r.vehicle_vin === vin &&
      r.due_mileage != null &&
      mileage >= Number(r.due_mileage)
    );
    if (due.length > 0) {
      const list = due.map((r) => `• ${r.title} (поріг ${Number(r.due_mileage).toLocaleString('uk-UA')} км)`).join('\n');
      await bot.sendMessage(chatId,
        `🔔 <b>Увага! За пробігом настав час нагадувань:</b>\n\n${list}\n\nПерегляньте в «🔔 Нагадування».`,
        { parse_mode: 'HTML' });
    }
  } catch (e) {
    logger.warn('Mileage reminders check failed:', e?.message);
  }
}

// --- Деталі та скасування запису ---
async function showAppointmentDetails(chatId, id) {
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  try {
    const a = await AutoServiceAPI.getAppointment(id, credentials.token);
    if (!a) {
      await bot.sendMessage(chatId, '❌ Запис не знайдено.', await getMainKeyboard(chatId));
      return;
    }
    const date = moment(a.appointment_date || a.scheduled_time).format('DD.MM.YYYY HH:mm');
    const vehicle = a.vehicle || {};
    const service = a.service || {};
    const station = a.service_station || {};
    let message = '📅 <b>Деталі запису</b>\n\n';
    message += `<b>Дата/час:</b> ${date}\n`;
    message += `<b>Авто:</b> ${vehicle.make || ''} ${vehicle.model || ''} ${vehicle.year || ''}\n`;
    if (vehicle.license_plate || vehicle.licensePlate) message += `<b>Номер:</b> ${vehicle.license_plate || vehicle.licensePlate}\n`;
    message += `<b>Послуга:</b> ${service.name || a.service_type || '—'}\n`;
    if (station.name) message += `<b>СТО:</b> ${station.name}\n`;
    if (a.status) message += `<b>Статус:</b> ${a.status}\n`;
    if (a.notes) message += `<b>Примітки:</b> ${a.notes}\n`;

    const inlineKeyboard = [[{ text: '🔙 До записів', callback_data: 'apt_list' }]];
    if (['pending', 'confirmed', 'new'].includes(String(a.status || 'pending'))) {
      inlineKeyboard.push([{ text: '❌ Скасувати запис', callback_data: `apt_cancel_${a.id}` }]);
    }
    await bot.sendMessage(chatId, message, { parse_mode: 'HTML', reply_markup: { inline_keyboard: inlineKeyboard } });
  } catch (error) {
    logger.error('Error loading appointment:', error);
    await bot.sendMessage(chatId, '❌ Не вдалося завантажити запис.', await getMainKeyboard(chatId));
  }
}

async function cancelAppointment(chatId, id) {
  const credentials = await requireClientCredentials(chatId);
  if (!credentials) return;
  try {
    await AutoServiceAPI.updateAppointmentStatus(id, 'cancelled', credentials.token);
    await bot.sendMessage(chatId, '✅ Запис скасовано.', await getMainKeyboard(chatId));
  } catch (error) {
    logger.error('Error cancelling appointment:', error);
    await bot.sendMessage(chatId, '❌ Не вдалося скасувати запис. Можливо, він вже обробляється.', await getMainKeyboard(chatId));
  }
}

// Прив'язка Telegram-чату на сервері після логіну (не блокуюче)
async function linkTelegramToServer(chatId, token) {
  try {
    await AutoServiceAPI.linkTelegram(chatId, token);
  } catch (e) {
    logger.warn('Не вдалося прив\'язати Telegram на сервері:', e.response?.data || e.message);
  }
}

// Допоміжна функція для старту заповнення відсутнього поля
async function startFillingMissingField(chatId, field, carData = {}) {
  let prompt = '';
  let example = '';
  switch (field) {
    case 'vin':
      prompt = 'Введіть VIN-код вашого автомобіля (17 символів)';
      example = 'Приклад: WVWZZZ1KZAM123456';
      userStates.set(chatId, 'add_vehicle_vin');
      break;
    case 'make':
      prompt = 'Введіть марку автомобіля';
      example = 'Приклад: Volkswagen';
      userStates.set(chatId, 'add_vehicle_make');
      break;
    case 'model':
      prompt = 'Введіть модель автомобіля';
      example = 'Приклад: Golf';
      userStates.set(chatId, 'add_vehicle_model');
      break;
    case 'year':
      prompt = 'Введіть рік випуску автомобіля (4 цифри)';
      example = 'Приклад: 2015';
      userStates.set(chatId, 'add_vehicle_year');
      break;
    case 'licensePlate':
      prompt = 'Введіть державний номер автомобіля';
      example = 'Приклад: AA1234BB';
      userStates.set(chatId, 'add_vehicle_license_plate');
      break;
    case 'color':
      prompt = 'Введіть колір автомобіля';
      example = 'Приклад: Сірий';
      userStates.set(chatId, 'add_vehicle_color');
      break;
    case 'mileage':
      prompt = 'Введіть поточний пробіг (км)';
      example = 'Приклад: 125000';
      userStates.set(chatId, 'add_vehicle_mileage');
      break;
    default:
      prompt = 'Введіть значення';
      userStates.set(chatId, `add_vehicle_${field}`);
  }

  await bot.sendMessage(chatId,
    `${prompt}:\n\n<i>${example}</i>`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '❌ Скасувати', callback_data: 'back_to_vehicles' }]]
      }
    }
  );
}

// ...

// Обробка текстових повідомлень
const activeSearches = new Set();
bot.on('message', async (msg) => {
  try {
    const chatId = msg.chat.id;
    const text = msg.text;

    // Ігноруємо команди та повідомлення без тексту
    if (!text || text.startsWith('/')) return;

    // Обробка станів багатокрокових флоу (пробіг, нагадування, додавання авто)
    const currentState = userStates.get(chatId);
    if (currentState === 'update_mileage') {
      await handleMileageInput(chatId, text);
      return;
    }
    if (currentState === 'reminder_title') {
      await handleReminderTitle(chatId, text);
      return;
    }
    if (currentState === 'reminder_date') {
      await handleReminderDate(chatId, text);
      return;
    }
    if (currentState === 'reminder_type') {
      await bot.sendMessage(chatId, 'Оберіть тип нагадування кнопкою нижче ⬇️');
      return;
    }
    if (currentState === 'update_mileage_confirm') {
      await bot.sendMessage(chatId, 'Підтвердіть оновлення пробігу кнопкою нижче ⬇️');
      return;
    }
    if (currentState && currentState.startsWith('sbrec_')) {
      await handleServiceRecordStep(chatId, text);
      return;
    }
    if (currentState && currentState.startsWith('add_vehicle_')) {
      await handleAddVehicleFlow(chatId, text, currentState);
      return;
    }

    // Активний потік запису на ТО (власна мапа flows, не userStates)
    if (await appointmentFlow.handleMessage(chatId, text)) return;

    // Телефонний номер текстом — пробуємо увійти/зареєструватися
    const trimmedEarly = (text || '').trim();
    const phoneNormalized = normalizePhone(trimmedEarly);
    if (/^\+380\d{9}$/.test(phoneNormalized)) {
      const localUser = await userManager.getUser(chatId);
      if (!localUser?.isLinkedToServer?.()) {
        userStates.delete(chatId);
        await processRegistration(chatId, {
          phone: phoneNormalized,
          firstName: msg.from.first_name,
          lastName: msg.from.last_name,
          username: msg.from.username,
          role: 'client'
        });
        return;
      }
    }

    // Уніфікована обробка держномерів тут (єдиний вхід)
    // Шукаємо авто тільки якщо є цифри — інакше текст меню/кнопок
    // (напр. "📞 Контакти" → "KOHTAKTI") хибно потрапляє під regex номера
    const plateRegex = /^[A-ZА-ЯІЇЄ0-9]{5,10}$/i;
    const trimmed = (text || '').trim();
    const normalized = normalizeLicensePlate(trimmed);
    if (/\d/.test(normalized) && plateRegex.test(normalized)) {
      const key = `${chatId}:${normalized}`;
      if (activeSearches.has(key)) {
        // Уже виконується пошук для цього ж чату і номеру — уникаємо дублювання
        return;
      }
      activeSearches.add(key);
      const waitingMessage = await bot.sendMessage(
        chatId,
        '🔍 Шукаю інформацію про автомобіль...\n\n⏳ Будь ласка, зачекайте...'
      );
      try {
        await searchVehicleByLicensePlate(chatId, normalized, waitingMessage.message_id);
      } finally {
        activeSearches.delete(key);
      }
      return;
    }

    const userRole = await getUserRole(chatId);
    if (userRole === 'master' && ['🚗 Мої авто', '➕ Новий запис', '➕ Додати авто'].includes(text)) {
      await bot.sendMessage(chatId, 'Ця дія доступна лише для клієнтів.', await getMainKeyboard(chatId));
      return;
    }

    switch (text) {
      case '📋 Мої записи':
        await BotCommands.handleMyAppointments(msg);
        break;
      case '🚗 Мої авто':
        await BotCommands.handleMyVehicles(msg);
        break;
      case '📖 Сервісна книга':
        await handleServiceBook(chatId);
        break;
      case '🛣️ Оновити пробіг':
        await sendVehiclePicker(chatId, 'upd_mileage_', '🛣️ Оберіть автомобіль для оновлення пробігу:');
        break;
      case '🔔 Нагадування':
        await handleReminders(chatId);
        break;
      case '📬 Сповіщення':
        await handleNotifications(chatId);
        break;
      case '➕ Новий запис':
        await appointmentFlow.startFlow(chatId);
        break;
      case '🔧 Послуги':
        await BotCommands.handleServices(msg);
        break;
      case '📞 Контакти':
        await BotCommands.handleContacts(msg);
        break;
    case '⚙️ Профіль':
      await BotCommands.handleProfile(msg);
      break;
    case '🔑 Увійти':
      await handleLogin(msg);
      break;
    case '📝 Зареєструватися':
      await handleRegistration(msg);
      break;
    case '⬅️ Назад':
      {
        const keyboard = await getMainKeyboard(chatId);
        await bot.sendMessage(chatId, 'Головне меню:', keyboard);
      }
      break;
    case '❌ Скасувати':
      // Перевіряємо, чи користувач в процесі авторизації/реєстрації
      if (userStates.has(chatId)) {
        userStates.delete(chatId);
        registrationData.delete(chatId);
        pendingReminder.delete(chatId);
        pendingServiceRecord.delete(chatId);
        pendingMileageVin.delete(chatId);
        pendingMileageValue.delete(chatId);
        vehicleData.delete(chatId);
        appointmentFlow.cancelFlow(chatId);
        await bot.sendMessage(chatId, '❌ Дію скасовано.', await getMainKeyboard(chatId));
      } else {
        // Скасування запису на сервіс та інших флоу
        appointmentFlow.cancelFlow(chatId);
        pendingReminder.delete(chatId);
        pendingServiceRecord.delete(chatId);
        await bot.sendMessage(chatId, '❌ Дію скасовано.', await getMainKeyboard(chatId));
      }
      break;
    case '🚪 Вийти з облікового запису':
      // Вихід з облікового запису
      try {
        const creds = await userManager.getServerCredentials(chatId);
        if (creds?.token) {
          await AutoServiceAPI.unlinkTelegram(creds.token).catch(() => {});
        }
      } catch (e) { /* токен уже невалідний — не критично */ }
      await userManager.unlinkUserFromServer(chatId);
      await bot.sendMessage(chatId, 
        '🚪 Ви успішно вийшли з облікового запису. Для доступу до всіх функцій бота, будь ласка, авторизуйтесь знову.', 
        keyboards.auth);
      break;
    case '🔔 Сповіщення':
      // Перемикання сповіщень
      const user = await userManager.getUser(chatId);
      if (user && user.isLinkedToServer()) {
        const notificationsEnabled = await userManager.toggleNotifications(chatId);
        await bot.sendMessage(chatId, 
          `🔔 Сповіщення ${notificationsEnabled ? 'увімкнено' : 'вимкнено'}.`, 
          keyboards.profile);
      } else {
        await bot.sendMessage(chatId, 
          '❌ Для керування сповіщеньми необхідно авторизуватися.', 
          keyboards.auth);
      }
      break;
    case '🌐 Мова':
      // Вибір мови
      await bot.sendMessage(chatId, 
        '🌐 Оберіть мову інтерфейсу:', 
        {
          reply_markup: {
            keyboard: [
              ['🇺🇦 Українська'],
              ['🇬🇧 English'],
              ['🇷🇺 Русский'],
              ['⬅️ Назад']
            ],
            resize_keyboard: true
          }
        }
      );
      break;
    case '🇺🇦 Українська':
      await userManager.setUserLanguage(chatId, 'uk');
      await bot.sendMessage(chatId, '✅ Мову змінено на українську.', keyboards.profile);
      break;
    case '🇬🇧 English':
      await userManager.setUserLanguage(chatId, 'en');
      await bot.sendMessage(chatId, '✅ Language changed to English.', keyboards.profile);
      break;
    case '🇷🇺 Русский':
      await userManager.setUserLanguage(chatId, 'ru');
      await bot.sendMessage(chatId, '✅ Язык изменен на русский.', keyboards.profile);
      break;
    case '👤 Особисті дані':
      // Показуємо особисті дані користувача
      const userData = await userManager.getUser(chatId);
      if (userData && userData.isLinkedToServer()) {
        let message = '👤 <b>Особисті дані</b>\n\n';
        
        if (userData.firstName) message += `<b>Ім'я:</b> ${userData.firstName}\n`;
        if (userData.lastName) message += `<b>Прізвище:</b> ${userData.lastName}\n`;
        if (userData.username) message += `<b>Нікнейм:</b> ${userData.username}\n`;
        if (userData.phone) message += `<b>Телефон:</b> ${userData.phone}\n`;
        if (userData.email) message += `<b>Email:</b> ${userData.email}\n`;
        
        message += `\n<i>Зареєстровано:</i> ${new Date(userData.registeredAt).toLocaleDateString()}`;
        
        await bot.sendMessage(chatId, message, {
          parse_mode: 'HTML',
          reply_markup: keyboards.profile.reply_markup
        });
      } else {
        await bot.sendMessage(chatId, 
          '❌ Для перегляду особистих даних необхідно авторизуватися.', 
          keyboards.auth);
      }
      break;
    case '🔗 Прив\'язати Telegram':
      // Прив'язка Telegram до існуючого облікового запису
      const userTelegram = await userManager.getUser(chatId);
      if (userTelegram && userTelegram.isLinkedToServer()) {
        await bot.sendMessage(chatId, 
          '✅ Ваш Telegram вже прив\'язаний до облікового запису.', 
          keyboards.profile);
      } else {
        // Запитуємо номер телефону для прив'язки
        userStates.set(chatId, 'login'); // Використовуємо існуючий стан для авторизації
        await bot.sendMessage(chatId, 
          'Для прив\'язки Telegram до існуючого облікового запису, будь ласка, надайте свій номер телефону:', 
          {
            reply_markup: {
              keyboard: [
                [{
                  text: '📱 Надіслати номер телефону',
                  request_contact: true
                }],
                ['❌ Скасувати']
              ],
              resize_keyboard: true,
              one_time_keyboard: true
            }
          }
        );
      }
      break;
    default:
      {
        const keyboard = await getMainKeyboard(chatId);
        await bot.sendMessage(chatId, 'Будь ласка, оберіть дію з меню нижче:', keyboard);
      }
  }
  } catch (error) {
    logger.error('Error in message handler:', {
      error: error.message,
      stack: error.stack,
      chatId: msg?.chat?.id,
      text: msg?.text
    });
    console.error('Message handler error:', error);
  }
});

// Зберігаємо стан користувача для розрізнення авторизації та реєстрації
const userStates = new Map();
const registrationData = new Map();

// Обробка фото повністю видалена. OCR не використовується.

// Обробка контактів для авторизації та реєстрації
bot.on('contact', async (msg) => {
  try {
    const chatId = msg.chat.id;
    const phone = normalizePhone(msg.contact.phone_number);

    // Сервер приймає лише українські номери — перевіряємо до виклику API,
    // щоб користувач не бачив сирого "Невірний формат телефону" з бекенду
    if (!/^\+380\d{9}$/.test(phone)) {
      console.log(`[Bot] Відхилено контакт із неподдержуваним номером: ${phone}`);
      await bot.sendMessage(
        chatId,
        '❌ Бот працює лише з українськими номерами телефонів у форматі +380XXXXXXXXX.\n\n' +
        'Перевірте, що в Telegram вказано коректний український номер, і спробуйте ще раз.',
        keyboards.auth
      );
      userStates.delete(chatId);
      return;
    }

    const state = userStates.get(chatId) || 'login';
    if (state === 'register') {
      // Бот лише для клієнтів — роль завжди client, без вибору
      const userData = {
        phone,
        firstName: msg.from.first_name,
        lastName: msg.from.last_name,
        username: msg.from.username,
        role: 'client'
      };
      try {
        await processRegistration(chatId, userData);
      } finally {
        userStates.delete(chatId);
      }
      return;
    } else {
      // Авторизація існуючого користувача
      try {
        const response = await AutoServiceAPI.loginUser({ phone });
        
        console.log('[Bot] Login response:', JSON.stringify(response, null, 2));
        
        // Перевіряємо різні формати відповіді від сервера
        const isSuccess = response && (response.success === true || response.status === 'success');
        const token = response.token || response.access_token;
        const user = response.user;
        
        console.log('[Bot] Login response analysis:', { 
          hasResponse: !!response, 
          success: response?.success, 
          status: response?.status, 
          hasToken: !!token, 
          hasUser: !!user,
          isSuccess 
        });
        
        if (isSuccess && token && user) {
          if (!isClientRole(user.role)) {
            await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
            return;
          }
          console.log('[Bot] Linking user to server:', { chatId, userId: user.id, hasToken: !!token });
          await userManager.linkUserToServer(chatId, user.id, token, undefined, user.role);
          linkTelegramToServer(chatId, token);
          
          // Перевіряємо, чи дані збереглися
          const savedUser = await userManager.getUser(chatId);
          console.log('[Bot] User data after linking:', savedUser ? 'saved successfully' : 'failed to save');
          
          await bot.sendMessage(chatId, '✅ Ви успішно авторизовані!', await getMainKeyboard(chatId));
        } else {
          console.log('[Bot] Login failed - missing data or unsuccessful response');
          await bot.sendMessage(chatId, 
            '❌ Не вдалося авторизуватися. Можливо, ваш номер телефону не зареєстрований в системі.', keyboards.auth);
        }
      } catch (error) {
        console.log('[Bot] Детальна інформація про помилку авторизації:', {
          status: error.response?.status,
          code: error.response?.data?.code,
          message: error.response?.data?.message,
          details: error.response?.data?.details
        });
        
        if (error.response && error.response.status === 404) {
          // Пропонуємо користувачу зареєструватися
          userStates.set(chatId, 'register');
          await bot.sendMessage(chatId, 
            '⚠️ Користувача з таким номером телефону не знайдено. Бажаєте зареєструватися?', {
              reply_markup: {
                keyboard: [
                  [{
                    text: '📱 Зареєструватися з цим номером',
                    request_contact: true
                  }],
                  ['❌ Скасувати']
                ],
                resize_keyboard: true,
                one_time_keyboard: true
              }
            });
        } else if (error.response?.data?.code === 'USER_NOT_FOUND') {
          // Пропонуємо користувачу зареєструватися
          userStates.set(chatId, 'register');
          await bot.sendMessage(chatId, 
            '⚠️ Користувача з таким номером телефону не знайдено. Бажаєте зареєструватися?', {
              reply_markup: {
                keyboard: [
                  [{
                    text: '📱 Зареєструватися з цим номером',
                    request_contact: true
                  }],
                  ['❌ Скасувати']
                ],
                resize_keyboard: true,
                one_time_keyboard: true
              }
            });
        } else if (error.response?.data?.details) {
          await bot.sendMessage(chatId, `❌ Помилка авторизації: ${error.response.data.details}`, keyboards.auth);
        } else if (error.response?.data?.message) {
          await bot.sendMessage(chatId, `❌ Помилка авторизації: ${error.response.data.message}`, keyboards.auth);
        } else {
          logger.error('Помилка авторизації:', error);
          await bot.sendMessage(chatId, 
            '❌ Помилка авторизації. Будь ласка, спробуйте пізніше.', keyboards.auth);
        }
      }
    }
  } catch (error) {
    logger.error('Error in contact handler:', {
      error: error.message,
      stack: error.stack,
      chatId: msg?.chat?.id,
      phone: msg?.contact?.phone_number
    });
    console.error('Contact handler error:', error);
    await bot.sendMessage(msg.chat.id, '❌ Виникла помилка. Спробуйте пізніше.', keyboards.auth);
  } finally {
    const state = userStates.get(msg.chat.id);
    if (state !== 'register_role') {
      userStates.delete(msg.chat.id);
    }
  }
});

async function processRegistration(chatId, userData) {
  const phone = userData.phone;
  try {
    try {
      console.log('[Bot] Перевірка існування користувача перед реєстрацією:', phone);
      const loginResponse = await AutoServiceAPI.loginUser({ phone });
      
      console.log('[Bot] Користувач вже існує, спроба автоматичного входу:', phone);
      
      const isLoginSuccess = loginResponse && (loginResponse.success === true || loginResponse.status === 'success');
      const loginToken = loginResponse.token || loginResponse.access_token;
      const loginUser = loginResponse.user;
      
      if (isLoginSuccess && loginToken && loginUser) {
        if (!isClientRole(loginUser.role)) {
          await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
          return;
        }
        await userManager.linkUserToServer(chatId, loginUser.id, loginToken, undefined, loginUser.role || userData.role);
        linkTelegramToServer(chatId, loginToken);
        await bot.sendMessage(chatId, '✅ Ви успішно авторизовані!', await getMainKeyboard(chatId));
        return;
      } else {
        await bot.sendMessage(chatId, '⚠️ Цей номер телефону вже зареєстрований. Спробуйте авторизуватися.', keyboards.auth);
        return;
      }
    } catch (loginError) {
      if (loginError.response?.status !== 404 && loginError.response?.data?.code !== 'USER_NOT_FOUND') {
        console.log('[Bot] Помилка при перевірці існування користувача:', loginError.message);
      } else {
        console.log('[Bot] Користувач не знайдений, продовжуємо реєстрацію');
      }
    }
    
    const response = await AutoServiceAPI.registerUser(userData);
    console.log('[Bot] Registration response:', JSON.stringify(response, null, 2));
    
    if (response && (response.success === true || response.status === 'success')) {
      try {
        const loginResponse = await AutoServiceAPI.loginUser({ phone });
        console.log('[Bot] Auto-login after registration response:', JSON.stringify(loginResponse, null, 2));
         
         const isLoginSuccess = loginResponse && (loginResponse.success === true || loginResponse.status === 'success');
         const loginToken = loginResponse.token || loginResponse.access_token;
         const loginUser = loginResponse.user;
         
         console.log('[Bot] Auto-login response analysis:', { 
           hasResponse: !!loginResponse, 
           success: loginResponse?.success, 
           status: loginResponse?.status, 
           hasToken: !!loginToken, 
           hasUser: !!loginUser,
           isLoginSuccess 
         });
        
        if (isLoginSuccess && loginToken && loginUser) {
          console.log('[Bot] Auto-linking user after registration:', { chatId, userId: loginUser.id, hasToken: !!loginToken });
          if (!isClientRole(loginUser.role)) {
            await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
            return;
          }
          await userManager.linkUserToServer(chatId, loginUser.id, loginToken, undefined, loginUser.role || userData.role);
          linkTelegramToServer(chatId, loginToken);
          
          const savedUser = await userManager.getUser(chatId);
          console.log('[Bot] User data after auto-linking:', savedUser ? 'saved successfully' : 'failed to save');
          
          await bot.sendMessage(chatId, '✅ Ви успішно зареєстровані та авторизовані!', await getMainKeyboard(chatId));
        } else {
          console.log('[Bot] Auto-login failed - missing data:', { isLoginSuccess, hasToken: !!loginToken, hasUser: !!loginUser });
          await bot.sendMessage(chatId, '✅ Реєстрація успішна! Але не вдалося автоматично авторизуватися. Спробуйте увійти вручну.', keyboards.auth);
        }
      } catch (loginError) {
        logger.error('Помилка автоматичного входу після реєстрації:', loginError);
        console.error('[Bot] Auto-login error details:', loginError.response?.data || loginError.message);
        await bot.sendMessage(chatId, '✅ Реєстрація успішна! Але не вдалося автоматично авторизуватися. Спробуйте увійти вручну.', keyboards.auth);
      }
    } else {
      await bot.sendMessage(chatId, '❌ Не вдалося зареєструватися. Можливо, цей номер телефону вже зареєстрований.');
    }
  } catch (error) {
    console.log('[Bot] Детальна інформація про помилку реєстрації:', {
      status: error.response?.status,
      code: error.response?.data?.code,
      message: error.response?.data?.message,
      details: error.response?.data?.details
    });
    
    if (error.response && error.response.status === 409) {
      try {
        console.log('[Bot] Спроба автоматичного входу для вже зареєстрованого номера:', phone);
        const loginResponse = await AutoServiceAPI.loginUser({ phone });
        
        const isLoginSuccess = loginResponse && (loginResponse.success === true || loginResponse.status === 'success');
        const loginToken = loginResponse.token || loginResponse.access_token;
        const loginUser = loginResponse.user;
        
        if (isLoginSuccess && loginToken && loginUser) {
          if (!isClientRole(loginUser.role)) {
            await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
            return;
          }
          await userManager.linkUserToServer(chatId, loginUser.id, loginToken, undefined, loginUser.role || userData.role);
          linkTelegramToServer(chatId, loginToken);
          await bot.sendMessage(chatId, '✅ Ви успішно авторизовані!', await getMainKeyboard(chatId));
          return;
        }
      } catch (loginError) {
        console.error('[Bot] Помилка автоматичного входу для вже зареєстрованого номера:', loginError.message);
      }
      
      await bot.sendMessage(chatId, '⚠️ Цей номер телефону вже зареєстрований. Спробуйте авторизуватися.', keyboards.auth);
    } else if (error.response?.data?.code === 'PHONE_EXISTS') {
      try {
        console.log('[Bot] Спроба автоматичного входу для вже зареєстрованого номера (PHONE_EXISTS):', phone);
        const loginResponse = await AutoServiceAPI.loginUser({ phone });
        
        const isLoginSuccess = loginResponse && (loginResponse.success === true || loginResponse.status === 'success');
        const loginToken = loginResponse.token || loginResponse.access_token;
        const loginUser = loginResponse.user;
        
        if (isLoginSuccess && loginToken && loginUser) {
          if (!isClientRole(loginUser.role)) {
            await bot.sendMessage(chatId, CLIENT_ONLY_MESSAGE, keyboards.auth);
            return;
          }
          await userManager.linkUserToServer(chatId, loginUser.id, loginToken, undefined, loginUser.role || userData.role);
          linkTelegramToServer(chatId, loginToken);
          await bot.sendMessage(chatId, '✅ Ви успішно авторизовані!', await getMainKeyboard(chatId));
          return;
        }
      } catch (loginError) {
        console.error('[Bot] Помилка автоматичного входу для вже зареєстрованого номера (PHONE_EXISTS):', loginError.message);
      }
      
      await bot.sendMessage(chatId, '⚠️ Цей номер телефону вже зареєстрований. Спробуйте авторизуватися.', keyboards.auth);
    } else if (error.response?.data?.details) {
      await bot.sendMessage(chatId, `❌ Помилка реєстрації: ${error.response.data.details}`, keyboards.auth);
    } else if (error.response?.data?.message) {
      await bot.sendMessage(chatId, `❌ Помилка реєстрації: ${error.response.data.message}`, keyboards.auth);
    } else {
      logger.error('Помилка реєстрації:', error);
      await bot.sendMessage(chatId, '❌ Помилка реєстрації. Будь ласка, спробуйте пізніше.', keyboards.auth);
    }
  }
}

// Функція для обробки авторизації
async function handleLogin(msg) {
  const chatId = msg.chat.id;
  
  // Встановлюємо стан користувача як 'login'
  userStates.set(chatId, 'login');
  
  // Запитуємо номер телефону через кнопку
  const requestPhoneKeyboard = {
    reply_markup: {
      keyboard: [[
        {
          text: '📱 Надіслати номер телефону',
          request_contact: true
        }
      ], ['❌ Скасувати']],
      resize_keyboard: true,
      one_time_keyboard: true
    }
  };
  
  await bot.sendMessage(chatId, 
    '🔑 Для авторизації, будь ласка, надайте доступ до вашого номера телефону.\n\n' +
    'Натисніть кнопку "📱 Надіслати номер телефону" нижче.', 
    requestPhoneKeyboard);
}

// Функція для обробки процесу додавання автомобіля
async function handleAddVehicleFlow(chatId, text, state) {
  try {
    // isUserLinked сам відновлює сесію з сервера за потреби
    const linked = await userManager.isUserLinked(chatId);
    const user = linked ? await userManager.getUser(chatId) : null;
    if (!user || !user.isLinkedToServer()) {
      await bot.sendMessage(chatId, '❌ Для додавання автомобіля необхідно авторизуватися.', keyboards.auth);
      userStates.delete(chatId);
      return;
    }

    // Отримуємо або створюємо об'єкт для зберігання даних автомобіля
    if (!vehicleData.has(chatId)) {
      vehicleData.set(chatId, {});
    }
    const carData = vehicleData.get(chatId);

    // Обробка різних етапів додавання автомобіля
    switch (state) {
      // edit_license_plate (введення) видалено разом з OCR-функціоналом
      case 'add_vehicle_license_plate':
        // Валідація держномера (формат: AA1234BB)
        const licensePlateRegex = /^[А-ЯІЇЄҐA-Z]{2}\d{4}[А-ЯІЇЄҐA-Z]{2}$/i;
        if (!licensePlateRegex.test(text.replace(/\s/g, ''))) {
          await bot.sendMessage(chatId, '❌ Неправильний формат держномера. Введіть у форматі AA1234BB:');
          return;
        }
        
        // Зберігаємо держномер і шукаємо інформацію про автомобіль
        carData.licensePlate = text.replace(/\s/g, '').toUpperCase();
        
        // Спробуємо знайти інформацію про автомобіль за номерним знаком з повідомленням очікування
        try {
          const waitingMessage = await bot.sendMessage(chatId, '🔍 Шукаю інформацію про автомобіль...\n\n⏳ Будь ласка, зачекайте...');
          await searchVehicleByLicensePlate(chatId, carData.licensePlate, waitingMessage.message_id);
        } catch (e) {
          await searchVehicleByLicensePlate(chatId, carData.licensePlate);
        }
        break;
        
      case 'add_vehicle_vin':
        // Валідація VIN-коду
        if (text.length !== 17) {
          await bot.sendMessage(chatId, '❌ VIN-код повинен містити рівно 17 символів. Спробуйте ще раз:');
          return;
        }
        
        // Зберігаємо VIN і переходимо до наступного кроку
        carData.vin = text.toUpperCase();
        userStates.set(chatId, 'add_vehicle_make');
        
        await bot.sendMessage(chatId, 
          '✅ VIN-код прийнято!\n\n' +
          'Тепер введіть марку автомобіля (наприклад, Toyota, BMW, Audi):', 
          {
            reply_markup: {
              inline_keyboard: [[
                { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
              ]]
            }
          }
        );
        break;
        
      case 'add_vehicle_make':
        // Зберігаємо марку і переходимо до моделі
        carData.make = text;
        userStates.set(chatId, 'add_vehicle_model');
        
        await bot.sendMessage(chatId, 
          `✅ Марка: ${text}\n\n` +
          'Тепер введіть модель автомобіля:', 
          {
            reply_markup: {
              inline_keyboard: [[
                { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
              ]]
            }
          }
        );
        break;
        
      case 'add_vehicle_model':
        // Зберігаємо модель і переходимо до року
        carData.model = text;
        userStates.set(chatId, 'add_vehicle_year');
        
        await bot.sendMessage(chatId, 
          `✅ Модель: ${text}\n\n` +
          'Тепер введіть рік випуску автомобіля (наприклад, 2018):', 
          {
            reply_markup: {
              inline_keyboard: [[
                { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
              ]]
            }
          }
        );
        break;
        
      case 'add_vehicle_year':
        // Валідація року
        const year = parseInt(text);
        const currentYear = new Date().getFullYear();
        
        if (isNaN(year) || year < 1900 || year > currentYear) {
          await bot.sendMessage(chatId, 
            `❌ Будь ласка, введіть коректний рік випуску (від 1900 до ${currentYear}):`
          );
          return;
        }
        
        // Зберігаємо рік і переходимо до кольору
        carData.year = year;
        userStates.set(chatId, 'add_vehicle_color');
        
        await bot.sendMessage(chatId, 
          `✅ Рік випуску: ${year}\n\n` +
          'Тепер введіть колір автомобіля:', 
          {
            reply_markup: {
              inline_keyboard: [[
                { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
              ]]
            }
          }
        );
        break;
        
      case 'add_vehicle_color':
        // Зберігаємо колір і переходимо до пробігу
        carData.color = text;
        userStates.set(chatId, 'add_vehicle_mileage');
        
        await bot.sendMessage(chatId, 
          `✅ Колір: ${text}\n\n` +
          'Тепер введіть поточний пробіг автомобіля (в кілометрах):', 
          {
            reply_markup: {
              inline_keyboard: [[
                { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
              ]]
            }
          }
        );
        break;
        
      case 'add_vehicle_mileage':
        // Валідація пробігу
        const mileage = parseInt(text);
        
        if (isNaN(mileage) || mileage < 0 || mileage > 1000000) {
          await bot.sendMessage(chatId, 
            '❌ Будь ласка, введіть коректний пробіг (від 0 до 1 000 000 км):'
          );
          return;
        }
        
        // Зберігаємо пробіг і завершуємо додавання автомобіля
        carData.mileage = mileage;
        
        // Відправляємо запит на додавання автомобіля
        try {
          const token = user.getToken();
          
          // Мапимо поля згідно з очікуваннями серверного контролера (Telegram API)
          const vehicleForServer = {
            vin: carData.vin,
            make: carData.make || carData.brand, // використовуємо make, контролер очікує make
            model: carData.model,
            year: carData.year,
            color: carData.color, // сервер зберігає color
            mileage: carData.mileage,
            licensePlate: carData.licensePlate || carData.license_plate, // контролер очікує licensePlate
            user_id: user.serverUserId // обов'язковий для Telegram API
          };
          
          const result = await AutoServiceAPI.addVehicle(vehicleForServer, token);
          
          // Очищаємо дані та стан
          vehicleData.delete(chatId);
          userStates.delete(chatId);
          
          // Відправляємо повідомлення про успішне додавання
          await bot.sendMessage(chatId, 
            '✅ Автомобіль успішно додано!\n\n' +
            `🚗 ${(carData.make || carData.brand) ?? ''} ${carData.model || ''} ${carData.year ? `(${carData.year})` : ''}\n` +
            `🚙 Держномер: <b>${formatLicensePlate(carData.licensePlate || carData.license_plate || '')}</b>\n` +
            (carData.vin ? `🔢 VIN: ${carData.vin}\n` : '') +
            (carData.color ? `🎨 Колір: ${carData.color}\n` : '') +
            (carData.mileage ? `📊 Пробіг: ${carData.mileage} км` : ''), 
            {
              parse_mode: 'HTML',
              reply_markup: {
                inline_keyboard: [
                  [{ text: '📋 Переглянути мої автомобілі', callback_data: 'my_vehicles' }],
                  [{ text: '🏠 Головне меню', callback_data: 'back_to_main' }]
                ]
              }
            }
          );
        } catch (error) {
          console.error('Error adding vehicle:', error);
          await bot.sendMessage(chatId, 
            '❌ Помилка при додаванні автомобіля. ' + 
            (error.response?.data?.message || 'Спробуйте пізніше.'), 
            await getMainKeyboard(chatId)
          );
          
          // Очищаємо дані та стан
          vehicleData.delete(chatId);
          userStates.delete(chatId);
        }
        break;
    }
  } catch (error) {
    console.error('Error in handleAddVehicleFlow:', error);
    await bot.sendMessage(chatId, '❌ Виникла помилка. Спробуйте пізніше.', await getMainKeyboard(chatId));
    
    // Очищаємо дані та стан
    vehicleData.delete(chatId);
    userStates.delete(chatId);
  }
}

// Функція для обробки реєстрації
async function handleRegistration(msg) {
  const chatId = msg.chat.id;
  userStates.set(chatId, 'register');
  const requestPhoneKeyboard = {
    reply_markup: {
      keyboard: [[
        {
          text: '📱 Надіслати номер телефону',
          request_contact: true
        }
      ], ['❌ Скасувати']],
      resize_keyboard: true,
      one_time_keyboard: true
    }
  };
  await bot.sendMessage(chatId,
    '📝 Для реєстрації, будь ласка, надайте доступ до вашого номера телефону.\n\n' +
    'Натисніть кнопку "📱 Надіслати номер телефону" нижче.\n\n' +
    'Після цього вам потрібно буде заповнити додаткову інформацію на сайті або в мобільному додатку.',
    requestPhoneKeyboard);
}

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

// Функція для пошуку інформації про автомобіль за номерним знаком
async function searchVehicleByLicensePlate(chatId, licensePlate, waitingMessageId = null) {
  try {
    const linked = await userManager.isUserLinked(chatId);
    const user = linked ? await userManager.getUser(chatId) : null;
    if (!user || !user.isLinkedToServer()) {
      // Видаляємо повідомлення про очікування якщо воно є
      if (waitingMessageId) {
        try {
          await bot.deleteMessage(chatId, waitingMessageId);
        } catch (error) {
          console.error('Помилка при видаленні повідомлення про очікування:', error);
        }
      }
      await bot.sendMessage(chatId, '❌ Для пошуку автомобіля необхідно авторизуватися.', keyboards.auth);
      return;
    }
    // Спочатку спробуємо знайти автомобіль у нашій базі даних
    try {
      const vehicle = await AutoServiceAPI.getVehicleByLicensePlate(licensePlate);
      if (vehicle) {
        // Коректно визначаємо поле держномера з відповіді API (snake_case або camelCase)
        const plateFromDb = vehicle.license_plate || vehicle.licensePlate || vehicle.registration_number || '';
        // Форматуємо номер для кращого відображення (AA 1234 BB)
        const formattedLicensePlate = formatLicensePlate(plateFromDb);
        // Видаляємо повідомлення про очікування якщо воно є
        if (waitingMessageId) {
          try {
            await bot.deleteMessage(chatId, waitingMessageId);
          } catch (error) {
            console.error('Помилка при видаленні повідомлення про очікування:', error);
          }
        }

        // Автомобіль знайдено в нашій базі даних
        // Підготуємо дані та визначимо відсутні
        const availableData = {
          vin: vehicle.vin || '',
          make: vehicle.brand || vehicle.make || '', // Пріоритет brand з сервера
          model: vehicle.model || '',
          year: vehicle.year || '',
          color: vehicle.color || '', // Зберігаємо для відображення, хоча в БД немає
          mileage: vehicle.mileage || 0,
          licensePlate: plateFromDb
        };
        const missingFields = getMissingFields(availableData);
        const message = formatVehicleDataMessage(availableData, missingFields);

        // Показуємо спочатку знайдені дані, а тоді список відсутніх
        await bot.sendMessage(chatId,
          message,
          {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '✅ Використати ці дані', callback_data: 'use_existing_vehicle_data' },
                  ...(missingFields.length > 0 ? [{ text: '✏️ Доповнити відсутні', callback_data: 'complete_missing_vehicle_fields' }] : []),
                  { text: '❌ Ввести нові дані', callback_data: 'enter_new_vehicle_data' }
                ]
              ]
            }
          }
        );
        
        // Зберігаємо дані автомобіля у внутрішній стан у форматі, який потрібен для нашої БД Supabase
        if (!vehicleData.has(chatId)) {
          vehicleData.set(chatId, {});
        }
        const carData = vehicleData.get(chatId);
        Object.assign(carData, availableData);
        
        return;
      }
    } catch (error) {
      console.error('Error searching vehicle in database:', error);
      // Продовжуємо пошук у локальному CSV, якщо не знайдено в нашій базі
    }
    const registryVehicle = await AutoServiceAPI.getVehicleRegistryByLicensePlate(licensePlate);
    if (registryVehicle) {
      const registryPlate =
        registryVehicle.n_reg_new ||
        registryVehicle.license_plate_normalized ||
        licensePlate;
      const availableData = {
        vin: registryVehicle.vin || '',
        make: registryVehicle.brand || registryVehicle.make || '',
        model: registryVehicle.model || '',
        year: registryVehicle.make_year || '',
        color: registryVehicle.color || '',
        mileage: 0,
        licensePlate: registryPlate
      };
      const missingFields = getMissingFields(availableData);
      const message = formatVehicleDataMessage(availableData, missingFields);

      if (waitingMessageId) {
        try {
          await bot.deleteMessage(chatId, waitingMessageId);
        } catch (error) {
          console.error('Помилка при видаленні повідомлення про очікування:', error);
        }
      }

      await bot.sendMessage(chatId, message, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Використати ці дані', callback_data: 'use_existing_vehicle_data' },
              ...(missingFields.length > 0 ? [{ text: '✏️ Доповнити відсутні', callback_data: 'complete_missing_vehicle_fields' }] : []),
              { text: '❌ Ввести нові дані', callback_data: 'enter_new_vehicle_data' }
            ]
          ]
        }
      });

      if (!vehicleData.has(chatId)) {
        vehicleData.set(chatId, {});
      }
      const carData = vehicleData.get(chatId);
      Object.assign(carData, availableData);
      return;
    }
    // Якщо через API нічого не знайдено, пропонуємо ввести дані вручну

    // Якщо не знайдено ніде, переходимо до введення VIN-коду
    userStates.set(chatId, 'add_vehicle_vin');
    // Видаляємо повідомлення про очікування якщо воно є
    if (waitingMessageId) {
      try {
        await bot.deleteMessage(chatId, waitingMessageId);
      } catch (error) {
        console.error('Помилка при видаленні повідомлення про очікування:', error);
      }
    }
    await bot.sendMessage(chatId, 
      `✅ Держномер: <b>${formatLicensePlate(licensePlate)}</b>\n\n` +
      'Автомобіль не знайдено в базі. Тепер введіть VIN-код вашого автомобіля (17 символів):\n\n' +
      '<i>Приклад: WVWZZZ1KZAM123456</i>', 
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[
            { text: '❌ Скасувати', callback_data: 'back_to_vehicles' }
          ]]
        }
      }
    );
  } catch (error) {
    console.error('Error in searchVehicleByLicensePlate:', error);
    // Видаляємо повідомлення про очікування якщо воно є
    if (waitingMessageId) {
      try {
        await bot.deleteMessage(chatId, waitingMessageId);
      } catch (e) {
        console.error('Помилка при видаленні повідомлення про очікування у catch:', e);
      }
    }
    await bot.sendMessage(chatId, '❌ Виникла помилка при пошуку автомобіля. Спробуйте ще раз.');
  }
}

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

// Додаємо функцію нормалізації номера телефону
function normalizePhone(phone) {
  // Очищаємо номер від усіх символів, крім цифр та +
  let clean = phone.replace(/[^0-9+]/g, '');
  
  // Конвертуємо номер в єдиний формат +380XXXXXXXXX
  if (clean.startsWith('0')) {
    clean = '+380' + clean.slice(1);
  } else if (clean.startsWith('380')) {
    clean = '+' + clean;
  } else if (!clean.startsWith('+380')) {
    // Перевіряємо, чи це вже міжнародний формат іншої країни
    if (clean.startsWith('+')) {
      // Якщо це інший міжнародний формат, залишаємо як є
      return clean;
    }
    // Інакше додаємо український код
    clean = '+380' + clean;
  }
  
  // Перевіряємо фінальний формат за допомогою регулярного виразу
  if (!/^\+380\d{9}$/.test(clean)) {
    console.log(`[Bot] Номер телефону не відповідає формату +380XXXXXXXXX: ${clean}`);
  }
  
  return clean;
}

module.exports = { bot, config, logger };

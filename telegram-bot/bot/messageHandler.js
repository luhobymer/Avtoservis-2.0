// Головний обробник текстових повідомлень (команди меню, багатокрокові флоу, держномери)
const { normalizeLicensePlate } = require('../src/utils/vehicle');
const { normalizePhone, createChatRateLimiter } = require('./utils');
const { escapeHtml: esc } = require('../src/utils/html');

function registerMessageHandler(bot, deps) {
  const {
    userStates,
    registrationData,
    vehicleData,
    pendingReminder,
    pendingServiceRecord,
    pendingMileageVin,
    pendingMileageValue,
    activeSearches,
    userManager,
    appointmentFlow,
    api: AutoServiceAPI,
    keyboards,
    getMainKeyboard,
    getUserRole,
    BotCommands,
    handleMileageInput,
    handleReminderTitle,
    handleReminderDate,
    handleServiceRecordStep,
    handleAddVehicleFlow,
    processRegistration,
    handleServiceBook,
    sendVehiclePicker,
    handleReminders,
    handleNotifications,
    handleLogin,
    handleRegistration,
    searchVehicleByLicensePlate,
    logger,
  } = deps;

  // Захист від флуда повідомлень (мін. 300 мс між апдейтами одного чату)
  const allowMessage = createChatRateLimiter(300);

  // Обробка текстових повідомлень
  bot.on('message', async (msg) => {
    try {
      const chatId = msg.chat.id;
      if (!allowMessage(chatId)) return;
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

            if (userData.firstName) message += `<b>Ім'я:</b> ${esc(userData.firstName)}\n`;
            if (userData.lastName) message += `<b>Прізвище:</b> ${esc(userData.lastName)}\n`;
            if (userData.username) message += `<b>Нікнейм:</b> ${esc(userData.username)}\n`;
            if (userData.phone) message += `<b>Телефон:</b> ${esc(userData.phone)}\n`;
            if (userData.email) message += `<b>Email:</b> ${esc(userData.email)}\n`;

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
}

module.exports = { registerMessageHandler };

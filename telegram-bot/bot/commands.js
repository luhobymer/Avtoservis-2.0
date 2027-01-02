const moment = require('moment');
const { keyboards } = require('./keyboards');
const { escapeHtml: esc } = require('../src/utils/html');

// Клас команд бота
function createBotCommands(deps) {
  const { bot, userManager, api: AutoServiceAPI, getMainKeyboard, logger } = deps;

  return class BotCommands {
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
          message += `   🚗 ${esc(vehicle.make || '')} ${esc(vehicle.model || '')}\n`;
          message += `   🔧 ${esc(service.name || appointment.service_type || '')}\n`;
          message += `   📍 ${esc(station.name || '')}\n`;
          message += `   📝 Статус: <b>${esc(appointment.status || 'pending')}</b>\n\n`;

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
          message += `${index + 1}. <b>${esc(vehicle.make)} ${esc(vehicle.model)}</b> (${esc(vehicle.year)})\n`;
          message += `   📋 VIN: <code>${esc(vehicle.vin)}</code>\n`;
          message += `   🎨 Колір: ${esc(vehicle.color || 'не вказано')}\n`;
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
          message += `${index + 1}. <b>${esc(service.name)}</b>\n`;
          message += `   💰 Ціна: <b>${esc(service.price)} грн</b>\n`;
          message += `   ⏱️ Тривалість: ${esc(service.duration)} хв\n`;
          message += `   📝 ${esc(service.description || 'Опис відсутній')}\n\n`;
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
  };
}

module.exports = { createBotCommands };
